// Récupère un jeton d'accès valide depuis les cookies (et le rafraîchit si besoin).
import { cookies } from "next/headers";
import { refreshTokens } from "./spotify";

export const COOKIE_OPTS = { httpOnly: true, sameSite: "lax" as const, path: "/", secure: false };

export async function getAccessToken(): Promise<string | null> {
  const jar = await cookies();
  const access = jar.get("sp_access")?.value;
  if (access) return access;
  const refresh = jar.get("sp_refresh")?.value;
  if (!refresh) return null;
  const t = await refreshTokens(refresh);
  try {
    jar.set("sp_access", t.access_token, { ...COOKIE_OPTS, maxAge: t.expires_in - 60 });
    if (t.refresh_token) jar.set("sp_refresh", t.refresh_token, { ...COOKIE_OPTS, maxAge: 60 * 60 * 24 * 30 });
  } catch {
    // Dans un composant serveur on ne peut pas écrire de cookie : le jeton sert quand même pour cette requête.
  }
  return t.access_token;
}
