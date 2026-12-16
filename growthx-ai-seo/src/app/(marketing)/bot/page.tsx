import type { Metadata } from "next";
import { ShieldCheck, Bot, Mail } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "ReigelBot — Official Website Crawler | Reigel",
  description:
    "Information about ReigelBot, the official website audit and SEO crawler for Reigel (reigel.in), including User-Agent and Cloudflare WAF allowlist instructions.",
  alternates: { canonical: `${SITE_URL}/bot` },
};

export default function BotPage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />

      <main className="mx-auto max-w-3xl px-6 py-20">
        <div className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
          <Bot size={14} /> Official Crawler Identity
        </div>
        <h1 className="mt-5 text-4xl font-bold tracking-tight text-brand-950">
          ReigelBot
        </h1>
        <p className="mt-4 text-base leading-relaxed text-brand-600">
          ReigelBot is the automated website crawler for{" "}
          <strong className="text-brand-900">Reigel</strong> (reigel.in). It
          audits websites for technical SEO health, broken links, metadata,
          structured data, and AI search readiness when requested by a site
          owner or workspace user.
        </p>

        <section className="mt-10 rounded-2xl border border-brand-200/80 bg-surface-1 p-6">
          <h2 className="text-lg font-semibold text-brand-950">
            User-Agent String
          </h2>
          <pre className="mt-3 overflow-x-auto rounded-xl bg-surface-0 p-3 font-mono text-xs text-brand-800 border border-brand-200">
            ReigelBot/1.0 (+https://reigel.in/bot)
          </pre>
        </section>

        <section className="mt-6 rounded-2xl border border-brand-200/80 bg-surface-1 p-6">
          <div className="flex items-center gap-2 text-brand-950">
            <ShieldCheck size={18} />
            <h2 className="text-lg font-semibold">
              How to Allow ReigelBot in Cloudflare WAF
            </h2>
          </div>
          <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-brand-700">
            <li>Open your Cloudflare dashboard → <strong>Security → WAF → Custom rules</strong>.</li>
            <li>Create a rule where <strong>User Agent</strong> contains <code className="font-mono text-xs">ReigelBot</code>.</li>
            <li>Set the action to <strong>Skip</strong> (or Allow) and save.</li>
            <li>Return to Reigel and click <strong>Re-audit website</strong>.</li>
          </ol>
        </section>

        <section className="mt-6 rounded-2xl border border-brand-200/80 bg-surface-1 p-6">
          <div className="flex items-center gap-2 text-brand-950">
            <Mail size={18} />
            <h2 className="text-lg font-semibold">Contact &amp; Opt-Out</h2>
          </div>
          <p className="mt-2 text-sm text-brand-600">
            ReigelBot respects standard <code className="font-mono text-xs">robots.txt</code>{" "}
            directives. For questions or crawl requests, email{" "}
            <a href="mailto:sudarshan@reigel.in" className="underline text-brand-900">
              sudarshan@reigel.in
            </a>
            .
          </p>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
