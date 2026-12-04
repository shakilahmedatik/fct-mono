import { mock } from "bun:test";
import * as path from "node:path";
import { APPS_PATH, React } from "./test-utils";

export interface SharedNavState {
  pathname: string | null;
  pushedRoute: string | null;
  redirectedRoute: string | null;
}

const GLOBAL_NAV_KEY = "__firstcup_shared_nav_state__";
const GLOBAL_REGISTERED_KEY = "__firstcup_shared_nav_registered__";

const g = globalThis as Record<string, unknown>;

export const navState: SharedNavState =
  (g[GLOBAL_NAV_KEY] as SharedNavState | undefined) ??
  (() => {
    const initial: SharedNavState = {
      pathname: "/",
      pushedRoute: null,
      redirectedRoute: null,
    };
    g[GLOBAL_NAV_KEY] = initial;
    return initial;
  })();

let actualNav: Record<string, unknown> = {};
try {
  const resolvedNextNav = require.resolve("next/navigation", {
    paths: [path.join(APPS_PATH, "web/src/components")],
  });
  actualNav = require(resolvedNextNav);
} catch (_e) {}

export const navMock = {
  ...actualNav,
  usePathname: () => navState.pathname,
  useRouter: () => ({
    push: (href: string) => {
      navState.pushedRoute = href;
      navState.pathname = href;
    },
    replace: (href: string) => {
      navState.pushedRoute = href;
      navState.pathname = href;
    },
    prefetch: () => {},
  }),
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
  redirect: (url: string) => {
    navState.redirectedRoute = url;
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  notFound:
    typeof actualNav.notFound === "function"
      ? actualNav.notFound
      : () => {
          const err = new Error("NEXT_HTTP_ERROR_FALLBACK;404") as Error & { digest?: string };
          err.digest = "NEXT_HTTP_ERROR_FALLBACK;404";
          throw err;
        },
};

export function registerNextNavMock(): void {
  if (g[GLOBAL_REGISTERED_KEY]) return;
  g[GLOBAL_REGISTERED_KEY] = true;

  mock.module("next/navigation", () => navMock);
  for (const appDir of ["web", "console", "admin"]) {
    try {
      const resolvedNextNav = require.resolve("next/navigation", {
        paths: [path.join(APPS_PATH, appDir, "src/components")],
      });
      mock.module(resolvedNextNav, () => navMock);
      try {
        const internalNav = require.resolve("./dist/client/components/navigation", {
          paths: [path.dirname(resolvedNextNav)],
        });
        mock.module(internalNav, () => navMock);
      } catch (_e) {}
    } catch (_e) {}
  }

  mock.module("next/link", () => ({
    default: ({
      href,
      children,
      ...props
    }: {
      href: string;
      children?: React.ReactNode;
      [key: string]: unknown;
    }) => React.createElement("a", { href, ...props }, children),
  }));
}

registerNextNavMock();
