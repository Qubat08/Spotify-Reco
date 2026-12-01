// Liens vers Spotify : on ouvre l'application Spotify (où tu es connecté) plutôt que le site web.
// https://open.spotify.com/track/ID → spotify:track:ID (idem pour artist, album, playlist).
export function appUri(url: string): string {
  const m = url.match(/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(track|artist|album|playlist|show|episode)\/([A-Za-z0-9]+)/);
  if (m) return `spotify:${m[1]}:${m[2]}`;
  const q = url.match(/open\.spotify\.com\/search\/([^?#]+)/); // recherche (titre pas encore retrouvé sur Spotify)
  return q ? `spotify:search:${q[1]}` : url;
}
