import "./globals.css";

export const metadata = { title: "Spotify Reco", description: "Découvre de nouveaux artistes selon tes goûts" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
