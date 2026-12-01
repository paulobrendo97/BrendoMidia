// Utilitários de mídia: FFmpeg, sondagem, hash, análise de movimento e batidas.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ENTRADA = path.join(RAIZ, 'editaveis');
export const SAIDA = path.join(RAIZ, 'publicacoes');
export const ANALISES = path.join(RAIZ, '.analise');
export const FONTES = path.join(RAIZ, 'ferramentas', 'fontes');

export const FOTOS = ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.tif', '.tiff', '.avif', '.heic'];
export const VIDEOS = ['.mp4', '.mov', '.mkv', '.avi', '.webm', '.m4v', '.mts', '.m2ts', '.3gp', '.gif'];
export const AUDIOS = ['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.opus'];

function acharBinario(nome) {
  const pilha = [path.join(RAIZ, 'ferramentas')];
  while (pilha.length) {
    const dir = pilha.pop();
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) pilha.push(p);
      else if (e.name.toLowerCase() === nome) return p;
    }
  }
  throw new Error(`${nome} não encontrado em ferramentas/`);
}
export const FFMPEG = acharBinario('ffmpeg.exe');
export const FFPROBE = acharBinario('ffprobe.exe');

export const num = (v, casas = 3) => Number(v).toFixed(casas).replace(/\.?0+$/, '') || '0';

export function ff(args, { cwd, permitirFalha = false } = {}) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostdin', '-y', ...args], {
    cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true,
  });
  if (r.status !== 0 && !permitirFalha) {
    const fim = (r.stderr || '').trim().split('\n').slice(-12).join('\n');
    throw new Error(`FFmpeg falhou:\n${fim}`);
  }
  return r.stderr || '';
}

export function ffBruto(args) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostdin', '-loglevel', 'error', ...args], {
    maxBuffer: 1024 * 1024 * 1024, windowsHide: true,
  });
  if (r.status !== 0) throw new Error(`FFmpeg falhou: ${r.stderr?.toString().slice(-600)}`);
  return r.stdout;
}

export function sondar(arquivo) {
  const r = spawnSync(FFPROBE, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', arquivo], {
    encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true,
  });
  if (r.status !== 0) throw new Error(`Não consegui ler ${arquivo}`);
  const d = JSON.parse(r.stdout);
  const v = d.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const a = d.streams.find((s) => s.codec_type === 'audio');
  let rot = 0;
  if (v) {
    const sd = (v.side_data_list || []).find((s) => s.rotation !== undefined);
    rot = Math.abs(Number(sd?.rotation ?? v.tags?.rotate ?? 0)) % 180;
  }
  const [fn, fd] = (v?.avg_frame_rate || v?.r_frame_rate || '30/1').split('/').map(Number);
  return {
    bruto: d,
    duracao: Number(d.format?.duration || v?.duration || 0),
    largura: v ? (rot === 90 ? v.height : v.width) : 0,
    altura: v ? (rot === 90 ? v.width : v.height) : 0,
    fps: fd ? fn / fd : 30,
    codec: v?.codec_name,
    pixFmt: v?.pix_fmt,
    perfil: v?.profile,
    temAudio: Boolean(a),
    audioCodec: a?.codec_name,
    audioRate: Number(a?.sample_rate || 0),
  };
}

export function hashArquivo(arquivo) {
  const h = createHash('sha256');
  const fd = fs.openSync(arquivo, 'r');
  const buf = Buffer.alloc(1 << 20);
  let n;
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  fs.closeSync(fd);
  return h.digest('hex').toUpperCase();
}

export const tipoDe = (arquivo) => {
  const ext = path.extname(arquivo).toLowerCase();
  if (FOTOS.includes(ext)) return 'foto';
  if (VIDEOS.includes(ext)) return 'video';
  if (AUDIOS.includes(ext)) return 'audio';
  return 'desconhecido';
};

export function listarArquivos(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listarArquivos(p));
    else out.push(p);
  }
  return out.sort();
}

export function tempoTexto(s) {
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
}

// Energia de movimento por janela (diferença média entre quadros, 0-255).
export function movimento(arquivo, janela = 0.5) {
  const larg = 96;
  const info = sondar(arquivo);
  const alt = Math.max(2, Math.round((larg * info.altura) / Math.max(1, info.largura) / 2) * 2);
  const fps = 10;
  const raw = ffBruto(['-i', arquivo, '-an', '-vf', `fps=${fps},scale=${larg}:${alt},format=gray`, '-f', 'rawvideo', '-']);
  const tam = larg * alt;
  const total = Math.floor(raw.length / tam);
  const porJanela = Math.max(1, Math.round(janela * fps));
  const valores = [];
  const serie = [0];
  const colunas = new Float64Array(larg), linhas = new Float64Array(alt);
  let soma = 0, cont = 0;
  for (let q = 1; q < total; q++) {
    let d = 0;
    const a = (q - 1) * tam, b = q * tam;
    for (let i = 0; i < tam; i += 2) {
      const dif = Math.abs(raw[a + i] - raw[b + i]);
      d += dif;
      if (dif > 12) { colunas[i % larg] += dif; linhas[Math.floor(i / larg)] += dif; }
    }
    const m = d / (tam / 2);
    serie.push(m);
    soma += m; cont++;
    if (cont === porJanela) { valores.push(soma / cont); soma = 0; cont = 0; }
  }
  if (cont) valores.push(soma / cont);
  // Onde a ação acontece (0 = esquerda/topo, 1 = direita/base): mediana da distribuição do movimento.
  const mediana = (h) => {
    const t = h.reduce((s, x) => s + x, 0);
    if (!t) return 0.5;
    let acc = 0;
    for (let i = 0; i < h.length; i++) { acc += h[i]; if (acc >= t / 2) return +((i + 0.5) / h.length).toFixed(2); }
    return 0.5;
  };
  return { janela, valores, serie, fps, focoX: mediana(colunas), focoY: mediana(linhas) };
}

// Repetições: movimento rítmico (autocorrelação da energia em janelas de 6 s).
export function repeticoes(mov, duracao) {
  const { serie, fps } = mov;
  const jan = 6 * fps, passo = fps;
  const marcas = [];
  for (let ini = 0; ini + jan <= serie.length; ini += passo) {
    const w = serie.slice(ini, ini + jan);
    const media = w.reduce((s, x) => s + x, 0) / w.length;
    const d = w.map((x) => x - media);
    const var0 = d.reduce((s, x) => s + x * x, 0);
    if (var0 < 1e-6 || media < 0.15) { marcas.push({ t: ini / fps, r: 0, lag: 0, media }); continue; }
    let melhor = 0, lagMelhor = 0;
    for (let lag = Math.round(0.8 * fps); lag <= Math.round(4.5 * fps); lag++) {
      let s = 0;
      for (let i = 0; i + lag < d.length; i++) s += d[i] * d[i + lag];
      const r = s / var0 * (d.length / (d.length - lag));
      if (r > melhor) { melhor = r; lagMelhor = lag; }
    }
    marcas.push({ t: ini / fps, r: melhor, lag: lagMelhor / fps, media });
  }
  const segs = [];
  for (const m of marcas) {
    const ritmico = m.r >= 0.4;
    const u = segs.at(-1);
    if (ritmico && u && m.t <= u.fim) { u.fim = Math.min(duracao, m.t + 6); u.lags.push(m.lag); u.rs.push(m.r); u.medias.push(m.media); }
    else if (ritmico) segs.push({ inicio: m.t, fim: Math.min(duracao, m.t + 6), lags: [m.lag], rs: [m.r], medias: [m.media] });
  }
  return segs.filter((s) => s.fim - s.inicio >= 4).map((s) => {
    const lag = s.lags.sort((a, b) => a - b)[Math.floor(s.lags.length / 2)];
    return {
      inicio: +s.inicio.toFixed(1), fim: +s.fim.toFixed(1),
      cicloSeg: +lag.toFixed(2),
      confianca: +(s.rs.reduce((a, b) => a + b, 0) / s.rs.length).toFixed(2),
    };
  });
}

// Trechos com ação: janelas acima do limiar, unindo pausas curtas.
export function trechosAtivos(mov, duracao, { minimo = 1.2, folga = 0.8 } = {}) {
  const v = mov.valores;
  if (!v.length) return [];
  const ord = [...v].sort((a, b) => a - b);
  const p25 = ord[Math.floor(ord.length * 0.25)];
  const p85 = ord[Math.floor(ord.length * 0.85)];
  const limiar = p25 + (p85 - p25) * 0.35;
  const out = [];
  let ini = null;
  v.forEach((x, i) => {
    const t = i * mov.janela;
    if (x >= limiar && ini === null) ini = t;
    if (x < limiar && ini !== null) { out.push([ini, t]); ini = null; }
  });
  if (ini !== null) out.push([ini, duracao]);
  const unidos = [];
  for (const t of out) {
    const u = unidos.at(-1);
    if (u && t[0] - u[1] <= folga) u[1] = t[1];
    else unidos.push([...t]);
  }
  return unidos
    .filter(([a, b]) => b - a >= minimo)
    .map(([a, b]) => {
      const i0 = Math.floor(a / mov.janela), i1 = Math.ceil(b / mov.janela);
      const seg = v.slice(i0, i1);
      return { inicio: +a.toFixed(2), fim: +Math.min(b, duracao).toFixed(2), energia: +(seg.reduce((s, x) => s + x, 0) / seg.length).toFixed(2) };
    });
}

export function barras(valores, largura = 60) {
  const blocos = '▁▂▃▄▅▆▇█';
  if (!valores.length) return '';
  const passo = Math.max(1, Math.ceil(valores.length / largura));
  const amostra = [];
  for (let i = 0; i < valores.length; i += passo) amostra.push(Math.max(...valores.slice(i, i + passo)));
  const max = Math.max(...amostra) || 1;
  return amostra.map((x) => blocos[Math.min(7, Math.floor(Math.sqrt(x / max) * 7.99))]).join('');
}

export function silencios(arquivo) {
  const log = ff(['-i', arquivo, '-map', '0:a:0', '-vn', '-af', 'silencedetect=n=-35dB:d=0.6', '-f', 'null', '-'], { permitirFalha: true });
  const out = [];
  let ini = null;
  for (const l of log.split('\n')) {
    let m = l.match(/silence_start: ([\d.]+)/);
    if (m) ini = Number(m[1]);
    m = l.match(/silence_end: ([\d.]+)/);
    if (m && ini !== null) { out.push([+ini.toFixed(2), +Number(m[1]).toFixed(2)]); ini = null; }
  }
  return out;
}

export function loudness(arquivo) {
  const log = ff(['-i', arquivo, '-map', '0:a:0', '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'], { permitirFalha: true });
  const i = log.match(/I:\s+(-?[\d.]+) LUFS/g);
  const p = log.match(/Peak:\s+(-?[\d.]+) dBFS/g);
  return {
    lufs: i ? Number(i.at(-1).match(/-?[\d.]+/)[0]) : null,
    pico: p ? Number(p.at(-1).match(/-?[\d.]+/)[0]) : null,
  };
}

// Batidas de uma música: envelope de ataques + autocorrelação para o BPM.
export function batidas(arquivo) {
  const sr = 11025, hop = 256;
  const raw = ffBruto(['-i', arquivo, '-vn', '-ac', '1', '-ar', String(sr), '-f', 'f32le', '-']);
  const amostras = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 4));
  const n = Math.floor(amostras.length / hop);
  const env = new Float32Array(n);
  let prev = 0, lp = 0;
  for (let i = 0; i < n; i++) {
    let e = 0, eg = 0;
    for (let j = i * hop; j < (i + 1) * hop; j++) {
      lp += 0.08 * (amostras[j] - lp); // graves pesam mais (bumbo)
      e += amostras[j] * amostras[j];
      eg += lp * lp;
    }
    const l = Math.log1p(1000 * (e + 4 * eg));
    env[i] = Math.max(0, l - prev);
    prev = l;
  }
  const fr = sr / hop;
  // Suaviza o envelope (triângulo de 3 quadros) para a autocorrelação tolerar pequenas variações.
  const suave = env.map((x, i) => 0.5 * x + 0.25 * ((env[i - 1] || 0) + (env[i + 1] || 0)));
  const pontuar = (bpm) => {
    const lag = (60 / bpm) * fr;
    let s = 0;
    for (let i = 0; i + lag * 2 < n; i++) s += suave[i] * (suave[Math.round(i + lag)] + 0.5 * suave[Math.round(i + 2 * lag)]);
    return s * (1 + 0.15 * Math.exp(-(((bpm - 120) / 30) ** 2))); // leve preferência por 90-150
  };
  let bpm = 120, melhor = -1;
  for (let b = 70; b <= 180; b += 0.5) { const s = pontuar(b); if (s > melhor) { melhor = s; bpm = b; } }
  for (let b = bpm - 0.5; b <= bpm + 0.5; b += 0.02) { const s = pontuar(b); if (s > melhor) { melhor = s; bpm = b; } }
  const lag = (60 / bpm) * fr;
  let fase = 0, melhorFase = -1;
  for (let f = 0; f < lag; f++) {
    let s = 0;
    for (let k = f; k < n; k += lag) s += suave[Math.round(k)] || 0;
    if (s > melhorFase) { melhorFase = s; fase = f; }
  }
  // Rastreio: cada batida prevista se reancora no ataque mais forte a até ±4 quadros (~90 ms).
  const media = env.reduce((s, x) => s + x, 0) / n;
  const lista = [];
  let k = fase;
  while (k < n) {
    let melhorK = Math.round(k), melhorV = env[melhorK] || 0;
    for (let d = -4; d <= 4; d++) {
      const j = Math.round(k) + d;
      if (j >= 0 && j < n && env[j] > melhorV) { melhorV = env[j]; melhorK = j; }
    }
    const ancora = melhorV > media * 2 ? melhorK : k;
    lista.push(+(ancora / fr).toFixed(3));
    k = ancora + lag;
  }
  return { bpm: +bpm.toFixed(1), batidas: lista, duracao: amostras.length / sr };
}

export function folhaDeContato(arquivo, destino, { colunas = 6, linhas = 4, largura = 240 } = {}) {
  const info = sondar(arquivo);
  const quadros = colunas * linhas;
  const passo = Math.max(0.25, info.duracao / quadros);
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'brendo-'));
  fs.copyFileSync(path.join(FONTES, 'BarlowCondensed-ExtraBold.ttf'), path.join(cwd, 'f.ttf'));
  destino = path.resolve(destino);
  // Pega o primeiro quadro em cada marca (passo/2, passo*1.5, ...) e escreve o tempo real dele.
  const vf = [
    `select='gte(t\\,${num(passo / 2)})*(isnan(prev_selected_t)+gte(t-prev_selected_t\\,${num(passo - 0.02)}))'`,
    `scale=${largura}:-2`,
    `drawtext=fontfile=f.ttf:text='%{pts\\:hms}':x=6:y=6:fontsize=26:fontcolor=white:box=1:boxcolor=black@0.7:boxborderw=5`,
    `tile=${colunas}x${linhas}:padding=4:color=0x111111`,
  ].join(',');
  try {
    ff(['-i', arquivo, '-vf', vf, '-fps_mode', 'passthrough', '-frames:v', '1', '-q:v', '3', destino], { cwd });
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
  return { passo };
}

// Núcleo da série: apara a entrada e a saída de cena (andar até o aparelho, pegar o celular).
export function nucleoDaSerie(mov, duracao) {
  const v = mov.valores, j = mov.janela;
  if (v.length < 6) return { inicio: 0, fim: +duracao.toFixed(2) };
  const meio = v.slice(Math.floor(v.length * 0.25), Math.ceil(v.length * 0.75)).sort((a, b) => a - b);
  const med = meio[Math.floor(meio.length / 2)] || 0.01;
  const fora = (x) => x > med * 1.9 || x < med * 0.3;
  // Uma janela isolada fora do padrão não conta: exige 2 seguidas para cortar.
  let i = 0;
  while (i < v.length * 0.4 && (fora(v[i]) || fora(v[i + 1] ?? 0))) i++;
  let k = v.length - 1;
  while (k > v.length * 0.6 && (fora(v[k]) || fora(v[k - 1] ?? 0))) k--;
  return { inicio: +(i * j).toFixed(2), fim: +Math.min(duracao, (k + 1) * j).toFixed(2), energiaMediana: +med.toFixed(2) };
}
