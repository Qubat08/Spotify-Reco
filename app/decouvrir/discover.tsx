"use client";
// Boucle de découverte : une carte à la fois, « j'aime / j'aime pas / passer ».
// Chaque carte joue l'extrait Deezer de 30 s (aucun appel Spotify) ; « Écouter en entier », « J'aime » et
// l'ajout à une playlist cherchent le titre sur Spotify à ce moment-là. Introuvable → carte écartée.
// Lecture automatique des cartes : désactivable (réglage gardé dans le navigateur).
// Deux modes : « Pour toi » (tes goûts en général) ou un style précis (pastille ou texte libre).
import { useCallback, useEffect, useRef, useState } from "react";
import type { Reco } from "@/lib/reco";
import { usePlayer, PlayableTrack } from "../player";
import { appUri } from "@/lib/links";
import Picker, { addTo, type AddFrom, loadLastTarget, resultText, type AddResult, type LastTarget } from "./picker";

const STYLE_KEY = "spotifyReco.style";
const CUSTOM_KEY = "spotifyReco.customStyles";
const PLAYLIST_KEY = "spotifyReco.playlist"; // mode « Enrichis ma playlist » : { id, name }
const AUTOPLAY_KEY = "spotifyReco.autoplay"; // "0" = ne pas lancer l'écoute de chaque nouvelle carte
const isDeezerOnly = (r: Reco) => r.id.startsWith("dz:");
// Mode « par artiste » : le style vaut « artiste:<nom> » (voir lib/reco.ts).
const ARTIST_PREFIX = "artiste:";
const artistName = (s: string | null) => (s && s.toLowerCase().startsWith(ARTIST_PREFIX) ? s.slice(ARTIST_PREFIX.length).trim() : null);
const styleLabel = (s: string) => { const a = artistName(s); return a ? `🎤 ${a}` : s; };
const sameCard = (a: { id: string; dz?: number } | null, b: Reco) => !!a && (a.id === b.id || (!!b.dz && a.dz === b.dz));
type Pl = { id: string; name: string };
const load = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
// Logs de debug dans la console du navigateur (F12). Pour les couper : localStorage.setItem("spotifyReco.debug", "0").
const dlog = (...a: unknown[]) => { try { if (localStorage.getItem("spotifyReco.debug") === "0") return; } catch { /* ignoré */ } console.info("%c[Découvrir]", "color:#1db954;font-weight:bold", ...a); };
// fetch + JSON avec logs (adresse, statut HTTP, durée, réponse résumée).
async function apiJson(url: string, init?: RequestInit) {
  const t0 = performance.now();
  dlog(`→ ${init?.method ?? "GET"} ${url}`);
  let res: Response;
  try { res = await fetch(url, init); }
  catch (e) { console.error("[Découvrir] requête impossible", url, e); throw e; }
  const d = await res.json().catch((e) => { console.error("[Découvrir] réponse non JSON", url, res.status, e); throw e; });
  const ms = Math.round(performance.now() - t0);
  const summary = d.reco ? `« ${d.reco.artist} — ${d.reco.name} » (${d.reco.why})` : d.retryAfter ? `pause ${d.retryAfter} s` : d.error ? `erreur : ${d.error}` : d.reco === null ? "aucun titre" : "ok";
  (res.ok ? dlog : console.warn)(`← ${res.status} ${url} en ${ms} ms : ${summary}${d.source ? ` [source : ${d.source}]` : ""}`, d);
  return d;
}
const save = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* stockage indisponible */ } };

type Props = {
  initialLikes: Reco[];
  styles: string[];             // pastilles proposées (tes styles d'abord, styles bannis retirés)
  initialStyle: string | null;  // ?style=… dans l'adresse
  initialPlaylist: string | null; // ?playlist=… dans l'adresse
  pausedUntil: number;          // fin de la pause imposée par Spotify (0 si aucune)
};

export default function Discover({ initialLikes, styles, initialStyle, initialPlaylist, pausedUntil }: Props) {
  const { current, playing, play, playPreview, pause: pausePlayer } = usePlayer();
  const [autoplay, setAutoplay] = useState(true);
  const autoplayRef = useRef(true);
  autoplayRef.current = autoplay;
  const [flash, setFlash] = useState<string | null>(null); // message bref au-dessus de la carte (titre introuvable…)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showFlash = (m: string) => { setFlash(m); if (flashTimer.current) clearTimeout(flashTimer.current); flashTimer.current = setTimeout(() => setFlash(null), 6000); };
  const [style, setStyle] = useState<string | null>(initialStyle);
  const [custom, setCustom] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [searchKind, setSearchKind] = useState<"style" | "artist">("style");
  const [tagCheck, setTagCheck] = useState<{ busy: boolean; msg: string | null; similar: string[] }>({ busy: false, msg: null, similar: [] });
  const [reco, setReco] = useState<Reco | null>(null);
  const recoRef = useRef<Reco | null>(null);
  recoRef.current = reco;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [anim, setAnim] = useState<"" | "out-left" | "out-right" | "out-down" | "in">("in");
  const [likes, setLikes] = useState<Reco[]>(initialLikes);
  const [sessionLikes, setSessionLikes] = useState(0);
  // Ajout à une playlist / aux titres likés
  const [lastTarget, setLastTarget] = useState<LastTarget | null>(null);
  const [picker, setPicker] = useState<{ tracks?: Reco[]; title: string } | null>(null);
  const [addState, setAddState] = useState<{ busy: boolean; msg: string | null; url: string | null; reconnect?: boolean }>({ busy: false, msg: null, url: null });
  const currentRef = useRef<{ id: string; dz?: number } | null>(null);
  currentRef.current = current as { id: string; dz?: number } | null;
  const pickerOpen = useRef(false);
  pickerOpen.current = !!picker;
  const interacted = useRef(false); // le navigateur n'autorise le son qu'après un premier clic
  const busy = useRef(false);
  const styleRef = useRef(style);
  styleRef.current = style;
  // Mode « Enrichis ma playlist » (prioritaire sur le style)
  const [playlist, setPlaylist] = useState<Pl | null>(null);
  const playlistRef = useRef<Pl | null>(null);
  playlistRef.current = playlist;
  const [myPlaylists, setMyPlaylists] = useState<Pl[] | null>(null);
  const [plMenu, setPlMenu] = useState<{ open: boolean; busy: boolean; error: string | null }>({ open: false, busy: false, error: null });
  const [cardMsg, setCardMsg] = useState<string | null>(null);
  const requestId = useRef(0); // ignore les réponses d'un style qu'on vient de quitter
  const [undo, setUndo] = useState<{ t: Reco; index: number; fromPlaylist: boolean } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Écoute par défaut d'une carte : l'extrait Deezer (sinon le titre Spotify s'il est déjà connu).
  const listenTo = useCallback((r: Reco) => {
    if (r.preview) playPreview(r);
    else if (!isDeezerOnly(r)) play(r, [r]);
  }, [play, playPreview]);

  const show = useCallback((r: Reco | null) => {
    setReco(r);
    setAnim("in");
    if (r && interacted.current && autoplayRef.current) listenTo(r);
  }, [listenTo]);

  // Spotify demande une pause (trop de requêtes) : compte à rebours puis nouvel essai automatique.
  const [pause, setPause] = useState<number | null>(null);
  // Chargement long (le serveur respecte le budget d'appels Spotify) : message adapté.
  const [slow, setSlow] = useState(false);
  useEffect(() => { if (!loading) { setSlow(false); return; } const t = setTimeout(() => setSlow(true), 3000); return () => clearTimeout(t); }, [loading]);
  const [longPause, setLongPause] = useState<number>(pausedUntil > Date.now() ? pausedUntil : 0); // heure de fin
  const retryRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const loadRef = useRef<(s: string | null) => void>(() => {});
  const waitAndRetry = useCallback((seconds: number) => {
    if (retryRef.current) clearInterval(retryRef.current);
    // Longue pause (plus d'une minute) : on l'annonce et on ne réessaie pas tout seul.
    if (seconds > 60) { setLongPause(Date.now() + seconds * 1000); setPause(null); setLoading(false); setReco(null); return; }
    let left = Math.max(2, Math.ceil(seconds));
    setPause(left); setLoading(false); setReco(null);
    retryRef.current = setInterval(() => {
      left -= 1;
      if (left <= 0) { clearInterval(retryRef.current!); retryRef.current = null; setPause(null); loadRef.current(styleRef.current); }
      else setPause(left);
    }, 1000);
  }, []);

  const loadFirst = useCallback((s: string | null) => {
    if (longPause > Date.now()) { dlog(`pause Spotify jusqu'à ${new Date(longPause).toLocaleTimeString()} : aucune demande`); setLoading(false); return; } // aucune demande pendant la pause
    const id = ++requestId.current;
    if (retryRef.current) { clearInterval(retryRef.current); retryRef.current = null; setPause(null); }
    // Nouveau style / playlist : la carte affichée disparaît, son écoute aussi.
    if (recoRef.current && sameCard(currentRef.current, recoRef.current)) pausePlayer();
    setLoading(true); setError(null); setReco(null);
    const pl = playlistRef.current;
    apiJson(`/api/reco/next${pl ? `?playlist=${encodeURIComponent(pl.id)}` : s ? `?style=${encodeURIComponent(s)}` : ""}`).then((d) => {
      if (id !== requestId.current) return;
      if (pl && d.playlistName && d.playlistName !== pl.name) { const p = { id: pl.id, name: d.playlistName }; setPlaylist(p); playlistRef.current = p; save(PLAYLIST_KEY, JSON.stringify(p)); }
      if (d.retryAfter) waitAndRetry(d.retryAfter);
      else if (d.error) setError(d.error); else show(d.reco);
    }).catch((e) => { console.error("[Découvrir] chargement impossible", e); if (id === requestId.current) setError("Impossible de charger les découvertes."); })
      .finally(() => { if (id === requestId.current) setLoading(false); });
  }, [show, waitAndRetry, longPause, pausePlayer]);
  loadRef.current = loadFirst;

  // Au premier affichage : style de l'adresse, sinon le dernier choisi.
  const started = useRef(false); // React peut lancer cet effet deux fois : un seul chargement (sinon un titre est « gaspillé »)
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    try { setCustom(JSON.parse(load(CUSTOM_KEY) ?? "[]")); } catch { /* ignoré */ }
    if (load(AUTOPLAY_KEY) === "0") { setAutoplay(false); autoplayRef.current = false; }
    // Playlist de l'adresse (ou la dernière enrichie si aucun style n'est demandé)
    let savedPl: Pl | null = null;
    try { savedPl = JSON.parse(load(PLAYLIST_KEY) ?? "null"); } catch { /* ignoré */ }
    const pl = initialPlaylist ? { id: initialPlaylist, name: savedPl?.id === initialPlaylist ? savedPl.name : "ta playlist" }
      : !initialStyle && savedPl?.id ? savedPl : null;
    if (pl) { setPlaylist(pl); playlistRef.current = pl; }
    const s = pl ? null : initialStyle ?? load(STYLE_KEY);
    dlog(`démarrage : ${pl ? `playlist « ${pl.name} » (${pl.id})` : `style=${s || "(pour toi)"}`}, coups de cœur=${initialLikes.length}, pause Spotify=${pausedUntil > Date.now() ? new Date(pausedUntil).toLocaleTimeString() : "aucune"}`);
    setStyle(s || null);
    loadFirst(s || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chooseStyle = (s: string | null) => {
    if (s === style && !playlistRef.current) return;
    if (playlistRef.current) { setPlaylist(null); playlistRef.current = null; save(PLAYLIST_KEY, null); }
    setCardMsg(null);
    setStyle(s);
    save(STYLE_KEY, s);
    const url = s ? `/decouvrir?style=${encodeURIComponent(s)}` : "/decouvrir";
    window.history.replaceState(null, "", url);
    setTagCheck({ busy: false, msg: null, similar: [] });
    loadFirst(s);
  };

  // Mode « Enrichis ma playlist » : liste de tes playlists (cache serveur 1 h, en général 0 appel Spotify).
  async function openPlaylists() {
    setPlMenu({ open: true, busy: !myPlaylists, error: null });
    if (myPlaylists) return;
    try {
      const d = await apiJson("/api/reco/targets");
      if (d.error) { setPlMenu({ open: true, busy: false, error: d.error }); return; }
      setMyPlaylists((d.targets as { id: string; name: string; kind: string }[]).filter((t) => t.kind === "playlist").map((t) => ({ id: t.id, name: t.name })));
      setPlMenu({ open: true, busy: false, error: null });
    } catch { setPlMenu({ open: true, busy: false, error: "Impossible de charger tes playlists." }); }
  }

  const choosePlaylist = (p: Pl) => {
    setPlMenu({ open: false, busy: false, error: null });
    setCardMsg(null);
    if (playlistRef.current?.id === p.id) return;
    setPlaylist(p); playlistRef.current = p;
    save(PLAYLIST_KEY, JSON.stringify(p));
    setStyle(null); save(STYLE_KEY, null);
    window.history.replaceState(null, "", `/decouvrir?playlist=${encodeURIComponent(p.id)}`);
    dlog(`mode playlist : « ${p.name} » (${p.id})`);
    loadFirst(null);
  };

  // Ajout direct du titre affiché à la playlist enrichie.
  const addFrom = (): AddFrom => ({ style: styleRef.current, playlist: playlistRef.current?.id, playlistName: playlistRef.current?.name });

  async function addToCurrentPlaylist() {
    const pl = playlistRef.current;
    if (!reco || !pl) return;
    const t = await ensureSpotify(reco);
    if (!t) return;
    setCardMsg("Ajout…");
    try { const r = await addTo({ id: pl.id }, [t], addFrom()); setLastTarget(r.target); setCardMsg(resultText(r)); }
    catch (e) { setCardMsg(`Erreur : ${(e as Error).message}`); }
  }

  async function submitTyped(e: React.FormEvent) {
    e.preventDefault();
    const q = typed.trim();
    if (!q) return;
    setTagCheck({ busy: true, msg: null, similar: [] });
    if (searchKind === "artist") {
      try {
        const r = await apiJson(`/api/reco/artist?q=${encodeURIComponent(q)}`);
        const others = ((r.others ?? []) as string[]).map((n) => `${ARTIST_PREFIX}${n}`);
        if (!r.ok) { setTagCheck({ busy: false, msg: `Artiste introuvable sur Deezer : « ${q} ».`, similar: others }); return; }
        const key = `${ARTIST_PREFIX}${r.name}`;
        const next = [key, ...custom.filter((c) => c.toLowerCase() !== key.toLowerCase())].slice(0, 8);
        setCustom(next); save(CUSTOM_KEY, JSON.stringify(next));
        setTyped("");
        chooseStyle(key);
      } catch (e) {
        console.error("[Découvrir] recherche d'artiste impossible", e);
        setTagCheck({ busy: false, msg: "Recherche impossible, réessaie.", similar: [] });
      }
      return;
    }
    try {
      const r = await apiJson(`/api/reco/tag?q=${encodeURIComponent(q)}`);
      if (!r.ok) { setTagCheck({ busy: false, msg: `Style introuvable sur Deezer : « ${q} ».`, similar: r.similar ?? [] }); return; }
      const name = q.toLowerCase();
      const next = [name, ...custom.filter((c) => c !== name)].slice(0, 6);
      setCustom(next); save(CUSTOM_KEY, JSON.stringify(next));
      setTyped("");
      chooseStyle(name);
    } catch (e) {
      console.error("[Découvrir] vérification du style impossible", e);
      setTagCheck({ busy: false, msg: "Vérification impossible, réessaie.", similar: [] });
    }
  }

  const removeCustom = (c: string) => {
    const next = custom.filter((x) => x !== c);
    setCustom(next); save(CUSTOM_KEY, JSON.stringify(next));
    if (style === c) chooseStyle(null);
  };

  const answer = useCallback(async (liked: boolean | null, track?: Reco) => {
    const reco = track ?? recoRef.current;
    if (!reco || busy.current) return;
    busy.current = true;
    interacted.current = true;
    const id = requestId.current;
    setCardMsg(null);
    setAnim(liked === true ? "out-right" : liked === false ? "out-left" : "out-down");
    // On arrête l'écoute de la carte qu'on quitte (avec la lecture auto, la carte suivante prend le relais ;
    // sinon l'ancien extrait continuait quand la suivante n'en avait pas, ou pendant une pause Spotify).
    const wasCurrent = sameCard(currentRef.current, reco);
    if (wasCurrent) pausePlayer();
    if (liked) { setLikes((l) => [reco, ...l.filter((x) => x.id !== reco.id)]); setSessionLikes((n) => n + 1); }
    const wait = new Promise((r) => setTimeout(r, 260));
    try {
      if (liked === true) {
        // « J'aime » : la carte suivante n'attend pas la recherche Spotify du titre aimé (jusqu'à quelques
        // secondes quand le budget d'appels Spotify est serré). Les deux demandes partent en même temps ;
        // le résultat du « J'aime » arrive ensuite en arrière-plan.
        const pl = playlistRef.current; const s = styleRef.current;
        const undoLike = (msg: string) => { setLikes((l) => l.filter((x) => x.id !== reco.id)); setSessionLikes((n) => Math.max(0, n - 1)); showFlash(msg); };
        apiJson("/api/reco/feedback", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ track: reco, liked, style: s, playlist: pl?.id, playlistName: pl?.name, next: false }) })
          .then((res) => {
            if (res.notFound) undoLike(`« ${reco.name} » est introuvable sur Spotify : je l'ai écarté.`);
            else if (res.keep) undoLike(`« ${reco.name} » n'a pas été aimé : ${res.retryAfter ? "Spotify demande une pause. Réessaie plus tard." : res.error ?? "réessaie plus tard."}`);
            else if (res.error) undoLike(`« ${reco.name} » n'a pas été aimé : ${res.error}`);
            else if (res.liked) { const t = res.liked as Reco; setLikes((l) => [t, ...l.filter((x) => x.id !== reco.id && x.id !== t.id)]); }
          })
          .catch(() => undoLike(`« ${reco.name} » n'a pas été aimé : connexion perdue.`));
        const [d] = await Promise.all([
          apiJson(`/api/reco/next${pl ? `?playlist=${encodeURIComponent(pl.id)}` : s ? `?style=${encodeURIComponent(s)}` : ""}`),
          wait,
        ]);
        if (id !== requestId.current) return;
        if (d.retryAfter) waitAndRetry(d.retryAfter);
        else if (d.error) setError(d.error); else { setError(null); show(d.reco); }
        return;
      }
      const [res] = await Promise.all([
        apiJson("/api/reco/feedback", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ track: reco, liked, style: styleRef.current, playlist: playlistRef.current?.id, playlistName: playlistRef.current?.name }) }),
        wait,
      ]);
      if (id !== requestId.current) return; // le style a changé entre-temps
      if (liked && (res.notFound || res.keep)) { setLikes((l) => l.filter((x) => x.id !== reco.id)); setSessionLikes((n) => Math.max(0, n - 1)); }
      if (res.keep) { // « J'aime » non enregistré : la recherche Spotify est en pause, la carte reste
        setAnim("in");
        if (wasCurrent && autoplayRef.current) listenTo(reco); // la carte reste : on reprend son écoute
        setCardMsg(res.retryAfter ? `Spotify demande une pause : réessaie « J'aime » dans ${res.retryAfter} s.` : `${res.error ?? "Spotify ne répond pas."} Réessaie « J'aime ».`);
        return;
      }
      if (res.notFound) showFlash(`« ${reco.name} » est introuvable sur Spotify : je l'ai écarté.`);
      if (liked && res.liked) { const t = res.liked as Reco; setLikes((l) => [t, ...l.filter((x) => x.id !== reco.id && x.id !== t.id)]); }
      if (res.retryAfter) waitAndRetry(res.retryAfter); // ta réponse est enregistrée ; la suite arrive après la pause
      else if (res.error) setError(res.error); else { setError(null); show(res.reco); }
    } catch (e) {
      console.error("[Découvrir] réponse non envoyée", e);
      setError("Connexion perdue, réessaie.");
      setAnim("in");
    } finally {
      busy.current = false;
    }
  }, [show, pausePlayer, waitAndRetry, listenTo]);

  // Retrouve la carte sur Spotify (une recherche au plus, gardée en cache côté serveur).
  // Introuvable → la carte est écartée et on passe à la suivante. null si rien à faire.
  async function ensureSpotify(r: Reco): Promise<Reco | null> {
    if (!isDeezerOnly(r)) return r;
    setCardMsg("Je cherche ce titre sur Spotify…");
    try {
      const d = await apiJson("/api/reco/resolve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ track: r }) });
      if (d.retryAfter) { setCardMsg(`Spotify demande une pause : réessaie dans ${d.retryAfter} s.`); return null; }
      if (d.error) { setCardMsg(`Erreur : ${d.error}`); return null; }
      if (d.notFound) {
        setCardMsg(null);
        showFlash(`« ${r.name} » est introuvable sur Spotify : je passe au suivant.`);
        answer(null, r);
        return null;
      }
      const t = { ...(d.reco as Reco), why: r.why };
      setCardMsg(null);
      setReco((cur) => (cur && sameCard(cur, r) ? t : cur));
      return t;
    } catch { setCardMsg("Recherche Spotify impossible, réessaie."); return null; }
  }

  const listen = () => { if (reco) { interacted.current = true; listenTo(reco); } };
  const listenFull = async () => {
    if (!reco) return;
    interacted.current = true;
    const t = await ensureSpotify(reco);
    if (t) play(t, [t]);
  };
  const openPicker = async () => {
    if (!reco) return;
    const t = await ensureSpotify(reco);
    if (t) setPicker({ tracks: [t], title: `Ajouter « ${t.name} » à…` });
  };
  const toggleAutoplay = () => {
    const v = !autoplay;
    setAutoplay(v); autoplayRef.current = v;
    save(AUTOPLAY_KEY, v ? "1" : "0");
    dlog(`lecture automatique ${v ? "activée" : "désactivée"}`);
  };

  // Raccourcis clavier : ← j'aime pas, → j'aime, ↓ passer, espace lecture/pause.
  // Écoutés en phase de capture pour passer avant les curseurs et boutons du lecteur (qui gardaient
  // les flèches pour avancer dans le titre ou régler le volume). Seuls les vrais champs de texte y échappent.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      const typing = el?.closest("textarea, select, [contenteditable=true]")
        || (el instanceof HTMLInputElement && !["range", "button", "checkbox", "radio", "submit"].includes(el.type));
      if (typing || pickerOpen.current) return;
      if (["ArrowRight", "ArrowLeft", "ArrowDown", " "].includes(e.key)) {
        e.stopPropagation();
        if (el && el !== document.body && el.matches("input[type=range], button")) el.blur();
      }
      if (e.key === "ArrowRight") { e.preventDefault(); answer(true); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); answer(false); }
      else if (e.key === "ArrowDown") { e.preventDefault(); answer(null); }
      else if (e.key === " ") { e.preventDefault(); listen(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  // Retirer un coup de cœur (avec « Annuler » pendant quelques secondes).
  async function removeLike(t: Reco) {
    const index = likes.findIndex((x) => x.id === t.id);
    setLikes((l) => l.filter((x) => x.id !== t.id));
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo({ t, index, fromPlaylist: false });
    undoTimer.current = setTimeout(() => setUndo(null), 6000);
    try {
      const r = await fetch(`/api/reco/likes?id=${encodeURIComponent(t.id)}`, { method: "DELETE" }).then((r) => r.json());
      if (r.error) throw new Error(r.error);
      setUndo((u) => (u && u.t.id === t.id ? { ...u, fromPlaylist: r.fromPlaylist } : u));
      if (r.warning) setAddState((s) => ({ ...s, msg: "Retiré de tes coups de cœur, mais pas de la playlist Spotify Reco (réessaie plus tard)." }));
    } catch {
      setLikes((l) => (l.some((x) => x.id === t.id) ? l : [...l.slice(0, index), t, ...l.slice(index)]));
      setUndo(null);
      setAddState((s) => ({ ...s, msg: "Impossible de retirer ce titre, réessaie." }));
    }
  }

  async function undoRemove() {
    if (!undo) return;
    const { t, index } = undo;
    setUndo(null);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setLikes((l) => (l.some((x) => x.id === t.id) ? l : [...l.slice(0, index), t, ...l.slice(index)]));
    await fetch("/api/reco/likes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: t.id }) }).catch(() => {});
  }

  useEffect(() => { setLastTarget(loadLastTarget()); }, []);
  // Mode playlist : le bouton « Ajouter à… » des coups de cœur vise la playlist enrichie.
  useEffect(() => { if (playlist) setLastTarget({ id: playlist.id, name: playlist.name }); }, [playlist]);

  const added = (r: AddResult) => {
    setPicker(null);
    setLastTarget(r.target);
    setAddState({ busy: false, msg: resultText(r), url: r.url });
  };

  // Bouton rapide : ajoute tous les coups de cœur à la dernière destination choisie.
  async function quickAdd() {
    if (!lastTarget) { setPicker({ title: "Ajouter mes coups de cœur à…" }); return; }
    setAddState({ busy: true, msg: null, url: null });
    try { added(await addTo({ id: lastTarget.id }, undefined, addFrom())); }
    catch (e) {
      const reconnect = (e as { reconnect?: boolean }).reconnect;
      setAddState({ busy: false, url: null, reconnect, msg: reconnect ? "Spotify demande une nouvelle autorisation." : `Erreur : ${(e as Error).message}` });
    }
  }

  const isPlaying = !!reco && sameCard(current as { id: string; dz?: number } | null, reco) && playing;
  const presetLower = styles.map((s) => s.toLowerCase());
  const customChips = custom.filter((c) => !presetLower.includes(c));
  // Style venu de l'adresse ou de l'accueil (ex. un genre Spotify) qui n'est dans aucune liste : on l'affiche aussi.
  const extra = style && !presetLower.includes(style.toLowerCase()) && !customChips.includes(style) ? [style] : [];

  return (
    <>
      <section className="hero discover-hero">
        <span className="eyebrow">Découvrir</span>
        <h1>{playlist ? <>J&apos;enrichis <span className="gradient-text">{playlist.name}</span></> : artistName(style) ? <>Les titres de <span className="gradient-text">{artistName(style)}</span></> : style ? <>Découvertes <span className="gradient-text">{style}</span></> : <>Ta <span className="gradient-text">prochaine découverte</span></>}</h1>
        <p>{playlist ? "Des titres dans l'esprit de cette playlist, qui n'y sont pas encore. Ajoute ceux qui te plaisent d'un clic." : artistName(style) ? "Uniquement ses titres à lui, ceux que tu ne connais pas encore : ses titres populaires puis le reste de ses albums." : style ? "Ce style, choisi pour toi : des artistes proches de tes goûts et des pépites à découvrir." : "Écoute, puis dis-moi si tu aimes. Chaque réponse affine les propositions suivantes."}</p>
      </section>

      <section className="style-picker">
        <div className="chips center">
          <button className={`chip ${!style && !playlist ? "on" : ""}`} onClick={() => chooseStyle(null)}>✨ Pour toi</button>
          {styles.map((s) => (
            <button key={s} className={`chip ${style?.toLowerCase() === s.toLowerCase() ? "on" : ""}`} onClick={() => chooseStyle(s)}>{s}</button>
          ))}
          {[...extra, ...customChips].map((c) => (
            <span key={c} className={`chip custom ${artistName(c) ? "artist" : ""} ${style === c ? "on" : ""}`} onClick={() => chooseStyle(c)} role="button" tabIndex={0}
              onKeyDown={(e) => { if (e.key === "Enter") chooseStyle(c); }}>
              {styleLabel(c)}
              {customChips.includes(c) && <button className="chip-x" aria-label={`Retirer ${artistName(c) ?? c}`} onClick={(e) => { e.stopPropagation(); removeCustom(c); }}>✕</button>}
            </span>
          ))}
        </div>
        <form className="style-search" onSubmit={submitTyped}>
          <span className="search-kind" role="group" aria-label="Chercher un style ou un artiste">
            <button type="button" className={searchKind === "style" ? "on" : ""} aria-pressed={searchKind === "style"} onClick={() => { setSearchKind("style"); setTagCheck({ busy: false, msg: null, similar: [] }); }}>Style</button>
            <button type="button" className={searchKind === "artist" ? "on" : ""} aria-pressed={searchKind === "artist"} onClick={() => { setSearchKind("artist"); setTagCheck({ busy: false, msg: null, similar: [] }); }}>Artiste</button>
          </span>
          <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)}
            placeholder={searchKind === "artist" ? "Un artiste ? ex. Daft Punk, Billie Eilish, Stromae…" : "Un autre style ? ex. shoegaze, city pop, french touch…"} />
          <button className="btn secondary" disabled={tagCheck.busy || !typed.trim()}>{tagCheck.busy ? "…" : "Explorer"}</button>
        </form>
        <div className="pl-picker">
          {playlist && (
            <span className="chip custom on pl-chip">🎵 {playlist.name}
              <button className="chip-x" aria-label="Quitter le mode playlist" onClick={() => chooseStyle(null)}>✕</button></span>
          )}
          <button className="btn ghost" onClick={() => (plMenu.open ? setPlMenu({ ...plMenu, open: false }) : openPlaylists())}>
            🎵 {playlist ? "Changer de playlist" : "Enrichir une de mes playlists"}
          </button>
          {plMenu.open && (
            <div className="pl-menu">
              {plMenu.busy && <p className="muted">Chargement de tes playlists…</p>}
              {plMenu.error && <p className="error">{plMenu.error}</p>}
              {myPlaylists && !myPlaylists.length && <p className="muted">Aucune playlist modifiable trouvée.</p>}
              {myPlaylists?.map((p) => (
                <button key={p.id} className={`pl-item ${playlist?.id === p.id ? "on" : ""}`} onClick={() => choosePlaylist(p)}>{p.name}</button>
              ))}
            </div>
          )}
        </div>
        {tagCheck.msg && (
          <p className="tag-msg">
            {tagCheck.msg}
            {tagCheck.similar.length > 0 && <> Essaie plutôt : {tagCheck.similar.map((s) => (
              <button key={s} className="link-btn" onClick={() => { setTyped(""); chooseStyle(s); }}>{artistName(s) ?? s}</button>
            ))}</>}
          </p>
        )}
      </section>

      <section className="discover-stage">
        {flash && <p className="tag-msg flash" role="status">{flash}</p>}
        {loading && <div className="disc-card skeleton"><div className="disc-cover" /><p className="muted">{slow ? "Je ménage Spotify, encore un instant…" : `Je cherche des titres ${style ? `« ${artistName(style) ?? style} » ` : ""}pour toi sur Deezer…`}</p></div>}
        {longPause > 0 && (
          <div className="card pause-card">
            <h2>Spotify a mis le site en pause ☕</h2>
            <p>Trop de demandes en peu de temps : Spotify bloque le site jusqu&apos;à {new Date(longPause).toLocaleString("fr-FR", { weekday: "long", hour: "2-digit", minute: "2-digit" })}.
              Les découvertes reprendront ensuite. Tes coups de cœur restent disponibles ci-dessous.</p>
            <button className="btn secondary" onClick={() => { if (Date.now() >= longPause) { setLongPause(0); setTimeout(() => loadRef.current(styleRef.current), 0); } }} disabled={Date.now() < longPause}>Réessayer</button>
          </div>
        )}
        {pause !== null && (
          <div className="disc-card skeleton"><div className="disc-cover" />
            <p className="muted">Spotify demande une petite pause, je réessaie dans {pause} s…</p>
          </div>
        )}
        {!loading && error && <div className="card"><p className="error">{error}</p></div>}
        {!loading && !error && !reco && pause === null && !longPause && <div className="card"><p>Plus de propositions pour le moment{playlist ? " pour cette playlist" : artistName(style) ? " pour cet artiste (tu connais peut-être déjà tous ses titres)" : style ? " dans ce style" : ""}. Essaie un autre style ou reviens plus tard.</p></div>}
        {!loading && reco && (
          <div className={`disc-card ${anim}`} key={reco.dz ?? reco.id}>
            <div className="disc-cover-wrap" onClick={listen}>
              {reco.image ? <img className="disc-cover" src={reco.image} alt="" /> : <div className="disc-cover" />}
              <button className="disc-play" aria-label={isPlaying ? "Pause" : reco.preview ? "Écouter l'extrait" : "Écouter"}>{isPlaying ? "❚❚" : "▶"}</button>
              {reco.preview && <span className="disc-badge">extrait 30 s</span>}
            </div>
            <div className="disc-info">
              <span className="why">{reco.why}</span>
              <h2 className="disc-title">{reco.name}</h2>
              <p className="disc-artist">{reco.artist}</p>
              <div className="disc-links">
                <button className="full-btn" onClick={listenFull} title={isDeezerOnly(reco) ? "Cherche le titre sur Spotify et le joue en entier" : "Jouer le titre en entier avec Spotify"}>🎧 Écouter en entier</button>
                <a className="disc-open" href={appUri(reco.url)} title={isDeezerOnly(reco) ? "Chercher ce titre dans l'application Spotify" : "Ouvrir dans l'application Spotify"}>Ouvrir dans Spotify ↗</a>
                <a className="disc-open" href={reco.url} target="_blank" rel="noreferrer" title="Ouvrir sur open.spotify.com">version web</a>
                {playlist
                  ? <button className="disc-open link-plain" onClick={addToCurrentPlaylist}>＋ Ajouter à « {playlist.name} »</button>
                  : <button className="disc-open link-plain" onClick={openPicker}>＋ Ajouter à une playlist</button>}
              </div>
              {cardMsg && <p className="muted card-msg">{cardMsg}</p>}
            </div>
            <div className="disc-actions">
              <button className="vote no" onClick={() => answer(false)} aria-label="J'aime pas"><span>✕</span>J&apos;aime pas</button>
              <button className="vote skip" onClick={() => answer(null)}>Passer</button>
              <button className="vote yes" onClick={() => answer(true)} aria-label="J'aime"><span>♥</span>J&apos;aime</button>
            </div>
            <p className="kbd-hint">Clavier : <kbd>←</kbd> j&apos;aime pas · <kbd>→</kbd> j&apos;aime · <kbd>↓</kbd> passer · <kbd>espace</kbd> écouter</p>
          </div>
        )}
        {!loading && (
          <label className="autoplay-toggle" title="Lancer l'écoute de chaque nouvelle carte automatiquement">
            <input type="checkbox" checked={autoplay} onChange={toggleAutoplay} />
            <span className="switch" aria-hidden />
            Lecture automatique des cartes
          </label>
        )}
        {sessionLikes > 0 && <div className="session-count">♥ {sessionLikes} coup{sessionLikes > 1 ? "s" : ""} de cœur cette session</div>}
      </section>

      <section className="section">
        <div className="card">
          <div className="section-head">
            <h2>Mes coups de cœur <span className="muted">({likes.length})</span></h2>
            <div className="row-actions">
              {addState.url && <a className="btn ghost" href={addState.url} title="Ouvrir dans l'application Spotify">Ouvrir ↗</a>}
              <div className="split-btn">
                <button className="btn secondary" onClick={quickAdd} disabled={addState.busy || !likes.length}
                  title={lastTarget ? `Ajouter tous mes coups de cœur à ${lastTarget.name}` : undefined}>
                  {addState.busy ? "Ajout…" : lastTarget ? `Ajouter à ${lastTarget.id === "liked" ? "mes titres likés" : lastTarget.name}` : "Ajouter à une playlist…"}
                </button>
                {lastTarget && <button className="btn secondary caret" onClick={() => setPicker({ title: "Ajouter mes coups de cœur à…" })} disabled={!likes.length} aria-label="Choisir une autre playlist">▾</button>}
              </div>
            </div>
          </div>
          {addState.msg && <p className="muted" style={{ marginBottom: 12 }}>{addState.msg}
            {addState.reconnect && <> <a className="btn ghost" href="/api/auth/login">Reconnecter Spotify</a></>}</p>}
          {likes.length ? (
            <div className="tracks">{likes.map((t) => <PlayableTrack key={t.id} t={t} list={likes} onRemove={() => removeLike(t)}
              onAdd={() => setPicker({ tracks: [t], title: `Ajouter « ${t.name} » à…` })} />)}</div>
          ) : <p className="empty">Tes titres aimés apparaîtront ici.</p>}
        </div>
      </section>

      {picker && <Picker tracks={picker.tracks} title={picker.title} from={addFrom()} onClose={() => setPicker(null)} onDone={added} />}

      {undo && (
        <div className="toast" role="status">
          <span>« {undo.t.name} » retiré de tes coups de cœur{undo.fromPlaylist ? " et de la playlist Spotify Reco" : ""}.</span>
          <button className="btn ghost" onClick={undoRemove}>Annuler</button>
        </div>
      )}
    </>
  );
}
