import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";
import { BLOG_POSTS } from "@/lib/blog-posts";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return [
    { url: `${SITE_URL}/`, lastModified, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/how-reigel-works`, lastModified, changeFrequency: "monthly", priority: 0.9 },
    { url: `${SITE_URL}/bot`, lastModified, changeFrequency: "yearly", priority: 0.4 },
    { url: `${SITE_URL}/pricing`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/business-growth-software-india`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/features/website-audit`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/features/organic-search`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/features/traffic`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/features/competitor-intelligence`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/features/ai-visibility`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/features/fix-engine`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/seo-software-navi-mumbai`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/seo-software-mumbai`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/seo-software-pune`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/seo-software-bangalore`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/seo-software-delhi-ncr`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/compare/semrush-alternative-india`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/compare/ahrefs-alternative-india`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/industries/d2c-brands-india`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/industries/local-businesses-india`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/industries/seo-agencies-india`, lastModified, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/blog`, lastModified, changeFrequency: "weekly", priority: 0.8 },
    ...BLOG_POSTS.map((post) => ({
      url: `${SITE_URL}/blog/${post.slug}`,
      lastModified,
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
    { url: `${SITE_URL}/legal/privacy`, lastModified, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE_URL}/legal/terms`, lastModified, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE_URL}/legal/security`, lastModified, changeFrequency: "yearly", priority: 0.2 },
  ];
}
