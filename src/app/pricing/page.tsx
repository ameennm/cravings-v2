import type { Metadata } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { FaWhatsapp } from "react-icons/fa";
import { GET_QUOTE_WHATSAPP, GET_QUOTE_LABEL } from "@/lib/getQuoteWhatsApp";

const Footer = dynamic(() => import("@/components/Footer"));
const WhatsAppButton = dynamic(() => import("@/components/WhatsAppButton"));

// The full plans/pricing table stays disabled for iOS App Store review
// (Guideline 3.1.1 — IAP). This page shows NO prices or purchasable plans; it
// simply routes restaurants to WhatsApp for a tailored quote, which keeps it
// IAP-safe while giving /pricing real content instead of a 404.
export const metadata: Metadata = {
  title: "Pricing | Menuthere — Get a Quote for Your Restaurant",
  description:
    "Get a tailored quote for Menuthere over WhatsApp. Own delivery website, WhatsApp ordering, Petpooja POS integration and more — priced around your restaurant.",
  alternates: { canonical: "https://menuthere.com/pricing" },
  openGraph: {
    title: "Pricing | Menuthere — Get a Quote for Your Restaurant",
    description:
      "Get a tailored quote for Menuthere over WhatsApp. Priced around your restaurant.",
    url: "https://menuthere.com/pricing",
    type: "website",
  },
};

export default function PricingPage() {
  return (
    <div className="min-h-screen w-full bg-white geist-font">
      <section
        className="relative pt-32 md:pt-40 pb-16 md:pb-24 bg-[#FAF7F0]"
        style={{
          backgroundImage:
            "radial-gradient(120% 90% at 100% 0%, rgba(255,138,66,0.10) 0%, rgba(255,138,66,0.04) 35%, transparent 70%)",
        }}
      >
        <div className="relative mx-auto w-full max-w-7xl px-6 md:px-10 lg:px-12">
          <div className="max-w-2xl mx-auto text-center">
            {/* Eyebrow pill */}
            <div className="inline-flex items-center gap-2 pl-2 pr-3 py-1 rounded-full bg-white border border-[rgba(232,93,4,0.18)] text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[#E85D04] shadow-[0_2px_8px_-3px_rgba(232,93,4,0.25)]">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full rounded-full bg-[#E85D04] opacity-70 animate-ping" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#E85D04]" />
              </span>
              <span>Pricing</span>
            </div>

            <h1
              className="font-bricolage text-[#0A0A0B] tracking-tight font-semibold text-[clamp(40px,5.2vw,64px)] leading-[1.05] mt-6"
              style={{ letterSpacing: "-0.03em" }}
            >
              Pricing built around{" "}
              <span className="text-[#E85D04]">your restaurant</span>
            </h1>

            <p className="text-[15px] sm:text-[17px] text-[#4A4A50] max-w-lg mx-auto mt-6 leading-relaxed">
              Every restaurant is different, so we keep it simple. Tell us what
              you need and we&apos;ll send you a tailored quote on WhatsApp —
              usually within minutes.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 mt-8">
              <a
                href={GET_QUOTE_WHATSAPP}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full bg-[#E85D04] hover:bg-[#d15503] px-6 py-3.5 text-sm font-semibold text-white shadow-[0_12px_30px_-12px_rgba(232,93,4,0.6)] transition-colors duration-200 active:scale-[0.98]"
              >
                <FaWhatsapp className="h-4 w-4" />
                {GET_QUOTE_LABEL}
              </a>
              <Link
                href="/get-started"
                className="inline-flex items-center rounded-full border border-[rgba(11,11,12,0.14)] bg-white px-6 py-3.5 text-sm font-semibold text-[#0A0A0B] hover:border-[rgba(11,11,12,0.28)] hover:bg-[rgba(11,11,12,0.02)] transition-colors duration-200"
              >
                Start for free
              </Link>
            </div>

            <p className="mt-5 text-[12.5px] text-[#8E8E94]">
              No credit card needed · Free plan available · No commission
            </p>
          </div>
        </div>
      </section>

      <Footer appName="Menuthere" />
      <WhatsAppButton />
    </div>
  );
}
