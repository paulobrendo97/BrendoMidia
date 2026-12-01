# Prepara o Estúdio do Brendo num PC Windows: dependências Node, FFmpeg portátil,
# VectCutAPI (gera projetos do CapCut) e transcrição local (faster-whisper).
# Uso: powershell -ExecutionPolicy Bypass -File instalar.ps1
# Precisa de: Node 22+, Git, Python 3.12 (com o "py" launcher) e, para editar, o CapCut instalado.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$fer = Join-Path $PSScriptRoot 'ferramentas'

Write-Host '1/4 Dependências do Node...'
npm install --no-audit --no-fund

Write-Host '2/4 FFmpeg portátil...'
if (-not (Get-ChildItem $fer -Recurse -Filter ffmpeg.exe -ErrorAction SilentlyContinue)) {
  $zip = Join-Path $env:TEMP 'ffmpeg-essentials.zip'
  Invoke-WebRequest 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip' -OutFile $zip
  Expand-Archive $zip -DestinationPath $fer -Force
  Remove-Item $zip
}

Write-Host '3/4 VectCutAPI (projetos do CapCut)...'
$vc = Join-Path $fer 'VectCutAPI'
if (-not (Test-Path $vc)) {
  git clone https://github.com/sun-guannan/VectCutAPI.git $vc
  git -C $vc checkout 5ae379b
}
# Correção de um erro do projeto original ao aplicar sombra no texto.
$ts = Join-Path $vc 'pyJianYingDraft\text_segment.py'
$cod = [IO.File]::ReadAllText($ts)
$cod = $cod.Replace('style_item["shadows"] = [', 'default_style["shadows"] = [')
[IO.File]::WriteAllText($ts, $cod, (New-Object Text.UTF8Encoding $false))
$config = @'
{
  "draft_profile": "capcut_legacy",
  "is_capcut_env": true,
  "draft_domain": "https://www.capcutapi.top",
  "port": 9001,
  "preview_router": "/draft/downloader",
  "is_upload_draft": false
}
'@
[IO.File]::WriteAllText((Join-Path $vc 'config.json'), $config, (New-Object Text.UTF8Encoding $false))

Write-Host '4/4 Python (VectCutAPI + transcrição)...'
if (-not (Test-Path "$vc\venv\Scripts\python.exe")) { py -3.12 -m venv "$vc\venv" }
& "$vc\venv\Scripts\python.exe" -m pip install --disable-pip-version-check -q -r "$vc\requirements.txt" faster-whisper==1.2.1

Write-Host ''
Write-Host 'Pronto. Abra o estúdio com dois cliques em "Abrir estúdio.cmd".'
Write-Host 'Para o site online, crie %USERPROFILE%\.brendo-estudio.json com {"url": "...", "token": "..."} (veja o README).'
