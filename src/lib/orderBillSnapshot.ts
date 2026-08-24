/**
 * The bill exactly as the customer saw it at checkout, read back for restating.
 *
 * Written by placeOrder into orders.bill_snapshot. Anything that needs to repeat
 * an order's money — the WhatsApp order text above all — reads this instead of
 * recomputing, because recomputation asks the partner's CURRENT settings what a
 * PAST order cost. Those two answers diverge for ordinary reasons: a live
 * third-party fare (Madhuban charged a ₹96 Porter quote while the message
 * recomputed ₹68 from their own rate card), an edited rate, a changed GST or
 * parcel charge.
 */

export type BillSnapshotCharge = { name: string; amount: number };

export type BillSnapshotItem = {
  name: string;
  category?: string | null;
  quantity: number;
  price: number;
};

export type BillSnapshot = {
  currency: string;
  subtotal: number;
  gst: { percentage: number; amount: number };
  charges: BillSnapshotCharge[];
  discountSavings: number;
  grandTotal: number;
  items: BillSnapshotItem[];
  capturedAt?: string;
};

/**
 * A snapshot only if it is actually usable. Orders placed before this column
 * existed have none, and callers must fall back rather than render an empty
 * bill — a message claiming ₹0 is worse than one that recomputes.
 */
export function readBillSnapshot(raw: unknown): BillSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Partial<BillSnapshot>;
  if (typeof b.grandTotal !== "number" || !Array.isArray(b.items)) return null;
  return {
    currency: typeof b.currency === "string" ? b.currency : "₹",
    subtotal: Number(b.subtotal) || 0,
    gst: {
      percentage: Number(b.gst?.percentage) || 0,
      amount: Number(b.gst?.amount) || 0,
    },
    charges: Array.isArray(b.charges)
      ? b.charges
          .filter((c) => c && typeof c.name === "string")
          .map((c) => ({ name: c.name, amount: Number(c.amount) || 0 }))
      : [],
    discountSavings: Number(b.discountSavings) || 0,
    grandTotal: Number(b.grandTotal) || 0,
    items: b.items.map((i: any) => ({
      name: String(i?.name ?? ""),
      category: i?.category ?? null,
      quantity: Number(i?.quantity) || 0,
      price: Number(i?.price) || 0,
    })),
    capturedAt: typeof b.capturedAt === "string" ? b.capturedAt : undefined,
  };
}

/**
 * The item lines of the WhatsApp order text, rendered from the snapshot.
 * Same shape the message has always used, so nothing about it looks different —
 * only the numbers are now the stored ones.
 */
export function snapshotItemLines(b: BillSnapshot): string {
  return b.items
    .map(
      (it, i) =>
        `${i + 1}. ${it.name}${it.category ? ` (${it.category})` : ""}\n   ➤ Qty: ${
          it.quantity
        } × ${b.currency}${it.price.toFixed(2)} = ${b.currency}${(
          it.price * it.quantity
        ).toFixed(2)}`,
    )
    .join("\n\n");
}

/**
 * The billing block: subtotal, tax, every charge that applied, discount, total.
 *
 * Charges are printed in the order they were APPLIED rather than a fixed list,
 * so a charge this code has never heard of still appears — the snapshot is the
 * contract, not this function's imagination. `taxLabel` is passed in because it
 * depends on the partner's country and rules, which the caller already has.
 */
export function snapshotBillingLines(
  b: BillSnapshot,
  opts?: { taxLabel?: string; chargeLabel?: (name: string) => string },
): string {
  const label = opts?.chargeLabel ?? ((n: string) => n);
  const lines: string[] = [`*Subtotal:* ${b.currency}${b.subtotal.toFixed(2)}`];
  if (b.gst.amount > 0) {
    lines.push(
      `*${opts?.taxLabel || "GST"}${
        b.gst.percentage ? ` (${b.gst.percentage}%)` : ""
      }:* ${b.currency}${b.gst.amount.toFixed(2)}`,
    );
  }
  for (const c of b.charges) {
    // A round-off of 0 is bookkeeping, not a line the customer needs.
    if (!c.amount) continue;
    lines.push(`*${label(c.name)}:* ${b.currency}${c.amount.toFixed(2)}`);
  }
  if (b.discountSavings > 0) {
    lines.push(`*Discount:* -${b.currency}${b.discountSavings.toFixed(2)}`);
  }
  lines.push(`*Total Price:* ${b.currency}${b.grandTotal.toFixed(2)}`);
  return lines.join("\n");
}
