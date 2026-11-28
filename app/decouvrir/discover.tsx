"use client";
// Boucle de découverte : une carte à la fois, « j'aime / j'aime pas / passer », lecture automatique.
// Deux modes : « Pour toi » (tes goûts en général) ou un style précis (pastille ou texte libre).
import { useCallback, useEffect, useRef, useState } from "react";
import type { Reco } from "@/lib/reco";
import { usePlayer, PlayableTrack } from "../player";

const STYLE_KEY = "spotifyReco.style";
const CUSTOM_KEY = "spotifyReco.customStyles";
const load = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const save = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* stockage indisponible */ } };

type Props = {
  initialLikes: Reco[];
  playlistUrl: string | null;
  pendingInPlaylist: number;
  styles: string[];             // pastilles proposées (tes styles d'abord, styles bannis retirés)
  initialStyle: string | null;  // ?style=… dans l'adresse
};

export default function Discover({ initialLikes, playlistUrl, pendingInPlaylist, styles, initialStyle }: Props) {
  const { current, playing, play } = usePlayer();
  const [style, setStyle] = useState<string | null>(initialStyle);
  const [custom, setCustom] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [tagCheck, setTagCheck] = useState<{ busy: boolean; msg: string | null; similar: string[] }>({ busy: false, msg: null, similar: [] });
  const [reco, setReco] = useState<Reco | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [anim, setAnim] = useState<"" | "out-left" | "out-right" | "out-down" | "in">("in");
  const [likes, setLikes] = useState<Reco[]>(initialLikes);
  const [sessionLikes, setSessionLikes] = useState(0);
  const [pending, setPending] = useState(pendingInPlaylist);
  const [playlist, setPlaylist] = useState<{ url: string | null; busy: boolean; msg: string | null }>({ url: playlistUrl, busy: false, msg: null });
  const interacted = useRef(false); // le navigateur n'autorise le son qu'après un premier clic
  const busy = useRef(false);
  const styleRef = useRef(style);
  styleRef.current = style;
  const requestId = useRef(0); // ignore les réponses d'un style qu'on vient de quitter
  const [undo, setUndo] = useState<{ t: Reco; index: number; fromPlaylist: boolean } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback((r: Reco | null) => {
    setReco(r);
    setAnim("in");
    if (r && interacted.current) play(r, [r]);
  }, [play]);

  const loadFirst = useCallback((s: string | null) => {
    const id = ++requestId.current;
    setLoading(true); setError(null); setReco(null);
    fetch(`/api/reco/next${s ? `?style=${encodeURIComponent(s)}` : ""}`).then((r) => r.json()).then((d) => {
      if (id !== requestId.current) return;
      if (d.error) setError(d.error); else show(d.reco);
    }).catch(() => { if (id === requestId.current) setError("Impossible de charger les découvertes."); })
      .finally(() => { if (id === requestId.current) setLoading(false); });
  }, [show]);

  // Au premier affichage : style de l'adresse, sinon le dernier choisi.
  const started = useRef(false); // React peut lancer cet effet deux fois : un seul chargement (sinon un titre est « gaspillé »)
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    try { setCustom(JSON.parse(load(CUSTOM_KEY) ?? "[]")); } catch { /* ignoré */ }
    const s = initialStyle ?? load(STYLE_KEY);
    setStyle(s || null);
    loadFirst(s || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chooseStyle = (s: string | null) => {
    if (s === style) return;
    setStyle(s);
    save(STYLE_KEY, s);
    const url = s ? `/decouvrir?style=${encodeURIComponent(s)}` : "/decouvrir";
    window.history.replaceState(null, "", url);
    setTagCheck({ busy: false, msg: null, similar: [] });
    loadFirst(s);
  };

  async function submitTyped(e: React.FormEvent) {
    e.preventDefault();
    const q = typed.trim();
    if (!q) return;
    setTagCheck({ busy: true, msg: null, similar: [] });
    try {
      const r = await fetch(`/api/reco/tag?q=${encodeURIComponent(q)}`).then((r) => r.json());
      if (!r.ok) { setTagCheck({ busy: false, msg: `Style inconnu sur Last.fm : « ${q} ».`, similar: r.similar ?? [] }); return; }
      const name = q.toLowerCase();
      const next = [name, ...custom.filter((c) => c !== name)].slice(0, 6);
      setCustom(next); save(CUSTOM_KEY, JSON.stringify(next));
      setTyped("");
      chooseStyle(name);
    } catch {
      setTagCheck({ busy: false, msg: "Vérification impossible, réessaie.", similar: [] });
    }
  }

  const removeCustom = (c: string) => {
    const next = custom.filter((x) => x !== c);
    setCustom(next); save(CUSTOM_KEY, JSON.stringify(next));
    if (style === c) chooseStyle(null);
  };

  const answer = useCallback(async (liked: boolean | null) => {
    if (!reco || busy.current) return;
    busy.current = true;
    interacted.current = true;
    const id = requestId.current;
    setAnim(liked === true ? "out-right" : liked === false ? "out-left" : "out-down");
    if (liked) { setLikes((l) => [reco, ...l.filter((x) => x.id !== reco.id)]); setSessionLikes((n) => n + 1); setPending((n) => n + 1); }
    const wait = new Promise((r) => setTimeout(r, 260));
    try {
      const [res] = await Promise.all([
        fetch("/api/reco/feedback", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ track: reco, liked, style: styleRef.current }) }).then((r) => r.json()),
        wait,
      ]);
      if (id !== requestId.current) return; // le style a changé entre-temps
      if (res.error) setError(res.error); else { setError(null); show(res.reco); }
    } catch {
      setError("Connexion perdue, réessaie.");
      setAnim("in");
    } finally {
      busy.current = false;
    }
  }, [reco, show]);

  const listen = () => { if (reco) { interacted.current = true; play(reco, [reco]); } };

  // Raccourcis clavier : ← j'aime pas, → j'aime, ↓ passer, espace lecture/pause.
  // Écoutés en phase de capture pour passer avant les curseurs et boutons du lecteur (qui gardaient
  // les flèches pour avancer dans le titre ou régler le volume). Seuls les vrais champs de texte y échappent.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      const typing = el?.closest("textarea, select, [contenteditable=true]")
        || (el instanceof HTMLInputElement && !["range", "button", "checkbox", "radio", "submit"].includes(el.type));
      if (typing) return;
      if (["ArrowRight", "ArrowLeft", "ArrowDown", " "].includes(e.key)) {
        e.stopPropagation();
        if (el && el !== document.body && el.matches("input[type=range], button")) el.blur();
      }
      if (e.key === "ArrowRight") { e.preventDefault(); answer(true); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); answer(false); }
      else if (e.key === "ArrowDown") { e.preventDefault(); answer(null); }
      else if (e.key === " ") { e.preventDefault(); listen(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  // Retirer un coup de cœur (avec « Annuler » pendant quelques secondes).
  async function removeLike(t: Reco) {
    const index = likes.findIndex((x) => x.id === t.id);
    setLikes((l) => l.filter((x) => x.id !== t.id));
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo({ t, index, fromPlaylist: false });
    undoTimer.current = setTimeout(() => setUndo(null), 6000);
    try {
      const r = await fetch(`/api/reco/likes?id=${encodeURIComponent(t.id)}`, { method: "DELETE" }).then((r) => r.json());
      if (r.error) throw new Error(r.error);
      if (!r.fromPlaylist) setPending((n) => Math.max(0, n - 1)); // il n'était pas encore dans la playlist
      setUndo((u) => (u && u.t.id === t.id ? { ...u, fromPlaylist: r.fromPlaylist } : u));
      if (r.warning) setPlaylist((p) => ({ ...p, msg: "Retiré de tes coups de cœur, mais pas de la playlist Spotify (réessaie plus tard)." }));
    } catch {
      setLikes((l) => (l.some((x) => x.id === t.id) ? l : [...l.slice(0, index), t, ...l.slice(index)]));
      setUndo(null);
      setPlaylist((p) => ({ ...p, msg: "Impossible de retirer ce titre, réessaie." }));
    }
  }

  async function undoRemove() {
    if (!undo) return;
    const { t, index } = undo;
    setUndo(null);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setLikes((l) => (l.some((x) => x.id === t.id) ? l : [...l.slice(0, index), t, ...l.slice(index)]));
    setPending((n) => n + 1); // à rajouter dans la playlist au prochain clic
    await fetch("/api/reco/likes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: t.id }) }).catch(() => {});
  }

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
  const presetLower = styles.map((s) => s.toLowerCase());
  const customChips = custom.filter((c) => !presetLower.includes(c));
  // Style venu de l'adresse ou de l'accueil (ex. un genre Spotify) qui n'est dans aucune liste : on l'affiche aussi.
  const extra = style && !presetLower.includes(style.toLowerCase()) && !customChips.includes(style) ? [style] : [];

  return (
    <>
      <section className="hero discover-hero">
        <span className="eyebrow">Découvrir</span>
        <h1>{style ? <>Découvertes <span className="gradient-text">{style}</span></> : <>Ta <span className="gradient-text">prochaine découverte</span></>}</h1>
        <p>{style ? "Ce style, choisi pour toi : des artistes proches de tes goûts et des pépites à découvrir." : "Écoute, puis dis-moi si tu aimes. Chaque réponse affine les propositions suivantes."}</p>
      </section>

      <section className="style-picker">
        <div className="chips center">
          <button className={`chip ${!style ? "on" : ""}`} onClick={() => chooseStyle(null)}>✨ Pour toi</button>
          {styles.map((s) => (
            <button key={s} className={`chip ${style?.toLowerCase() === s.toLowerCase() ? "on" : ""}`} onClick={() => chooseStyle(s)}>{s}</button>
          ))}
          {[...extra, ...customChips].map((c) => (
            <span key={c} className={`chip custom ${style === c ? "on" : ""}`} onClick={() => chooseStyle(c)} role="button" tabIndex={0}
              onKeyDown={(e) => { if (e.key === "Enter") chooseStyle(c); }}>
              {c}
              {customChips.includes(c) && <button className="chip-x" aria-label={`Retirer ${c}`} onClick={(e) => { e.stopPropagation(); removeCustom(c); }}>✕</button>}
            </span>
          ))}
        </div>
        <form className="style-search" onSubmit={submitTyped}>
          <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Un autre style ? ex. shoegaze, city pop, french touch…" />
          <button className="btn secondary" disabled={tagCheck.busy || !typed.trim()}>{tagCheck.busy ? "…" : "Explorer"}</button>
        </form>
        {tagCheck.msg && (
          <p className="tag-msg">
            {tagCheck.msg}
            {tagCheck.similar.length > 0 && <> Essaie plutôt : {tagCheck.similar.map((s) => (
              <button key={s} className="link-btn" onClick={() => { setTyped(""); chooseStyle(s); }}>{s}</button>
            ))}</>}
          </p>
        )}
      </section>

      <section className="discover-stage">
        {loading && <div className="disc-card skeleton"><div className="disc-cover" /><p className="muted">Je cherche des titres {style ? `« ${style} » ` : ""}pour toi sur Last.fm…</p></div>}
        {!loading && error && <div className="card"><p className="error">{error}</p></div>}
        {!loading && !error && !reco && <div className="card"><p>Plus de propositions pour le moment{style ? " dans ce style" : ""}. Essaie un autre style ou reviens plus tard.</p></div>}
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
            <div className="tracks">{likes.map((t) => <PlayableTrack key={t.id} t={t} list={likes} onRemove={() => removeLike(t)} />)}</div>
          ) : <p className="empty">Tes titres aimés apparaîtront ici.</p>}
        </div>
      </section>

      {undo && (
        <div className="toast" role="status">
          <span>« {undo.t.name} » retiré de tes coups de cœur{undo.fromPlaylist ? " et de la playlist" : ""}.</span>
          <button className="btn ghost" onClick={undoRemove}>Annuler</button>
        </div>
      )}
    </>
  );
}
