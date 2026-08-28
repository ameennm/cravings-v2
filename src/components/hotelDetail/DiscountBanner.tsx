"use client";

import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Tag, Copy, Check, BadgePercent, ChevronDown, X, Gift } from "lucide-react";
import { fetchFromHasura } from "@/lib/hasuraClient";
import { useAuthStore } from "@/store/authStore";
import useOrderStore from "@/store/orderStore";
import { getUserDiscountUsageQuery } from "@/api/discounts";
import { MenuPrice } from "@/components/hotelDetail/MenuPrice";
import { describeBxgy } from "@/lib/bxgy";

type DiscountData = {
  id: string;
  code: string;
  discount_type: "percentage" | "flat" | "freebie" | "bxgy";
  discount_value: number;
  min_order_value: number | null;
  max_discount_amount: number | null;
  starts_at: string | null;
  expires_at: string | null;
  valid_time_from: string | null;
  valid_time_to: string | null;
  has_coupon: boolean;
  freebie_item_count: number | null;
  freebie_item_ids: string | null;
  usage_limit: number | null;
  used_count: number;
  per_user_usage_limit: number | null;
  show_on_storefront: boolean;
  banner_text: string | null;
  description: string | null;
  bxgy_buy_type: string | null;
  bxgy_buy_item_ids: string | null;
  bxgy_buy_quantity: number | null;
  bxgy_buy_value: number | null;
  bxgy_reward_type: string | null;
  bxgy_reward_value: number | null;
  bxgy_max_repeat: number | null;
};

// V5-style slide-up bottom sheet (mirrors V5ItemCard's sheet): dimmed backdrop,
// rounded top, slides in/out. Used by the "summary" variant to reveal offers.
function OffersBottomSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const backdropRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    requestAnimationFrame(() => {
      if (backdropRef.current) backdropRef.current.style.opacity = "1";
      if (sheetRef.current) sheetRef.current.style.transform = "translateY(0)";
    });
  }, []);

  const animateClose = () => {
    if (backdropRef.current) backdropRef.current.style.opacity = "0";
    if (sheetRef.current) sheetRef.current.style.transform = "translateY(100%)";
    setTimeout(onClose, 280);
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-end">
      <div
        ref={backdropRef}
        onClick={animateClose}
        className="absolute inset-0 bg-black/50 transition-opacity duration-300"
        style={{ opacity: 0 }}
      />
      <div
        ref={sheetRef}
        className="relative z-10 mx-auto flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-gray-50 transition-transform duration-300 ease-out"
        style={{ transform: "translateY(100%)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-gray-100 bg-white px-4 pt-4 pb-3">
          <h3 className="text-[17px] font-extrabold tracking-tight text-gray-900">{title}</h3>
          <button
            onClick={animateClose}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-gray-100"
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="space-y-3 overflow-y-auto p-4">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

const DiscountBanner = ({
  partnerId,
  currency,
  accent,
  visibleMenuIds = null,
  variant = "cards",
}: {
  partnerId: string;
  currency: string;
  accent: string;
  /** Menu ids the customer is allowed to see, when the storefront is under a
   *  ?category=/?hide= filter; null/undefined when it is not.
   *
   *  This banner resolves freebie / BXGY item names with its OWN Hasura query
   *  against the `menu` table, so it never saw the page's filtered menu — a
   *  customer on a locked "beverages" link was still told "FREE GULAB JAMUN".
   *  Given the set, item-scoped discounts whose named dishes are all hidden are
   *  dropped, and any remaining names are narrowed to what's visible. */
  visibleMenuIds?: Set<string> | null;
  // "cards" (default) — the full scrollable discount cards (V3/V4).
  // "summary" — a single compact "Items up to X% off · N offers ⌄" row that
  // expands to reveal the cards (V5 / Zomato-style header).
  variant?: "cards" | "summary";
}) => {
  const [discounts, setDiscounts] = useState<DiscountData[]>([]);
  // Index of the offer currently shown in the rotating "summary" ticker.
  const [offerIndex, setOfferIndex] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [freebieItemNames, setFreebieItemNames] = useState<Record<string, string>>({});
  const [userUsageMap, setUserUsageMap] = useState<Record<string, number>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const { userData: user } = useAuthStore();
  const lastOrderPlacedAt = useOrderStore((s) => s.lastOrderPlacedAt);

  useEffect(() => {
    if (!partnerId) return;
    fetchFromHasura(
      `query GetBannerDiscounts($partner_id: uuid!) {
        discounts(
          where: {
            partner_id: { _eq: $partner_id }
            is_active: { _eq: true }
            show_on_storefront: { _eq: true }
            _or: [
              { expires_at: { _is_null: true } }
              { expires_at: { _gt: "now()" } }
            ]
          }
          order_by: [{ rank: asc_nulls_last }, { created_at: desc }]
        ) {
          id code discount_type discount_value min_order_value
          max_discount_amount starts_at expires_at valid_time_from
          valid_time_to has_coupon freebie_item_count freebie_item_ids
          usage_limit used_count per_user_usage_limit show_on_storefront banner_text description
          bxgy_buy_type bxgy_buy_item_ids bxgy_buy_quantity bxgy_buy_value
          bxgy_reward_type bxgy_reward_value bxgy_max_repeat
        }
      }`,
      { partner_id: partnerId }
    )
      .then(async (res) => {
        const now = new Date();
        const active: DiscountData[] = (res?.discounts ?? []).filter((d: DiscountData) => {
          if (d.starts_at && new Date(d.starts_at) > now) return false;
          if (d.usage_limit != null && d.used_count >= d.usage_limit) return false;
          return true;
        });

        // Resolve current user's usage for codes with a per-customer limit
        const userId = (user as any)?.id;
        const usageMap: Record<string, number> = {};
        if (userId) {
          const perUserLimited = active.filter((d) => d.per_user_usage_limit != null);
          await Promise.all(
            perUserLimited.map(async (d) => {
              try {
                const usageRes = await fetchFromHasura(getUserDiscountUsageQuery, {
                  user_id: userId,
                  partner_id: partnerId,
                  code: d.code,
                });
                usageMap[d.id] = usageRes?.orders_aggregate?.aggregate?.count ?? 0;
              } catch {
                usageMap[d.id] = 0;
              }
            })
          );
        }

        const namedIds = (d: DiscountData): string[] =>
          [
            ...(d.discount_type === "freebie" || d.discount_type === "bxgy"
              ? (d.freebie_item_ids ?? "").split(",")
              : []),
            ...(d.discount_type === "bxgy" ? (d.bxgy_buy_item_ids ?? "").split(",") : []),
          ]
            .map((x) => x.trim())
            .filter(Boolean);

        const visible = active.filter((d) => {
          // Under a category filter, an offer that only names hidden dishes is
          // advertising something the customer cannot reach. Discounts that name
          // no items (a flat % off) are unaffected.
          if (visibleMenuIds) {
            const ids = namedIds(d);
            if (ids.length > 0 && !ids.some((id) => visibleMenuIds.has(id))) return false;
          }
          if (d.per_user_usage_limit == null) return true;
          if (!userId) return true;
          return (usageMap[d.id] ?? 0) < d.per_user_usage_limit;
        });

        setUserUsageMap(usageMap);
        setDiscounts(visible);

        // Resolve item names for anything that names menu items — the freebie
        // type, and a BXGY on both sides of the rule ("buy 2 Pizzas, get a Coke"
        // needs the qualifying items named as well as the reward).
        const freebieIds = visible
          .flatMap((d: DiscountData) => [
            ...(d.discount_type === "freebie" || d.discount_type === "bxgy"
              ? (d.freebie_item_ids ?? "").split(",")
              : []),
            ...(d.discount_type === "bxgy" ? (d.bxgy_buy_item_ids ?? "").split(",") : []),
          ])
          .map((id: string) => id.trim())
          .filter(Boolean);
        if (freebieIds.length > 0) {
          fetchFromHasura(
            `query GetFreebieItems($ids: [uuid!]!) { menu(where: { id: { _in: $ids } }) { id name } }`,
            { ids: [...new Set(freebieIds)] }
          ).then((menuRes) => {
            const names: Record<string, string> = {};
            (menuRes?.menu ?? []).forEach((m: { id: string; name: string }) => {
              // A surviving BXGY can still name one hidden dish among several;
              // leave it out of the label rather than the whole offer.
              if (visibleMenuIds && !visibleMenuIds.has(m.id)) return;
              names[m.id] = m.name;
            });
            setFreebieItemNames(names);
          }).catch(() => {});
        }
      })
      .catch((err) => console.error("DiscountBanner fetch failed:", err));
  }, [partnerId, (user as any)?.id, lastOrderPlacedAt, visibleMenuIds]);

  // Rotate the summary ticker through offers one at a time. Only cycles when
  // there's more than one offer to show.
  useEffect(() => {
    if (variant !== "summary" || discounts.length <= 1) return;
    const id = setInterval(() => {
      setOfferIndex((i) => (i + 1) % discounts.length);
    }, 3500);
    return () => clearInterval(id);
  }, [variant, discounts.length]);

  if (discounts.length === 0) return null;

  const handleCopy = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const getDaysLeft = (expires: string | null) => {
    if (!expires) return null;
    const diff = Math.ceil((new Date(expires).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    if (diff <= 0) return null;
    if (diff === 1) return "Ends today";
    if (diff <= 3) return `${diff} days left`;
    return null;
  };

  // ----- Rotating "summary" ticker — one offer at a time -----
  const offerCount = discounts.length;
  // A human sentence for a single offer: its description if present, otherwise a
  // generated "Get up to X% off" / "Get ₹X off" / "Free <item>" line.
  const offerSentence = (d: DiscountData): string => {
    const custom = d.banner_text;
    if (typeof custom === "string" && custom.trim()) return custom.trim();
    const desc = (d as any)?.description;
    if (typeof desc === "string" && desc.trim()) return desc.trim();
    if (d.discount_type === "bxgy") {
      return describeBxgy(d, { currency, nameOf: (id) => freebieItemNames[id] });
    }
    if (d.discount_type === "freebie") {
      const names = d.freebie_item_ids
        ?.split(",")
        .map((id) => freebieItemNames[id.trim()])
        .filter(Boolean);
      return names?.length ? `Free ${names.join(", ")}` : "Free item with your order";
    }
    if (d.discount_type === "percentage") {
      return d.min_order_value
        ? `${d.discount_value}% off on orders above ${currency}${d.min_order_value}`
        : `${d.discount_value}% off your order`;
    }
    return d.min_order_value
      ? `${currency}${d.discount_value} off on orders above ${currency}${d.min_order_value}`
      : `${currency}${d.discount_value} off your order`;
  };
  const activeOffer = discounts[offerIndex % discounts.length];
  const activeSentence = activeOffer ? offerSentence(activeOffer) : "";
  const activeTag = activeOffer
    ? activeOffer.has_coupon
      ? activeOffer.code
      : "Auto Apply"
    : null;

  // The compact "value" shown on the coupon's coloured stub (left side).
  const bigValue = (disc: DiscountData) => {
    if (disc.discount_type === "percentage")
      return (
        <>
          <span className="text-[18px] font-black leading-none">{disc.discount_value}%</span>
          <span className="mt-0.5 text-[8.5px] font-bold uppercase tracking-[0.1em] opacity-90">Off</span>
        </>
      );
    if (disc.discount_type === "flat")
      return (
        <>
          <span className="text-[15px] font-black leading-none">
            <MenuPrice currency={currency} amount={disc.discount_value} />
          </span>
          <span className="mt-0.5 text-[8.5px] font-bold uppercase tracking-[0.1em] opacity-90">Off</span>
        </>
      );
    if (disc.discount_type === "freebie")
      return (
        <>
          <Gift size={16} strokeWidth={2.2} />
          <span className="mt-0.5 text-[8.5px] font-bold uppercase tracking-[0.1em] opacity-90">Free</span>
        </>
      );
    return (
      <>
        <Tag size={15} strokeWidth={2.2} />
        <span className="mt-0.5 text-[8.5px] font-bold uppercase tracking-[0.1em] opacity-90">Combo</span>
      </>
    );
  };

  // Coupon-ticket cards: a coloured value stub, a dashed ticket divider, then a
  // plain-English description of the deal, its conditions, and how to claim it
  // (a copyable code, or an "applied automatically" note). Kept to a comfortable
  // max width so a single offer no longer stretches edge-to-edge, while several
  // scroll horizontally with a peek of the next.
  const cardsList = (
    <div
      ref={scrollRef}
      // scroll-px-4 is the fix for the first card sitting flush against the
      // screen edge: snap-mandatory snaps a card's start to the scroll-port
      // start, which otherwise swallows the px-4 left padding. scroll-padding
      // makes the snap respect the same inset, so every card keeps its margin.
      className="flex gap-3 overflow-x-auto scrollbar-hide snap-x snap-mandatory scroll-px-4 px-4"
    >
      {discounts.map((disc) => {
        const daysLeft = getDaysLeft(disc.expires_at);
        const hasMeta =
          Number(disc.min_order_value) > 0 ||
          (Number(disc.max_discount_amount) > 0 && disc.discount_type === "percentage") ||
          (disc.per_user_usage_limit != null && !!(user as any)?.id);
        return (
          <div
            key={disc.id}
            // The card IS the flex row (items-stretch) rather than wrapping one:
            // the outer scroll stretches every card to the tallest, and a block
            // wrapper wouldn't pass that height down — so a shorter card's green
            // stub stopped short of the bottom. As the flex row itself, the stub
            // always fills the full card height.
            className="flex items-stretch snap-start shrink-0 w-[82%] max-w-[350px] overflow-hidden rounded-xl border bg-white shadow-sm"
            style={{ borderColor: `${accent}24` }}
          >
            {/* Coloured value stub */}
            <div
              className="flex w-[62px] shrink-0 flex-col items-center justify-center px-1.5 py-1.5 text-center leading-none text-white"
              style={{ background: `linear-gradient(155deg, ${accent} 0%, ${accent}cc 100%)` }}
            >
              {bigValue(disc)}
            </div>

            {/* Dashed ticket divider */}
            <div
              className="w-px shrink-0 self-stretch border-l border-dashed"
              style={{ borderColor: `${accent}59` }}
            />

            {/* Details — kept to two short lines so the card is about a menu
                heading tall, not a big block. */}
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 px-2.5 py-1.5">
              <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 truncate text-[12.5px] font-bold leading-tight text-gray-900">
                  {offerSentence(disc)}
                </p>
                {daysLeft && (
                  <span
                    className="shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white"
                    style={{ backgroundColor: accent }}
                  >
                    {daysLeft}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {disc.has_coupon ? (
                  <button
                    onClick={() => handleCopy(disc.code)}
                    className="inline-flex w-fit items-center gap-1.5 rounded border border-dashed bg-gray-50 px-1.5 py-0.5 transition active:scale-95"
                    style={{ borderColor: `${accent}59` }}
                  >
                    <span className="text-[8px] font-bold uppercase tracking-wide text-gray-400">Code</span>
                    <span className="font-mono text-[11px] font-bold tracking-wider" style={{ color: accent }}>
                      {disc.code}
                    </span>
                    {copiedCode === disc.code ? (
                      <Check size={11} className="text-green-500" />
                    ) : (
                      <Copy size={11} style={{ color: accent }} />
                    )}
                  </button>
                ) : (
                  <span
                    className="inline-flex w-fit items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                    style={{ backgroundColor: `${accent}14`, color: accent }}
                  >
                    <Check size={11} strokeWidth={2.6} className="shrink-0" />
                    Auto-applied · no code
                  </span>
                )}
                {hasMeta && (
                  <span className="flex flex-wrap items-center gap-x-1.5 text-[10px] font-medium text-gray-400">
                    {Number(disc.min_order_value) > 0 && (
                      <span>Min <MenuPrice currency={currency} amount={disc.min_order_value} /></span>
                    )}
                    {Number(disc.max_discount_amount) > 0 && disc.discount_type === "percentage" && (
                      <span>· Up to <MenuPrice currency={currency} amount={disc.max_discount_amount} /></span>
                    )}
                    {disc.per_user_usage_limit != null && (user as any)?.id && (
                      <span>· Used {userUsageMap[disc.id] ?? 0}/{disc.per_user_usage_limit}</span>
                    )}
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  if (variant === "summary") {
    // Rotating ticker — one offer shown at a time; tapping the row opens a
    // bottom sheet listing every offer (white cards).
    return (
      <>
        <style>{`
          @keyframes offerTickerIn {
            0% { transform: translateY(-100%); opacity: 0; }
            100% { transform: translateY(0); opacity: 1; }
          }
        `}</style>
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="flex w-full items-center justify-between gap-2 border-t border-gray-100 px-4 py-3 text-left transition active:bg-gray-50"
          aria-label="View all offers"
        >
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <BadgePercent className="h-[18px] w-[18px] shrink-0" style={{ color: accent }} />
            {/* Ticker viewport (fixed height, clips the sliding offer) */}
            <span className="relative block h-5 min-w-0 flex-1 overflow-hidden">
              <span
                key={offerIndex}
                className="absolute inset-0 flex items-center gap-2"
                style={{ animation: "offerTickerIn 450ms ease-out" }}
              >
                <span className="truncate text-[14px] font-bold text-gray-900">{activeSentence}</span>
                {activeTag && (
                  <span
                    className="shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                    style={{ backgroundColor: `${accent}1a`, color: accent }}
                  >
                    {activeTag}
                  </span>
                )}
              </span>
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-gray-400">
            <span className="whitespace-nowrap text-[13px] font-medium">
              {offerCount} offer{offerCount > 1 ? "s" : ""}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0" />
          </span>
        </button>

        {sheetOpen && typeof window !== "undefined" && (
          <OffersBottomSheet
            title={`Offers for you (${offerCount})`}
            onClose={() => setSheetOpen(false)}
          >
            {discounts.map((disc) => {
              const daysLeft = getDaysLeft(disc.expires_at);
              return (
                <div
                  key={disc.id}
                  className="rounded-2xl border border-gray-100 bg-white p-3.5 shadow-sm"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                      style={{ backgroundColor: `${accent}14`, color: accent }}
                    >
                      <BadgePercent size={18} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[14px] font-bold text-gray-900">{offerSentence(disc)}</p>
                        {daysLeft && (
                          <span
                            className="rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white"
                            style={{ backgroundColor: accent }}
                          >
                            {daysLeft}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-gray-400">
                        {!disc.has_coupon && (
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                            style={{ backgroundColor: `${accent}1a`, color: accent }}
                          >
                            Auto Apply
                          </span>
                        )}
                        {Number(disc.min_order_value) > 0 && (
                          <span>Min order <MenuPrice currency={currency} amount={disc.min_order_value} /></span>
                        )}
                        {Number(disc.max_discount_amount) > 0 && disc.discount_type === "percentage" && (
                          <span>· Max <MenuPrice currency={currency} amount={disc.max_discount_amount} /></span>
                        )}
                        {disc.per_user_usage_limit != null && (user as any)?.id && (
                          <span>· Used {userUsageMap[disc.id] ?? 0}/{disc.per_user_usage_limit}</span>
                        )}
                      </div>
                      {disc.has_coupon && (
                        <button
                          onClick={() => handleCopy(disc.code)}
                          className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-dashed bg-white px-2.5 py-1.5 transition active:scale-95"
                          style={{ borderColor: `${accent}55` }}
                        >
                          <span className="font-mono text-xs font-bold tracking-wider" style={{ color: accent }}>
                            {disc.code}
                          </span>
                          {copiedCode === disc.code ? (
                            <Check size={12} className="text-green-500" />
                          ) : (
                            <Copy size={12} style={{ color: accent }} />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </OffersBottomSheet>
        )}
      </>
    );
  }

  return <div className="relative py-2">{cardsList}</div>;
};

export default DiscountBanner;
