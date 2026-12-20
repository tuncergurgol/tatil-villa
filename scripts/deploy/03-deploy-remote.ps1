# Local Windows -> production deploy
# Kullanim (proje kokunden):
#   .\scripts\deploy\03-deploy-remote.ps1
# Opsiyonel:
#   .\scripts\deploy\03-deploy-remote.ps1 -Branch cursor/booking-quick-filters-ui

param(
  [string]$HostName = "185.184.210.96",
  [string]$TailscaleHost = "tatildeyiz-app",
  [string]$User = "root",
  [string]$RemoteApp = "/var/www/tatil-villa",
  [string]$IdentityFile = "$env:USERPROFILE\.ssh\tatildeyiz_deploy",
  [string]$Branch = "cursor/booking-quick-filters-ui"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $IdentityFile)) {
  throw "SSH key bulunamadi: $IdentityFile"
}

$sshArgs = @(
  "-i", $IdentityFile,
  "-o", "IdentitiesOnly=yes",
  "-o", "StrictHostKeyChecking=accept-new"
)

# Public port 22 yalnizca izinli IP'lere acik; disaridayken Tailscale SSH kullanilir.
& ssh @sshArgs -o BatchMode=yes -o ConnectTimeout=8 "${User}@${HostName}" "true" 2>$null
if ($LASTEXITCODE -eq 0) {
  $Target = "${User}@${HostName}"
} else {
  Write-Host "==> $HostName erisilemedi, Tailscale ($TailscaleHost) deneniyor"
  $Target = "${User}@${TailscaleHost}"
}

Write-Host "==> Deploy: ${Target}:$RemoteApp (BRANCH=$Branch)"
& ssh @sshArgs $Target "cd $RemoteApp && BRANCH='$Branch' bash scripts/deploy/02-deploy-update.sh"
if ($LASTEXITCODE -ne 0) {
  throw "Deploy basarisiz (exit=$LASTEXITCODE)"
}
Write-Host "==> Deploy tamam"
