"use client";

import { useCallback, useEffect, useState } from "react";
import { Star } from "lucide-react";
import { toast } from "sonner";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuthStore } from "@/store/authStore";
import { updatePartner } from "@/api/partners";
import { revalidateTag } from "@/app/actions/revalidate";
import { useAdminSettingsStore } from "@/store/adminSettingsStore";
import { readGoogleReviewLink } from "@/components/ReviewSettingsDialog";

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

/**
 * Review settings — the store's Google review link. Same value the "Review
 * Settings" button on the Reviews screen edits (social_links.googleReview);
 * when set, a 4–5★ order review invites the customer to review on Google.
 * Uses the floating Save button via useAdminSettingsStore.
 */
export function ReviewSettings() {
  const { userData, setState } = useAuthStore();
  const [link, setLink] = useState("");

  useEffect(() => {
    if (userData) setLink(readGoogleReviewLink(userData));
  }, [userData]);

  const { setSaveAction, setHasChanges } = useAdminSettingsStore();

  const handleSave = useCallback(async () => {
    if (!userData?.id) return;
    const trimmed = link.trim();
    if (trimmed && !/^https?:\/\//i.test(trimmed)) {
      toast.error("Enter a full link starting with https://");
      return;
    }
    const existing = parseSocial((userData as any).social_links);
    const nextSocial = { ...existing };
    if (trimmed) nextSocial.googleReview = trimmed;
    else delete nextSocial.googleReview;
    const updates: any = { social_links: nextSocial };
    await updatePartner(userData.id, updates);
    revalidateTag(userData.id);
    setState(updates);
    toast.success("Review settings saved");
  }, [userData, link, setState]);

  useEffect(() => {
    setSaveAction(handleSave);
    return () => {
      setSaveAction(null);
      setHasChanges(false);
    };
  }, [handleSave, setSaveAction, setHasChanges]);

  useEffect(() => {
    setHasChanges(link.trim() !== readGoogleReviewLink(userData));
  }, [link, userData, setHasChanges]);

  if (!userData || (userData as any).role !== "partner") return null;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Star className="h-5 w-5 text-orange-500" />
            Reviews
          </CardTitle>
          <CardDescription>
            Turn happy customers into Google reviews.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <Label htmlFor="google-review-link-setting">Google review link</Label>
          <Input
            id="google-review-link-setting"
            type="url"
            inputMode="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://g.page/r/…/review"
            translate="no"
          />
          <p className="text-sm text-muted-foreground">
            When a customer rates an order 4 or 5 stars, they&apos;ll be invited to
            review you on Google. Find the link in Google Business Profile → Ask for
            reviews. Leave empty to turn this off.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
