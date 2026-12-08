import { NextResponse, type NextRequest } from "next/server";
import { isToolRequestAllowed, readPage, TOOL_SECRET_HEADER } from "@/lib/server/research";

export const maxDuration = 30;

/** Webhook tool "lire_page" of the ElevenLabs agent. */
export async function POST(request: NextRequest) {
  if (!isToolRequestAllowed(request.headers.get(TOOL_SECRET_HEADER))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as { url?: unknown };
  const url = typeof body.url === "string" ? body.url.trim() : "";
  if (!url) return NextResponse.json({ error: "Adresse manquante." }, { status: 400 });

  return NextResponse.json(await readPage(url), { headers: { "Cache-Control": "no-store" } });
}
