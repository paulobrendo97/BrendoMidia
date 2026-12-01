#!/usr/bin/env bash
# Publica o estúdio online em https://agentes-brendo.vercel.app (página + funções).
# Roda no PC (Git Bash). O deploy sai do servidor "agentes" (CT 107), onde a Vercel CLI está logada.
# Uso: bash site/publicar-online.sh
set -euo pipefail
cd "$(dirname "$0")/.."

ETAPA=$(mktemp -d)
trap 'rm -rf "$ETAPA"' EXIT
cp -r site/vercel/. "$ETAPA/"
cp site/pagina/index.html site/pagina/app.js site/pagina/app.css "$ETAPA/"
mkdir -p "$ETAPA/fontes"
cp ferramentas/fontes/*.ttf "$ETAPA/fontes/"
printf '.env*\n.ultima-publicacao\n' > "$ETAPA/.vercelignore"

echo "Enviando para o servidor..."
tar -C "$ETAPA" -czf - . | ssh -o BatchMode=yes agentes 'su - agentes -c "mkdir -p ~/paineis/brendo && tar -C ~/paineis/brendo -xzf -"'
echo "Publicando na Vercel..."
ssh -o BatchMode=yes agentes 'su - agentes -c "cd ~/paineis/brendo && vercel deploy --prod --yes 2>&1 | tail -3"'
echo "Pronto: https://agentes-brendo.vercel.app"
