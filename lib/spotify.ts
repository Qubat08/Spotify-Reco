// Petites fonctions pour parler à l'API Spotify (connexion OAuth + appels).
export const SCOPES = [
  "user-top-read",
  "user-library-read",
  "playlist-modify-private",
  "playlist-modify-public",
  // Lecture des titres complets dans le site (Web Playback SDK, compte Premium)
  "streaming",
  "user-read-email",
  "user-read-private",
  "user-read-playback-state",
  "user-modify-playback-state",
  // Choix de la playlist où ajouter tes coups de cœur, et ajout aux titres likés
  "playlist-read-private",
  "playlist-read-collaborative",
  "user-library-modify",
].join(" ");

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Variable manquante dans .env.local : ${name}`);
  return v;
}

export function authorizeUrl(state: string): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: env("SPOTIFY_CLIENT_ID"),
    scope: SCOPES,
    redirect_uri: env("SPOTIFY_REDIRECT_URI"),
    state,
  });
  return `https://accounts.spotify.com/authorize?${params}`;
}

export type Tokens = { access_token: string; refresh_token?: string; expires_in: number };

async function tokenRequest(body: Record<string, string>): Promise<Tokens> {
  const basic = Buffer.from(`${env("SPOTIFY_CLIENT_ID")}:${env("SPOTIFY_CLIENT_SECRET")}`).toString("base64");
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
  if (!res.ok) throw new Error(`Spotify token ${res.status}: ${await res.text()}`);
  return res.json();
}

export const exchangeCode = (code: string) =>
  tokenRequest({ grant_type: "authorization_code", code, redirect_uri: env("SPOTIFY_REDIRECT_URI") });

export const refreshTokens = (refresh_token: string) =>
  tokenRequest({ grant_type: "refresh_token", refresh_token });

export async function spotifyGet<T>(path: string, accessToken: string): Promise<T> {
  const res = await fetch(`https://api.spotify.com/v1${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Spotify ${path} ${res.status}: ${await res.text()}`);
  return res.json();
}

// Adresse du site (dérivée de la Redirect URI) : évite que Next redirige vers "localhost",
// ce qui perdrait les cookies posés sur 127.0.0.1.
export const appUrl = (path: string) => new URL(path, env("SPOTIFY_REDIRECT_URI")).toString();
