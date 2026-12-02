"use client";
// Historique des découvertes : statistiques par style, artistes préférés et liste filtrable des réponses.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { Action, HistoryView } from "@/lib/history";
import { usePlayer } from "../player";
import { appUri } from "@/lib/links";

const ACTIONS: Record<Action, { label: string; icon: string; cls: string }> = {
  like: { label: "J'aime", icon: "♥", cls: "like" },
  dislike: { label: "J'aime pas", icon: "✕", cls: "dislike" },
  skip: { label: "Passé", icon: "↓", cls: "skip" },
  add: { label: "Ajouté", icon: "＋", cls: "add" },
  unlike: { label: "Retiré des coups de cœur", icon: "↺", cls: "skip" },
};
const FILTERS: { key: Action | "all"; label: string }[] = [
  { key: "all", label: "Tout" }, { key: "like", label: "♥ J'aime" }, { key: "dislike", label: "✕ J'aime pas" },
  { key: "skip", label: "↓ Passés" }, { key: "add", label: "＋ Ajoutés" },
];
const PAGE = 60;
const pct = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)} %`);
const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

function when(iso: string) {
  const d = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000);
  const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  if (days === 0) return `aujourd'hui, ${time}`;
  if (days === 1) return `hier, ${time}`;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export default function History({ view }: { view: HistoryView }) {
  const { current, playing, playPreview } = usePlayer();
  // Lecture = extrait Deezer de 30 s (jamais le titre complet Spotify). Lien trouvé une fois puis gardé.
  const previews = useRef(new Map<string, { preview: string; dz: number } | null>());
  const [playMsg, setPlayMsg] = useState<string | null>(null);
  async function listen(t: { id: string; name: string; artist: string; album: string; url: string; image: string | null }) {
    setPlayMsg(null);
    let p = previews.current.get(t.id);
    if (p === undefined) {
      const dz = t.id.startsWith("dz:") ? Number(t.id.slice(3)) : null;
      const qs = dz ? `dz=${dz}` : `artist=${encodeURIComponent(t.artist)}&name=${encodeURIComponent(t.name)}`;
      const d = await fetch(`/api/reco/preview?${qs}`).then((r) => r.json()).catch(() => null);
      p = d?.preview ? { preview: d.preview as string, dz: Number(d.dz ?? dz) } : null;
      if (d) previews.current.set(t.id, p); // erreur réseau : on réessaiera au prochain clic
    }
    if (!p) { setPlayMsg(`Pas d'extrait disponible pour « ${t.name} ».`); return; }
    playPreview({ ...t, preview: p.preview, dz: p.dz } as Parameters<typeof playPreview>[0]);
  }
  const [action, setAction] = useState<Action | "all">("all");
  const [style, setStyle] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(PAGE);
  // Dates calculées seulement dans le navigateur (heure locale, pas celle du conteneur).
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const { totals, styles, topArtists } = view;

  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return view.events.filter((e) => (action === "all" || e.action === action) && (style === null || e.styleKey === style)
      && (!n || e.name.toLowerCase().includes(n) || e.artist.toLowerCase().includes(n)));
  }, [view.events, action, style, q]);
  const page = list.slice(0, shown);
  const tracks = useMemo(() => page.map((e) => ({ id: e.id, name: e.name, artist: e.artist, album: "", url: e.url, image: e.image })), [page]);
  const styleLabel = style !== null ? styles.find((s) => s.key === style)?.label : null;
  const maxTotal = Math.max(1, ...styles.map((s) => s.total + s.add));
  const pickStyle = (k: string) => { setStyle(style === k ? null : k); setShown(PAGE); };

  if (!view.events.length) {
    return (
      <section className="section"><div className="card">
        <p className="empty">Aucune découverte pour l&apos;instant. Va sur <Link href="/decouvrir" className="link-btn">Découvrir</Link> :
          chaque « j&apos;aime », « j&apos;aime pas », « passer » ou ajout apparaîtra ici.</p>
      </div></section>
    );
  }

  return (
    <>
      <section className="section">
        <div className="hist-tiles">
          <div className="hist-tile like"><b>{totals.like}</b><span>J&apos;aime</span></div>
          <div className="hist-tile dislike"><b>{totals.dislike}</b><span>J&apos;aime pas</span></div>
          <div className="hist-tile skip"><b>{totals.skip}</b><span>Passés</span></div>
          <div className="hist-tile add"><b>{totals.add}</b><span>Ajoutés</span></div>
          <div className="hist-tile rate"><b>{pct(totals.rate)}</b><span>de titres aimés</span></div>
        </div>
      </section>

      <section className="section">
        <div className="card">
          <div className="section-head">
            <h2>Par style</h2>
            <span className="hist-legend"><i className="like" />j&apos;aime <i className="dislike" />j&apos;aime pas <i className="skip" />passé <i className="add" />ajouté</span>
          </div>
          <div className="hist-styles">
            {styles.map((s) => (
              <div key={s.key} className={`hist-style ${style === s.key ? "on" : ""}`} role="button" tabIndex={0}
                onClick={() => pickStyle(s.key)} onKeyDown={(e) => { if (e.key === "Enter") pickStyle(s.key); }}
                title="Afficher seulement ce style dans la liste">
                <div className="hist-style-name">
                  <span>{s.kind === "playlist" ? "🎵 " : s.kind === "artist" ? "🎤 " : s.kind === "forYou" ? "✨ " : ""}{s.label}</span>
                  <small className="muted">{plural(s.total, "réponse")}{s.add ? ` · ${plural(s.add, "ajout")}` : ""}</small>
                </div>
                <div className="hist-track-bar">
                  <div className="hist-bar" style={{ width: `${Math.max(4, ((s.total + s.add) / maxTotal) * 100)}%` }}>
                    {s.like > 0 && <i className="like" style={{ flex: s.like }} title={`${s.like} j'aime`} />}
                    {s.dislike > 0 && <i className="dislike" style={{ flex: s.dislike }} title={`${s.dislike} j'aime pas`} />}
                    {s.skip > 0 && <i className="skip" style={{ flex: s.skip }} title={`${plural(s.skip, "passé")}`} />}
                    {s.add > 0 && <i className="add" style={{ flex: s.add }} title={`${plural(s.add, "ajouté")}`} />}
                  </div>
                </div>
                <span className="hist-rate" title="Part de « j'aime » parmi tes réponses">{pct(s.rate)}</span>
                <Link className="btn ghost hist-go" href={s.href} onClick={(e) => e.stopPropagation()}>Continuer →</Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {topArtists.length > 0 && (
        <section className="section">
          <div className="card">
            <div className="section-head"><h2>Artistes que tu as le plus aimés</h2></div>
            <div className="chips">
              {topArtists.map((a) => <span key={a.name} className="chip hist-artist">{a.name} <span className="muted">♥ {a.count}</span></span>)}
            </div>
          </div>
        </section>
      )}

      <section className="section">
        <div className="card">
          <div className="section-head">
            <h2>Toutes tes réponses <span className="muted">({list.length})</span></h2>
            <input className="input hist-search" placeholder="Titre ou artiste…" value={q} onChange={(e) => { setQ(e.target.value); setShown(PAGE); }} />
          </div>
          <div className="chips hist-filters">
            {FILTERS.map((f) => (
              <button key={f.key} className={`chip ${action === f.key ? "on" : ""}`} onClick={() => { setAction(f.key); setShown(PAGE); }}>{f.label}</button>
            ))}
            {styleLabel && (
              <span className="chip on hist-sel">{styleLabel}
                <button className="chip-x" aria-label="Tous les styles" onClick={() => setStyle(null)}>✕</button></span>
            )}
          </div>
          {playMsg && <p className="tag-msg flash" role="status">{playMsg}</p>}
          {page.length ? (
            <div className="tracks">
              {page.map((e, i) => {
                const a = ACTIONS[e.action];
                const isCurrent = current?.id === e.id;
                return (
                  <div key={`${e.at}-${e.id}-${e.action}`} className={`track no-rank hist-row ${isCurrent ? "active" : ""}`} role="button" tabIndex={0}
                    onClick={() => listen(tracks[i])} onKeyDown={(k) => { if (k.key === "Enter") listen(tracks[i]); }}>
                    <span className="cover-wrap">
                      {e.image ? <img className="cover" src={e.image} alt="" /> : <span className="cover" />}
                      <span className="cover-play">{isCurrent && playing ? "❚❚" : "▶"}</span>
                    </span>
                    <span className="track-text">
                      <div className="track-name">{e.name}</div>
                      <div className="track-artist">{e.artist}</div>
                      {e.why && <div className="hist-why">{e.why}</div>}
                    </span>
                    <span className="hist-meta">
                      <span className={`hist-badge ${a.cls}`}>{a.icon} {a.label}{e.action === "add" && e.target ? ` à ${e.target}` : ""}</span>
                      <small className="muted">{e.styleLabel}{mounted ? ` · ${when(e.at)}` : ""}</small>
                    </span>
                    <a className="track-open" href={appUri(e.url)} title="Ouvrir dans l'application Spotify" onClick={(k) => k.stopPropagation()}>↗</a>
                  </div>
                );
              })}
            </div>
          ) : <p className="empty">Rien ne correspond à ces filtres.</p>}
          {list.length > shown && (
            <div className="hist-more"><button className="btn secondary" onClick={() => setShown(shown + PAGE)}>Voir plus ({list.length - shown} restants)</button></div>
          )}
        </div>
      </section>
    </>
  );
}
