"use client";

import { useState } from "react";
import {
  Activity,
  ArrowUpRight,
  Check,
  CirclePlay,
  Globe,
  ScanSearch,
  Sparkles,
  Wrench,
  ChevronDown,
  Download,
} from "lucide-react";
import { Panel } from "@/components/ui/console";
import { SearchExample } from "./search-example";
import { DomainAuditForm } from "./domain-audit-form";

const integrations = [
  ["google", "Google Search Console"],
  ["googleanalytics", "Google Analytics"],
  ["openai", "ChatGPT"],
  ["googlegemini", "Gemini"],
  ["claude", "Claude"],
  ["perplexity", "Perplexity"],
  ["wordpress", "WordPress"],
  ["shopify", "Shopify"],
  ["webflow", "Webflow"],
  ["github", "GitHub"],
];

const modules = [
  { label: "Website Audit", icon: ScanSearch },
  { label: "AI Visibility", icon: Sparkles },
  { label: "Fix Engine", icon: Wrench },
];
const trends = [
  {
    name: "Organic clicks",
    value: "12,840",
    change: "+24.6%",
    points: [
      10, 18, 16, 23, 19, 32, 35, 28, 30, 43, 41, 52, 46, 45, 57, 65, 58, 63,
      72, 67, 70, 83, 78, 90,
    ],
  },
  {
    name: "Pages indexed",
    value: "480 / 500",
    change: "+36 pages",
    points: [
      22, 22, 25, 26, 36, 36, 42, 52, 53, 53, 53, 63, 64, 66, 78, 78, 83, 83,
      84, 86, 88, 88, 91, 96,
    ],
  },
  {
    name: "Issues fixed",
    value: "38",
    change: "+12 fixes",
    points: [
      4, 4, 12, 12, 12, 25, 28, 28, 34, 39, 39, 39, 46, 55, 55, 60, 70, 73, 73,
      81, 87, 87, 94, 94,
    ],
  },
];
const issues = [
  [
    "Missing page title",
    "/collections/coffee",
    "Add a descriptive title so buyers know which products are on this page.",
  ],
  [
    "Broken internal link",
    "/shop",
    "Replace the old /beans link with /collections/coffee, then check that it opens.",
  ],
  [
    "Image slows down mobile visits",
    "/",
    "Resize the hero image and serve a compressed WebP version.",
  ],
];
function Audit() {
  const [metric, setMetric] = useState(0);
  const trend = trends[metric];
  const line = trend.points
    .map((v, i) => [i * 20, 100 - v].join(","))
    .join(" ");
  return (
    <>
      <div className="audit-grid">
        <Panel className="health-box">
          <h3>
            <Activity size={17} />
            Site health
          </h3>
          <div className="health-ring">
            <svg viewBox="0 0 120 120" aria-hidden="true">
              <circle cx="60" cy="60" r="51" stroke="var(--color-brand-100)" />
              <circle
                cx="60"
                cy="60"
                r="51"
                pathLength="100"
                strokeDasharray="84 100"
                strokeLinecap="round"
                stroke="currentColor"
              />
            </svg>
            <strong>84</strong>
            <span>out of 100</span>
          </div>
          <p>500 pages checked</p>
        </Panel>
        <Panel className="trend-box">
          <div className="flex flex-wrap gap-2 items-center justify-between">
            <h3>{trend.name}</h3>
            <span>Last 30 days</span>
          </div>
          <div className="flex items-center gap-3" aria-live="polite">
            <strong>{trend.value}</strong>
            <span className="gain">
              <ArrowUpRight size={15} />
              {trend.change}
            </span>
          </div>
          <svg
            className="trend-chart"
            viewBox="-4 -4 468 110"
            preserveAspectRatio="none"
            aria-hidden="true"
            key={metric}
          >
            <defs>
              <linearGradient id="plot" x2="0" y2="1">
                <stop stopColor="currentColor" stopOpacity=".28" />
                <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
              </linearGradient>
            </defs>
            {[0, 33, 66, 100].map((y) => (
              <path
                key={y}
                d={`M0 ${y}H460`}
                stroke="var(--color-brand-200)"
                strokeDasharray="4 4"
              />
            ))}
            <polygon fill="url(#plot)" points={`0,100 ${line} 460,100`} />
            <polyline
              points={line}
              stroke="currentColor"
              strokeWidth="3"
              strokeLinejoin="round"
              strokeLinecap="round"
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <div className="metric-picker">
            {trends.map((m, i) => (
              <button
                key={m.name}
                aria-pressed={metric === i}
                onClick={() => setMetric(i)}
              >
                {m.name}
              </button>
            ))}
          </div>
        </Panel>
      </div>
      <div className="issue-list">
        <h3>Priority fixes</h3>
        {issues.map(([title, path, fix]) => (
          <details key={title}>
            <summary>
              {title}
              <span>{path}</span>
              <ChevronDown size={16} />
            </summary>
            <p>{fix}</p>
          </details>
        ))}
      </div>
    </>
  );
}

const engines = [
  [
    "ChatGPT",
    "Recommended",
    "Mentions the coffee collection and links to the store.",
  ],
  [
    "Gemini",
    "Recommended",
    "Cites the delivery page when explaining shipping options.",
  ],
  [
    "Claude",
    "Recommended",
    "Includes the store in a shortlist of local roasters.",
  ],
  [
    "Perplexity",
    "Missing",
    "Cites two competitors. Add delivery areas and shipping times to the coffee collection.",
  ],
];
function Visibility() {
  const [engine, setEngine] = useState(0);
  return (
    <div className="demo-detail">
      <h3>3 of 4 assistants recommend this shop</h3>
      <p>“Where can I buy locally roasted coffee online?”</p>
      <div className="metric-picker">
        {engines.map(([label], i) => (
          <button
            key={label}
            aria-pressed={engine === i}
            onClick={() => setEngine(i)}
          >
            {label}
          </button>
        ))}
      </div>
      <Panel padded>
        <div aria-live="polite">
          <b>{engines[engine][1]}</b>
          <p>{engines[engine][2]}</p>
        </div>
      </Panel>
    </div>
  );
}
const steps = [
  [
    "Issue detected",
    "The coffee collection has no page title.",
    "Generate a title",
  ],
  [
    "Fix suggested",
    "Freshly Roasted Coffee Beans | Example Coffee",
    "Approve sample fix",
  ],
  [
    "Fix applied",
    "The new title is on the sample collection page.",
    "Verify change",
  ],
  [
    "Change verified",
    "The second crawl found the approved title in the page HTML.",
    "Try again",
  ],
];
export function FixDemo() {
  const [step, setStep] = useState(0);
  return (
    <div className="demo-detail">
      <div className="metric-picker">
        {steps.map(([title], i) => (
          <button
            key={title}
            aria-pressed={step === i}
            onClick={() => setStep(i)}
          >
            {i + 1}. {title}
          </button>
        ))}
      </div>
      <Panel padded>
        <div aria-live="polite">
          <p>example.com/collections/coffee</p>
          <h3>{steps[step][0]}</h3>
          <p>{steps[step][1]}</p>
        </div>
      </Panel>
      <button
        className="demo-action"
        onClick={() => setStep((step + 1) % steps.length)}
      >
        {steps[step][2]} →
      </button>
      <p>Simulation only. No changes are sent to your website.</p>
    </div>
  );
}
export function HeroSection() {
  const [active, setActive] = useState(0);
  return (
    <section className="search-stage">
      <div id="audit" className="search-intro">
        <div className="intro-copy">
          <div className="search-badge">
            <span /> SEO &amp; AI search
          </div>
          <h1>
            Be the answer
            <br />
            <em>people find.</em>
          </h1>
          <p>
            Find out why Google and AI assistants overlook your website. Reigel
            shows you what to fix and checks each change after you publish.
          </p>
          <DomainAuditForm buttonLabel="Check my site" />
          <div className="hero-links">
            <span>
              <Check size={16} />
              Free audit · No card required
            </span>
            <a href="#showcase">
              <CirclePlay size={17} />
              Explore the demo
            </a>
          </div>
        </div>
        <SearchExample />
      </div>
      <div className="integrations">
        <p>Works with the tools you use</p>
        <div>
          {integrations.map(([icon, label]) => (
            <span key={icon}>
              <i
                aria-hidden="true"
                style={{ maskImage: "url(/marks/" + icon + ".svg)" }}
              />
              {label}
            </span>
          ))}
        </div>
      </div>
      <div className="workspace-heading">
        <p>Interactive demo</p>
        <h2>See your site through search engines’ eyes</h2>
      </div>
      <div id="preview">
        <div id="showcase" className="workspace-shell">
          <Panel className="workspace">
            <div className="demo-header">
              <div className="demo-site">
                <Globe size={17} />
                example.com <span>Sample data</span>
              </div>
              <div
                className="module-picker"
                role="group"
                aria-label="Product preview modules"
              >
                {modules.map(({ label, icon: Icon }, i) => (
                  <button
                    key={label}
                    onClick={() => setActive(i)}
                    aria-pressed={active === i}
                  >
                    <Icon size={16} />
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="demo-body">
              {active === 0 ? (
                <Audit />
              ) : active === 1 ? (
                <Visibility />
              ) : (
                <FixDemo />
              )}
            </div>
            <div className="demo-bottom">
              <a
                href="/images/sample-workspace.jpg"
                target="_blank"
                rel="noopener noreferrer"
              >
                View sample workspace <ArrowUpRight size={16} />
              </a>
              <a href="/sample-audit.csv" download>
                <Download size={16} />
                Download sample audit (CSV)
              </a>
              <a href="/login?mode=signup">Start your free audit →</a>
            </div>
          </Panel>
        </div>
      </div>
    </section>
  );
}
