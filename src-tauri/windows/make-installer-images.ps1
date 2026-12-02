param([string]$IconDir)
Add-Type -AssemblyName System.Drawing
$ErrorActionPreference = "Stop"
$logo = [System.Drawing.Image]::FromFile((Join-Path $IconDir "app-logo-transparent.png"))

function New-Canvas($w, $h) {
  $bmp = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = "AntiAlias"
  $g.InterpolationMode = "HighQualityBicubic"
  $g.PixelOffsetMode = "HighQuality"
  $g.TextRenderingHint = "AntiAliasGridFit"
  return @($bmp, $g)
}

# The logo PNG has transparent padding; crop to its visible bounds first.
function Get-ContentRect($img) {
  $b = New-Object System.Drawing.Bitmap($img)
  $minX = $b.Width; $minY = $b.Height; $maxX = 0; $maxY = 0
  for ($y = 0; $y -lt $b.Height; $y += 2) { for ($x = 0; $x -lt $b.Width; $x += 2) {
    if ($b.GetPixel($x, $y).A -gt 20) {
      if ($x -lt $minX) { $minX = $x }; if ($x -gt $maxX) { $maxX = $x }
      if ($y -lt $minY) { $minY = $y }; if ($y -gt $maxY) { $maxY = $y }
    } } }
  $b.Dispose()
  return New-Object System.Drawing.Rectangle($minX, $minY, ($maxX - $minX + 2), ($maxY - $minY + 2))
}
$src = Get-ContentRect $logo

function Draw-Logo($g, $x, $y, $h) {
  $w = [int]($h * $src.Width / $src.Height)
  $g.DrawImage($logo, (New-Object System.Drawing.Rectangle($x, $y, $w, $h)), $src, [System.Drawing.GraphicsUnit]::Pixel)
}

# ---------- Sidebar (welcome / finish pages) ----------
# Drawn wider than the control's typical aspect ratio and left-aligned, so
# AspectFitHeight scaling never distorts it and any cropping is plain background.
# NSIS stretches this to the control (275x434 at 175% scaling with the Korean
# UI font), so draw it at that size for a 1:1 render there.
$W = 275; $H = 434; $PW = 275
$c = New-Canvas $W $H; $bmp = $c[0]; $g = $c[1]
$g.Clear([System.Drawing.Color]::White)
$g.SetClip((New-Object System.Drawing.Rectangle(0, 0, $PW, $H)))
$bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush((New-Object System.Drawing.Point(0, 0)), (New-Object System.Drawing.Point(0, $H)), [System.Drawing.Color]::FromArgb(30, 30, 34), [System.Drawing.Color]::FromArgb(17, 17, 19))
$g.FillRectangle($bg, 0, 0, $PW, $H)

# Soft orange glow from the bottom-left corner
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$path.AddEllipse(-200, 270, 430, 340)
$glow = New-Object System.Drawing.Drawing2D.PathGradientBrush($path)
$glow.CenterColor = [System.Drawing.Color]::FromArgb(110, 239, 108, 0)
$glow.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 239, 108, 0))
$g.FillPath($glow, $path)

$pad = 30
Draw-Logo $g $pad 46 66

$white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(245, 245, 247))
$muted = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(150, 150, 158))
$accent = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(240, 124, 25))
$fTitle = New-Object System.Drawing.Font("Segoe UI Semibold", 23, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$fSub = New-Object System.Drawing.Font("Segoe UI", 14, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$g.DrawString("ABlend Manager", $fTitle, $white, ($pad - 3), 128)
$g.FillRectangle($accent, $pad, 167, 24, 3)
$g.DrawString("Blender add-on manager", $fSub, $muted, ($pad - 2), 178)
$g.Dispose()
$bmp.Save((Join-Path $IconDir "nsis-sidebar.bmp"), [System.Drawing.Imaging.ImageFormat]::Bmp)
$bmp.Save((Join-Path $env:TEMP "nsis-sidebar-preview.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()

# ---------- Header (inner pages, right-aligned) ----------
$W = 150; $H = 114
$c = New-Canvas $W $H; $bmp = $c[0]; $g = $c[1]
$g.Clear([System.Drawing.Color]::White)
$lh = 70
$lw = [int]($lh * $src.Width / $src.Height)
Draw-Logo $g ($W - $lw - 18) ([int](($H - $lh) / 2)) $lh
$g.Dispose()
$bmp.Save((Join-Path $IconDir "nsis-header.bmp"), [System.Drawing.Imaging.ImageFormat]::Bmp)
$bmp.Save((Join-Path $env:TEMP "nsis-header-preview.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
$logo.Dispose()
"done"

