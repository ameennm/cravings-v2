/**
 * Turning thrown things into sentences a customer can act on.
 *
 * Checkout used to toast `error.message` verbatim, so a dropped request on
 * mobile data put "Failed to fetch (hasura-prod-v2.cravings.live)" in front of
 * someone trying to buy chicken wings, and a full storage area put "Failed to
 * execute 'setItem' on 'Storage'" there. Neither tells them the one thing that
 * matters: whether to try again.
 *
 * The technical text is not discarded — callers keep logging it (and Sentry
 * keeps receiving it). It just stops being the headline.
 */

/**
 * A request that never reached a server, or whose response never came back.
 *
 * `fetch` rejects with a `TypeError` for every one of these — DNS failure, the
 * radio dropping mid-request, a captive portal, a blocked host — and the
 * message wording differs per browser ("Failed to fetch" in Chromium, "Load
 * failed" in Safari, "NetworkError when attempting to fetch resource" in
 * Firefox), so match on all of them rather than on one.
 */
export function isNetworkError(error: unknown): boolean {
  if (!error) return false;
  const e = error as { name?: string; message?: string; response?: unknown };
  // graphql-request wraps GraphQL-level failures in a ClientError that carries a
  // `response` — those reached the server and must not be retried as network.
  if (e.response) return false;
  const msg = String(e.message || error).toLowerCase();
  return (
    e.name === "TypeError" ||
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("network request failed") ||
    msg.includes("load failed") ||
    msg.includes("err_internet_disconnected") ||
    msg.includes("err_network") ||
    msg.includes("connection")
  );
}

/** A browser storage area refusing a write (full, corrupted, or disabled). */
export function isStorageError(error: unknown): boolean {
  if (!error) return false;
  const e = error as { name?: string; code?: number; message?: string };
  return (
    e.name === "QuotaExceededError" ||
    e.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    e.name === "SecurityError" ||
    e.code === 22 ||
    e.code === 1014 ||
    String(e.message || "").includes("exceeded the quota")
  );
}

/**
 * A customer-facing sentence for a failed checkout step.
 *
 * `fallback` is what to say when we have no better idea than "it didn't work" —
 * pass something specific to the step that failed.
 */
export function humanErrorMessage(error: unknown, fallback: string): string {
  if (isNetworkError(error)) {
    return "Couldn't reach the server. Check your internet connection and try again.";
  }
  if (isStorageError(error)) {
    // Only reachable if some path still writes storage without safeStorage.
    return "Your browser is out of storage space. Clear this site's data (or try a private window) and order again.";
  }
  return fallback;
}
