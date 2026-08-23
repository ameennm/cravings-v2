"use client";

import { useOrderSubscriptionStore } from "@/store/orderSubscriptionStore";

/**
 * Reflect a just-started rider hunt in the local order list.
 *
 * Both dispatch paths write `delivery_provider_state` server-side the moment
 * they start — the bridge writes "running", the pool "searching" — but the
 * dashboards read the order out of the subscription store, which only learns
 * about it when the next subscription push lands. Until then every surface goes
 * on rendering the state of the attempt that just FAILED: a red "No rider
 * found" pill sitting directly above the "Book again" button the partner has
 * already pressed.
 *
 * So mirror the write locally, exactly as `assignDeliveryBoyToOrder` does after
 * putting a rider on an order. The subscription overwrites this with the truth
 * a moment later; the point is only that the stale failure disappears on click
 * rather than seconds afterwards.
 *
 * Call it ONLY after the dispatch actually succeeded — a failed booking must
 * keep showing why the last one died.
 */
export function markOrderDispatching(
  orderId: string,
  state: "running" | "searching",
): void {
  const { orders, setOrders } = useOrderSubscriptionStore.getState();
  if (!orders.some((o) => o.id === orderId)) return;
  setOrders(
    orders.map((o) =>
      o.id === orderId ? { ...o, delivery_provider_state: state } : o,
    ),
  );
}
