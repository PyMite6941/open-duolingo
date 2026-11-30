#!/usr/bin/env bash
# run.sh — start language-study (one command). Usage: ./run.sh [web|tux ...]
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -d node_modules ]; then
  echo "==> First run: installing dependencies"
  npm install --silent
fi
export PORT="${PORT:-3000}"
PY=python3; command -v python3 >/dev/null 2>&1 || PY=python
exec "$PY" src/run.py "${@:-web}"
