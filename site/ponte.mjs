// Ponte com o site online (Vercel). Roda dentro do servidor do estúdio, no PC.
// • a cada 20 s manda um retrato do PC (lista de vídeos só com nome/duração, entregas, transcrições em texto);
// • a cada 4 s pega um pedido feito no site, executa aqui (IA, transcrição, CapCut) e devolve o andamento.
// Vídeos e imagens nunca saem do PC.
// Configuração (fora do repositório): %USERPROFILE%\.brendo-estudio.json → {"url": "https://...vercel.app", "token": "..."}
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CONFIG = path.join(os.homedir(), '.brendo-estudio.json');
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

export function iniciarPonte({ executar, retrato, ideiasLocais }) {
  if (!fs.existsSync(CONFIG)) {
    console.log(`Site online: desligado (falta ${CONFIG}).`);
    return;
  }
  const { url, token } = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
  const chamar = async (corpo) => {
    const r = await fetch(`${url.replace(/\/$/, '')}/api/ponte`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo), signal: AbortSignal.timeout(25000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || `HTTP ${r.status}`);
    return j;
  };

  let ocupado = false, ultimoRetrato = 0, conectado = null;
  const enviarRetrato = async () => { await chamar({ acao: 'estado', dados: retrato() }); ultimoRetrato = Date.now(); };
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
        await atualizar(t.estado === 'pronto'
          ? { estado: 'pronto', etapa: 'pronto', log: t.log.slice(-12), resultado: t.resultado ?? null }
          : { estado: 'erro', erro: t.erro, log: t.log.slice(-12) });
      } else {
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
}
