// Ponte com o site online (Vercel). Roda dentro do servidor do estúdio, no PC.
// • a cada 20 s manda um retrato do PC (lista de vídeos só com nome/duração, entregas, transcrições em texto);
// • a cada 4 s pega um pedido feito no site, executa aqui (IA, transcrição, CapCut) e devolve o andamento.
// • manda uma miniatura pequena (240 px, uma imagem parada) de cada vídeo, para reconhecer no celular;
// • manda uma prévia pequena (360 px) de cada vídeo montado, para ver antes de baixar.
// Os vídeos originais nunca saem do PC. O vídeo pronto completo só sobe quando pedem "Baixar" no site
// (armazenamento privado, apagado sozinho em 2 dias).
// Configuração (fora do repositório): %USERPROFILE%\.brendo-estudio.json → {"url": "https://...vercel.app", "token": "..."}
// Para não mandar miniaturas: acrescente "miniaturas": false nesse arquivo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CONFIG = path.join(os.homedir(), '.brendo-estudio.json');
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

export function iniciarPonte({ executar, retrato, ideiasLocais, miniaturaOnline }) {
  if (!fs.existsSync(CONFIG)) {
    console.log(`Site online: desligado (falta ${CONFIG}).`);
    return;
  }
  const { url, token, miniaturas = true } = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
  const chamar = async (corpo) => {
    const r = await fetch(`${url.replace(/\/$/, '')}/api/ponte`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo), signal: AbortSignal.timeout(25000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || `HTTP ${r.status}`);
    return j;
  };

  let ocupado = false, ultimoRetrato = 0, conectado = null, ultimaLimpeza = 0;
  let ultimo = null;
  const enviarRetrato = async () => { ultimo = retrato(); await chamar({ acao: 'estado', dados: ultimo }); ultimoRetrato = Date.now(); };

  // Miniaturas: manda só as que o site ainda não tem, poucas por vez, sem atrapalhar os pedidos.
  let noSite = null, mandando = false;
  const falharam = new Set();
  async function enviarMiniaturas() {
    if (!miniaturas || !miniaturaOnline || mandando || !ultimo) return;
    mandando = true;
    try {
      if (!noSite) noSite = new Set((await chamar({ acao: 'miniaturas-ids' })).ids);
      const faltam = [...ultimo.midias, ...ultimo.entregas].map((x) => x.mini).filter((id) => id && !noSite.has(id) && !falharam.has(id));
      for (const id of faltam.slice(0, 8)) {
        let jpg = null;
        try { jpg = miniaturaOnline(id); } catch {}
        if (!jpg) { falharam.add(id); continue; }
        await chamar({ acao: 'miniatura', id, jpg });
        noSite.add(id);
      }
    } finally { mandando = false; }
  }
  const sincronizarIdeias = async () => {
    const { ids } = await chamar({ acao: 'ideias-ids' });
    for (const i of ideiasLocais()) if (!ids.includes(i.id)) await chamar({ acao: 'ideia', ...i });
  };

  async function atender(p) {
    console.log(`[online] pedido "${p.tipo}" recebido do site`);
    const atualizar = (campos) => chamar({ acao: 'atualizar', id: p.id, campos }).catch((e) => console.log(`[online] não consegui atualizar: ${e.message}`));
    try {
      const r = await executar(p.tipo, p.dados || {});
      if (r.tarefa) {
        const t = r.tarefa;
        let sinal = '';
        while (t.estado === 'rodando') {
          const agora = `${t.etapa}|${t.log.length}`;
          if (agora !== sinal) { sinal = agora; await atualizar({ etapa: t.etapa, log: t.log.slice(-12) }); }
          await esperar(2000);
        }
        let resultado = t.resultado ?? null;
        if (t.estado === 'pronto' && r.depois) {
          await atualizar({ etapa: 'mandando a prévia pequena para o site', log: t.log.slice(-12) });
          resultado = await r.depois(resultado).catch(() => resultado);
        }
        await atualizar(t.estado === 'pronto'
          ? { estado: 'pronto', etapa: 'pronto', log: t.log.slice(-12), resultado }
          : { estado: 'erro', erro: t.erro, log: t.log.slice(-12) });
      } else {
        // Pedido rápido (pastas, configuração): atualiza a lista antes de responder, para o site já ver a mudança.
        await enviarRetrato().catch(() => {});
        await atualizar({ estado: 'pronto', etapa: 'pronto', resultado: r.resultado ?? null });
      }
    } catch (e) {
      await atualizar({ estado: 'erro', erro: e.message });
    }
    await sincronizarIdeias().catch(() => {});
    await enviarRetrato().catch(() => {});
  }

  async function ciclo() {
    try {
      if (Date.now() - ultimoRetrato > 20000) await enviarRetrato();
      if (conectado !== true) {
        console.log(`Site online: conectado (${url}).`);
        conectado = true;
        sincronizarIdeias().catch(() => {});
      }
      enviarMiniaturas().catch((e) => console.log(`[online] miniaturas: ${e.message}`));
      if (Date.now() - ultimaLimpeza > 3600e3) {
        ultimaLimpeza = Date.now();
        chamar({ acao: 'limpar' }).catch(() => {}); // vídeos para baixar e fotos do celular somem depois de 2 dias
      }
      if (!ocupado) {
        const { pedido } = await chamar({ acao: 'pegar' });
        if (pedido) { ocupado = true; atender(pedido).finally(() => { ocupado = false; }); }
      }
    } catch (e) {
      if (conectado !== false) console.log(`Site online: sem conexão (${e.message}). Tento de novo sozinho.`);
      conectado = false;
    }
    setTimeout(ciclo, 4000);
  }
  ciclo();

  // Armazenamento online (privado): prévias pequenas, vídeos que pediram para baixar e fotos mandadas pelo celular.

  return {
    online: () => conectado === true,
    async subir(local, caminho, tipo = 'application/octet-stream') {
      const { url: destino } = await chamar({ acao: 'upload-url', caminho });
      const r = await fetch(destino, { method: 'PUT', headers: { 'Content-Type': tipo, 'x-upsert': 'true' }, body: fs.readFileSync(local), signal: AbortSignal.timeout(10 * 60e3) });
      if (!r.ok) throw new Error(`não consegui mandar para o site (${r.status} ${(await r.text()).slice(0, 160)})`);
      return caminho;
    },
    async baixar(caminho, local) {
      const { url: origem } = await chamar({ acao: 'download-url', caminho });
      const r = await fetch(origem, { signal: AbortSignal.timeout(5 * 60e3) });
      if (!r.ok) throw new Error(`não consegui pegar a foto mandada pelo site (${r.status})`);
      fs.writeFileSync(local, Buffer.from(await r.arrayBuffer()));
      return local;
    },
  };
}
