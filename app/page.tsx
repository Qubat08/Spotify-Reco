import Link from "next/link";
import { getAccessToken } from "@/lib/session";
import { spotifyGet } from "@/lib/spotify";
import { readProfile } from "@/lib/profile";
import { readTaste, pickImage, type TasteTrack } from "@/lib/taste";
import Nav from "./nav";

type Me = { display_name: string; images?: { url: string; width?: number | null }[] };

export const dynamic = "force-dynamic";

const ADVENTURE = ["", "Très proche de mes goûts", "Plutôt proche", "Un peu des deux", "Plutôt dépaysant", "Surprends-moi"];

function TrackRow({ t, rank }: { t: TasteTrack; rank?: number }) {
  return (
    <a className={`track ${rank ? "" : "no-rank"}`} href={t.url} target="_blank" rel="noreferrer">
      {rank && <span className="track-rank">{rank}</span>}
      {t.image ? <img className="cover" src={t.image} alt="" /> : <span className="cover" />}
      <span className="track-text">
        <div className="track-name">{t.name}</div>
        <div className="track-artist">{t.artist}</div>
      </span>
    </a>
  );
}

export default async function Home({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const token = await getAccessToken().catch(() => null);

  if (!token) {
    return (
      <>
        <Nav />
        <main className="landing">
          <div>
            <div className="hero">
              <span className="eyebrow">Découverte musicale</span>
              <h1>Trouve ta <span className="gradient-text">prochaine obsession</span> musicale</h1>
              <p>Connecte ton compte Spotify : on analyse ce que tu écoutes et on te propose des artistes et des titres que tu ne connais pas encore.</p>
            </div>
            {error && <p className="error">Connexion impossible : {error}</p>}
            <div className="actions">
              <a className="btn lg" href="/api/auth/login">Se connecter avec Spotify</a>
            </div>
            <div className="feature-row">
              <div className="card feature"><div className="feature-icon">🎧</div><h3>Tes goûts</h3><p>Tes top artistes, titres et derniers likes.</p></div>
              <div className="card feature"><div className="feature-icon">👍</div><h3>J&apos;aime / j&apos;aime pas</h3><p>Note des titres pour affiner les propositions.</p></div>
              <div className="card feature"><div className="feature-icon">✨</div><h3>Découvertes</h3><p>Des recos par style ou proches de tes artistes.</p></div>
            </div>
          </div>
        </main>
      </>
    );
  }

  const [me, taste, profile] = await Promise.all([
    spotifyGet<Me>("/me", token),
    readTaste(token),
    readProfile(),
  ]);
  const firstName = me.display_name?.split(" ")[0] ?? "";

  return (
    <>
      <Nav user={{ name: me.display_name, image: pickImage(me.images) ?? me.images?.[0]?.url ?? null }} />
      <main>
        <section className="hero">
          <span className="eyebrow">Ton espace</span>
          <h1>Salut <span className="gradient-text">{firstName}</span> 👋</h1>
          <p>Voici ce que Spotify sait de tes goûts. C&apos;est la base de tes futures découvertes.</p>
        </section>

        <section className="section">
          {!profile ? (
            <div className="card cta-card">
              <div>
                <h2>Commençons par quelques questions</h2>
                <p>Dis-moi ce que tu écoutes et ce que tu veux éviter, pour orienter tes découvertes.</p>
              </div>
              <Link className="btn" href="/onboarding">Répondre aux questions →</Link>
            </div>
          ) : (
            <div className="card">
              <div className="section-head" style={{ marginBottom: 8 }}>
                <h2>Ton profil</h2>
                <Link className="btn ghost" href="/onboarding">Modifier</Link>
              </div>
              <div className="profile-grid">
                <div>
                  <span className="eyebrow">Styles écoutés</span>
                  <div className="tags">
                    {profile.styles.length ? profile.styles.map((s) => <span className="tag on" key={s}>{s}</span>) : <span className="muted">—</span>}
                  </div>
                </div>
                {profile.bannedStyles.length > 0 && (
                  <div>
                    <span className="eyebrow">Styles bannis</span>
                    <div className="tags">{profile.bannedStyles.map((s) => <span className="tag ban" key={s}>{s}</span>)}</div>
                  </div>
                )}
                {profile.artists.length > 0 && (
                  <div>
                    <span className="eyebrow">Artistes adorés</span>
                    <div className="tags">{profile.artists.map((s) => <span className="tag" key={s}>{s}</span>)}</div>
                  </div>
                )}
                <div>
                  <span className="eyebrow">Goût de la découverte</span>
                  <div className="meter">{[1, 2, 3, 4, 5].map((i) => <span key={i} className={i <= profile.adventure ? "on" : ""} />)}</div>
                  <p className="meter-label">{ADVENTURE[profile.adventure]}</p>
                </div>
              </div>
            </div>
          )}
        </section>

        {taste.genres.length > 0 && (
          <section className="section">
            <div className="section-head"><h2>Tes genres dominants</h2></div>
            <div className="tags">{taste.genres.map((g) => <span className="tag" key={g.name}>{g.name}</span>)}</div>
          </section>
        )}

        <section className="section">
          <div className="section-head">
            <h2>Tes artistes du moment</h2>
            <span className="muted">6 derniers mois</span>
          </div>
          {taste.topArtists.length ? (
            <div className="artist-grid">
              {taste.topArtists.slice(0, 12).map((a, i) => (
                <a className="artist" key={a.url} href={a.url} target="_blank" rel="noreferrer">
                  {a.image ? <img className="artist-img" src={a.image} alt="" /> : <div className="artist-img" />}
                  <div className="artist-name">{a.name}</div>
                  <div className="artist-rank">#{i + 1}</div>
                </a>
              ))}
            </div>
          ) : <p className="empty">Pas encore assez d&apos;écoutes pour un classement.</p>}
        </section>

        <section className="section two-col">
          <div className="card">
            <div className="section-head"><h2>Top titres</h2></div>
            <div className="tracks">
              {taste.topTracks.slice(0, 10).map((t, i) => <TrackRow key={t.url} t={t} rank={i + 1} />)}
              {!taste.topTracks.length && <p className="empty">Rien pour l&apos;instant.</p>}
            </div>
          </div>
          <div className="card">
            <div className="section-head"><h2>Derniers likes</h2></div>
            <div className="tracks">
              {taste.savedTracks.slice(0, 8).map((t) => <TrackRow key={t.url} t={t} />)}
              {!taste.savedTracks.length && <p className="empty">Aucun titre liké.</p>}
            </div>
          </div>
        </section>

        <p className="muted next-step">Bientôt : la boucle « j&apos;aime / j&apos;aime pas » avec des titres proposés par Last.fm.</p>
      </main>
    </>
  );
}
