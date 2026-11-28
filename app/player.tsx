"use client";
// Lecteur intégré au site.
// - Mode principal : Web Playback SDK de Spotify → titres complets (compte Premium requis).
//   Le site devient un « appareil » Spotify Connect nommé « Spotify Reco ».
// - Secours : si le SDK n'est pas disponible (compte gratuit, navigateur incompatible…),
//   lecteur officiel intégré (iframe) qui ne joue que des extraits de 30 s.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { TasteTrack } from "@/lib/taste";

/* ---------- Types minimaux des deux API Spotify ---------- */
type SdkState = {
  paused: boolean; position: number; duration: number;
  track_window: { current_track: { id: string | null; uri: string; name: string; artists: { name: string }[]; album: { images: { url: string }[] } } };
};
type SdkPlayer = {
  connect: () => Promise<boolean>; disconnect: () => void; activateElement: () => Promise<void>;
  togglePlay: () => Promise<void>; seek: (ms: number) => Promise<void>; getCurrentState: () => Promise<SdkState | null>;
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

function loadScript(src: string) {
  const s = document.createElement("script");
  s.src = src; s.async = true;
  document.body.appendChild(s);
}

async function getToken(): Promise<string> {
  const r = await fetch("/api/player/token", { cache: "no-store" });
  if (!r.ok) throw new Error("non connecté");
  return (await r.json()).access_token;
}

const fmtTime = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/* ---------- Contexte partagé par les lignes de titres ---------- */
type Mode = "loading" | "sdk" | "embed";
type Ctx = { current: TasteTrack | null; playing: boolean; play: (t: TasteTrack, list: TasteTrack[]) => void };
const PlayerContext = createContext<Ctx>({ current: null, playing: false, play: () => {} });
export const usePlayer = () => useContext(PlayerContext);

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const [mode, setMode] = useState<Mode>("loading");
  const [notice, setNotice] = useState<{ text: string; reconnect?: boolean } | null>(null);
  const [current, setCurrent] = useState<TasteTrack | null>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState({ position: 0, duration: 0, at: 0 });
  const [, tick] = useState(0);

  const modeRef = useRef<Mode>("loading");
  const sdk = useRef<SdkPlayer | null>(null);
  const deviceId = useRef<string | null>(null);
  const queue = useRef<TasteTrack[]>([]);
  const pending = useRef<TasteTrack | null>(null);
  const embedHolder = useRef<HTMLDivElement>(null);
  const embed = useRef<EmbedController | null>(null);

  const switchMode = (m: Mode) => { modeRef.current = m; setMode(m); };

  /* --- Secours : lecteur iframe (extraits) --- */
  const startEmbed = useCallback((first?: TasteTrack | null) => {
    if (modeRef.current === "embed") return;
    switchMode("embed");
    const init = (api: EmbedApi) => {
      if (!embedHolder.current || embed.current) return;
      const el = document.createElement("div");
      embedHolder.current.appendChild(el);
      const uri = `spotify:track:${(first ?? pending.current)?.id ?? "4uLU6hMCjMI75M1A2tKUQC"}`;
      api.createController(el, { uri, width: "100%", height: 80 }, (c) => {
        embed.current = c;
        c.addListener("playback_update", (e) => setPlaying(!e.data.isPaused));
        const p = first ?? pending.current;
        if (p) { c.loadUri(`spotify:track:${p.id}`); c.play(); pending.current = null; }
      });
    };
    window.onSpotifyIframeApiReady = init;
    loadScript("https://open.spotify.com/embed/iframe-api/v1");
  }, []);

  /* --- Lecture d'un titre sur l'appareil « Spotify Reco » --- */
  const playOnSdk = useCallback(async (t: TasteTrack) => {
    try {
      const token = await getToken();
      const res = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${deviceId.current}`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ uris: [`spotify:track:${t.id}`] }),
      });
      if (res.status === 401 || res.status === 403) {
        setNotice({ text: "Spotify demande une nouvelle autorisation pour lire les titres en entier.", reconnect: true });
        startEmbed(t);
      } else if (!res.ok && res.status !== 202) {
        setNotice({ text: `Lecture impossible (${res.status}). Réessaie dans un instant.` });
      }
    } catch {
      setNotice({ text: "Lecture impossible : connexion à Spotify perdue.", reconnect: true });
    }
  }, [startEmbed]);

  /* --- Démarrage du SDK au chargement de la page --- */
  useEffect(() => {
    let player: SdkPlayer | null = null;
    const fail = (text: string, reconnect = false) => { setNotice({ text, reconnect }); startEmbed(); };
    // Sans réponse du SDK au bout de 15 s, on bascule sur les extraits.
    const timeout = setTimeout(() => { if (modeRef.current === "loading") fail("Le lecteur Spotify n'a pas pu démarrer : lecture d'extraits de 30 s."); }, 15000);

    window.onSpotifyWebPlaybackSDKReady = () => {
      if (!window.Spotify) return;
      player = new window.Spotify.Player({ name: "Spotify Reco", getOAuthToken: (cb) => { getToken().then(cb).catch(() => {}); }, volume: 0.7 });
      sdk.current = player;
      player.addListener("ready", (({ device_id }: { device_id: string }) => {
        clearTimeout(timeout);
        deviceId.current = device_id;
        switchMode("sdk");
        if (pending.current) { const p = pending.current; pending.current = null; playOnSdk(p); }
      }) as (a: never) => void);
      player.addListener("not_ready", (() => { deviceId.current = null; }) as (a: never) => void);
      player.addListener("initialization_error", (() => { clearTimeout(timeout); fail("Ton navigateur ne permet pas la lecture complète : lecture d'extraits de 30 s."); }) as (a: never) => void);
      player.addListener("authentication_error", (() => { clearTimeout(timeout); fail("Reconnecte Spotify pour écouter les titres en entier (extraits de 30 s en attendant).", true); }) as (a: never) => void);
      player.addListener("account_error", (() => { clearTimeout(timeout); fail("La lecture complète demande un compte Spotify Premium : lecture d'extraits de 30 s."); }) as (a: never) => void);
      player.addListener("autoplay_failed", (() => { setNotice({ text: "Le navigateur a bloqué la lecture : clique sur ▶ dans la barre du bas." }); }) as (a: never) => void);
      player.addListener("player_state_changed", ((s: SdkState | null) => {
        if (!s) return;
        setPlaying(!s.paused);
        setPos({ position: s.position, duration: s.duration, at: Date.now() });
      }) as (a: never) => void);
      player.connect();
    };
    loadScript("https://sdk.scdn.co/spotify-player.js");

    return () => { clearTimeout(timeout); player?.disconnect(); };
  }, [playOnSdk, startEmbed]);

  // Fait avancer la barre de progression pendant la lecture.
  useEffect(() => {
    if (!playing || mode !== "sdk") return;
    const id = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(id);
  }, [playing, mode]);

  const play = useCallback((t: TasteTrack, list: TasteTrack[]) => {
    queue.current = list;
    if (current?.id === t.id) { // re-clic sur le titre en cours = pause / lecture
      if (modeRef.current === "sdk") sdk.current?.togglePlay();
      else embed.current?.togglePlay();
      return;
    }
    setCurrent(t);
    setNotice((n) => (n?.reconnect ? n : null));
    setPos({ position: 0, duration: 0, at: Date.now() });
    if (modeRef.current === "sdk") {
      sdk.current?.activateElement(); // le clic est un geste utilisateur : autorise le son
      playOnSdk(t);
    } else if (modeRef.current === "embed" && embed.current) {
      embed.current.loadUri(`spotify:track:${t.id}`); embed.current.play();
    } else {
      pending.current = t; // le lecteur démarre encore : on jouera le titre dès qu'il est prêt
    }
  }, [current, playOnSdk]);

  const step = (dir: 1 | -1) => {
    const list = queue.current;
    const i = list.findIndex((x) => x.id === current?.id);
    const next = list[i + dir];
    if (next) play(next, list);
  };

  const elapsed = Math.min(pos.duration, pos.position + (playing ? Date.now() - pos.at : 0));
  const pct = pos.duration ? (elapsed / pos.duration) * 100 : 0;
  const idx = queue.current.findIndex((x) => x.id === current?.id);

  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!pos.duration) return;
    const r = e.currentTarget.getBoundingClientRect();
    const ms = Math.round(((e.clientX - r.left) / r.width) * pos.duration);
    sdk.current?.seek(ms);
    setPos({ position: ms, duration: pos.duration, at: Date.now() });
  };

  return (
    <PlayerContext.Provider value={{ current, playing, play }}>
      {children}
      <div className={`player-bar ${current || notice ? "open" : ""}`}>
        {notice && (
          <div className="player-notice">
            <span>{notice.text}</span>
            {notice.reconnect && <a className="btn ghost" href="/api/auth/login">Reconnecter Spotify</a>}
            <button className="btn ghost" onClick={() => setNotice(null)} aria-label="Fermer">✕</button>
          </div>
        )}
        {mode !== "embed" && current && (
          <div className="player-inner sdk">
            <div className="np">
              {current.image ? <img className="cover" src={current.image} alt="" /> : <span className="cover" />}
              <div className="track-text">
                <div className="track-name">{current.name}</div>
                <div className="track-artist">{current.artist}</div>
              </div>
            </div>
            <div className="controls">
              <div className="buttons">
                <button className="ctrl" onClick={() => step(-1)} disabled={idx <= 0} aria-label="Précédent">⏮</button>
                <button className="ctrl main" onClick={() => (mode === "sdk" ? sdk.current?.togglePlay() : null)} aria-label={playing ? "Pause" : "Lecture"}>
                  {mode === "loading" ? "…" : playing ? "❚❚" : "▶"}
                </button>
                <button className="ctrl" onClick={() => step(1)} disabled={idx < 0 || idx >= queue.current.length - 1} aria-label="Suivant">⏭</button>
              </div>
              <div className="progress-row">
                <span className="time">{fmtTime(elapsed)}</span>
                <div className="progress" onClick={seek}><div className="progress-fill" style={{ width: `${pct}%` }} /></div>
                <span className="time">{fmtTime(pos.duration)}</span>
              </div>
            </div>
            <div className="np-right">
              <a className="track-open" style={{ opacity: 1 }} href={current.url} target="_blank" rel="noreferrer" title="Ouvrir dans Spotify">↗</a>
            </div>
          </div>
        )}
        <div className="player-inner embed" ref={embedHolder} style={{ display: mode === "embed" ? "block" : "none" }} />
      </div>
    </PlayerContext.Provider>
  );
}

export function PlayableTrack({ t, list, rank }: { t: TasteTrack; list: TasteTrack[]; rank?: number }) {
  const { current, playing, play } = usePlayer();
  const isCurrent = current?.id === t.id;
  return (
    <div className={`track ${rank ? "" : "no-rank"} ${isCurrent ? "active" : ""}`} onClick={() => play(t, list)} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); play(t, list); } }}>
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
      <a className="track-open" href={t.url} target="_blank" rel="noreferrer" title="Ouvrir dans Spotify"
        onClick={(e) => e.stopPropagation()}>↗</a>
    </div>
  );
}
