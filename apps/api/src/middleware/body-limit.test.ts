import { describe, expect, it } from "bun:test";
import { Hono } from "hono";
import { bodyLimit, readBodyWithLimit } from "./body-limit";

const LIMIT = 1024;

/**
 * A request whose body arrives as a stream, i.e. what a client sending
 * `Transfer-Encoding: chunked` produces: no `Content-Length` header at all.
 */
function chunkedRequest(body: string, chunkSize = 64): Request {
  const bytes = new TextEncoder().encode(body);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        controller.enqueue(bytes.slice(offset, offset + chunkSize));
      }
      controller.close();
    },
  });

  return new Request("http://localhost/ingest", {
    method: "POST",
    body: stream,
    headers: { "content-type": "application/json" },
  });
}

function appWithLimit() {
  return new Hono()
    .use("*", bodyLimit(LIMIT))
    .post("/ingest", async (c) => c.json({ ok: true, body: await c.req.json() }));
}

describe("bodyLimit — chunked uploads", () => {
  it("rejects an oversized chunked body with 413", async () => {
    // No Content-Length is declared, so the previous header-only guard was
    // skipped entirely and the body streamed straight into `c.req.json()`.
    const res = await appWithLimit().request(
      chunkedRequest(JSON.stringify({ data: "x".repeat(LIMIT * 4) })),
    );

    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: string }).error).toBe("Payload too large");
  });

  it("accepts a chunked body that is within the limit and still parses it", async () => {
    const payload = JSON.stringify({ data: "x".repeat(16) });
    const res = await appWithLimit().request(chunkedRequest(payload));

    expect(res.status).toBe(200);
    // Proves the counted read did not swallow the body: downstream `c.req.json()`
    // still sees the exact bytes.
    expect(((await res.json()) as { body: { data: string } }).body.data).toBe("x".repeat(16));
  });

  it("still rejects early on an oversized declared Content-Length", async () => {
    const res = await appWithLimit().request("http://localhost/ingest", {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": String(LIMIT * 2) },
      body: JSON.stringify({ data: "small" }),
    });

    expect(res.status).toBe(413);
  });
});

describe("readBodyWithLimit", () => {
  it("counts the bytes that actually arrive, not a declared length", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(600));
        controller.enqueue(new Uint8Array(600));
        controller.close();
      },
    });

    const result = await readBodyWithLimit(stream, 1024);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("too_large");
  });

  it("returns an empty buffer when there is no body", async () => {
    const result = await readBodyWithLimit(null, 1024);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.buffer.byteLength).toBe(0);
  });

  it("treats a body exactly at the limit as acceptable", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(1000));
        controller.close();
      },
    });

    const result = await readBodyWithLimit(stream, 1000);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.buffer.byteLength).toBe(1000);
  });
});
