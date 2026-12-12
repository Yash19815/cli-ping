$ErrorActionPreference = 'Stop'
$productionRoot = $PSScriptRoot
$env:HYPERFRAMES_PYTHON = Join-Path $productionRoot '.voice-venv/Scripts/python.exe'
$segments = Get-Content -LiteralPath (Join-Path $productionRoot 'narration.json') -Raw | ConvertFrom-Json
foreach ($segment in $segments) {
    $voiceOutput = Join-Path $productionRoot "composition/assets/audio/voice-$($segment.scene).wav"
    $voiceLog = Join-Path $productionRoot "evidence/voice-$($segment.scene).log"
    & npx.cmd --yes hyperframes@0.10.36 tts $segment.tts --voice am_michael --speed $segment.speed --output $voiceOutput *> $voiceLog
    if ($LASTEXITCODE -ne 0) { Get-Content -LiteralPath $voiceLog; throw "Kokoro failed: $($segment.scene)" }
    $duration = & ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 $voiceOutput
    if ($LASTEXITCODE -ne 0) { throw "FFprobe failed: $voiceOutput" }
    Write-Output "$($segment.scene): $duration seconds"
}
