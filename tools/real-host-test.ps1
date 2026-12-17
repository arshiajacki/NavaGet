# Drives the host with the REAL yt-dlp against live sites. Needs network; downloads real files into -OutDir.
param([Parameter(Mandatory = $true)][string]$OutDir, [string]$KickUrl = 'https://kick.com/xqc', [string]$AparatUrl = 'https://www.aparat.com/v/psn5l31')
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'native-messaging.ps1')
[Console]::InputEncoding = New-Object Text.UTF8Encoding($false)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[void][IO.Directory]::CreateDirectory($OutDir)

$bin = Join-Path $OutDir 'bin'
[void][IO.Directory]::CreateDirectory($bin)
foreach ($t in 'ffmpeg', 'ffprobe', 'deno', 'yt-dlp') {
    $src = Get-Item (Get-Command $t).Source
    if ($src.LinkType -eq 'SymbolicLink') { $src = Get-Item $src.Target }
    $dst = Join-Path $bin "$t.exe"
    if (-not (Test-Path -LiteralPath $dst)) { [void](New-Item -ItemType HardLink -Path $dst -Value $src.FullName) }
}

$psi = New-Object Diagnostics.ProcessStartInfo
$psi.FileName = (Join-Path $PSScriptRoot '..\host\host.bat')
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$psi.RedirectStandardInput = $true
$psi.RedirectStandardOutput = $true
$psi.EnvironmentVariables['SVD_BIN'] = $bin
$psi.EnvironmentVariables['SVD_YTDLP'] = (Join-Path $bin 'yt-dlp.exe')
$psi.EnvironmentVariables['SVD_NOUPDATE'] = '1'
$h = [Diagnostics.Process]::Start($psi)

function Send-Msg($M) { Write-NativeMessage $h.StandardInput.BaseStream $M }
function Read-Msg { Read-NativeMessage $h.StandardOutput.BaseStream }
function Wait-For([string]$Id, [string[]]$Types, [scriptblock]$OnMsg = $null) {
    while ($true) {
        $m = Read-Msg
        if ($null -eq $m) { throw 'host closed' }
        if ($m.id -ne $Id) { continue }
        if ($OnMsg) { & $OnMsg $m }
        if ($Types -contains $m.type) { return $m }
    }
}
function Show-Rows($F) { @($F.rows) | ForEach-Object { '  {0,-4} {1,-6} {2,-5} {3,-5} live={4} size={5}' -f $_.id, $_.quality, $_.ext, $_.tag, $_.live, $_.sizeBytes } }

try {
    Write-Output '=== aparat formats (direct)'
    Send-Msg ([pscustomobject]@{ id = 'a1'; cmd = 'formats'; url = $AparatUrl; proxy = '' })
    $f = Wait-For 'a1' @('formats', 'error')
    if ($f.type -eq 'error') { Write-Output "ERROR $($f.code) $($f.detail)" } else {
        Write-Output "title=$($f.title) dur=$($f.duration)"
        Show-Rows $f
        $row = @($f.rows | Where-Object { $_.quality -eq '144p' -and $_.ext -eq 'MP4' })[0]
        $script:n = 0
        Send-Msg ([pscustomobject]@{ id = 'a2'; cmd = 'download'; url = $AparatUrl; rowId = $row.id; outDir = $OutDir; proxy = '' })
        $d = Wait-For 'a2' @('done', 'error') { param($m) if ($m.type -eq 'progress') { $script:n++; if ($script:n % 8 -eq 1) { Write-Output "  pct=$($m.pct) speed=$($m.speed) eta=$($m.eta)" } } }
        Write-Output "first download: $($d.type) $($d.code) file=$($d.file) exists=$(if ($d.file) { Test-Path -LiteralPath $d.file })"
        Send-Msg ([pscustomobject]@{ id = 'a3'; cmd = 'download'; url = $AparatUrl; rowId = $row.id; outDir = $OutDir; proxy = '' })
        $d2 = Wait-For 'a3' @('done', 'error')
        Write-Output "second download (already there): $($d2.type) same=$($d2.file -eq $d.file)"
        $mkv = @($f.rows | Where-Object { $_.quality -eq '144p' -and $_.ext -eq 'MKV' })[0]
        Send-Msg ([pscustomobject]@{ id = 'a4'; cmd = 'download'; url = $AparatUrl; rowId = $mkv.id; outDir = $OutDir; proxy = '' })
        $d3 = Wait-For 'a4' @('done', 'error')
        Write-Output "mkv: $($d3.type) $($d3.code) file=$($d3.file)"
    }

    Write-Output '=== kick live'
    Send-Msg ([pscustomobject]@{ id = 'k1'; cmd = 'formats'; url = $KickUrl })
    $k = Wait-For 'k1' @('formats', 'error')
    if ($k.type -eq 'error') { Write-Output "ERROR $($k.code) $($k.detail)" } else {
        Write-Output "live=$($k.live)"
        Show-Rows $k
        $row = @($k.rows)[-1]
        Send-Msg ([pscustomobject]@{ id = 'k2'; cmd = 'download'; url = $KickUrl; rowId = $row.id; outDir = $OutDir })
        # Live HLS goes through ffmpeg, which reports no progress, so stop by the clock instead of on a message.
        Start-Sleep -Seconds 30
        Send-Msg ([pscustomobject]@{ id = 'k3'; cmd = 'stopLive'; target = 'k2' })
        $m = Wait-For 'k2' @('done', 'error') { param($x) if ($x.stage) { Write-Output "  stage=$($x.stage)" } }
        Write-Output "live end: $($m.type) $($m.code) $($m.detail) file=$($m.file)"
        if ($m.file) { & (Join-Path $bin 'ffprobe.exe') -v error -show_entries 'format=duration,size:stream=codec_type,codec_name' -of csv=p=0 $m.file }
    }
} finally {
    if (-not $h.HasExited) { $h.StandardInput.Close(); [void]$h.WaitForExit(8000) }
    Write-Output '=== files'
    Get-ChildItem -LiteralPath $OutDir -File | ForEach-Object { '{0} {1:N1} MB' -f $_.Name, ($_.Length / 1MB) }
}
