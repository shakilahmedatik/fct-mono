import { describe, expect, it } from "bun:test";
import { projectJobData, redactFailedReason } from "./queue-inspector";

/**
 * A realistic `tier4/enqueue-prod` BullMQ payload, as the enqueuing code used to
 * write it: the resolved provider config with a live API key in it.
 */
const LEAKED_JOB_DATA = {
  type: "admin",
  force: true,
  sourceSessionId: "session-abc",
  aiConfig: {
    id: "openrouter",
    name: "OpenRouter",
    baseURL: "https://openrouter.ai/api/v1",
    apiKey: "sk-or-v1-9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a",
    model: "anthropic/claude-3.5-sonnet",
  },
};

describe("Queue job projection never returns a secret", () => {
  it("drops the apiKey-bearing aiConfig entirely", () => {
    const projected = projectJobData(LEAKED_JOB_DATA);

    expect(projected).not.toHaveProperty("aiConfig");
    expect(JSON.stringify(projected)).not.toContain("sk-or-v1");
    expect(JSON.stringify(projected)).not.toContain("apiKey");
  });

  it("keeps the allowlisted diagnostic fields", () => {
    const projected = projectJobData({
      ...LEAKED_JOB_DATA,
      userId: "user-1",
      digestId: "digest-1",
      digestDate: "2026-10-22T00:00:00.000Z",
      providerId: "openrouter",
      model: "anthropic/claude-3.5-sonnet",
    });

    expect(projected).toEqual({
      userId: "user-1",
      digestId: "digest-1",
      digestDate: "2026-10-22T00:00:00.000Z",
      type: "admin",
      sourceSessionId: "session-abc",
      providerId: "openrouter",
      model: "anthropic/claude-3.5-sonnet",
    });
  });

  it("drops any field that is not on the allowlist", () => {
    const projected = projectJobData({
      userId: "user-1",
      authorization: "Bearer abc123",
      password: "hunter2",
      email: "victim@example.com",
    });

    expect(projected).toEqual({ userId: "user-1" });
  });

  it("drops a secret even when it hides under an allowlisted key", () => {
    const projected = projectJobData({
      userId: "sk-or-v1-9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a",
      digestId: "digest-1",
    });

    expect(projected).toEqual({ digestId: "digest-1" });
  });

  it("drops non-scalar values so a nested config cannot survive", () => {
    const projected = projectJobData({
      digestId: { nested: "value" },
      model: ["a", "b"],
      type: "admin",
    });

    expect(projected).toEqual({ type: "admin" });
  });

  it("returns an empty projection for a non-object payload", () => {
    expect(projectJobData(undefined)).toEqual({});
    expect(projectJobData("a string")).toEqual({});
    expect(projectJobData([1, 2, 3])).toEqual({});
  });
});

describe("failedReason redaction", () => {
  it("strips a URL that carries a key in its query string", () => {
    const reason =
      "Request failed: 401 from https://openrouter.ai/api/v1/chat?key=sk-or-v1-9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d";

    const redacted = redactFailedReason(reason);

    expect(redacted).not.toContain("sk-or-v1");
    expect(redacted).not.toContain("openrouter.ai");
    expect(redacted).toContain("[redacted-url]");
  });

  it("collapses a message that still names a credential", () => {
    expect(redactFailedReason("invalid api_key supplied")).toBe("Job failed");
  });

  it("keeps a short, safe, useful summary", () => {
    expect(redactFailedReason("Source feed timed out after 5000ms")).toBe(
      "Source feed timed out after 5000ms",
    );
  });

  it("truncates a long message", () => {
    const redacted = redactFailedReason("x".repeat(500));
    expect(redacted).toBeDefined();
    expect((redacted as string).length).toBeLessThanOrEqual(201);
  });

  it("returns undefined for an absent reason", () => {
    expect(redactFailedReason(undefined)).toBeUndefined();
    expect(redactFailedReason("   ")).toBeUndefined();
  });
});

describe("end-to-end shape of a queue job response", () => {
  it("serialises a realistic job with no secret anywhere in it", () => {
    // Exactly what `getQueueJobs` builds for a job the enqueuing code produced
    // before the fix, including the failure reason BullMQ recorded.
    const wireJob = {
      id: "playground-prod-session-abc",
      name: "generate-digest",
      data: projectJobData(LEAKED_JOB_DATA),
      status: "failed",
      attemptsMade: 3,
      timestamp: 1_700_000_000_000,
      failedReason: redactFailedReason(
        "401 Unauthorized from https://openrouter.ai/api/v1/chat/completions?api_key=sk-or-v1-9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a",
      ),
    };

    const body = JSON.stringify(wireJob);

    expect(body).not.toContain("sk-or-v1");
    expect(body).not.toContain("apiKey");
    expect(body).not.toContain("api_key");
    expect(body).not.toContain("openrouter.ai");
    // Still useful for diagnostics.
    expect(body).toContain("playground-prod-session-abc");
  });
});
