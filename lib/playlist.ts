// Outils playlists Spotify (création, ajout, retrait) ; le choix de la destination est dans lib/targets.ts.
import { spotifyGet } from "./spotify";
import { readFeedback, updateFeedback } from "./feedback";
import { forgetLibrary } from "./library";

const NAME = "Spotify Reco – Coups de cœur";

export async function api(method: string, path: string, token: string, body?: unknown) {
  return fetch(`https://api.spotify.com/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

export async function createPlaylist(token: string, name = NAME): Promise<string> {
  const body = { name, description: name === NAME ? "Les découvertes que tu as aimées sur Spotify Reco." : "Créée depuis Spotify Reco.", public: false };
  let res = await api("POST", "/me/playlists", token, body);
  if (res.status === 404 || res.status === 405) {
    // Ancienne route de l'API Spotify
    const me = await spotifyGet<{ id: string }>("/me", token);
    res = await api("POST", `/users/${encodeURIComponent(me.id)}/playlists`, token, body);
  }
  if (!res.ok) throw new Error(`Création de la playlist impossible (${res.status}) : ${await res.text()}`);
  return (await res.json()).id;
}

export async function addItems(token: string, playlistId: string, uris: string[]) {
  for (let i = 0; i < uris.length; i += 100) {
    const chunk = uris.slice(i, i + 100);
    let res = await api("POST", `/playlists/${playlistId}/items`, token, { uris: chunk });
    if (res.status === 404 || res.status === 405) res = await api("POST", `/playlists/${playlistId}/tracks`, token, { uris: chunk });
    if (!res.ok) throw new Error(`Ajout à la playlist impossible (${res.status}) : ${await res.text()}`);
  }
}

// Retire un titre de la playlist (s'il y avait été ajouté).
export async function removeFromPlaylist(token: string, trackId: string): Promise<boolean> {
  const fb = await readFeedback();
  if (!fb.playlistId || !fb.inPlaylist.includes(trackId)) return false;
  const uri = `spotify:track:${trackId}`;
  let res = await api("DELETE", `/playlists/${fb.playlistId}/items`, token, { items: [{ uri }] });
  if (res.status === 404 || res.status === 405 || res.status === 400) res = await api("DELETE", `/playlists/${fb.playlistId}/tracks`, token, { tracks: [{ uri }] });
  if (!res.ok) throw new Error(`Retrait de la playlist impossible (${res.status}) : ${await res.text()}`);
  await updateFeedback((f) => { f.inPlaylist = f.inPlaylist.filter((id) => id !== trackId); });
  forgetLibrary();
  return true;
}
