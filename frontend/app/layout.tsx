import "./globals.css";
import type { Metadata } from "next";
import {
  Anton,
  Bebas_Neue,
  Archivo_Black,
  Poppins,
  Bangers,
  Luckiest_Guy,
  Titan_One,
  Russo_One,
  Righteous,
  Permanent_Marker,
  Lato,
  Bungee,
  Alfa_Slab_One,
  Black_Ops_One,
  Pacifico,
  Lobster,
  Inter,
  JetBrains_Mono,
} from "next/font/google";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { CookieConsent } from "@/components/cookie-consent";
import { FirestoreCrashGuard } from "@/components/firestore-crash-guard";

// Interface type: Inter for the UI, JetBrains Mono for timecodes and figures.
const inter = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono", display: "swap" });

// Caption fonts — bundled so the editor/dialog previews render exactly like
// the final cloud-rendered captions.
const anton = Anton({ weight: "400", subsets: ["latin"], variable: "--font-caption-anton" });
const bebas = Bebas_Neue({ weight: "400", subsets: ["latin"], variable: "--font-caption-bebas" });
const archivo = Archivo_Black({ weight: "400", subsets: ["latin"], variable: "--font-caption-archivo" });
const poppins = Poppins({ weight: "700", subsets: ["latin"], variable: "--font-caption-poppins" });
const bangers = Bangers({ weight: "400", subsets: ["latin"], variable: "--font-caption-bangers" });
const luckiest = Luckiest_Guy({ weight: "400", subsets: ["latin"], variable: "--font-caption-luckiest" });
const titan = Titan_One({ weight: "400", subsets: ["latin"], variable: "--font-caption-titan" });
const russo = Russo_One({ weight: "400", subsets: ["latin"], variable: "--font-caption-russo" });
const righteous = Righteous({ weight: "400", subsets: ["latin"], variable: "--font-caption-righteous" });
const marker = Permanent_Marker({ weight: "400", subsets: ["latin"], variable: "--font-caption-marker" });
const lato = Lato({ weight: "900", subsets: ["latin"], variable: "--font-caption-lato" });
const bungee = Bungee({ weight: "400", subsets: ["latin"], variable: "--font-caption-bungee" });
const alfa = Alfa_Slab_One({ weight: "400", subsets: ["latin"], variable: "--font-caption-alfa" });
const blackops = Black_Ops_One({ weight: "400", subsets: ["latin"], variable: "--font-caption-blackops" });
const pacifico = Pacifico({ weight: "400", subsets: ["latin"], variable: "--font-caption-pacifico" });
const lobster = Lobster({ weight: "400", subsets: ["latin"], variable: "--font-caption-lobster" });

export const metadata: Metadata = {
  title: "ClipForge — Long videos into captioned vertical clips",
  description:
    "ClipForge automatically converts podcasts, YouTube videos and webinars into vertical, caption-ready clips for TikTok, Reels and Shorts.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${inter.variable} ${mono.variable} ${anton.variable} ${bebas.variable} ${archivo.variable} ${poppins.variable} ${bangers.variable} ${luckiest.variable} ${titan.variable} ${russo.variable} ${righteous.variable} ${marker.variable} ${lato.variable} ${bungee.variable} ${alfa.variable} ${blackops.variable} ${pacifico.variable} ${lobster.variable} font-sans`}
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem
          disableTransitionOnChange
        >
          <FirestoreCrashGuard />
          {children}
          <CookieConsent />
          <Toaster richColors position="top-right" />
        </ThemeProvider>
      </body>
    </html>
  );
}
