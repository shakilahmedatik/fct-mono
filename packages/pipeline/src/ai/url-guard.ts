// =============================================================================
// Outbound URL Guard — SSRF protection for server-side fetches
// =============================================================================
//
// Every URL that the server dereferences on behalf of a request is a
// server-side request forgery (SSRF) primitive unless the destination is
// constrained. The same rules are applied to every adapter that fetches a
// caller-supplied URL (LLM provider base URL, RSS feed URL):
//
//   * only `http:` and `https:` are allowed;
//   * loopback, private, link-local, CGNAT and cloud-metadata destinations are
//     rejected;
//   * an explicit allowlist (environment variable) can permit a specific host.
//
// The guard lives in one place so that every adapter enforces the same rules.
// It is also the only sanctioned way to make an outbound request: use
// `safeFetch`, which re-validates every redirect hop through the same rules.
// =============================================================================

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const ALLOWED_SCHEMES = new Set(["http:", "https:"]);

/** Host names that must never be reached by the server. */
const BLOCKED_HOST_PATTERNS: RegExp[] = [
  /^localhost$/i,
  /\.localhost$/i,
  /^127\./,
  /^0\.0\.0\.0$/,
  /^10\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^169\.254\./,
  // Carrier-grade NAT (100.64.0.0/10)
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  // Benchmarking range (198.18.0.0/15)
  /^198\.(1[89])\./,
  /^metadata$/i,
  /^metadata\./i,
  /\.internal$/i,
  /\.local$/i,
];

/**
 * IPv4 ranges that must never be reached by the server, as `[network, prefix]`
 * pairs. Matching is numeric, so obfuscated literals that survive `new URL()`
 * normalisation (`http://0/`, `http://2130706433/`) cannot slip through.
 */
const BLOCKED_IPV4_RANGES: ReadonlyArray<readonly [string, number]> = [
  ["0.0.0.0", 8], // "this network" / unspecified
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, including 169.254.169.254 metadata
  ["172.16.0.0", 12],
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // TEST-NET-1
  ["192.88.99.0", 24], // 6to4 relay anycast
  ["192.168.0.0", 16],
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // TEST-NET-2
  ["203.0.113.0", 24], // TEST-NET-3
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, includes 255.255.255.255
];

/**
 * IPv6 prefixes that embed an IPv4 address in their low-order bits. A host
 * written in one of these forms reaches the embedded IPv4 destination even
 * though no IPv4 literal is visible in the URL, so the embedded address has
 * to be extracted and run through the IPv4 blocklist.
 *
 * Note that `::ffff:169.254.169.254` normalises to `::ffff:a9fe:a9fe`: the
 * address never appears in dotted-quad form in `url.hostname`.
 */
const IPV4_EMBEDDING_PREFIXES: ReadonlyArray<{
  /** Prefix hextets, most significant first. */
  prefix: readonly number[];
  /** Index of the first hextet of the embedded IPv4 address. */
  offset: number;
}> = [
  // IPv4-mapped ::ffff:a.b.c.d
  { prefix: [0, 0, 0, 0, 0, 0xffff], offset: 6 },
  // IPv4-translated ::ffff:0:a.b.c.d (RFC 2765 ::ffff:0:0/96)
  { prefix: [0, 0, 0, 0, 0xffff, 0], offset: 6 },
  // IPv4-compatible ::a.b.c.d
  { prefix: [0, 0, 0, 0, 0, 0], offset: 6 },
  // NAT64 well-known prefix 64:ff9b::/96
  { prefix: [0x0064, 0xff9b, 0, 0, 0, 0], offset: 6 },
  // NAT64 local-use prefix 64:ff9b:1::/48 (RFC 8215), IPv4 still in the last 32 bits
  { prefix: [0x0064, 0xff9b, 0x0001], offset: 6 },
  // 6to4 2002::/16
  { prefix: [0x2002], offset: 1 },
];

/** Maximum number of redirect hops `safeFetch` follows. */
export const MAX_SAFE_FETCH_REDIRECTS = 5;

export interface UrlGuardOptions {
  /** Environment variable holding the comma separated host allowlist. */
  allowlistEnvVar: string;
  /** Human readable description used in error messages. */
  context: string;
  /**
   * When set, a URL that is byte-for-byte identical to the value of this
   * environment variable is accepted even when it points at a loopback
   * address. A locally hosted model is a legitimate deployment, and the value
   * is trusted because it comes from the server's own environment rather than
   * from a request.
   */
  configuredUrlEnvVar?: string;
}

export function normalizeHost(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, "").toLowerCase();
}

function parseIPv4(host: string): number | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;

  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value >>> 0;
}

function ipv4ToString(value: number): string {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff].join(
    ".",
  );
}

/**
 * Expand an IPv6 literal into its eight 16-bit hextets.
 * Returns `null` when the input is not a valid IPv6 literal.
 */
export function parseIPv6(host: string): number[] | null {
  if (isIP(host) !== 6) return null;

  const doubleColon = host.indexOf("::");
  if (doubleColon !== host.lastIndexOf("::")) return null;

  const headText = doubleColon === -1 ? host : host.slice(0, doubleColon);
  const tailText = doubleColon === -1 ? null : host.slice(doubleColon + 2);

  const parseGroups = (text: string): number[] | null => {
    if (text === "") return [];
    const groups: number[] = [];
    const parts = text.split(":");
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      // A dotted-quad may only appear as the final 32 bits.
      if (part.includes(".")) {
        if (i !== parts.length - 1) return null;
        const v4 = parseIPv4(part);
        if (v4 === null) return null;
        groups.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
        continue;
      }
      if (!/^[0-9a-f]{1,4}$/i.test(part)) return null;
      groups.push(Number.parseInt(part, 16));
    }
    return groups;
  };

  const head = parseGroups(headText);
  if (head === null) return null;

  if (tailText === null) {
    return head.length === 8 ? head : null;
  }

  const tail = parseGroups(tailText);
  if (tail === null) return null;
  // `::` must stand for at least one zero hextet.
  if (head.length + tail.length > 7) return null;

  const zeros = Array.from({ length: 8 - head.length - tail.length }, () => 0);
  return [...head, ...zeros, ...tail];
}

function matchesPrefix(words: readonly number[], prefix: readonly number[]): boolean {
  if (words.length < prefix.length) return false;
  return prefix.every((hextet, index) => words[index] === hextet);
}

/**
 * Extract the IPv4 address embedded in an IPv6 literal (IPv4-mapped,
 * IPv4-translated, IPv4-compatible, NAT64 and 6to4 forms), or `null` when the
 * address does not embed one.
 */
export function extractEmbeddedIPv4(host: string): string | null {
  const words = parseIPv6(host);
  if (!words) return null;

  for (const { prefix, offset } of IPV4_EMBEDDING_PREFIXES) {
    if (!matchesPrefix(words, prefix)) continue;
    if (offset + 2 > words.length) continue;
    const high = words[offset];
    const low = words[offset + 1];
    if (high === undefined || low === undefined) continue;
    return ipv4ToString(((high << 16) >>> 0) + low);
  }
  return null;
}

function isBlockedIPv4(host: string): boolean {
  const value = parseIPv4(host);
  // A host that only looks like an IPv4 literal but does not parse is
  // rejected rather than guessed at.
  if (value === null) return true;

  return BLOCKED_IPV4_RANGES.some(([network, bits]) => {
    const base = parseIPv4(network);
    if (base === null) return false;
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (value & mask) >>> 0 === (base & mask) >>> 0;
  });
}

function isBlockedIPv6(host: string): boolean {
  const words = parseIPv6(host);
  if (!words) return true;

  // ::/unspecified, ::1/loopback
  if (words.every((word) => word === 0)) return true;
  if (words.slice(0, 7).every((word) => word === 0) && words[7] === 1) return true;

  const first = words[0] ?? 0;
  // fc00::/7 unique local
  if ((first & 0xfe00) === 0xfc00) return true;
  // fe80::/10 link-local
  if ((first & 0xffc0) === 0xfe80) return true;
  // ff00::/8 multicast
  if ((first & 0xff00) === 0xff00) return true;

  // IPv4 embedded in any of the recognised prefixes is subject to the same
  // IPv4 blocklist as a plain IPv4 literal.
  const embedded = extractEmbeddedIPv4(host);
  return embedded !== null && isBlockedIPv4(embedded);
}

/** True when the host is loopback, private, link-local or metadata. */
export function isBlockedHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  if (host.length === 0) return true;

  const version = isIP(host);
  if (version === 6) return isBlockedIPv6(host);
  if (version === 4) return isBlockedIPv4(host);

  // Not an IP literal. Anything that still looks like one (a stray colon or a
  // digits-and-dots host such as `2130706433` that was not normalised by the
  // URL parser) is rejected rather than sent to DNS.
  if (host.includes(":") || /^[0-9.]+$/.test(host)) return true;

  return BLOCKED_HOST_PATTERNS.some((pattern) => pattern.test(host));
}

/** Hosts (or full URLs) explicitly permitted by the allowlist env var. */
export function getAllowlistedHosts(envVar: string): string[] {
  return (process.env[envVar] ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

function isAllowlisted(url: URL, envVar: string): boolean {
  const host = normalizeHost(url.hostname);
  const origin = `${url.protocol}//${url.host.toLowerCase()}`;
  const full = url.toString().toLowerCase();

  return getAllowlistedHosts(envVar).some(
    (entry) => entry === host || entry === origin || entry === full,
  );
}

/**
 * Synchronous guard: scheme + static host checks.
 * Throws a descriptive error when the URL must not be dereferenced.
 */
export function assertSafeHttpUrl(rawUrl: string, options: UrlGuardOptions): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`${options.context}: "${rawUrl}" is not a valid absolute URL.`);
  }

  if (!ALLOWED_SCHEMES.has(url.protocol)) {
    throw new Error(
      `${options.context}: only http and https URLs are allowed (got "${url.protocol}").`,
    );
  }

  const host = normalizeHost(url.hostname);
  if (host.length === 0) {
    throw new Error(`${options.context}: the URL has no host.`);
  }

  if (isAllowlisted(url, options.allowlistEnvVar)) return url;

  if (options.configuredUrlEnvVar) {
    const configured = process.env[options.configuredUrlEnvVar];
    if (configured && configured.trim().toLowerCase() === rawUrl.trim().toLowerCase()) {
      return url;
    }
  }

  if (isBlockedHost(host)) {
    throw new Error(
      `${options.context}: "${host}" resolves to a loopback, private, link-local or metadata address and is not allowed.`,
    );
  }

  return url;
}

/**
 * Asynchronous guard: the static checks plus a DNS resolution check, so that a
 * public looking host name that resolves to an internal address is rejected as
 * well. A DNS failure is *not* treated as proof of an unsafe destination — the
 * request would fail anyway — but it is reported to the caller.
 */
export async function assertSafeHttpUrlAsync(
  rawUrl: string,
  options: UrlGuardOptions,
): Promise<URL> {
  const url = assertSafeHttpUrl(rawUrl, options);

  // If the static guard already approved the URL through an explicit allowlist
  // or via the configured environment variable bypass (e.g. a locally hosted
  // model configured via LLM_BASE_URL), skip DNS resolution so that localhost
  // resolving to ::1 or 127.0.0.1 is not rejected.
  if (options.allowlistEnvVar && isAllowlisted(url, options.allowlistEnvVar)) {
    return url;
  }

  if (options.configuredUrlEnvVar) {
    const configured = process.env[options.configuredUrlEnvVar];
    if (configured && configured.trim().toLowerCase() === rawUrl.trim().toLowerCase()) {
      return url;
    }
  }

  const host = normalizeHost(url.hostname);

  // An IP literal needs no name resolution: `assertSafeHttpUrl` has already
  // matched it against the blocklist, including the IPv4 embedded in an IPv6
  // literal. Only a host name still has to be resolved and checked.
  if (isIP(host) !== 0) return url;

  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookup(host, { all: true });
  } catch {
    return url;
  }

  for (const entry of addresses) {
    if (isBlockedHost(entry.address)) {
      throw new Error(
        `${options.context}: "${host}" resolves to the blocked address ${entry.address}.`,
      );
    }
  }

  return url;
}

export interface SafeFetchOptions extends RequestInit {
  /** Guard applied to the initial URL and to every redirect hop. */
  guard: UrlGuardOptions;
  /** Maximum number of redirect hops to follow. Defaults to 5. */
  maxRedirects?: number;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * The only sanctioned way for this package to make an outbound HTTP request.
 *
 * Redirects are followed manually so that every hop is re-validated by the
 * SSRF guard: a public URL that redirects to `169.254.169.254` is refused
 * instead of being dereferenced unchecked. When a hop crosses an origin the
 * credentials are dropped, matching the behaviour of the platform `fetch`.
 */
export async function safeFetch(input: string | URL, options: SafeFetchOptions): Promise<Response> {
  const { guard, maxRedirects = MAX_SAFE_FETCH_REDIRECTS, ...init } = options;

  let currentUrl = typeof input === "string" ? input : input.toString();
  let previousOrigin: string | null = null;
  let headers: RequestInit["headers"] = init.headers;
  let method = init.method;
  let body = init.body;

  for (let hop = 0; ; hop++) {
    const safeUrl = await assertSafeHttpUrlAsync(currentUrl, guard);
    const origin = safeUrl.origin;

    const hopInit: RequestInit = { ...init, headers, method, body, redirect: "manual" };
    if (previousOrigin !== null && previousOrigin !== origin) {
      // Never forward credentials to a different origin after a redirect.
      const nextHeaders = new Headers(headers);
      for (const name of ["authorization", "xi-api-key", "cookie", "x-goog-api-key"]) {
        nextHeaders.delete(name);
      }
      hopInit.headers = nextHeaders;
    }

    const response = await fetch(safeUrl, hopInit);
    const location = response.headers.get("location");

    if (!REDIRECT_STATUSES.has(response.status) || !location) {
      return response;
    }
    if (hop >= maxRedirects) {
      await response.body?.cancel();
      throw new Error(
        `${guard.context}: refused to follow more than ${maxRedirects} redirects starting at "${currentUrl}".`,
      );
    }

    await response.body?.cancel();

    let nextUrl: URL;
    try {
      nextUrl = new URL(location, safeUrl);
    } catch {
      throw new Error(`${guard.context}: "${location}" is not a usable redirect target.`);
    }

    if (
      response.status === 303 ||
      ((response.status === 301 || response.status === 302) && method === "POST")
    ) {
      // These redirects are defined to continue as a GET without a body.
      method = "GET";
      body = undefined;
    }

    headers = hopInit.headers;
    previousOrigin = origin;
    currentUrl = nextUrl.toString();
  }
}
