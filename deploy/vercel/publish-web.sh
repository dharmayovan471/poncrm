#!/usr/bin/env bash
# Publishes this static SkyThings web folder to Vercel production.
# Copied into dist-vercel/web/publish.sh by deploy/vercel/build-vercel-web.mjs.
#
#   bash publish.sh [project-name]      (default: crm)
#
# Static files only: Vercel runs no build, it serves this folder with the
# routing in vercel.json.
set -euo pipefail

PROJECT="${1:-crm}"
cd "$(dirname "${BASH_SOURCE[0]}")"
VERCEL=(npx -y vercel@latest)

[ -f index.html ] && [ -f vercel.json ] || { echo "ERROR: run npm run build:vercel-web first." >&2; exit 1; }

if ! "${VERCEL[@]}" whoami >/dev/null 2>&1; then
  echo "==> Not logged in to Vercel - opening login"
  "${VERCEL[@]}" login
fi

if [ ! -f .vercel/project.json ]; then
  echo "==> Linking to Vercel project '$PROJECT'"
  "${VERCEL[@]}" link --yes --project "$PROJECT"
fi

echo "==> Publishing to production"
"${VERCEL[@]}" deploy --prod --yes
