"""Exporta uma entrega do estúdio como projeto do CapCut (via VectCutAPI, código aberto).

Uso (pela pasta BrendoMidia):
  ferramentas\\VectCutAPI\\venv\\Scripts\\python.exe capcut.py publicacoes/<titulo> [--sem-cor]

Lê publicacoes/<titulo>/plano.json (com os cortes reais em _render), prepara as mídias em
publicacoes/<titulo>/capcut/midia (rotação corrigida e, por padrão, com a cor do plano aplicada)
e grava o projeto em publicacoes/<titulo>/capcut/. Se o CapCut estiver instalado, copia o projeto
para a lista de projetos dele (abra o CapCut e o projeto aparece com o nome do título).
"""
import json
import os
import re
import shutil
import subprocess
import sys

RAIZ = os.path.dirname(os.path.abspath(__file__))
VECTCUT = os.path.join(RAIZ, "ferramentas", "VectCutAPI")
FFMPEG = next(os.path.join(d, f) for d, _, fs in os.walk(os.path.join(RAIZ, "ferramentas")) for f in fs if f == "ffmpeg.exe")
os.environ["PATH"] = os.path.dirname(FFMPEG) + os.pathsep + os.environ.get("PATH", "")  # a biblioteca chama ffprobe
sys.path.insert(0, VECTCUT)
os.chdir(VECTCUT)  # a biblioteca procura templates e config.json na própria pasta

from add_video_track import add_video_track  # noqa: E402
from add_image_impl import add_image_impl  # noqa: E402
from add_audio_track import add_audio_track  # noqa: E402
from add_text_impl import add_text_impl  # noqa: E402
from add_video_keyframe_impl import add_video_keyframe_impl  # noqa: E402
from add_subtitle_impl import add_subtitle_impl  # noqa: E402
from add_effect_impl import add_effect_impl  # noqa: E402
from save_draft_impl import save_draft_impl  # noqa: E402
from pyJianYingDraft import Text_style  # noqa: E402
from pyJianYingDraft.text_segment import TextStyleRange  # noqa: E402

# Mesmos tratamentos de cor do estudio.mjs (aplicados nas mídias, já que o CapCut não lê filtros do FFmpeg).
LOOKS = {
    "natural": "eq=contrast=1.05:saturation=1.06",
    "academia": "eq=contrast=1.13:brightness=-0.015:saturation=1.1:gamma=0.97,colorbalance=rs=-0.03:bs=0.035:rh=0.035:bh=-0.03,vignette=angle=PI/5.5",
    "dark": "eq=contrast=1.24:brightness=-0.045:saturation=0.72:gamma=0.95,colorbalance=bs=0.05:bm=0.02:rh=0.02,vignette=angle=PI/4.2",
    "noturno": "curves=all='0/0 0.22/0.08 0.55/0.42 1/0.9',eq=contrast=1.1:saturation=0.58,colorbalance=bs=0.07:bm=0.03:rs=-0.02:rh=0.02,vignette=angle=PI/3.3,noise=alls=5:allf=t",
    "quente": "eq=contrast=1.08:saturation=1.12,colorbalance=rm=0.05:bm=-0.04:rh=0.04:bh=-0.03",
    "pb": "hue=s=0,eq=contrast=1.28:brightness=-0.02",
}
# Fontes do próprio CapCut mais parecidas com as do estúdio (Anton / Barlow Condensed).
ESTILOS = {
    "titulo": dict(font="Koulen_Regular", font_size=15, caixa=True, sombra=True),
    "capa": dict(font="Koulen_Regular", font_size=19, caixa=True, sombra=True),
    "apoio": dict(font="Roboto_BlkCn", font_size=9, caixa=False, sombra=True),
    "legenda": dict(font="Roboto_BlkCn", font_size=8, caixa=False, fundo="#000000", fundo_alfa=0.72),
    "rotulo": dict(font="Roboto_BlkCn", font_size=5.5, caixa=True, espaco=6, sombra=True),
    "cta": dict(font="Roboto_BlkCn", font_size=8, caixa=True, fundo="destaque", fundo_alfa=1.0, cor="textoCta"),
}
POSICAO = {"topo": 0.62, "alto": 0.32, "centro": -0.02, "baixo": -0.36, "rodape": -0.5}
ANIMACAO = {"pop": "Pop_Up", "palavra": "Random_Typewriter", "fade": "Fade_In", "subir": "Float_Down", "batida": "Mini_Zoom"}
TRANSICAO = {"fade": "Dissolve", "flash": "Flash", "zoom": "Blur", "escuro": "Black_Fade", "deslize": "Flip"}
# Entradas de clipe do estúdio → efeitos de cena do CapCut (faixa própria para cada tipo; duração em s).
EFEITOS_ENTRADA = {
    "flash": [("White_Flash", 0.3)],
    "flash-zoom": [("White_Flash", 0.3), ("Mini_Zoom", 0.35)],
    "zoom": [("Mini_Zoom", 0.35)],
    "tremor": [("Shake", 0.4)],
    "preto": [("Black_Flash", 0.3)],
}


def tempo_srt(s):
    ms = int(round(max(0, s) * 1000))
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"


def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def preparar_midia(origem, destino, look):
    """Grava a rotação do celular nos pixels e aplica a cor; mantém o áudio."""
    if os.path.exists(destino):
        return destino
    filtro = "format=yuv420p" if not look else f"{LOOKS.get(look, LOOKS['academia'])},format=yuv420p"
    if origem.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
        subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-i", origem, "-vf", filtro.replace(",format=yuv420p", ""), "-q:v", "2", destino], check=True)
    else:
        subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-i", origem, "-vf", filtro, "-c:v", "libx264", "-crf", "15",
                        "-preset", "fast", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", destino], check=True)
    return destino


def medidas(arq):
    """Largura e altura da mídia já preparada (rotação do celular aplicada)."""
    pr = subprocess.run([FFMPEG.replace("ffmpeg.exe", "ffprobe.exe"), "-v", "error", "-select_streams", "v:0", "-show_entries",
                         "stream=width,height", "-of", "csv=p=0", arq], capture_output=True, text=True, check=True)
    w, h = (int(x) for x in pr.stdout.strip().split(",")[:2])
    return w, h


def apontar_midias(projeto, antigo):
    """Faz os caminhos de mídia do projeto apontarem para a pasta assets do próprio projeto."""
    antigo_n = os.path.normcase(os.path.abspath(antigo))

    def trocar(v):
        if isinstance(v, str) and os.path.normcase(v).startswith(antigo_n):
            return os.path.join(projeto, v[len(antigo_n):].lstrip("\\/"))
        if isinstance(v, dict):
            return {k: trocar(x) for k, x in v.items()}
        if isinstance(v, list):
            return [trocar(x) for x in v]
        return v

    for nome in os.listdir(projeto):
        p = os.path.join(projeto, nome)
        if not (nome.endswith(".json") or nome.endswith(".bak")) or not os.path.isfile(p):
            continue
        try:
            dados = json.load(open(p, encoding="utf-8"))
        except (ValueError, UnicodeDecodeError):
            continue
        json.dump(trocar(dados), open(p, "w", encoding="utf-8"), ensure_ascii=False)


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    entrega = os.path.abspath(os.path.join(RAIZ, sys.argv[1]))
    sem_cor = "--sem-cor" in sys.argv
    plano = json.load(open(os.path.join(entrega, "plano.json"), encoding="utf-8"))
    marca = json.load(open(os.path.join(RAIZ, "marca.json"), encoding="utf-8"))
    cores = {**marca["cores"], **(plano.get("cores") or {})}  # comercial pode trazer as cores da marca dele
    titulo = plano.get("titulo", os.path.basename(entrega))
    W, H = (1080, 1350) if plano.get("formato") == "feed" else (1080, 1920)
    pasta = os.path.join(entrega, "capcut")
    midia = os.path.join(pasta, "midia")
    os.makedirs(midia, exist_ok=True)
    cortes = plano.get("_render", {}).get("cortes")

    draft_id = None
    t = 0.0
    audio_orig = plano.get("audioOriginal", 1)
    look_padrao = None if sem_cor else plano.get("visual", {}).get("look", marca.get("look"))
    for i, c in enumerate(plano["clipes"]):
        arq = c["arquivo"] if os.path.isabs(c["arquivo"]) else os.path.join(RAIZ, c["arquivo"])
        look = None if sem_cor else c.get("look", look_padrao)
        base, ext = os.path.splitext(os.path.basename(arq))
        foto = ext.lower() in (".jpg", ".jpeg", ".png", ".webp")
        nome = re.sub(r"[^a-zA-Z0-9]+", "-", base).strip("-") + (f"-{look}" if look else "") + (".jpg" if foto else ".mp4")
        arq = preparar_midia(arq, os.path.join(midia, nome), look)
        vel = c.get("velocidade", 1) if not foto else 1
        ini, fim = (cortes[i] if cortes else (c.get("inicio", 0), c.get("fim", c.get("duracao", 2.5))))
        dur = (fim - ini) / vel if not foto else c.get("duracao", fim - ini)
        zoom = c.get("zoom", 1)
        z0, z1 = (zoom if isinstance(zoom, list) else [zoom, zoom])
        fx, fy = c.get("foco", 0.5), c.get("focoY", 0.5)
        # O CapCut encaixa a mídia inteira na tela. Com "preencher" (foto deitada num Reel em pé, por exemplo),
        # aumenta até encher a tela, como no estúdio; o ponto de foco fica parado enquanto o zoom cresce.
        iw, ih = medidas(arq)
        encaixe = min(W / iw, H / ih)
        dw, dh = iw * encaixe, ih * encaixe
        modo = c.get("enquadramento", plano.get("visual", {}).get("enquadramento", "auto"))
        if modo == "auto":
            modo = "preencher" if abs(iw / ih - W / H) / (W / H) < 0.28 else "desfocado"
        encher = max(W / dw, H / dh) if modo == "preencher" else 1
        z0, z1 = z0 * encher, z1 * encher
        tx = (0.5 - fx) * (dw * z0 / W - 1) * 2 if dw * z0 > W else 0
        ty = -(0.5 - fy) * (dh * z0 / H - 1) * 2 if dh * z0 > H else 0
        trans = TRANSICAO.get(plano.get("transicao", "corte")) if i < len(plano["clipes"]) - 1 else None
        if foto:
            r = add_image_impl(image_url=arq, start=t, end=t + dur, draft_id=draft_id, width=W, height=H,
                               scale_x=z0, scale_y=z0, transform_x=tx, transform_y=ty, transition=trans)
        else:
            r = add_video_track(video_url=arq, start=ini, end=fim, target_start=t, draft_id=draft_id, width=W, height=H,
                                speed=vel, scale_x=z0, scale_y=z0, transform_x=tx, transform_y=ty,
                                volume=c.get("audio", 1) * audio_orig, transition=trans, transition_duration=0.25)
        draft_id = r["draft_id"]
        if z1 != z0:  # aproximação lenta por keyframe
            add_video_keyframe_impl(draft_id=draft_id, track_name="main", property_types=["uniform_scale", "uniform_scale"],
                                    times=[t + 0.01, t + dur - 0.02], values=[str(z0), str(z1)])
        for efeito, d in EFEITOS_ENTRADA.get(c.get("entrada"), []):
            try:
                add_effect_impl(effect_type=efeito, effect_category="scene", start=round(t, 3), end=round(t + min(d, dur), 3),
                                draft_id=draft_id, track_name=f"efeito_{efeito.lower()}", width=W, height=H)
            except Exception as e:  # efeito que a versão do CapCut não conhece não pode derrubar o projeto
                print(f"aviso: efeito {efeito} não entrou ({e})", file=sys.stderr)
        t += dur

    # Cada faixa do CapCut não aceita dois textos ao mesmo tempo: textos do mesmo estilo que se cruzam vão para faixas separadas.
    faixas = {}
    def faixa_livre(estilo, ini, fim):
        ocupadas = faixas.setdefault(estilo, [])
        for n, fins in enumerate(ocupadas):
            if all(fim <= a or ini >= b for a, b in fins):
                fins.append((ini, fim))
                return f"texto_{estilo}" + (f"_{n + 1}" if n else "")
        ocupadas.append([(ini, fim)])
        n = len(ocupadas) - 1
        return f"texto_{estilo}" + (f"_{n + 1}" if n else "")

    for tx_ in plano.get("textos", []):
        e = ESTILOS.get(tx_.get("estilo", "titulo"), ESTILOS["titulo"])
        bruto = tx_["texto"].upper() if tx_.get("caixaAlta", e.get("caixa")) else tx_["texto"]
        destaques = []
        texto = ""
        for parte in re.split(r"(\*[^*]+\*)", bruto):
            if parte.startswith("*") and parte.endswith("*"):
                destaques.append((len(texto), len(texto) + len(parte) - 2))
                texto += parte[1:-1]
            else:
                texto += parte
        cor = cores.get(e.get("cor", "texto"), "#FFFFFF")
        estilos = [TextStyleRange(a, b, Text_style(size=e["font_size"], color=hex_rgb(cores["destaque"]), bold=True)) for a, b in destaques]
        pos = tx_.get("posicao", "baixo" if tx_.get("estilo") in ("legenda", "cta") else "alto")
        y = 1 - 2 * pos if isinstance(pos, (int, float)) else POSICAO.get(pos, 0.32)
        fundo = e.get("fundo")
        add_text_impl(
            text=texto, start=tx_.get("inicio", 0), end=tx_.get("fim", 2.5), draft_id=draft_id, width=W, height=H,
            transform_y=y, font=e["font"], font_color=cor, font_size=e["font_size"], track_name=faixa_livre(tx_.get("estilo", "titulo"), tx_.get("inicio", 0), tx_.get("fim", 2.5)),
            letter_spacing=e.get("espaco", 0),
            shadow_enabled=e.get("sombra", False), shadow_alpha=0.6, shadow_distance=4,
            background_color=(cores["caixaCta"] if fundo == "destaque" else (fundo or "#000000")), background_alpha=e.get("fundo_alfa", 0.0) if fundo else 0.0,
            background_round_radius=0.1 if fundo else 0.0,
            intro_animation=ANIMACAO.get(tx_.get("animacao", "pop")), intro_duration=0.3,
            text_styles=estilos or None,
        )

    # Imagens por cima (logo, selo de oferta), na mesma posição aproximada da prévia.
    for k, im in enumerate(plano.get("imagens") or []):
        try:
            arq = im["arquivo"] if os.path.isabs(im["arquivo"]) else os.path.join(RAIZ, im["arquivo"])
            destino = os.path.join(midia, f"imagem-{k}{os.path.splitext(arq)[1].lower()}")
            shutil.copy2(arq, destino)
            pr = subprocess.run([FFMPEG.replace("ffmpeg.exe", "ffprobe.exe"), "-v", "error", "-select_streams", "v:0", "-show_entries",
                                 "stream=width,height", "-of", "csv=p=0", destino], capture_output=True, text=True, check=True)
            iw, ih = (int(x) for x in pr.stdout.strip().split(",")[:2])
            larg = min(0.9, max(0.08, float(im.get("largura", 0.3))))
            h_frac = larg * W * ih / iw / H  # altura da imagem em fração da tela
            pos = im.get("posicao", "topo")
            topo_px = {"topo": 0.08, "topo-esquerda": 70 / H, "topo-direita": 70 / H, "baixo": 0.62}.get(pos)
            if pos == "centro":
                centro = 0.5 - 0.06
            elif pos == "rodape":
                centro = 1 - 0.1 - h_frac / 2
            elif isinstance(pos, (int, float)):
                centro = float(pos)
            else:
                centro = (topo_px if topo_px is not None else 0.08) + h_frac / 2
            x = {"topo-esquerda": -(1 - larg) + 120 / W, "topo-direita": (1 - larg) - 120 / W}.get(pos, 0)
            # A imagem entra ajustada à largura da tela (escala 1 = largura toda).
            add_image_impl(image_url=destino, start=im.get("inicio", 0), end=im.get("fim", t), draft_id=draft_id, width=W, height=H,
                           scale_x=larg, scale_y=larg, transform_x=x, transform_y=1 - 2 * centro, track_name=f"imagem_{k}",
                           relative_index=10 + k, intro_animation="Fade_In", intro_animation_duration=0.3)
        except Exception as e:  # imagem com problema não derruba o projeto
            print(f"aviso: imagem {im.get('arquivo')} não entrou ({e})", file=sys.stderr)

    # Legenda da fala (transcrição) como faixa de legenda do CapCut: dá para corrigir o texto lá dentro.
    falas = plano.get("_render", {}).get("legendasFala") or []
    legendas = None
    if falas:
        conteudo = "\n".join(f"{i}\n{tempo_srt(l['inicio'])} --> {tempo_srt(l['fim'])}\n{l['texto'].upper()}\n"
                             for i, l in enumerate(falas, 1))
        legendas = os.path.join(pasta, "legendas.srt")
        with open(legendas, "w", encoding="utf-8") as f:
            f.write(conteudo)
        pos = plano.get("legendas", {}).get("posicao", "baixo")
        add_subtitle_impl(srt_path=legendas, draft_id=draft_id, track_name="legendas", font="Roboto_BlkCn", font_size=9,
                          bold=True, font_color="#FFFFFF", border_width=40, border_color="#000000", border_alpha=1.0,
                          transform_y=POSICAO.get(pos, -0.36) if isinstance(pos, str) else 1 - 2 * pos,
                          vertical=False, alpha=1.0, width=W, height=H)

    m = plano.get("musica")
    if m and m.get("arquivo"):
        arq = m["arquivo"] if os.path.isabs(m["arquivo"]) else os.path.join(RAIZ, m["arquivo"])
        destino = os.path.join(midia, os.path.basename(arq))
        shutil.copy2(arq, destino)
        ini = m.get("inicio", 0)
        add_audio_track(audio_url=destino, start=ini, end=ini + t, target_start=0, draft_id=draft_id, volume=m.get("volume", 1), width=W, height=H)

    # Com o CapCut instalado, garante a pasta de projetos (ela só nasce quando o CapCut abre a 1ª vez).
    if os.path.exists(os.path.expandvars(r"%LOCALAPPDATA%\CapCut\Apps\CapCut.exe")):
        os.makedirs(os.path.expandvars(r"%LOCALAPPDATA%\CapCut\User Data\Projects\com.lveditor.draft"), exist_ok=True)
    r = save_draft_impl(draft_id, draft_folder=pasta, project_name=titulo, auto_deploy=True)
    if not r.get("success"):
        raise SystemExit(f"Falhou ao salvar: {r.get('error')}")
    local = os.path.join(pasta, draft_id)
    destino = r.get("draft_url") or local
    no_capcut = os.path.normcase(os.path.abspath(destino)) != os.path.normcase(os.path.abspath(local))
    final = os.path.join(pasta, titulo)
    if os.path.exists(final):
        shutil.rmtree(final)
    os.rename(local, final)
    apontar_midias(final, local)
    if no_capcut:
        apontar_midias(destino, local)
    local = final
    print(json.dumps({"projeto": os.path.relpath(local, RAIZ), "noCapCut": destino if no_capcut else None,
                      "duracao": round(t, 2), "legendas": len(falas), "aviso": None if no_capcut else
                      "CapCut não encontrado neste PC: copie a pasta do projeto para %LOCALAPPDATA%\\CapCut\\User Data\\Projects\\com.lveditor.draft"},
                     ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
