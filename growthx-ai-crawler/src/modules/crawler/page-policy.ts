import { canonicalUrl } from './canonical-url';

/** Discovery depth is not homepage identity. Also support business sites
 * intentionally audited from a language or application landing path. */
export function isHomepageUrl(url: string, startUrl?: string): boolean {
  try {
    return new URL(url).pathname === '/' || Boolean(startUrl && canonicalUrl(url) === canonicalUrl(startUrl));
  } catch { return false; }
}
