#!/usr/bin/env bash
# Publishes this prebuilt SkyThings API folder to Vercel production.
# Copied into dist-vercel/api/publish.sh by deploy/vercel/build-vercel-api.mjs.
#
#   bash publish.sh [project-name]      (default: crm-api)
#
# Nothing is built here: only .vercel/output is uploaded. The production env
# values are already inside the functions (see .env in this folder).
set -euo pipefail

PROJECT="${1:-crm-api}"
cd "$(dirname "${BASH_SOURCE[0]}")"
VERCEL=(npx -y vercel@latest)

[ -f .vercel/output/config.json ] || { echo "ERROR: .vercel/output missing - run npm run build:vercel-api first." >&2; exit 1; }

if ! "${VERCEL[@]}" whoami >/dev/null 2>&1; then
  echo "==> Not logged in to Vercel - opening login"
  "${VERCEL[@]}" login
fi

# Link this folder to the project once. `vercel link` rewrites project.json
# but leaves .vercel/output alone.
if ! node -e "process.exit(require('./.vercel/project.json').projectId ? 0 : 1)" 2>/dev/null; then
  echo "==> Linking to Vercel project '$PROJECT'"
  "${VERCEL[@]}" link --yes --project "$PROJECT"
fi

echo "==> Publishing to production"
"${VERCEL[@]}" deploy --prebuilt --prod --yes
