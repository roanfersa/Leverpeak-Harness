"use client";

import { useEffect, useState } from "react";
import { getSession } from "@/lib/revo/api";

interface SessionCostProps {
    sessionId: string | null;
    compact?: boolean;
}

export function SessionCost({ sessionId, compact = false }: SessionCostProps) {
    const [cost, setCost] = useState<number | null>(null);
    const [tokens, setTokens] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!sessionId || sessionId === "new") {
            setCost(null);
            setTokens(null);
            setError(null);
            return;
        }

        let cancelled = false;
        getSession(sessionId)
            .then((session) => {
                if (cancelled) return;
                setCost(session.total_cost_usd ?? 0);
                setTokens(session.tokens_used ?? 0);
                setError(null);
            })
            .catch((err: unknown) => {
                if (cancelled) return;
                setError(err instanceof Error ? err.message : "Falha ao ler o custo");
            });

        return () => {
            cancelled = true;
        };
    }, [sessionId]);

    if (!sessionId || sessionId === "new") {
        if (compact) return null;
        return (
            <p className="text-sm text-muted-foreground">
                O custo aparece quando este ciclo existe no gateway.
            </p>
        );
    }

    if (error) {
        return (
            <p className={compact ? "text-xs text-destructive max-w-40 truncate" : "text-sm text-destructive"}>
                Custo indisponível: {error}
            </p>
        );
    }

    if (cost === null || tokens === null) {
        return <p className="text-sm text-muted-foreground">Lendo custo…</p>;
    }

    const money = cost.toLocaleString("en-US", { style: "currency", currency: "USD" });
    const tokenLabel = `${tokens.toLocaleString("pt-BR")} tokens`;

    if (compact) {
        return (
            <p className="text-xs text-muted-foreground whitespace-nowrap" title={tokenLabel}>
                {money}
            </p>
        );
    }

    return (
        <p className="text-sm">
            <span className="font-medium">{money}</span>
            <span className="text-muted-foreground"> · {tokenLabel}</span>
        </p>
    );
}
