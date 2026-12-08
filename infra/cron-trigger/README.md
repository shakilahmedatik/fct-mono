# First Cup Tech — Cloudflare Daily Cron Trigger

Triggers `.github/workflows/daily-digest.yml` via GitHub's `workflow_dispatch` API at exact `55 0 * * *` (`00:55 UTC` / `06:55 AM BST`) so the ~3.5-minute pipeline finishes and delivers around `07:00 AM BST`.

## One-time secret setup

1. Create a GitHub Fine-Grained Personal Access Token scoped to `shakilahmedatik/fct-mono` with **Actions: Read and write** permission.
2. Save it as `GITHUB_DISPATCH_TOKEN` on the `firstcup-daily-cron` Worker via Wrangler or the Cloudflare Dashboard (**Workers & Pages → `firstcup-daily-cron` → Settings → Variables and Secrets**):

```bash
bunx wrangler secret put GITHUB_DISPATCH_TOKEN --config infra/cron-trigger/wrangler.jsonc
```

## Deploy updates

```bash
bunx wrangler deploy --config infra/cron-trigger/wrangler.jsonc
```
