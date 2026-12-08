import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
    title: "Sistema",
    description: "Como a mesa Leverpeak funciona por baixo: agentes Claude, plano dinâmico, workflows duráveis e teto de gasto.",
};

const QUALITIES = [
    {
        t: "Somente Claude",
        p: "Sonnet 5.5 planeja, pesquisa e escreve as imagens. Opus 5.5 decide o que pesa: a One Belief, os roteiros de reels e a edição final. O gateway recusa qualquer modelo que não seja Claude.",
    },
    {
        t: "Plano dinâmico",
        p: "Um planejador lê o pedido e decide quais pesquisas rodar e quantos criativos escrever, de que duração e com que abordagem. O fluxo é montado a partir dessa decisão.",
    },
    {
        t: "Em paralelo",
        p: "Agentes que não dependem um do outro trabalham ao mesmo tempo: as três pesquisas juntas, todos os criativos juntos. Um criativo que falha não derruba o pacote.",
    },
    {
        t: "Conhecimento privado",
        p: "Cinco ferramentas consultam ângulos, vieses, a biblioteca de headlines, moldes de título e o método. Pesquisa de público e de concorrência usa a busca na web do próprio Claude.",
    },
    {
        t: "Prompts no servidor",
        p: "Prompts e base de conhecimento vivem num pacote privado montado só no servidor. A API não os devolve, os eventos não os carregam, o repositório público não os tem.",
    },
    {
        t: "Ajuste por conversa",
        p: "Depois do pacote, você pede mudanças em português. Um editor reescreve só os criativos afetados e devolve o que mudou.",
    },
];

const ARCH = [
    { b: "Navegador", s: "site estático" },
    { b: "Gateway", s: "Go · chave, teto de gasto" },
    { b: "Orquestrador", s: "Go · Temporal" },
    { b: "Agent core", s: "Rust · sandbox WASI" },
    { b: "LLM service", s: "Python · ferramentas" },
    { b: "Claude", s: "Sonnet 5.5 · Opus 5.5" },
];

const BENEFITS: { b: string; p: React.ReactNode }[] = [
    {
        b: "Durável",
        p: "Cada campanha é um workflow Temporal. Se um processo cai no meio, a execução retoma do último passo concluído e não repete chamadas já pagas.",
    },
    {
        b: "Versionado",
        p: (
            <>
                Toda mudança de caminho entra atrás de <code>workflow.GetVersion</code>. Execuções antigas continuam
                reproduzíveis depois de cada deploy.
            </>
        ),
    },
    {
        b: "Fluxos declarados",
        p: "Cada fluxo é um template com nós, dependências, papel, modelo, esforço e limites por nó. O planejador só escolhe entre nós declarados, e o template é validado antes de rodar.",
    },
    {
        b: "Eventos com replay",
        p: "Os eventos passam por Redis Streams. Quem perde a conexão reconecta e recebe o que perdeu, na ordem.",
    },
    {
        b: "Livro-razão",
        p: (
            <>
                Postgres guarda tarefas e chamadas. <code>token_usage</code> tem uma linha por agente, e o total da tarefa
                é a soma delas, inclusive quando a execução falha no meio.
            </>
        ),
    },
    {
        b: "Teto de gasto",
        p: "Antes de aceitar uma tarefa o gateway soma o gasto do dia, do usuário e da sessão e conta execuções em andamento. Passou do teto, 429. Sem acesso ao banco, recusa com 503 em vez de deixar passar.",
    },
    {
        b: "Cache de prompt",
        p: "O contexto que se repete entre chamadas vai para o cache do Claude. Ler do cache custa 5% do preço de entrada.",
    },
    {
        b: "Ferramentas isoladas",
        p: "Ferramentas perigosas só rodam dentro de um fluxo, no agent-core em Rust com sandbox WASI. O gateway bloqueia execução direta.",
    },
    {
        b: "Portas fechadas",
        p: "Só a API de tarefas fica pública, atrás de chave. Temporal, banco e serviços internos nunca saem da rede privada.",
    },
];

export default function SistemaPage() {
    return (
        <main>
            <section className="sec dark" style={{ borderTop: 0 }}>
                <div className="wrap">
                    <div className="sec-head">
                        <div>
                            <span className="eyebrow">O sistema</span>
                            <h1 className="lp-h2">Um backend agêntico de produção.</h1>
                        </div>
                        <p>
                            A mesa roda sobre um orquestrador com workflows duráveis, registro de cada chamada e teto de
                            gasto. O mesmo backend serve a demonstração e o uso real.
                        </p>
                    </div>
                    <div className="arch" aria-label="Caminho de uma tarefa">
                        {ARCH.map((a) => (
                            <div key={a.b}>
                                <b>{a.b}</b>
                                <span>{a.s}</span>
                            </div>
                        ))}
                    </div>
                    <div className="qualities">
                        {QUALITIES.map((q, i) => (
                            <div className="quality" key={q.t}>
                                <span className="n">{String(i + 1).padStart(2, "0")}</span>
                                <h4>{q.t}</h4>
                                <p>{q.p}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            <section className="sec dark" id="backend">
                <div className="wrap">
                    <div className="sec-head">
                        <div>
                            <span className="eyebrow">O que o backend garante</span>
                            <h2 className="lp-h2">Por baixo da mesa.</h2>
                        </div>
                        <p>
                            O que separa um fluxo de agentes que roda uma vez de um que roda todo dia, com dinheiro de
                            verdade.
                        </p>
                    </div>
                    <div className="benefits">
                        {BENEFITS.map((x) => (
                            <div className="benefit" key={x.b}>
                                <b>{x.b}</b>
                                <p>{x.p}</p>
                            </div>
                        ))}
                    </div>
                    <div className="row" style={{ marginTop: 48 }}>
                        <Link className="btn copy" href="/campanha/">
                            Abrir a mesa
                        </Link>
                        <Link className="btn" href="/custo/" style={{ borderColor: "var(--sheet)", color: "var(--sheet)" }}>
                            Como o custo fecha
                        </Link>
                    </div>
                </div>
            </section>
        </main>
    );
}
