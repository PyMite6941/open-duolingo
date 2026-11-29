#!/usr/bin/env bash
# run.sh — Start the Multi-Language Learning OS web server
# Usage: ./run.sh
set -euo pipefail

echo "==> Multi-Language Learning OS — starting server"

if [ ! -d node_modules ]; then
  echo "   node_modules missing. Run ./install.sh first."
  exit 1
fi

PORT="${PORT:-3000}"
export PORT

echo "   Server: http://localhost:${PORT}"
echo "   Press Ctrl+C to stop."
echo ""

npm start
