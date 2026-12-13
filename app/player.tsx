"use client";
// Lecteur intégré au site, partagé par toutes les pages (monté une seule fois dans app/layout.tsx).
// - Mode principal : Web Playback SDK de Spotify → titres complets (compte Premium requis).
//   Le site devient un « appareil » Spotify Connect nommé « Spotify Reco ».
// - Secours : si le SDK n'est pas disponible (compte gratuit, navigateur incompatible…),
//   lecteur officiel intégré (iframe) qui ne joue que des extraits de 30 s.
// - Extraits Deezer (cartes Découvrir) : simple balise audio, aucun appel Spotify.
//
// Important : le lecteur SDK est un objet UNIQUE pour tout l'onglet (variable de module).
// React peut monter les composants deux fois (mode strict en développement, changement de page) :
// sans cela on créait deux appareils, la musique jouait sur l'un et pause / avance agissaient sur l'autre.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { TasteTrack } from "@/lib/taste";
import { appUri } from "@/lib/links";
import { findPreview } from "./previewLookup";

/* ---------- Types minimaux des deux API Spotify ---------- */
type SdkState = { paused: boolean; position: number; duration: number; track_window: { current_track: { id: string | null } } };
type SdkPlayer = {
  connect: () => Promise<boolean>; disconnect: () => void; activateElement: () => Promise<void>;
  togglePlay: () => Promise<void>; pause: () => Promise<void>; resume: () => Promise<void>;
  seek: (ms: number) => Promise<void>; setVolume: (v: number) => Promise<void>;
  getCurrentState: () => Promise<SdkState | null>;
  addListener: (ev: string, cb: (arg: never) => void) => void;
};
type EmbedController = { loadUri: (uri: string) => void; play: () => void; togglePlay: () => void;
  addListener: (e: string, cb: (ev: { data: { isPaused: boolean } }) => void) => void };
type EmbedApi = { createController: (el: HTMLElement, o: { uri: string; width: string; height: number }, cb: (c: EmbedController) => void) => void };

declare global {
  interface Window {
    Spotify?: { Player: new (o: { name: string; getOAuthToken: (cb: (t: string) => void) => void; volume: number }) => SdkPlayer };
    onSpotifyWebPlaybackSDKReady?: () => void;
    onSpotifyIframeApiReady?: (api: EmbedApi) => void;
  }
}

async function getToken(): Promise<string> {
  const r = await fetch("/api/player/token", { cache: "no-store" });
  if (!r.ok) throw new Error("non connecté");
  return (await r.json()).access_token;
}

/* ---------- Volume mémorisé ---------- */
const VOL_KEY = "spotifyReco.volume";
function savedVolume(): number {
  try { const v = Number(localStorage.getItem(VOL_KEY)); return Number.isFinite(v) && localStorage.getItem(VOL_KEY) !== null ? Math.min(1, Math.max(0, v)) : 0.7; }
  catch { return 0.7; }
}
function storeVolume(v: number) { try { localStorage.setItem(VOL_KEY, String(v)); } catch { /* stockage indisponible */ } }

/* ---------- Lecteur SDK unique (hors React) ---------- */
type SdkEvent =
  | { type: "ready" } | { type: "state"; state: SdkState }
  | { type: "error"; kind: "init" | "auth" | "account" | "timeout" } | { type: "autoplay" };
const sdk = {
  started: false,
  player: null as SdkPlayer | null,
  deviceId: null as string | null,
  failed: null as null | "init" | "auth" | "account" | "timeout",
  listeners: new Set<(e: SdkEvent) => void>(),
};
const emit = (e: SdkEvent) => sdk.listeners.forEach((l) => l(e));

function startSdk() {
  if (sdk.started) return;
  sdk.started = true;
  const fail = (kind: "init" | "auth" | "account" | "timeout") => { if (!sdk.deviceId) { sdk.failed = kind; emit({ type: "error", kind }); } };
  const timeout = setTimeout(() => fail("timeout"), 15000);
  window.onSpotifyWebPlaybackSDKReady = () => {
    if (sdk.player || !window.Spotify) return; // garde-fou : un seul lecteur
    const p = new window.Spotify.Player({ name: "Spotify Reco", getOAuthToken: (cb) => { getToken().then(cb).catch(() => {}); }, volume: savedVolume() });
    sdk.player = p;
    const on = (ev: string, cb: (a: never) => void) => p.addListener(ev, cb);
    on("ready", (({ device_id }: { device_id: string }) => { clearTimeout(timeout); sdk.deviceId = device_id; sdk.failed = null; emit({ type: "ready" }); }) as never);
    on("not_ready", (() => { sdk.deviceId = null; }) as never);
    on("initialization_error", (() => { clearTimeout(timeout); fail("init"); }) as never);
    on("authentication_error", (() => { clearTimeout(timeout); sdk.failed = "auth"; emit({ type: "error", kind: "auth" }); }) as never);
    on("account_error", (() => { clearTimeout(timeout); fail("account"); }) as never);
    on("autoplay_failed", (() => emit({ type: "autoplay" })) as never);
    on("player_state_changed", ((s: SdkState | null) => { if (s) emit({ type: "state", state: s }); }) as never);
    p.connect();
  };
  const s = document.createElement("script");
  s.src = "https://sdk.scdn.co/spotify-player.js";
  s.async = true;
  document.body.appendChild(s);
}

/* ---------- Lecteur de secours (iframe, extraits 30 s) : unique lui aussi ---------- */
const embed = { started: false, ctrl: null as EmbedController | null, pending: null as string | null, onPlaying: (_: boolean) => {} };
function startEmbed(holder: HTMLElement, firstUri: string | null) {
  if (embed.started) return;
  embed.started = true;
  embed.pending = firstUri;
  window.onSpotifyIframeApiReady = (api) => {
    const el = document.createElement("div");
    holder.appendChild(el);
    api.createController(el, { uri: firstUri ?? "spotify:track:4uLU6hMCjMI75M1A2tKUQC", width: "100%", height: 80 }, (c) => {
      embed.ctrl = c;
      c.addListener("playback_update", (e) => embed.onPlaying(!e.data.isPaused));
      if (embed.pending) { c.loadUri(embed.pending); c.play(); embed.pending = null; }
    });
  };
  const s = document.createElement("script");
  s.src = "https://open.spotify.com/embed/iframe-api/v1";
  s.async = true;
  document.body.appendChild(s);
}

const fmtTime = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/* ---------- Contexte partagé ---------- */
type Mode = "loading" | "sdk" | "embed";
// Boutons « précédent / suivant » : ils n'apparaissent que si la page ouverte fournit une liste à parcourir
// (aujourd'hui : les Playlists sur mesure). La page sait elle-même comment jouer le titre voisin (extrait ou titre complet).
export type PlayerNav = { has: (currentId: string, dir: 1 | -1) => boolean; go: (currentId: string, dir: 1 | -1) => void };
type Ctx = { current: TasteTrack | null; playing: boolean; preview: boolean;
  play: (t: TasteTrack, list?: TasteTrack[]) => void; playPreview: (t: TasteTrack) => void; pause: () => void;
  setNav: (n: PlayerNav | null) => void };
const PlayerContext = createContext<Ctx>({ current: null, playing: false, preview: false, play: () => {}, playPreview: () => {}, pause: () => {}, setNav: () => {} });
export const usePlayer = () => useContext(PlayerContext);

const RELINK = "Reconnexion du lecteur Spotify…";
const NOTICES: Record<string, { text: string; reconnect?: boolean }> = {
  init: { text: "Ton navigateur ne permet pas la lecture complète : lecture d'extraits de 30 s." },
  auth: { text: "Reconnecte Spotify pour écouter les titres en entier (extraits de 30 s en attendant).", reconnect: true },
  account: { text: "La lecture complète demande un compte Spotify Premium : lecture d'extraits de 30 s." },
  timeout: { text: "Le lecteur Spotify n'a pas pu démarrer : lecture d'extraits de 30 s." },
};

// Après un clic souris sur un bouton ou un curseur du lecteur, on lui retire le focus :
// sinon les flèches du clavier restent « coincées » dessus (avance dans le titre au lieu de j'aime / j'aime pas).
const releaseFocus = (e: React.PointerEvent) => { const el = e.target as HTMLElement; if (el.matches("button, input[type=range]")) setTimeout(() => el.blur(), 0); };

export function PlayerProvider({ children, enabled = true }: { children: React.ReactNode; enabled?: boolean }) {
  const [mode, setMode] = useState<Mode>("loading");
  const [notice, setNotice] = useState<{ text: string; reconnect?: boolean } | null>(null);
  const [current, setCurrent] = useState<TasteTrack | null>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState({ position: 0, duration: 0, at: 0 });
  const [scrub, setScrub] = useState<number | null>(null); // position pendant qu'on fait glisser la barre
  const [volume, setVolume] = useState(0.7);
  const [muted, setMuted] = useState(false);
  const [, tick] = useState(0);

  const modeRef = useRef<Mode>("loading");
  const [nav, setNav] = useState<PlayerNav | null>(null);
  const pending = useRef<TasteTrack | null>(null);
  const embedHolder = useRef<HTMLDivElement>(null);
  const currentRef = useRef<TasteTrack | null>(null);
  currentRef.current = current;
  // Extrait Deezer en cours (au lieu du lecteur Spotify)
  const [preview, setPreview] = useState(false);
  const previewRef = useRef(false);
  previewRef.current = preview;
  const playingRef = useRef(false);
  playingRef.current = playing;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const retried = useRef<string | null>(null); // lien d'extrait expiré : un seul nouvel essai par titre

  const switchMode = (m: Mode) => { modeRef.current = m; setMode(m); };

  const goEmbed = useCallback((kind: string, first?: TasteTrack | null) => {
    setNotice(NOTICES[kind] ?? null);
    if (modeRef.current === "embed") return;
    switchMode("embed");
    if (embedHolder.current) startEmbed(embedHolder.current, (first ?? pending.current) ? `spotify:track:${(first ?? pending.current)!.id}` : null);
    pending.current = null;
  }, []);

  // Spotify « oublie » parfois l'appareil du navigateur (veille du PC, longue inactivité, réseau coupé) :
  // la demande de lecture répond alors 404 « Device not found ». On réenregistre le lecteur, puis on rejoue
  // le titre dès qu'il est prêt (une seule fois par titre).
  const relinked = useRef<string | null>(null);
  const relink = useCallback((t: TasteTrack) => {
    relinked.current = t.id;
    pending.current = t;
    sdk.deviceId = null;
    switchMode("loading");
    setNotice({ text: RELINK });
    sdk.player?.disconnect();
    void sdk.player?.connect();
    setTimeout(() => { if (!sdk.deviceId && pending.current?.id === t.id) setNotice({ text: "Le lecteur Spotify ne répond plus : recharge la page pour l'écouter en entier." }); }, 12000);
  }, []);

  const playOnSdk = useCallback(async (t: TasteTrack) => {
    if (!sdk.deviceId) { if (relinked.current !== t.id) relink(t); else pending.current = t; return; } // appareil perdu (« not_ready »)
    try {
      // Un seul appel Spotify par titre, passé par le serveur (compté et protégé par le budget d'appels).
      const res = await fetch("/api/player/play", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: sdk.deviceId, trackId: t.id }),
      });
      if (res.status === 429) { const d = await res.json().catch(() => ({})); setNotice({ text: `Spotify demande une petite pause : réessaie dans ${d.retryAfter ?? "quelques"} s.` }); }
      else if (res.status === 401 || res.status === 403) goEmbed("auth", t);
      else if (res.status === 404 && relinked.current !== t.id) relink(t);
      else if (res.status === 404) setNotice({ text: "Spotify ne trouve pas le lecteur du site : recharge la page puis réessaie." });
      else if (res.ok || res.status === 202) { relinked.current = null; setNotice((n) => (n?.text === RELINK ? null : n)); }
      else if (!res.ok && res.status !== 202) setNotice({ text: `Lecture impossible (${res.status}). Réessaie dans un instant.` });
    } catch {
      setNotice({ text: "Lecture impossible : connexion à Spotify perdue.", reconnect: true });
    }
  }, [goEmbed, relink]);

  // Branche ce composant sur le lecteur unique (sans jamais en créer un second).
  useEffect(() => {
    if (!enabled) return;
    setVolume(savedVolume());
    embed.onPlaying = (p: boolean) => { if (!previewRef.current) setPlaying(p); };
    const onEvent = (e: SdkEvent) => {
      if (e.type === "ready") {
        if (modeRef.current !== "embed") switchMode("sdk");
        if (pending.current && modeRef.current === "sdk") { const p = pending.current; pending.current = null; playOnSdk(p); }
      } else if (e.type === "state") {
        if (previewRef.current) {
          // Un extrait Deezer joue : l'état du lecteur Spotify ne compte pas. Si un titre complet démarre
          // malgré tout (demande de lecture partie juste avant de changer de carte), on le coupe.
          if (!e.state.paused) sdk.player?.pause();
          return;
        }
        setPlaying(!e.state.paused);
        setPos({ position: e.state.position, duration: e.state.duration, at: Date.now() });
      } else if (e.type === "error") {
        goEmbed(e.kind);
      } else if (e.type === "autoplay") {
        setNotice({ text: "Le navigateur a bloqué la lecture : clique sur ▶ dans la barre du bas." });
      }
    };
    sdk.listeners.add(onEvent);
    if (sdk.deviceId) switchMode("sdk");
    else if (sdk.failed) goEmbed(sdk.failed);
    startSdk();
    return () => { sdk.listeners.delete(onEvent); };
  }, [enabled, playOnSdk, goEmbed]);

  // Fait avancer la barre de progression pendant la lecture.
  useEffect(() => {
    if (!playing || (mode !== "sdk" && !preview)) return;
    const id = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [playing, mode, preview]);

  const togglePlay = useCallback(() => {
    if (previewRef.current) {
      const a = audioRef.current;
      if (a) { if (a.paused) a.play().catch(() => {}); else a.pause(); }
    } else if (modeRef.current === "sdk") {
      sdk.player?.activateElement();
      sdk.player?.togglePlay();
      setPlaying((p) => !p); // retour visuel immédiat, corrigé par l'événement suivant
      setPos((p) => ({ ...p, position: p.position + (playing ? Date.now() - p.at : 0), at: Date.now() }));
    } else if (modeRef.current === "embed") embed.ctrl?.togglePlay();
  }, [playing]);

  // Le second paramètre (liste d'origine) n'est plus utilisé : le parcours passe par setNav.
  const play = useCallback((t: TasteTrack, _list?: TasteTrack[]) => {
    if (currentRef.current?.id === t.id && !previewRef.current) { togglePlay(); return; } // re-clic sur le titre en cours = pause / lecture
    if (previewRef.current) { audioRef.current?.pause(); previewRef.current = false; setPreview(false); setPlaying(false); }
    setCurrent(t);
    setNotice((n) => (n?.reconnect ? n : null));
    setPos({ position: 0, duration: 0, at: Date.now() });
    if (modeRef.current === "sdk") {
      sdk.player?.activateElement(); // le clic est un geste utilisateur : autorise le son
      playOnSdk(t);
    } else if (modeRef.current === "embed" && embed.ctrl) {
      embed.ctrl.loadUri(`spotify:track:${t.id}`); embed.ctrl.play();
    } else if (modeRef.current === "embed") {
      embed.pending = `spotify:track:${t.id}`;
    } else {
      pending.current = t; // le lecteur démarre encore : on jouera le titre dès qu'il est prêt
    }
  }, [playOnSdk, togglePlay]);

  // Extrait Deezer de 30 s : coupe le lecteur Spotify s'il joue, puis lit l'extrait dans une balise audio.
  const playPreview = useCallback((t: TasteTrack) => {
    if (!t.preview) return;
    if (previewRef.current && currentRef.current?.id === t.id) { togglePlay(); return; }
    if (!previewRef.current) {
      // Toujours couper Spotify (même si son état « en lecture » n'est pas encore remonté), sinon les deux jouent.
      if (modeRef.current === "sdk") sdk.player?.pause();
      else if (modeRef.current === "embed" && playingRef.current) embed.ctrl?.togglePlay();
    }
    let a = audioRef.current;
    if (!a) {
      a = audioRef.current = new Audio();
      const el = a;
      const sync = () => setPos({ position: el.currentTime * 1000, duration: (Number.isFinite(el.duration) ? el.duration : 30) * 1000, at: Date.now() });
      el.addEventListener("timeupdate", sync);
      el.addEventListener("loadedmetadata", sync);
      el.addEventListener("play", () => { if (previewRef.current) setPlaying(true); });
      el.addEventListener("pause", () => { if (previewRef.current) setPlaying(false); });
      el.addEventListener("ended", () => { if (previewRef.current) setPlaying(false); });
      el.addEventListener("error", async () => {
        // Lien Deezer expiré (~15 min) : on en demande un neuf, une seule fois par titre.
        const cur = currentRef.current as (TasteTrack & { dz?: number }) | null;
        if (!previewRef.current || !el.getAttribute("src")) return;
        if (!cur?.dz || retried.current === cur.id) { setNotice({ text: "Extrait indisponible pour ce titre." }); return; }
        retried.current = cur.id;
        const d = await fetch(`/api/reco/preview?dz=${cur.dz}`).then((r) => r.json()).catch(() => null);
        if (d?.preview && currentRef.current?.id === cur.id) { el.src = d.preview; el.play().catch(() => {}); }
        else setNotice({ text: "Extrait indisponible pour ce titre." });
      });
    }
    a.volume = muted ? 0 : volume;
    previewRef.current = true; setPreview(true);
    setCurrent(t);
    setNotice((n) => (n?.reconnect ? n : null));
    setPos({ position: 0, duration: 30000, at: Date.now() });
    a.src = t.preview;
    a.play().catch((e) => { if ((e as Error).name === "NotAllowedError") setNotice({ text: "Le navigateur a bloqué la lecture : clique sur ▶ dans la barre du bas." }); });
  }, [togglePlay, volume, muted]);

  // Arrête l'écoute, même si la lecture vient juste d'être demandée et que l'état « en lecture » n'est pas encore remonté.
  const pause = useCallback(() => {
    if (previewRef.current) audioRef.current?.pause();
    else if (modeRef.current === "sdk") { sdk.player?.pause(); setPlaying(false); }
    else if (modeRef.current === "embed" && playingRef.current) embed.ctrl?.togglePlay();
  }, []);

  const elapsed = scrub ?? Math.min(pos.duration, pos.position + (playing ? Date.now() - pos.at : 0));

  const commitSeek = (ms: number) => {
    setScrub(null);
    if (previewRef.current) { if (audioRef.current) audioRef.current.currentTime = ms / 1000; }
    else sdk.player?.seek(ms);
    setPos((p) => ({ ...p, position: ms, at: Date.now() }));
  };

  const changeVolume = (v: number) => {
    setVolume(v); setMuted(false);
    sdk.player?.setVolume(v);
    if (audioRef.current) audioRef.current.volume = v;
    storeVolume(v);
  };
  const toggleMute = () => {
    const m = !muted;
    setMuted(m);
    sdk.player?.setVolume(m ? 0 : volume || 0.5);
    if (audioRef.current) audioRef.current.volume = m ? 0 : volume || 0.5;
    if (!m && volume === 0) { setVolume(0.5); storeVolume(0.5); }
  };
  const shownVol = muted ? 0 : volume;

  return (
    <PlayerContext.Provider value={{ current, playing, preview, play, playPreview, pause, setNav }}>
      {children}
      {enabled && (
        <div className={`player-bar ${current || notice ? "open" : ""}`} onPointerUp={releaseFocus}>
          {notice && (
            <div className="player-notice">
              <span>{notice.text}</span>
              {notice.reconnect && <a className="btn ghost" href="/api/auth/login">Reconnecter Spotify</a>}
              <button className="btn ghost" onClick={() => setNotice(null)} aria-label="Fermer">✕</button>
            </div>
          )}
          {(mode !== "embed" || preview) && current && (
            <div className="player-inner sdk">
              <div className="np">
                {current.image ? <img className="cover" src={current.image} alt="" /> : <span className="cover" />}
                <div className="track-text">
                  <div className="track-name">{current.name}</div>
                  <div className="track-artist">{current.artist}{preview && <span className="preview-tag" title="Extrait Deezer de 30 secondes">extrait 30 s</span>}</div>
                </div>
              </div>
              <div className="controls">
                <div className="buttons">
                  {nav && <button className="ctrl" onClick={() => nav.go(current.id, -1)} disabled={!nav.has(current.id, -1)} aria-label="Titre précédent" title="Titre précédent">⏮</button>}
                  <button className="ctrl main" onClick={togglePlay} disabled={mode !== "sdk" && !preview} aria-label={playing ? "Pause" : "Lecture"}>
                    {mode === "loading" && !preview ? "…" : playing ? "❚❚" : "▶"}
                  </button>
                  {nav && <button className="ctrl" onClick={() => nav.go(current.id, 1)} disabled={!nav.has(current.id, 1)} aria-label="Titre suivant" title="Titre suivant">⏭</button>}
                </div>
                <div className="progress-row">
                  <span className="time">{fmtTime(elapsed)}</span>
                  <input className="slider progress" type="range" min={0} max={pos.duration || 1} step={1000} value={Math.min(elapsed, pos.duration || 1)}
                    disabled={!pos.duration} aria-label="Position dans le titre"
                    style={{ "--pct": `${pos.duration ? (elapsed / pos.duration) * 100 : 0}%` } as React.CSSProperties}
                    onChange={(e) => setScrub(Number(e.target.value))}
                    onPointerUp={(e) => commitSeek(Number((e.target as HTMLInputElement).value))}
                    onKeyUp={(e) => commitSeek(Number((e.target as HTMLInputElement).value))} />
                  <span className="time">{fmtTime(pos.duration)}</span>
                </div>
              </div>
              <div className="np-right">
                <button className="ctrl" onClick={toggleMute} aria-label={shownVol === 0 ? "Remettre le son" : "Couper le son"}>
                  {shownVol === 0 ? "🔇" : shownVol < 0.5 ? "🔉" : "🔊"}
                </button>
                <input className="slider volume" type="range" min={0} max={1} step={0.01} value={shownVol} aria-label="Volume"
                  style={{ "--pct": `${shownVol * 100}%` } as React.CSSProperties}
                  onChange={(e) => changeVolume(Number(e.target.value))} />
                {!current.id.startsWith("dz:") && <a className="track-open" style={{ opacity: 1 }} href={appUri(current.url)} title="Ouvrir dans l'application Spotify">↗</a>}
              </div>
            </div>
          )}
          <div className="player-inner embed" ref={embedHolder} style={{ display: mode === "embed" && !preview ? "block" : "none" }} />
        </div>
      )}
    </PlayerContext.Provider>
  );
}

export function PlayableTrack({ t, list, rank, onRemove, onAdd }: { t: TasteTrack; list: TasteTrack[]; rank?: number; onRemove?: () => void; onAdd?: () => void }) {
  const { current, playing, play, playPreview } = usePlayer();
  const isCurrent = current?.id === t.id;
  // Clic = extrait Deezer de 30 s (accueil, coups de cœur) ; sans extrait trouvé, le titre complet Spotify.
  const listen = async () => {
    const p = await findPreview(t);
    if (p) playPreview({ ...t, preview: p.preview, dz: p.dz } as TasteTrack);
    else play(t, list);
  };
  return (
    <div className={`track ${rank ? "" : "no-rank"} ${isCurrent ? "active" : ""}`} onClick={listen} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); listen(); } }}>
      {rank !== undefined && (
        <span className="track-rank">
          <span className="rank-num">{isCurrent && playing ? <span className="eq"><i /><i /><i /></span> : rank}</span>
          <span className="rank-play">{isCurrent && playing ? "❚❚" : "▶"}</span>
        </span>
      )}
      <span className="cover-wrap">
        {t.image ? <img className="cover" src={t.image} alt="" /> : <span className="cover" />}
        {rank === undefined && <span className="cover-play">{isCurrent && playing ? "❚❚" : "▶"}</span>}
      </span>
      <span className="track-text">
        <div className="track-name">{t.name}</div>
        <div className="track-artist">{t.artist}</div>
      </span>
      <span className="track-actions">
        {onAdd && (
          <button className="track-open track-add" title="Ajouter à une playlist…" aria-label={`Ajouter ${t.name} à une playlist`}
            onClick={(e) => { e.stopPropagation(); onAdd(); }}>＋</button>
        )}
        <a className="track-open" href={appUri(t.url)} title="Ouvrir dans l'application Spotify"
          onClick={(e) => e.stopPropagation()}>↗</a>
        {onRemove && (
          <button className="track-open track-remove" title="Retirer des coups de cœur" aria-label={`Retirer ${t.name} des coups de cœur`}
            onClick={(e) => { e.stopPropagation(); onRemove(); }}>✕</button>
        )}
      </span>
    </div>
  );
}
