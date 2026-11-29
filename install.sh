#!/usr/bin/env bash
# install.sh — One-time setup for Multi-Language Learning OS
# Usage: ./install.sh
set -euo pipefail

echo "==> Multi-Language Learning OS — install"
echo ""

# 1. Node.js check
if ! command -v node >/dev/null 2>&1; then
  echo "ERROR: Node.js is not installed."
  echo "   Install it from https://nodejs.org/ (LTS) or via your package manager."
  echo "   On Windows with Git Bash: choco install nodejs  or  winget install OpenJS.NodeJS"
  exit 1
fi

NODE_VER=$(node -v | sed 's/v//')
NODE_MAJOR=$(echo "$NODE_VER" | cut -d. -f1)
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "ERROR: Node.js $NODE_VER detected, but Node >= 18 is required."
  echo "   Please upgrade Node.js."
  exit 1
fi
echo "   Node.js $NODE_VER OK"

# 2. npm check
if ! command -v npm >/dev/null 2>&1; then
  echo "ERROR: npm is not installed (usually comes with Node.js)."
  exit 1
fi
echo "   npm $(npm -v) OK"

# 3. Install dependencies
echo "   Installing dependencies (npm install)..."
npm install
echo "   Dependencies installed."

# 4. Make run.sh executable
chmod +x run.sh

# 5. Create data dir placeholder (runtime creates it too, but be explicit)
mkdir -p data

echo ""
echo "==> Install complete."
echo "   To start the app:  ./run.sh"
echo "   Then open:         http://localhost:3000"
