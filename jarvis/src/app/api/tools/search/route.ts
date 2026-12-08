import { NextResponse, type NextRequest } from "next/server";
import { isToolRequestAllowed, TOOL_SECRET_HEADER, webSearch } from "@/lib/server/research";

export const maxDuration = 30;

/** Webhook tool "recherche_web" of the ElevenLabs agent. */
export async function POST(request: NextRequest) {
  if (!isToolRequestAllowed(request.headers.get(TOOL_SECRET_HEADER))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as { query?: unknown; approfondi?: unknown };
  const query = typeof body.query === "string" ? body.query.trim().slice(0, 300) : "";
  if (!query) return NextResponse.json({ error: "Requête vide." }, { status: 400 });

  const result = await webSearch(query, body.approfondi === true);
  if (!result.results.length) {
    return NextResponse.json({ ...result, note: "Aucun résultat trouvé. Reformulez la recherche." });
  }
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
