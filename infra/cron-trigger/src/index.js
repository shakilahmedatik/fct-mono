/**
 * Cloudflare Worker cron trigger for First Cup Tech's Daily Edition Pipeline.
 *
 * Fires at exact 00:55 UTC (06:55 AM BST) and invokes GitHub Actions'
 * `workflow_dispatch` endpoint so the ~3.5-minute pipeline finishes and
 * delivers around 07:00 AM BST without GitHub `on: schedule` queuing delays.
 */

const GITHUB_API_BASE = "https://api.github.com";

async function dispatchDailyWorkflow(env) {
  const token = env.GITHUB_DISPATCH_TOKEN?.trim();
  if (!token) {
    console.error(
      JSON.stringify({
        level: "error",
        event: "missing_github_dispatch_token",
        message: "GITHUB_DISPATCH_TOKEN secret is not configured on firstcup-daily-cron.",
      }),
    );
    throw new Error("GITHUB_DISPATCH_TOKEN secret is not configured");
  }

  const owner = env.GITHUB_OWNER || "shakilahmedatik";
  const repo = env.GITHUB_REPO || "fct-mono";
  const workflow = env.GITHUB_WORKFLOW || "daily-digest.yml";
  const ref = env.GITHUB_REF || "main";

  const url = `${GITHUB_API_BASE}/repos/${owner}/${repo}/actions/workflows/${workflow}/dispatches`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "firstcup-daily-cron/1.0",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({ ref }),
  });

  if (!response.ok) {
    const errorSnippet = (await response.text().catch(() => "")).slice(0, 300);
    console.error(
      JSON.stringify({
        level: "error",
        event: "workflow_dispatch_failed",
        status: response.status,
        workflow,
        ref,
        errorSnippet,
      }),
    );
    throw new Error(`GitHub workflow_dispatch failed with HTTP ${response.status}`);
  }

  console.log(
    JSON.stringify({
      level: "info",
      event: "workflow_dispatch_triggered",
      workflow,
      ref,
      status: response.status,
    }),
  );
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/health") {
      return Response.json({
        ok: true,
        service: "firstcup-daily-cron",
        cron: "55 0 * * *",
        configured: Boolean(env.GITHUB_DISPATCH_TOKEN?.trim()),
      });
    }
    return Response.json({ error: "Not found" }, { status: 404 });
  },

  async scheduled(controller, env, ctx) {
    console.log(
      JSON.stringify({
        level: "info",
        event: "cron_invoked",
        cron: controller.cron,
        scheduledTime: new Date(controller.scheduledTime).toISOString(),
      }),
    );
    ctx.waitUntil(dispatchDailyWorkflow(env));
  },
};
