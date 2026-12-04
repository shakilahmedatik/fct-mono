import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { logger } from "./logger";

const DEFAULT_TIMEOUT_MS = 30_000;
const PLAYGROUND_TIMEOUT_MS = 180_000; // 3 minutes for interactive AI synthesis / TTS generation

class RequestTimeoutError extends Error {
  constructor(ms: number) {
    super(`Request timed out after ${ms}ms`);
    this.name = "RequestTimeoutError";
  }
}

/**
 * Bound how long a request may take.
 *
 * Without this a request that blocks on an unresponsive dependency holds its
 * socket, promise and memory indefinitely — a slow dependency turns into
 * unbounded resource accumulation rather than a clean failure.
 *
 * When the deadline passes the handler is aborted, not merely abandoned. An
 * abandoned handler keeps running: an in-flight LLM or TTS call would go on
 * billing after the caller had already received its response, so the timeout
 * used to stop the *response* while the *work* carried on. The signal is
 * exposed as `requestSignal` on the context for anything that can pass it on
 * (fetch, SDK clients, BullMQ producers).
 */
export function requestTimeout(timeoutMs = DEFAULT_TIMEOUT_MS) {
  const configured = Number.parseInt(process.env.REQUEST_TIMEOUT_MS ?? "", 10);
  const defaultLimit = Number.isFinite(configured) && configured > 0 ? configured : timeoutMs;

  return createMiddleware(async (c, next) => {
    // Interactive playground runs (LLM synthesis, Kokoro TTS, blog generation)
    // regularly exceed standard 30s timeouts, especially when using local models.
    const isPlayground = c.req.path.startsWith("/admin/playground");
    const limit =
      isPlayground && timeoutMs === DEFAULT_TIMEOUT_MS
        ? Math.max(defaultLimit, PLAYGROUND_TIMEOUT_MS)
        : defaultLimit;

    const controller = new AbortController();
    // Handlers that know how to cancel (an outbound fetch with a signal, an
    // abortable SDK call) read this and stop as soon as the deadline passes.
    c.set("requestSignal", controller.signal);
    try {
      const originalSignal = c.req.raw?.signal;
      const combined = originalSignal
        ? AbortSignal.any([originalSignal, controller.signal])
        : controller.signal;
      Object.defineProperty(c.req.raw, "signal", {
        value: combined,
        configurable: true,
        writable: true,
      });
    } catch {
      // Continue even if c.req.raw or signal is not modifiable
    }

    let timer: ReturnType<typeof setTimeout> | undefined;

    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort(new RequestTimeoutError(limit));
        reject(new RequestTimeoutError(limit));
      }, limit);
    });

    try {
      await Promise.race([next(), timeout]);
    } catch (error) {
      if (
        error instanceof RequestTimeoutError ||
        controller.signal.aborted ||
        (error instanceof Error && (error.name === "AbortError" || error.message === "aborted"))
      ) {
        logger.error(
          { method: c.req.method, path: c.req.path, requestId: c.get("requestId") },
          "Request timed out",
        );
        const res = c.json(
          {
            error: "Request timed out",
            requestId: c.get("requestId"),
          },
          504,
        );
        throw new HTTPException(504, { res });
      }
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
    }

    if (controller.signal.aborted) {
      logger.error(
        { method: c.req.method, path: c.req.path, requestId: c.get("requestId") },
        "Request timed out",
      );
      const res = c.json(
        {
          error: "Request timed out",
          requestId: c.get("requestId"),
        },
        504,
      );
      throw new HTTPException(504, { res });
    }
  });
}
