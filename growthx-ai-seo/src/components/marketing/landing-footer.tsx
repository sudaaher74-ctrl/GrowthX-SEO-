import { Brand } from "./brand";
import Link from "next/link";

const COLUMNS = [
  {
    heading: "Platform",
    links: [
      { label: "Website Audit", href: "/features/website-audit" },
      { label: "Organic Search", href: "/features/organic-search" },
      { label: "Traffic Intelligence", href: "/features/traffic" },
      { label: "Competitor Intelligence", href: "/features/competitor-intelligence" },
      { label: "AI Visibility", href: "/features/ai-visibility" },
      { label: "Fix Engine", href: "/features/fix-engine" },
      { label: "Pricing", href: "/pricing" },
    ],
  },
  {
    heading: "India & Cities",
    links: [
      { label: "Business Growth India", href: "/business-growth-software-india" },
      { label: "Navi Mumbai SEO", href: "/seo-software-navi-mumbai" },
      { label: "Mumbai SEO", href: "/seo-software-mumbai" },
      { label: "Pune SEO", href: "/seo-software-pune" },
      { label: "Bangalore SEO", href: "/seo-software-bangalore" },
      { label: "Delhi NCR SEO", href: "/seo-software-delhi-ncr" },
    ],
  },
  {
    heading: "Resources",
    links: [
      { label: "Free Website Audit", href: "/" },
      { label: "FAQ", href: "/#faq" },
      { label: "Help Center", href: "/help" },
      { label: "Sign in", href: "/login" },
    ],
  },
  {
    heading: "Legal & Trust",
    links: [
      { label: "Privacy Policy", href: "/legal/privacy" },
      { label: "Terms of Service", href: "/legal/terms" },
      { label: "Security Architecture", href: "/legal/security" },
    ],
  },
];

export function LandingFooter() {
  return (
    <footer className="border-t border-brand-200 bg-surface-1">
      <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          <div className="md:col-span-5 space-y-3">
            <Link href="/" className="inline-flex items-center gap-2.5">
              <Brand />
            </Link>
            <p className="max-w-sm text-sm leading-relaxed text-brand-500">
              Evidence-first SEO and AI Search Visibility platform. Crawl,
              prioritize, fix, verify live, and report in one closed-loop
              workspace.
            </p>
            <p className="text-xs text-brand-400">
              Contact:{" "}
              <a
                href="mailto:sudarshan@reigel.in"
                className="hover:text-brand-700 underline"
              >
                sudarshan@reigel.in
              </a>
            </p>
          </div>

          <div className="md:col-span-7 grid grid-cols-2 gap-8 sm:grid-cols-3">
            {COLUMNS.map((col) => (
              <div key={col.heading}>
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-brand-500">
                  {col.heading}
                </h3>
                <ul className="mt-3.5 space-y-2.5">
                  {col.links.map((link) => (
                    <li key={link.label}>
                      <Link
                        href={link.href}
                        className="text-sm text-brand-600 transition-colors hover:text-brand-950"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12 flex flex-col items-center justify-between gap-3 border-t border-brand-200/80 pt-6 text-xs text-brand-400 sm:flex-row">
          <p>© {new Date().getFullYear()} Reigel. All rights reserved.</p>
          <p className="font-mono text-[11px]">
            Measured evidence · Zero invented metrics
          </p>
        </div>
      </div>
    </footer>
  );
}
