#!/usr/bin/env bash
# run.sh — Start the Multi-Language Learning OS web server
# Usage: ./run.sh
set -euo pipefail

echo "==> Multi-Language Learning OS — starting launcher"

if [ ! -d node_modules ]; then
  echo "   node_modules missing. Run ./install.sh first."
  exit 1
fi

PORT="${PORT:-3000}"
export PORT

echo "   Launcher: http://localhost:${PORT}"
echo "   Press Ctrl+C to stop."
echo ""

python src/run.py
