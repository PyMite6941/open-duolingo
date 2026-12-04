#!/usr/bin/env bash
# install.sh — one-time setup for language-study. Usage: ./install.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
echo "==> language-study — install"

command -v node >/dev/null 2>&1 || { echo "ERROR: Node.js >= 18 is required (https://nodejs.org)"; exit 1; }
NODE_MAJOR=$(node -v | sed 's/v//' | cut -d. -f1)
[ "$NODE_MAJOR" -ge 18 ] || { echo "ERROR: Node.js $(node -v) found, >= 18 required"; exit 1; }
echo "   Node.js $(node -v) OK"

PY=python3; command -v python3 >/dev/null 2>&1 || PY=python
command -v "$PY" >/dev/null 2>&1 || { echo "ERROR: Python 3 is required for the tux terminal client and content tools"; exit 1; }
echo "   Python ($PY) OK"

npm install --silent
echo "   Dependencies installed"
chmod +x run.sh src/run.py src/tux.py tools/build_content.py
mkdir -p data

# Optional 'language' shell command: language [web|tux ...]
BASHRC="$HOME/.bashrc"
if ! grep -q "^language()" "$BASHRC" 2>/dev/null; then
  printf '\n# language-study launcher\nlanguage() { %s "%s/src/run.py" "$@"; }\n' "$PY" "$ROOT" >> "$BASHRC"
  echo "   Added 'language' command to $BASHRC (restart your shell)"
fi

echo
echo "==> Done. Start with:  ./run.sh        (web, http://localhost:3000)"
echo "                       ./run.sh tux    (terminal)"
echo "   Courses ship in content/. Rebuild them from sources with:  $PY tools/build_content.py --all"
