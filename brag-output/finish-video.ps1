$ErrorActionPreference = 'Stop'
$productionRoot = $PSScriptRoot
$mediaDirectory = Join-Path $productionRoot '../docs/assets/launch'
New-Item -ItemType Directory -Force -Path $mediaDirectory | Out-Null
function Invoke-FFmpeg {
    param([string]$Log, [string[]]$Arguments)
    & ffmpeg -hide_banner -y @Arguments *> (Join-Path $productionRoot "evidence/$Log")
    if ($LASTEXITCODE -ne 0) { Get-Content (Join-Path $productionRoot "evidence/$Log"); throw "FFmpeg failed: $Log" }
}
$render = Join-Path $productionRoot 'master-render.mp4'
$poster = Join-Path $productionRoot 'brag.jpg'
$master = Join-Path $productionRoot 'brag.mp4'
Invoke-FFmpeg 'poster.log' @('-ss','37','-i',$render,'-frames:v','1','-q:v','2',$poster)
# Brag's idle-thumbnail contract replaces frame zero; it never prepends a frame.
Invoke-FFmpeg 'master-poster.log' @('-i',$render,'-i',$poster,'-filter_complex',"[0:v][1:v]overlay=0:0:enable='eq(n,0)'[v]",'-map','[v]','-map','0:a:0','-c:v','libx264','-crf','16','-preset','slow','-pix_fmt','yuv420p','-c:a','copy','-movflags','+faststart',$master)
Invoke-FFmpeg 'web-mp4.log' @('-i',$master,'-c:v','libx264','-crf','23','-preset','slow','-profile:v','high','-level:v','4.1','-pix_fmt','yuv420p','-c:a','aac','-b:a','128k','-movflags','+faststart',(Join-Path $mediaDirectory 'the-waiting-game.mp4'))
Invoke-FFmpeg 'web-webm.log' @('-i',$master,'-c:v','libvpx-vp9','-crf','34','-b:v','0','-cpu-used','2','-row-mt','1','-tile-columns','2','-pix_fmt','yuv420p','-c:a','libopus','-b:a','96k',(Join-Path $mediaDirectory 'the-waiting-game.webm'))
Invoke-FFmpeg 'web-poster.log' @('-i',$poster,'-frames:v','1','-c:v','libwebp','-quality','92',(Join-Path $mediaDirectory 'poster.webp'))
Get-Item $master, (Join-Path $mediaDirectory '*') | Select-Object Name, Length
