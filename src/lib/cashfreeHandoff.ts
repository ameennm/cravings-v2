/**
 * The note checkout leaves itself while the customer is on the payment screen.
 *
 * ── Why it is not just sessionStorage ────────────────────────────────────────
 *
 * Two Cashfree flows come back to us. The embedded sheet never leaves the
 * document, so an in-memory value is enough. The hosted redirect tears the
 * document down, so only sessionStorage survives — which is why the note was
 * written there in the first place.
 *
 * The mistake was making that write load-bearing. `sessionStorage.setItem`
 * throws `QuotaExceededError` when the area is full or unwritable, and it was
 * called *after* the order row had been created and loyalty points debited, so
 * the throw aborted a payment that was otherwise fine and stranded a
 * `pending_payment` order. A convenience note must never be able to do that.
 *
 * So the note now goes to three places, in descending order of durability:
 *
 *   1. sessionStorage  — survives the hosted redirect (best effort)
 *   2. this module      — survives the embedded flow, always works
 *   3. `?cf_order=`     — always in the return URL; the order id is recoverable
 *                         from it via `getOrderByCashfreeId`
 *
 * Callers read (1) then (2); the checkout falls back to (3) on mount when both
 * are empty.
 */

import { session } from "@/lib/safeStorage";

export type CashfreeHandoff = {
  cfOrderId: string;
  orderId: string | null;
  partnerId: string;
  amount: number | null;
  orderType?: string | null;
  address?: string | null;
  customerName?: string | null;
  orderNote?: string | null;
  selectedLocation?: string | null;
  discountId?: string | null;
  prebooking?: unknown;
};

export const CF_PENDING_KEY = "cashfree_pending_order";

/**
 * Module scope rather than a React ref: the embedded flow keeps the same module
 * instance alive across the checkout's own remounts, and the redirect flow
 * cannot be served by any in-page value anyway.
 */
let inMemory: CashfreeHandoff | null = null;

/** Write the note everywhere it can go. Never throws. */
export function rememberCashfreeHandoff(payload: CashfreeHandoff): void {
  inMemory = payload;
  session.set(CF_PENDING_KEY, JSON.stringify(payload));
}

/** The note, from whichever carrier still has it. */
export function readCashfreeHandoff(): CashfreeHandoff | null {
  const raw = session.get(CF_PENDING_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as CashfreeHandoff;
      if (parsed?.cfOrderId) return parsed;
    } catch {
      // A corrupt entry used to crash the checkout on mount (the JSON.parse in
      // the redirect-return effect had no catch around it). Ignore it and fall
      // through to the in-memory copy.
    }
  }
  return inMemory;
}

/** Drop the note from every carrier once the payment is settled. */
export function forgetCashfreeHandoff(): void {
  inMemory = null;
  session.remove(CF_PENDING_KEY);
}

/**
 * The Cashfree order id from the return URL, if we were redirected back.
 *
 * Cashfree always returns the customer to `…?cf_order=<id>&back=true`, so this
 * is the one carrier that cannot be lost to a storage failure.
 */
export function cfOrderIdFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return new URLSearchParams(window.location.search).get("cf_order");
  } catch {
    return null;
  }
}

/** Strip `cf_order` so a remount (or a shared URL) doesn't re-enter verification. */
export function clearCfOrderFromUrl(): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("cf_order")) return;
    url.searchParams.delete("cf_order");
    window.history.replaceState({}, "", url.toString());
  } catch {
    /* history is unavailable in some embedded contexts — harmless */
  }
}
