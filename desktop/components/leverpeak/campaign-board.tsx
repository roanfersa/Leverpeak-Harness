"use client";

import { useMemo, useState } from "react";
import { Reader } from "./reader";
import { CampaignBoard as Board, CampaignNode, columns } from "@/lib/leverpeak/campanha";
import { fmtDuration, fmtInt, fmtUSD, modelName } from "@/lib/leverpeak/run";

const STATE_LABEL: Record<CampaignNode["state"], string> = {
    waiting: "Na fila",
    running: "Trabalhando",
    done: "Entregue",
    failed: "Falhou",
    skipped: "Fora do plano",
};

const TIER_MODEL: Record<string, string> = {
    small: "claude-haiku-5-5",
    medium: "claude-sonnet-5-5",
    large: "claude-opus-5-5",
};

// Names each column of the board by what its agents do.
function stageName(col: CampaignNode[], index: number, last: boolean): string {
    if (index === 0) return "Plano";
    if (last && col.length === 1) return "Edição";
    if (col.every((n) => n.instance_of)) return "Criativos";
    if (col.length > 1) return "Pesquisa";
    return "Estratégia";
}

// Most agents working at the same moment, from their start and end times.
// Agents still working count until `now`; agents not started yet do not count.
export function peakParallel(nodes: CampaignNode[], now: number): number {
    const marks: [number, number][] = [];
    for (const n of nodes) {
        if (n.started_ms === null || n.state === "waiting") continue;
        const end = n.duration_ms ? n.started_ms + n.duration_ms : Math.max(now, n.started_ms + 1);
        marks.push([n.started_ms, 1], [end, -1]);
    }
    marks.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let cur = 0;
    let peak = 0;
    for (const [, d] of marks) {
        cur += d;
        peak = Math.max(peak, cur);
    }
    return peak;
}

function NodeCard({ node, selected, onSelect }: { node: CampaignNode; selected: boolean; onSelect: () => void }) {
    const model = node.model || TIER_MODEL[node.tier] || "";
    const active = node.state === "done" || node.state === "running" || node.state === "failed";
    return (
        <button
            type="button"
            className={`cnode ${node.state}${selected ? " sel" : ""}`}
            onClick={onSelect}
            aria-pressed={selected}
            disabled={node.state === "skipped"}
        >
            <span className={`agent-state${node.state === "running" ? " on" : ""}`}>{STATE_LABEL[node.state]}</span>
            <span className="cnode-title">{node.label}</span>
            <span className="agent-chips">
                <span className={`chip${model.includes("opus") ? " red" : " dark"}`}>{modelName(model)}</span>
                <span className="chip">{node.role}</span>
            </span>
            <span className="cnode-metrics">
                <span>{active && node.duration_ms ? fmtDuration(node.duration_ms) : "–"}</span>
                <b>{active && node.cost_usd ? fmtUSD(node.cost_usd, 3) : "–"}</b>
            </span>
            {node.state === "running" && node.tail ? <span className="agent-tail">{node.tail}</span> : null}
        </button>
    );
}

export function CampaignBoard({ board, elapsedMs }: { board: Board; elapsedMs?: number | null }) {
    const [selected, setSelected] = useState<string | null>(null);
    const cols = useMemo(() => columns(board.nodes.filter((n) => n.state !== "skipped")), [board.nodes]);
    const skipped = board.nodes.filter((n) => n.state === "skipped");
    const node = board.nodes.find((n) => n.id === selected) || null;
    const working = board.nodes.filter((n) => n.state !== "skipped");
    const done = working.filter((n) => n.state === "done").length;
    const cost = working.reduce((a, n) => a + n.cost_usd, 0);
    const searches = working.reduce((a, n) => a + n.searches, 0);

    return (
        <div className="cboard-wrap">
            {board.resumo ? (
                <p className="plan-line">
                    <span className="eyebrow">O plano da mesa</span>
                    {board.resumo}
                </p>
            ) : null}

            <div className="counts">
                <div className="count">
                    <b>
                        {done}/{working.length || "–"}
                    </b>
                    <span>agentes entregues</span>
                </div>
                <div className="count">
                    <b>{peakParallel(working, elapsedMs || 0) || "–"}</b>
                    <span>no auge, em paralelo</span>
                </div>
                <div className="count">
                    <b>{elapsedMs ? fmtDuration(elapsedMs) : "–"}</b>
                    <span>tempo</span>
                </div>
                <div className="count">
                    <b>{fmtUSD(cost)}</b>
                    <span>custo{searches ? `, ${searches} buscas na web` : ""}</span>
                </div>
            </div>

            <div className="cboard" style={{ ["--cols" as string]: cols.length || 1 }}>
                {cols.map((col, i) => (
                    <div className="cstage" key={i}>
                        <div className="cstage-head">
                            <span className="mono">{String(i + 1).padStart(2, "0")}</span>
                            <b>{stageName(col, i, i === cols.length - 1)}</b>
                            {col.length > 1 ? <span className="chip">{col.length} em paralelo</span> : null}
                        </div>
                        {col.map((n) => (
                            <NodeCard
                                key={n.id}
                                node={n}
                                selected={selected === n.id}
                                onSelect={() => setSelected(selected === n.id ? null : n.id)}
                            />
                        ))}
                    </div>
                ))}
            </div>

            {skipped.length ? (
                <p className="small">
                    O planejador deixou de fora: {skipped.map((n) => n.label.toLowerCase()).join(", ")}.
                </p>
            ) : null}

            {node ? (
                <Reader
                    node={{
                        label: node.label,
                        role: node.role,
                        model: node.model,
                        effort: "",
                        tokens: node.total_tokens,
                        cost: node.cost_usd,
                        usage: node.usage,
                        output: node.output || (node.state === "running" ? node.tail : ""),
                        tools: node.tools,
                        durationMs: node.duration_ms,
                    }}
                />
            ) : working.length ? (
                <p className="small">Clique num agente para ler o que ele entregou, com modelo, tokens e custo.</p>
            ) : null}
            {node && node.tool_calls ? (
                <p className="note">
                    {fmtInt(node.tool_calls)} chamadas de ferramenta
                    {node.searches ? `, ${node.searches} buscas na web (US$ 0,01 cada, já no custo)` : ""}.
                </p>
            ) : null}
        </div>
    );
}
