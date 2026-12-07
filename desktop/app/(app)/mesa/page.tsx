"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { RadarCanvas } from "@/components/radar";
import { SwarmTaskBoard } from "@/components/swarm-task-board";
import { SessionCost } from "@/components/session-cost";
import {
    DRAFT_BRIEF_ID,
    PLAYBOOKS,
    launchPlaybook,
    mesaDb,
    playbookById,
    type CampaignBrief,
    type Playbook,
} from "@/lib/campaign";

function emptyBrief(id: string): CampaignBrief {
    return { id, title: "", brief: "", voice: "", updatedAt: Date.now() };
}

function MesaContent() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const sessionParam = searchParams.get("session_id");
    const playbookParam = searchParams.get("playbook");
    const briefId = sessionParam && sessionParam !== "new" ? sessionParam : DRAFT_BRIEF_ID;
    const sessionId = briefId === DRAFT_BRIEF_ID ? null : briefId;
    const highlighted = playbookById(playbookParam);
    const extraPlaybook = playbookParam && !highlighted ? playbookParam : null;

    const [brief, setBrief] = useState<CampaignBrief>(() => emptyBrief(briefId));
    const [ready, setReady] = useState(false);
    const [pedido, setPedido] = useState("");
    const [pending, setPending] = useState<Playbook | null>(null);
    const [submittingId, setSubmittingId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        document.title = "Mesa | Leverpeak";
    }, []);

    useEffect(() => {
        let cancelled = false;
        setReady(false);
        mesaDb.briefs.get(briefId).then((stored) => {
            if (cancelled) return;
            setBrief(stored ?? emptyBrief(briefId));
            setReady(true);
        }).catch(() => {
            if (cancelled) return;
            setBrief(emptyBrief(briefId));
            setReady(true);
        });
        return () => {
            cancelled = true;
        };
    }, [briefId]);

    useEffect(() => {
        if (!ready) return;
        const handle = window.setTimeout(() => {
            void mesaDb.briefs.put({ ...brief, id: briefId, updatedAt: Date.now() });
        }, 300);
        return () => window.clearTimeout(handle);
    }, [brief, briefId, ready]);

    async function send(playbookId: string) {
        if (!brief.brief.trim()) {
            setError("Escreva o brief antes de chamar o time.");
            return;
        }
        setError(null);
        setSubmittingId(playbookId);
        try {
            const result = await launchPlaybook({
                playbookId,
                brief: { ...brief, id: briefId },
                sessionId,
                pedido: pedido.trim() || undefined,
            });
            router.push(`/run-detail?id=${result.taskId}`);
        } catch (err) {
            const message = err instanceof Error ? err.message : "";
            setError(
                message === "Failed to fetch"
                    ? "O gateway não respondeu. Confira se o harness está em http://localhost:8080."
                    : message || "O gateway não recebeu o pedido.",
            );
        } finally {
            setSubmittingId(null);
            setPending(null);
        }
    }

    function onPlaybook(playbook: Playbook) {
        if (playbook.confirm) {
            setPending(playbook);
            return;
        }
        void send(playbook.id);
    }

    function onExtra(event: FormEvent) {
        event.preventDefault();
        if (!extraPlaybook) return;
        void send(extraPlaybook);
    }

    return (
        <div className="h-full overflow-y-auto">
            <div className="mx-auto grid max-w-6xl gap-8 p-4 sm:p-8 lg:grid-cols-[minmax(0,1.4fr)_minmax(260px,0.8fr)]">
                <section className="space-y-6 min-w-0">
                    <div className="space-y-2">
                        <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Leverpeak</p>
                        <h1 className="text-4xl text-balance">Mesa da campanha</h1>
                        <p className="max-w-xl text-muted-foreground">
                            O brief e a voz ficam nesta mesa. Pesquisa, copy e crítica disparam o canal. Publicar espera uma confirmação sua.
                        </p>
                    </div>

                    <div className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="campaign-title">Nome do ciclo</Label>
                            <Input
                                id="campaign-title"
                                value={brief.title}
                                placeholder="Lançamento de maio"
                                onChange={(event) => setBrief((current) => ({ ...current, title: event.target.value }))}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="campaign-brief">Brief</Label>
                            <Textarea
                                id="campaign-brief"
                                value={brief.brief}
                                rows={7}
                                placeholder="Para quem é, o que precisa acontecer e o que não pode ser dito."
                                onChange={(event) => setBrief((current) => ({ ...current, brief: event.target.value }))}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="campaign-voice">Voz</Label>
                            <Textarea
                                id="campaign-voice"
                                value={brief.voice}
                                rows={4}
                                placeholder="Como a marca fala. O que ela recusa."
                                onChange={(event) => setBrief((current) => ({ ...current, voice: event.target.value }))}
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="campaign-pedido">Pedido deste ciclo</Label>
                            <Textarea
                                id="campaign-pedido"
                                value={pedido}
                                rows={3}
                                placeholder="Opcional. Sem isso, cada playbook usa o pedido padrão."
                                onChange={(event) => setPedido(event.target.value)}
                            />
                        </div>
                    </div>

                    {error && (
                        <div className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                            {error}
                        </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2">
                        {PLAYBOOKS.map((playbook) => {
                            const active = highlighted?.id === playbook.id;
                            const busy = submittingId === playbook.id;
                            return (
                                <button
                                    key={playbook.id}
                                    type="button"
                                    disabled={submittingId !== null}
                                    onClick={() => onPlaybook(playbook)}
                                    className={`rounded-md border px-4 py-3 text-left transition-colors hover:bg-accent disabled:opacity-60 ${active ? "border-primary" : "border-border"}`}
                                >
                                    <span className="flex items-center justify-between gap-3">
                                        <span className="font-display text-xl">{playbook.label}</span>
                                        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                                    </span>
                                    <span className="mt-1 block text-sm text-muted-foreground">{playbook.detail}</span>
                                </button>
                            );
                        })}
                    </div>

                    {extraPlaybook && (
                        <form onSubmit={onExtra} className="rounded-md border px-4 py-3 space-y-3">
                            <p className="text-sm">
                                Playbook fora do time: <span className="font-medium">{extraPlaybook}</span>
                            </p>
                            <Button type="submit" disabled={submittingId !== null}>
                                {submittingId === extraPlaybook ? "Enviando…" : "Rodar este playbook"}
                            </Button>
                        </form>
                    )}
                </section>

                <aside className="space-y-4 min-w-0">
                    <div className="rounded-md border p-4 space-y-2">
                        <h2 className="text-2xl">Custo do ciclo</h2>
                        <SessionCost sessionId={sessionId} />
                    </div>
                    <div className="rounded-md border overflow-hidden">
                        <div className="border-b px-4 py-3">
                            <h2 className="text-2xl">Time</h2>
                            <p className="text-sm text-muted-foreground">
                                {sessionId ? "O radar acompanha a execução desta sessão." : "O radar enche quando um ciclo está em execução."}
                            </p>
                        </div>
                        {sessionId ? (
                            <div className="h-64">
                                <RadarCanvas />
                            </div>
                        ) : (
                            <p className="px-4 py-8 text-sm text-muted-foreground">
                                Nenhum ciclo aberto. Um playbook cria a sessão no gateway.
                            </p>
                        )}
                        <SwarmTaskBoard />
                    </div>
                </aside>
            </div>

            <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Publicar esta peça?</AlertDialogTitle>
                        <AlertDialogDescription>
                            A mesa só envia o playbook depois deste sim. O harness prepara a peça final e para. Ele não publica nem gasta.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Voltar</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={(event) => {
                                event.preventDefault();
                                if (pending) void send(pending.id);
                            }}
                        >
                            Enviar peça final
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

export default function MesaPage() {
    return (
        <Suspense fallback={<div className="flex h-full items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}>
            <MesaContent />
        </Suspense>
    );
}
