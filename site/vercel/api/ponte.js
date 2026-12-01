// Rotas do PC (estúdio local). Autenticação: "Authorization: Bearer <ESTUDIO_TOKEN>".
// {acao:'estado', dados}            → grava o retrato do PC (e serve de "estou ligado")
// {acao:'pegar'}                    → pega o pedido pendente mais antigo e marca como rodando
// {acao:'atualizar', id, campos}    → etapa/log/estado/resultado/erro de um pedido
// {acao:'ideia', id, data, pedido, resposta} → guarda um conjunto de ideias
// {acao:'ideias-ids'}               → ids de ideias já guardadas
// {acao:'upload-url'|'download-url', caminho} → link temporário do armazenamento · {acao:'limpar'} apaga o que venceu
import { db, lerCorpo, responder, igual, caminhoValido, urlEnvio, urlLeitura, limparVelhos } from './_db.js';

const uuid = (s) => /^[0-9a-f-]{36}$/.test(String(s || ''));

export default async function handler(req, res) {
  try {
    const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
    if (!process.env.ESTUDIO_TOKEN || !igual(token, process.env.ESTUDIO_TOKEN)) return responder(res, 401, { erro: 'Token inválido.' });
    if (req.method !== 'POST') return responder(res, 405, { erro: 'Use POST.' });
    const b = await lerCorpo(req);
    const agora = new Date().toISOString();

    if (b.acao === 'estado') {
      await db('brendo_estado', { metodo: 'POST', corpo: { id: 'pc', dados: b.dados ?? {}, atualizado: agora }, prefer: 'resolution=merge-duplicates' });
      return responder(res, 200, { ok: true });
    }
    if (b.acao === 'pegar') {
      // Pedidos esquecidos rodando há mais de 30 min (PC desligou no meio) voltam como erro.
      const velho = new Date(Date.now() - 30 * 60e3).toISOString();
      await db(`brendo_pedidos?estado=eq.rodando&atualizado=lt.${velho}`, { metodo: 'PATCH', corpo: { estado: 'erro', erro: 'O PC parou no meio deste pedido.', atualizado: agora } });
      const [p] = await db('brendo_pedidos?estado=eq.pendente&order=criado.asc&limit=1&select=*');
      if (!p) return responder(res, 200, { pedido: null });
      const [pego] = await db(`brendo_pedidos?id=eq.${p.id}&estado=eq.pendente`, {
        metodo: 'PATCH', corpo: { estado: 'rodando', etapa: 'o PC pegou o pedido', atualizado: agora }, prefer: 'return=representation',
      });
      return responder(res, 200, { pedido: pego ?? null });
    }
    if (b.acao === 'atualizar') {
      if (!uuid(b.id)) return responder(res, 400, { erro: 'Pedido inválido.' });
      const c = b.campos || {};
      const campos = { atualizado: agora };
      for (const k of ['estado', 'etapa', 'log', 'resultado', 'erro']) if (k in c) campos[k] = c[k];
      await db(`brendo_pedidos?id=eq.${b.id}`, { metodo: 'PATCH', corpo: campos });
      return responder(res, 200, { ok: true });
    }
    if (b.acao === 'ideia') {
      await db('brendo_ideias', { metodo: 'POST', corpo: { id: String(b.id), data: b.data || agora, pedido: b.pedido ?? null, resposta: b.resposta ?? null }, prefer: 'resolution=merge-duplicates' });
      return responder(res, 200, { ok: true });
    }
    if (b.acao === 'upload-url') {
      // O PC manda prévias e vídeos para baixar.
      if (!caminhoValido(b.caminho, ['previas', 'videos'])) return responder(res, 400, { erro: 'Caminho inválido.' });
      return responder(res, 200, { url: await urlEnvio(b.caminho) });
    }
    if (b.acao === 'download-url') {
      // O PC pega as fotos que o Brendo mandou pelo celular.
      if (!caminhoValido(b.caminho, ['envios'])) return responder(res, 400, { erro: 'Caminho inválido.' });
      return responder(res, 200, { url: await urlLeitura(b.caminho, { segundos: 600 }) });
    }
    if (b.acao === 'limpar') {
      const apagados = (await limparVelhos('videos', 48)) + (await limparVelhos('envios', 48)) + (await limparVelhos('previas', 24 * 30));
      return responder(res, 200, { apagados });
    }
    if (b.acao === 'miniatura') {
      // Imagem parada pequena (JPEG em base64) para reconhecer o vídeo no site. Guardada em brendo_estado com id "mini:<id>".
      const id = String(b.id || '');
      if (!/^[mc]-[\w]{8,40}$/.test(id) || typeof b.jpg !== 'string' || b.jpg.length > 300000) return responder(res, 400, { erro: 'Miniatura inválida.' });
      await db('brendo_estado', { metodo: 'POST', corpo: { id: `mini:${id}`, dados: { jpg: b.jpg }, atualizado: agora }, prefer: 'resolution=merge-duplicates' });
      return responder(res, 200, { ok: true });
    }
    if (b.acao === 'miniaturas-ids') {
      const ids = await db('brendo_estado?id=like.mini:*&select=id');
      return responder(res, 200, { ids: ids.map((x) => x.id.slice(5)) });
    }
    if (b.acao === 'ideias-ids') {
      const ids = await db('brendo_ideias?select=id');
      return responder(res, 200, { ids: ids.map((x) => x.id) });
    }
    responder(res, 400, { erro: 'Ação desconhecida.' });
  } catch (e) {
    responder(res, 500, { erro: e.message });
  }
}
