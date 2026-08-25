"use client";

import * as React from "react";
import { Bike, Loader2, PackageCheck, TriangleAlert, UserX } from "lucide-react";

import { clearSelfCourier, offerSelfCourier } from "@/app/actions/selfCourier";
import {
  brandLabel,
  isTakeawayOrder,
  orderHandoverRef,
  parseSelfCourier,
  readSelfCourierRules,
  selfCourierEligibility,
  type SelfCourierRecord,
} from "@/lib/selfCourier";

/**
 * The partner's half of the self-courier feature — ONE card, rendered by both
 * dashboards.
 *
 * admin-v2 and admin-v3 both show order details, and 1,086 of 1,087 partners
 * are still on v2 while every partner created from 22 Aug lands on v3. Writing
 * this twice is how the two drift, which is the same reasoning the settings copy
 * in src/lib/selfCourier.ts already records.
 *
 * Two jobs:
 *   1. Tell the counter a stranger is coming for order #142, and who booked it.
 *   2. Let the partner hand a delivery order they can't deliver to the customer
 *      ("Can't deliver this one"), and report a courier that never turned up.
 */

/* ---------------------------------------------------------------------- skin */

/**
 * Two dashboards, two visual languages, ONE set of rules and wording.
 *
 * admin-v2 draws standalone `rounded-lg border-2` cards on a light-only page;
 * admin-v3 draws full-bleed `border-b` rows inside a card and is dark-mode
 * aware. Only class strings differ — every decision about WHICH state shows and
 * WHAT it says lives once, above. Splitting this into two components is how the
 * copy drifts.
 */
export type SelfCourierSkin = "v2" | "v3";
type Tone = "orange" | "rose" | "gray";

const SKIN: Record<
  SelfCourierSkin,
  {
    wrap: Record<Tone, string>;
    title: Record<Tone, string>;
    body: Record<Tone, string>;
    solidBtn: string;
    ghostBtn: string;
    icon: Record<Tone, string>;
    iconSize: number;
  }
> = {
  v2: {
    wrap: {
      orange: "flex flex-col gap-2.5 self-start rounded-lg border-2 border-orange-400 bg-orange-50 p-3.5",
      rose: "flex flex-col gap-2.5 self-start rounded-lg border-2 border-rose-300 bg-rose-50 p-3.5",
      gray: "flex flex-col gap-2.5 self-start rounded-lg border border-gray-300 bg-gray-50 p-3.5",
    },
    title: {
      orange: "font-semibold text-orange-900",
      rose: "font-semibold text-rose-900",
      gray: "font-semibold text-gray-900",
    },
    body: {
      orange: "mt-1 text-xs text-orange-800",
      rose: "mt-1 text-xs text-rose-800",
      gray: "mt-1 text-xs text-gray-600",
    },
    solidBtn:
      "inline-flex w-fit items-center gap-1.5 rounded-full bg-orange-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-orange-700 disabled:opacity-50",
    ghostBtn:
      "inline-flex w-fit items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-rose-600 ring-1 ring-rose-200 transition-colors hover:bg-rose-50 disabled:opacity-50",
    icon: {
      orange: "shrink-0 text-orange-600 mt-0.5",
      rose: "shrink-0 text-rose-600 mt-0.5",
      gray: "shrink-0 text-gray-500 mt-0.5",
    },
    iconSize: 20,
  },
  v3: {
    wrap: {
      orange:
        "flex flex-col gap-2.5 border-b border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-900 dark:bg-amber-950/40",
      rose: "flex flex-col gap-2.5 border-b border-rose-200 bg-rose-50 px-4 py-3 dark:border-rose-900 dark:bg-rose-950/40",
      gray: "flex flex-col gap-2.5 border-b border-zinc-200 bg-zinc-50 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/40",
    },
    title: {
      orange: "text-[12.5px] font-semibold leading-none text-amber-900 dark:text-amber-300",
      rose: "text-[12.5px] font-semibold leading-none text-rose-900 dark:text-rose-300",
      gray: "text-[12.5px] font-semibold leading-none text-zinc-900 dark:text-zinc-200",
    },
    body: {
      orange:
        "mt-1 text-[12px] font-normal leading-[1.5] text-amber-800 dark:text-amber-400/90",
      rose: "mt-1 text-[12px] font-normal leading-[1.5] text-rose-800 dark:text-rose-400/90",
      gray: "mt-1 text-[12px] font-normal leading-[1.5] text-zinc-600 dark:text-zinc-400",
    },
    solidBtn:
      "inline-flex w-fit items-center gap-1.5 rounded-md border border-amber-300 bg-amber-600 px-2.5 py-1.5 text-[12px] font-semibold leading-none text-white transition-colors hover:bg-amber-700 disabled:opacity-50 dark:border-amber-800",
    ghostBtn:
      "inline-flex w-fit items-center gap-1.5 rounded-md border border-rose-300 bg-white px-2.5 py-1.5 text-[12px] font-semibold leading-none text-rose-800 transition-colors hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-300 dark:hover:bg-rose-900/50",
    icon: {
      orange: "mt-px shrink-0 text-amber-600 dark:text-amber-400",
      rose: "mt-px shrink-0 text-rose-600 dark:text-rose-400",
      gray: "mt-px shrink-0 text-zinc-500 dark:text-zinc-400",
    },
    iconSize: 15,
  },
};

export default function SelfCourierPartnerCard({
  order,
  partner,
  onChange,
  skin = "v2",
}: {
  order: Parameters<typeof selfCourierEligibility>[0] & {
    id?: string | null;
    display_id?: string | number | null;
    is_paid?: boolean | null;
  };
  partner: Parameters<typeof selfCourierEligibility>[1];
  onChange?: (record: SelfCourierRecord) => void;
  /** Which dashboard is drawing this — see SKIN. */
  skin?: SelfCourierSkin;
}) {
  const S = SKIN[skin];
  const record = parseSelfCourier(order?.delivery_provider_meta);
  const rules = readSelfCourierRules(partner ?? {});
  const [busy, setBusy] = React.useState<"offer" | "no_show" | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const orderId = String(order?.id ?? "");
  const ref = orderHandoverRef({ display_id: order?.display_id, id: orderId });

  async function run(kind: "offer" | "no_show") {
    setBusy(kind);
    setError(null);
    const res = await (kind === "offer"
      ? offerSelfCourier(orderId)
      : clearSelfCourier(orderId, { stage: "no_show" })
    ).catch(() => null);
    setBusy(null);
    if (!res || !res.ok) {
      setError(res && !res.ok ? res.message : "Couldn't save that. Try again.");
      return;
    }
    onChange?.(res.record);
  }

  /* ------------------------------------------------- a courier is coming */

  if (record?.stage === "booked") {
    const label = record.providerLabel || brandLabel(record.provider);
    const unpaid = order?.is_paid === false;
    return (
      <div className={S.wrap.orange}>
        <div className="flex items-start gap-3">
          <PackageCheck size={S.iconSize} className={S.icon.orange} />
          <div className="min-w-0">
            <p className={S.title.orange}>
              The customer booked {label} to collect {ref}
            </p>
            <p className={S.body.orange}>
              Hand the bag to whoever quotes {ref}. Don&rsquo;t book a rider — you are not
              paying for this one, the customer is.
            </p>
            {(record.reference || record.riderPhone) && (
              <p className={S.body.orange}>
                {record.reference && (
                  <>
                    Ref <span className="font-semibold">{record.reference}</span>
                  </>
                )}
                {record.reference && record.riderPhone && " · "}
                {record.riderPhone && (
                  <>
                    Rider <span className="font-semibold">{record.riderPhone}</span>
                  </>
                )}
              </p>
            )}
            {unpaid && (
              <p className={`${S.body.rose} font-semibold`}>
                NOT MARKED PAID — collect payment before handing it over.
              </p>
            )}
          </div>
        </div>

        {error && <p className={S.body.rose}>{error}</p>}

        <button
          type="button"
          onClick={() => run("no_show")}
          disabled={busy !== null}
          className={S.ghostBtn}
        >
          {busy === "no_show" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <UserX className="h-3.5 w-3.5" />
          )}
          {busy === "no_show" ? "Saving…" : "Nobody came for it"}
        </button>
      </div>
    );
  }

  /* ------------------------------------------------------------- no-show */

  if (record?.stage === "no_show") {
    return (
      <div className={`${S.wrap.rose} flex-row items-start gap-3`}>
        <TriangleAlert size={S.iconSize} className={S.icon.rose} />
        <div>
          <p className={S.title.rose}>
            You reported that no courier came for {ref}
          </p>
          <p className={S.body.rose}>
            The customer has been told and can book another one.
          </p>
        </div>
      </div>
    );
  }

  /* -------------------------------------------------- cancelled / offered */

  if (record?.stage === "cancelled") {
    return (
      <div className={`${S.wrap.gray} flex-row items-start gap-3`}>
        <Bike size={S.iconSize} className={S.icon.gray} />
        <div>
          <p className={S.title.gray}>
            The customer cancelled their courier for {ref}
          </p>
          <p className={S.body.gray}>
            They can book another one from their order page.
          </p>
        </div>
      </div>
    );
  }

  if (record?.stage === "offered") {
    return (
      <div className={`${S.wrap.orange} flex-row items-start gap-3`}>
        <Bike size={S.iconSize} className={S.icon.orange} />
        <div>
          <p className={S.title.orange}>
            Waiting for the customer to book a courier
          </p>
          <p className={S.body.orange}>
            They can see the pickup details and courier links on their order page. You&rsquo;ll
            be notified when they book.
          </p>
        </div>
      </div>
    );
  }

  /* --------------------------------------- offer it on a delivery order */

  // Pickup orders offer this to the customer automatically — there is nothing
  // for the partner to press. Only a delivery order needs opening up.
  if (!rules.enabled || rules.types !== "both") return null;
  if (isTakeawayOrder(order ?? {})) return null;

  const gate = selfCourierEligibility(order, partner, { forOffer: true });
  if (!gate.ok) return null;

  return (
    <div className={S.wrap.orange}>
      <div className="flex items-start gap-3">
        <Bike size={S.iconSize} className={S.icon.orange} />
        <div>
          <p className={S.title.orange}>Can&rsquo;t deliver this one?</p>
          <p className={S.body.orange}>
            Let the customer book their own courier to collect it. They book and pay the
            courier directly — you just hand over the bag.
          </p>
        </div>
      </div>
      {error && <p className={S.body.rose}>{error}</p>}
      <button
        type="button"
        onClick={() => run("offer")}
        disabled={busy !== null}
        className={S.solidBtn}
      >
        {busy === "offer" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        {busy === "offer" ? "Opening…" : "Let the customer book a courier"}
      </button>
    </div>
  );
}
