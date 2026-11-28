import { NextResponse } from "next/server";
import { getAccessToken } from "@/lib/session";
import { spotifyGet } from "@/lib/spotify";

export async function GET() {
  const token = await getAccessToken();
  if (!token) return NextResponse.json({ error: "non connecté" }, { status: 401 });
  return NextResponse.json(await spotifyGet("/me", token, 60 * 60 * 1000));
}
