# Talks to the installed helper the way Chrome does: finds it through the registry and sends framed messages.
param([string]$SampleInstagramUrl, [string]$OutDir)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'native-messaging.ps1')
[Console]::InputEncoding = New-Object Text.UTF8Encoding($false)
[Console]::OutputEncoding = [Text.Encoding]::UTF8

$manifestPath = (Get-Item -LiteralPath 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.smart.video_downloader').GetValue('')
"registry -> $manifestPath"
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
"host -> $($manifest.path)"
"origin -> $($manifest.allowed_origins[0])"
$bin = Join-Path (Split-Path (Split-Path $manifest.path -Parent) -Parent) 'bin'
Get-ChildItem -LiteralPath $bin | ForEach-Object { '{0} {1:N0} MB' -f $_.Name, ($_.Length / 1MB) }
"yt-dlp version: $(& (Join-Path $bin 'yt-dlp.exe') --version)"

$psi = New-Object Diagnostics.ProcessStartInfo
$psi.FileName = $manifest.path
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$psi.RedirectStandardInput = $true
$psi.RedirectStandardOutput = $true
$psi.EnvironmentVariables['SVD_NOUPDATE'] = '1'
$h = [Diagnostics.Process]::Start($psi)
function Ask($M) {
    Write-NativeMessage $h.StandardInput.BaseStream $M
    while ($true) {
        $r = Read-NativeMessage $h.StandardOutput.BaseStream
        if ($r.id -eq $M.id) { return $r }
    }
}
try {
    $r = Ask ([pscustomobject]@{ id = 'p'; cmd = 'ping' })
    "ping -> version $($r.version), yt-dlp found: $($r.ytdlp)"
    $r = Ask ([pscustomobject]@{ id = 'd'; cmd = 'defaultFolder' })
    "default folder -> $($r.path)"
    $r = Ask ([pscustomobject]@{ id = 'fp'; cmd = 'findPorts' })
    "ports found -> $((@($r.ports) | ForEach-Object { "$($_.port) $($_.scheme)" }) -join ', ')"
    $r = Ask ([pscustomobject]@{ id = 't'; cmd = 'testProxy'; proxy = 'socks5://127.0.0.1:10808' })
    "proxy test 10808 -> ok=$($r.ok) scheme=$($r.scheme)"
    $r = Ask ([pscustomobject]@{ id = 'a'; cmd = 'formats'; url = 'https://www.aparat.com/v/psn5l31'; proxy = '' })
    "aparat -> $($r.type) $($r.code) rows=$(@($r.rows).Count) route via plugin: $($r.title)"
    $r = Ask ([pscustomobject]@{ id = 'dm'; cmd = 'formats'; url = 'https://www.dailymotion.com/video/x5kesuj'; proxy = 'socks5h://127.0.0.1:10808' })
    "dailymotion via socks5h -> $($r.type) $($r.code) rows=$(@($r.rows).Count)"
    $r = Ask ([pscustomobject]@{ id = 'bad'; cmd = 'formats'; url = 'https://www.dailymotion.com/video/x5kesuj'; proxy = 'socks5h://127.0.0.1:1' })
    "wrong proxy port -> $($r.type) code=$($r.code)"
    if ($SampleInstagramUrl) {
        $r = Ask ([pscustomobject]@{ id = 'ig'; cmd = 'formats'; url = $SampleInstagramUrl })
        "instagram -> $($r.type) $($r.code)"
        @($r.rows) | ForEach-Object { '  {0,-6} {1,-5} {2,-5} {3:N1} MB' -f $_.quality, $_.ext, $_.tag, ($_.sizeBytes / 1MB) }
        if ($r.type -eq 'formats' -and $OutDir) {
            $row = @($r.rows | Where-Object { $_.ext -eq 'MP4' })[-1]
            $d = Ask ([pscustomobject]@{ id = 'igd'; cmd = 'download'; url = $SampleInstagramUrl; rowId = $row.id; outDir = $OutDir })
            while ($d.type -eq 'progress') { $d = Read-NativeMessage $h.StandardOutput.BaseStream }
            "instagram download $($row.quality) -> $($d.type) $($d.code) $($d.file)"
            if ($d.file) { & (Join-Path $bin 'ffprobe.exe') -v error -show_entries 'stream=codec_type,codec_name' -of csv=p=0 $d.file }
        }
    }
} finally {
    $h.StandardInput.Close()
    [void]$h.WaitForExit(8000)
}
