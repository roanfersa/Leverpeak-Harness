"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function SiteNav() {
    const path = usePathname() || "/";
    const at = (p: string) => (path.startsWith(p) ? "page" : undefined);
    return (
        <nav className="lp-nav" aria-label="Seções">
            <Link className="hide-xs" href="/campanha/#gravada">
                Exemplo
            </Link>
            <Link href="/sistema/" aria-current={at("/sistema")}>
                Sistema
            </Link>
            <Link href="/custo/" aria-current={at("/custo")}>
                Custo
            </Link>
            <Link className="live" href="/campanha/" aria-current={at("/campanha")}>
                Mesa
            </Link>
        </nav>
    );
}
