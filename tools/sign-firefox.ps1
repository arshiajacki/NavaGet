# Asks Mozilla to sign the Firefox build, which Firefox requires before it keeps an add-on after a restart.
# Needs an addons.mozilla.org account and an API key from https://addons.mozilla.org/developers/addon/api/key/
# Unlisted means it gets no public page; the signed file is passed around by hand. Each signing needs a new version number.
# Running it again for a version Mozilla already has fetches that signed file instead, for when the connection dropped.
param([string]$ApiKey = $env:WEB_EXT_API_KEY, [string]$ApiSecret = $env:WEB_EXT_API_SECRET)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$source = Join-Path $root 'dist\firefox-extension'
$target = Join-Path $root 'firefox\NavaGet-firefox.xpi'
if (-not (Test-Path -LiteralPath (Join-Path $source 'manifest.json'))) { throw 'Run tools\build.ps1 first.' }
$version = (Get-Content -LiteralPath (Join-Path $source 'manifest.json') -Raw | ConvertFrom-Json).version
$addonId = (Get-Content -LiteralPath (Join-Path $root 'setup\firefox-id.txt') -Raw).Trim()
if (-not $ApiKey) { $ApiKey = Read-Host 'JWT issuer (API key)' }
if (-not $ApiSecret) {
    $secure = Read-Host 'JWT secret (API secret)' -AsSecureString
    $ApiSecret = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
}
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# addons.mozilla.org API login: a JWT signed with the API secret, valid for one minute.
function New-AmoToken {
    $b64 = { param([byte[]]$Bytes) [Convert]::ToBase64String($Bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_') }
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    $head = & $b64 ([Text.Encoding]::UTF8.GetBytes('{"alg":"HS256","typ":"JWT"}'))
    $claims = [ordered]@{ iss = $ApiKey; jti = [Guid]::NewGuid().ToString(); iat = $now; exp = $now + 60 }
    $body = & $b64 ([Text.Encoding]::UTF8.GetBytes(($claims | ConvertTo-Json -Compress)))
    $hmac = New-Object Security.Cryptography.HMACSHA256 (, [Text.Encoding]::UTF8.GetBytes($ApiSecret))
    $sig = & $b64 ($hmac.ComputeHash([Text.Encoding]::ASCII.GetBytes("$head.$body")))
    return "$head.$body.$sig"
}

# The signed file of a version Mozilla already has. Returns $false while it is still under review.
function Get-SignedFromMozilla {
    $v = Invoke-RestMethod -Uri "https://addons.mozilla.org/api/v5/addons/addon/$addonId/versions/$version/" -Headers @{ Authorization = "JWT $(New-AmoToken)" }
    if ($v.file.status -ne 'public' -or -not $v.file.url) {
        Write-Output "Mozilla has version $version but has not finished signing it (status: $($v.file.status)). Run this again in a few minutes."
        return $false
    }
    Invoke-WebRequest -Uri $v.file.url -Headers @{ Authorization = "JWT $(New-AmoToken)" } -OutFile $target -UseBasicParsing
    return $true
}

# Through the environment, so the secret stays out of the process list.
$env:WEB_EXT_API_KEY = $ApiKey
$env:WEB_EXT_API_SECRET = $ApiSecret
# Node ignores the Windows proxy unless told, so behind a VPN app's local port the upload dies with "fetch failed".
$amo = [Uri]'https://addons.mozilla.org/'
$proxy = [Net.WebRequest]::GetSystemWebProxy().GetProxy($amo)
if ($proxy -and $proxy -ne $amo) { $env:HTTPS_PROXY = $proxy.AbsoluteUri; $env:NODE_USE_ENV_PROXY = '1' }
$out = Join-Path $env:TEMP "svd-signed-$([Guid]::NewGuid().ToString('N'))"
& npx --yes web-ext@10.8.0 sign --channel=unlisted --source-dir $source --artifacts-dir $out --no-config-discovery
if ($LASTEXITCODE -eq 0) {
    $xpi = Get-ChildItem -LiteralPath $out -Filter '*.xpi' | Select-Object -First 1
    Copy-Item -LiteralPath $xpi.FullName -Destination $target -Force
} else {
    # The upload often gets through even when the wait for approval loses its connection; then the file is fetched.
    Write-Output ''
    Write-Output "Checking whether Mozilla already has version $version..."
    $got = $false
    try { $got = Get-SignedFromMozilla } catch { Write-Output "Mozilla has no version $version, or it could not be reached: $($_.Exception.Message)" }
    if (-not $got) { if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Recurse -Force }; exit 1 }
}
if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Recurse -Force }
Write-Output 'Signed. Building the package with it...'
& (Join-Path $PSScriptRoot 'build.ps1')
Write-Output ''
Write-Output 'Done. Drag this file into a Firefox window and click Add:'
Write-Output "  $(Join-Path $root 'dist\NavaGet\NavaGet-firefox.xpi')"
