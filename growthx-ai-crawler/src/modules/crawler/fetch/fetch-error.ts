/**
 * Why a fetch did not produce a page.
 *
 * The crawler used to have no way to say this. A DNS failure, a TLS handshake
 * rejection, our own proxy refusing the request and the origin genuinely
 * answering 403 all arrived at the page row as a bare `statusCode`, so a fault
 * on our side was written down as a fact about the customer's site — and then
 * every content rule fired against the empty body it left behind.
 *
 * `upstreamStatus` is only ever set when an origin actually answered with one.
 * `ourStatus` is the number we would have to invent to express the failure, and
 * exists so nothing downstream has to invent it silently.
 */
export type FetchErrorKind = 'dns' | 'tls' | 'timeout' | 'proxy' | 'http' | 'ssrf' | 'unknown';

export type FetchFailureCode =
  | 'DNS_ERROR'
  | 'TLS_ERROR'
  | 'CONNECT_TIMEOUT'
  | 'READ_TIMEOUT'
  | 'CONNECTION_RESET'
  | 'CRAWLER_CANCELLED'
  | 'HTTP_4XX'
  | 'HTTP_5XX'
  | 'BLOCKED_CHALLENGE';

export class FetchError extends Error {
  constructor(
    readonly kind: FetchErrorKind,
    message: string,
    readonly upstreamStatus?: number,
    readonly ourStatus?: number,
    readonly failureCode?: FetchFailureCode,
  ) {
    super(message);
    this.name = 'FetchError';
  }

  /** A human-readable line the UI can show without translating anything. */
  get label(): string {
    switch (this.kind) {
      case 'dns':
        return 'Hostname could not be resolved';
      case 'tls':
        return 'TLS handshake failed';
      case 'timeout':
        return 'Request timed out';
      case 'proxy':
        return 'Our network could not reach the site';
      case 'ssrf':
        return 'Refused: internal or reserved address';
      case 'http':
        return `Origin answered HTTP ${this.upstreamStatus}`;
      default:
        return this.message;
    }
  }
}

/**
 * Classifies a thrown transport error into a kind.
 *
 * Deliberately conservative: anything unrecognised is `unknown`, never `http`.
 * `http` means an origin answered, and claiming that when we do not know is the
 * whole defect this type exists to prevent.
 */
export function classifyTransportError(err: unknown): FetchError {
  const e = err as { message?: string; cause?: { code?: string; message?: string }; code?: string; name?: string };
  const code = e?.cause?.code || e?.code || '';
  const message = e?.cause?.message || e?.message || String(err);
  const haystack = `${code} ${message}`.toUpperCase();

  // First: the SSRF guard's refusal mentions a hostname and would otherwise be
  // read by the DNS arm below as a lookup failure.
  if (code === 'ESSRF' || e?.name === 'SsrfBlockedError') {
    return new FetchError('ssrf', message);
  }

  // ERR_CANCELED and CanceledError are counted as timeouts because the only
  // AbortSignal the crawler attaches to a request is its own wall-clock
  // deadline; nothing else cancels one. Without this arm, a request killed by
  // that deadline is classified 'unknown' and loses the one useful thing we
  // knew about it.
  if (e?.name === 'AbortError' || e?.name === 'CanceledError' || /ERR_CANCELED|\bCANCELED\b/.test(haystack)) {
    return new FetchError('timeout', message, undefined, 504, 'CRAWLER_CANCELLED');
  }
  if (/UND_ERR_CONNECT_TIMEOUT|CONNECT_TIMEOUT/.test(haystack)) {
    return new FetchError('timeout', message, undefined, 504, 'CONNECT_TIMEOUT');
  }
  if (
    e?.name === 'TimeoutError' ||
    /TIMEOUT|ETIMEDOUT|UND_ERR_HEADERS_TIMEOUT|UND_ERR_BODY_TIMEOUT/.test(haystack)
  ) {
    return new FetchError('timeout', message, undefined, 504, 'READ_TIMEOUT');
  }
  if (/\bENOTFOUND\b|\bEAI_AGAIN\b|\bEAI_NONAME\b/.test(haystack)) {
    return new FetchError('dns', message, undefined, 523, 'DNS_ERROR');
  }
  if (/CERT|TLS|SSL|ERR_TLS|EPROTO|HANDSHAKE|SELF_SIGNED/.test(haystack)) {
    return new FetchError('tls', message, undefined, 525, 'TLS_ERROR');
  }
  if (/ECONNRESET|EPIPE|SOCKET/.test(haystack)) {
    return new FetchError('proxy', message, undefined, 502, 'CONNECTION_RESET');
  }
  if (/PROXY|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH/.test(haystack)) {
    return new FetchError('proxy', message, undefined, 502, 'CONNECTION_RESET');
  }
  return new FetchError('unknown', message, undefined, 520, 'CONNECTION_RESET');
}
