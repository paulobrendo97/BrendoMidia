# Estúdio do Brendo

Pasta de edição dos vídeos de treino do Brendo para o Instagram. Quando ele avisar que colocou mídia nova, pedir um Reel, uma montagem, uma capa ou um ajuste, siga **[agente-brendo/SKILL.md](agente-brendo/SKILL.md)** do começo ao fim. Responda em português, curto.

## Mapa

| Caminho | O que é |
|---|---|
| `editaveis/` | originais do Brendo — **nunca alterar ou apagar** |
| `Abrir estúdio.cmd` → `site/` | **site local** (http://127.0.0.1:4545, só neste PC): escolher/enviar vídeos, descrever o vídeo e a música, a IA dá 3 ideias com opinião, roteiro e legenda do post, "Montar no CapCut" gera prévia + projeto; aba Legendas transcreve e legenda. `site/servidor.mjs` (rotas) + `site/ia.mjs` (chama o Claude Code em modo texto com esta skill) |
| Pastas do PC | "Buscar pasta no PC" acrescenta pastas de vídeos de qualquer lugar do PC (só os arquivos soltos nelas, nada é copiado); "Salvar o vídeo pronto em" copia cada vídeo pronto + capa para a pasta escolhida. Guardado em `.analise/config.json` |
| Aba Comercial | fotos e/ou vídeos (enviados ou escolhidos entre os vídeos do PC; pelo celular até 50 MB cada) + logo + descrição do negócio → a IA escreve o comercial (sem inventar preço/horário/endereço) e o estúdio monta prévia + CapCut; com Runway ligado, as fotos viram vídeo (gen4.5). Fotos em `comerciais/arquivos/` |
| `lib/runway.mjs` | Runway dentro do estúdio: cenas com `"runway"` no plano passam pela IA antes da montagem (animar/editar/melhorar), com limite de créditos e cache em `runway/cache/`. Chave na variável de usuário `RUNWAYML_API_SECRET` (o estúdio lê sozinho) |
| `site/ponte.mjs` + `site/vercel/` | **site online** https://agentes-brendo.vercel.app (senha do painel): mesma tela, com miniaturas (240 px) e prévia pequena (360 px) de cada vídeo montado para ver antes de baixar; "Baixar vídeo" faz o PC mandar o vídeo completo (Supabase Storage privado, balde `brendo`, apagado em 2 dias); fotos e vídeos do comercial mandados pelo celular também passam por lá (até 50 MB cada, apagados em 2 dias); pedidos vão para o banco (tabelas `brendo_*` no Supabase "passagens") e o estúdio do PC executa quando está aberto. Os originais da pasta editaveis nunca sobem. Config do PC em `%USERPROFILE%\.brendo-estudio.json` (fora do Git). Publicar: `bash site/publicar-online.sh` |
| GitHub | repositório **público** `paulobrendo97/BrendoMidia` — só código; nunca commitar vídeos, `.analise/`, `publicacoes/` ou segredos. Commits com o e-mail noreply do GitHub |
| `transcrever.py` | transcreve a fala no PC (faster-whisper, modelo em `ferramentas/whisper-modelos`) → `.analise/<hash>/transcricao.json` + `legendas.srt` (rodar com o Python do VectCutAPI) |
| `estudio.mjs` | editor: `listar`, `analisar`, `batidas`, `editar <plano> [--rascunho]`, `conferir`, `auto` |
| `capcut.py` | exporta uma entrega como projeto do CapCut, com efeitos de entrada e a legenda da fala como faixa de legenda (rodar com `ferramentas\VectCutAPI\venv\Scripts\python.exe`) |
| `ferramentas/compor.mjs` | compõe trilha original sem direitos (`--estilo phonk|trap|dark|edm`) |
| `referencias/` | vídeos de referência baixados só para análise de estilo |
| `runway.mjs` | IA do Runway (pago, só com OK do Brendo; sem `--sim` é só simulação) |
| `planos/` | planos de edição em JSON (exemplo: `exemplo-treino-de-perna.json`) |
| `publicacoes/` | entregas prontas (`<titulo>/` com vídeo, capa, `publicacao.txt`, `plano.json`, `previa.jpg`); `.rascunhos/` = tentativas |
| `.analise/` | folhas de contato e análise de movimento de cada mídia |
| `marca.json` | cores, fontes, look padrão, músicas por clima |
| `estilo.md` | o que o Brendo aprovou/recusou — ler antes de editar, atualizar depois do retorno dele |
| `musicas/` | trilhas com licença livre para embutir no vídeo |
| `ferramentas/` | FFmpeg portátil, fontes (OFL), `legado/Editar.ps1` (editor antigo) |

Requisitos: Node 22+ (`npm install` instala o SDK do Runway). Tudo roda local, exceto os comandos do Runway.
