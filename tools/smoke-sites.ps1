# Reads metadata (no download) for one public URL per site, reports what works, and saves trimmed fixtures.
param(
    [string]$YtDlp = "$env:LOCALAPPDATA\Microsoft\WinGet\Links\yt-dlp.exe",
    [string]$FixtureDir = (Join-Path $PSScriptRoot '..\tests\fixtures'),
    [string[]]$Only = @()
)
$ErrorActionPreference = 'Stop'
$Only = @($Only | ForEach-Object { $_ -split ',' })

# route: proxy = inherit system/env proxy, direct = --proxy "".
$sites = @(
    @{ id='youtube';     url='https://www.youtube.com/watch?v=jNQXAC9IVRw'; route='proxy' }
    @{ id='instagram';   url='https://www.instagram.com/reel/CDUMkliABpa/'; route='proxy' }
    @{ id='tiktok';      url='https://www.tiktok.com/@leenabhushan/video/6748451240264420610'; route='proxy' }
    @{ id='facebook';    url='https://www.facebook.com/facebook/videos/10153231379946729/'; route='proxy' }
    @{ id='twitter';     url='https://x.com/SpaceX/status/1751408692895895842'; route='proxy' }
    @{ id='reddit';      url='https://www.reddit.com/r/videos/comments/6rrwyj/that_small_heart_attack/'; route='proxy' }
    @{ id='twitch';      url='https://www.twitch.tv/monstercat'; route='proxy' }
    @{ id='kick';        url='https://kick.com/xqc'; route='proxy' }
    @{ id='vimeo';       url='https://vimeo.com/76979871'; route='proxy' }
    @{ id='dailymotion'; url='https://www.dailymotion.com/video/x5kesuj'; route='proxy' }
    @{ id='aparat';      url='https://www.aparat.com/v/psn5l31'; route='direct' }
    @{ id='telewebion';  url='https://telewebion.com/episode/0x1b3139c'; route='direct' }
)

function Invoke-Meta([string]$Url, [string]$Route, [bool]$Cookies) {
    $args2 = @('--ignore-config','--no-playlist','--socket-timeout','20','-J','--plugin-dirs',('"' + (Join-Path $PSScriptRoot '..\plugins') + '"'))
    if ($Route -eq 'direct') { $args2 += @('--proxy','""') }
    if ($Cookies) { $args2 += @('--cookies-from-browser','firefox') }
    $args2 += @('--', $Url)
    $psi = New-Object Diagnostics.ProcessStartInfo
    $psi.FileName = $YtDlp
    $psi.Arguments = ($args2 -join ' ')
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    $p = [Diagnostics.Process]::Start($psi)
    $out = $p.StandardOutput.ReadToEndAsync()
    $err = $p.StandardError.ReadToEndAsync()
    if (-not $p.WaitForExit(120000)) { & taskkill /T /F /PID $p.Id 2>$null | Out-Null; return @{ ok=$false; err='TIMEOUT'; json=$null } }
    $p.WaitForExit()
    $text = $out.Result
    @{ ok = ($p.ExitCode -eq 0 -and $text.Trim().StartsWith('{')); err = $err.Result; json = $text }
}

function Save-Fixture([string]$Id, $Info) {
    $keep = 'format_id','ext','protocol','vcodec','acodec','width','height','fps','tbr','abr','filesize','filesize_approx','language','format_note','has_drm'
    $trim = [ordered]@{ title=$Info.title; id=$Info.id; duration=$Info.duration; is_live=$Info.is_live
        formats = @($Info.formats | ForEach-Object { $f=$_; $o=[ordered]@{}; foreach ($k in $keep) { $o[$k]=$f.$k }; [pscustomobject]$o }) }
    New-Item -ItemType Directory -Force $FixtureDir | Out-Null
    $trim | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $FixtureDir "$Id.json") -Encoding UTF8
}

foreach ($s in $sites) {
    if ($Only.Count -and $Only -notcontains $s.id) { continue }
    $r = Invoke-Meta $s.url $s.route $false
    $how = "$($s.route), no cookies"
    if (-not $r.ok -and $r.err -match 'Sign in|log ?in|cookies|rate-limit|authentication') {
        $r2 = Invoke-Meta $s.url $s.route $true
        $how = "$($s.route), firefox cookies"
        if ($r2.ok -or $r2.err) { $r = $r2 }
    }
    if ($r.ok) {
        $info = $r.json | ConvertFrom-Json
        Save-Fixture $s.id $info
        $fm = @($info.formats)
        '{0,-12} OK   [{1}] formats={2} ext={3} proto={4} maxH={5} live={6}' -f $s.id, $how, $fm.Count,
            (($fm.ext | Sort-Object -Unique) -join ','), (($fm.protocol | Sort-Object -Unique) -join ','),
            (($fm.height | Measure-Object -Maximum).Maximum), $info.is_live
    } else {
        $line = (($r.err -split "`n") | Where-Object { $_ -match '^ERROR' } | Select-Object -First 1)
        if (-not $line) { $line = $r.err }
        if ($line.Length -gt 170) { $line = $line.Substring(0,170) }
        '{0,-12} FAIL [{1}] {2}' -f $s.id, $how, $line.Trim()
    }
}
'smoke finished'
