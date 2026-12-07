import type { Metadata } from "next";
import { Newsreader, Source_Sans_3 } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const sourceSans = Source_Sans_3({
    variable: "--font-source-sans",
    subsets: ["latin", "latin-ext"],
});

const newsreader = Newsreader({
    variable: "--font-newsreader",
    subsets: ["latin", "latin-ext"],
});

export const metadata: Metadata = {
    title: {
        default: "Leverpeak",
        template: "%s | Leverpeak",
    },
    description: "Mesa de campanha para um time de aquisição. Brief, peças, custo e confirmação antes de publicar.",
    keywords: ["Leverpeak", "campanha", "aquisição", "agentes"],
    authors: [{ name: "Leverpeak Lab" }],
    creator: "Leverpeak Lab",
    openGraph: {
        type: "website",
        locale: "pt_BR",
        siteName: "Leverpeak",
        title: "Leverpeak",
        description: "Mesa de campanha para um time de aquisição.",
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
        description: "Mesa de campanha para um time de aquisição.",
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
            <body
                className={`${sourceSans.variable} ${newsreader.variable} antialiased`}
            >
                <Providers>
                    {children}
                </Providers>
            </body>
        </html>
    );
}
