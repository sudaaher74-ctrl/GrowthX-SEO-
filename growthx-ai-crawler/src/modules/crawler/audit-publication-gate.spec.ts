import { auditPublicationGate } from './audit-publication-gate';
const base = { crawlStatus: 'COMPLETED', discoveredUrls: ['https://example.test/', 'https://example.test/about'], analysedFinalUrls: ['https://example.test/', 'https://example.test/about'], homepageAnalysed: true, failedNavigationUrls: [] };
describe('publication evidence', () => {
  it('publishes the AIVA 35 discovered / 35 attempted / 35 analysed case', () => {
    const urls = ['https://aiva.test/', ...Array.from({length: 34}, (_, i) => `https://aiva.test/page-${i}`)];
    expect(auditPublicationGate({ ...base, discoveredUrls: urls, analysedFinalUrls: urls, homepageAnalysed: true })).toMatchObject({
      canPublishScore: true, coverage: 1, missingUrls: [],
    });
  });
  it('allows completed coverage', () => expect(auditPublicationGate(base).canPublishScore).toBe(true));
  it.each(['RUNNING','FAILED','PENDING'])('rejects %s', crawlStatus => expect(auditPublicationGate({...base,crawlStatus}).canPublishScore).toBe(false));
  it('names missing pages and rejects insufficient coverage', () => expect(auditPublicationGate({...base,analysedFinalUrls:['https://example.test/']})).toMatchObject({canPublishScore:false,missingUrls:['https://example.test/about']}));
  it('requires homepage and navigation success', () => {
    expect(auditPublicationGate({...base,homepageAnalysed:false}).canPublishScore).toBe(false);
    expect(auditPublicationGate({...base,failedNavigationUrls:['https://example.test/about']}).canPublishScore).toBe(false);
  });
});

it('counts a successfully analysed redirect destination once', () => {
  expect(auditPublicationGate({...base, discoveredUrls:['https://example.test/old','https://example.test/about'], analysedFinalUrls:['https://example.test/about'], redirects:[{sourceUrl:'https://example.test/old',finalUrl:'https://example.test/about'}]})).toMatchObject({coverage:1,canPublishScore:true});
});

it('withholds rather than crashes on invalid stored URL evidence', () => {
 expect(auditPublicationGate({...base,discoveredUrls:['invalid']})).toMatchObject({canPublishScore:false,reasons:expect.arrayContaining(['Stored URL evidence is invalid'])});
});
