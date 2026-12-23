# Estúdio do Brendo

Pasta de edição dos vídeos de treino do Brendo para o Instagram. Quando ele avisar que colocou mídia nova, pedir um Reel, uma montagem, uma capa ou um ajuste, siga **[agente-brendo/SKILL.md](agente-brendo/SKILL.md)** do começo ao fim. Responda em português, curto.

## Mapa

| Caminho | O que é |
|---|---|
| `editaveis/` | originais do Brendo — **nunca alterar ou apagar** |
| `Abrir estúdio.cmd` → `site/` | **site local** (http://127.0.0.1:4545, só neste PC): escolher/enviar vídeos, descrever o vídeo e a música, a IA dá 3 ideias com opinião, roteiro e legenda do post, "Montar no CapCut" gera prévia + projeto; aba Legendas transcreve e legenda. `site/servidor.mjs` (rotas) + `site/ia.mjs` (chama o Claude Code em modo texto com esta skill) |
| Pastas do PC | "Buscar pasta no PC" acrescenta pastas de vídeos de qualquer lugar do PC (só os arquivos soltos nelas, nada é copiado); "Salvar o vídeo pronto em" copia cada vídeo pronto + capa para a pasta escolhida. Guardado em `.analise/config.json` |
| Gerar com IA local | seção na aba Criar vídeo: foto/vídeo do zero com **ComfyUI** no PC (grátis, padrão http://127.0.0.1:8188), salvo em `editaveis/` ou `comerciais/arquivos/`. Cliente em `lib/comfyui.mjs`, workflows em `comfyui/` (foto SDXL, vídeo Wan; só nós padrão). Config no campo `comfyui` do `%USERPROFILE%\.brendo-estudio.json` ou variáveis `COMFYUI_URL`/`COMFYUI_MODELO_*`. Com o ComfyUI desligado/sem modelo, a página avisa e o resto funciona. Guia: `comfyui/README.md` |
| Aba Comercial | fotos e/ou vídeos (enviados ou escolhidos entre os vídeos do PC; pelo celular até 50 MB cada) + logo + descrição do negócio → a IA escreve o comercial (sem inventar preço/horário/endereço) e o estúdio monta prévia + CapCut; as fotos ganham movimento com zoom e foco. Fotos em `comerciais/arquivos/` |
| `site/ponte.mjs` + `site/vercel/` | **site online** https://agentes-brendo.vercel.app (senha do painel): mesma tela, com miniaturas (240 px) e prévia pequena (360 px) de cada vídeo montado para ver antes de baixar; "Baixar vídeo" faz o PC mandar o vídeo completo (Supabase Storage privado, balde `brendo`, apagado em 2 dias); fotos e vídeos do comercial mandados pelo celular também passam por lá (até 50 MB cada, apagados em 2 dias); pedidos vão para o banco (tabelas `brendo_*` no Supabase "passagens") e o estúdio do PC executa quando está aberto. Os originais da pasta editaveis nunca sobem. Config do PC em `%USERPROFILE%\.brendo-estudio.json` (fora do Git). Publicar: `bash site/publicar-online.sh` |
| GitHub | repositório **público** `paulobrendo97/BrendoMidia` — só código; nunca commitar vídeos, `.analise/`, `publicacoes/` ou segredos. Commits com o e-mail noreply do GitHub |
| `transcrever.py` | transcreve a fala no PC (faster-whisper, modelo em `ferramentas/whisper-modelos`) → `.analise/<hash>/transcricao.json` + `legendas.srt` (rodar com o Python do VectCutAPI) |
| `estudio.mjs` | editor: `listar`, `analisar`, `batidas`, `editar <plano> [--rascunho]`, `conferir`, `auto` |
| `capcut.py` | exporta uma entrega como projeto do CapCut, com efeitos de entrada e a legenda da fala como faixa de legenda (rodar com `ferramentas\VectCutAPI\venv\Scripts\python.exe`) |
| `ferramentas/compor.mjs` | compõe trilha original sem direitos (`--estilo phonk|trap|dark|edm`) |
| `referencias/` | vídeos de referência baixados só para análise de estilo |
| `planos/` | planos de edição em JSON (exemplo: `exemplo-treino-de-perna.json`) |
| `publicacoes/` | entregas prontas (`<titulo>/` com vídeo, capa, `publicacao.txt`, `plano.json`, `previa.jpg`); `.rascunhos/` = tentativas |
| `.analise/` | folhas de contato e análise de movimento de cada mídia |
| `marca.json` | cores, fontes, look padrão, músicas por clima |
| `estilo.md` | o que o Brendo aprovou/recusou — ler antes de editar, atualizar depois do retorno dele |
| `musicas/` | trilhas com licença livre para embutir no vídeo |
| `ferramentas/` | FFmpeg portátil, fontes (OFL), `legado/Editar.ps1` (editor antigo) |

Requisitos: Node 22+ (sem dependências npm). Tudo roda local.

## Notas para agentes

- **Runway removido** (dezembro de 2026, a pedido do Brendo): não reintroduzir. Geração de foto/vídeo é local, via ComfyUI. Planos antigos com campo `runway` continuam montando (campo limpo na validação; fotos usam zoom/foco).
- **ComfyUI:** `comfyui/foto.json` usa o checkpoint placeholder `MODELO_IMAGEM.safetensors`; troque pelo modelo real via `modeloImagem` em `%USERPROFILE%\.brendo-estudio.json` ou variáveis `COMFYUI_*` (guia em `comfyui/README.md`).
- **Antes de commitar** (não há testes automatizados): `node --check` em todos os `.mjs`/`.js` fora de `node_modules` e `python -m py_compile capcut.py transcrever.py`.
