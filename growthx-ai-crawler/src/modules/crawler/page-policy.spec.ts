import { isHomepageUrl } from './page-policy';

describe('homepage identity across business website shapes', () => {
  it.each([
    ['https://example.com/', undefined, true],
    ['https://example.com/?utm_source=link', undefined, true],
    ['https://example.com/catalog/product', undefined, false],
    ['https://example.com/en/', 'https://www.example.com/en', true],
    ['https://example.com/en/product', 'https://example.com/en/', false],
    ['not a URL', undefined, false],
  ])('classifies %s using actual URL identity', (url, start, expected) => {
    expect(isHomepageUrl(url as string, start as string | undefined)).toBe(expected);
  });
});
