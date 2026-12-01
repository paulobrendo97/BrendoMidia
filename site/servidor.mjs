#!/usr/bin/env node
// Estúdio do Brendo — site local (só abre neste PC: http://127.0.0.1:4545).
// Escolhe vídeos, pede ideias à IA, transcreve a fala e monta o projeto no CapCut.
// Uso: node site/servidor.mjs   (ou dê dois cliques em "Abrir estúdio.cmd")
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import os from 'node:os';
import { RAIZ, ENTRADA, SAIDA, ANALISES, FONTES, FFMPEG, sondar, hashArquivo, tipoDe, listarArquivos, num } from '../lib/midia.mjs';
import { pedirIdeias, ajustarIdeia, validarIdeia, acharClaude, pedirComercial } from './ia.mjs';
import { iniciarPonte } from './ponte.mjs';
import { chaveRunway, saldo as saldoRunway, runwayClipe, custoClipe } from '../lib/runway.mjs';

const PORTA = Number(process.env.PORTA || 4545);
const PAGINA = path.join(RAIZ, 'site', 'pagina');
const MUSICAS = path.join(RAIZ, 'musicas');
const PYTHON = path.join(RAIZ, 'ferramentas', 'VectCutAPI', 'venv', 'Scripts', 'python.exe');
const CAPCUT = path.join(process.env.LOCALAPPDATA || '', 'CapCut', 'Apps', 'CapCut.exe');
const PROJETOS_CAPCUT = path.join(process.env.LOCALAPPDATA || '', 'CapCut', 'User Data', 'Projects', 'com.lveditor.draft');
const MINIATURAS = path.join(ANALISES, 'miniaturas');
const IDEIAS = path.join(ANALISES, 'ideias');
// Pastas que o navegador pode ler (tudo dentro de BrendoMidia).
const LEITURA = ['editaveis', 'musicas', 'publicacoes', '.analise', 'referencias', 'comerciais', 'runway'];
// Pastas de onde um plano pode tirar mídia (fotos do comercial e cenas geradas pelo Runway incluídas).
const MIDIA_PLANO = ['editaveis', 'musicas', 'comerciais', 'runway'];
const COMERCIAIS = path.join(RAIZ, 'comerciais', 'arquivos');

const CONFIG = path.join(ANALISES, 'config.json');
// Caminho mostrado na página: relativo dentro do estúdio, completo nas pastas de fora.
const rel = (p) => {
  const r = path.relative(RAIZ, p);
  return (r.startsWith('..') || path.isAbsolute(r) ? path.resolve(p) : r).replaceAll('\\', '/');
};
const slug = (s) => String(s || 'video').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'video';
const igualCaminho = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const dentroDe = (abs, pasta) => igualCaminho(abs, pasta) || path.resolve(abs).toLowerCase().startsWith(path.resolve(pasta).toLowerCase().replace(/[\\/]$/, '') + path.sep);

// ---------- configuração: pastas de vídeos do PC e pasta onde salvar ----------
function lerConfig() {
  try {
    const c = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
    return { pastas: (c.pastas || []).filter((p) => fs.existsSync(p)), salvarEm: c.salvarEm && fs.existsSync(c.salvarEm) ? c.salvarEm : null };
  } catch { return { pastas: [], salvarEm: null }; }
}
function pastaValida(caminho) {
  const c = String(caminho || '');
  if (!path.isAbsolute(c) || !fs.existsSync(c) || !fs.statSync(c).isDirectory()) throw new Erro(400, 'Pasta não encontrada.');
  return path.resolve(c);
}
function atualizarConfig(b) {
  const c = lerConfig();
  if (b.adicionar) {
    const abs = pastaValida(b.adicionar);
    if (/^[A-Z]:\\?$/i.test(abs)) throw new Erro(400, 'Escolha uma pasta, não o disco inteiro.');
    if (dentroDe(abs, RAIZ)) throw new Erro(400, 'Essa pasta já faz parte do estúdio. Escolha outra.');
    if (dentroDe(RAIZ, abs)) throw new Erro(400, 'Essa pasta tem o estúdio dentro dela. Escolha uma pasta mais específica.');
    if (!c.pastas.some((p) => igualCaminho(p, abs))) c.pastas.push(abs);
  }
  if (b.remover) c.pastas = c.pastas.filter((p) => !igualCaminho(p, String(b.remover)));
  if ('salvarEm' in b) c.salvarEm = b.salvarEm ? pastaValida(b.salvarEm) : null;
  fs.mkdirSync(ANALISES, { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify(c, null, 2));
  return configPublica();
}
const configPublica = () => {
  const c = lerConfig();
  return { pastas: c.pastas.map((p) => ({ caminho: p, nome: path.basename(p) || p })), salvarEm: c.salvarEm, salvarPadrao: SAIDA };
};

// Navegador de pastas do PC: só nomes de pastas e quantos vídeos cada uma tem.
function navegar(caminho) {
  if (!caminho) {
    const casa = os.homedir();
    const atalhos = [['Área de trabalho', 'Desktop'], ['Downloads', 'Downloads'], ['Vídeos', 'Videos'], ['Imagens', 'Pictures'], ['Documentos', 'Documents'], ['Área de trabalho (OneDrive)', 'OneDrive/Desktop'], ['OneDrive', 'OneDrive']]
      .map(([nome, p]) => ({ nome, caminho: path.join(casa, p) })).filter((x) => fs.existsSync(x.caminho));
    const discos = [...'CDEFGHIJKLMNOPQRSTUVWXYZ'].filter((l) => fs.existsSync(`${l}:\\`)).map((l) => ({ nome: `Disco ${l}:`, caminho: `${l}:\\`, disco: true }));
    return { caminho: '', pai: null, pastas: [...atalhos, ...discos], videos: 0, exemplos: [] };
  }
  const abs = pastaValida(caminho);
  let itens;
  try { itens = fs.readdirSync(abs, { withFileTypes: true }); } catch { throw new Erro(403, 'O Windows não deixou abrir essa pasta.'); }
  const esconder = ['node_modules', 'System Volume Information', 'Windows', 'ProgramData', 'AppData', 'Program Files', 'Program Files (x86)', 'Recovery', 'PerfLogs'];
  const pastas = itens.filter((e) => e.isDirectory() && !/^[.$]/.test(e.name) && !esconder.includes(e.name))
    .map((e) => ({ nome: e.name, caminho: path.join(abs, e.name) })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const midias = itens.filter((e) => e.isFile() && ['video', 'foto'].includes(tipoDe(e.name))).map((e) => e.name);
  return { caminho: abs, pai: path.dirname(abs) === abs ? '' : path.dirname(abs), pastas: pastas.slice(0, 400), videos: midias.length, exemplos: midias.slice(0, 5) };
}

// Copia o vídeo pronto (e a capa) para a pasta que o Brendo escolheu.
function salvarNaPasta(videoAbs, titulo) {
  const { salvarEm } = lerConfig();
  if (!salvarEm) return null;
  const base = slug(titulo);
  let destino = path.join(salvarEm, `${base}.mp4`);
  for (let n = 2; fs.existsSync(destino); n++) destino = path.join(salvarEm, `${base} (${n}).mp4`);
  fs.copyFileSync(videoAbs, destino);
  const capa = path.join(path.dirname(videoAbs), 'capa.jpg');
  if (fs.existsSync(capa)) fs.copyFileSync(capa, destino.replace(/\.mp4$/, ' - capa.jpg'));
  return destino;
}

function dentro(caminho, raizes = LEITURA) {
  const abs = path.resolve(RAIZ, String(caminho || ''));
  const ok = raizes.some((r) => abs === path.join(RAIZ, r) || abs.startsWith(path.join(RAIZ, r) + path.sep))
    // vídeos das pastas que o Brendo escolheu (só os arquivos soltos nelas)
    || (raizes.includes('editaveis') && lerConfig().pastas.some((p) => igualCaminho(path.dirname(abs), p)));
  if (!ok) throw new Erro(403, 'Caminho fora das pastas do estúdio.');
  return abs;
}
class Erro extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// ---------- mídias (com cache por tamanho+data) ----------
// Guardado também em disco: calcular o hash de vídeo grande demora.
const CACHE_DISCO = path.join(ANALISES, 'cache-midias.json');
const cacheInfo = new Map(Object.entries((() => { try { return JSON.parse(fs.readFileSync(CACHE_DISCO, 'utf8')); } catch { return {}; } })()));
let gravarCache;
function infoMidia(abs) {
  const st = fs.statSync(abs);
  const chave = `${abs}|${st.size}|${st.mtimeMs}`;
  if (cacheInfo.has(chave)) return cacheInfo.get(chave);
  const tipo = tipoDe(abs);
  const item = { arquivo: rel(abs), nome: path.basename(abs), tipo, tamanho: st.size, data: st.mtime.toISOString() };
  try {
    const h = hashArquivo(abs);
    item.hash = h.slice(0, 12);
    const i = sondar(abs);
    Object.assign(item, { duracao: +i.duracao.toFixed(2), tela: i.largura ? `${i.largura}x${i.altura}` : null, audio: i.temAudio, vertical: i.altura > i.largura });
  } catch { item.aviso = 'não consegui ler este arquivo'; }
  cacheInfo.set(chave, item);
  clearTimeout(gravarCache);
  gravarCache = setTimeout(() => { try { fs.writeFileSync(CACHE_DISCO, JSON.stringify(Object.fromEntries(cacheInfo))); } catch {} }, 1500);
  return item;
}
const infoSegura = (arquivo) => {
  try { const abs = dentro(arquivo, MIDIA_PLANO); return fs.existsSync(abs) ? infoMidia(abs) : null; } catch { return null; }
};
function listarMidias() {
  const reg = fs.existsSync(path.join(SAIDA, 'registro.json')) ? JSON.parse(fs.readFileSync(path.join(SAIDA, 'registro.json'), 'utf8')) : {};
  const hashes = new Map(Object.entries(reg).map(([h, v]) => [h.slice(0, 12), v.entrega]));
  const itens = [];
  const fontes = [['editaveis', listarArquivos(ENTRADA)], ['musicas', listarArquivos(MUSICAS)]];
  // Pastas escolhidas no PC: só os arquivos soltos nelas (não varre subpastas).
  for (const p of lerConfig().pastas) {
    let arqs = [];
    try { arqs = fs.readdirSync(p, { withFileTypes: true }).filter((e) => e.isFile() && ['video', 'foto'].includes(tipoDe(e.name))).map((e) => path.join(p, e.name)); } catch {}
    fontes.push([p, arqs.slice(0, 300)]);
  }
  for (const [pasta, arquivos] of fontes) {
    for (const abs of arquivos) {
      const tipo = tipoDe(abs);
      if (!['video', 'foto', 'audio'].includes(tipo)) continue;
      const item = { ...infoMidia(abs), pasta };
      const ft = item.hash && path.join(ANALISES, item.hash, 'transcricao.json');
      item.transcrito = !!ft && fs.existsSync(ft);
      item.fala = item.transcrito && JSON.parse(fs.readFileSync(ft, 'utf8')).trechos.length > 0;
      item.usado = hashes.get(item.hash) ?? null;
      item.mini = item.hash && item.tipo !== 'audio' ? `m-${item.hash}` : null;
      itens.push(item);
    }
  }
  return itens.sort((a, b) => b.data.localeCompare(a.data));
}

function miniatura(arquivo, t) {
  const abs = dentro(arquivo);
  const info = infoMidia(abs);
  const tt = Math.max(0, Math.min(Number(t) || 0, (info.duracao || 0.1) - 0.05));
  fs.mkdirSync(MINIATURAS, { recursive: true });
  const destino = path.join(MINIATURAS, `${info.hash}-${tt.toFixed(1)}.jpg`);
  if (!fs.existsSync(destino)) {
    const entrada = info.tipo === 'foto' ? ['-i', abs] : ['-ss', num(tt), '-i', abs];
    execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...entrada, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', destino]);
  }
  return destino;
}

// ---------- tarefas demoradas (o navegador acompanha por /api/tarefa) ----------
const tarefas = new Map();
function novaTarefa(tipo, fn) {
  const t = { id: randomUUID().slice(0, 8), tipo, estado: 'rodando', etapa: 'começando', log: [], inicio: Date.now() };
  tarefas.set(t.id, t);
  const etapa = (txt) => { t.etapa = txt; t.log.push(`${new Date().toLocaleTimeString('pt-BR')} ${txt}`); console.log(`[${t.id}] ${txt}`); };
  Promise.resolve().then(() => fn(etapa, t)).then((r) => { t.resultado = r; t.estado = 'pronto'; t.etapa = 'pronto'; })
    .catch((e) => { t.estado = 'erro'; t.erro = e.message; console.error(`[${t.id}] erro: ${e.message}`); });
  return t;
}

function rodar(cmd, args, { cwd = RAIZ, aoLinha, tempoMax = 15 * 60e3, entrada } = {}) {
  return new Promise((ok, falha) => {
    const p = spawn(cmd, args, { cwd, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
    let out = '', err = '', resto = '';
    const timer = setTimeout(() => { p.kill(); falha(new Error('Demorou demais e foi cancelado.')); }, tempoMax);
    p.stdout.on('data', (d) => {
      out += d;
      if (!aoLinha) return;
      const linhas = (resto + d).split(/\r?\n/);
      resto = linhas.pop();
      linhas.filter(Boolean).forEach(aoLinha);
    });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(timer); falha(e); });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) ok(out);
      else falha(new Error((err.trim().split('\n').filter((l) => !/^\s*at |Traceback|File "/.test(l)).slice(-3).join(' ') || `saiu com código ${code}`).replace(/^Erro: /, '')));
    });
    if (entrada !== undefined) p.stdin.end(entrada);
  });
}
const jsonDe = (txt) => JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));

async function analisar(arquivo, etapa) {
  const abs = path.resolve(RAIZ, arquivo);
  const info = infoMidia(abs);
  const f = path.join(ANALISES, info.hash, 'analise.json');
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  etapa?.(`analisando ${info.nome}`);
  return jsonDe(await rodar(process.execPath, ['estudio.mjs', 'analisar', abs]));
}

async function transcrever(arquivo, etapa, { forcar = false } = {}) {
  const abs = dentro(arquivo);
  const info = infoMidia(abs);
  const f = path.join(ANALISES, info.hash, 'transcricao.json');
  if (!forcar && fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!info.audio) throw new Error(`${info.nome} não tem áudio.`);
  etapa?.(`transcrevendo ${info.nome}`);
  await rodar(PYTHON, ['transcrever.py', abs], {
    aoLinha: (l) => {
      try {
        const j = JSON.parse(l);
        if (j.etapa === 'carregando modelo') etapa?.('preparando a transcrição (a 1ª vez baixa o modelo)');
        if (j.etapa === 'transcrevendo') etapa?.(`transcrevendo ${info.nome} — ${Math.round((100 * j.ate) / Math.max(1, j.total))}%`);
      } catch {}
    },
  });
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

// Correções do texto: palavras do trecho alterado são redistribuídas no tempo do trecho.
function salvarTranscricao(arquivo, trechos) {
  const info = infoMidia(dentro(arquivo));
  const f = path.join(ANALISES, info.hash, 'transcricao.json');
  const atual = JSON.parse(fs.readFileSync(f, 'utf8'));
  atual.trechos = trechos.filter((t) => String(t.texto).trim()).map((t, k) => {
    const antigo = atual.trechos[k];
    const texto = String(t.texto).trim();
    const inicio = Number(t.inicio), fim = Math.max(Number(t.fim), inicio + 0.2);
    if (antigo && antigo.texto === texto && antigo.inicio === inicio && antigo.fim === fim) return antigo;
    const ps = texto.split(/\s+/);
    // Mesma quantidade de palavras (corrigiu grafia/pontuação): mantém o tempo exato de cada uma.
    if (antigo?.palavras?.length === ps.length && antigo.inicio === inicio && antigo.fim === fim) {
      return { ...antigo, texto, editado: true, palavras: antigo.palavras.map((w, i) => ({ ...w, p: ps[i] })) };
    }
    const passo = (fim - inicio) / ps.length;
    return { inicio, fim, texto, editado: true, palavras: ps.map((p, i) => ({ p, i: +(inicio + i * passo).toFixed(3), f: +(inicio + (i + 1) * passo).toFixed(3) })) };
  });
  atual.texto = atual.trechos.map((t) => t.texto).join(' ');
  fs.writeFileSync(f, JSON.stringify(atual, null, 1));
  const srt = atual.trechos.map((t, i) => `${i + 1}\n${tempoSrt(t.inicio)} --> ${tempoSrt(t.fim)}\n${t.texto}\n`).join('\n');
  fs.writeFileSync(path.join(ANALISES, info.hash, 'legendas.srt'), srt);
  return atual;
}
function tempoSrt(s) {
  const ms = Math.round(Math.max(0, s) * 1000);
  const p = (n, k = 2) => String(n).padStart(k, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
}

// ---------- gerar: plano → música → prévia → projeto do CapCut ----------
async function gerar(ideia, etapa, { runway } = {}) {
  const plano = structuredClone(ideia.plano);
  plano.titulo = slug(plano.titulo || ideia.titulo || ideia.nome);
  for (const c of plano.clipes) c.arquivo = rel(dentro(c.arquivo, MIDIA_PLANO));
  plano.imagens = (plano.imagens || []).flatMap((im) => {
    try { return [{ ...im, arquivo: rel(dentro(im.arquivo, MIDIA_PLANO)) }]; } catch { return []; }
  });

  // Runway: as cenas marcadas passam pela IA de vídeo antes da montagem (só com o Runway ligado no pedido).
  let gastoRunway = null;
  const marcadas = plano.clipes.filter((c) => c.runway?.tipo);
  if (marcadas.length && runway?.usar) {
    if (!chaveRunway()) throw new Error('O Runway está ligado no pedido, mas a chave dele não está configurada neste PC. Desligue o Runway ou configure a chave (veja o README).');
    const limite = Math.max(10, Number(runway.maxCreditos) || 200);
    const previsto = marcadas.reduce((s, c) => s + (custoClipe(c.runway, c) ?? 0), 0);
    if (previsto > limite) throw new Error(`O Runway custaria cerca de ${previsto} créditos (US$ ${(previsto / 100).toFixed(2)}), acima do seu limite de ${limite}. Aumente o limite ou peça uma versão com menos cenas no Runway.`);
    gastoRunway = { cenas: 0, creditos: 0, reaproveitadas: 0 };
    for (const c of marcadas) {
      const r = await runwayClipe(c, { maxCreditos: limite - gastoRunway.creditos, aoLog: etapa });
      const durNova = sondar(path.resolve(RAIZ, r.arquivo)).duracao;
      const durPlano = c.runway.tipo === 'animar' ? durNova : Math.min((c.fim ?? durNova) - (c.inicio ?? 0), durNova);
      c.runwayFeito = { tipo: c.runway.tipo, de: c.arquivo, creditos: r.creditos };
      c.arquivo = r.arquivo;
      c.inicio = 0;
      c.fim = +Math.min(durNova, durPlano).toFixed(3);
      delete c.duracao;
      delete c.runway;
      gastoRunway.cenas++;
      gastoRunway.creditos += r.creditos || 0;
      if (r.deCache) gastoRunway.reaproveitadas++;
    }
  }
  for (const c of plano.clipes) delete c.runway; // Runway desligado: a cena fica com o zoom normal

  const total = plano.clipes.reduce((s, c) => s + (tipoDe(c.arquivo) === 'foto' ? (c.duracao ?? 2.5) : ((c.fim ?? 0) - (c.inicio ?? 0)) / (c.velocidade ?? 1)), 0);

  const comp = plano.musica?.compor;
  if (comp) {
    const estilo = ['phonk', 'trap', 'dark', 'edm'].includes(comp.estilo) ? comp.estilo : 'edm';
    const bpm = Math.min(180, Math.max(70, Number(comp.bpm) || 128));
    const saida = `musicas/${plano.titulo}.wav`;
    etapa(`compondo a trilha (${estilo}, ${bpm} BPM)`);
    const args = ['ferramentas/compor.mjs', '--estilo', estilo, '--bpm', String(bpm), '--duracao', String(Math.ceil(total + 3)), '--saida', saida, '--semente', String(comp.semente ?? 7)];
    if (estilo === 'edm' && comp.estrutura) args.push('--estrutura', String(comp.estrutura).replace(/[^ibdq]/g, '') || 'ibddddqd');
    await rodar(process.execPath, args);
    plano.musica = {
      arquivo: saida, bpm, fase: 0, inicio: 0, volume: plano.musica.volume ?? 1,
      nome: plano.musica.nome ?? `Trilha original do estúdio (${estilo}, ${bpm} BPM)`, credito: 'Trilha original composta no estúdio, livre de direitos.',
    };
  } else if (plano.musica && !plano.musica.arquivo) delete plano.musica;

  if (plano.legendas?.fala) {
    for (const c of plano.clipes) {
      const info = infoMidia(path.resolve(RAIZ, c.arquivo));
      if (info.tipo === 'video' && info.audio) await transcrever(c.arquivo, etapa);
    }
  }

  fs.mkdirSync(path.join(RAIZ, 'planos'), { recursive: true });
  const arqPlano = path.join(RAIZ, 'planos', `${plano.titulo}.json`);
  fs.writeFileSync(arqPlano, JSON.stringify(plano, null, 2));
  etapa('montando a prévia do vídeo');
  const r = jsonDe(await rodar(process.execPath, ['estudio.mjs', 'editar', arqPlano, '--rascunho']));
  etapa('criando o projeto no CapCut');
  const cc = jsonDe(await rodar(PYTHON, ['capcut.py', r.entrega]));
  let salvoEm = null;
  try { salvoEm = salvarNaPasta(path.resolve(RAIZ, r.video), plano.titulo); } catch (e) { etapa(`não consegui salvar na sua pasta: ${e.message}`); }
  return { ...r, salvoEm, runway: gastoRunway, imagens: plano.imagens.length, plano: rel(arqPlano), cortes: plano.clipes.length, textos: (plano.textos || []).length, musica: !!plano.musica?.arquivo, capcut: { nome: plano.titulo, pasta: cc.noCapCut, legendas: cc.legendas, aviso: cc.aviso }, legenda: plano.legenda, hashtags: plano.hashtags };
}

// Runway nas ideias: com ele ligado, anota quantas cenas e quantos créditos (estimativa) a ideia gasta;
// com ele desligado, tira o Runway das cenas (elas ficam com o zoom normal).
function custoRunway(ideia, runway) {
  const cenas = (ideia.plano?.clipes || []).filter((c) => c.runway?.tipo);
  if (!runway?.usar) { for (const c of cenas) delete c.runway; ideia.runway = null; return ideia; }
  for (const c of cenas) {
    if (c.runway.tipo !== 'animar') continue;
    c.runway.duracao = Math.min(10, Math.max(2, Math.round(Number(c.runway.duracao ?? c.duracao) || 5)));
    if (tipoDe(c.arquivo) === 'foto') c.duracao = c.runway.duracao;
  }
  const creditos = cenas.reduce((s, c) => s + (custoClipe(c.runway, c) ?? 0), 0);
  ideia.runway = cenas.length ? { cenas: cenas.length, creditos } : null;
  return ideia;
}

// Legendar um vídeo só: o vídeo inteiro, com o som original e a legenda da fala.
function planoLegendar({ arquivo, posicao = 'baixo', maxPalavras = 3, look = 'natural' }) {
  const abs = dentro(arquivo, ['editaveis']);
  const info = infoMidia(abs);
  return {
    titulo: `legendado-${slug(path.basename(abs, path.extname(abs)))}`,
    plano: {
      titulo: `legendado-${slug(path.basename(abs, path.extname(abs)))}`, formato: 'reel', visual: { look, enquadramento: 'auto' },
      clipes: [{ arquivo: rel(abs), inicio: 0, fim: info.duracao }], textos: [], audioOriginal: 1,
      legendas: { fala: true, posicao, maxPalavras: Number(maxPalavras) || 3 },
    },
  };
}

function listarEntregas() {
  const out = [];
  for (const [base, rascunho] of [[SAIDA, false], [path.join(SAIDA, '.rascunhos'), true]]) {
    if (!fs.existsSync(base)) continue;
    for (const d of fs.readdirSync(base, { withFileTypes: true })) {
      if (!d.isDirectory() || d.name.startsWith('.') || /^[0-9A-F]{64}$/.test(d.name)) continue;
      const dir = path.join(base, d.name);
      const video = fs.readdirSync(dir).find((f) => f.endsWith('.mp4'));
      if (!video) continue;
      const plano = fs.existsSync(path.join(dir, 'plano.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'plano.json'), 'utf8')) : {};
      out.push({
        nome: d.name, rascunho, video: rel(path.join(dir, video)), capa: fs.existsSync(path.join(dir, 'capa.jpg')) ? rel(path.join(dir, 'capa.jpg')) : null,
        duracao: plano._render?.duracao, legenda: plano.legenda, hashtags: plano.hashtags, data: fs.statSync(path.join(dir, video)).mtime.toISOString(),
        noCapCut: fs.existsSync(path.join(PROJETOS_CAPCUT, plano.titulo || d.name)),
        // miniatura para o site online: a capa, ou um quadro do vídeo quando a entrega não tem capa
        mini: `c-${createHash('sha1').update(`${dir}|${fs.statSync(path.join(dir, fs.existsSync(path.join(dir, 'capa.jpg')) ? 'capa.jpg' : video)).mtimeMs}`).digest('hex').slice(0, 16)}`,
      });
    }
  }
  return out.sort((a, b) => b.data.localeCompare(a.data));
}

// ---------- HTTP ----------
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.m4v': 'video/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.flac': 'audio/flac', '.ttf': 'font/ttf', '.srt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };

function servirArquivo(req, res, abs, { baixar } = {}) {
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new Erro(404, 'Arquivo não encontrado.');
  const tam = fs.statSync(abs).size;
  const tipo = TIPOS[path.extname(abs).toLowerCase()] || 'application/octet-stream';
  const cab = { 'Content-Type': tipo, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  if (baixar) cab['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(baixar)}`;
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (m) {
    const ini = m[1] ? Number(m[1]) : Math.max(0, tam - Number(m[2]));
    const fim = m[1] && m[2] ? Math.min(Number(m[2]), tam - 1) : tam - 1;
    res.writeHead(206, { ...cab, 'Content-Range': `bytes ${ini}-${fim}/${tam}`, 'Content-Length': fim - ini + 1 });
    fs.createReadStream(abs, { start: ini, end: fim }).pipe(res);
  } else {
    res.writeHead(200, { ...cab, 'Content-Length': tam });
    fs.createReadStream(abs).pipe(res);
  }
}

const json = (res, dados, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(dados)); };
const corpo = (req) => new Promise((ok, falha) => {
  let s = '';
  req.setEncoding('utf8');
  req.on('data', (d) => { s += d; if (s.length > 5e6) { req.destroy(); falha(new Erro(413, 'Pedido grande demais.')); } });
  req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch { falha(new Erro(400, 'JSON inválido.')); } });
});

function receberArquivo(req, pastaNome, nomeOriginal) {
  const dir = pastaNome === 'musicas' ? MUSICAS : pastaNome === 'comerciais' ? COMERCIAIS : ENTRADA;
  const ext = path.extname(nomeOriginal).toLowerCase();
  const base = path.basename(nomeOriginal, ext).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim().slice(0, 80) || 'arquivo';
  if (tipoDe(`x${ext}`) === 'desconhecido') throw new Erro(415, `Formato ${ext || '(sem extensão)'} não aceito.`);
  if (pastaNome === 'comerciais' && !(['video'].includes(tipoDe(`x${ext}`)) || (tipoDe(`x${ext}`) === 'foto' && !['.heic', '.avif', '.tif', '.tiff'].includes(ext)))) {
    throw new Erro(415, 'Para o comercial, mande foto (JPG, PNG, WEBP) ou vídeo (MP4, MOV).');
  }
  fs.mkdirSync(dir, { recursive: true });
  let destino = path.join(dir, base + ext);
  for (let n = 2; fs.existsSync(destino); n++) destino = path.join(dir, `${base} (${n})${ext}`);
  const tmp = `${destino}.parcial`;
  return new Promise((ok, falha) => {
    const w = fs.createWriteStream(tmp);
    req.pipe(w);
    req.on('aborted', () => { w.destroy(); fs.rmSync(tmp, { force: true }); falha(new Erro(499, 'Envio cancelado.')); });
    w.on('finish', () => {
      // Mesmo arquivo já está no estúdio (mesmo conteúdo)? Reaproveita em vez de duplicar.
      const tam = fs.statSync(tmp).size;
      const h = hashArquivo(tmp);
      const igual = listarArquivos(dir).find((f) => !f.endsWith('.parcial') && fs.statSync(f).size === tam && hashArquivo(f) === h);
      if (igual) { fs.rmSync(tmp, { force: true }); return ok({ ...infoMidia(igual), repetido: true }); }
      fs.renameSync(tmp, destino);
      ok(infoMidia(destino));
    });
    w.on('error', falha);
  });
}

const rotas = {
  'GET /api/estado': () => ({
    ia: !!acharClaude(), capcut: fs.existsSync(CAPCUT), transcricao: fs.existsSync(PYTHON), runway: !!chaveRunway(),
    pastaEditaveis: ENTRADA, pastaCapCut: PROJETOS_CAPCUT,
  }),
  'GET /api/midias': () => listarMidias(),
  'GET /api/config': () => configPublica(),
  'POST /api/config': async (_, b) => atualizarConfig(b),
  'POST /api/navegar': async (_, b) => navegar(b.caminho),
  'POST /api/salvar-entrega': async (_, b) => {
    const e = listarEntregas().find((x) => x.nome === b.nome && !!x.rascunho === !!b.rascunho);
    if (!e) throw new Erro(404, 'Entrega não encontrada.');
    if (!lerConfig().salvarEm) throw new Erro(400, 'Escolha antes a pasta onde salvar.');
    return { salvoEm: salvarNaPasta(path.resolve(RAIZ, e.video), e.nome) };
  },
  'GET /api/entregas': () => listarEntregas(),
  'GET /api/tarefa': (q) => {
    const t = tarefas.get(q.get('id'));
    if (!t) throw new Erro(404, 'Tarefa não encontrada (o estúdio foi reiniciado?).');
    return { ...t, segundos: Math.round((Date.now() - t.inicio) / 1000) };
  },
  'GET /api/transcricao': (q) => {
    const info = infoMidia(dentro(q.get('arquivo')));
    const f = path.join(ANALISES, info.hash, 'transcricao.json');
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  },
  'GET /api/ideias-salvas': () => {
    if (!fs.existsSync(IDEIAS)) return [];
    return fs.readdirSync(IDEIAS).filter((f) => f.endsWith('.json')).sort().reverse().slice(0, 12)
      .map((f) => { const j = JSON.parse(fs.readFileSync(path.join(IDEIAS, f), 'utf8')); return { id: f.replace('.json', ''), data: j.data, descricao: j.pedido?.descricao, ideias: j.resposta?.ideias?.length ?? 0 }; });
  },
  'GET /api/ideias-salva': (q) => JSON.parse(fs.readFileSync(path.join(IDEIAS, `${String(q.get('id')).replace(/[^\w-]/g, '')}.json`), 'utf8')),
  'POST /api/transcrever': async (_, b) => novaTarefa('transcrever', (etapa) => transcrever(b.arquivo, etapa, { forcar: !!b.forcar })),
  'POST /api/transcricao': async (_, b) => salvarTranscricao(b.arquivo, b.trechos || []),
  'POST /api/ideias': async (_, b) => {
    if (!b.arquivos?.length) throw new Erro(400, 'Escolha pelo menos um vídeo ou foto.');
    return novaTarefa('ideias', async (etapa) => {
      const midias = [];
      for (const a of b.arquivos) {
        const abs = dentro(a, ['editaveis']);
        const info = infoMidia(abs);
        const analise = info.tipo === 'audio' ? null : await analisar(rel(abs), etapa);
        let fala = null;
        if (info.tipo === 'video' && info.audio && (b.detalhes?.legendasFala || b.detalhes?.usarFala)) fala = (await transcrever(rel(abs), etapa)).texto || null;
        else if (fs.existsSync(path.join(ANALISES, info.hash, 'transcricao.json'))) fala = JSON.parse(fs.readFileSync(path.join(ANALISES, info.hash, 'transcricao.json'), 'utf8')).texto || null;
        midias.push({ ...info, analise, fala });
      }
      let musicaArquivo = null;
      if (b.musica?.arquivo) {
        const abs = dentro(b.musica.arquivo, ['musicas', 'editaveis']);
        etapa('medindo o ritmo da música');
        const bt = jsonDe(await rodar(process.execPath, ['estudio.mjs', 'batidas', abs]));
        musicaArquivo = { arquivo: rel(abs), bpm: bt.bpm, duracao: bt.duracao, primeiras: bt.primeiras.slice(0, 8) };
      }
      etapa(`a IA está vendo os vídeos e pensando nas ideias (${b.qualidade === 'caprichada' ? 'modo caprichado, ~2-4 min' : '~1-2 min'})`);
      const resposta = await pedirIdeias({ midias, pedido: b, musicaArquivo }, (l) => etapa(l));
      resposta.ideias = resposta.ideias.flatMap((ideia) => {
        try { return [custoRunway(validarIdeia(ideia, infoSegura), b.runway)]; } catch (e) { etapa(`ideia descartada: ${e.message}`); return []; }
      });
      if (!resposta.ideias.length) throw new Error('Nenhuma ideia veio com cortes válidos. Tente de novo.');
      const id = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${randomUUID().slice(0, 4)}`;
      fs.mkdirSync(IDEIAS, { recursive: true });
      fs.writeFileSync(path.join(IDEIAS, `${id}.json`), JSON.stringify({ data: new Date().toISOString(), pedido: b, resposta }, null, 1));
      return { id, ...resposta };
    });
  },
  'POST /api/ajustar': async (_, b) => {
    if (!b.ideia?.plano) throw new Erro(400, 'Ideia sem plano.');
    return novaTarefa('ajustar', async (etapa) => {
      etapa('a IA está refazendo a ideia com o seu pedido');
      return custoRunway(validarIdeia(await ajustarIdeia({ ideia: b.ideia, pedido: String(b.pedido || ''), qualidade: b.qualidade, runway: b.runway }, (l) => etapa(l)), infoSegura), b.runway);
    });
  },
  'POST /api/gerar': async (_, b) => {
    if (!b.ideia?.plano?.clipes?.length) throw new Erro(400, 'Ideia sem plano de edição.');
    return novaTarefa('gerar', (etapa) => gerar(b.ideia, etapa, { runway: b.runway }));
  },
  // Comercial a partir de fotos (produto, pessoa, loja) + descrição: a IA monta o roteiro, o Runway anima as fotos (opcional).
  'POST /api/comercial': async (_, b) => {
    // "fotos" traz fotos e vídeos (enviados agora ou escolhidos entre os vídeos do PC).
    const lista = [...(b.fotos || []), ...(b.midias || [])].filter(Boolean);
    if (!lista.length) throw new Erro(400, 'Mande pelo menos uma foto ou vídeo.');
    const fotos = [...new Set(lista.map((f) => {
      const abs = dentro(f, MIDIA_PLANO);
      if (!fs.existsSync(abs) || !['foto', 'video'].includes(tipoDe(abs))) throw new Erro(400, `O arquivo ${path.basename(abs)} não foi encontrado.`);
      return rel(abs);
    }))];
    const logo = b.logo ? rel(dentro(b.logo, MIDIA_PLANO)) : null;
    if (logo && !fs.existsSync(path.resolve(RAIZ, logo))) throw new Erro(400, 'A logo não foi encontrada.');
    return novaTarefa('comercial', async (etapa) => {
      const usarRunway = !!b.runway?.usar && !!chaveRunway();
      if (b.runway?.usar && !usarRunway) etapa('Runway pedido, mas a chave não está configurada: as fotos vão ganhar movimento com zoom (sem IA)');
      const infos = [...fotos, ...(logo ? [logo] : [])].map((f) => ({ ...infoMidia(path.resolve(RAIZ, f)), arquivo: f }));
      // Vídeos: folha de contato (para a IA ver cada momento) e a fala, se tiver som.
      for (const m of infos.slice(0, fotos.length)) {
        if (m.tipo !== 'video') continue;
        m.analise = await analisar(m.arquivo, etapa);
        if (m.audio) {
          try { m.fala = (await transcrever(m.arquivo, etapa)).texto || null; } catch (e) { etapa(`não consegui ouvir a fala de ${m.nome}: ${e.message}`); }
        }
      }
      etapa(`a IA está olhando ${infos.some((m) => m.tipo === 'video') ? 'as fotos e os vídeos' : 'as fotos'} e escrevendo o comercial (~1-3 min)`);
      const ideia = custoRunway(validarIdeia(await pedirComercial({ fotos: infos.slice(0, fotos.length), logo: logo ? infos.at(-1) : null, pedido: { ...b, runway: { ...b.runway, usar: usarRunway } } }, (l) => etapa(l)), infoSegura), { ...b.runway, usar: usarRunway });
      const id = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${randomUUID().slice(0, 4)}`;
      fs.mkdirSync(IDEIAS, { recursive: true });
      fs.writeFileSync(path.join(IDEIAS, `${id}.json`), JSON.stringify({ data: new Date().toISOString(), pedido: { ...b, descricao: `Comercial: ${b.descricao || b.campos?.empresa || ''}`.trim() }, resposta: { sobreOsVideos: ideia.conceito, ideias: [ideia] } }, null, 1));
      const r = await gerar(ideia, etapa, { runway: { ...b.runway, usar: usarRunway } });
      return { ...r, ideia, id };
    });
  },
  'GET /api/runway': async () => {
    if (!chaveRunway()) return { configurado: false };
    try { return { configurado: true, ...(await saldoRunway()) }; } catch (e) { return { configurado: true, erro: e.message }; }
  },
  'POST /api/legendar': async (_, b) => novaTarefa('gerar', (etapa) => gerar(planoLegendar(b), etapa)),
  'POST /api/abrir-capcut': () => {
    if (!fs.existsSync(CAPCUT)) throw new Erro(404, 'CapCut não está instalado neste PC.');
    spawn(CAPCUT, [], { detached: true, stdio: 'ignore' }).unref();
    return { ok: true };
  },
  'POST /api/abrir-pasta': async (_, b) => {
    const salvarEm = lerConfig().salvarEm;
    const naMinhaPasta = salvarEm && path.isAbsolute(String(b.caminho || '')) && dentroDe(String(b.caminho), salvarEm);
    const abs = b.capcut ? path.join(PROJETOS_CAPCUT, slug(b.capcut)) : naMinhaPasta ? path.resolve(b.caminho) : dentro(b.caminho);
    if (!fs.existsSync(abs)) throw new Erro(404, 'Pasta não encontrada.');
    spawn('explorer.exe', fs.statSync(abs).isDirectory() ? [abs] : [`/select,${abs}`], { detached: true, stdio: 'ignore' }).unref();
    return { ok: true };
  },
};

const servidor = http.createServer(async (req, res) => {
  try {
    // Só atende este PC (protege contra página de fora tentando usar o estúdio).
    const host = String(req.headers.host || '');
    if (!new RegExp(`^(127\\.0\\.0\\.1|localhost):${PORTA}$`).test(host)) throw new Erro(403, 'Acesso só por este computador.');
    if (req.method !== 'GET' && req.headers.origin && !/^http:\/\/(127\.0\.0\.1|localhost):/.test(req.headers.origin)) throw new Erro(403, 'Origem não permitida.');
    const url = new URL(req.url, `http://${host}`);
    const q = url.searchParams;

    if (req.method === 'POST' && url.pathname === '/api/enviar') {
      const nome = q.get('nome');
      if (!nome) throw new Erro(400, 'Falta o nome do arquivo.');
      return json(res, await receberArquivo(req, q.get('pasta'), nome));
    }
    const rota = rotas[`${req.method} ${url.pathname}`];
    if (rota) return json(res, await rota(q, req.method === 'POST' ? await corpo(req) : null));

    if (url.pathname === '/arquivo') return servirArquivo(req, res, dentro(q.get('c')), { baixar: q.get('baixar') });
    if (url.pathname === '/srt') {
      const info = infoMidia(dentro(q.get('arquivo')));
      return servirArquivo(req, res, path.join(ANALISES, info.hash, 'legendas.srt'), { baixar: `${path.basename(info.nome, path.extname(info.nome))}.srt` });
    }
    if (url.pathname === '/miniatura') return servirArquivo(req, res, miniatura(q.get('arquivo'), q.get('t')));
    if (url.pathname.startsWith('/fontes/')) return servirArquivo(req, res, path.join(FONTES, path.basename(url.pathname)));
    const arq = url.pathname === '/' ? 'index.html' : path.basename(url.pathname);
    return servirArquivo(req, res, path.join(PAGINA, arq));
  } catch (e) {
    if (res.headersSent) return res.end();
    json(res, { erro: e.message }, e.status || 500);
  }
});

servidor.listen(PORTA, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORTA}`;
  console.log(`Estúdio do Brendo aberto em ${url}  (feche esta janela para desligar)`);
  if (process.argv.includes('--abrir')) spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  ponte = iniciarPonte({ executar: executarPedido, retrato, ideiasLocais, miniaturaOnline });
  if (ponte) setInterval(() => sincronizarPrevias().catch((e) => console.log(`[online] prévias: ${e.message}`)), 60e3);
});

// ---------- pedidos que chegam do site online (via site/ponte.mjs) ----------
let ponte = null;
const ROTA_DO_PEDIDO = { ideias: 'POST /api/ideias', ajustar: 'POST /api/ajustar', gerar: 'POST /api/gerar', legendar: 'POST /api/legendar', transcrever: 'POST /api/transcrever', comercial: 'POST /api/comercial' };
async function executarPedido(tipo, dados) {
  if (tipo === 'transcricao') return { resultado: salvarTranscricao(dados.arquivo, dados.trechos || []) };
  const rapidos = { navegar: 'POST /api/navegar', config: 'POST /api/config', 'salvar-entrega': 'POST /api/salvar-entrega' };
  if (rapidos[tipo]) return { resultado: await rotas[rapidos[tipo]](null, dados) };
  if (tipo === 'previa' || tipo === 'baixar') {
    const e = listarEntregas().find((x) => x.nome === dados.nome && !!x.rascunho === !!dados.rascunho);
    if (!e) throw new Error('Entrega não encontrada no PC.');
    if (tipo === 'previa') return { resultado: { previaOnline: await garantirPrevia(e.video) } };
    return { resultado: await subirVideoCompleto(e) };
  }
  if (tipo === 'comercial') {
    // Fotos e vídeos mandados pelo celular: chegam pelo armazenamento online e ficam em comerciais/arquivos no PC.
    const trazer = async (f) => {
      if (!f?.caminho) return null;
      fs.mkdirSync(COMERCIAIS, { recursive: true });
      const nome = String(f.nome || path.basename(f.caminho)).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').slice(-80) || 'foto.jpg';
      let destino = path.join(COMERCIAIS, nome);
      for (let n = 2; fs.existsSync(destino); n++) destino = path.join(COMERCIAIS, `${path.basename(nome, path.extname(nome))} (${n})${path.extname(nome)}`);
      await ponte.baixar(f.caminho, destino);
      return rel(destino);
    };
    if (dados.fotosNuvem?.length) dados.fotos = [...(dados.fotos || []), ...(await Promise.all(dados.fotosNuvem.map(trazer)))];
    if (dados.logoNuvem) dados.logo = await trazer(dados.logoNuvem);
  }
  const rota = rotas[ROTA_DO_PEDIDO[tipo]];
  if (!rota) throw new Error(`Pedido desconhecido: ${tipo}`);
  const tarefa = await rota(null, dados);
  // Vídeo montado: manda a prévia pequena para o site mostrar antes de baixar.
  const depois = ['gerar', 'legendar', 'comercial'].includes(tipo)
    ? async (res) => (res?.video ? { ...res, previaOnline: await garantirPrevia(res.video).catch(() => null) } : res) : null;
  return { tarefa, depois };
}

// ---------- prévia pequena e vídeo completo para o site online ----------
const INDICE_PREVIAS = path.join(ANALISES, 'previas-online.json');
const lerIndicePrevias = () => { try { return JSON.parse(fs.readFileSync(INDICE_PREVIAS, 'utf8')); } catch { return {}; } };
const chavePrevia = (videoRel) => {
  const abs = path.resolve(RAIZ, videoRel);
  return fs.existsSync(abs) ? `${videoRel}|${Math.round(fs.statSync(abs).mtimeMs)}` : null;
};
// 360 px de largura, leve (~1 MB): só para ver no celular como ficou antes de baixar o vídeo de verdade.
async function garantirPrevia(videoRel) {
  if (!ponte) return null;
  const chave = chavePrevia(videoRel);
  if (!chave) return null;
  const indice = lerIndicePrevias();
  if (indice[chave]) return indice[chave];
  const tmp = path.join(os.tmpdir(), `brendo-previa-${randomUUID().slice(0, 8)}.mp4`);
  try {
    await rodar(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', path.resolve(RAIZ, videoRel), '-vf', 'scale=360:-2', '-c:v', 'libx264', '-preset', 'veryfast',
      '-crf', '30', '-maxrate', '900k', '-bufsize', '1800k', '-c:a', 'aac', '-b:a', '64k', '-ac', '1', '-movflags', '+faststart', tmp]);
    const caminho = `previas/${slug(path.basename(path.dirname(videoRel)))}-${createHash('sha1').update(chave).digest('hex').slice(0, 10)}.mp4`;
    await ponte.subir(tmp, caminho, 'video/mp4');
    const novo = lerIndicePrevias();
    novo[chave] = caminho;
    fs.writeFileSync(INDICE_PREVIAS, JSON.stringify(novo, null, 1));
    return caminho;
  } finally { fs.rmSync(tmp, { force: true }); }
}
// Vídeo completo, só quando pedem para baixar (o armazenamento online apaga sozinho depois de 2 dias).
async function subirVideoCompleto(e) {
  const abs = path.resolve(RAIZ, e.video);
  let arquivo = abs, tmp = null;
  if (fs.statSync(abs).size > 45e6) { // limite de 50 MB por arquivo no armazenamento
    tmp = path.join(os.tmpdir(), `brendo-video-${randomUUID().slice(0, 8)}.mp4`);
    await rodar(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', abs, '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-maxrate', '9M', '-bufsize', '18M',
      '-c:a', 'copy', '-movflags', '+faststart', tmp]);
    arquivo = tmp;
  }
  try {
    const caminho = `videos/${slug(e.nome)}-${Date.now().toString(36)}.mp4`;
    await ponte.subir(arquivo, caminho, 'video/mp4');
    return { caminho, nome: `${slug(e.nome)}.mp4` };
  } finally { if (tmp) fs.rmSync(tmp, { force: true }); }
}
// De tempos em tempos, as entregas mais novas ganham prévia online (uma por vez, sem atrapalhar).
let sincronizando = false;
async function sincronizarPrevias() {
  if (sincronizando || !ponte?.online()) return;
  sincronizando = true;
  try {
    const indice = lerIndicePrevias();
    for (const e of listarEntregas().slice(0, 8)) {
      const chave = chavePrevia(e.video);
      if (chave && !indice[chave]) { await garantirPrevia(e.video); break; }
    }
  } finally { sincronizando = false; }
}
// Retrato do PC para o site online: texto (nomes, durações, legendas) e os nomes das prévias já enviadas. Nenhum vídeo.
function retrato() {
  const midias = listarMidias().map(({ arquivo, nome, tipo, duracao, tela, audio, transcrito, fala, usado, pasta, data, mini }) =>
    ({ arquivo, nome, tipo, duracao, tela, audio, transcrito, fala, usado: !!usado, pasta, data, mini }));
  const transcricoes = {};
  for (const m of listarMidias().filter((x) => x.transcrito)) {
    try {
      const t = JSON.parse(fs.readFileSync(path.join(ANALISES, m.hash, 'transcricao.json'), 'utf8'));
      transcricoes[m.arquivo] = { texto: t.texto, duracao: t.duracao, trechos: t.trechos.map(({ inicio, fim, texto }) => ({ inicio, fim, texto })) };
    } catch {}
  }
  const previas = lerIndicePrevias();
  const entregas = listarEntregas().map(({ nome, rascunho, duracao, legenda, hashtags, data, noCapCut, mini, video }) =>
    ({ nome, rascunho, duracao, legenda, hashtags, data, noCapCut, mini, capa: null, previaOnline: previas[chavePrevia(video)] ?? null }));
  return { config: configPublica(), ia: !!acharClaude(), runway: !!chaveRunway(), capcut: fs.existsSync(CAPCUT), transcricao: fs.existsSync(PYTHON), midias, entregas, transcricoes, enviado: new Date().toISOString() };
}
// Miniatura pequena (240 px) para o site online reconhecer o vídeo: uma imagem parada, nunca o vídeo.
function miniaturaOnline(id) {
  let abs, t = 0;
  if (id.startsWith('m-')) {
    const m = listarMidias().find((x) => x.mini === id);
    if (!m) return null;
    abs = path.resolve(RAIZ, m.arquivo);
    t = m.tipo === 'foto' ? 0 : Math.min(2, (m.duracao || 0) / 3);
  } else {
    const e = listarEntregas().find((x) => x.mini === id);
    if (!e) return null;
    abs = path.resolve(RAIZ, e.capa || e.video);
    t = 1;
  }
  const ent = tipoDe(abs) === 'video' ? ['-ss', num(t), '-i', abs] : ['-i', abs];
  return execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', ...ent, '-frames:v', '1', '-vf', 'scale=240:-2', '-q:v', '6', '-f', 'mjpeg', 'pipe:1'], { maxBuffer: 8e6 }).toString('base64');
}
function ideiasLocais() {
  if (!fs.existsSync(IDEIAS)) return [];
  return fs.readdirSync(IDEIAS).filter((f) => f.endsWith('.json')).map((f) => {
    const j = JSON.parse(fs.readFileSync(path.join(IDEIAS, f), 'utf8'));
    return { id: f.replace('.json', ''), data: j.data, pedido: j.pedido, resposta: j.resposta };
  });
}
servidor.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`O estúdio já está aberto em http://127.0.0.1:${PORTA}`);
    if (process.argv.includes('--abrir')) spawn('cmd', ['/c', 'start', '', `http://127.0.0.1:${PORTA}`], { detached: true, stdio: 'ignore' }).unref();
    process.exit(0);
  }
  throw e;
});

