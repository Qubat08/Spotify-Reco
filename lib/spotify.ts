// Petites fonctions pour parler à l'API Spotify (connexion OAuth + appels).
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import path from "path";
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

/* ---------- Client Spotify central ----------
 * Toutes les requêtes vers l'API Spotify passent ici :
 *  - au plus 3 requêtes en même temps ;
 *  - erreur 429 (« trop de requêtes ») : on attend le délai demandé par Spotify (Retry-After)
 *    puis on réessaie (2 fois max) ; pendant ce délai, toutes les autres requêtes patientent ;
 *  - cache mémoire optionnel pour les lectures (goûts, profil…) ;
 *  - compteur d'appels par route (visible sur /api/spotify-stats) pour surveiller la consommation.
 * Les applis Spotify « en développement » ont une limite basse sur 30 s glissantes : il faut économiser. */
export class RateLimitError extends Error {
  retryAfter: number;
  constructor(retryAfter: number) { super(`Spotify demande une pause de ${retryAfter} s (trop de requêtes).`); this.retryAfter = retryAfter; }
}

type Stats = { since: number; calls: Record<string, number>; limited: number };
type Client = { inFlight: number; waiters: (() => void)[]; cooldownUntil: number; cache: Map<string, { at: number; ttl: number; data: unknown }>; stats: Stats };
const G = globalThis as unknown as { __sp?: Client };
const fresh = (): Client => ({ inFlight: 0, waiters: [], cooldownUntil: 0, cache: new Map(), stats: { since: Date.now(), calls: {}, limited: 0 } });
const sp: Client = G.__sp ?? (G.__sp = fresh());

// La pause imposée par Spotify est gardée dans data/spotify-cooldown.json :
// un redémarrage du site ne doit pas relancer les appels pendant la pause.
const COOLDOWN_FILE = path.join(process.cwd(), "data", "spotify-cooldown.json");
let cooldownLoaded = false;
function loadCooldown() {
  if (cooldownLoaded) return;
  cooldownLoaded = true;
  try { sp.cooldownUntil = Math.max(sp.cooldownUntil, Number(JSON.parse(readFileSync(COOLDOWN_FILE, "utf-8")).until) || 0); } catch { /* aucune pause enregistrée */ }
}
function saveCooldown() {
  try { mkdirSync(path.dirname(COOLDOWN_FILE), { recursive: true }); writeFileSync(COOLDOWN_FILE, JSON.stringify({ until: sp.cooldownUntil, untilText: new Date(sp.cooldownUntil).toString() })); }
  catch (e) { console.error("Pause Spotify non enregistrée :", e); }
}
// Fin de la pause Spotify en cours (0 si aucune).
export function spotifyCooldownUntil(): number { loadCooldown(); return sp.cooldownUntil > Date.now() ? sp.cooldownUntil : 0; }

const MAX_IN_FLIGHT = 3;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function acquire() {
  while (sp.inFlight >= MAX_IN_FLIGHT) await new Promise<void>((r) => sp.waiters.push(r));
  sp.inFlight++;
}
function release() { sp.inFlight--; sp.waiters.shift()?.(); }

// Nom court de la route pour le compteur (sans les identifiants ni les paramètres).
const routeName = (method: string, path: string) =>
  `${method} ${path.split("?")[0].replace(/\/[A-Za-z0-9]{22}(?=\/|$)/g, "/:id")}`;

export function spotifyStats() {
  return { ...sp.stats, total: Object.values(sp.stats.calls).reduce((a, b) => a + b, 0), cached: sp.cache.size,
    cooldown: Math.max(0, Math.ceil((sp.cooldownUntil - Date.now()) / 1000)) };
}
export function resetSpotifyStats() { sp.stats = { since: Date.now(), calls: {}, limited: 0 }; }
export function clearSpotifyCache() { sp.cache.clear(); }

export async function spotifyFetch(method: string, route: string, token: string, body?: unknown): Promise<Response> {
  loadCooldown();
  for (let attempt = 0; ; attempt++) {
    const wait = sp.cooldownUntil - Date.now();
    if (wait > 0) {
      if (wait > 15000) throw new RateLimitError(Math.ceil(wait / 1000)); // trop long : on n'attend pas, on prévient
      await sleep(wait);
    }
    await acquire();
    let res: Response;
    try {
      const name = routeName(method, route);
      sp.stats.calls[name] = (sp.stats.calls[name] ?? 0) + 1;
      res = await fetch(`https://api.spotify.com/v1${route}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        cache: "no-store",
      });
    } finally {
      release();
    }
    if (res.status !== 429) return res;
    const retryAfter = Math.max(1, Number(res.headers.get("Retry-After")) || 2);
    sp.stats.limited++;
    sp.cooldownUntil = Math.max(sp.cooldownUntil, Date.now() + retryAfter * 1000);
    if (retryAfter > 15) saveCooldown();
    console.warn(`[spotify] 429 sur ${routeName(method, route)} : pause de ${retryAfter} s`);
    if (attempt >= 2 || retryAfter > 15) throw new RateLimitError(retryAfter);
  }
}

// Lecture JSON ; avec `ttl` (ms), la réponse est gardée en mémoire et resservie sans rappeler Spotify.
export async function spotifyGet<T>(path: string, accessToken: string, ttl = 0): Promise<T> {
  if (ttl > 0) {
    const hit = sp.cache.get(path);
    if (hit && Date.now() - hit.at < hit.ttl) return hit.data as T;
  }
  const res = await spotifyFetch("GET", path, accessToken);
  if (!res.ok) throw new Error(`Spotify ${path} ${res.status}: ${await res.text()}`);
  const data = (await res.json()) as T;
  if (ttl > 0) sp.cache.set(path, { at: Date.now(), ttl, data });
  return data;
}

// Adresse du site (dérivée de la Redirect URI) : évite que Next redirige vers "localhost",
// ce qui perdrait les cookies posés sur 127.0.0.1.
export const appUrl = (path: string) => new URL(path, env("SPOTIFY_REDIRECT_URI")).toString();
