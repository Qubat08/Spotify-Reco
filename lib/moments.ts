// Moments proposés sur la page « Playlists » (« 30 titres pour courir »…) et ce qu'on cherche chez Deezer pour chacun.
// Fichier sans dépendance serveur : il sert aussi à la page.

export type Mix = "mine" | "balanced" | "new";
export const MIXES: { id: Mix; label: string; hint: string }[] = [
  { id: "mine", label: "Mes artistes", hint: "Priorité aux artistes que tu écoutes déjà et à leurs proches." },
  { id: "balanced", label: "Équilibré", hint: "Un mélange de valeurs sûres et de découvertes." },
  { id: "new", label: "Découvertes", hint: "Surtout des artistes que tu ne connais pas encore." },
];

export type Moment = { id: string; label: string; emoji: string; queries: string[] };
// Les premières recherches sont les plus fiables ; on en tire quelques-unes à chaque génération pour varier.
export const MOMENTS: Moment[] = [
  { id: "courir", label: "Courir", emoji: "🏃", queries: ["running", "running motivation", "course à pied", "jogging", "run"] },
  { id: "sport", label: "Sport / muscu", emoji: "🏋️", queries: ["workout", "gym", "musculation", "training motivation", "fitness"] },
  { id: "travailler", label: "Travailler", emoji: "💻", queries: ["focus", "concentration", "deep focus", "work music", "study"] },
  { id: "diner", label: "Dîner", emoji: "🍷", queries: ["dinner", "dîner", "dinner party", "diner entre amis", "dinner jazz"] },
  { id: "soiree", label: "Soirée", emoji: "🎉", queries: ["party", "soirée", "apéro", "party hits", "pregame"] },
  { id: "detente", label: "Détente", emoji: "🛋️", queries: ["chill", "relax", "détente", "chill vibes", "lazy sunday"] },
  { id: "route", label: "En voiture", emoji: "🚗", queries: ["road trip", "voiture", "driving", "roadtrip", "en route"] },
  { id: "matin", label: "Réveil", emoji: "☀️", queries: ["morning", "good morning", "réveil", "morning motivation", "wake up"] },
  { id: "dormir", label: "S'endormir", emoji: "🌙", queries: ["sleep", "sommeil", "sleep music", "night", "calm"] },
  { id: "menage", label: "Ménage", emoji: "🧹", queries: ["cleaning", "ménage", "house cleaning", "feel good", "good vibes"] },
];

export const momentOf = (text: string) => {
  const t = text.trim().toLowerCase();
  return MOMENTS.find((m) => m.id === t || m.label.toLowerCase() === t) ?? null;
};
// Libellé affiché : « Courir », ou le texte libre tel que saisi.
export const momentLabel = (text: string) => momentOf(text)?.label ?? text.trim();

export const MAX_COUNT = 100;
export const MAX_STYLES = 4;
export const MAX_ARTISTS = 4;

// Styles d'une demande (liste, ou ancien champ unique) et libellé « Courir · Rock + Électro + Daft Punk ».
export const stylesOf = (p: { styles?: string[]; style?: string }) => p.styles ?? (p.style ? [p.style] : []);
export const promptLabel = (p: { moment: string; styles?: string[]; style?: string; artists?: string[] }) => {
  const s = [...stylesOf(p), ...(p.artists ?? [])];
  // Le moment est facultatif (« 30 titres de Daft Punk ») : « Daft Punk » seul.
  return [momentLabel(p.moment), s.join(" + ")].filter(Boolean).join(" · ") || "Ma playlist";
};
