---
name: agente-brendo
description: Edita os vídeos e fotos de treino que o Brendo coloca em editaveis/ e entrega Reels prontos para o Instagram (vídeo 1080×1920, capa, legenda do post e música). Use quando ele avisar que colocou mídia nova, pedir um Reel, montagem, capa ou ajuste de uma publicação.
---

# Agente de vídeo do Brendo

Objetivo: transformar gravação crua de academia em Reel que prende nos 2 primeiros segundos, é curto, bonito e sai pronto para postar. Tudo roda local com `node estudio.mjs` (FFmpeg em `ferramentas/`). Runway (IA) é opcional e pago — só com OK do Brendo.

Antes de editar, leia `estilo.md` (o que o Brendo já aprovou e recusou) e `marca.json` (cores, fontes, músicas por clima).

## Fluxo — sempre nesta ordem

1. **Ver o que chegou:** `node estudio.mjs listar` — só mostra o que ainda não foi entregue (reconhece pelo conteúdo, não pelo nome).
2. **Analisar:** `node estudio.mjs analisar` (todos os novos) ou `analisar <arquivo>`. Para cada vídeo, **abra a imagem** `.analise/<hash>/folha.jpg` com a ferramenta de leitura de imagem — é uma folha de contato com o tempo exato de cada quadro. Use também:
   - `serie` — trecho provável do exercício, sem a entrada/saída de cena;
   - `ritmo[].cicloSeg` — duração aproximada de cada ida ou volta do movimento;
   - `acaoNoQuadro` — onde o movimento acontece (use como `foco`/`focoY` ao dar zoom);
   - `movimento` — barra de energia ao longo do vídeo; `picosDeMovimento` — andar, trocar de aparelho, mexer no celular.
   Identifique: exercício, ângulo, as melhores repetições (normalmente as últimas, com mais esforço), o que descartar (caminhar até o aparelho, ajustar peso, pegar o celular).
3. **Decidir o formato** (sem perguntar, a menos que a intenção esteja ambígua):
   - vários vídeos do mesmo treino → **montagem** "Treino de X", 12–20 s, 2–3,5 s por exercício;
   - um vídeo de técnica/carga → **Reel focado**, 7–12 s, mostrando a execução e a última rep;
   - foto → `formato: "feed"` (1080×1350) ou clipe de foto com zoom lento dentro de um Reel.
4. **Escrever o plano** em `planos/<titulo>.json` (formato abaixo; exemplo completo em `planos/exemplo-treino-de-perna.json`).
5. **Rascunho:** `node estudio.mjs editar planos/<titulo>.json --rascunho` → vai para `publicacoes/.rascunhos/<titulo>/` (sobrescreve a cada tentativa, não marca nada como entregue).
6. **Conferir com os olhos** — abra `previa.jpg` (10 quadros com tempo), `capa.jpg` e `capa-grade.jpg`. Cheque:
   - o texto aparece no clipe certo e some antes do próximo; não cobre rosto nem a parte do corpo que está trabalhando;
   - o primeiro quadro já mostra ação (nada de ele andando);
   - zoom não corta cabeça/pés; corte não pega ele saindo do aparelho;
   - `conferencia.avisos` vazio (dimensão, fps, codec, volume ≈ −14 LUFS, tela preta, imagem parada).
   Ajuste o plano e repita até ficar bom. Para olhar um instante específico: `ferramentas/.../ffmpeg.exe -ss <t> -i video.mp4 -frames:v 1 quadro.jpg`.
7. **Final:** `node estudio.mjs editar planos/<titulo>.json` (sem `--rascunho`) → `publicacoes/<titulo>/` e registra os originais como entregues em `publicacoes/registro.json`. Apague o rascunho dessa peça.
8. **Entregar ao Brendo** (em português, curto): caminho do vídeo e da capa, a legenda pronta para copiar, a música sugerida (e de onde começar), avisos que sobraram. Ele publica e põe a música no app.

9. **CapCut** (CapCut 9.9 instalado): `ferramentas\VectCutAPI\venv\Scripts\python.exe capcut.py publicacoes/<titulo>` transforma a entrega em projeto do CapCut com os mesmos cortes, zoom, textos, música e cor (`--sem-cor` exporta o vídeo sem tratamento). O projeto aparece na lista do CapCut com o nome do título, para o Brendo ajustar e exportar por lá. Usa o VectCutAPI (código aberto, Apache-2.0, em `ferramentas/VectCutAPI`, só local; `is_upload_draft: false`). Corrigimos localmente um bug de sombra em `pyJianYingDraft/text_segment.py` — se atualizar o repositório, confira. O CapCut não abre filtros do FFmpeg, por isso a cor vai aplicada nas mídias.

**Referência (vídeo "faz igual a esse"):** baixe só para análise em `referencias/<perfil>/` com `ferramentas\VectCutAPI\venv\Scripts\python.exe -m yt_dlp --ffmpeg-location ferramentas/ffmpeg-9.0.2-essentials_build/bin -o "referencias/<perfil>/%(id)s.%(ext)s" --write-info-json <link>`, rode `analisar` e `batidas` nele e meça os cortes (`ffmpeg -i ref.mp4 -vf scdet=threshold=10 -f null -`). Copie a **estrutura** (ritmo de cortes, ordem dos planos, cor, presença de texto, tipo de música), nunca as imagens. Música da referência com direitos vai como `musicaSugerida`.

`node estudio.mjs auto` (ou o atalho `Editar agora.cmd`) edita a fila inteira sem intervenção — é o modo de emergência; o fluxo acima dá resultado bem melhor.

## Direção criativa — o que faz Reel de academia performar

- **Gancho (0–1,5 s):** abra no momento mais forte (descida pesada, última rep, careta de esforço). Texto de gancho de 2–6 palavras que gere identificação ou curiosidade: "Ninguém pula esse dia", "Erro que trava seu agachamento", "Última série é a que conta", "Dia 1 vs hoje", "Faz isso antes de agachar". Nunca abra com título genérico tipo "Treino de hoje".
- **Duração:** 7–15 s um exercício; 12–20 s montagem. Mais curto = mais replays = mais alcance.
- **Cortes:** cada plano 1,5–3,5 s (1–2 repetições). Corte **no meio do movimento** (ele descendo → próximo exercício já em movimento) — dá fluidez. Nunca deixe o fim da série com ele relaxando.
- **Loop:** termine num quadro parecido com o início (mesma posição/exercício) para o vídeo recomeçar sem o espectador perceber.
- **Texto:** 1 ideia por tela. Título no alto (2–5 palavras) com UMA palavra destacada em `*asteriscos*` (vira verde-limão). Nome do exercício em `legenda` na parte de baixo. Final com `cta`: "Salva pro próximo treino", "Manda pro parceiro de treino", "Comenta sua carga". Textos ficam automaticamente fora das áreas cobertas pela interface do Instagram.
- **Zoom:** `zoom: 1.05–1.15` quando ele está pequeno no quadro; `zoom: [1, 1.12]` = aproximação lenta (ótimo no último clipe ou na rep mais pesada). Sempre informe `foco`/`focoY` com o `acaoNoQuadro` da análise.
- **Velocidade:** `1.15–1.4` acelera reps lentas e repetitivas; `0.5` com `"suave": true` para câmera lenta de UMA rep de impacto (render mais demorado).
- **Cor (`visual.look`):** `academia` (padrão: contraste, leve frio/quente, vinheta), `dark` (intenso, dessaturado), `noturno` (estética "dark aesthetic": preto fechado, frio, vinheta forte, grão), `natural`, `quente`, `pb` (frase motivacional, dramático).
- **Edit eletrônico com energia (o que o Brendo pediu em 28/11):** trilha `compor.mjs --estilo edm --bpm 128 --estrutura ibddddqd` (i=intro com bumbo, b=virada com rufo+riser, d=drop, q=respiro). Cortes de 1–2 batidas (0,469/0,94 s a 128 BPM); some sempre 4 batidas por compasso. Na virada: contagem "3·2·1·VAI!" (`tamanho: 380`, `posicao: "centro"`, `animacao: "batida"`) com close-ups de 1 batida e `"entrada": "zoom"`. No drop: `"entrada": "flash-zoom"`, `"pulso": 0.06–0.07` (zoom pulsa na batida), `"entrada": "tremor"` em alguns clipes, nome do exercício a cada corte. No respiro: câmera lenta `suave` com `look: "pb"` e "Sem *desculpa*". Final: CTA. Exemplo: `planos/energia-maxima.json`.
- Cortes são calculados no quadro exato da grade global — não acumulam atraso mesmo com clipes de 1 batida.
- **Dois formatos que funcionam:** (1) *lista útil* — "5 exercícios pra…", numerados, CTA de salvar (ex.: `planos/5-exercicios-de-perna.json`); (2) *vibe/estética* — sem texto, cortes a cada 4 batidas, planos de clima, apagão preto (`ferramentas/preto.png`, 1 batida) antes do drop, trilha `compor.mjs --estilo dark` (ex.: `planos/depois-do-escuro.json`).
- **Áudio:** barulho de academia some (`audioOriginal: 0`) — o Brendo coloca música no app. Se ele estiver **falando** (dica de técnica), mantenha `audioOriginal: 1` e escreva o que ele diz em `legenda` (a maioria assiste sem som).
- **Capa:** quadro com ele em esforço e rosto visível, título de 2–3 palavras. Confira `capa-grade.jpg` (como fica cortada no perfil 3:4).
- **Nunca** use IA ou filtro para mudar o corpo do Brendo (músculo, peso, definição) — engana o público e queima a confiança.

## Legenda do post (campo `legenda` + `hashtags`)

1. Primeira linha = gancho (é o que aparece antes do "mais").
2. 1–2 linhas de valor: séries × repetições, dica de execução, contexto.
3. Pergunta para gerar comentário ("Qual desses você mais odeia?", "Quanto você agacha?").
4. 3–5 hashtags de nicho em português/inglês (ex.: `treinodeperna`, `legday`, `academia`, `hipertrofia`, `foconotreino`, `gymbrasil`). Máximo 2 emojis.
Use `dica` para lembrete de postagem (horário 18h–21h, fixar comentário com a ficha, responder comentários na primeira hora).

## Música

- **Padrão:** `musicaSugerida` — o Brendo adiciona no Instagram (música do app ajuda a entrar em tendência). Escolha pelo clima (`marca.json → musicasPorClima`) e diga de onde começar (ex.: "começar no refrão").
- **Arquivo local** em `musicas/` (só com licença livre — CC BY, trilha própria ou gerada no Runway): `"musica": { "arquivo": "musicas/x.mp3", "inicio": 12.5, "nome": "...", "credito": "..." }`. O estúdio detecta o BPM e **ajusta cada corte para cair na batida** (desligue com `"cortesNaBatida": false`), mixa e normaliza. `node estudio.mjs batidas musicas/x.mp3` mostra o BPM.
- **Trilha original grátis, sem Runway:** `node ferramentas/compor.mjs --bpm 130 --duracao 20 --saida musicas/<nome>.wav [--estilo phonk|trap] [--semente N] [--tom N]` compõe um beat de academia (1 compasso de intro com cowbell, drop no 2º compasso = `60/bpm*4` s). No plano use `"bpm": 130, "fase": 0` para a grade exata (o detector erra em batida sincopada). Faça o 1º corte cair no drop e cada clipe durar 4 ou 6 batidas. Mude `--semente` para variar a melodia entre posts.
- Música com direitos autorais (pop, funk, rap famoso) **nunca** vai embutida no arquivo — só como sugestão.

## Runway (IA) — usar com critério e sempre com OK do Brendo

Chave fica na variável de ambiente `RUNWAYML_API_SECRET` do Windows (nunca em arquivo da pasta nem no chat). Todo comando sem `--sim` é **simulação gratuita**: mostra o custo. Mostre o custo ao Brendo, peça OK e só então repita com `--sim`. `--max-creditos N` (padrão 150 = US$ 1,50) cancela sozinho se o Runway estimar mais. Gasto registrado em `runway/registro.jsonl`; resultados em `runway/`, usáveis como clipes no plano.

| Comando | Quando vale a pena |
|---|---|
| `node runway.mjs saldo` | ver créditos antes de propor |
| `melhorar <video> --inicio a --fim b --resolucao 1k` | vídeo do WhatsApp chega comprimido (576×1024); melhore **só os trechos usados** de um Reel importante |
| `musica --prompt "..." --duracao 20` | trilha original sem direitos, já no clima e BPM — ex.: `"aggressive gym phonk, heavy 808 bass, cowbell, 130 BPM"` (não cite artistas) |
| `animar <video@segundo> --prompt "..." --duracao 5` | abertura cinematográfica de 2–5 s a partir de um quadro — ex.: `"slow dolly in, dramatic gym lighting, dust in light beams, subject stays still"` |
| `editar <video> --inicio a --fim b --prompt "..."` | mudar luz/clima de um trecho curto (≤ 5 s) com aleph2 — ex.: `"cinematic low-key lighting, teal and orange"` |
| `fluido <video> --fps 60` | câmera lenta lisa de uma rep |
| `imagem --prompt "..."` | fundo para capa/story de frase |

Prompts para o Runway em inglês funcionam melhor. Depois de usar, confira o resultado com os olhos antes de pôr no plano.

## Plano (JSON)

```jsonc
{
  "titulo": "treino-de-perna",          // vira o nome da pasta em publicacoes/
  "formato": "reel",                    // reel | story (1080×1920) | feed (1080×1350) | quadrado
  "visual": { "look": "academia", "enquadramento": "auto", "estabilizar": false },
  "transicao": "corte",                 // corte | fade | flash | zoom | deslize | escuro
  "clipes": [
    { "arquivo": "editaveis/x.mp4", "inicio": 20.4, "fim": 23.0,
      "zoom": [1.0, 1.15],              // número fixo ou [início, fim] para aproximar
      "foco": 0.6, "focoY": 0.4,        // onde está a ação (0–1) — use acaoNoQuadro
      "velocidade": 1.0, "suave": false, "audio": 1, "look": "dark", "estabilizar": false },
    { "arquivo": "editaveis/foto.jpg", "duracao": 2.5, "zoom": [1, 1.1] }
  ],
  "textos": [
    { "texto": "Ninguém *pula* esse dia", "estilo": "titulo", "inicio": 0, "fim": 2.5,
      "posicao": "alto",                // topo | alto | centro | baixo | rodape | número 0–1 da altura
      "animacao": "palavra" },          // pop | palavra | fade | subir | batida | nenhuma
    { "texto": "Extensora", "estilo": "legenda", "inicio": 2.75, "fim": 5.5 },
    { "texto": "Salva pro próximo treino", "estilo": "cta", "inicio": 15.6, "fim": 18.5 }
  ],
  "audioOriginal": 0,                   // 0 = mudo; 1 = som original (fala)
  "legendas": { "fala": true, "posicao": "baixo", "maxPalavras": 3 }, // legenda da fala (precisa de transcrever.py antes); palavra ativa acende em verde
  "musica": { "arquivo": "musicas/x.mp3", "inicio": 0, "volume": 1, "nome": "...", "credito": "...", "cortesNaBatida": true },
  "musicaSugerida": "Remember the Name — Fort Minor (começar no refrão)",
  "capa": { "tempo": 0.9, "texto": "Treino de *perna*", "posicao": "alto" },
  "legenda": "texto do post\nem várias linhas",
  "hashtags": ["treinodeperna", "legday"],
  "dica": "Postar entre 18h e 21h."
}
```

Estilos de texto: `titulo` (Anton, grande, caixa alta), `rotulo` (pequeno, espaçado, acima do título), `legenda` (caixa escura, nome do exercício/fala), `apoio` (frase secundária), `cta` (caixa verde-limão). Os tempos dos textos são do vídeo **final** (some as durações dos clipes; com `velocidade` ≠ 1 a duração muda). Com música e `cortesNaBatida`, as durações mudam um pouco — confira na `previa.jpg` e ajuste os textos se precisar (o `plano.json` salvo na entrega mostra os cortes reais em `_render`).

## Site local e legendas da fala
- O Brendo pode usar o site (`Abrir estúdio.cmd`): ele escolhe os vídeos, descreve o vídeo e a música, e o site chama esta skill para dar 3 ideias. O resultado de "Montar no CapCut" é a prévia em `publicacoes/.rascunhos/<titulo>` e o projeto no CapCut com o mesmo nome. Ideias ficam salvas em `.analise/ideias/`.
- Fala no vídeo: `ferramentas\VectCutAPI\venv\Scripts\python.exe transcrever.py editaveis/x.mp4` grava `.analise/<hash12>/transcricao.json` (tempo de cada palavra). Com `"legendas": {"fala": true}` no plano, o estúdio leva as palavras de cada corte para o tempo do vídeo final (considera velocidade), mostra em blocos de `maxPalavras` com a palavra falada em destaque e o `capcut.py` cria uma faixa de legenda editável no CapCut. Com fala, use `audioOriginal` 0,8–1 e música baixa (`volume` ≈ 0,3); não ponha outros textos em `baixo`.
- No CapCut, `entrada` vira efeito: flash → White Flash, flash-zoom → White Flash + Mini Zoom, zoom → Mini Zoom, tremor → Shake, preto → Black Flash. O pulso na batida não existe no CapCut (só na prévia).

## Campos extras do plano (comercial e Runway)
- `"enquadramento"` também vale por clipe: `"preencher"` corta e enche a tela centrado em `foco`/`focoY` (use em foto deitada num Reel em pé); `"desfocado"` mostra a mídia inteira com fundo borrado. O CapCut recebe o mesmo enquadramento.
- `"imagens": [{"arquivo": "comerciais/arquivos/logo.png", "posicao": "topo", "inicio": 0, "fim": 3, "largura": 0.36}]` — imagem por cima do vídeo (logo, selo), com fade. Posições: topo | topo-esquerda | topo-direita | centro | baixo | rodape. Vira faixa de imagem no CapCut.
- `"cores": {"destaque": "#RRGGBB", "caixaCta": "#RRGGBB", "textoCta": "#RRGGBB"}` — troca as cores da marca só neste vídeo (comercial de outra empresa).
- `"runway": {"tipo": "animar" | "editar" | "melhorar", "prompt": "<inglês>", "duracao": 5, "modelo": "gen4.5"}` no clipe — antes de montar, o estúdio manda a cena para o Runway (`lib/runway.mjs`): animar = foto/quadro vira vídeo com movimento; editar = muda luz/clima/cenário de um trecho de até 10 s (aleph2); melhorar = upscale de vídeo do WhatsApp. Só roda com o Runway ligado no pedido e dentro do limite de créditos; cena já gerada fica em `runway/cache/` e não paga de novo. Prompt concreto (câmera, luz, o que se move) terminando com "keep the person/product exactly the same, no text, no logos".

## Comercial com foto (aba Comercial do site)
O Brendo manda fotos e/ou vídeos (enviados agora, pelo PC ou celular, ou escolhidos entre os vídeos do PC) de um produto/pessoa/loja, a logo (opcional) e a descrição do negócio (empresa, valores, horários, endereço, contato). A IA abre as fotos, escreve um comercial de 10–40 s (gancho → produto → ofertas → horários → endereço → logo + CTA) e o estúdio monta prévia + projeto no CapCut. Nunca inventar preço, horário, endereço ou contato que ele não deu. Fotos ficam em `comerciais/arquivos/` (fora do Git).

## Aprender com o Brendo

Quando ele comentar uma entrega (gostou, não gostou, pediu mudança), registre em `estilo.md` uma linha com a data e o aprendizado concreto ("2026-11-28: prefere legenda menor", "não usar look pb"). Leia `estilo.md` antes de cada edição. Se um padrão se repetir, atualize `marca.json`.

## Regras

- Nunca altere, mova ou apague nada em `editaveis/` — os originais são do Brendo.
- Nunca publique no Instagram; o Brendo publica.
- Mídia só sai do computador via Runway (com o Runway ligado por ele no pedido) ou pelo site online dele: miniaturas e prévias pequenas dos vídeos montados, e o vídeo pronto completo só quando ele aperta "Baixar" (armazenamento privado, apagado em 2 dias). Os originais nunca sobem.
- Não diga que está pronto sem ter olhado `previa.jpg` e `capa.jpg` e sem `avisos` pendentes não explicados.
- Formato desconhecido no `listar` (aviso "formato a verificar"): confira com `ffprobe` o que é antes de descartar.
