/**
 * One place that turns the two WhatsApp status endpoints into the SINGLE piece
 * of truth both dashboards render: is the channel actually usable, and if not,
 * why. Before this, v3 only asked `meta/status` (does a DB row exist?) and so
 * showed a green "Live" pill for a number whose token had been revoked at Meta,
 * while v2 lumped that same revoked-token case in with "verification pending"
 * and told the partner to finish verifying — advice that does nothing for a
 * disconnected number. Deriving the level here keeps the two surfaces in
 * agreement and makes a real disconnection/error impossible to mislabel.
 *
 * Client-safe: pure data-in/data-out, no server imports.
 */

/** Shape returned by GET /api/whatsapp/meta/health. */
export type WaHealthResponse = {
  connected: boolean;
  name?: string | null;
  businessVerified?: boolean;
  businessVerificationStatus?: string | null;
  /** Meta's can_send_message: AVAILABLE | LIMITED | BLOCKED | RESTRICTED | UNKNOWN. */
  canSendMessage?: string;
  verificationIssue?: boolean;
  paymentIssue?: boolean;
  issues?: Array<{ code: number; description: string; solution?: string }>;
  /** Set when the Graph call itself failed — the classic revoked/expired token. */
  error?: string;
};

/**
 * Levels, worst-first:
 * - `disconnected` — no number linked at all (or the row is gone). "Connect".
 * - `error`        — a number IS linked but Meta rejects our token: the partner
 *                    removed our app / the token expired. This is the
 *                    "got disconnected" case the DB row alone can't see. "Reconnect".
 * - `blocked`      — linked & authorised, but Meta has blocked/restricted
 *                    messaging, so replies and updates won't send. "Fix".
 * - `unverified`   — linked & can send, but business verification is pending
 *                    (limits some template types). "Verify".
 * - `ok`           — linked, authorised, verified. Nothing to show.
 */
export type WaHealthLevel =
  | "disconnected"
  | "error"
  | "blocked"
  | "unverified"
  | "ok";

export type WaHealth = {
  level: WaHealthLevel;
  /** True for the states a partner must act on (red/amber banners, dots). */
  needsAttention: boolean;
  /** Short headline for a card/banner. */
  title: string;
  /** One line of why + what to do. */
  detail: string;
  /** Verb for the action button/link. */
  cta: string;
};

const BAD_SEND = new Set(["BLOCKED", "RESTRICTED", "UNAVAILABLE"]);

/**
 * @param statusConnected  `connected` from GET /meta/status (a DB row exists).
 * @param health           the GET /meta/health body, or null if it wasn't/couldn't be fetched.
 *
 * A null `health` means "connected, but health unknown" (the check was skipped
 * or the request itself threw) — we deliberately DON'T raise an alarm on that,
 * so a flaky health probe never cries "disconnected" on a working number. Only a
 * health response that positively reports a problem downgrades the level.
 */
export function deriveWaHealth(
  statusConnected: boolean,
  health: WaHealthResponse | null,
): WaHealth {
  if (!statusConnected || health?.connected === false) {
    return {
      level: "disconnected",
      needsAttention: true,
      title: "WhatsApp not connected",
      detail:
        "Link your WhatsApp Business number to take orders and send live updates on chat.",
      cta: "Connect",
    };
  }

  if (health?.error) {
    return {
      level: "error",
      needsAttention: true,
      title: "WhatsApp disconnected",
      detail: `We can't reach your WhatsApp number anymore — reconnect it to keep replying to customers. (${health.error})`,
      cta: "Reconnect",
    };
  }

  const canSend = (health?.canSendMessage || "UNKNOWN").toUpperCase();
  if (BAD_SEND.has(canSend)) {
    const issue = health?.issues?.[0];
    return {
      level: "blocked",
      needsAttention: true,
      title: "WhatsApp messaging blocked",
      detail:
        issue?.description
          ? `${issue.description}${issue.solution ? ` — ${issue.solution}` : ""}`
          : "Meta has blocked outgoing messages, so replies and order updates won't send.",
      cta: "Fix",
    };
  }

  if (health && (health.businessVerified === false || health.verificationIssue)) {
    return {
      level: "unverified",
      needsAttention: true,
      title: "WhatsApp verification pending",
      detail:
        "Your number is connected, but Meta business verification is still pending — complete it to send without limits.",
      cta: "Verify",
    };
  }

  return {
    level: "ok",
    needsAttention: false,
    title: "WhatsApp connected",
    detail: "Connected.",
    cta: "Manage",
  };
}
