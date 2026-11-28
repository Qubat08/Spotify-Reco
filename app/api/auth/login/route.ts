import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { authorizeUrl } from "@/lib/spotify";
import { COOKIE_OPTS } from "@/lib/session";

export async function GET() {
  const state = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(authorizeUrl(state));
  res.cookies.set("sp_state", state, { ...COOKIE_OPTS, maxAge: 600 });
  return res;
}
