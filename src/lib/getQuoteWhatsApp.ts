/**
 * "Get a Quote" WhatsApp deep link.
 *
 * Sends the customer to the Menuthere sales number with a pre-filled pricing
 * enquiry. Used by the /pricing page and every "Get a Quote" CTA across the
 * marketing / solutions / compare pages — replacing the old "See Pricing" /
 * "See all plans" / "View Pricing" links to the (disabled) plans page.
 */
export const GET_QUOTE_WHATSAPP = `https://wa.me/917012944024?text=${encodeURIComponent(
  "Hi Menuthere team! I'd like to get a quote — I want to know the pricing of your WhatsApp ordering system for my restaurant.",
)}`;

/** Shared button label so every "Get a Quote" CTA reads identically. */
export const GET_QUOTE_LABEL = "Get a Quote";
