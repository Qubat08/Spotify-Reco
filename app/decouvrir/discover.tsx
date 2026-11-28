"use client";
// Boucle de découverte : une carte à la fois, « j'aime / j'aime pas / passer », lecture automatique.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Reco } from "@/lib/reco";
import { usePlayer, PlayableTrack } from "../player";

type Liked = Reco;

export default function Discover({ initialLikes, playlistUrl, pendingInPlaylist }: { initialLikes: Liked[]; playlistUrl: string | null; pendingInPlaylist: number }) {
  const { current, playing, play } = usePlayer();
  const [reco, setReco] = useState<Reco | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [anim, setAnim] = useState<"" | "out-left" | "out-right" | "out-down" | "in">("in");
  const [likes, setLikes] = useState<Liked[]>(initialLikes);
  const [sessionLikes, setSessionLikes] = useState(0);
  const [pending, setPending] = useState(pendingInPlaylist);
  const [playlist, setPlaylist] = useState<{ url: string | null; busy: boolean; msg: string | null }>({ url: playlistUrl, busy: false, msg: null });
  const interacted = useRef(false); // le navigateur n'autorise le son qu'après un premier clic
  const busy = useRef(false);

  const show = useCallback((r: Reco | null) => {
    setReco(r);
    setAnim("in");
    if (r && interacted.current) play(r, [r]);
  }, [play]);

  useEffect(() => {
    fetch("/api/reco/next").then((r) => r.json()).then((d) => {
      if (d.error) setError(d.error); else show(d.reco);
    }).catch(() => setError("Impossible de charger les découvertes.")).finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const answer = useCallback(async (liked: boolean | null) => {
    if (!reco || busy.current) return;
    busy.current = true;
    interacted.current = true;
    setAnim(liked === true ? "out-right" : liked === false ? "out-left" : "out-down");
    if (liked) { setLikes((l) => [reco, ...l.filter((x) => x.id !== reco.id)]); setSessionLikes((n) => n + 1); setPending((n) => n + 1); }
    const wait = new Promise((r) => setTimeout(r, 260));
    try {
      const [res] = await Promise.all([
        fetch("/api/reco/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ track: reco, liked }) }).then((r) => r.json()),
        wait,
      ]);
      if (res.error) setError(res.error); else { setError(null); show(res.reco); }
    } catch {
      setError("Connexion perdue, réessaie.");
      setAnim("in");
    } finally {
      busy.current = false;
    }
  }, [reco, show]);

  const listen = () => { if (reco) { interacted.current = true; play(reco, [reco]); } };

  // Raccourcis clavier : ← j'aime pas, → j'aime, ↓ passer, espace lecture/pause
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea")) return;
      if (e.key === "ArrowRight") { e.preventDefault(); answer(true); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); answer(false); }
      else if (e.key === "ArrowDown") { e.preventDefault(); answer(null); }
      else if (e.key === " ") { e.preventDefault(); listen(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  async function savePlaylist() {
    setPlaylist((p) => ({ ...p, busy: true, msg: null }));
    try {
      const r = await fetch("/api/reco/playlist", { method: "POST" }).then((r) => r.json());
      if (r.error) throw new Error(r.error);
      setPending(0);
      setPlaylist({ url: r.url, busy: false, msg: r.added ? `${r.added} titre${r.added > 1 ? "s" : ""} ajouté${r.added > 1 ? "s" : ""} à la playlist ✓` : "La playlist est déjà à jour ✓" });
    } catch (e) {
      setPlaylist((p) => ({ ...p, busy: false, msg: `Erreur : ${(e as Error).message}` }));
    }
  }

  const isPlaying = reco && current?.id === reco.id && playing;

  return (
    <>
      <section className="hero discover-hero">
        <span className="eyebrow">Découvrir</span>
        <h1>Ta <span className="gradient-text">prochaine découverte</span></h1>
        <p>Écoute, puis dis-moi si tu aimes. Chaque réponse affine les propositions suivantes.</p>
      </section>

      <section className="discover-stage">
        {loading && <div className="disc-card skeleton"><div className="disc-cover" /><p className="muted">Je cherche des titres pour toi sur Last.fm…</p></div>}
        {!loading && error && <div className="card"><p className="error">{error}</p></div>}
        {!loading && !error && !reco && <div className="card"><p>Plus de propositions pour le moment. Change tes réponses aux questions de départ ou reviens plus tard.</p></div>}
        {!loading && reco && (
          <div className={`disc-card ${anim}`} key={reco.id}>
            <div className="disc-cover-wrap" onClick={listen}>
              {reco.image ? <img className="disc-cover" src={reco.image} alt="" /> : <div className="disc-cover" />}
              <button className="disc-play" aria-label={isPlaying ? "Pause" : "Écouter"}>{isPlaying ? "❚❚" : "▶"}</button>
            </div>
            <div className="disc-info">
              <span className="why">{reco.why}</span>
              <h2 className="disc-title">{reco.name}</h2>
              <p className="disc-artist">{reco.artist}</p>
              <a className="disc-open" href={reco.url} target="_blank" rel="noreferrer">Ouvrir dans Spotify ↗</a>
            </div>
            <div className="disc-actions">
              <button className="vote no" onClick={() => answer(false)} aria-label="J'aime pas"><span>✕</span>J&apos;aime pas</button>
              <button className="vote skip" onClick={() => answer(null)}>Passer</button>
              <button className="vote yes" onClick={() => answer(true)} aria-label="J'aime"><span>♥</span>J&apos;aime</button>
            </div>
            <p className="kbd-hint">Clavier : <kbd>←</kbd> j&apos;aime pas · <kbd>→</kbd> j&apos;aime · <kbd>↓</kbd> passer · <kbd>espace</kbd> écouter</p>
          </div>
        )}
        {sessionLikes > 0 && <div className="session-count">♥ {sessionLikes} coup{sessionLikes > 1 ? "s" : ""} de cœur cette session</div>}
      </section>

      <section className="section">
        <div className="card">
          <div className="section-head">
            <h2>Mes coups de cœur <span className="muted">({likes.length})</span></h2>
            <div className="row-actions">
              {playlist.url && <a className="btn ghost" href={playlist.url} target="_blank" rel="noreferrer">Ouvrir la playlist ↗</a>}
              <button className="btn secondary" onClick={savePlaylist} disabled={playlist.busy || !likes.length || (pending === 0 && !!playlist.url)}>
                {playlist.busy ? "Ajout…" : playlist.url ? `Ajouter à la playlist${pending ? ` (${pending})` : ""}` : "Ajouter à une playlist Spotify"}
              </button>
            </div>
          </div>
          {playlist.msg && <p className="muted" style={{ marginBottom: 12 }}>{playlist.msg}</p>}
          {likes.length ? (
            <div className="tracks">{likes.map((t) => <PlayableTrack key={t.id} t={t} list={likes} />)}</div>
          ) : <p className="empty">Tes titres aimés apparaîtront ici.</p>}
        </div>
      </section>
    </>
  );
}
