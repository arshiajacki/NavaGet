# Installs for the current user only: no admin rights, nothing outside the user's profile and HKCU.
param([string]$InstallRoot = (Join-Path $env:LOCALAPPDATA 'SmartVideoDownloader'), [string]$RegistryRoot = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts', [string]$FirefoxRegistryRoot = 'HKCU:\Software\Mozilla\NativeMessagingHosts')
$ErrorActionPreference = 'Stop'
$source = Split-Path $PSScriptRoot -Parent
$hostName = 'com.smart.video_downloader'

# An open browser keeps the helper running, and Windows cannot overwrite a running program.
$binDir = (Join-Path $InstallRoot 'bin') + '\'
$running = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($binDir, [StringComparison]::OrdinalIgnoreCase) })
if ($running.Count) {
    Write-Host 'Stopping the running helper so it can be updated. A download in progress stops; start it again to continue it.'
    $running | Stop-Process -Force
    $running | ForEach-Object { [void]$_.WaitForExit(5000) }
}

foreach ($item in 'bin', 'host', 'plugins', 'extension') {
    $from = Join-Path $source $item
    if (-not (Test-Path -LiteralPath $from)) { throw "Missing folder in the package: $item" }
    # Kept in place rather than replaced as a folder: Chrome holds the unpacked extension path across updates.
    [void][IO.Directory]::CreateDirectory((Join-Path $InstallRoot $item))
    Copy-Item -Path (Join-Path $from '*') -Destination (Join-Path $InstallRoot $item) -Recurse -Force
}

$extensionId = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'extension-id.txt') -Raw).Trim()
if ($extensionId -notmatch '^[a-p]{32}$') { throw "Bad extension id: $extensionId" }

$manifestPath = Join-Path $InstallRoot "$hostName.json"
$manifest = [ordered]@{
    name = $hostName
    description = 'NavaGet helper'
    path = (Join-Path $InstallRoot 'host\host.bat')
    type = 'stdio'
    allowed_origins = @("chrome-extension://$extensionId/")
}
[IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))

$key = Join-Path $RegistryRoot $hostName
[void](New-Item -Path $key -Force)
Set-ItemProperty -LiteralPath $key -Name '(default)' -Value $manifestPath

# Firefox wants add-on ids under a different field, so it gets its own manifest for the same helper.
$firefoxId = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'firefox-id.txt') -Raw).Trim()
$firefoxManifestPath = Join-Path $InstallRoot "$hostName.firefox.json"
$firefoxManifest = [ordered]@{
    name = $hostName
    description = 'NavaGet helper'
    path = (Join-Path $InstallRoot 'host\host.bat')
    type = 'stdio'
    allowed_extensions = @($firefoxId)
}
[IO.File]::WriteAllText($firefoxManifestPath, ($firefoxManifest | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
$firefoxKey = Join-Path $FirefoxRegistryRoot $hostName
[void](New-Item -Path $firefoxKey -Force)
Set-ItemProperty -LiteralPath $firefoxKey -Name '(default)' -Value $firefoxManifestPath

Write-Output ''
$xpi = Join-Path $source 'NavaGet-firefox.xpi'
if (Test-Path -LiteralPath $xpi) {
    Write-Output 'For Firefox: drag this file into a Firefox window and click Add:'
    Write-Output "     $xpi"
    Write-Output ''
}
Write-Output 'Helper installed. One step left, in Chrome:'
Write-Output '  1. Open chrome://extensions'
Write-Output '  2. Turn on Developer mode (top corner)'
Write-Output '  3. Click "Load unpacked" and choose this folder:'
Write-Output "     $(Join-Path $InstallRoot 'extension')"
Write-Output ''
Write-Output 'Do not delete that folder: Chrome loads the extension from it.'
