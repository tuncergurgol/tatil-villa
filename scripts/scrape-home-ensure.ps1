# EXTERNAL_SCRAPE_PROXY: ev proxy + reverse SSH tüneli ayakta değilse başlatır.
# Görev Zamanlayıcı / Startup bu dosyayı çağırır; sağlıklı süreçlere dokunmaz.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$key = Join-Path $env:USERPROFILE ".ssh\tatildeyiz_deploy"
$hostName = "185.184.210.96"
$port = 18888

function Test-PortListening([int]$ListenPort) {
  $hit = Get-NetTCPConnection -LocalPort $ListenPort -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $_.LocalAddress -eq "127.0.0.1" -or $_.LocalAddress -eq "0.0.0.0" }
  return [bool]$hit
}

function Test-ProxyRunning {
  if (Test-PortListening $port) { return $true }
  $procs = Get-CimInstance Win32_Process | Where-Object {
    $_.CommandLine -and ($_.CommandLine -like "*scrape-home-proxy.mjs*")
  }
  return [bool]$procs
}

function Test-TunnelRunning {
  $procs = Get-CimInstance Win32_Process | Where-Object {
    $_.CommandLine -and (
      $_.CommandLine -like "*scrape-home-tunnel.ps1*" -or
      ($_.CommandLine -like "*ssh.exe*" -and $_.CommandLine -like "*18888:127.0.0.1:18888*") -or
      ($_.CommandLine -like "*ssh*" -and $_.CommandLine -like "*-R *18888*")
    )
  }
  return [bool]$procs
}

function Wait-ForNetwork {
  $deadline = (Get-Date).AddMinutes(2)
  while ((Get-Date) -lt $deadline) {
    try {
      $tcp = New-Object System.Net.Sockets.TcpClient
      $iar = $tcp.BeginConnect($hostName, 22, $null, $null)
      $ok = $iar.AsyncWaitHandle.WaitOne(3000, $false)
      if ($ok -and $tcp.Connected) {
        $tcp.Close()
        return $true
      }
      $tcp.Close()
    } catch {
      try { $tcp.Close() } catch {}
    }
    Start-Sleep -Seconds 5
  }
  return $false
}

function Start-HomeProxy {
  Start-Process -FilePath "node" -ArgumentList "scripts/scrape-home-proxy.mjs" `
    -WorkingDirectory $root -WindowStyle Hidden
}

function Start-HomeTunnel {
  if (Test-Path $key) {
    ssh -i $key -o IdentitiesOnly=yes -o ConnectTimeout=10 -o BatchMode=yes `
      "root@$hostName" "fuser -k ${port}/tcp 2>/dev/null || true" | Out-Null
  }
  Start-Process -FilePath "powershell" -ArgumentList @(
    "-NoProfile",
    "-WindowStyle", "Hidden",
    "-ExecutionPolicy", "Bypass",
    "-File", (Join-Path $root "scripts\scrape-home-tunnel.ps1")
  ) -WorkingDirectory $root -WindowStyle Hidden
}

$proxyOk = Test-ProxyRunning
$tunnelOk = Test-TunnelRunning
if ($proxyOk -and $tunnelOk) {
  Write-Host "EXTERNAL_SCRAPE_PROXY zaten ayakta."
  exit 0
}

if (-not (Wait-ForNetwork)) {
  Write-Host "Sunucuya (SSH 22) 2 dk icinde ulasilamadi; sonra tekrar denenecek."
  exit 1
}

if (-not (Test-ProxyRunning)) {
  Start-HomeProxy
  Start-Sleep -Seconds 1
}

if (-not (Test-TunnelRunning)) {
  Start-HomeTunnel
}

Write-Host "EXTERNAL_SCRAPE_PROXY kontrol edildi (proxy/tunnel baslatildi)."
