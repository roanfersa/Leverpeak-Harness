import type { Metadata } from "next";

export const metadata: Metadata = {
    title: "Mesa de campanha",
    description:
        "Escreva em poucas linhas o que você vende. Agentes Claude pesquisam, decidem a One Belief e entregam roteiros de reels e anúncios de imagem.",
};

export default function CampanhaLayout({ children }: { children: React.ReactNode }) {
    return children;
}
