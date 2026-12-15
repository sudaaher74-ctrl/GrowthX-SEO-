import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return [
    { url: `${SITE_URL}/`, lastModified, changeFrequency: "weekly", priority: 1 },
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
    { url: `${SITE_URL}/legal/privacy`, lastModified, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE_URL}/legal/terms`, lastModified, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE_URL}/legal/security`, lastModified, changeFrequency: "yearly", priority: 0.2 },
  ];
}
