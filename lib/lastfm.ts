// Petites fonctions pour l'API Last.fm (titres et artistes similaires, tags).
// Les réponses sont gardées en mémoire 1 h pour aller plus vite et ménager l'API.

const API = "https://ws.audioscrobbler.com/2.0/";
const cache = new Map<string, { at: number; data: unknown }>();
const TTL = 60 * 60 * 1000;

async function call<T>(method: string, params: Record<string, string | number>): Promise<T | null> {
  const key = process.env.LASTFM_API_KEY;
  if (!key) throw new Error("Variable manquante dans .env.local : LASTFM_API_KEY");
  const qs = new URLSearchParams({ method, api_key: key, format: "json", autocorrect: "1" });
  for (const [k, v] of Object.entries(params)) qs.set(k, String(v));
  const id = qs.toString();
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < TTL) return hit.data as T;
  try {
    const res = await fetch(`${API}?${qs}`, { cache: "no-store", headers: { "User-Agent": "SpotifyReco/0.1" } });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.error) return null; // ex. titre inconnu de Last.fm
    cache.set(id, { at: Date.now(), data });
    return data as T;
  } catch {
    return null;
  }
}

export type LfTrack = { name: string; artist: string; match?: number };

const asArray = <T,>(v: T | T[] | undefined): T[] => (Array.isArray(v) ? v : v ? [v] : []);

export async function similarTracks(artist: string, track: string, limit = 30): Promise<LfTrack[]> {
  const d = await call<{ similartracks?: { track?: { name: string; artist: { name: string }; match?: number | string }[] } }>(
    "track.getsimilar", { artist, track, limit });
  return asArray(d?.similartracks?.track).map((t) => ({ name: t.name, artist: t.artist.name, match: Number(t.match ?? 0) }));
}

export async function similarArtists(artist: string, limit = 15): Promise<{ name: string; match: number }[]> {
  const d = await call<{ similarartists?: { artist?: { name: string; match?: number | string }[] } }>(
    "artist.getsimilar", { artist, limit });
  return asArray(d?.similarartists?.artist).map((a) => ({ name: a.name, match: Number(a.match ?? 0) }));
}

export async function artistTopTracks(artist: string, limit = 5): Promise<LfTrack[]> {
  const d = await call<{ toptracks?: { track?: { name: string; artist: { name: string } }[] } }>(
    "artist.gettoptracks", { artist, limit });
  return asArray(d?.toptracks?.track).map((t) => ({ name: t.name, artist: t.artist.name }));
}

export async function artistTags(artist: string): Promise<string[]> {
  const d = await call<{ toptags?: { tag?: { name: string; count?: number }[] } }>("artist.gettoptags", { artist });
  return asArray(d?.toptags?.tag).slice(0, 8).map((t) => t.name.toLowerCase());
}

export async function tagTopTracks(tag: string, limit = 50, page = 1): Promise<LfTrack[]> {
  const d = await call<{ tracks?: { track?: { name: string; artist: { name: string } }[] } }>("tag.gettoptracks", { tag, limit, page });
  return asArray(d?.tracks?.track).map((t) => ({ name: t.name, artist: t.artist.name }));
}

export async function tagTopArtists(tag: string, limit = 50, page = 1): Promise<string[]> {
  const d = await call<{ topartists?: { artist?: { name: string }[] } }>("tag.gettopartists", { tag, limit, page });
  return asArray(d?.topartists?.artist).map((a) => a.name);
}

export async function tagSimilar(tag: string): Promise<string[]> {
  const d = await call<{ similartags?: { tag?: { name: string }[] } }>("tag.getsimilar", { tag });
  return asArray(d?.similartags?.tag).map((t) => t.name.toLowerCase());
}

// Le tag existe-t-il vraiment sur Last.fm ? (nombre d'auditeurs l'ayant utilisé)
export async function tagInfo(tag: string): Promise<{ name: string; reach: number } | null> {
  const d = await call<{ tag?: { name: string; reach?: number | string; total?: number | string } }>("tag.getinfo", { tag });
  if (!d?.tag) return null;
  return { name: d.tag.name, reach: Number(d.tag.reach ?? 0) || Number(d.tag.total ?? 0) };
}
