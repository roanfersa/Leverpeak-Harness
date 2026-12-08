"use client";

import { useState } from "react";
import { CampaignPackage, Creative, creativeFields, verifyMarks } from "@/lib/leverpeak/campanha";

function Marked({ text }: { text: string }) {
    return (
        <>
            {verifyMarks(text).map((p, i) =>
                p.mark ? (
                    <mark key={i} className="verify" title="Confirme antes de publicar">
                        {p.text}
                    </mark>
                ) : (
                    <span key={i}>{p.text}</span>
                ),
            )}
        </>
    );
}

function Paragraphs({ text }: { text: string }) {
    return (
        <>
            {text
                .split(/\n{2,}/)
                .map((p) => p.trim())
                .filter(Boolean)
                .map((p, i) => (
                    <p key={i}>
                        <Marked text={p} />
                    </p>
                ))}
        </>
    );
}

// How each labelled field of a creative is drawn.
const BIG = new Set(["GANCHO", "HEADLINE"]);
const SCREEN = new Set(["TEXTO NA TELA"]);
const BODY = new Set(["ROTEIRO", "LEGENDA", "APOIO", "VARIAÇÕES A/B"]);
const SIDE = new Set(["ÂNGULO", "CTA", "DURAÇÃO", "POR QUE FUNCIONA", "VERIFICAR"]);

function CreativeCard({ c, tag }: { c: Creative; tag?: string }) {
    const [copied, setCopied] = useState(false);
    const fields = creativeFields(c.texto);
    const main = fields.filter((f) => !SIDE.has(f.label.toUpperCase()));
    const side = fields.filter((f) => SIDE.has(f.label.toUpperCase()));
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(c.texto);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
        } catch {
            /* clipboard blocked: nothing to do */
        }
    };
    return (
        <article className="creative" id={`criativo-${c.n}`}>
            <header className="creative-rail">
                <span className="creative-n">{String(c.n).padStart(2, "0")}</span>
                <span className={`chip${c.tipo === "reels" ? " red" : " dark"}`}>
                    {c.tipo === "reels" ? "Reels" : "Imagem"}
                </span>
                {c.duracao ? <span className="chip">{c.duracao}</span> : null}
                {tag ? <span className="chip y">{tag}</span> : null}
                <button type="button" className="btn sm" onClick={copy}>
                    {copied ? "Copiado" : "Copiar"}
                </button>
            </header>
            <div className="creative-main">
                {main.map((f, i) => {
                    const label = f.label.toUpperCase();
                    if (BIG.has(label))
                        return (
                            <div className="cf big" key={i}>
                                <span className="cf-label">{f.label}</span>
                                <p>
                                    <Marked text={f.value} />
                                </p>
                            </div>
                        );
                    if (SCREEN.has(label))
                        return (
                            <div className="cf screen" key={i}>
                                <span className="cf-label">{f.label}</span>
                                <p>{f.value}</p>
                            </div>
                        );
                    return (
                        <div className={`cf${BODY.has(label) ? " body" : ""}`} key={i}>
                            {f.label ? <span className="cf-label">{f.label}</span> : null}
                            <Paragraphs text={f.value} />
                        </div>
                    );
                })}
            </div>
            {side.length ? (
                <dl className="creative-side">
                    {side.map((f, i) => (
                        <div key={i}>
                            <dt>{f.label}</dt>
                            <dd>
                                <Marked text={f.value} />
                            </dd>
                        </div>
                    ))}
                </dl>
            ) : null}
        </article>
    );
}

export function PackageView({ pkg, tags }: { pkg: CampaignPackage; tags?: Record<number, string> }) {
    const e = pkg.estrategia;
    const reels = pkg.criativos.filter((c) => c.tipo === "reels").length;
    const images = pkg.criativos.length - reels;
    return (
        <div className="package">
            {e ? (
                <div className="strategy">
                    <span className="eyebrow">One Belief escolhida pela mesa</span>
                    <blockquote className="belief">
                        <Marked text={e.one_belief.replace(/^"|"$/g, "")} />
                    </blockquote>
                    <dl className="strategy-grid">
                        <div>
                            <dt>Público</dt>
                            <dd>
                                <Marked text={e.publico} />
                            </dd>
                        </div>
                        <div>
                            <dt>Mecanismo</dt>
                            <dd>
                                <Marked text={e.mecanismo} />
                            </dd>
                        </div>
                        <div>
                            <dt>Nível de consciência</dt>
                            <dd>
                                <Marked text={e.nivel_consciencia} />
                            </dd>
                        </div>
                    </dl>
                    {e.alternativas.length ? (
                        <div className="alts">
                            <span className="cf-label">Outras One Beliefs que a mesa considerou</span>
                            <ol>
                                {e.alternativas.map((a, i) => (
                                    <li key={i}>{a}</li>
                                ))}
                            </ol>
                        </div>
                    ) : null}
                </div>
            ) : null}

            <div className="package-head">
                <h3 className="lp-h3">
                    {pkg.criativos.length} criativos
                </h3>
                <span className="small">
                    {reels} reels, {images} {images === 1 ? "imagem" : "imagens"}. O primeiro é o que o editor
                    colocaria no ar primeiro.
                </span>
            </div>
            {pkg.criativos.map((c) => (
                <CreativeCard key={`${c.n}-${c.heading}`} c={c} tag={tags?.[c.n]} />
            ))}

            {pkg.notas || pkg.verificar ? (
                <div className="package-notes">
                    {pkg.notas ? (
                        <div>
                            <span className="cf-label">Notas do editor</span>
                            <Paragraphs text={pkg.notas} />
                        </div>
                    ) : null}
                    {pkg.verificar ? (
                        <div>
                            <span className="cf-label">Confirme antes de publicar</span>
                            <Paragraphs text={pkg.verificar} />
                        </div>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}
