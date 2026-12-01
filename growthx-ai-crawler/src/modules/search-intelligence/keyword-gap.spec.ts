import { computeGaps, filterGapRowsByOfferings, type GapRow } from './keyword-gap.service';

describe('KeywordGapService — offering scope filtering', () => {
  const sampleRows: GapRow[] = [
    {
      keyword: 'a2 gir cow milk home delivery',
      searchVolume: 2400,
      competitorPosition: 2,
      competitorUrl: 'https://giant-rival.example/milk',
      ownPosition: null,
      ownSource: null,
      status: 'MISSING',
      intent: 'commercial',
    },
    {
      keyword: 'fresh malai paneer price',
      searchVolume: 1800,
      competitorPosition: 3,
      competitorUrl: 'https://giant-rival.example/paneer',
      ownPosition: null,
      ownSource: null,
      status: 'MISSING',
      intent: 'commercial',
    },
    {
      keyword: 'tender coconut water online',
      searchVolume: 9900,
      competitorPosition: 1,
      competitorUrl: 'https://giant-rival.example/coconut-water',
      ownPosition: null,
      ownSource: null,
      status: 'MISSING',
      intent: 'commercial',
    },
    {
      keyword: 'whole wheat sourdough bread delivery',
      searchVolume: 6400,
      competitorPosition: 2,
      competitorUrl: 'https://giant-rival.example/bread',
      ownPosition: null,
      ownSource: null,
      status: 'MISSING',
      intent: 'commercial',
    },
  ];

  it('keeps rival keywords overlapping user offerings and hides unrelated giant-catalog products', () => {
    const { inScope, outOfScopeCount } = filterGapRowsByOfferings(
      sampleRows,
      ['A2 Cow Milk', 'Buffalo Milk', 'A2 Ghee', 'Fresh Paneer', 'Curd'],
      ['farm fresh milk delivery'],
    );

    expect(inScope.map((r) => r.keyword)).toEqual([
      'a2 gir cow milk home delivery',
      'fresh malai paneer price',
    ]);
    expect(outOfScopeCount).toBe(2);
  });

  it('returns all rows untouched when no offerings have been extracted yet', () => {
    const { inScope, outOfScopeCount } = filterGapRowsByOfferings(sampleRows, [], []);
    expect(inScope).toHaveLength(4);
    expect(outOfScopeCount).toBe(0);
  });

  it('matches singular/plural offering terms cleanly', () => {
    const rows: GapRow[] = [
      {
        keyword: 'ceramic planters for balcony',
        searchVolume: 1200,
        competitorPosition: 4,
        competitorUrl: null,
        ownPosition: null,
        ownSource: null,
        status: 'MISSING',
        intent: 'commercial',
      },
      {
        keyword: 'outdoor patio umbrella',
        searchVolume: 2200,
        competitorPosition: 2,
        competitorUrl: null,
        ownPosition: null,
        ownSource: null,
        status: 'MISSING',
        intent: 'commercial',
      },
    ];
    const { inScope, outOfScopeCount } = filterGapRowsByOfferings(rows, ['Ceramic Planter']);
    expect(inScope.map((r) => r.keyword)).toEqual(['ceramic planters for balcony']);
    expect(outOfScopeCount).toBe(1);
  });

  it('still computes missing vs behind gaps accurately', () => {
    const gaps = computeGaps(
      [
        { keyword: 'a2 milk', position: 3, searchVolume: 1000, url: 'https://r.example/milk', intent: 'commercial' },
        { keyword: 'a2 ghee', position: 5, searchVolume: 500, url: 'https://r.example/ghee', intent: 'commercial' },
      ],
      [{ keyword: 'a2 ghee', position: 32, searchVolume: 500, url: 'https://me.example/ghee', intent: 'commercial' }],
      new Map(),
    );
    expect(gaps.map((g) => [g.keyword, g.status])).toEqual([
      ['a2 milk', 'MISSING'],
      ['a2 ghee', 'BEHIND'],
    ]);
  });
});
