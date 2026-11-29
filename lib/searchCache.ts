// Mémoire des recherches Spotify « artiste + titre » → titre trouvé (ou introuvable),
// gardée sur ton PC dans data/search-cache.json : un même titre n'est jamais recherché deux fois.
import { promises as fs, readFileSync } from "fs";
import path from "path";
import { trackKey } from "./feedback";
import type { TasteTrack } from "./taste";

type Entry = { at: number; t: TasteTrack | null };
const FILE = path.join(process.cwd(), "data", "search-cache.json");
const FOUND_TTL = 60 * 24 * 60 * 60 * 1000;   // titre trouvé : 60 jours
const MISSING_TTL = 7 * 24 * 60 * 60 * 1000;  // introuvable : on réessaiera dans 7 jours
const MAX = 20000;

const g = globalThis as unknown as { __searchCache?: Map<string, Entry>; __searchSave?: NodeJS.Timeout };

function load(): Map<string, Entry> {
  if (g.__searchCache) return g.__searchCache;
  let m = new Map<string, Entry>();
  try { m = new Map(Object.entries(JSON.parse(readFileSync(FILE, "utf-8")))); } catch { /* pas encore de fichier */ }
  return (g.__searchCache = m);
}

// undefined = jamais cherché (ou trop ancien) ; null = cherché mais introuvable sur Spotify
export function cachedSearch(artist: string, name: string): TasteTrack | null | undefined {
  const e = load().get(trackKey(artist, name));
  if (!e) return undefined;
  if (Date.now() - e.at > (e.t ? FOUND_TTL : MISSING_TTL)) return undefined;
  return e.t;
}

// Compteur : titres servis depuis le cache (0 appel) vs recherches Spotify réellement faites.
const stats = (globalThis as unknown as { __searchStats?: { hits: number; misses: number } });
const counters = stats.__searchStats ?? (stats.__searchStats = { hits: 0, misses: 0 });
export function countSearch(hit: boolean) { if (hit) counters.hits++; else counters.misses++; }
export function searchCacheStats() {
  const n = counters.hits + counters.misses;
  return { served: counters.hits, searched: counters.misses, hitRate: n ? `${Math.round((counters.hits / n) * 100)} %` : "—", size: load().size };
}

export function storeSearch(artist: string, name: string, t: TasteTrack | null) {
  const m = load();
  m.set(trackKey(artist, name), { at: Date.now(), t });
  if (m.size > MAX) for (const k of [...m.keys()].slice(0, m.size - MAX)) m.delete(k);
  // Écriture groupée (au plus une fois toutes les 5 s)
  if (!g.__searchSave) {
    g.__searchSave = setTimeout(async () => {
      g.__searchSave = undefined;
      try {
        await fs.mkdir(path.dirname(FILE), { recursive: true });
        await fs.writeFile(FILE, JSON.stringify(Object.fromEntries(load())), "utf-8");
      } catch (e) { console.error("Cache des recherches :", e); }
    }, 5000);
  }
}
