# Genera los recursos de la app a partir de la carpeta branding/ (ver branding/LEEME.txt):
#  - assets/icons/*            -> favicon e iconos de la app (copiados de branding/2_App)
#  - assets/logo/logo-color.png -> logo a color para la cabecera de la app
#  - tools/etiquetas/logo.js    -> logo en blanco y negro puro para la etiqueta
#                                  (de branding/3_Laser, versión simplificada)
#
# Uso (Windows PowerShell), desde la raíz del repo:
#   powershell -ExecutionPolicy Bypass -File scripts/build-assets.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/build-assets.ps1 -LabelLogoHeight 80

param(
  [string]$Branding = '',
  [int]$LabelLogoHeight = 74,
  [int]$WebLogoWidth = 640
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
if (-not $Branding) { $Branding = Join-Path $root 'branding' }
$Branding = (Resolve-Path $Branding).Path

function Lum($c) { 0.299 * $c.R + 0.587 * $c.G + 0.114 * $c.B }

function Save-Png($bmp, $path) {
  New-Item -ItemType Directory -Force (Split-Path -Parent $path) | Out-Null
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
}

# Redimensiona conservando la transparencia (o sobre blanco si $white).
function Resize($bmp, $w, $h, [switch]$white) {
  $out = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($out)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  if ($white) { $g.Clear([System.Drawing.Color]::White) } else { $g.Clear([System.Drawing.Color]::Transparent) }
  $g.DrawImage($bmp, 0, 0, $w, $h)
  $g.Dispose()
  $out
}

# Recorta los márgenes vacíos (blancos o transparentes).
function Crop-Content($bmp) {
  $minX = $bmp.Width; $minY = $bmp.Height; $maxX = 0; $maxY = 0
  for ($y = 0; $y -lt $bmp.Height; $y += 2) {
    for ($x = 0; $x -lt $bmp.Width; $x += 2) {
      $c = $bmp.GetPixel($x, $y)
      if ($c.A -gt 40 -and (Lum $c) -lt 200) {
        if ($x -lt $minX) { $minX = $x }; if ($x -gt $maxX) { $maxX = $x }
        if ($y -lt $minY) { $minY = $y }; if ($y -gt $maxY) { $maxY = $y }
      }
    }
  }
  $rect = New-Object System.Drawing.Rectangle $minX, $minY, ($maxX - $minX + 2), ($maxY - $minY + 2)
  $bmp.Clone($rect, $bmp.PixelFormat)
}

# ---------- Iconos y favicon ----------
$iconos = 'favicon.ico', 'favicon-16.png', 'favicon-32.png', 'favicon-48.png', 'apple-touch-icon.png',
  'icon-192.png', 'icon-512.png', 'icon-maskable-192.png', 'icon-maskable-512.png'
$destIconos = Join-Path $root 'assets/icons'
New-Item -ItemType Directory -Force $destIconos | Out-Null
foreach ($f in $iconos) { Copy-Item (Join-Path $Branding "2_App/$f") (Join-Path $destIconos $f) -Force }
Write-Host "Iconos copiados en assets/icons ($($iconos.Count))"

# ---------- Logo a color para la app ----------
$color = [System.Drawing.Bitmap]::FromFile((Join-Path $Branding '1_Logo_impresion/logo_color_transparente.png'))
$colorCrop = Crop-Content $color
$wh = [int][math]::Round($colorCrop.Height * $WebLogoWidth / $colorCrop.Width)
$web = Resize $colorCrop $WebLogoWidth $wh
Save-Png $web (Join-Path $root 'assets/logo/logo-color.png')
Write-Host "logo-color.png: ${WebLogoWidth}x${wh}px"
$web.Dispose(); $colorCrop.Dispose(); $color.Dispose()

# ---------- Logo para la etiqueta ----------
# Versión "simplificada" (solo texto y corazón): la LEEME la recomienda para
# etiquetas pequeñas. Se deja en negro puro porque la térmica no imprime grises.
$laser = [System.Drawing.Bitmap]::FromFile((Join-Path $Branding '3_Laser/laser_logo_simplificado_negro_fondo_blanco.png'))
$laserCrop = Crop-Content $laser
$lh = $LabelLogoHeight
$lw = [int][math]::Round($laserCrop.Width * $lh / $laserCrop.Height)
$small = Resize $laserCrop $lw $lh -white
# Umbral generoso para que los trazos finos no se pierdan al reducir.
for ($y = 0; $y -lt $lh; $y++) {
  for ($x = 0; $x -lt $lw; $x++) {
    $v = if ((Lum $small.GetPixel($x, $y)) -lt 200) { [System.Drawing.Color]::Black } else { [System.Drawing.Color]::White }
    $small.SetPixel($x, $y, $v)
  }
}
$tmp = Join-Path $env:TEMP 'cd-logo-label.png'
Save-Png $small $tmp
$b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($tmp))
$js = @"
// Generado por scripts/build-assets.ps1. No editar a mano.
// Logo en blanco y negro puro, al tamaño exacto de la etiqueta (300 dpi).
export const LOGO_WIDTH = $lw;
export const LOGO_HEIGHT = $lh;
export const LOGO_SRC = 'data:image/png;base64,$b64';
"@
[IO.File]::WriteAllText((Join-Path $root 'tools/etiquetas/logo.js'), $js.Replace("`r`n", "`n"), (New-Object System.Text.UTF8Encoding $false))
Write-Host "logo.js: ${lw}x${lh}px"
$small.Dispose(); $laserCrop.Dispose(); $laser.Dispose()
