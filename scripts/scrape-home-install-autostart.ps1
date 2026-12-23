# EXTERNAL_SCRAPE_PROXY oturum acilinca + her 10 dk + Startup klasoru.
#   powershell -ExecutionPolicy Bypass -File scripts/scrape-home-install-autostart.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$ensure = Join-Path $root "scripts\scrape-home-ensure.ps1"
$taskName = "TatildeyizScrapeProxy"
$startupDir = [Environment]::GetFolderPath("Startup")
$shortcutPath = Join-Path $startupDir "Tatildeyiz Scrape Proxy.lnk"

if (-not (Test-Path $ensure)) {
  throw "Bulunamadi: $ensure"
}

$action = New-ScheduledTaskAction `
  -Execute "powershell.exe" `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$ensure`"" `
  -WorkingDirectory $root

$triggerLogon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$triggerLogon.Delay = "PT20S"

$triggerRepeat = New-ScheduledTaskTrigger `
  -Once `
  -At ((Get-Date).Date) `
  -RepetitionInterval (New-TimeSpan -Minutes 10) `
  -RepetitionDuration (New-TimeSpan -Days 3650)

$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 5)

$principal = New-ScheduledTaskPrincipal `
  -UserId $env:USERNAME `
  -LogonType Interactive `
  -RunLevel Limited

$w = New-Object -ComObject WScript.Shell
$lnk = $w.CreateShortcut($shortcutPath)
$lnk.TargetPath = "powershell.exe"
$lnk.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$ensure`""
$lnk.WorkingDirectory = $root
$lnk.WindowStyle = 7
$lnk.Description = "Tatildeyiz EXTERNAL_SCRAPE_PROXY"
$lnk.Save()
Write-Host "Startup: $shortcutPath"

Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue

$triggers = @($triggerLogon, $triggerRepeat)
Register-ScheduledTask `
  -TaskName $taskName `
  -Action $action `
  -Trigger $triggers `
  -Settings $settings `
  -Principal $principal `
  -Description "Ev IP EXTERNAL_SCRAPE_PROXY (127.0.0.1:18888 + reverse SSH). Production hepsivilla/villavillam scrape tüneli." `
  -Force | Out-Null

Write-Host "Gorev: $taskName"
Write-Host "Startup: $shortcutPath"
Get-ScheduledTask -TaskName $taskName | Select-Object TaskName, State | Format-List
Get-ScheduledTask -TaskName $taskName | Get-ScheduledTaskInfo | Format-List LastRunTime, LastTaskResult, NextRunTime
