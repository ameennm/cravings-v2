/**
 * Shared order-search classification for the order lists (admin-v2 live +
 * All Orders, and admin-v3). One definition of "what did the query match" so
 * the two dashboards behave identically.
 *
 * The search spans three fields the partner actually looks orders up by — the
 * order number/id, the customer's name, and the customer's phone — plus a
 * catch-all for the incidental matches the lists already supported (an item
 * name, a table number) so a matched row is never silently dropped from the
 * grouped view.
 *
 * When a search is active, results are shown GROUPED by which field matched, so
 * the partner can tell a name hit from a phone hit at a glance — and each group
 * still lists the order numbers underneath.
 */

import type { Order } from "@/store/orderStore";

export type OrderMatchType = "id" | "name" | "phone" | "other";

const norm = (v: unknown): string => (v == null ? "" : String(v)).toLowerCase().trim();

/**
 * Which field a query matched, by priority: order id/number first (the most
 * specific), then customer name, then customer phone, then the incidental
 * "other" (item name / table number). null = no match at all.
 *
 * Single-assignment on purpose — a row lands in exactly one group, so the
 * partner reads "this result is here because of the name" without the same
 * order repeating across sections.
 */
export function classifyOrderMatch(order: Order, rawQuery: string): OrderMatchType | null {
  const q = norm(rawQuery);
  if (!q) return null;

  if (norm(order.display_id).includes(q) || norm(order.id).includes(q)) return "id";

  const name = norm(order.user?.full_name);
  if (name && name.includes(q)) return "name";

  if (norm(order.phone).includes(q) || norm(order.user?.phone).includes(q)) return "phone";

  const itemHit = Array.isArray(order.items) && order.items.some((it) => norm(it?.name).includes(q));
  const tableHit = order.tableNumber != null && norm(order.tableNumber).includes(q);
  if (itemHit || tableHit) return "other";

  return null;
}

/** True when the order matches the query on any searchable field. */
export const orderMatchesSearch = (order: Order, rawQuery: string): boolean =>
  classifyOrderMatch(order, rawQuery) !== null;

const GROUP_ORDER: OrderMatchType[] = ["id", "name", "phone", "other"];

export const ORDER_MATCH_GROUP_LABEL: Record<OrderMatchType, string> = {
  id: "Order ID",
  name: "Customer name",
  phone: "Customer phone",
  other: "Other matches",
};

export type OrderSearchGroup = {
  type: OrderMatchType;
  label: string;
  orders: Order[];
};

/**
 * Split a list into the non-empty match groups, in display order (Order ID →
 * Customer name → Customer phone → Other). Preserves the incoming order within
 * each group, so the caller's sort is respected.
 *
 * `keepUnmatched` is for SERVER-filtered lists (the "All Orders" history page):
 * Postgres may have matched a field the client can't re-derive (e.g. the live
 * menu name vs the order's item snapshot), so a row that classifies as null is
 * still a real result and lands in "Other" rather than disappearing. For lists
 * already filtered client-side with orderMatchesSearch, leave it false.
 */
export function groupOrdersBySearch(
  orders: Order[],
  rawQuery: string,
  keepUnmatched = false,
): OrderSearchGroup[] {
  const buckets: Record<OrderMatchType, Order[]> = { id: [], name: [], phone: [], other: [] };
  for (const o of orders) {
    const t = classifyOrderMatch(o, rawQuery);
    if (t) buckets[t].push(o);
    else if (keepUnmatched) buckets.other.push(o);
  }
  return GROUP_ORDER.map((type) => ({
    type,
    label: ORDER_MATCH_GROUP_LABEL[type],
    orders: buckets[type],
  })).filter((g) => g.orders.length > 0);
}

/** The customer's name, or null. Prefers the linked account's name. */
export const orderCustomerName = (order: Order): string | null => {
  const n = (order.user?.full_name ?? "").trim();
  return n || null;
};

/** The customer's phone, or null. Prefers the order's own phone, then the account's. */
export const orderCustomerPhone = (order: Order): string | null => {
  const p = (order.phone ?? order.user?.phone ?? "").toString().trim();
  return p || null;
};
