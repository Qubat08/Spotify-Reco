import { NextRequest, NextResponse } from "next/server";
import { readProfile, saveProfile } from "@/lib/profile";

export async function GET() {
  return NextResponse.json(await readProfile());
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "JSON invalide" }, { status: 400 });
  return NextResponse.json(await saveProfile(body));
}
