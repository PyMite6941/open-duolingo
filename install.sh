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

# 3. Python check (needed for tux.py / run.py)
if ! command -v python >/dev/null 2>&1 && ! command -v python3 >/dev/null 2>&1; then
  echo "ERROR: Python is not installed (needed for tux.py CLI)."
  exit 1
fi
PY_BIN="python3"
command -v python >/dev/null 2>&1 && PY_BIN="python"
echo "   Python ($PY_BIN) OK"

# 4. Install Node dependencies
echo "   Installing dependencies (npm install)..."
npm install
echo "   Dependencies installed."

# 5. Make scripts executable
chmod +x run.sh
chmod +x run.py
chmod +x src/run.py
chmod +x src/tux.py

# 6. Create data dir (runtime creates it too, but be explicit)
mkdir -p data

# 7. Install the 'language' command — adds a bash function to ~/.bashrc
BASHRC="$HOME/.bashrc"
WRAPPER_NAME="language"
WRAPPER_FUNC="language() { $PY_BIN \"$ROOT/src/run.py\" \"\$@\"; }"

if grep -q "^language()" "$BASHRC" 2>/dev/null; then
  echo "   'language' command already present in $BASHRC"
else
  {
    echo ""
    echo "# Multi-Language Learning OS launcher"
    echo "$WRAPPER_FUNC"
  } >> "$BASHRC"
  echo "   Installed 'language' command in $BASHRC"
fi

echo ""
echo "==> Install complete."
echo ""
echo "   Start the app:"
echo "     ./run.sh                 # web server only (http://localhost:3000)"
echo "     python src/run.py        # interactive menu (web or tux)"
echo "     python src/tux.py        # Python CLI directly"
echo "     language                 # same as python src/run.py (after restarting shell)"
echo "     language tux dashboard   # go straight to the Python CLI"
echo ""
echo "   Note: restart your shell (or run 'source ~/.bashrc') before using the 'language' command."
echo "   SSH/HTTPS push is blocked on this machine — create the GitHub repo and push from a machine with auth."
