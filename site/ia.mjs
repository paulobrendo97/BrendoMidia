// Ponte com a IA (Claude Code em modo texto, logado neste PC). Ela lê a skill do agente,
// o estilo aprovado e as folhas de contato dos vídeos, e devolve ideias com plano de edição.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { RAIZ } from '../lib/midia.mjs';

let achado;
export function acharClaude() {
  if (achado && fs.existsSync(achado)) return achado;
  return (achado = procurarClaude());
}
function procurarClaude() {
  if (process.env.CLAUDE_EXE && fs.existsSync(process.env.CLAUDE_EXE)) return process.env.CLAUDE_EXE;
  try {
    const p = execFileSync('where', ['claude'], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
      .split(/\r?\n/).find((l) => l.endsWith('.exe'));
    if (p) return p;
  } catch {}
  // Vem junto com a extensão do Claude Code no VS Code.
  const ext = path.join(os.homedir(), '.vscode', 'extensions');
  if (!fs.existsSync(ext)) return null;
  const versoes = fs.readdirSync(ext).filter((d) => d.startsWith('anthropic.claude-code-'))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  for (const d of versoes.reverse()) {
    const exe = path.join(ext, d, 'resources', 'native-binary', 'claude.exe');
    if (fs.existsSync(exe)) return exe;
  }
  return null;
}

const NOMES_FERRAMENTA = { Read: 'abriu', Glob: 'procurou', Grep: 'procurou' };

function chamarClaude(prompt, { qualidade, aoLog, tempoMax = 9 * 60e3 }) {
  const exe = acharClaude();
  if (!exe) return Promise.reject(new Error('Não achei o Claude Code neste PC (extensão do VS Code). Sem ele não há ideias da IA.'));
  const modelo = qualidade === 'caprichada' ? 'opus' : 'sonnet';
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--model', modelo, '--allowedTools', 'Read', 'Glob', 'Grep',
    '--setting-sources', 'project', '--max-turns', '40'];
  return new Promise((ok, falha) => {
    const p = spawn(exe, args, { cwd: RAIZ, windowsHide: true });
    let resto = '', resultado = null, erroTxt = '';
    const timer = setTimeout(() => { p.kill(); falha(new Error('A IA demorou demais (mais de 9 min). Tente de novo ou no modo rápido.')); }, tempoMax);
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      const linhas = (resto + d).split('\n');
      resto = linhas.pop();
      for (const l of linhas) {
        let ev;
        try { ev = JSON.parse(l); } catch { continue; }
        if (ev.type === 'assistant') {
          for (const c of ev.message?.content || []) {
            if (c.type === 'tool_use') {
              const alvo = c.input?.file_path || c.input?.pattern || '';
              const curto = path.relative(RAIZ, alvo).replaceAll('\\', '/') || alvo;
              aoLog?.(`a IA ${NOMES_FERRAMENTA[c.name] || 'usou'} ${curto.replace(/^\.analise\/[0-9A-F]+\/folha\.jpg$/, 'a folha de contato de um vídeo')}`);
            }
          }
        }
        if (ev.type === 'result') resultado = ev;
      }
    });
    p.stderr.on('data', (d) => { erroTxt += d; });
    p.on('error', (e) => { clearTimeout(timer); falha(e); });
    p.on('close', () => {
      clearTimeout(timer);
      if (!resultado) return falha(new Error(`A IA não respondeu. ${erroTxt.trim().slice(-300)}`));
      if (resultado.is_error) return falha(new Error(`A IA deu erro: ${String(resultado.result || resultado.subtype).slice(0, 300)}`));
      ok(resultado.result || '');
    });
    p.stdin.end(prompt);
  });
}

function extrairJson(txt) {
  const limpo = txt.replace(/```(?:json)?/g, '');
  const a = limpo.indexOf('{'), b = limpo.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('A IA não devolveu as ideias no formato certo. Tente de novo.');
  return JSON.parse(limpo.slice(a, b + 1));
}

const REGRAS = `## Regras do plano (campo "plano" de cada ideia)
- Siga o formato "Plano (JSON)" do SKILL.md. Use só os arquivos listados acima, com o caminho exato.
- "inicio"/"fim" dentro da duração de cada arquivo; fotos usam "duracao". Escolha os trechos olhando as folhas de contato (cada quadro tem o tempo escrito).
- Tempos de "textos" são do vídeo FINAL: some (fim-inicio)/velocidade de cada clipe. Confira que nenhum texto passa do fim.
- Efeitos de entrada (também viram efeito no CapCut): "entrada": "flash" | "flash-zoom" | "zoom" | "tremor" | "preto". "pulso": 0.05-0.08 faz o zoom pulsar na batida.
- Legenda da fala ligada: ponha "legendas": {"fala": true, "posicao": "baixo", "maxPalavras": 3} e "audioOriginal": 1 (ou 0.8 com música em "volume" 0.25); não ponha outros textos em "baixo".
- Textos na tela desligados: "textos": [].
- Música: se o Brendo mandou um arquivo, use "musica": {"arquivo": "<caminho>", "inicio": <s>, "volume": 1, "cortesNaBatida": true}.
  Senão, componha uma trilha original: "musica": {"compor": {"estilo": "edm|phonk|trap|dark", "bpm": <70-180>, "estrutura": "ibddddqd", "semente": <1-99>}, "volume": 1}.
  "estrutura" só vale para edm: uma letra por compasso de 4 batidas (i intro, b virada, d drop, q respiro). A trilha começa na batida 0:
  planeje a duração dos clipes em batidas (60/bpm s) e ponha os cortes de impacto no início dos compassos "d".
- "titulo" do plano: curto, minúsculo, com hífens (vira o nome do projeto no CapCut).`;

const FORMATO = `{
  "nome": "nome curto e chamativo da ideia",
  "conceito": "1-2 frases do que é o vídeo",
  "gancho": "o que prende nos 2 primeiros segundos",
  "porQueFunciona": "1-2 frases",
  "opiniao": { "nota": 0-10 (seja honesto), "pontosFortes": ["..."], "riscos": ["..."], "melhorHorario": "..." },
  "musica": { "descricao": "como é a música e por que combina", "sugestoesApp": ["Música — Artista (BPM, comece em ...)", "..."] },
  "roteiro": [ { "de": 0, "ate": 1.9, "cena": "o que aparece", "texto": "texto na tela (ou vazio)" } ],
  "capa": { "arquivo": "<caminho da mídia>", "tempo": <segundo NO ARQUIVO ORIGINAL do quadro da capa>, "texto": "texto da capa com *destaque*" },
  "legenda": "legenda do post (gancho na 1ª linha, pergunta para comentar, pedido para salvar)",
  "hashtags": ["5 a 8, sem #"],
  "plano": { ...plano completo... }
}`;

function descreverMidias(midias) {
  return midias.map((m) => {
    const a = m.analise || {};
    const linhas = [`- ${m.arquivo} — ${m.tipo}${m.duracao ? `, ${m.duracao} s` : ''}${m.tela ? `, ${m.tela}` : ''}${m.audio ? ', com áudio' : ', sem áudio'}`];
    if (a.folha) linhas.push(`  folha de contato: ${a.folha}${a.folhaPasso ? ` (um quadro a cada ${a.folhaPasso} s)` : ''}`);
    if (a.serie) linhas.push(`  série provável do exercício: ${JSON.stringify(a.serie)}`);
    if (a.ritmo) linhas.push(`  ritmo: ${JSON.stringify(a.ritmo)}`);
    if (a.acaoNoQuadro) linhas.push(`  ação no quadro (foco/focoY): ${a.acaoNoQuadro.x}, ${a.acaoNoQuadro.y}`);
    if (a.movimento) linhas.push(`  movimento ao longo do vídeo (${a.movimentoEscala}): ${a.movimento}`);
    if (a.picosDeMovimento?.length) linhas.push(`  picos de movimento: ${JSON.stringify(a.picosDeMovimento)}`);
    if (m.fala) linhas.push(`  fala transcrita: "${m.fala.slice(0, 1200)}"`);
    return linhas.join('\n');
  }).join('\n');
}

export async function pedirIdeias({ midias, pedido, musicaArquivo }, aoLog) {
  const d = pedido.detalhes || {};
  const prompt = `Você é o diretor criativo e editor dos Reels de academia do Brendo. O resultado vai virar um projeto no CapCut.

Antes de responder:
1. Leia agente-brendo/SKILL.md (direção criativa, legenda do post, música e formato do plano) e estilo.md (o que o Brendo aprovou e recusou).
2. Abra a folha de contato de cada vídeo abaixo e veja de verdade o que acontece em cada momento.

## Mídias escolhidas
${descreverMidias(midias)}

## Pedido do Brendo
- O que ele quer: ${pedido.descricao?.trim() || '(não descreveu — proponha o que der mais alcance com esse material)'}
- Música: ${pedido.musica?.descricao?.trim() || '(livre — escolha o que combina)'}
${musicaArquivo ? `- Ele mandou a música ${musicaArquivo.arquivo} (${musicaArquivo.duracao} s, ~${musicaArquivo.bpm} BPM medido; primeiras batidas em ${musicaArquivo.primeiras.join(', ')} s). Use esse arquivo nas 3 ideias.` : '- Sem arquivo de música: componha a trilha (regra abaixo).'}
- Duração alvo: ${d.duracao || 15} s · Formato: ${d.formato || 'reel'} · Clima: ${d.clima || 'livre'}
- Legendas da fala no vídeo: ${d.legendasFala ? 'SIM' : 'não'} · Textos na tela: ${d.textosNaTela === false ? 'NÃO' : 'sim'}
${pedido.extra ? `- Outros detalhes: ${pedido.extra}` : ''}

${REGRAS}

## Resposta
Dê 3 ideias BEM diferentes entre si (ritmo, gancho, música). Responda APENAS com JSON válido, sem markdown e sem texto fora dele:
{
  "sobreOsVideos": "sua opinião sincera sobre o material em 2-3 frases: o que tem de bom, o que falta, dica de gravação para a próxima",
  "ideias": [ ${FORMATO} ]
}`;
  const resp = extrairJson(await chamarClaude(prompt, { qualidade: pedido.qualidade, aoLog }));
  if (!Array.isArray(resp.ideias) || !resp.ideias.length) throw new Error('A IA não trouxe ideias. Tente de novo.');
  return resp;
}

export async function ajustarIdeia({ ideia, pedido, qualidade }, aoLog) {
  const arquivos = [...new Set((ideia.plano?.clipes || []).map((c) => c.arquivo))];
  const prompt = `Você é o diretor criativo e editor dos Reels de academia do Brendo. O resultado vai virar um projeto no CapCut.
Leia agente-brendo/SKILL.md e estilo.md. As análises das mídias ficam em .analise/<hash>/analise.json com a folha de contato ao lado
(arquivos usados: ${arquivos.join(', ')}) — abra a folha se precisar escolher novos trechos.

Esta é a ideia atual:
${JSON.stringify(ideia, null, 1)}

O Brendo pediu esta mudança: "${pedido.trim() || 'melhore o que achar fraco'}"

${REGRAS}

Refaça a ideia aplicando o pedido (mantenha o que ele não pediu para mudar). Atualize opinião, roteiro, legenda e plano.
Responda APENAS com o JSON da ideia, sem markdown, neste formato:
${FORMATO}`;
  return extrairJson(await chamarClaude(prompt, { qualidade, aoLog }));
}

// Garante que o plano só usa arquivos existentes e cortes dentro da duração real.
export function validarIdeia(ideia, infoDe) {
  const p = ideia.plano;
  if (!p?.clipes?.length) throw new Error(`A ideia "${ideia.nome || '?'}" veio sem cortes.`);
  const avisos = [];
  p.clipes = p.clipes.filter((c) => {
    const info = infoDe(c.arquivo);
    if (!info) { avisos.push(`arquivo ${c.arquivo} não existe — corte removido`); return false; }
    if (info.tipo === 'foto') { c.duracao = Math.max(0.5, Number(c.duracao) || 2.5); return true; }
    c.inicio = Math.max(0, Number(c.inicio) || 0);
    c.fim = Math.min(info.duracao, Number(c.fim) || info.duracao);
    if (c.fim - c.inicio < 0.25) { avisos.push(`corte curto demais em ${c.arquivo} — removido`); return false; }
    return true;
  });
  if (!p.clipes.length) throw new Error(`A ideia "${ideia.nome || '?'}" não tem cortes válidos.`);
  const total = p.clipes.reduce((s, c) => s + (c.duracao && !('fim' in c) ? c.duracao : (c.fim - c.inicio) / (c.velocidade || 1)), 0);
  p.textos = (p.textos || []).filter((t) => Number(t.inicio) < total - 0.1).map((t) => ({ ...t, fim: Math.min(Number(t.fim) || total, total) }));
  p.legenda ??= ideia.legenda;
  p.hashtags ??= ideia.hashtags;
  ideia.duracao = +total.toFixed(2);
  ideia.avisos = avisos;
  return ideia;
}
