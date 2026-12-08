"use client";

// Live mesa client. The access key travels in the X-API-Key header on every
// call, including the event stream (read with fetch, not EventSource), so it
// never lands in a URL or a server log.

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080").replace(/\/$/, "");
const KEY_STORAGE = "lp_access_key";

export function loadKey(): string {
    if (typeof window === "undefined") return "";
    return window.localStorage.getItem(KEY_STORAGE) || "";
}

export function saveKey(key: string) {
    if (key) window.localStorage.setItem(KEY_STORAGE, key);
    else window.localStorage.removeItem(KEY_STORAGE);
}

function headers(key: string, extra: Record<string, string> = {}): Record<string, string> {
    return key ? { ...extra, "X-API-Key": key } : extra;
}

export class LiveError extends Error {
    status: number;
    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

// The live server runs on the owner's machine and is not always on. When it
// is off the request fails before any response (or the tunnel answers with a
// gateway error), and the desk says so in plain words.
const OFFLINE = "O servidor da mesa está desligado agora. A campanha gravada continua disponível.";

async function call(url: string, init: RequestInit): Promise<Response> {
    let res: Response;
    try {
        res = await fetch(url, init);
    } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") throw e;
        throw new LiveError(0, OFFLINE);
    }
    if (res.status === 502 || res.status === 504 || res.status === 530) throw new LiveError(res.status, OFFLINE);
    return res;
}

function explain(status: number, body: string): string {
    let msg = body;
    try {
        const j = JSON.parse(body);
        msg = j.error || j.message || body;
    } catch {
        /* plain text */
    }
    if (status === 401 || status === 403) return "Chave de acesso recusada.";
    if (status === 429) return `Teto de gasto atingido: ${msg}`;
    if (status === 503) return `O servidor não conseguiu conferir o gasto e recusou por segurança: ${msg}`;
    return msg || `Erro ${status}`;
}

export async function submitFlow(
    key: string,
    template: string,
    query: string,
    sessionId: string,
    inputs: Record<string, string>,
): Promise<{ task_id: string; workflow_id: string }> {
    const res = await call(`${API_BASE}/api/v1/tasks`, {
        method: "POST",
        headers: headers(key, { "Content-Type": "application/json" }),
        body: JSON.stringify({ query, session_id: sessionId, context: { template, ...inputs } }),
    });
    const text = await res.text();
    if (!res.ok) throw new LiveError(res.status, explain(res.status, text));
    const j = JSON.parse(text);
    return { task_id: j.task_id, workflow_id: j.workflow_id || j.task_id };
}

export async function fetchTask(key: string, taskId: string) {
    const res = await call(`${API_BASE}/api/v1/tasks/${encodeURIComponent(taskId)}`, { headers: headers(key) });
    if (!res.ok) throw new LiveError(res.status, explain(res.status, await res.text()));
    return res.json();
}

export interface StreamEvent {
    event: string;
    data: Record<string, unknown>;
}

// Reads the SSE stream until it ends or the signal aborts.
export async function streamEvents(
    key: string,
    workflowId: string,
    onEvent: (e: StreamEvent) => void,
    signal: AbortSignal,
): Promise<void> {
    const res = await call(`${API_BASE}/api/v1/stream/sse?workflow_id=${encodeURIComponent(workflowId)}`, {
        headers: headers(key, { Accept: "text/event-stream" }),
        signal,
    });
    if (!res.ok || !res.body) throw new LiveError(res.status, explain(res.status, await res.text()));
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let cut: number;
        while ((cut = buf.indexOf("\n\n")) >= 0) {
            const block = buf.slice(0, cut);
            buf = buf.slice(cut + 2);
            let event = "message";
            const data: string[] = [];
            for (const line of block.split("\n")) {
                if (line.startsWith("event:")) event = line.slice(6).trim();
                else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
            }
            if (!data.length) continue;
            const raw = data.join("\n");
            if (raw === "[DONE]") {
                onEvent({ event: "done", data: {} });
                return;
            }
            try {
                onEvent({ event, data: JSON.parse(raw) });
            } catch {
                /* ignore malformed frames */
            }
        }
    }
}
