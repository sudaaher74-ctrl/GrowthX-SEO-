import type { Metadata } from "next";
import { LandingHeader } from "@/components/marketing/landing-header";
import { HeroSection } from "@/components/marketing/hero-section";
import { LandingCapabilities } from "@/components/marketing/landing-capabilities";
import { LandingShowcase } from "@/components/marketing/landing-showcase";
import { LandingWorkflow } from "@/components/marketing/landing-workflow";
import { LandingComparison } from "@/components/marketing/landing-comparison";
import { LandingPricing } from "@/components/marketing/landing-pricing";
import { FaqSection } from "@/components/marketing/faq-section";
import { FinalCTA } from "@/components/marketing/final-cta";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { FAQS } from "@/lib/faqs";
import { PLANS } from "@/lib/pricing";
import { SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: SITE_TITLE },
  description: SITE_DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/` },
  openGraph: { title: SITE_TITLE, description: SITE_DESCRIPTION, url: `${SITE_URL}/` },
};

const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#org`,
      name: "Reigel",
      alternateName: ["Rigel", "Reigel AI SEO"],
      url: SITE_URL,
      email: "sudarshan@reigel.in",
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: "Reigel",
      alternateName: ["Rigel", "Reigel AI SEO"],
      url: SITE_URL,
      publisher: { "@id": `${SITE_URL}/#org` },
    },
    {
      "@type": "SoftwareApplication",
      name: "Reigel AI SEO",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      description:
        "Audits your website for deep crawl, speed, and AI-citation blockers in plain English, lets you preview fixes visually before publishing, ships safely to WordPress, Shopify, Webflow & GitHub with 1-click rollback, and verifies every fix live.",
      publisher: { "@id": `${SITE_URL}/#org` },
      offers: PLANS.map((plan) => ({
        "@type": "Offer",
        name: plan.name,
        price: String(plan.monthly.INR),
        priceCurrency: "INR",
        url: `${SITE_URL}/pricing`,
      })),
    },
    {
      "@type": "FAQPage",
      mainEntity: FAQS.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ],
};

export default function LandingPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA).replace(/</g, "\\u003c") }}
      />
      <LandingHeader />
      <main>
        <HeroSection />
        <LandingWorkflow />
        <LandingCapabilities />
        <LandingShowcase />
        <LandingComparison />
        <LandingPricing />
        <FaqSection />
        <FinalCTA />
      </main>
      <LandingFooter />
    </>
  );
}
