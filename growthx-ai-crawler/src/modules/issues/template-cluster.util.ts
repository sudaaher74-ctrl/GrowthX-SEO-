/**
 * CMS & URL Template Clusterer
 *
 * Groups recurring page-level audit issues by their CMS / route template
 * (e.g. Shopify Product vs. Collection vs. Blog templates, WordPress archives,
 * or shared Next.js/custom route prefixes) so teams fix 1 template instead of
 * chasing 500 individual URLs.
 */

export interface TemplateCluster {
  key: string;
  label: string;
  cmsHint: 'Shopify' | 'WordPress / WooCommerce' | 'Generic';
  pattern: string;
  count: number;
  sampleUrls: string[];
  fixHint: string;
}

interface TemplateRule {
  key: string;
  label: string;
  cmsHint: TemplateCluster['cmsHint'];
  pattern: string;
  match: (pathname: string) => boolean;
  fixHint: string;
}

const TEMPLATE_RULES: TemplateRule[] = [
  {
    key: 'homepage',
    label: 'Homepage Template',
    cmsHint: 'Generic',
    pattern: '/',
    match: (p) => p === '/' || p === '',
    fixHint: 'Edit the homepage layout/settings directly.',
  },
  {
    key: 'shopify-product',
    label: 'Product Template',
    cmsHint: 'Shopify',
    pattern: '/products/*',
    match: (p) => /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?products\/[^/]+/i.test(p),
    fixHint: 'Update your Shopify product template (templates/product.json or sections/main-product.liquid) or bulk-edit product SEO fields.',
  },
  {
    key: 'shopify-collection',
    label: 'Collection Template',
    cmsHint: 'Shopify',
    pattern: '/collections/*',
    match: (p) => /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?collections(?:\/|$)/i.test(p),
    fixHint: 'Update your Shopify collection template (templates/collection.json or sections/main-collection-banner.liquid).',
  },
  {
    key: 'shopify-blog-article',
    label: 'Blog Article Template',
    cmsHint: 'Shopify',
    pattern: '/blogs/*/*',
    match: (p) => /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?blogs\/[^/]+\/[^/]+/i.test(p),
    fixHint: 'Update your Shopify article template (templates/article.json / sections/main-article.liquid).',
  },
  {
    key: 'shopify-pages',
    label: 'Static Page Template',
    cmsHint: 'Shopify',
    pattern: '/pages/*',
    match: (p) => /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?pages\/[^/]+/i.test(p),
    fixHint: 'Update your Shopify page template (templates/page.json) or individual page SEO settings.',
  },
  {
    key: 'woo-product',
    label: 'WooCommerce Product Template',
    cmsHint: 'WordPress / WooCommerce',
    pattern: '/product/*',
    match: (p) => /^\/product\/[^/]+/i.test(p),
    fixHint: 'Update the single-product template or Yoast/RankMath product SEO template.',
  },
  {
    key: 'woo-category',
    label: 'WooCommerce Category Template',
    cmsHint: 'WordPress / WooCommerce',
    pattern: '/product-category/*',
    match: (p) => /^\/product-category\//i.test(p),
    fixHint: 'Update the product-category archive template or SEO plugin taxonomy template.',
  },
  {
    key: 'wp-category',
    label: 'WordPress Category Archive',
    cmsHint: 'WordPress / WooCommerce',
    pattern: '/category/*',
    match: (p) => /^\/category\//i.test(p),
    fixHint: 'Update category archive SEO settings in your WordPress SEO plugin or archive.php.',
  },
  {
    key: 'wp-tag',
    label: 'WordPress Tag Archive',
    cmsHint: 'WordPress / WooCommerce',
    pattern: '/tag/*',
    match: (p) => /^\/tag\//i.test(p),
    fixHint: 'Consider noindexing thin tag archives or adding unique archive descriptions.',
  },
];

export function clusterUrlsByTemplate(urls: string[], maxClusters = 6): TemplateCluster[] {
  if (!Array.isArray(urls) || urls.length === 0) return [];

  const buckets = new Map<string, TemplateCluster>();

  for (const rawUrl of urls) {
    if (!rawUrl) continue;
    let pathname = '/';
    try {
      pathname = new URL(rawUrl).pathname || '/';
    } catch {
      pathname = rawUrl.startsWith('/') ? rawUrl.split('?')[0] : '/';
    }

    const rule = TEMPLATE_RULES.find((r) => r.match(pathname));
    if (rule) {
      const existing = buckets.get(rule.key);
      if (existing) {
        existing.count += 1;
        if (existing.sampleUrls.length < 3 && !existing.sampleUrls.includes(rawUrl)) {
          existing.sampleUrls.push(rawUrl);
        }
      } else {
        buckets.set(rule.key, {
          key: rule.key,
          label: rule.label,
          cmsHint: rule.cmsHint,
          pattern: rule.pattern,
          count: 1,
          sampleUrls: [rawUrl],
          fixHint: rule.fixHint,
        });
      }
      continue;
    }

    const segments = pathname.split('/').filter(Boolean);
    const firstSeg = segments[0]?.toLowerCase() ?? '';
    const key = firstSeg ? `route-${firstSeg}` : 'homepage';
    const pattern = firstSeg ? `/${firstSeg}/*` : '/';
    const label = firstSeg
      ? `${firstSeg.charAt(0).toUpperCase() + firstSeg.slice(1).replace(/[-_]/g, ' ')} Routes`
      : 'Homepage Template';

    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
      if (existing.sampleUrls.length < 3 && !existing.sampleUrls.includes(rawUrl)) {
        existing.sampleUrls.push(rawUrl);
      }
    } else {
      buckets.set(key, {
        key,
        label,
        cmsHint: 'Generic',
        pattern,
        count: 1,
        sampleUrls: [rawUrl],
        fixHint: `Inspect the shared layout/template serving ${pattern} routes.`,
      });
    }
  }

  return Array.from(buckets.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, maxClusters);
}
