"use client";

import Link from "next/link";
import { PLAYBOOKS } from "@/lib/campaign";

export default function AgentsPage() {
    return (
        <div className="h-full overflow-y-auto p-4 sm:p-8">
            <div className="mx-auto max-w-3xl space-y-8">
                <div className="space-y-2">
                    <p className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Time</p>
                    <h1 className="text-4xl">Quem trabalha a campanha</h1>
                    <p className="text-muted-foreground">
                        Cada papel abre a mesa com o playbook correspondente. O brief que já estiver salvo continua valendo.
                    </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                    {PLAYBOOKS.map((playbook) => (
                        <Link
                            key={playbook.id}
                            href={`/mesa?playbook=${playbook.id}`}
                            className="rounded-md border px-4 py-4 transition-colors hover:bg-accent"
                        >
                            <span className="block text-2xl">{playbook.label}</span>
                            <span className="mt-2 block text-sm text-muted-foreground">{playbook.detail}</span>
                        </Link>
                    ))}
                </div>
            </div>
        </div>
    );
}
