"use client";
// Page Playlists : on décrit le moment (« 30 titres pour courir »), le site prépare la playlist,
// on la retouche ici (tout est gardé sur le PC), puis on la crée sur Spotify d'un clic.
// Écoute : extrait Deezer de 30 s (aucun appel Spotify) ; bouton 🎧 « Écouter en entier » pour le titre complet sur Spotify.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Draft, GTrack, Prompt } from "@/lib/genPlaylist";
import type { ExportJob } from "@/lib/genExport";
import type { TasteTrack } from "@/lib/taste";
import { MOMENTS, MIXES, MAX_COUNT, MAX_STYLES, MAX_ARTISTS, momentLabel, promptLabel, type Mix } from "@/lib/moments";
import { usePlayer } from "../player";
import Picker, { resultText } from "../decouvrir/picker";
import type { AddTrack } from "@/lib/targets";

type D = Draft & { job?: ExportJob | null };
const key = (t: GTrack) => `${t.artist.toLowerCase()}|${t.name.toLowerCase()}`;
const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;
const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.round((ms % 60000) / 1000)).padStart(2, "0")}`;
const total = (ts: GTrack[]) => {
  const min = Math.round(ts.reduce((s, t) => s + t.ms, 0) / 60000);
  return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}` : `${min} min`;
};
const asSpotify = (t: GTrack): TasteTrack => ({ id: t.sp!, name: t.name, artist: t.artist, album: t.album, url: `https://open.spotify.com/track/${t.sp}`, image: t.image });

async function api(url: string, init?: RequestInit & { json?: unknown }) {
  const res = await fetch(url, init?.json !== undefined
    ? { ...init, headers: { "Content-Type": "application/json" }, body: JSON.stringify(init.json) } : init);
  const d = await res.json().catch(() => ({ error: `Réponse illisible (${res.status})` }));
  if (!res.ok && !d.error) d.error = `Erreur ${res.status}`;
  return d;
}

export default function Builder({ initialDrafts, styles, artists }: { initialDrafts: D[]; styles: string[]; artists: string[] }) {
  const [drafts, setDrafts] = useState<D[]>(initialDrafts);
  const [openId, setOpenId] = useState<string | null>(initialDrafts[0]?.id ?? null);
  const [busy, setBusy] = useState<string | null>(null); // « generate », « regenerate », « refill »…
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 5000); return () => clearTimeout(t); }, [toast]);

  const draft = drafts.find((d) => d.id === openId) ?? null;
  const replace = (d: D) => setDrafts((ds) => [d, ...ds.filter((x) => x.id !== d.id)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
  const patchLocal = (id: string, fn: (d: D) => D) => setDrafts((ds) => ds.map((d) => (d.id === id ? fn(d) : d)));

  /* ---------- Enregistrement des retouches (regroupé, 600 ms après la dernière) ---------- */
  const pending = useRef<Map<string, { name?: string; tracks?: GTrack[]; pool?: GTrack[] }>>(new Map());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(async () => {
    timer.current = null;
    const all = [...pending.current]; pending.current.clear();
    for (const [id, edit] of all) {
      const d = await api("/api/playlists", { method: "PUT", json: { id, ...edit } });
      if (d.error) setToast(`Retouche non enregistrée : ${d.error}`);
      else patchLocal(id, (x) => ({ ...x, updatedAt: d.draft.updatedAt }));
    }
  }, []);
  useEffect(() => {
    const save = () => { if (timer.current) { clearTimeout(timer.current); void flush(); } };
    window.addEventListener("beforeunload", save);
    return () => { window.removeEventListener("beforeunload", save); save(); };
  }, [flush]);
  function edit(id: string, change: { name?: string; tracks?: GTrack[]; pool?: GTrack[] }) {
    patchLocal(id, (d) => ({ ...d, ...change }));
    pending.current.set(id, { ...pending.current.get(id), ...change });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 600);
  }

  async function generate(prompt: Prompt) {
    setBusy("generate"); setError(null);
    const d = await api("/api/playlists", { method: "POST", json: { action: "generate", prompt } }).catch(() => ({ error: "Le site ne répond pas." }));
    setBusy(null);
    if (d.draft) { replace(d.draft); setOpenId(d.draft.id); }
    if (d.error) setError(d.error);
  }
  async function action(id: string, act: "regenerate" | "refill") {
    if (timer.current) { clearTimeout(timer.current); await flush(); } // les épingles doivent être enregistrées avant
    setBusy(act);
    const d = await api("/api/playlists", { method: "POST", json: { action: act, id } }).catch(() => ({ error: "Le site ne répond pas." }));
    setBusy(null);
    if (d.draft) replace({ ...d.draft, job: drafts.find((x) => x.id === id)?.job });
    if (d.error) setToast(d.error);
    return d.draft as D | undefined;
  }
  async function remove(id: string) {
    if (!confirm("Supprimer cette playlist du site ? (Si elle a été créée sur Spotify, elle y reste.)")) return;
    pending.current.delete(id);
    await api(`/api/playlists?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    setDrafts((ds) => ds.filter((d) => d.id !== id));
    if (openId === id) setOpenId(null);
  }

  return (
    <>
      <NewForm styles={styles} artists={artists} busy={busy === "generate"} onGenerate={generate} error={error} />
      {drafts.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>Tes playlists préparées</h2><span className="muted">gardées sur ton PC</span></div>
          <div className="gp-drafts">
            {drafts.map((d) => (
              <button key={d.id} className={`gp-draft${d.id === openId ? " on" : ""}`} onClick={() => setOpenId(d.id === openId ? null : d.id)}>
                <span className="gp-mosaic">{d.tracks.slice(0, 4).map((t, i) => (t.image ? <img key={i} src={t.image} alt="" /> : <span key={i} />))}</span>
                <span className="target-text">
                  <b>{d.name}</b>
                  <small>{plural(d.tracks.length, "titre")} · {total(d.tracks)}{d.spotify ? " · sur Spotify ✓" : ""}</small>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      {draft && (
        <Editor key={draft.id} d={draft} busy={busy} edit={(c) => edit(draft.id, c)} action={(a) => action(draft.id, a)}
          onDelete={() => remove(draft.id)} setJob={(job) => patchLocal(draft.id, (x) => ({ ...x, job }))}
          onExported={async () => { const r = await api("/api/playlists"); const d = (r.drafts as D[] | undefined)?.find((x) => x.id === draft.id); if (d) replace(d); }}
          flush={async () => { if (timer.current) { clearTimeout(timer.current); await flush(); } }} toast={setToast} />
      )}
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}

/* ---------- Nouvelle playlist ---------- */
type Kind = "style" | "artist";
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function NewForm({ styles, artists, busy, error, onGenerate }: { styles: string[]; artists: string[]; busy: boolean; error: string | null; onGenerate: (p: Prompt) => void }) {
  const [moment, setMoment] = useState("");
  // Texte libre pendant la saisie (sinon « 1 » devenait 5 avant de pouvoir taper « 10 ») ; borné à la validation.
  const [countText, setCountText] = useState("30");
  const count = Math.min(MAX_COUNT, Math.max(5, Math.round(Number(countText) || 30)));
  // Styles et artistes : pastilles dans le même champ, avec la bascule Style / Artiste (comme dans Découvrir).
  // Entrée, virgule ou choix dans la liste pour ajouter. Un artiste tapé à la main est d'abord vérifié sur Deezer.
  const [kind, setKind] = useState<Kind>("style");
  const [picked, setPicked] = useState<string[]>([]);
  const [pickedArtists, setPickedArtists] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [check, setCheck] = useState<{ busy: boolean; msg: string | null; others: string[] }>({ busy: false, msg: null, others: [] });
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const isArtist = kind === "artist";
  const list = isArtist ? pickedArtists : picked;
  const full = list.length >= (isArtist ? MAX_ARTISTS : MAX_STYLES);
  const addStyle = (v: string) => {
    if (v && picked.length < MAX_STYLES && !picked.some((p) => same(p, v))) setPicked((ps) => [...ps, v]);
  };
  const addArtistName = (v: string) => {
    if (v && pickedArtists.length < MAX_ARTISTS && !pickedArtists.some((p) => same(p, v))) setPickedArtists((ps) => [...ps, v]);
  };
  const clearCheck = () => setCheck({ busy: false, msg: null, others: [] });
  // Artiste tapé : ceux de tes goûts passent tels quels, les autres sont vérifiés sur Deezer (nom exact + propositions).
  async function checkArtist(v: string): Promise<string | null> {
    const mine = artists.find((a) => same(a, v));
    if (mine) return mine;
    setCheck({ busy: true, msg: null, others: [] });
    const r = await api(`/api/reco/artist?q=${encodeURIComponent(v)}`).catch(() => ({ error: "Le site ne répond pas." }));
    if (r.ok) { clearCheck(); return r.name as string; }
    setCheck({ busy: false, msg: r.error ? `Vérification impossible : ${r.error}` : `Artiste introuvable sur Deezer : « ${v} ».`, others: [...new Map(((r.others ?? []) as string[]).filter((o) => !pickedArtists.some((p) => same(p, o))).map((o) => [o.toLowerCase(), o])).values()] });
    return null;
  }
  async function add(raw: string) {
    const v = raw.trim().replace(/,+$/, "").trim();
    setTyped("");
    if (!v || full) return;
    if (!isArtist) { addStyle(v); return; }
    const name = await checkArtist(v);
    if (name) addArtistName(name);
    else { setTyped(v); setOpen(false); } // la liste masquerait le message « introuvable »
  }
  const switchKind = (k: Kind) => { setKind(k); setTyped(""); clearCheck(); inputRef.current?.focus(); };
  // Suggestions : styles (ou tes artistes) contenant la saisie, et la saisie elle-même si elle n'y est pas.
  const q = typed.trim().toLowerCase();
  const source = isArtist ? artists : styles;
  const known = source.filter((s) => !list.some((p) => same(p, s)) && (!q || s.toLowerCase().includes(q))).slice(0, 8);
  // Ce qui est tapé tel quel passe en dernier quand des propositions correspondent (sinon en premier).
  const custom = q && !source.some((s) => s.toLowerCase() === q) ? [{ value: typed.trim(), custom: true }] : [];
  const suggestions = [...known.map((value) => ({ value, custom: false })), ...custom];
  const [mix, setMix] = useState<Mix>("balanced");
  // Moment facultatif : il faut au moins un moment, un style ou un artiste (« 30 titres de Daft Punk »).
  const ok = (moment.trim().length > 0 || picked.length > 0 || pickedArtists.length > 0 || typed.trim().length > 0) && !busy && !check.busy;
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault(); setCountText(String(count));
    if (!ok) return;
    let styleList = picked; let artistList = pickedArtists;
    const t = typed.trim();
    if (t && !full) { // un style ou un artiste tapé sans Entrée compte aussi
      if (!isArtist) { addStyle(t); styleList = [...picked, t]; setTyped(""); }
      else { const name = await checkArtist(t); if (!name) return; addArtistName(name); artistList = [...pickedArtists, name]; setTyped(""); }
    }
    onGenerate({ moment: moment.trim(), count, mix, ...(styleList.length ? { styles: styleList } : {}), ...(artistList.length ? { artists: artistList } : {}) });
  };
  const mixHint = MIXES.find((m) => m.id === mix)?.hint;
  const who = pickedArtists.join(", ");
  const hint = !pickedArtists.length ? mixHint
    : !picked.length ? `Uniquement les titres de ${who} : les plus populaires d'abord, puis d'autres titres de ${pickedArtists.length > 1 ? "leurs" : "ses"} albums.${mix === "new" ? " Sans ceux que tu connais déjà." : ""}`
    : `Les titres de ${who} alternent avec ceux ${picked.length > 1 ? "des styles choisis" : "du style choisi"}. ${mixHint}`;
  return (
    <form className="card gp-form" onSubmit={submit}>
      <div className="gp-sentence">
        <input className="input gp-count" type="number" min={5} max={MAX_COUNT} value={countText} aria-label="Nombre de titres"
          onChange={(e) => setCountText(e.target.value)} onBlur={() => setCountText(String(count))} />
        <span>titres pour</span>
        <input className="input gp-moment" value={moment} placeholder="(facultatif) courir, travailler, un dîner…" maxLength={60}
          onChange={(e) => setMoment(e.target.value)} aria-label="Pour quel moment ? (facultatif)" />
      </div>
      <div className="chips">
        {MOMENTS.map((m) => (
          <button type="button" key={m.id} className={`chip${momentLabel(moment).toLowerCase() === m.label.toLowerCase() ? " on" : ""}`}
            onClick={() => setMoment(momentLabel(moment).toLowerCase() === m.label.toLowerCase() ? "" : m.label)}>{m.emoji} {m.label}</button>
        ))}
      </div>
      <div className="gp-bar-row">
        <div className="gp-field gp-style" onMouseDown={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains("gp-style-chip")) { e.preventDefault(); inputRef.current?.focus(); } }}>
          <span className="gp-kind" role="group" aria-label="Ajouter un style ou un artiste">
            {(["style", "artist"] as const).map((k) => (
              <button type="button" key={k} className={kind === k ? "on" : ""} aria-pressed={kind === k}
                onMouseDown={(e) => e.preventDefault()} onClick={() => switchKind(k)}>{k === "style" ? "Style" : "Artiste"}</button>
            ))}
          </span>
          {picked.map((s) => (
            <span key={`s-${s}`} className="gp-style-chip">{s}
              <button type="button" className="chip-x" aria-label={`Retirer ${s}`} onClick={() => setPicked((ps) => ps.filter((p) => p !== s))}>✕</button>
            </span>
          ))}
          {pickedArtists.map((a) => (
            <span key={`a-${a}`} className="gp-style-chip artist" title="Uniquement les titres de cet artiste">🎤 {a}
              <button type="button" className="chip-x" aria-label={`Retirer ${a}`} onClick={() => setPickedArtists((ps) => ps.filter((p) => p !== a))}>✕</button>
            </span>
          ))}
          {!full && (
            // Pas de <datalist> : son rendu varie selon le navigateur (texte fantôme superposé à la saisie).
            <input ref={inputRef} value={typed} maxLength={isArtist ? 50 : 40} autoComplete="off" readOnly={check.busy}
              placeholder={check.busy ? "Vérification…" : typed ? "" : isArtist ? (pickedArtists.length ? "+ un autre" : "ex. Daft Punk") : picked.length ? "+ un autre" : "tous"}
              size={Math.max(isArtist && !pickedArtists.length ? 11 : 8, typed.length + 1)} aria-label={isArtist ? "Ajouter un artiste" : "Ajouter un style"}
              onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
              onChange={(e) => { const v = e.target.value; if (check.msg) clearCheck(); if (v.endsWith(",")) void add(v); else { setTyped(v); setOpen(true); } }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && typed.trim()) { e.preventDefault(); void add(typed); }
                else if (e.key === "Backspace" && !typed && list.length) (isArtist ? setPickedArtists : setPicked)((ps) => ps.slice(0, -1));
                else if (e.key === "Escape") setOpen(false);
              }} />
          )}
          {open && !full && !check.busy && suggestions.length > 0 && (
            <div className="gp-suggest" role="listbox">
              {isArtist && known.length > 0 && <p className="gp-suggest-head">Tes artistes</p>}
              {suggestions.map((s) => (
                <button type="button" key={s.value} role="option" aria-selected={false} className={s.custom ? "custom" : ""}
                  onMouseDown={(e) => { e.preventDefault(); if (s.custom) void add(s.value); else { setTyped(""); (isArtist ? addArtistName : addStyle)(s.value); } }}>
                  {s.custom ? <>+ Ajouter « {s.value} »</> : isArtist ? <>🎤 {s.value}</> : s.value}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="gp-field" role="radiogroup" aria-label="Mélange">
          <span>Mélange</span>
          {MIXES.map((m) => <button type="button" key={m.id} role="radio" aria-checked={mix === m.id} className={mix === m.id ? "on" : ""} title={m.hint} onClick={() => setMix(m.id)}>{m.label}</button>)}
        </div>
        <button className="btn gp-go" disabled={!ok}>{busy ? "Préparation…" : "Générer la playlist"}</button>
      </div>
      {check.msg && (
        <p className="tag-msg gp-check">{check.msg}{check.others.length > 0 && <> Tu voulais dire :{" "}
          {check.others.map((o) => <button type="button" key={o} className="link-btn" onClick={() => { setTyped(""); clearCheck(); addArtistName(o); }}>{o}</button>)}</>}
        </p>
      )}
      <p className="gp-hint">{hint} Préparée avec Deezer et tes goûts : aucun appel Spotify avant la création.</p>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

/* ---------- Édition d'une playlist ---------- */
type EditorProps = {
  d: D; busy: string | null;
  edit: (c: { name?: string; tracks?: GTrack[]; pool?: GTrack[] }) => void;
  action: (a: "regenerate" | "refill") => Promise<D | undefined>;
  onDelete: () => void; setJob: (j: ExportJob | null) => void; onExported: () => void;
  flush: () => Promise<void>; toast: (s: string) => void;
};

function Editor({ d, busy, edit, action, onDelete, setJob, onExported, flush, toast }: EditorProps) {
  const job = d.job ?? null;
  const exporting = job?.status === "running";
  const locked = exporting || !!busy;
  const tracks = d.tracks;
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const preview = usePreview(d, edit, toast);
  // « Ajouter à une playlist… » (titres likés, une de tes playlists, une nouvelle) : même fenêtre que Découvrir.
  const [picker, setPicker] = useState<GTrack | null>(null);
  const openPicker = async (t: GTrack) => {
    const sp = await preview.ensureSp(t);
    if (sp) setPicker({ ...t, sp });
  };

  const setTracks = (ts: GTrack[], pool = d.pool) => edit({ tracks: ts, pool });
  const move = (from: number, to: number) => {
    if (to < 0 || to >= tracks.length || from === to) return;
    const ts = [...tracks]; const [t] = ts.splice(from, 1); ts.splice(to, 0, t); setTracks(ts);
  };
  const inList = useMemo(() => new Set(tracks.map(key)), [tracks]);
  // Prochain titre de réserve qui n'est pas déjà dans la playlist
  async function fromPool(n: number): Promise<{ picked: GTrack[]; pool: GTrack[] } | null> {
    let pool = d.pool.filter((t) => !inList.has(key(t)));
    if (pool.length < n) {
      const fresh = await action("refill");
      pool = (fresh?.pool ?? pool).filter((t) => !inList.has(key(t)));
    }
    if (!pool.length) { toast("Plus de titres en réserve pour ce moment : essaie « Régénérer » ou ajoute un titre à la main."); return null; }
    return { picked: pool.slice(0, n), pool: pool.slice(n) };
  }
  async function replaceAt(i: number) {
    const r = await fromPool(1);
    if (!r) return;
    const ts = [...tracks]; ts[i] = r.picked[0]; setTracks(ts, r.pool);
  }
  async function addSuggestions(n: number) {
    const r = await fromPool(n);
    if (r) setTracks([...tracks, ...r.picked], r.pool);
  }

  async function startExport() {
    await flush();
    const r = await api("/api/playlists/export", { method: "POST", json: { id: d.id } });
    if (r.error) { toast(r.error); return; }
    setJob(r.job);
  }
  // Suivi de l'avancement
  useEffect(() => {
    if (!exporting) return;
    const t = setInterval(async () => {
      const r = await api(`/api/playlists/export?id=${encodeURIComponent(d.id)}`).catch(() => null);
      if (!r?.job) return;
      setJob(r.job);
      if (r.job.status !== "running") onExported();
    }, 1500);
    return () => clearInterval(t);
  }, [exporting, d.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const changedSince = d.spotify && d.updatedAt > d.spotify.at;
  const toFind = tracks.filter((t) => t.sp === undefined).length;

  return (
    <section className="section card gp-editor">
      {picker && <Picker tracks={[{ id: picker.sp!, name: picker.name, artist: picker.artist, image: picker.image, url: `https://open.spotify.com/track/${picker.sp}` } as AddTrack]}
        title={`Ajouter « ${picker.name} » à…`} onClose={() => setPicker(null)} onDone={(r) => { setPicker(null); toast(resultText(r)); }} />}
      <div className="gp-head">
        <input className="gp-name" value={d.name} maxLength={100} aria-label="Nom de la playlist" disabled={locked}
          onChange={(e) => edit({ name: e.target.value })} />
        <div className="muted gp-meta">
          {plural(tracks.length, "titre")} · {total(tracks)} · {promptLabel(d.prompt)} · {MIXES.find((m) => m.id === d.prompt.mix)?.label}
        </div>
      </div>

      <div className="gp-toolbar">
        <button className="btn secondary" disabled={locked} onClick={() => action("regenerate")}
          title="Nouvelle sélection pour le même moment ; les titres épinglés 📌 restent à leur place.">
          {busy === "regenerate" ? "Régénération…" : `↻ Régénérer${tracks.some((t) => t.locked) ? " (garde les 📌)" : ""}`}
        </button>
        <button className="btn secondary" disabled={locked} onClick={() => addSuggestions(5)}>+ 5 suggestions</button>
        <button className="btn secondary" disabled={locked} onClick={() => setAdding((a) => !a)}>{adding ? "Fermer la recherche" : "🔍 Ajouter un titre"}</button>
        <button className="btn ghost" disabled={locked} onClick={onDelete}>Supprimer</button>
      </div>

      {adding && <AddSearch inList={inList} onAdd={(t) => setTracks([...tracks, t])} preview={preview} />}

      <ol className="gp-tracks" onDragLeave={() => setOver(null)}>
        {tracks.map((t, i) => {
          const on = preview.isOn(t);
          return (
            <li key={`${t.dz}-${i}`} className={`gp-track${on ? " active" : ""}${over === i && drag !== null && drag !== i ? " over" : ""}${t.sp === null ? " missing" : ""}`}
              draggable={!locked} onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = "move"; }}
              onDragOver={(e) => { if (drag !== null) { e.preventDefault(); setOver(i); } }}
              onDrop={(e) => { e.preventDefault(); if (drag !== null) move(drag, i); setDrag(null); setOver(null); }}
              onDragEnd={() => { setDrag(null); setOver(null); }}>
              <span className="gp-grip" title="Glisser pour déplacer">⋮⋮</span>
              <span className="gp-num">{i + 1}</span>
              <button type="button" className="dup-play" onClick={() => preview.toggle(t, i)} aria-label={`${on && preview.playing ? "Pause" : "Écouter"} : ${t.name}`}
                title="Écouter un extrait de 30 s">
                {t.image ? <img src={t.image} alt="" /> : null}
                <span>{on && preview.playing ? "❚❚" : "▶"}</span>
              </button>
              <span className="dup-entry-text">
                <span className="dup-entry-name">{t.name}</span>
                <span className="dup-entry-meta">
                  <span>{t.artist}</span>
                  {t.why && <span className="gp-why">{t.why}</span>}
                  {t.sp === null && <span className="gp-miss" title="Ce titre n'existe pas sur Spotify : il ne sera pas dans la playlist créée.">introuvable sur Spotify</span>}
                </span>
              </span>
              <span className="gp-dur">{t.ms ? mmss(t.ms) : ""}</span>
              <button type="button" className="ctrl gp-full" disabled={t.sp === null || preview.finding === t.dz}
                title={t.sp === null ? "Introuvable sur Spotify" : t.sp ? "Écouter en entier (Spotify)" : "Écouter en entier : cherche le titre sur Spotify (1 recherche) puis le joue"}
                aria-label={`Écouter en entier : ${t.name}`} onClick={() => preview.full(t)}>{preview.finding === t.dz ? "…" : "🎧"}</button>
              <button type="button" className="ctrl gp-full" disabled={t.sp === null || preview.finding === t.dz}
                title={t.sp === null ? "Introuvable sur Spotify" : "Ajouter à une playlist… (titres likés, une de tes playlists)"}
                aria-label={`Ajouter ${t.name} à une playlist`} onClick={() => openPicker(t)}>＋</button>
              <span className="gp-actions">
                <button className={`ctrl${t.locked ? " pinned" : ""}`} disabled={locked} title={t.locked ? "Désépingler" : "Épingler : gardé si tu régénères"}
                  onClick={() => setTracks(tracks.map((x, k) => (k === i ? { ...x, locked: !x.locked || undefined } : x)))}>📌</button>
                <button className="ctrl" disabled={locked || i === 0} title="Monter" onClick={() => move(i, i - 1)}>↑</button>
                <button className="ctrl" disabled={locked || i === tracks.length - 1} title="Descendre" onClick={() => move(i, i + 1)}>↓</button>
                <button className="ctrl" disabled={locked} title="Remplacer par un autre titre" onClick={() => replaceAt(i)}>⟳</button>
                <button className="ctrl gp-x" disabled={locked} title="Retirer" onClick={() => setTracks(tracks.filter((_, k) => k !== i))}>✕</button>
              </span>
            </li>
          );
        })}
        {!tracks.length && <li className="empty">Playlist vide : ajoute des suggestions ou régénère.</li>}
      </ol>

      <div className="gp-export">
        <div className="gp-export-text">
          {exporting && job ? (
            <>
              <b>{job.step === "search" ? `Recherche des titres sur Spotify : ${job.done}/${job.total}` : "Écriture de la playlist sur Spotify…"}</b>
              <div className="gp-bar"><i style={{ width: `${job.total ? Math.round((job.done / job.total) * 100) : 5}%` }} /></div>
              <small className="muted">Les titres jamais vus demandent une recherche Spotify (10 par minute au plus, pour ménager ton quota).</small>
            </>
          ) : job?.status === "done" && job.result ? (
            <>
              <b>{job.result.updated ? "Playlist mise à jour sur Spotify ✓" : "Playlist créée sur Spotify ✓"} · {plural(job.result.added, "titre")}</b>
              {job.result.missing.length > 0 && (
                <small className="muted">{plural(job.result.missing.length, "titre")} introuvable{job.result.missing.length > 1 ? "s" : ""} sur Spotify : {job.result.missing.map((m) => `${m.artist} — ${m.name}`).join(", ")}</small>
              )}
            </>
          ) : job && (job.status === "paused" || job.status === "error") ? (
            <>
              <b className="gp-warn">{job.message}</b>
              {job.done > 0 && <small className="muted">{plural(job.done, "titre")} sur {job.total} déjà retrouvé{job.done > 1 ? "s" : ""}.</small>}
              {/reconnecte/i.test(job.message ?? "") && <a className="btn ghost" style={{ alignSelf: "flex-start" }} href="/api/auth/login">Reconnecter Spotify</a>}
            </>
          ) : d.spotify ? (
            <>
              <b>Sur Spotify depuis le {new Date(d.spotify.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</b>
              <small className="muted">{changedSince ? "Modifiée depuis : mets à jour pour envoyer tes retouches." : `${plural(d.spotify.count, "titre")}${d.spotify.missing ? `, ${d.spotify.missing} introuvable(s)` : ""}.`}</small>
            </>
          ) : (
            <>
              <b>Pas encore sur Spotify</b>
              <small className="muted">{toFind ? `${plural(toFind, "titre")} à retrouver sur Spotify au moment de la création (jusqu'à ~${Math.max(1, Math.ceil(toFind / 10))} min).` : "Tous les titres sont déjà retrouvés."}</small>
            </>
          )}
        </div>
        <div className="row-actions">
          {d.spotify && <a className="btn ghost" href={`spotify:playlist:${d.spotify.id}`}>Ouvrir dans Spotify ↗</a>}
          <button className="btn" disabled={locked || !tracks.length} onClick={startExport}>
            {exporting ? "En cours…" : d.spotify ? "Mettre à jour sur Spotify" : "Créer sur Spotify"}
          </button>
        </div>
      </div>
    </section>
  );
}

/* ---------- Ajout d'un titre à la main (recherche Deezer) ---------- */
function AddSearch({ inList, onAdd, preview }: { inList: Set<string>; onAdd: (t: GTrack) => void; preview: Preview }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<GTrack[] | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setRes(null); return; }
    const t = setTimeout(async () => {
      setLoading(true);
      const d = await api(`/api/playlists/search?q=${encodeURIComponent(q.trim())}`).catch(() => ({ tracks: [] }));
      setRes(d.tracks ?? []); setLoading(false);
    }, 350);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="gp-add">
      <input className="input" autoFocus value={q} placeholder="Artiste, titre…" onChange={(e) => setQ(e.target.value)} />
      {loading && <p className="muted">Recherche…</p>}
      {res && !loading && !res.length && <p className="muted">Aucun résultat.</p>}
      {res?.map((t) => {
        const have = inList.has(key(t));
        return (
          <div key={t.dz} className={`gp-track${preview.isOn(t) ? " active" : ""}`}>
            <button type="button" className="dup-play" onClick={() => preview.toggle(t)} aria-label={`Écouter : ${t.name}`}>
              {t.image ? <img src={t.image} alt="" /> : null}<span>{preview.isOn(t) && preview.playing ? "❚❚" : "▶"}</span>
            </button>
            <span className="dup-entry-text">
              <span className="dup-entry-name">{t.name}</span>
              <span className="dup-entry-meta"><span>{t.artist}</span>{t.album && <span>{t.album}</span>}</span>
            </span>
            <span className="gp-dur">{t.ms ? mmss(t.ms) : ""}</span>
            <button className="btn ghost" disabled={have} onClick={() => onAdd(t)}>{have ? "Déjà dedans" : "+ Ajouter"}</button>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- Écoute (lecteur du site, en bas de page) ----------
 * Par défaut : extrait Deezer de 30 s (aucun appel Spotify) ; un lien d'extrait expiré est redemandé à Deezer
 * par le lecteur. « Écouter en entier » : titre complet sur Spotify (une recherche Spotify au plus si le titre
 * n'a pas encore été retrouvé, gardée ensuite dans la playlist). Sans extrait Deezer : titre complet. */
type Preview = { playing: boolean; isOn: (t: GTrack) => boolean; toggle: (t: GTrack, index?: number) => void; full: (t: GTrack) => void;
  ensureSp: (t: GTrack) => Promise<string | null>; finding: number | null };
const previewId = (t: GTrack) => `dz:${t.dz}`;
const asPreview = (t: GTrack, preview: string | null) => ({ id: previewId(t), dz: t.dz, name: t.name, artist: t.artist, album: t.album,
  url: `https://www.deezer.com/track/${t.dz}`, image: t.image, preview });
function usePreview(d: D, edit: EditorProps["edit"], toast: (s: string) => void): Preview {
  const player = usePlayer();
  const tracksRef = useRef(d.tracks); tracksRef.current = d.tracks;
  const [finding, setFinding] = useState<number | null>(null);
  const spQueue = () => tracksRef.current.filter((x) => x.sp).map(asSpotify);
  const setSp = (dz: number, sp: string) => edit({ tracks: tracksRef.current.map((x) => (x.dz === dz ? { ...x, sp } : x)) });
  // Id Spotify du titre : déjà connu, sinon une recherche Spotify (gardée sur disque et dans la playlist).
  async function ensureSp(t: GTrack): Promise<string | null> {
    if (t.sp) return t.sp;
    if (t.sp === null) { toast(`« ${t.name} » est introuvable sur Spotify.`); return null; }
    setFinding(t.dz);
    try {
      const r = await api("/api/reco/resolve", { method: "POST", json: { track: { id: previewId(t), name: t.name, artist: t.artist, album: t.album,
        url: `https://www.deezer.com/track/${t.dz}`, image: t.image, why: "", dz: t.dz } } });
      if (r.reco?.id) { setSp(t.dz, r.reco.id); return r.reco.id as string; }
      toast(r.notFound ? `« ${t.name} » est introuvable sur Spotify.`
        : r.retryAfter ? `Spotify demande une petite pause : réessaie dans ${r.retryAfter} s.` : `Recherche Spotify impossible : ${r.error ?? "réessaie"}.`);
    } catch { toast("Recherche Spotify impossible, réessaie."); }
    finally { setFinding(null); }
    return null;
  }
  // Boutons précédent / suivant du lecteur : parcourent les titres de la playlist ouverte, dans l'ordre affiché.
  // Extrait en cours → extrait du titre voisin ; titre complet en cours → titre complet du voisin
  // (les titres introuvables sur Spotify sont alors sautés).
  const latest = useRef<Preview | null>(null);
  const fullRef = useRef(false); fullRef.current = !!player.current && !player.preview;
  const { setNav } = player;
  useEffect(() => {
    const at = (id: string) => d.tracks.findIndex((t) => previewId(t) === id || (!!t.sp && t.sp === id));
    const neighbour = (id: string, dir: 1 | -1) => {
      const i = at(id);
      if (i < 0) return -1;
      for (let k = i + dir; k >= 0 && k < d.tracks.length; k += dir) if (!fullRef.current || d.tracks[k].sp !== null) return k;
      return -1;
    };
    setNav({
      has: (id, dir) => neighbour(id, dir) >= 0,
      go: (id, dir) => {
        const k = neighbour(id, dir);
        if (k < 0 || !latest.current) return;
        if (fullRef.current) latest.current.full(d.tracks[k]); else latest.current.toggle(d.tracks[k], k);
      },
    });
  }, [d.tracks, setNav]);
  useEffect(() => () => setNav(null), [setNav]);
  const api_: Preview = {
    playing: player.playing,
    finding,
    isOn: (t) => player.current?.id === previewId(t) || (!!t.sp && player.current?.id === t.sp),
    toggle: async (t, index) => {
      // Titre complet déjà en cours : re-clic = pause / lecture
      if (t.sp && player.current?.id === t.sp) { player.play(asSpotify(t), spQueue()); return; }
      let preview = t.preview;
      if (!preview) { // pas d'extrait enregistré : on en redemande un à Deezer
        const r = await api(`/api/playlists/search?dz=${t.dz}`).catch(() => null);
        preview = r?.track?.preview ?? null;
        if (preview && index !== undefined) edit({ tracks: tracksRef.current.map((x) => (x.dz === t.dz ? { ...x, preview } : x)) });
      }
      if (preview) player.playPreview(asPreview(t, preview));
      else if (t.sp) player.play(asSpotify(t), spQueue());
      else toast(`Pas d'extrait disponible pour « ${t.name} » : essaie « Écouter en entier ».`);
    },
    full: async (t) => {
      const sp = await ensureSp(t);
      if (sp) player.play(asSpotify({ ...t, sp }), [...spQueue().filter((x) => x.id !== sp), asSpotify({ ...t, sp })]);
    },
    ensureSp,
  };
  latest.current = api_;
  return api_;
}
