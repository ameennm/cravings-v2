import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Renders an order's short identifier with its LAST 4 characters emphasized
 * (bold + slightly enlarged). Staff identify an order by that tail, so it is
 * made the visually dominant part wherever the id is shown.
 *
 * Mirrors the app-wide `display_id || id.slice(0, length)` convention: pass the
 * raw order id and (optionally) its display_id, and this picks the same string
 * every other screen shows — it only changes the styling, never which chars
 * appear.
 */
export function OrderIdShort({
  id,
  displayId,
  length = 8,
  prefix = false,
  className,
  tailClassName,
}: {
  /** The raw order id (UUID). */
  id?: string | null;
  /** Human order number, when present it wins over the sliced id. */
  displayId?: string | number | null;
  /** How many leading chars of the UUID to show when there is no display_id. */
  length?: number;
  /** Render a leading "#". */
  prefix?: boolean;
  className?: string;
  /** Extra classes for the emphasized last-4 span. */
  tailClassName?: string;
}) {
  const hasDisplay =
    displayId != null &&
    String(displayId).trim() !== "" &&
    Number(displayId) > 0;

  const shown = hasDisplay
    ? String(displayId)
    : String(id ?? "").slice(0, length);

  const head = shown.slice(0, -4);
  const tail = shown.slice(-4);

  return (
    <span className={cn("font-mono", className)}>
      {prefix ? "#" : null}
      {head}
      <span className={cn("font-bold text-[1.18em] tracking-tight", tailClassName)}>
        {tail}
      </span>
    </span>
  );
}

export default OrderIdShort;
