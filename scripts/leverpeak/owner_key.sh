#!/usr/bin/env bash
# Mint the owner API key for the live desk. Run it on the server, from the repo
# root, after the stack is up. It prints the key once; only its sha256 is stored.
#
#   scripts/leverpeak/owner_key.sh            # new key; earlier owner keys stop working
#
# It also locks the admin account that the first migration seeds with a
# well-known password (it stays in the database, inactive, with no password).
set -euo pipefail
cd "$(dirname "$0")/../.."

# Only Postgres is needed, and exec reaches the running container either way.
COMPOSE=(docker compose -f deploy/compose/docker-compose.yml)

sha256() { if command -v sha256sum >/dev/null; then sha256sum; else shasum -a 256; fi | cut -d' ' -f1; }

key="sk_$(openssl rand -hex 32)"
hash=$(printf %s "$key" | sha256)
prefix=${key:0:8}

"${COMPOSE[@]}" exec -T postgres psql -U revo -d revo -v ON_ERROR_STOP=1 -q \
  -v hash="$hash" -v prefix="$prefix" >/dev/null <<'SQL'
BEGIN;
UPDATE auth.users SET is_active = false, password_hash = '!'
 WHERE id = '00000000-0000-0000-0000-000000000002';

INSERT INTO auth.users (email, username, password_hash, full_name, tenant_id, role, is_active, is_verified)
VALUES ('owner@leverpeak.local', 'leverpeak_owner', '!', 'Leverpeak owner',
        '00000000-0000-0000-0000-000000000001', 'owner', true, true)
ON CONFLICT (email) DO NOTHING;

INSERT INTO users (id, external_id, tenant_id, auth_user_id)
SELECT id, username, tenant_id, id FROM auth.users WHERE email = 'owner@leverpeak.local'
ON CONFLICT DO NOTHING;

UPDATE auth.api_keys SET is_active = false
 WHERE user_id = (SELECT id FROM auth.users WHERE email = 'owner@leverpeak.local');

INSERT INTO auth.api_keys (key_hash, key_prefix, user_id, tenant_id, name, description, scopes)
SELECT :'hash', :'prefix', id, tenant_id, 'leverpeak-owner', 'Owner key for the live desk',
       ARRAY['workflows:read','workflows:write','agents:execute','sessions:read','sessions:write']
  FROM auth.users WHERE email = 'owner@leverpeak.local';
COMMIT;
SQL

echo "Owner key (shown once; paste it in the desk's key field, keep it in your password manager):"
echo "$key"
