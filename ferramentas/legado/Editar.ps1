param(
    [switch]$Listar,
    [string]$Arquivo,
    [string]$Frase,
    [string]$Musica,
    [ValidateSet('energia','leve','cinema')][string]$Clima,
    [string]$Cortes
)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$entrada = Join-Path $root 'editaveis'
$saida = Join-Path $root 'publicacoes'
$ff = (Get-ChildItem (Join-Path $root 'ferramentas') -Recurse -Filter ffmpeg.exe | Select-Object -First 1).FullName
$probe = Join-Path (Split-Path $ff) 'ffprobe.exe'
$utf8 = [Text.UTF8Encoding]::new($false)
$culture = [Globalization.CultureInfo]::InvariantCulture
$fotos = '.jpg','.jpeg','.png','.webp','.bmp','.tif','.tiff','.avif','.heic'
$videos = '.mp4','.mov','.mkv','.avi','.webm','.m4v','.mts','.m2ts','.3gp','.gif'
function Numero([double]$valor) { $valor.ToString('0.######',$culture) }
function Render([string[]]$opcoes) {
    & $ff -hide_banner -loglevel error -nostdin -y @opcoes
    if ($LASTEXITCODE -ne 0) { throw 'O FFmpeg falhou ao renderizar.' }
}
function Sondar($path) {
    $dados = & $probe -v error -show_streams -show_format -of json $path
    if ($LASTEXITCODE -ne 0) { throw "Falha ao ler $path" }
    ($dados -join "`n") | ConvertFrom-Json
}
function Intervalos($path,[double]$duracao,$audio) {
    if ($Cortes) {
        foreach ($par in $Cortes.Split(',')) {
            if ($par.Trim() -notmatch '^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$') { throw 'Corte inválido. Use início-fim em segundos.' }
            $a = [double]::Parse($Matches[1],$culture)
            $b = [double]::Parse($Matches[2],$culture)
            if ($a -ge $b -or $b -gt $duracao+0.01) { throw 'Corte fora da duração disponível.' }
            [pscustomobject]@{Inicio=$a;Fim=$b}
        }
        return
    }
    $inicio = 0
    if ($audio) {
        $ErrorActionPreference = 'Continue'
        & $ff -hide_banner -nostdin -i $path -map 0:a:0 -vn -af 'silencedetect=n=-38dB:d=0.9' -f null NUL 2> silencio.log
        $ErrorActionPreference = 'Stop'
        if ($LASTEXITCODE -ne 0) { throw 'Falha na análise de áudio.' }
        $pausa = $null
        foreach ($line in Get-Content silencio.log) {
            if ($line -match 'silence_start: ([\d.]+)') { $pausa = [double]::Parse($Matches[1],$culture) }
            if ($line -match 'silence_end: ([\d.]+)' -and $null -ne $pausa) {
                $fim = [Math]::Min($duracao,$pausa+0.18)
                if ($fim-$inicio -gt 0.35) { [pscustomobject]@{Inicio=$inicio;Fim=$fim} }
                $inicio = [Math]::Max(0,[double]::Parse($Matches[1],$culture)-0.18)
                $pausa = $null
            }
        }
    }
    if ($duracao-$inicio -gt 0.35 -or $inicio -eq 0) { [pscustomobject]@{Inicio=$inicio;Fim=$duracao} }
}
$itens = if ($Arquivo) { Get-Item -LiteralPath $Arquivo } else { Get-ChildItem -LiteralPath $entrada -File -Recurse }
$falhas = 0
foreach ($item in $itens) {
    $temp = $null
    try {
        $foto = $fotos -contains $item.Extension
        if (!$foto -and $videos -notcontains $item.Extension) { Write-Warning "Formato a verificar: $($item.Name)"; continue }
        $hash = (Get-FileHash -LiteralPath $item.FullName).Hash
        $dest = Join-Path $saida $hash
        $nome = if ($foto) { 'foto.jpg' } else { 'reel.mp4' }
        if ((Test-Path -LiteralPath (Join-Path $dest $nome)) -and (Test-Path -LiteralPath (Join-Path $dest 'publicacao.txt'))) { continue }
        if ($Listar) { $item.FullName; continue }
        $temp = Join-Path $saida ('.edicao-'+[guid]::NewGuid())
        New-Item -ItemType Directory $temp | Out-Null
        Push-Location -LiteralPath $temp
        try {
            $dados = Sondar $item.FullName
            $audio = @($dados.streams | Where-Object codec_type -eq audio).Count -gt 0
            $tom = $Clima
            if (!$tom) {
                $tom = if ($item.BaseName -match 'treino|corrida|festa|dança|jogo') { 'energia' } elseif ($foto -or $item.BaseName -match 'praia|sol|natureza') { 'leve' } else { 'cinema' }
            }
            $frases = @{energia='É agora. Vai!'; leve='Repara nesse instante.'; cinema='O detalhe muda tudo.'}
            $faixas = @{energia='Pump It — The Black Eyed Peas'; leve='O Sol — Vitor Kley'; cinema='Intro — The xx'}
            $texto = if ($Frase) { $Frase } else { $frases[$tom] }
            $faixa = if ($Musica) { $Musica } else { $faixas[$tom] }
            Copy-Item -LiteralPath (Join-Path $env:WINDIR 'Fonts/arialbd.ttf') fonte.ttf
            # Uma linha curta também mantém a frase dentro da margem em telas pequenas.
            $tam = [Math]::Min(76,[Math]::Floor(900 / [Math]::Max(1,($texto -split "\r?\n" | Measure-Object -Property Length -Maximum).Maximum)))
            [IO.File]::WriteAllText((Join-Path $temp 'frase.txt'),$texto,$utf8)
            $h = if ($foto) {1350} else {1920}
            $canvas = "split=2[base][centro];[base]scale=1080:${h}:force_original_aspect_ratio=increase,crop=1080:$h,gblur=sigma=35,eq=brightness=-0.12[bg];[centro]scale=1080:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1"
            $overlay = "drawtext=fontfile=fonte.ttf:textfile=frase.txt:expansion=none:fontsize=${tam}:fontcolor=white:box=1:boxcolor=black@0.62:boxborderw=16:x=(w-tw)/2:y=h*0.19"
            if ($foto) {
                Render @('-i',$item.FullName,'-filter_complex',"[0:v:0]$canvas,$overlay",'-frames:v','1','-q:v','2',$nome)
            } else {
                $dur = [double]::Parse($dados.format.duration,$culture)
                $intervalos = @(Intervalos $item.FullName $dur $audio)
                if (!$intervalos.Count) { $intervalos = @([pscustomobject]@{Inicio=0;Fim=$dur}) }
                $lista = @()
                $acumulado = 0
                foreach ($i in $intervalos) {
                    $tempo = $i.Fim-$i.Inicio
                    $clip = 'parte'+$lista.Count+'.mp4'
                    $filtro = "[0:v:0]$canvas,fps=30"
                    if ($acumulado -lt 2.8) { $filtro += ",$overlay"+":enable='lt(t,$(Numero (2.8-$acumulado)))'" }
                    Render @('-ss',(Numero $i.Inicio),'-i',$item.FullName,'-t',(Numero $tempo),'-filter_complex',($filtro+'[v]'),'-map','[v]','-map','0:a:0?','-c:v','libx264','-preset','veryfast','-crf','19','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-b:a','192k',$clip)
                    $lista += "file '$clip'"
                    $acumulado += $tempo
                }
                [IO.File]::WriteAllLines((Join-Path $temp 'lista.txt'),[string[]]$lista,$utf8)
                Render @('-f','concat','-safe','1','-i','lista.txt','-c','copy','-movflags','+faststart',$nome)
            }
            $final = Sondar (Join-Path $temp $nome)
            $v = $final.streams | Where-Object codec_type -eq video | Select-Object -First 1
            if ($v.width -ne 1080 -or $v.height -ne $h) { throw 'Dimensões de saída inesperadas.' }
            $entrega = New-Item -ItemType Directory 'entrega'
            Move-Item -LiteralPath $nome -Destination $entrega.FullName
            $nota = "Original: $($item.Name)`r`nFrase: $texto`r`nMúsica sugerida: $faixa"
            [IO.File]::WriteAllText((Join-Path $entrega.FullName 'publicacao.txt'),$nota,$utf8)
            [IO.Directory]::Move($entrega.FullName,$dest)
            Write-Output "$($item.Name) → $(Join-Path $dest $nome) | $faixa"
        } finally { Pop-Location }
    } catch { $falhas++; Write-Warning "$($item.Name): $_" }
    finally {
        if ($temp -and [IO.Path]::GetDirectoryName($temp) -eq $saida -and (Test-Path -LiteralPath $temp)) { Remove-Item -LiteralPath $temp -Recurse -Force }
    }
}
if ($falhas) { throw "$falhas arquivo(s) precisam de outra tentativa." }
