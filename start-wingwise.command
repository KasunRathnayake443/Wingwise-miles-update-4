#!/bin/bash
# Wingwise launcher for Mac (and Linux): reads keys.txt, starts Wingwise, opens your browser.
cd "$(dirname "$0")" || exit 1

open_it() { (command -v open >/dev/null && open "$1") || (command -v xdg-open >/dev/null && xdg-open "$1") || echo "Open $1"; }

command -v node >/dev/null 2>&1 && node scripts/bring-keys.js

if [ ! -f keys.txt ]; then
  cp keys.example.txt keys.txt
  echo
  echo "  I created keys.txt and opened it. Paste your API keys after each = sign,"
  echo "  save, then double-click start-wingwise.command again."
  echo
  (command -v open >/dev/null && open -e keys.txt) || open_it keys.txt
  read -r -p "  Press Enter to close. "
  exit 0
fi

if ! command -v node >/dev/null 2>&1; then
  echo
  echo "  Node.js is not installed. Install the LTS version from https://nodejs.org,"
  echo "  then double-click start-wingwise.command again."
  open_it https://nodejs.org
  read -r -p "  Press Enter to close. "
  exit 1
fi

OPEN_BROWSER=1 node server.js
