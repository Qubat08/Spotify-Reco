import "./globals.css";
import { cookies } from "next/headers";
import { Bricolage_Grotesque } from "next/font/google";
import { PlayerProvider } from "./player";

// Une seule famille, à largeur et taille optique variables : serrée et dense pour les titres, aérée pour le texte.
const font = Bricolage_Grotesque({ subsets: ["latin"], axes: ["opsz", "wdth"], variable: "--font-sans", display: "swap" });

export const metadata = { title: "Spotify Reco", description: "Découvre de nouveaux artistes selon tes goûts" };

// Thème choisi dans le menu du profil (localStorage), posé avant le premier affichage pour éviter un flash clair.
const THEME_SCRIPT = `try{var t=localStorage.getItem("spotifyReco.theme");var d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light"}catch(e){}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Un seul lecteur pour tout le site : il continue de jouer quand on change de page.
  const jar = await cookies();
  const loggedIn = jar.has("sp_refresh") || jar.has("sp_access");
  return (
    <html lang="fr" className={font.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <PlayerProvider enabled={loggedIn}>{children}</PlayerProvider>
      </body>
    </html>
  );
}
