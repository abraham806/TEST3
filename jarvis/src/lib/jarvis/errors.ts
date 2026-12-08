export const SIGNED_URL_ERRORS: Record<string, string> = {
  unauthorized: "Session expirée. Reconnectez-vous.",
  not_configured:
    "Serveur non configuré : ELEVENLABS_API_KEY ou ELEVENLABS_AGENT_ID est manquant.",
  invalid_api_key: "Clé API ElevenLabs invalide ou sans permission sur cet agent.",
  agent_not_found: "Agent ElevenLabs introuvable. Vérifiez ELEVENLABS_AGENT_ID.",
  quota_exceeded: "Crédits ElevenLabs épuisés. Rechargez votre compte pour continuer.",
  upstream_error: "ElevenLabs ne répond pas. Réessayez dans un instant.",
};

export const MIC_ERRORS = {
  denied:
    "Accès au micro refusé. Autorisez le micro dans les réglages du navigateur, puis réessayez.",
  notFound: "Aucun micro détecté sur cet appareil.",
  busy: "Le micro est déjà utilisé par une autre application.",
  insecure: "Le micro nécessite une connexion sécurisée (HTTPS).",
  generic: "Impossible d'accéder au micro.",
};

export const CONNECTION_LOST = "Connexion perdue avec l'agent. Touchez l'hologramme pour relancer.";
export const NETWORK_ERROR = "Impossible de joindre le serveur. Vérifiez votre connexion.";

/** Turns an SDK error / disconnect message into a clear French message. */
export function describeSessionError(message: string | undefined): string {
  const raw = (message ?? "").trim();
  const m = raw.toLowerCase();
  if (/quota|credit|insufficient|limit exceeded|payment/.test(m)) return SIGNED_URL_ERRORS.quota_exceeded;
  if (/maximum duration|max duration/.test(m)) {
    return "Durée maximale de conversation atteinte. Touchez l'hologramme pour en démarrer une nouvelle.";
  }
  if (/permission|notallowed|denied/.test(m)) return MIC_ERRORS.denied;
  if (/notfound|requested device not found|no audio input/.test(m)) return MIC_ERRORS.notFound;
  if (/notreadable|could not start audio|aborterror|in use|busy/.test(m)) return MIC_ERRORS.busy;
  if (/network|websocket|socket|failed to fetch|timeout|offline|1006/.test(m)) {
    return "Connexion réseau interrompue. Vérifiez Internet, puis touchez l'hologramme pour relancer.";
  }
  // Unknown cause: show it, so the problem can be diagnosed.
  return raw ? `${CONNECTION_LOST} (Détail : ${raw.slice(0, 140)})` : CONNECTION_LOST;
}

export function describeMicError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return MIC_ERRORS.denied;
  if (name === "NotFoundError" || name === "OverconstrainedError") return MIC_ERRORS.notFound;
  if (name === "NotReadableError" || name === "AbortError") return MIC_ERRORS.busy;
  return MIC_ERRORS.generic;
}
