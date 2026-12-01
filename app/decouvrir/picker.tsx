"use client";
// Fenêtre « Ajouter à… » : titres likés, une de tes playlists ou une nouvelle playlist.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Target, AddTrack } from "@/lib/targets";

export const LAST_TARGET_KEY = "spotifyReco.lastTarget";
export type LastTarget = { id: string; name: string };
export function loadLastTarget(): LastTarget | null {
  try { const v = JSON.parse(localStorage.getItem(LAST_TARGET_KEY) ?? "null"); return v?.id && v?.name ? v : null; } catch { return null; }
}
function saveLastTarget(t: LastTarget) { try { localStorage.setItem(LAST_TARGET_KEY, JSON.stringify(t)); } catch { /* stockage indisponible */ } }

// D'où vient l'ajout sur la page Découvrir (pour l'historique) : style ou playlist enrichie.
export type AddFrom = { style?: string | null; playlist?: string | null; playlistName?: string | null };

export type AddResult = { added: number; skipped: number; target: LastTarget; url: string };

// Appel commun (fenêtre et bouton rapide).
export async function addTo(target: { id?: string; newName?: string }, tracks?: AddTrack[], from?: AddFrom): Promise<AddResult> {
  const r = await fetch("/api/reco/add", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ target: target.id, newName: target.newName, tracks, from }) }).then((r) => r.json());
  if (r.error) { const e = new Error(r.error) as Error & { reconnect?: boolean }; e.reconnect = r.reconnect; throw e; }
  saveLastTarget(r.target);
  return r;
}

export function resultText(r: AddResult) {
  const where = r.target.id === "liked" ? "tes titres likés" : `« ${r.target.name} »`;
  if (!r.added) return `Déjà dans ${where} ✓`;
  return `${r.added} titre${r.added > 1 ? "s" : ""} ajouté${r.added > 1 ? "s" : ""} à ${where} ✓${r.skipped ? ` (${r.skipped} déjà présent${r.skipped > 1 ? "s" : ""})` : ""}`;
}

export default function Picker({ tracks, title, from, onClose, onDone }: {
  tracks?: AddTrack[];          // absent = tous les coups de cœur
  from?: AddFrom;
  title: string;
  onClose: () => void;
  onDone: (r: AddResult) => void;
}) {
  const [targets, setTargets] = useState<Target[] | null>(null);
  const [error, setError] = useState<{ text: string; reconnect?: boolean } | null>(null);
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Chargé une seule fois à l'ouverture (avant : rechargé en boucle à chaque affichage).
  useEffect(() => {
    fetch("/api/reco/targets").then((r) => r.json()).then((d) => {
      if (d.error) setError({ text: d.error, reconnect: d.reconnect }); else setTargets(d.targets);
    }).catch(() => setError({ text: "Impossible de charger tes playlists." }));
    searchRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (targets ?? []).filter((t) => !n || t.name.toLowerCase().includes(n));
  }, [targets, q]);

  async function choose(target: { id?: string; newName?: string }, key: string) {
    setBusy(key); setError(null);
    try { onDone(await addTo(target, tracks, from)); }
    catch (e) { setError({ text: (e as Error).message, reconnect: (e as { reconnect?: boolean }).reconnect }); setBusy(null); }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="ctrl" onClick={onClose} aria-label="Fermer">✕</button>
        </div>
        <input ref={searchRef} className="input" placeholder="Rechercher une playlist…" value={q} onChange={(e) => setQ(e.target.value)} />

        {error && (
          <p className="modal-error">
            {error.reconnect ? "Spotify demande une nouvelle autorisation pour accéder à tes playlists. " : error.text}
            {error.reconnect && <a className="btn ghost" href="/api/auth/login">Reconnecter Spotify</a>}
          </p>
        )}

        <div className="target-list">
          {!creating ? (
            <button className="target new" onClick={() => setCreating(true)}>
              <span className="target-cover plus">＋</span>
              <span className="target-text"><b>Nouvelle playlist</b><small>Créée dans ton Spotify (privée)</small></span>
            </button>
          ) : (
            <form className="target new-form" onSubmit={(e) => { e.preventDefault(); if (newName.trim()) choose({ newName }, "new"); }}>
              <input className="input" autoFocus placeholder="Nom de la playlist" value={newName} onChange={(e) => setNewName(e.target.value)} />
              <button className="btn" disabled={!newName.trim() || busy === "new"}>{busy === "new" ? "…" : "Créer"}</button>
            </form>
          )}
          {!targets && !error && <p className="muted" style={{ padding: 12 }}>Chargement de tes playlists…</p>}
          {shown.map((t) => (
            <button key={t.id} className="target" onClick={() => choose({ id: t.id }, t.id)} disabled={!!busy}>
              {t.kind === "liked"
                ? <span className="target-cover liked">♥</span>
                : t.image ? <img className="target-cover" src={t.image} alt="" /> : <span className="target-cover">♪</span>}
              <span className="target-text">
                <b>{t.name}</b>
                <small>{t.kind === "liked" ? "Ta bibliothèque Spotify" : t.count != null ? `${t.count} titre${t.count > 1 ? "s" : ""}` : "Playlist"}</small>
              </span>
              {busy === t.id && <span className="muted">Ajout…</span>}
            </button>
          ))}
          {targets && !shown.length && <p className="muted" style={{ padding: 12 }}>Aucune playlist ne correspond.</p>}
        </div>
      </div>
    </div>
  );
}
