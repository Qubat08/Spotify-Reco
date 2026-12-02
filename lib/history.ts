// Historique des découvertes : chaque « j'aime / j'aime pas / passer / ajout » fait depuis Découvrir,
// stocké en local dans data/history.json. Aucun appel Spotify : tout vient de ce que la page Découvrir envoie déjà.
import { promises as fs, readFileSync } from "fs";
import path from "path";
import { readFeedback } from "./feedback";

export type Action = "like" | "dislike" | "skip" | "add" | "unlike";

export type HistoryEvent = {
  action: Action;
  id: string;             // id Spotify du titre
  name: string;
  artist: string;
  image: string | null;
  url: string;
  why?: string;           // pourquoi il avait été proposé
  style?: string;         // style de la page Découvrir (absent = « Pour toi », « playlist:… » = mode playlist)
  styleName?: string;     // nom lisible (nom de la playlist enrichie)
  target?: string;        // ajout : nom de la destination (playlist, titres likés)
  at: string;
};

type HistoryFile = { v: 1; events: HistoryEvent[] }; // plus récent en premier

const FILE = path.join(process.cwd(), "data", "history.json");
const MAX = 5000; // au-delà, les plus anciens sont oubliés

async function load(): Promise<HistoryFile> {
  try {
    const f = JSON.parse(await fs.readFile(FILE, "utf-8")) as HistoryFile;
    return { v: 1, events: Array.isArray(f.events) ? f.events : [] };
  } catch {
    // Premier lancement : on reprend les réponses déjà enregistrées (j'aime / j'aime pas) pour ne pas partir de zéro.
    const fb = await readFeedback();
    const events: HistoryEvent[] = fb.answers.map((a) => ({
      action: a.liked || a.removed ? "like" : "dislike",
      id: a.id, name: a.name, artist: a.artist, image: a.image, url: a.url, why: a.why, style: a.style, at: a.at,
    }));
    return { v: 1, events };
  }
}

export async function readHistory(): Promise<HistoryEvent[]> {
  return (await load()).events;
}

// Écritures l'une après l'autre pour ne jamais s'écraser.
let chain: Promise<unknown> = Promise.resolve();
export function recordHistory(events: HistoryEvent[]): Promise<void> {
  if (!events.length) return Promise.resolve();
  const run = chain.then(async () => {
    const f = await load();
    f.events = [...events, ...f.events].slice(0, MAX);
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    await fs.writeFile(FILE, JSON.stringify(f), "utf-8");
  });
  chain = run.catch(() => {});
  return run.catch((e) => { console.error("[historique] écriture impossible :", e); });
}

// « Annuler » juste après un retrait des coups de cœur : on efface ce retrait de l'historique.
export function forgetUnlike(id: string): Promise<void> {
  const run = chain.then(async () => {
    const f = await load();
    const i = f.events.findIndex((e) => e.id === id && e.action === "unlike");
    if (i < 0 || Date.now() - Date.parse(f.events[i].at) > 5 * 60 * 1000) return;
    f.events.splice(i, 1);
    await fs.writeFile(FILE, JSON.stringify(f), "utf-8");
  });
  chain = run.catch(() => {});
  return run.catch(() => {});
}

// ---- Libellés et statistiques ----

const PLAYLIST_PREFIX = "playlist:";

// Noms de playlists depuis le cache local de la liste de playlists (aucun appel).
function playlistNames(): Map<string, string> {
  try {
    const c = JSON.parse(readFileSync(path.join(process.cwd(), "data", "playlists-cache.json"), "utf-8")) as { list?: { id: string; name: string }[] };
    return new Map((c.list ?? []).map((t) => [t.id, t.name]));
  } catch { return new Map(); }
}

export type StyleKey = { key: string; label: string; kind: "forYou" | "style" | "playlist" | "artist"; href: string };
const ARTIST_PREFIX = "artiste:";

export function styleOf(e: Pick<HistoryEvent, "style" | "styleName">, names: Map<string, string>): StyleKey {
  const s = e.style?.trim();
  if (!s) return { key: "", label: "Pour toi", kind: "forYou", href: "/decouvrir" };
  if (s.startsWith(PLAYLIST_PREFIX)) {
    const id = s.slice(PLAYLIST_PREFIX.length);
    return { key: s, label: names.get(id) ?? e.styleName ?? "Une de tes playlists", kind: "playlist", href: `/decouvrir?playlist=${encodeURIComponent(id)}` };
  }
  if (s.toLowerCase().startsWith(ARTIST_PREFIX)) return { key: s.toLowerCase(), label: s.slice(ARTIST_PREFIX.length).trim(), kind: "artist", href: `/decouvrir?style=${encodeURIComponent(s)}` };
  return { key: s.toLowerCase(), label: s, kind: "style", href: `/decouvrir?style=${encodeURIComponent(s)}` };
}

export type StyleStats = StyleKey & { like: number; dislike: number; skip: number; add: number; total: number; rate: number | null; last: string };

export type HistoryView = {
  events: (HistoryEvent & { styleKey: string; styleLabel: string })[];
  styles: StyleStats[];
  totals: { like: number; dislike: number; skip: number; add: number; answered: number; rate: number | null };
  topArtists: { name: string; count: number }[];
};

// Taux de « j'aime » = j'aime / (j'aime + j'aime pas + passer).
const rate = (l: number, d: number, s: number) => (l + d + s ? l / (l + d + s) : null);

export function buildView(events: HistoryEvent[]): HistoryView {
  const names = playlistNames();
  const byStyle = new Map<string, StyleStats>();
  const totals = { like: 0, dislike: 0, skip: 0, add: 0 };
  const artists = new Map<string, number>();
  const out: HistoryView["events"] = [];

  for (const e of events) {
    const st = styleOf(e, names);
    out.push({ ...e, styleKey: st.key, styleLabel: st.label });
    if (e.action === "unlike") continue;
    let s = byStyle.get(st.key);
    if (!s) { s = { ...st, like: 0, dislike: 0, skip: 0, add: 0, total: 0, rate: null, last: e.at }; byStyle.set(st.key, s); }
    s[e.action]++; totals[e.action]++;
    if (e.action !== "add") s.total++;
    if (e.at > s.last) s.last = e.at;
    if (e.action === "like") { const a = e.artist.split(",")[0].trim(); artists.set(a, (artists.get(a) ?? 0) + 1); }
  }
  const styles = [...byStyle.values()].map((s) => ({ ...s, rate: rate(s.like, s.dislike, s.skip) }))
    .sort((a, b) => b.total - a.total || b.add - a.add || a.label.localeCompare(b.label));
  return {
    events: out,
    styles,
    totals: { ...totals, answered: totals.like + totals.dislike + totals.skip, rate: rate(totals.like, totals.dislike, totals.skip) },
    topArtists: [...artists].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 8),
  };
}
