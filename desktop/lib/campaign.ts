import Dexie, { type EntityTable } from "dexie";
import { getTask, submitTask, updateSessionTitle } from "@/lib/revo/api";

export interface CampaignBrief {
    id: string;
    title: string;
    brief: string;
    voice: string;
    updatedAt: number;
}

class MesaDB extends Dexie {
    briefs!: EntityTable<CampaignBrief, "id">;

    constructor() {
        super("leverpeak-mesa");
        this.version(1).stores({
            briefs: "id",
        });
    }
}

export const mesaDb = new MesaDB();

export const DRAFT_BRIEF_ID = "draft";

export interface Playbook {
    id: string;
    label: string;
    detail: string;
    pedido: string;
    confirm: boolean;
}

export const PLAYBOOKS: Playbook[] = [
    {
        id: "pesquisa-campanha",
        label: "Pesquisa",
        detail: "Fontes, lacunas e o que muda a peça.",
        pedido: "Pesquise este brief. Devolva achados com fonte, lacunas e o que isso muda na peça.",
        confirm: false,
    },
    {
        id: "copy-campanha",
        label: "Copy",
        detail: "Uma peça, pronta para crítica.",
        pedido: "Escreva uma peça a partir deste brief e desta voz. Uma versão só.",
        confirm: false,
    },
    {
        id: "critica-campanha",
        label: "Crítica",
        detail: "O que foge da voz, sem reescrever a peça.",
        pedido: "Critique contra o brief e a voz. Aponte o que foge, o que falta e a correção curta. Não reescreva a peça.",
        confirm: false,
    },
    {
        id: "publicar-campanha",
        label: "Publicar",
        detail: "Peça final. Só segue depois da confirmação.",
        pedido: "Feche a peça final e pare. Não afirme que ela foi publicada.",
        confirm: true,
    },
];

export function playbookById(id: string | null): Playbook | undefined {
    if (!id) return undefined;
    return PLAYBOOKS.find((item) => item.id === id);
}

export function buildCampaignQuery(brief: Pick<CampaignBrief, "brief" | "voice">, pedido: string): string {
    return [
        "Brief da campanha:",
        brief.brief.trim(),
        "",
        "Voz da marca:",
        brief.voice.trim() || "(não informada)",
        "",
        "Pedido:",
        pedido.trim(),
    ].join("\n");
}

export async function launchPlaybook(options: {
    playbookId: string;
    brief: CampaignBrief;
    sessionId?: string | null;
    pedido?: string;
}): Promise<{ taskId: string; sessionId: string | null }> {
    const known = playbookById(options.playbookId);
    const pedido = options.pedido?.trim() || known?.pedido || "Execute o playbook selecionado com o brief e a voz.";
    const sessionId = options.sessionId && options.sessionId !== "new" ? options.sessionId : undefined;

    const response = await submitTask({
        query: buildCampaignQuery(options.brief, pedido),
        session_id: sessionId,
        skill: options.playbookId,
    });

    let resolvedSessionId = sessionId ?? null;
    try {
        const task = await getTask(response.task_id);
        const fromTask = typeof task?.session_id === "string" ? task.session_id : null;
        if (fromTask) {
            resolvedSessionId = fromTask;
        }
    } catch {
        // O canal ainda abre pelo task id. A sessão pode chegar no detalhe.
    }

    if (resolvedSessionId) {
        await mesaDb.briefs.put({
            ...options.brief,
            id: resolvedSessionId,
            updatedAt: Date.now(),
        });
        const title = options.brief.title.trim();
        if (title) {
            try {
                await updateSessionTitle(resolvedSessionId, title);
            } catch {
                // Título é conveniência. O ciclo segue sem ele.
            }
        }
    }

    return { taskId: response.task_id, sessionId: resolvedSessionId };
}
