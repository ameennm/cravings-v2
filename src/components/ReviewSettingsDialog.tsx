"use client";

import * as React from "react";
import { Loader2, Star } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useAuthStore } from "@/store/authStore";
import { updatePartner } from "@/api/partners";
import { revalidateTag } from "@/app/actions/revalidate";

/**
 * Review settings — paste the store's Google review link.
 *
 * Stored on `partners.social_links.googleReview` (read-modify-write, so it never
 * clobbers instagram/zomato/etc.). When set, a customer who leaves a 4–5★ order
 * review is invited to also review the store on Google (see OrderReviewModal).
 *
 * Self-contained: reads/writes through useAuthStore, so both the admin-v2 and
 * admin-v3 review screens can drop it in with just an open/close flag.
 */

const parseSocial = (raw: unknown): Record<string, unknown> => {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw === "string") {
    try {
      const p = JSON.parse(raw);
      return p && typeof p === "object" && !Array.isArray(p) ? p : {};
    } catch {
      return {};
    }
  }
  return {};
};

export function readGoogleReviewLink(userData: unknown): string {
  return String(parseSocial((userData as any)?.social_links)?.googleReview ?? "").trim();
}

export function ReviewSettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { userData, setState } = useAuthStore();
  const [link, setLink] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  // Reload the stored value each time the dialog opens.
  React.useEffect(() => {
    if (open) setLink(readGoogleReviewLink(userData));
  }, [open, userData]);

  const save = async () => {
    if (!userData?.id) return;
    const trimmed = link.trim();
    // Empty clears it (turns the Google prompt off). Otherwise require a real URL.
    if (trimmed && !/^https?:\/\//i.test(trimmed)) {
      toast.error("Enter a full link starting with https://");
      return;
    }
    setSaving(true);
    try {
      const existing = parseSocial((userData as any).social_links);
      // Drop the key entirely when cleared, so getSocialLinks reads it as unset.
      const nextSocial = { ...existing };
      if (trimmed) nextSocial.googleReview = trimmed;
      else delete nextSocial.googleReview;
      const updates: any = { social_links: nextSocial };
      await updatePartner(userData.id, updates);
      revalidateTag(userData.id);
      setState(updates);
      toast.success(trimmed ? "Google review link saved" : "Google review link removed");
      onOpenChange(false);
    } catch (e) {
      console.error("save google review link failed", e);
      toast.error("Couldn't save. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Star className="h-4 w-4 fill-orange-500 text-orange-500" />
            Review settings
          </DialogTitle>
          <DialogDescription>
            Paste your Google review link. When a customer rates an order 4 or 5
            stars, they&apos;ll be invited to review you on Google too.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5 py-1">
          <label
            htmlFor="google-review-link"
            className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
          >
            Google review link
          </label>
          <Input
            id="google-review-link"
            type="url"
            inputMode="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://g.page/r/…/review"
            translate="no"
          />
          <p className="text-[11px] text-muted-foreground">
            Find it in Google Business Profile → Ask for reviews. Leave empty to
            turn the Google prompt off.
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default ReviewSettingsDialog;
