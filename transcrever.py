"""Transcreve a fala de um vídeo ou áudio no próprio PC (faster-whisper; nada sai do computador).

Uso (pela pasta BrendoMidia):
  ferramentas\\VectCutAPI\\venv\\Scripts\\python.exe transcrever.py <arquivo> [--modelo small] [--saida pasta]

Grava <saida>/transcricao.json (trechos com o tempo de cada palavra) e <saida>/legendas.srt.
Sem --saida, usa .analise/<hash12>/ — a mesma pasta da análise do estudio.mjs.
O modelo é baixado uma vez para ferramentas/whisper-modelos.
"""
import hashlib
import json
import os
import subprocess
import sys

RAIZ = os.path.dirname(os.path.abspath(__file__))
MODELOS = os.path.join(RAIZ, "ferramentas", "whisper-modelos")


def hash12(caminho):
    # Igual ao hashArquivo do estudio.mjs (SHA-256 do conteúdo, maiúsculo).
    h = hashlib.sha256()
    with open(caminho, "rb") as f:
        for bloco in iter(lambda: f.read(1 << 20), b""):
            h.update(bloco)
    return h.hexdigest().upper()[:12]


def tempo_srt(s):
    ms = int(round(max(0, s) * 1000))
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    seg, ms = divmod(ms, 1000)
    return f"{h:02}:{m:02}:{seg:02},{ms:03}"


def srt(trechos):
    linhas = []
    for i, t in enumerate(trechos, 1):
        linhas += [str(i), f"{tempo_srt(t['inicio'])} --> {tempo_srt(t['fim'])}", t["texto"], ""]
    return "\n".join(linhas)


def main():
    args = sys.argv[1:]
    if not args:
        print(__doc__)
        sys.exit(1)
    opc = lambda n, p=None: args[args.index(f"--{n}") + 1] if f"--{n}" in args else p
    arquivo = os.path.abspath(os.path.join(RAIZ, args[0]) if not os.path.isabs(args[0]) else args[0])
    if not os.path.exists(arquivo):
        raise SystemExit(f"Arquivo não encontrado: {args[0]}")
    modelo = opc("modelo", "small")
    saida = opc("saida") or os.path.join(RAIZ, ".analise", hash12(arquivo))
    os.makedirs(saida, exist_ok=True)

    import numpy as np
    from faster_whisper import WhisperModel  # import tardio: só carrega quando precisa

    # O áudio é lido pelo FFmpeg portátil (o PyAV da biblioteca varia de versão e quebra).
    ffmpeg = next(os.path.join(d, f) for d, _, fs in os.walk(os.path.join(RAIZ, "ferramentas")) for f in fs if f == "ffmpeg.exe")
    bruto = subprocess.run([ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error", "-i", arquivo, "-vn", "-ac", "1", "-ar", "16000",
                            "-f", "s16le", "-"], capture_output=True, check=True).stdout
    audio = np.frombuffer(bruto, np.int16).astype(np.float32) / 32768.0
    if audio.size < 1600:
        raise SystemExit("Esse arquivo não tem áudio para transcrever.")

    print(json.dumps({"etapa": "carregando modelo", "modelo": modelo}), flush=True)
    m = WhisperModel(modelo, device="cpu", compute_type="int8", download_root=MODELOS)
    segmentos, info = m.transcribe(audio, language=opc("idioma", "pt"), word_timestamps=True,
                                   vad_filter=True, vad_parameters={"min_silence_duration_ms": 400})
    trechos = []
    for s in segmentos:
        palavras = [{"p": w.word.strip(), "i": round(w.start, 3), "f": round(w.end, 3)} for w in (s.words or []) if w.word.strip()]
        texto = s.text.strip()
        if not texto:
            continue
        trechos.append({"inicio": round(s.start, 3), "fim": round(s.end, 3), "texto": texto, "palavras": palavras})
        print(json.dumps({"etapa": "transcrevendo", "ate": round(s.end, 1), "total": round(info.duration, 1)}), flush=True)

    resultado = {
        "arquivo": os.path.relpath(arquivo, RAIZ).replace("\\", "/"),
        "idioma": info.language, "duracao": round(info.duration, 2), "modelo": modelo,
        "texto": " ".join(t["texto"] for t in trechos), "trechos": trechos,
    }
    with open(os.path.join(saida, "transcricao.json"), "w", encoding="utf-8") as f:
        json.dump(resultado, f, ensure_ascii=False, indent=1)
    with open(os.path.join(saida, "legendas.srt"), "w", encoding="utf-8") as f:
        f.write(srt(trechos))
    print(json.dumps({"etapa": "pronto", "pasta": os.path.relpath(saida, RAIZ).replace("\\", "/"),
                      "trechos": len(trechos), "palavras": sum(len(t["palavras"]) for t in trechos)}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
