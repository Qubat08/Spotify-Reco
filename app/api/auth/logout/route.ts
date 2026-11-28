import { NextResponse } from "next/server";
import { appUrl, clearSpotifyCache } from "@/lib/spotify";

export async function GET() {
  clearSpotifyCache();
  const res = NextResponse.redirect(appUrl("/"));
  res.cookies.delete("sp_access");
  res.cookies.delete("sp_refresh");
  return res;
}
