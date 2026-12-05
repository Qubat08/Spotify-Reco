// Playlists générées (« 30 titres pour courir ») : fabriquées et retouchées dans le site,
// gardées sur ton PC (data/generated-playlists.json), puis créées sur Spotify seulement quand tu le demandes.
// La génération n'utilise que Deezer et tes goûts déjà en cache : aucun appel Spotify.
import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { searchPlaylists, playlistTracksFull, similarArtists, artistTracksFull, type DzFull } from "./deezer";
import { readTasteCopy } from "./taste";
import { readProfile } from "./profile";
import { readFeedback, liked, norm, trackKey } from "./feedback";
import { STYLE_TAGS } from "./reco";
import { MAX_COUNT, MAX_STYLES, MAX_ARTISTS, momentOf, stylesOf, promptLabel, type Mix } from "./moments";
import { debug, warn } from "./log";

export type GTrack = DzFull & {
  why?: string;          // « Ton artiste », « Proche de tes goûts »…
  locked?: boolean;      // gardé quand on régénère
  chosen?: boolean;      // titre d'un artiste demandé (mode Artiste) : pas de limite de titres par artiste
  sp?: string | null;    // id Spotify (trouvé à l'export) ; null = introuvable sur Spotify
};
// `style` : ancien format (un seul style), encore lu pour les playlists déjà préparées.
// `artists` : artistes demandés (mode Artiste) ; la playlist contient alors leurs titres à eux.
export type Prompt = { moment: string; styles?: string[]; style?: string; artists?: string[]; count: number; mix: Mix };
export type Draft = {
  id: string;
  name: string;
  prompt: Prompt;
  tracks: GTrack[];
  pool: GTrack[];        // titres de réserve (remplacer / ajouter sans nouvelle recherche)
  createdAt: string;
  updatedAt: string;
  spotify?: { id: string; name: string; at: string; missing: number; count: number };
};

/* ---------- Stockage ---------- */
const FILE = path.join(process.cwd(), "data", "generated-playlists.json");
const MAX_DRAFTS = 50;

export async function readDrafts(): Promise<Draft[]> {
  try { return (JSON.parse(await fs.readFile(FILE, "utf-8")).drafts ?? []) as Draft[]; } catch { return []; }
}
let chain: Promise<unknown> = Promise.resolve();
// Écritures l'une après l'autre ; `fn` peut renvoyer une valeur.
export function updateDrafts<T>(fn: (d: Draft[]) => T | Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const drafts = await readDrafts();
    const out = await fn(drafts);
    drafts.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    await fs.writeFile(FILE, JSON.stringify({ drafts: drafts.slice(0, MAX_DRAFTS) }), "utf-8");
    return out;
  });
  chain = run.catch(() => {});
  return run;
}
export async function getDraft(id: string) { return (await readDrafts()).find((d) => d.id === id) ?? null; }

/* ---------- Nettoyage de ce qu'envoie la page ---------- */
const str = (v: unknown, max = 300) => (typeof v === "string" ? v.slice(0, max) : "");
export function cleanTrack(v: unknown): GTrack | null {
  const t = v as Record<string, unknown>;
  if (!t || typeof t.dz !== "number" || !str(t.name) || !str(t.artist)) return null;
  return {
    dz: t.dz, name: str(t.name), artist: str(t.artist), album: str(t.album), image: str(t.image, 600) || null,
    preview: str(t.preview, 1000) || null, ms: Number(t.ms) || 0,
    ...(str(t.isrc, 20) ? { isrc: str(t.isrc, 20) } : {}),
    ...(str(t.why, 120) ? { why: str(t.why, 120) } : {}),
    ...(t.locked ? { locked: true } : {}),
    ...(t.chosen ? { chosen: true } : {}),
    ...(typeof t.sp === "string" && /^[A-Za-z0-9]{22}$/.test(t.sp) ? { sp: t.sp } : t.sp === null ? { sp: null } : {}),
  };
}
export function cleanPrompt(v: unknown): Prompt | null {
  const p = v as Record<string, unknown>;
  const moment = str(p?.moment, 60).trim(); // facultatif, s'il y a au moins un style ou un artiste
  const mix: Mix = p.mix === "mine" || p.mix === "new" ? p.mix : "balanced";
  const count = Math.min(MAX_COUNT, Math.max(5, Math.round(Number(p.count) || 30)));
  const raw = Array.isArray(p.styles) ? p.styles : p.style ? [p.style] : [];
  const uniq = (l: unknown[], max: number) => [...new Map(l.map((s) => str(s, max).trim()).filter(Boolean).map((s) => [s.toLowerCase(), s])).values()];
  const styles = uniq(raw, 40).slice(0, MAX_STYLES);
  const artists = uniq(Array.isArray(p.artists) ? p.artists : [], 60).slice(0, MAX_ARTISTS);
  if (!moment && !styles.length && !artists.length) return null;
  return { moment, count, mix, ...(styles.length ? { styles } : {}), ...(artists.length ? { artists } : {}) };
}
const cleanList = (v: unknown, max: number) => (Array.isArray(v) ? v.map(cleanTrack).filter((t): t is GTrack => !!t).slice(0, max) : []);

export const defaultName = (p: Prompt) => `${promptLabel(p)} – Spotify Reco`;

/* ---------- Génération ---------- */
const shuffle = <T,>(a: T[]) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const firstArtist = (a: string) => a.split(",")[0].trim();
const styleWord = (s: string) => (STYLE_TAGS[Object.keys(STYLE_TAGS).find((k) => k.toLowerCase() === s.toLowerCase()) ?? ""] ?? [s])[0];

// Ce que l'on sait de tes goûts sans appeler Spotify (copies sur ton PC).
async function tasteContext() {
  const [copy, profile, fb] = await Promise.all([readTasteCopy(), readProfile(), readFeedback()]);
  const taste = copy?.taste;
  const likes = liked(fb);
  const artistNames = [...new Set([
    ...(taste?.topArtists ?? []).map((a) => a.name), ...(profile?.artists ?? []),
    ...likes.map((l) => firstArtist(l.artist)),
    ...[...(taste?.topTracks ?? []), ...(taste?.savedTracks ?? [])].map((t) => firstArtist(t.artist)),
  ])];
  const mine = new Set(artistNames.map(norm));
  const knownTracks = new Set([...(taste?.topTracks ?? []), ...(taste?.savedTracks ?? []), ...likes].map((t) => trackKey(t.artist, t.name)));
  const dislikes = new Map<string, number>();
  const rejected = new Set<string>();
  for (const a of fb.answers) if (!a.liked && !a.removed) {
    rejected.add(trackKey(a.artist, a.name));
    const k = norm(firstArtist(a.artist)); dislikes.set(k, (dislikes.get(k) ?? 0) + 1);
  }
  const banned = new Set([...dislikes].filter(([, n]) => n >= 2).map(([k]) => k));
  // Graines pour « proche de tes goûts » : d'abord tes artistes du moment et ceux que tu as cités.
  const seeds = [...new Set([...(taste?.topArtists ?? []).slice(0, 10).map((a) => a.name), ...(profile?.artists ?? []), ...likes.slice(0, 10).map((l) => firstArtist(l.artist))])];
  return { mine, knownTracks, rejected, banned, seeds, styles: profile?.styles ?? [] };
}

type Cand = GTrack & { score: number; hits: number };

// Candidats : titres des artistes demandés (mode Artiste) et/ou titres du moment (et des styles).
// Artistes seuls : uniquement leurs titres. Styles + artistes : les deux, en alternance.
async function candidates(p: Prompt): Promise<Cand[]> {
  const ctx = await tasteContext();
  const artists = p.artists ?? [];
  if (!artists.length) return momentCandidates(p, ctx);
  const [mine, other] = await Promise.all([artistCandidates(p, artists, ctx), stylesOf(p).length ? momentCandidates(p, ctx) : Promise.resolve([])]);
  // Les styles comptent chacun autant qu'un artiste : 1 artiste + 2 styles ≈ un tiers de titres de l'artiste.
  const share = artists.length / (artists.length + stylesOf(p).length);
  const out: Cand[] = []; let n = 0;
  while (mine.length || other.length) {
    const c = (n < share * (out.length + 1) ? mine.shift() ?? other.shift() : other.shift() ?? mine.shift())!;
    if (c.chosen) n++;
    out.push(c);
  }
  return out;
}

// Titres des artistes demandés, en alternant d'un artiste à l'autre (les plus populaires d'abord, un peu de hasard).
async function artistCandidates(p: Prompt, artists: string[], ctx: Ctx): Promise<Cand[]> {
  const albums = artists.length === 1 ? 6 : artists.length === 2 ? 4 : 3; // Deezer : 40 appels / 5 s
  const t0 = Date.now();
  const lists = await Promise.all(artists.map((a) => artistTracksFull(a, albums)));
  const seen = new Set<string>();
  const groups = lists.map(({ tracks }) => {
    const out: Cand[] = [];
    for (const t of tracks) {
      const k = trackKey(t.artist, t.name);
      if (seen.has(k) || ctx.rejected.has(k)) continue; // même titre sur plusieurs albums : une seule fois
      seen.add(k);
      if (t.ms && (t.ms < 60_000 || t.ms > 12 * 60_000)) continue;
      if (p.mix === "new" && ctx.knownTracks.has(k)) continue;
      const { pop, ...rest } = t;
      out.push({ ...rest, score: pop + Math.random() * 0.6 + (t.preview ? 0.05 : -0.2), hits: 1, why: "Artiste choisi", chosen: true });
    }
    return out.sort((a, b) => b.score - a.score);
  });
  debug("playlists", `artistes ${artists.map((a, i) => `« ${a} » (${groups[i].length})`).join(", ")} : ${groups.reduce((s, g) => s + g.length, 0)} titres (${Date.now() - t0} ms)`);
  for (const [i, g] of groups.entries()) if (!g.length) warn("playlists", `aucun titre Deezer pour l'artiste « ${artists[i]} »`);
  const mixed: Cand[] = [];
  for (let i = 0; groups.some((g) => g.length); i++) { const c = groups[i % groups.length].shift(); if (c) mixed.push(c); }
  return mixed;
}

type Ctx = Awaited<ReturnType<typeof tasteContext>>;

async function momentCandidates(p: Prompt, ctx: Ctx): Promise<Cand[]> {
  const m = momentOf(p.moment);
  const free = p.moment.trim();
  // Sans moment (« 30 titres de rock ») : on cherche les playlists du style seul, et quelques variantes.
  const base = m ? m.queries : free ? [free] : ["", "best of", "top"];
  // Recherches de playlists : le moment, croisé avec le style demandé (ou tes styles, sauf en mode découvertes).
  const chosenStyles = stylesOf(p);
  const queries = new Set<string>();
  const queryStyle = new Map<string, number>(); // recherche → n° du style choisi (pour équilibrer les styles)
  if (chosenStyles.length) {
    // Plus il y a de styles, moins de recherches par style (Deezer : 40 appels / 5 s).
    const per = chosenStyles.length === 1 ? 3 : chosenStyles.length === 2 ? 2 : 1;
    chosenStyles.forEach((s, i) => {
      for (const b of [base[0], ...shuffle(base.slice(1))].slice(0, per)) { const qq = `${b} ${styleWord(s)}`.trim(); queries.add(qq); queryStyle.set(qq, i); }
    });
  } else {
    for (const b of [base[0], ...shuffle(base.slice(1)).slice(0, 2)]) queries.add(b);
    if (p.mix !== "new") for (const s of shuffle(ctx.styles).slice(0, p.mix === "mine" ? 2 : 1)) queries.add(`${base[0]} ${styleWord(s)}`.trim());
    queries.delete("");
  }
  // Artistes proches des tiens (pour les mettre en avant) : seulement si on veut du familier.
  const nearJob = p.mix === "new" ? Promise.resolve(new Set<string>())
    : Promise.all(shuffle(ctx.seeds.slice(0, 8)).slice(0, p.mix === "mine" ? 4 : 2).map((a) => similarArtists(a, 20)))
      .then((ls) => new Set(ls.flat().map((x) => norm(x.name))));

  const t0 = Date.now();
  const group = new Map<string, number>(); // titre → style qui l'a apporté
  const lists = await Promise.all([...queries].map(async (qq) => {
    const pls = await searchPlaylists(qq);
    // Deux playlists parmi les plus pertinentes : assez de titres, et de la variété d'une génération à l'autre.
    const chosen = shuffle(pls.slice(0, 6)).slice(0, pls.length > 6 ? 3 : 2);
    const ts = (await Promise.all(chosen.map((pl) => playlistTracksFull(pl.id, 100)))).flat();
    const gi = queryStyle.get(qq);
    if (gi !== undefined) for (const t of ts) { const k = trackKey(t.artist, t.name); if (!group.has(k)) group.set(k, gi); }
    return ts;
  }));
  let flat = lists.flat();
  if (!flat.length && chosenStyles.length && free) { // style + moment trop précis : on retombe sur le moment seul
    debug("playlists", `rien pour « ${[...queries].join(" / ")} » : recherche du moment seul`);
    flat = (await Promise.all(base.slice(0, 2).map(async (qq) => {
      const pls = await searchPlaylists(qq);
      return (await Promise.all(shuffle(pls.slice(0, 5)).slice(0, 2).map((pl) => playlistTracksFull(pl.id, 100)))).flat();
    }))).flat();
  }
  const near = await nearJob;

  // Regroupement : un titre présent dans plusieurs playlists du moment colle mieux au moment.
  const byKey = new Map<string, Cand>();
  for (const t of flat) {
    const k = trackKey(t.artist, t.name);
    const c = byKey.get(k);
    if (c) { c.hits++; continue; }
    byKey.set(k, { ...t, score: 0, hits: 1 });
  }
  const out: Cand[] = [];
  for (const [k, c] of byKey) {
    const a = norm(firstArtist(c.artist));
    if (ctx.banned.has(a) || ctx.rejected.has(k)) continue;
    if (c.ms && (c.ms < 90_000 || c.ms > 9 * 60_000)) continue; // intros, interludes, mix d'une heure
    if (p.mix === "new" && ctx.knownTracks.has(k)) continue;
    const mineArtist = ctx.mine.has(a); const nearArtist = !mineArtist && near.has(a);
    const bonus = p.mix === "mine" ? (mineArtist ? 1 : nearArtist ? 0.6 : 0)
      : p.mix === "balanced" ? (mineArtist ? 0.35 : nearArtist ? 0.4 : 0)
      : (mineArtist ? -0.8 : 0);
    c.score = Math.random() * 0.7 + Math.min(c.hits - 1, 3) * 0.25 + bonus + (c.preview ? 0.05 : -0.2);
    c.why = mineArtist ? "Ton artiste" : nearArtist ? "Proche de tes goûts" : undefined;
    out.push(c);
  }
  debug("playlists", `« ${p.moment}${chosenStyles.length ? ` / ${chosenStyles.join(" + ")}` : ""} » (${p.mix}) : ${queries.size} recherche(s), ${flat.length} titres → ${out.length} candidats, dont ${out.filter((c) => c.why === "Ton artiste").length} de tes artistes et ${out.filter((c) => c.why === "Proche de tes goûts").length} proches (${Date.now() - t0} ms)`);
  if (!flat.length) warn("playlists", `aucune playlist Deezer pour « ${[...queries].join(" / ")} »`);
  out.sort((a, b) => b.score - a.score);
  if (chosenStyles.length < 2) return out;
  // Plusieurs styles : on les fait alterner pour qu'aucun ne prenne toute la place.
  const groups = chosenStyles.map(() => [] as Cand[]);
  const rest: Cand[] = [];
  for (const c of out) { const gi = group.get(trackKey(c.artist, c.name)); (gi !== undefined ? groups[gi] : rest).push(c); }
  const mixed: Cand[] = [];
  for (let i = 0; groups.some((g) => g.length); i++) { const g = groups[i % groups.length].shift(); if (g) mixed.push(g); }
  return [...mixed, ...rest];
}

const strip = ({ score: _s, hits: _h, ...t }: Cand): GTrack => t;

// Choisit `count` titres (au plus 2 par artiste, 3 en mode « mes artistes ») ; le reste part en réserve.
// Proportion visée de titres « Ton artiste / Proche de tes goûts » : le reste vient des playlists du moment.
const FAMILIAR_SHARE: Record<Mix, number> = { mine: 0.7, balanced: 0.35, new: 0 };

function select(all: Cand[], count: number, mix: Mix, taken: GTrack[]) {
  const cap = mix === "mine" ? 3 : 2;
  // Entrelacement familier / nouveau selon la proportion visée (chaque groupe garde son ordre de score).
  // Les titres des artistes demandés gardent leur place (alternance déjà faite dans `candidates`).
  const fam = all.filter((c) => c.why && !c.chosen); const other = all.filter((c) => !c.why && !c.chosen);
  const share = FAMILIAR_SHARE[mix];
  const cands: Cand[] = []; let nFam = 0; let n = 0;
  for (const c0 of all) {
    if (c0.chosen) { cands.push(c0); continue; }
    const c = (nFam < share * ++n ? fam.shift() ?? other.shift() : other.shift() ?? fam.shift())!;
    if (c.why) nFam++;
    cands.push(c);
  }
  const per = new Map<string, number>();
  for (const t of taken) { const a = norm(firstArtist(t.artist)); per.set(a, (per.get(a) ?? 0) + 1); }
  const picked: GTrack[] = []; const rest: GTrack[] = [];
  for (const c of cands) {
    const a = norm(firstArtist(c.artist));
    if (picked.length < count && (c.chosen || (per.get(a) ?? 0) < cap)) { picked.push(strip(c)); per.set(a, (per.get(a) ?? 0) + 1); }
    else rest.push(strip(c));
  }
  return { picked, pool: rest.slice(0, 150) };
}

export async function generateDraft(prompt: Prompt): Promise<Draft> {
  const { picked, pool } = select(await candidates(prompt), prompt.count, prompt.mix, []);
  const now = new Date().toISOString();
  const draft: Draft = { id: randomUUID(), name: defaultName(prompt), prompt, tracks: picked, pool, createdAt: now, updatedAt: now };
  await updateDrafts((ds) => { ds.unshift(draft); });
  return draft;
}

// Nouvelle sélection : les titres épinglés restent à leur place, les autres sont remplacés par des titres neufs.
export async function regenerate(id: string, prompt?: Prompt): Promise<Draft | null> {
  const d = await getDraft(id);
  if (!d) return null;
  const p = prompt ?? d.prompt;
  const locked = d.tracks.filter((t) => t.locked);
  const avoid = new Set([...d.tracks].map((t) => trackKey(t.artist, t.name)));
  const keep = new Set(locked.map((t) => trackKey(t.artist, t.name)));
  let cands = (await candidates(p)).filter((c) => !keep.has(trackKey(c.artist, c.name)));
  // Les titres déjà proposés passent en dernier (on préfère du neuf, sans s'interdire d'en reprendre).
  cands = [...cands.filter((c) => !avoid.has(trackKey(c.artist, c.name))), ...cands.filter((c) => avoid.has(trackKey(c.artist, c.name)))];
  const { picked, pool } = select(cands, Math.max(0, p.count - locked.length), p.mix, locked);
  // Remise en place : chaque titre épinglé garde sa position (si elle existe encore).
  const tracks: GTrack[] = []; let i = 0;
  const lockedAt = new Map(d.tracks.map((t, k) => [k, t] as const).filter(([, t]) => t.locked));
  for (let pos = 0; i < picked.length || lockedAt.size; pos++) {
    const l = lockedAt.get(pos);
    if (l) { tracks.push(l); lockedAt.delete(pos); }
    else if (i < picked.length) tracks.push(picked[i++]);
    else { tracks.push(...lockedAt.values()); lockedAt.clear(); }
  }
  return updateDrafts((ds) => {
    const cur = ds.find((x) => x.id === id);
    if (!cur) return null;
    Object.assign(cur, { prompt: p, tracks, pool, updatedAt: new Date().toISOString(),
      name: cur.name === defaultName(cur.prompt) ? defaultName(p) : cur.name });
    return cur;
  });
}

// Plus de réserve : on va rechercher des titres (en évitant ceux déjà dans la playlist).
export async function refillPool(id: string): Promise<Draft | null> {
  const d = await getDraft(id);
  if (!d) return null;
  const have = new Set([...d.tracks, ...d.pool].map((t) => trackKey(t.artist, t.name)));
  const fresh = (await candidates(d.prompt)).filter((c) => !have.has(trackKey(c.artist, c.name))).map(strip);
  return updateDrafts((ds) => {
    const cur = ds.find((x) => x.id === id);
    if (!cur) return null;
    cur.pool = [...cur.pool, ...fresh].slice(0, 200);
    cur.updatedAt = new Date().toISOString();
    return cur;
  });
}

// Enregistre les retouches faites dans la page (ordre, retraits, ajouts, nom).
export async function saveEdits(id: string, edit: { name?: unknown; tracks?: unknown; pool?: unknown }): Promise<Draft | null> {
  return updateDrafts((ds) => {
    const cur = ds.find((x) => x.id === id);
    if (!cur) return null;
    const name = str(edit.name, 100).trim();
    if (name) cur.name = name;
    if (Array.isArray(edit.tracks)) cur.tracks = cleanList(edit.tracks, 200);
    if (Array.isArray(edit.pool)) cur.pool = cleanList(edit.pool, 200);
    cur.updatedAt = new Date().toISOString();
    return cur;
  });
}

export async function deleteDraft(id: string) {
  return updateDrafts((ds) => { const i = ds.findIndex((x) => x.id === id); if (i >= 0) ds.splice(i, 1); return i >= 0; });
}
