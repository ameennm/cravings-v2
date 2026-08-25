"use client";

import * as React from "react";
import { Check, Copy, ExternalLink } from "lucide-react";

import {
  SELF_COURIER_BRANDS,
  SELF_COURIER_COPY,
  buildDropPayload,
  buildPickupPayload,
  orderHandoverRef,
  readSelfCourierRules,
  selfCourierStepsVisible,
  type SelfCourierBrand,
} from "@/lib/selfCourier";

/**
 * "This restaurant doesn't deliver — here's how to get it to you."
 *
 * ONE component for the checkout (before the order exists) and the order page
 * (after it does). The only difference is whether there is an order ID yet.
 *
 * Styled as a plain white card with an uppercase label, because that is what
 * every other section of the checkout is — an orange block with its own
 * gradient and its own accent read as an advert dropped into someone else's
 * page. `accent` is the partner's brand colour, passed in by the caller, so the
 * few coloured things here match the rest of their storefront rather than
 * introducing a second brand.
 */

const DEFAULT_ACCENT = "#16A34A";

/**
 * Rapido publishes no working universal link, so its store link is chosen by
 * user agent. `isIOS` is passed in rather than read from `navigator` here:
 * reading it during render makes the server and client emit different hrefs and
 * React throws a hydration mismatch.
 */
function brandHref(brand: SelfCourierBrand, isIOS: boolean): string | null {
  if (brand.href) return brand.href;
  if (!brand.storeHrefs) return null;
  return isIOS ? brand.storeHrefs.ios : brand.storeHrefs.android;
}

function CopyBtn({ text, accent }: { text: string; accent: string }) {
  const [done, setDone] = React.useState(false);
  return (
    <button
      type="button"
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1800);
        } catch {
          /* clipboard blocked — the value is on screen to copy by hand */
        }
      }}
      className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-semibold transition-opacity hover:opacity-70"
      style={{ color: accent }}
    >
      {done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {done ? SELF_COURIER_COPY.copied : SELF_COURIER_COPY.copy}
    </button>
  );
}

/**
 * Receipt-variant copy control: a filled pill that reports through a toast
 * rather than swapping its own label, so the row's height never changes as you
 * tap down the card.
 */
function CopyPill({
  text,
  accent,
  onCopied,
}: {
  text: string;
  accent: string;
  onCopied: () => void;
}) {
  return (
    <button
      type="button"
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(text);
          onCopied();
        } catch {
          /* clipboard blocked — the value is on screen to copy by hand */
        }
      }}
      className="flex-none rounded-[9px] border-0 px-[11px] py-[7px] text-[12.5px] font-bold transition-opacity hover:opacity-80"
      style={{ backgroundColor: `${accent}1F`, color: accent }}
    >
      {SELF_COURIER_COPY.copy}
    </button>
  );
}

/**
 * One labelled value with its own copy button.
 *
 * The value is CLAMPED to two lines. A full pickup address runs to five lines
 * and nobody reads it — the copy button is the point, and the visible text only
 * has to be enough to recognise. Clamping is what keeps this a reference card
 * rather than a wall of prose.
 */
function Row({
  label,
  value,
  hint,
  copyText,
  accent,
  mono,
}: {
  label: string;
  /** Omitted before the order exists — the hint carries the message instead. */
  value?: React.ReactNode;
  hint?: string;
  copyText?: string;
  accent: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start gap-3 px-4 py-2.5">
      <span className="mt-0.5 w-[68px] shrink-0 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
        {label}
      </span>
      <div className="min-w-0 flex-1">
        {value != null && (
          <div
            className={`line-clamp-2 break-words text-[13px] leading-[1.45] text-gray-900 ${
              mono ? "font-mono font-bold tracking-wide" : "font-medium"
            }`}
          >
            {value}
          </div>
        )}
        {hint && <p className="mt-0.5 text-[11px] leading-[1.4] text-gray-400">{hint}</p>}
      </div>
      {copyText && <CopyBtn text={copyText} accent={accent} />}
    </div>
  );
}

export default function SelfCourierSteps({
  partner,
  orderRef,
  dropAddress,
  dropCoords,
  deliveryLocation,
  orderType,
  accent = DEFAULT_ACCENT,
  withLinks = false,
  variant = "plain",
}: {
  partner:
    | (Parameters<typeof buildPickupPayload>[0]["partner"] & { delivery_rules?: unknown })
    | null
    | undefined;
  /** The order, once one exists. Null at checkout. */
  orderRef?: { display_id?: string | number | null; id?: string | null } | null;
  dropAddress?: string | null;
  dropCoords?: { lat?: number | null; lng?: number | null } | null;
  deliveryLocation?: unknown;
  /** Gates the card and picks the headline. "delivery" only qualifies at a
   *  `types: "both"` store — a pickup-only store never offers a courier on a
   *  delivery order, and claiming otherwise would strand the customer. */
  orderType?: string | null;
  /** The storefront's brand colour. */
  accent?: string;
  /**
   * Render the courier apps as links out.
   *
   * OFF at checkout on purpose — sending someone out of a half-finished order,
   * into an app store in the store-link case, is an invitation to abandon it.
   * ON once the order is placed, where booking a courier is genuinely the next
   * thing to do and there is nothing left to lose.
   */
  withLinks?: boolean;
  /**
   * "receipt" is the Order Confirmation design — mono labels, a torn-paper
   * divider and pill copy buttons. Used on the success screen, where the card
   * is the hero. The checkout keeps "plain": there it sits among the page's
   * other white cards and must not out-shout the bill.
   */
  variant?: "plain" | "receipt";
}) {
  const [isIOS, setIsIOS] = React.useState(false);
  React.useEffect(() => {
    setIsIOS(/iPad|iPhone|iPod/.test(navigator.userAgent));
  }, []);

  // Receipt variant only. Timer lives in a ref so a second tap restarts it
  // rather than letting the first one dismiss the second toast early.
  const [toast, setToast] = React.useState(false);
  const toastTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);
  const showToast = React.useCallback(() => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(true);
    toastTimer.current = setTimeout(() => setToast(false), 1400);
  }, []);

  const rules = readSelfCourierRules(partner ?? {});

  const pickup = React.useMemo(
    () => buildPickupPayload({ partner, order: orderRef ?? {}, includeRef: false }),
    [partner, orderRef],
  );
  const drop = React.useMemo(
    () => buildDropPayload({ address: dropAddress, coords: dropCoords, deliveryLocation }),
    [dropAddress, dropCoords, deliveryLocation],
  );

  // The one gate, shared with the confirmation screen that decides its layout
  // from the same answer.
  if (!selfCourierStepsVisible({ partner, orderType })) return null;

  const isPickup = orderType === "takeaway";
  const brands = SELF_COURIER_BRANDS.filter(
    (b) => b.slug !== "other" && rules.providers.includes(b.slug),
  );
  // Bare labels — "Uber, Porter or Rapido". The product to pick is the same
  // sentence for all three (chooseHint), so repeating "Parcel" per brand only
  // made the line wrap.
  const names = brands.map((b) => b.label);
  const brandNames =
    names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names[0] ?? "";
  const ref = orderRef ? orderHandoverRef(orderRef) : null;

  // Checkout body, before the order exists. Named apps are woven into the
  // sentence rather than shown as a "Book with" call-to-action: nothing can be
  // booked yet (the restaurant has to accept first, and there is no Order ID to
  // paste), so a button here would only invite a booking that fails. Positive on
  // purpose — "if you can't pick it up, book …" reads as a helpful option.
  const brandNamesOr = brandNames || "a parcel courier";
  const checkoutBody = isPickup
    ? `If you can't pick it up, book ${brandNamesOr} to bring it to your doorstep — you pay the courier directly.`
    : `You can book your own ride with ${brandNamesOr} — you pay the courier directly.`;

  // Street + landmark on one line; coordinates and phone are for the courier
  // app's form, not for reading, so they ride the copy button only.
  const pickupText = pickup.lines
    .filter((l) => l.label === "Pickup from" || l.label === "Address" || l.label === "Landmark")
    .map((l) => l.value)
    .join(", ");

  /* ------------------------------------------------------------- receipt */

  if (variant === "receipt") {
    // Order ID first: it is the one thing the customer must quote, and putting
    // it above the addresses means it is the first thing their thumb reaches.
    const rows: { label: string; value: React.ReactNode; hint?: string; copy?: string; mono?: boolean }[] = [
      {
        label: "ORDER ID",
        value: ref ?? undefined,
        hint: ref ? SELF_COURIER_COPY.steps.refHint : SELF_COURIER_COPY.steps.refPending,
        copy: ref ?? undefined,
        mono: true,
      },
      { label: "PICKUP", value: pickupText || pickup.lines[0]?.value, copy: pickup.copyText },
      ...(drop ? [{ label: "DROP", value: drop.text, copy: drop.copyText }] : []),
    ];

    return (
      <div
        className="overflow-hidden rounded-[20px] bg-white text-left"
        style={{
          boxShadow:
            "0 18px 40px -24px rgba(12,15,13,.35), 0 0 0 1px rgba(12,15,13,.05)",
        }}
      >
        <div className="flex flex-col gap-3.5 px-[22px] pb-[22px] pt-6">
          <span
            className="font-mono text-[11px] font-medium tracking-[1.6px]"
            style={{ color: accent }}
          >
            {SELF_COURIER_COPY.label}
          </span>

          <div className="flex flex-col gap-1.5">
            <h2 className="m-0 text-[21px] font-bold tracking-[-0.5px] text-[#141715]">
              {isPickup ? SELF_COURIER_COPY.titlePickup : SELF_COURIER_COPY.title}
            </h2>
            <p className="m-0 text-[14.5px] leading-[1.5] text-[#6b7370]">
              {SELF_COURIER_COPY.subtitle}
            </p>
          </div>

          {withLinks && brands.length > 0 ? (
            <>
              <div
                className="mt-0.5 grid gap-[9px]"
                style={{ gridTemplateColumns: `repeat(${brands.length}, minmax(0,1fr))` }}
              >
                {brands.map((b) => {
                  const href = brandHref(b, isIOS);
                  if (!href) return null;
                  return (
                    <a
                      key={b.slug}
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex h-12 min-w-0 items-center justify-center gap-1.5 rounded-xl text-[15px] font-bold no-underline transition-opacity hover:opacity-85"
                      style={{ backgroundColor: b.color, color: b.onColor }}
                    >
                      <span className="truncate">{b.label}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" strokeWidth={2.4} />
                    </a>
                  );
                })}
              </div>
              <p className="m-0 text-[13px] text-[#969c99]">{SELF_COURIER_COPY.chooseHint}</p>
            </>
          ) : (
            brandNames && (
              <p className="m-0 text-[13px] text-[#969c99]">
                {SELF_COURIER_COPY.book}{" "}
                <span className="font-semibold text-[#6b7370]">{brandNames}</span>
                {" · "}
                {SELF_COURIER_COPY.chooseHint}
              </p>
            )
          )}
        </div>

        {/* The torn-paper line that makes this read as a receipt. */}
        <div
          className="h-px"
          style={{
            background:
              "repeating-linear-gradient(to right,#dfe2df 0 6px,transparent 6px 12px)",
          }}
        />

        <div className="flex flex-col px-[22px] pb-[22px] pt-1.5">
          {rows.map((r, i) => (
            <div
              key={r.label}
              className={`flex items-start gap-3.5 py-[18px] ${
                i < rows.length - 1 ? "border-b border-[#f0efeb]" : "pb-1"
              }`}
            >
              <span className="w-[66px] flex-none pt-[3px] font-mono text-[10.5px] tracking-[1.2px] text-[#a0a6a3]">
                {r.label}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
                {r.value != null && (
                  <span
                    className={
                      r.mono
                        ? "font-mono text-[18px] font-bold tracking-[.5px] text-[#141715]"
                        : "line-clamp-2 break-words text-[15px] font-semibold leading-[1.4] text-[#141715]"
                    }
                  >
                    {r.value}
                  </span>
                )}
                {r.hint && <span className="text-[12.5px] text-[#969c99]">{r.hint}</span>}
              </div>
              {r.copy && <CopyPill text={r.copy} accent={accent} onCopied={showToast} />}
            </div>
          ))}
        </div>

        {toast && (
          <div className="fixed bottom-7 left-1/2 z-[600] -translate-x-1/2 rounded-full bg-[#141715] px-[18px] py-[11px] text-[13.5px] font-semibold text-white shadow-lg">
            {SELF_COURIER_COPY.copied}
          </div>
        )}
      </div>
    );
  }

  // CHECKOUT — the order does not exist yet, so there is nothing to copy. Show
  // the plan positively and promise where the details will land, instead of
  // empty Pickup/Drop/Order ID rows or a "Book with…" button that can't fire.
  if (!ref) {
    return (
      <div className="overflow-hidden rounded-2xl bg-white shadow-sm">
        <div className="px-4 pt-4 pb-2 text-xs font-semibold tracking-wide text-gray-500">
          {SELF_COURIER_COPY.label}
        </div>
        <div className="px-4 pb-4">
          <p className="text-sm font-bold text-gray-900">
            {isPickup ? SELF_COURIER_COPY.titlePickup : SELF_COURIER_COPY.title}
          </p>
          <p className="mt-1 text-xs leading-[1.5] text-gray-500">{checkoutBody}</p>
          <div
            className="mt-3 rounded-xl px-3 py-2.5 text-[11.5px] leading-[1.5] text-gray-600"
            style={{ backgroundColor: `${accent}0F` }}
          >
            We&apos;ll message you on{" "}
            <span className="font-semibold text-gray-800">WhatsApp</span> the moment
            it&apos;s ready — with your{" "}
            <span className="font-bold text-gray-900">Order ID</span> and the pickup
            address to send the courier.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl bg-white shadow-sm">
      <div className="px-4 pt-4 pb-2 text-xs font-semibold tracking-wide text-gray-500">
        {SELF_COURIER_COPY.label}
      </div>

      <div className="px-4 pb-3">
        <p className="text-sm font-bold text-gray-900">
          {isPickup ? SELF_COURIER_COPY.titlePickup : SELF_COURIER_COPY.title}
        </p>
        <p className="mt-0.5 text-xs leading-[1.5] text-gray-500">
          {SELF_COURIER_COPY.subtitle}
        </p>

        {/* Named only, unless the caller opts into links — see `withLinks`. */}
        {withLinks && brands.length > 0 ? (
          <>
            {/* One row, always. `basis-0 flex-1 min-w-0` divides the width
                evenly however many providers the partner enabled, instead of
                letting a long label push the third one onto its own line. Each
                carries its own brand colour — see SELF_COURIER_BRANDS. */}
            <div className="mt-2.5 flex items-stretch gap-1.5">
              {brands.map((b) => {
                const href = brandHref(b, isIOS);
                if (!href) return null;
                return (
                  <a
                    key={b.slug}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-w-0 flex-1 basis-0 items-center justify-center gap-1 rounded-lg px-1.5 py-2 text-[12px] font-bold leading-none transition-opacity hover:opacity-80"
                    style={{ backgroundColor: b.color, color: b.onColor }}
                  >
                    <span className="truncate">{b.label}</span>
                    <ExternalLink className="h-3 w-3 shrink-0 opacity-80" />
                  </a>
                );
              })}
            </div>
            <p className="mt-1.5 text-[11px] leading-[1.4] text-gray-400">
              {SELF_COURIER_COPY.chooseHint}
            </p>
          </>
        ) : (
          brandNames && (
            <>
              <p className="mt-2 text-xs leading-[1.5] text-gray-500">
                {SELF_COURIER_COPY.book}{" "}
                <span className="font-semibold text-gray-700">{brandNames}</span>
              </p>
              <p className="mt-0.5 text-[11px] leading-[1.4] text-gray-400">
                {SELF_COURIER_COPY.chooseHint}
              </p>
            </>
          )
        )}
      </div>

      <div className="divide-y divide-gray-100 border-t border-gray-100">
        {/* Order ID first — the one value the customer must quote, so it sits
            above the addresses where their thumb reaches first. */}
        <Row
          label={SELF_COURIER_COPY.steps.ref}
          value={ref}
          hint={SELF_COURIER_COPY.steps.refHint}
          copyText={ref}
          accent={accent}
          mono
        />
        <Row
          label={SELF_COURIER_COPY.steps.pickup}
          value={pickupText || pickup.lines[0]?.value}
          copyText={pickup.copyText}
          accent={accent}
        />
        {drop && (
          <Row
            label={SELF_COURIER_COPY.steps.drop}
            value={drop.text}
            copyText={drop.copyText}
            accent={accent}
          />
        )}
      </div>
    </div>
  );
}
