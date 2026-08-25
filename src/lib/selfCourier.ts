import { getPartnerMapsUrl } from "@/lib/getPartnerMapsUrl";

/**
 * Self-arranged courier — the customer books their own Porter/Uber/Rapido
 * parcel to collect an order, and we record that they said so.
 *
 * The single vocabulary shared by the customer panel, both dashboards, both
 * settings screens and the server action. Deliberately NOT "use server": that
 * file kind requires every export to be async, and most of this is constants
 * and pure functions.
 *
 * We are not the carrier. Nothing here books, prices, tracks or cancels
 * anything — it formats what a courier app's booking form asks for and stores
 * what the customer tells us afterwards.
 */

/** The value written to orders.delivery_provider. A CHANNEL, never a brand:
 *  src/app/actions/deliveryCharges.ts filters on the brand names and bills them
 *  to the partner's 3rd-party charges report, and this fare is the customer's. */
export const SELF_COURIER_PROVIDER = "customer_self";

export type SelfCourierStage = "offered" | "booked" | "cancelled" | "no_show";

/** orders.delivery_provider_state. Never the literal "failed" — admin-v2's
 *  OrderDetails renders "no third-party rider available, deliver it yourself"
 *  on that string for ANY provider. */
export type SelfCourierState = "self_booked" | "self_cancelled" | "self_no_show";

export const SELF_COURIER_STATE: Record<
  Exclude<SelfCourierStage, "offered">,
  SelfCourierState
> = {
  booked: "self_booked",
  cancelled: "self_cancelled",
  no_show: "self_no_show",
};

/** Kept short so one runaway order cannot grow the jsonb without bound. */
export const MAX_SELF_COURIER_EVENTS = 8;

export type SelfCourierBrandSlug = "uber" | "porter" | "rapido" | "other";

export interface SelfCourierEvent {
  at: string;
  stage: SelfCourierStage;
  by: "customer" | "partner";
  provider?: SelfCourierBrandSlug | null;
}

export interface SelfCourierRecord {
  v: 1;
  stage: SelfCourierStage;
  provider: SelfCourierBrandSlug | null;
  providerLabel: string | null;
  riderName: string | null;
  riderPhone: string | null;
  reference: string | null;
  arrangedBy: string;
  arrangedAt: string;
  notified?: { pushed: boolean; recipients: number } | null;
  events?: SelfCourierEvent[];
}

/* ------------------------------------------------------------------ brands */

export interface SelfCourierBrand {
  slug: SelfCourierBrandSlug;
  label: string;
  subtitle: string;
  /** A single destination, when it is the same on every platform. */
  href?: string;
  /** Per-platform store links, when there is no working universal link. */
  storeHrefs?: { ios: string; android: string };
  hint: string;
  /** The brand's own colour, for the button it sits on. */
  color: string;
  /** Text/icon colour that reads on `color`. */
  onColor: string;
}

/**
 * Labels are DATA, not code.
 *
 * `href` / `storeHrefs` are retained but NO LONGER RENDERED anywhere: the
 * customer-facing card names the apps in plain text instead. Sending someone
 * out of a half-finished checkout — into an app store, in the store-link case —
 * was an invitation to abandon the order. Kept because they are hard-won (see
 * the Rapido note below) and a future surface may want them.
 *
 * Uber's Indian product is no longer branded "Uber Connect" — its own flow says
 * "select Parcel" — and after the June 2025 Karnataka bike-taxi order the
 * aggregators relabelled two-wheeler work as goods movement. When a name
 * changes again this should be an edit here, not a hunt through JSX.
 */
export const SELF_COURIER_BRANDS: SelfCourierBrand[] = [
  {
    slug: "uber",
    label: "Uber",
    subtitle: "Parcel",
    // Uber's own mobile entry point. 301s to m.uber.com/go/looking, opens the
    // app when installed and the mobile ride flow when not, and lands on the
    // product picker — which is where the customer chooses Parcel. The older
    // /go/connect/home deep-linked straight into Connect, but Uber has since
    // dropped the "Connect" branding and its own flow now says "select Parcel".
    // NOTE: both URLs answer 502 to curl regardless of user agent — that is
    // Uber's bot protection, not a dead link. Verify on a real handset.
    href: "https://m.uber.com/looking",
    hint: "Pick Parcel from the product list — not a passenger ride.",
    // Design spec's ink, not pure black — softer against the card.
    color: "#141715",
    onColor: "#FFFFFF",
  },
  {
    slug: "porter",
    label: "Porter",
    subtitle: "Two-Wheeler",
    // A genuine universal link, declared in Porter's AASA. Opens the app when
    // installed and redirects to the right store when not, on both platforms —
    // so no user-agent sniffing.
    href: "https://porter.in/customerapplinks/",
    hint: "Choose Two-Wheeler.",
    // Design spec. Porter's own stylesheet uses #0A57FF — indistinguishable.
    color: "#1A55F0",
    onColor: "#FFFFFF",
  },
  {
    slug: "rapido",
    label: "Rapido",
    subtitle: "Parcel",
    // Official stores only. NEVER rapido.app.link — it is not Rapido India's
    // domain and redirects to an unrelated App Store id on iOS.
    storeHrefs: {
      ios: "https://apps.apple.com/in/app/id1198464606",
      android: "https://play.google.com/store/apps/details?id=com.rapido.passenger",
    },
    hint: "Look for the Parcel tile — not every city has it.",
    // Design spec. Rapido's own design system names #FFCA20 — a hair warmer.
    // Black text either way: the yellow is far too light to read white on.
    color: "#F5C518",
    onColor: "#141715",
  },
  {
    slug: "other",
    label: "Another courier",
    subtitle: "",
    hint: "",
    color: "#6B7280",
    onColor: "#FFFFFF",
  },
];

export const brandBySlug = (slug?: string | null): SelfCourierBrand | null =>
  SELF_COURIER_BRANDS.find((b) => b.slug === slug) ?? null;

export const brandLabel = (slug?: string | null): string =>
  brandBySlug(slug)?.label ?? "a courier";

/* -------------------------------------------------------------- json shapes */

const asObject = (raw: unknown): Record<string, unknown> | null => {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  // Every JSON column on these tables can arrive stringified — the house rule.
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return null;
};

/** Read the record out of orders.delivery_provider_meta. */
export function parseSelfCourier(meta: unknown): SelfCourierRecord | null {
  const obj = asObject(meta);
  const rec = asObject(obj?.selfCourier);
  if (!rec) return null;
  const stage = rec.stage;
  if (
    stage !== "offered" &&
    stage !== "booked" &&
    stage !== "cancelled" &&
    stage !== "no_show"
  ) {
    return null;
  }
  return {
    v: 1,
    stage,
    provider: (rec.provider as SelfCourierBrandSlug) ?? null,
    providerLabel: (rec.providerLabel as string) ?? null,
    riderName: (rec.riderName as string) ?? null,
    riderPhone: (rec.riderPhone as string) ?? null,
    reference: (rec.reference as string) ?? null,
    arrangedBy: (rec.arrangedBy as string) ?? "guest",
    arrangedAt: (rec.arrangedAt as string) ?? "",
    notified: (rec.notified as SelfCourierRecord["notified"]) ?? null,
    events: Array.isArray(rec.events) ? (rec.events as SelfCourierEvent[]) : [],
  };
}

/** A record the partner should SEE — "offered" is an invitation nobody acted on. */
export function hasSelfCourierRecord(order: {
  delivery_provider_meta?: unknown;
}): boolean {
  const r = parseSelfCourier(order?.delivery_provider_meta);
  return !!r && r.stage !== "offered";
}

/** "Pickup: Porter" — the dashboard pill. */
export function selfCourierPillLabel(order: {
  delivery_provider_meta?: unknown;
}): string | null {
  // Delegates so the label can never disagree with the one selfCourierPill
  // gives the dashboards.
  return selfCourierPill(order)?.label ?? null;
}

/**
 * The same pill, plus the colour it should carry.
 *
 * Tones are the generic three both dashboards already speak — admin-v3 maps
 * them onto StatusTone, admin-v2 onto its own badge classes — so the list pill
 * cannot say "Pickup: Porter" in green on one screen and amber on the other.
 */
export function selfCourierPill(order: {
  delivery_provider_meta?: unknown;
}): { label: string; tone: "amber" | "red" | "neutral" } | null {
  const r = parseSelfCourier(order?.delivery_provider_meta);
  if (!r || r.stage === "offered") return null;
  if (r.stage === "cancelled") return { label: "Pickup cancelled", tone: "neutral" };
  if (r.stage === "no_show") return { label: "Courier didn't arrive", tone: "red" };
  return { label: `Pickup: ${r.providerLabel || brandLabel(r.provider)}`, tone: "amber" };
}

/* ----------------------------------------------------------------- fairness */

/**
 * Did the customer already pay this restaurant to deliver?
 *
 * Broad on purpose: production carries "PARCEL&DELIVERY", "DELIVERY AND
 * PARCEL", "parcel & delivery" and "DELIVERY(parcel charge)" among others, and
 * asking someone to pay a courier on top of a delivery fee they already paid is
 * the one thing this feature must never do.
 */
export function hasDeliveryFee(
  extraCharges: Array<{ name?: string | null; amount?: number | string | null }> | null | undefined,
): boolean {
  for (const c of extraCharges ?? []) {
    const name = String(c?.name ?? "").toLowerCase();
    if (name.includes("delivery") && Number(c?.amount) > 0) return true;
  }
  return false;
}

/**
 * Would offering a courier ask this customer to pay for delivery twice?
 *
 * Only meaningful on a REAL delivery order. On a takeaway there was never a
 * delivery to pay for, so a "delivery"-named line there is a mislabelled
 * PACKING charge — 2,168 of the 9,154 takeaway orders in production carry one,
 * most of them named "PARCEL&DELIVERY". Running the fee test over those would
 * silently withhold the feature from a quarter of the orders it exists for,
 * which is why the gate must ask this question and not hasDeliveryFee directly.
 */
export function wouldChargeTwiceForDelivery(order: {
  type?: string | null;
  deliveryAddress?: string | null;
  delivery_address?: string | null;
  extra_charges?: Array<{ name?: string | null; amount?: number | string | null }> | null;
  extraCharges?: Array<{ name?: string | null; amount?: number | string | null }> | null;
}): boolean {
  if (isTakeawayOrder(order)) return false;
  return hasDeliveryFee(order?.extra_charges ?? order?.extraCharges ?? null);
}

/**
 * A takeaway order: stored as type "delivery" with no drop address.
 *
 * The exact inverse of isRealDeliveryOrder in src/lib/ownDriverDispatch.ts.
 * Do not mint a third variant — the looser one on the order page disagrees on
 * empty-string addresses.
 */
export function isTakeawayOrder(order: {
  type?: string | null;
  deliveryAddress?: string | null;
  delivery_address?: string | null;
}): boolean {
  const addr = order?.deliveryAddress ?? order?.delivery_address ?? null;
  return order?.type === "delivery" && !addr?.trim();
}

/**
 * "edce2668" — what the customer quotes at the counter.
 *
 * The first 8 characters of the order's UUID, which is exactly what the
 * "Order ID" column shows in BOTH dashboards (OrderIdShort defaults to
 * length 8) and what `customerOrderRef` puts in every other WhatsApp message —
 * verified in production: wherever orders.short_id is set it already equals
 * left(id, 8), for all 5,848 of them. So the string the customer pastes into a
 * courier booking, the string the counter reads back, and the string every
 * other message shows are one and the same.
 *
 * NOT display_id, despite it being shorter and prettier: that is the store's
 * sequential order count, and showing it tells every customer how much business
 * the restaurant does. The WhatsApp flows already refuse to render it for that
 * reason (see customerOrderRef).
 */
export function orderHandoverRef(order: {
  /** Accepted so existing callers keep compiling; deliberately not read. */
  display_id?: string | number | null;
  id?: string | null;
}): string {
  return String(order?.id ?? "").slice(0, 8);
}

/* ------------------------------------------------------------- partner opt-in */

export interface SelfCourierRules {
  enabled: boolean;
  types: "takeaway" | "both";
  providers: SelfCourierBrandSlug[];
}

export const DEFAULT_SELF_COURIER_RULES: SelfCourierRules = {
  // OFF until a partner asks for it. This sends their customer to a third party
  // and puts a stranger at their counter; it is not a sensible default.
  enabled: false,
  types: "takeaway",
  providers: ["uber", "porter", "rapido", "other"],
};

/** partners.delivery_rules.self_courier, object-or-string safe. */
export function readSelfCourierRules(partner: {
  delivery_rules?: unknown;
}): SelfCourierRules {
  const rules = asObject(partner?.delivery_rules);
  const sc = asObject(rules?.self_courier);
  if (!sc) return DEFAULT_SELF_COURIER_RULES;
  const providers = Array.isArray(sc.providers)
    ? (sc.providers as string[]).filter((p): p is SelfCourierBrandSlug =>
        SELF_COURIER_BRANDS.some((b) => b.slug === p),
      )
    : DEFAULT_SELF_COURIER_RULES.providers;
  return {
    enabled: sc.enabled === true,
    types: sc.types === "both" ? "both" : "takeaway",
    providers: providers.length ? providers : DEFAULT_SELF_COURIER_RULES.providers,
  };
}

/**
 * Does this partner hand delivery to the customer entirely?
 *
 * When self-courier is switched on, WE ARE NOT THE CARRIER FOR ANY ORDER at
 * this partner: no delivery charge is quoted or billed at checkout, and no
 * Porter/Rapido/pool rider is ever booked. The customer arranges and pays their
 * own courier, so charging them our delivery fee — or spending the partner's
 * money on a rider they did not ask for — would both be wrong.
 *
 * DELIBERATELY partner-wide, not per-order. It is a product decision, taken
 * knowing the cost: Kerala Specials ran a paid delivery operation (22 delivery
 * orders and 7 bridge dispatches in the 60 days before this shipped) and stops
 * charging for delivery the moment this flag is read. A partner who still wants
 * to sell delivery must turn self-courier OFF.
 *
 * Read this rather than `delivery_rules.hide_delivery_charge`: that older flag
 * is deliberately overridden by the third-party pricing modes, and this one is
 * not — it turns those modes off instead.
 */
export function selfCourierReplacesDelivery(
  partner: { delivery_rules?: unknown } | null | undefined,
): boolean {
  return readSelfCourierRules(partner ?? {}).enabled;
}

/* --------------------------------------------------------------- the pickup */

export interface PickupPayload {
  /** Display lines for the panel, already filtered. */
  lines: { label: string; value: string }[];
  /** One paste-ready block — courier apps ask for address AND sender contact. */
  copyText: string;
  mapsUrl: string | null;
  /** False when we could not produce anything a courier app could resolve. */
  usableAddress: boolean;
}

/**
 * A free-text `location` is only worth showing if it looks like an address.
 *
 * Production holds Google short-links, bare city names and empty strings in
 * that column. A courier app fed "Kozhikode" sends a rider to the middle of a
 * city; fed a maps.app.goo.gl URL it fails outright.
 */
function usableLocationLine(location?: string | null): string | null {
  const s = (location ?? "").trim();
  if (!s) return null;
  if (/^https?:/i.test(s)) return null;
  if (s.length < 12) return null;
  if (!/[,\d]/.test(s)) return null;
  return s;
}

export function buildPickupPayload({
  partner,
  order,
  includeRef = true,
}: {
  /** The stepped UI gives the order number its own step with its own copy
   *  button, so it must not also be buried in the pickup block. */
  includeRef?: boolean;
  partner: {
    store_name?: string | null;
    location?: string | null;
    location_details?: string | null;
    district?: string | null;
    place_id?: string | null;
    phone?: string | null;
    country_code?: string | null;
    geo_location?: unknown;
  } | null | undefined;
  order: { display_id?: string | number | null; id?: string | null };
}): PickupPayload {
  const storeName = (partner?.store_name ?? "").trim();
  const lines: { label: string; value: string }[] = [];

  if (storeName) lines.push({ label: "Pickup from", value: storeName });

  const street = usableLocationLine(partner?.location);
  if (street) lines.push({ label: "Address", value: street });

  const details = (partner?.location_details ?? "").trim();
  if (details) lines.push({ label: "Landmark", value: details });

  // GeoJSON is [lng, lat]. Swapping them sends the rider to another country.
  const geo = asObject(partner?.geo_location);
  const coords = Array.isArray(geo?.coordinates) ? (geo.coordinates as number[]) : null;
  const lat = coords && typeof coords[1] === "number" ? coords[1] : null;
  const lng = coords && typeof coords[0] === "number" ? coords[0] : null;
  const latLng = lat != null && lng != null ? `${lat},${lng}` : null;
  // The field that actually works: courier apps run Places autocomplete, which
  // resolves a pasted coordinate pair even when it cannot parse the address.
  if (latLng) lines.push({ label: "Coordinates", value: latLng });

  const phone = (partner?.phone ?? "").trim();
  const dialCode = (partner?.country_code ?? "").trim();
  const fullPhone = phone ? `${dialCode}${phone}` : null;
  if (fullPhone) lines.push({ label: "Phone", value: fullPhone });

  const ref = orderHandoverRef(order);
  if (includeRef) lines.push({ label: "Tell the counter", value: `order ${ref}` });

  const mapsUrl = getPartnerMapsUrl({
    store_name: partner?.store_name ?? null,
    place_id: partner?.place_id ?? null,
    geo_location: partner?.geo_location as never,
    location_details: partner?.location_details ?? null,
    district: partner?.district ?? null,
    location: partner?.location ?? null,
  });

  const copyText = [
    storeName ? `Pickup: ${storeName}` : null,
    street,
    details,
    latLng,
    fullPhone ? `Phone: ${fullPhone}` : null,
    includeRef ? `Order: ${ref}` : null,
    mapsUrl ? `Map: ${mapsUrl}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  return {
    lines,
    copyText,
    mapsUrl,
    // Coordinates or a real street line — a name alone is not something a
    // courier app can route to.
    usableAddress: !!latLng || !!street,
  };
}

/* ------------------------------------------------------- checkout copy ---- */

/* ----------------------------------------------------------------- the drop */

/**
 * The customer's own address, as a courier app wants it.
 *
 * Coordinates first for the same reason buildPickupPayload gives: courier apps
 * run Places autocomplete and will resolve a pasted "lat,lng" even when they
 * cannot parse the street text. Returns null when we have neither — a courier
 * booking with no destination is worse than no button.
 */
export function buildDropPayload(input: {
  address?: string | null;
  coords?: { lat?: number | null; lng?: number | null } | null;
  /** orders.delivery_location, GeoJSON [lng, lat]. */
  deliveryLocation?: unknown;
}): { text: string; copyText: string } | null {
  const street = String(input?.address ?? "").trim();

  let lat = typeof input?.coords?.lat === "number" ? input.coords.lat : null;
  let lng = typeof input?.coords?.lng === "number" ? input.coords.lng : null;
  if (lat == null || lng == null) {
    const geo = asObject(input?.deliveryLocation);
    const c = Array.isArray(geo?.coordinates) ? (geo.coordinates as number[]) : null;
    // GeoJSON is [lng, lat] — swapping them sends the rider to another country.
    if (c && typeof c[1] === "number" && typeof c[0] === "number") {
      lat = c[1];
      lng = c[0];
    }
  }
  const latLng = lat != null && lng != null ? `${lat},${lng}` : null;

  if (!street && !latLng) return null;
  return {
    text: street || latLng!,
    copyText: [street || null, latLng].filter(Boolean).join("\n"),
  };
}

/* ------------------------------------------------------------ whatsapp block */

/**
 * The order-PLACED heads-up, as a WhatsApp text block appended to {{bill}}.
 *
 * A reassurance, NOT a call to action: nothing can be booked yet (the kitchen
 * still has to make the food), so this only tells the customer what will happen
 * and hands them the Order ID to keep. The actionable part — the addresses,
 * behind copy buttons — arrives in the food-ready message (buildSelfCourierReady
 * *). Deliberately no address dump here: pasting a pickup address into a courier
 * an hour before the food is ready just gets a rider sent to wait.
 *
 * Positive throughout: "if you can't pick it up, you can book your own courier"
 * frames it as an option the customer has, never as the restaurant failing to
 * deliver. Returns "" for any order that is not a customer-courier one, which is
 * what makes it safe to append to a variable every partner's flow renders.
 */
export function buildSelfCourierWhatsappBlock(input: {
  partner: Parameters<typeof buildPickupPayload>[0]["partner"];
  order: { display_id?: string | number | null; id?: string | null; type?: string | null; delivery_address?: string | null };
}): string {
  const pickup = buildPickupPayload({
    partner: input.partner,
    order: input.order,
    includeRef: false,
  });
  if (!pickup.usableAddress) return "";
  const ref = orderHandoverRef(input.order);
  const isPickup = isTakeawayOrder(input.order);
  const intro = isPickup
    ? "If you can't pick it up yourself, you can book Uber, Porter or Rapido to bring it to your door — you pay the courier directly."
    : "You can book your own ride with Uber, Porter or Rapido — you pay the courier directly.";

  return [
    "",
    "",
    `🛵 *${isPickup ? SELF_COURIER_COPY.titlePickup : SELF_COURIER_COPY.title}*`,
    intro,
    "",
    `*${SELF_COURIER_COPY.steps.ref}:* ${ref}`,
    "",
    "We'll message you here the moment your food is ready — with the pickup address to send your courier. Book then, not now.",
  ].join("\n");
}

/**
 * The food-READY message body, sent with interactive "Pickup address" / "Drop
 * address" buttons (see the order-event route). Positive and actionable: the
 * food is ready, so booking a courier is now the right next step.
 */
export function buildSelfCourierReadyBody(input: {
  order: { id?: string | null; type?: string | null; delivery_address?: string | null };
}): string {
  const isPickup = isTakeawayOrder(input.order);
  const ref = orderHandoverRef(input.order);
  const intro = isPickup
    ? "Your food is ready! 🎉 If you can't pick it up yourself, book Uber, Porter or Rapido to bring it to you — you pay the courier directly."
    : "Your food is ready! 🎉 Book your own ride with Uber, Porter or Rapido to collect it — you pay the courier directly.";
  return [
    intro,
    "",
    `*${SELF_COURIER_COPY.steps.ref}:* ${ref}  (add this as a note when booking)`,
    "",
    "Tap a button below to get the address to paste into the courier app. Choose Parcel, not a passenger ride.",
  ].join("\n");
}

/** Button ids for the food-ready address buttons. The FULL order id rides in
 *  the id (WhatsApp allows 256 chars) so the webhook can answer a tap by looking
 *  the order up directly — no stored flow run to depend on. */
export const SELF_COURIER_BTN = {
  pickup: "sc_pu",
  drop: "sc_do",
} as const;

/** Parse a tapped address-button id back into { kind, orderId }. Null if it
 *  isn't one of ours, so the webhook falls through to normal flow routing. */
export function parseSelfCourierButtonId(
  id: string | null | undefined,
): { kind: "pickup" | "drop"; orderId: string } | null {
  if (!id) return null;
  const m = /^sc_(pu|do):([a-z0-9-]+)$/i.exec(id);
  if (!m) return null;
  return { kind: m[1].toLowerCase() === "pu" ? "pickup" : "drop", orderId: m[2] };
}

/**
 * Will the courier card actually render for this order?
 *
 * The card self-gates, but the ORDER-CONFIRMATION SCREEN needs the same answer
 * a step earlier, to choose its whole layout: a full-bleed celebration when
 * there is nothing to hand over, a header-plus-receipt when there is. Two
 * copies of this test would eventually disagree and leave a green screen with a
 * card-shaped hole in it, so both call this.
 */
export function selfCourierStepsVisible(input: {
  partner: { delivery_rules?: unknown } | null | undefined;
  orderType?: string | null;
  isQrScan?: boolean;
}): boolean {
  if (input.isQrScan) return false;
  // Only a pickup or a delivery can be handed to a courier. A dine-in order is
  // eaten at the table — it used to fall through this test and qualify, because
  // the delivery branch below simply did not match it.
  if (input.orderType !== "takeaway" && input.orderType !== "delivery") return false;
  if (!selfCourierReplacesDelivery(input.partner)) return false;
  const rules = readSelfCourierRules(input.partner ?? {});
  if (input.orderType === "delivery" && rules.types !== "both") return false;
  if (!rules.providers.length) return false;
  // A store name alone is not something a courier app can route to.
  return buildPickupPayload({
    partner: input.partner as never,
    order: {},
    includeRef: false,
  }).usableAddress;
}

/**
 * The customer-facing story, in the order the customer does it.
 *
 * ONE copy source for the checkout card, the order-page card and the WhatsApp
 * message, so a customer who reads all three is told the same thing three times
 * rather than three different things.
 *
 * Framed as an OPTION the customer has, never as a limitation of the restaurant.
 * "This restaurant doesn't deliver" tested as a negative that made people abandon
 * — the customer reads it as the store being lesser. "You can book the ride
 * yourself" is the same fact told as something they get to do. Nothing here
 * promises a driver we dispatch, so the positive wording strands no one.
 */
export const SELF_COURIER_COPY = {
  /** Uppercase section label, matching the checkout's other cards. */
  label: "COURIER PICKUP",
  /** Delivery: they wanted it brought to them, and they still can — themselves. */
  title: "Book your own delivery",
  /** Pickup: they chose to collect, so this is an extra way to still get it home. */
  titlePickup: "Want it delivered to your door?",
  /** ONE line. The apps are named on the buttons (order page) or woven into the
   *  checkout body, so this stays a single positive sentence, never a caveat. */
  subtitle: "You can book the ride yourself — you pay the courier directly.",
  book: "Book with",
  /** Under the buttons, small: picking wrong books a passenger ride, not a parcel. */
  chooseHint: "Choose Parcel, not a passenger ride.",
  steps: {
    pickup: "Pickup",
    drop: "Drop",
    ref: "Order ID",
    refHint: "Add this as a note when booking",
    refPending: "Shared once you place the order",
  },
  copy: "Copy",
  copied: "Copied",
} as const;

/* ------------------------------------------------------- settings copy ---- */

/**
 * The partner-facing setting, worded once.
 *
 * admin-v2 and admin-v3 both render this toggle, and 1,086 of 1,087 partners
 * are on v2 today while every partner created from 22 Aug lands on v3 — so both
 * screens are live and must say the same thing. Two hand-typed copies is how
 * the two dashboards drift.
 */
export const SELF_COURIER_SETTING = {
  title: "Let customers book their own courier",
  description:
    "Shows pickup customers a panel with your address and links to Uber Parcel, Porter and Rapido. They book and pay the courier themselves. You'll get a push when they do, and the order will show a courier is coming — you still hand the bag over. Menuthere doesn't book or track it.",
  typesLabel: "Offer it on",
  typeOptions: [
    { value: "takeaway" as const, label: "Takeaway orders" },
    { value: "both" as const, label: "Takeaway and delivery orders" },
  ],
  providersLabel: "Courier apps to show",
  /** Porter publishes 22 Indian cities; Uber publishes none and Rapido Parcel
   *  has no public city list at all — so someone who knows the city picks. */
  providersHint:
    "Only show apps that actually operate in your city. Rapido Parcel in particular is not available everywhere.",
} as const;

/* -------------------------------------------------------------- eligibility */

/**
 * May this order be handed to a customer-booked courier?
 *
 * ONE copy, imported by both the customer panel and the server action. The
 * action used to carry its own and note that it "mirrors the panel's gate
 * exactly" — a comment that only holds until someone edits one of them. The
 * server still re-runs this against a freshly-read row, because a `"use server"`
 * export is a public endpoint and the panel's opinion is not evidence.
 */
export const SELF_COURIER_OFFERABLE_STATUSES = ["food_ready", "ready", "dispatched"];

export type SelfCourierGate =
  | { ok: true }
  | { ok: false; reason: string; message: string };

export function selfCourierEligibility(
  order: {
    status?: string | null;
    type?: string | null;
    delivery_address?: string | null;
    deliveryAddress?: string | null;
    extra_charges?: Array<{ name?: string | null; amount?: number | string | null }> | null;
    extraCharges?: Array<{ name?: string | null; amount?: number | string | null }> | null;
    delivery_boy_id?: string | null;
    delivery_agent?: unknown;
    delivery_provider?: string | null;
    delivery_provider_meta?: unknown;
  } | null | undefined,
  partner: { delivery_rules?: unknown } | null | undefined,
  /** `forOffer` judges the PARTNER's "I can't deliver this one" instead of the
   *  customer's confirm. Same rules, except the offered-record check inverts:
   *  offering is what creates that record, so requiring it would be circular. */
  opts?: { forOffer?: boolean },
): SelfCourierGate {
  if (!order) return { ok: false, reason: "not_found", message: "We couldn't find that order." };

  const rules = readSelfCourierRules(partner ?? {});
  if (!rules.enabled) {
    return { ok: false, reason: "disabled", message: "This restaurant hasn't turned this on." };
  }
  if (!SELF_COURIER_OFFERABLE_STATUSES.includes(String(order.status))) {
    return { ok: false, reason: "status", message: "This order isn't ready for collection yet." };
  }
  if (wouldChargeTwiceForDelivery(order)) {
    return {
      ok: false,
      reason: "delivery_fee",
      message: "You've already paid this restaurant for delivery.",
    };
  }

  const existing = parseSelfCourier(order.delivery_provider_meta);
  const takeaway = isTakeawayOrder(order);
  if (opts?.forOffer) {
    if (takeaway) {
      return { ok: false, reason: "takeaway", message: "Pickup orders already offer this automatically." };
    }
    if (rules.types !== "both") {
      return {
        ok: false,
        reason: "disabled",
        message: "Turn on customer-booked couriers for delivery orders first.",
      };
    }
    if (existing) {
      return { ok: false, reason: "already", message: "This order already offers a courier." };
    }
  } else if (!takeaway && !(rules.types === "both" && existing?.stage === "offered")) {
    return {
      ok: false,
      reason: "not_offered",
      message: "The restaurant hasn't opened this option for this order.",
    };
  }

  // One courier story per order. Anything else already arranged wins.
  if (order.delivery_boy_id || order.delivery_agent) {
    return { ok: false, reason: "rider_exists", message: "A rider is already assigned to this order." };
  }
  const meta = (asObject(order.delivery_provider_meta) ?? {}) as Record<string, unknown>;
  if (meta.dispatchId) {
    return { ok: false, reason: "dispatch_exists", message: "The restaurant is already booking a rider." };
  }
  if (order.delivery_provider && order.delivery_provider !== SELF_COURIER_PROVIDER) {
    return { ok: false, reason: "provider_exists", message: "A courier is already arranged for this order." };
  }

  /**
   * There is deliberately NO auto-dispatch exclusion here any more.
   *
   * This used to refuse any partner carrying porter_bridge/delivery_pool, so
   * that writing delivery_provider_state could not strand a pending booking.
   * Turning self-courier on now switches the bridge and the pool OFF for the
   * whole store (selfCourierReplacesDelivery, enforced in
   * loadPartnerDispatchCfg and dispatchDeliveryPool), so there is no booking
   * left to collide with — and keeping the gate would have withheld the feature
   * from exactly the partners who enabled it.
   */

  if ((existing?.events?.length ?? 0) >= MAX_SELF_COURIER_EVENTS) {
    return {
      ok: false,
      reason: "too_many",
      message: "This order has been updated too many times. Please call the restaurant.",
    };
  }
  return { ok: true };
}
