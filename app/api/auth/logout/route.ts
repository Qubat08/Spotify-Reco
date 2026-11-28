import { NextResponse } from "next/server";
import { appUrl } from "@/lib/spotify";

export async function GET() {
  const res = NextResponse.redirect(appUrl("/"));
  res.cookies.delete("sp_access");
  res.cookies.delete("sp_refresh");
  return res;
}
