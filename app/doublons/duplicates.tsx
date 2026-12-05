"use client";
// Page Doublons : choix d'une playlist (ou des titres likés), analyse, puis retrait des doublons cochés
// après confirmation.
import { useEffect, useMemo, useState } from "react";
import type { Target } from "@/lib/targets";
import type { Analysis } from "@/lib/dedupe";
import type { DupEntry, DupGroup, DupKind } from "@/lib/duplicates";
import type { TasteTrack } from "@/lib/taste";
import { usePlayer } from "../player";
import { findPreview } from "../previewLookup";

type State = { status: "loading" | "done" | "error"; analysis?: Analysis; error?: string; reconnect?: boolean };

const KIND: Record<DupKind, { label: string; hint: string }> = {
  exact: { label: "En double", hint: "La même fiche Spotify ajoutée plusieurs fois." },
  same: { label: "Même enregistrement", hint: "Le même morceau sous des fiches différentes (remaster, single / album, compilation…)." },
  variant: { label: "Autres versions", hint: "Le même morceau dans des versions différentes (live, remix, acoustique…) : rien n'est coché d'office." },
};

const entryKey = (e: DupEntry) => `${e.pos}:${e.id}`;
const duration = (ms?: number) => (ms ? `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, "0")}` : "");
const date = (s?: string) => (s ? new Date(s).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "");
const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

function defaultSelection(a: Analysis) {
  return new Set(a.groups.flatMap((g) => g.entries.filter((e) => !e.keep).map(entryKey)));
}

export default function Duplicates() {
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [listError, setListError] = useState<{ text: string; reconnect?: boolean } | null>(null);
  const [states, setStates] = useState<Record<string, State>>({});
  const [selected, setSelected] = useState<Record<string, Set<string>>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [scanAll, setScanAll] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/reco/targets").then((r) => r.json()).then((d) => {
      if (d.error) setListError({ text: d.error, reconnect: d.reconnect }); else setTargets(d.targets);
    }).catch(() => setListError({ text: "Impossible de charger tes playlists." }));
  }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 6000); return () => clearTimeout(t); }, [toast]);

  function setAnalysis(source: string, analysis: Analysis) {
    setStates((s) => ({ ...s, [source]: { status: "done", analysis } }));
    setSelected((s) => ({ ...s, [source]: defaultSelection(analysis) }));
  }

  // Une seule analyse à la fois : chaque analyse peut coûter des appels Spotify.
  async function scan(source: string, check = false): Promise<boolean> {
    setStates((s) => ({ ...s, [source]: { ...s[source], status: "loading" } }));
    try {
      const d = await fetch(`/api/doublons?source=${encodeURIComponent(source)}${check ? "&check=1" : ""}`).then((r) => r.json());
      if (d.error) {
        setStates((s) => ({ ...s, [source]: { status: "error", error: d.error, reconnect: d.reconnect } }));
        return !d.retryAfter; // pause Spotify : inutile de continuer « Tout analyser »
      }
      setAnalysis(source, d);
      return true;
    } catch {
      setStates((s) => ({ ...s, [source]: { status: "error", error: "Le site ne répond pas." } }));
      return false;
    }
  }

  async function scanEverything() {
    if (!targets) return;
    setScanAll(true);
    for (const t of targets) {
      if (states[t.id]?.status === "done") continue;
      if (!(await scan(t.id))) break;
    }
    setScanAll(false);
  }

  async function remove(source: string) {
    const a = states[source]?.analysis;
    const sel = selected[source];
    if (!a || !sel?.size) return;
    const remove = a.groups.flatMap((g) => g.entries).filter((e) => sel.has(entryKey(e))).map((e) => ({ pos: e.pos, id: e.id! }));
    setRemoving(true);
    try {
      const d = await fetch("/api/doublons", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ source, remove }) })
        .then((r) => r.json());
      if (d.analysis) setAnalysis(source, d.analysis);
      if (d.changed) setToast("La playlist a changé depuis l'analyse : rien n'a été retiré. Vérifie la nouvelle analyse puis recommence.");
      else if (d.error) setToast(d.error);
      else {
        setToast(`${plural(d.removed, "titre")} retiré${d.removed > 1 ? "s" : ""} ✓`);
        if (source !== "liked") setTargets((ts) => ts?.map((t) => (t.id === source && t.count != null ? { ...t, count: t.count - d.removed } : t)) ?? ts);
      }
    } catch {
      setToast("Le site ne répond pas : rien n'a été confirmé. Relance l'analyse pour vérifier.");
    }
    setRemoving(false);
    setConfirm(null);
  }

  const summary = useMemo(() => {
    const done = Object.values(states).filter((s) => s.status === "done");
    return { scanned: done.length, groups: done.reduce((n, s) => n + (s.analysis?.groups.length ?? 0), 0) };
  }, [states]);

  if (listError) {
    return (
      <section className="section card">
        <p className="error" style={{ marginTop: 0 }}>{listError.reconnect ? "Spotify demande une nouvelle autorisation pour lire tes playlists." : listError.text}</p>
        {listError.reconnect && <a className="btn" href="/api/auth/login" style={{ marginTop: 12 }}>Reconnecter Spotify</a>}
      </section>
    );
  }
  if (!targets) return <section className="section"><p className="muted">Chargement de tes playlists…</p></section>;

  return (
    <section className="section">
      <div className="section-head">
        <h2>Tes playlists</h2>
        <div className="dup-toolbar">
          {summary.scanned > 0 && <span className="muted">{plural(summary.scanned, "analysée")} · {plural(summary.groups, "doublon")}</span>}
          <button className="btn secondary" onClick={scanEverything} disabled={scanAll || summary.scanned === targets.length}
            title="Analyse une playlist après l'autre. Les playlists déjà lues récemment ne coûtent aucun appel Spotify.">
            {scanAll ? "Analyse en cours…" : "Tout analyser"}
          </button>
        </div>
      </div>
      <p className="muted dup-note">
        Seules les playlists que tu peux modifier sont listées. Une playlist déjà lue est gardée 6 h sur ton PC :
        la réanalyser ne coûte aucun appel Spotify. La première analyse des titres likés peut prendre une minute.
      </p>

      <div className="dup-list">
        {targets.map((t) => {
          const st = states[t.id];
          const a = st?.analysis;
          const isOpen = open === t.id && !!a;
          const sel = selected[t.id] ?? new Set<string>();
          return (
            <div key={t.id} className={`card dup-source${isOpen ? " open" : ""}`}>
              <div className="dup-row">
                {t.kind === "liked"
                  ? <span className="target-cover liked">♥</span>
                  : t.image ? <img className="target-cover" src={t.image} alt="" /> : <span className="target-cover">♪</span>}
                <span className="target-text">
                  <b>{t.name}</b>
                  <small>{a ? plural(a.total, "titre") : t.kind === "liked" ? "Ta bibliothèque Spotify" : t.count != null ? plural(t.count, "titre") : "Playlist"}</small>
                </span>
                <span className="dup-status">
                  {st?.status === "loading" && <span className="muted">Analyse…</span>}
                  {st?.status === "error" && <span className="dup-err" title={st.error}>{st.reconnect ? "Autorisation manquante" : "Échec"}</span>}
                  {st?.status === "done" && a && (a.groups.length
                    ? <span className="dup-pill warn">{plural(a.groups.length, "doublon")}</span>
                    : <span className="dup-pill ok">Aucun doublon ✓</span>)}
                </span>
                {a && a.groups.length > 0
                  ? <button className="btn ghost" onClick={() => setOpen(isOpen ? null : t.id)}>{isOpen ? "Masquer" : "Voir"}</button>
                  : <button className="btn ghost" disabled={st?.status === "loading" || scanAll} onClick={() => scan(t.id, !!a)}
                      title={a ? "Vérifie auprès de Spotify si la playlist a changé (1 appel)" : undefined}>{a ? "↻ Revérifier" : "Analyser"}</button>}
              </div>
              {st?.status === "error" && (
                <p className="modal-error dup-error">
                  {st.error}{" "}
                  {st.reconnect && <a className="btn ghost" href="/api/auth/login">Reconnecter Spotify</a>}
                </p>
              )}

              {isOpen && a && (
                <div className="dup-detail">
                  {a.groups.map((g) => (
                    <Group key={g.key} g={g} liked={t.kind === "liked"} sel={sel}
                      toggle={(k) => setSelected((s) => { const n = new Set(s[t.id]); if (n.has(k)) n.delete(k); else n.add(k); return { ...s, [t.id]: n }; })} />
                  ))}
                  <div className="dup-foot">
                    <span className="muted">
                      Analysé le {new Date(a.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} ·{" "}
                      <button className="link-btn" onClick={() => scan(t.id, true)} disabled={st?.status === "loading"}>revérifier</button>
                    </span>
                    <button className="btn" disabled={!sel.size} onClick={() => setConfirm(t.id)}>
                      Retirer {sel.size ? plural(sel.size, "titre") : ""}…
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {confirm && states[confirm]?.analysis && (
        <Confirm a={states[confirm].analysis!} sel={selected[confirm] ?? new Set()} busy={removing}
          onCancel={() => !removing && setConfirm(null)} onConfirm={() => remove(confirm)} />
      )}
      {toast && <div className="toast">{toast}</div>}
    </section>
  );
}

// Pour le lecteur intégré : la file d'écoute est le groupe, pour comparer les versions à la suite.
const asTrack = (e: DupEntry): TasteTrack => ({ id: e.id!, name: e.name, artist: e.artist, album: e.album ?? "",
  url: `https://open.spotify.com/track/${e.id}`, image: e.image ?? null });

function Group({ g, liked, sel, toggle }: { g: DupGroup; liked: boolean; sel: Set<string>; toggle: (k: string) => void }) {
  const { current, playing, preview, play, playPreview } = usePlayer();
  const queue = g.entries.map(asTrack);
  // ▶ = extrait Deezer de 30 s de cette version exacte (ISRC), aucun appel Spotify ; sans extrait, le titre complet.
  const listen = async (e: DupEntry) => {
    if (current?.id === e.id && !preview) { play(asTrack(e), queue); return; } // titre complet en cours : pause / lecture
    const p = await findPreview({ id: e.id ?? `local:${e.pos}`, name: e.name, artist: e.artist, isrc: e.isrc });
    if (p) playPreview({ ...asTrack(e), id: e.id ?? `local:${e.pos}`, preview: p.preview, dz: p.dz } as TasteTrack);
    else if (e.id) play(asTrack(e), queue);
  };
  return (
    <div className="dup-group">
      <div className="dup-group-head">
        <div><b>{g.title.replace(/\s*[\(\[].*$|\s+[-–—]\s+.*$/, "") || g.title}</b> <span className="muted">· {g.artist}</span></div>
        <span className={`dup-kind ${g.kind}`} title={KIND[g.kind].hint}>{KIND[g.kind].label}</span>
      </div>
      {g.entries.map((e) => {
        const k = entryKey(e);
        const out = sel.has(k);
        const on = current?.id === e.id;
        return (
          <label key={k} className={`dup-entry${out ? " out" : ""}${on ? " active" : ""}`}>
            <input type="checkbox" checked={out} onChange={() => toggle(k)} />
            <button type="button" className="dup-play" aria-label={`${on && playing ? "Pause" : "Écouter"} : ${e.name}`}
              title={on && playing ? "Pause" : "Écouter un extrait de 30 s de cette version"}
              onClick={(ev) => { ev.preventDefault(); ev.stopPropagation(); void listen(e); }}>
              {e.image ? <img src={e.image} alt="" /> : null}
              <span>{on && playing ? "❚❚" : "▶"}</span>
            </button>
            <span className="dup-entry-text">
              <span className="dup-entry-name">{e.name}</span>
              <span className="dup-entry-meta">
                {e.album && <span>{e.album}</span>}
                {e.ms ? <span>{duration(e.ms)}</span> : null}
                {liked ? (e.addedAt && <span>liké le {date(e.addedAt)}</span>) : <span>n° {e.pos + 1}{e.addedAt ? ` · ajouté le ${date(e.addedAt)}` : ""}</span>}
              </span>
            </span>
            <span className={`dup-action${out ? " out" : ""}`}>{out ? "À retirer" : "Gardé"}</span>
            <button type="button" className="ctrl dup-full" disabled={!e.id} title="Écouter en entier (Spotify)" aria-label={`Écouter en entier : ${e.name}`}
              onClick={(ev) => { ev.preventDefault(); ev.stopPropagation(); play(asTrack(e), queue.filter((x) => x.id)); }}>🎧</button>
            <a className="track-open" href={`spotify:track:${e.id}`} title="Ouvrir dans Spotify" onClick={(ev) => ev.stopPropagation()}>↗</a>
          </label>
        );
      })}
    </div>
  );
}

function Confirm({ a, sel, busy, onCancel, onConfirm }: { a: Analysis; sel: Set<string>; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const list = a.groups.flatMap((g) => g.entries).filter((e) => sel.has(entryKey(e)));
  const liked = a.source === "liked";
  // Groupes où l'on garde une fiche identique à une fiche retirée : elle sera remise à sa place.
  const reinserted = !liked && a.groups.some((g) => {
    const ids = new Set(g.entries.filter((e) => sel.has(entryKey(e))).map((e) => e.id));
    return g.entries.some((e) => !sel.has(entryKey(e)) && ids.has(e.id));
  });
  const emptied = a.groups.filter((g) => g.entries.every((e) => sel.has(entryKey(e))));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal" role="dialog" aria-label="Confirmer le retrait" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Retirer {plural(list.length, "titre")} {liked ? "de tes titres likés" : `de « ${a.name} »`} ?</h2>
          <button className="ctrl" onClick={onCancel} aria-label="Fermer" disabled={busy}>✕</button>
        </div>
        <ul className="dup-confirm-list">
          {list.map((e) => <li key={entryKey(e)}><b>{e.name}</b> <span className="muted">· {e.artist}{e.album ? ` · ${e.album}` : ""}</span></li>)}
        </ul>
        {emptied.length > 0 && (
          <p className="modal-error">⚠ Tout est coché pour {emptied.map((g) => `« ${g.title} »`).join(", ")} : ce morceau disparaîtra complètement.</p>
        )}
        {reinserted && (
          <p className="muted">Spotify retire une fiche partout où elle apparaît : l&apos;exemplaire gardé sera remis à sa place, avec la date d&apos;aujourd&apos;hui comme date d&apos;ajout.</p>
        )}
        <p className="muted">{liked ? "Les titres seront « unlikés » dans Spotify." : "Les titres seront retirés de la playlist dans Spotify."} Tu pourras les rajouter à la main si besoin.</p>
        <div className="form-actions" style={{ marginTop: 4 }}>
          <button className="btn secondary" onClick={onCancel} disabled={busy}>Annuler</button>
          <button className="btn danger" onClick={onConfirm} disabled={busy}>{busy ? "Retrait…" : "Retirer"}</button>
        </div>
      </div>
    </div>
  );
}
