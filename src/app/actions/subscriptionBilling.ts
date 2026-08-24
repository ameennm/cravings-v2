"use server";

import { fetchFromHasuraServer } from "@/lib/hasuraServerClient";

/**
 * The live state of a partner's Razorpay subscription.
 *
 * ── Why this exists ──────────────────────────────────────────────────────────
 *
 * The billing card used to show `subscription_details.expiryDate`, a date we
 * DERIVE at checkout as startDate + plan.period_days and then never touch again.
 * Razorpay owns this schedule, and it drifts from our copy immediately:
 *
 *   Frusette        stored 2026-08-31   Razorpay charges 2026-09-01
 *   Chiqby          stored 2026-09-20   Razorpay charges 2026-09-21
 *   CUP OF COFFEE   stored "active", expires 2027-06-13
 *                   Razorpay: HALTED, next attempt 2026-09-12, 3 unpaid invoices
 *
 * The last one is the point. A stored date cannot know that a mandate stopped
 * collecting, so the partner is shown a healthy subscription nine months out
 * while their autopay has actually failed three times. Asking Razorpay is the
 * only way to answer "when am I next charged" and "is autopay still on".
 *
 * Credentials are RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET — the same pair
 * razorpay_payments.ts uses to CREATE subscriptions. That matters: a
 * subscription can only be read by the account that made it, so reading with a
 * different key silently returns "id not found" for every live partner.
 */

export type SubscriptionBilling = {
  ok: boolean;
  /** Nothing to ask Razorpay about — a manual/legacy plan with no subscription. */
  noSubscription?: boolean;
  subscriptionId?: string;
  /** Razorpay's own status: created | authenticated | active | pending | halted | cancelled | completed | expired */
  status?: string;
  /** Whether the mandate is still collecting. `halted` is the one that matters:
   *  the subscription exists and looks alive but has stopped taking money. */
  autopayOn?: boolean;
  /** upi | card | emandate … — how the mandate charges. */
  paymentMethod?: string | null;
  /** ISO. The next charge Razorpay will actually attempt. */
  nextChargeAt?: string | null;
  currentStart?: string | null;
  currentEnd?: string | null;
  /** ISO of the most recent PAID invoice, and what it collected (major units). */
  lastPaidAt?: string | null;
  lastPaidAmount?: number | null;
  lastPaymentId?: string | null;
  paidCount?: number | null;
  remainingCount?: number | null;
  totalCount?: number | null;
  /** Invoices raised but not paid — the visible symptom of a failing mandate. */
  unpaidInvoices?: number;
  error?: string;
};

const iso = (unix: unknown): string | null => {
  const n = Number(unix);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : null;
};

/** Statuses in which Razorpay will still attempt a charge on its own. */
const COLLECTING = new Set(["active", "authenticated", "pending"]);

async function rz(path: string): Promise<any> {
  const id = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!id || !secret) throw new Error("Razorpay keys not configured");
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
    },
    // Billing is read on demand and must never be served stale.
    cache: "no-store",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body?.error?.description || `Razorpay ${res.status}`);
  }
  return body;
}

export async function getSubscriptionBilling(
  partnerId: string,
): Promise<SubscriptionBilling> {
  if (!partnerId) return { ok: false, error: "partnerId required" };

  let subId = "";
  try {
    const d: any = await fetchFromHasuraServer(
      `query SubForBilling($id: uuid!) {
         partners_by_pk(id: $id) { subscription_details }
       }`,
      { id: partnerId },
    );
    const sd = d?.partners_by_pk?.subscription_details;
    const parsed = typeof sd === "string" ? JSON.parse(sd || "{}") : sd || {};
    subId = String(parsed?.razorpay_subscription_id || "");
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "lookup failed" };
  }

  // A plan bought manually, or one from before subscriptions existed, has no id.
  // That is a normal state, not a failure — the caller falls back to the stored
  // dates rather than showing an error.
  if (!subId) return { ok: true, noSubscription: true };

  try {
    const sub = await rz(`/subscriptions/${subId}`);

    // Last PAYMENT, not last invoice: Razorpay raises an invoice per cycle and
    // leaves it `issued` when the mandate fails, so the newest invoice is often
    // one that was never collected.
    let lastPaidAt: string | null = null;
    let lastPaidAmount: number | null = null;
    let lastPaymentId: string | null = null;
    let unpaidInvoices = 0;
    try {
      const inv = await rz(`/invoices?subscription_id=${subId}&count=100`);
      const items: any[] = Array.isArray(inv?.items) ? inv.items : [];
      unpaidInvoices = items.filter((i) => i?.status === "issued").length;
      const paid = items
        .filter((i) => i?.status === "paid" && Number(i?.paid_at) > 0)
        .sort((a, b) => Number(b.paid_at) - Number(a.paid_at));
      if (paid[0]) {
        lastPaidAt = iso(paid[0].paid_at);
        lastPaidAmount =
          Number.isFinite(Number(paid[0].amount)) ? Number(paid[0].amount) / 100 : null;
        lastPaymentId = paid[0].payment_id ?? null;
      }
    } catch {
      // The subscription itself is the answer to the important questions; a
      // failed invoice read costs the "last paid" line, not the whole card.
    }

    return {
      ok: true,
      subscriptionId: subId,
      status: sub?.status ?? undefined,
      autopayOn: COLLECTING.has(String(sub?.status || "")),
      paymentMethod: sub?.payment_method ?? null,
      nextChargeAt: iso(sub?.charge_at),
      currentStart: iso(sub?.current_start),
      currentEnd: iso(sub?.current_end),
      lastPaidAt,
      lastPaidAmount,
      lastPaymentId,
      paidCount: sub?.paid_count ?? null,
      remainingCount: sub?.remaining_count ?? null,
      totalCount: sub?.total_count ?? null,
      unpaidInvoices,
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Razorpay read failed" };
  }
}
