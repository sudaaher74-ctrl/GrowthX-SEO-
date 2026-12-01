import { AdvantagePage, computeAdvantages } from './rival-advantages';

const page = (over: Partial<AdvantagePage>): AdvantagePage => ({
  url: 'https://example.com/',
  title: 'Example',
  pageType: 'PRODUCT',
  wordCount: 600,
  h2: [],
  h3: [],
  schemaTypes: [],
  ...over,
});

describe('computeAdvantages — Offering-Scoped Competitor Filtering', () => {
  const smallBrandPages: AdvantagePage[] = [
    page({ url: 'https://milquu.in/a2-cow-milk', title: 'A2 Cow Milk Delivery' }),
    page({ url: 'https://milquu.in/gir-cow-ghee', title: 'Pure Gir Cow Ghee' }),
  ];

  const giantRivalPages: AdvantagePage[] = [
    page({ url: 'https://giant.in/a2-cow-milk', title: 'A2 Cow Milk Delivery', wordCount: 900 }),
    page({
      url: 'https://giant.in/blog/a2-cow-milk-benefits',
      title: 'Top 10 A2 Cow Milk Benefits for Families',
      pageType: 'BLOG',
      wordCount: 1500,
      h2: ['Is A2 Cow Milk easier to digest?'],
    }),
    page({
      url: 'https://giant.in/paneer-fresh',
      title: 'Fresh Malai Paneer Online',
      pageType: 'PRODUCT',
      wordCount: 800,
    }),
    page({
      url: 'https://giant.in/locations/kharghar',
      title: 'Morning Delivery in Kharghar',
      pageType: 'LOCATION',
      wordCount: 700,
    }),
    // Out-of-scope catalog items the small brand does NOT sell:
    page({
      url: 'https://giant.in/brown-bread',
      title: 'Whole Wheat Brown Bread Loaf',
      pageType: 'PRODUCT',
      wordCount: 1800,
      h2: ['How long does brown bread stay fresh?'],
    }),
    page({
      url: 'https://giant.in/farm-eggs',
      title: 'Protein Rich Farm Eggs 12 Pack',
      pageType: 'PRODUCT',
      wordCount: 1600,
    }),
    page({
      url: 'https://giant.in/tender-coconut-water',
      title: 'Fresh Tender Coconut Water',
      pageType: 'PRODUCT',
      wordCount: 1400,
    }),
  ];

  it('filters out unrelated giant rival SKUs by default (in_scope) while keeping matching offerings and target area pages', () => {
    const res = computeAdvantages(smallBrandPages, giantRivalPages, {
      offerings: ['A2 Cow Milk', 'Gir Cow Ghee', 'Fresh Paneer'],
      serviceAreas: ['Navi Mumbai', 'Kharghar'],
      mode: 'in_scope',
    });

    const missingTitles = res.missingTopics.map((t) => t.title);
    expect(missingTitles).toContain('Top 10 A2 Cow Milk Benefits for Families');
    expect(missingTitles).toContain('Fresh Malai Paneer Online');
    expect(missingTitles).toContain('Morning Delivery in Kharghar');

    // Out-of-catalog products are separated cleanly, NEVER polluting missingTopics
    expect(missingTitles).not.toContain('Whole Wheat Brown Bread Loaf');
    expect(missingTitles).not.toContain('Protein Rich Farm Eggs 12 Pack');
    expect(missingTitles).not.toContain('Fresh Tender Coconut Water');

    expect(res.outOfScopeTotal).toBe(3);
    expect(res.scopeSummary).toMatchObject({
      mode: 'in_scope',
      inScopeCount: 3,
      outOfScopeFilteredCount: 3,
    });
    // Scoped rival questions also exclude out-of-scope bread FAQs
    expect(res.questions.theirs).toContain('Is A2 Cow Milk easier to digest?');
    expect(res.questions.theirs).not.toContain('How long does brown bread stay fresh?');
  });

  it('includes the full rival catalog when mode is explicitly switched to all', () => {
    const res = computeAdvantages(smallBrandPages, giantRivalPages, {
      offerings: ['A2 Cow Milk', 'Gir Cow Ghee', 'Fresh Paneer'],
      serviceAreas: ['Navi Mumbai', 'Kharghar'],
      mode: 'all',
    });

    expect(res.missingTopicsTotal).toBe(6);
    expect(res.outOfScopeTotal).toBeUndefined();
    expect(res.missingTopics.map((t) => t.title)).toContain('Whole Wheat Brown Bread Loaf');
  });
});
