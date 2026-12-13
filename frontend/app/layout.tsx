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
  Kanit,
  Prompt,
  Mitr,
  Lilita_One,
  Chewy,
  Staatliches,
  Rubik_Mono_One,
  Passion_One,
  Dela_Gothic_One,
  Sigmar_One,
  Abril_Fatface,
  Shrikhand,
  Press_Start_2P,
  Monoton,
  Caveat_Brush,
  Special_Elite,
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

// Caption fonts are not preloaded: only the editor and caption previews
// use them, and preloading ~35 files on every page delayed every page.
// The browser still fetches each one the first time it is drawn.
// Caption fonts — bundled so the editor/dialog previews render exactly like
// the final cloud-rendered captions.
const anton = Anton({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-anton" });
const bebas = Bebas_Neue({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-bebas" });
const archivo = Archivo_Black({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-archivo" });
const poppins = Poppins({ weight: "700", subsets: ["latin"], preload: false, variable: "--font-caption-poppins" });
const bangers = Bangers({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-bangers" });
const luckiest = Luckiest_Guy({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-luckiest" });
const titan = Titan_One({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-titan" });
const russo = Russo_One({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-russo" });
const righteous = Righteous({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-righteous" });
const marker = Permanent_Marker({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-marker" });
const lato = Lato({ weight: "900", subsets: ["latin"], preload: false, variable: "--font-caption-lato" });
const bungee = Bungee({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-bungee" });
const alfa = Alfa_Slab_One({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-alfa" });
const blackops = Black_Ops_One({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-blackops" });
const pacifico = Pacifico({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-pacifico" });
const lobster = Lobster({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-lobster" });
// Thai-capable fonts (Kanit / Prompt / Mitr) load the thai subset too.
const f_kanit = Kanit({ weight: "700", subsets: ["latin", "thai"], preload: false, variable: "--font-caption-kanit" });
const f_prompt = Prompt({ weight: "700", subsets: ["latin", "thai"], preload: false, variable: "--font-caption-prompt" });
const f_mitr = Mitr({ weight: "700", subsets: ["latin", "thai"], preload: false, variable: "--font-caption-mitr" });
const f_lilita = Lilita_One({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-lilita" });
const f_chewy = Chewy({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-chewy" });
const f_staatliches = Staatliches({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-staatliches" });
const f_rubikmono = Rubik_Mono_One({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-rubikmono" });
const f_passion = Passion_One({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-passion" });
const f_dela = Dela_Gothic_One({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-dela" });
const f_sigmar = Sigmar_One({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-sigmar" });
const f_abril = Abril_Fatface({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-abril" });
const f_shrikhand = Shrikhand({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-shrikhand" });
const f_pressstart = Press_Start_2P({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-pressstart" });
const f_monoton = Monoton({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-monoton" });
const f_caveatbrush = Caveat_Brush({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-caveatbrush" });
const f_specialelite = Special_Elite({ weight: "400", subsets: ["latin"], preload: false, variable: "--font-caption-specialelite" });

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
        className={`${inter.variable} ${mono.variable} ${anton.variable} ${bebas.variable} ${archivo.variable} ${poppins.variable} ${bangers.variable} ${luckiest.variable} ${titan.variable} ${russo.variable} ${righteous.variable} ${marker.variable} ${lato.variable} ${bungee.variable} ${alfa.variable} ${blackops.variable} ${pacifico.variable} ${lobster.variable} ${f_kanit.variable} ${f_prompt.variable} ${f_mitr.variable} ${f_lilita.variable} ${f_chewy.variable} ${f_staatliches.variable} ${f_rubikmono.variable} ${f_passion.variable} ${f_dela.variable} ${f_sigmar.variable} ${f_abril.variable} ${f_shrikhand.variable} ${f_pressstart.variable} ${f_monoton.variable} ${f_caveatbrush.variable} ${f_specialelite.variable} font-sans`}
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
