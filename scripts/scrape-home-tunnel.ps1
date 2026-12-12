# Ev IP scrape tüneli:
# 1) Bu makinede scrape-home-proxy (18888) çalışıyor olmalı
# 2) Bu script sunucuya reverse SSH açar: sunucu 127.0.0.1:18888 -> ev proxy
#
# Kullanım: powershell -ExecutionPolicy Bypass -File scripts/scrape-home-tunnel.ps1

$ErrorActionPreference = "Stop"
$key = Join-Path $env:USERPROFILE ".ssh\tatildeyiz_deploy"
$hostName = "185.184.210.96"
$localPort = 18888
$remotePort = 18888

Write-Host "Reverse tünel: root@${hostName}:$remotePort -> 127.0.0.1:$localPort"
Write-Host "Durdurmak için Ctrl+C. Bu pencere açık kalmalı."

& ssh -i $key -o IdentitiesOnly=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes -N -R "127.0.0.1:${remotePort}:127.0.0.1:${localPort}" "root@${hostName}"
