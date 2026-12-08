import type { Metadata } from "next";
import { CostCheck } from "@/components/leverpeak/cost-check";
import { campaignAsRun, RecordedCampaign } from "@/lib/leverpeak/campanha";
import { fmtDate, fmtUSD } from "@/lib/leverpeak/run";
import recorded from "@/public/runs/campanha-bolo-de-pote.json";

export const metadata: Metadata = {
    title: "Custo",
    description: "Cada chamada ao Claude fica registrada. Refaça a conta de qualquer agente de uma campanha real.",
};

const campaign = recorded as unknown as RecordedCampaign;
const run = campaignAsRun(campaign);

export default function CustoPage() {
    return (
        <main>
            <section className="sec" style={{ borderTop: 0 }}>
                <div className="wrap">
                    <div className="sec-head">
                        <div>
                            <span className="eyebrow">
                                Custo verificável · campanha gravada em {fmtDate(campaign.recorded_at)}
                            </span>
                            <h1 className="lp-h2">A conta fecha.</h1>
                        </div>
                        <p>
                            Cada agente grava entrada, saída, cache e buscas na web. O custo do agente, da campanha e do
                            dia sai dessa tabela, com a fórmula abaixo. Esta campanha custou {fmtUSD(campaign.cost_usd)}.
                            Escolha um agente e refaça a conta.
                        </p>
                    </div>
                    <CostCheck run={run} />
                </div>
            </section>
        </main>
    );
}
