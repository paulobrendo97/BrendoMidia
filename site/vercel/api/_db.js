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
