// Tout ce que tu as déjà dans Spotify et qu'on ne doit jamais te proposer :
// tous tes titres likés et le contenu de la playlist « Spotify Reco – Coups de cœur ».
//
// Économie d'appels Spotify :
//  - tout est gardé sur ton PC (data/library-cache.json) et survit aux redémarrages ;
//  - mise à jour partielle : on relit tes likes du plus récent au plus ancien et on s'arrête
//    au premier titre déjà connu → en général 1 seul appel, au plus toutes les 10 min ;
//  - relecture complète au plus une fois par jour (pour voir les titres que tu as « unlikés »).
import { readFileSync, promises as fs } from "fs";
import path from "path";
import { spotifyGet } from "./spotify";
import { trackKey } from "./feedback";
import { fmt, pickImage, type TasteTrack, type Track } from "./taste";

type T = { id: string | null; name: string; artists?: { name: string }[] } | null;
type Page<I> = { items: I[]; next: string | null };
export type Library = { ids: Set<string>; keys: Set<string> };
// Fiche d'un titre liké, gardée pour la page Doublons (durée et ISRC pour reconnaître un même enregistrement).
export type LikedTrack = { id: string; name: string; artist: string; album?: string; ms?: number; isrc?: string; addedAt?: string; image?: string };
type LikedItem = { added_at?: string; track: (Track & { duration_ms?: number; external_ids?: { isrc?: string } }) | null };

const FILE = path.join(process.cwd(), "data", "library-cache.json");
const SYNC_EVERY = 10 * 60 * 1000;          // mise à jour partielle
const FULL_EVERY = 24 * 60 * 60 * 1000;     // relecture complète
const PLAYLIST_EVERY = 24 * 60 * 60 * 1000; // contenu de la playlist Spotify Reco (complété à chaque ajout)
// Après un échec (Spotify répond 503, coupure…), on sert le cache sans réessayer pendant ce délai.
// Sinon chaque carte relançait la lecture complète des likes : appels Spotify gaspillés et ~1,5 s d'attente.
const RETRY_AFTER_FAIL = 5 * 60 * 1000;

type Store = {
  likedIds: string[];           // du plus récent au plus ancien
  likedKeys: string[];
  recent: TasteTrack[];         // 20 derniers likes (affichés sur l'accueil)
  liked?: LikedTrack[];         // fiches de tous les likes, du plus récent au plus ancien (absent = ancien cache)
  syncedAt: number; fullAt: number;
  playlist?: { id: string; ids: string[]; keys: string[]; at: number };
};
type Mem = { store: Store; lib: Library; saving?: NodeJS.Timeout; syncing?: Promise<void>; likedFailedAt?: number; plFailedAt?: number };
const g = globalThis as unknown as { __lib2?: Mem };

function mem(): Mem {
  if (g.__lib2) return g.__lib2;
  let store: Store = { likedIds: [], likedKeys: [], recent: [], syncedAt: 0, fullAt: 0 };
  try { store = { ...store, ...JSON.parse(readFileSync(FILE, "utf-8")) }; } catch { /* première fois */ }
  return (g.__lib2 = { store, lib: buildLib(store) });
}

function buildLib(s: Store): Library {
  return {
    ids: new Set([...s.likedIds, ...(s.playlist?.ids ?? [])]),
    keys: new Set([...s.likedKeys, ...(s.playlist?.keys ?? [])]),
  };
}

function save() {
  const m = mem();
  if (m.saving) return;
  m.saving = setTimeout(async () => {
    m.saving = undefined;
    try {
      await fs.mkdir(path.dirname(FILE), { recursive: true });
      await fs.writeFile(FILE, JSON.stringify(m.store), "utf-8");
    } catch (e) { console.error("Cache bibliothèque :", e); }
  }, 2000);
}

const keyOf = (t: { name: string; artists?: { name: string }[] }) => trackKey((t.artists ?? []).map((a) => a.name).join(", "), t.name);

// Lit tes likes du plus récent au plus ancien ; s'arrête au premier titre déjà connu (sauf relecture complète).
async function syncLiked(token: string, full: boolean) {
  const m = mem(); const s = m.store;
  const known = new Set(s.likedIds);
  const newIds: string[] = []; const newKeys: string[] = []; const recent: TasteTrack[] = []; const details: LikedTrack[] = [];
  for (let offset = 0; offset < 5000; offset += 50) {
    const p = await spotifyGet<Page<LikedItem>>(`/me/tracks?limit=50&offset=${offset}`, token);
    let reachedKnown = false;
    for (const i of p.items) {
      const t = i.track;
      if (!t?.name) continue;
      if (recent.length < 20) recent.push(fmt(t));
      if (!full && t.id && known.has(t.id)) { reachedKnown = true; break; }
      if (t.id) {
        newIds.push(t.id);
        details.push({ id: t.id, name: t.name, artist: t.artists.map((a) => a.name).join(", "), album: t.album?.name || undefined,
          ms: t.duration_ms || undefined, isrc: t.external_ids?.isrc || undefined, addedAt: i.added_at || undefined,
          image: pickImage(t.album?.images) ?? undefined });
      }
      newKeys.push(keyOf(t));
    }
    if (!p.next || (reachedKnown && recent.length >= 20)) break;
  }
  if (full) { s.likedIds = newIds; s.likedKeys = newKeys; s.liked = details; s.fullAt = Date.now(); }
  else {
    s.likedIds = [...newIds, ...s.likedIds]; s.likedKeys = [...newKeys, ...s.likedKeys];
    if (s.liked) s.liked = [...details, ...s.liked];
  }
  if (recent.length) s.recent = recent;
  s.syncedAt = Date.now();
  m.lib = buildLib(s);
  save();
}

export async function playlistTracks(token: string, playlistId: string, lib: Library) {
  // L'API Spotify a renommé /tracks en /items (et « track » en « item ») : on accepte les deux.
  for (const route of ["items", "tracks"]) {
    try {
      for (let offset = 0; offset < 5000; offset += 100) {
        const p = await spotifyGet<Page<{ item?: T; track?: T }>>(`/playlists/${playlistId}/${route}?limit=100&offset=${offset}`, token);
        for (const i of p.items) {
          const t = i.item ?? i.track ?? null;
          if (!t?.name) continue; // élément vide (fichier local supprimé…)
          if (t.id) lib.ids.add(t.id);
          lib.keys.add(keyOf(t)); // les épisodes de podcast n'ont pas d'artistes : géré par keyOf
        }
        if (!p.next) break;
      }
      return;
    } catch (e) {
      if ((e as Error)?.name === "RateLimitError" || (e as { retryAfter?: number })?.retryAfter) throw e;
      // route indisponible ou playlist supprimée : on essaie l'autre, sinon on ignore
    }
  }
}

async function syncPlaylist(token: string, playlistId: string) {
  const m = mem();
  const tmp: Library = { ids: new Set(), keys: new Set() };
  await playlistTracks(token, playlistId, tmp);
  m.store.playlist = { id: playlistId, ids: [...tmp.ids], keys: [...tmp.keys], at: Date.now() };
  m.lib = buildLib(m.store);
  save();
}

export async function readLibrary(token: string, playlistId?: string): Promise<Library> {
  const m = mem(); const s = m.store;
  const now = Date.now();
  const likedPause = !!s.syncedAt && now - (m.likedFailedAt ?? 0) < RETRY_AFTER_FAIL; // cache dispo et échec récent
  const needFull = !likedPause && now - s.fullAt > FULL_EVERY;
  const needSync = !likedPause && now - s.syncedAt > SYNC_EVERY;
  const needPl = !!playlistId && (s.playlist?.id !== playlistId || now - s.playlist.at > PLAYLIST_EVERY)
    && now - (m.plFailedAt ?? 0) >= RETRY_AFTER_FAIL;
  if ((needFull || needSync || needPl) && !m.syncing) {
    m.syncing = Promise.all([
      needFull || needSync ? syncLiked(token, needFull).catch((e) => { m.likedFailedAt = Date.now(); console.error("Titres likés :", e instanceof Error ? e.message : e, "(nouvel essai dans 5 min, cache utilisé)"); if (!s.syncedAt) throw e; }) : null,
      needPl ? syncPlaylist(token, playlistId!).catch((e) => { m.plFailedAt = Date.now(); console.error("Playlist :", e instanceof Error ? e.message : e); }) : null,
    ]).then(() => {}).finally(() => { m.syncing = undefined; });
  }
  // Première fois : on attend la lecture. Ensuite : on sert le cache tout de suite si la mise à jour traîne.
  if (m.syncing && (!s.syncedAt || needPl)) await m.syncing.catch(() => {});
  else if (m.syncing) await Promise.race([m.syncing.catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
  return m.lib;
}

// Fiches de tous tes likes (page Doublons). La première fois (ancien cache sans fiches) : une relecture
// complète, 1 appel par tranche de 50 likes ; ensuite la mise à jour partielle habituelle suffit.
export async function likedTracks(token: string, check = false): Promise<{ tracks: LikedTrack[]; at: number }> {
  const m = mem();
  if (!m.store.liked) {
    if (!m.syncing) m.syncing = syncLiked(token, true).finally(() => { m.syncing = undefined; });
    await m.syncing;
    if (!m.store.liked) await syncLiked(token, true); // une synchro partielle était déjà en cours
  } else {
    if (check) m.store.syncedAt = 0;
    await readLibrary(token);
  }
  return { tracks: m.store.liked ?? [], at: m.store.syncedAt };
}

// Après un retrait de titres likés (page Doublons) : le cache est corrigé sans rien relire.
// Les clés « artiste|titre » restent : une autre version est toujours likée, inutile de la reproposer.
export function forgetLiked(ids: string[]) {
  const m = mem(); const s = m.store;
  const gone = new Set(ids);
  s.likedIds = s.likedIds.filter((id) => !gone.has(id));
  if (s.liked) s.liked = s.liked.filter((t) => !gone.has(t.id));
  s.recent = s.recent.filter((t) => !gone.has(t.id));
  const inPl = new Set(s.playlist?.ids ?? []);
  for (const id of ids) if (!inPl.has(id)) m.lib.ids.delete(id);
  save();
}

// Tes 20 derniers likes, tirés du cache (aucun appel s'il est frais).
export async function recentLikes(token: string): Promise<TasteTrack[]> {
  await readLibrary(token);
  return mem().store.recent;
}

// Force une mise à jour au prochain accès (bouton « Actualiser »).
export function staleLibrary() { const s = mem().store; s.syncedAt = 0; if (s.playlist) s.playlist.at = 0; }

// Après un retrait de la playlist : le titre reste connu (il ne sera pas reproposé), rien à relire.
export function forgetLibrary() { /* volontairement vide : éviter de tout relire (économie d'appels) */ }

// Après un like ou un ajout à la playlist, on complète le cache sans rien relire.
export function rememberInLibrary(id: string, artist: string, name: string) {
  const m = mem();
  const k = trackKey(artist, name);
  if (!m.store.likedIds.includes(id)) { m.store.likedIds.unshift(id); m.store.likedKeys.unshift(k); }
  m.lib.ids.add(id); m.lib.keys.add(k);
  save();
}
