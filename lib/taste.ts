// Lit tes goûts sur Spotify : top artistes, top titres et derniers titres likés.
import { promises as fs } from "fs";
import path from "path";
import { spotifyGet, RateLimitError } from "./spotify";

type Image = { url: string; width?: number | null };
type Artist = { id: string; name: string; genres?: string[]; images?: Image[]; external_urls: { spotify: string } };
export type Track = {
  id: string;
  name: string;
  artists: { name: string }[];
  album?: { name: string; images?: Image[] };
  external_urls: { spotify: string };
};

export type TasteArtist = { name: string; url: string; image: string | null };
export type TasteTrack = { id: string; name: string; artist: string; album: string; url: string; image: string | null };

export type Taste = {
  topArtists: TasteArtist[];
  topTracks: TasteTrack[];
  savedTracks: TasteTrack[];
  genres: { name: string; count: number }[];
};

// Spotify renvoie les images de la plus grande à la plus petite : on prend la plus petite d'au moins 160 px.
export function pickImage(images?: Image[]): string | null {
  if (!images?.length) return null;
  const ok = images.filter((i) => (i.width ?? 0) >= 160);
  return (ok.length ? ok[ok.length - 1] : images[0]).url;
}

export const fmt = (t: Track): TasteTrack => ({
  id: t.id,
  name: t.name,
  artist: t.artists.map((a) => a.name).join(", "),
  album: t.album?.name ?? "",
  url: t.external_urls.spotify,
  image: pickImage(t.album?.images),
});

// Dernière copie de tes goûts (data/taste-cache.json) : affichée si Spotify impose une pause.
const TASTE_FILE = path.join(process.cwd(), "data", "taste-cache.json");
export async function readTasteCopy(): Promise<{ taste: Taste; at: number } | null> {
  try { return JSON.parse(await fs.readFile(TASTE_FILE, "utf-8")); } catch { return null; }
}

// Comme readTasteLive, mais si Spotify impose une pause on ressert la dernière copie (avec sa date).
export async function readTaste(token: string): Promise<Taste & { copyFrom?: number }> {
  try {
    const t = await readTasteLive(token);
    fs.mkdir(path.dirname(TASTE_FILE), { recursive: true })
      .then(() => fs.writeFile(TASTE_FILE, JSON.stringify({ taste: t, at: Date.now() }), "utf-8"))
      .catch(() => {});
    return t;
  } catch (e) {
    if (!(e instanceof RateLimitError)) throw e;
    const copy = await readTasteCopy();
    if (!copy) throw e;
    return { ...copy.taste, copyFrom: copy.at };
  }
}

async function readTasteLive(token: string): Promise<Taste> {
  const [artists, tracks, saved] = await Promise.all([
    spotifyGet<{ items: Artist[] }>("/me/top/artists?limit=20&time_range=medium_term", token, 30 * 60 * 1000), // gardé 30 min
    spotifyGet<{ items: Track[] }>("/me/top/tracks?limit=20&time_range=medium_term", token, 30 * 60 * 1000),
    spotifyGet<{ items: { track: Track }[] }>("/me/tracks?limit=20", token, 5 * 60 * 1000), // derniers likes : 5 min
  ]);

  // Spotify ne renvoie plus toujours les genres : on les compte quand ils sont là.
  const counts = new Map<string, number>();
  for (const a of artists.items) for (const g of a.genres ?? []) counts.set(g, (counts.get(g) ?? 0) + 1);
  const genres = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, count]) => ({ name, count }));

  return {
    topArtists: artists.items.map((a) => ({ name: a.name, url: a.external_urls.spotify, image: pickImage(a.images) })),
    topTracks: tracks.items.map(fmt),
    savedTracks: saved.items.map((i) => fmt(i.track)),
    genres,
  };
}

// Ton profil Spotify (nom, photo) : 1 h en mémoire, et copie de secours sur disque si Spotify impose une pause.
export type Me = { display_name: string; images?: { url: string; width?: number | null }[] };
const ME_FILE = path.join(process.cwd(), "data", "me-cache.json");
export async function readMe(token: string): Promise<Me> {
  try {
    const me = await spotifyGet<Me>("/me", token, 60 * 60 * 1000);
    fs.writeFile(ME_FILE, JSON.stringify(me), "utf-8").catch(() => {});
    return me;
  } catch (e) {
    if (!(e instanceof RateLimitError)) throw e;
    try { return JSON.parse(await fs.readFile(ME_FILE, "utf-8")); } catch { return { display_name: "toi" }; }
  }
}
