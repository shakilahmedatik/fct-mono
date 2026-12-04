import { describe, expect, it } from "bun:test";
import {
  assertSafeHttpUrl,
  assertSafeHttpUrlAsync,
  extractEmbeddedIPv4,
  isBlockedHost,
  safeFetch,
} from "./url-guard";

const GUARD = { allowlistEnvVar: "TEST_UNUSED_ALLOWLIST", context: "test URL" } as const;

function rejects(url: string) {
  expect(() => assertSafeHttpUrl(url, GUARD)).toThrow();
}

describe("isBlockedHost — IPv4", () => {
  const blocked = [
    "127.0.0.1",
    "127.255.255.254",
    "10.0.0.1",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "0.0.0.0",
    "0.1.2.3",
    "100.64.0.1",
    "100.127.255.255",
    "192.0.0.1",
    "198.18.0.1",
    "198.19.255.255",
    "224.0.0.1",
    "255.255.255.255",
  ];

  for (const host of blocked) {
    it(`blocks ${host}`, () => expect(isBlockedHost(host)).toBe(true));
  }

  const allowed = ["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.32.0.1", "100.63.255.255"];
  for (const host of allowed) {
    it(`allows ${host}`, () => expect(isBlockedHost(host)).toBe(false));
  }
});

describe("isBlockedHost — IPv6 regressions", () => {
  // Each of these reached a loopback / link-local destination despite being
  // written as an IPv6 literal, so none of them may be allowed.
  const blocked = [
    ["::ffff:169.254.169.254", "IPv4-mapped cloud metadata"],
    ["::ffff:127.0.0.1", "IPv4-mapped loopback"],
    ["::ffff:10.0.0.1", "IPv4-mapped private"],
    ["::ffff:192.168.1.1", "IPv4-mapped private"],
    ["::ffff:7f00:1", "IPv4-mapped loopback in hextet form"],
    ["::ffff:a9fe:a9fe", "IPv4-mapped metadata in hextet form"],
    ["::FFFF:a9fe:a9fe", "uppercase IPv4-mapped metadata"],
    ["::FFFF:7F00:1", "uppercase IPv4-mapped loopback"],
    ["64:ff9b::a9fe:a9fe", "NAT64 well-known prefix"],
    ["64:ff9b::7f00:1", "NAT64 loopback"],
    ["64:ff9b:1::a9fe:a9fe", "NAT64 local-use prefix"],
    ["::ffff:0:a9fe:a9fe", "IPv4-translated metadata"],
    ["::a9fe:a9fe", "IPv4-compatible metadata"],
    ["2002:a9fe:a9fe::1", "6to4 metadata"],
    ["::1", "loopback"],
    ["0:0:0:0:0:0:0:1", "expanded loopback"],
    ["::", "unspecified"],
    ["fc00::1", "unique local"],
    ["fd00::1", "unique local"],
    ["fe80::1", "link-local"],
    ["ff02::1", "multicast"],
  ] as const;

  for (const [host, why] of blocked) {
    it(`blocks ${host} (${why})`, () => expect(isBlockedHost(host)).toBe(true));
  }

  const allowed = [
    ["::ffff:8.8.8.8", "IPv4-mapped public address"],
    ["2606:4700:4700::1111", "public IPv6"],
    ["2001:4860:4860::8888", "public IPv6"],
  ] as const;

  for (const [host, why] of allowed) {
    it(`allows ${host} (${why})`, () => expect(isBlockedHost(host)).toBe(false));
  }
});

describe("extractEmbeddedIPv4", () => {
  it("canonicalises the IPv4-mapped form to dotted quad", () => {
    expect(extractEmbeddedIPv4("::ffff:169.254.169.254")).toBe("169.254.169.254");
    expect(extractEmbeddedIPv4("::ffff:127.0.0.1")).toBe("127.0.0.1");
    expect(extractEmbeddedIPv4("::ffff:a9fe:a9fe")).toBe("169.254.169.254");
  });

  it("canonicalises the NAT64 and translated forms", () => {
    expect(extractEmbeddedIPv4("64:ff9b::a9fe:a9fe")).toBe("169.254.169.254");
    expect(extractEmbeddedIPv4("64:ff9b:1::7f00:1")).toBe("127.0.0.1");
    expect(extractEmbeddedIPv4("::ffff:0:a9fe:a9fe")).toBe("169.254.169.254");
  });

  it("returns null for an address that embeds no IPv4", () => {
    expect(extractEmbeddedIPv4("2606:4700:4700::1111")).toBeNull();
    expect(extractEmbeddedIPv4("2001:db8::1")).toBeNull();
    expect(extractEmbeddedIPv4("not-an-ip")).toBeNull();
  });
});

describe("assertSafeHttpUrl — SSRF regressions", () => {
  const bypasses = [
    "http://[::ffff:169.254.169.254]/latest/meta-data/",
    "http://[::ffff:127.0.0.1]/admin",
    "http://[::ffff:10.0.0.1]/",
    "http://[::FFFF:169.254.169.254]/",
    "http://[::ffff:a9fe:a9fe]/",
    "http://[::ffff:7f00:1]/",
    "http://[64:ff9b::a9fe:a9fe]/",
    "http://[64:ff9b::7f00:1]/",
    "http://[::ffff:0:a9fe:a9fe]/",
    "http://[::1]/",
    "http://[::]/",
    "http://[0:0:0:0:0:0:0:1]/",
    "http://169.254.169.254/",
    "http://127.0.0.1/",
    "http://localhost/",
    "http://[::ffff:169.254.169.254%25eth0]/",
  ];

  for (const url of bypasses) {
    it(`rejects ${url}`, () => rejects(url));
  }

  it("rejects non-http schemes", () => {
    rejects("file:///etc/passwd");
    rejects("gopher://127.0.0.1:11211/");
    rejects("ftp://example.com/");
  });

  it("rejects a malformed URL", () => {
    rejects("not-a-url");
    rejects("//example.com/no-scheme");
  });

  it("allows an ordinary public URL", () => {
    expect(assertSafeHttpUrl("https://example.com/feed.xml", GUARD).hostname).toBe("example.com");
  });
});

describe("assertSafeHttpUrlAsync", () => {
  it("rejects IPv6 literals before any name resolution", async () => {
    await expect(assertSafeHttpUrlAsync("http://[::ffff:169.254.169.254]/", GUARD)).rejects.toThrow(
      /not allowed/,
    );
    await expect(assertSafeHttpUrlAsync("http://[64:ff9b::a9fe:a9fe]/", GUARD)).rejects.toThrow(
      /not allowed/,
    );
  });

  it("keeps the configuredUrlEnvVar bypass for a locally hosted model", async () => {
    process.env.TEST_LOCAL_LLM_URL = "http://localhost:20128/v1";
    try {
      expect(() =>
        assertSafeHttpUrl("http://localhost:20128/v1", {
          ...GUARD,
          configuredUrlEnvVar: "TEST_LOCAL_LLM_URL",
        }),
      ).not.toThrow();

      await expect(
        assertSafeHttpUrlAsync("http://localhost:20128/v1", {
          ...GUARD,
          configuredUrlEnvVar: "TEST_LOCAL_LLM_URL",
        }),
      ).resolves.toBeDefined();

      // A different loopback URL is still refused.
      rejects("http://localhost:20129/v1");
      await expect(
        assertSafeHttpUrlAsync("http://localhost:20129/v1", {
          ...GUARD,
          configuredUrlEnvVar: "TEST_LOCAL_LLM_URL",
        }),
      ).rejects.toThrow();
    } finally {
      delete process.env.TEST_LOCAL_LLM_URL;
    }
  });

  it("keeps the host allowlist bypass", async () => {
    process.env.TEST_URL_ALLOWLIST = "internal.example.com";
    try {
      expect(() =>
        assertSafeHttpUrl("https://internal.example.com/feed", {
          allowlistEnvVar: "TEST_URL_ALLOWLIST",
          context: "test URL",
        }),
      ).not.toThrow();

      await expect(
        assertSafeHttpUrlAsync("https://internal.example.com/feed", {
          allowlistEnvVar: "TEST_URL_ALLOWLIST",
          context: "test URL",
        }),
      ).resolves.toBeDefined();
    } finally {
      delete process.env.TEST_URL_ALLOWLIST;
    }
  });
});

describe("safeFetch — redirect revalidation", () => {
  /** Serves a public page that 302s to an internal destination. */
  function startServer(handlers: Record<string, () => Response>) {
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const path = new URL(req.url).pathname;
        const handler = handlers[path];
        return handler ? handler() : new Response("not found", { status: 404 });
      },
    });
    return {
      origin: `http://127.0.0.1:${server.port}`,
      stop: () => server.stop(true),
    };
  }

  const GUARD_LOCAL = {
    allowlistEnvVar: "TEST_URL_ALLOWLIST",
    context: "test redirect",
  } as const;

  it("refuses a redirect from a public URL to the metadata service", async () => {
    const server = startServer({
      "/feed": () =>
        new Response("moved", {
          status: 302,
          headers: { Location: "http://169.254.169.254/latest/meta-data/" },
        }),
    });
    process.env.TEST_URL_ALLOWLIST = "127.0.0.1";

    try {
      await expect(
        safeFetch(`${server.origin}/feed`, {
          guard: GUARD_LOCAL,
          signal: AbortSignal.timeout(5000),
        }),
      ).rejects.toThrow(/not allowed/);
    } finally {
      delete process.env.TEST_URL_ALLOWLIST;
      server.stop();
    }
  });

  it("re-validates the second hop, not just the first", async () => {
    // hop 1 stays on the allowlisted host, hop 2 leaves it for metadata.
    const server = startServer({
      "/first": () => new Response("moved", { status: 302, headers: { Location: "/second" } }),
      "/second": () =>
        new Response("moved", {
          status: 302,
          headers: { Location: "http://169.254.169.254/latest/meta-data/" },
        }),
    });
    process.env.TEST_URL_ALLOWLIST = "127.0.0.1";

    try {
      await expect(
        safeFetch(`${server.origin}/first`, {
          guard: GUARD_LOCAL,
          signal: AbortSignal.timeout(5000),
        }),
      ).rejects.toThrow(/not allowed/);
    } finally {
      delete process.env.TEST_URL_ALLOWLIST;
      server.stop();
    }
  });

  it("follows a same-origin redirect that stays within the allowlist", async () => {
    const server = startServer({
      "/feed": () => new Response("moved", { status: 302, headers: { Location: "/final" } }),
      "/final": () => new Response("ok", { status: 200 }),
    });
    process.env.TEST_URL_ALLOWLIST = "127.0.0.1";

    try {
      const response = await safeFetch(`${server.origin}/feed`, {
        guard: GUARD_LOCAL,
        signal: AbortSignal.timeout(5000),
      });
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("ok");
    } finally {
      delete process.env.TEST_URL_ALLOWLIST;
      server.stop();
    }
  });

  it("stops after the hop cap instead of looping", async () => {
    const server = startServer({
      "/loop": () => new Response("moved", { status: 302, headers: { Location: "/loop" } }),
    });
    process.env.TEST_URL_ALLOWLIST = "127.0.0.1";

    try {
      await expect(
        safeFetch(`${server.origin}/loop`, {
          guard: GUARD_LOCAL,
          maxRedirects: 2,
          signal: AbortSignal.timeout(5000),
        }),
      ).rejects.toThrow(/more than 2 redirects/);
    } finally {
      delete process.env.TEST_URL_ALLOWLIST;
      server.stop();
    }
  });

  it("drops credentials when a redirect crosses an origin", async () => {
    // Two loopback servers are different origins, so the allowlist (matched by
    // host) permits both while the origin check must still strip the header.
    let seenAuthorization: string | null = null;
    const target = Bun.serve({
      port: 0,
      fetch(req) {
        seenAuthorization = req.headers.get("authorization");
        return new Response("ok", { status: 200 });
      },
    });

    const redirector = startServer({
      "/start": () =>
        new Response("moved", {
          status: 307,
          headers: { Location: `http://127.0.0.1:${target.port}/next` },
        }),
    });
    process.env.TEST_URL_ALLOWLIST = "127.0.0.1";

    try {
      await safeFetch(`${redirector.origin}/start`, {
        guard: GUARD_LOCAL,
        headers: { Authorization: "Bearer secret-token" },
        signal: AbortSignal.timeout(5000),
      });
      expect(seenAuthorization).toBeNull();
    } finally {
      delete process.env.TEST_URL_ALLOWLIST;
      redirector.stop();
      target.stop(true);
    }
  });

  it("keeps credentials on a same-origin redirect", async () => {
    // Collected in an array so TypeScript does not narrow the variable to its
    // initial `null` — the assignment happens inside the server callback,
    // which the control-flow analysis cannot see.
    const seenAuthorization: (string | null)[] = [];
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const path = new URL(req.url).pathname;
        if (path === "/start") {
          return new Response("moved", { status: 307, headers: { Location: "/next" } });
        }
        seenAuthorization.push(req.headers.get("authorization"));
        return new Response("ok", { status: 200 });
      },
    });
    process.env.TEST_URL_ALLOWLIST = "127.0.0.1";

    try {
      await safeFetch(`http://127.0.0.1:${server.port}/start`, {
        guard: GUARD_LOCAL,
        headers: { Authorization: "Bearer secret-token" },
        signal: AbortSignal.timeout(5000),
      });
      expect(seenAuthorization[0]).toBe("Bearer secret-token");
    } finally {
      delete process.env.TEST_URL_ALLOWLIST;
      server.stop(true);
    }
  });
});
