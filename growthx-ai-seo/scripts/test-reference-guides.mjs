import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GUIDE_PLATFORMS, getIssueFixGuide } from '../src/lib/issue-fix-guides.ts';

const ledger = JSON.parse(readFileSync(new URL('./fixtures/accuracy-ledger.json', import.meta.url)));
const types = [null, 'MULTIPLE_TITLE_TAGS', 'PRODUCT_SCHEMA', 'MULTIPLE_META_DESCRIPTIONS', 'INCORRECT_ROBOTS', 'CONFLICTING_CANONICALS', 'DUPLICATE_CONTENT', 'ORPHAN_PAGE', 'MISSING_H1', 'MISSING_META_DESCRIPTION', 'THIN_CONTENT', 'JS_RENDER_REQUIRED', 'CANONICAL_POINTS_ELSEWHERE', 'MISSING_CANONICAL', 'SHORT_TITLE', 'NOINDEX_DETECTED', 'NOFOLLOW_META_DETECTED', 'SHORT_META_DESCRIPTION', 'LONG_TITLE'];
let checks = 0;
for (const row of ledger) {
  const url = 'https://fixture.example' + row.path;
  const summary = row.family === 11 && row.observation.startsWith('Initial')
    ? 'Initial HTML already includes core tags and links; JavaScript adds additional content after rendering.'
    : row.family === 11 ? 'Core page content was available only after JavaScript rendering on this crawl.' : row.observation;
  const guide = getIssueFixGuide({ title: row.observation, issueType: types[row.family], summary, affectedPages: [url] });
  assert.ok(guide.developerHandoff.includes(url), 'URL missing at row ' + row.row);
  for (const { id } of GUIDE_PLATFORMS) {
    assert.ok(guide.platformSteps[id].length && guide.verifySteps.length);
    if (row.family === 11) {
      assert.match(guide.platformSteps[id].join(' '), row.observation.startsWith('Initial') ? /optional/ : /missing essential content/);
      assert.match(guide.verifySteps.join(' '), /with and without JavaScript/);
    }
    checks++;
  }
}
assert.equal(checks, 880);
console.log(checks + ' guide variants checked for URL, platform steps and QA presence. Rendering instructions checked for both JS subtypes.');
