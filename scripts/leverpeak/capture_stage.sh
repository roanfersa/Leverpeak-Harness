#!/usr/bin/env bash
# Saves a finished stage for export_run.mjs: the task body and its event stream.
# Usage: scripts/leverpeak/capture_stage.sh <task_id> <run-dir> <a|b|c> [api-base]
# Set LEVERPEAK_KEY to send X-API-Key when the gateway requires it.
set -euo pipefail
task="$1"; dir="$2"; stage="$3"; api="${4:-http://localhost:8080}"
auth=()
[[ -n "${LEVERPEAK_KEY:-}" ]] && auth=(-H "X-API-Key: ${LEVERPEAK_KEY}")
mkdir -p "$dir"
curl -fsS ${auth[@]+"${auth[@]}"} "$api/api/v1/tasks/$task" > "$dir/etapa_${stage}.json"
# The stream replays from the start and closes after the task's last event.
curl -sSN --max-time 20 ${auth[@]+"${auth[@]}"} "$api/api/v1/stream/sse?workflow_id=$task" \
  | sed -n 's/^data: //p' | grep '^{' > "$dir/etapa_${stage}.events.jsonl" || true
echo "saved $dir/etapa_${stage}.json and $(wc -l < "$dir/etapa_${stage}.events.jsonl" | tr -d ' ') events"
