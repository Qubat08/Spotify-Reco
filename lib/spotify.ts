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

type Stats = { since: number; calls: Record<string, number>; limited: number; cacheHits: number; budgetWaits: number; times: number[] };
// cooldownUntil : courte pause commune à tous les appels ; routes : longues pauses, propres à chaque type d'appel
// (Spotify peut bloquer longtemps la recherche tout en laissant passer le reste).
type Client = { inFlight: number; waiters: (() => void)[]; cooldownUntil: number; routes: Record<string, number>; cache: Map<string, { at: number; ttl: number; data: unknown }>; stats: Stats };
const G = globalThis as unknown as { __sp?: Client };
const newStats = (): Stats => ({ since: Date.now(), calls: {}, limited: 0, cacheHits: 0, budgetWaits: 0, times: [] });
const fresh = (): Client => ({ inFlight: 0, waiters: [], cooldownUntil: 0, routes: {}, cache: new Map(), stats: newStats() });
const sp: Client = G.__sp ?? (G.__sp = fresh());
sp.routes ??= {}; // ancien objet gardé en mémoire par le rechargement à chaud
if (!sp.stats.times) sp.stats = newStats();

/* Budget anti-rafale : au plus 20 appels par 30 s glissantes, et 10 recherches par minute.
 * Au-delà, on patiente (quelques secondes) au lieu d'envoyer : Spotify sanctionne les rafales. */
const BUDGET = { windowMs: 30_000, max: 20, searchWindowMs: 60_000, searchMax: 10 };
const G2 = globalThis as unknown as { __budget?: { all: number[]; search: number[] } };
const budget = G2.__budget ?? (G2.__budget = { all: [], search: [] });
async function takeBudget(isSearch: boolean, urgent: boolean) {
  for (;;) {
    const now = Date.now();
    budget.all = budget.all.filter((t) => now - t < BUDGET.windowMs);
    budget.search = budget.search.filter((t) => now - t < BUDGET.searchWindowMs);
    const waitAll = urgent || budget.all.length < BUDGET.max ? 0 : budget.all[0] + BUDGET.windowMs - now;
    const waitSearch = !isSearch || budget.search.length < BUDGET.searchMax ? 0 : budget.search[0] + BUDGET.searchWindowMs - now;
    const wait = Math.max(waitAll, waitSearch);
    if (wait <= 0) { budget.all.push(now); if (isSearch) budget.search.push(now); return; }
    sp.stats.budgetWaits++;
    await sleep(Math.min(wait + 50, 5000));
  }
}

// La pause imposée par Spotify est gardée dans data/spotify-cooldown.json :
// un redémarrage du site ne doit pas relancer les appels pendant la pause.
const COOLDOWN_FILE = path.join(process.cwd(), "data", "spotify-cooldown.json");
let cooldownLoaded = false;
function loadCooldown() {
  if (cooldownLoaded) return;
  cooldownLoaded = true;
  try {
    const f = JSON.parse(readFileSync(COOLDOWN_FILE, "utf-8"));
    if (f.routes) Object.assign(sp.routes, f.routes);
    else if (f.until) sp.routes["GET /search"] = Number(f.until); // ancien format : c'était la recherche
  } catch { /* aucune pause enregistrée */ }
}
function saveCooldown() {
  try {
    for (const [k, v] of Object.entries(sp.routes)) if (v < Date.now()) delete sp.routes[k];
    mkdirSync(path.dirname(COOLDOWN_FILE), { recursive: true });
    writeFileSync(COOLDOWN_FILE, JSON.stringify({ routes: sp.routes,
      lisible: Object.fromEntries(Object.entries(sp.routes).map(([k, v]) => [k, new Date(v).toString()])) }, null, 2));
  } catch (e) { console.error("Pause Spotify non enregistrée :", e); }
}
// Fin de la pause Spotify en cours (0 si aucune) : pour un type d'appel (ex. "GET /search"), ou la plus longue.
export function spotifyCooldownUntil(route?: string): number {
  loadCooldown();
  const until = route ? (sp.routes[route] ?? 0) : Math.max(0, ...Object.values(sp.routes));
  return until > Date.now() ? until : 0;
}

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
  const now = Date.now();
  const total = Object.values(sp.stats.calls).reduce((a, b) => a + b, 0);
  const minutes = Math.max(1, (now - sp.stats.since) / 60000);
  const { times, ...rest } = sp.stats;
  return { ...rest, total,
    last30s: times.filter((t) => now - t < 30_000).length,
    last5min: times.filter((t) => now - t < 300_000).length,
    perMinute: Math.round((total / minutes) * 10) / 10,
    cached: sp.cache.size,
    pauses: Object.fromEntries(Object.entries(sp.routes).filter(([, v]) => v > Date.now()).map(([k, v]) => [k, `${Math.ceil((v - Date.now()) / 1000)} s`])) };
}
export function resetSpotifyStats() { sp.stats = newStats(); }
export function clearSpotifyCache() { sp.cache.clear(); }

export async function spotifyFetch(method: string, route: string, token: string, body?: unknown, opts: { urgent?: boolean } = {}): Promise<Response> {
  loadCooldown();
  const name = routeName(method, route);
  for (let attempt = 0; ; attempt++) {
    // Longue pause sur ce type d'appel : on ne contacte pas Spotify du tout.
    const blocked = (sp.routes[name] ?? 0) - Date.now();
    if (blocked > 0) throw new RateLimitError(Math.ceil(blocked / 1000));
    const wait = sp.cooldownUntil - Date.now();
    if (wait > 0) {
      if (wait > 15000) throw new RateLimitError(Math.ceil(wait / 1000)); // trop long : on n'attend pas, on prévient
      await sleep(wait);
    }
    await takeBudget(name === "GET /search", !!opts.urgent);
    await acquire();
    let res: Response;
    try {
      sp.stats.calls[name] = (sp.stats.calls[name] ?? 0) + 1;
      sp.stats.times.push(Date.now());
      if (sp.stats.times.length > 5000) sp.stats.times.splice(0, 1000);
      res = await fetch(`https://api.spotify.com/v1${route}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        cache: "no-store",
      });
    } finally {
      release();
    }
    // Panne passagère côté Spotify (500/502/503/504) sur une lecture : on réessaie (2 fois, 1 puis 3 s).
    // Jamais sur une écriture (un ajout pourrait être fait deux fois).
    if (method === "GET" && res.status >= 500 && attempt < 2) {
      console.warn(`[spotify] ${res.status} sur ${name} : nouvel essai dans ${attempt ? 3 : 1} s`);
      await sleep(attempt ? 3000 : 1000);
      continue;
    }
    if (res.status !== 429) return res;
    const retryAfter = Math.max(1, Number(res.headers.get("Retry-After")) || 2);
    sp.stats.limited++;
    if (retryAfter > 15) { sp.routes[name] = Date.now() + retryAfter * 1000; saveCooldown(); }
    else sp.cooldownUntil = Math.max(sp.cooldownUntil, Date.now() + retryAfter * 1000);
    console.warn(`[spotify] 429 sur ${name} : pause de ${retryAfter} s`);
    if (attempt >= 2 || retryAfter > 15) throw new RateLimitError(retryAfter);
  }
}

// Lecture JSON ; avec `ttl` (ms), la réponse est gardée en mémoire et resservie sans rappeler Spotify.
export async function spotifyGet<T>(path: string, accessToken: string, ttl = 0): Promise<T> {
  if (ttl > 0) {
    const hit = sp.cache.get(path);
    if (hit && Date.now() - hit.at < hit.ttl) { sp.stats.cacheHits++; return hit.data as T; }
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
