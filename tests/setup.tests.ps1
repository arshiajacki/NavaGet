# Run with: powershell.exe -NoProfile -ExecutionPolicy Bypass -File tests\setup.tests.ps1 -WorkDir <empty temp dir>
param([Parameter(Mandatory = $true)][string]$WorkDir)
$ErrorActionPreference = 'Stop'
$script:fails = 0; $script:count = 0
function Check([string]$Name, [bool]$Ok, $Detail = '') { $script:count++; if (-not $Ok) { $script:fails++; Write-Output "FAIL $Name $Detail" } }
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

# A small package without the big binaries.
$pkg = Join-Path $WorkDir 'pkg'
foreach ($i in 'bin', 'host', 'plugins\svd', 'extension', 'setup') { [void][IO.Directory]::CreateDirectory((Join-Path $pkg $i)) }
Set-Content (Join-Path $pkg 'bin\yt-dlp.exe') 'x'
Copy-Item (Join-Path $root 'host\*') (Join-Path $pkg 'host') -Recurse
Copy-Item (Join-Path $root 'extension\*') (Join-Path $pkg 'extension') -Recurse
Copy-Item (Join-Path $root 'setup\setup.ps1'), (Join-Path $root 'setup\uninstall.ps1'), (Join-Path $root 'setup\extension-id.txt'), (Join-Path $root 'setup\firefox-id.txt') (Join-Path $pkg 'setup')

$install = Join-Path $WorkDir 'SmartVideoDownloader'
$reg = 'HKCU:\Software\SvdSetupTest'
$ffReg = 'HKCU:\Software\SvdSetupTestFirefox'
try {
    & (Join-Path $pkg 'setup\setup.ps1') -InstallRoot $install -RegistryRoot $reg -FirefoxRegistryRoot $ffReg | Out-Null
    $hostManifestPath = Join-Path $install 'com.smart.video_downloader.json'
    $hostManifest = Get-Content $hostManifestPath -Raw | ConvertFrom-Json
    $id = (Get-Content (Join-Path $root 'setup\extension-id.txt') -Raw).Trim()
    Check 'id format' ($id -cmatch '^[a-p]{32}$') $id
    Check 'allowed origin' ($hostManifest.allowed_origins[0] -ceq "chrome-extension://$id/") $hostManifest.allowed_origins[0]
    Check 'host path exists' (Test-Path -LiteralPath $hostManifest.path) $hostManifest.path
    Check 'no bom in host manifest' ([IO.File]::ReadAllBytes($hostManifestPath)[0] -eq [byte][char]'{')
    $val = (Get-Item -LiteralPath "$reg\com.smart.video_downloader").GetValue('')
    Check 'registry points to manifest' ($val -ceq $hostManifestPath) "$val"
    $ffPath = (Get-Item -LiteralPath "$ffReg\com.smart.video_downloader").GetValue('')
    $ffManifest = Get-Content $ffPath -Raw | ConvertFrom-Json
    $ffId = (Get-Content (Join-Path $root 'setup\firefox-id.txt') -Raw).Trim()
    Check 'firefox allowed id' ($ffManifest.allowed_extensions[0] -ceq $ffId) $ffManifest.allowed_extensions[0]
    Check 'firefox host name matches its registry key' ($ffManifest.name -ceq 'com.smart.video_downloader') $ffManifest.name
    Check 'firefox and chrome run the same helper' ($ffManifest.path -ceq $hostManifest.path) $ffManifest.path
    Check 'no bom in firefox manifest' ([IO.File]::ReadAllBytes($ffPath)[0] -eq [byte][char]'{')
    $ffExt = Get-Content (Join-Path $root 'firefox\manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    Check 'firefox manifest carries the same id' ($ffExt.browser_specific_settings.gecko.id -ceq $ffId) $ffExt.browser_specific_settings.gecko.id
    Check 'firefox manifest has no chrome key' ($null -eq $ffExt.key)
    Check 'firefox manifest loads background.js last' (@($ffExt.background.scripts)[-1] -ceq 'background.js')
    Check 'extension copied' (Test-Path -LiteralPath (Join-Path $install 'extension\manifest.json'))

    $manifest = Get-Content (Join-Path $root 'extension\manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $idFromKey = (& node (Join-Path $root 'tools\make-identity.mjs')).Trim()
    Check 'id comes from manifest key' ($idFromKey -ceq $id) $idFromKey
    Check 'no aparat-less site list' (@($manifest.host_permissions) -contains '*://*.aparat.com/*')

    & (Join-Path $pkg 'setup\setup.ps1') -InstallRoot $install -RegistryRoot $reg -FirefoxRegistryRoot $ffReg | Out-Null
    Check 'second run keeps working' (Test-Path -LiteralPath (Join-Path $install 'extension\manifest.json'))
    Check 'second run does not nest' (-not (Test-Path -LiteralPath (Join-Path $install 'extension\extension')))

    # An open browser keeps the helper running, and Windows cannot overwrite a running program: updating must still work.
    $busy = Join-Path $install 'bin\yt-dlp.exe'
    Copy-Item -LiteralPath (Join-Path $env:SystemRoot 'System32\PING.EXE') -Destination $busy -Force
    $running = Start-Process -FilePath $busy -ArgumentList '-n', '60', '127.0.0.1' -WindowStyle Hidden -PassThru
    $updated = $true
    try { & (Join-Path $pkg 'setup\setup.ps1') -InstallRoot $install -RegistryRoot $reg -FirefoxRegistryRoot $ffReg | Out-Null } catch { $updated = $false; Write-Output $_ }
    Check 'update while the helper runs' $updated
    Check 'running helper replaced' ((Get-Content -LiteralPath $busy -Raw).Trim() -eq 'x')
    if (-not $running.HasExited) { $running.Kill() }

    & (Join-Path $pkg 'setup\uninstall.ps1') -InstallRoot $install -RegistryRoot $reg -FirefoxRegistryRoot $ffReg | Out-Null
    Check 'uninstall clears registry' (-not (Test-Path -LiteralPath "$reg\com.smart.video_downloader"))
    Check 'uninstall clears firefox registry' (-not (Test-Path -LiteralPath "$ffReg\com.smart.video_downloader"))
    Check 'uninstall clears files' (-not (Test-Path -LiteralPath $install))
} finally {
    foreach ($r in $reg, $ffReg) { if (Test-Path -LiteralPath $r) { Remove-Item -LiteralPath $r -Recurse -Force } }
}
Write-Output "$($script:count - $script:fails)/$($script:count) passed"
if ($script:fails) { exit 1 }
