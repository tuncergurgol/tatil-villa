#!/usr/bin/env bash
# SSH (22/tcp) yalnizca izinli kaynak IP'lerden acilir.
# Calistirma: bash scripts/deploy/restrict-ssh-allowlist.sh
set -euo pipefail

ALLOW_IPS=(
  "81.8.43.189"
  "46.1.55.73"
  "88.230.215.92"
)

if [[ "$(id -u)" -ne 0 ]]; then
  echo "root olarak calistirin" >&2
  exit 1
fi

if ! command -v ufw >/dev/null 2>&1; then
  echo "ufw yok" >&2
  exit 1
fi

for ip in "${ALLOW_IPS[@]}"; do
  ufw allow from "$ip" to any port 22 proto tcp comment 'SSH allow'
done

if command -v fail2ban-client >/dev/null 2>&1; then
  cat > /etc/fail2ban/jail.d/ssh-allowlist.local <<EOF
[DEFAULT]
ignoreip = 127.0.0.1/8 ::1 ${ALLOW_IPS[*]}
EOF
  fail2ban-client reload || systemctl restart fail2ban
  for ip in "${ALLOW_IPS[@]}"; do
    fail2ban-client set sshd unbanip "$ip" >/dev/null 2>&1 || true
  done
fi

# Genel OpenSSH kurallarini (IPv4/IPv6 Anywhere) kaldir; 80/443 dokunulmaz.
while true; do
  num="$(ufw status numbered | awk '/OpenSSH/ && /Anywhere/ { if (match($0, /\[[[:space:]]*[0-9]+\]/)) { s=substr($0, RSTART, RLENGTH); gsub(/[^0-9]/, "", s); print s; exit } }')"
  if [[ -z "${num}" ]]; then
    break
  fi
  ufw --force delete "$num"
done

ufw status numbered
echo "SSH allowlist uygulandi: ${ALLOW_IPS[*]}"
