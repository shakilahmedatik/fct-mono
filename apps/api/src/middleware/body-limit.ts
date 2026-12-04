import { createMiddleware } from "hono/factory";

const DEFAULT_MAX_BYTES = 1_048_576; // 1 MiB

export type BodyReadResult =
  | { ok: true; buffer: ArrayBuffer }
  | { ok: false; reason: "too_large" }
  | { ok: false; reason: "unreadable" };

/**
 * Read a request body while counting the bytes that actually arrive.
 *
 * `Content-Length` is a client-supplied header, so trusting it alone is not
 * enough: a `Transfer-Encoding: chunked` request does not carry one at all, and
 * a client that lies about it gets a second, unlimited stream. The only
 * trustworthy number is the one produced by reading the stream, which is what
 * this does — it stops pulling chunks the moment the cap is passed instead of
 * buffering the whole body first.
 */
export async function readBodyWithLimit(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
): Promise<BodyReadResult> {
  if (!body) {
    return { ok: true, buffer: new ArrayBuffer(0) };
  }

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      total += value.byteLength;
      if (total > limit) {
        // Drop the rest of the stream rather than draining an attacker's body.
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: "too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: "unreadable" };
  } finally {
    reader.releaseLock();
  }

  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { ok: true, buffer: buffer.buffer };
}

/**
 * Hono's `bodyCache` is typed as though it held resolved values, but at runtime
 * it holds the *pending* promises returned by `Request.arrayBuffer()`. Seeding
 * it after the counting read keeps `c.req.json()` / `c.req.text()` working even
 * though the raw stream has already been consumed by {@link readBodyWithLimit}.
 */
type PendingBodyCache = { arrayBuffer?: Promise<ArrayBuffer> };

/**
 * Reject oversized request bodies before they are buffered.
 *
 * Without this, `c.req.json()` reads the whole body into memory per request,
 * which — combined with a permissive rate limit — is a cheap memory-exhaustion
 * vector on the public endpoints. The previous implementation only inspected
 * `Content-Length`, so every chunked upload skipped the guard entirely; the
 * stream is now counted as well, and the declared length is kept only as a cheap
 * early rejection.
 */
export function bodyLimit(maxBytes = DEFAULT_MAX_BYTES) {
  const configured = Number.parseInt(process.env.MAX_BODY_BYTES ?? "", 10);
  const limit = Number.isFinite(configured) && configured > 0 ? configured : maxBytes;

  return createMiddleware(async (c, next) => {
    // Fast path: a declared length over the cap is rejected without reading.
    const contentLength = c.req.header("content-length");
    if (contentLength) {
      const declared = Number.parseInt(contentLength, 10);
      if (Number.isFinite(declared) && declared > limit) {
        return c.json({ error: "Payload too large" }, 413);
      }
    }

    // Nothing to read for bodyless methods; `raw.body` is null anyway.
    if (c.req.raw.body) {
      const read = await readBodyWithLimit(c.req.raw.body, limit);

      if (!read.ok) {
        if (read.reason === "unreadable") {
          return c.json({ error: "Could not read request body" }, 400);
        }
        return c.json({ error: "Payload too large" }, 413);
      }

      (c.req.bodyCache as unknown as PendingBodyCache).arrayBuffer = Promise.resolve(read.buffer);

      // Reconstruct c.req.raw with the buffered body so that handlers that
      // consume c.req.raw directly (such as Better Auth's `auth.handler(c.req.raw)`)
      // receive a fresh, unconsumed stream rather than a locked or disturbed one.
      try {
        const raw = c.req.raw;
        c.req.raw = new Request(raw.url, {
          method: raw.method,
          headers: raw.headers,
          body: read.buffer,
          duplex: "half",
        } as RequestInit);
      } catch {
        // Fall back gracefully if Request constructor behaves differently
      }
    }

    await next();
  });
}
