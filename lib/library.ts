// Tout ce que tu as déjà dans Spotify et qu'on ne doit jamais te proposer :
// tous tes titres likés et le contenu de la playlist « Spotify Reco – Coups de cœur ».
// Gardée en mémoire 2 h (la relire coûte 1 appel Spotify par tranche de 50 titres likés) ;
// entre-temps, les titres likés récemment sont vérifiés à part (voir notInLibrary).
import { spotifyGet, spotifyFetch, RateLimitError } from "./spotify";
import { trackKey } from "./feedback";

type T = { id: string | null; name: string; artists?: { name: string }[] } | null;
type Page<I> = { items: I[]; next: string | null };
export type Library = { ids: Set<string>; keys: Set<string> };

const TTL = 2 * 60 * 60 * 1000;
const g = globalThis as unknown as { __library?: { at: number; playlistId?: string; lib: Library } };

function add(lib: Library, t: T) {
  if (!t?.name) return;
  if (t.id) lib.ids.add(t.id);
  lib.keys.add(trackKey((t.artists ?? []).map((a) => a.name).join(", "), t.name)); // les épisodes de podcast n'ont pas d'artistes
}

async function savedTracks(token: string, lib: Library) {
  // 50 titres par page, jusqu'à 5 000 titres likés.
  for (let offset = 0; offset < 5000; offset += 50) {
    const p = await spotifyGet<Page<{ track: T }>>(`/me/tracks?limit=50&offset=${offset}`, token);
    for (const i of p.items) add(lib, i.track);
    if (!p.next) break;
  }
}

export async function playlistTracks(token: string, playlistId: string, lib: Library) {
  // L'API Spotify a renommé /tracks en /items (et « track » en « item ») : on accepte les deux.
  for (const route of ["items", "tracks"]) {
    try {
      for (let offset = 0; offset < 5000; offset += 100) {
        const p = await spotifyGet<Page<{ item?: T; track?: T }>>(`/playlists/${playlistId}/${route}?limit=100&offset=${offset}`, token);
        for (const i of p.items) add(lib, i.item ?? i.track ?? null);
        if (!p.next) break;
      }
      return;
    } catch {
      // route indisponible ou playlist supprimée : on essaie l'autre, sinon on ignore
    }
  }
}

export async function readLibrary(token: string, playlistId?: string): Promise<Library> {
  const c = g.__library;
  if (c && Date.now() - c.at < TTL && c.playlistId === playlistId) return c.lib;
  const lib: Library = { ids: new Set(), keys: new Set() };
  await Promise.all([
    savedTracks(token, lib).catch((e) => console.error("Titres likés :", e)),
    playlistId ? playlistTracks(token, playlistId, lib) : Promise.resolve(),
  ]);
  g.__library = { at: Date.now(), playlistId, lib };
  return lib;
}

// Après un retrait de la playlist : le titre reste connu (il ne sera pas reproposé), rien à relire.
export function forgetLibrary() { /* volontairement vide : éviter de tout relire (économie d'appels) */ }

// Vérifie en un seul appel (50 titres max) lesquels sont déjà dans tes titres likés Spotify.
export async function notInLibrary(token: string, ids: string[]): Promise<Set<string>> {
  const keep = new Set(ids);
  if (!ids.length) return keep;
  try {
    const chunk = ids.slice(0, 50);
    let res = await spotifyFetch("GET", `/me/library/contains?uris=${encodeURIComponent(chunk.map((id) => `spotify:track:${id}`).join(","))}`, token);
    if (res.status === 404 || res.status === 405 || res.status === 400) res = await spotifyFetch("GET", `/me/tracks/contains?ids=${chunk.join(",")}`, token);
    if (!res.ok) return keep;
    const flags = (await res.json()) as boolean[];
    chunk.forEach((id, i) => { if (flags[i]) keep.delete(id); });
  } catch (e) {
    if (e instanceof RateLimitError) throw e;
  }
  return keep;
}

// Après un like ou un ajout à la playlist, on complète le cache sans tout relire.
export function rememberInLibrary(id: string, artist: string, name: string) {
  const c = g.__library;
  if (!c) return;
  c.lib.ids.add(id);
  c.lib.keys.add(trackKey(artist, name));
}
