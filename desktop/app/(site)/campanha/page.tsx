"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdjustChat } from "@/components/leverpeak/adjust-chat";
import { BriefBox, PEDIDO_HANDOFF } from "@/components/leverpeak/brief-box";
import { CampaignBoard } from "@/components/leverpeak/campaign-board";
import { PackageView } from "@/components/leverpeak/package-view";
import {
    applyAdjustment,
    CampaignPackage,
    RecordedCampaign,
    replayBoard,
    replayEnd,
} from "@/lib/leverpeak/campanha";
import { API_BASE, loadKey, saveKey } from "@/lib/leverpeak/live";
import { fmtDate, fmtUSD } from "@/lib/leverpeak/run";
import { ChatTurn, useCampanha } from "@/lib/leverpeak/use-campanha";
import recordedJson from "@/public/runs/campanha-bolo-de-pote.json";

const recorded = recordedJson as unknown as RecordedCampaign;
// The recorded run plays back in about half a minute.
const REPLAY_MS = 30000;

type Mode = "idle" | "live" | "replay";

// Recorded chat adjustments, applied in order on top of the recorded package.
function recordedChat(run: RecordedCampaign): { turns: ChatTurn[]; pkg: CampaignPackage } {
    let pkg = run.package;
    const turns: ChatTurn[] = [];
    for (const a of run.ajustes || []) {
        const adjustment = applyAdjustment(pkg, a.resposta);
        pkg = adjustment.pkg;
        turns.push({ role: "cliente", text: a.pedido }, { role: "mesa", text: a.resposta, adjustment, costUsd: a.cost_usd });
    }
    return { turns, pkg };
}

export default function CampanhaPage() {
    const [pedido, setPedido] = useState("");
    const [mode, setMode] = useState<Mode>("idle");
    const [notice, setNotice] = useState("");
    const [key, setKey] = useState("");
    const [keyDraft, setKeyDraft] = useState("");
    const [sessionId, setSessionId] = useState("");
    const [now, setNow] = useState(0);
    const [replayT, setReplayT] = useState(0);
    const live = useCampanha();
    const resultRef = useRef<HTMLDivElement>(null);

    const end = useMemo(() => replayEnd(recorded), []);
    const replayDone = mode === "replay" && replayT >= end;

    const startReplay = useCallback((why = "") => {
        setNotice(why);
        setPedido(recorded.pedido);
        setReplayT(0);
        setMode("replay");
    }, []);

    // Browser storage only exists after hydration (the site is a static
    // export), so the saved key and a brief handed over from the home page
    // are read once here.
    /* eslint-disable react-hooks/set-state-in-effect */
    useEffect(() => {
        const k = loadKey();
        setKey(k);
        setKeyDraft(k);
        setSessionId(`lp-${Date.now().toString(36)}`);
        const handed = window.sessionStorage.getItem(PEDIDO_HANDOFF);
        if (handed) {
            window.sessionStorage.removeItem(PEDIDO_HANDOFF);
            setPedido(handed);
        }
        const onHash = () => {
            if (window.location.hash === "#gravada") startReplay();
        };
        onHash();
        window.addEventListener("hashchange", onHash);
        return () => window.removeEventListener("hashchange", onHash);
    }, [startReplay]);
    /* eslint-enable react-hooks/set-state-in-effect */

    // Replay clock.
    useEffect(() => {
        if (mode !== "replay" || replayT >= end) return;
        const step = end / (REPLAY_MS / 100);
        const id = window.setInterval(() => setReplayT((t) => Math.min(end, t + step)), 100);
        return () => window.clearInterval(id);
    }, [mode, replayT, end]);

    // Live clock.
    useEffect(() => {
        if (mode !== "live" || live.run.finishedAt) return;
        const id = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(id);
    }, [mode, live.run.finishedAt]);

    const submit = () => {
        if (!key) {
            startReplay(
                "A mesa ao vivo usa créditos reais e abre só com a chave do dono. Abaixo, uma campanha gravada de verdade, com o pedido dela.",
            );
            return;
        }
        setNotice("");
        setMode("live");
        live.start(key, pedido.trim(), sessionId);
    };

    useEffect(() => {
        if (mode !== "idle") resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, [mode]);

    const replayChat = useMemo(() => recordedChat(recorded), []);
    const board = mode === "replay" ? replayBoard(recorded, replayT) : live.run.board;
    const elapsed =
        mode === "replay"
            ? replayT
            : live.run.startedAt
              ? (live.run.finishedAt || now || live.run.startedAt) - live.run.startedAt
              : null;
    const pkg = mode === "replay" ? (replayDone ? replayChat.pkg : null) : live.run.pkg;
    const turns = mode === "replay" ? replayChat.turns : live.chat;
    const running = mode === "live" && (live.run.status === "submitting" || live.run.status === "running");

    const tags = useMemo(() => {
        const t: Record<number, string> = {};
        for (const turn of turns) {
            turn.adjustment?.changed.forEach((n) => (t[n] = "Ajustado"));
            turn.adjustment?.added.forEach((n) => (t[n] = "Novo"));
        }
        return t;
    }, [turns]);

    return (
        <main>
            <section className="hero desk-hero">
                <div className="wrap">
                    <span className="eyebrow">Mesa de campanha · agentes Claude</span>
                    <h1 className="lp-h2">Escreva o que você vende.</h1>
                    <p className="lede">
                        A mesa monta o plano, pesquisa o público e a concorrência, escolhe a One Belief e escreve
                        roteiros de reels e anúncios de imagem. Depois você ajusta conversando.
                    </p>
                    <BriefBox
                        value={pedido}
                        onChange={setPedido}
                        onSubmit={submit}
                        busy={running}
                        submitLabel={running ? "A mesa está trabalhando" : "Montar campanha"}
                        aside={
                            <button type="button" className="btn" onClick={() => startReplay()}>
                                Ver campanha gravada
                            </button>
                        }
                    />
                    <details className="keybox">
                        <summary>{key ? "Modo ao vivo ligado" : "Modo ao vivo (só com chave)"}</summary>
                        <div className="row">
                            <label className="field" style={{ flex: "1 1 280px", marginBottom: 0 }}>
                                <span>Chave de acesso</span>
                                <input
                                    type="password"
                                    autoComplete="off"
                                    value={keyDraft}
                                    onChange={(e) => setKeyDraft(e.target.value)}
                                />
                            </label>
                            <button
                                type="button"
                                className="btn"
                                onClick={() => {
                                    saveKey(keyDraft.trim());
                                    setKey(keyDraft.trim());
                                }}
                            >
                                {key && key === keyDraft.trim() ? "Salva" : "Salvar"}
                            </button>
                        </div>
                        <p className="note">
                            Servidor: {API_BASE}. A chave fica só neste navegador e vai no cabeçalho de cada chamada.
                        </p>
                    </details>
                </div>
            </section>

            {mode !== "idle" ? (
                <section className="sec" ref={resultRef}>
                    <div className="wrap">
                        {notice ? <p className="alert">{notice}</p> : null}
                        {mode === "replay" ? (
                            <div className="row replay-bar">
                                <span className="chip dark">Gravada em {fmtDate(recorded.recorded_at)}</span>
                                <span className="small">
                                    Execução real, tocada em ritmo acelerado. Custo real: {fmtUSD(recorded.cost_usd)}.
                                </span>
                                {!replayDone ? (
                                    <button type="button" className="btn sm" onClick={() => setReplayT(end)}>
                                        Pular para o pacote
                                    </button>
                                ) : null}
                            </div>
                        ) : null}
                        {mode === "live" && live.run.error ? <p className="alert">{live.run.error}</p> : null}

                        <div className="sec-head">
                            <div>
                                <span className="eyebrow">A mesa trabalhando</span>
                                <h2 className="lp-h2">O plano.</h2>
                            </div>
                            <p>
                                Um planejador lê o pedido e decide quais pesquisas rodar e quantos criativos escrever.
                                Agentes da mesma etapa trabalham ao mesmo tempo.
                            </p>
                        </div>
                        {board.nodes.length ? (
                            <CampaignBoard board={board} elapsedMs={elapsed} />
                        ) : mode === "live" && live.run.status === "failed" ? (
                            <p className="agent-state">Nenhum agente começou.</p>
                        ) : (
                            <p className="agent-state on">O planejador está lendo o pedido</p>
                        )}
                    </div>
                </section>
            ) : null}

            {pkg ? (
                <section className="sec" id="pacote">
                    <div className="wrap">
                        <div className="sec-head">
                            <div>
                                <span className="eyebrow">Entregue pelo editor</span>
                                <h2 className="lp-h2">O pacote.</h2>
                            </div>
                            <p>
                                O editor dá nota a cada criativo, reescreve o que ficou fraco e põe na ordem em que
                                iria ao ar. O que precisa de confirmação vem marcado.
                            </p>
                        </div>
                        <PackageView pkg={pkg} tags={tags} />
                    </div>
                </section>
            ) : null}

            {pkg ? (
                <section className="sec" id="ajustes">
                    <div className="wrap">
                        <div className="sec-head">
                            <div>
                                <span className="eyebrow">Converse com a mesa</span>
                                <h2 className="lp-h2">Ajuste.</h2>
                            </div>
                            <p>
                                Peça a mudança em português. A mesa reescreve só o que mudou, mantém o resto e marca
                                no pacote o que foi ajustado.
                            </p>
                        </div>
                        <AdjustChat
                            turns={turns}
                            onSend={(text) => live.adjust(key, text, sessionId)}
                            disabledReason={
                                mode === "replay"
                                    ? "O chat roda no modo ao vivo, com a chave do dono."
                                    : !key
                                      ? "Salve a chave de acesso para ajustar."
                                      : undefined
                            }
                        />
                    </div>
                </section>
            ) : null}
        </main>
    );
}
