#!/usr/bin/env bash
# R2 senkronu bitince public medya adresini açar ve production deploy eder.
set -euo pipefail

APP_DIR="/var/www/tatil-villa"
ENV_FILE="$APP_DIR/.env"
LOG="/var/log/tatil-villa-cron/r2-cutover.log"
SYNC_LOG="/var/log/tatil-villa-cron/r2-sync-uploads.log"

exec >>"$LOG" 2>&1
echo "==> cutover start $(date -Is)"

for i in $(seq 1 180); do
  if grep -q "R2 sync tamam" "$SYNC_LOG" 2>/dev/null; then
    echo "    sync tamam"
    break
  fi
  if ! pgrep -f "sync-uploads-to-r2.sh" >/dev/null 2>&1 && ! grep -q "R2 sync tamam" "$SYNC_LOG" 2>/dev/null; then
    echo "HATA: sync süreci bitti ama başarı satırı yok"
    tail -n 40 "$SYNC_LOG" || true
    exit 1
  fi
  sleep 20
  if [[ "$i" == "180" ]]; then
    echo "HATA: sync zaman aşımı"
    exit 1
  fi
done

if grep -q '^NEXT_PUBLIC_MEDIA_BASE_URL=' "$ENV_FILE"; then
  sed -i 's|^NEXT_PUBLIC_MEDIA_BASE_URL=.*|NEXT_PUBLIC_MEDIA_BASE_URL="https://r2.tatildeyiz.com.tr"|' "$ENV_FILE"
else
  printf '\nNEXT_PUBLIC_MEDIA_BASE_URL="https://r2.tatildeyiz.com.tr"\n' >> "$ENV_FILE"
fi
echo "    NEXT_PUBLIC_MEDIA_BASE_URL ayarlandı"

cd "$APP_DIR"
bash scripts/deploy/02-deploy-update.sh
echo "==> cutover deploy bitti $(date -Is)"

curl -sS -o /dev/null -w "home %{http_code}\n" -m 25 -H "Host: www.tatildeyiz.com.tr" http://127.0.0.1:3000/ || true
HTML="$(curl -sS -m 25 -H "Host: www.tatildeyiz.com.tr" http://127.0.0.1:3000/ || true)"
echo "$HTML" | grep -o "https://r2.tatildeyiz.com.tr/uploads/[^\" ]*" | head -n 3 || true
echo "$HTML" | grep -c "/_next/image" || true
echo "==> cutover done $(date -Is)"
