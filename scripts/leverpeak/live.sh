#!/usr/bin/env bash
# Live mode on this Mac: the backend answers the public site through a
# Cloudflare Tunnel. Nothing listens on the Mac's network while it runs.
#
#   scripts/leverpeak/live.sh setup <api-host> <site-origin>   once: writes .env.live (asks for the tunnel token)
#   scripts/leverpeak/live.sh up [--build]                     start live mode (--build after code changes)
#   scripts/leverpeak/live.sh key                              mint the owner key (shown once)
#   scripts/leverpeak/live.sh status                           mode, published ports, health, spend today
#   scripts/leverpeak/live.sh logs [service...]                follow logs (default: cloudflared caddy gateway)
#   scripts/leverpeak/live.sh dev                              back to local development, tunnel off
#
# See docs/leverpeak-deploy.md.
set -euo pipefail
cd "$(dirname "$0")/../.."

BASE=deploy/compose/docker-compose.yml
LIVE=deploy/compose/docker-compose.live.yml

die() { echo "live.sh: $*" >&2; exit 1; }
val() { grep -E "^$1=" .env.live 2>/dev/null | tail -1 | cut -d= -f2- || true; }
live() { docker compose --env-file .env --env-file .env.live -f "$BASE" -f "$LIVE" "$@"; }
devc() { docker compose -f "$BASE" "$@"; }
is_live() { docker ps --format '{{.Names}}' | grep -q -- '-cloudflared-'; }

# keep NAME DEFAULT: environment first, then the current .env.live, then the default
keep() {
  local cur; cur=$(val "$1")
  if [ -n "${!1:-}" ]; then echo "${!1}"; elif [ -n "$cur" ]; then echo "$cur"; else echo "$2"; fi
}

setup() {
  local host=${1:-} origin=${2:-}
  [ -n "$host" ] && [ -n "$origin" ] || die "usage: live.sh setup <api-host> <site-origin>"
  case "$host" in http*|*/*|*:*) die "api-host is a bare host name, e.g. api.example.com";; esac
  case "$origin" in https://*) ;; *) die "site-origin starts with https://, e.g. https://leverpeak.pages.dev";; esac
  origin=${origin%/}
  [ -f .env ] || die ".env is missing (the live stack uses it for model keys and tuning)"

  local token; token=$(keep CLOUDFLARE_TUNNEL_TOKEN "")
  if [ -z "$token" ]; then
    printf 'Cloudflare tunnel token (input hidden): '
    read -rs token; echo
  fi
  token=${token##*--token }   # accept the whole "cloudflared ... --token <t>" line
  token=$(printf %s "$token" | tr -d '[:space:]')
  [ -n "$token" ] || die "no tunnel token"

  local jwt; jwt=$(val JWT_SECRET); [ -n "$jwt" ] || jwt=$(openssl rand -hex 32)

  umask 077
  cat > .env.live <<EOF
# Live mode (scripts/leverpeak/live.sh setup). Secrets: gitignored, never commit.
# Layered over .env when live mode starts.
LEVERPEAK_API_HOST=$host
CORS_ALLOWED_ORIGINS=$origin
CLOUDFLARE_TUNNEL_TOKEN=$token
JWT_SECRET=$jwt
ENVIRONMENT=prod
GATEWAY_SKIP_AUTH=0
LEVERPEAK_ALLOWED_TEMPLATES=lp_campanha,lp_ajuste
LEVERPEAK_CLAUDE_ONLY=1
LEVERPEAK_DAILY_MAX_USD=$(keep LEVERPEAK_DAILY_MAX_USD 5)
LEVERPEAK_SESSION_MAX_USD=$(keep LEVERPEAK_SESSION_MAX_USD 3)
LEVERPEAK_MAX_RUNNING=$(keep LEVERPEAK_MAX_RUNNING 2)
EOF
  chmod 600 .env.live
  echo "wrote .env.live: API https://$host, site $origin"
  echo "next: scripts/leverpeak/live.sh up"
}

up() {
  [ -f .env.live ] || die "run: scripts/leverpeak/live.sh setup <api-host> <site-origin>"
  [ -n "$(val CLOUDFLARE_TUNNEL_TOKEN)" ] || die ".env.live has no tunnel token"
  case "$(val CORS_ALLOWED_ORIGINS)" in https://*) ;; *) die ".env.live: CORS_ALLOWED_ORIGINS must be the site's https origin";; esac

  sed -e 's/^\(  skip_auth:\) true/\1 false/' -e 's/^\(  enable_registration:\) true/\1 false/' \
    config/revo.yaml > deploy/compose/live/revo.yaml
  grep -q '^  skip_auth: false' deploy/compose/live/revo.yaml || die "could not turn auth on in revo.yaml"
  grep -q '^  enable_registration: false' deploy/compose/live/revo.yaml || die "could not turn sign-up off in revo.yaml"

  local build=""; [ "${1:-}" = "--build" ] && build="--build"
  live up -d $build --remove-orphans

  # The Temporal UI is a debug tool with a published port: a container left
  # running from dev mode would keep it open, so remove it.
  live rm -sf temporal-ui >/dev/null 2>&1 || true

  printf 'waiting for the gateway'
  local i ok=""
  for i in $(seq 1 60); do
    if live exec -T caddy wget -qO- http://localhost/health >/dev/null 2>&1; then ok=1; break; fi
    printf .; sleep 2
  done
  echo
  [ -n "$ok" ] || die "gateway did not answer; see: scripts/leverpeak/live.sh logs"

  local host; host=$(val LEVERPEAK_API_HOST); ok=""
  for i in $(seq 1 20); do
    if curl -fsS -o /dev/null --max-time 5 "https://$host/health" 2>/dev/null; then ok=1; break; fi
    sleep 3
  done
  if [ -n "$ok" ]; then
    echo "live: https://$host answers through the tunnel"
  else
    echo "the stack is up, but https://$host does not answer yet; check the tunnel's public hostname (service http://caddy:80) and: scripts/leverpeak/live.sh logs cloudflared"
  fi
  echo "Keep the Mac awake while live, e.g. in a terminal: caffeinate -dims"
}

back_to_dev() {
  devc up -d --remove-orphans
  echo "dev mode: tunnel off, gateway on http://localhost:8080 with your .env"
}

status() {
  if is_live; then echo "mode: live"; else echo "mode: dev"; fi
  local published
  published=$(docker ps --filter label=com.docker.compose.project --format '{{.Names}}  {{.Ports}}' | grep -- '->' || true)
  if [ -n "$published" ]; then echo "published ports:"; echo "$published" | sed 's/^/  /'; else echo "published ports: none"; fi
  if is_live; then
    local host; host=$(val LEVERPEAK_API_HOST)
    if curl -fsS -o /dev/null --max-time 5 "https://$host/health" 2>/dev/null; then echo "tunnel: https://$host ok"; else echo "tunnel: https://$host not answering"; fi
  fi
  local spend
  spend=$(devc exec -T postgres psql -U revo -d revo -tAc \
    "select round(coalesce(sum(cost_usd),0)::numeric,2) from token_usage where created_at >= date_trunc('day', now() at time zone 'utc')" 2>/dev/null || echo "?")
  local cap; cap=$(val LEVERPEAK_DAILY_MAX_USD)
  [ -n "$cap" ] || cap=$(grep -E '^LEVERPEAK_DAILY_MAX_USD=' .env 2>/dev/null | tail -1 | cut -d= -f2-)
  echo "spend today (UTC): US\$ $spend${cap:+ of $cap cap}"
}

cmd=${1:-}; [ $# -gt 0 ] && shift
case "$cmd" in
  setup) setup "$@" ;;
  up) up "$@" ;;
  key) exec scripts/leverpeak/owner_key.sh ;;
  status) status ;;
  logs) if [ $# -gt 0 ]; then live logs -f --tail 100 "$@"; else live logs -f --tail 100 cloudflared caddy gateway; fi ;;
  dev) back_to_dev ;;
  *) sed -n '2,12p' "$0"; exit 1 ;;
esac
