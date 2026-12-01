#!/usr/bin/env node
// Runway no estúdio do Brendo: gera e melhora mídia com IA (gasta créditos — 1 crédito = US$ 0,01).
// Sem --sim, só mostra o que faria e a estimativa de custo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import RunwayML, { TaskFailedError } from '@runwayml/sdk';
import { RAIZ, ff, sondar, num } from './lib/midia.mjs';

const PASTA = path.join(RAIZ, 'runway');
const LOG = path.join(PASTA, 'registro.jsonl');

// Créditos por segundo (vídeo/música) ou por imagem — tabela oficial de nov/2026. Confirme em dev.runwayml.com.
const PRECO = {
  'gen4_turbo': { s: 5 }, 'gen4.5': { s: 12 }, 'seedance2_fast': { s: 24, min: 44 }, 'veo3.1_fast': { s: 10 },
  'kling3.0_pro': { s: 12 }, 'aleph2': { s: 28, min: 56 },
  'gen4_image_turbo': { img: 2 }, 'gen4_image': { img: 8 },
};

const args = process.argv.slice(2);
const cmd = args[0];
const opc = (n, padrao) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : padrao;
};
const tem = (n) => args.includes(`--${n}`);
const posicional = args.slice(1).filter((a, i, arr) => !a.startsWith('--') && !(i > 0 && arr[i - 1].startsWith('--') && !['--sim', '--instrumental', '--com-voz'].includes(arr[i - 1])));

function exigirChave() {
  if (process.env.RUNWAYML_API_SECRET) return;
  console.error(`A chave do Runway não está configurada neste computador.
1. Crie a chave em https://dev.runwayml.com (API Keys) e compre créditos.
2. No PowerShell rode (troque pela sua chave, não cole ela em chat):
     [Environment]::SetEnvironmentVariable('RUNWAYML_API_SECRET', 'SUA_CHAVE', 'User')
3. Feche e abra o terminal/VS Code de novo.`);
  process.exit(2);
}

function estimar(modelo, segundos = 1) {
  const p = PRECO[modelo];
  if (!p) return null;
  if (p.img) return p.img;
  return Math.max(p.min ?? 0, Math.ceil(p.s * segundos));
}

function preparar(entrada, { quadro, inicio, fim, largura = 720 } = {}) {
  const arq = path.resolve(fs.existsSync(entrada) ? entrada : path.join(RAIZ, entrada));
  if (!fs.existsSync(arq)) throw new Error(`Arquivo não encontrado: ${entrada}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'runway-'));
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

async function enviar(client, arquivo) {
  const r = await client.uploads.createEphemeral({ file: fs.createReadStream(arquivo) });
  return r.uri;
}

async function executar(client, criar, { maxCreditos, nome }) {
  const tarefa = await criar();
  const custo = tarefa.estimatedCost?.credits;
  console.error(`Tarefa ${tarefa.id} criada — custo estimado pelo Runway: ${custo ?? '?'} créditos.`);
  if (custo !== undefined && custo > maxCreditos) {
    await client.tasks.delete(tarefa.id).catch(() => {});
    throw new Error(`Cancelada: custaria ${custo} créditos, acima do limite --max-creditos ${maxCreditos}.`);
  }
  let saida;
  try {
    saida = await tarefa.waitForTaskOutput({ timeout: 15 * 60 * 1000 });
  } catch (e) {
    if (e instanceof TaskFailedError) throw new Error(`O Runway recusou/falhou: ${e.taskDetails?.failure ?? ''} ${e.taskDetails?.failureCode ?? ''}`);
    throw e;
  }
  fs.mkdirSync(PASTA, { recursive: true });
  const arquivos = [];
  for (const [i, url] of (saida.output || []).entries()) {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Falha ao baixar o resultado (${resp.status}).`);
    const tipo = resp.headers.get('content-type') || '';
    const ext = tipo.includes('mp4') ? '.mp4' : tipo.includes('png') ? '.png' : tipo.includes('jpeg') ? '.jpg' : tipo.includes('webp') ? '.webp'
      : tipo.includes('mpeg') ? '.mp3' : tipo.includes('wav') ? '.wav' : path.extname(new URL(url).pathname) || '.bin';
    const destino = path.join(PASTA, `${new Date().toISOString().slice(0, 10)}-${nome}-${tarefa.id.slice(0, 8)}${i ? '-' + i : ''}${ext}`);
    fs.writeFileSync(destino, Buffer.from(await resp.arrayBuffer()));
    arquivos.push(path.relative(RAIZ, destino).replaceAll('\\', '/'));
  }
  const registro = { data: new Date().toISOString(), comando: cmd, tarefa: tarefa.id, creditos: saida.cost?.credits ?? custo, arquivos };
  fs.appendFileSync(LOG, JSON.stringify(registro) + '\n');
  return registro;
}

function ajuda() {
  console.log(`Runway no estúdio (gasta créditos; sem --sim só mostra a estimativa)
  node runway.mjs saldo
  node runway.mjs animar <foto.jpg | video.mp4@segundo> --prompt "..." [--modelo gen4.5|gen4_turbo|seedance2_fast] [--duracao 5] [--sim]
  node runway.mjs editar <video.mp4> --prompt "..." [--inicio 3 --fim 8] [--sim]          (aleph2: muda luz, clima, cenário)
  node runway.mjs melhorar <video.mp4> [--resolucao 1k|2k|4k] [--sabor natural|vivid] [--sim]  (upscale de vídeo do WhatsApp)
  node runway.mjs fluido <video.mp4> [--fps 60] [--sim]                                  (mais quadros: câmera lenta lisa)
  node runway.mjs musica --prompt "..." [--duracao 20] [--com-voz] [--sim]               (trilha original, livre de direitos)
  node runway.mjs imagem --prompt "..." [--ratio 1080:1920] [--ref foto.jpg] [--sim]      (fundo de capa, arte)
  node runway.mjs tarefa <id>                                                              (consulta uma tarefa)
Opções comuns: --max-creditos N (padrão 150) cancela se o Runway estimar mais que isso.
Os arquivos gerados ficam em runway/ e o gasto em runway/registro.jsonl.`);
}

async function main() {
  if (!cmd || cmd === 'ajuda') return ajuda();
  exigirChave();
  const client = new RunwayML({ maxRetries: 2, timeout: 120000 });
  const sim = tem('sim');
  const maxCreditos = Number(opc('max-creditos', 150));
  const prompt = opc('prompt');

  if (cmd === 'saldo') {
    const org = await client.organization.retrieve();
    console.log(JSON.stringify({ creditos: org.creditBalance, dolares: +(org.creditBalance / 100).toFixed(2), limiteMensal: org.tier?.maxMonthlyCreditSpend }, null, 2));
    return;
  }
  if (cmd === 'tarefa') {
    const t = await client.tasks.retrieve(posicional[0]);
    console.log(JSON.stringify(t, null, 2));
    return;
  }

  let plano;
  if (cmd === 'animar') {
    if (!prompt) throw new Error('Informe --prompt descrevendo o movimento da câmera e da cena.');
    const [arq, seg] = posicional[0].split('@');
    const modelo = opc('modelo', 'gen4.5');
    const duracao = Number(opc('duracao', 5));
    const ratio = opc('ratio', modelo === 'seedance2_fast' ? '720:1280' : '720:1280');
    plano = {
      descricao: `Animar ${posicional[0]} com ${modelo}, ${duracao}s, ${ratio}`, estimativa: estimar(modelo, duracao),
      rodar: async () => {
        const img = preparar(arq, seg !== undefined ? { quadro: Number(seg) } : {});
        const uri = await enviar(client, img);
        return executar(client, () => client.imageToVideo.create({ model: modelo, promptImage: uri, promptText: prompt, ratio, duration: duracao }), { maxCreditos, nome: 'animar' });
      },
    };
  } else if (cmd === 'editar') {
    if (!prompt) throw new Error('Informe --prompt com a mudança desejada (ex.: "luz de fim de tarde dourada entrando pelas janelas").');
    const inicio = opc('inicio'), fim = opc('fim');
    const dur = (fim ? Number(fim) : sondar(path.resolve(RAIZ, posicional[0])).duracao) - Number(inicio ?? 0);
    plano = {
      descricao: `Editar ${posicional[0]} (${num(dur, 1)} s) com aleph2`, estimativa: estimar('aleph2', dur),
      rodar: async () => {
        const v = preparar(posicional[0], { inicio, fim });
        const uri = await enviar(client, v);
        return executar(client, () => client.videoToVideo.create({ model: 'aleph2', videoUri: uri, promptText: prompt }), { maxCreditos, nome: 'editar' });
      },
    };
  } else if (cmd === 'melhorar') {
    plano = {
      descricao: `Upscale de ${posicional[0]} para ${opc('resolucao', '1k')} (magnific_video_upscaler_creative). Custo só aparece após criar a tarefa; o limite --max-creditos protege.`, estimativa: null,
      rodar: async () => {
        const uri = await enviar(client, preparar(posicional[0], { inicio: opc('inicio'), fim: opc('fim'), largura: 1080 }));
        return executar(client, () => client.videoUpscale.create({
          model: 'magnific_video_upscaler_creative', videoUri: uri, resolution: opc('resolucao', '1k'),
          flavor: opc('sabor', 'natural'), creativity: Number(opc('criatividade', 10)), sharpen: Number(opc('nitidez', 20)),
        }), { maxCreditos, nome: 'melhorar' });
      },
    };
  } else if (cmd === 'fluido') {
    plano = {
      descricao: `Aumentar quadros de ${posicional[0]} para ${opc('fps', '60')} fps (enhance_frame_rate).`, estimativa: null,
      rodar: async () => {
        const uri = await enviar(client, preparar(posicional[0], { inicio: opc('inicio'), fim: opc('fim'), largura: 1080 }));
        return executar(client, () => client.videoUpscale.create({ model: 'enhance_frame_rate', videoUri: uri, targetFramerate: opc('fps', '60') }), { maxCreditos, nome: 'fluido' });
      },
    };
  } else if (cmd === 'musica') {
    if (!prompt) throw new Error('Informe --prompt com gênero, clima, instrumentos e BPM (sem citar artistas — o Runway recusa).');
    const duracao = Number(opc('duracao', 20));
    plano = {
      descricao: `Trilha original de ${duracao}s (eleven_music_v2_5)${tem('com-voz') ? '' : ', instrumental'}. Custo aparece após criar; o limite protege.`, estimativa: null,
      rodar: () => executar(client, () => client.textToMusic.create({ model: 'eleven_music_v2_5', promptText: prompt, duration: duracao, instrumental: !tem('com-voz') }), { maxCreditos, nome: 'musica' }),
    };
  } else if (cmd === 'imagem') {
    if (!prompt) throw new Error('Informe --prompt.');
    const modelo = opc('modelo', 'gen4_image');
    plano = {
      descricao: `Imagem ${opc('ratio', '1080:1920')} com ${modelo}`, estimativa: estimar(modelo),
      rodar: async () => {
        const ref = opc('ref');
        const referenceImages = ref ? [{ uri: await enviar(client, preparar(ref)), tag: 'ref' }] : undefined;
        return executar(client, () => client.textToImage.create({ model: modelo, promptText: prompt, ratio: opc('ratio', '1080:1920'), ...(referenceImages ? { referenceImages } : {}) }), { maxCreditos, nome: 'imagem' });
      },
    };
  } else return ajuda();

  const est = plano.estimativa === null ? 'confirmado pelo Runway ao criar' : `≈ ${plano.estimativa} créditos (US$ ${(plano.estimativa / 100).toFixed(2)})`;
  if (!sim) {
    console.log(`Simulação — nada foi gasto.\n${plano.descricao}\nCusto: ${est}\nPara executar, repita com --sim.`);
    return;
  }
  if (plano.estimativa !== null && plano.estimativa > maxCreditos) throw new Error(`Estimativa ${plano.estimativa} > --max-creditos ${maxCreditos}.`);
  console.error(`${plano.descricao} — ${est}`);
  console.log(JSON.stringify(await plano.rodar(), null, 2));
}

main().catch((e) => {
  const msg = e?.status === 401 ? 'Chave do Runway inválida ou expirada.' : e?.status === 402 || /credit/i.test(e?.message ?? '') ? `Sem créditos suficientes no Runway. (${e.message})` : e.message;
  console.error(`Erro: ${msg}`);
  process.exitCode = 1;
});
