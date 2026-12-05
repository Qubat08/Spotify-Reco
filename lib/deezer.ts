// Source des découvertes : API publique Deezer (gratuite, sans clé).
// Artistes similaires, titres phares, radio d'un artiste, genres, playlists par style.
// (Last.fm a été abandonné le 01/12/2026 : sa clé gratuite est refusée, « Pro Required ».)
// Limite Deezer : 50 requêtes / 5 s par adresse IP. On s'impose 40 / 5 s (budget glissant : au-delà on patiente),
// 6 requêtes en parallèle au plus, et en cas de « quota dépassé » une pause commune de 5 s avant de réessayer.
// Cache mémoire : 24 h pour ce qui ne bouge pas (id d'artiste, genres d'album), 1 h pour le reste.
import { debug, warn } from "./log";

const API = "https://api.deezer.com/";
const TTL = 60 * 60 * 1000;
const LONG_TTL = 24 * 60 * 60 * 1000;
const MAX_CACHE = 5000;
const BUDGET = { windowMs: 5000, max: 40 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type St = { cache: Map<string, { at: number; ttl: number; data: unknown }>; inFlight: number; waiters: (() => void)[]; times: number[]; pauseUntil: number;
  stats: { calls: number; cacheHits: number; errors: number; quotaHits: number; budgetWaits: number } };
const G = globalThis as unknown as { __deezer?: St };
const st: St = G.__deezer ?? (G.__deezer = { cache: new Map(), inFlight: 0, waiters: [], times: [], pauseUntil: 0,
  stats: { calls: 0, cacheHits: 0, errors: 0, quotaHits: 0, budgetWaits: 0 } });

export const deezerStats = () => {
  const now = Date.now();
  return { ...st.stats, last5s: st.times.filter((t) => now - t < BUDGET.windowMs).length, cached: st.cache.size,
    pause: st.pauseUntil > now ? `${Math.ceil((st.pauseUntil - now) / 1000)} s` : null };
};
export const recoSource = () => ({ source: "deezer" as const, deezer: deezerStats() });

// Attend une place dans le budget (et la fin d'une éventuelle pause « quota »).
async function takeBudget() {
  for (;;) {
    const now = Date.now();
    st.times = st.times.filter((t) => now - t < BUDGET.windowMs);
    const wait = Math.max(st.pauseUntil - now, st.times.length < BUDGET.max ? 0 : st.times[0] + BUDGET.windowMs - now);
    if (wait <= 0) { st.times.push(now); return; }
    st.stats.budgetWaits++;
    await sleep(wait + 20);
  }
}

async function call<T>(path: string, fresh = false): Promise<T | null> {
  const hit = st.cache.get(path);
  if (!fresh && hit && Date.now() - hit.at < hit.ttl) { st.stats.cacheHits++; return hit.data as T; }
  while (st.inFlight >= 6) await new Promise<void>((r) => st.waiters.push(r));
  st.inFlight++;
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      await takeBudget();
      st.stats.calls++;
      const res = await fetch(API + path, { cache: "no-store", headers: { "Accept-Language": "en" } });
      if (!res.ok) { st.stats.errors++; warn("deezer", `${path} → HTTP ${res.status}`); return null; }
      const data = await res.json();
      if (data?.error) {
        if (data.error.code === 4) { // quota dépassé : pause commune à toutes les requêtes, puis nouvel essai
          st.stats.quotaHits++;
          if (st.pauseUntil < Date.now()) warn("deezer", `quota dépassé (${st.times.length} appels sur 5 s) : pause de 5 s`);
          st.pauseUntil = Math.max(st.pauseUntil, Date.now() + 5000);
          continue;
        }
        st.stats.errors++;
        warn("deezer", `${path} → ${data.error.type ?? ""} ${data.error.message ?? ""}`);
        return null;
      }
      const ttl = /^search\/artist|^album\//.test(path) ? LONG_TTL : TTL;
      if (st.cache.size >= MAX_CACHE) st.cache.delete(st.cache.keys().next().value!);
      st.cache.set(path, { at: Date.now(), ttl, data });
      return data as T;
    }
    st.stats.errors++;
    warn("deezer", `${path} → abandon après plusieurs « quota dépassé »`);
    return null;
  } catch (e) {
    st.stats.errors++;
    warn("deezer", `${path} → erreur réseau :`, e instanceof Error ? e.message : e);
    return null;
  } finally {
    st.inFlight--;
    st.waiters.shift()?.();
  }
}

type DzArtist = { id: number; name: string };
type DzTrack = { id: number; title: string; title_short?: string; artist: DzArtist; preview?: string; link?: string;
  album?: { id: number; title?: string; cover_medium?: string } };
// Infos Deezer gardées avec chaque candidat : de quoi afficher la carte et jouer l'extrait de 30 s sans Spotify.
export type DzInfo = { id: number; preview: string | null; image: string | null; album: string; link: string };
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const title = (t: DzTrack) => t.title_short || t.title;
const info = (t: DzTrack): DzInfo => ({ id: t.id, preview: t.preview || null, image: t.album?.cover_medium ?? null,
  album: t.album?.title ?? "", link: t.link ?? `https://www.deezer.com/track/${t.id}` });
const asTrack = (t: DzTrack) => ({ name: title(t), artist: t.artist.name, dz: t.id ? info(t) : undefined });

// Lien d'extrait à jour : ceux de Deezer expirent au bout d'environ 15 min (jamais servi depuis le cache).
export async function freshTrack(id: number): Promise<DzInfo | null> {
  const t = await call<DzTrack>(`track/${id}`, true);
  return t?.id ? info(t) : null;
}
const q = encodeURIComponent;

async function artistId(name: string): Promise<number | null> {
  const d = await call<{ data?: DzArtist[] }>(`search/artist?q=${q(name)}&limit=5`);
  const list = d?.data ?? [];
  const want = norm(name);
  return (list.find((a) => norm(a.name) === want) ?? list[0])?.id ?? null;
}

// Artiste tapé à la main (mode « par artiste ») : meilleure correspondance + autres propositions.
export async function findArtist(name: string): Promise<{ found: { name: string; image: string | null } | null; others: string[] }> {
  const d = await call<{ data?: (DzArtist & { picture_medium?: string; nb_fan?: number })[] }>(`search/artist?q=${q(name)}&limit=6`);
  const list = d?.data ?? [];
  const want = norm(name);
  const best = list.find((a) => norm(a.name) === want) ?? null;
  return { found: best ? { name: best.name, image: best.picture_medium ?? null } : null, others: list.filter((a) => a !== best).map((a) => a.name).slice(0, 5) };
}

// Catalogue d'un artiste (mode « par artiste ») : ses titres populaires + ceux de quelques albums au hasard.
// Uniquement les titres dont il est l'artiste principal. pop = 1 pour le plus populaire, 0 hors classement.
export async function artistCatalog(name: string, albums = 4): Promise<{ name: string; tracks: { name: string; artist: string; dz?: DzInfo; album: string; pop: number }[] }> {
  const id = await artistId(name);
  if (!id) return { name, tracks: [] };
  type DzAlbum = { id: number; title: string; cover_medium?: string; record_type?: string };
  const [top, albs] = await Promise.all([
    call<{ data?: DzTrack[] }>(`artist/${id}/top?limit=100`),
    call<{ data?: DzAlbum[] }>(`artist/${id}/albums?limit=100`),
  ]);
  const own = (t: DzTrack) => t.artist?.id === id;
  const topList = (top?.data ?? []).filter(own);
  const realName = topList[0]?.artist.name ?? name;
  const tracks = topList.map((t, i) => ({ ...asTrack(t), album: t.album?.title ?? "", pop: 1 - i / Math.max(topList.length, 1) }));
  const picked = pick(albs?.data ?? [], albums);
  const lists = await Promise.all(picked.map((a) => call<{ data?: DzTrack[] }>(`album/${a.id}/tracks?limit=50`).then((d) => ({ a, ts: d?.data ?? [] }))));
  for (const { a, ts } of lists) for (const t of ts) {
    if (!own(t)) continue;
    const full: DzTrack = { ...t, album: { id: a.id, title: a.title, cover_medium: a.cover_medium } };
    tracks.push({ ...asTrack(full), album: a.title, pop: 0 });
  }
  return { name: realName, tracks };
}
const pick = <T,>(a: T[], n: number) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b.slice(0, n); };

export async function similarArtists(artist: string, limit = 15): Promise<{ name: string; match: number }[]> {
  const id = await artistId(artist);
  if (!id) return [];
  const d = await call<{ data?: DzArtist[] }>(`artist/${id}/related?limit=${limit}`);
  const list = d?.data ?? [];
  return list.map((a, i) => ({ name: a.name, match: Math.round((1 - i / Math.max(list.length, 1)) * 100) / 100 }));
}

export async function artistTopTracks(artist: string, limit = 5) {
  const id = await artistId(artist);
  if (!id) return [];
  const d = await call<{ data?: DzTrack[] }>(`artist/${id}/top?limit=${limit}`);
  return (d?.data ?? []).map(asTrack);
}

// « Titres similaires » : la radio Deezer de l'artiste (titres du même univers), sans ses propres titres.
export async function similarTracks(artist: string, _track: string, limit = 30) {
  const id = await artistId(artist);
  if (!id) return [];
  const d = await call<{ data?: DzTrack[] }>(`artist/${id}/radio?limit=${Math.min(limit + 10, 50)}`);
  const list = (d?.data ?? []).filter((t) => t.artist.id !== id).slice(0, limit);
  return list.map((t, i) => ({ ...asTrack(t), match: Math.round((1 - i / Math.max(list.length, 1)) * 100) / 100 }));
}

// Tags d'un artiste : genres Deezer des albums de ses titres phares (ex. « rap/hip hop » → rap, hip hop).
export async function artistTags(artist: string): Promise<string[]> {
  const id = await artistId(artist);
  if (!id) return [];
  // Le titre n°1 suffit (1 album = 1 appel) : on ménage le quota Deezer.
  const top = await call<{ data?: DzTrack[] }>(`artist/${id}/top?limit=5`);
  const albums = [...new Set((top?.data ?? []).map((t) => t.album?.id).filter(Boolean))].slice(0, 1);
  const genres = (await Promise.all(albums.map((a) => call<{ genres?: { data?: { name: string }[] } }>(`album/${a}`))))
    .flatMap((al) => al?.genres?.data ?? []).map((g) => g.name.toLowerCase());
  const out = new Set<string>();
  for (const g of genres) {
    out.add(g);
    for (const part of g.split(/\s*[/&,]\s*/)) if (part) out.add(part.trim());
    if (g.includes("electro") || g === "dance") out.add("electronic");
  }
  return [...out];
}

// Un « tag » = des playlists Deezer qui portent ce nom ; page n = n-ième playlist trouvée.
async function tagPlaylistTracks(tag: string, limit: number, page: number): Promise<DzTrack[]> {
  const d = await call<{ data?: { id: number; nb_tracks?: number }[] }>(`search/playlist?q=${q(tag)}&limit=10`);
  const lists = (d?.data ?? []).filter((p) => (p.nb_tracks ?? 0) >= 10);
  const pl = lists[(page - 1) % Math.max(lists.length, 1)];
  if (!pl) return [];
  const t = await call<{ data?: DzTrack[] }>(`playlist/${pl.id}/tracks?limit=${Math.min(limit, 100)}`);
  return t?.data ?? [];
}

export async function tagTopTracks(tag: string, limit = 50, page = 1) {
  return (await tagPlaylistTracks(tag, limit, page)).map(asTrack);
}

export async function tagTopArtists(tag: string, limit = 50, page = 1): Promise<string[]> {
  const tracks = await tagPlaylistTracks(tag, 100, page);
  return [...new Set(tracks.map((t) => t.artist.name))].slice(0, limit);
}

export async function tagSimilar(_tag: string): Promise<string[]> {
  return []; // Deezer n'a pas d'équivalent : pas de style voisin
}

export async function tagInfo(tag: string): Promise<{ name: string; reach: number } | null> {
  const d = await call<{ data?: unknown[]; total?: number }>(`search/playlist?q=${q(tag)}&limit=1`);
  if (!d?.data?.length) return null;
  debug("deezer", `style « ${tag} » : ${d.total ?? 0} playlists`);
  return { name: tag, reach: d.total ?? d.data.length };
}

/* ---------- Titres complets (page « Playlists ») ----------
 * Pour fabriquer une playlist on garde tout ce que Deezer donne sur un titre : pochette, extrait de 30 s,
 * durée et ISRC (code unique de l'enregistrement : il permet de retrouver le titre exact sur Spotify). */
export type DzFull = { dz: number; name: string; artist: string; album: string; image: string | null; preview: string | null; ms: number; isrc?: string };
type DzRich = DzTrack & { id: number; duration?: number; preview?: string; isrc?: string; readable?: boolean;
  album?: { id: number; title?: string; cover_medium?: string; cover_small?: string } };
const full = (t: DzRich): DzFull => ({
  dz: t.id, name: title(t), artist: t.artist.name, album: t.album?.title ?? "",
  image: t.album?.cover_medium ?? t.album?.cover_small ?? null, preview: t.preview || null,
  ms: (t.duration ?? 0) * 1000, ...(t.isrc ? { isrc: t.isrc } : {}),
});
const playable = (t: DzRich) => t?.id && t.artist?.name && t.readable !== false;

export type DzPlaylist = { id: number; title: string; tracks: number; fans?: number };
// Playlists Deezer dont le nom correspond (ex. « running », « dinner jazz »), assez fournies pour être utiles.
export async function searchPlaylists(query: string, min = 15): Promise<DzPlaylist[]> {
  const d = await call<{ data?: { id: number; title: string; nb_tracks?: number }[] }>(`search/playlist?q=${q(query)}&limit=25`);
  return (d?.data ?? []).filter((p) => (p.nb_tracks ?? 0) >= min).map((p) => ({ id: p.id, title: p.title, tracks: p.nb_tracks ?? 0 }));
}

export async function playlistTracksFull(id: number, limit = 100): Promise<DzFull[]> {
  const d = await call<{ data?: DzRich[] }>(`playlist/${id}/tracks?limit=${Math.min(limit, 100)}`);
  return (d?.data ?? []).filter(playable).map(full);
}

export async function searchTracksFull(query: string, limit = 12): Promise<DzFull[]> {
  const d = await call<{ data?: DzRich[] }>(`search/track?q=${q(query)}&limit=${limit}`);
  return (d?.data ?? []).filter(playable).map(full);
}

// Titres d'un artiste choisi (page « Playlists », mode Artiste) : ses titres populaires puis ceux de quelques
// albums au hasard, uniquement ceux dont il est l'artiste principal. pop = 1 pour le plus populaire, 0 hors classement.
export async function artistTracksFull(name: string, albums = 4): Promise<{ name: string; tracks: (DzFull & { pop: number })[] }> {
  const id = await artistId(name);
  if (!id) return { name, tracks: [] };
  type DzAlbum = { id: number; title: string; cover_medium?: string };
  const [top, albs] = await Promise.all([
    call<{ data?: DzRich[] }>(`artist/${id}/top?limit=100`),
    call<{ data?: DzAlbum[] }>(`artist/${id}/albums?limit=100`),
  ]);
  const own = (t: DzRich) => playable(t) && t.artist.id === id;
  const topList = (top?.data ?? []).filter(own);
  const tracks = topList.map((t, i) => ({ ...full(t), pop: 1 - i / Math.max(topList.length, 1) }));
  const lists = await Promise.all(pick(albs?.data ?? [], albums).map((a) => call<{ data?: DzRich[] }>(`album/${a.id}/tracks?limit=50`).then((d) => ({ a, ts: d?.data ?? [] }))));
  for (const { a, ts } of lists) for (const t of ts) {
    if (own(t)) tracks.push({ ...full({ ...t, album: { id: a.id, title: a.title, cover_medium: a.cover_medium } }), pop: 0 });
  }
  return { name: topList[0]?.artist.name ?? name, tracks };
}

// Les liens d'extraits Deezer expirent au bout de quelques jours : on en redemande un frais.
export async function trackFull(id: number): Promise<DzFull | null> {
  const d = await call<DzRich>(`track/${id}`);
  return d && playable(d) ? full(d) : null;
}

// Enregistrement exact d'après son ISRC (page Doublons : chaque version a son propre extrait).
// Jamais servi depuis le cache : le lien d'extrait doit être neuf.
export async function trackByIsrc(isrc: string): Promise<DzFull | null> {
  if (!/^[A-Za-z0-9]{12}$/.test(isrc)) return null;
  const d = await call<DzRich>(`track/isrc:${isrc.toUpperCase()}`, true);
  return d && playable(d) && d.preview ? full(d) : null;
}
