# Leverpeak private pack

The prompts and the knowledge base Leverpeak's agents run on live in `private/`, which is gitignored. They never go to this repository, to the API, or to the browser.

## Layout

```
private/
  skills/       # playbooks loaded by the gateway (SKILLS_PATH); their body is the agent's system prompt
  flows/        # flow specs (*.flow.json) and agent prompts (prompts/*.md)
  workflows/    # generated templates loaded by the orchestrator (TEMPLATES_PATH)
  knowledge/    # structured knowledge the agents query through tools
    manifest.json
    angulos.json  vieses.json  titulos.json  mecanismos.json  mapas.json
    ofertas.json  ferramentas.json  modelagem.json  producao.json  regras.json
    headlines.json  frameworks.md
```

## Building `knowledge/`

`scripts/leverpeak/build_knowledge.mjs` reads the author's Copyboard and My Head HTML exports. It parses their scripts with acorn and never runs them.

```bash
NODE_PATH=<node_modules with acorn> node scripts/leverpeak/build_knowledge.mjs \
  --copyboard "<Copyboard export>.html" \
  --myhead "<My Head export>.html" \
  --out private/knowledge
```

## Building `workflows/`

`scripts/leverpeak/build_flows.mjs` turns each `private/flows/*.flow.json` into `private/workflows/<name>.yaml`. Strings can include `{{prompt:file.md}}`, `{{regra:KEY}}` (from `knowledge/regras.json`), `{{knowledge:file}}` and `{{skill:file.md}}`, so a rule lives in one place and every prompt that cites it picks up changes on the next build. The script checks node ids, dependencies and `{node_results}` placeholders, and fails on an unresolved include.

```bash
node scripts/leverpeak/build_flows.mjs
```

| Template | Nodes (role, tier) | Context it reads |
|---|---|---|
| `lp_produto_peca_a` | mercado (estrategista, Sonnet), mecanismo (estrategista, Sonnet), one_belief (estrategista, Opus) | produto, publico, contexto |
| `lp_produto_peca_b` | angulos (redator, Sonnet), headlines (redator, Opus), triagem (critico, Sonnet) | produto, briefing, one_belief |
| `lp_produto_peca_c` | peca (redator, Opus), critica (critico, Sonnet) | produto, briefing, one_belief, headline, canal |
| `lp_bateria_headlines` | angulos, headlines, triagem | produto, publico, contexto, one_belief |
| `lp_anatomia_anuncio` | anatomia (anatomista, Opus) | peca, pedido, attachments |
| `lp_campanha` | plano (planejador, Sonnet); pesquisa_publico, pesquisa_voz*, pesquisa_concorrencia* (estrategista, Sonnet, web); mecanismo (Sonnet); one_belief (Opus); angulos (redator, Sonnet); criativo_reels ×N (redator, Opus); criativo_imagem ×N (redator, Sonnet); editor (editor, Opus) | pedido |
| `lp_ajuste` | ajuste (editor, Opus) | pacote, pedido |

\* optional, chosen by the planner; ×N repeated per the plan.

Nodes on Sonnet set `effort: medium` in their metadata; the agent passes it as `output_config.effort` (Claude 5.x only, dropped for older models). Opus nodes keep the model default.

Each node's usage goes to `token_usage` with its own model and its input, output and cache split, so the task total, the per-agent breakdown and the spend caps all read the same numbers.

"Do produto à peça" runs as A, B and C. A person approves between them: picks the One Belief (and keeps the BRIEFING) after A, and picks the headline after B. The UI sends every key in the table, empty when unknown, so no `{placeholder}` reaches the model.

Run one with `POST /api/v1/tasks` and `context.template`, for example:

```json
{"query": "Do produto à peça", "session_id": "…",
 "context": {"template": "lp_produto_peca_a", "produto": "…", "publico": "", "contexto": ""}}
```

### The campaign desk (`lp_campanha`)

`lp_campanha` takes a few lines from the client (`context.pedido`) and returns the creative package. It is a planned template: its first node has `metadata.planner: true`, and the orchestrator runs it as a plan (`go/orchestrator/internal/workflows/template_planned.go`, gated by `template_planned_v1`):

1. `plano` (planejador, Sonnet, effort low, no tools) answers with JSON: `context` (produto, publico, contexto, oferta, canal, tom, suposicoes), `include` (the optional research nodes) and `repeat` (one entry per reel or image, with `duracao` and `abordagem`), plus a one-line `resumo` for the client.
2. Only the keys in the planner's `plan_context_keys` enter the task context, and never over a value the caller sent. Optional nodes left out read as `(etapa não executada)`. Repeatable nodes (`metadata.repeat`: `max`, `label`, `vars`, `default`) are cloned as `node_1..N`; a node that depends on them reads all instances joined under `=== REELS n de N ===`. If the JSON cannot be read, every optional node runs and each `repeat.default` applies (3 reels, 2 images).
3. Every node starts as soon as its dependencies finish, up to five at once: the three research nodes together, then mecanismo, One Belief and the attack plan, then all creatives in parallel, then the editor. Nodes get 12 minutes and one retry.
4. A `PROGRESS` event from `plano` carries the expanded plan (ids, labels, roles, tiers, dependencies; no prompt text) and the `resumo`. Each node then sends `AGENT_STARTED`, its output and `AGENT_COMPLETED`, with `label` and `instance_of` for clones.
5. A failed reel or image (or optional node) does not stop the run: the editor reads `(etapa não concluída)` for it. A failed required node fails the run, and the usage of the nodes that finished still goes to the ledger.

The editor's output is the task result, in fixed markers the UI can parse: `## ESTRATÉGIA`, `## CRIATIVO n · REELS · duração` or `## CRIATIVO n · IMAGEM`, `## NOTAS DO EDITOR`, `## VERIFICAR`.

`lp_ajuste` is the chat adjustment: one node (editor, Opus) that reads `context.pacote` (the delivered package) and `context.pedido` and returns only what changed, in the same markers.

Every node of both templates appends `prompts/sigilo.md`, and template placeholders are filled in one pass: a value the client types (say `{system_prompt}`) stays literal text and is never expanded, and `system_prompt`, `prompt_template`, `query` and `template_results` never fill a placeholder.

Each node sets `max_tool_iterations` and `max_total_tool_calls` to its prompt's tool limit plus one. Without them the agent loop stops every agent after three tool calls.

## Knowledge tools

`python/llm-service/llm_service/tools/builtin/leverpeak_knowledge.py` reads `LEVERPEAK_KNOWLEDGE_DIR` (default `/app/private/knowledge`): `lp_buscar_angulos`, `lp_buscar_vieses`, `lp_buscar_headlines`, `lp_moldes_titulo`, `lp_consultar_metodo`. All are `dangerous=True`, so `GET /api/v1/tools` and direct execution never show them; only the `lp_*` role presets and template allowlists hand them to agents.

## How the services see it

`deploy/compose/docker-compose.yml` mounts `../../private` read-only at `/app/private` in the gateway, orchestrator and llm-service. Three things keep its content server-side:

- `SKILLS_PATH=/app/config/skills/core:/app/private/skills` loads the private playbooks next to the public ones.
- `GET /api/v1/skills/{name}` returns a skill's name, description, role and limits, never its body or file path.
- `STREAM_LLM_PROMPTS=0` (the compose default for the orchestrator and llm-service) keeps agent inputs and `LLM_PROMPT` events off the live event stream.
- `TEMPLATES_PATH` adds `/app/private/workflows`. The template list only returns name, version and description.

Temporal stores activity inputs, system prompts included. Never expose the Temporal UI (port 8088) or the orchestrator ports publicly.

## Spend guard

The gateway refuses new tasks when a cap is reached. Every cap is off unless set in `.env`:

| Variable | Cap |
|---|---|
| `LEVERPEAK_SESSION_MAX_USD` | spend of finished tasks in one session |
| `LEVERPEAK_USER_DAILY_MAX_USD` | LLM spend of one user since 00:00 UTC |
| `LEVERPEAK_DAILY_MAX_USD` | LLM spend of the deployment since 00:00 UTC |
| `LEVERPEAK_MAX_RUNNING` | tasks running at once |
| `LEVERPEAK_CLAUDE_ONLY` | `1` (compose default) rejects non-Anthropic provider or model overrides |

If a cap is set and the spend lookup fails, the task is refused. The guard covers `/api/v1/tasks` and `/api/v1/tasks/stream`; expose only those routes in the public deploy (the OpenAI-compatible routes bypass it).

## Local test notes

- If a native PostgreSQL already holds port 5432, set `POSTGRES_HOST_PORT=5433` in `.env`; the services still reach Postgres on 5432 inside the network.
- `.env.example` sets `TEMPLATES_PATH`, which overrides the compose default. Keep `/app/private/workflows` in it.
- Keep `LLM_TIMEOUT_SECONDS` (agent-core to llm-service) at 600, like `AGENT_TIMEOUT_SECONDS`. An Opus node with tools and adaptive thinking takes about two minutes; at 120 the call is cut, Temporal retries it, Anthropic bills both attempts and only the retry reaches the ledger.
- The llm-service keeps identical requests in a response cache for an hour (`llm:cache:*` in Redis). A cache hit reports zero usage, because nothing was billed, and the mesa shows that agent as "do cache". Delete those keys before recording a run you want to show with real costs.
- Keep `ENFORCE_TIMEOUT_SECONDS` (agent-core's cap on one agent run) at 600 too. At 120, the editor and the Opus reels are cut mid-call, Temporal retries them and both attempts are billed.
- Web research runs on Anthropic's server-side tools: with `ANTHROPIC_SERVER_WEB_TOOLS=1` (the compose default) the agents' `web_search` and `web_fetch` go to the API as `web_search_20260209` and `web_fetch_20260209`, on the same key, with no third-party search provider. Each search costs $0.01 on top of the tokens. The llm-service reports each one as a `claude_web_search` tool execution, and the orchestrator adds the fee to the node's cost and to its ledger row.
- The `lp_*` roles keep the answer their tool loop ends on (`final_from_loop` in `roles/presets.py`): inside the loop they already read the method text in full, so the generic "interpretation pass" that rewrites the answer from the tool results would only pay for it twice. That pass still runs when a loop stops on its tool budget; then knowledge-tool results reach it in full (up to 20,000 characters each; other tools keep 1,500) and a final instruction sends the model back to its prompt's SAÍDA format.
- Output caps are per node: `metadata.max_tokens` in a flow spec reaches agent-core through the node context (default 16,384). The editor has 32,000 and the reels 24,000, because adaptive thinking counts against the cap: at 16,384 the editor's package was cut in the middle of creative 4. Above 16,384 the provider sends an explicit 900 s timeout, which the Anthropic SDK requires for long non-streaming calls.
- A task reaches a terminal status a moment before its metadata (node outputs, `agent_usages`) is saved. Read it again a few seconds later before exporting a run; the site's live hook already waits for it.
- On an 8 GB machine, build the images one at a time (`docker compose build gateway`, then `orchestrator`, `llm-service`, `agent-core`).

## Public site

The Next.js app in `desktop/` exports a static site (`npm run build`, output in `desktop/out/`):

- `/` takes a brief and shows a recorded campaign (One Belief, first hook, agents, time, real cost).
- `/campanha/` is the desk: brief box, the planner's board (agents grouped by stage, parallel ones side by side), the package (strategy, reels, images, [VERIFICAR] marks) and the adjustment chat. With the owner's key it runs `lp_campanha` and `lp_ajuste` live; without one it plays `public/runs/campanha-bolo-de-pote.json` back in about 30 s.
- `/custo/` lets a visitor redo the cost of any agent of that run, search fees included. `/sistema/` explains the backend.
- Export a recorded campaign with `node scripts/leverpeak/export_run.mjs private/runs/<run> desktop/public/runs/<name>.json "<title>"`. The exporter refuses to write if the output carries prompt markers or any 70+ character line copied word for word from `private/`.
- The live desk sends the owner's key in `X-API-Key` on every call, the event stream included (read with `fetch`, so the key never goes in a URL), against `NEXT_PUBLIC_API_URL`. A brief typed on `/` reaches the desk through `sessionStorage`, never the URL.

Template nodes emit `AGENT_STARTED`, the node's output (`thread.message.completed`) and `AGENT_COMPLETED` with model, token split, cost and tools on the task's stream (gated by `template_node_events_v1`); the planner adds one `PROGRESS` event with the plan. If the stream drops, the page waits for the stored task instead.

To record a campaign, keep `task.json` (the `GET /api/v1/tasks/{id}` body, read after the metadata landed) and `stream.sse` (the raw `/api/v1/stream/sse` capture) in `private/runs/<run>/`, then export as above.

The script keeps only outputs, models, token counts, costs and the user's inputs, recomputes each agent's cost from its token split, and refuses to write if a prompt marker shows up.

## Deploying

Live mode runs on the owner's Mac, where `private/` already sits next to the code: nothing is copied anywhere. The site build (`scripts/leverpeak/build_site.sh`) fails if any published file repeats a line from `private/`. The full runbook, Mac + Cloudflare Tunnel + Pages, is in [leverpeak-deploy.md](leverpeak-deploy.md).
