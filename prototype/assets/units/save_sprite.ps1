param([string]$Source,[string]$Unit,[string]$Pose)
Add-Type -AssemblyName System.Drawing
$root = $PSScriptRoot
$src = [System.Drawing.Bitmap]::FromFile($Source)
$left=$src.Width; $top=$src.Height; $right=0; $bottom=0
for($y=0;$y -lt $src.Height;$y++){ for($x=0;$x -lt $src.Width;$x++){ if($src.GetPixel($x,$y).A -gt 16){$left=[Math]::Min($left,$x);$top=[Math]::Min($top,$y);$right=[Math]::Max($right,$x);$bottom=[Math]::Max($bottom,$y)}}}
if($right -le $left){throw 'Empty image'}
$left=[Math]::Max(0,$left-2);$top=[Math]::Max(0,$top-2);$right=[Math]::Min($src.Width-1,$right+2);$bottom=[Math]::Min($src.Height-1,$bottom+2)
$w=$right-$left+1;$h=$bottom-$top+1
$height=200;if($Unit -eq 'giant'){$height=212}
$scale=[Math]::Min($height/$h,232/$w);$dw=[int][Math]::Round($w*$scale);$dh=[int][Math]::Round($h*$scale)
$dst=New-Object System.Drawing.Bitmap(256,256,[System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g=[System.Drawing.Graphics]::FromImage($dst);$g.Clear([System.Drawing.Color]::Transparent)
$g.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.DrawImage($src,[System.Drawing.Rectangle]::new([int]((256-$dw)/2),233-$dh,$dw,$dh),$left,$top,$w,$h,[System.Drawing.GraphicsUnit]::Pixel)
$dir=Join-Path $root $Unit;[System.IO.Directory]::CreateDirectory($dir) | Out-Null
$path=Join-Path $dir ($Pose+'.png');$dst.Save($path,[System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose();$dst.Dispose();$src.Dispose()
Write-Output $path
