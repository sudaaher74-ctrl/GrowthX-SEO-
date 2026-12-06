import Link from "next/link";

const COLUMNS = [
  {
    heading: "Platform",
    links: [
      { label: "Capabilities", href: "/#capabilities" },
      { label: "Inside the Workspace", href: "/#showcase" },
      { label: "5-Step Workflow", href: "/#how-it-works" },
      { label: "Compare", href: "/#compare" },
      { label: "Pricing", href: "/pricing" },
    ],
  },
  {
    heading: "Resources",
    links: [
      { label: "Free Website Audit", href: "/analyze" },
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
              <span
                aria-hidden="true"
                className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-950 font-mono text-xs font-bold text-surface-1"
              >
                R
              </span>
              <span className="text-[16px] font-bold tracking-[-0.02em] text-brand-950">
                Reigel
              </span>
            </Link>
            <p className="max-w-sm text-sm leading-relaxed text-brand-500">
              Evidence-first SEO and AI Search Visibility platform. Crawl, prioritize, fix, verify
              live, and report in one closed-loop workspace.
            </p>
            <p className="text-xs text-brand-400">
              Contact:{" "}
              <a href="mailto:sudarshan@reigel.in" className="hover:text-brand-700 underline">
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
          <p className="font-mono text-[11px]">Measured evidence · Zero invented metrics</p>
        </div>
      </div>
    </footer>
  );
}
