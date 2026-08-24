/**
 * Storage that cannot take the page down with it.
 *
 * ── Why this exists ──────────────────────────────────────────────────────────
 *
 * `localStorage` / `sessionStorage` are the two APIs in the browser that look
 * like plain property access but throw. They throw when the origin's storage is
 * disabled (third-party-cookie blocking, "block all cookies", a locked-down
 * in-app WebView) — a `SecurityError` on the very first *read* — and they throw
 * `QuotaExceededError` on a *write* once the area is full, corrupted, or the
 * device is out of disk.
 *
 * Checkout learned this the hard way. `handleCashfreePayAndPlaceOrder` wrote a
 * ~200-byte handoff note to sessionStorage between creating the order row and
 * opening the Cashfree sheet. On a device whose sessionStorage area could not
 * be written, that one line threw — *after* the order was inserted as
 * `pending_payment`, stock was decremented and loyalty points were debited —
 * and the customer got "Payment failed: Failed to execute 'setItem' on
 * 'Storage'" without ever seeing a payment screen. A note we keep for our own
 * convenience must never be able to do that.
 *
 * So: every helper here returns instead of throwing, and a write that hits the
 * quota tries to make room from our OWN disposable keys before giving up. If
 * the area still refuses, the value goes into an in-memory map so the current
 * page keeps working — it just won't survive a reload.
 *
 * ── The two areas are independent ────────────────────────────────────────────
 *
 * Measured in Chromium: localStorage and sessionStorage each get their own
 * ~5M-UTF-16-character (~10MB) quota, and filling one does NOT make the other
 * throw. So "sessionStorage is full" is never explained by a big cart or a big
 * `order-storage`; treat and reclaim the areas separately.
 */

type AreaName = "local" | "session";

/** Last-resort per-area map so a page still works when storage is unwritable. */
const memory: Record<AreaName, Map<string, string>> = {
  local: new Map(),
  session: new Map(),
};

/**
 * Reading `window.localStorage` is itself a throwing operation when storage is
 * blocked, which is why this is wrapped and not a module-level const.
 */
function rawArea(area: AreaName): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return area === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

function isQuotaError(e: unknown): boolean {
  const err = e as { name?: string; code?: number } | null;
  if (!err) return false;
  return (
    err.name === "QuotaExceededError" ||
    err.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    err.code === 22 || // Chrome/Safari
    err.code === 1014 // Firefox
  );
}

/**
 * Keys we are allowed to delete to make room, in the order we're willing to
 * lose them. Everything here is either a one-shot flag we can safely re-derive,
 * a cache of server state, or telemetry — never something the customer typed.
 *
 * Tier 1 is free: dead weight whose absence changes nothing the customer sees.
 * Tier 2 costs something (a dashboard re-fetch, some analytics events) and only
 * runs when tier 1 didn't buy enough room.
 */
const RECLAIM_TIER_1: RegExp[] = [
  // One-shot "already handled this payment" flags. A completed payment's flag
  // has no job left to do; the pending one is protected by `keep` below.
  /^cf_done_/,
  // One-shot "already fired the GTM purchase event" flags, one per order id,
  // never cleaned up. Pure accumulation.
  /^gtm-purchase-fired:/,
  // Per-partner dismissal / onboarding flags — worst case a banner reappears.
  /^notices_dismissed_/,
  /^mt_v6_onboarded_/,
  /^mt_from_brand_/,
  /^whatsapp_qrs_scanned$/,
  /_rating$/,
  // Partner-dashboard leftovers. Megabytes if this browser was ever used to
  // bulk-upload a menu, and worthless on a customer's checkout.
  /^bulkMenuItems$/,
  /^imageProcessingState$/,
  // Cached server state: the dashboard order list re-subscribes on mount.
  /^order-subscription-storage$/,
];

const RECLAIM_TIER_2: RegExp[] = [
  // Another partner's remembered delivery address. The current partner's is
  // protected by `keep`; the rest are a convenience we can rebuild.
  /^last-delivery-location:/,
  /^hotel-.*-(whatsapp-area|selected-area)$/,
  /^recent-address-searches$/,
  // Unbounded third-party telemetry queues (the Apollo website tracker writes
  // `<appId>_eventQueue` and only drains it when its endpoint is reachable, so
  // it grows without limit behind an ad-blocker or a captive network). Losing
  // queued marketing events is strictly better than losing the order.
  /_eventQueue$/,
];

/**
 * Keys the caller must not lose in this write — the key being written, plus
 * anything the caller names (e.g. the in-flight payment's own `cf_done_` flag).
 */
function sweep(area: AreaName, patterns: RegExp[], keep: Set<string>): number {
  const store = rawArea(area);
  if (!store) return 0;
  let freed = 0;
  const doomed: string[] = [];
  try {
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (!key || keep.has(key)) continue;
      if (patterns.some((p) => p.test(key))) doomed.push(key);
    }
    for (const key of doomed) {
      freed += (key.length + (store.getItem(key) || "").length) * 2;
      store.removeItem(key);
    }
  } catch {
    /* iterating a hostile storage object — take whatever we managed to free */
  }
  return freed;
}

/** Read a key. Never throws; falls back to whatever we stashed in memory. */
export function safeGetItem(area: AreaName, key: string): string | null {
  const store = rawArea(area);
  if (store) {
    try {
      const v = store.getItem(key);
      if (v !== null) return v;
    } catch {
      /* fall through to memory */
    }
  }
  return memory[area].get(key) ?? null;
}

/**
 * Write a key. Never throws.
 *
 * Returns whether the value reached real browser storage — `false` means it
 * lives only in memory and will not survive a reload, which some callers care
 * about (the Cashfree redirect handoff) and most don't.
 */
export function safeSetItem(area: AreaName, key: string, value: string): boolean {
  // Mirror into memory first, unconditionally: if the real write fails we still
  // want reads within this page to see the value.
  memory[area].set(key, value);

  const store = rawArea(area);
  if (!store) return false;

  try {
    store.setItem(key, value);
    return true;
  } catch (e) {
    if (!isQuotaError(e)) return false;
  }

  // Out of room. Drop our own dead weight and try again before giving up — a
  // full area otherwise stays full forever, because nothing else in the app
  // ever deletes these keys.
  const keep = new Set([key]);
  sweep(area, RECLAIM_TIER_1, keep);
  try {
    store.setItem(key, value);
    return true;
  } catch (e) {
    if (!isQuotaError(e)) return false;
  }

  sweep(area, RECLAIM_TIER_2, keep);
  try {
    store.setItem(key, value);
    console.warn(`[safeStorage] ${area}Storage was full; reclaimed space to write "${key}"`);
    return true;
  } catch {
    console.warn(
      `[safeStorage] ${area}Storage is full and could not be reclaimed; "${key}" is in memory only`,
    );
    return false;
  }
}

/** Delete a key. Never throws. */
export function safeRemoveItem(area: AreaName, key: string): void {
  memory[area].delete(key);
  const store = rawArea(area);
  if (!store) return;
  try {
    store.removeItem(key);
  } catch {
    /* nothing to do */
  }
}

/** Convenience wrappers so call sites read as prose. */
export const local = {
  get: (key: string) => safeGetItem("local", key),
  set: (key: string, value: string) => safeSetItem("local", key, value),
  remove: (key: string) => safeRemoveItem("local", key),
};

export const session = {
  get: (key: string) => safeGetItem("session", key),
  set: (key: string, value: string) => safeSetItem("session", key, value),
  remove: (key: string) => safeRemoveItem("session", key),
};

/**
 * A `Storage`-shaped object for zustand's `createJSONStorage`.
 *
 * This used to probe localStorage once with a test write and, if that threw,
 * return a permanent no-op for the lifetime of the store. Two problems: one
 * transient full moment silently disabled persistence for the whole session,
 * and — worse — a store that could no longer write could never shrink an
 * oversized blob it had already written, so a full area stayed full. Resolving
 * per call with an in-memory fallback means persistence comes back by itself
 * the moment storage does.
 */
export function getSafeStorage(area: AreaName = "local"): Storage {
  return {
    get length(): number {
      return rawArea(area)?.length ?? memory[area].size;
    },
    clear(): void {
      memory[area].clear();
      try {
        rawArea(area)?.clear();
      } catch {
        /* ignore */
      }
    },
    getItem(key: string): string | null {
      return safeGetItem(area, key);
    },
    key(index: number): string | null {
      try {
        const k = rawArea(area)?.key(index);
        if (k != null) return k;
      } catch {
        /* fall through */
      }
      return Array.from(memory[area].keys())[index] ?? null;
    },
    removeItem(key: string): void {
      safeRemoveItem(area, key);
    },
    setItem(key: string, value: string): void {
      safeSetItem(area, key, value);
    },
  };
}
