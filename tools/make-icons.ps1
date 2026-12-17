# Cuts the toolbar icons out of tools\icon-source.webp; the PNGs are kept with the extension.
Add-Type -AssemblyName System.Drawing
$dir = Join-Path $PSScriptRoot '..\extension\icons'
[void][IO.Directory]::CreateDirectory($dir)

# System.Drawing cannot read webp, so ffmpeg (already a dependency) converts it first.
$master = Join-Path $env:TEMP ("svd-icon-{0}.png" -f [guid]::NewGuid())
& ffmpeg -y -v error -i (Join-Path $PSScriptRoot 'icon-source.webp') $master
if ($LASTEXITCODE -ne 0) { throw 'ffmpeg could not read icon-source.webp' }
$source = [Drawing.Image]::FromFile($master)
try {
    # The rounded square inside the 1254px artwork; what is outside it is dark backdrop and becomes transparent.
    $crop = New-Object Drawing.Rectangle 92, 92, 1066, 1066
    # Without this the resampler blends transparency into the outer pixels and leaves a pale edge.
    $edges = New-Object Drawing.Imaging.ImageAttributes
    $edges.SetWrapMode([Drawing.Drawing2D.WrapMode]::TileFlipXY)
    foreach ($size in 16, 32, 48, 128) {
        # At 16px the neon frame eats the space, so that size shows only the folder and the logos.
        $c = if ($size -eq 16) { New-Object Drawing.Rectangle 195, 170, 865, 865 } else { $crop }
        $scaled = New-Object Drawing.Bitmap $size, $size
        $g = [Drawing.Graphics]::FromImage($scaled)
        $g.InterpolationMode = 'HighQualityBicubic'
        $g.PixelOffsetMode = 'HighQuality'
        $g.DrawImage($source, (New-Object Drawing.Rectangle 0, 0, $size, $size), $c.X, $c.Y, $c.Width, $c.Height, [Drawing.GraphicsUnit]::Pixel, $edges)
        $g.Dispose()

        $bmp = New-Object Drawing.Bitmap $size, $size
        $g = [Drawing.Graphics]::FromImage($bmp)
        $g.SmoothingMode = 'AntiAlias'
        # Default pixel centers leave the top and left rows half covered, which reads as a pale edge.
        $g.PixelOffsetMode = 'HighQuality'
        $g.Clear([Drawing.Color]::Transparent)
        $d = $size * 0.42
        $e = $size - $d
        $path = New-Object Drawing.Drawing2D.GraphicsPath
        $path.AddArc(0, 0, $d, $d, 180, 90)
        $path.AddArc($e, 0, $d, $d, 270, 90)
        $path.AddArc($e, $e, $d, $d, 0, 90)
        $path.AddArc(0, $e, $d, $d, 90, 90)
        $path.CloseFigure()
        $g.FillPath((New-Object Drawing.TextureBrush $scaled), $path)
        $bmp.Save((Join-Path $dir "icon$size.png"), [Drawing.Imaging.ImageFormat]::Png)
        $g.Dispose(); $bmp.Dispose(); $scaled.Dispose()
    }
} finally {
    $source.Dispose()
    [IO.File]::Delete($master)
}
