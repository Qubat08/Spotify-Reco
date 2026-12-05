"use client";
// Extrait Deezer de 30 s pour un titre affiché (accueil, coups de cœur, Historique) : aucun appel Spotify.
// Titre « dz:<id> » → lien neuf de cet extrait ; titre Spotify → son équivalent sur Deezer (artiste + titre).
// Résultat gardé pendant la visite (null = pas d'extrait).
type Found = { preview: string; dz: number } | null;
const cache = new Map<string, Found>();

// isrc (page Doublons) : l'enregistrement exact plutôt que le premier titre du même nom.
export async function findPreview(t: { id: string; name: string; artist: string; isrc?: string }): Promise<Found> {
  const known = cache.get(t.id);
  if (known !== undefined) return known;
  const dz = t.id.startsWith("dz:") ? Number(t.id.slice(3)) : null;
  const qs = dz ? `dz=${dz}` : `artist=${encodeURIComponent(t.artist)}&name=${encodeURIComponent(t.name)}${t.isrc ? `&isrc=${encodeURIComponent(t.isrc)}` : ""}`;
  const d = await fetch(`/api/reco/preview?${qs}`).then((r) => r.json()).catch(() => null);
  const p: Found = d?.preview ? { preview: d.preview as string, dz: Number(d.dz ?? dz) } : null;
  if (d) cache.set(t.id, p); // erreur réseau : on réessaiera au prochain clic
  return p;
}
