/**
 * Loading-placeholder heading detector (used both in browser readiness checks
 * and server-side HTML extraction so temporary loading animations like
 * `<h1>Loading...</h1>` are classified separately from real visible headings).
 */
export const LOADING_PLACEHOLDER_RE =
  /^(?:loading(?:\s+(?:page|content|products|catalog|data|results|store|please wait))?(?:\.{0,3}|…)?|please\s+wait(?:\.{0,3}|…)?|initializing(?:\.{0,3}|…)?|fetching(?:\s+data)?(?:\.{0,3}|…)?|just\s+a\s+moment(?:\.{0,3}|…)?)[.!\s]*$/i;

export function isLoadingPlaceholderText(text: string | null | undefined): boolean {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return true;
  return LOADING_PLACEHOLDER_RE.test(cleaned);
}

/**
 * Runs inside the browser via `page.waitForFunction`. MUST remain completely
 * self-contained (no closures referencing module-scope symbols).
 *
 * Checks:
 * 1. Main/root container has non-loading visible text.
 * 2. No active blocking `aria-busy="true"` or full-screen loading/spinner overlay.
 * 3. Any present `<h1>` is NOT purely a temporary loading placeholder (e.g. `<h1>Loading...</h1>`).
 */
export function renderedContentReady(): boolean {
  const loadingRe =
    /^(?:loading(?:\s+(?:page|content|products|catalog|data|results|store|please wait))?(?:\.{0,3}|…)?|please\s+wait(?:\.{0,3}|…)?|initializing(?:\.{0,3}|…)?|fetching(?:\s+data)?(?:\.{0,3}|…)?|just\s+a\s+moment(?:\.{0,3}|…)?)[.!\s]*$/i;

  const root = document.querySelector('main, [role="main"], #root, #app, #__next, [data-reactroot]');
  const container = (root as HTMLElement | null) || document.body;
  if (!container) return false;

  if (container.getAttribute('aria-busy') === 'true') return false;

  // Detect active full-page loading overlays or skeleton screens inside root
  const activeLoader = container.querySelector(
    '[aria-busy="true"], [data-loading="true"], .page-loader, .preloader, .loading-screen, .skeleton-loader',
  ) as HTMLElement | null;
  if (activeLoader) {
    const style = window.getComputedStyle ? window.getComputedStyle(activeLoader) : null;
    const visible =
      !style || (style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || '1') > 0.05);
    if (visible) {
      const loaderText = (activeLoader.innerText || activeLoader.textContent || '').replace(/\s+/g, ' ').trim();
      const totalText = (container.innerText || container.textContent || '').replace(/\s+/g, ' ').trim();
      if (!totalText || loadingRe.test(totalText) || (loaderText.length > 0 && totalText.length <= loaderText.length + 40)) {
        return false;
      }
    }
  }

  // Visible text prefers innerText (excludes script/style/display:none) with textContent fallback
  const visibleText = ((container as HTMLElement).innerText ?? container.textContent ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!visibleText || loadingRe.test(visibleText)) return false;

  // Reject if every visible H1 on the page is still a temporary loading placeholder!
  const h1s =
    typeof container.querySelectorAll === 'function'
      ? Array.from(container.querySelectorAll('h1'))
          .map((el) => ((el as HTMLElement).innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim())
          .filter(Boolean)
      : [];
  if (h1s.length > 0 && h1s.every((t) => loadingRe.test(t))) {
    return false;
  }

  if (
    visibleText.length < 120 &&
    /^(?:loading|please wait)\b/i.test(visibleText) &&
    !(typeof container.querySelector === 'function' && container.querySelector('form, input'))
  ) {
    return false;
  }

  return true;
}
