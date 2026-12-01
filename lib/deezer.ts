// Source de secours quand Last.fm est indisponible (ex. clé refusée : « Pro Required »).
// API publique Deezer : gratuite, sans clé. Mêmes fonctions et mêmes formats que lib/lastfm.ts.
// Limite Deezer : ~50 requêtes / 5 s ; on reste à 6 en parallèle et on met tout en cache 1 h.
import { debug, warn } from "./log";

const API = "https://api.deezer.com/";
const TTL = 60 * 60 * 1000;
const cache = new Map<string, { at: number; data: unknown }>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let inFlight = 0;
const waiters: (() => void)[] = [];
const stats = { calls: 0, cacheHits: 0, errors: 0 };
export const deezerStats = () => ({ ...stats, cached: cache.size });

async function call<T>(path: string): Promise<T | null> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < TTL) { stats.cacheHits++; return hit.data as T; }
  while (inFlight >= 6) await new Promise<void>((r) => waiters.push(r));
  inFlight++;
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      stats.calls++;
      const res = await fetch(API + path, { cache: "no-store", headers: { "Accept-Language": "en" } });
      if (!res.ok) { stats.errors++; warn("deezer", `${path} → HTTP ${res.status}`); return null; }
      const data = await res.json();
      if (data?.error) {
        if (data.error.code === 4) { await sleep(1000 * (attempt + 1)); continue; } // quota : on patiente
        stats.errors++;
        warn("deezer", `${path} → ${data.error.type ?? ""} ${data.error.message ?? ""}`);
        return null;
      }
      cache.set(path, { at: Date.now(), data });
      return data as T;
    }
    warn("deezer", `${path} → quota dépassé`);
    return null;
  } catch (e) {
    stats.errors++;
    warn("deezer", `${path} → erreur réseau :`, e instanceof Error ? e.message : e);
    return null;
  } finally {
    inFlight--;
    waiters.shift()?.();
  }
}

type DzArtist = { id: number; name: string };
type DzTrack = { title: string; title_short?: string; artist: DzArtist; album?: { id: number } };
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const title = (t: DzTrack) => t.title_short || t.title;
const asTrack = (t: DzTrack) => ({ name: title(t), artist: t.artist.name });
const q = encodeURIComponent;

async function artistId(name: string): Promise<number | null> {
  const d = await call<{ data?: DzArtist[] }>(`search/artist?q=${q(name)}&limit=5`);
  const list = d?.data ?? [];
  const want = norm(name);
  return (list.find((a) => norm(a.name) === want) ?? list[0])?.id ?? null;
}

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
  const top = await call<{ data?: DzTrack[] }>(`artist/${id}/top?limit=3`);
  const albums = [...new Set((top?.data ?? []).map((t) => t.album?.id).filter(Boolean))].slice(0, 2);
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
