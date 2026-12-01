#!/usr/bin/env node
// Estúdio do Brendo — edita vídeos e fotos para o Instagram.
// Uso: node estudio.mjs <listar|analisar|batidas|editar|conferir|auto> [...]
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  RAIZ, ENTRADA, SAIDA, ANALISES, FONTES, ff, sondar, hashArquivo, tipoDe, listarArquivos,
  movimento, trechosAtivos, repeticoes, nucleoDaSerie, barras, silencios, loudness, batidas, folhaDeContato, num, tempoTexto,
} from './lib/midia.mjs';
import { gerarAss } from './lib/legendas.mjs';

const marca = JSON.parse(fs.readFileSync(path.join(RAIZ, 'marca.json'), 'utf8'));
const REGISTRO = path.join(SAIDA, 'registro.json');

const FORMATOS = {
  reel: { w: 1080, h: 1920 },
  story: { w: 1080, h: 1920 },
  feed: { w: 1080, h: 1350 },
  quadrado: { w: 1080, h: 1080 },
};

// Tratamentos de cor. A limpeza (hqdn3d) roda antes de ampliar; o resto depois do enquadramento.
const LOOKS = {
  natural: 'eq=contrast=1.05:saturation=1.06,unsharp=5:5:0.55',
  academia: 'eq=contrast=1.13:brightness=-0.015:saturation=1.1:gamma=0.97,colorbalance=rs=-0.03:bs=0.035:rh=0.035:bh=-0.03,vignette=angle=PI/5.5,unsharp=5:5:0.7',
  dark: 'eq=contrast=1.24:brightness=-0.045:saturation=0.72:gamma=0.95,colorbalance=bs=0.05:bm=0.02:rh=0.02,vignette=angle=PI/4.2,unsharp=5:5:0.75',
  quente: 'eq=contrast=1.08:saturation=1.12,colorbalance=rm=0.05:bm=-0.04:rh=0.04:bh=-0.03,vignette=angle=PI/6,unsharp=5:5:0.6',
  pb: 'hue=s=0,eq=contrast=1.28:brightness=-0.02,vignette=angle=PI/4.5,unsharp=5:5:0.8',
  // Estética "dark" de edit fitness: preto fechado, dessaturado, sombras frias, vinheta forte, grão de filme.
  noturno: "curves=all='0/0 0.22/0.08 0.55/0.42 1/0.9',eq=contrast=1.1:saturation=0.58,colorbalance=bs=0.07:bm=0.03:rs=-0.02:rh=0.02,vignette=angle=PI/3.3,unsharp=5:5:0.6,noise=alls=5:allf=t",
};

// ---------- registro de entregas (reconhece o arquivo pelo conteúdo) ----------
function lerRegistro() {
  const reg = fs.existsSync(REGISTRO) ? JSON.parse(fs.readFileSync(REGISTRO, 'utf8')) : {};
  // Entregas antigas do Editar.ps1 usavam o hash como nome da pasta.
  if (fs.existsSync(SAIDA)) {
    for (const d of fs.readdirSync(SAIDA)) {
      if (/^[0-9A-F]{64}$/.test(d) && fs.existsSync(path.join(SAIDA, d, 'publicacao.txt'))) {
        reg[d] ??= { entrega: `publicacoes/${d}`, data: null };
      }
    }
  }
  return reg;
}
function salvarRegistro(reg) {
  fs.mkdirSync(SAIDA, { recursive: true });
  fs.writeFileSync(REGISTRO, JSON.stringify(reg, null, 2));
}

function resolver(p) {
  if (!p) throw new Error('Arquivo não informado.');
  const tentativas = [p, path.join(RAIZ, p), path.join(ENTRADA, p)];
  const achado = tentativas.find((t) => fs.existsSync(t));
  if (!achado) throw new Error(`Arquivo não encontrado: ${p}`);
  return path.resolve(achado);
}
const rel = (p) => path.relative(RAIZ, p).replaceAll('\\', '/');

// ---------- listar ----------
function listar({ todos = false } = {}) {
  const reg = lerRegistro();
  const itens = [];
  for (const arq of listarArquivos(ENTRADA)) {
    const tipo = tipoDe(arq);
    const hash = hashArquivo(arq);
    const feito = reg[hash];
    if (feito && !todos) continue;
    const item = { arquivo: rel(arq), tipo, hash: hash.slice(0, 12), entregue: feito?.entrega ?? null };
    if (tipo === 'video' || tipo === 'foto') {
      try {
        const i = sondar(arq);
        Object.assign(item, { duracao: +i.duracao.toFixed(2), tela: `${i.largura}x${i.altura}`, audio: i.temAudio });
      } catch { item.aviso = 'não consegui ler — verificar o arquivo'; }
    } else item.aviso = 'formato a verificar';
    itens.push(item);
  }
  return itens;
}

// ---------- analisar ----------
function analisar(arquivo) {
  const arq = resolver(arquivo);
  const tipo = tipoDe(arq);
  const info = sondar(arq);
  const hash = hashArquivo(arq).slice(0, 12);
  const dir = path.join(ANALISES, hash);
  fs.mkdirSync(dir, { recursive: true });
  const r = { arquivo: rel(arq), tipo, hash, tela: `${info.largura}x${info.altura}`, duracao: +info.duracao.toFixed(2), audio: info.temAudio };
  if (tipo === 'foto') {
    ff(['-i', arq, '-vf', 'scale=720:-2', '-frames:v', '1', path.join(dir, 'folha.jpg')]);
    r.folha = rel(path.join(dir, 'folha.jpg'));
  } else if (tipo === 'video') {
    const { passo } = folhaDeContato(arq, path.join(dir, 'folha.jpg'));
    r.folha = rel(path.join(dir, 'folha.jpg'));
    r.folhaPasso = +passo.toFixed(2);
    const mov = movimento(arq, 0.5);
    r.movimento = barras(mov.valores, 72);
    r.movimentoEscala = `cada caractere ≈ ${num((info.duracao / Math.min(72, mov.valores.length)), 2)} s`;
    r.serie = nucleoDaSerie(mov, info.duracao);
    r.acaoNoQuadro = { x: mov.focoX, y: mov.focoY, dica: 'use como foco/focoY no clipe ao dar zoom' };
    r.ritmo = repeticoes(mov, info.duracao);
    r.picosDeMovimento = trechosAtivos(mov, info.duracao);
    r.leitura = 'serie = trecho provável do exercício (sem entrada e saída de cena); ritmo.cicloSeg = tempo aproximado de cada ida ou volta do movimento; picosDeMovimento = mudanças grandes (andar, trocar de aparelho, câmera mexendo). Confirme sempre olhando a folha.';
    if (info.temAudio) {
      r.loudness = loudness(arq);
      r.silencios = silencios(arq);
    }
  }
  fs.writeFileSync(path.join(dir, 'analise.json'), JSON.stringify(r, null, 2));
  return r;
}

// ---------- editar a partir de um plano ----------
function cadeiaAtempo(v) {
  const out = [];
  let x = v;
  while (x > 2) { out.push('atempo=2'); x /= 2; }
  while (x < 0.5) { out.push('atempo=0.5'); x /= 0.5; }
  out.push(`atempo=${num(x, 4)}`);
  return out.join(',');
}

function alinharNaBatida(clipes, grade, desde = 0) {
  // Ajusta o fim de cada clipe para o corte cair na batida mais próxima (±0,35 s).
  let t = 0;
  for (const c of clipes) {
    const dur = (c.fim - c.inicio) / c.velocidade;
    const alvo = t + dur;
    const perto = grade.map((b) => b - desde).filter((b) => b > t + 0.6)
      .reduce((m, b) => (Math.abs(b - alvo) < Math.abs(m - alvo) ? b : m), Infinity);
    if (Number.isFinite(perto) && Math.abs(perto - alvo) <= 0.35) {
      const novoFim = c.inicio + (perto - t) * c.velocidade;
      if (novoFim <= c.duracaoFonte - 0.02 || c.tipo === 'foto') c.fim = +novoFim.toFixed(3);
    }
    t += (c.fim - c.inicio) / c.velocidade;
  }
}

function filtroQuadro(c, W, H, enquadramento) {
  const zoom = Array.isArray(c.zoom) ? c.zoom : [c.zoom ?? 1, c.zoom ?? 1];
  const fx = c.foco ?? 0.5, fy = c.focoY ?? 0.5;
  const ar = c.largura / c.altura, alvo = W / H;
  const modo = enquadramento === 'auto' ? (Math.abs(ar - alvo) / alvo < 0.28 ? 'preencher' : 'desfocado') : enquadramento;
  const partes = [];
  if (modo === 'desfocado') {
    partes.push(`split=2[bg][fg];[bg]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=30:3,eq=brightness=-0.14:saturation=0.8[bg2];[fg]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos[fg2];[bg2][fg2]overlay=(W-w)/2:(H-h)/2`);
  } else {
    const z0 = Math.max(1, zoom[0]);
    partes.push(`scale=${Math.round(W * z0 / 2) * 2}:${Math.round(H * z0 / 2) * 2}:force_original_aspect_ratio=increase:flags=lanczos`);
    partes.push(`crop=${W}:${H}:(iw-${W})*${fx}:(ih-${H})*${fy}`);
  }
  const pulso = c.pulso && c.batida;
  const soco = c.entrada === 'zoom' || c.entrada === 'flash-zoom';
  if (zoom[1] !== zoom[0] || pulso || soco) {
    // Zoom animado = empurrão de câmera × pulso na batida × soco de entrada.
    const d = Math.max(0.1, c.duracaoSaida);
    const r = zoom[1] / Math.max(1, zoom[0]);
    let z = `(1+(${num(r - 1, 4)})*min(1,it/${num(d, 3)}))`;
    if (pulso) {
      const intens = typeof c.pulso === 'number' ? c.pulso : 0.06;
      // Fase global: o clipe começa em inicioGlobal do vídeo; a grade de batidas começa em batidaFase.
      z += `*(1+${num(intens, 3)}*exp(-9*mod(it+${num(c.inicioGlobal - (c.batidaFase ?? 0) + 1000 * c.batida, 4)},${num(c.batida, 5)})))`;
    }
    if (soco) z += `*(1+0.22*max(0,1-it/0.22))`;
    partes.push(`scale=${W * 2}:${H * 2}:flags=lanczos`);
    partes.push(`zoompan=z='${z}':x='(iw-iw/zoom)*${fx}':y='(ih-ih/zoom)*${fy}':d=1:s=${W}x${H}:fps=30`);
  }
  return partes.join(',');
}

function renderizarClipe(c, i, plano, tmp) {
  const { w: W, h: H } = plano.dim;
  const saida = `c${i}.mp4`;
  const look = LOOKS[c.look ?? plano.visual.look] ?? LOOKS.academia;
  const entrada = c.tipo === 'foto'
    ? ['-loop', '1', '-framerate', '30', '-t', num(c.duracaoSaida), '-i', c.caminho]
    : ['-ss', num(c.inicio), '-t', num(c.fim - c.inicio), '-i', c.caminho];

  let estab = '';
  if (c.tipo === 'video' && (c.estabilizar ?? plano.visual.estabilizar)) {
    ff([...entrada, '-vf', `vidstabdetect=shakiness=6:accuracy=12:result=c${i}.trf`, '-f', 'null', '-'], { cwd: tmp });
    estab = `,vidstabtransform=input=c${i}.trf:smoothing=18:zoom=4:interpol=bicubic`;
  }
  const limpeza = c.tipo === 'video' ? 'hqdn3d=1.8:1.4:5:5' : 'null';
  const vel = c.velocidade ?? 1;
  const tempo = c.tipo === 'video' && vel !== 1
    ? (vel < 1 && c.suave ? `minterpolate=fps=${Math.round(30 / vel)}:mi_mode=mci:mc_mode=aobmc,` : '') + `setpts=PTS/${num(vel, 4)},`
    : '';
  // Entrada do clipe: flash branco (drop), fade do preto ou tremor curto.
  const efeitoEntrada = {
    flash: ',fade=t=in:st=0:d=0.18:color=white',
    'flash-zoom': ',fade=t=in:st=0:d=0.18:color=white',
    preto: ',fade=t=in:st=0:d=0.25:color=black',
  }[c.entrada] ?? '';
  const tremor = c.entrada === 'tremor'
    ? `,crop=iw-40:ih-70:20+18*sin(t*90)*max(0\\,1-t/0.3):35+30*cos(t*77)*max(0\\,1-t/0.3),scale=${W}:${H}`
    : '';
  const fc = [
    `[0:v:0]${limpeza}${estab},${tempo}${filtroQuadro(c, W, H, c.enquadramento ?? plano.visual.enquadramento)}${tremor},${look}${efeitoEntrada},fps=30,tpad=stop_mode=clone:stop_duration=0.1,setsar=1,scale=out_range=tv,format=yuv420p[v]`,
  ];
  const mapas = ['-map', '[v]'];
  if (c.tipo === 'video' && c.temAudio && (c.audio ?? 1) > 0) {
    fc.push(`[0:a:0]${vel !== 1 ? cadeiaAtempo(vel) + ',' : ''}aresample=48000,aformat=channel_layouts=stereo,volume=${num(c.audio ?? 1)},apad[a]`);
  } else {
    fc.push(`aevalsrc=0:s=48000:c=stereo:d=${num(c.duracaoSaida + 0.5)}[a]`);
  }
  mapas.push('-map', '[a]');
  ff([...entrada, '-filter_complex', fc.join(';'), ...mapas, '-frames:v', String(c.quadros ?? Math.round(c.duracaoSaida * 30)), '-t', num(c.duracaoSaida),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-c:a', 'pcm_s16le', saida.replace('.mp4', '.mov')], { cwd: tmp });
  return saida.replace('.mp4', '.mov');
}

function montarPlano(planoBruto, baseDir) {
  const p = structuredClone(planoBruto);
  p.formato = p.formato ?? 'reel';
  p.dim = FORMATOS[p.formato];
  if (!p.dim) throw new Error(`Formato inválido: ${p.formato}`);
  p.visual = { look: marca.look, enquadramento: 'auto', estabilizar: false, ...(p.visual || {}) };
  p.transicao = p.transicao ?? marca.transicao ?? 'corte';
  p.audioOriginal = p.audioOriginal ?? (p.musica?.arquivo ? 0.12 : 1);
  if (!p.clipes?.length) throw new Error('O plano precisa de pelo menos um clipe.');
  const fontes = new Map();
  p.clipes = p.clipes.map((c) => {
    const caminho = resolver(path.isAbsolute(c.arquivo) ? c.arquivo : fs.existsSync(path.join(baseDir, c.arquivo)) ? path.join(baseDir, c.arquivo) : c.arquivo);
    if (!fontes.has(caminho)) fontes.set(caminho, sondar(caminho));
    const info = fontes.get(caminho);
    const tipo = tipoDe(caminho);
    const clipe = { ...c, caminho, tipo, largura: info.largura, altura: info.altura, temAudio: info.temAudio, duracaoFonte: info.duracao };
    clipe.velocidade = c.velocidade ?? 1;
    if (tipo === 'foto') { clipe.inicio = 0; clipe.fim = c.duracao ?? 2.5; clipe.velocidade = 1; }
    else {
      clipe.inicio = Math.max(0, c.inicio ?? 0);
      clipe.fim = Math.min(info.duracao, c.fim ?? info.duracao);
      if (clipe.fim - clipe.inicio < 0.2) throw new Error(`Corte curto demais em ${c.arquivo} (${c.inicio}-${c.fim}).`);
    }
    return clipe;
  });
  return p;
}

function editar(planoArquivo, { rascunho = false } = {}) {
  const planoPath = resolver(planoArquivo);
  const plano = montarPlano(JSON.parse(fs.readFileSync(planoPath, 'utf8')), path.dirname(planoPath));
  const { w: W, h: H } = plano.dim;
  const nome = (plano.titulo || 'publicacao').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  // Comercial de outra marca: o plano pode trazer as cores dela (senão usa as do Brendo).
  const marcaP = plano.cores ? { ...marca, cores: { ...marca.cores, ...plano.cores } } : marca;

  // Música: corta na batida, se pedido.
  let musica = null;
  if (plano.musica?.arquivo) {
    musica = { ...plano.musica, caminho: resolver(plano.musica.arquivo) };
    musica.inicio = musica.inicio ?? 0;
    if (musica.cortesNaBatida !== false) {
      // BPM conhecido (trilha composta/gerada): grade exata a partir de musica.fase; senão, detecta.
      const b = musica.bpm
        ? { bpm: musica.bpm, batidas: Array.from({ length: 2000 }, (_, k) => +((musica.fase ?? 0) + (k * 60) / musica.bpm).toFixed(4)) }
        : batidas(musica.caminho);
      musica.bpm = b.bpm;
      alinharNaBatida(plano.clipes, b.batidas.filter((x) => x >= musica.inicio), musica.inicio);
    }
  }
  // Tempo global de cada clipe e grade de batidas (para o zoom pulsar no ritmo).
  let acumulado = 0;
  for (const c of plano.clipes) {
    // Cada corte cai no quadro mais próximo do tempo ideal na linha do tempo global (30 fps),
    // assim cortes curtos (1 batida) não acumulam atraso.
    const ideal = (c.fim - c.inicio) / c.velocidade;
    c.quadros = Math.max(1, Math.round((acumulado + ideal) * 30) - Math.round(acumulado * 30));
    c.duracaoSaida = c.quadros / 30;
    c.inicioGlobal = acumulado;
    acumulado += ideal;
    if (musica?.bpm) { c.batida = 60 / musica.bpm; c.batidaFase = (musica.fase ?? 0) - (musica.inicio ?? 0); }
    c.pulso = c.pulso ?? plano.visual.pulso ?? false;
  }
  const legendasFala = plano.legendas?.fala ? legendasDaFala(plano) : [];

  fs.mkdirSync(SAIDA, { recursive: true });
  const tmp = path.join(SAIDA, `.edicao-${randomUUID().slice(0, 8)}`);
  fs.mkdirSync(path.join(tmp, 'fontes'), { recursive: true });
  for (const f of fs.readdirSync(FONTES).filter((f) => f.endsWith('.ttf'))) fs.copyFileSync(path.join(FONTES, f), path.join(tmp, 'fontes', f));

  try {
    const partes = plano.clipes.map((c, i) => renderizarClipe(c, i, plano, tmp));

    // Junta os clipes (corte seco ou transição curta).
    const durs = plano.clipes.map((c) => c.duracaoSaida);
    const tr = { corte: null, fade: 'fade', flash: 'fadewhite', zoom: 'zoomin', deslize: 'slideup', escuro: 'fadeblack' }[plano.transicao];
    const dT = 0.22;
    const entradas = partes.flatMap((p) => ['-i', p]);
    const fc = [];
    let total;
    if (!tr || partes.length === 1) {
      fc.push(`${partes.map((_, i) => `[${i}:v][${i}:a]`).join('')}concat=n=${partes.length}:v=1:a=1[vj][aj]`);
      total = durs.reduce((s, d) => s + d, 0);
    } else {
      let v = '[0:v]', a = '[0:a]', acc = durs[0];
      for (let i = 1; i < partes.length; i++) {
        const off = acc - dT;
        fc.push(`${v}[${i}:v]xfade=transition=${tr}:duration=${dT}:offset=${num(off)}[v${i}]`);
        fc.push(`${a}[${i}:a]acrossfade=d=${dT}[a${i}]`);
        v = `[v${i}]`; a = `[a${i}]`; acc = off + durs[i];
      }
      fc.push(`${v}null[vj]`, `${a}anull[aj]`);
      total = acc;
    }

    // Textos animados.
    const textos = [...(plano.textos || []), ...legendasFala.map((l) => ({
      texto: l.texto, palavras: l.palavras.map((w) => ({ p: w.p, i: w.i - l.inicio, f: w.f - l.inicio })),
      estilo: 'fala', inicio: l.inicio, fim: l.fim, posicao: plano.legendas.posicao ?? 'baixo', animacao: 'karaoke',
    }))];
    if (marca.assinatura && marca.perfil) textos.push({ texto: marca.perfil, estilo: 'rotulo', inicio: Math.max(0, total - 2), fim: total, posicao: 'rodape', animacao: 'fade' });
    fs.writeFileSync(path.join(tmp, 'textos.ass'), gerarAss(textos, marcaP, { largura: W, altura: H }));
    const imagens = (plano.imagens || []).filter((im) => im?.arquivo);
    fc.push(`[vj]split=2[vlimpo][vt0]`, `[vt0]ass=textos.ass:fontsdir=fontes${imagens.length ? '[vtx0]' : '[vt]'}`);

    // Áudio: original + música, normalizado para o padrão do Instagram (-14 LUFS).
    const audioIn = [];
    const orig = plano.audioOriginal;
    if (musica) {
      audioIn.push('-ss', num(musica.inicio), '-i', musica.caminho);
      const mi = partes.length;
      const vol = musica.volume ?? 1;
      fc.push(`[aj]volume=${num(orig)}[ao]`);
      fc.push(`[${mi}:a:0]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${num(total)},afade=t=in:d=0.25,afade=t=out:st=${num(Math.max(0, total - 1.2))}:d=1.2,volume=${num(vol)}[am]`);
      fc.push(`[ao][am]amix=inputs=2:duration=longest:normalize=0,atrim=0:${num(total)},loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[af]`);
    } else if (orig > 0) {
      fc.push(`[aj]volume=${num(orig)},atrim=0:${num(total)},loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[af]`);
    } else {
      fc.push(`[aj]volume=0,atrim=0:${num(total)}[af]`);
    }

    // Imagens por cima do vídeo (logo, selo de oferta): aparecem e somem com fade.
    const imagensIn = [];
    imagens.forEach((im, k) => {
      const idx = partes.length + (musica ? 1 : 0) + k;
      imagensIn.push('-loop', '1', '-framerate', '30', '-t', num(total), '-i', resolver(im.arquivo));
      const i = Math.max(0, Number(im.inicio ?? 0)), f = Math.min(total, Number(im.fim ?? total));
      const w = Math.round(W * Math.min(0.9, Math.max(0.08, Number(im.largura ?? 0.3))) / 2) * 2;
      const pos = im.posicao ?? 'topo';
      const x = { 'topo-esquerda': '60', 'topo-direita': `${W}-w-60` }[pos] ?? '(W-w)/2';
      const y = { topo: `${Math.round(H * 0.08)}`, 'topo-esquerda': '70', 'topo-direita': '70', centro: `(H-h)/2-${Math.round(H * 0.06)}`, baixo: `${Math.round(H * 0.62)}`, rodape: `H-h-${Math.round(H * 0.1)}` }[pos]
        ?? (typeof pos === 'number' ? `${Math.round(H * pos)}-h/2` : `${Math.round(H * 0.08)}`);
      fc.push(`[${idx}:v]scale=${w}:-2,format=rgba,fade=t=in:st=${num(i)}:d=0.3:alpha=1,fade=t=out:st=${num(Math.max(i, f - 0.3))}:d=0.3:alpha=1[im${k}]`);
      fc.push(`[vtx${k}][im${k}]overlay=x=${x}:y=${y}:enable='between(t,${num(i)},${num(f)})'${k === imagens.length - 1 ? '[vt]' : `[vtx${k + 1}]`}`);
    });

    const final = plano.formato === 'feed' ? 'feed.mp4' : `${nome}.mp4`;
    const q = rascunho ? ['-preset', 'veryfast', '-crf', '23'] : ['-preset', 'slow', '-crf', '17', '-maxrate', '14M', '-bufsize', '28M'];
    ff([...entradas, ...audioIn, ...imagensIn, '-filter_complex', fc.join(';'),
      '-map', '[vt]', '-map', '[af]', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.1', ...q,
      '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-r', '30', '-g', '60', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-t', num(total), final,
      '-map', '[vlimpo]', '-an', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '16', 'limpo.mp4'], { cwd: tmp });

    // Capa: quadro limpo + título grande, e prévia de como fica na grade do perfil (3:4).
    const capa = plano.capa ?? {};
    const tCapa = Math.min(total - 0.05, capa.tempo ?? Math.min(1.2, total / 2));
    const textoCapa = capa.texto ?? plano.textos?.find((t) => (t.estilo ?? 'titulo') === 'titulo')?.texto;
    fs.writeFileSync(path.join(tmp, 'capa.ass'), gerarAss(textoCapa ? [{ texto: textoCapa, estilo: 'capa', inicio: 0, fim: 10, posicao: capa.posicao ?? 'centro', animacao: 'nenhuma' }] : [], marcaP, { largura: W, altura: H }));
    ff(['-ss', num(tCapa), '-i', 'limpo.mp4', '-vf', 'ass=capa.ass:fontsdir=fontes', '-frames:v', '1', '-q:v', '2', 'capa.jpg'], { cwd: tmp });
    if (H > 1440) ff(['-i', 'capa.jpg', '-vf', `crop=1080:1440:0:${(H - 1440) / 2}`, '-q:v', '3', 'capa-grade.jpg'], { cwd: tmp });
    // Post de foto: também entrega a imagem parada (com os textos) para publicar como foto.
    if (plano.clipes.every((c) => c.tipo === 'foto')) {
      ff(['-ss', num(Math.max(0, Math.min(total - 0.5, total * 0.6))), '-i', final, '-frames:v', '1', '-q:v', '2', 'foto.jpg'], { cwd: tmp });
    }

    // Entrega.
    // Rascunho vai para publicacoes/.rascunhos e é sobrescrito a cada tentativa.
    let destino;
    if (rascunho) {
      destino = path.join(SAIDA, '.rascunhos', nome);
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.rmSync(destino, { recursive: true, force: true });
    } else {
      destino = path.join(SAIDA, nome);
      for (let n = 2; fs.existsSync(destino); n++) destino = path.join(SAIDA, `${nome}-${n}`);
    }
    const entrega = path.join(tmp, 'entrega');
    fs.mkdirSync(entrega);
    for (const f of [final, 'capa.jpg', 'capa-grade.jpg', 'foto.jpg']) if (fs.existsSync(path.join(tmp, f))) fs.renameSync(path.join(tmp, f), path.join(entrega, f));
    // Segunda passada de volume: vídeos curtos saem do loudnorm fora do alvo.
    const medido = loudness(path.join(entrega, final));
    if (medido.lufs !== null && medido.lufs > -60 && Math.abs(medido.lufs + 14) > 1) {
      const ajustado = path.join(tmp, 'ajustado.mp4');
      ff(['-i', path.join(entrega, final), '-map', '0', '-c:v', 'copy', '-af', `volume=${num(-14 - medido.lufs, 2)}dB,alimiter=limit=0.85:level=false`,
        '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', ajustado]);
      fs.renameSync(ajustado, path.join(entrega, final));
    }
    const relatorio = conferir(path.join(entrega, final), { previa: path.join(entrega, 'previa.jpg'), cwd: tmp });
    fs.writeFileSync(path.join(entrega, 'publicacao.txt'), textoPublicacao(plano, musica, total));
    const planoSalvo = { ...planoBruto(planoPath), _render: { duracao: +total.toFixed(2), bpm: musica?.bpm, cortes: plano.clipes.map((c) => [c.inicio, c.fim]), legendasFala } };
    fs.writeFileSync(path.join(entrega, 'plano.json'), JSON.stringify(planoSalvo, null, 2));
    fs.renameSync(entrega, destino);

    if (!rascunho) {
      const reg = lerRegistro();
      const data = new Date().toISOString().slice(0, 10);
      for (const c of plano.clipes) reg[hashArquivo(c.caminho)] = { entrega: rel(destino), data };
      salvarRegistro(reg);
    }
    return { entrega: rel(destino), video: rel(path.join(destino, final)), capa: rel(path.join(destino, 'capa.jpg')), previa: rel(path.join(destino, 'previa.jpg')), duracao: +total.toFixed(2), bpm: musica?.bpm, conferencia: relatorio };
  } finally {
    if (path.dirname(tmp) === SAIDA && fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true });
  }
}
const planoBruto = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

// Legendas da fala: pega as palavras transcritas (transcrever.py → .analise/<hash>/transcricao.json)
// que caem dentro de cada corte e leva para o tempo do vídeo final (considera velocidade).
// Junta em blocos curtos (até `maxPalavras`), quebrando em pausa ou pontuação.
function legendasDaFala(plano) {
  const max = plano.legendas.maxPalavras ?? 3;
  const palavras = [];
  for (const c of plano.clipes) {
    if (c.tipo !== 'video' || !c.temAudio) continue;
    const arq = path.join(ANALISES, hashArquivo(c.caminho).slice(0, 12), 'transcricao.json');
    if (!fs.existsSync(arq)) throw new Error(`Falta transcrever ${rel(c.caminho)} (rode transcrever.py) para pôr a legenda da fala.`);
    const fimGlobal = c.inicioGlobal + c.duracaoSaida;
    for (const t of JSON.parse(fs.readFileSync(arq, 'utf8')).trechos) {
      for (const w of t.palavras) {
        const meio = (w.i + w.f) / 2;
        if (meio < c.inicio || meio >= c.fim) continue;
        const i = Math.max(c.inicioGlobal, c.inicioGlobal + (w.i - c.inicio) / c.velocidade);
        const f = Math.min(fimGlobal, c.inicioGlobal + (w.f - c.inicio) / c.velocidade);
        if (f - i > 0.02) palavras.push({ p: w.p, i: +i.toFixed(3), f: +f.toFixed(3) });
      }
    }
  }
  const blocos = [];
  let atual = [];
  const fechar = () => { if (atual.length) blocos.push(atual); atual = []; };
  palavras.forEach((w, k) => {
    if (atual.length && (atual.length >= max || w.i - atual.at(-1).f > 0.6)) fechar();
    atual.push(w);
    if (/[.!?…]$/.test(w.p) || k === palavras.length - 1) fechar();
  });
  return blocos.map((b, k) => {
    const prox = blocos[k + 1]?.[0].i ?? Infinity;
    // Segura o bloco na tela até o próximo começar (se a pausa for curta), para não piscar.
    const fim = prox - b.at(-1).f < 0.5 ? prox : b.at(-1).f + 0.25;
    return { texto: b.map((w) => w.p).join(' '), inicio: b[0].i, fim: +fim.toFixed(3), palavras: b };
  });
}

function textoPublicacao(plano, musica, total) {
  const linhas = [];
  if (plano.legenda) linhas.push(plano.legenda.trim(), '');
  if (plano.hashtags?.length) linhas.push(plano.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' '), '');
  linhas.push('---');
  if (musica) {
    linhas.push(`Música no vídeo: ${musica.nome ?? path.basename(musica.caminho)}${musica.bpm ? ` (${musica.bpm} BPM, cortes na batida)` : ''}`);
    if (musica.credito) linhas.push(`Crédito: ${musica.credito}`);
  }
  if (plano.musicaSugerida) linhas.push(`Música sugerida para adicionar no Instagram: ${plano.musicaSugerida}`);
  if (plano.dica) linhas.push(`Dica de postagem: ${plano.dica}`);
  linhas.push(`Duração: ${total.toFixed(1)} s · Originais: ${[...new Set(plano.clipes.map((c) => path.basename(c.caminho)))].join(', ')}`);
  return linhas.join('\r\n') + '\r\n';
}

// ---------- conferir ----------
function conferir(arquivo, { previa, cwd } = {}) {
  const arq = resolver(arquivo);
  const i = sondar(arq);
  const avisos = [];
  const tipo = tipoDe(arq);
  if (tipo === 'foto') return { tela: `${i.largura}x${i.altura}`, avisos };
  if (i.largura !== 1080 || ![1920, 1350, 1080].includes(i.altura)) avisos.push(`dimensão ${i.largura}x${i.altura} fora do padrão`);
  if (i.codec !== 'h264' || i.pixFmt !== 'yuv420p') avisos.push(`vídeo ${i.codec}/${i.pixFmt} (esperado h264/yuv420p)`);
  if (Math.round(i.fps) !== 30) avisos.push(`fps ${i.fps.toFixed(2)} (esperado 30)`);
  if (!i.temAudio) avisos.push('sem faixa de áudio');
  else if (i.audioCodec !== 'aac' || i.audioRate !== 48000) avisos.push(`áudio ${i.audioCodec}/${i.audioRate}`);
  const [min, max] = marca.duracaoIdeal ?? [7, 20];
  if (i.duracao < 3) avisos.push('muito curto (<3 s)');
  else if (i.duracao > 90) avisos.push('passa de 90 s — Reels longos perdem alcance');
  else if (i.duracao < min || i.duracao > max) avisos.push(`duração ${i.duracao.toFixed(1)} s fora da faixa ideal ${min}-${max} s`);
  const log = ff(['-i', arq, '-vf', 'blackdetect=d=0.25:pix_th=0.08,freezedetect=n=0.002:d=2', '-an', '-f', 'null', '-'], { permitirFalha: true });
  const pretos = (log.match(/black_start/g) || []).length;
  const congelados = (log.match(/freeze_start/g) || []).length;
  if (pretos) avisos.push(`${pretos} trecho(s) de tela preta`);
  if (congelados) avisos.push(`${congelados} trecho(s) com imagem parada por 2 s ou mais`);
  const loud = i.temAudio ? loudness(arq) : null;
  if (loud?.lufs !== null && loud && loud.lufs > -60 && Math.abs(loud.lufs + 14) > 2.5) avisos.push(`volume ${loud.lufs} LUFS (ideal ≈ -14)`);
  if (previa) {

    folhaDeContato(arq, previa, { colunas: 5, linhas: 2, largura: 300 });
  }
  return { tela: `${i.largura}x${i.altura}`, duracao: +i.duracao.toFixed(2), lufs: loud?.lufs ?? null, avisos };
}

// ---------- auto: fila inteira sem intervenção ----------
function planoAutomatico(item) {
  const a = analisar(item.arquivo);
  const nome = path.basename(item.arquivo, path.extname(item.arquivo));
  const clima = /corrida|esteira|cardio/i.test(nome) ? 'foco' : 'energia';
  if (a.tipo === 'foto') {
    return { titulo: nome, formato: 'feed', clipes: [{ arquivo: item.arquivo, duracao: 6, zoom: [1, 1.08] }], textos: [], musicaSugerida: marca.musicasPorClima[clima][0] };
  }
  const [min, max] = marca.duracaoIdeal;
  // Sem entrada/saída de cena; fica com o fim da série (as repetições mais difíceis).
  let { inicio, fim } = a.serie ?? { inicio: 0, fim: a.duracao };
  if (fim - inicio < min) { inicio = Math.max(0, fim - min); fim = Math.min(a.duracao, inicio + min); }
  const alvo = Math.min(max, 12);
  if (fim - inicio > alvo) inicio = fim - alvo;
  return {
    titulo: nome,
    clipes: [{ arquivo: item.arquivo, inicio: +inicio.toFixed(2), fim: +fim.toFixed(2), zoom: [1, 1.08], foco: a.acaoNoQuadro?.x ?? 0.5, focoY: a.acaoNoQuadro?.y ?? 0.5 }],
    textos: [{ texto: clima === 'foco' ? 'No meu *ritmo*' : 'Mais uma *rep*', estilo: 'titulo', inicio: 0, fim: 2.4 }],
    audioOriginal: 0,
    musicaSugerida: marca.musicasPorClima[clima][0],
  };
}

// ---------- CLI ----------
const [cmd, ...args] = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const saida = (x) => console.log(JSON.stringify(x, null, 2));
try {
  switch (cmd) {
    case 'listar': saida(listar({ todos: flag('todos') })); break;
    case 'analisar': {
      const alvos = args.filter((a) => !a.startsWith('--'));
      const lista = alvos.length ? alvos : listar().filter((i) => i.tipo === 'video' || i.tipo === 'foto').map((i) => i.arquivo);
      for (const a of lista) saida(analisar(a));
      break;
    }
    case 'batidas': {
      const b = batidas(resolver(args[0]));
      saida({ bpm: b.bpm, duracao: +b.duracao.toFixed(2), primeiras: b.batidas.slice(0, 32) });
      break;
    }
    case 'editar': saida(editar(args.find((a) => !a.startsWith('--')), { rascunho: flag('rascunho') })); break;
    case 'conferir': {
      const alvo = resolver(args[0]);
      saida(conferir(alvo, { previa: path.join(path.dirname(alvo), 'previa.jpg') }));
      break;
    }
    case 'auto': {
      let falhas = 0;
      for (const item of listar().filter((i) => i.tipo === 'video' || i.tipo === 'foto')) {
        try {
          const plano = planoAutomatico(item);
          fs.mkdirSync(path.join(RAIZ, 'planos'), { recursive: true });
          const p = path.join(RAIZ, 'planos', `auto-${item.hash}.json`);
          fs.writeFileSync(p, JSON.stringify(plano, null, 2));
          const r = editar(p, { rascunho: flag('rascunho') });
          console.log(`${item.arquivo} → ${r.video} (${r.duracao} s)${r.conferencia.avisos.length ? ' | avisos: ' + r.conferencia.avisos.join('; ') : ''}`);
        } catch (e) { falhas++; console.error(`Falhou ${item.arquivo}: ${e.message}`); }
      }
      if (falhas) process.exitCode = 1;
      break;
    }
    default:
      console.log(`Estúdio do Brendo
  node estudio.mjs listar [--todos]          mídias novas em editaveis/
  node estudio.mjs analisar [arquivo...]     folha de contato, movimento e trechos com ação
  node estudio.mjs batidas <musica>          BPM e batidas para cortar no ritmo
  node estudio.mjs editar <plano.json> [--rascunho]
  node estudio.mjs conferir <video>          checa padrão do Instagram e gera previa.jpg
  node estudio.mjs auto                      edita a fila inteira com padrões automáticos`);
  }
} catch (e) {
  console.error(`Erro: ${e.message}`);
  process.exitCode = 1;
}
