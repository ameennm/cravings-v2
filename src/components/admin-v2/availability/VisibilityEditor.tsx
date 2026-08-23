"use client";

import { useRef } from "react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { VisibilityConfig, Weekday, normalizeVisibility } from "@/lib/visibility";

const WEEKDAYS: { key: Weekday; label: string }[] = [
  { key: "mon", label: "Mon" },
  { key: "tue", label: "Tue" },
  { key: "wed", label: "Wed" },
  { key: "thu", label: "Thu" },
  { key: "fri", label: "Fri" },
  { key: "sat", label: "Sat" },
  { key: "sun", label: "Sun" },
];

const ALL_DAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

interface Props {
  value: unknown;
  onChange: (next: VisibilityConfig) => void;
  disabled?: boolean;
}

/**
 * When an item or category is available.
 *
 * Off is the default and means "whenever the store is open" — the state almost
 * every item is in. Turning "Set time" on switches the stored config to
 * `scheduled` and reveals the days and hours; turning it back off restores the
 * default. That replaced a Default/Scheduled dropdown, which asked the partner
 * to know the vocabulary before they could find the times.
 */
export function VisibilityEditor({ value, onChange, disabled }: Props) {
  const config = normalizeVisibility(value);
  const scheduled = config.type === "scheduled";

  // What the partner last had set, so toggling off and on again doesn't quietly
  // reset their hours to 09:00–22:00.
  const lastSchedule = useRef<Extract<VisibilityConfig, { type: "scheduled" }>>({
    type: "scheduled",
    days: ALL_DAYS,
    from: "09:00",
    to: "22:00",
  });
  if (config.type === "scheduled") lastSchedule.current = config;

  // `hidden` is never written by this editor, but a stored config may carry it
  // and it still means "keep this off the menu" — so carry it back out rather
  // than clearing it on the way through.
  const wasHidden = config.type === "default" && config.hidden;

  const setScheduled = (on: boolean) => {
    onChange(
      on ? lastSchedule.current : { type: "default", hidden: !!wasHidden },
    );
  };

  return (
    <div className="space-y-3 p-3 rounded-md border bg-muted/40">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium">Set Time</p>
          <p className="text-xs text-muted-foreground">
            {scheduled
              ? "Only shown on the days and times below."
              : "Shown whenever the store is open."}
          </p>
        </div>
        <Switch
          checked={scheduled}
          onCheckedChange={setScheduled}
          disabled={disabled}
          aria-label="Set specific days and times"
          className="shrink-0"
        />
      </div>

      {scheduled && (
        <div className="space-y-3">
          <div>
            <p className="text-xs text-muted-foreground mb-2">Available on these days</p>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((d) => {
                const active = config.days.includes(d.key);
                return (
                  <button
                    type="button"
                    key={d.key}
                    disabled={disabled}
                    onClick={() => {
                      const next = active
                        ? config.days.filter((x) => x !== d.key)
                        : [...config.days, d.key];
                      onChange({ ...config, days: next });
                    }}
                    className={`px-3 py-1 text-xs rounded-full border transition-colors ${
                      active
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-muted-foreground hover:bg-muted"
                    } ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-muted-foreground">
              From
              <Input
                type="time"
                value={config.from}
                disabled={disabled}
                onChange={(e) => onChange({ ...config, from: e.target.value })}
              />
            </label>
            <label className="text-xs text-muted-foreground">
              To
              <Input
                type="time"
                value={config.to}
                disabled={disabled}
                onChange={(e) => onChange({ ...config, to: e.target.value })}
              />
            </label>
          </div>
          {config.days.length === 0 && (
            <p className="text-xs text-amber-600">
              Pick at least one day, or this never shows on the menu.
            </p>
          )}
          {config.from === config.to && (
            <p className="text-xs text-amber-600">From and To cannot be equal.</p>
          )}
        </div>
      )}
    </div>
  );
}
