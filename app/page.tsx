import { getAccessToken } from "@/lib/session";
import { spotifyGet } from "@/lib/spotify";

type Me = { display_name: string };
type TopArtists = { items: { name: string; genres: string[] }[] };

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const token = await getAccessToken().catch(() => null);

  if (!token) {
    return (
      <main>
        <h1>Spotify Reco</h1>
        <p>Découvre de nouveaux titres et artistes à partir de tes goûts.</p>
        {error && <p className="error">Connexion impossible : {error}</p>}
        <div className="card">
          <a className="btn" href="/api/auth/login">Se connecter avec Spotify</a>
        </div>
      </main>
    );
  }

  const me = await spotifyGet<Me>("/me", token);
  const top = await spotifyGet<TopArtists>("/me/top/artists?limit=5&time_range=medium_term", token);

  return (
    <main>
      <h1>Salut {me.display_name} 👋</h1>
      <p>La connexion à Spotify fonctionne. Voici tes 5 artistes du moment :</p>
      <div className="card">
        <ul>{top.items.map((a) => <li key={a.name}>{a.name}</li>)}</ul>
      </div>
      <div className="card">
        <p>Prochaine étape : les questions de départ et la boucle « j&apos;aime / j&apos;aime pas ».</p>
        <a className="btn secondary" href="/api/auth/logout">Se déconnecter</a>
      </div>
    </main>
  );
}
