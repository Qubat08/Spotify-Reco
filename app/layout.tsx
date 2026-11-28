import "./globals.css";
import { cookies } from "next/headers";
import { PlayerProvider } from "./player";

export const metadata = { title: "Spotify Reco", description: "Découvre de nouveaux artistes selon tes goûts" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Un seul lecteur pour tout le site : il continue de jouer quand on change de page.
  const jar = await cookies();
  const loggedIn = jar.has("sp_refresh") || jar.has("sp_access");
  return (
    <html lang="fr">
      <body>
        <PlayerProvider enabled={loggedIn}>{children}</PlayerProvider>
      </body>
    </html>
  );
}
