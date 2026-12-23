# Estúdio do Brendo

Estúdio que transforma gravações de academia em Reels prontos para o Instagram, com o **CapCut** como editor final.

- **Site local** (`Abrir estúdio.cmd` → http://127.0.0.1:4545): escolhe os vídeos do PC, você descreve o vídeo e a música, a IA assiste aos vídeos e dá 3 ideias com nota, prós e riscos, roteiro, música e legenda do post. "Montar no CapCut" gera uma prévia e o projeto já montado no CapCut (cortes, textos, efeitos, legendas e música).
- **Legendas**: transcreve a fala de um vídeo ou áudio no próprio PC (faster-whisper), permite corrigir o texto, baixar o `.srt` e montar o vídeo com legenda no estilo Reels (a palavra falada acende).
- **Pastas do PC**: "Buscar pasta no PC" mostra os vídeos de qualquer pasta (sem copiar nada) e "Salvar o vídeo pronto em" manda uma cópia de cada vídeo pronto para a pasta que você escolher.
- **Gerar com IA local (ComfyUI)**: cria foto ou vídeo do zero no próprio PC, grátis, com o [ComfyUI](https://www.comfy.org/download) rodando local (padrão http://127.0.0.1:8188). O arquivo gerado cai em `editaveis/` ou `comerciais/arquivos/` e entra no fluxo normal. Instalação, modelos (SDXL para foto, Wan para vídeo) e configuração: veja [comfyui/README.md](comfyui/README.md). Com o ComfyUI desligado, o resto do estúdio funciona igual.
- **Comercial com foto ou vídeo**: mande fotos ou vídeos de um produto, pessoa ou loja (ou escolha entre os vídeos do PC), a logo e a descrição do negócio (valores, horários, endereço, contato). A IA olha as fotos e monta um comercial com textos, logo, cores da marca e música; nunca inventa preço, horário ou endereço.
- **Site online** (Vercel, com senha): mesma tela, com uma miniatura pequena de cada vídeo para reconhecer e uma prévia pequena de cada vídeo montado para ver antes de baixar. "Baixar vídeo" faz o PC mandar o vídeo completo (armazenamento privado, apagado em 2 dias). Os pedidos ficam num banco e o PC executa quando o estúdio está aberto. **Os vídeos originais nunca saem do PC** (para não mandar nem as miniaturas, ponha `"miniaturas": false` no `.brendo-estudio.json`).

## Como funciona

```
editaveis/ (vídeos) ─► estudio.mjs (análise, cortes na batida, textos, cor) ─► prévia .mp4
                         │                                                   └► capcut.py ─► projeto no CapCut
site/servidor.mjs ───────┤ site/ia.mjs (Claude Code lê a skill + folhas de contato → ideias e plano)
                         └ transcrever.py (fala → palavras com tempo → legendas)
site/ponte.mjs ◄──► Vercel /api/ponte ◄──► banco ◄──► /api/painel ◄──► página online
```

| Arquivo | O que faz |
|---|---|
| `estudio.mjs` | editor em linha de comando: `listar`, `analisar`, `batidas`, `editar <plano> [--rascunho]`, `conferir`, `auto` |
| `capcut.py` | transforma uma entrega em projeto do CapCut (via [VectCutAPI](https://github.com/sun-guannan/VectCutAPI)) |
| `transcrever.py` | transcrição local com faster-whisper (modelo `small`, baixado uma vez) |
| `ferramentas/compor.mjs` | compõe trilhas originais sem direitos (phonk, trap, dark, edm) |
| `site/` | site local, ponte com o online e o código da Vercel (`site/vercel/`) |
| `agente-brendo/SKILL.md` | instruções do agente: direção criativa, formato do plano, regras |
| `lib/comfyui.mjs` + `comfyui/` | geração local de foto/vídeo com ComfyUI: cliente da API local + workflows (foto SDXL, vídeo Wan) |

## Instalar num PC Windows

Precisa de Node 22+, Git, Python 3.12, CapCut e (para as ideias) o Claude Code instalado e logado.

```powershell
powershell -ExecutionPolicy Bypass -File instalar.ps1
```

Depois, dois cliques em **Abrir estúdio.cmd**. Os vídeos vão em `editaveis/` (ou pelo botão "Do computador" no site).

## Site online (opcional)

1. Banco: tabelas `brendo_estado`, `brendo_pedidos` e `brendo_ideias` num Supabase, com RLS ligado e sem acesso para `anon`.
2. Variáveis na Vercel: `SENHA_PAINEL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ESTUDIO_TOKEN`.
3. No PC, `%USERPROFILE%\.brendo-estudio.json` (fora do repositório): `{"url": "https://<seu-site>.vercel.app", "token": "<ESTUDIO_TOKEN>"}`.
4. Publicar: `bash site/publicar-online.sh`.

Nenhum vídeo, transcrição, entrega ou segredo vai para este repositório (veja `.gitignore`).

## Licenças

Fontes Anton e Barlow Condensed: SIL Open Font License. VectCutAPI: Apache-2.0 (baixado à parte pelo `instalar.ps1`).
