/**
 * Self-courier WhatsApp: the food-ready message with address buttons, and the
 * answer to a tapped button.
 *
 * The customer-booked courier only becomes actionable once the food is ready, so
 * that is when we message them — with two interactive buttons, "Pickup address"
 * and "Drop address". Tapping one replies with JUST that address, ready to paste
 * into the courier app. The order id rides inside the button id, so a tap is
 * answered by looking the order up directly; nothing has to be kept in a flow
 * run between the message and the tap (which may be minutes later).
 *
 * Both paths go through the flow engine's `dispatch`, so they resolve the
 * partner's send token and land in the Inbox exactly like every other message.
 */

import { fetchFromHasura } from "@/lib/hasuraClient";
import { dispatch } from "@/lib/whatsappFlow/engine";
import {
  buildDropPayload,
  buildPickupPayload,
  isTakeawayOrder,
  orderHandoverRef,
  selfCourierStepsVisible,
} from "@/lib/selfCourier";

/** Partner fields buildPickupPayload needs to format a pickup address. */
const PARTNER_ADDRESS_FIELDS = `
  store_name location location_details district place_id geo_location phone country_code delivery_rules
`;

type CourierOrder = {
  id?: string | null;
  type?: string | null;
  delivery_address?: string | null;
  delivery_location?: unknown;
  partner?: Parameters<typeof buildPickupPayload>[0]["partner"] & {
    delivery_rules?: unknown;
  };
};

/**
 * The food-ready courier message — a plain, copy-paste-ready text.
 *
 * Deliberately NOT a "your food is ready" note (the partner's own flow already
 * sends that) and deliberately NO buttons: the customer copies the whole message
 * and pastes the Order ID and pickup address straight into a courier app. Each
 * value sits on its own line with an "⬆️" label under it, so the line above is
 * clean to copy and it is still obvious what each one is.
 *
 * Self-gates on the same predicate the storefront card uses, so a partner who
 * doesn't offer a courier for this order type — or whose address a courier app
 * could not route to — sends nothing.
 */
export async function sendSelfCourierReadyMessage(input: {
  partnerId: string;
  phoneNumberId: string;
  to: string;
  order: CourierOrder;
  sendToken?: string;
}): Promise<void> {
  const { partnerId, phoneNumberId, to, order, sendToken } = input;
  if (!order?.id) return;

  const orderType = isTakeawayOrder(order) ? "takeaway" : order.type;
  if (!selfCourierStepsVisible({ partner: order.partner, orderType })) return;

  // Nothing a courier could pick up from → no message.
  const pickup = buildPickupPayload({ partner: order.partner, order: { id: order.id }, includeRef: false });
  if (!pickup.usableAddress) return;

  // Address ONLY — street + landmark (coords only if there is no street line).
  let pickupAddress = pickup.lines
    .filter((l) => l.label === "Address" || l.label === "Landmark")
    .map((l) => l.value)
    .join(", ");
  if (!pickupAddress) pickupAddress = pickup.lines.find((l) => l.label === "Coordinates")?.value ?? "";
  if (!pickupAddress.trim()) return;

  // THREE separate WhatsApp messages (dispatch sends each array item as its own
  // message): the prompt, then the Order ID alone, then the pickup address
  // alone. Kept apart on purpose — the customer long-presses the ID message or
  // the address message and copies the whole thing, with nothing else to trim.
  await dispatch(
    partnerId,
    phoneNumberId,
    to,
    [
      { kind: "text", text: "*If you can't pick it up yourself, you can book Uber, Porter, Rapido or any other courier to collect it.*" },
      // "Order ID: <id>" — labelled so the customer and the delivery person both
      // know what it is; still one clean line to copy and paste.
      { kind: "text", text: `Order ID: ${orderHandoverRef(order)}` },
      // Address first (clean to copy), then an "⬆️" line naming it — kept in the
      // same message since the label sits below and doesn't touch the address.
      { kind: "text", text: `${pickupAddress}\n⬆️ Pickup address` },
    ],
    sendToken,
  );
}

const Q_COURIER_ORDER = `
  query CourierOrder($id: uuid!) {
    orders_by_pk(id: $id) {
      id type delivery_address delivery_location partner_id
      partner { ${PARTNER_ADDRESS_FIELDS} }
    }
  }
`;

/**
 * Answer a tapped "Pickup address" / "Drop address" button with just that
 * address, so the customer can copy it straight into the courier app.
 *
 * Looks the order up by the id carried in the button; scoped to the partner the
 * message came from so a stray id can't read another store's order. Returns
 * false (and sends nothing) when the address isn't usable.
 */
export async function replySelfCourierAddress(input: {
  partnerId: string;
  phoneNumberId: string;
  to: string;
  orderId: string;
  kind: "pickup" | "drop";
  sendToken?: string;
}): Promise<boolean> {
  const { partnerId, phoneNumberId, to, orderId, kind, sendToken } = input;

  let order: CourierOrder & { partner_id?: string } = {};
  try {
    const res = await fetchFromHasura(Q_COURIER_ORDER, { id: orderId });
    order = res?.orders_by_pk ?? {};
  } catch (e) {
    console.error("[self-courier] order lookup failed:", e);
    return false;
  }
  // The tap must be for an order at the store whose number received it.
  if (!order?.id || (order.partner_id && order.partner_id !== partnerId)) return false;

  // The reply is the ADDRESS AND NOTHING ELSE — no store name, phone,
  // coordinates, map link, order ref or header. The customer copies the whole
  // message and pastes it straight into a courier app's address field, so any
  // extra line is just something they have to delete first.
  let text = "";
  if (kind === "pickup") {
    const pickup = buildPickupPayload({ partner: order.partner, order: { id: order.id }, includeRef: false });
    if (!pickup.usableAddress) return false;
    text = pickup.lines
      .filter((l) => l.label === "Address" || l.label === "Landmark")
      .map((l) => l.value)
      .join(", ");
    // A store with only coordinates (no street line) has nothing else routable,
    // so the coordinates stand in rather than sending an empty message.
    if (!text) text = pickup.lines.find((l) => l.label === "Coordinates")?.value ?? "";
  } else {
    const drop = buildDropPayload({ address: order.delivery_address, deliveryLocation: order.delivery_location });
    if (!drop) return false;
    // buildDropPayload.text is the street alone (coords only as a last resort) —
    // exactly the single address line we want, no coordinates appended.
    text = drop.text;
  }
  if (!text.trim()) return false;

  await dispatch(partnerId, phoneNumberId, to, [{ kind: "text", text }], sendToken);
  return true;
}
