"use client";

import { useState } from "react";
import type { ChatTurn } from "@/lib/leverpeak/use-campanha";
import { fmtUSD } from "@/lib/leverpeak/run";

const IDEAS = [
    "Deixa o reels 1 com 30 segundos e o gancho em pergunta.",
    "Escreve mais uma imagem falando com quem já tentou vender e não deu certo.",
    "Troca o tom para algo mais leve, sem perder a conta do dinheiro.",
];

export function AdjustChat({
    turns,
    onSend,
    disabledReason,
}: {
    turns: ChatTurn[];
    onSend: (text: string) => void;
    disabledReason?: string;
}) {
    const [draft, setDraft] = useState("");
    const busy = turns.some((t) => t.pending);
    const disabled = Boolean(disabledReason) || busy;
    const send = () => {
        const text = draft.trim();
        if (!text || disabled) return;
        setDraft("");
        onSend(text);
    };
    return (
        <div className="chat">
            {turns.length ? (
                <ol className="chat-log">
                    {turns.map((t, i) => (
                        <li key={i} className={`turn ${t.role}${t.failed ? " failed" : ""}`}>
                            <span className="cf-label">{t.role === "cliente" ? "Você" : "Mesa"}</span>
                            {t.pending ? (
                                <p className="agent-state on">Ajustando o pacote</p>
                            ) : t.role === "mesa" && t.adjustment ? (
                                <>
                                    <p>{t.adjustment.resumo || "Pacote ajustado."}</p>
                                    <p className="small">
                                        {[
                                            t.adjustment.changed.length
                                                ? `Reescreveu ${t.adjustment.changed.map((n) => `#${n}`).join(", ")}`
                                                : "",
                                            t.adjustment.added.length
                                                ? `criou ${t.adjustment.added.map((n) => `#${n}`).join(", ")}`
                                                : "",
                                            t.costUsd ? fmtUSD(t.costUsd, 3) : "",
                                        ]
                                            .filter(Boolean)
                                            .join(" · ")}
                                    </p>
                                </>
                            ) : (
                                <p>{t.text}</p>
                            )}
                        </li>
                    ))}
                </ol>
            ) : null}

            <label className="field">
                <span>Peça um ajuste</span>
                <textarea
                    rows={3}
                    value={draft}
                    placeholder={IDEAS[0]}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
                    }}
                    disabled={Boolean(disabledReason)}
                />
            </label>
            <div className="row">
                <button type="button" className="btn copy" onClick={send} disabled={disabled || !draft.trim()}>
                    Ajustar
                </button>
                {disabledReason ? (
                    <span className="small">{disabledReason}</span>
                ) : (
                    IDEAS.slice(1).map((idea) => (
                        <button key={idea} type="button" className="btn sm" onClick={() => setDraft(idea)}>
                            {idea.length > 46 ? `${idea.slice(0, 44)}…` : idea}
                        </button>
                    ))
                )}
            </div>
        </div>
    );
}
