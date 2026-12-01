// Pede senha para abrir qualquer página deste projeto (Basic Auth, senha em SENHA_PAINEL na Vercel).
// Exceção: /api/ponte, que é só do PC do estúdio e confere o próprio token (ESTUDIO_TOKEN).
export const config = { matcher: '/((?!api/ponte).*)' };

export default function middleware(request) {
  const senha = process.env.SENHA_PAINEL;
  const auth = request.headers.get('authorization') || '';
  if (senha && auth.startsWith('Basic ')) {
    try {
      const txt = atob(auth.slice(6));
      if (txt.slice(txt.indexOf(':') + 1) === senha) return;
    } catch {}
  }
  return new Response('Senha necessária.', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="Agentes", charset="UTF-8"', 'Cache-Control': 'no-store' },
  });
}
