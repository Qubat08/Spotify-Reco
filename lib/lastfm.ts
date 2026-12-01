// Petites fonctions pour l'API Last.fm (titres et artistes similaires, tags).
// Les réponses sont gardées en mémoire 1 h pour aller plus vite et ménager l'API.
// Si Last.fm est indisponible (clé refusée — ex. « Pro Required », erreur 33 —, quota, panne),
// on bascule automatiquement sur Deezer (lib/deezer.ts) pendant 15 min, puis on retente Last.fm.
import * as deezer from "./deezer";
import { debug, warn } from "./log";

const API = "https://ws.audioscrobbler.com/2.0/";
const cache = new Map<string, { at: number; data: unknown }>();
const TTL = 60 * 60 * 1000;
const DOWN_MS = 15 * 60 * 1000;

// Erreurs « du service » (pas « titre inconnu ») : la source entière est inutilisable.
const FATAL = new Set([4, 9, 10, 11, 16, 26, 29, 33]);
const DOWN = Symbol("lastfm-down");

const G = globalThis as unknown as { __lastfm?: { downUntil: number; reason: string; calls: number; errors: number; fallbacks: number } };
const state = G.__lastfm ?? (G.__lastfm = { downUntil: 0, reason: "", calls: 0, errors: 0, fallbacks: 0 });

function markDown(reason: string) {
  const wasUp = state.downUntil < Date.now();
  state.downUntil = Date.now() + DOWN_MS;
  state.reason = reason;
  if (wasUp) warn("lastfm", `Last.fm indisponible (${reason}) : bascule sur Deezer pendant 15 min.`);
}

// Source actuellement utilisée pour les découvertes (pour les logs, /api/spotify-stats et l'interface).
export function recoSource() {
  const down = state.downUntil > Date.now();
  return { source: down ? "deezer" : "lastfm", lastfmError: down ? state.reason : null,
    lastfm: { calls: state.calls, errors: state.errors, fallbacks: state.fallbacks }, deezer: deezer.deezerStats() };
}

async function call<T>(method: string, params: Record<string, string | number>): Promise<T | null | typeof DOWN> {
  if (state.downUntil > Date.now()) return DOWN;
  const key = process.env.LASTFM_API_KEY;
  if (!key) { markDown("LASTFM_API_KEY absente de .env.local"); return DOWN; }
  const qs = new URLSearchParams({ method, api_key: key, format: "json", autocorrect: "1" });
  for (const [k, v] of Object.entries(params)) qs.set(k, String(v));
  const id = qs.toString();
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < TTL) return hit.data as T;
  const label = `${method} ${JSON.stringify(params)}`;
  try {
    state.calls++;
    const res = await fetch(`${API}?${qs}`, { cache: "no-store", headers: { "User-Agent": "SpotifyReco/0.1" } });
    const data = await res.json().catch(() => null);
    if (data?.error) {
      state.errors++;
      if (FATAL.has(Number(data.error))) { markDown(`erreur ${data.error} : ${data.message}`); return DOWN; }
      debug("lastfm", `${label} → erreur ${data.error} : ${data.message}`); // ex. titre inconnu de Last.fm
      return null;
    }
    if (!res.ok || !data) {
      state.errors++;
      if (res.status >= 500 || res.status === 403 || res.status === 429) { markDown(`HTTP ${res.status}`); return DOWN; }
      debug("lastfm", `${label} → HTTP ${res.status}`);
      return null;
    }
    cache.set(id, { at: Date.now(), data });
    return data as T;
  } catch (e) {
    state.errors++;
    markDown(`réseau : ${e instanceof Error ? e.message : e}`);
    return DOWN;
  }
}

function fallback<T>(what: string, p: Promise<T>): Promise<T> {
  state.fallbacks++;
  return p.then((r) => { debug("deezer", `${what} → ${Array.isArray(r) ? `${r.length} résultat(s)` : r ? "ok" : "rien"}`); return r; });
}

export type LfTrack = { name: string; artist: string; match?: number };

const asArray = <T,>(v: T | T[] | undefined): T[] => (Array.isArray(v) ? v : v ? [v] : []);

export async function similarTracks(artist: string, track: string, limit = 30): Promise<LfTrack[]> {
  const d = await call<{ similartracks?: { track?: { name: string; artist: { name: string }; match?: number | string }[] } }>(
    "track.getsimilar", { artist, track, limit });
  if (d === DOWN) return fallback(`similarTracks(${artist} — ${track})`, deezer.similarTracks(artist, track, limit));
  return asArray(d?.similartracks?.track).map((t) => ({ name: t.name, artist: t.artist.name, match: Number(t.match ?? 0) }));
}

export async function similarArtists(artist: string, limit = 15): Promise<{ name: string; match: number }[]> {
  const d = await call<{ similarartists?: { artist?: { name: string; match?: number | string }[] } }>(
    "artist.getsimilar", { artist, limit });
  if (d === DOWN) return fallback(`similarArtists(${artist})`, deezer.similarArtists(artist, limit));
  return asArray(d?.similarartists?.artist).map((a) => ({ name: a.name, match: Number(a.match ?? 0) }));
}

export async function artistTopTracks(artist: string, limit = 5): Promise<LfTrack[]> {
  const d = await call<{ toptracks?: { track?: { name: string; artist: { name: string } }[] } }>(
    "artist.gettoptracks", { artist, limit });
  if (d === DOWN) return fallback(`artistTopTracks(${artist})`, deezer.artistTopTracks(artist, limit));
  return asArray(d?.toptracks?.track).map((t) => ({ name: t.name, artist: t.artist.name }));
}

export async function artistTags(artist: string): Promise<string[]> {
  const d = await call<{ toptags?: { tag?: { name: string; count?: number }[] } }>("artist.gettoptags", { artist });
  if (d === DOWN) return fallback(`artistTags(${artist})`, deezer.artistTags(artist));
  return asArray(d?.toptags?.tag).slice(0, 8).map((t) => t.name.toLowerCase());
}

export async function tagTopTracks(tag: string, limit = 50, page = 1): Promise<LfTrack[]> {
  const d = await call<{ tracks?: { track?: { name: string; artist: { name: string } }[] } }>("tag.gettoptracks", { tag, limit, page });
  if (d === DOWN) return fallback(`tagTopTracks(${tag}, p${page})`, deezer.tagTopTracks(tag, limit, page));
  return asArray(d?.tracks?.track).map((t) => ({ name: t.name, artist: t.artist.name }));
}

export async function tagTopArtists(tag: string, limit = 50, page = 1): Promise<string[]> {
  const d = await call<{ topartists?: { artist?: { name: string }[] } }>("tag.gettopartists", { tag, limit, page });
  if (d === DOWN) return fallback(`tagTopArtists(${tag}, p${page})`, deezer.tagTopArtists(tag, limit, page));
  return asArray(d?.topartists?.artist).map((a) => a.name);
}

export async function tagSimilar(tag: string): Promise<string[]> {
  const d = await call<{ similartags?: { tag?: { name: string }[] } }>("tag.getsimilar", { tag });
  if (d === DOWN) return deezer.tagSimilar(tag);
  return asArray(d?.similartags?.tag).map((t) => t.name.toLowerCase());
}

// Le tag existe-t-il vraiment sur Last.fm ? (nombre d'auditeurs l'ayant utilisé)
export async function tagInfo(tag: string): Promise<{ name: string; reach: number } | null> {
  const d = await call<{ tag?: { name: string; reach?: number | string; total?: number | string } }>("tag.getinfo", { tag });
  if (d === DOWN) return fallback(`tagInfo(${tag})`, deezer.tagInfo(tag));
  if (!d?.tag) return null;
  return { name: d.tag.name, reach: Number(d.tag.reach ?? 0) || Number(d.tag.total ?? 0) };
}
