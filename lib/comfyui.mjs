// Geração local de foto e vídeo com ComfyUI (grátis, roda no PC do Brendo).
// Fala com a API local do ComfyUI (padrão http://127.0.0.1:8188) usando só o fetch do Node 22.
//
// Configuração (tudo opcional), nesta ordem de prioridade:
//   1. variáveis de ambiente: COMFYUI_URL, COMFYUI_MODELO_IMAGEM, COMFYUI_MODELO_VIDEO,
//      COMFYUI_MODELO_TEXTO_VIDEO, COMFYUI_MODELO_VAE_VIDEO
//   2. campo "comfyui" em %USERPROFILE%/.brendo-estudio.json:
//      {"comfyui": {"url": "http://127.0.0.1:8188", "modeloImagem": "sdxl.safetensors",
//                   "modeloVideo": "wan2.1_t2v_1.3B_bf16.safetensors",
//                   "modeloTextoVideo": "umt5_xxl_fp8_e4m3fn_scaled.safetensors",
//                   "modeloVaeVideo": "wan_2.1_vae.safetensors"}}
//      (também aceita "comfyui": "http://127.0.0.1:8188", só a URL)
//   3. os placeholders dos workflows em comfyui/ (foto.json e video.json)
//
// Se o ComfyUI estiver desligado ou sem o modelo, as funções lançam erro claro em
// português e o resto do estúdio continua funcionando.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID, randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// Raiz do estúdio calculada aqui (sem importar lib/midia.mjs, que exige o FFmpeg):
// assim o ComfyUI funciona mesmo se as ferramentas de vídeo faltarem.
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PASTA_WORKFLOWS = path.join(RAIZ, 'comfyui');
const CONFIG_PC = path.join(os.homedir(), '.brendo-estudio.json');
export const URL_PADRAO = 'http://127.0.0.1:8188';

const slug = (s) => String(s || 'gerado').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'gerado';
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

export function configComfy() {
  let doArquivo = {};
  try {
    const c = JSON.parse(fs.readFileSync(CONFIG_PC, 'utf8')).comfyui;
    doArquivo = typeof c === 'string' ? { url: c } : (c || {});
  } catch { /* sem arquivo de config: usa padrão/env */ }
  const url = String(process.env.COMFYUI_URL || doArquivo.url || URL_PADRAO).replace(/\/+$/, '');
  return {
    url,
    modeloImagem: process.env.COMFYUI_MODELO_IMAGEM || doArquivo.modeloImagem || doArquivo.modeloFoto || null,
    modeloVideo: process.env.COMFYUI_MODELO_VIDEO || doArquivo.modeloVideo || null,
    modeloTextoVideo: process.env.COMFYUI_MODELO_TEXTO_VIDEO || doArquivo.modeloTextoVideo || null,
    modeloVaeVideo: process.env.COMFYUI_MODELO_VAE_VIDEO || doArquivo.modeloVaeVideo || null,
    workflowImagem: doArquivo.workflowImagem || doArquivo.workflowFoto || 'foto.json',
    workflowVideo: doArquivo.workflowVideo || 'video.json',
    timeoutFotoSeg: Number(doArquivo.timeoutFotoSeg) || 10 * 60,
    timeoutVideoSeg: Number(doArquivo.timeoutVideoSeg) || 30 * 60,
  };
}

async function pedir(url, { metodo = 'GET', corpo, timeoutMs = 8000 } = {}) {
  let r;
  try {
    r = await fetch(url, {
      method: metodo,
      headers: corpo ? { 'Content-Type': 'application/json' } : undefined,
      body: corpo ? JSON.stringify(corpo) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const cfg = configComfy();
    throw new Error(`O ComfyUI não respondeu em ${cfg.url}. Abra o ComfyUI neste PC (ele precisa estar rodando) e tente de novo.`);
  }
  const texto = await r.text();
  let json = null;
  try { json = JSON.parse(texto); } catch { /* resposta não-JSON */ }
  if (!r.ok) {
    const detalhe = json?.error?.message || json?.error || texto.slice(0, 300);
    throw new Error(`O ComfyUI recusou o pedido (${r.status}): ${detalhe}`);
  }
  return { json, texto, status: r.status };
}

// Lista os arquivos que um nó carregador enxerga (checkpoints, unets, clips, vaes).
async function modelosDoNo(url, no, campo) {
  try {
    const { json } = await pedir(`${url}/object_info/${no}`);
    const lista = json?.[no]?.input?.required?.[campo]?.[0];
    return Array.isArray(lista) ? lista.filter((x) => typeof x === 'string') : [];
  } catch { return []; }
}

// Estado do ComfyUI sem lançar erro: serve para a página mostrar online/offline.
export async function statusComfy() {
  const cfg = configComfy();
  try {
    const { json: sistema } = await pedir(`${cfg.url}/system_stats`, { timeoutMs: 4000 });
    const [checkpoints, unets, clips, vaes] = await Promise.all([
      modelosDoNo(cfg.url, 'CheckpointLoaderSimple', 'ckpt_name'),
      modelosDoNo(cfg.url, 'UNETLoader', 'unet_name'),
      modelosDoNo(cfg.url, 'CLIPLoader', 'clip_name'),
      modelosDoNo(cfg.url, 'VAELoader', 'vae_name'),
    ]);
    const gpu = sistema?.devices?.[0]?.name || null;
    return {
      online: true, url: cfg.url, gpu,
      modelos: { checkpoints, unets, clips, vaes },
      configurado: {
        modeloImagem: cfg.modeloImagem, modeloVideo: cfg.modeloVideo,
        modeloTextoVideo: cfg.modeloTextoVideo, modeloVaeVideo: cfg.modeloVaeVideo,
      },
    };
  } catch (e) {
    return { online: false, url: cfg.url, erro: e.message, modelos: { checkpoints: [], unets: [], clips: [], vaes: [] } };
  }
}

function carregarWorkflow(arquivo) {
  const caminho = path.isAbsolute(arquivo) ? arquivo : path.join(PASTA_WORKFLOWS, arquivo);
  if (!fs.existsSync(caminho)) throw new Error(`Workflow do ComfyUI não encontrado: ${caminho}. Veja a pasta comfyui/ do estúdio.`);
  try { return JSON.parse(fs.readFileSync(caminho, 'utf8')); }
  catch { throw new Error(`O workflow ${path.basename(caminho)} não é um JSON válido (precisa ser o formato API do ComfyUI).`); }
}

// Ajusta o workflow (formato API) com prompt, seed, tamanho, duração e modelos.
// Reconhece os nós padrão pelo class_type e pelo título (_meta.title) dos prompts.
function prepararWorkflow(wf, { tipo, prompt, negativo, seed, largura, altura, duracao, fps, cfg }) {
  const nos = Object.values(wf);
  let posFeito = false;
  for (const no of nos) {
    const e = no.inputs || (no.inputs = {});
    const titulo = String(no._meta?.title || '').toLowerCase();
    if (no.class_type === 'CLIPTextEncode' && 'text' in e) {
      if (/negativ/.test(titulo)) e.text = negativo;
      else if (!posFeito) { e.text = prompt; posFeito = true; }
    }
    if ('seed' in e && /Sampler|Noise/.test(no.class_type)) e.seed = seed;
    if ('noise_seed' in e) e.noise_seed = seed;
    if (/^Empty.*Latent/.test(no.class_type)) {
      if ('width' in e) e.width = largura;
      if ('height' in e) e.height = altura;
      if ('length' in e) e.length = Math.max(9, Math.round(duracao * fps) + 1); // Wan/LTX: quadros = duração × fps + 1
    }
    if ('fps' in e && /CreateVideo|SaveAnimated|VHS_/.test(no.class_type)) e.fps = fps;
    if (no.class_type === 'CheckpointLoaderSimple' && cfg.modeloImagem) e.ckpt_name = cfg.modeloImagem;
    if (no.class_type === 'UNETLoader' && cfg.modeloVideo) e.unet_name = cfg.modeloVideo;
    if (no.class_type === 'CLIPLoader' && tipo === 'video' && cfg.modeloTextoVideo) e.clip_name = cfg.modeloTextoVideo;
    if (no.class_type === 'VAELoader' && tipo === 'video' && cfg.modeloVaeVideo) e.vae_name = cfg.modeloVaeVideo;
  }
  return wf;
}

// Confere se os modelos que o workflow pede existem no ComfyUI; erro claro se faltar.
async function conferirModelos(cfg, wf) {
  const pedidos = [];
  for (const no of Object.values(wf)) {
    const e = no.inputs || {};
    if (no.class_type === 'CheckpointLoaderSimple') pedidos.push(['CheckpointLoaderSimple', 'ckpt_name', e.ckpt_name, 'modelo de imagem (checkpoint)']);
    if (no.class_type === 'UNETLoader') pedidos.push(['UNETLoader', 'unet_name', e.unet_name, 'modelo de vídeo (UNET)']);
    if (no.class_type === 'CLIPLoader') pedidos.push(['CLIPLoader', 'clip_name', e.clip_name, 'modelo de texto do vídeo (CLIP)']);
    if (no.class_type === 'VAELoader') pedidos.push(['VAELoader', 'vae_name', e.vae_name, 'VAE do vídeo']);
  }
  for (const [no, campo, nome, rotulo] of pedidos) {
    if (!nome) continue;
    const existentes = await modelosDoNo(cfg.url, no, campo);
    if (existentes.length && !existentes.includes(nome)) {
      throw new Error(`Falta o ${rotulo} "${nome}" no ComfyUI. Baixe o modelo para a pasta models/ dele ou ajuste o nome em %USERPROFILE%\\.brendo-estudio.json (campo "comfyui"). Modelos que ele enxerga: ${existentes.slice(0, 8).join(', ') || 'nenhum'}.`);
    }
    if (!existentes.length) {
      throw new Error(`O ComfyUI não enxerga nenhum ${rotulo}. Baixe um modelo para a pasta models/ dele (veja comfyui/README.md) e reinicie o ComfyUI.`);
    }
  }
}

const EXT_FOTO = ['.png', '.jpg', '.jpeg', '.webp'];
const EXT_VIDEO = ['.mp4', '.webm', '.mov', '.mkv', '.gif', '.webp'];
function arquivosDaSaida(historico, tipo) {
  const exts = tipo === 'foto' ? EXT_FOTO : EXT_VIDEO;
  const achados = [];
  for (const saida of Object.values(historico?.outputs || {})) {
    for (const lista of Object.values(saida || {})) {
      if (!Array.isArray(lista)) continue;
      for (const item of lista) {
        if (item?.filename && exts.includes(path.extname(item.filename).toLowerCase())) achados.push(item);
      }
    }
  }
  // Prefere a saída final (type "output") e o último arquivo gerado.
  return achados.sort((a, b) => (a.type === 'output' ? 0 : 1) - (b.type === 'output' ? 0 : 1)).at(-1) || null;
}

function nomeSeguro(prompt, ext, pastaDestino) {
  const base = `ia-${slug(prompt)}`;
  const carimbo = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  let destino = path.join(pastaDestino, `${base}-${carimbo}${ext}`);
  for (let n = 2; fs.existsSync(destino); n++) destino = path.join(pastaDestino, `${base}-${carimbo} (${n})${ext}`);
  return destino;
}

// Gera uma foto ou um vídeo e salva em pastaDestino. etapa(txt) acompanha o andamento.
export async function gerarComfy({
  tipo = 'foto', prompt, negativo = '', largura, altura, duracao = 5, fps = 16,
  seed, pastaDestino, etapa = () => {},
} = {}) {
  if (!['foto', 'video'].includes(tipo)) throw new Error('Tipo inválido: escolha foto ou vídeo.');
  const texto = String(prompt || '').trim();
  if (texto.length < 3) throw new Error('Descreva o que quer gerar (prompt muito curto).');
  if (!pastaDestino) throw new Error('Falta a pasta de destino da geração.');
  const cfg = configComfy();
  const larg = largura || (tipo === 'foto' ? 768 : 480);
  const alt = altura || (tipo === 'foto' ? 1344 : 832);
  const semente = Number.isInteger(seed) ? seed : randomInt(0, 2 ** 31);

  etapa('conferindo se o ComfyUI está aberto');
  const status = await statusComfy();
  if (!status.online) throw new Error(status.erro);

  const wf = prepararWorkflow(
    carregarWorkflow(tipo === 'foto' ? cfg.workflowImagem : cfg.workflowVideo),
    { tipo, prompt: texto, negativo: String(negativo || ''), seed: semente, largura: larg, altura: alt, duracao, fps, cfg },
  );
  await conferirModelos(cfg, wf);

  etapa(tipo === 'foto' ? 'mandando a foto para a fila do ComfyUI' : 'mandando o vídeo para a fila do ComfyUI');
  const { json: enfileirado } = await pedir(`${cfg.url}/prompt`, {
    metodo: 'POST', corpo: { prompt: wf, client_id: randomUUID() }, timeoutMs: 30000,
  });
  const promptId = enfileirado?.prompt_id;
  if (!promptId) throw new Error('O ComfyUI não aceitou a geração (sem prompt_id na resposta). Confira o workflow em comfyui/.');

  const limite = Date.now() + (tipo === 'foto' ? cfg.timeoutFotoSeg : cfg.timeoutVideoSeg) * 1000;
  let ultimaEtapa = '';
  const avisar = (t) => { if (t !== ultimaEtapa) { ultimaEtapa = t; etapa(t); } };
  for (;;) {
    if (Date.now() > limite) {
      throw new Error(`A geração demorou demais e foi abandonada pelo estúdio (ela pode continuar no ComfyUI). Se a GPU for fraca, diminua o tamanho${tipo === 'video' ? ' ou a duração' : ''} e tente de novo.`);
    }
    await esperar(2000);
    let historico = null;
    try {
      const { json } = await pedir(`${cfg.url}/history/${encodeURIComponent(promptId)}`, { timeoutMs: 8000 });
      historico = json?.[promptId] || null;
    } catch (e) {
      avisar('o ComfyUI parou de responder — aguardando ele voltar');
      continue;
    }
    if (!historico) {
      // Ainda na fila ou gerando: o /queue diz qual dos dois.
      try {
        const { json: fila } = await pedir(`${cfg.url}/queue`, { timeoutMs: 5000 });
        const naFila = (fila?.queue_pending || []).some((x) => x?.[1] === promptId);
        avisar(naFila ? 'na fila do ComfyUI, aguardando a vez' : (tipo === 'foto' ? 'gerando a foto na GPU' : 'gerando o vídeo na GPU (pode demorar alguns minutos)'));
      } catch { avisar('gerando no ComfyUI'); }
      continue;
    }
    const estado = historico.status?.status_str;
    if (estado === 'error') {
      const msgs = (historico.status?.messages || []).filter((m) => m?.[0] === 'execution_error');
      const detalhe = msgs.at(-1)?.[1]?.exception_message || 'erro desconhecido';
      throw new Error(`O ComfyUI falhou ao gerar: ${String(detalhe).slice(0, 400)}`);
    }
    const saida = arquivosDaSaida(historico, tipo);
    if (!saida) throw new Error('O ComfyUI terminou, mas não devolveu nenhum arquivo. Confira o nó de salvar (SaveImage/SaveVideo) do workflow em comfyui/.');
    avisar('baixando o arquivo gerado');
    const qs = new URLSearchParams({ filename: saida.filename, subfolder: saida.subfolder || '', type: saida.type || 'output' });
    let bytes;
    try {
      const r = await fetch(`${cfg.url}/view?${qs}`, { signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      bytes = Buffer.from(await r.arrayBuffer());
    } catch (e) {
      throw new Error(`Não consegui baixar o arquivo gerado do ComfyUI (${e.message}). Ele ficou na pasta output/ do ComfyUI.`);
    }
    fs.mkdirSync(pastaDestino, { recursive: true });
    const ext = path.extname(saida.filename).toLowerCase() || (tipo === 'foto' ? '.png' : '.mp4');
    const destino = nomeSeguro(texto, ext, pastaDestino);
    const parcial = `${destino}.parcial`;
    fs.writeFileSync(parcial, bytes);
    fs.renameSync(parcial, destino);
    etapa(tipo === 'foto' ? 'foto gerada' : 'vídeo gerado');
    return { arquivo: destino, nome: path.basename(destino), tipo, seed: semente, largura: larg, altura: alt, duracao: tipo === 'video' ? duracao : null };
  }
}
