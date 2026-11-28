// Texte « quand ça repart » pour une pause imposée par Spotify (ex. « à 13:40 », « demain à 13:40 », « dans 30 s »).
export function pauseEnd(seconds: number): string {
  if (seconds < 90) return `dans ${Math.max(1, Math.ceil(seconds))} s`;
  const end = new Date(Date.now() + seconds * 1000);
  const hm = end.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const sameDay = end.toDateString() === new Date().toDateString();
  return sameDay ? `à ${hm}` : `demain à ${hm}`;
}
