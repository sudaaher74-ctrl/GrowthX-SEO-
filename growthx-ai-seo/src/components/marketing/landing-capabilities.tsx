import {
  Globe,
  Search,
  Sparkles,
  ChartNoAxesCombined,
  MapPin,
  FileCheck2,
  ShieldCheck,
} from "lucide-react";
import { Panel } from "@/components/ui/console";
import { FixDemo } from "./hero-section";

const features = [
  [
    Globe,
    "Website audit",
    "Check dynamic pages, broken links, mobile speed and whether Google can index each URL.",
  ],
  [
    Sparkles,
    "AI visibility",
    "See when ChatGPT, Claude, Gemini and Perplexity mention your brand and which sources they cite.",
  ],
  [
    ChartNoAxesCombined,
    "Search traffic",
    "Connect Search Console and Analytics, filter bots and find keywords close to the first page.",
  ],
  [
    Search,
    "Competitor tracking",
    "Compare content, citations and backlink opportunities with up to five rivals per website.",
  ],
  [
    MapPin,
    "Local search",
    "Check Maps rankings by neighbourhood, measure visits by city and share a review QR code.",
  ],
  [
    FileCheck2,
    "Client reports",
    "Share branded portals, monthly comparisons and verified changes with your team or clients.",
  ],
] as const;

export function LandingCapabilities() {
  return (
    <>
      <section className="home-block" id="how-it-works">
        <p>How it works</p>
        <h2>From first scan to verified fix</h2>
        <ol className="home-grid">
          {[
            [
              "Enter your website",
              "Sign in and run a free crawl to see what search engines can read.",
            ],
            [
              "Prioritise your fixes",
              "Open an issue to see which pages it affects and how to fix it.",
            ],
            [
              "Check the result",
              "Publish the change yourself or approve a fix, then recheck the live page.",
            ],
          ].map(([title, copy], i) => (
            <li key={title}>
              <b>0{i + 1}</b>
              <h3>{title}</h3>
              <p>{copy}</p>
            </li>
          ))}
        </ol>
      </section>
      <section className="home-block" id="capabilities">
        <p>Capabilities</p>
        <h2>See where customers find you</h2>
        <div className="home-grid">
          {features.map(([Icon, title, copy]) => (
            <Panel key={title} padded>
              <Icon size={23} />
              <h3>{title}</h3>
              <p>{copy}</p>
            </Panel>
          ))}
        </div>
      </section>
      <section className="home-block" id="fix-engine">
        <p>Fix Engine · Interactive example</p>
        <h2>Preview a change before it goes live</h2>
        <div className="fix-example">
          <div>
            <h3>Before</h3>
            <p>example.com/collections/coffee</p>
            <h3>After</h3>
            <p>Freshly Roasted Coffee Beans | Example Coffee</p>
            <p>
              Follow a guide, send instructions to a developer via WhatsApp, or
              approve changes through GitHub, WordPress, Shopify or Webflow.
            </p>
            <a href="/legal/security">
              <ShieldCheck size={18} />
              How Reigel protects your data
            </a>
          </div>
          <Panel>
            <FixDemo />
          </Panel>
        </div>
      </section>
    </>
  );
}
