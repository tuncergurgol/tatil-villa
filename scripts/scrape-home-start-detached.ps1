# Ev proxy + SSH tünelini ajan terminaline bağlı olmadan başlatır.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# Eski süreçleri temizle (aynı port / tünel)
Get-CimInstance Win32_Process |
  Where-Object {
    $_.CommandLine -and (
      $_.CommandLine -like "*scrape-home-proxy.mjs*" -or
      $_.CommandLine -like "*scrape-home-tunnel.ps1*"
    )
  } |
  ForEach-Object {
    try { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } catch {}
  }

Start-Sleep -Seconds 1

# Sunucudaki stale reverse port
ssh -i "$env:USERPROFILE\.ssh\tatildeyiz_deploy" -o IdentitiesOnly=yes -o ConnectTimeout=10 root@185.184.210.96 "fuser -k 18888/tcp 2>/dev/null || true" | Out-Null

Start-Process -FilePath "node" -ArgumentList "scripts/scrape-home-proxy.mjs" -WorkingDirectory $root -WindowStyle Minimized
Start-Sleep -Seconds 1
Start-Process -FilePath "powershell" -ArgumentList @(
  "-NoProfile",
  "-ExecutionPolicy", "Bypass",
  "-File", (Join-Path $root "scripts\scrape-home-tunnel.ps1")
) -WorkingDirectory $root -WindowStyle Minimized

Write-Host "Detached: scrape-home-proxy + scrape-home-tunnel baslatildi."
