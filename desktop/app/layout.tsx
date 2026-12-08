import type { Metadata } from "next";
import "./globals.css";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
const DESCRIPTION = "Escreva poucas linhas sobre o que você vende. A mesa pesquisa, escolhe a crença central e entrega 3 reels e 2 anúncios de imagem.";

export const metadata: Metadata = {
    metadataBase: new URL(SITE_URL),
    title: {
        default: "Leverpeak",
        template: "%s | Leverpeak",
    },
    description: DESCRIPTION,
    keywords: ["Leverpeak", "campanha", "aquisição", "agentes"],
    authors: [{ name: "Leverpeak Lab" }],
    creator: "Leverpeak Lab",
    openGraph: {
        type: "website",
        locale: "pt_BR",
        siteName: "Leverpeak",
        title: "Leverpeak",
        description: DESCRIPTION,
        images: [
            {
                url: "/og-image.png",
                width: 1200,
                height: 630,
                alt: "Leverpeak",
            },
        ],
    },
    twitter: {
        card: "summary_large_image",
        title: "Leverpeak",
        description: DESCRIPTION,
        images: ["/og-image.png"],
    },
    icons: {
        icon: "/favicon.ico",
        apple: "/apple-touch-icon.png",
    },
    manifest: "/manifest.json",
};

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="pt-BR" suppressHydrationWarning>
            <body className="antialiased">
                {children}
            </body>
        </html>
    );
}
