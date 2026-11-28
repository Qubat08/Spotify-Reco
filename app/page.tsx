import Link from "next/link";
import { getAccessToken } from "@/lib/session";
import { spotifyGet } from "@/lib/spotify";
import { readProfile } from "@/lib/profile";
import { readTaste } from "@/lib/taste";

type Me = { display_name: string };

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

  const [me, taste, profile] = await Promise.all([
    spotifyGet<Me>("/me", token),
    readTaste(token),
    readProfile(),
  ]);

  return (
    <main>
      <h1>Salut {me.display_name} 👋</h1>

      {!profile ? (
        <div className="card">
          <h2>Commençons par quelques questions</h2>
          <p>Dis-moi ce que tu écoutes et ce que tu veux éviter, pour orienter tes découvertes.</p>
          <Link className="btn" href="/onboarding">Répondre aux questions</Link>
        </div>
      ) : (
        <div className="card">
          <h2>Ton profil</h2>
          <p className="muted">Styles écoutés</p>
          <div className="tags">{profile.styles.map((s) => <span className="tag" key={s}>{s}</span>)}</div>
          {profile.bannedStyles.length > 0 && <>
            <p className="muted">Styles bannis</p>
            <div className="tags">{profile.bannedStyles.map((s) => <span className="tag ban" key={s}>{s}</span>)}</div>
          </>}
          {profile.artists.length > 0 && <>
            <p className="muted">Artistes que tu adores</p>
            <div className="tags">{profile.artists.map((s) => <span className="tag" key={s}>{s}</span>)}</div>
          </>}
          <p className="muted">Goût de la découverte : {profile.adventure}/5</p>
          <Link className="btn secondary" href="/onboarding">Modifier mes réponses</Link>
        </div>
      )}

      <div className="card">
        <h2>Ce que dit Spotify de tes goûts</h2>
        {taste.genres.length > 0 && <>
          <p className="muted">Genres dominants</p>
          <div className="tags">{taste.genres.map((g) => <span className="tag" key={g.name}>{g.name}</span>)}</div>
        </>}
        <div className="grid">
          <div>
            <p className="muted">Top artistes</p>
            <ol>{taste.topArtists.slice(0, 10).map((a) => <li key={a.url}><a href={a.url} target="_blank">{a.name}</a></li>)}</ol>
          </div>
          <div>
            <p className="muted">Top titres</p>
            <ol>{taste.topTracks.slice(0, 10).map((t) => <li key={t.url}><a href={t.url} target="_blank">{t.name}</a> <span className="muted">· {t.artist}</span></li>)}</ol>
          </div>
        </div>
        <p className="muted">Derniers titres likés</p>
        <ul>{taste.savedTracks.slice(0, 5).map((t) => <li key={t.url}><a href={t.url} target="_blank">{t.name}</a> <span className="muted">· {t.artist}</span></li>)}</ul>
      </div>

      <div className="card">
        <p>Prochaine étape : la boucle « j&apos;aime / j&apos;aime pas » avec des titres proposés par Last.fm.</p>
        <a className="btn secondary" href="/api/auth/logout">Se déconnecter</a>
      </div>
    </main>
  );
}
