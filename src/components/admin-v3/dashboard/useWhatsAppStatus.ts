"use client";

import { useCallback, useEffect, useState } from "react";

import { useAuthStore } from "@/store/authStore";
import { deriveWaHealth, type WaHealthResponse } from "@/lib/whatsapp/health";
import type { WhatsAppStatus } from "./RightRail";

/**
 * Connection + flow state for the partner's WhatsApp channel.
 *
 * Same two endpoints admin-v2's DashboardGetStarted uses, fetched once and
 * shared by the sidebar dot, the Get Started checklist and the channel card —
 * three consumers, one round trip each, instead of three duplicate fetches.
 *
 * Never throws: WhatsApp being unreachable must not take the dashboard down, so
 * a failure resolves to "not connected" and the UI simply offers to connect.
 */
export function useWhatsAppStatus() {
  const { userData } = useAuthStore();
  const partnerId = userData?.role === "partner" ? userData.id : undefined;

  const [status, setStatus] = useState<WhatsAppStatus | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!partnerId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const statusRes = await fetch(
        `/api/whatsapp/meta/status?partnerId=${partnerId}`,
      );
      const statusJson = statusRes.ok ? await statusRes.json() : null;
      const connected = !!statusJson?.connected;

      let flowsActive = 0;
      let flowsTotal = 0;
      // A DB row means a number was linked, NOT that it still works. Ask Meta
      // (via /meta/health) whether the token is still valid and messaging is
      // allowed, so a revoked/expired number surfaces as "disconnected" instead
      // of a green "Live" pill. Health is best-effort: if the probe fails we
      // pass null and deriveWaHealth leaves the channel as connected-unknown
      // rather than crying wolf.
      let health: WaHealthResponse | null = null;
      if (connected) {
        const [flowsResult, healthResult] = await Promise.allSettled([
          fetch(`/api/whatsapp/flows?partnerId=${partnerId}`).then((r) =>
            r.ok ? r.json() : null,
          ),
          fetch(`/api/whatsapp/meta/health?partnerId=${partnerId}`).then((r) =>
            r.ok ? r.json() : null,
          ),
        ]);
        if (flowsResult.status === "fulfilled") {
          const flows: any[] = Array.isArray(flowsResult.value?.flows)
            ? flowsResult.value.flows
            : [];
          flowsTotal = flows.length;
          flowsActive = flows.filter((f) => !!f?.enabled).length;
        }
        if (healthResult.status === "fulfilled") {
          health = healthResult.value ?? null;
        }
      }

      setStatus({
        connected,
        displayPhone: statusJson?.display_phone ?? null,
        flowsActive,
        flowsTotal,
        health: deriveWaHealth(connected, health),
      });
    } catch (e) {
      console.error("useWhatsAppStatus failed:", e);
      setStatus({ connected: false, health: deriveWaHealth(false, null) });
    } finally {
      setLoading(false);
    }
  }, [partnerId]);

  useEffect(() => {
    load();
  }, [load]);

  return { status, loading, refresh: load };
}
