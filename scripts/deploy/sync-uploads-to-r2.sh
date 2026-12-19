#!/usr/bin/env bash
# public/uploads içindeki public görselleri R2'ye kopyalar.
# villa-documents yüklenmez.
set -euo pipefail

APP_DIR="${APP_DIR:-/var/www/tatil-villa}"
ENV_FILE="$APP_DIR/.env"
UPLOADS="$APP_DIR/public/uploads"

env_get() {
  local key="$1"
  grep -E "^${key}=" "$ENV_FILE" | head -n 1 | cut -d= -f2- | tr -d '\r"'"'"
}

ACCOUNT_ID="$(env_get R2_ACCOUNT_ID)"
ACCESS_KEY="$(env_get R2_ACCESS_KEY_ID)"
SECRET_KEY="$(env_get R2_SECRET_ACCESS_KEY)"
BUCKET="$(env_get R2_BUCKET)"
PUBLIC_BASE="$(env_get R2_PUBLIC_BASE_URL)"
PUBLIC_BASE="${PUBLIC_BASE:-https://r2.tatildeyiz.com.tr}"

if [[ -z "$ACCOUNT_ID" || -z "$ACCESS_KEY" || -z "$SECRET_KEY" || -z "$BUCKET" ]]; then
  echo "HATA: R2 env eksik" >&2
  exit 1
fi

if ! command -v rclone >/dev/null 2>&1; then
  echo "HATA: rclone yok" >&2
  exit 1
fi

export RCLONE_CONFIG_TDR2_TYPE=s3
export RCLONE_CONFIG_TDR2_PROVIDER=Cloudflare
export RCLONE_CONFIG_TDR2_ACCESS_KEY_ID="$ACCESS_KEY"
export RCLONE_CONFIG_TDR2_SECRET_ACCESS_KEY="$SECRET_KEY"
export RCLONE_CONFIG_TDR2_ENDPOINT="https://${ACCOUNT_ID}.r2.cloudflarestorage.com"
export RCLONE_CONFIG_TDR2_ACL=private

echo "==> Blog kapaklarını WebP'ye çevir"
cd "$APP_DIR"
node --input-type=module <<'EOF'
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const dir = path.join(process.cwd(), "public", "uploads", "blog-ai");
let converted = 0;
for (const name of await readdir(dir)) {
  if (!/\.(jpe?g|png)$/i.test(name)) continue;
  const src = path.join(dir, name);
  const destName = name.replace(/\.(jpe?g|png)$/i, ".webp");
  const dest = path.join(dir, destName);
  try {
    const input = await readFile(src);
    const webp = await sharp(input, { failOn: "none" })
      .rotate()
      .resize({ width: 1400, height: 740, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 72 })
      .toBuffer();
    await writeFile(dest, webp);
    converted += 1;
  } catch (error) {
    console.error("blog convert fail", name, error);
  }
}
console.log("converted", converted);
EOF

echo "==> Blog cover URL'lerini webp yap"
docker exec tatil-villa-db psql -U tatil -d tatil_villa -c \
  "UPDATE \"BlogPost\" SET \"coverImage\" = regexp_replace(\"coverImage\", '\\.(jpe?g|png)$', '.webp') WHERE \"coverImage\" LIKE '/uploads/blog-ai/%' AND \"coverImage\" ~* '\\.(jpe?g|png)$';"

echo "==> R2 sync"
for folder in villas blog-ai company facility-categories; do
  if [[ -d "$UPLOADS/$folder" ]]; then
    echo "    $folder"
    rclone sync "$UPLOADS/$folder" "TDR2:${BUCKET}/uploads/${folder}" \
      --s3-no-check-bucket \
      --transfers 16 \
      --checkers 32 \
      --fast-list \
      --exclude "villa-documents/**"
  fi
done

SAMPLE="$(find "$UPLOADS/villas" -type f -name '*.webp' | head -n 1 || true)"
if [[ -n "$SAMPLE" ]]; then
  REL="${SAMPLE#*$UPLOADS/}"
  ENC="$(python3 -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.argv[1], safe="/"))' "$REL")"
  CODE="$(curl -s -o /dev/null -w '%{http_code}' -m 20 "${PUBLIC_BASE}/uploads/${ENC}" || echo 000)"
  echo "    sample ${PUBLIC_BASE}/uploads/${ENC} -> HTTP $CODE"
  if [[ "$CODE" != "200" ]]; then
    echo "HATA: R2 örnek nesne 200 dönmedi" >&2
    exit 1
  fi
fi

echo "==> R2 sync tamam"
