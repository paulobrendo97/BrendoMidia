// Acesso ao banco (Supabase/PostgREST) só pelo servidor da Vercel, com a chave de serviço.
// O navegador nunca vê a chave: ele fala com /api/painel (com a senha do painel) e o PC com /api/ponte (com token).
import { timingSafeEqual } from 'node:crypto';

const URL_DB = process.env.SUPABASE_URL;
const CHAVE = process.env.SUPABASE_SERVICE_ROLE_KEY;

export async function db(caminho, { metodo = 'GET', corpo, prefer } = {}) {
  if (!URL_DB || !CHAVE) throw new Error('Banco não configurado na Vercel.');
  const r = await fetch(`${URL_DB}/rest/v1/${caminho}`, {
    method: metodo,
    headers: {
      apikey: CHAVE, Authorization: `Bearer ${CHAVE}`, 'Content-Type': 'application/json',
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  const txt = await r.text();
  if (!r.ok) throw new Error(`Banco: ${r.status} ${txt.slice(0, 200)}`);
  return txt ? JSON.parse(txt) : null;
}

export function lerCorpo(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  return new Promise((ok, falha) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (d) => { s += d; if (s.length > 4e6) { req.destroy(); falha(new Error('Pedido grande demais.')); } });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch { falha(new Error('JSON inválido.')); } });
  });
}

export function responder(res, status, dados) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(dados));
}

export function igual(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

// ---------- armazenamento (Supabase Storage, balde privado "brendo") ----------
// previas/  vídeo pequeno para ver no celular · videos/  vídeo completo pedido para baixar (some em 2 dias)
// envios/   fotos mandadas pelo celular para o comercial (somem em 2 dias)
const BALDE = 'brendo';
let baldeOk = false;
const cab = () => ({ apikey: CHAVE, Authorization: `Bearer ${CHAVE}`, 'Content-Type': 'application/json' });
const codificar = (c) => c.split('/').map(encodeURIComponent).join('/');
export const caminhoValido = (c, prefixos) => typeof c === 'string' && c.length < 300 && !c.includes('..') && !c.includes('//')
  && prefixos.some((p) => c.startsWith(`${p}/`)) && /^[\w\-./() ]+$/.test(c);

async function armazenamento(rota, { metodo = 'POST', corpo } = {}) {
  if (!URL_DB || !CHAVE) throw new Error('Banco não configurado na Vercel.');
  const r = await fetch(`${URL_DB}/storage/v1/${rota}`, { method: metodo, headers: cab(), body: corpo === undefined ? undefined : JSON.stringify(corpo) });
  const txt = await r.text();
  if (!r.ok) throw new Error(`Armazenamento: ${r.status} ${txt.slice(0, 200)}`);
  return txt ? JSON.parse(txt) : null;
}
async function garantirBalde() {
  if (baldeOk) return;
  const r = await fetch(`${URL_DB}/storage/v1/bucket`, { method: 'POST', headers: cab(), body: JSON.stringify({ id: BALDE, name: BALDE, public: false, file_size_limit: 52428800 }) });
  const txt = await r.text();
  if (!r.ok && !/already exists|Duplicate|409/i.test(txt) && r.status !== 409) throw new Error(`Armazenamento: ${r.status} ${txt.slice(0, 200)}`);
  baldeOk = true;
}
// Link para mandar um arquivo direto ao armazenamento (sem passar pela Vercel, que limita o tamanho).
export async function urlEnvio(caminho) {
  await garantirBalde();
  const j = await armazenamento(`object/upload/sign/${BALDE}/${codificar(caminho)}`, { corpo: {} });
  return `${URL_DB}/storage/v1${j.url}`;
}
// Link temporário para ver/baixar um arquivo.
export async function urlLeitura(caminho, { segundos = 3600, baixar } = {}) {
  await garantirBalde();
  const j = await armazenamento(`object/sign/${BALDE}/${codificar(caminho)}`, { corpo: { expiresIn: segundos } });
  return `${URL_DB}/storage/v1${j.signedURL}${baixar ? `&download=${encodeURIComponent(baixar)}` : ''}`;
}
// Apaga o que passou do prazo (horas) numa pasta.
export async function limparVelhos(prefixo, horas) {
  await garantirBalde();
  const itens = await armazenamento(`object/list/${BALDE}`, { corpo: { prefix: prefixo, limit: 500, offset: 0, sortBy: { column: 'created_at', order: 'asc' } } });
  const limite = Date.now() - horas * 3600e3;
  const velhos = (itens || []).filter((i) => i.id && new Date(i.created_at).getTime() < limite).map((i) => `${prefixo}/${i.name}`);
  if (velhos.length) await armazenamento(`object/${BALDE}`, { metodo: 'DELETE', corpo: { prefixes: velhos } });
  return velhos.length;
}
