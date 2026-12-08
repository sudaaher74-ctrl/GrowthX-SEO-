import { clusterUrlsByTemplate } from './template-cluster.util';

describe('clusterUrlsByTemplate', () => {
  it('groups Shopify URLs into Product, Collection, Blog Article, and Page templates', () => {
    const clusters = clusterUrlsByTemplate([
      'https://biancahome.com/',
      'https://biancahome.com/products/cotton-sheet-set',
      'https://biancahome.com/products/linen-duvet-cover',
      'https://biancahome.com/products/silk-pillowcase',
      'https://biancahome.com/collections/bedding',
      'https://biancahome.com/collections/towels',
      'https://biancahome.com/blogs/journal/thread-count-guide',
      'https://biancahome.com/pages/about-us',
    ]);

    expect(clusters[0]).toMatchObject({
      key: 'shopify-product',
      label: 'Product Template',
      cmsHint: 'Shopify',
      pattern: '/products/*',
      count: 3,
    });
    expect(clusters[1]).toMatchObject({
      key: 'shopify-collection',
      label: 'Collection Template',
      cmsHint: 'Shopify',
      pattern: '/collections/*',
      count: 2,
    });
    expect(clusters.some((c) => c.key === 'shopify-blog-article' && c.count === 1)).toBe(true);
    expect(clusters.some((c) => c.key === 'shopify-pages' && c.count === 1)).toBe(true);
    expect(clusters.some((c) => c.key === 'homepage' && c.count === 1)).toBe(true);
  });

  it('groups WordPress/WooCommerce and generic route prefixes cleanly', () => {
    const clusters = clusterUrlsByTemplate([
      'https://example.com/category/seo',
      'https://example.com/category/content',
      'https://example.com/services/audit',
      'https://example.com/services/migration',
      'https://example.com/services/consulting',
    ]);

    expect(clusters[0]).toMatchObject({
      key: 'route-services',
      label: 'Services Routes',
      pattern: '/services/*',
      count: 3,
    });
    expect(clusters[1]).toMatchObject({
      key: 'wp-category',
      label: 'WordPress Category Archive',
      cmsHint: 'WordPress / WooCommerce',
      count: 2,
    });
  });
});
