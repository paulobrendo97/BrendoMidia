// Rotas do navegador (protegidas pela senha do painel no middleware).
// GET  ?acao=estado        → estado do PC (vídeos, entregas, transcrições) + pedidos recentes + ideias salvas
// GET  ?acao=pedido&id=    → um pedido (para acompanhar)
// GET  ?acao=ideia&id=     → ideias salvas
// POST {tipo, dados}       → novo pedido para o PC executar
import { db, lerCorpo, responder } from './_db.js';

const TIPOS = ['ideias', 'ajustar', 'gerar', 'legendar', 'transcrever', 'transcricao'];
const uuid = (s) => /^[0-9a-f-]{36}$/.test(String(s || ''));

export default async function handler(req, res) {
  try {
    const url = new URL(req.url, 'http://x');
    const acao = url.searchParams.get('acao');
    if (req.method === 'GET' && acao === 'estado') {
      const [pc] = await db('brendo_estado?id=eq.pc&select=dados,atualizado');
      const ideias = await db('brendo_ideias?select=id,data,descricao:pedido->>descricao&order=data.desc&limit=15');
      const segundos = pc ? Math.round((Date.now() - new Date(pc.atualizado).getTime()) / 1000) : null;
      return responder(res, 200, { pc: pc?.dados ?? null, vistoHa: segundos, online: segundos !== null && segundos < 45, ideias });
    }
    if (req.method === 'GET' && acao === 'pedido') {
      const id = url.searchParams.get('id');
      if (!uuid(id)) return responder(res, 400, { erro: 'Pedido inválido.' });
      const [p] = await db(`brendo_pedidos?id=eq.${id}&select=*`);
      return p ? responder(res, 200, p) : responder(res, 404, { erro: 'Pedido não encontrado.' });
    }
    if (req.method === 'GET' && acao === 'ideia') {
      const id = String(url.searchParams.get('id') || '').replace(/[^\w-]/g, '');
      const [i] = await db(`brendo_ideias?id=eq.${encodeURIComponent(id)}&select=*`);
      return i ? responder(res, 200, i) : responder(res, 404, { erro: 'Ideia não encontrada.' });
    }
    if (req.method === 'POST') {
      const b = await lerCorpo(req);
      if (!TIPOS.includes(b.tipo)) return responder(res, 400, { erro: 'Tipo de pedido inválido.' });
      const [p] = await db('brendo_pedidos', { metodo: 'POST', corpo: { tipo: b.tipo, dados: b.dados ?? {} }, prefer: 'return=representation' });
      return responder(res, 200, { id: p.id });
    }
    responder(res, 404, { erro: 'Rota não encontrada.' });
  } catch (e) {
    responder(res, 500, { erro: e.message });
  }
}
