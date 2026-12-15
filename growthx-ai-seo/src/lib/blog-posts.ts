export interface BlogPost {
  slug: string;
  title: string;
  description: string;
  publishedAt: string;
  readTime: string;
  category: string;
  sections: Array<{ heading: string; body: string }>;
}

export const BLOG_POSTS: BlogPost[] = [
  {
    slug: "how-to-get-recommended-by-chatgpt-and-perplexity-india",
    title: "How to Get Your Business Recommended by ChatGPT & Perplexity in India",
    description:
      "A practical guide for Indian businesses on structuring pages, FAQs, /llms.txt, and local service-area signals so AI engines cite and recommend your brand.",
    publishedAt: "2026-12-15",
    readTime: "4 min read",
    category: "AI Visibility",
    sections: [
      {
        heading: "1. Understand Mentioned vs. Cited vs. Recommended",
        body: "AI engines do not treat all brand appearances the same. A brand can be mentioned in passing, cited with a source link, or explicitly recommended for a buyer prompt. Tracking each separately per model (ChatGPT, Gemini, Claude, Perplexity) shows where you actually stand.",
      },
      {
        heading: "2. Publish Clear Service-Area & Offering Facts",
        body: "AI models look for unambiguous facts: what you sell, which Indian cities or neighborhoods you serve, and how customers can buy or book. Adding visible FAQ blocks and matching JSON-LD schema makes your pages easy to quote.",
      },
      {
        heading: "3. Add /llms.txt and Verify on Re-Crawl",
        body: "Publishing a clean /llms.txt file gives AI crawlers a structured map of your key pages, offerings, and locations. Reigel tracks your AI visibility across scans so you can measure Before & After progress.",
      },
    ],
  },
  {
    slug: "why-javascript-websites-fail-seo-audits",
    title: "Why JavaScript Websites Fail SEO Audits (and How to Fix React & Next.js Sites)",
    description:
      "Learn why client-rendered React, Next.js, and Vue sites get misdiagnosed by basic crawlers—and how selective JS rendering solves it without enterprise costs.",
    publishedAt: "2026-12-15",
    readTime: "4 min read",
    category: "Technical SEO",
    sections: [
      {
        heading: "1. Initial HTML vs. Hydrated DOM",
        body: "Many modern frameworks ship a minimal HTML shell and populate titles, headings, and internal links after JavaScript executes. A static-only crawler can falsely report missing H1s, thin content, or orphan pages.",
      },
      {
        heading: "2. Selective Rendering Keeps Costs Low",
        body: "Rendering every single URL in a headless browser is slow and expensive. Reigel inspects initial HTML first and triggers headless rendering only when a page shows signs of client-side hydration.",
      },
      {
        heading: "3. Verify Fixes Live After Deployment",
        body: "Once you fix duplicate meta tags or missing structured data, re-crawling confirms the live page passes—turning audit findings into verified proof.",
      },
    ],
  },
  {
    slug: "organic-traffic-vs-paid-ads-india",
    title: "Organic Traffic vs. Meta & Google Ads: Building Leads That Don't Stop",
    description:
      "With paid ads, leads stop the moment you pause your budget. Here is how Indian businesses use target-area organic planning to build compounding traffic.",
    publishedAt: "2026-12-15",
    readTime: "3 min read",
    category: "Growth Strategy",
    sections: [
      {
        heading: "1. The Paid Ads Trap",
        body: "Meta and Google Ads can bring fast clicks, but every lead is rented. The day you pause ad spend, your pipeline drops to zero.",
      },
      {
        heading: "2. Map Traffic Against Your Target Business Areas",
        body: "Instead of guessing, compare your GA4 city/region sessions and Search Console queries against the exact cities you want to serve. Where traffic is zero, build dedicated local landing pages.",
      },
      {
        heading: "3. Compounding Returns on a Minimum Budget",
        body: "Technical fixes, striking-distance query optimization (positions 4–20), and local pages compound month over month—bringing high-intent organic inquiries without ongoing ad spend.",
      },
    ],
  },
];
