# First Cup Tech

**Curated daily engineering, AI, and security intelligence delivered as a crisp morning read and a narrated audio edition.**

[![Live Site](https://img.shields.io/badge/web-firstcup.tech-10b981?style=for-the-badge)](https://firstcup.tech)
[![Console](https://img.shields.io/badge/console-app.firstcup.tech-059669?style=for-the-badge)](https://app.firstcup.tech)
[![API Status](https://img.shields.io/badge/api-api.firstcup.tech-0f172a?style=for-the-badge)](https://api.firstcup.tech/ready)
[![Runtime](https://img.shields.io/badge/Bun-1.3.13-f472b6?style=for-the-badge&logo=bun)](https://bun.sh)
[![Framework](https://img.shields.io/badge/Next.js-16.4-000000?style=for-the-badge&logo=nextdotjs)](https://nextjs.org)

First Cup filters high-signal technical sources every morning, clusters duplicate discussions across communities, ranks and explains why each story matters, synthesizes a spoken MP3 briefing, and publishes both to the web reader and subscriber channels (Email and Telegram).

---

## Live Production Deployments

| Surface | URL | Purpose | Hosting |
| :--- | :--- | :--- | :--- |
| **Web & Public Reader** | [https://firstcup.tech](https://firstcup.tech) | Marketing landing page, public latest edition player, and published briefings | Vercel (`apps/web`) |
| **Subscriber Console** | [https://app.firstcup.tech](https://app.firstcup.tech) | User authentication, briefing feed, topic/schedule/audio preferences, Telegram linking, security & 2FA | Vercel (`apps/console`) |
| **Admin Command Center** | [https://admin.firstcup.tech](https://admin.firstcup.tech) | Role-gated admin portal, user & digest management, AI/Audio/Pipeline playground | Vercel (`apps/admin`) |
| **Core REST & Auth API** | [https://api.firstcup.tech](https://api.firstcup.tech) | Hono HTTP API, Better Auth session/2FA engine, PostgreSQL + Redis health probes | Render Docker (`apps/api`) |

---

## Visual Tour

### Public Landing & Live Daily Briefing (`firstcup.tech`)

![First Cup Tech Landing and Live Briefing Player](docs/screenshots/web-home.png)

<details>
<summary>Subscriber Console & Admin Command Center Screenshots</summary>

| Subscriber Console (`app.firstcup.tech`) | Admin Portal (`admin.firstcup.tech`) |
| :---: | :---: |
| ![Subscriber Console Login](docs/screenshots/console-login.png) | ![Admin Portal Login](docs/screenshots/admin-login.png) |

</details>

---

## System Architecture

```mermaid
flowchart LR
    Cron["GitHub Actions Cron (00:00 UTC)"] --> Worker["Direct Daily Runner (apps/worker/src/run-daily.ts)"]
    Worker --> Sources["Curated Feeds (HN, Lobsters, GitHub Trending, Security & Eng Blogs)"]
    Worker --> AI["DeepSeek (deepseek-flash, non-thinking) Editorial Curation"]
    Worker --> TTS["Audio Cascade: Deepgram -> ElevenLabs -> Kokoro"]
    TTS --> R2["Cloudflare R2 (Audio MP3 Storage)"]
    Worker --> DB["Neon Postgres (Drizzle ORM)"]
    Worker --> Delivery["Resend Email + Telegram Bot API"]

    Web["apps/web (firstcup.tech)"] --> API["apps/api (api.firstcup.tech)"]
    Console["apps/console (app.firstcup.tech)"] -->|"/api/* same-origin rewrite"| API
    Admin["apps/admin (admin.firstcup.tech)"] -->|"/api/* same-origin rewrite"| API
    API --> DB
    API --> Redis["Upstash Redis (Rate Limiting & Cache)"]
```

### Key Architectural Decisions

- **Single Shared Daily Edition (`00:00 UTC` / `06:00 BST`):** Runs directly via GitHub Actions (`cron: "0 0 * * *"`) instead of a 24/7 queue polling loop, inside DeepSeek's off-peak UTC discount window.
- **Cost-Controlled 2-Stage Pipeline:** Deterministic topic classification + URL/title clustering reduce token usage before calling `deepseek-flash` (with thinking disabled so hidden reasoning tokens are not billed).
- **Resilient TTS Audio Cascade:** Tries Deepgram first, fails over to ElevenLabs, and falls back to local `kokoro-js` synthesis before uploading shared MP3 assets to Cloudflare R2.
- **Same-Origin Auth Proxying:** `apps/console` and `apps/admin` rewrite `/api/*` server-side to `API_INTERNAL_URL`, keeping Better Auth cookies first-party on each application origin.
- **Billing-Ready Modularity:** Paid gating is cleanly isolated behind `@repo/shared-types/entitlements` (`BILLING_ENABLED=false` for Early Access) while preserving schema and Paddle webhook modules for future activation.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Runtime & Package Manager** | [Bun 1.3.13](https://bun.sh), [Turborepo](https://turbo.build), [TypeScript 5.8](https://www.typescriptlang.org) |
| **Frontend** | [Next.js 16.4](https://nextjs.org) (App Router + Turbopack), React 19, Tailwind CSS v4, custom `@repo/ui` design system |
| **Backend API** | [Hono](https://hono.dev), [Better Auth](https://www.better-auth.com) (email verification, RBAC admin plugin, TOTP 2FA), Pino logging |
| **Database & Cache** | PostgreSQL ([Neon](https://neon.tech)) + [Drizzle ORM](https://orm.drizzle.team), Redis ([Upstash](https://upstash.com) / `ioredis`) |
| **AI, Audio & Storage** | DeepSeek (`deepseek-flash`), Deepgram, ElevenLabs, `kokoro-js`, Cloudflare R2 (`@aws-sdk/client-s3`) |
| **Delivery & Tooling** | [Resend](https://resend.com), Telegram Bot API, [Biome](https://biomejs.dev), Bun Test (`bun test`) |

---

## Repository Structure

```text
firstcup-monorepo/
├── apps/
│   ├── web/                    # Public landing page, briefing reader & blog (Next.js, port 3000)
│   ├── console/                # Authenticated subscriber dashboard & preferences (Next.js, port 3001)
│   ├── admin/                  # Role-gated admin console & AI/audio playground (Next.js, port 3002)
│   ├── api/                    # Core Hono HTTP server, Better Auth & webhooks (Bun, port 4000)
│   └── worker/                 # Direct daily runner (run-daily.ts), BullMQ workers & audio providers
├── packages/
│   ├── db/                     # Drizzle schema (users, stories, digests, content, feedback), migrations & seed
│   ├── pipeline/               # Source fetchers, clustering, normalization, DeepSeek ranking, AI/audio settings
│   ├── api-client/             # End-to-end type-safe Hono RPC client + Better Auth React hooks
│   ├── shared-types/           # Zod validators, env schemas, RBAC permissions & entitlement helpers
│   ├── ui/                     # Shared React UI components, CSS tokens & zero-FOUC theme utilities
│   ├── config-biome/           # Shared Biome formatting & lint rules
│   └── config-ts/              # Shared base TypeScript configurations
├── docker/                     # Local Postgres, Redis, RustFS (S3) & Mailpit Docker Compose stack
├── docs/                       # Architecture history, remediation report, test guides & UI screenshots
├── tests/                      # Unit and E2E test suites
├── .github/workflows/          # CI workflow & scheduled daily-digest.yml pipeline
├── render.yaml                 # Render Docker Blueprint for apps/api
└── turbo.json                  # Turborepo task & environment pipeline configuration
```

---

## Getting Started (Local Development)

### Prerequisites

- [Bun](https://bun.sh) `>= 1.3.13`
- [Docker](https://www.docker.com/) & Docker Compose (for local Postgres, Redis, RustFS S3-compatible object storage, and Mailpit)

### 1. Install Dependencies & Start Local Infrastructure

```bash
bun install
docker compose -f docker/docker-compose.yml up -d
```

### 2. Configure Environment Variables

Copy the template and populate any API keys you plan to exercise locally:

```bash
cp .env.example .env
```

Minimum variables for local API + web development:
- `DATABASE_URL` & `REDIS_URL` (pre-filled in `.env.example` for Docker Compose)
- `BETTER_AUTH_SECRET` (at least 16 chars; generate via `openssl rand -hex 32`)
- `DEEPSEEK_API_KEY` (for editorial LLM generation; falls back cleanly to heuristic summaries when omitted)
- `STORAGE_*` (pre-configured for local RustFS in `.env.example`, or point to Cloudflare R2)

### 3. Migrate & Seed the Database

```bash
bun run db:migrate
bun run db:seed
```

### 4. Run All Apps in Development

```bash
bun run dev
```

Default local ports:
- **Web:** `http://localhost:3000`
- **Console:** `http://localhost:3001`
- **Admin:** `http://localhost:3002`
- **API:** `http://localhost:4000` (`/health`, `/ready`)

To run a one-shot local daily edition directly:

```bash
bun run --cwd apps/worker daily
```

---

## Quality Checks & Testing

```bash
bun run check        # Biome lint & format check across the workspace
bun run typecheck    # Turborepo TypeScript check across all apps and packages
bun test             # Run unit and E2E suites
bun run build        # Production Turborepo build
```

---

## Documentation Index

- [Project Architecture & History](docs/PROJECT.md)
- [Security & Production Hardening Remediation](docs/REMEDIATION.md)
- [Testing Infrastructure](docs/TEST_INFRA.md) & [Readiness Notes](docs/TEST_READY.md)
- [Environment Template](.env.example) | [Render Blueprint](render.yaml) | [Daily Pipeline Workflow](.github/workflows/daily-digest.yml)
