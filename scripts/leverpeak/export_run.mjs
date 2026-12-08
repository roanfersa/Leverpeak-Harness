#!/usr/bin/env node
// Turns a recorded run (private/runs/<run>/etapa_*.json) into the public JSON
// the static site replays. Only outputs, models, token counts, costs and the
// user's own inputs leave this script: prompts, templates, checksums and
// knowledge never do.
//
// Two run shapes:
//   - staged runs (etapa_a.json, etapa_b.json, ...): one task per stage;
//   - planned runs (task.json + stream.sse): one lp_campanha task whose
//     planner chose the steps. Per-agent model, tokens, cost, time and tools
//     come from the recorded SSE stream; outputs come from task.json.
//
// Usage: node scripts/leverpeak/export_run.mjs <run-dir> <out.json> [title]

import fs from "node:fs";
import path from "node:path";

const [, , runDir, outFile, title = "Do produto à peça"] = process.argv;
if (!runDir || !outFile) {
  console.error("usage: export_run.mjs <run-dir> <out.json> [title]");
  process.exit(1);
}

// USD per 1K tokens, mirrored from config/models.yaml (pricing.models.anthropic).
const PRICES = {
  "claude-haiku-5-5": { in: 0.0001, out: 0.0005, read: 0.00001 },
  "claude-sonnet-5-5": { in: 0.002, out: 0.01, read: 0.0001 },
  "claude-opus-5-5": { in: 0.004, out: 0.02, read: 0.0002 },
};
const TIER_OF = {
  "claude-haiku-5-5": "small",
  "claude-sonnet-5-5": "medium",
  "claude-opus-5-5": "large",
};

// Same arithmetic as pricing.CostForSplitWithCache for Anthropic.
export function costOf(model, u) {
  const p = PRICES[model];
  if (!p) throw new Error(`no price for ${model}`);
  const write5m = Math.max(0, (u.cache_creation_tokens || 0) - (u.cache_creation_1h_tokens || 0));
  return (
    (u.input_tokens / 1000) * p.in +
    (u.output_tokens / 1000) * p.out +
    ((u.cache_read_tokens || 0) / 1000) * p.read +
    (write5m / 1000) * p.in * 1.25 +
    ((u.cache_creation_1h_tokens || 0) / 1000) * p.in * 2
  );
}

// Node roles are public-facing labels, not prompts.
const ROLE_LABEL = {
  lp_estrategista: "Estrategista",
  lp_redator: "Redator",
  lp_critico: "Crítico",
  lp_anatomista: "Anatomista",
};
const NODE_LABEL = {
  mercado: "Mercado",
  mecanismo: "Mecanismo",
  one_belief: "One Belief",
  angulos: "Plano de ataque",
  headlines: "Bateria de headlines",
  triagem: "Triagem",
  peca: "Peça",
  critica: "Crítica do editor",
  anatomia: "Anatomia",
};
const INPUT_KEYS = ["produto", "publico", "contexto", "briefing", "one_belief", "headline", "canal", "pedido"];
const FORBIDDEN = /system_prompt|prompt_template|\{\{prompt:|\{\{knowledge:|\{\{regra:|\{\{skill:/;

const privateDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../private");
const flowsDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../private/flows");
const round = (n, d = 6) => Math.round(n * 10 ** d) / 10 ** d;

const PUBLIC_ROLE = {
  lp_planejador: "Planejador",
  lp_estrategista: "Estrategista",
  lp_redator: "Redator",
  lp_critico: "Crítico",
  lp_anatomista: "Anatomista",
  lp_editor: "Editor",
};
// Same wording as TOOL_LABEL in desktop/lib/leverpeak/run.ts.
const PUBLIC_TOOL = {
  lp_consultar_metodo: "método",
  lp_buscar_headlines: "biblioteca de headlines",
  lp_buscar_angulos: "ângulos",
  lp_buscar_vieses: "vieses",
  lp_moldes_titulo: "moldes de título",
  claude_web_search: "busca na web",
  web_search: "busca na web",
  claude_web_fetch: "leitura de página",
  web_fetch: "leitura de página",
};
const SEARCH_TOOLS = new Set(["claude_web_search"]);
const SEARCH_FEE_USD = 0.01;

if (fs.existsSync(path.join(runDir, "stream.sse")) && fs.existsSync(path.join(runDir, "task.json"))) {
  writeRun(exportPlanned(runDir, title === "Do produto à peça" ? "Campanha" : title));
  process.exit(0);
}

const stages = [];
for (const file of fs.readdirSync(runDir).filter((f) => /^etapa_[a-z]\.json$/.test(f)).sort()) {
  const task = JSON.parse(fs.readFileSync(path.join(runDir, file), "utf8"));
  const meta = task.metadata || {};
  const tpl = meta.template || {};
  const flowName = (tpl.name || "").replace(/^lp_/, "");
  const flowPath = path.join(flowsDir, `${flowName}.flow.json`);
  const flow = fs.existsSync(flowPath) ? JSON.parse(fs.readFileSync(flowPath, "utf8")) : { nodes: [] };
  const usageById = Object.fromEntries((meta.agent_usages || []).map((u) => [u.agent_id, u]));
  // Optional SSE capture next to the task (etapa_x.events.jsonl): real per-agent time.
  const durationById = {};
  const eventsPath = path.join(runDir, file.replace(/\.json$/, ".events.jsonl"));
  if (fs.existsSync(eventsPath)) {
    for (const line of fs.readFileSync(eventsPath, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const ev = JSON.parse(line);
        if (ev.type === "AGENT_COMPLETED" && ev.payload?.duration_ms) durationById[ev.agent_id] = ev.payload.duration_ms;
      } catch {
        /* skip */
      }
    }
  }

  const nodes = flow.nodes.map((n, i) => {
    const out = (tpl.nodes || {})[n.id] || {};
    const u = usageById[n.id] || {};
    const model = u.model || (out.metadata && out.metadata.model_used) || "";
    const hasSplit = typeof u.input_tokens === "number" && typeof u.output_tokens === "number";
    const usage = hasSplit
      ? {
          input_tokens: u.input_tokens,
          output_tokens: u.output_tokens,
          cache_read_tokens: u.cache_read_tokens || 0,
          cache_creation_tokens: u.cache_creation_tokens || 0,
          cache_creation_1h_tokens: u.cache_creation_1h_tokens || 0,
        }
      : null;
    return {
      id: n.id,
      label: NODE_LABEL[n.id] || n.id,
      role: ROLE_LABEL[n.metadata?.role] || "Agente",
      tier: n.metadata?.model_tier || TIER_OF[model] || "medium",
      effort: n.metadata?.effort || "adaptive",
      depends_on: n.depends_on || [],
      position: i + 1,
      model,
      total_tokens: u.total_tokens || Number(out.tokens) || 0,
      usage,
      // Without the split the old ledger only kept a blended figure: say so.
      cost_usd: usage ? round(costOf(model, usage)) : round(u.cost_usd || 0),
      cost_estimated: !usage,
      duration_ms: durationById[n.id] || null,
      output: String(out.result || ""),
    };
  });

  const ctx = task.context || {};
  const inputs = Object.fromEntries(INPUT_KEYS.filter((k) => ctx[k]).map((k) => [k, ctx[k]]));
  stages.push({
    id: file.match(/etapa_([a-z])/)[1].toUpperCase(),
    name: flow.description || task.query,
    duration_ms: task.unified_response?.performance?.execution_time_ms || null,
    tools_used: meta.tools_used || [],
    tools_invoked: meta.tools_invoked || 0,
    inputs,
    nodes,
    cost_usd: round(nodes.reduce((s, n) => s + n.cost_usd, 0)),
    total_tokens: nodes.reduce((s, n) => s + n.total_tokens, 0),
  });
}

const run = {
  title,
  recorded_at: stages.length ? JSON.parse(fs.readFileSync(path.join(runDir, "etapa_a.json"), "utf8")).created_at : null,
  prices_per_mtok: Object.fromEntries(
    Object.entries(PRICES).map(([m, p]) => [m, { input: p.in * 1000, output: p.out * 1000, cache_read: p.read * 1000 }]),
  ),
  stages,
  cost_usd: round(stages.reduce((s, x) => s + x.cost_usd, 0)),
  total_tokens: stages.reduce((s, x) => s + x.total_tokens, 0),
  duration_ms: stages.reduce((s, x) => s + (x.duration_ms || 0), 0),
};

writeRun(run);
for (const st of stages) {
  for (const n of st.nodes) {
    console.log(`  ${st.id} ${n.id.padEnd(11)} ${n.model.padEnd(18)} ${String(n.total_tokens).padStart(6)} tok  US$ ${n.cost_usd.toFixed(4)}${n.cost_estimated ? " (estimado)" : ""}`);
  }
}

function writeRun(data) {
  const text = JSON.stringify(data, null, 2);
  if (FORBIDDEN.test(text)) {
    console.error("refusing to write: output contains prompt markers");
    process.exit(2);
  }
  const leaked = verbatimLeaks(text);
  if (leaked.length) {
    console.error(`refusing to write: ${leaked.length} line(s) copied verbatim from private files, e.g. ${leaked[0]}`);
    process.exit(3);
  }
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, text + "\n");
  const agents = data.nodes ? data.nodes.length : data.stages.reduce((a, x) => a + x.nodes.length, 0);
  console.log(`wrote ${outFile}: ${agents} agentes, US$ ${data.cost_usd.toFixed(4)}`);
}

// Any line of 70+ characters from a private prompt, flow or knowledge file that
// shows up word for word in the export is a leak. Model outputs may paraphrase
// the method; they must not copy it.
function verbatimLeaks(text) {
  const haystack = text.replace(/\\n/g, "\n");
  const hits = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== "runs") walk(p);
      } else if (/\.(md|txt|json|ya?ml)$/.test(e.name)) {
        for (const raw of fs.readFileSync(p, "utf8").split("\n")) {
          const line = raw.trim();
          if (line.length >= 70 && haystack.includes(line)) hits.push(path.relative(privateDir, p));
        }
      }
    }
  };
  if (fs.existsSync(privateDir)) walk(privateDir);
  return [...new Set(hits)];
}

function sseEvents(file) {
  const out = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.startsWith("data: ")) continue;
    try {
      out.push(JSON.parse(line.slice(6)));
    } catch {
      /* keepalive or partial line */
    }
  }
  return out;
}

// Splits the editor's package into the blocks the site renders.
export function parsePackage(text) {
  const sections = [];
  let cur = null;
  for (const line of String(text || "").split("\n")) {
    const h = line.match(/^##\s+(.+?)\s*$/);
    if (h) {
      cur = { heading: h[1], body: [] };
      sections.push(cur);
    } else if (cur) {
      cur.body.push(line);
    }
  }
  const body = (s) => s.body.join("\n").trim();
  const pkg = { estrategia: null, criativos: [], notas: "", verificar: "" };
  for (const s of sections) {
    const head = s.heading.toUpperCase();
    if (head.startsWith("ESTRAT")) {
      const field = (name) => {
        const m = body(s).match(new RegExp(`^${name}:\\s*(.+)$`, "mi"));
        return m ? m[1].trim() : "";
      };
      pkg.estrategia = {
        one_belief: field("ONE BELIEF"),
        publico: field("PÚBLICO"),
        mecanismo: field("MECANISMO"),
        nivel_consciencia: field("NÍVEL DE CONSCIÊNCIA"),
        alternativas: field("ALTERNATIVAS")
          .split(";")
          .map((x) => x.trim())
          .filter(Boolean),
      };
    } else if (head.startsWith("CRIATIVO")) {
      const parts = s.heading.split("·").map((x) => x.trim());
      const n = Number((parts[0].match(/\d+/) || [])[0]) || pkg.criativos.length + 1;
      const tipo = /REELS/i.test(parts[1] || "") ? "reels" : "imagem";
      pkg.criativos.push({ n, tipo, duracao: tipo === "reels" ? parts[2] || "" : "", heading: s.heading, texto: body(s) });
    } else if (head.startsWith("NOTAS")) {
      pkg.notas = body(s);
    } else if (head.startsWith("VERIFICAR")) {
      pkg.verificar = body(s);
    }
  }
  return pkg;
}

function exportPlanned(dir, runTitle) {
  const task = JSON.parse(fs.readFileSync(path.join(dir, "task.json"), "utf8"));
  if (!task.metadata?.template?.nodes) throw new Error("task.json has no template node outputs");
  const events = sseEvents(path.join(dir, "stream.sse"));
  const outputs = task.metadata.template.nodes;
  const t0 = Date.parse((events.find((e) => e.type === "WORKFLOW_STARTED") || events[0]).timestamp);
  const planEv = events.find((e) => e.type === "PROGRESS" && Array.isArray(e.payload?.plan));
  if (!planEv) throw new Error("stream has no plan event");
  const started = {};
  const done = {};
  for (const e of events) {
    if (e.type === "AGENT_STARTED" && e.payload?.node_id) started[e.payload.node_id] = Date.parse(e.timestamp) - t0;
    if (e.type === "AGENT_COMPLETED" && e.payload?.node_id) done[e.payload.node_id] = e.payload;
  }
  const lastTs = Math.max(...events.map((e) => Date.parse(e.timestamp)).filter(Number.isFinite));

  const nodes = planEv.payload.plan.map((p) => {
    const c = done[p.node_id] || {};
    const out = outputs[p.node_id] || {};
    const usage =
      typeof c.input_tokens === "number"
        ? {
            input_tokens: c.input_tokens,
            output_tokens: c.output_tokens || 0,
            cache_read_tokens: c.cache_read_tokens || 0,
            cache_creation_tokens: c.cache_creation_tokens || 0,
          }
        : null;
    const tools = c.tools || [];
    const searches = tools.filter((t) => SEARCH_TOOLS.has(t)).length;
    const tokenCost = usage && c.model ? costOf(c.model, usage) : 0;
    return {
      id: p.node_id,
      label: p.label || p.node_id,
      role: PUBLIC_ROLE[p.role] || "Agente",
      tier: p.model_tier || TIER_OF[c.model] || "medium",
      instance_of: p.instance_of || null,
      depends_on: p.depends_on || [],
      position: p.position,
      model: c.model || "",
      status: c.model ? "ok" : out.success === false ? "falhou" : "sem registro",
      usage,
      total_tokens: c.tokens || (usage ? usage.input_tokens + usage.output_tokens : 0),
      searches,
      // Ledger figure when the stream has it (includes the search fee); else recomputed.
      cost_usd: round(typeof c.cost_usd === "number" ? c.cost_usd : tokenCost + searches * SEARCH_FEE_USD),
      tools: [...new Set(tools.map((t) => PUBLIC_TOOL[t] || t))],
      tool_calls: tools.length,
      started_ms: started[p.node_id] ?? null,
      duration_ms: c.duration_ms || null,
      output: String(out.result || ""),
    };
  });

  const ctx = task.context || {};
  const editor = nodes[nodes.length - 1];
  const finalText = String(task.result || editor.output || "");
  const cost = round(nodes.reduce((a, n) => a + n.cost_usd, 0));
  const searches = nodes.reduce((a, n) => a + n.searches, 0);
  // Chat adjustments recorded next to the run: ajuste_1.json, ajuste_2.json, ...
  // (the GET /api/v1/tasks/{id} body of each lp_ajuste task), in order.
  const ajustes = fs
    .readdirSync(dir)
    .filter((f) => /^ajuste_\d+\.json$/.test(f))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))
    .map((f) => {
      const t = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
      if (!/COMPLETED$/.test(String(t.status))) throw new Error(`${f} did not complete`);
      const started = Date.parse(t.created_at);
      const ended = Date.parse(t.updated_at);
      return {
        pedido: String(t.context?.pedido || t.query || ""),
        resposta: String(t.result || ""),
        cost_usd: round(Number(t.usage?.estimated_cost || t.metadata?.cost_usd || 0)),
        // The task row's timestamps are often written together; no duration then.
        duration_ms: ended > started ? ended - started : null,
        model: String(t.metadata?.model_used || t.model_used || ""),
      };
    });

  const run = {
    kind: "campanha",
    title: runTitle,
    recorded_at: task.created_at || new Date(t0).toISOString(),
    status: task.status || "",
    pedido: ctx.pedido || task.query || "",
    resumo: planEv.message || "",
    fallback: Boolean(planEv.payload.fallback),
    skipped: (planEv.payload.skipped || []).map((s) => (typeof s === "string" ? s : s.label || s.node_id)),
    prices_per_mtok: Object.fromEntries(
      Object.entries(PRICES).map(([m, p]) => [m, { input: p.in * 1000, output: p.out * 1000, cache_read: p.read * 1000 }]),
    ),
    search_fee_usd: SEARCH_FEE_USD,
    nodes,
    package: parsePackage(finalText),
    final: finalText,
    cost_usd: cost,
    searches,
    total_tokens: nodes.reduce((a, n) => a + n.total_tokens, 0),
    duration_ms: Number.isFinite(lastTs) ? lastTs - t0 : null,
    agent_time_ms: nodes.reduce((a, n) => a + (n.duration_ms || 0), 0),
    ajustes,
  };
  for (const n of nodes) {
    console.log(
      `  ${n.id.padEnd(22)} ${n.model.padEnd(18)} ${String(n.total_tokens).padStart(7)} tok  ${String(Math.round((n.duration_ms || 0) / 1000)).padStart(4)} s  US$ ${n.cost_usd.toFixed(4)}  ${n.status}`,
    );
  }
  console.log(
    `  ajustes: ${ajustes.length}${ajustes.length ? ` (US$ ${ajustes.reduce((a, x) => a + x.cost_usd, 0).toFixed(4)})` : ""}`,
  );
  console.log(
    `  pacote: ${run.package.criativos.length} criativos, One Belief ${run.package.estrategia?.one_belief ? "ok" : "ausente"}, ${run.package.estrategia?.alternativas.length || 0} alternativas`,
  );
  return run;
}
