"use client";

export const BRIEF_EXAMPLES = [
    "Tenho um curso online de bolo de pote para quem quer fazer renda extra vendendo em casa. Custa R$ 197, tem acesso por um ano e grupo de alunas no WhatsApp. Quero anúncios para o Instagram falando com mulheres que estão apertadas no fim do mês.",
    "Vendo uma mentoria de 8 semanas para nutricionistas recém-formadas conseguirem os primeiros 10 pacientes particulares. R$ 1.497 em até 12x. Quero reels para o Instagram.",
    "Loja online de café especial em grãos com assinatura mensal a partir de R$ 59. Quero anúncios para quem toma café de supermercado e acha que café bom é caro.",
];

export const PEDIDO_HANDOFF = "lp_pedido";

export function BriefBox({
    value,
    onChange,
    onSubmit,
    submitLabel,
    busy,
    aside,
}: {
    value: string;
    onChange: (v: string) => void;
    onSubmit: () => void;
    submitLabel: string;
    busy?: boolean;
    aside?: React.ReactNode;
}) {
    return (
        <form
            className="brief"
            onSubmit={(e) => {
                e.preventDefault();
                if (value.trim() && !busy) onSubmit();
            }}
        >
            <label className="brief-field">
                <span>O que você vende, para quem, e onde vai anunciar</span>
                <textarea
                    rows={4}
                    value={value}
                    maxLength={1500}
                    placeholder="Ex.: curso online de bolo de pote, R$ 197, para mulheres que querem renda extra. Anúncios no Instagram."
                    onChange={(e) => onChange(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && value.trim() && !busy) onSubmit();
                    }}
                />
            </label>
            <div className="brief-foot">
                <div className="row">
                    <span className="small">Exemplos:</span>
                    {BRIEF_EXAMPLES.map((ex, i) => (
                        <button key={i} type="button" className="btn sm" onClick={() => onChange(ex)}>
                            {["Bolo de pote", "Mentoria", "Café"][i]}
                        </button>
                    ))}
                </div>
                <div className="row">
                    {aside}
                    <button type="submit" className="btn copy" disabled={!value.trim() || busy}>
                        {submitLabel}
                    </button>
                </div>
            </div>
        </form>
    );
}
