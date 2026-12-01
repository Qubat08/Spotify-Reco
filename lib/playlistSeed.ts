// Mode « Enrichis ma playlist » : contenu d'une de tes playlists Spotify, lu une fois puis gardé sur ton PC.
//
// Économie d'appels Spotify (data/playlist-seeds.json, survit aux redémarrages) :
//  - pendant 6 h : aucun appel, on sert la copie ;
//  - ensuite : 1 seul appel léger (snapshot_id) ; la playlist n'est relue que si elle a changé ;
//  - lecture complète : 1 appel par tranche de 100 titres (au plus 2 000 titres).
import { readFileSync, promises as fsp } from "fs";
import path from "path";
import { spotifyGet, RateLimitError } from "./spotify";
import { trackKey } from "./feedback";
import { debug } from "./log";
import { pickImage } from "./taste";

// pos : position réelle dans la playlist (les épisodes et fichiers locaux supprimés sont sautés mais comptés) ;
// album / ms / isrc : servent à la détection des doublons (page Doublons).
export type SeedTrack = { id: string | null; name: string; artist: string; pos?: number; album?: string; ms?: number; isrc?: string; addedAt?: string; image?: string };
export type PlaylistSeed = { id: string; name: string; snapshot: string; at: number; tracks: SeedTrack[]; v?: number };
const VERSION = 2; // copies plus anciennes (sans positions ni durées) : relues une fois

const FILE = path.join(process.cwd(), "data", "playlist-seeds.json");
const FRESH = 6 * 60 * 60 * 1000;
const MAX_TRACKS = 2000;

type Mem = { seeds: Record<string, PlaylistSeed>; loading: Map<string, Promise<PlaylistSeed>> };
const g = globalThis as unknown as { __plSeeds?: Mem };
function mem(): Mem {
  if (g.__plSeeds) return g.__plSeeds;
  let seeds: Record<string, PlaylistSeed> = {};
  try { seeds = JSON.parse(readFileSync(FILE, "utf-8")); } catch { /* première fois */ }
  return (g.__plSeeds = { seeds, loading: new Map() });
}
function save() {
  fsp.mkdir(path.dirname(FILE), { recursive: true })
    .then(() => fsp.writeFile(FILE, JSON.stringify(mem().seeds), "utf-8"))
    .catch((e) => console.error("Cache des playlists :", e));
}

type Item = { id: string | null; name: string; artists?: { name: string }[]; type?: string;
  album?: { name?: string; images?: { url: string; width?: number | null }[] }; duration_ms?: number; external_ids?: { isrc?: string } } | null;
type Page = { items: { item?: Item; track?: Item; added_at?: string }[]; next: string | null };

async function readItems(token: string, id: string): Promise<SeedTrack[]> {
  // L'API Spotify a renommé /tracks en /items (et « track » en « item ») : on accepte les deux.
  let lastErr: unknown = null;
  for (const route of ["items", "tracks"]) {
    try {
      const out: SeedTrack[] = [];
      for (let offset = 0; offset < MAX_TRACKS; offset += 100) {
        const p = await spotifyGet<Page>(`/playlists/${id}/${route}?limit=100&offset=${offset}`, token);
        p.items.forEach((i, n) => {
          const t = i.item ?? i.track ?? null;
          if (!t?.name || !t.artists?.length) return; // fichiers locaux supprimés, épisodes de podcast…
          out.push({ id: t.id, name: t.name, artist: t.artists.map((a) => a.name).join(", "), pos: offset + n,
            album: t.album?.name || undefined, ms: t.duration_ms || undefined, isrc: t.external_ids?.isrc || undefined,
            addedAt: i.added_at || undefined, image: pickImage(t.album?.images) ?? undefined });
        });
        if (!p.next) break;
      }
      return out;
    } catch (e) {
      if (e instanceof RateLimitError) throw e;
      lastErr = e;
    }
  }
  throw lastErr ?? new Error("Playlist illisible");
}

async function load(token: string, id: string, check: boolean): Promise<PlaylistSeed> {
  const m = mem();
  const old = m.seeds[id];
  if (old && !check && Date.now() - old.at < FRESH && (old.v ?? 1) >= VERSION) return old;
  const info = await spotifyGet<{ name: string; snapshot_id: string }>(`/playlists/${id}?fields=name,snapshot_id`, token);
  if (old && old.snapshot === info.snapshot_id && (old.v ?? 1) >= VERSION) {
    old.at = Date.now(); old.name = info.name; save();
    debug("playlist", `« ${info.name} » inchangée : copie réutilisée (${old.tracks.length} titres, 1 appel)`);
    return old;
  }
  const t0 = Date.now();
  const tracks = await readItems(token, id);
  const seed: PlaylistSeed = { id, name: info.name, snapshot: info.snapshot_id, at: Date.now(), tracks, v: VERSION };
  m.seeds[id] = seed;
  save();
  debug("playlist", `« ${info.name} » lue : ${tracks.length} titres en ${1 + Math.max(1, Math.ceil(tracks.length / 100))} appel(s) (${Date.now() - t0} ms)`);
  return seed;
}

// check : vérifie tout de suite auprès de Spotify (1 appel) que la copie est à jour, même si elle a moins de 6 h.
export function readPlaylistSeed(token: string, id: string, check = false): Promise<PlaylistSeed> {
  const m = mem();
  let p = m.loading.get(id);
  if (!p) { p = load(token, id, check).finally(() => m.loading.delete(id)); m.loading.set(id, p); }
  return p;
}

// Après un retrait de doublons : la copie est remplacée par le nouveau contenu, sans relire la playlist.
export function replaceSeed(id: string, tracks: SeedTrack[], snapshot: string) {
  const s = mem().seeds[id];
  if (!s) return;
  s.tracks = tracks; s.snapshot = snapshot; s.at = snapshot ? Date.now() : 0; // sans snapshot : relue au prochain accès
  save();
}

// Après un ajout depuis Découvrir : le titre est compté dans la playlist sans la relire.
export function rememberInSeed(id: string, track: SeedTrack) {
  const s = mem().seeds[id];
  if (!s || s.tracks.some((t) => trackKey(t.artist, t.name) === trackKey(track.artist, track.name))) return;
  // Ajouté en fin de playlist ; position approximative (la page Doublons revérifie la playlist avant tout retrait).
  s.tracks.push({ ...track, pos: Math.max(-1, ...s.tracks.map((t) => t.pos ?? -1)) + 1 });
  save();
}

// Nom connu sans appel (pour les messages et les logs).
export const seedName = (id: string) => mem().seeds[id]?.name ?? null;
