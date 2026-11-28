// Playlist privée « Spotify Reco – Coups de cœur » : créée une seule fois, puis complétée.
import { spotifyGet } from "./spotify";
import { readFeedback, updateFeedback, liked } from "./feedback";
import { rememberInLibrary, forgetLibrary } from "./library";

const NAME = "Spotify Reco – Coups de cœur";

async function api(method: string, path: string, token: string, body?: unknown) {
  return fetch(`https://api.spotify.com/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function createPlaylist(token: string): Promise<string> {
  const body = { name: NAME, description: "Les découvertes que tu as aimées sur Spotify Reco.", public: false };
  let res = await api("POST", "/me/playlists", token, body);
  if (res.status === 404 || res.status === 405) {
    // Ancienne route de l'API Spotify
    const me = await spotifyGet<{ id: string }>("/me", token);
    res = await api("POST", `/users/${encodeURIComponent(me.id)}/playlists`, token, body);
  }
  if (!res.ok) throw new Error(`Création de la playlist impossible (${res.status}) : ${await res.text()}`);
  return (await res.json()).id;
}

async function addItems(token: string, playlistId: string, uris: string[]) {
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

export async function syncPlaylist(token: string): Promise<{ added: number; url: string }> {
  const fb = await readFeedback();
  let id = fb.playlistId;
  if (!id) {
    id = await createPlaylist(token);
    await updateFeedback((f) => { f.playlistId = id; });
  }
  const toAdd = liked(fb).filter((t) => !fb.inPlaylist.includes(t.id)).reverse(); // ordre chronologique
  if (toAdd.length) {
    try {
      await addItems(token, id, toAdd.map((t) => `spotify:track:${t.id}`));
    } catch (e) {
      // Playlist supprimée entre-temps côté Spotify : on en recrée une.
      if (String(e).includes("(404)")) {
        await updateFeedback((f) => { f.playlistId = undefined; f.inPlaylist = []; });
        return syncPlaylist(token);
      }
      throw e;
    }
    await updateFeedback((f) => { f.inPlaylist = [...f.inPlaylist, ...toAdd.map((t) => t.id)]; });
    for (const t of toAdd) rememberInLibrary(t.id, t.artist, t.name);
  }
  return { added: toAdd.length, url: `https://open.spotify.com/playlist/${id}` };
}
