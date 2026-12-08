#!/usr/bin/env bash
# Build the public site (static export) for Cloudflare Pages.
#
#   scripts/leverpeak/build_site.sh https://api.example.com https://leverpeak.pages.dev
#
# Output: desktop/out (/, /campanha/, /custo/, /sistema/ and the recorded runs)
# plus _headers for Cloudflare Pages. The build fails if any file repeats a
# prompt marker or a line from private/.
set -euo pipefail
cd "$(dirname "$0")/../../desktop"

api=${1:?usage: build_site.sh <api-url> <site-url>}
site=${2:?usage: build_site.sh <api-url> <site-url>}

NEXT_PUBLIC_API_URL="$api" NEXT_PUBLIC_SITE_URL="$site" npx next build


cat > out/_headers <<'H'
/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
/runs/*
  Cache-Control: public, max-age=300
H

node ../scripts/leverpeak/check_site.mjs out
