"use client";

import { useEffect, useState } from "react";
import {
  getSubscriptionBilling,
  type SubscriptionBilling,
} from "@/app/actions/subscriptionBilling";

/**
 * Live subscription facts from Razorpay, for the billing screens.
 *
 * Shared by all three places that state when a partner is next charged — the
 * v3 plan card, the v2 Pro card and the v2 SubscriptionStatus card — because
 * they were each reading `subscription_details.expiryDate`, a date derived once
 * at checkout and never revised. It drifts by a day immediately and, worse,
 * cannot know that a mandate stopped collecting: a halted subscription still
 * reads "active" there.
 *
 * Returns null until the first answer arrives, and a result with
 * `noSubscription` for partners who never had a Razorpay mandate. Callers fall
 * back to the stored date in both cases rather than showing nothing.
 */
export function useSubscriptionBilling(
  partnerId: string | undefined | null,
  /** Changes when the partner subscribes, so a fresh mandate is picked up
   *  without a reload — v2 and v3 both keep these views mounted. */
  subscriptionId?: string | null,
): SubscriptionBilling | null {
  const [billing, setBilling] = useState<SubscriptionBilling | null>(null);

  useEffect(() => {
    if (!partnerId) return;
    let cancelled = false;
    getSubscriptionBilling(partnerId)
      .then((b) => {
        if (!cancelled) setBilling(b);
      })
      .catch(() => {
        /* the card still renders from the stored plan */
      });
    return () => {
      cancelled = true;
    };
  }, [partnerId, subscriptionId]);

  return billing;
}

/** True when Razorpay has something to say about this partner. */
export const hasLiveSubscription = (b: SubscriptionBilling | null): boolean =>
  !!b?.ok && !b.noSubscription;
