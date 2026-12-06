import { shouldEscalateToRender } from './render-escalation';

const content = '<title>Complete product information</title><body><h1>Product information</h1><p>' +
  'This complete static product description explains its specifications, installation and maintenance. '.repeat(10) + '</p>';

describe('static leaf page render admission', () => {
  it('keeps a complete page without links or scripts in the HTTP lane', () => {
    expect(shouldEscalateToRender(content + '</body>').escalate).toBe(false);
  });
  it('does not treat JSON-LD as executable navigation', () => {
    expect(shouldEscalateToRender(content + '<script type="application/ld+json">{"@type":"Product"}</script></body>').escalate).toBe(false);
  });
  it('still renders a linkless page that can create links with JavaScript', () => {
    expect(shouldEscalateToRender(content + '<script src="/navigation.js"></script></body>').reasons).toContain('NO_ANCHORS');
  });
  it('retains empty-shell and explicitly forced rendering', () => {
    expect(shouldEscalateToRender('<body><div id="app"></div></body>').escalate).toBe(true);
    expect(shouldEscalateToRender(content + '</body>', { force: true }).escalate).toBe(true);
  });
});
