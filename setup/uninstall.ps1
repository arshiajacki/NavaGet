# Removes the helper for this user. The extension itself is removed from the browser's extensions page.
param([string]$InstallRoot = (Join-Path $env:LOCALAPPDATA 'SmartVideoDownloader'), [string]$RegistryRoot = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts', [string]$FirefoxRegistryRoot = 'HKCU:\Software\Mozilla\NativeMessagingHosts')
foreach ($root in $RegistryRoot, $FirefoxRegistryRoot) {
    $key = Join-Path $root 'com.smart.video_downloader'
    if (Test-Path -LiteralPath $key) { Remove-Item -LiteralPath $key -Recurse -Force }
}
if ((Split-Path $InstallRoot -Leaf) -eq 'SmartVideoDownloader' -and (Test-Path -LiteralPath $InstallRoot)) { Remove-Item -LiteralPath $InstallRoot -Recurse -Force }
Write-Output 'Removed. Now remove the extension at chrome://extensions or about:addons.'
