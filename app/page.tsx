import Link from "next/link";
import { getAccessToken } from "@/lib/session";
import { RateLimitError, spotifyCooldownUntil } from "@/lib/spotify";
import { pauseEnd } from "@/lib/pause";
import { readProfile } from "@/lib/profile";
import { readTaste, readMe, pickImage, type Me } from "@/lib/taste";
import { PlayableTrack } from "./player";
import Nav from "./nav";
import { appUri } from "@/lib/links";


export const dynamic = "force-dynamic";

const ADVENTURE = ["", "Très proche de mes goûts", "Plutôt proche", "Un peu des deux", "Plutôt dépaysant", "Surprends-moi"];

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

  let me: Me, taste: Awaited<ReturnType<typeof readTaste>>;
  const profile = await readProfile();
  try {
    [me, taste] = await Promise.all([readMe(token), readTaste(token)]);
  } catch (e) {
    if (!(e instanceof RateLimitError)) throw e;
    // Pause Spotify et aucune copie de tes goûts : simple message.
    return (
      <>
        <Nav />
        <main className="landing">
          <div className="card" style={{ maxWidth: 520, textAlign: "center" }}>
            <h2>Spotify a mis le site en pause ☕</h2>
            <p>Trop de demandes en peu de temps. Ça repart {pauseEnd(e.retryAfter)}.</p>
            <div style={{ marginTop: 16 }}><a className="btn secondary" href="/">Réessayer</a></div>
          </div>
        </main>
      </>
    );
  }
  const firstName = me.display_name?.split(" ")[0] ?? "";

  return (
    <>
      <Nav active="home" user={{ name: me.display_name, image: pickImage(me.images) ?? me.images?.[0]?.url ?? null }} />
      <main>
        {taste.copyFrom ? (
          <div className="pause-banner">
            ⏸ Spotify a mis le site en pause (trop de requêtes). Les données affichées datent du{" "}
            {new Date(taste.copyFrom).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} ; elles se mettront à jour toutes seules ensuite.
          </div>
        ) : spotifyCooldownUntil("GET /search") > 0 ? (
          <div className="pause-banner">
            ⏸ Spotify a mis en pause la recherche de titres jusqu&apos;{pauseEnd((spotifyCooldownUntil("GET /search") - Date.now()) / 1000).replace(/^à /, "à ").replace(/^demain à /, "à demain ")} (trop de requêtes) :
            les nouvelles découvertes sont limitées d&apos;ici là. Le reste du site fonctionne.
          </div>
        ) : null}
        <section className="hero">
          <span className="eyebrow">Ton espace</span>
          <h1>Salut <span className="gradient-text">{firstName}</span> 👋</h1>
          <p>Voici ce que Spotify sait de tes goûts. C&apos;est la base de tes futures découvertes.</p>
          {/* Goûts et profil gardés jusqu'à 24 h pour économiser les appels Spotify : ce bouton force une relecture. */}
          <form action="/api/refresh" method="post" style={{ marginTop: 14 }}>
            <button className="btn ghost" title="Relire tout de suite tes tops, tes likes et tes playlists sur Spotify">↻ Actualiser depuis Spotify</button>
          </form>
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
                    {profile.styles.length ? profile.styles.map((s) => <Link className="tag on link" key={s} href={`/decouvrir?style=${encodeURIComponent(s)}`} title={`Découvrir : ${s}`}>{s}</Link>) : <span className="muted">—</span>}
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
            <div className="tags">{taste.genres.map((g) => <Link className="tag link" key={g.name} href={`/decouvrir?style=${encodeURIComponent(g.name)}`} title={`Découvrir : ${g.name}`}>{g.name}</Link>)}</div>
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
                <a className="artist" key={a.url} href={appUri(a.url)} title="Ouvrir dans l'application Spotify">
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
            <div className="section-head"><h2>Top titres</h2><span className="muted">Clique pour écouter</span></div>
            <div className="tracks">
              {taste.topTracks.slice(0, 10).map((t, i) => <PlayableTrack key={t.id} t={t} list={taste.topTracks.slice(0, 10)} rank={i + 1} />)}
              {!taste.topTracks.length && <p className="empty">Rien pour l&apos;instant.</p>}
            </div>
          </div>
          <div className="card">
            <div className="section-head"><h2>Derniers likes</h2></div>
            <div className="tracks">
              {taste.savedTracks.slice(0, 8).map((t) => <PlayableTrack key={t.id} t={t} list={taste.savedTracks.slice(0, 8)} />)}
              {!taste.savedTracks.length && <p className="empty">Aucun titre liké.</p>}
            </div>
          </div>
        </section>

        <section className="discover-cta">
          <div>
            <span className="eyebrow">Nouveau</span>
            <h2>Prêt pour des découvertes ?</h2>
            <p>Des titres d&apos;artistes que tu ne connais pas encore, choisis à partir de tes goûts. Tu dis si tu aimes, et ça s&apos;affine.</p>
          </div>
          <Link className="btn lg" href="/decouvrir">Découvrir →</Link>
        </section>
      </main>
    </>
  );
}
