import { NextRequest, NextResponse } from "next/server";

import { getDispatchTracking } from "@/app/actions/porterBridge";
import { fetchFromHasuraServer } from "@/lib/hasuraServerClient";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Notices when a Porter/Rapido rider has actually picked the order up.
 *
 * ── Why this exists ─────────────────────────────────────────────────────────
 *
 * The delivery bridge has no webhook. Its booking status is only ever seen when
 * something asks for it, and the only things that ask are two admin panels that
 * poll while a partner happens to have the order open. So "the rider collected
 * the food" — the moment the customer most wants to hear about — was observed
 * by nobody unless someone was watching the screen.
 *
 * `getDispatchTracking` does all the real work: it reconciles the winning
 * provider, the rider's name and phone and the track link onto the order, and
 * (since the pickup change) advances the order to "dispatched" once the booking
 * reports the trip started. That status change fires the existing WhatsApp
 * order-event trigger, so the customer gets the same "out for delivery" message
 * they always got — just at pickup instead of whenever a partner got round to
 * pressing "Mark Dispatched".
 *
 * This route only makes sure somebody asks. It is the bridge's equivalent of
 * the delivery pool's inbound webhook, which has always mapped
 * `picked_up -> dispatched` for exactly the same reason.
 *
 * Own delivery riders are deliberately NOT here: they talk to the database
 * directly and their assignment already marks the order dispatched.
 *
 * Auth: Authorization: Bearer <CRON_SECRET> (Vercel sends it; absent = allowed,
 * mirroring the other cron routes).
 */

/** Providers whose orders ride the delivery bridge. "dispatch" is the
 *  placeholder written before a provider wins. */
const BRIDGE_PROVIDERS = ["porter", "rapido", "uber", "dispatch"];

/** The attempt is over — nothing left to poll for. */
const DEAD_STATES = ["failed", "cancelled", "no_rider", "expired", "ended", "delivered"];

/**
 * Orders with a live bridge attempt that have not reached "dispatched" yet.
 *
 * Bounded three ways so a tick can never turn into a sweep of history: only
 * pre-dispatch statuses, only a live provider state, and only the last 12 hours.
 * An order older than that whose rider never reported pickup is not going to
 * start now, and polling it forever is a request per minute per stuck order.
 */
const Q_LIVE = `
  query LiveBridgeDispatches($providers: [String!]!, $dead: [String!]!, $since: timestamptz!, $limit: Int!) {
    orders(
      where: {
        delivery_provider: { _in: $providers }
        delivery_provider_state: { _nin: $dead, _is_null: false }
        status: { _in: ["accepted", "preparing", "food_ready", "ready"] }
        created_at: { _gt: $since }
      }
      order_by: { created_at: asc }
      limit: $limit
    ) {
      id
      display_id
      delivery_provider
      delivery_provider_state
    }
  }
`;

const LOOKBACK_MS = 12 * 60 * 60 * 1000;
/** Each one is a bridge round trip; the rest drain on the next tick. */
const BATCH = 25;

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
  }

  try {
    const res = (await fetchFromHasuraServer(Q_LIVE, {
      providers: BRIDGE_PROVIDERS,
      dead: DEAD_STATES,
      since: new Date(Date.now() - LOOKBACK_MS).toISOString(),
      limit: BATCH,
    })) as { orders?: Array<{ id: string; delivery_provider_state: string | null }> };

    const live = res?.orders ?? [];
    let polled = 0;
    let failed = 0;

    for (const o of live) {
      try {
        // Everything — persisting the rider, the track link and the pickup, and
        // advancing the order — happens inside here. A poll that finds nothing
        // new is a no-op, so this is safe to run every minute.
        const r = await getDispatchTracking(o.id, { timeoutMs: 8_000 });
        if (r.ok) polled++;
        else failed++;
      } catch (e: unknown) {
        failed++;
        console.error(`[dispatch-pickup] order=${o.id}:`, e);
      }
    }

    const summary = { found: live.length, polled, failed };
    if (live.length) console.log("[dispatch-pickup]", JSON.stringify(summary));
    return NextResponse.json({ ok: true, ...summary });
  } catch (e: unknown) {
    console.error("[dispatch-pickup] failed:", e);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
