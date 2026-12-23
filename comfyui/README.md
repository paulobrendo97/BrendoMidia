# Gerar foto e vídeo com IA local (ComfyUI)

O estúdio pode criar fotos e vídeos do zero com o **ComfyUI rodando no seu PC** — grátis,
sem créditos e sem mandar nada para a internet. A foto/vídeo gerado cai em `editaveis/`
(para Reel) ou `comerciais/arquivos/` (para comercial) e entra no fluxo normal do estúdio.

Se o ComfyUI estiver desligado ou sem o modelo, a seção "Gerar com IA local" da página
mostra o problema e o resto do estúdio continua funcionando normalmente.

## 1. Instalar o ComfyUI no Windows

1. Baixe o ComfyUI em https://www.comfy.org/download (instalador para Windows) ou o
   pacote portátil em https://github.com/comfyanonymous/ComfyUI/releases
   (`ComfyUI_windows_portable_nvidia.7z`, para placa NVIDIA).
2. Abra o ComfyUI uma vez e confira que ele responde em http://127.0.0.1:8188
   (é o endereço padrão que o estúdio usa).
3. Deixe o ComfyUI aberto enquanto for gerar pelo estúdio. Placa de vídeo dedicada
   (NVIDIA/AMD) faz muita diferença; sem GPU a geração fica bem lenta.

## 2. Baixar os modelos

Os workflows desta pasta usam só nós padrão do ComfyUI (nenhum nó customizado):

### Foto (`foto.json`) — checkpoint SDXL

- Baixe um checkpoint SDXL (`.safetensors`) — por exemplo o
  `sd_xl_base_1.0.safetensors` oficial, ou outro SDXL que você prefira.
- Coloque em `ComfyUI/models/checkpoints/`.
- Tamanho padrão: 768×1344 (9:16). Dá para gerar até 832×1472 se a GPU aguentar.

### Vídeo (`video.json`) — Wan 2.1 texto→vídeo

São três arquivos (versões leves, pensadas para GPU doméstica):

| Arquivo | Pasta no ComfyUI |
|---|---|
| `wan2.1_t2v_1.3B_bf16.safetensors` (ou um Wan maior/quantizado) | `models/diffusion_models/` |
| `umt5_xxl_fp8_e4m3fn_scaled.safetensors` | `models/text_encoders/` |
| `wan_2.1_vae.safetensors` | `models/vae/` |

Todos estão no repositório oficial `Comfy-Org/Wan_2.1_ComfyUI_repackaged` no Hugging Face.
Tamanho padrão: 480×832 (9:16), 5 segundos a 16 fps. Vídeo é a parte pesada:
em GPU fraca, diminua a duração; em GPU forte, pode subir para 720×1280 editando o workflow.

Depois de colocar modelos novos, reinicie o ComfyUI para ele enxergar os arquivos.

## 3. Configurar o estúdio

Sem configurar nada, o estúdio procura o ComfyUI em `http://127.0.0.1:8188` e usa os
nomes de modelo que estão nos workflows (`MODELO_IMAGEM.safetensors` é um placeholder —
troque pelo nome do seu checkpoint).

Para apontar os seus modelos sem editar os workflows, acrescente o campo `comfyui` no
`%USERPROFILE%\.brendo-estudio.json` (o mesmo arquivo da ponte com o site online):

```json
{
  "url": "https://seu-site.vercel.app",
  "token": "SEU_TOKEN",
  "comfyui": {
    "url": "http://127.0.0.1:8188",
    "modeloImagem": "sd_xl_base_1.0.safetensors",
    "modeloVideo": "wan2.1_t2v_1.3B_bf16.safetensors",
    "modeloTextoVideo": "umt5_xxl_fp8_e4m3fn_scaled.safetensors",
    "modeloVaeVideo": "wan_2.1_vae.safetensors"
  }
}
```

Alternativa por variável de ambiente (tem prioridade sobre o arquivo):
`COMFYUI_URL`, `COMFYUI_MODELO_IMAGEM`, `COMFYUI_MODELO_VIDEO`,
`COMFYUI_MODELO_TEXTO_VIDEO`, `COMFYUI_MODELO_VAE_VIDEO`.

Campos extras aceitos no objeto `comfyui`: `workflowImagem`/`workflowVideo`
(outro arquivo JSON nesta pasta, ou caminho completo), `timeoutFotoSeg` e
`timeoutVideoSeg` (padrões: 600 s e 1800 s).

## Como funciona por dentro

- `lib/comfyui.mjs` lê o workflow, troca prompt, prompt negativo, seed, tamanho,
  duração (quadros = duração × fps + 1) e os nomes de modelo, confere se os modelos
  existem (`/object_info`), enfileira (`POST /prompt`), acompanha (`/history` + `/queue`)
  e baixa o resultado (`/view`) para a pasta de destino com nome `ia-<prompt>-<data>`.
- Os prompts dos workflows são só exemplos: o texto que vale é o que você escreve na página.
  Prompt em inglês costuma funcionar melhor nesses modelos; o negativo padrão já evita
  borrão, deformação e texto na imagem.
- Saídas antigas do ComfyUI ficam na pasta `output/` dele; o estúdio copia só o arquivo
  final. Nada gerado entra no Git (ver `.gitignore`).
