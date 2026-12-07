Add-Type -AssemblyName System.Drawing

$outputDir = Join-Path (Get-Location) "icons"
New-Item -ItemType Directory -Force -Path $outputDir | Out-Null

foreach ($size in @(192, 512)) {
    foreach ($maskable in @( $false, $true )) {
        $bitmap = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
        $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $graphics.Clear([System.Drawing.Color]::FromArgb(15, 23, 42))

        $scale = $size / 512.0
        $graphics.ScaleTransform($scale, $scale)
        $navy = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(22, 43, 75))
        $blue = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(56, 189, 248))
        $white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(248, 250, 252))
        $green = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(22, 163, 74))
        $edge = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(15, 23, 42), 15)
        $check = New-Object System.Drawing.Pen([System.Drawing.Color]::White, 15)
        $check.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
        $check.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
        $check.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round

        $graphics.FillEllipse($navy, 66, 66, 380, 380)
        $roof = [System.Drawing.Point[]]@(
            (New-Object System.Drawing.Point(106, 211)),
            (New-Object System.Drawing.Point(256, 116)),
            (New-Object System.Drawing.Point(406, 211))
        )
        $graphics.FillPolygon($blue, $roof)
        $graphics.FillRectangle($white, 106, 211, 300, 20)
        $graphics.FillRectangle($white, 126, 243, 260, 24)
        foreach ($x in @(149, 211, 273, 335)) { $graphics.FillRectangle($white, $x, 277, 28, 106) }
        $graphics.FillRectangle($white, 118, 391, 276, 29)
        $graphics.FillEllipse($green, 293, 289, 126, 126)
        $graphics.DrawEllipse($edge, 293, 289, 126, 126)
        $graphics.DrawLines($check, [System.Drawing.Point[]]@(
            (New-Object System.Drawing.Point(326, 352)),
            (New-Object System.Drawing.Point(346, 372)),
            (New-Object System.Drawing.Point(386, 328))
        ))

        $name = if ($maskable) { "icon-maskable-$size.png" } else { "icon-$size.png" }
        $bitmap.Save((Join-Path $outputDir $name), [System.Drawing.Imaging.ImageFormat]::Png)
        $check.Dispose(); $edge.Dispose(); $green.Dispose(); $white.Dispose(); $blue.Dispose(); $navy.Dispose()
        $graphics.Dispose(); $bitmap.Dispose()
    }
}
