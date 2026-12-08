import Link from "next/link";
import { IBM_Plex_Mono, Inter_Tight } from "next/font/google";
import { SiteNav } from "@/components/leverpeak/site-nav";
import "./site.css";

const interTight = Inter_Tight({
    variable: "--font-inter-tight",
    subsets: ["latin", "latin-ext"],
    weight: ["500", "600", "700", "800"],
});

const plexMono = IBM_Plex_Mono({
    variable: "--font-plex-mono",
    subsets: ["latin", "latin-ext"],
    weight: ["400", "500", "700"],
});

export default function SiteLayout({ children }: { children: React.ReactNode }) {
    return (
        <div className={`lp ${interTight.variable} ${plexMono.variable}`}>
            <div className="lp-page">
                <header className="lp-top">
                    <div className="wrap">
                        <Link className="wordmark" href="/">
                            Leverpeak<i>.</i>
                        </Link>
                        <SiteNav />
                    </div>
                </header>
                {children}
                <footer className="foot">
                    <div className="wrap">
                        <span>
                            Leverpeak. Mesa de campanha com agentes Claude, orquestrada em Temporal.
                        </span>
                        <span className="mono">Sonnet 5.5 · Opus 5.5</span>
                    </div>
                </footer>
            </div>
        </div>
    );
}
