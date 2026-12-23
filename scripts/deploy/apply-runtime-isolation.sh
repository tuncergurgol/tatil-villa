#!/usr/bin/env bash
# Site trafiğini (3000) WhatsApp/cron işinden (3002) ayırır ve crawler yükünü kısar.
# Kullanım (sunucuda): bash scripts/deploy/apply-runtime-isolation.sh
set -euo pipefail

APP_DIR="${APP_DIR:-/var/www/tatil-villa}"
WORKER_NAME="${WORKER_NAME:-tatil-villa-worker}"
WORKER_PORT="${WORKER_PORT:-3002}"
NGINX_LIVE="${NGINX_LIVE:-/etc/nginx/sites-enabled/tatildeyiz}"
MARKER="tatil_villa_worker"

echo "==> Worker süreci :${WORKER_PORT}"
cd "$APP_DIR"
if pm2 describe "$WORKER_NAME" >/dev/null 2>&1; then
  PORT="$WORKER_PORT" pm2 restart "$WORKER_NAME" --update-env >/dev/null
else
  PORT="$WORKER_PORT" pm2 start npm --name "$WORKER_NAME" -- start
fi
pm2 save >/dev/null

echo "==> Worker sağlık"
for i in 1 2 3 4 5 6 7 8 9 10; do
  CODE="$(curl -s -o /dev/null -w '%{http_code}' -m 8 "http://127.0.0.1:${WORKER_PORT}/admin/login" || echo 000)"
  if [[ "$CODE" == "200" || "$CODE" == "302" || "$CODE" == "307" ]]; then
    echo "    OK — HTTP $CODE"
    break
  fi
  sleep 1
  if [[ "$i" == "10" ]]; then
    echo "    HATA: worker ayağa kalkmadı (HTTP $CODE)" >&2
    exit 1
  fi
done

echo "==> Cron işlerini worker portuna al"
if crontab -l 2>/dev/null | grep -q '127.0.0.1:3000/api/cron/'; then
  TMP="$(mktemp)"
  crontab -l | sed "s#http://127.0.0.1:3000/api/cron/#http://127.0.0.1:${WORKER_PORT}/api/cron/#g" >"$TMP"
  crontab "$TMP"
  rm -f "$TMP"
  echo "    crontab güncellendi"
else
  echo "    crontab zaten worker portunda veya cron satırı yok"
fi

echo "==> Nginx izolasyon + crawler limiti"
python3 - "$NGINX_LIVE" "$MARKER" <<'PY'
import pathlib, sys

path = pathlib.Path(sys.argv[1])
marker = sys.argv[2]
text = path.read_text(encoding="utf-8")
if marker in text:
    print("    nginx zaten izole")
    raise SystemExit(0)

inject_http = '''
# Site 3000 / worker 3002 ayrımı + crawler limiti
upstream tatil_villa_worker {
  server 127.0.0.1:3002;
  keepalive 32;
}

map $http_user_agent $tatil_bad_bot {
  default 0;
  ~*(PetalBot|Bytespider|SemrushBot|AhrefsBot|DotBot|MJ12bot|DataForSeoBot|BLEXBot|serpstatbot|MauiBot|MegaIndex) 1;
}

map $http_user_agent $tatil_meta_crawler {
  default 0;
  ~*meta-webindexer 1;
}

map $tatil_bad_bot $tatil_bad_bot_key {
  1 $binary_remote_addr;
  0 "";
}

map $tatil_meta_crawler $tatil_meta_crawler_key {
  1 $binary_remote_addr;
  0 "";
}

limit_req_zone $tatil_bad_bot_key zone=bad_bot_limit:10m rate=1r/s;
limit_req_zone $tatil_meta_crawler_key zone=meta_crawl_limit:10m rate=6r/s;
'''

if "upstream tatil_villa_app" not in text:
    raise SystemExit("upstream tatil_villa_app bulunamadı")

text = text.replace(
    "upstream tatil_villa_app {\n  server 127.0.0.1:3000;\n  keepalive 64;\n}\n",
    "upstream tatil_villa_app {\n  server 127.0.0.1:3000;\n  keepalive 64;\n}\n" + inject_http,
    1,
)

worker_locations = '''
  location ^~ /api/webhooks/ {
    proxy_pass http://tatil_villa_worker;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
    proxy_read_timeout 120s;
    proxy_send_timeout 120s;
    proxy_connect_timeout 10s;
  }

  location ^~ /api/cron/ {
    allow 127.0.0.1;
    allow ::1;
    deny all;
    proxy_pass http://tatil_villa_worker;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
    proxy_read_timeout 900s;
    proxy_send_timeout 900s;
    proxy_connect_timeout 10s;
  }

'''

# HTTPS public/admin bloklarında ilk location'dan önce worker yollarını ekle
needle = "  location /uploads/ {"
count = text.count(needle)
if count < 1:
    raise SystemExit("location /uploads/ bulunamadı")
text = text.replace(needle, worker_locations + needle)

crawl_guard = '''    if ($tatil_bad_bot) {
      return 403;
    }
    limit_req zone=bad_bot_limit burst=3 nodelay;
    limit_req zone=meta_crawl_limit burst=20 nodelay;
'''

# Public HTML proxy location'larına crawler koruması
old_loc = """  location / {
    proxy_pass http://tatil_villa_app;
"""
new_loc = """  location / {
""" + crawl_guard + """    proxy_pass http://tatil_villa_app;
"""
if old_loc not in text:
    raise SystemExit("public location / bloğu bulunamadı")
text = text.replace(old_loc, new_loc)

path.write_text(text, encoding="utf-8")
print("    nginx yaması yazıldı")
PY

nginx -t
systemctl reload nginx
echo "==> İzolasyon uygulandı"
curl -s -o /dev/null -w "web3000 %{http_code}\n" -m 15 -H "Host: www.tatildeyiz.com.tr" http://127.0.0.1:3000/ || true
curl -s -o /dev/null -w "worker3002 %{http_code}\n" -m 15 -H "Host: bont.tatildeyiz.com.tr" http://127.0.0.1:3002/admin/login || true
