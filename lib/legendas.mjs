// Gera o arquivo ASS com os textos animados do vídeo (renderizado pelo libass do FFmpeg).

const corAss = (hex, alfa = 0) => {
  const h = hex.replace('#', '');
  const a = alfa.toString(16).padStart(2, '0').toUpperCase();
  return `&H${a}${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`.toUpperCase();
};
const cor = (hex) => `&H${hex.replace('#', '').match(/../g).reverse().join('')}&`.toUpperCase();

const tempoAss = (s) => {
  const t = Math.max(0, s);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60);
  const seg = t - h * 3600 - m * 60;
  return `${h}:${String(m).padStart(2, '0')}:${seg.toFixed(2).padStart(5, '0')}`;
};

const limpar = (t) => String(t).replace(/[{}]/g, '').replace(/\r?\n/g, '\\N');

// *palavra* vira destaque na cor da marca.
const destacar = (t, marca) =>
  limpar(t).replace(/\*([^*]+)\*/g, `{\\c${cor(marca.cores.destaque)}}$1{\\c${cor(marca.cores.texto)}}`);

// Áreas seguras do Reels: topo ~220 px e base ~480 px ficam sob a interface do Instagram.
function posicaoY(posicao, altura) {
  const reel = altura >= 1900;
  const mapa = reel
    ? { topo: 330, alto: 560, centro: 900, baixo: 1250, rodape: 1380 }
    : { topo: 140, alto: 320, centro: 640, baixo: 980, rodape: 1150 };
  if (typeof posicao === 'number') return Math.round(posicao * altura);
  return mapa[posicao] ?? mapa.alto;
}

const ESTILOS = {
  titulo: { tam: 176, fonte: 'titulo', caixa: true, espaco: 1, contorno: 0, sombra: 5 },
  apoio: { tam: 100, fonte: 'apoio', caixa: false, espaco: 1, contorno: 3, sombra: 3 },
  // legenda: caixa escura translúcida — lê bem em parede branca e em fundo escuro.
  legenda: { tam: 84, fonte: 'apoio', caixa: false, espaco: 0, contorno: 0, sombra: 0, faixa: true },
  rotulo: { tam: 58, fonte: 'rotulo', caixa: true, espaco: 7, contorno: 0, sombra: 3 },
  cta: { tam: 76, fonte: 'apoio', caixa: true, espaco: 2, contorno: 0, sombra: 0 },
  capa: { tam: 230, fonte: 'titulo', caixa: true, espaco: 1, contorno: 0, sombra: 8 },
  // fala: legenda da fala (transcrição) no jeito Reels — caixa alta, contorno grosso, palavra ativa acende.
  fala: { tam: 104, fonte: 'apoio', caixa: true, espaco: 1, contorno: 7, sombra: 2 },
};

export function gerarAss(textos, marca, { largura = 1080, altura = 1920 } = {}) {
  const c = marca.cores;
  const estilos = Object.entries(ESTILOS).map(([nome, e]) => {
    const cta = nome === 'cta';
    const primaria = cta ? corAss(c.textoCta) : corAss(c.texto);
    // Com BorderStyle 3 o libass pinta a caixa com a cor de contorno.
    const contorno = cta ? corAss(c.caixaCta) : e.faixa ? corAss(c.sombra, 0x48) : corAss(c.sombra, 0x20);
    const fundo = cta ? corAss(c.caixaCta) : corAss(c.sombra, 0x70);
    const borderStyle = cta || e.faixa ? 3 : 1;
    const outline = cta ? 14 : e.faixa ? 12 : e.contorno;
    return `Style: ${nome},${marca.fontes[e.fonte]},${e.tam},${primaria},${primaria},${contorno},${fundo},0,0,0,0,100,100,${e.espaco},0,${borderStyle},${outline},${e.sombra},8,90,150,0,1`;
  });

  const eventos = [];
  for (const t of textos) {
    const estilo = ESTILOS[t.estilo] ? t.estilo : 'titulo';
    const e = ESTILOS[estilo];
    const caixaAlta = t.caixaAlta ?? e.caixa;
    const bruto = caixaAlta ? String(t.texto).toUpperCase() : String(t.texto);
    const ini = Number(t.inicio ?? 0), fim = Number(t.fim ?? ini + 2.5);
    const dur = Math.round((fim - ini) * 1000);
    const y = posicaoY(t.posicao ?? (estilo === 'legenda' || estilo === 'fala' ? 'baixo' : estilo === 'cta' ? 'baixo' : 'alto'), altura);
    const tamanho = t.tamanho ? `\\fs${t.tamanho}` : '';
    const base = `{\\an8\\pos(${Math.round(largura / 2 - 30)},${y})${tamanho}`;
    const anim = t.animacao ?? (estilo === 'legenda' ? 'fade' : estilo === 'capa' ? 'nenhuma' : 'pop');
    const saida = Math.min(220, dur / 3) | 0;

    if (anim === 'karaoke' && t.palavras?.length) {
      // Cada palavra acende na cor de destaque no tempo exato em que é falada (t.palavras: i/f em s, relativos ao texto).
      const branco = cor(marca.cores.texto), verde = cor(marca.cores.destaque);
      const corpo = t.palavras.map((w) => {
        const a = Math.max(0, Math.round(w.i * 1000)), b = Math.max(a + 40, Math.round(w.f * 1000));
        const p = limpar(caixaAlta ? String(w.p).toUpperCase() : w.p);
        return `{\\c${branco}\\t(${a},${a + 1},\\c${verde})\\t(${a},${a + 70},\\fscx110\\fscy110)\\t(${a + 70},${a + 150},\\fscx100\\fscy100)\\t(${b},${b + 1},\\c${branco})}${p}`;
      }).join(' ');
      eventos.push(`Dialogue: 0,${tempoAss(ini)},${tempoAss(fim)},${estilo},,0,0,0,,${base}\\fad(40,0)}${corpo}`);
      continue;
    }
    if (anim === 'palavra') {
      // Palavra por palavra: cada uma aparece no seu tempo, mantendo a linha estável.
      const palavras = destacar(bruto, marca).split(/ +/);
      const passo = Math.min(260, Math.max(90, (dur * 0.55) / Math.max(1, palavras.length)));
      const corpo = palavras
        .map((p, i) => `{\\alpha&HFF&\\t(${Math.round(i * passo)},${Math.round(i * passo + 90)},\\alpha&H00&)}${p}`)
        .join(' ');
      eventos.push(`Dialogue: 0,${tempoAss(ini)},${tempoAss(fim)},${estilo},,0,0,0,,${base}\\fad(0,${saida})}${corpo}`);
      continue;
    }
    const efeitos = {
      pop: `\\fad(60,${saida})\\fscx72\\fscy72\\t(0,140,\\fscx106\\fscy106)\\t(140,240,\\fscx100\\fscy100)`,
      fade: `\\fad(160,${saida})`,
      subir: `\\fad(120,${saida})\\move(${Math.round(largura / 2 - 30)},${y + 60},${Math.round(largura / 2 - 30)},${y},0,260)`,
      batida: `\\fad(0,${saida})\\fscx118\\fscy118\\t(0,120,\\fscx100\\fscy100)`,
      nenhuma: '',
    }[anim] ?? '';
    const tag = anim === 'subir' ? `{\\an8${tamanho}${efeitos}}` : `${base}${efeitos}}`;
    eventos.push(`Dialogue: 0,${tempoAss(ini)},${tempoAss(fim)},${estilo},,0,0,0,,${tag}${destacar(bruto, marca)}`);
  }

  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${largura}
PlayResY: ${altura}
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${estilos.join('\n')}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${eventos.join('\n')}
`;
}
