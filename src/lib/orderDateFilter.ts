/**
 * Date-period filter for the order-history lists (admin-v2 All Orders and
 * admin-v3's "Show All Orders" source).
 *
 * One definition of the presets — Today, Last 7 days, This month, a custom
 * range, and the "All time" default — shared by both dashboards so they can
 * never drift. Every range is anchored to the PARTNER's own timezone via
 * partnerTime, not the browser's, so a partner in Dubai and one in Kerala each
 * see their own local "today". The result is a pair of UTC instants suitable
 * for a Hasura `created_at: { _gte, _lte }` filter, or null for "no constraint".
 */

import { dateRange, todayLocalDate, todayRange, monthRange, type UtcRange } from "@/lib/partnerTime";

export type OrderDatePreset = "all" | "today" | "7d" | "month" | "custom";

/** The preset options, in display order, for a dropdown/segmented control. */
export const ORDER_DATE_PRESETS: { key: OrderDatePreset; label: string }[] = [
  { key: "all", label: "All time" },
  { key: "today", label: "Today" },
  { key: "7d", label: "Last 7 days" },
  { key: "month", label: "This month" },
  { key: "custom", label: "Custom" },
];

export const orderDatePresetLabel = (key: OrderDatePreset): string =>
  ORDER_DATE_PRESETS.find((p) => p.key === key)?.label ?? "All time";

/** Add whole days to a YYYY-MM-DD string, returning YYYY-MM-DD (UTC-safe, so it
 *  never trips over DST — it only does calendar arithmetic, not clock time). */
export function addDaysToLocalDate(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  const p = (n: number) => (n < 10 ? "0" + n : "" + n);
  return `${dt.getUTCFullYear()}-${p(dt.getUTCMonth() + 1)}-${p(dt.getUTCDate())}`;
}

/**
 * Resolve a preset (+ optional custom YYYY-MM-DD dates) to a UTC instant range,
 * or null when there should be no date constraint ("All time", or a custom
 * range that isn't fully filled in yet). The custom range is order-tolerant and
 * clamps future dates back to today, so a stray forward date can't hide rows.
 */
export function resolveOrderDateRange(
  preset: OrderDatePreset,
  tz?: string | null,
  custom?: { start?: string; end?: string },
): UtcRange | null {
  switch (preset) {
    case "today":
      return todayRange(tz);
    case "7d": {
      const today = todayLocalDate(tz);
      return dateRange(addDaysToLocalDate(today, -6), today, tz);
    }
    case "month":
      return monthRange(tz);
    case "custom": {
      const s = custom?.start;
      const e = custom?.end;
      if (!s || !e) return null; // not fully picked yet — treat as no filter
      const today = todayLocalDate(tz);
      // A future date shows nothing, which reads as a bug rather than a choice —
      // clamp both ends back to today. dateRange itself swaps a reversed pair.
      const cs = s > today ? today : s;
      const ce = e > today ? today : e;
      return dateRange(cs, ce, tz);
    }
    case "all":
    default:
      return null;
  }
}
