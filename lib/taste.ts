// Lit tes goûts sur Spotify : top artistes, top titres et derniers titres likés.
import { spotifyGet } from "./spotify";

type Artist = { id: string; name: string; genres?: string[]; external_urls: { spotify: string } };
type Track = { id: string; name: string; artists: { name: string }[]; external_urls: { spotify: string } };

export type Taste = {
  topArtists: { name: string; url: string }[];
  topTracks: { name: string; artist: string; url: string }[];
  savedTracks: { name: string; artist: string; url: string }[];
  genres: { name: string; count: number }[];
};

const fmt = (t: Track) => ({ name: t.name, artist: t.artists.map((a) => a.name).join(", "), url: t.external_urls.spotify });

export async function readTaste(token: string): Promise<Taste> {
  const [artists, tracks, saved] = await Promise.all([
    spotifyGet<{ items: Artist[] }>("/me/top/artists?limit=20&time_range=medium_term", token),
    spotifyGet<{ items: Track[] }>("/me/top/tracks?limit=20&time_range=medium_term", token),
    spotifyGet<{ items: { track: Track }[] }>("/me/tracks?limit=20", token),
  ]);

  // Spotify ne renvoie plus toujours les genres : on les compte quand ils sont là.
  const counts = new Map<string, number>();
  for (const a of artists.items) for (const g of a.genres ?? []) counts.set(g, (counts.get(g) ?? 0) + 1);
  const genres = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, count]) => ({ name, count }));

  return {
    topArtists: artists.items.map((a) => ({ name: a.name, url: a.external_urls.spotify })),
    topTracks: tracks.items.map(fmt),
    savedTracks: saved.items.map((i) => fmt(i.track)),
    genres,
  };
}
