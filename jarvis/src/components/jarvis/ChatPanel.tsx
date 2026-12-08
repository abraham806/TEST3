"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import type { Transcript } from "@/lib/jarvis/types";
import { CloseIcon, PaperclipIcon, SendIcon } from "./icons";
import { Markdown } from "./Markdown";

const ACCEPT = "image/*,application/pdf,text/*,.md,.json,.csv,.ts,.tsx,.js,.jsx,.py,.html,.css";
const MAX_FILE_MB = 10;

interface ChatPanelProps {
  messages: Transcript[];
  thinking: boolean;
  onSendText: (text: string) => void;
  onSendFiles: (files: File[], text: string) => void;
  /** Shown on small screens, where the panel is a drawer. */
  onClose?: () => void;
  /** Shown inside the panel when it covers the main error toast. */
  error?: string | null;
  onDismissError?: () => void;
}

const URL_RE = /(https?:\/\/[^\s<>"')]+)/g;

/** Plain text with clickable links. */
function Linkified({ text }: { text: string }) {
  return (
    <>
      {text.split(URL_RE).map((part, i) =>
        i % 2 === 1 ? (
          <a
            key={i}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all text-cyan-300 underline decoration-cyan-300/40 underline-offset-2"
          >
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </>
  );
}

function formatTime(at: number) {
  return new Date(at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

export function ChatPanel({
  messages,
  thinking,
  onSendText,
  onSendFiles,
  onClose,
  error,
  onDismissError,
}: ChatPanelProps) {
  const router = useRouter();
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages.length, thinking]);

  // Grow the textarea with its content, up to a limit.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [draft]);

  function addFiles(list: FileList | File[]) {
    const next: File[] = [];
    for (const f of Array.from(list)) {
      if (f.size > MAX_FILE_MB * 1024 * 1024) {
        setFileError(`« ${f.name} » dépasse ${MAX_FILE_MB} Mo.`);
        continue;
      }
      next.push(f);
    }
    if (next.length) setFileError(null);
    setFiles((prev) => [...prev, ...next].slice(0, 5));
  }

  function submit() {
    const text = draft.trim();
    if (!text && !files.length) return;
    if (files.length) onSendFiles(files, text);
    else onSendText(text);
    setDraft("");
    setFiles([]);
    setFileError(null);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const pasted = Array.from(e.clipboardData.files);
    if (pasted.length) {
      e.preventDefault();
      addFiles(pasted);
    }
  }

  async function logout() {
    await fetch("/api/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b border-cyan-300/10 px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-3 lg:pt-4">
        <span className="hud-label">Atelier</span>
        <div className="flex items-center gap-3">
          <button type="button" onClick={logout} className="hud-label text-[10px] hover:text-cyan-50">
            Déconnexion
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer le chat"
              className="rounded-full p-1.5 text-cyan-100/60 hover:text-cyan-50"
            >
              <CloseIcon />
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
        {messages.length === 0 && (
          <div className="mt-6 space-y-3 text-sm text-cyan-100/45">
            <p>Parlez à Jarvis ou écrivez ici. Le code, les liens et les détails s&apos;afficheront dans ce chat.</p>
            <p>Vous pouvez coller un lien, du code, ou joindre une capture d&apos;écran ou un fichier.</p>
          </div>
        )}

        {messages.map((m) =>
          m.kind === "card" ? (
            <article key={m.id} className="rounded-xl border border-cyan-300/15 bg-cyan-950/20 px-4 py-3">
              <div className="mb-1 flex items-baseline justify-between gap-3">
                <span className="text-[13px] font-semibold text-cyan-100">{m.title || "Jarvis"}</span>
                <span className="shrink-0 text-[10px] text-cyan-100/35">{formatTime(m.at)}</span>
              </div>
              <Markdown>{m.text}</Markdown>
            </article>
          ) : m.role === "user" ? (
            <div key={m.id} className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl rounded-br-md bg-cyan-400/12 px-3.5 py-2 text-sm text-cyan-50/90">
                {m.files?.length ? (
                  <div className="mb-1 flex flex-wrap gap-1.5">
                    {m.files.map((name) => (
                      <span key={name} className="rounded bg-black/30 px-1.5 py-0.5 text-[11px] text-cyan-100/70">
                        📎 {name}
                      </span>
                    ))}
                  </div>
                ) : null}
                {m.text && (
                  <p className="leading-relaxed break-words whitespace-pre-wrap">
                    <Linkified text={m.text} />
                  </p>
                )}
                <div className="mt-0.5 text-right text-[10px] text-cyan-100/35">
                  {m.kind === "speech" ? "🎙 " : ""}
                  {formatTime(m.at)}
                </div>
              </div>
            </div>
          ) : (
            <div key={m.id} className="max-w-[90%] text-sm leading-relaxed text-cyan-50/80">
              <span className="hud-label mr-2 text-[10px]">Jarvis</span>
              {m.text}
            </div>
          ),
        )}

        {thinking && (
          <div className="flex items-center gap-1.5 pl-1" aria-label="Jarvis réfléchit">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-300/70"
                style={{ animationDelay: `${i * 0.2}s` }}
              />
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="border-t border-cyan-300/10 px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4">
        {error && (
          <div role="alert" className="mb-2 flex items-start gap-2 rounded-lg border border-rose-400/25 bg-rose-950/30 px-3 py-2 text-xs text-rose-100/90">
            <span className="flex-1">{error}</span>
            {onDismissError && (
              <button type="button" onClick={onDismissError} aria-label="Fermer le message" className="text-rose-100/60 hover:text-rose-50">
                ✕
              </button>
            )}
          </div>
        )}
        {(files.length > 0 || fileError) && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            {files.map((f, i) => (
              <span
                key={`${f.name}-${i}`}
                className="flex items-center gap-1 rounded-md bg-cyan-300/10 px-2 py-1 text-[11px] text-cyan-100/80"
              >
                📎 {f.name}
                <button
                  type="button"
                  aria-label={`Retirer ${f.name}`}
                  onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                  className="text-cyan-100/50 hover:text-cyan-50"
                >
                  ✕
                </button>
              </span>
            ))}
            {fileError && <span className="text-[11px] text-rose-200/80">{fileError}</span>}
          </div>
        )}
        <div className="flex items-end gap-2 rounded-2xl border border-cyan-300/15 bg-black/30 p-1.5 focus-within:border-cyan-300/35">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label="Joindre un fichier"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-cyan-100/60 hover:bg-cyan-300/10 hover:text-cyan-50"
          >
            <PaperclipIcon />
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              if (e.target.files) addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            rows={1}
            placeholder="Écrire à Jarvis, coller un lien ou du code…"
            className="max-h-[180px] min-h-9 flex-1 resize-none bg-transparent py-2 text-sm text-cyan-50 placeholder:text-cyan-100/30 focus:outline-none"
          />
          <button
            type="button"
            onClick={submit}
            disabled={!draft.trim() && !files.length}
            aria-label="Envoyer"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-400/20 text-cyan-50 transition-colors hover:bg-cyan-400/30 disabled:bg-transparent disabled:text-cyan-100/25"
          >
            <SendIcon />
          </button>
        </div>
      </div>
    </div>
  );
}
