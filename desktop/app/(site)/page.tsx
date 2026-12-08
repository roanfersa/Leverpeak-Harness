import type { Metadata } from "next";
import Link from "next/link";
import { HomeBrief } from "@/components/leverpeak/home-brief";
import { creativeFields, RecordedCampaign } from "@/lib/leverpeak/campanha";
import { fmtDate, fmtDuration, fmtUSD } from "@/lib/leverpeak/run";
import recorded from "@/public/runs/campanha-bolo-de-pote.json";

export const metadata: Metadata = {
    title: { absolute: "Leverpeak · campanha com agentes Claude" },
    description:
        "Escreva em poucas linhas o que você vende. Agentes Claude pesquisam, escolhem a One Belief e entregam roteiros de reels e anúncios de imagem.",
};

const run = recorded as unknown as RecordedCampaign;
const agents = run.nodes.filter((n) => n.model).length;
const first = run.package.criativos[0];
const firstFields = first ? Object.fromEntries(creativeFields(first.texto).map((f) => [f.label.toUpperCase(), f.value])) : {};

const STEPS = [
    {
        t: "Plano",
        p: "Um planejador lê o pedido, preenche o que faltou e decide quais pesquisas rodar e quantos criativos escrever.",
    },
    {
        t: "Pesquisa",
        p: "Público, voz do cliente e concorrência, ao mesmo tempo, com busca na web e o método da casa.",
    },
    {
        t: "Estratégia",
        p: "Mecanismo único, a One Belief e o plano de ataque. As crenças que perderam aparecem como alternativas.",
    },
    {
        t: "Criativos",
        p: "Roteiros de reels e anúncios de imagem, cada um com sua abordagem, escritos em paralelo.",
    },
    {
        t: "Edição",
        p: "O editor dá nota a cada peça, reescreve o que ficou fraco e entrega o pacote na ordem de ir ao ar.",
    },
    {
        t: "Ajuste",
        p: "Você pede mudanças conversando. A mesa reescreve só o que mudou.",
    },
];

export default function Home() {
    return (
        <main>
            <section className="hero">
                <div className="wrap">
                    <span className="eyebrow">Mesa de campanha agêntica · somente Claude</span>
                    <h1 className="lp-h1">
                        Poucas linhas.
                        <br />A campanha.
                    </h1>
                    <p className="lede">
                        Escreva o que você vende. Uma mesa de agentes Claude pesquisa o público, escolhe a crença que
                        vai mover a venda e entrega roteiros de reels e anúncios de imagem prontos para revisão.
                    </p>
                    <HomeBrief />
                </div>
            </section>

            <section className="sec">
                <div className="wrap">
                    <div className="sec-head">
                        <div>
                            <span className="eyebrow">Como a mesa trabalha</span>
                            <h2 className="lp-h2">Seis etapas, nenhuma escolha sua.</h2>
                        </div>
                        <p>
                            Você não escolhe modelo, prompt nem etapa. A mesa decide o caminho a partir do pedido e
                            mostra cada agente trabalhando, com o que custou.
                        </p>
                    </div>
                    <div className="qualities steps">
                        {STEPS.map((s, i) => (
                            <div className="quality" key={s.t}>
                                <span className="n">{String(i + 1).padStart(2, "0")}</span>
                                <h4>{s.t}</h4>
                                <p>{s.p}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            <section className="sec dark">
                <div className="wrap">
                    <div className="sec-head">
                        <div>
                            <span className="eyebrow">Campanha real · gravada em {fmtDate(run.recorded_at)}</span>
                            <h2 className="lp-h2">Bolo de pote.</h2>
                        </div>
                        <p>&ldquo;{run.pedido}&rdquo;</p>
                    </div>
                    {run.package.estrategia ? (
                        <>
                            <span className="eyebrow" style={{ color: "var(--bg)" }}>
                                One Belief escolhida
                            </span>
                            <blockquote className="belief">
                                {run.package.estrategia.one_belief.replace(/^"|"$/g, "")}
                            </blockquote>
                        </>
                    ) : null}
                    {first && firstFields["GANCHO"] ? (
                        <div className="sheet y home-hook">
                            <span className="cf-label">
                                Criativo 1 · {first.tipo === "reels" ? `Reels · ${first.duracao}` : "Imagem"} · gancho
                            </span>
                            <p>{firstFields["GANCHO"]}</p>
                            {firstFields["TEXTO NA TELA"] ? (
                                <div className="cf screen">
                                    <p>{firstFields["TEXTO NA TELA"]}</p>
                                </div>
                            ) : null}
                        </div>
                    ) : null}
                    <div className="counts" style={{ marginTop: 40 }}>
                        <div className="count">
                            <b>{agents}</b>
                            <span>agentes</span>
                        </div>
                        <div className="count">
                            <b>{run.package.criativos.length}</b>
                            <span>criativos no pacote</span>
                        </div>
                        <div className="count">
                            <b>{fmtDuration(run.duration_ms)}</b>
                            <span>do pedido ao pacote</span>
                        </div>
                        <div className="count">
                            <b>{fmtUSD(run.cost_usd)}</b>
                            <span>custo real</span>
                        </div>
                    </div>
                    <div className="row" style={{ marginTop: 40 }}>
                        <Link className="btn copy" href="/campanha/#gravada">
                            Ver a campanha inteira
                        </Link>
                        <Link className="btn" href="/custo/" style={{ borderColor: "var(--sheet)", color: "var(--sheet)" }}>
                            Refazer a conta
                        </Link>
                    </div>
                </div>
            </section>
        </main>
    );
}
