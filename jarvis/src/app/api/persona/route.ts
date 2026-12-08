import { NextResponse, type NextRequest } from "next/server";
import { isValidSession, SESSION_COOKIE } from "@/lib/server/auth";

const API = "https://api.elevenlabs.io/v1";

export type PersonaGender = "female" | "male";

/**
 * Tells the client which hologram to show, from the gender of the voice the
 * ElevenLabs agent currently uses. Changing the voice in ElevenLabs changes
 * the face on the next page load. PERSONA_GENDER (female|male) overrides it.
 */
export async function GET(request: NextRequest) {
  if (!(await isValidSession(request.cookies.get(SESSION_COOKIE)?.value))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const override = process.env.PERSONA_GENDER;
  if (override === "female" || override === "male") return reply(override);

  const apiKey = process.env.ELEVENLABS_API_KEY;
  const agentId = process.env.ELEVENLABS_AGENT_ID;
  if (!apiKey || !agentId) return reply(null);

  try {
    const headers = { "xi-api-key": apiKey };
    const agentRes = await fetch(`${API}/convai/agents/${encodeURIComponent(agentId)}`, {
      headers,
      cache: "no-store",
    });
    if (!agentRes.ok) throw new Error(`agent ${agentRes.status}`);
    const agent = (await agentRes.json()) as {
      conversation_config?: { tts?: { voice_id?: string } };
    };
    const voiceId = agent.conversation_config?.tts?.voice_id;
    if (!voiceId) throw new Error("no voice_id");

    const voiceRes = await fetch(`${API}/voices/${encodeURIComponent(voiceId)}`, {
      headers,
      cache: "no-store",
    });
    if (!voiceRes.ok) throw new Error(`voice ${voiceRes.status}`);
    const voice = (await voiceRes.json()) as { labels?: Record<string, string> };
    const gender = voice.labels?.gender?.toLowerCase();
    return reply(gender === "male" ? "male" : gender === "female" ? "female" : null);
  } catch (e) {
    console.error("[persona]", e instanceof Error ? e.message : e);
    return reply(null);
  }
}

function reply(gender: PersonaGender | null) {
  return NextResponse.json(
    { gender: gender ?? "female" },
    { headers: { "Cache-Control": "private, max-age=60" } },
  );
}
