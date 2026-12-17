#!/usr/bin/env bash
# Builds the app into the andrewyao.app site repo's public/waltz. The site
# serves public/ as static files once its repo is pushed; there is no server
# part. This does NOT commit or push there: review the diff in the site repo
# and do that yourself (or run its scripts/deploy-all.sh waltz).
#
# Needs Node, with npm install run here.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SITE_DIR="${ANDREWYAO_APP_DIR:-$ROOT/../andrewyao-app}"
WALTZ="$SITE_DIR/public/waltz"

if [[ ! -f "$SITE_DIR/wrangler.toml" ]]; then
  echo "error: no wrangler.toml in $SITE_DIR" >&2
  echo "       set ANDREWYAO_APP_DIR to the andrewyao.app checkout if it's elsewhere" >&2
  exit 1
fi
[[ -d "$ROOT/node_modules" ]] || { echo "error: run npm install in $ROOT first" >&2; exit 1; }

# Built aside and swapped in, so a failed build leaves the old app in place.
DIST="$(mktemp -d)"
trap 'rm -rf "$DIST"' EXIT
echo "==> Building the app"
(cd "$ROOT" && npx tsc --noEmit && npx vite build --base /waltz/ --outDir "$DIST" --emptyOutDir)

echo "==> Copying the app into $WALTZ"
rm -rf "$WALTZ"
cp -R "$DIST" "$WALTZ"

echo "==> Done. Review the diff in $SITE_DIR and commit/push there yourself:"
echo "    cd $SITE_DIR && git status"
