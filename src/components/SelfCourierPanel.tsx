"use client";

import * as React from "react";
import {
  Bike,
  Loader2,
  PackageCheck,
  TriangleAlert,
  X,
} from "lucide-react";

import { clearSelfCourier, recordSelfCourier } from "@/app/actions/selfCourier";
import {
  SELF_COURIER_BRANDS,
  brandBySlug,
  buildPickupPayload,
  orderHandoverRef,
  parseSelfCourier,
  readSelfCourierRules,
  selfCourierEligibility,
  type SelfCourierBrandSlug,
  type SelfCourierRecord,
} from "@/lib/selfCourier";

/**
 * "Book your own courier" — the customer's half of the self-courier feature.
 *
 * Shown on /order/[id] once the order is collectable. The instructions
 * themselves live in SelfCourierSteps, which the order page renders separately
 * for the whole life of the order; this panel is only the report — "I booked
 * one", "I cancelled it" — and what the restaurant is told about it.
 *
 * The gate is src/lib/selfCourier.ts#selfCourierEligibility — the SAME function
 * the server action re-runs against a fresh row. This component deciding to
 * render is never treated as permission.
 */

type Order = Parameters<typeof selfCourierEligibility>[0];
type Partner = Parameters<typeof selfCourierEligibility>[1];

const card =
  "rounded-2xl shadow-sm overflow-hidden bg-gradient-to-br from-amber-50 to-orange-50 p-4 sm:p-5";

export default function SelfCourierPanel({
  order,
  partner,
  onChange,
}: {
  order: Order & { id?: string | null; display_id?: string | number | null };
  partner: Partner & {
    store_name?: string | null;
    location?: string | null;
    location_details?: string | null;
    district?: string | null;
    place_id?: string | null;
    phone?: string | null;
    country_code?: string | null;
    geo_location?: unknown;
  };
  /** Called after a successful write so the page can refresh its copy. */
  onChange?: (record: SelfCourierRecord) => void;
}) {
  const record = parseSelfCourier(order?.delivery_provider_meta);
  const rules = readSelfCourierRules(partner ?? {});
  const gate = selfCourierEligibility(order, partner);

  const [picked, setPicked] = React.useState<SelfCourierBrandSlug | null>(null);
  const [reference, setReference] = React.useState("");
  const [riderPhone, setRiderPhone] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const orderId = String(order?.id ?? "");
  const pickup = React.useMemo(
    () => buildPickupPayload({ partner, order: { display_id: order?.display_id, id: orderId } }),
    [partner, order?.display_id, orderId],
  );

  const brands = React.useMemo(
    () => SELF_COURIER_BRANDS.filter((b) => rules.providers.includes(b.slug)),
    [rules.providers],
  );

  async function submit(provider: SelfCourierBrandSlug) {
    setBusy(true);
    setError(null);
    const res = await recordSelfCourier(orderId, {
      provider,
      reference: reference || null,
      riderPhone: riderPhone || null,
    }).catch(() => null);
    setBusy(false);
    if (!res || !res.ok) {
      setError(res && !res.ok ? res.message : "We couldn't save that. Try again.");
      return;
    }
    setPicked(null);
    setReference("");
    setRiderPhone("");
    onChange?.(res.record);
  }

  async function cancel() {
    setBusy(true);
    setError(null);
    const res = await clearSelfCourier(orderId, { stage: "cancelled" }).catch(() => null);
    setBusy(false);
    if (!res || !res.ok) {
      setError(res && !res.ok ? res.message : "We couldn't save that. Try again.");
      return;
    }
    onChange?.(res.record);
  }

  /* ---------------------------------------------------------------- booked */

  if (record?.stage === "booked") {
    const label = record.providerLabel || "a courier";
    return (
      <div className={card}>
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 w-11 h-11 rounded-full bg-orange-600 text-white flex items-center justify-center">
            <PackageCheck className="h-5 w-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-bold text-gray-900">Your courier is booked</h2>
            <p className="text-sm text-gray-600 mt-0.5">
              You arranged {label}. The restaurant has been told to hand the order to
              whoever quotes {orderHandoverRef({ display_id: order?.display_id, id: orderId })}.
            </p>
          </div>
        </div>

        {(record.reference || record.riderPhone) && (
          <div className="mt-3 bg-white rounded-2xl shadow-sm p-3 text-sm">
            {record.reference && (
              <p className="text-gray-900">
                <span className="text-gray-500">Booking ref · </span>
                {record.reference}
              </p>
            )}
            {record.riderPhone && (
              <p className="text-gray-900 mt-1">
                <span className="text-gray-500">Rider · </span>
                {record.riderPhone}
              </p>
            )}
          </div>
        )}

        <p className="mt-3 text-xs text-gray-500">
          Menuthere doesn&apos;t book, track or charge for this courier — {label} does.
        </p>

        {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}

        <button
          type="button"
          onClick={cancel}
          disabled={busy}
          className="mt-3 inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-white text-rose-600 ring-1 ring-rose-200 hover:bg-rose-50 rounded-full text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
          {busy ? "Saving…" : "I cancelled it"}
        </button>
      </div>
    );
  }

  /* -------------------------------------------------------------- no-show */

  if (record?.stage === "no_show") {
    return (
      <div className="rounded-2xl shadow-sm overflow-hidden bg-gradient-to-br from-rose-50 to-orange-50 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 w-11 h-11 rounded-full bg-rose-600 text-white flex items-center justify-center">
            <TriangleAlert className="h-5 w-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-bold text-gray-900">Your courier didn&apos;t arrive</h2>
            <p className="text-sm text-gray-600 mt-0.5">
              The restaurant says nobody came to collect the order. Book another courier
              below, or call them.
            </p>
          </div>
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------------ invitation */

  // Nothing to offer and nothing to report.
  if (!gate.ok) return null;
  if (!brands.length) return null;
  // A name alone is not something a courier app can route to.
  if (!pickup.usableAddress) return null;

  return (
    <div className={card}>
      {/* The instructions themselves are rendered separately by the order page,
          which shows them for the whole life of the order rather than only once
          it is collectable. This panel is just the "I booked one" report. */}
      <div>
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
          Booked a courier?
        </p>

        {!picked ? (
          <div className="flex flex-wrap gap-2">
            {brands.map((b) => (
              <button
                key={b.slug}
                type="button"
                onClick={() => setPicked(b.slug)}
                className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-orange-600 text-white hover:bg-orange-700 rounded-full text-sm font-semibold shadow-sm transition-colors"
              >
                I booked {b.label}
              </button>
            ))}
          </div>
        ) : (
          <div className="bg-white rounded-2xl shadow-sm p-3">
            <p className="text-sm font-semibold text-gray-900">
              You booked {brandBySlug(picked)?.label}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">
              Optional, but it helps the counter recognise your rider.
            </p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Booking ref (optional)"
                maxLength={40}
                className="w-full px-3 py-2 rounded-xl text-sm ring-1 ring-gray-200 focus:ring-2 focus:ring-orange-400 outline-none"
              />
              <input
                value={riderPhone}
                onChange={(e) => setRiderPhone(e.target.value)}
                placeholder="Rider phone (optional)"
                inputMode="tel"
                maxLength={20}
                className="w-full px-3 py-2 rounded-xl text-sm ring-1 ring-gray-200 focus:ring-2 focus:ring-orange-400 outline-none"
              />
            </div>
            {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => submit(picked)}
                disabled={busy}
                className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-orange-600 text-white hover:bg-orange-700 rounded-full text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {busy ? "Saving…" : "Confirm"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPicked(null);
                  setError(null);
                }}
                disabled={busy}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-gray-50 rounded-full text-sm font-semibold shadow-sm transition-colors disabled:opacity-50"
              >
                Back
              </button>
            </div>
          </div>
        )}

        {record?.stage === "cancelled" && !picked && (
          <p className="mt-2 text-xs text-gray-500">
            You cancelled your last courier. Book another one when you&apos;re ready.
          </p>
        )}
        {!picked && error && <p className="mt-2 text-sm text-rose-600">{error}</p>}
      </div>
    </div>
  );
}
