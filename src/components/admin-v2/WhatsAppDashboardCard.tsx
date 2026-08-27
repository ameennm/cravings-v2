"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, ChevronRight, ExternalLink } from "lucide-react";
import { FaWhatsapp } from "react-icons/fa";

import { deriveWaHealth, type WaHealth } from "@/lib/whatsapp/health";

/**
 * Dashboard WhatsApp surface:
 * - Never connected  → prominent "Connect your WhatsApp Business" card.
 * - Connected but token revoked / Meta rejects it (deriveWaHealth "error")
 *   → RED "reconnect" banner. This case used to fall through to the amber
 *   "verification pending" copy, which told partners to finish verifying a
 *   number that was actually disconnected.
 * - Connected but Meta business verification incomplete → amber "verify now" banner.
 * - Connected + healthy → renders nothing (don't clutter the dashboard).
 *
 * "blocked" is deliberately NOT surfaced here. Meta reports it for things the
 * partner cannot fix from this dashboard — a billing/payment-method problem on
 * the Meta account being the common one — so the banner sat on the dashboard
 * permanently with a "Fix now" link that led somewhere it could not be fixed.
 * The level still exists and still drives admin-v3 and the Integrations screen;
 * this surface just stops nagging about it.
 *
 * `onOpen` deep-links to Settings → Integrations.
 */
export default function WhatsAppDashboardCard({
  partnerId,
  onOpen,
}: {
  partnerId?: string;
  onOpen: () => void;
}) {
  const [health, setHealth] = useState<WaHealth | null>(null);

  useEffect(() => {
    if (!partnerId) return;
    let cancelled = false;
    (async () => {
      try {
        const sRes = await fetch(`/api/whatsapp/meta/status?partnerId=${partnerId}`);
        const s = await sRes.json();
        const connected = !!s?.connected;
        // Only ask Meta for health once a number is actually linked — there is
        // nothing to be healthy or unhealthy about otherwise.
        let h = null;
        if (connected) {
          const hRes = await fetch(`/api/whatsapp/meta/health?partnerId=${partnerId}`);
          h = hRes.ok ? await hRes.json() : null;
        }
        if (!cancelled) setHealth(deriveWaHealth(connected, h));
      } catch {
        if (!cancelled) setHealth(deriveWaHealth(false, null));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [partnerId]);

  // Nothing to nag about: still loading, connected & healthy, or blocked (see
  // the note above — not actionable from this screen).
  if (!health || health.level === "ok" || health.level === "blocked") return null;

  // Token revoked — a real problem the partner CAN fix by reconnecting, shown in
  // RED and clearly separated from the amber "just needs verification" state.
  if (health.level === "error") {
    return (
      <button
        onClick={onOpen}
        className="flex w-full items-start gap-3 rounded-2xl border border-red-300 bg-red-50 p-4 text-left transition hover:shadow-md dark:border-red-900/40 dark:bg-red-950/40"
      >
        <div className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-200 text-red-900 dark:bg-red-900 dark:text-red-200">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-sm font-bold text-red-900 dark:text-red-100">
            <FaWhatsapp className="h-4 w-4 text-emerald-600" />
            {health.title}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-red-900/80 dark:text-red-200/80">
            {health.detail}
          </p>
          <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-red-900 underline underline-offset-2 dark:text-red-100">
            {health.cta} now <ExternalLink className="h-3 w-3" />
          </span>
        </div>
      </button>
    );
  }

  if (health.level === "unverified") {
    return (
      <button
        onClick={onOpen}
        className="flex w-full items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-left transition hover:shadow-md dark:border-amber-900/40 dark:bg-amber-950/40"
      >
        <div className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-200 text-amber-900 dark:bg-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-sm font-bold text-amber-900 dark:text-amber-100">
            <FaWhatsapp className="h-4 w-4 text-emerald-600" />
            WhatsApp business verification not completed
          </div>
          <p className="mt-1 text-xs leading-relaxed text-amber-900/80 dark:text-amber-200/80">
            Your WhatsApp is connected, but Meta business verification is still
            pending — complete it now to send messages without limits.
          </p>
          <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-amber-900 underline underline-offset-2 dark:text-amber-100">
            Complete verification <ExternalLink className="h-3 w-3" />
          </span>
        </div>
      </button>
    );
  }

  // disconnected — prominent connect CTA
  return (
    <button
      onClick={onOpen}
      className="flex w-full items-center gap-4 rounded-2xl border border-emerald-300 bg-gradient-to-r from-emerald-50 to-green-50 p-4 text-left shadow-sm transition hover:shadow-md dark:border-emerald-900/40 dark:from-emerald-950/40 dark:to-green-950/40"
    >
      <div className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-500 text-white shadow">
        <FaWhatsapp className="h-7 w-7" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-extrabold text-emerald-900 dark:text-emerald-100">
          Connect your WhatsApp Business
        </div>
        <p className="mt-0.5 text-xs text-emerald-800/80 dark:text-emerald-200/80">
          Take orders and send order updates on WhatsApp — set it up in a minute.
        </p>
      </div>
      <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white">
        Connect <ChevronRight className="h-3.5 w-3.5" />
      </span>
    </button>
  );
}
