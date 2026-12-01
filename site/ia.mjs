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

// Runway ligado no pedido: a IA pode marcar cenas para a IA de vídeo melhorar antes da montagem no CapCut.
const regrasRunway = (r) => `## Runway (IA de vídeo, paga) — LIGADO, limite de ${Number(r.maxCreditos) || 200} créditos por vídeo (1 crédito = US$ 0,01)
Marque só as cenas em que o Runway muda o resultado (gancho, cena principal), com o campo "runway" no clipe:
- {"tipo": "animar", "prompt": "<em inglês>", "duracao": 5, "modelo": "${r.modelo || 'gen4.5'}"} — foto (ou o quadro em "inicio" de um vídeo) vira vídeo de 2-10 s com movimento. gen4.5 ≈ 12 créditos/s, gen4_turbo ≈ 5/s.
- {"tipo": "editar", "prompt": "<em inglês>"} — muda luz, clima ou cenário de um trecho de vídeo (fim - inicio até 10 s), mantendo o movimento (aleph2: 28 créditos/s, mínimo 56).
- {"tipo": "melhorar"} — deixa nítido um trecho de vídeo do WhatsApp (upscale, ~10 créditos/s).
Prompt em inglês e concreto: movimento de câmera + luz + o que se move; termine com "keep the person/product exactly the same, no text, no logos". Texto na tela é o estúdio que põe, nunca o Runway.
Some o custo de todas as cenas marcadas e fique abaixo do limite. Diga no "porQueFunciona" o que o Runway acrescenta.`;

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
${pedido.runway?.usar ? regrasRunway(pedido.runway) : '- Runway desligado: não use o campo "runway".'}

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

export async function ajustarIdeia({ ideia, pedido, qualidade, runway }, aoLog) {
  const arquivos = [...new Set((ideia.plano?.clipes || []).map((c) => c.arquivo))];
  const prompt = `Você é o diretor criativo e editor dos Reels de academia do Brendo. O resultado vai virar um projeto no CapCut.
Leia agente-brendo/SKILL.md e estilo.md. As análises das mídias ficam em .analise/<hash>/analise.json com a folha de contato ao lado
(arquivos usados: ${arquivos.join(', ')}) — abra a folha se precisar escolher novos trechos.

Esta é a ideia atual:
${JSON.stringify(ideia, null, 1)}

O Brendo pediu esta mudança: "${pedido.trim() || 'melhore o que achar fraco'}"

${REGRAS}
${runway?.usar ? regrasRunway(runway) : '- Runway desligado: não use o campo "runway".'}
- Se a ideia tem "imagens" (logo) ou "cores" no plano, mantenha (é um comercial).

Refaça a ideia aplicando o pedido (mantenha o que ele não pediu para mudar). Atualize opinião, roteiro, legenda e plano.
Responda APENAS com o JSON da ideia, sem markdown, neste formato:
${FORMATO}`;
  return extrairJson(await chamarClaude(prompt, { qualidade, aoLog }));
}

// Comercial a partir de fotos (produto, pessoa, loja) e da descrição do negócio. Devolve UMA ideia completa.
export async function pedirComercial({ fotos, logo, pedido }, aoLog) {
  const c = pedido.campos || {};
  const r = pedido.runway || {};
  const prompt = `Você é diretor de criação de comerciais curtos para Instagram (Reels 9:16) de pequenos negócios brasileiros. O resultado vira uma prévia e um projeto no CapCut.

Antes de responder:
1. Leia a seção "Plano (JSON)" de agente-brendo/SKILL.md (formato do plano, estilos e posições de texto). Ignore o que é específico de academia.
2. OBRIGATÓRIO: abra CADA foto abaixo com a ferramenta Read (e a logo, se houver) e a FOLHA DE CONTATO de cada vídeo ANTES de escrever. Veja de verdade o produto/pessoa, as cores, o fundo e ONDE está no quadro: "foco"/"focoY", o enquadramento e os trechos dos vídeos dependem disso. Não escreva o plano sem ter aberto tudo.

## Fotos e vídeos do cliente
${fotos.filter((f) => f.tipo !== 'video').map((f) => `- ${f.arquivo} — foto${f.tela ? `, ${f.tela}` : ''}`).join('\n') || '- (nenhuma foto)'}
${fotos.some((f) => f.tipo === 'video') ? descreverMidias(fotos.filter((f) => f.tipo === 'video')) : ''}
## Logo
${logo ? `- ${logo.arquivo}${logo.tela ? ` (${logo.tela})` : ''} — abra e veja as cores da marca` : '- não mandou: o nome da empresa vira a "logo" em texto grande (estilo titulo) no final.'}

## Pedido do cliente
- Descrição: ${String(pedido.descricao || '').trim() || '(não descreveu)'}
- Empresa: ${c.empresa || '(tire da descrição)'}
- Horários: ${c.horarios || '(só se estiver na descrição)'}
- Valores/ofertas: ${c.valores || '(só se estiver na descrição)'}
- Endereço/localização: ${c.endereco || '(só se estiver na descrição)'}
- Contato (WhatsApp/Instagram/site): ${c.contato || '(só se estiver na descrição)'}
- Estilo: ${pedido.estilo || 'moderno'} · Duração alvo: ${pedido.duracao || 20} s
${pedido.extra ? `- Outros detalhes: ${pedido.extra}` : ''}

## Regras do comercial
- NUNCA invente preço, horário, endereço, telefone, promoção ou característica do produto. Use só o que o cliente deu; se faltar, não faça essa parte.
- Estrutura: gancho forte em 0-2 s (melhor foto + frase curta) → produto em destaque → valores/ofertas → horários → endereço → final com logo/nome + chamada (CTA) + contato. Cada informação fica pelo menos 2 s na tela.
- Textos curtos (até ~6 palavras por linha), *destaque* nas palavras-chave e no preço. Estilos: titulo (frase grande), rotulo (pequeno, ex.: "HORÁRIOS"), apoio (informação), cta (caixa colorida), legenda (caixa escura).
  Posições: topo | alto | centro | baixo | rodape. Nunca dois textos na mesma posição ao mesmo tempo; um rotulo fica logo acima do apoio (ex.: rotulo "alto" + apoio "centro").
- Clipes: só as fotos e vídeos acima (e a logo, se quiser uma cena final só com ela). Foto usa "duracao" (2-5 s), "zoom" [1, 1.12] ou [1.12, 1] e "foco"/"focoY" (0-1) onde está o produto. Pode repetir a mesma foto com zoom/foco diferentes para mostrar detalhes.
- Vídeo usa trechos "inicio"/"fim" (segundos do arquivo original, dentro da duração) escolhidos olhando a folha de contato: os momentos mais bonitos e com o produto/pessoa bem visível. Pode usar vários trechos do mesmo vídeo; "velocidade" 0.5-0.8 deixa um momento bonito mais lento. Misture vídeo e foto se tiver os dois (vídeo dá vida, foto mostra o detalhe).
- Som dos vídeos: se a pessoa FALA algo útil no vídeo (veja "fala transcrita"), mantenha o som ("audioOriginal": 1, música com "volume": 0.25) e ligue "legendas": {"fala": true, "posicao": "baixo", "maxPalavras": 3} (sem outros textos em "baixo"). Sem fala útil: "audioOriginal": 0 e a música manda.
- O vídeo final é em pé (9:16). Em foto ou vídeo deitado/quadrado, ponha no clipe "enquadramento": "preencher" (corta as laterais e enche a tela, centrado no "foco") na maioria das cenas; "desfocado" mostra a imagem inteira com fundo borrado (no máximo 1 cena). Com "preencher", textos ficam em cima ou embaixo do produto, sem cobri-lo.
- "visual": {"look": "natural"} (ou "quente"/"dark" se combinar com a marca). "transicao": "fade" ou "flash". "audioOriginal": 0 (salvo a regra da fala acima).
- Cores da marca: "cores": {"destaque": "#RRGGBB", "caixaCta": "#RRGGBB", "textoCta": "#RRGGBB"} tiradas da logo/fotos; o textoCta precisa contrastar com a caixaCta.
${logo ? `- Logo por cima do vídeo: "imagens": [{"arquivo": "${logo.arquivo}", "posicao": "topo", "inicio": 0, "fim": <s>, "largura": 0.36}, {"arquivo": "${logo.arquivo}", "posicao": "centro", "inicio": <s>, "fim": <fim>, "largura": 0.6}] — pequena no começo e grande no final. Posições: topo | topo-esquerda | topo-direita | centro | baixo | rodape. Nenhum texto em cima da logo.` : ''}
- Música: componha: "musica": {"compor": {"estilo": "edm|trap|phonk|dark", "bpm": <90-140>, "estrutura": "ibddqd", "semente": <1-99>}, "volume": 1} (estrutura só para edm).
- Tempos dos textos e imagens são do vídeo FINAL (some as durações). Nada passa do fim.
- "titulo": curto, minúsculo, com hífens (ex.: "comercial-rodasaroda").
${r.usar ? `- Runway LIGADO (limite ${Number(r.maxCreditos) || 200} créditos): anime as fotos principais pondo no clipe "duracao": 5 e "runway": {"tipo": "animar", "prompt": "<em inglês>", "duracao": 5, "modelo": "${r.modelo || 'gen4.5'}"} (sem "zoom" nesses clipes). gen4.5 ≈ 12 créditos/s; gen4_turbo ≈ 5/s.
  Prompt em inglês: movimento de câmera (slow dolly-in, orbit, push-in), luz (studio lighting, moving reflections) e o que se move; termine com "keep the product exactly the same, no text, no logos". Some o custo e fique abaixo do limite (ex.: 3 cenas de 5 s em gen4.5 = 180 créditos).
  Trecho de vídeo (até 10 s): "runway": {"tipo": "melhorar"} deixa nítido um vídeo de celular/WhatsApp (~10 créditos/s); {"tipo": "editar", "prompt": "<em inglês>"} muda luz/clima/cenário mantendo o movimento (28 créditos/s, mínimo 56). Use só se valer a pena.` : '- Runway desligado: NÃO use o campo "runway"; dê movimento às fotos com zoom e foco.'}

## Resposta
Responda APENAS com JSON válido, sem markdown e sem texto fora dele:
${FORMATO.replace('"capa": { "arquivo": "<caminho da mídia>", "tempo": <segundo NO ARQUIVO ORIGINAL do quadro da capa>,', '"capa": { "arquivo": "<foto da capa>", "tempo": 0,').replace('"legenda": "legenda do post (gancho na 1ª linha, pergunta para comentar, pedido para salvar)"', '"legenda": "legenda do post: gancho, as informações que o cliente deu (endereço, horários, contato) e chamada para ação"')}`;
  // Confere se a IA abriu as fotos e as folhas de contato dos vídeos (o enquadramento e os trechos dependem disso).
  const abertas = new Set();
  let folhas = 0;
  const ideia = extrairJson(await chamarClaude(prompt, {
    qualidade: pedido.qualidade,
    aoLog: (l) => {
      for (const f of fotos) if (l.includes(f.arquivo)) abertas.add(f.arquivo);
      if (l.includes('folha de contato')) folhas++;
      aoLog?.(l);
    },
  }));
  const fotosNaoVistas = fotos.filter((f) => f.tipo !== 'video' && !abertas.has(f.arquivo)).length;
  const videosNaoVistos = Math.max(0, fotos.filter((f) => f.tipo === 'video').length - folhas);
  const falta = [fotosNaoVistas ? `${fotosNaoVistas} ${fotosNaoVistas > 1 ? 'fotos' : 'foto'}` : '', videosNaoVistos ? `${videosNaoVistos} ${videosNaoVistos > 1 ? 'vídeos' : 'vídeo'}` : ''].filter(Boolean).join(' e ');
  if (falta) aoLog?.(`atenção: a IA não abriu ${falta}; confira a prévia`);
  return ideia;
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
