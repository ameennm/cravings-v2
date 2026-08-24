"use client";

import * as React from "react";

import { getDeliveryConnections } from "@/app/actions/deliveryConnect";
import type { ProviderConnection } from "@/lib/deliveryBridgeTypes";

/**
 * "You WERE connected to Porter/Rapido, and you aren't any more."
 *
 * A bridge login is an OTP session that expires, and can be blocked or disabled
 * upstream. When it lapses, dispatch simply stops finding riders — the partner's
 * first clue is orders sitting unassigned, because nothing outside the settings
 * screen ever said the login had gone. This is what lets an order surface it.
 *
 * Deliberately NOT "not connected": a partner who never linked an account has
 * nothing to reconnect, and nagging them about a provider they don't use is
 * noise. The signal is owning accounts while none of them is live.
 */

export type OutageProvider = "porter" | "rapido";

export interface ProviderOutage {
  provider: OutageProvider;
  /** "Porter" / "Rapido" — for prose. */
  label: string;
  /** Why it is down, in partner language. */
  reason: string;
  /** How many logins this partner has for the provider, all of them dead. */
  accounts: number;
}

const LABEL: Record<OutageProvider, string> = {
  porter: "Porter",
  rapido: "Rapido",
};

/** The bridge's account status, said plainly. */
function reasonFor(conn: ProviderConnection): string {
  const statuses = new Set(conn.accounts.map((a) => a.status));
  if (statuses.has("token_expired")) return "the login session expired";
  if (statuses.has("blocked")) return "the account is blocked";
  if (statuses.has("disabled")) return "the account is disabled";
  if (statuses.has("pending_otp")) return "the login was never completed";
  if (statuses.has("none")) return "the account is no longer on the bridge";
  return "the login is no longer active";
}

/**
 * A provider counts as dropped when this partner OWNS logins for it and not one
 * of them is usable.
 *
 * `connected` already folds in the shared-group case — a partner can dispatch
 * through a group they never personally logged into — so a false alarm needs
 * BOTH their own accounts to be dead and the group to be empty, which is
 * exactly the situation worth warning about.
 *
 * When the bridge itself is unreachable `getDeliveryConnections` reports
 * everything configured as connected with status "unknown", so an outage on our
 * side can never masquerade as the partner's login having lapsed.
 */
function outageOf(
  provider: OutageProvider,
  conn: ProviderConnection | undefined,
): ProviderOutage | null {
  if (!conn) return null;
  if (conn.connected) return null;
  if (conn.status === "unknown") return null;
  if (!conn.accounts.length) return null;
  return {
    provider,
    label: LABEL[provider],
    reason: reasonFor(conn),
    accounts: conn.accounts.length,
  };
}

/* ------------------------------------------------------------------ cache */

/**
 * One bridge round trip per partner per minute, shared by every caller.
 *
 * `getDeliveryConnections` talks to the bridge with an 8s timeout, and order
 * details are opened over and over through a shift — without this, every open
 * would be another request for an answer that changes maybe twice a week.
 */
const TTL_MS = 60_000;

interface Entry {
  at: number;
  value: ProviderOutage[];
  inflight?: Promise<ProviderOutage[]>;
}

const cache = new Map<string, Entry>();

/** Drop the memo — call after a connect/disconnect so the warning updates. */
export function clearDeliveryConnectionCache(partnerId?: string): void {
  if (partnerId) cache.delete(partnerId);
  else cache.clear();
}

async function load(partnerId: string): Promise<ProviderOutage[]> {
  const hit = cache.get(partnerId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  if (hit?.inflight) return hit.inflight;

  const inflight = (async () => {
    try {
      const res = await getDeliveryConnections({ partnerId });
      if (!res.ok) return [];
      return [
        outageOf("porter", res.porter),
        outageOf("rapido", res.rapido),
      ].filter(Boolean) as ProviderOutage[];
    } catch {
      // The bridge being unreachable is not the partner's login being dead.
      return [];
    }
  })();

  cache.set(partnerId, { at: 0, value: hit?.value ?? [], inflight });
  const value = await inflight;
  cache.set(partnerId, { at: Date.now(), value });
  return value;
}

/**
 * Providers this partner connected and has since lost.
 *
 * Returns `[]` until the answer arrives, so a screen renders immediately and the
 * warning appears a beat later rather than holding the order behind a spinner.
 * Pass `enabled: false` wherever the answer cannot matter — a takeaway order, a
 * partner without the bridge — and no request is made at all.
 */
export function useProviderOutages(
  partnerId: string | undefined,
  enabled: boolean,
): ProviderOutage[] {
  const [outages, setOutages] = React.useState<ProviderOutage[]>([]);

  React.useEffect(() => {
    if (!enabled || !partnerId) {
      setOutages([]);
      return;
    }
    let alive = true;
    void load(partnerId).then((v) => {
      if (alive) setOutages(v);
    });
    return () => {
      alive = false;
    };
  }, [partnerId, enabled]);

  return outages;
}

/** One sentence naming what is down. */
export function outageSentence(outages: ProviderOutage[]): string {
  if (!outages.length) return "";
  const names = outages.map((o) => o.label);
  const who =
    names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  if (outages.length === 1) {
    return `Your ${who} account is disconnected — ${outages[0].reason}.`;
  }
  return `Your ${who} accounts are disconnected.`;
}
