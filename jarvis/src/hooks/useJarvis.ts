"use client";

import { useConversation, type MessagePayload } from "@elevenlabs/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  describeSessionError,
  MIC_ERRORS,
  NETWORK_ERROR,
  SIGNED_URL_ERRORS,
} from "@/lib/jarvis/errors";
import type { AppStatus, Transcript } from "@/lib/jarvis/types";
import type { OrbState, VolumeSource } from "@/lib/orb/types";

// Input level above which we consider the user to be talking, and how long
// the "talking" state is held after the voice drops (avoids flicker between words).
const VOICE_THRESHOLD = 0.06;
const VOICE_HOLD_MS = 700;
// Safety net: never stay in "thinking" forever if the agent stays silent.
const REPLY_TIMEOUT_MS = 15000;

function safeVolume(fn: () => number) {
  try {
    return fn();
  } catch {
    return 0;
  }
}

export function useJarvis() {
  const router = useRouter();
  const [messages, setMessages] = useState<Transcript[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [toolPending, setToolPending] = useState(false);
  const [awaitingReply, setAwaitingReply] = useState(false);
  const [userSpeaking, setUserSpeaking] = useState(false);

  const onMessage = useCallback((m: MessagePayload) => {
    const text = m.message?.trim();
    if (!text) return;
    const role = m.role === "user" || m.source === "user" ? "user" : "agent";
    const id = `${role}-${m.event_id}`;
    setMessages((prev) => {
      const i = prev.findIndex((p) => p.id === id);
      if (i === -1) return [...prev, { id, role, kind: "speech", text, at: Date.now() }];
      const next = prev.slice();
      next[i] = { ...next[i], text };
      return next;
    });
    setAwaitingReply(role === "user");
  }, []);

  const addMessage = useCallback((m: Omit<Transcript, "id" | "at">) => {
    const entry: Transcript = { ...m, id: `${m.kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: Date.now() };
    setMessages((prev) => [...prev, entry]);
    return entry;
  }, []);

  // Agent tool: show written content (code, links, plans) in the chat.
  const clientTools = useMemo(
    () => ({
      afficher_ecran: (params: Record<string, unknown>) => {
        const contenu = typeof params.contenu === "string" ? params.contenu : "";
        const titre = typeof params.titre === "string" ? params.titre : undefined;
        if (contenu.trim()) addMessage({ role: "agent", kind: "card", text: contenu, title: titre });
        return "Affiché à l'écran.";
      },
    }),
    [addMessage],
  );

  // Actions requested before the session is connected run once it is.
  const pendingRef = useRef<(() => void | Promise<void>)[]>([]);

  const conversation = useConversation({
    clientTools,
    onConnect: () => {
      setError(null);
      const queued = pendingRef.current.splice(0);
      // Give the agent a moment to send its greeting first.
      if (queued.length) window.setTimeout(() => queued.forEach((run) => void run()), 600);
    },
    onMessage,
    onModeChange: ({ mode }) => {
      if (mode === "speaking") setAwaitingReply(false);
    },
    onAgentToolRequest: () => setToolPending(true),
    onAgentToolResponse: () => setToolPending(false),
    onError: (message, context) => {
      console.error("[jarvis] session error:", message, context);
      setError(describeSessionError(message));
    },
    onDisconnect: (details) => {
      setToolPending(false);
      setAwaitingReply(false);
      setUserSpeaking(false);
      if (details.reason === "error") {
        console.error("[jarvis] disconnected with error:", details);
        const code = "closeCode" in details && details.closeCode ? ` (code ${details.closeCode})` : "";
        setError(describeSessionError(`${details.message ?? ""}${code}`));
      }
    },
  });

  const { status, isSpeaking, isMuted, setMuted, startSession, endSession } = conversation;
  const connected = status === "connected";

  // Stable volume source for the orb, reading the SDK every frame.
  const convRef = useRef(conversation);
  useEffect(() => {
    convRef.current = conversation;
  });
  const volumes = useMemo<VolumeSource>(
    () => ({
      getInputVolume: () => safeVolume(() => convRef.current.getInputVolume()),
      getOutputVolume: () => safeVolume(() => convRef.current.getOutputVolume()),
    }),
    [],
  );

  // Detect when the user is actually talking (drives the "Écoute" state).
  useEffect(() => {
    if (!connected) return;
    let lastLoud = 0;
    let speaking = false;
    const id = window.setInterval(() => {
      const now = performance.now();
      if (volumes.getInputVolume() > VOICE_THRESHOLD) lastLoud = now;
      const next = now - lastLoud < VOICE_HOLD_MS;
      if (next !== speaking) {
        speaking = next;
        setUserSpeaking(next);
      }
    }, 80);
    return () => window.clearInterval(id);
  }, [connected, volumes]);

  useEffect(() => {
    if (!awaitingReply) return;
    const id = window.setTimeout(() => setAwaitingReply(false), REPLY_TIMEOUT_MS);
    return () => window.clearTimeout(id);
  }, [awaitingReply]);

  const start = useCallback(async () => {
    if (starting || status === "connected" || status === "connecting") return;
    setError(null);
    setStarting(true);

    // The SDK opens the mic itself (and reports permission errors via onError).
    // Opening and closing it here first broke capture on some phones.
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError(MIC_ERRORS.insecure);
      setStarting(false);
      return;
    }

    try {
      const res = await fetch("/api/signed-url", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { signedUrl?: string; error?: string };
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok || !data.signedUrl) {
        setError(SIGNED_URL_ERRORS[data.error ?? ""] ?? SIGNED_URL_ERRORS.upstream_error);
        setStarting(false);
        return;
      }
      startSession({ signedUrl: data.signedUrl, connectionType: "websocket" });
    } catch {
      setError(NETWORK_ERROR);
    }
    setStarting(false);
  }, [starting, status, startSession, router]);

  const stop = useCallback(() => {
    pendingRef.current = [];
    endSession();
  }, [endSession]);

  // Runs now if connected, otherwise starts a session and runs on connect.
  const whenConnected = useCallback(
    (run: () => void | Promise<void>) => {
      if (convRef.current.status === "connected") void run();
      else {
        pendingRef.current.push(run);
        void start();
      }
    },
    [start],
  );

  /** Sends a written message (text, links, pasted code) to the agent. */
  const sendText = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      addMessage({ role: "user", kind: "typed", text: clean });
      setAwaitingReply(true);
      whenConnected(() => convRef.current.sendUserMessage(clean));
    },
    [addMessage, whenConnected],
  );

  /** Uploads files (images, PDF, text) and sends them with an optional message. */
  const sendFiles = useCallback(
    (files: File[], text: string) => {
      if (!files.length) return sendText(text);
      const clean = text.trim();
      addMessage({ role: "user", kind: "typed", text: clean, files: files.map((f) => f.name) });
      setAwaitingReply(true);
      whenConnected(async () => {
        try {
          const ids: string[] = [];
          for (const f of files) ids.push((await convRef.current.uploadFile(f)).fileId);
          convRef.current.sendMultimodalMessage({
            text: clean || "Voici le(s) fichier(s) joint(s). Analyse-les.",
            fileIds: ids,
          });
        } catch (e) {
          console.error("[jarvis] upload failed:", e);
          setAwaitingReply(false);
          setError(
            "Impossible d'envoyer le fichier. Formats acceptés : images, PDF ou texte, de taille raisonnable.",
          );
        }
      });
    },
    [addMessage, sendText, whenConnected],
  );

  const toggleMute = useCallback(() => setMuted(!isMuted), [isMuted, setMuted]);

  let appStatus: AppStatus;
  if (starting || status === "connecting") appStatus = "connecting";
  else if (connected) {
    if (toolPending || awaitingReply) appStatus = "thinking";
    else if (isSpeaking) appStatus = "speaking";
    else if (userSpeaking && !isMuted) appStatus = "listening";
    else appStatus = "connected";
  } else appStatus = error ? "error" : "offline";

  const orbState: OrbState =
    appStatus === "speaking"
      ? "speaking"
      : appStatus === "thinking" || appStatus === "connecting"
        ? "thinking"
        : appStatus === "listening"
          ? "listening"
          : "idle";

  return {
    appStatus,
    orbState,
    connected,
    error,
    dismissError: () => setError(null),
    messages,
    isMuted,
    volumes,
    start,
    stop,
    toggleMute,
    sendText,
    sendFiles,
  };
}
