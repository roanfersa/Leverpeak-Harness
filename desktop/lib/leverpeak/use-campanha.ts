"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
    Adjustment,
    applyAdjustment,
    applyEvent,
    CampaignBoard,
    CampaignPackage,
    emptyBoard,
    parsePackage,
    serializePackage,
    settleBoard,
} from "./campanha";
import { fetchTask, LiveError, streamEvents, submitFlow } from "./live";

export type RunStatus = "idle" | "submitting" | "running" | "done" | "failed";

export interface CampaignRun {
    status: RunStatus;
    taskId: string;
    board: CampaignBoard;
    pkg: CampaignPackage | null;
    error: string;
    costUsd: number;
    startedAt: number | null;
    finishedAt: number | null;
}

export interface ChatTurn {
    role: "cliente" | "mesa";
    text: string;
    adjustment?: Adjustment;
    costUsd?: number;
    pending?: boolean;
    failed?: boolean;
}

const idle: CampaignRun = {
    status: "idle",
    taskId: "",
    board: emptyBoard(),
    pkg: null,
    error: "",
    costUsd: 0,
    startedAt: null,
    finishedAt: null,
};

const num = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : 0);
const TERMINAL = /(COMPLETED|FAILED|CANCELLED|TIMEOUT)$/;

async function waitTask(key: string, taskId: string) {
    // The status turns terminal a moment before the node outputs are saved,
    // so a finished task gets a few seconds for its metadata to land.
    let grace = 6;
    for (let i = 0; i < 400; i++) {
        const task = await fetchTask(key, taskId);
        if (TERMINAL.test(String(task.status || ""))) {
            if (task.metadata?.template || grace-- <= 0) return task;
            await new Promise((r) => setTimeout(r, 1500));
            continue;
        }
        await new Promise((r) => setTimeout(r, 3000));
    }
    throw new Error("A execução passou do tempo de espera.");
}

interface TaskCost {
    metadata?: { cost_usd?: unknown };
    usage?: { estimated_cost?: unknown; cost_usd?: unknown };
}

const taskCost = (task: TaskCost) =>
    num(task?.metadata?.cost_usd) || num(task?.usage?.estimated_cost) || num(task?.usage?.cost_usd);

export function useCampanha() {
    const [run, setRun] = useState<CampaignRun>(idle);
    const [chat, setChat] = useState<ChatTurn[]>([]);
    const abort = useRef<AbortController | null>(null);

    useEffect(() => () => abort.current?.abort(), []);

    const start = useCallback(async (key: string, pedido: string, sessionId: string) => {
        abort.current?.abort();
        const ctrl = new AbortController();
        abort.current = ctrl;
        setChat([]);
        setRun({ ...idle, status: "submitting", startedAt: Date.now() });
        let taskId = "";
        try {
            const sub = await submitFlow(key, "lp_campanha", pedido, sessionId, { pedido });
            taskId = sub.task_id;
            setRun((r) => ({ ...r, status: "running", taskId }));
            await streamEvents(
                key,
                sub.workflow_id,
                ({ event, data }) => {
                    const type = String(data.type || event);
                    if (type === "WORKFLOW_COMPLETED" || type === "WORKFLOW_FAILED") ctrl.abort();
                    setRun((r) => ({ ...r, board: applyEvent(r.board, type, data) }));
                },
                ctrl.signal,
            ).catch((e) => {
                if (!ctrl.signal.aborted) throw e;
            });
            const task = await waitTask(key, taskId);
            const ok = /COMPLETED$/.test(String(task.status));
            const outputs = task.metadata?.template?.nodes || {};
            const final = String(task.result || "");
            setRun((r) => {
                const board = settleBoard(r.board, outputs);
                return {
                    ...r,
                    board,
                    status: ok ? "done" : "failed",
                    pkg: ok ? parsePackage(final) : null,
                    error: ok ? "" : String(task.error || task.message || "A execução falhou."),
                    costUsd: taskCost(task) || board.nodes.reduce((a, n) => a + n.cost_usd, 0),
                    finishedAt: Date.now(),
                };
            });
        } catch (e) {
            if (taskId && !(e instanceof LiveError)) {
                // The stream dropped; the task keeps running server-side.
                try {
                    const task = await waitTask(key, taskId);
                    const ok = /COMPLETED$/.test(String(task.status));
                    setRun((r) => ({
                        ...r,
                        board: settleBoard(r.board, task.metadata?.template?.nodes || {}),
                        status: ok ? "done" : "failed",
                        pkg: ok ? parsePackage(String(task.result || "")) : null,
                        error: ok ? "" : String(task.error || "A execução falhou."),
                        costUsd: taskCost(task),
                        finishedAt: Date.now(),
                    }));
                    return;
                } catch {
                    /* fall through */
                }
            }
            setRun((r) => ({
                ...r,
                status: "failed",
                error: e instanceof Error ? e.message : String(e),
                finishedAt: Date.now(),
            }));
        }
    }, []);

    // One chat message = one lp_ajuste run over the current package.
    const adjust = useCallback(
        async (key: string, pedido: string, sessionId: string) => {
            const pkg = run.pkg;
            if (!pkg) return;
            setChat((c) => [...c, { role: "cliente", text: pedido }, { role: "mesa", text: "", pending: true }]);
            const finish = (turn: ChatTurn) =>
                setChat((c) => {
                    const next = c.slice();
                    next[next.length - 1] = turn;
                    return next;
                });
            try {
                const sub = await submitFlow(key, "lp_ajuste", pedido, sessionId, {
                    pacote: serializePackage(pkg),
                    pedido,
                });
                const task = await waitTask(key, sub.task_id);
                if (!/COMPLETED$/.test(String(task.status))) throw new Error(String(task.error || "O ajuste falhou."));
                const answer = String(task.result || "");
                const adjustment = applyAdjustment(pkg, answer);
                const cost = taskCost(task);
                setRun((r) => ({ ...r, pkg: adjustment.pkg, costUsd: r.costUsd + cost }));
                finish({ role: "mesa", text: answer, adjustment, costUsd: cost });
            } catch (e) {
                finish({ role: "mesa", text: e instanceof Error ? e.message : String(e), failed: true });
            }
        },
        [run.pkg],
    );

    const reset = useCallback(() => {
        abort.current?.abort();
        setRun(idle);
        setChat([]);
    }, []);

    return { run, chat, start, adjust, reset, setRun, setChat };
}
