import "./globals.css";
import { cookies } from "next/headers";
import { Figtree } from "next/font/google";
import { PlayerProvider } from "./player";

// Police géométrique et ronde, proche de l'esprit des applis musicales (fichiers servis par le site lui-même).
const font = Figtree({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800", "900"], variable: "--font-sans", display: "swap" });

export const metadata = { title: "Spotify Reco", description: "Découvre de nouveaux artistes selon tes goûts" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Un seul lecteur pour tout le site : il continue de jouer quand on change de page.
  const jar = await cookies();
  const loggedIn = jar.has("sp_refresh") || jar.has("sp_access");
  return (
    <html lang="fr" className={font.variable}>
      <body>
        <PlayerProvider enabled={loggedIn}>{children}</PlayerProvider>
      </body>
    </html>
  );
}
