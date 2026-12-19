import {
  buildNormalizedAiVisibilityWorkspace,
  buildVariedGscBuyerPrompt,
  classifyCitedSource,
  isOwnDomainOrBrand,
} from './ai-visibility-workspace.logic';

describe('ai-visibility-workspace.logic', () => {
  it('excludes own domain/brand from competitors, deduplicates sources, and classifies app stores/directories', () => {
    expect(isOwnDomainOrBrand('www.milquufresh.in', 'milquufresh.in', 'MilQuuFresh')).toBe(true);
    expect(isOwnDomainOrBrand('milquufresh.in', 'milquufresh.in', 'MilQuuFresh')).toBe(true);
    expect(isOwnDomainOrBrand('trulydesi.in', 'milquufresh.in', 'MilQuuFresh')).toBe(false);

    const known = new Set(['countrydelight.in', 'trulydesi.in']);
    expect(classifyCitedSource('play.google.com', 'milquufresh.in', 'MilQuuFresh', known)).toBe('APP_STORE');
    expect(classifyCitedSource('justdial.com', 'milquufresh.in', 'MilQuuFresh', known)).toBe('DIRECTORY');
    expect(classifyCitedSource('trulydesi.in', 'milquufresh.in', 'MilQuuFresh', known)).toBe('DIRECT_COMPETITOR');
    expect(classifyCitedSource('www.milquufresh.in', 'milquufresh.in', 'MilQuuFresh', known)).toBe('OWN_DOMAIN');
  });

  it('computes exact denominators excluding failed checks, separates Belapur vs Nerul coverage, and matches Action Plan strictly', () => {
    const ws = buildNormalizedAiVisibilityWorkspace({
      projectId: 'proj-1',
      domain: 'milquufresh.in',
      businessName: 'MilQuuFresh',
      offerings: ['buffalo milk', 'cow milk'],
      serviceAreas: ['CBD Belapur', 'Nerul'],
      settings: {
        targetCountry: 'IN',
        targetCity: null,
        targetLanguages: ['en'],
        enabledModels: ['GEMINI', 'OPENAI', 'PERPLEXITY'],
      },
      scan: { id: 'scan-1', status: 'PARTIAL', scanDate: '2026-12-19' },
      prompts: [
        {
          id: 'p-1',
          text: 'Is Buffalo Milk available for daily delivery in CBD Belapur?',
          category: 'Local Search Intent',
          language: 'en',
        },
      ],
      responses: [
        {
          id: 'r-1',
          promptId: 'p-1',
          promptText: 'Is Buffalo Milk available for daily delivery in CBD Belapur?',
          provider: 'PERPLEXITY',
          model: 'sonar',
          status: 'COMPLETED',
          language: 'en',
          location: 'CBD Belapur',
          locationSupported: true,
          rawResponse: 'MilQuuFresh offers buffalo milk, while Truly Desi delivers daily in CBD Belapur.',
          createdAt: '2026-12-19T07:02:22Z',
          analysis: { brandMentioned: true, recommended: false, shortlisted: false, finalChoice: false },
          citations: [
            { url: 'https://www.milquufresh.in/product/pure-buffalo-milk', domain: 'www.milquufresh.in', title: 'Buffalo Milk', brandMentioned: false },
            { url: 'https://play.google.com/store/apps/details?id=com.countrydelight', domain: 'play.google.com', title: 'Play Store', brandMentioned: false },
          ],
          mentions: [
            { brandName: 'milquufresh.in', isCustomer: false, recommended: false, shortlisted: false, finalChoice: false },
            { brandName: 'Truly Desi', isCustomer: false, recommended: true, shortlisted: true, finalChoice: false },
          ],
        },
        {
          id: 'r-2',
          promptId: 'p-1',
          promptText: 'Is Buffalo Milk available for daily delivery in CBD Belapur?',
          provider: 'GEMINI',
          model: 'gemini-2.5-flash-lite',
          status: 'COMPLETED',
          language: 'en',
          location: 'CBD Belapur',
          locationSupported: true,
          rawResponse: 'General dairy options exist.',
          createdAt: '2026-12-19T07:02:25Z',
          analysis: { brandMentioned: false, recommended: false, shortlisted: false, finalChoice: false },
          citations: [],
          mentions: [],
        },
        {
          id: 'r-err',
          promptId: 'p-1',
          promptText: 'Is Buffalo Milk available for daily delivery in CBD Belapur?',
          provider: 'OPENAI',
          model: 'gpt-4o',
          status: 'ERROR',
          language: 'en',
          location: null,
          locationSupported: false,
          rawResponse: null,
          createdAt: '2026-12-19T07:02:26Z',
          analysis: null,
          citations: [],
          mentions: [],
        },
      ],
      knownCompetitors: [
        { domain: 'trulydesi.in', label: 'Truly Desi', crawlDate: '2026-12-18', coverageState: 'READABLE', pages: [{ url: 'https://trulydesi.in/buffalo-milk', title: 'Buffalo Milk' }] },
      ],
      ownPages: [
        { url: 'https://milquufresh.in/product/pure-buffalo-milk', title: 'Pure Buffalo Milk', statusCode: 200, crawlDate: '2026-12-15' },
      ],
      gscQueries: [
        { query: 'buffalo milk belapur', clicks: 3, impressions: 90, position: 8.2, dateRange: '2026-11-21 to 2026-12-18' },
      ],
      ga4: {
        state: 'MEASURED',
        aiSessions: 20,
        dateRange: '2026-11-21 to 2026-12-18',
        byEngine: [{ engine: 'ChatGPT', sessions: 20 }],
        landingPages: [{ pagePath: '/product/pure-buffalo-milk', sessions: 12, keyEvents: 0, dateRange: '2026-11-21 to 2026-12-18' }],
      },
      actionPlanItems: [
        {
          id: 'ap-unrelated',
          title: '16 pages have more than one title tag',
          status: 'OPEN',
          priority: 'HIGH',
          targetUrl: '/blog/cow-vs-buffalo-milk',
          description: 'Duplicate title tags on blog.',
        },
        {
          id: 'ap-belapur',
          title: 'Clarify buffalo milk availability in CBD Belapur',
          status: 'OPEN',
          priority: 'HIGH',
          targetUrl: '/product/pure-buffalo-milk',
          description: 'Update buffalo milk stock and CBD Belapur delivery timing.',
        },
      ],
    });

    // Denominator excludes ERROR check (2 non-error answers, 1 failed)
    expect(ws.results.measuredAnswers).toBe(2);
    expect(ws.results.failedAnswers).toBe(1);
    expect(ws.results.cited).toEqual({ count: 1, denominator: 2, ratePct: 50 });
    expect(ws.results.mentioned).toEqual({ count: 1, denominator: 2, ratePct: 50 });
    expect(ws.results.recommended).toEqual({ count: 0, denominator: 2, ratePct: 0 });
    expect(ws.results.competitorsRecommended).toEqual({ count: 1, denominator: 2, ratePct: 50 });
    expect(ws.results.surfaces.googleAiOverview.state).toBe('NOT_MEASURED');
    expect(ws.results.surfaces.gemini.state).toBe('API_SYNTHESIS_ONLY');
    expect(ws.scanSetup.cityTargetingMissing).toBe(true);

    // Product x Location matrix: CBD Belapur measured, Nerul MUST be NOT_MEASURED
    const belapurBuffalo = ws.coverage.productLocationMatrix.find(
      (c) => c.product === 'buffalo milk' && c.location === 'CBD Belapur',
    );
    const nerulBuffalo = ws.coverage.productLocationMatrix.find(
      (c) => c.product === 'buffalo milk' && c.location === 'Nerul',
    );
    expect(belapurBuffalo?.state).toBe('MEASURED');
    expect(nerulBuffalo?.state).toBe('NOT_MEASURED');

    // Gap tasks: own domain milquufresh.in NEVER appears; Play Store gets LISTING_VERIFICATION
    expect(ws.gapTasks.some((t) => t.competitorName.toLowerCase().includes('milquufresh'))).toBe(false);
    const playStoreTask = ws.gapTasks.find((t) => t.competitorDomain === 'play.google.com');
    expect(playStoreTask?.sourceType).toBe('APP_STORE');
    expect(playStoreTask?.actionKind).toBe('LISTING_VERIFICATION');

    // Opportunity Action Plan matching: matches ap-belapur, NOT ap-unrelated
    expect(ws.opportunities[0]?.matchingActionPlanItem?.id).toBe('ap-belapur');
  });

  it('generates varied GSC-grounded buyer prompts instead of repeating one generic template', () => {
    const q1 = buildVariedGscBuyerPrompt('a2 cow milk price mumbai', 0, {
      offerings: ['cow milk'],
      serviceAreas: ['Mumbai'],
    });
    const q2 = buildVariedGscBuyerPrompt('milk subscription nerul', 1, {
      offerings: ['buffalo milk'],
      serviceAreas: ['Nerul'],
    });
    const q3 = buildVariedGscBuyerPrompt('morning milk delivery panvel', 2, {
      offerings: ['cow milk'],
      serviceAreas: ['Panvel'],
    });
    const q4 = buildVariedGscBuyerPrompt('pure buffalo milk', 3, {
      offerings: ['buffalo milk'],
      serviceAreas: ['Belapur'],
    });

    const prompts = [q1.suggestedPrompt, q2.suggestedPrompt, q3.suggestedPrompt, q4.suggestedPrompt];
    for (const p of prompts) {
      expect(p).not.toMatch(/^What are the best options for/i);
    }
    expect(new Set(prompts).size).toBe(4);
    expect(q1.intent).toBe('PRICE');
    expect(q2.intent).toBe('SUBSCRIPTION');
    expect(q3.intent).toBe('DELIVERY_TIME');
  });

  it('matches parenthetical offerings (Fresh Cow Milk (Pouch) x Navi Mumbai) and prioritizes cited competitor URL over less relevant crawled page', () => {
    const ws = buildNormalizedAiVisibilityWorkspace({
      projectId: 'proj-mq',
      domain: 'milquufresh.in',
      businessName: 'MilQuuFresh',
      offerings: ['Fresh Cow Milk (Pouch)', 'Buffalo Milk'],
      serviceAreas: ['Navi Mumbai', 'CBD Belapur'],
      settings: {
        targetCountry: 'IN',
        targetCity: null,
        targetLanguages: ['en'],
        enabledModels: ['GEMINI', 'OPENAI', 'PERPLEXITY'],
      },
      scan: { id: 'scan-mq', status: 'PARTIAL', scanDate: '2026-12-19' },
      prompts: [],
      responses: [
        {
          id: 'r-pouch',
          promptId: 'p-pouch',
          promptText: 'Is fresh cow milk pouch delivery available in Navi Mumbai?',
          provider: 'ANTHROPIC',
          model: 'claude-3-5-sonnet',
          status: 'COMPLETED',
          language: 'en',
          location: null,
          locationSupported: null,
          rawResponse: 'Available in Navi Mumbai.',
          createdAt: '2026-12-19T07:02:22Z',
          analysis: { brandMentioned: true, recommended: false, shortlisted: false, finalChoice: false },
          citations: [],
          mentions: [],
        },
        {
          id: 'r-belapur',
          promptId: 'p-belapur',
          promptText: 'Is Buffalo Milk available for daily delivery in CBD Belapur?',
          provider: 'PERPLEXITY',
          model: 'sonar',
          status: 'COMPLETED',
          language: 'en',
          location: 'CBD Belapur',
          locationSupported: true,
          rawResponse: 'Truly Desi delivers buffalo milk in CBD Belapur.',
          createdAt: '2026-12-19T07:02:22Z',
          analysis: { brandMentioned: true, recommended: false, shortlisted: false, finalChoice: false },
          citations: [
            { url: 'https://milquufresh.in/product/pure-buffalo-milk', domain: 'milquufresh.in', title: 'Buffalo Milk', brandMentioned: true },
            { url: 'https://www.trulydesi.in/pages/milk-delivery-in-belapur', domain: 'trulydesi.in', title: 'Truly Desi Belapur', brandMentioned: false },
          ],
          mentions: [
            { brandName: 'Truly Desi', isCustomer: false, recommended: false, shortlisted: false, finalChoice: false },
            { brandName: 'Country Delight', isCustomer: false, recommended: false, shortlisted: false, finalChoice: false },
          ],
        },
      ],
      knownCompetitors: [
        { domain: 'trulydesi.in', label: 'Truly Desi', crawlDate: null, coverageState: 'NOT_CRAWLED', pages: [] },
        {
          domain: 'countrydelight.in',
          label: 'Country Delight',
          crawlDate: '2026-12-19',
          coverageState: 'READABLE',
          pages: [{ url: 'https://countrydelight.in/products/low-malai-buffalo-milk', title: 'Low Cream Buffalo Milk' }],
        },
      ],
      ownPages: [],
      gscQueries: [],
      ga4: { state: 'DATA_UNAVAILABLE', aiSessions: 0, dateRange: null, byEngine: [], landingPages: [] },
      actionPlanItems: [],
    });

    // 1. Fresh Cow Milk (Pouch) x Navi Mumbai MUST be MEASURED
    const pouchNavi = ws.coverage.productLocationMatrix.find(
      (c) => c.product === 'Fresh Cow Milk (Pouch)' && c.location === 'Navi Mumbai',
    );
    expect(pouchNavi?.state).toBe('MEASURED');

    // 2. Measured engines includes Claude even if settings.enabledModels only had GEMINI, OPENAI, PERPLEXITY
    expect(ws.results.measuredEngines).toContain('Claude');
    expect(ws.results.scanStatus).toBe('COMPLETE');

    // 3. Belapur buffalo opportunity shows citedUrl even when ownPages is empty, AND picks Truly Desi cited URL (not Country Delight!)
    const belapurOpp = ws.opportunities.find((o) => o.id === 'r-belapur');
    expect(belapurOpp?.relevantOwnPage?.citedUrl).toBe('https://milquufresh.in/product/pure-buffalo-milk');
    expect(belapurOpp?.relevantOwnPage?.crawlStatus).toBe('NOT_CRAWLED');
    expect(belapurOpp?.relevantCompetitorPage?.competitorDomain).toBe('trulydesi.in');
    expect(belapurOpp?.relevantCompetitorPage?.coverageState).toBe('CITED_NOT_CRAWLED');
  });

  it('reclassifies source-URL-only answers as CITED_ONLY, rejects cow-milk page for buffalo-milk gap, and reports COMPLETE when all runs finished', () => {
    const ws = buildNormalizedAiVisibilityWorkspace({
      projectId: 'proj-mq2',
      domain: 'milquufresh.in',
      businessName: 'MilQuuFresh',
      offerings: ['Buffalo Milk', 'A2 Gir Cow Milk'],
      serviceAreas: ['CBD Belapur', 'Panvel'],
      settings: {
        targetCountry: 'IN',
        targetCity: null,
        targetLanguages: ['en'],
        enabledModels: ['GEMINI', 'OPENAI', 'PERPLEXITY'],
      },
      scan: {
        id: 'scan-2',
        status: 'PARTIAL',
        scanDate: '2026-12-19',
        runs: [
          { provider: 'GEMINI', status: 'COMPLETED' },
          { provider: 'OPENAI', status: 'COMPLETED' },
          { provider: 'ANTHROPIC', status: 'COMPLETED' },
          { provider: 'PERPLEXITY', status: 'COMPLETED' },
        ],
      },
      prompts: [],
      responses: [
        {
          id: 'r-q8',
          promptId: 'p-q8',
          promptText: 'Are there subscription discounts for Buffalo Milk in CBD Belapur?',
          provider: 'PERPLEXITY',
          model: 'sonar',
          status: 'COMPLETED',
          language: 'en',
          location: 'CBD Belapur',
          locationSupported: true,
          rawResponse:
            'Truly Desi offers a Buffalo Milk Trial Pack in Belapur, and Country Delight offers VIP membership.\n\nSources:\n- https://milquufresh.in/',
          createdAt: '2026-12-19T07:05:11Z',
          // Even if stored analysis mistakenly set brandMentioned: true from the Sources URL, narrative check must set mentioned: false
          analysis: { brandMentioned: true, recommended: false, shortlisted: false, finalChoice: false },
          citations: [
            { url: 'https://milquufresh.in/', domain: 'milquufresh.in', title: 'MilQuuFresh', brandMentioned: true },
          ],
          mentions: [{ brandName: 'Truly Desi', isCustomer: false, recommended: false, shortlisted: false, finalChoice: false }],
        },
        {
          id: 'r-q8-gem',
          promptId: 'p-q8',
          promptText: 'Are there subscription discounts for Buffalo Milk in CBD Belapur?',
          provider: 'GEMINI',
          model: 'gemini-2.5-flash-lite',
          status: 'COMPLETED',
          language: 'en',
          location: 'CBD Belapur',
          locationSupported: true,
          rawResponse: 'No brand named.',
          createdAt: '2026-12-19T07:05:12Z',
          analysis: { brandMentioned: false, recommended: false, shortlisted: false, finalChoice: false },
          citations: [],
          mentions: [],
        },
      ],
      knownCompetitors: [],
      ownPages: [
        { url: 'https://milquufresh.in/fresh-cow-milk-belapur', title: 'Fresh Cow Milk Delivery in CBD Belapur', statusCode: 200, crawlDate: '2026-12-15' },
      ],
      gscQueries: [],
      ga4: { state: 'MEASURED', aiSessions: 20, dateRange: '2026-11-21 to 2026-12-19', byEngine: [{ engine: 'ChatGPT', sessions: 20 }], landingPages: [] },
      actionPlanItems: [],
    });

    // Scan status is COMPLETE when all runs completed & 0 failed
    expect(ws.results.scanStatus).toBe('COMPLETE');
    expect(ws.results.scanStatusExplanation).toBeNull();

    // Mention vs citation: Perplexity-q8 has cited=true, mentioned=false -> CITED_ONLY
    expect(ws.results.cited).toEqual({ count: 1, denominator: 2, ratePct: 50 });
    expect(ws.results.mentioned).toEqual({ count: 0, denominator: 2, ratePct: 0 });
    const q8Ev = ws.evidence.find((e) => e.responseId === 'r-q8');
    expect(q8Ev?.observedOutcome).toBe('CITED_ONLY');
    expect(q8Ev?.ownOutcome.cited).toBe(true);
    expect(q8Ev?.ownOutcome.mentioned).toBe(false);

    // Page validation: /fresh-cow-milk-belapur MUST NOT be selected for Buffalo Milk!
    const q8Opp = ws.opportunities.find((o) => o.id === 'r-q8');
    expect(q8Opp?.relevantOwnPage?.url).not.toContain('fresh-cow-milk-belapur');
    expect(q8Opp?.recommendedAction.summary).not.toContain('Fresh Cow Milk');
    expect(q8Opp?.otherEngineCount).toBe(1);
    expect(q8Opp?.distinctPromptCount).toBe(1);
  });
});
