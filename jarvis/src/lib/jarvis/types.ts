export type AppStatus =
  | "offline"
  | "connecting"
  | "connected"
  | "listening"
  | "thinking"
  | "speaking"
  | "error";

export interface Transcript {
  id: string;
  role: "user" | "agent";
  /** speech: spoken line; typed: written by the user; card: shown on screen by the agent. */
  kind: "speech" | "typed" | "card";
  text: string;
  at: number;
  /** Card title (agent cards). */
  title?: string;
  /** Names of the files the user attached to this message. */
  files?: string[];
}

export const STATUS_LABELS: Record<AppStatus, string> = {
  offline: "Hors ligne",
  connecting: "Connexion…",
  connected: "Connecté",
  listening: "Écoute",
  thinking: "Réflexion",
  speaking: "Parle",
  error: "Erreur",
};
