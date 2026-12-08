import Link from "next/link";
import SiteLayout from "./(site)/layout";

export default function NotFound() {
    return (
        <SiteLayout>
            <main>
                <section className="hero">
                    <div className="wrap">
                        <span className="eyebrow">Erro 404</span>
                        <h1 className="lp-h1">Página fora da mesa.</h1>
                        <p className="lede">Este endereço não existe. A campanha gravada e a mesa continuam aqui.</p>
                        <p style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 28 }}>
                            <Link className="btn" href="/">
                                Início
                            </Link>
                            <Link className="btn" href="/campanha/#gravada">
                                Ver campanha gravada
                            </Link>
                        </p>
                    </div>
                </section>
            </main>
        </SiteLayout>
    );
}
