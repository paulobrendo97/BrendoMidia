#!/usr/bin/env node
// Runway no estúdio do Brendo: gera e melhora mídia com IA (gasta créditos — 1 crédito = US$ 0,01).
// Sem --sim, só mostra o que faria e a estimativa de custo. As funções ficam em lib/runway.mjs (o site usa as mesmas).
import path from 'node:path';
import { RAIZ, sondar, num } from './lib/midia.mjs';
import { cliente, chaveRunway, SEM_CHAVE, estimar, preparar, enviar, executar as executarTarefa, saldo } from './lib/runway.mjs';

const args = process.argv.slice(2);
const cmd = args[0];
const opc = (n, padrao) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : padrao;
};
const tem = (n) => args.includes(`--${n}`);
const posicional = args.slice(1).filter((a, i, arr) => !a.startsWith('--') && !(i > 0 && arr[i - 1].startsWith('--') && !['--sim', '--instrumental', '--com-voz'].includes(arr[i - 1])));

function exigirChave() {
  if (chaveRunway()) return;
  console.error(SEM_CHAVE);
  process.exit(2);
}
const executar = (client, criar, o) => executarTarefa(client, criar, { ...o, comando: cmd, aoLog: (l) => console.error(l) });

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
  const client = cliente();
  const sim = tem('sim');
  const maxCreditos = Number(opc('max-creditos', 150));
  const prompt = opc('prompt');

  if (cmd === 'saldo') {
    console.log(JSON.stringify(await saldo(), null, 2));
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
