"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { fmtInt, fmtUSD, modelName, NodeUsage, TOOL_LABEL } from "@/lib/leverpeak/run";

export interface ReaderNode {
    label: string;
    role: string;
    model: string;
    effort: string;
    tokens: number;
    cost: number;
    estimated?: boolean;
    usage?: NodeUsage | null;
    output: string;
    tools?: string[];
    durationMs?: number | null;
}

export function Reader({ node, empty }: { node: ReaderNode | null; empty?: string }) {
    if (!node) {
        return (
            <div className="reader">
                <aside>
                    <span className="eyebrow">Saída</span>
                </aside>
                <p className="small">{empty || "Escolha um agente para ler o que ele entregou."}</p>
            </div>
        );
    }
    return (
        <div className="reader">
            <aside>
                <span className="eyebrow">Saída do agente</span>
                <div className="lp-h3">{node.label}</div>
                <dl>
                    <dt>Modelo</dt>
                    <dd>{modelName(node.model)}</dd>
                    <dt>Papel</dt>
                    <dd>{node.role}</dd>
                    {node.effort ? (
                        <>
                            <dt>Esforço</dt>
                            <dd>{node.effort === "adaptive" ? "adaptativo" : node.effort}</dd>
                        </>
                    ) : null}
                    {node.usage ? (
                        <>
                            <dt>Entrada · saída</dt>
                            <dd>
                                {fmtInt(node.usage.input_tokens)} · {fmtInt(node.usage.output_tokens)}
                            </dd>
                            <dt>Cache lido · escrito</dt>
                            <dd>
                                {fmtInt(node.usage.cache_read_tokens)} · {fmtInt(node.usage.cache_creation_tokens)}
                            </dd>
                        </>
                    ) : (
                        <>
                            <dt>Tokens</dt>
                            <dd>{fmtInt(node.tokens)}</dd>
                        </>
                    )}
                    <dt>Custo</dt>
                    <dd>
                        {node.estimated ? "≈ " : ""}
                        {fmtUSD(node.cost, 4)}
                    </dd>
                    {node.durationMs ? (
                        <>
                            <dt>Tempo</dt>
                            <dd>{Math.round(node.durationMs / 1000)} s</dd>
                        </>
                    ) : null}
                    {node.tools && node.tools.length ? (
                        <>
                            <dt>Ferramentas</dt>
                            <dd>{node.tools.map((t) => TOOL_LABEL[t] || t).join(", ")}</dd>
                        </>
                    ) : null}
                </dl>
            </aside>
            <div className="md">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{node.output || "_Sem texto._"}</ReactMarkdown>
            </div>
        </div>
    );
}
