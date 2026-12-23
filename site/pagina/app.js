// Estúdio do Brendo — página. Funciona em dois lugares:
// • no PC (127.0.0.1:4545): fala direto com site/servidor.mjs, com vídeos e prévias;
// • na Vercel: manda pedidos para o PC pelo banco e mostra só texto (os vídeos não saem do PC).
const REMOTO = !['127.0.0.1', 'localhost'].includes(location.hostname);
document.documentElement.classList.toggle('remoto', REMOTO);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const destaque = (s) => esc(s).replace(/\*([^*]+)\*/g, '<em>$1</em>');
const icone = (n) => `<svg><use href="#i-${n}"/></svg>`;
const urlArq = (c) => `/arquivo?c=${encodeURIComponent(c)}`;
const urlMini = (c, t = 1) => `/miniatura?arquivo=${encodeURIComponent(c)}&t=${(+t || 0).toFixed(1)}`;
const seg = (s) => `${(+s || 0).toFixed((+s || 0) < 10 ? 1 : 0).replace('.', ',')} s`;
const relogio = (s) => { s = Math.max(0, +s || 0); const m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`; };

const estado = { midias: [], escolhidas: new Set(), filtro: 'todos', pasta: 'todas', config: { pastas: [], salvarEm: null }, ideias: [], legSel: null, transcricao: null };

// Miniatura de uma mídia: no PC vem direto do vídeo; online vem a imagem pequena que o PC mandou.
const urlMiniNuvem = (id) => `/api/painel?acao=miniatura&id=${encodeURIComponent(id)}`;
function imgMidia(m, t) {
  if (!m || m.tipo === 'audio') return null;
  if (REMOTO) return m.mini ? urlMiniNuvem(m.mini) : null;
  return urlMini(m.arquivo, t ?? Math.min(2, (m.duracao || 0) / 3));
}
const midiaDe = (arquivo) => estado.midias.find((m) => m.arquivo === arquivo);
// Qualquer arquivo de um plano (vídeo da lista, foto do comercial).
const blobsComercial = new Map(); // online: nome da foto → imagem que está no celular
function imgArquivo(arquivo, t) {
  if (!arquivo) return null;
  const m = midiaDe(arquivo);
  if (m) return imgMidia(m, t);
  if (!REMOTO) return urlMini(arquivo, t ?? 0);
  return blobsComercial.get(String(arquivo).split('/').pop()) ?? null;
}
// "WhatsApp Video 2026-11-22 at 20.30.58.mp4" → "22/11 às 20:30:58"
function nomeCurto(nome) {
  const w = /WhatsApp (?:Video|Image) (\d{4})-(\d\d)-(\d\d) at (\d\d)\.(\d\d)\.(\d\d)/i.exec(nome || '');
  return w ? `${w[3]}/${w[2]} às ${w[4]}:${w[5]}:${w[6]}` : nome;
}
// Imagem que não carregou (ex.: miniatura ainda não chegou do PC) some e deixa o ícone por baixo.
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG' && e.target.dataset.some !== undefined) e.target.hidden = true; }, true);

async function apiDireta(caminho, corpo) {
  const r = await fetch(caminho, corpo === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || `Falhou (${r.status})`);
  return j;
}

// ---------- modo online: as mesmas rotas, mas via pedidos que o PC executa ----------
let estadoNuvem = null, estadoNuvemEm = 0;
async function lerEstadoNuvem(forcar = false) {
  if (forcar || !estadoNuvem || Date.now() - estadoNuvemEm > 4000) {
    estadoNuvem = await apiDireta('/api/painel?acao=estado');
    estadoNuvemEm = Date.now();
  }
  return estadoNuvem;
}
const PEDIDOS = {
  '/api/ideias': 'ideias', '/api/ajustar': 'ajustar', '/api/gerar': 'gerar', '/api/legendar': 'legendar', '/api/transcrever': 'transcrever', '/api/transcricao': 'transcricao',
  '/api/navegar': 'navegar', '/api/config': 'config', '/api/salvar-entrega': 'salvar-entrega',
  '/api/comercial': 'comercial', '/api/baixar': 'baixar', '/api/previa': 'previa', '/api/comfyui/gerar': 'comfyui',
};
// Pedidos rápidos: a página espera a resposta do PC na hora (precisa do PC ligado).
const RAPIDOS = ['navegar', 'config', 'salvar-entrega', 'baixar', 'previa'];
function tarefaDoPedido(p, e) {
  const espera = e.online ? 'enviado ao PC, aguardando a vez' : 'esperando o estúdio do PC ser aberto (o pedido fica guardado)';
  return {
    estado: p.estado === 'pendente' ? 'rodando' : p.estado, etapa: p.estado === 'pendente' ? espera : p.etapa || 'no PC',
    log: p.log || [], segundos: Math.round((Date.now() - new Date(p.criado).getTime()) / 1000), resultado: p.resultado, erro: p.erro,
  };
}
async function esperarPedido(id, intervalo = 2500) {
  for (;;) {
    const p = await apiDireta(`/api/painel?acao=pedido&id=${id}`);
    if (p.estado === 'pronto') return p.resultado;
    if (p.estado === 'erro') throw new Error(p.erro || 'O PC não conseguiu fazer o pedido.');
    await new Promise((r) => setTimeout(r, intervalo));
  }
}
async function apiNuvem(caminho, corpo) {
  const [rota, qs] = caminho.split('?');
  const q = new URLSearchParams(qs || '');
  if (corpo !== undefined) {
    const tipo = PEDIDOS[rota];
    if (!tipo) throw new Error('Isso só funciona no estúdio do PC.');
    if (RAPIDOS.includes(tipo) && !(await lerEstadoNuvem(true)).online) throw new Error('O PC está desligado. Abra o "Abrir estúdio.cmd" no PC e tente de novo.');
    const { id } = await apiDireta('/api/painel', { tipo, dados: corpo });
    if (RAPIDOS.includes(tipo)) { const r = await esperarPedido(id, 1000); estadoNuvemEm = 0; return r; }
    return tipo === 'transcricao' ? esperarPedido(id) : { id };
  }
  if (rota === '/api/tarefa') return tarefaDoPedido(await apiDireta(`/api/painel?acao=pedido&id=${q.get('id')}`), await lerEstadoNuvem());
  if (rota === '/api/ideias-salva') return apiDireta(`/api/painel?acao=ideia&id=${encodeURIComponent(q.get('id'))}`);
  const e = await lerEstadoNuvem(rota === '/api/estado');
  const pc = e.pc || {};
  if (rota === '/api/estado') return { ia: pc.ia, transcricao: pc.transcricao, capcut: pc.capcut, online: e.online, vistoHa: e.vistoHa };
  if (rota === '/api/midias') return pc.midias || [];
  if (rota === '/api/config') return pc.config || { pastas: [], salvarEm: null };
  if (rota === '/api/entregas') return pc.entregas || [];
  if (rota === '/api/transcricao') return pc.transcricoes?.[q.get('arquivo')] ?? null;
  if (rota === '/api/ideias-salvas') return e.ideias || [];
  if (rota === '/api/comfyui') return pc.comfyui || { online: false, erro: 'O estúdio do PC ainda não informou o estado do ComfyUI.' };
  throw new Error('Isso só funciona no estúdio do PC.');
}
const api = REMOTO ? apiNuvem : apiDireta;
const srtDe = (trechos) => trechos.map((t, i) => {
  const ts = (s) => { const ms = Math.round(s * 1000); const p = (n, k = 2) => String(n).padStart(k, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
  return `${i + 1}\n${ts(t.inicio)} --> ${ts(t.fim)}\n${t.texto}\n`;
}).join('\n');

let toastTimer;
function aviso(msg, erro = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('erro', erro);
  t.classList.add('ver');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('ver'), erro ? 6000 : 2600);
}
async function copiar(txt) {
  try { await navigator.clipboard.writeText(txt); aviso('Copiado'); } catch { aviso('Não consegui copiar', true); }
}

// Acompanha uma tarefa do servidor e mostra a etapa e o que a IA está fazendo.
function acompanhar(id, caixa) {
  caixa.hidden = false;
  caixa.classList.remove('erro');
  caixa.innerHTML = `<div class="prog-topo"><span class="giro"></span><span class="etapa">Começando…</span><span class="tempo">0 s</span></div><div class="barra-ind"></div><ul class="prog-log"></ul>`;
  return new Promise((ok, falha) => {
    const passo = async () => {
      let t;
      try { t = await api(`/api/tarefa?id=${id}`); } catch (e) { return setTimeout(passo, 2000); }
      $('.etapa', caixa).textContent = t.etapa.charAt(0).toUpperCase() + t.etapa.slice(1);
      $('.tempo', caixa).textContent = `${t.segundos} s`;
      const log = $('.prog-log', caixa);
      log.innerHTML = t.log.slice(-6).map((l) => `<li>${esc(l)}</li>`).join('');
      if (t.estado === 'pronto') { caixa.hidden = true; return ok(t.resultado); }
      if (t.estado === 'erro') {
        caixa.classList.add('erro');
        caixa.innerHTML = `<div class="prog-topo">${icone('alert')}<span>${esc(t.erro)}</span></div>`;
        return falha(new Error(t.erro));
      }
      setTimeout(passo, REMOTO ? 2500 : 1200);
    };
    passo();
  });
}

// ---------- abas e controles ----------
$$('.aba').forEach((b) => b.addEventListener('click', () => {
  $$('.aba').forEach((x) => { x.classList.toggle('ativa', x === b); x.setAttribute('aria-selected', x === b); });
  $$('.painel').forEach((p) => { p.hidden = p.id !== `aba-${b.dataset.aba}`; });
  if (b.dataset.aba === 'entregas') carregarEntregas();
  if (b.dataset.aba === 'legendas') desenharListaLeg();
}));
$$('.seg').forEach((g) => g.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  $$('button', g).forEach((x) => { x.classList.toggle('ativo', x === b); x.setAttribute('aria-checked', x === b); });
  g.dispatchEvent(new Event('change'));
}));
const valorSeg = (sel) => $(`${sel} .ativo`)?.dataset.v ?? '';
$$('.sugestoes').forEach((g) => g.addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  const alvo = $(`#${g.dataset.alvo}`);
  alvo.value = alvo.value.trim() ? `${alvo.value.trim().replace(/\.$/, '')}. ${b.textContent}.` : `${b.textContent}.`;
  alvo.focus();
}));
$('#duracao').addEventListener('input', (e) => { $('#duracao-v').textContent = `${e.target.value} s`; });
$('#abrir-capcut').addEventListener('click', abrirCapCut);
async function abrirCapCut() {
  try { await api('/api/abrir-capcut', {}); aviso('Abrindo o CapCut…'); } catch (e) { aviso(e.message, true); }
}
async function abrirPasta(corpo) {
  try { await api('/api/abrir-pasta', corpo); } catch (e) { aviso(e.message, true); }
}

// ---------- status ----------
async function carregarEstado() {
  try {
    const s = await api('/api/estado');
    const item = (ok, nome, falta) => `<span class="${ok ? 'ok' : 'falta'}" title="${ok ? `${nome} pronto` : falta}"><i></i>${nome}</span>`;
    const pc = REMOTO ? item(s.online, s.online ? 'PC ligado' : 'PC desligado', s.vistoHa === null ? 'o estúdio do PC nunca se conectou' : `visto há ${Math.round(s.vistoHa / 60)} min`) : '';
    $('#status').innerHTML = pc + item(s.ia, 'IA', 'Claude Code não encontrado') + item(s.transcricao, 'Transcrição', 'faltando o Python do VectCutAPI') + item(s.capcut, 'CapCut', 'CapCut não instalado');
    if (REMOTO) {
      $('#aviso-pc').hidden = false;
      $('#aviso-pc').innerHTML = s.online
        ? `${icone('check')}<p><b>PC ligado.</b> O que você pedir aqui é feito no estúdio do PC e o projeto aparece no CapCut de lá. Cada vídeo montado tem uma prévia pequena para conferir antes de baixar. Vídeo novo para editar entra pelo estúdio no computador (foto de comercial pode ir daqui).</p>`
        : `${icone('alert')}<p><b>PC desligado ou estúdio fechado.</b> Você pode pedir mesmo assim: o pedido fica guardado e roda quando abrirem o "Abrir estúdio.cmd" no PC.</p>`;
      $('#aviso-pc').classList.toggle('desligado', !s.online);
    }
  } catch { $('#status').innerHTML = '<span class="falta"><i></i>Estúdio desligado</span>'; }
}

// ---------- mídias ----------
async function carregarMidias(selecionar = []) {
  [estado.midias, estado.config] = await Promise.all([api('/api/midias'), api('/api/config').catch(() => estado.config)]);
  if (estado.pasta !== 'todas' && estado.pasta !== 'editaveis' && !estado.config.pastas.some((p) => p.caminho === estado.pasta)) estado.pasta = 'todas';
  desenharPastas();
  desenharSalvarEm();
  selecionar.forEach((a) => estado.escolhidas.add(a));
  for (const a of [...estado.escolhidas]) if (!estado.midias.some((m) => m.arquivo === a)) estado.escolhidas.delete(a);
  desenharMidias();
  const sel = $('#musica-arquivo');
  const atual = sel.value;
  sel.innerHTML = '<option value="">Sem arquivo: a IA compõe uma trilha original</option>' +
    estado.midias.filter((m) => m.tipo === 'audio').map((m) => `<option value="${esc(m.arquivo)}">${esc(m.nome)} · ${seg(m.duracao)}</option>`).join('');
  sel.value = atual;
  if (!$('#aba-legendas').hidden) desenharListaLeg();
}

function desenharMidias() {
  const lista = estado.midias.filter((m) => m.pasta !== 'musicas' && (m.tipo === 'video' || m.tipo === 'foto'))
    .filter((m) => estado.pasta === 'todas' || m.pasta === estado.pasta)
    .filter((m) => estado.filtro === 'todos' || (estado.filtro === 'novos' && !m.usado) || (estado.filtro === 'fala' && m.fala));
  const caixa = $('#midias');
  if (!lista.length) {
    caixa.innerHTML = `<div class="vazio" style="grid-column:1/-1">${icone('folder')}<p>${estado.filtro !== 'todos' ? 'Nada neste filtro.' : estado.pasta !== 'todas' && estado.pasta !== 'editaveis' ? 'Nenhum vídeo solto nesta pasta.' : REMOTO && !estado.midias.length ? 'Nenhum vídeo no PC ainda (ou o estúdio do PC nunca foi aberto).' : 'Nenhum vídeo ainda. Clique em <b>Buscar pasta no PC</b> para escolher onde estão os seus vídeos.'}</p></div>`;
  } else {
    caixa.innerHTML = lista.map((m) => {
      const n = [...estado.escolhidas].indexOf(m.arquivo) + 1;
      const img = imgMidia(m);
      return `<div class="midia ${n ? 'escolhida' : ''}" data-arquivo="${esc(m.arquivo)}" role="checkbox" aria-checked="${!!n}" tabindex="0" title="${esc(m.nome)}${m.pasta !== 'editaveis' ? `\n${esc(m.pasta)}` : ''}">
        <span class="sem-imagem">${icone(m.tipo === 'foto' ? 'folder' : 'film')}</span>${img ? `<img src="${img}" alt="" loading="lazy" data-some>` : ''}
        <span class="marcar">${n || ''}</span>
        <span class="selos">${m.usado ? '<span class="selo">já usado</span>' : ''}${m.fala ? '<span class="selo selo-lima">fala</span>' : ''}${m.tipo === 'foto' ? '<span class="selo">foto</span>' : ''}</span>
        <span class="info"><span class="dur">${m.tipo === 'foto' ? 'Foto' : seg(m.duracao)}</span><span class="nome">${esc(nomeCurto(m.nome))}</span></span>
        ${m.tipo === 'video' && !REMOTO ? `<button class="ver" aria-label="Assistir ${esc(m.nome)}">${icone('play')}</button>` : ''}
      </div>`;
    }).join('');
  }
  const n = estado.escolhidas.size;
  const total = [...estado.escolhidas].reduce((s, a) => s + (estado.midias.find((m) => m.arquivo === a)?.duracao || 0), 0);
  $('#selecao').innerHTML = n ? `<b>${n}</b> ${n > 1 ? 'arquivos escolhidos' : 'arquivo escolhido'} · ${seg(total)} de material. A ordem dos números é só referência — a IA decide a montagem.` : 'Nenhum vídeo escolhido. Clique nos vídeos para escolher.';
}

$('#midias').addEventListener('click', (e) => {
  const card = e.target.closest('.midia');
  if (!card) return;
  const a = card.dataset.arquivo;
  if (e.target.closest('.ver')) return abrirVideo(urlArq(a), estado.midias.find((m) => m.arquivo === a)?.nome);
  estado.escolhidas.has(a) ? estado.escolhidas.delete(a) : estado.escolhidas.add(a);
  desenharMidias();
});
$('#midias').addEventListener('keydown', (e) => {
  if ((e.key === ' ' || e.key === 'Enter') && e.target.classList.contains('midia')) { e.preventDefault(); e.target.click(); }
});
$$('.filtros .chip').forEach((b) => b.addEventListener('click', () => {
  $$('.filtros .chip').forEach((x) => x.classList.toggle('ativo', x === b));
  estado.filtro = b.dataset.filtro;
  desenharMidias();
}));

// ---------- pastas do PC: de onde vêm os vídeos e onde salvar ----------
function desenharPastas() {
  const conta = (p) => estado.midias.filter((m) => m.pasta === p && m.tipo !== 'audio').length;
  const chip = (valor, rotulo, titulo) => `<button class="chip ${estado.pasta === valor ? 'ativo' : ''}" data-pasta="${esc(valor)}" title="${esc(titulo)}">${rotulo}</button>`;
  const externas = estado.config.pastas || [];
  $('#pastas').innerHTML = `<span class="rotulo-pastas">${icone('folder')}Pastas</span>` +
    (externas.length ? chip('todas', 'Todas', 'Vídeos de todas as pastas') : '') +
    chip('editaveis', `Estúdio <i>${conta('editaveis')}</i>`, 'Pasta editaveis do estúdio') +
    externas.map((p, i) => `<span class="chip-pasta ${estado.pasta === p.caminho ? 'ativo' : ''}">${chip(p.caminho, `${esc(p.nome)} <i>${conta(p.caminho)}</i>`, p.caminho)}<button class="tirar" data-tirar="${i}" aria-label="Tirar a pasta ${esc(p.nome)} da lista" title="Tirar da lista (não apaga nada)">${icone('x')}</button></span>`).join('') +
    `<button class="btn btn-claro btn-p" id="buscar-pasta">${icone('busca')}Buscar pasta no PC</button>`;
}
$('#pastas').addEventListener('click', async (e) => {
  if (e.target.closest('#buscar-pasta')) return abrirNavegador('videos');
  const tirar = e.target.closest('[data-tirar]');
  if (tirar) {
    const p = estado.config.pastas[tirar.dataset.tirar];
    tirar.disabled = true;
    try {
      estado.config = await api('/api/config', { remover: p.caminho });
      if (estado.pasta === p.caminho) estado.pasta = 'todas';
      await carregarMidias();
      aviso(`Pasta "${p.nome}" tirada da lista`);
    } catch (err) { aviso(err.message, true); tirar.disabled = false; }
    return;
  }
  const b = e.target.closest('[data-pasta]');
  if (!b) return;
  estado.pasta = b.dataset.pasta;
  desenharPastas();
  desenharMidias();
});

function desenharSalvarEm() {
  const s = estado.config.salvarEm;
  $('#salvar-em').innerHTML = `${icone('download')}
    <div><span class="rotulo">Salvar o vídeo pronto em</span><b title="${esc(s || '')}">${s ? esc(s) : 'Pasta do estúdio (publicacoes)'}</b>
    <small>${s ? 'Uma cópia do vídeo e da capa vai para esta pasta.' : 'Escolha uma pasta sua para receber uma cópia de cada vídeo pronto.'} O projeto para editar fica no CapCut.</small></div>
    <span class="salvar-acoes"><button class="btn btn-fantasma btn-p" id="trocar-salvar">${icone('folder')}${s ? 'Trocar' : 'Escolher pasta'}</button>${s ? `<button class="btn-link" id="limpar-salvar">Só no estúdio</button>` : ''}</span>`;
}
$('#salvar-em').addEventListener('click', async (e) => {
  if (e.target.closest('#trocar-salvar')) return abrirNavegador('salvar');
  if (e.target.closest('#limpar-salvar')) {
    try { estado.config = await api('/api/config', { salvarEm: null }); desenharSalvarEm(); aviso('Os vídeos prontos ficam só na pasta do estúdio'); } catch (err) { aviso(err.message, true); }
  }
});

// Navegador de pastas do PC (funciona no PC e online; online cada clique vai até o PC e volta).
function abrirNavegador(modo) {
  abrirModal(`<div class="nav-pastas">
    <h3>${modo === 'videos' ? 'Onde estão os seus vídeos?' : 'Onde salvar os vídeos prontos?'}</h3>
    <p class="dica">${modo === 'videos' ? 'Abra a pasta e clique em <b>Usar esta pasta</b>. Os vídeos continuam onde estão: nada é copiado nem apagado.' : 'Abra a pasta e clique em <b>Salvar aqui</b>.'}</p>
    <div id="nav-corpo"></div></div>`);
  irPara('', modo);
}
async function irPara(caminho, modo) {
  const corpo = $('#nav-corpo');
  if (!corpo) return;
  corpo.innerHTML = `<p class="nav-espera"><span class="giro"></span>${REMOTO ? 'Abrindo a pasta no PC…' : 'Abrindo…'}</p>`;
  let r;
  try { r = await api('/api/navegar', { caminho }); } catch (e) {
    corpo.innerHTML = `<p class="avisos">${icone('alert')} ${esc(e.message)}</p><button class="btn btn-fantasma btn-p" id="nav-inicio">${icone('voltar')}Voltar ao começo</button>`;
    $('#nav-inicio').onclick = () => irPara('', modo);
    return;
  }
  if (!$('#nav-corpo')) return;
  const ja = modo === 'videos' && r.caminho && estado.config.pastas.some((p) => p.caminho.toLowerCase() === r.caminho.toLowerCase());
  corpo.innerHTML = `
    <div class="nav-topo">${r.pai !== null ? `<button class="btn btn-fantasma btn-p" data-pai>${icone('voltar')}Voltar</button>` : ''}<span class="nav-caminho" title="${esc(r.caminho)}">${esc(r.caminho || 'Este computador')}</span></div>
    <ul class="nav-lista">${r.pastas.length ? r.pastas.map((p, i) => `<li><button data-i="${i}">${icone(p.disco ? 'disco' : 'folder')}<span>${esc(p.nome)}</span></button></li>`).join('') : '<li class="nav-vazia">Nenhuma pasta aqui dentro.</li>'}</ul>
    ${r.caminho ? `<div class="nav-rodape">
      <p>${modo === 'videos' ? (r.videos ? `<b>${r.videos} ${r.videos > 1 ? 'vídeos/fotos' : 'vídeo/foto'}</b> nesta pasta: ${esc(r.exemplos.map(nomeCurto).join(', '))}${r.videos > r.exemplos.length ? '…' : ''}` : 'Nenhum vídeo solto nesta pasta. Abra uma das pastas acima.') : 'Cada vídeo pronto vai ser copiado para esta pasta.'}</p>
      <button class="btn btn-primario btn-p" data-usar ${modo === 'videos' && (!r.videos || ja) ? 'disabled' : ''}>${icone('check')}${ja ? 'Já está na lista' : modo === 'videos' ? 'Usar esta pasta' : 'Salvar aqui'}</button>
    </div>` : ''}`;
  corpo.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.hasAttribute('data-pai')) return irPara(r.pai, modo);
    if (b.dataset.i !== undefined) return irPara(r.pastas[b.dataset.i].caminho, modo);
    if (b.hasAttribute('data-usar')) {
      b.disabled = true;
      b.innerHTML = `<span class="giro"></span>Salvando…`;
      try {
        estado.config = await api('/api/config', modo === 'videos' ? { adicionar: r.caminho } : { salvarEm: r.caminho });
        $('#modal').close();
        if (modo === 'videos') {
          estado.pasta = estado.config.pastas.find((p) => p.caminho.toLowerCase() === r.caminho.toLowerCase())?.caminho ?? 'todas';
          aviso('Pasta adicionada. Carregando os vídeos…');
          await carregarMidias();
        } else { desenharSalvarEm(); aviso('Pronto: os vídeos prontos vão para essa pasta'); }
      } catch (err) { aviso(err.message, true); b.disabled = false; b.innerHTML = `${icone('check')}Tentar de novo`; }
    }
  };
}

// ---------- envio de arquivos (do computador para editaveis/ ou musicas/) ----------
function enviarArquivo(arquivo, pasta, caixa = $('#envios')) {
  const linha = document.createElement('div');
  linha.className = 'envio';
  linha.innerHTML = `<span>${esc(arquivo.name)}</span><span class="pct">0%</span><div class="barra"><i></i></div>`;
  caixa.append(linha);
  return new Promise((ok, falha) => {
    const x = new XMLHttpRequest();
    x.open('POST', `/api/enviar?pasta=${pasta}&nome=${encodeURIComponent(arquivo.name)}`);
    x.upload.onprogress = (e) => {
      const p = Math.round((100 * e.loaded) / e.total);
      $('.pct', linha).textContent = `${p}%`;
      $('i', linha).style.width = `${p}%`;
    };
    x.onload = () => {
      linha.remove();
      const j = JSON.parse(x.responseText || '{}');
      x.status === 200 ? ok(j) : falha(new Error(j.erro || 'Falhou o envio'));
    };
    x.onerror = () => { linha.remove(); falha(new Error('Falhou o envio')); };
    x.send(arquivo);
  });
}
async function enviarVarios(arquivos, pasta, caixa) {
  const feitos = [];
  for (const f of arquivos) {
    try { feitos.push(await enviarArquivo(f, pasta, caixa)); } catch (e) { aviso(`${f.name}: ${e.message}`, true); }
  }
  if (feitos.length) aviso(`${feitos.length} ${feitos.length > 1 ? 'arquivos enviados' : 'arquivo enviado'}`);
  return feitos;
}
$('#enviar-videos').addEventListener('change', async (e) => {
  const feitos = await enviarVarios([...e.target.files], 'editaveis');
  e.target.value = '';
  await carregarMidias(feitos.filter((f) => f.tipo !== 'audio').map((f) => f.arquivo));
});
$('#enviar-musica').addEventListener('change', async (e) => {
  const [feito] = await enviarVarios([...e.target.files], 'musicas');
  e.target.value = '';
  await carregarMidias();
  if (feito) $('#musica-arquivo').value = feito.arquivo;
});
const zona = $('#soltar-videos');
['dragenter', 'dragover'].forEach((ev) => zona.addEventListener(ev, (e) => { e.preventDefault(); zona.classList.add('arrastando'); }));
['dragleave', 'drop'].forEach((ev) => zona.addEventListener(ev, (e) => { e.preventDefault(); if (ev === 'drop' || !zona.contains(e.relatedTarget)) zona.classList.remove('arrastando'); }));
zona.addEventListener('drop', async (e) => {
  const arqs = [...e.dataTransfer.files];
  const feitos = await enviarVarios(arqs, 'editaveis');
  await carregarMidias(feitos.filter((f) => f.tipo !== 'audio').map((f) => f.arquivo));
});

// ---------- ideias ----------
$('#gerar-ideias').addEventListener('click', async () => {
  if (!estado.escolhidas.size) return aviso('Escolha pelo menos um vídeo', true);
  const botao = $('#gerar-ideias');
  botao.disabled = true;
  const pedido = {
    arquivos: [...estado.escolhidas],
    descricao: $('#descricao').value,
    musica: { descricao: $('#musica-desc').value, arquivo: $('#musica-arquivo').value || null },
    detalhes: {
      duracao: +$('#duracao').value, formato: valorSeg('.seg-formato'), clima: valorSeg('.seg-clima'),
      legendasFala: $('#legendas-fala').checked, textosNaTela: $('#textos-tela').checked,
    },
    qualidade: valorSeg('.seg-ia'),
    extra: $('#extra').value,
  };
  try {
    const { id } = await api('/api/ideias', pedido);
    const r = await acompanhar(id, $('#prog-ideias'));
    mostrarIdeias(r);
    carregarIdeiasAntigas();
    carregarMidias();
  } catch (e) { aviso(e.message, true); } finally { botao.disabled = false; }
});

function mostrarIdeias(r) {
  estado.ideias = r.ideias || [];
  $('#bloco-ideias').hidden = false;
  const op = $('#opiniao-geral');
  op.hidden = !r.sobreOsVideos;
  op.innerHTML = `${icone('sparkles')}<p><b>Sobre seus vídeos:</b> ${esc(r.sobreOsVideos)}</p>`;
  $('#ideias').innerHTML = '';
  estado.ideias.forEach((ideia, i) => $('#ideias').append(cartaoIdeia(ideia, i)));
  $('#bloco-ideias').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function capaDe(ideia) {
  const c = ideia.capa?.arquivo ? ideia.capa : null;
  if (c && imgArquivo(c.arquivo, c.tempo)) return imgArquivo(c.arquivo, c.tempo);
  const cl = ideia.plano.clipes[0];
  return imgArquivo(cl.arquivo, ((cl.inicio ?? 0) + (cl.fim ?? 0)) / 2);
}

function linhaDoTempo(plano) {
  const durs = plano.clipes.map((c) => (c.fim !== undefined ? (c.fim - (c.inicio ?? 0)) / (c.velocidade || 1) : c.duracao || 2.5));
  const total = durs.reduce((s, d) => s + d, 0) || 1;
  const blocos = plano.clipes.map((c, i) => {
    const meio = c.fim !== undefined ? ((c.inicio ?? 0) + c.fim) / 2 : 0;
    const extras = [c.velocidade && c.velocidade !== 1 ? `${c.velocidade}x` : '', c.entrada || ''].filter(Boolean).join(' · ');
    return `<div style="flex:${durs[i].toFixed(3)};${imgArquivo(c.arquivo, meio) ? `background-image:url('${imgArquivo(c.arquivo, meio)}')` : ''}" title="${esc(`${i + 1}. ${seg(durs[i])}${extras ? ` · ${extras}` : ''}`)}"><span>${i + 1}</span></div>`;
  }).join('');
  return { html: `<div class="linha-tempo">${blocos}</div><div class="regua"><span>0 s</span><span>${plano.clipes.length} cortes</span><span>${seg(total)}</span></div>`, total };
}

function cartaoIdeia(ideia, i, lista = estado.ideias) {
  const el = document.createElement('article');
  el.className = 'ideia';
  const op = ideia.opiniao || {};
  const nota = Math.max(0, Math.min(10, +op.nota || 0));
  const lt = linhaDoTempo(ideia.plano);
  const comp = ideia.plano.musica?.compor;
  const arqMus = ideia.plano.musica?.arquivo;
  const seloMus = comp ? `Trilha original · ${esc(comp.estilo || 'edm')} ${esc(comp.bpm || '')} BPM` : arqMus ? `Sua música · ${esc(arqMus.split('/').pop())}` : 'Sem música no vídeo';
  const legenda = [ideia.legenda || ideia.plano.legenda || '', (ideia.hashtags || ideia.plano.hashtags || []).map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')].filter(Boolean).join('\n\n');
  el.innerHTML = `
    <div class="ideia-cabeca">
      <div class="celular">${capaDe(ideia) ? `<img src="${capaDe(ideia)}" alt="Capa sugerida" data-some>` : ''}<div class="capa-texto">${destaque(ideia.capa?.texto || ideia.plano.capa?.texto || '')}</div><span class="dur">${seg(lt.total)}</span></div>
      <div>
        <h3>${esc(ideia.nome || ideia.plano.titulo)}</h3>
        <p class="conceito">${esc(ideia.conceito)}</p>
        ${ideia.gancho ? `<p class="gancho"><b>Gancho:</b> ${esc(ideia.gancho)}</p>` : ''}
      </div>
    </div>
    <div>
      <p class="subtitulo">Minha opinião</p>
      <div class="nota"><span class="nota-num">${nota.toFixed(1).replace('.0', '').replace('.', ',')}<small>/10</small></span><span class="nota-barra"><i style="width:${nota * 10}%"></i></span></div>
      ${ideia.porQueFunciona ? `<p class="dica" style="margin-top:8px">${esc(ideia.porQueFunciona)}</p>` : ''}
      <div class="prosecontra">
        <ul class="pros">${(op.pontosFortes || []).map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
        <ul class="contras">${(op.riscos || []).map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
      </div>
    </div>
    <div><p class="subtitulo">Como vai ficar</p>${lt.html}</div>
    ${ideia.roteiro?.length ? `<div><p class="subtitulo">Roteiro</p><ol class="roteiro">${ideia.roteiro.map((r) => `<li><span class="t">${seg(r.de).replace(' s', '')}–${seg(r.ate)}</span><span>${esc(r.cena)}${r.texto ? `<br><span class="txt">${esc(String(r.texto).replace(/\*/g, ''))}</span>` : ''}</span></li>`).join('')}</ol></div>` : ''}
    <div class="musica-box">
      <div class="selo-musica">${icone('music')}${seloMus}</div>
      <p>${esc(ideia.musica?.descricao || '')}</p>
      ${ideia.musica?.sugestoesApp?.length ? `<span class="subtitulo">Ou no app do Instagram</span><ul>${ideia.musica.sugestoesApp.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
    </div>
    <div><p class="subtitulo">Legenda do post</p><div class="legenda-post">${esc(ideia.legenda || ideia.plano.legenda || '')}${(ideia.hashtags || ideia.plano.hashtags)?.length ? `<span class="tags">${esc((ideia.hashtags || ideia.plano.hashtags).map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' '))}</span>` : ''}<button class="btn btn-fantasma btn-p copiar" data-acao="copiar">${icone('copy')}</button></div></div>
    ${ideia.avisos?.length ? `<p class="avisos">${icone('alert')} ${esc(ideia.avisos.join(' · '))}</p>` : ''}
    <div class="ideia-acoes">
      <button class="btn btn-primario" data-acao="montar">${icone('scissors')}Montar no CapCut</button>
      <button class="btn btn-fantasma" data-acao="mudar">${icone('edit')}Pedir mudança</button>
    </div>
    <div class="mudanca" hidden><input type="text" placeholder="Ex.: mais rápido no começo, trocar a música por phonk, tirar a câmera lenta"><button class="btn btn-claro btn-p" data-acao="enviar-mudanca">${icone('send')}Refazer</button></div>
    <div class="progresso" hidden></div>
    <div class="area-resultado"></div>`;
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-acao]');
    if (!b) return;
    const acao = b.dataset.acao;
    if (acao === 'copiar') return copiar(legenda);
    if (acao === 'mudar') { const m = $('.mudanca', el); m.hidden = !m.hidden; if (!m.hidden) $('input', m).focus(); return; }
    if (acao === 'montar') return montar(el, ideia, b);
    if (acao === 'enviar-mudanca') return pedirMudanca(el, i, b, lista);
  });
  $('.mudanca input', el).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('[data-acao=enviar-mudanca]', el).click(); });
  return el;
}

async function montar(el, ideia, botao) {
  botao.disabled = true;
  try {
    const { id } = await api('/api/gerar', { ideia });
    const r = await acompanhar(id, $('.progresso', el));
    $('.area-resultado', el).innerHTML = '';
    $('.area-resultado', el).append(cartaoResultado(r));
  } catch (e) { aviso(e.message, true); } finally { botao.disabled = false; }
}

async function pedirMudanca(el, i, botao, lista = estado.ideias) {
  const pedido = $('.mudanca input', el).value.trim();
  if (!pedido) return aviso('Escreva o que quer mudar', true);
  botao.disabled = true;
  try {
    const atual = lista[i];
    const { id } = await api('/api/ajustar', { ideia: atual, pedido, qualidade: valorSeg('.seg-ia') });
    const nova = await acompanhar(id, $('.progresso', el));
    if (atual._comercial) nova._comercial = true;
    lista[i] = nova;
    const novo = cartaoIdeia(nova, i, lista);
    el.replaceWith(novo);
    aviso('Ideia refeita');
  } catch (e) { aviso(e.message, true); } finally { botao.disabled = false; }
}

function cartaoResultado(r) {
  const d = document.createElement('div');
  d.className = 'resultado';
  const avisos = r.conferencia?.avisos || [];
  const ent = entregaDoResultado(r);
  d.innerHTML = `
    ${REMOTO ? (r.previaOnline ? `<div class="celular">${videoPrevia(r.previaOnline)}</div>` : '') : `<div class="celular"><video src="${urlArq(r.video)}&v=${Date.now()}" controls playsinline preload="metadata" poster="${r.capa ? urlArq(r.capa) : ''}"></video></div>`}
    <div>
      <p class="ok">${icone('check')}Pronto no CapCut</p>
      <p>Abra o CapCut: o projeto <b>${esc(r.capcut?.nome)}</b> está na lista de projetos, já montado (${[`${r.cortes || 1} ${(r.cortes || 1) > 1 ? 'cortes' : 'corte'}`, r.textos ? `${r.textos} textos` : '', r.imagens ? 'logo' : '', r.capcut?.legendas ? `${r.capcut.legendas} legendas` : '', r.musica ? 'música' : ''].filter(Boolean).join(', ')}). ${REMOTO ? (r.previaOnline ? 'Ao lado está uma prévia pequena: veja antes de baixar' : 'A prévia ficou na pasta do PC') : 'Ao lado está a prévia em qualidade de rascunho'}, com ${seg(r.duracao)}${r.bpm ? ` e ${Math.round(r.bpm)} BPM` : ''}.</p>
      ${r.salvoEm ? `<p class="salvo">${icone('download')}<span>Cópia salva em <b>${esc(r.salvoEm)}</b></span></p>` : ''}
      ${ent ? `<div class="acoes-linha" style="margin-bottom:8px">${botaoBaixar(ent, r.video)}</div>` : ''}
      ${r.capcut?.aviso ? `<p class="avisos">${esc(r.capcut.aviso)}</p>` : ''}
      ${avisos.length ? `<p class="avisos">${icone('alert')} ${esc(avisos.join(' · '))}</p>` : ''}
      <div class="acoes-linha so-local">
        <button class="btn btn-primario btn-p" data-r="capcut">${icone('scissors')}Abrir CapCut</button>
        <button class="btn btn-fantasma btn-p" data-r="pasta">${icone('folder')}Pasta do projeto</button>
        <button class="btn btn-fantasma btn-p" data-r="previa">${icone('film')}Arquivos da prévia</button>
        ${r.salvoEm ? `<button class="btn btn-fantasma btn-p" data-r="salvo">${icone('download')}Abrir onde salvou</button>` : ''}
      </div>
    </div>`;
  d.addEventListener('click', (e) => {
    const b = e.target.closest('[data-r]');
    if (!b) return;
    if (b.dataset.r === 'capcut') abrirCapCut();
    if (b.dataset.r === 'pasta') abrirPasta({ capcut: r.capcut?.nome });
    if (b.dataset.r === 'previa') abrirPasta({ caminho: r.video });
    if (b.dataset.r === 'salvo') abrirPasta({ caminho: r.salvoEm });
  });
  ligarPrevias(d);
  return d;
}

// ---------- prévia pequena (online) e baixar o vídeo ----------
// "publicacoes/.rascunhos/treino" → { nome: "treino", rascunho: true }
function entregaDoResultado(r) {
  const caminho = r.entrega || (r.video ? r.video.split('/').slice(0, -1).join('/') : '');
  if (!caminho) return null;
  return { nome: caminho.split('/').pop(), rascunho: caminho.includes('/.rascunhos/') || caminho.startsWith('.rascunhos/') };
}
const videoPrevia = (caminho, extra = '') => `<video data-previa="${esc(caminho)}" controls playsinline preload="metadata" ${extra}></video>`;
// O vídeo da prévia fica no armazenamento online privado: pede um link temporário e liga no player.
function ligarPrevias(raiz) {
  $$('video[data-previa]', raiz).forEach(async (v) => {
    try {
      const { url } = await apiDireta(`/api/painel?acao=arquivo&caminho=${encodeURIComponent(v.dataset.previa)}`);
      v.src = url;
    } catch (e) { v.replaceWith(Object.assign(document.createElement('p'), { className: 'avisos', textContent: `Não consegui abrir a prévia: ${e.message}` })); }
  });
}
function botaoBaixar(ent, video) {
  const nome = `${ent.nome}.mp4`;
  if (!REMOTO) return `<a class="btn btn-claro btn-p" href="${urlArq(video)}&baixar=${encodeURIComponent(nome)}" download="${esc(nome)}">${icone('download')}Baixar vídeo</a>`;
  return `<button class="btn btn-claro btn-p" data-baixar="${esc(ent.nome)}" data-rascunho="${ent.rascunho ? 1 : ''}">${icone('download')}Baixar vídeo</button>`;
}
// Online: o PC manda o vídeo completo para o armazenamento e o celular baixa (some sozinho em 2 dias).
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-baixar]');
  if (!b) return;
  const original = b.innerHTML;
  b.disabled = true;
  b.innerHTML = `<span class="giro"></span>O PC está mandando o vídeo…`;
  try {
    const r = await api('/api/baixar', { nome: b.dataset.baixar, rascunho: !!b.dataset.rascunho });
    const { url } = await apiDireta(`/api/painel?acao=arquivo&caminho=${encodeURIComponent(r.caminho)}&baixar=${encodeURIComponent(r.nome)}`);
    location.href = url;
    aviso('Baixando o vídeo');
  } catch (err) { aviso(err.message, true); } finally { b.disabled = false; b.innerHTML = original; }
});

async function carregarIdeiasAntigas() {
  try {
    const lista = await api('/api/ideias-salvas');
    $('#ideias-antigas').innerHTML = '<option value="">Ideias anteriores…</option>' + lista.map((x) => {
      const dt = new Date(x.data).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      return `<option value="${esc(x.id)}">${dt} · ${esc((x.descricao || 'sem descrição').slice(0, 50))}</option>`;
    }).join('');
    if (lista.length) $('#bloco-ideias').hidden = false;
  } catch {}
}
$('#ideias-antigas').addEventListener('change', async (e) => {
  if (!e.target.value) return;
  try {
    const j = await api(`/api/ideias-salva?id=${encodeURIComponent(e.target.value)}`);
    mostrarIdeias(j.resposta);
  } catch (err) { aviso(err.message, true); }
});

// ---------- vídeo em tela cheia ----------
function abrirModal(html) {
  $('#modal-corpo').innerHTML = html;
  $('#modal').showModal();
}
function abrirVideo(src, titulo = '') {
  abrirModal(`<video src="${src}" controls autoplay playsinline aria-label="${esc(titulo)}"></video>`);
}
$('#modal-fechar').addEventListener('click', () => $('#modal').close());
$('#modal').addEventListener('close', () => { $('#modal-corpo').innerHTML = ''; });
$('#modal').addEventListener('click', (e) => { if (e.target === $('#modal')) $('#modal').close(); });

// ---------- legendas / transcrição ----------
function desenharListaLeg() {
  const lista = estado.midias.filter((m) => (m.tipo === 'video' && m.pasta !== 'musicas') || m.tipo === 'audio');
  $('#lista-leg').innerHTML = lista.length ? lista.map((m) => `
    <button class="item-leg ${estado.legSel === m.arquivo ? 'escolhida' : ''}" data-arquivo="${esc(m.arquivo)}">
      ${m.tipo === 'video' && imgMidia(m, 1) ? `<img class="mini" src="${imgMidia(m, 1)}" alt="" loading="lazy">` : `<span class="mini">${icone(m.tipo === 'video' ? 'film' : 'music')}</span>`}
      <span><span class="t1" title="${esc(m.nome)}">${esc(nomeCurto(m.nome))}</span><span class="t2">${m.tipo === 'audio' ? 'Áudio' : 'Vídeo'} · ${seg(m.duracao)}${m.audio === false ? ' · sem som' : ''}</span></span>
      ${m.transcrito ? '<span class="selo selo-lima">transcrito</span>' : ''}
    </button>`).join('') : `<div class="vazio">${icone('upload')}<p>Nenhum vídeo ou áudio ainda.</p></div>`;
}
$('#lista-leg').addEventListener('click', (e) => {
  const b = e.target.closest('.item-leg');
  if (b) escolherLeg(b.dataset.arquivo);
});
$('#enviar-leg').addEventListener('change', async (e) => {
  const arqs = [...e.target.files];
  e.target.value = '';
  const [f] = await enviarVarios(arqs, arqs[0]?.type.startsWith('audio') ? 'musicas' : 'editaveis');
  await carregarMidias();
  if (f) escolherLeg(f.arquivo);
});

async function escolherLeg(arquivo) {
  const m = estado.midias.find((x) => x.arquivo === arquivo);
  if (!m) return;
  estado.legSel = arquivo;
  desenharListaLeg();
  $('#leg-vazio').hidden = true;
  $('#leg-conteudo').hidden = false;
  $('#prog-leg').hidden = true;
  $('#res-legendar').innerHTML = '';
  $('#prog-legendar').hidden = true;
  $('#leg-midia').innerHTML = `${REMOTO ? '' : m.tipo === 'video' ? `<video id="leg-player" src="${urlArq(m.arquivo)}" controls playsinline preload="metadata"></video>` : `<audio id="leg-player" src="${urlArq(m.arquivo)}" controls preload="metadata"></audio>`}
    <div class="meta"><h3>${esc(m.nome)}</h3><p>${m.tipo === 'audio' ? 'Áudio' : 'Vídeo'} · ${seg(m.duracao)}${m.tela ? ` · ${m.tela}` : ''}</p>${m.audio === false ? `<p class="avisos" style="margin-top:8px">${icone('alert')} Este vídeo não tem som — não há fala para transcrever.</p>` : ''}</div>`;
  $('#transcrever').hidden = m.transcrito;
  $('#transcrever').disabled = m.audio === false;
  $('#retranscrever').hidden = !m.transcrito;
  $('#cartao-legendar').hidden = m.tipo !== 'video';
  estado.transcricao = null;
  $('#transcricao').hidden = true;
  if (m.transcrito) mostrarTranscricao(await api(`/api/transcricao?arquivo=${encodeURIComponent(arquivo)}`));
}

async function transcrever(forcar) {
  const arquivo = estado.legSel;
  $('#transcrever').disabled = $('#retranscrever').disabled = true;
  try {
    const { id } = await api('/api/transcrever', { arquivo, forcar });
    const t = await acompanhar(id, $('#prog-leg'));
    if (estado.legSel !== arquivo) return;
    mostrarTranscricao(t);
    $('#transcrever').hidden = true;
    $('#retranscrever').hidden = false;
    carregarMidias();
  } catch (e) { aviso(e.message, true); } finally { $('#transcrever').disabled = $('#retranscrever').disabled = false; }
}
$('#transcrever').addEventListener('click', () => transcrever(false));
$('#retranscrever').addEventListener('click', () => transcrever(true));

function mostrarTranscricao(t) {
  estado.transcricao = t;
  $('#transcricao').hidden = false;
  $('#baixar-srt').href = REMOTO ? URL.createObjectURL(new Blob([srtDe(t?.trechos || [])], { type: 'text/plain' })) : `/srt?arquivo=${encodeURIComponent(estado.legSel)}`;
  $('#baixar-srt').download = `${(estado.legSel || 'legendas').split('/').pop().replace(/.[^.]+$/, '')}.srt`;
  $('#salvar-trechos').disabled = true;
  const caixa = $('#trechos');
  if (!t?.trechos?.length) {
    caixa.innerHTML = `<p class="dica">Não encontrei fala neste arquivo (só música ou barulho de academia).</p>`;
    $('#cartao-legendar').hidden = true;
    return;
  }
  $('#cartao-legendar').hidden = estado.midias.find((m) => m.arquivo === estado.legSel)?.tipo !== 'video';
  caixa.innerHTML = t.trechos.map((x, i) => `<div class="trecho"><button data-i="${i}" title="Ouvir este trecho">${relogio(x.inicio)}</button><input type="text" data-i="${i}" value="${esc(x.texto)}" aria-label="Texto do trecho ${i + 1}"></div>`).join('');
}
$('#trechos').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-i]');
  const p = $('#leg-player');
  if (!b || !p) return;
  p.currentTime = estado.transcricao.trechos[b.dataset.i].inicio;
  p.play();
});
$('#trechos').addEventListener('input', (e) => {
  const inp = e.target.closest('input[data-i]');
  if (!inp) return;
  inp.classList.toggle('mudou', inp.value !== estado.transcricao.trechos[inp.dataset.i].texto);
  $('#salvar-trechos').disabled = !$$('#trechos input.mudou').length;
});
async function salvarTrechos() {
  const trechos = estado.transcricao.trechos.map((t, i) => ({ inicio: t.inicio, fim: t.fim, texto: $(`#trechos input[data-i="${i}"]`).value }));
  const t = await api('/api/transcricao', { arquivo: estado.legSel, trechos });
  mostrarTranscricao(t);
}
$('#salvar-trechos').addEventListener('click', async () => {
  try { await salvarTrechos(); aviso('Correções salvas'); } catch (e) { aviso(e.message, true); }
});
$('#copiar-texto').addEventListener('click', () => copiar(estado.transcricao?.trechos?.map((t) => t.texto).join('\n') || ''));

function previaLegenda() {
  const n = +valorSeg('.seg-pal') || 3;
  const palavras = ['BORA', 'FAZER', 'AGACHAMENTO', 'SEM', 'DESCULPA'].slice(0, n);
  $('.previa-legenda').innerHTML = palavras.map((p, i) => (i === palavras.length - 1 ? `<b>${p}</b>` : `<span>${p}</span>`)).join(' ');
}
$('.seg-pal').addEventListener('change', previaLegenda);
previaLegenda();

$('#legendar').addEventListener('click', async () => {
  const botao = $('#legendar');
  botao.disabled = true;
  try {
    if ($$('#trechos input.mudou').length) await salvarTrechos();
    const { id } = await api('/api/legendar', { arquivo: estado.legSel, posicao: valorSeg('.seg-pos'), maxPalavras: +valorSeg('.seg-pal') || 3 });
    const r = await acompanhar(id, $('#prog-legendar'));
    $('#res-legendar').innerHTML = '';
    $('#res-legendar').append(cartaoResultado(r));
  } catch (e) { aviso(e.message, true); } finally { botao.disabled = false; }
});

// ---------- entregas ----------
const capaEntrega = (x) => (REMOTO ? (x.mini ? urlMiniNuvem(x.mini) : null) : x.capa ? urlArq(x.capa) : urlMini(x.video, 1));
async function carregarEntregas() {
  const lista = await api('/api/entregas');
  estado.entregas = lista;
  $('#entregas').innerHTML = lista.length ? lista.map((x, i) => `
    <button class="entrega" data-i="${i}">
      <div class="capa" style="${capaEntrega(x) ? `background-image:url('${capaEntrega(x)}')` : ''}">${!capaEntrega(x) ? `<span class="capa-nome">${esc(x.nome.replace(/-/g, ' '))}</span>` : ''}<span class="selos">${x.rascunho ? '<span class="selo">prévia</span>' : '<span class="selo selo-lima">final</span>'}${x.noCapCut ? '<span class="selo">no CapCut</span>' : ''}</span></div>
      <div class="rodape"><b>${esc(x.nome)}</b><span>${x.duracao ? seg(x.duracao) + ' · ' : ''}${new Date(x.data).toLocaleDateString('pt-BR')}</span></div>
    </button>`).join('') : `<div class="vazio" style="grid-column:1/-1">${icone('film')}<p>Nenhuma entrega ainda.</p></div>`;
  $('#entregas').onclick = (e) => {
    const b = e.target.closest('.entrega');
    if (!b) return;
    const x = lista[b.dataset.i];
    const leg = [x.legenda || '', (x.hashtags || []).map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')].filter(Boolean).join('\n\n');
    const previaNuvem = x.previaOnline ? videoPrevia(x.previaOnline, 'autoplay') : `<div class="previa-espera" id="m-previa-caixa"><button class="btn btn-fantasma btn-p" id="m-previa">${icone('play')}Ver prévia</button><small>o PC manda uma versão pequena</small></div>`;
    abrirModal(`<div class="modal-entrega">${REMOTO ? `<div class="previa-nuvem">${previaNuvem}</div>` : `<video src="${urlArq(x.video)}" controls autoplay playsinline></video>`}
      <div><h3>${esc(x.nome)}</h3>${REMOTO ? `<p class="dica">${x.duracao ? seg(x.duracao) + ' · ' : ''}prévia pequena para conferir. O vídeo completo está no PC${x.noCapCut ? ' e no CapCut' : ''}.</p>` : ''}${leg ? `<p class="subtitulo">Legenda do post</p><div class="legenda-post">${esc(leg)}</div>` : ''}
      <div class="acoes-linha" style="margin-top:12px">
        ${botaoBaixar(x, x.video)}
        ${leg ? `<button class="btn btn-primario btn-p" id="m-copiar">${icone('copy')}Copiar legenda</button>` : ''}
        ${estado.config.salvarEm ? `<button class="btn btn-fantasma btn-p" id="m-salvar" title="${esc(estado.config.salvarEm)}">${icone('download')}Salvar na minha pasta</button>` : ''}
        ${REMOTO ? '' : `<button class="btn btn-fantasma btn-p" id="m-pasta">${icone('folder')}Abrir pasta</button>`}
        ${x.noCapCut && !REMOTO ? `<button class="btn btn-fantasma btn-p" id="m-capcut">${icone('scissors')}Abrir CapCut</button>` : ''}
      </div></div></div>`);
    ligarPrevias($('#modal'));
    $('#m-previa')?.addEventListener('click', async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      b.innerHTML = `<span class="giro"></span>Pedindo ao PC…`;
      try {
        const r = await api('/api/previa', { nome: x.nome, rascunho: x.rascunho });
        if (!r.previaOnline) throw new Error('O PC não conseguiu fazer a prévia.');
        x.previaOnline = r.previaOnline;
        $('#m-previa-caixa').outerHTML = videoPrevia(r.previaOnline, 'autoplay');
        ligarPrevias($('#modal'));
      } catch (e) { aviso(e.message, true); b.disabled = false; b.innerHTML = `${icone('play')}Tentar de novo`; }
    });
    $('#m-copiar')?.addEventListener('click', () => copiar(leg));
    $('#m-pasta')?.addEventListener('click', () => abrirPasta({ caminho: x.video }));
    $('#m-salvar')?.addEventListener('click', async (ev) => {
      const b = ev.currentTarget;
      b.disabled = true;
      try { const r = await api('/api/salvar-entrega', { nome: x.nome, rascunho: x.rascunho }); aviso(`Salvo em ${r.salvoEm}`); } catch (e) { aviso(e.message, true); }
      b.disabled = false;
    });
    $('#m-capcut')?.addEventListener('click', abrirCapCut);
  };
}

// ---------- entregas: prévia ao passar o mouse (no PC) ----------
$('#entregas').addEventListener('mouseover', (e) => {
  const card = e.target.closest('.entrega');
  if (REMOTO || !card || $('video', card)) return;
  const x = estado.entregas?.[card.dataset.i];
  if (!x?.video) return;
  const v = Object.assign(document.createElement('video'), { src: urlArq(x.video), muted: true, autoplay: true, loop: true, playsInline: true, className: 'previa-mini' });
  $('.capa', card).append(v);
  card.addEventListener('mouseleave', () => v.remove(), { once: true });
});

// ---------- comercial a partir de fotos e vídeos ----------
const comercial = { fotos: [], logo: null, ideias: [] }; // "fotos" = fotos e vídeos
const LIMITE_NUVEM = 50 * 1024 * 1024; // pelo celular, cada arquivo vai até 50 MB
const ehVideo = (arquivo) => /^video\//.test(arquivo.type) || /\.(mp4|mov|m4v|webm|3gp|mkv)$/i.test(arquivo.name);

// Miniatura de um vídeo que está no celular: pega um quadro e vira imagem.
function quadroDoVideo(arquivo) {
  return new Promise((ok) => {
    let feito = false;
    const fim = (url, dur) => { if (!feito) { feito = true; ok({ url, duracao: dur }); } };
    const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', src: URL.createObjectURL(arquivo) });
    v.addEventListener('loadeddata', () => { v.currentTime = Math.min(1, (v.duration || 3) / 3); }, { once: true });
    v.addEventListener('seeked', () => {
      try {
        const k = Math.min(1, 360 / Math.max(v.videoWidth, v.videoHeight));
        const c = Object.assign(document.createElement('canvas'), { width: Math.round(v.videoWidth * k), height: Math.round(v.videoHeight * k) });
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        c.toBlob((b) => fim(b ? URL.createObjectURL(b) : null, v.duration), 'image/jpeg', 0.8);
      } catch { fim(null, v.duration); }
    }, { once: true });
    v.addEventListener('error', () => fim(null, null), { once: true });
    setTimeout(() => fim(null, v.duration || null), 8000);
  });
}
// Manda direto para o armazenamento online, mostrando a porcentagem (vídeo pode demorar no 4G).
function subirParaNuvem(arquivo, url, linha) {
  return new Promise((ok, falha) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('Content-Type', arquivo.type || 'application/octet-stream');
    x.setRequestHeader('x-upsert', 'true');
    x.upload.onprogress = (e) => {
      const p = Math.round((100 * e.loaded) / e.total);
      $('.pct', linha).textContent = `${p}%`;
      $('i', linha).style.width = `${p}%`;
    };
    x.onload = () => (x.status < 300 ? ok() : falha(new Error(`não consegui enviar ${arquivo.name} (${x.status})`)));
    x.onerror = () => falha(new Error(`não consegui enviar ${arquivo.name} (sem internet?)`));
    x.send(arquivo);
  });
}
$('#com-duracao').addEventListener('input', (e) => { $('#com-duracao-v').textContent = `${e.target.value} s`; });

// Online, a foto vai do celular direto para o armazenamento (reduzida para no máximo 2000 px, em JPEG).
async function reduzirFoto(arquivo, manterPng = false) {
  if (manterPng && arquivo.type === 'image/png') return arquivo;
  try {
    const img = await createImageBitmap(arquivo);
    const k = Math.min(1, 2000 / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
    return new File([blob], arquivo.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch { return arquivo; }
}
async function enviarFotoComercial(arquivo, ehLogo) {
  const video = !ehLogo && ehVideo(arquivo);
  if (!REMOTO) {
    const [feito] = await enviarVarios([arquivo], 'comerciais', $('#com-envios'));
    if (!feito) return null;
    return { arquivo: feito.arquivo, nome: feito.nome, tipo: feito.tipo, duracao: feito.duracao, url: feito.tipo === 'video' ? urlMini(feito.arquivo, Math.min(1, (feito.duracao || 3) / 3)) : urlArq(feito.arquivo) };
  }
  if (video && arquivo.size > LIMITE_NUVEM) {
    aviso(`${arquivo.name} tem ${Math.round(arquivo.size / 1048576)} MB. Pelo celular o limite é 50 MB: mande um vídeo mais curto ou use "Vídeos do PC".`, true);
    return null;
  }
  const envio = video ? arquivo : await reduzirFoto(arquivo, ehLogo);
  const linha = document.createElement('div');
  linha.className = 'envio';
  linha.innerHTML = `<span>${esc(envio.name)}</span><span class="pct">0%</span><div class="barra"><i></i></div>`;
  $('#com-envios').append(linha);
  try {
    const { caminho, url } = await apiDireta('/api/painel', { acao: 'enviar-url', nome: envio.name });
    await subirParaNuvem(envio, url, linha);
    const nome = caminho.split('/').pop().replace(/^[0-9a-f]{8}-/, '');
    const q = video ? await quadroDoVideo(envio) : { url: URL.createObjectURL(envio) };
    if (q.url) blobsComercial.set(nome, q.url);
    return { caminhoNuvem: caminho, nome, tipo: video ? 'video' : 'foto', duracao: q.duracao, url: q.url };
  } catch (e) { aviso(e.message, true); return null; } finally { linha.remove(); }
}
function desenharFotosComercial() {
  $('#com-fotos').innerHTML = comercial.fotos.length || comercial.logo
    ? [...comercial.fotos.map((f, i) => ({ ...f, i })), ...(comercial.logo ? [{ ...comercial.logo, logo: true }] : [])].map((f) => `
      <div class="com-foto ${f.logo ? 'eh-logo' : ''}" title="${esc(f.nome)}">
        <span class="sem-imagem">${icone(f.tipo === 'video' ? 'film' : 'folder')}</span>
        ${f.url ? `<img src="${esc(f.url)}" alt="" data-some>` : ''}
        ${f.logo ? '<span class="selo selo-lima">logo</span>' : f.tipo === 'video' ? `<span class="selo">${icone('play')}${f.duracao ? seg(f.duracao) : 'vídeo'}</span>` : ''}
        <button class="tirar" ${f.logo ? 'data-tirar-logo' : `data-tirar-foto="${f.i}"`} aria-label="Tirar ${esc(f.nome)}">${icone('x')}</button>
      </div>`).join('')
    : `<div class="vazio" style="grid-column:1/-1">${icone('upload')}<p>Nenhuma foto ou vídeo ainda.</p></div>`;
  $('#com-logo-rotulo').textContent = comercial.logo ? 'Trocar logo' : 'Logo (opcional)';
}
// Escolher entre os vídeos e fotos que já estão no PC (pastas do estúdio). Funciona também pelo celular.
$('#com-do-pc').addEventListener('click', () => {
  const lista = estado.midias.filter((m) => m.pasta !== 'musicas' && (m.tipo === 'video' || m.tipo === 'foto'));
  if (!lista.length) return aviso(REMOTO ? 'Nenhum vídeo no PC ainda (ou o estúdio do PC está fechado).' : 'Nenhum vídeo no estúdio. Use "Buscar pasta no PC" na aba Criar vídeo.', true);
  const marcados = new Set(comercial.fotos.filter((f) => f.arquivo).map((f) => f.arquivo));
  abrirModal(`<div class="escolher-pc">
    <h3>Vídeos e fotos do PC</h3>
    <p class="dica">Toque para escolher (até 6 no total). Os arquivos continuam no PC.</p>
    <div class="midias" id="pc-lista">${lista.map((m) => `
      <button class="midia ${marcados.has(m.arquivo) ? 'escolhida' : ''}" data-arquivo="${esc(m.arquivo)}" type="button" title="${esc(m.nome)}">
        <span class="sem-imagem">${icone(m.tipo === 'foto' ? 'folder' : 'film')}</span>${imgMidia(m) ? `<img src="${imgMidia(m)}" alt="" loading="lazy" data-some>` : ''}
        <span class="marcar">${marcados.has(m.arquivo) ? icone('check') : ''}</span>
        <span class="info"><span class="dur">${m.tipo === 'foto' ? 'Foto' : seg(m.duracao)}</span><span class="nome">${esc(nomeCurto(m.nome))}</span></span>
      </button>`).join('')}</div>
    <div class="nav-rodape"><p id="pc-conta"></p><button class="btn btn-primario btn-p" id="pc-usar">${icone('check')}Usar</button></div>
  </div>`);
  const contar = () => { $('#pc-conta').textContent = `${marcados.size} ${marcados.size === 1 ? 'escolhido' : 'escolhidos'}`; };
  contar();
  $('#pc-lista').onclick = (e) => {
    const b = e.target.closest('.midia');
    if (!b) return;
    const a = b.dataset.arquivo;
    const fora = comercial.fotos.filter((f) => !f.arquivo || !lista.some((m) => m.arquivo === f.arquivo)).length;
    if (!marcados.has(a) && marcados.size + fora >= 6) return aviso('No máximo 6 fotos e vídeos no total', true);
    marcados.has(a) ? marcados.delete(a) : marcados.add(a);
    b.classList.toggle('escolhida', marcados.has(a));
    $('.marcar', b).innerHTML = marcados.has(a) ? icone('check') : '';
    contar();
  };
  $('#pc-usar').onclick = () => {
    // Mantém o que veio de fora da lista (enviados agora) e troca os do PC pela nova escolha.
    comercial.fotos = comercial.fotos.filter((f) => !f.arquivo || !lista.some((m) => m.arquivo === f.arquivo));
    for (const m of lista.filter((x) => marcados.has(x.arquivo))) comercial.fotos.push({ arquivo: m.arquivo, nome: m.nome, tipo: m.tipo, duracao: m.duracao, url: imgMidia(m) });
    $('#modal').close();
    desenharFotosComercial();
  };
});
$('#com-fotos').addEventListener('click', (e) => {
  const b = e.target.closest('.tirar');
  if (!b) return;
  if (b.hasAttribute('data-tirar-logo')) comercial.logo = null;
  else comercial.fotos.splice(+b.dataset.tirarFoto, 1);
  desenharFotosComercial();
});
$('#com-enviar-fotos').addEventListener('change', async (e) => {
  const arqs = [...e.target.files].slice(0, Math.max(0, 6 - comercial.fotos.length));
  e.target.value = '';
  if (!arqs.length) return aviso('Já tem 6 fotos e vídeos. Tire algum para pôr outro.', true);
  for (const a of arqs) { const f = await enviarFotoComercial(a, false); if (f) { comercial.fotos.push(f); desenharFotosComercial(); } }
});
$('#com-enviar-logo').addEventListener('change', async (e) => {
  const [a] = e.target.files;
  e.target.value = '';
  if (!a) return;
  const f = await enviarFotoComercial(a, true);
  if (f) { comercial.logo = f; desenharFotosComercial(); }
});
$('#criar-comercial').addEventListener('click', async () => {
  if (!comercial.fotos.length) return aviso('Mande pelo menos uma foto ou vídeo', true);
  const descricao = $('#com-descricao').value.trim();
  const campos = { empresa: $('#com-empresa').value.trim(), horarios: $('#com-horarios').value.trim(), valores: $('#com-valores').value.trim(), endereco: $('#com-endereco').value.trim(), contato: $('#com-contato').value.trim() };
  if (!descricao && !campos.empresa) return aviso('Escreva o que é o comercial (ou pelo menos o nome da empresa)', true);
  const botao = $('#criar-comercial');
  botao.disabled = true;
  const pedido = {
    descricao, campos, duracao: +$('#com-duracao').value, estilo: valorSeg('.seg-com-estilo'), qualidade: valorSeg('.seg-com-ia'),
    fotos: comercial.fotos.filter((f) => f.arquivo).map((f) => f.arquivo),
    fotosNuvem: comercial.fotos.filter((f) => f.caminhoNuvem).map((f) => ({ caminho: f.caminhoNuvem, nome: f.nome })),
    logo: comercial.logo?.arquivo ?? null,
    logoNuvem: comercial.logo?.caminhoNuvem ? { caminho: comercial.logo.caminhoNuvem, nome: comercial.logo.nome } : null,
  };
  try {
    const { id } = await api('/api/comercial', pedido);
    const r = await acompanhar(id, $('#prog-comercial'));
    r.ideia._comercial = true;
    comercial.ideias = [r.ideia];
    $('#bloco-comercial').hidden = false;
    const area = $('#com-resultado');
    area.innerHTML = '';
    const cartao = cartaoIdeia(r.ideia, 0, comercial.ideias);
    $('.area-resultado', cartao).append(cartaoResultado(r));
    area.append(cartao);
    cartao.scrollIntoView({ behavior: 'smooth', block: 'start' });
    carregarIdeiasAntigas();
  } catch (e) { aviso(e.message, true); } finally { botao.disabled = false; }
});
desenharFotosComercial();

// ---------- gerar com IA local (ComfyUI) ----------
async function carregarComfy() {
  const el = $('#comfy-estado');
  try {
    const s = await api('/api/comfyui');
    if (s.online) {
      const modelos = [...(s.modelos?.checkpoints || []), ...(s.modelos?.unets || [])];
      el.className = 'comfy-estado online';
      el.textContent = `ComfyUI ligado${s.gpu ? ` · ${s.gpu}` : ''}${modelos.length ? ` · ${modelos.length} modelo(s) de foto/vídeo` : ' · nenhum modelo encontrado ainda'}`;
    } else {
      el.className = 'comfy-estado offline';
      el.textContent = 'ComfyUI desligado — abra o ComfyUI no PC para gerar (o resto do estúdio funciona sem ele).';
    }
  } catch {
    el.className = 'comfy-estado offline';
    el.textContent = 'Não consegui conferir o ComfyUI agora.';
  }
}
$('.seg-comfy-tipo').addEventListener('change', () => { $('#comfy-duracao-caixa').hidden = valorSeg('.seg-comfy-tipo') !== 'video'; });
$('#comfy-duracao').addEventListener('input', (e) => { $('#comfy-duracao-v').textContent = `${e.target.value} s`; });
$('#comfy-gerar').addEventListener('click', async () => {
  const prompt = $('#comfy-prompt').value.trim();
  if (prompt.length < 3) return aviso('Descreva o que quer gerar', true);
  const tipo = valorSeg('.seg-comfy-tipo');
  const destino = valorSeg('.seg-comfy-destino');
  const botao = $('#comfy-gerar');
  botao.disabled = true;
  $('#comfy-resultado').innerHTML = '';
  try {
    const { id } = await api('/api/comfyui/gerar', {
      tipo, destino, prompt, negativo: $('#comfy-negativo').value.trim(),
      duracao: tipo === 'video' ? +$('#comfy-duracao').value : undefined,
    });
    const r = await acompanhar(id, $('#prog-comfy'));
    const previa = REMOTO ? '' : (r.tipo === 'video'
      ? `<video src="${urlArq(r.arquivo)}" controls playsinline muted></video>`
      : `<img src="${urlArq(r.arquivo)}" alt="">`);
    $('#comfy-resultado').innerHTML = `<div class="comfy-feito">${previa}<p><b>${r.tipo === 'video' ? 'Vídeo' : 'Foto'} gerado:</b> ${esc(r.nome)}<br>${destino === 'comerciais' ? 'Já entrou nas fotos do comercial (aba Comercial).' : 'Já está na lista de vídeos acima, pronto para escolher.'}</p></div>`;
    if (destino === 'comerciais' && comercial.fotos.length < 6) {
      comercial.fotos.push({ arquivo: r.arquivo, nome: r.nome, tipo: r.tipo, duracao: r.duracao, url: REMOTO ? null : (r.tipo === 'video' ? urlMini(r.arquivo, 1) : urlArq(r.arquivo)) });
      desenharFotosComercial();
    }
    await carregarMidias(destino === 'editaveis' ? [r.arquivo] : []);
    aviso(r.tipo === 'video' ? 'Vídeo gerado' : 'Foto gerada');
  } catch (e) { aviso(e.message, true); carregarComfy(); } finally { botao.disabled = false; }
});

// ---------- início ----------
carregarEstado();
carregarComfy();
carregarMidias().catch((e) => aviso(e.message, true));
if (REMOTO) {
  // Online: atualiza o "PC ligado" e a lista de vídeos de tempos em tempos.
  setInterval(() => { carregarEstado(); carregarComfy(); carregarMidias().catch(() => {}); }, 20000);
}
carregarIdeiasAntigas();
