import { NextRequest, NextResponse } from "next/server";
import { appUrl, exchangeCode, clearSpotifyCache } from "@/lib/spotify";
import { COOKIE_OPTS } from "@/lib/session";

export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const home = new URL(appUrl("/"));
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state || state !== req.cookies.get("sp_state")?.value) {
    home.searchParams.set("error", url.searchParams.get("error") ?? "state_invalide");
    return NextResponse.redirect(home);
  }
  const t = await exchangeCode(code);
  clearSpotifyCache();
  const res = NextResponse.redirect(home);
  res.cookies.delete("sp_state");
  res.cookies.set("sp_access", t.access_token, { ...COOKIE_OPTS, maxAge: t.expires_in - 60 });
  if (t.refresh_token) res.cookies.set("sp_refresh", t.refresh_token, { ...COOKIE_OPTS, maxAge: 60 * 60 * 24 * 30 });
  return res;
}
