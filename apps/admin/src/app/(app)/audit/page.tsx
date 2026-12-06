"use client";

import { createApiClient } from "@repo/api-client";
import {
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  Input,
  Select,
  SelectOption,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { RefreshCw, ScrollText, Search } from "lucide-react";
import * as React from "react";

interface AuditLogRow {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  category: "admin" | "user" | "pipeline" | "delivery" | "newsletter" | string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  summary: string;
  metadata: string | null;
  createdAt: string;
}

const PAGE_SIZE = 50;

function categoryBadgeVariant(
  category: string,
): "default" | "secondary" | "outline" | "success" | "warning" | "destructive" {
  switch (category) {
    case "admin":
      return "warning";
    case "pipeline":
      return "success";
    case "delivery":
      return "destructive";
    case "newsletter":
      return "outline";
    default:
      return "secondary";
  }
}

export default function AdminAuditLogPage() {
  const [logs, setLogs] = React.useState<AuditLogRow[]>([]);
  const [total, setTotal] = React.useState(0);
  const [offset, setOffset] = React.useState(0);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [category, setCategory] = React.useState<
    "all" | "admin" | "user" | "pipeline" | "delivery" | "newsletter"
  >("all");
  const [search, setSearch] = React.useState("");

  const loadLogs = React.useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const client = createApiClient();
      const query: {
        limit: number;
        offset: number;
        category?: "admin" | "user" | "pipeline" | "delivery" | "newsletter";
        q?: string;
      } = { limit: PAGE_SIZE, offset };

      if (category !== "all") query.category = category;
      if (search.trim()) query.q = search.trim();

      const res = await client.admin["audit-logs"].$get({ query });
      if (!res.ok) {
        setLogs([]);
        setTotal(0);
        setLoadError(`The audit log could not be loaded (HTTP ${res.status}).`);
        return;
      }
      const data = await res.json();
      setLogs(Array.isArray(data.logs) ? (data.logs as AuditLogRow[]) : []);
      setTotal(typeof data.total === "number" ? data.total : 0);
    } catch {
      setLogs([]);
      setTotal(0);
      setLoadError("The audit log could not be reached.");
    } finally {
      setIsLoading(false);
    }
  }, [offset, category, search]);

  React.useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const canPageBack = offset > 0;
  const canPageForward = total > offset + PAGE_SIZE;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
            Central Audit Log
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Chronological trail of pipeline executions, delivery failures, admin changes, and user
            events.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadLogs()}
          disabled={isLoading}
          className="gap-2 cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </Button>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setOffset(0);
            }}
            placeholder="Search summary, action, actor email, or target ID..."
            className="pl-8 h-9 text-xs"
            aria-label="Search audit logs"
          />
        </div>

        <Select
          value={category}
          onChange={(e) => {
            setCategory(
              e.target.value as "all" | "admin" | "user" | "pipeline" | "delivery" | "newsletter",
            );
            setOffset(0);
          }}
          className="h-9 text-xs w-44"
          aria-label="Filter by audit category"
        >
          <SelectOption value="all">All Categories</SelectOption>
          <SelectOption value="pipeline">Pipeline</SelectOption>
          <SelectOption value="delivery">Delivery</SelectOption>
          <SelectOption value="admin">Admin</SelectOption>
          <SelectOption value="user">User</SelectOption>
          <SelectOption value="newsletter">Newsletter</SelectOption>
        </Select>
      </div>

      {loadError && (
        <Card className="border-destructive/40 bg-destructive/5 p-4">
          <p className="text-sm text-destructive" role="alert">
            {loadError}
          </p>
        </Card>
      )}

      <Card className="overflow-hidden border-border/80 bg-card shadow-xs">
        <CardContent className="p-0">
          {isLoading && logs.length === 0 ? (
            <div className="p-6 space-y-3">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : logs.length === 0 ? (
            <div className="py-12">
              <EmptyState
                icon={<ScrollText className="h-8 w-8 text-muted-foreground" />}
                title="No Audit Events Yet"
                description="Platform actions, pipeline runs, and user preference changes will appear here as they occur."
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Summary</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Target</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString("en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={categoryBadgeVariant(log.category)}
                        className="capitalize text-[11px]"
                      >
                        {log.category}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-foreground whitespace-nowrap">
                      {log.action}
                    </TableCell>
                    <TableCell className="text-xs text-foreground max-w-md">
                      <div>{log.summary}</div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      <div className="flex flex-col">
                        <span className="text-foreground truncate max-w-[180px]">
                          {log.actorEmail || log.actorId || "system"}
                        </span>
                        {log.actorRole && (
                          <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {log.actorRole}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs font-mono text-muted-foreground whitespace-nowrap">
                      {log.targetType ? `${log.targetType}:${log.targetId ?? "—"}` : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between gap-4 text-xs text-muted-foreground">
          <span>
            Showing {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total} events
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={!canPageBack || isLoading}
              onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
              className="h-8 text-xs cursor-pointer"
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!canPageForward || isLoading}
              onClick={() => setOffset((o) => o + PAGE_SIZE)}
              className="h-8 text-xs cursor-pointer"
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
