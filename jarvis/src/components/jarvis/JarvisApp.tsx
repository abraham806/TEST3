"use client";

import { ConversationProvider } from "@elevenlabs/react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import OrbStage from "@/components/orb/OrbStage";
import { useJarvis } from "@/hooks/useJarvis";
import { PERSONAS, type PersonaGender } from "@/lib/holo/personas";
import { ChatPanel } from "./ChatPanel";
import { ChatIcon, CloseIcon, HangUpIcon, MicIcon, MicOffIcon } from "./icons";
import { StatusIndicator } from "./StatusIndicator";
import { Subtitles } from "./Subtitles";

const WIDE_QUERY = "(min-width: 1024px)";
function subscribeWide(cb: () => void) {
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
const readWide = () => window.matchMedia(WIDE_QUERY).matches;

const ROUND_BUTTON =
  "glass flex h-12 w-12 items-center justify-center rounded-full text-cyan-50/80 transition-colors hover:text-cyan-50";

function JarvisInterface() {
  const jarvis = useJarvis();
  // Wide screens: chat docked on the right. Small screens: chat drawer.
  const wide = useSyncExternalStore(subscribeWide, readWide, () => false);
  const [chatOpen, setChatOpen] = useState(false);
  const closeChat = useCallback(() => setChatOpen(false), []);
  const [seenCount, setSeenCount] = useState(0);
  const [gender, setGender] = useState<PersonaGender | null>(null);

  // The face follows the gender of the agent's ElevenLabs voice.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/persona")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { gender?: string } | null) => {
        if (!cancelled) setGender(d?.gender === "male" ? "male" : "female");
      })
      .catch(() => !cancelled && setGender("female"));
    return () => {
      cancelled = true;
    };
  }, []);
  const { appStatus, connected, start, messages } = jarvis;
  const canStart = !connected && appStatus !== "connecting";

  // On small screens, open the chat when the agent shows something on screen.
  const last = messages.at(-1);
  const lastCardId = last?.kind === "card" ? last.id : null;
  const [handledCard, setHandledCard] = useState<string | null>(null);
  if (lastCardId && lastCardId !== handledCard) {
    setHandledCard(lastCardId);
    if (!wide) setChatOpen(true);
  }

  const chatVisible = wide || chatOpen;
  if (chatVisible && seenCount !== messages.length) setSeenCount(messages.length);
  const unread = chatVisible ? 0 : Math.max(0, messages.length - seenCount);

  const chat = (
    <ChatPanel
      messages={messages}
      thinking={appStatus === "thinking"}
      onSendText={jarvis.sendText}
      onSendFiles={jarvis.sendFiles}
      onClose={wide ? undefined : closeChat}
      error={wide ? null : jarvis.error}
      onDismissError={jarvis.dismissError}
    />
  );

  return (
    <main className="flex h-dvh w-full overflow-hidden bg-[#01040a] text-cyan-50">
     <section className="relative h-full min-w-0 flex-1">
      <div className="absolute inset-0">
        <OrbStage
          state={jarvis.orbState}
          volumes={jarvis.volumes}
          persona={gender ? PERSONAS[gender] : null}
          onActivate={canStart ? start : undefined}
        />
      </div>

      {/* Large, accessible touch target over the orb. */}
      <button
        type="button"
        onClick={start}
        disabled={!canStart}
        aria-label="Démarrer la conversation"
        className="absolute top-[40%] left-1/2 aspect-square w-[min(56vw,40vh,340px)] -translate-x-1/2 -translate-y-1/2 rounded-full focus-visible:outline-1 focus-visible:outline-offset-8 focus-visible:outline-cyan-300/40 disabled:pointer-events-none sm:top-1/2"
      />

      <header className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-5 pt-[max(1.25rem,env(safe-area-inset-top))] sm:p-8">
        <motion.h1
          initial={{ opacity: 0, letterSpacing: "0.9em" }}
          animate={{ opacity: 1, letterSpacing: "0.55em" }}
          transition={{ duration: 1.6, ease: [0.16, 1, 0.3, 1] }}
          className="font-display text-sm font-extralight text-cyan-100/90 sm:text-base"
        >
          J.A.R.V.I.S
        </motion.h1>
        <div className="pointer-events-auto flex items-center gap-4">
          <StatusIndicator status={appStatus} />
          {!wide && (
            <button
              type="button"
              onClick={() => setChatOpen(true)}
              aria-label="Ouvrir le chat"
              className="relative rounded-full p-1.5 text-cyan-100/70 transition-colors hover:text-cyan-50"
            >
              <ChatIcon />
              {unread > 0 && (
                <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-cyan-400 px-1 text-[10px] font-semibold text-black">
                  {unread > 9 ? "9+" : unread}
                </span>
              )}
            </button>
          )}
        </div>
      </header>

      <AnimatePresence>
        {appStatus === "offline" && (
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.6, delay: 0.4 }}
            className="hud-label pointer-events-none absolute inset-x-0 top-[40%] mt-[32vw] text-center sm:top-1/2 sm:mt-[26vh]"
          >
            Touchez l&apos;hologramme pour parler
          </motion.p>
        )}
      </AnimatePresence>

      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-8">
        <AnimatePresence>
          {jarvis.error && (
            <motion.div
              role="alert"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              className="glass mx-4 flex max-w-md items-start gap-3 rounded-xl border-rose-400/25 px-4 py-3 text-sm text-rose-100/90"
            >
              <span className="flex-1">{jarvis.error}</span>
              <button
                type="button"
                onClick={jarvis.dismissError}
                aria-label="Fermer le message"
                className="text-rose-100/60 hover:text-rose-50"
              >
                <CloseIcon width={16} height={16} />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <Subtitles messages={jarvis.messages} />

        <AnimatePresence>
          {connected && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              transition={{ duration: 0.4 }}
              className="flex items-center gap-4"
            >
              <button
                type="button"
                onClick={jarvis.toggleMute}
                aria-pressed={jarvis.isMuted}
                aria-label={jarvis.isMuted ? "Réactiver le micro" : "Couper le micro"}
                className={`${ROUND_BUTTON} ${jarvis.isMuted ? "text-amber-200" : ""}`}
              >
                {jarvis.isMuted ? <MicOffIcon /> : <MicIcon />}
              </button>
              <button
                type="button"
                onClick={jarvis.stop}
                aria-label="Terminer la conversation"
                className={`${ROUND_BUTTON} text-rose-200/90 hover:text-rose-100`}
              >
                <HangUpIcon />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

     </section>

      {wide ? (
        <aside
          aria-label="Chat avec Jarvis"
          className="h-full w-[420px] shrink-0 border-l border-cyan-300/10 bg-[#020a14]/90 xl:w-[520px]"
        >
          {chat}
        </aside>
      ) : (
        <AnimatePresence>
          {chatOpen && (
            <motion.aside
              aria-label="Chat avec Jarvis"
              className="absolute inset-0 z-30 bg-[#020a14]/97 backdrop-blur-md"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            >
              {chat}
            </motion.aside>
          )}
        </AnimatePresence>
      )}
    </main>
  );
}

export default function JarvisApp() {
  return (
    <ConversationProvider>
      <MotionConfig reducedMotion="user">
        <JarvisInterface />
      </MotionConfig>
    </ConversationProvider>
  );
}
