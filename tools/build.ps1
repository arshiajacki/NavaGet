# Assembles the packages that go to other machines: dist\NavaGet-windows.zip always, and NavaGet-mac.zip and
# NavaGet-linux.zip when their programs are in vendor\mac and vendor\linux (see the project's CLAUDE.md).
param([string]$OutDir = (Join-Path $PSScriptRoot '..\dist'))
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$OutDir = [IO.Path]::GetFullPath($OutDir)
Add-Type -AssemblyName System.IO.Compression.FileSystem

# Firefox only installs a file Mozilla signed, so packages carry the signed file, and this unsigned folder stays out of them.
$firefoxSrc = Join-Path $OutDir 'firefox-extension'
[void][IO.Directory]::CreateDirectory($firefoxSrc)
Copy-Item -Path (Join-Path $root 'extension\*') -Destination $firefoxSrc -Recurse -Force
Copy-Item -LiteralPath (Join-Path $root 'firefox\manifest.json') -Destination $firefoxSrc -Force
$signed = Join-Path $root 'firefox\NavaGet-firefox.xpi'
$signedOk = $false
if (Test-Path -LiteralPath $signed) {
    # A signed file from an older version would give Firefox users old code, so it is left out instead.
    $want = (Get-Content -LiteralPath (Join-Path $root 'firefox\manifest.json') -Raw | ConvertFrom-Json).version
    $xpi = [IO.Compression.ZipFile]::OpenRead($signed)
    try { $have = ((New-Object IO.StreamReader($xpi.GetEntry('manifest.json').Open())).ReadToEnd() | ConvertFrom-Json).version } finally { $xpi.Dispose() }
    $signedOk = $have -eq $want
    if (-not $signedOk) { Write-Warning "Signed Firefox file is version $have, the code is $want. Run tools\sign-firefox.ps1, then build again. The packages have no Firefox file until then." }
}

# The parts every package shares; $Os picks the launcher and setup files that fit it.
function Copy-Common([string]$Pkg, [string]$Os) {
    foreach ($item in 'host', 'plugins', 'extension') {
        $to = Join-Path $Pkg $item
        # Fresh each time, so files deleted from the source do not live on in the package.
        if (Test-Path -LiteralPath $to) { [IO.Directory]::Delete($to, $true) }
        [void][IO.Directory]::CreateDirectory($to)
        Copy-Item -Path (Join-Path $root "$item\*") -Destination $to -Recurse -Force
    }
    $drop = if ($Os -eq 'windows') { 'host.sh' } else { 'host.bat' }
    $other = Join-Path $Pkg "host\$drop"
    if (Test-Path -LiteralPath $other) { [IO.File]::Delete($other) }
    $setupTo = Join-Path $Pkg 'setup'
    [void][IO.Directory]::CreateDirectory($setupTo)
    $setupFiles = if ($Os -eq 'windows') { 'setup.ps1', 'uninstall.ps1' } else { 'uninstall.sh' }
    foreach ($f in @($setupFiles) + 'extension-id.txt', 'firefox-id.txt') { Copy-Item -LiteralPath (Join-Path $root "setup\$f") -Destination $setupTo -Force }
    $starter = if ($Os -eq 'windows') { 'setup.bat' } else { 'setup.sh' }
    Copy-Item -LiteralPath (Join-Path $root "setup\$starter") -Destination $Pkg -Force
    Copy-Item -LiteralPath (Join-Path $root 'README-fa.txt') -Destination $Pkg -Force
    $packed = Join-Path $Pkg 'NavaGet-firefox.xpi'
    if (Test-Path -LiteralPath $packed) { [IO.File]::Delete($packed) }
    if ($signedOk) { Copy-Item -LiteralPath $signed -Destination $Pkg -Force }
}

function New-Zip([string]$Folder, [string]$Zip, [bool]$WithFolder) {
    if (Test-Path -LiteralPath $Zip) { [IO.File]::Delete($Zip) }
    # Built entry by entry: .NET Framework's CreateFromDirectory stores backslashes, which macOS and Linux keep as
    # part of the file name. Programs and scripts are also marked executable for unzip tools that honour it.
    $archive = [IO.Compression.ZipFile]::Open($Zip, [IO.Compression.ZipArchiveMode]::Create)
    try {
        $base = (Get-Item -LiteralPath $Folder).FullName.TrimEnd('\')
        $prefix = if ($WithFolder) { (Split-Path $base -Leaf) + '/' } else { '' }
        foreach ($f in Get-ChildItem -LiteralPath $base -Recurse -File) {
            $rel = $f.FullName.Substring($base.Length + 1).Replace('\', '/')
            $entry = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $f.FullName, $prefix + $rel, [IO.Compression.CompressionLevel]::Optimal)
            $mode = if ($rel -match '^bin/|\.sh$') { 0x81ED } else { 0x81A4 } # rwxr-xr-x / rw-r--r--
            $entry.ExternalAttributes = $mode -shl 16
        }
    } finally { $archive.Dispose() }
    '{0:N0} MB unpacked, {1:N0} MB zip: {2}' -f ((Get-ChildItem -LiteralPath $Folder -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), ((Get-Item -LiteralPath $Zip).Length / 1MB), $Zip
}

# Windows: the programs installed on this machine. The single-file yt-dlp, because the folder build cannot update itself.
$pkg = Join-Path $OutDir 'NavaGet'
[void][IO.Directory]::CreateDirectory($pkg)
Copy-Common $pkg 'windows'
$bin = Join-Path $pkg 'bin'
[void][IO.Directory]::CreateDirectory($bin)
foreach ($t in 'yt-dlp', 'ffmpeg', 'ffprobe', 'deno') {
    # vendor\windows holds checked downloads newer than the copies installed on this machine.
    $pinned = Join-Path $root "vendor\windows\$t.exe"
    $src = if (Test-Path -LiteralPath $pinned) { Get-Item -LiteralPath $pinned } else { Get-Item (Get-Command $t).Source }
    if ($src.LinkType -eq 'SymbolicLink') { $src = Get-Item $src.Target }
    Copy-Item -LiteralPath $src.FullName -Destination (Join-Path $bin "$t.exe") -Force
}
$oldZip = Join-Path $OutDir 'NavaGet.zip'
if (Test-Path -LiteralPath $oldZip) { [IO.File]::Delete($oldZip) }
New-Zip $pkg (Join-Path $OutDir 'NavaGet-windows.zip') $false

# macOS and Linux: bin holds yt-dlp, and one folder per processor with deno, ffmpeg and ffprobe; setup.sh picks one.
foreach ($os in 'mac', 'linux') {
    $vendor = Join-Path $root "vendor\$os"
    if (-not (Test-Path -LiteralPath (Join-Path $vendor 'yt-dlp'))) { Write-Warning "No vendor\$os programs: skipping NavaGet-$os.zip"; continue }
    $outer = Join-Path $OutDir "NavaGet-$os"
    if (Test-Path -LiteralPath $outer) { [IO.Directory]::Delete($outer, $true) }
    $pkg = Join-Path $outer 'NavaGet'
    [void][IO.Directory]::CreateDirectory($pkg)
    Copy-Common $pkg $os
    Copy-Item -LiteralPath $vendor -Destination (Join-Path $pkg 'bin') -Recurse
    New-Zip $pkg (Join-Path $OutDir "NavaGet-$os.zip") $true
}
