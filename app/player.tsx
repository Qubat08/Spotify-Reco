"use client";
// Lecteur intégré : clic sur un titre → lecture dans une barre en bas de page (lecteur officiel Spotify).
// Connecté à Spotify dans le navigateur : titre complet. Sinon : extrait de 30 s.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { TasteTrack } from "@/lib/taste";

type Controller = { loadUri: (uri: string) => void; play: () => void; togglePlay: () => void; destroy?: () => void;
  addListener: (e: string, cb: (ev: { data: { isPaused: boolean; position: number; duration: number } }) => void) => void };
type IFrameAPI = { createController: (el: HTMLElement, opts: { uri: string; width: string; height: number }, cb: (c: Controller) => void) => void };

declare global {
  interface Window { onSpotifyIframeApiReady?: (api: IFrameAPI) => void; __spotifyIframeApi?: Promise<IFrameAPI> }
}

function loadApi(): Promise<IFrameAPI> {
  if (!window.__spotifyIframeApi) {
    window.__spotifyIframeApi = new Promise((resolve) => {
      window.onSpotifyIframeApiReady = resolve;
      const s = document.createElement("script");
      s.src = "https://open.spotify.com/embed/iframe-api/v1";
      s.async = true;
      document.body.appendChild(s);
    });
  }
  return window.__spotifyIframeApi;
}

type Ctx = { current: TasteTrack | null; playing: boolean; play: (t: TasteTrack) => void };
const PlayerContext = createContext<Ctx>({ current: null, playing: false, play: () => {} });
export const usePlayer = () => useContext(PlayerContext);

export function PlayerProvider({ children }: { children: React.ReactNode }) {
  const [current, setCurrent] = useState<TasteTrack | null>(null);
  const [playing, setPlaying] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const controller = useRef<Controller | null>(null);
  const pending = useRef<string | null>(null);

  // Prépare le lecteur dès l'arrivée sur la page pour que le premier clic soit rapide.
  useEffect(() => {
    let cancelled = false;
    loadApi().then((api) => {
      if (cancelled || !holder.current || controller.current) return;
      const el = document.createElement("div");
      holder.current.appendChild(el);
      api.createController(el, { uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC", width: "100%", height: 80 }, (c) => {
        controller.current = c;
        c.addListener("playback_update", (e) => setPlaying(!e.data.isPaused));
        if (pending.current) { c.loadUri(pending.current); c.play(); pending.current = null; }
      });
    });
    return () => { cancelled = true; };
  }, []);

  const play = useCallback((t: TasteTrack) => {
    if (current?.id === t.id && controller.current) { controller.current.togglePlay(); return; }
    setCurrent(t);
    const uri = `spotify:track:${t.id}`;
    if (controller.current) { controller.current.loadUri(uri); controller.current.play(); }
    else pending.current = uri;
  }, [current]);

  return (
    <PlayerContext.Provider value={{ current, playing, play }}>
      {children}
      <div className={`player-bar ${current ? "open" : ""}`}>
        <div className="player-inner" ref={holder} />
      </div>
    </PlayerContext.Provider>
  );
}

export function PlayableTrack({ t, rank }: { t: TasteTrack; rank?: number }) {
  const { current, playing, play } = usePlayer();
  const isCurrent = current?.id === t.id;
  return (
    <div className={`track ${rank ? "" : "no-rank"} ${isCurrent ? "active" : ""}`} onClick={() => play(t)} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); play(t); } }}>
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
