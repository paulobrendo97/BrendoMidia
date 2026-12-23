// Rotas do navegador (protegidas pela senha do painel no middleware).
// GET  ?acao=estado        → estado do PC (vídeos, entregas, transcrições) + pedidos recentes + ideias salvas
// GET  ?acao=pedido&id=    → um pedido (para acompanhar)
// GET  ?acao=ideia&id=     → ideias salvas
// GET  ?acao=miniatura&id= → imagem pequena de um vídeo (enviada pelo PC)
// GET  ?acao=arquivo&caminho=previas/...|videos/...[&baixar=nome.mp4] → link temporário para ver/baixar
// POST {acao:'enviar-url', nome} → link para mandar uma foto ou vídeo do celular (comercial, até 50 MB)
// POST {tipo, dados}       → novo pedido para o PC executar
import { randomUUID } from 'node:crypto';
import { db, lerCorpo, responder, caminhoValido, urlEnvio, urlLeitura } from './_db.js';

const TIPOS = ['ideias', 'ajustar', 'gerar', 'legendar', 'transcrever', 'transcricao', 'navegar', 'config', 'salvar-entrega', 'comercial', 'previa', 'baixar', 'comfyui'];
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
    if (req.method === 'GET' && acao === 'miniatura') {
      const id = String(url.searchParams.get('id') || '');
      if (!/^[mc]-[\w]{8,40}$/.test(id)) return responder(res, 400, { erro: 'Miniatura inválida.' });
      const [m] = await db(`brendo_estado?id=eq.${encodeURIComponent(`mini:${id}`)}&select=dados`);
      if (!m?.dados?.jpg) return responder(res, 404, { erro: 'Miniatura ainda não chegou do PC.' });
      res.statusCode = 200;
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
      return res.end(Buffer.from(m.dados.jpg, 'base64'));
    }
    if (req.method === 'GET' && acao === 'arquivo') {
      const caminho = url.searchParams.get('caminho');
      if (!caminhoValido(caminho, ['previas', 'videos'])) return responder(res, 400, { erro: 'Arquivo inválido.' });
      const baixar = String(url.searchParams.get('baixar') || '').replace(/[^\w\-. ()]/g, '').slice(0, 80) || undefined;
      return responder(res, 200, { url: await urlLeitura(caminho, { baixar }) });
    }
    if (req.method === 'GET' && acao === 'ideia') {
      const id = String(url.searchParams.get('id') || '').replace(/[^\w-]/g, '');
      const [i] = await db(`brendo_ideias?id=eq.${encodeURIComponent(id)}&select=*`);
      return i ? responder(res, 200, i) : responder(res, 404, { erro: 'Ideia não encontrada.' });
    }
    if (req.method === 'POST') {
      const b = await lerCorpo(req);
      if (b.acao === 'enviar-url') {
        const nome = String(b.nome || 'foto.jpg').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\-. ()]/g, '_').slice(-60);
        if (!/\.(jpe?g|png|webp|mp4|mov|m4v|webm)$/i.test(nome)) return responder(res, 400, { erro: 'Mande foto (JPG, PNG, WEBP) ou vídeo (MP4, MOV).' });
        const caminho = `envios/${randomUUID().slice(0, 8)}-${nome}`;
        return responder(res, 200, { caminho, url: await urlEnvio(caminho) });
      }
      if (!TIPOS.includes(b.tipo)) return responder(res, 400, { erro: 'Tipo de pedido inválido.' });
      const [p] = await db('brendo_pedidos', { metodo: 'POST', corpo: { tipo: b.tipo, dados: b.dados ?? {} }, prefer: 'return=representation' });
      return responder(res, 200, { id: p.id });
    }
    responder(res, 404, { erro: 'Rota não encontrada.' });
  } catch (e) {
    responder(res, 500, { erro: e.message });
  }
}
