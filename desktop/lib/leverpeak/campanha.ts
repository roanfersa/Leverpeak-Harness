// The campaign desk (lp_campanha): one brief in, a package of creatives out.
// Shared by the live desk and the recorded replay, so both draw the same board.

import { costOf, NodeUsage, PriceRow, RecordedRun, TOOL_LABEL } from "./run";

export type NodeState = "waiting" | "running" | "done" | "failed" | "skipped";

export interface CampaignNode {
    id: string;
    label: string;
    role: string;
    tier: string;
    instance_of: string | null;
    depends_on: string[];
    position: number;
    model: string;
    state: NodeState;
    usage: NodeUsage | null;
    total_tokens: number;
    searches: number;
    cost_usd: number;
    tools: string[];
    tool_calls: number;
    started_ms: number | null;
    duration_ms: number | null;
    output: string;
    tail: string;
}

export interface Strategy {
    one_belief: string;
    publico: string;
    mecanismo: string;
    nivel_consciencia: string;
    alternativas: string[];
}

export interface Creative {
    n: number;
    tipo: "reels" | "imagem";
    duracao: string;
    heading: string;
    texto: string;
}

export interface CampaignPackage {
    estrategia: Strategy | null;
    criativos: Creative[];
    notas: string;
    verificar: string;
}

// The public JSON written by scripts/leverpeak/export_run.mjs for planned runs.
export interface RecordedCampaign {
    kind: "campanha";
    title: string;
    recorded_at: string | null;
    status: string;
    pedido: string;
    resumo: string;
    fallback: boolean;
    skipped: string[];
    prices_per_mtok: Record<string, PriceRow>;
    search_fee_usd: number;
    nodes: Omit<CampaignNode, "state" | "tail">[];
    package: CampaignPackage;
    final: string;
    cost_usd: number;
    searches: number;
    total_tokens: number;
    duration_ms: number | null;
    agent_time_ms: number;
    ajustes?: RecordedAdjustment[];
}

export interface RecordedAdjustment {
    pedido: string;
    resposta: string;
    cost_usd: number;
    duration_ms: number | null;
    model: string;
}

export const ROLE_LABEL: Record<string, string> = {
    lp_planejador: "Planejador",
    lp_estrategista: "Estrategista",
    lp_redator: "Redator",
    lp_critico: "Crítico",
    lp_anatomista: "Anatomista",
    lp_editor: "Editor",
};

export const SEARCH_FEE_USD = 0.01;
const SEARCH_TOOLS = new Set(["claude_web_search"]);

export function toolLabel(t: string): string {
    return TOOL_LABEL[t] || t;
}

// ---------------------------------------------------------------- the board

export interface CampaignBoard {
    resumo: string;
    fallback: boolean;
    nodes: CampaignNode[];
    t0: number | null;
}

export const emptyBoard = (): CampaignBoard => ({ resumo: "", fallback: false, nodes: [], t0: null });

const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");

function blankNode(p: Record<string, unknown>): CampaignNode {
    return {
        id: str(p.node_id),
        label: str(p.label) || str(p.node_id),
        role: ROLE_LABEL[str(p.role)] || "Agente",
        tier: str(p.model_tier) || "medium",
        instance_of: str(p.instance_of) || null,
        depends_on: Array.isArray(p.depends_on) ? (p.depends_on as string[]) : [],
        position: num(p.position),
        model: "",
        state: "waiting",
        usage: null,
        total_tokens: 0,
        searches: 0,
        cost_usd: 0,
        tools: [],
        tool_calls: 0,
        started_ms: null,
        duration_ms: null,
        output: "",
        tail: "",
    };
}

function patch(board: CampaignBoard, id: string, f: (n: CampaignNode) => Partial<CampaignNode>): CampaignBoard {
    const i = board.nodes.findIndex((n) => n.id === id);
    if (i < 0) return board;
    const nodes = board.nodes.slice();
    nodes[i] = { ...nodes[i], ...f(nodes[i]) };
    return { ...board, nodes };
}

// Folds one stream event into the board. Unknown events leave it unchanged.
export function applyEvent(board: CampaignBoard, type: string, data: Record<string, unknown>): CampaignBoard {
    const payload = (data.payload || {}) as Record<string, unknown>;
    const ts = Date.parse(str(data.timestamp));
    const t0 = board.t0 ?? (Number.isFinite(ts) ? ts : null);
    const since = Number.isFinite(ts) && t0 !== null ? ts - t0 : null;
    if (board.t0 === null && t0 !== null) board = { ...board, t0 };
    const id = str(payload.node_id) || str(data.agent_id);

    switch (type) {
        case "AGENT_STARTED": {
            if (!board.nodes.some((n) => n.id === id) && id) {
                // The planner starts before the plan exists: give it a card.
                board = { ...board, nodes: [...board.nodes, blankNode({ ...payload, node_id: id })] };
            }
            return patch(board, id, () => ({ state: "running", started_ms: since }));
        }
        case "PROGRESS": {
            if (!Array.isArray(payload.plan)) return board;
            const known = new Map(board.nodes.map((n) => [n.id, n]));
            const nodes = (payload.plan as Record<string, unknown>[]).map((p) => {
                const fresh = blankNode(p);
                const had = known.get(fresh.id);
                return had ? { ...fresh, ...pickRuntime(had) } : fresh;
            });
            return { ...board, resumo: str(data.message), fallback: Boolean(payload.fallback), nodes };
        }
        case "thread.message.delta":
            return patch(board, id, (n) => ({ tail: (n.tail + str(data.delta)).slice(-280) }));
        case "thread.message.completed":
            return patch(board, id, () => ({ output: str(data.response) }));
        case "AGENT_COMPLETED": {
            const tools = Array.isArray(payload.tools) ? (payload.tools as string[]) : [];
            const usage: NodeUsage = {
                input_tokens: num(payload.input_tokens),
                output_tokens: num(payload.output_tokens),
                cache_read_tokens: num(payload.cache_read_tokens),
                cache_creation_tokens: num(payload.cache_creation_tokens),
                cache_creation_1h_tokens: 0,
            };
            const model = str(payload.model);
            const searches = tools.filter((t) => SEARCH_TOOLS.has(t)).length;
            const cost =
                typeof payload.cost_usd === "number"
                    ? payload.cost_usd
                    : (model ? costOf(model, usage) : 0) + searches * SEARCH_FEE_USD;
            return patch(board, id, () => ({
                state: "done",
                model,
                usage,
                total_tokens: num(payload.tokens),
                searches,
                cost_usd: cost,
                tools: [...new Set(tools.map(toolLabel))],
                tool_calls: tools.length,
                duration_ms: num(payload.duration_ms) || null,
            }));
        }
        case "AGENT_FAILED":
        case "error":
            return id ? patch(board, id, () => ({ state: "failed" })) : board;
        default:
            return board;
    }
}

function pickRuntime(n: CampaignNode): Partial<CampaignNode> {
    const { state, model, usage, total_tokens, searches, cost_usd, tools, tool_calls, started_ms, duration_ms, output, tail } = n;
    return { state, model, usage, total_tokens, searches, cost_usd, tools, tool_calls, started_ms, duration_ms, output, tail };
}

// Outputs from the stored task fill what the stream did not carry.
export function settleBoard(board: CampaignBoard, outputs: Record<string, { result?: string; success?: boolean }>): CampaignBoard {
    const nodes = board.nodes.map((n) => {
        const o = outputs[n.id];
        const text = str(o?.result);
        if (text === "(etapa não executada)") return { ...n, state: "skipped" as NodeState, output: "" };
        const state: NodeState =
            n.state === "done" || (o && o.success !== false && text && text !== "(etapa não concluída)")
                ? "done"
                : n.state === "waiting"
                  ? "skipped"
                  : "failed";
        return { ...n, state, output: n.output || text };
    });
    return { ...board, nodes };
}

export function boardFromRecord(run: RecordedCampaign): CampaignBoard {
    return {
        resumo: run.resumo,
        fallback: run.fallback,
        t0: 0,
        nodes: run.nodes.map((n) => ({ ...n, state: n.model ? "done" : "skipped", tail: "" })),
    };
}

// Columns for the board: each node sits one column right of its latest
// dependency, so parallel work lines up vertically.
export function columns(nodes: CampaignNode[]): CampaignNode[][] {
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const depth = new Map<string, number>();
    const d = (id: string, seen = new Set<string>()): number => {
        if (depth.has(id)) return depth.get(id)!;
        if (seen.has(id)) return 0;
        seen.add(id);
        const n = byId.get(id);
        const v = n && n.depends_on.length ? 1 + Math.max(...n.depends_on.map((x) => (byId.has(x) ? d(x, seen) : -1))) : 0;
        depth.set(id, v);
        return v;
    };
    const cols: CampaignNode[][] = [];
    for (const n of nodes) {
        const k = d(n.id);
        (cols[k] ||= []).push(n);
    }
    return cols.filter(Boolean).map((c) => c.sort((a, b) => a.position - b.position));
}

export function boardCost(board: CampaignBoard): number {
    return board.nodes.reduce((a, n) => a + n.cost_usd, 0);
}

// ---------------------------------------------------------------- the package

const field = (body: string, name: string) => {
    const m = body.match(new RegExp(`^\\**${name}\\**:\\s*(.+)$`, "mi"));
    return m ? m[1].replace(/\*\*/g, "").trim() : "";
};

// Splits the editor's package into its blocks. Mirrors parsePackage in
// scripts/leverpeak/export_run.mjs.
export function parsePackage(text: string): CampaignPackage {
    const sections: { heading: string; body: string[] }[] = [];
    let cur: { heading: string; body: string[] } | null = null;
    for (const line of String(text || "").split("\n")) {
        const h = line.match(/^##\s+(.+?)\s*$/);
        if (h) {
            cur = { heading: h[1], body: [] };
            sections.push(cur);
        } else if (cur) {
            cur.body.push(line);
        }
    }
    const pkg: CampaignPackage = { estrategia: null, criativos: [], notas: "", verificar: "" };
    for (const s of sections) {
        const body = s.body.join("\n").trim();
        const head = s.heading.toUpperCase();
        if (head.startsWith("ESTRAT")) {
            pkg.estrategia = {
                one_belief: field(body, "ONE BELIEF"),
                publico: field(body, "PÚBLICO"),
                mecanismo: field(body, "MECANISMO"),
                nivel_consciencia: field(body, "NÍVEL DE CONSCIÊNCIA"),
                alternativas: field(body, "ALTERNATIVAS")
                    .split(";")
                    .map((x) => x.trim())
                    .filter(Boolean),
            };
        } else if (head.startsWith("CRIATIVO")) {
            pkg.criativos.push(parseCreativeHeading(s.heading, body, pkg.criativos.length + 1));
        } else if (head.startsWith("NOTAS")) {
            pkg.notas = body;
        } else if (head.startsWith("VERIFICAR")) {
            pkg.verificar = body;
        }
    }
    return pkg;
}

function parseCreativeHeading(heading: string, texto: string, fallbackN: number): Creative {
    const parts = heading.split("·").map((x) => x.trim());
    const n = Number((parts[0].match(/\d+/) || [])[0]) || fallbackN;
    const tipo = /REELS/i.test(parts[1] || "") ? "reels" : "imagem";
    return { n, tipo, duracao: tipo === "reels" ? parts[2] || "" : "", heading, texto };
}

export function serializePackage(pkg: CampaignPackage): string {
    const out: string[] = [];
    if (pkg.estrategia) {
        const e = pkg.estrategia;
        out.push(
            "## ESTRATÉGIA",
            `ONE BELIEF: ${e.one_belief}`,
            `PÚBLICO: ${e.publico}`,
            `MECANISMO: ${e.mecanismo}`,
            `NÍVEL DE CONSCIÊNCIA: ${e.nivel_consciencia}`,
            `ALTERNATIVAS: ${e.alternativas.join("; ")}`,
            "",
        );
    }
    for (const c of pkg.criativos) out.push(`## ${c.heading}`, c.texto, "");
    if (pkg.notas) out.push("## NOTAS DO EDITOR", pkg.notas, "");
    out.push("## VERIFICAR", pkg.verificar || "Nada a verificar.");
    return out.join("\n");
}

export interface Adjustment {
    resumo: string;
    changed: number[];
    added: number[];
    pkg: CampaignPackage;
}

// Applies an lp_ajuste answer: creatives with the same number are replaced,
// new numbers are added, and the answer's new checks join the VERIFICAR list.
export function applyAdjustment(pkg: CampaignPackage, answer: string): Adjustment {
    const resumo = (answer.match(/^\s*\**AJUSTE\**:\s*(.+)$/im) || [])[1]?.replace(/\*\*/g, "").trim() || "";
    const delta = parsePackage(answer);
    const criativos = pkg.criativos.slice();
    const changed: number[] = [];
    const added: number[] = [];
    for (const c of delta.criativos) {
        const i = criativos.findIndex((x) => x.n === c.n);
        if (i >= 0) {
            criativos[i] = c;
            changed.push(c.n);
        } else {
            criativos.push(c);
            added.push(c.n);
        }
    }
    // The adjustment lists only its new checks: they join the package's list.
    const fresh = delta.verificar && !/^nada a verificar\.?$/i.test(delta.verificar.trim()) ? delta.verificar.trim() : "";
    return {
        resumo,
        changed,
        added,
        pkg: {
            estrategia: delta.estrategia || pkg.estrategia,
            criativos,
            notas: pkg.notas,
            verificar: [pkg.verificar.trim(), fresh].filter(Boolean).join("\n"),
        },
    };
}

// The labelled lines of one creative, in order. A label is either
// "GANCHO: text" or an all-caps line on its own ("ROTEIRO", "VARIAÇÕES A/B");
// lines without a label continue the previous field.
const UPPER = "A-ZÁÀÂÃÉÊÍÓÔÕÚÇ";
const LABEL_INLINE = new RegExp(`^\\**([${UPPER}][${UPPER}0-9 /·.\\-]{1,40}?)\\**:\\**\\s*(.*)$`);
const LABEL_ALONE = new RegExp(`^\\**([${UPPER}][${UPPER}0-9 /·.\\-]{1,30})\\**:?\\s*$`);

export function creativeFields(texto: string): { label: string; value: string }[] {
    const out: { label: string; value: string }[] = [];
    for (const raw of texto.split("\n")) {
        const line = raw.trim();
        const inline = line.match(LABEL_INLINE);
        const alone = inline ? null : line.match(LABEL_ALONE);
        if (inline) {
            out.push({ label: inline[1].trim(), value: inline[2].replace(/\*\*/g, "").trim() });
        } else if (alone) {
            out.push({ label: alone[1].trim(), value: "" });
        } else if (out.length) {
            const f = out[out.length - 1];
            f.value += (f.value ? "\n" : "") + raw;
        } else if (line) {
            out.push({ label: "", value: raw });
        }
    }
    return out.map((f) => ({ ...f, value: f.value.trim() }));
}

// Splits text around [VERIFICAR ...] marks so the page can flag them.
export function verifyMarks(text: string): { text: string; mark: boolean }[] {
    const parts: { text: string; mark: boolean }[] = [];
    const re = /\[VERIFICAR[^\]]*\]/gi;
    let last = 0;
    for (const m of text.matchAll(re)) {
        if (m.index! > last) parts.push({ text: text.slice(last, m.index), mark: false });
        parts.push({ text: m[0], mark: true });
        last = m.index! + m[0].length;
    }
    if (last < text.length) parts.push({ text: text.slice(last), mark: false });
    return parts;
}

// ---------------------------------------------------------------- replay

// The recorded board as it stood `t` ms into the real run: who was waiting,
// who was working and who had delivered. The plan line shows once the
// planner has delivered.
export function replayBoard(run: RecordedCampaign, t: number): CampaignBoard {
    const planner = run.nodes[0];
    const planReady = !planner || (planner.started_ms ?? 0) + (planner.duration_ms ?? 0) <= t;
    const nodes: CampaignNode[] = run.nodes
        .filter((n, i) => i === 0 || planReady)
        .map((n) => {
            const start = n.started_ms ?? 0;
            const end = start + (n.duration_ms ?? 0);
            const state: NodeState = !n.model ? "skipped" : t >= end ? "done" : t >= start ? "running" : "waiting";
            const done = state === "done";
            return {
                ...n,
                state,
                tail: state === "running" ? "escrevendo…" : "",
                output: done ? n.output : "",
                cost_usd: done ? n.cost_usd : 0,
                total_tokens: done ? n.total_tokens : 0,
                usage: done ? n.usage : null,
                searches: done ? n.searches : 0,
                duration_ms: done ? n.duration_ms : null,
                started_ms: state === "waiting" ? null : n.started_ms,
            };
        });
    return { resumo: planReady ? run.resumo : "", fallback: run.fallback, nodes, t0: 0 };
}

export function replayEnd(run: RecordedCampaign): number {
    return Math.max(run.duration_ms || 0, ...run.nodes.map((n) => (n.started_ms ?? 0) + (n.duration_ms ?? 0)));
}

// The campaign as a one-stage run, for the cost check table.
export function campaignAsRun(run: RecordedCampaign): RecordedRun {
    const nodes = run.nodes
        .filter((n) => n.model)
        .map((n) => ({
            id: n.id,
            label: n.label,
            role: n.role,
            tier: n.tier,
            effort: "",
            depends_on: n.depends_on,
            position: n.position,
            model: n.model,
            total_tokens: n.total_tokens,
            usage: n.usage ? { ...n.usage, cache_creation_1h_tokens: n.usage.cache_creation_1h_tokens || 0 } : null,
            cost_usd: n.cost_usd,
            cost_estimated: !n.usage,
            duration_ms: n.duration_ms,
            searches: n.searches,
            output: "",
        }));
    return {
        title: run.title,
        recorded_at: run.recorded_at,
        prices_per_mtok: run.prices_per_mtok,
        stages: [
            {
                id: "",
                name: run.title,
                duration_ms: run.duration_ms,
                tools_used: [],
                tools_invoked: 0,
                inputs: { pedido: run.pedido },
                nodes,
                cost_usd: run.cost_usd,
                total_tokens: run.total_tokens,
            },
        ],
        cost_usd: run.cost_usd,
        total_tokens: run.total_tokens,
        duration_ms: run.duration_ms || 0,
    };
}
