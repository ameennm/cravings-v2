"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, Search } from "lucide-react";

import { setProviderGroups } from "@/app/actions/deliveryConnect";

import { mergePrebookingConfig, parseOrderTypesEnabled } from "@/lib/prebooking";
import type { FeatureFlags } from "@/lib/getFeatures";
import { cn } from "@/lib/utils";
import { settingsTabVisible } from "@/lib/adminNav";
import {
  SELF_COURIER_BRANDS,
  SELF_COURIER_SETTING,
  readSelfCourierRules,
  type SelfCourierRules,
} from "@/lib/selfCourier";

import { formatDisplayName } from "@/store/categoryStore_hasura";
import { useMenuStore } from "@/store/menuStore_hasura";

import {
  Chip,
  EmptyBox,
  FieldRow,
  Note,
  NumberField,
  Segmented,
  SegmentedField,
  SettingsCard,
  ToggleRow,
  currencyOf,
  num,
  useSectionDraft,
} from "./controls";
import { ProviderAccounts, ProviderAccountsEntry } from "./ProviderAccounts";
import { useBackOrReturn } from "../useV3Navigate";

/* ------------------------------------------------------------------ draft */

interface OrderingDraft {
  delivery: boolean;
  takeaway: boolean;
  dine_in: boolean;

  parcel_charge: number;
  parcel_charge_type: "fixed" | "variable" | "itemwise";
  /** Per-item packaging amounts, keyed by menu id. Only "itemwise" reads them. */
  parcel_charge_items: Record<string, number>;
  /** delivery_rules.round_off — a charge-line setting, so it lives with them. */
  round_off: boolean;

  prebooking_enabled: boolean;
  slot_booking_enabled: boolean;
  min_lead_time_minutes: number;
  rolling_interval_minutes: number;
  max_advance_days: number;

  need_user_name: boolean;
  need_address_details: boolean;
  /** delivery_rules.auto_accept_orders — applied server-side on the Hasura
   *  order event, so it covers POS and API orders too. */
  auto_accept_orders: boolean;

  delivery_radius: number;
  minimum_order_amount: number;
  first_km: number;
  first_km_rate: number;
  delivery_rate: number;
  free_delivery_enabled: boolean;
  free_delivery_min_order: number;
  /** Max road distance (km) the perk covers. Ignored when free_delivery_any_distance. */
  free_delivery_max_km: number;
  /** true → qualifying order value earns the perk at any distance (within the radius). */
  free_delivery_any_distance: boolean;
  /** "free" waives the fee; "reduced" takes free_delivery_discount off it. */
  free_delivery_mode: "free" | "reduced";
  /** Amount off the fee in "reduced" mode. */
  free_delivery_discount: number;
  hide_delivery_charge: boolean;
  /** delivery_rules.two_way_charge — bills the round trip. */
  two_way_charge: boolean;
  pool_pickup_otp: boolean;
  pool_drop_otp: boolean;
  self_courier: SelfCourierRules;

  delivery_vehicle_mode: string;
  delivery_wait_seconds: number;
  porter_auto_dispatch: boolean;
  porter_dispatch_trigger: string;
  porter_dispatch_delay_min: number;
  porter_pricing_mode: string;
  delivery_provider_priority: string[];
  /** delivery_rules.delivery_provider_groups — one group number per provider. */
  provider_groups: Record<"porter" | "rapido", string>;
}

/**
 * The stored per-item charges, cleaned up and key-sorted.
 *
 * Sorted because the section's dirty flag is a JSON.stringify of the draft, and
 * JSON.stringify is key-order sensitive: without a canonical order, adding an
 * override and then removing it again would leave Save lit over an identical
 * object. Non-numeric and negative values are dropped rather than shown — they
 * can only have come from a hand-edited row, and `computeParcelCharge` would
 * turn them into NaN on someone's bill.
 */
function readItemCharges(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const key of Object.keys(raw as Record<string, unknown>).sort()) {
    const n = Number((raw as Record<string, unknown>)[key]);
    if (Number.isFinite(n) && n >= 0) out[key] = n;
  }
  return out;
}

function read(partner: any): OrderingDraft {
  const types = parseOrderTypesEnabled(partner?.order_types_enabled);
  const r = (partner?.delivery_rules || {}) as any;
  const pre = mergePrebookingConfig(partner?.prebooking_settings);
  return {
    delivery: types.delivery,
    takeaway: types.takeaway,
    dine_in: types.dine_in,

    parcel_charge: num(r.parcel_charge, 0),
    parcel_charge_type: (r.parcel_charge_type as any) || "fixed",
    parcel_charge_items: readItemCharges(r.parcel_charge_items),
    round_off: !!r.round_off,

    prebooking_enabled: !!pre.prebooking_enabled,
    slot_booking_enabled: !!pre.slot_booking_enabled,
    min_lead_time_minutes: num(pre.min_lead_time_minutes, 0),
    rolling_interval_minutes: num(pre.rolling_interval_minutes, 15),
    max_advance_days: num(pre.max_advance_days, 7),

    need_user_name: !!r.need_user_name,
    need_address_details: !!r.need_address_details,
    auto_accept_orders: !!r.auto_accept_orders,

    delivery_radius: num(r.delivery_radius, 15),
    minimum_order_amount: num(r.minimum_order_amount, 0),
    first_km: num(r.first_km_range?.km, 0),
    first_km_rate: num(r.first_km_range?.rate, 0),
    delivery_rate: num(partner?.delivery_rate, 0),
    free_delivery_enabled: !!r.free_delivery_enabled,
    free_delivery_min_order: num(r.free_delivery_min_order, 0),
    free_delivery_max_km: num(r.free_delivery_max_km, 0),
    free_delivery_any_distance: !!r.free_delivery_any_distance,
    free_delivery_mode: r.free_delivery_mode === "reduced" ? "reduced" : "free",
    free_delivery_discount: num(r.free_delivery_discount, 0),
    hide_delivery_charge: !!r.hide_delivery_charge,
    two_way_charge: !!r.two_way_charge,
    pool_pickup_otp: !!r.pool_pickup_otp,
    pool_drop_otp: !!r.pool_drop_otp,
    self_courier: readSelfCourierRules({ delivery_rules: r }),

    delivery_vehicle_mode: r.delivery_vehicle_mode || "bike",
    delivery_wait_seconds: num(r.delivery_wait_seconds, 600),
    porter_auto_dispatch: r.porter_auto_dispatch ?? true,
    porter_dispatch_trigger: r.porter_dispatch_trigger || "accepted",
    porter_dispatch_delay_min: num(r.porter_dispatch_delay_min, 0),
    porter_pricing_mode: r.porter_pricing_mode || "custom",
    delivery_provider_priority: Array.isArray(r.delivery_provider_priority)
      ? [...r.delivery_provider_priority]
      : ["porter", "rapido"],
    // Coerce to strings: the jsonb column has no schema, and a stray number
    // would render as one but compare unequal to the bridge's string group.
    provider_groups: {
      porter: String(r.delivery_provider_groups?.porter ?? ""),
      rapido: String(r.delivery_provider_groups?.rapido ?? ""),
    },
  };
}

function build(d: OrderingDraft, partner: any): Record<string, unknown> {
  // delivery_rules is the shared billing/ops blob — read-modify-write, never
  // replace, or Payment's round_off and Bill Printing's layout go with it.
  const existing = (partner?.delivery_rules || {}) as any;
  const pre = mergePrebookingConfig(partner?.prebooking_settings);

  return {
    order_types_enabled: JSON.stringify({
      delivery: d.delivery,
      takeaway: d.takeaway,
      dine_in: d.dine_in,
    }),
    delivery_rate: d.delivery_rate,
    delivery_rules: {
      ...existing,
      parcel_charge: d.parcel_charge,
      parcel_charge_type: d.parcel_charge_type,
      parcel_charge_items: d.parcel_charge_items,
      round_off: d.round_off,
      need_user_name: d.need_user_name,
      need_address_details: d.need_address_details,
      auto_accept_orders: d.auto_accept_orders,
      delivery_radius: d.delivery_radius,
      minimum_order_amount: d.minimum_order_amount,
      first_km_range: { km: d.first_km, rate: d.first_km_rate },
      free_delivery_enabled: d.free_delivery_enabled,
      free_delivery_min_order: d.free_delivery_min_order,
      free_delivery_max_km: d.free_delivery_max_km,
      free_delivery_any_distance: d.free_delivery_any_distance,
      free_delivery_mode: d.free_delivery_mode,
      free_delivery_discount: d.free_delivery_discount,
      hide_delivery_charge: d.hide_delivery_charge,
      two_way_charge: d.two_way_charge,
      pool_pickup_otp: d.pool_pickup_otp,
      pool_drop_otp: d.pool_drop_otp,
      self_courier: d.self_courier,
      delivery_vehicle_mode: d.delivery_vehicle_mode,
      delivery_wait_seconds: d.delivery_wait_seconds,
      porter_auto_dispatch: d.porter_auto_dispatch,
      porter_dispatch_trigger: d.porter_dispatch_trigger,
      porter_dispatch_delay_min: d.porter_dispatch_delay_min,
      porter_pricing_mode: d.porter_pricing_mode,
      delivery_provider_priority: d.delivery_provider_priority,
      delivery_provider_groups: {
        ...(existing.delivery_provider_groups || {}),
        porter: d.provider_groups.porter,
        rapido: d.provider_groups.rapido,
      },
    },
    prebooking_settings: JSON.stringify({
      ...pre,
      prebooking_enabled: d.prebooking_enabled,
      slot_booking_enabled: d.slot_booking_enabled,
      min_lead_time_minutes: d.min_lead_time_minutes,
      rolling_interval_minutes: d.rolling_interval_minutes,
      max_advance_days: d.max_advance_days,
    }),
  };
}

/* ------------------------------------------------------------------- tabs */

export type OrderingTab =
  | "types"
  | "takeaway"
  | "scheduled"
  | "checkout"
  | "delivery"
  | "bridge";

export function orderingTabs(
  features: FeatureFlags | null,
): { value: OrderingTab; label: string }[] {
  // Order chosen for how a partner sets up a store: what they sell, how it
  // reaches the customer, what it costs, then the rules each order follows.
  // Internal tab VALUES are unchanged (deep links and order-lock's alias point
  // at "takeaway"/"checkout") — only the labels and the order shown differ.
  return [
    { value: "types" as const, label: "Order types" },
    ...(settingsTabVisible("ordering", "delivery", features)
      ? [{ value: "delivery" as const, label: "Delivery" }]
      : []),
    { value: "takeaway" as const, label: "Parcel Charges" },
    { value: "checkout" as const, label: "Order Rules" },
    ...(settingsTabVisible("ordering", "scheduled", features)
      ? [{ value: "scheduled" as const, label: "Prebooking" }]
      : []),
    ...(settingsTabVisible("ordering", "bridge", features)
      ? [{ value: "bridge" as const, label: "Porter & Rapido" }]
      : []),
  ];
}

/* ----------------------------------------------------------------- screen */

const PROVIDER_LABEL: Record<string, string> = {
  porter: "Porter",
  rapido: "Rapido",
  uber: "Uber",
};

export function OrderingSection({ tab }: { tab: OrderingTab }) {
  // Saving the partner row stores the group NUMBER; the bridge still has to be
  // told to re-tag the accounts into it. Bumping the token afterwards re-reads
  // the connections so "N accounts live in group X" reflects the new tag.
  const [bridgeToken, setBridgeToken] = React.useState(0);
  const [accountsOpen, setAccountsOpen] = React.useState(false);
  // ?bridge=accounts opens this page directly — Porter & Rapido's Connect
  // buttons link straight here rather than dropping the partner on the tab and
  // making them find the row. Read at MOUNT from window.location, the same way
  // Settings reads sg/ss and Menu reads menuPanel.
  const [enteredAtAccounts, setEnteredAtAccounts] = React.useState(false);
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    if (new URLSearchParams(window.location.search).get("bridge") === "accounts") {
      setAccountsOpen(true);
      setEnteredAtAccounts(true);
    }
  }, []);

  // Declared up here with the other hooks, NOT down beside the bridge tab it
  // serves. Every tab below returns its own JSX, so a hook placed after those
  // guards only runs on the bridge tab — the hook count then changes the moment
  // you switch to it and React throws #310 ("rendered more hooks than during
  // the previous render"). Reloading hid it, because mounting straight onto
  // bridge makes the count consistent from the first render.
  //
  // Arriving straight on Accounts means the bridge tab was never on screen, so
  // Back belongs to whoever sent us. Opening it from the tab's own row leaves
  // enteredAtAccounts false and Back walks up to the tab as before.
  const accountsBack = useBackOrReturn(
    () => setAccountsOpen(false),
    "Back to Porter & Rapido",
    enteredAtAccounts,
  );
  const applyGroups = React.useCallback(async (partnerId: string) => {
    const res = await setProviderGroups({ partnerId });
    if (!res.ok) console.warn("[v3 bridge] setProviderGroups:", res.message);
    setBridgeToken((n) => n + 1);
  }, []);

  const { partner, draft, patch } = useSectionDraft(
    read,
    build,
    "Ordering settings saved",
    applyGroups,
  );
  const currency = currencyOf(partner);

  // Leaving the bridge tab has to drop the accounts page, or coming back later
  // reopens it instead of the settings the partner expected.
  React.useEffect(() => {
    if (tab !== "bridge" && accountsOpen) setAccountsOpen(false);
  }, [tab, accountsOpen]);

  // Porter resolves which region to send the login OTP from these coords, so a
  // half-formed pair is worse than none: it silently sends the OTP to the wrong
  // region. Same guard admin-v2 applies — both members present and numeric.
  const pickupCoords = React.useMemo(() => {
    const c = (partner?.geo_location as { coordinates?: unknown })?.coordinates;
    if (!Array.isArray(c) || c.length !== 2) return undefined;
    const [lng, lat] = c;
    if (typeof lat !== "number" || typeof lng !== "number") return undefined;
    return { lat, lng };
  }, [partner?.geo_location]);

  if (tab === "types") {
    const on = [draft.delivery, draft.takeaway, draft.dine_in].filter(Boolean).length;
    return (
      <SettingsCard>
        <ToggleRow
          title="Delivery"
          desc="Customers order to their address."
          checked={draft.delivery}
          onChange={(v) => patch({ delivery: v })}
          divider
        />
        <ToggleRow
          title="Takeaway"
          desc="Customers collect from the counter."
          checked={draft.takeaway}
          onChange={(v) => patch({ takeaway: v })}
          divider
        />
        <ToggleRow
          title="Dine-in"
          desc="Customers order at a table from the QR menu."
          checked={draft.dine_in}
          onChange={(v) => patch({ dine_in: v })}
        />
        <Note>
          Turning a type off hides it at onboarding and checkout.{" "}
          {on === 0
            ? "With every type off, customers cannot place an order at all."
            : null}
        </Note>
      </SettingsCard>
    );
  }

  if (tab === "takeaway") {
    return (
      <SettingsCard>
        <div className="text-[12px] leading-[1.5] text-zinc-400 dark:text-zinc-500">
          Packing charges apply to takeaway and delivery orders.
        </div>
        <FieldRow>
          <NumberField
            label="Packaging charge"
            hint={currency}
            value={draft.parcel_charge}
            onChange={(v) => patch({ parcel_charge: v })}
          />
        </FieldRow>
        <SegmentedField
          label="Charged"
          hint={
            draft.parcel_charge_type === "fixed"
              ? `One ${currency}${draft.parcel_charge} charge per order, whatever is in it.`
              : draft.parcel_charge_type === "variable"
                ? `${currency}${draft.parcel_charge} for every item in the order.`
                : `${currency}${draft.parcel_charge} an item, except where you set a different amount below.`
          }
          value={draft.parcel_charge_type}
          onChange={(v) => patch({ parcel_charge_type: v })}
          options={[
            { value: "fixed", label: "Once per order" },
            { value: "variable", label: "Per item" },
            { value: "itemwise", label: "Per item, with overrides" },
          ]}
        />
        {/* Only "itemwise" reads these amounts (computeParcelCharge), so the
            list belongs to the mode rather than sitting under the default. */}
        {draft.parcel_charge_type === "itemwise" && (
          <ItemChargeOverrides
            charges={draft.parcel_charge_items}
            defaultCharge={draft.parcel_charge}
            currency={currency}
            onChange={(parcel_charge_items) => patch({ parcel_charge_items })}
          />
        )}
        {/* Moved off Payments → Tax: it is a charge line on the bill, so it
            belongs with the other charges rather than with the tax rate. */}
        <ToggleRow
          title={`Round the total to the nearest ${currency === "₹" ? "rupee" : "unit"}`}
          desc={'Adds a "Round off" line at checkout.'}
          checked={draft.round_off}
          onChange={(v) => patch({ round_off: v })}
        />
        <Note>Packing charges apply in both online ordering and the POS.</Note>
      </SettingsCard>
    );
  }

  if (tab === "scheduled") {
    return (
      <SettingsCard>
        <div className="text-[12px] leading-[1.5] text-zinc-400 dark:text-zinc-500">
          Covers prebooked orders and table slot booking.
        </div>
        <ToggleRow
          title="Let customers order for later"
          desc="Delivery and takeaway orders can be scheduled for a future time."
          checked={draft.prebooking_enabled}
          onChange={(v) => patch({ prebooking_enabled: v })}
          divider
        />
        <ToggleRow
          title="Let customers book a table"
          desc="Dine-in guests reserve a time slot from the QR menu."
          checked={draft.slot_booking_enabled}
          onChange={(v) => patch({ slot_booking_enabled: v })}
        />
        <FieldRow>
          <NumberField
            label="Notice needed"
            hint="minutes"
            value={draft.min_lead_time_minutes}
            onChange={(v) => patch({ min_lead_time_minutes: v })}
            basis="150px"
          />
          <NumberField
            label="Slot length"
            hint="minutes"
            value={draft.rolling_interval_minutes}
            onChange={(v) => patch({ rolling_interval_minutes: v })}
            basis="150px"
          />
          <NumberField
            label="How far ahead"
            hint="days"
            value={draft.max_advance_days}
            onChange={(v) => patch({ max_advance_days: v })}
            basis="150px"
          />
        </FieldRow>
        <Note>
          Which weekdays and time windows customers can pick, and which items force
          a prebooking, are still set in the classic dashboard.
        </Note>
      </SettingsCard>
    );
  }

  if (tab === "checkout") {
    return (
      <SettingsCard>
        <ToggleRow
          title="Ask for the customer’s name"
          desc="Required at login and when placing an order."
          checked={draft.need_user_name}
          onChange={(v) => patch({ need_user_name: v })}
          divider
        />
        <ToggleRow
          title="Require full address details"
          desc="Flat, floor and landmark must be filled before a delivery order can be placed."
          checked={draft.need_address_details}
          onChange={(v) => patch({ need_address_details: v })}
        />
        <ToggleRow
          title="Auto-accept orders"
          desc="New orders go straight to Accepted instead of waiting to be accepted, and the bill prints on this dashboard as each one arrives. Online payments are still only accepted once payment confirms."
          checked={draft.auto_accept_orders}
          onChange={(v) => patch({ auto_accept_orders: v })}
        />
      </SettingsCard>
    );
  }

  if (tab === "delivery") {
    return (
      <SettingsCard>
        <div className="text-[12px] leading-[1.5] text-zinc-400 dark:text-zinc-500">
          Applies to delivery orders only.
        </div>

        {/* Customer-booked couriers. The same card as admin-v2's Delivery
            settings — 1,086 partners are on v2 and every new one lands on v3,
            so both dashboards carry it. Strings come from SELF_COURIER_SETTING
            so the two screens cannot say different things. */}
        <ToggleRow
          divider
          title={SELF_COURIER_SETTING.title}
          desc={SELF_COURIER_SETTING.description}
          checked={draft.self_courier.enabled}
          onChange={(v) =>
            patch({
              self_courier: {
                ...draft.self_courier,
                enabled: v,
                // The "Offer it on" picker below is commented out, so the toggle
                // is now the only way types can be set from v3 — write the value
                // the picker's second option used to write. Without this a
                // partner switching it on would silently land on the stored
                // default of "takeaway" with no control left to change it.
                types: "both",
              },
            })
          }
        />
        {draft.self_courier.enabled && (
          <>
            {/* Hidden for now: self-courier always covers takeaway AND delivery.
                Left in place rather than deleted because the "takeaway only"
                mode is still honoured everywhere else — readSelfCourierRules,
                the eligibility gate (selfCourier.ts:615) and admin-v2's copy of
                this card all still read `types`. */}
            {/* <SegmentedField
              label={SELF_COURIER_SETTING.typesLabel}
              value={draft.self_courier.types}
              options={SELF_COURIER_SETTING.typeOptions.map((o) => ({
                value: o.value,
                label: o.label,
              }))}
              onChange={(v) =>
                patch({
                  self_courier: {
                    ...draft.self_courier,
                    types: v as "takeaway" | "both",
                  },
                })
              }
            /> */}
            <div>
              <div className="text-[12.5px] font-medium text-zinc-950 dark:text-zinc-50">
                {SELF_COURIER_SETTING.providersLabel}
              </div>
              <div className="mt-1 text-[12px] leading-[1.5] text-zinc-400 dark:text-zinc-500">
                {SELF_COURIER_SETTING.providersHint}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {SELF_COURIER_BRANDS.filter((b) => b.slug !== "other").map((b) => {
                  const on = draft.self_courier.providers.includes(b.slug);
                  return (
                    <button
                      key={b.slug}
                      type="button"
                      onClick={() => {
                        const next = on
                          ? draft.self_courier.providers.filter((x) => x !== b.slug)
                          : [...draft.self_courier.providers, b.slug];
                        patch({
                          self_courier: {
                            ...draft.self_courier,
                            // "other" always stays: a customer who used a local
                            // courier still needs a way to tell the restaurant.
                            providers: Array.from(
                              new Set([...next, "other"]),
                            ) as SelfCourierRules["providers"],
                          },
                        });
                      }}
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-[12.5px] font-medium leading-none transition-colors",
                        on
                          ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-50 dark:bg-zinc-50 dark:text-zinc-900"
                          : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700",
                      )}
                    >
                      {b.label} &middot; {b.subtitle}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* Everything below is how WE deliver: the radius we serve, what we
            charge for it, and the codes our riders quote. Switching couriers
            over to the customer makes every one of them moot — self-courier
            bills no delivery and books no rider — so the screen collapses to
            the one decision that still applies. */}
        {!draft.self_courier.enabled && (
          <>
          <FieldRow>
            <NumberField
              label="Radius"
              hint="km from your address"
              value={draft.delivery_radius}
              onChange={(v) => patch({ delivery_radius: v })}
            />
            <NumberField
              label="Minimum order"
              hint={currency}
              value={draft.minimum_order_amount}
              onChange={(v) => patch({ minimum_order_amount: v })}
            />
          </FieldRow>
          <FieldRow>
            <NumberField
              label="Base charge"
              hint={currency}
              value={draft.first_km_rate}
              onChange={(v) => patch({ first_km_rate: v })}
              basis="150px"
            />
            <NumberField
              label="Covers the first"
              hint="km"
              value={draft.first_km}
              onChange={(v) => patch({ first_km: v })}
              basis="150px"
            />
            <NumberField
              label="Per km after that"
              hint={currency}
              value={draft.delivery_rate}
              onChange={(v) => patch({ delivery_rate: v })}
              basis="150px"
            />
          </FieldRow>
          <ToggleRow
            title="Charge for the return trip"
            desc={
              draft.two_way_charge
                ? "On. The delivery charge is doubled — the rider is paid for riding out and back."
                : "Doubles the delivery charge, so a rider who has to ride back is paid for both legs."
            }
            checked={draft.two_way_charge}
            onChange={(v) => patch({ two_way_charge: v })}
            divider
          />
          {draft.two_way_charge ? (
            <Note>
              Doubles the charge, not the distance — a {currency}
              {draft.first_km_rate || draft.delivery_rate} fee is billed as {currency}
              {(draft.first_km_rate || draft.delivery_rate) * 2}. Porter and Rapido
              quotes are their real fare for the real trip, so they are never doubled.
            </Note>
          ) : null}
          <ToggleRow
            title="Free / reduced delivery"
            desc={
              draft.free_delivery_enabled
                ? "Reward bigger orders — waive or cut the delivery fee by order value and distance."
                : "Reward bigger orders — waive or cut the delivery fee once the basket passes an amount you set."
            }
            checked={draft.free_delivery_enabled}
            onChange={(v) =>
              patch(
                v
                  ? {
                      free_delivery_enabled: true,
                      // Seed a distance so turning it on is never a silent no-op
                      // (0 + "within a distance" = perk off at checkout).
                      free_delivery_max_km:
                        draft.free_delivery_max_km > 0
                          ? draft.free_delivery_max_km
                          : Math.max(1, Math.floor(draft.delivery_radius || 5)),
                      free_delivery_mode: draft.free_delivery_mode || "free",
                    }
                  : { free_delivery_enabled: false },
              )
            }
            divider
          />
          {draft.free_delivery_enabled
            ? (() => {
                const anyDistance = draft.free_delivery_any_distance;
                const mode = draft.free_delivery_mode === "reduced" ? "reduced" : "free";
                const maxKm = Number(draft.free_delivery_max_km) || 0;
                const minOrder = Number(draft.free_delivery_min_order) || 0;
                const discount = Number(draft.free_delivery_discount) || 0;
                const radius = Number(draft.delivery_radius) || 0;
                const where = anyDistance ? "at any distance" : `within ${maxKm} km`;
                const perk = mode === "free" ? "free delivery" : `${currency}${discount} off delivery`;
                const notReady = !anyDistance && maxKm <= 0;
                const noDiscount = mode === "reduced" && discount <= 0;
                return (
                  <div className="space-y-4 pb-3">
                    <FieldRow>
                      <NumberField
                        label="Order value to unlock"
                        hint={`${currency} · leave 0 for any order`}
                        value={draft.free_delivery_min_order}
                        onChange={(v) => patch({ free_delivery_min_order: v })}
                      />
                    </FieldRow>

                    <div className="space-y-2">
                      <Segmented
                        value={anyDistance ? "any" : "within"}
                        onChange={(v) => patch({ free_delivery_any_distance: v === "any" })}
                        options={[
                          { value: "within", label: "Within a distance" },
                          { value: "any", label: "Any distance" },
                        ]}
                      />
                      {anyDistance ? (
                        <p className="text-[12px] leading-[1.5] text-zinc-400 dark:text-zinc-500">
                          Applies at any distance within your delivery radius — best for rewarding big orders.
                        </p>
                      ) : (
                        <FieldRow>
                          <NumberField
                            label="Only up to"
                            hint="km"
                            value={draft.free_delivery_max_km}
                            onChange={(v) => patch({ free_delivery_max_km: v })}
                            basis="150px"
                          />
                        </FieldRow>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Segmented
                        value={mode}
                        onChange={(v) =>
                          patch(
                            v === "reduced"
                              ? {
                                  free_delivery_mode: "reduced",
                                  free_delivery_discount:
                                    draft.free_delivery_discount > 0 ? draft.free_delivery_discount : 20,
                                }
                              : { free_delivery_mode: "free" },
                          )
                        }
                        options={[
                          { value: "free", label: "Make it FREE" },
                          { value: "reduced", label: "Reduce by amount" },
                        ]}
                      />
                      {mode === "reduced" ? (
                        <FieldRow>
                          <NumberField
                            label="Reduce delivery fee by"
                            hint={currency}
                            value={draft.free_delivery_discount}
                            onChange={(v) => patch({ free_delivery_discount: v })}
                            basis="150px"
                          />
                        </FieldRow>
                      ) : null}
                    </div>

                    {notReady ? (
                      <p className="text-[12px] font-medium text-amber-600 dark:text-amber-500">
                        Set a distance, or choose &ldquo;Any distance&rdquo; — otherwise the perk stays off.
                      </p>
                    ) : noDiscount ? (
                      <p className="text-[12px] font-medium text-amber-600 dark:text-amber-500">
                        Enter an amount to reduce the delivery fee by.
                      </p>
                    ) : (
                      <div className="rounded-xl border-2 border-orange-300 bg-orange-50 px-4 py-3 dark:border-orange-500/40 dark:bg-orange-500/10">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-orange-500">
                          This is what you&apos;ve set up
                        </p>
                        <p className="mt-1 text-lg font-bold leading-snug text-orange-900 dark:text-orange-200">
                          {minOrder > 0
                            ? `Orders of ${currency}${minOrder}+ get ${perk} ${where}.`
                            : `All orders get ${perk} ${where}.`}
                        </p>
                      </div>
                    )}
                    {!anyDistance && radius > 0 && maxKm >= radius ? (
                      <p className="text-[12px] font-medium text-amber-600 dark:text-amber-500">
                        This covers your whole delivery area ({radius} km).
                      </p>
                    ) : null}
                    <p className="text-[12px] leading-[1.5] text-zinc-400 dark:text-zinc-500">
                      On live-quote delivery (Porter/Rapido), your store covers the courier fare for free/reduced orders.
                    </p>
                  </div>
                );
              })()
            : null}
          <ToggleRow
            title="Hide the delivery charge"
            desc={'Shows an "extra delivery charges apply" note instead of a line on the bill.'}
            checked={draft.hide_delivery_charge}
            onChange={(v) => patch({ hide_delivery_charge: v })}
            divider
          />
          <ToggleRow
            title="Ask the rider for a pickup code"
            desc="The rider enters a code from your order screen to confirm pickup."
            checked={draft.pool_pickup_otp}
            onChange={(v) => patch({ pool_pickup_otp: v })}
            divider
          />
          <ToggleRow
            title="Ask the customer for a delivery code"
            desc="The customer gets a code on WhatsApp; the rider enters it on delivery."
            checked={draft.pool_drop_otp}
            onChange={(v) => patch({ pool_drop_otp: v })}
          />
          <Note>
            Distance bands, per-area pricing and rider contact numbers are still set
            in the classic dashboard.
          </Note>
          </>
        )}
      </SettingsCard>
    );
  }


  /* ------------------------------------------------------------- the bridge */

  /**
   * Porter/Rapido is inert while customers book their own couriers —
   * loadPartnerDispatchCfg refuses every quote and every dispatch for such a
   * store. Say so rather than presenting account settings that cannot take
   * effect. The tab itself stays in the nav: its visibility is decided by a
   * framework callback that only receives feature flags, and threading partner
   * data through it would touch every settings section for a cosmetic win.
   */
  if (tab === "bridge" && draft.self_courier.enabled) {
    return (
      <SettingsCard>
        <Note>
          Customers book their own couriers at this store, so Porter and Rapido are
          not used — no rider is booked and no delivery is charged. Turn off
          &ldquo;{SELF_COURIER_SETTING.title}&rdquo; in the Delivery tab to use them
          again.
        </Note>
      </SettingsCard>
    );
  }

  if (tab === "bridge" && accountsOpen) {
    return (
      <ProviderAccounts
        partnerId={partner?.id}
        storeName={partner?.store_name}
        city={partner?.district}
        coords={pickupCoords}
        groups={draft.provider_groups}
        onGroupChange={(p, v) =>
          patch({ provider_groups: { ...draft.provider_groups, [p]: v } })
        }
        reloadToken={bridgeToken}
        onBack={accountsBack.goBack}
      />
    );
  }

  const move = (index: number, dir: -1 | 1) => {
    const next = [...draft.delivery_provider_priority];
    const to = index + dir;
    if (to < 0 || to >= next.length) return;
    [next[index], next[to]] = [next[to], next[index]];
    patch({ delivery_provider_priority: next });
  };

  return (
    <>
      <ProviderAccountsEntry
        onOpen={() => {
          setEnteredAtAccounts(false);
          setAccountsOpen(true);
        }}
      />

      <SettingsCard title="Porter & Rapido" meta={<Chip>Porter · Rapido</Chip>}>
        <SegmentedField
          label="Vehicle"
          hint="A bike is usually cheapest for food. Parcel books a courier class; Rapido has no scooty and falls back to a bike."
          value={draft.delivery_vehicle_mode}
          onChange={(v) => patch({ delivery_vehicle_mode: v })}
          options={[
            { value: "bike", label: "Bike" },
            { value: "parcel", label: "Parcel" },
            { value: "scooty", label: "Scooty" },
          ]}
        />
        <FieldRow>
          <NumberField
            label="Search each provider for"
            hint="seconds before escalating"
            value={draft.delivery_wait_seconds}
            onChange={(v) => patch({ delivery_wait_seconds: v })}
          />
        </FieldRow>
        <ToggleRow
          title="Book a rider automatically"
          desc={'Off means you press "Book rider" on each order.'}
          checked={draft.porter_auto_dispatch}
          onChange={(v) => patch({ porter_auto_dispatch: v })}
        />
        {draft.porter_auto_dispatch ? (
          <>
            <SegmentedField
              label="Book when the order is"
              value={draft.porter_dispatch_trigger}
              onChange={(v) => patch({ porter_dispatch_trigger: v })}
              options={[
                { value: "accepted", label: "Accepted" },
                { value: "food_ready", label: "Food ready" },
              ]}
            />
            <FieldRow>
              <NumberField
                label="After"
                hint="minutes"
                value={draft.porter_dispatch_delay_min}
                onChange={(v) => patch({ porter_dispatch_delay_min: v })}
              />
            </FieldRow>
          </>
        ) : null}
        <SegmentedField
          label="What the customer pays for delivery"
          hint={
            draft.porter_pricing_mode === "porter"
              ? "The customer is charged whatever the provider quotes for that trip."
              : "The customer is charged by your own radius pricing above."
          }
          value={draft.porter_pricing_mode}
          onChange={(v) => patch({ porter_pricing_mode: v })}
          options={[
            { value: "custom", label: "My pricing" },
            { value: "porter", label: "The live rider quote" },
          ]}
        />
      </SettingsCard>

      <SettingsCard title="Provider order" meta={<Chip>Escalates in order</Chip>}>
        <div className="text-[12px] leading-[1.5] text-zinc-400 dark:text-zinc-500">
          Tried one at a time, escalating if no rider is found in time.
        </div>
        <div>
          {draft.delivery_provider_priority.map((p, i) => (
            <div
              key={p}
              className="flex items-center gap-2.5 border-b border-zinc-100 py-2.5 last:border-b-0 dark:border-zinc-800"
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-zinc-100 text-[11px] font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                {i + 1}
              </span>
              <span className="flex-1 text-[12.5px] font-medium leading-none text-zinc-700 dark:text-zinc-300">
                {PROVIDER_LABEL[p] || p}
              </span>
              <button
                type="button"
                onClick={() => move(i, -1)}
                aria-label="Move up"
                disabled={i === 0}
                className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-100 disabled:opacity-30 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => move(i, 1)}
                aria-label="Move down"
                disabled={i === draft.delivery_provider_priority.length - 1}
                className="flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-zinc-100 disabled:opacity-30 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
        <Note>Distance-band routing still lives in the classic dashboard.</Note>
      </SettingsCard>

    </>
  );
}

/* ------------------------------------------------ per-item packaging charges */

const CHARGE_INPUT_CLASS =
  "h-8 w-[74px] rounded-md border border-zinc-200 bg-white pl-[22px] pr-2 text-right text-[13px] leading-none tabular-nums text-zinc-950 outline-none transition-colors placeholder:text-zinc-400 focus:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-50 dark:placeholder:text-zinc-500 dark:focus:border-zinc-500";

/** One item's row. Memoised because a partner with a 500-item menu re-renders
 *  every row on each keystroke otherwise, and the field is a number input. */
const ChargeRow = React.memo(function ChargeRow({
  id,
  name,
  category,
  charge,
  defaultCharge,
  currency,
  onChange,
}: {
  id: string;
  name: string;
  category: string;
  /** undefined = this item follows the default. */
  charge: number | undefined;
  defaultCharge: number;
  currency: string;
  onChange: (id: string, raw: string) => void;
}) {
  const overridden = charge !== undefined;
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-md px-2 py-1.5",
        overridden && "bg-zinc-100 dark:bg-zinc-800/70",
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium leading-none text-zinc-950 dark:text-zinc-50">
          {name}
        </span>
        {category ? (
          <span className="mt-1 block truncate text-[11.5px] leading-none text-zinc-400 dark:text-zinc-500">
            {category}
          </span>
        ) : null}
      </span>
      <span className="relative shrink-0">
        <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[12px] leading-none text-zinc-400 dark:text-zinc-500">
          {currency}
        </span>
        <input
          type="number"
          inputMode="decimal"
          min={0}
          aria-label={`Packaging charge for ${name}`}
          placeholder={String(defaultCharge)}
          value={overridden ? String(charge) : ""}
          onChange={(e) => onChange(id, e.target.value)}
          className={CHARGE_INPUT_CLASS}
        />
      </span>
    </div>
  );
});

/**
 * The per-item packaging charges admin-v2 shows under "Item-wise".
 *
 * Its own component deliberately: the menu fetch and the search box are hooks,
 * and the section above returns a different tree per tab — a hook written there
 * would run only on the tab it was added for, so the hook count changes the
 * moment you switch tabs (React #310). As a child element it mounts and
 * unmounts with the mode instead.
 *
 * An amount is stored only where it DIFFERS from the default: emptying a box,
 * or typing the default back into it, drops the entry rather than saving a copy
 * of the default. That way the saved object holds only what the partner
 * actually singled out, and raising the default later still moves every other
 * item with it.
 */
function ItemChargeOverrides({
  charges,
  defaultCharge,
  currency,
  onChange,
}: {
  charges: Record<string, number>;
  defaultCharge: number;
  currency: string;
  onChange: (next: Record<string, number>) => void;
}) {
  const items = useMenuStore((s) => s.items);
  const fetchMenu = useMenuStore((s) => s.fetchMenu);
  const [query, setQuery] = React.useState("");
  const [onlyOverridden, setOnlyOverridden] = React.useState(false);
  const [loading, setLoading] = React.useState(false);

  // Fetched on mount rather than with the section: most visits to Charges never
  // switch to this mode, and the store caches per partner, so opening it a
  // second time costs nothing.
  const asked = React.useRef(false);
  React.useEffect(() => {
    if (asked.current || items.length > 0) return;
    asked.current = true;
    setLoading(true);
    void fetchMenu()
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [items.length, fetchMenu]);

  // This handler goes to every memoised row, so it has to keep ONE identity
  // across edits or the memo buys nothing. Both of the things it needs change
  // on each keystroke — the amounts, and the parent's inline onChange — so it
  // reads them through refs instead of closing over them. Only defaultCharge is
  // a real dependency, and that changes once, when the field above is edited.
  const chargesRef = React.useRef(charges);
  chargesRef.current = charges;
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;
  const setCharge = React.useCallback(
    (id: string, raw: string) => {
      const next = { ...chargesRef.current };
      const n = Number(raw);
      // Empty, unparseable, or simply the default → this item has no override.
      if (raw.trim() === "" || !Number.isFinite(n) || n === defaultCharge) {
        delete next[id];
      } else {
        next[id] = Math.max(0, n);
      }
      onChangeRef.current(next);
    },
    [defaultCharge],
  );

  /**
   * Which items the "Priced" filter shows — snapshotted when it is switched on,
   * not tracked live. Emptying a box removes that item's override, and a row
   * that disappears from under the cursor the moment you clear it leaves no way
   * to type the corrected amount.
   */
  const [pricedIds, setPricedIds] = React.useState<Set<string>>(() => new Set());
  React.useEffect(() => {
    if (onlyOverridden) setPricedIds(new Set(Object.keys(chargesRef.current)));
  }, [onlyOverridden, items]);

  const rows = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((it) => {
        const id = it.id || "";
        if (!id) return false;
        if (onlyOverridden && !pricedIds.has(id)) return false;
        if (!q) return true;
        const category = it.category?.name || "";
        return (
          it.name.toLowerCase().includes(q) ||
          formatDisplayName(category).toLowerCase().includes(q)
        );
      })
      .map((it) => ({
        id: it.id as string,
        name: it.name,
        category: it.category?.name ? formatDisplayName(it.category.name) : "",
      }));
  }, [items, query, onlyOverridden, pricedIds]);

  const overrideCount = Object.keys(charges).length;

  /**
   * Overrides whose menu item is gone. They are invisible but still counted, so
   * without this the header claims more priced items than the list can show —
   * two partners in production carry 32 and 24 of them.
   *
   * Only computed once the menu has actually arrived: mid-fetch the list is
   * empty and every single override would look orphaned.
   */
  const orphans = React.useMemo(() => {
    if (loading || items.length === 0) return [];
    const live = new Set(items.map((it) => it.id).filter(Boolean) as string[]);
    return Object.keys(charges).filter((id) => !live.has(id));
  }, [charges, items, loading]);

  const dropOrphans = () => {
    const next = { ...charges };
    for (const id of orphans) delete next[id];
    onChange(next);
  };

  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-700">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2 border-b border-zinc-100 px-3 py-2.5 dark:border-zinc-800">
        <span className="flex-1 text-[12.5px] font-medium leading-none text-zinc-700 dark:text-zinc-300">
          Charge some items differently
        </span>
        {overrideCount > 0 ? (
          <>
            <Chip>{overrideCount} set</Chip>
            <button
              type="button"
              onClick={() => onChange({})}
              className="text-[12px] font-medium leading-none text-zinc-500 underline-offset-[3px] transition-colors hover:text-zinc-900 hover:underline dark:text-zinc-400 dark:hover:text-zinc-200"
            >
              Clear all
            </button>
          </>
        ) : null}
      </div>

      <div className="flex flex-col gap-2.5 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex h-9 min-w-0 flex-[1_1_180px] items-center gap-2.5 rounded-md border border-zinc-200 bg-white px-3 dark:border-zinc-700 dark:bg-zinc-800">
            <Search size={15} strokeWidth={1.8} className="shrink-0 text-zinc-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search items…"
              className="min-w-0 flex-1 border-0 bg-transparent text-[13px] font-normal leading-none text-zinc-950 outline-none placeholder:text-zinc-400 dark:text-zinc-50 dark:placeholder:text-zinc-500"
            />
          </div>
          {/* Worth its space: the partners who use this mode have up to 546
              items, and finding the ones they priced by scrolling is hopeless. */}
          <Segmented
            value={onlyOverridden ? "set" : "all"}
            onChange={(v) => setOnlyOverridden(v === "set")}
            options={[
              { value: "all", label: "All" },
              { value: "set", label: "Priced" },
            ]}
          />
        </div>

        {loading ? (
          <div className="px-2 py-6 text-center text-[12.5px] text-zinc-400 dark:text-zinc-500">
            Loading your menu…
          </div>
        ) : rows.length === 0 ? (
          <EmptyBox
            title={
              items.length === 0
                ? "No menu items yet"
                : onlyOverridden && !query
                  ? "Nothing priced separately yet"
                  : "No items match that search"
            }
            hint={
              items.length === 0
                ? "Add items to your menu and they will show up here."
                : onlyOverridden && !query
                  ? "Switch to All, then type an amount against the items you want to charge differently."
                  : undefined
            }
          />
        ) : (
          <div className="max-h-[320px] overflow-y-auto">
            {rows.map((row) => (
              <ChargeRow
                key={row.id}
                id={row.id}
                name={row.name}
                category={row.category}
                charge={charges[row.id]}
                defaultCharge={defaultCharge}
                currency={currency}
                onChange={setCharge}
              />
            ))}
          </div>
        )}

        <p className="text-[12px] leading-[1.5] text-zinc-400 dark:text-zinc-500">
          Left blank, an item is charged the {currency}
          {defaultCharge} above.
        </p>

        {orphans.length > 0 ? (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 dark:border-amber-900 dark:bg-amber-950/40">
            <span className="flex-1 text-[12px] leading-[1.5] text-amber-800 dark:text-amber-300">
              {orphans.length} {orphans.length === 1 ? "amount belongs" : "amounts belong"} to
              items that were deleted, so {orphans.length === 1 ? "it is" : "they are"} never
              charged.
            </span>
            <button
              type="button"
              onClick={dropOrphans}
              className="shrink-0 text-[12px] font-semibold leading-none text-amber-800 underline-offset-[3px] hover:underline dark:text-amber-300"
            >
              Remove {orphans.length === 1 ? "it" : "them"}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
