"use client";

import { createApiClient } from "@repo/api-client";
import {
  Badge,
  Button,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Skeleton,
  StatCard,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import {
  ArrowUpRight,
  Database,
  HardDrive,
  Headphones,
  Loader2,
  Radio,
  RefreshCw,
  Server,
  ShieldCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

interface RecentDigestSummary {
  id: string;
  title: string | null;
  status: string;
  digestDate: string;
  isMaster: boolean;
  audioBrief: {
    status: string;
    durationSec?: number | null;
    provider?: string | null;
    deliveryChannel?: string | null;
  } | null;
  deliverySummary?: {
    channels: Array<{ channel: string; sent: number; failed: number; skipped: number }>;
    totalSent: number;
    totalFailed: number;
    totalSkipped: number;
  };
}

interface InfraServiceNode {
  id: "postgres" | "redis" | "storage" | "pipeline" | string;
  name: string;
  detail: string;
  ok: boolean | null;
  statusLabel: string;
}

interface RecentUser {
  id: string;
  name: string;
  email: string;
  role: string;
  plan: string;
  status: "active" | "suspended";
  activity: string;
}

interface PlatformStats {
  totalUsers: number;
  totalDigests: number;
  totalSubscribers: number;
  totalFeedback: number;
}

const DEFAULT_INFRA_NODES: InfraServiceNode[] = [
  {
    id: "postgres",
    name: "Neon Postgres",
    detail: "pgvector · Primary database",
    ok: null,
    statusLabel: "Unchecked",
  },
  {
    id: "redis",
    name: "Upstash Redis",
    detail: "Cache & rate limiting",
    ok: null,
    statusLabel: "Unchecked",
  },
  {
    id: "storage",
    name: "Cloudflare R2",
    detail: "Audio bucket",
    ok: null,
    statusLabel: "Unchecked",
  },
  {
    id: "pipeline",
    name: "AI & Audio Pipeline",
    detail: "GitHub Actions · Direct runner",
    ok: null,
    statusLabel: "Unchecked",
  },
];

function serviceIcon(id: string): React.ReactNode {
  switch (id) {
    case "postgres":
      return <Database className="h-4 w-4" />;
    case "redis":
      return <Server className="h-4 w-4" />;
    case "storage":
      return <HardDrive className="h-4 w-4" />;
    default:
      return <Headphones className="h-4 w-4" />;
  }
}

function formatNumber(value: number): string {
  return value.toLocaleString();
}

export default function AdminDashboardPage() {
  const [stats, setStats] = React.useState<PlatformStats | null>(null);
  const [recentDigests, setRecentDigests] = React.useState<RecentDigestSummary[]>([]);
  const [recentUsers, setRecentUsers] = React.useState<RecentUser[]>([]);
  const [infraServices, setInfraServices] = React.useState<InfraServiceNode[]>(DEFAULT_INFRA_NODES);
  const [queueMode, setQueueMode] = React.useState<"direct" | "queue" | null>(null);
  const [apiHealthy, setApiHealthy] = React.useState<boolean | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);

    try {
      const client = createApiClient();

      const [statsRes, digestsRes, usersRes, infraRes] = await Promise.all([
        client.admin.stats.$get(),
        client.admin.digests.$get({ query: { limit: 5, offset: 0 } }),
        client.admin.users.$get({ query: { limit: 5 } }),
        client.admin.infrastructure.$get(),
      ]);

      if (statsRes.ok) {
        const data = await statsRes.json();
        if (data.stats) {
          setStats({
            totalUsers: data.stats.totalUsers ?? 0,
            totalDigests: data.stats.totalDigests ?? 0,
            totalSubscribers: data.stats.totalSubscribers ?? 0,
            totalFeedback: data.stats.totalFeedback ?? 0,
          });
        }
      } else {
        setLoadError(`Platform metrics are unavailable (HTTP ${statsRes.status}).`);
      }

      if (digestsRes.ok) {
        const data = await digestsRes.json();
        setRecentDigests(
          Array.isArray(data.digests) ? (data.digests as RecentDigestSummary[]) : [],
        );
      } else {
        setRecentDigests([]);
      }

      if (usersRes.ok) {
        const data = await usersRes.json();
        const users = Array.isArray(data.users) ? data.users : [];
        setRecentUsers(
          users.map((u: AdminUserRecord) => ({
            id: u.id,
            name: u.name ?? "—",
            email: u.email ?? "—",
            role: u.role ?? "user",
            plan: u.plan ?? "FREE",
            status: u.banned ? ("suspended" as const) : ("active" as const),
            activity: u.createdAt
              ? `Joined ${new Date(u.createdAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}`
              : "No sign-up date recorded",
          })),
        );
      } else {
        setRecentUsers([]);
      }

      if (infraRes.ok) {
        const infraData = await infraRes.json();
        if (Array.isArray(infraData.services)) {
          setInfraServices(infraData.services as InfraServiceNode[]);
        }
        if (infraData.queueMode === "direct" || infraData.queueMode === "queue") {
          setQueueMode(infraData.queueMode);
        }
      }

      try {
        const healthRes = await client.health.$get();
        setApiHealthy(healthRes.ok);
      } catch {
        setApiHealthy(false);
      }
    } catch {
      setLoadError("The admin API could not be reached. No metrics are shown.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
            Platform Operations
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Daily pipeline runs, delivery telemetry, and live infrastructure health.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={loadData}
          disabled={isLoading}
          className="gap-2 cursor-pointer"
        >
          {isLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          <span>Refresh Metrics</span>
        </Button>
      </div>

      {loadError && (
        <Card className="border-destructive/40 bg-destructive/5 p-4">
          <p className="text-sm text-destructive" role="alert">
            {loadError}
          </p>
        </Card>
      )}

      {/* 4 Platform Metric Tiles using @repo/ui StatCard */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total Users"
          value={stats ? formatNumber(stats.totalUsers) : "—"}
          icon={<Users className="h-5 w-5 text-accent" />}
          description="Accounts registered on the platform"
        />

        <StatCard
          title="Newsletter Subscribers"
          value={stats ? formatNumber(stats.totalSubscribers) : "—"}
          icon={<Radio className="h-5 w-5 text-accent" />}
          description="Active email audience"
        />

        <StatCard
          title="Digests Generated"
          value={stats ? formatNumber(stats.totalDigests) : "—"}
          icon={<Headphones className="h-5 w-5 text-accent" />}
          description="Master &amp; cohort runs"
        />

        <StatCard
          title="Feedback Records"
          value={stats ? formatNumber(stats.totalFeedback) : "—"}
          icon={<ShieldCheck className="h-5 w-5 text-accent" />}
          description="Reader ratings collected on digests"
        />
      </div>

      {/* Recent Pipeline Runs & Delivery Summary */}
      <Card className="border-border/80 bg-card shadow-xs">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3">
          <div>
            <CardTitle className="text-base font-semibold">Recent Pipeline Runs</CardTitle>
            <CardDescription className="text-xs">
              Latest generated briefings, audio status, and outbound delivery channels
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Badge variant="outline" className="text-xs">
              {queueMode === "direct"
                ? "Direct Mode · GitHub Actions"
                : queueMode === "queue"
                  ? "BullMQ Queue Mode"
                  : "Execution Unchecked"}
            </Badge>
            <Badge variant={apiHealthy === false ? "destructive" : "success"} className="text-xs">
              {apiHealthy === null
                ? "API Unchecked"
                : apiHealthy
                  ? "API Reachable"
                  : "API Unreachable"}
            </Badge>
            <Link
              href="/digests"
              className={buttonVariants({
                variant: "ghost",
                size: "sm",
                className: "gap-1 text-xs text-accent",
              })}
            >
              <span>Pipeline &amp; Delivery Log</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3 p-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : recentDigests.length === 0 ? (
            <EmptyState
              icon={<Radio className="h-6 w-6 text-muted-foreground" />}
              title="No Pipeline Runs Recorded"
              description="No daily editions have been generated in the platform database yet."
              action={
                <Button variant="outline" size="sm" onClick={loadData}>
                  Retry Connection
                </Button>
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Edition</TableHead>
                  <TableHead>Audience</TableHead>
                  <TableHead>Audio</TableHead>
                  <TableHead>Distribution Channels</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentDigests.map((digest) => {
                  const channels = digest.deliverySummary?.channels ?? [];
                  const isAudioReady = digest.audioBrief?.status === "ready";
                  const dateLabel = digest.digestDate
                    ? new Date(digest.digestDate).toLocaleString("en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "—";

                  return (
                    <TableRow key={digest.id}>
                      <TableCell className="text-xs font-semibold text-foreground max-w-[220px] truncate">
                        {digest.title || "Daily Tech Briefing"}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary" className="text-[11px]">
                          {digest.isMaster ? "Global Master" : "Personal"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={isAudioReady ? "success" : "warning"}
                          className="text-[11px]"
                        >
                          {isAudioReady
                            ? `Ready (${Math.round(digest.audioBrief?.durationSec ?? 0)}s)`
                            : digest.audioBrief?.status || "pending"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {channels.length > 0 ? (
                            channels.map((ch) => (
                              <Badge
                                key={ch.channel}
                                variant={
                                  ch.sent > 0
                                    ? "success"
                                    : ch.failed > 0
                                      ? "destructive"
                                      : "outline"
                                }
                                className="capitalize text-[11px]"
                              >
                                {ch.channel}: {ch.sent}
                                {ch.failed > 0 ? ` (${ch.failed} err)` : ""}
                              </Badge>
                            ))
                          ) : (
                            <span className="text-xs text-muted-foreground">None recorded</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={digest.status === "delivered" ? "success" : "warning"}
                          className="capitalize text-[11px]"
                        >
                          {digest.status === "delivered" ? "Published" : digest.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground whitespace-nowrap">
                        {dateLabel}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* User Growth & Activity Telemetry (2-Column Grid) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="border-border/80 bg-card shadow-xs flex flex-col justify-between">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3">
            <div>
              <CardTitle className="text-base font-semibold">
                Platform Totals &amp; Telemetry
              </CardTitle>
              <CardDescription className="text-xs">
                Counts reported by the admin API
              </CardDescription>
            </div>
            <Link
              href="/users"
              className={buttonVariants({
                variant: "ghost",
                size: "sm",
                className: "gap-1.5 text-xs text-accent self-start sm:self-auto shrink-0",
              })}
            >
              <span>View Directory</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
              <div className="p-3 rounded-xl bg-muted/30 border border-border/40">
                <div className="text-2xl font-extrabold text-foreground">
                  {stats ? formatNumber(stats.totalUsers) : "—"}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">Total Users</div>
              </div>
              <div className="p-3 rounded-xl bg-muted/30 border border-border/40">
                <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
                  {stats ? formatNumber(stats.totalSubscribers) : "—"}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">Newsletter Subscribers</div>
              </div>
              <div className="p-3 rounded-xl bg-muted/30 border border-border/40">
                <div className="text-2xl font-extrabold text-muted-foreground">
                  {stats ? formatNumber(stats.totalDigests) : "—"}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">Digests Generated</div>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-border/40 text-xs text-muted-foreground">
              <div className="flex items-center justify-between">
                <span>Delivery rate / synthesis duration / replication lag</span>
                <span className="font-semibold text-foreground">Not reported by the API</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Pro / free plan split</span>
                <span className="font-semibold text-foreground">Not reported by the API</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Recent Signups & Activity Card */}
        <Card className="border-border/80 bg-card shadow-xs">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base font-semibold">Recent Signups & Activity</CardTitle>
              <CardDescription className="text-xs">
                Most recently registered accounts
              </CardDescription>
            </div>
            <Badge variant="outline" className="text-xs">
              Latest 5
            </Badge>
          </CardHeader>

          <CardContent>
            {isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : recentUsers.length === 0 ? (
              <EmptyState
                icon={<Users className="h-6 w-6 text-muted-foreground" />}
                title="No Recent Signups"
                description="No recent user activity recorded in the platform database."
              />
            ) : (
              <div className="space-y-3">
                {recentUsers.map((user) => (
                  <div
                    key={user.id}
                    className="p-3 rounded-xl border border-border/40 bg-muted/20 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="h-8 w-8 shrink-0 rounded-full bg-accent/15 text-accent flex items-center justify-center font-bold text-xs border border-accent/20">
                        {user.name.charAt(0)}
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate">{user.name}</div>
                        <div className="text-muted-foreground truncate">
                          {user.email} &middot; {user.activity}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Badge variant={user.plan === "PRO" ? "success" : "secondary"}>
                        {user.plan}
                      </Badge>
                      <Badge
                        variant={user.status === "active" ? "success" : "destructive"}
                        className="gap-1"
                      >
                        {user.status === "active" && (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500 animate-pulse" />
                        )}
                        <span>{user.status === "active" ? "Active" : "Suspended"}</span>
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Infrastructure Services Card */}
      <Card className="p-6 space-y-4 border-border/80 bg-card shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-semibold text-base text-foreground">Infrastructure Services</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Live database, cache, object storage, and AI/TTS pipeline configuration reported by
              the API
            </p>
          </div>
          <Badge variant={apiHealthy === false ? "destructive" : "success"} className="gap-1.5">
            {apiHealthy === null ? (
              <span>Health Unchecked</span>
            ) : apiHealthy ? (
              <>
                <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500 animate-pulse" />
                <span>API Node Reachable</span>
              </>
            ) : (
              <span>API Node Unreachable</span>
            )}
          </Badge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {infraServices.map((node) => (
            <div
              key={node.id}
              className="p-4 rounded-xl border border-border/40 bg-muted/20 flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-9 w-9 shrink-0 rounded-lg bg-accent/10 text-accent flex items-center justify-center">
                  {serviceIcon(node.id)}
                </div>
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-foreground truncate">{node.name}</div>
                  <div className="text-xs text-muted-foreground truncate">{node.detail}</div>
                </div>
              </div>
              <Badge
                variant={node.ok === null ? "outline" : node.ok ? "success" : "destructive"}
                className="shrink-0"
              >
                {node.statusLabel}
              </Badge>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

interface AdminUserRecord {
  id: string;
  name: string | null;
  email: string | null;
  role: string | null;
  plan: string | null;
  banned: boolean | null;
  createdAt: string | null;
}
