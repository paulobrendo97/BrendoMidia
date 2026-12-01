// Runway (IA de vídeo, paga: 1 crédito = US$ 0,01). Usado pelo estúdio (site) e pelo runway.mjs (linha de comando).
// A chave fica só neste PC, na variável de usuário RUNWAYML_API_SECRET (nunca no Git nem no chat).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import RunwayML, { TaskFailedError } from '@runwayml/sdk';
import { RAIZ, ff, sondar, num, hashArquivo, tipoDe } from './midia.mjs';

export const PASTA_RUNWAY = path.join(RAIZ, 'runway');
const CACHE = path.join(PASTA_RUNWAY, 'cache');
const LOG = path.join(PASTA_RUNWAY, 'registro.jsonl');

// Créditos por segundo (vídeo) ou por imagem — tabela oficial de nov/2026. Confirme em dev.runwayml.com.
export const PRECO = {
  'gen4_turbo': { s: 5 }, 'gen4.5': { s: 12 }, 'seedance2_fast': { s: 24, min: 44 }, 'veo3.1_fast': { s: 10 },
  'kling3.0_pro': { s: 12 }, 'aleph2': { s: 28, min: 56 },
  'gen4_image_turbo': { img: 2 }, 'gen4_image': { img: 8 },
};
export const SEM_CHAVE = `A chave do Runway não está configurada neste computador.
1. Crie a chave em https://dev.runwayml.com (API Keys) e compre créditos.
2. No PowerShell rode (troque pela sua chave, não cole ela em chat):
     [Environment]::SetEnvironmentVariable('RUNWAYML_API_SECRET', 'SUA_CHAVE', 'User')
3. Pronto: o estúdio e o runway.mjs leem a chave sozinhos, sem reiniciar nada.`;

// Lê a chave da variável do processo ou, no Windows, direto da variável de usuário
// (assim o estúdio aberto antes de configurar já enxerga a chave nova).
export function chaveRunway() {
  if (process.env.RUNWAYML_API_SECRET) return process.env.RUNWAYML_API_SECRET;
  if (process.platform !== 'win32') return null;
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Environment', '/v', 'RUNWAYML_API_SECRET'], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    return /RUNWAYML_API_SECRET\s+REG_\w+\s+(\S+)/.exec(out)?.[1] ?? null;
  } catch { return null; }
}
export function cliente() {
  const apiKey = chaveRunway();
  if (!apiKey) throw new Error(SEM_CHAVE);
  return new RunwayML({ apiKey, maxRetries: 2, timeout: 120000 });
}

export function estimar(modelo, segundos = 1) {
  const p = PRECO[modelo];
  if (!p) return null;
  if (p.img) return p.img;
  return Math.max(p.min ?? 0, Math.ceil(p.s * segundos));
}

export function preparar(entrada, { quadro, inicio, fim, largura = 720 } = {}) {
  const arq = path.resolve(fs.existsSync(entrada) ? entrada : path.join(RAIZ, entrada));
  if (!fs.existsSync(arq)) throw new Error(`Arquivo não encontrado: ${entrada}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'runway-'));
  if (tipoDe(arq) === 'foto') {
    // Foto: manda em JPEG de bom tamanho (PNG com transparência e fotos enormes viram JPEG 1080).
    const out = path.join(tmp, 'foto.jpg');
    ff(['-i', arq, '-vf', `scale='min(1080,iw)':-2:flags=lanczos,format=yuvj420p`, '-q:v', '2', out]);
    return out;
  }
  if (quadro !== undefined) {
    const out = path.join(tmp, 'quadro.jpg');
    ff(['-ss', num(quadro), '-i', arq, '-frames:v', '1', '-vf', `scale=${largura}:-2:flags=lanczos`, '-q:v', '2', out]);
    return out;
  }
  if (inicio !== undefined || fim !== undefined) {
    const out = path.join(tmp, 'trecho.mp4');
    const i = Number(inicio ?? 0), f = Number(fim ?? sondar(arq).duracao);
    ff(['-ss', num(i), '-i', arq, '-t', num(f - i), '-vf', `scale=${largura}:-2:flags=lanczos`, '-c:v', 'libx264', '-crf', '16', '-preset', 'fast', '-c:a', 'aac', out]);
    return out;
  }
  return arq;
}

export async function enviar(client, arquivo) {
  const r = await client.uploads.createEphemeral({ file: fs.createReadStream(arquivo) });
  return r.uri;
}

// Cria a tarefa, confere o custo estimado pelo Runway (cancela se passar do limite), espera e baixa o resultado.
export async function executar(client, criar, { maxCreditos, nome, comando = nome, destinoFixo, aoLog } = {}) {
  const tarefa = await criar();
  const custo = tarefa.estimatedCost?.credits;
  aoLog?.(`Runway: tarefa criada (custo estimado ${custo ?? '?'} créditos)`);
  if (custo !== undefined && custo > maxCreditos) {
    await client.tasks.delete(tarefa.id).catch(() => {});
    throw new Error(`Cancelado antes de gastar: custaria ${custo} créditos, acima do limite de ${maxCreditos}.`);
  }
  let saida;
  try {
    saida = await tarefa.waitForTaskOutput({ timeout: 15 * 60 * 1000 });
  } catch (e) {
    if (e instanceof TaskFailedError) throw new Error(`O Runway recusou/falhou: ${e.taskDetails?.failure ?? ''} ${e.taskDetails?.failureCode ?? ''}`);
    throw e;
  }
  fs.mkdirSync(PASTA_RUNWAY, { recursive: true });
  const arquivos = [];
  for (const [i, url] of (saida.output || []).entries()) {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Falha ao baixar o resultado do Runway (${resp.status}).`);
    const tipo = resp.headers.get('content-type') || '';
    const ext = tipo.includes('mp4') ? '.mp4' : tipo.includes('png') ? '.png' : tipo.includes('jpeg') ? '.jpg' : tipo.includes('webp') ? '.webp'
      : tipo.includes('mpeg') ? '.mp3' : tipo.includes('wav') ? '.wav' : path.extname(new URL(url).pathname) || '.bin';
    const destino = destinoFixo && i === 0 ? `${destinoFixo}${ext}`
      : path.join(PASTA_RUNWAY, `${new Date().toISOString().slice(0, 10)}-${nome}-${tarefa.id.slice(0, 8)}${i ? '-' + i : ''}${ext}`);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, Buffer.from(await resp.arrayBuffer()));
    arquivos.push(path.relative(RAIZ, destino).replaceAll('\\', '/'));
  }
  const registro = { data: new Date().toISOString(), comando, tarefa: tarefa.id, creditos: saida.cost?.credits ?? custo, arquivos };
  fs.appendFileSync(LOG, JSON.stringify(registro) + '\n');
  return registro;
}

export async function saldo() {
  const org = await cliente().organization.retrieve();
  return { creditos: org.creditBalance, dolares: +(org.creditBalance / 100).toFixed(2), limiteMensal: org.tier?.maxMonthlyCreditSpend };
}

// ---------- usado pelo estúdio: um clipe do plano passa pelo Runway ----------
// tipo "animar": foto (ou quadro de vídeo) vira vídeo com movimento de câmera/cena (gen4.5 ou gen4_turbo).
// tipo "editar": trecho de vídeo muda luz, clima ou cenário mantendo o movimento (aleph2).
// tipo "melhorar": trecho de vídeo do WhatsApp ganha nitidez/resolução (upscale).
export const TIPOS_RUNWAY = ['animar', 'editar', 'melhorar'];

export function custoClipe(r, clipe) {
  if (r.tipo === 'animar') return estimar(r.modelo || 'gen4.5', duracaoAnimar(r));
  const dur = Math.max(1, (clipe.fim ?? 5) - (clipe.inicio ?? 0));
  if (r.tipo === 'editar') return estimar('aleph2', Math.min(dur, 10));
  if (r.tipo === 'melhorar') return Math.ceil(dur * 10); // estimativa conservadora; o Runway confirma ao criar
  return null;
}
const duracaoAnimar = (r) => Math.min(10, Math.max(2, Math.round(Number(r.duracao) || 5)));

// Gera (ou reaproveita do cache) o vídeo do Runway para um clipe. Devolve o caminho relativo do novo arquivo.
export async function runwayClipe(clipe, { maxCreditos, aoLog }) {
  const r = clipe.runway;
  if (!TIPOS_RUNWAY.includes(r?.tipo)) throw new Error(`Tipo de Runway desconhecido: ${r?.tipo}`);
  const origem = path.isAbsolute(clipe.arquivo) ? clipe.arquivo : path.join(RAIZ, clipe.arquivo);
  const ehFoto = tipoDe(origem) === 'foto';
  const params = {
    origem: hashArquivo(origem).slice(0, 16), tipo: r.tipo, prompt: String(r.prompt || '').trim(), modelo: r.modelo || null,
    duracao: r.tipo === 'animar' ? duracaoAnimar(r) : null,
    quadro: r.tipo === 'animar' && !ehFoto ? Number(r.quadro ?? clipe.inicio ?? 0) : null,
    inicio: r.tipo !== 'animar' ? Number(clipe.inicio ?? 0) : null, fim: r.tipo !== 'animar' ? Number(clipe.fim ?? 5) : null,
  };
  const chave = createHash('sha1').update(JSON.stringify(params)).digest('hex').slice(0, 16);
  fs.mkdirSync(CACHE, { recursive: true });
  const pronto = fs.readdirSync(CACHE).find((f) => f.startsWith(`${chave}.`));
  if (pronto) {
    aoLog?.(`Runway: reaproveitando a cena já gerada (${r.tipo}, sem gastar créditos)`);
    return { arquivo: path.relative(RAIZ, path.join(CACHE, pronto)).replaceAll('\\', '/'), creditos: 0, deCache: true };
  }
  if ((r.tipo === 'animar' || r.tipo === 'editar') && !params.prompt) throw new Error('Falta o texto (prompt) dizendo o que o Runway deve fazer na cena.');
  const client = cliente();
  const destinoFixo = path.join(CACHE, chave);
  let reg;
  if (r.tipo === 'animar') {
    const modelo = ['gen4.5', 'gen4_turbo'].includes(r.modelo) ? r.modelo : 'gen4.5';
    aoLog?.(`Runway: animando ${path.basename(origem)} (${modelo}, ${params.duracao} s)`);
    const uri = await enviar(client, preparar(origem, ehFoto ? {} : { quadro: params.quadro }));
    reg = await executar(client, () => client.imageToVideo.create({ model: modelo, promptImage: uri, promptText: params.prompt.slice(0, 1000), ratio: '720:1280', duration: params.duracao }),
      { maxCreditos, nome: 'animar', comando: 'estudio:animar', destinoFixo, aoLog });
  } else if (r.tipo === 'editar') {
    const fim = Math.min(params.fim, params.inicio + 10);
    aoLog?.(`Runway: mudando a cena de ${path.basename(origem)} (${num(fim - params.inicio, 1)} s, aleph2)`);
    const uri = await enviar(client, preparar(origem, { inicio: params.inicio, fim }));
    reg = await executar(client, () => client.videoToVideo.create({ model: 'aleph2', videoUri: uri, promptText: params.prompt.slice(0, 1000) }),
      { maxCreditos, nome: 'editar', comando: 'estudio:editar', destinoFixo, aoLog });
  } else {
    aoLog?.(`Runway: melhorando a qualidade de ${path.basename(origem)}`);
    const uri = await enviar(client, preparar(origem, { inicio: params.inicio, fim: params.fim, largura: 1080 }));
    reg = await executar(client, () => client.videoUpscale.create({ model: 'magnific_video_upscaler_creative', videoUri: uri, resolution: '1k', flavor: 'natural', creativity: 10, sharpen: 20 }),
      { maxCreditos, nome: 'melhorar', comando: 'estudio:melhorar', destinoFixo, aoLog });
  }
  return { arquivo: reg.arquivos[0], creditos: reg.creditos ?? 0, deCache: false };
}
