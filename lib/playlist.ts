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

// Message clair à partir d'une réponse d'erreur Spotify (statut + raison donnée par Spotify).
export async function spotifyError(res: Response, what: string): Promise<Error> {
  const raw = await res.text().catch(() => "");
  let reason = raw;
  try { reason = JSON.parse(raw)?.error?.message ?? raw; } catch { /* texte brut */ }
  const hint =
    res.status === 401 ? "ta connexion Spotify a expiré, reconnecte-toi" :
    res.status === 403 ? "Spotify refuse : cette playlist ne t'appartient pas, n'est pas modifiable, ou l'autorisation manque" :
    res.status === 404 ? "playlist introuvable (supprimée ?)" :
    res.status === 429 ? "trop de demandes à Spotify, réessaie dans une minute" :
    res.status >= 500 ? "Spotify a un souci de son côté, réessaie plus tard" : "demande refusée par Spotify";
  return new Error(`${what} impossible (${res.status}) : ${hint}.${reason ? ` [Spotify : ${reason.slice(0, 200)}]` : ""}`);
}

export async function addItems(token: string, playlistId: string, uris: string[]) {
  for (let i = 0; i < uris.length; i += 100) {
    const chunk = uris.slice(i, i + 100);
    let res = await api("POST", `/playlists/${playlistId}/items`, token, { uris: chunk });
    if (res.status === 404 || res.status === 405) res = await api("POST", `/playlists/${playlistId}/tracks`, token, { uris: chunk });
    if (!res.ok) throw await spotifyError(res, "Ajout à la playlist");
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
