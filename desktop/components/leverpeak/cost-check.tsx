"use client";

import { useState } from "react";
import { costTerms, fmtInt, fmtUSD, modelName, RecordedRun } from "@/lib/leverpeak/run";

// Anthropic bills each server-side web search on top of the tokens.
const SEARCH_FEE_USD = 0.01;

const rate = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

export function CostCheck({ run }: { run: RecordedRun }) {
    const rows = run.stages.flatMap((s) => s.nodes.map((n) => ({ stage: s.id, ...n })));
    const firstExact = rows.find((r) => r.usage && r.model.includes("opus")) || rows.find((r) => r.usage) || rows[0];
    const [pick, setPick] = useState(`${firstExact.stage}:${firstExact.id}`);
    const row = rows.find((r) => `${r.stage}:${r.id}` === pick) || firstExact;
    const terms = row.usage ? costTerms(row.model, row.usage, run.prices_per_mtok) : [];
    const searches = row.searches || 0;
    const sum = terms.reduce((s, t) => s + t.usd, 0) + searches * SEARCH_FEE_USD;
    const matches = row.usage ? Math.abs(sum - row.cost_usd) < 0.00005 : false;

    return (
        <div className="formula-grid">
            <div>
                <pre className="pre">
                    <span className="c">{"// por chamada ao Claude, gravado em token_usage\n"}</span>
                    <span className="k">custo</span>
                    {" = entrada      × preço_entrada\n"}
                    {"      + saída        × preço_saída\n"}
                    {"      + cache_lido   × preço_cache_lido\n"}
                    {"      + cache_5min   × preço_entrada × "}
                    <span className="r">1,25</span>
                    {"\n      + cache_1h     × preço_entrada × "}
                    <span className="r">2</span>
                    {"\n"}
                    {"      + buscas_web   × "}
                    <span className="r">0,01</span>
                    {"\n\n"}
                    <span className="k">custo_da_tarefa</span>
                    {" = Σ custo das chamadas\n"}
                    <span className="k">custo_do_dia</span>
                    {"    = Σ custo das tarefas do dia"}
                </pre>

                <table className="tbl static" style={{ marginTop: 24 }}>
                    <thead>
                        <tr>
                            <th>Modelo, US$ por milhão</th>
                            <th className="r">Entrada</th>
                            <th className="r">Saída</th>
                            <th className="r">Cache lido</th>
                        </tr>
                    </thead>
                    <tbody>
                        {Object.entries(run.prices_per_mtok).map(([m, p]) => (
                            <tr key={m}>
                                <td>{modelName(m)}</td>
                                <td className="r">{rate(p.input)}</td>
                                <td className="r">{rate(p.output)}</td>
                                <td className="r">{rate(p.cache_read)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                <p className="note" style={{ marginTop: 10 }}>
                    Tabela de config/models.yaml, a mesma que o orquestrador usa para cobrar e para barrar gasto.
                </p>
            </div>

            <div className="sheet">
                <span className="eyebrow">Confira um agente da execução real</span>
                <table className="tbl">
                    <thead>
                        <tr>
                            <th>Agente</th>
                            <th>Modelo</th>
                            <th className="r">Custo</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((r) => {
                            const key = `${r.stage}:${r.id}`;
                            return (
                                <tr key={key} className={key === pick ? "sel" : ""} onClick={() => setPick(key)}>
                                    <td>
                                        {r.stage ? `${r.stage} · ` : ""}
                                        {r.label}
                                    </td>
                                    <td>{modelName(r.model)}</td>
                                    <td className="r">
                                        {r.cost_estimated ? "≈ " : ""}
                                        {fmtUSD(r.cost_usd, 4)}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>

                <div className="proof">
                    {row.usage ? (
                        <>
                            {terms.map((t) => (
                                <div className="eq" key={t.label}>
                                    <span>
                                        {t.label}: {fmtInt(t.tokens)} × {rate(t.rate)}/M
                                        {t.factor !== 1 ? ` × ${rate(t.factor)}` : ""}
                                    </span>
                                    <span>{fmtUSD(t.usd, 4)}</span>
                                </div>
                            ))}
                            {searches ? (
                                <div className="eq">
                                    <span>
                                        buscas na web: {searches} × {fmtUSD(SEARCH_FEE_USD)}
                                    </span>
                                    <span>{fmtUSD(searches * SEARCH_FEE_USD, 4)}</span>
                                </div>
                            ) : null}
                            <div className="eq total">
                                <span>{row.label}</span>
                                <b>{fmtUSD(sum, 4)}</b>
                            </div>
                            <span className={`check ${matches ? "ok" : "off"}`}>
                                {matches
                                    ? `✓ Bate com o valor gravado: ${fmtUSD(row.cost_usd, 4)}`
                                    : `Diferença contra o gravado: ${fmtUSD(row.cost_usd, 4)}`}
                            </span>
                        </>
                    ) : (
                        <p className="small" style={{ marginTop: 12 }}>
                            Este agente rodou antes do registro por chamada, então só o total de tokens ficou guardado
                            ({fmtInt(row.total_tokens)}). O custo mostrado é estimado. Escolha outro agente para ver a
                            conta exata.
                        </p>
                    )}
                </div>
            </div>
        </div>
    );
}
