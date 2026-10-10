#!/usr/bin/env bash
# Launches Quran Class Mastery locally. Forge Portal calls this script.
#
#   ./start.sh        build if needed, then serve the production build
#   ./start.sh dev    run the development server instead
#
# No .env file is needed. Runs from any directory. Default port 3036.

set -euo pipefail
cd "$(dirname "$0")"

PORT="${PORT:-3036}"
MODE="${1:-prod}"

echo "──────────────────────────────────────────────"
echo "  Quran Class Mastery  (port $PORT, $MODE)"
echo "──────────────────────────────────────────────"

if ! command -v node >/dev/null 2>&1; then
  echo "ERROR: Node.js is not installed or not on PATH (need version 20.9 or newer)." >&2
  exit 1
fi

if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "ERROR: port $PORT is already in use:" >&2
  lsof -nP -iTCP:"$PORT" -sTCP:LISTEN | tail -n +2 >&2
  echo "If that is this app, it is already running at http://localhost:$PORT" >&2
  echo "Otherwise stop that process or run: PORT=<other> ./start.sh" >&2
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "Installing dependencies from the lockfile..."
  npm ci
fi

if [ "$MODE" = "dev" ]; then
  echo "Development server: http://localhost:$PORT"
  node scripts/bundle-course.mjs
  exec npx next dev -p "$PORT" -H 127.0.0.1
fi

# Rebuild when there is no build or any source file is newer than it.
if [ ! -f out/build-info.json ] || [ -n "$(find src public/icons scripts/sw-template.js scripts/bundle-course.mjs package.json next.config.ts private-content/quran-class-mastery-pack.v2.json -newer out/build-info.json -type f -print -quit 2>/dev/null)" ]; then
  echo "Building..."
  npm run build
fi

exec node scripts/serve.mjs --port "$PORT"
