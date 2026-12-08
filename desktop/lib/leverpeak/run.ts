// Shared shapes and arithmetic for recorded and live Leverpeak runs.

export interface NodeUsage {
    input_tokens: number;
    output_tokens: number;
    cache_read_tokens: number;
    cache_creation_tokens: number;
    cache_creation_1h_tokens: number;
}

export interface RunNode {
    id: string;
    label: string;
    role: string;
    tier: string;
    effort: string;
    depends_on: string[];
    position: number;
    model: string;
    total_tokens: number;
    usage: NodeUsage | null;
    cost_usd: number;
    cost_estimated: boolean;
    duration_ms?: number | null;
    searches?: number;
    output: string;
}

export interface RunStage {
    id: string;
    name: string;
    duration_ms: number | null;
    tools_used: string[];
    tools_invoked: number;
    inputs: Record<string, string>;
    nodes: RunNode[];
    cost_usd: number;
    total_tokens: number;
}

export interface PriceRow {
    input: number;
    output: number;
    cache_read: number;
}

export interface RecordedRun {
    title: string;
    recorded_at: string | null;
    prices_per_mtok: Record<string, PriceRow>;
    stages: RunStage[];
    cost_usd: number;
    total_tokens: number;
    duration_ms: number;
}

// USD per million tokens, mirrored from config/models.yaml.
export const PRICES: Record<string, PriceRow> = {
    "claude-haiku-5-5": { input: 0.1, output: 0.5, cache_read: 0.01 },
    "claude-sonnet-5-5": { input: 2, output: 10, cache_read: 0.1 },
    "claude-opus-5-5": { input: 4, output: 20, cache_read: 0.2 },
};

export const MODEL_NAME: Record<string, string> = {
    "claude-haiku-5-5": "Haiku 5.5",
    "claude-sonnet-5-5": "Sonnet 5.5",
    "claude-opus-5-5": "Opus 5.5",
};

export function modelName(model: string): string {
    return MODEL_NAME[model] || model || "Claude";
}

export interface CostTerm {
    label: string;
    tokens: number;
    rate: number; // USD per million tokens
    factor: number;
    usd: number;
}

// The same arithmetic as pricing.CostForSplitWithCache for Anthropic:
// input and output at list price, cache reads at the model's read rate,
// 5-minute cache writes at 1.25x input, 1-hour cache writes at 2x input.
export function costTerms(model: string, u: NodeUsage, prices: Record<string, PriceRow> = PRICES): CostTerm[] {
    const p = prices[model];
    if (!p) return [];
    const write1h = u.cache_creation_1h_tokens || 0;
    const write5m = Math.max(0, (u.cache_creation_tokens || 0) - write1h);
    const term = (label: string, tokens: number, rate: number, factor = 1): CostTerm => ({
        label,
        tokens,
        rate,
        factor,
        usd: (tokens / 1e6) * rate * factor,
    });
    const terms = [
        term("entrada", u.input_tokens, p.input),
        term("saída", u.output_tokens, p.output),
        term("cache lido", u.cache_read_tokens || 0, p.cache_read),
        term("cache escrito 5 min", write5m, p.input, 1.25),
    ];
    if (write1h > 0) terms.push(term("cache escrito 1 h", write1h, p.input, 2));
    return terms;
}

export function costOf(model: string, u: NodeUsage, prices?: Record<string, PriceRow>): number {
    return costTerms(model, u, prices).reduce((s, t) => s + t.usd, 0);
}

const brl = new Intl.NumberFormat("pt-BR");

export function fmtUSD(n: number, digits = 2): string {
    return `US$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export function fmtInt(n: number): string {
    return brl.format(Math.round(n));
}

export function fmtDuration(ms: number | null | undefined): string {
    if (!ms || ms <= 0) return "–";
    const s = Math.round(ms / 1000);
    const m = Math.floor(s / 60);
    const r = s % 60;
    if (m === 0) return `${r} s`;
    return r ? `${m} min ${r} s` : `${m} min`;
}

export function fmtDate(iso: string | null): string {
    if (!iso) return "";
    const d = new Date(iso);
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });
}

export const TOOL_LABEL: Record<string, string> = {
    lp_buscar_angulos: "ângulos",
    lp_buscar_vieses: "vieses",
    lp_buscar_headlines: "biblioteca de headlines",
    lp_moldes_titulo: "moldes de título",
    lp_consultar_metodo: "método",
    web_search: "busca na web",
    web_fetch: "leitura de página",
    claude_web_search: "busca na web",
    claude_web_fetch: "leitura de página",
};
