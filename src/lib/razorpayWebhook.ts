/**
 * The webhook a partner running their OWN Razorpay account must add in
 * Razorpay Dashboard → Settings → Webhooks, shared by every admin surface that
 * sets Razorpay up (admin-v2 OwnRazorpayCard, admin-v3 GatewayPage) so the URL
 * and event list can never drift between them.
 *
 * The route lives at /api/fhc/razorpay/webhooks. The `fhc` path is historical
 * (Flamin Hot Chicken was the first own-Razorpay partner); the handler is now
 * generic — it verifies each incoming signature against EVERY partner's stored
 * webhook secret (see allRazorpayWebhookSecrets), so one URL serves all of them.
 *
 * Client-safe: plain constants, no server imports.
 */
export const RAZORPAY_WEBHOOK_URL =
  (process.env.NEXT_PUBLIC_BASE_URL || "https://menuthere.com") +
  "/api/fhc/razorpay/webhooks";

/** The two events the webhook route acts on (payment.captured, payment.failed). */
export const RAZORPAY_WEBHOOK_EVENTS = "payment.captured, payment.failed";
