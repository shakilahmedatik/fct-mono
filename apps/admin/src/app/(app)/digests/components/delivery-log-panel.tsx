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
import { Mail, RefreshCw, Search, Send, X } from "lucide-react";
import * as React from "react";
import { type AdminDeliveryLogRow, PAGE_SIZE } from "../types";

interface DeliveryLogPanelProps {
  digestFilterId: string | null;
  onClearDigestFilter: () => void;
}

export function DeliveryLogPanel({ digestFilterId, onClearDigestFilter }: DeliveryLogPanelProps) {
  const [deliveries, setDeliveries] = React.useState<AdminDeliveryLogRow[]>([]);
  const [total, setTotal] = React.useState(0);
  const [offset, setOffset] = React.useState(0);
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState("");
  const [channelFilter, setChannelFilter] = React.useState<"all" | "telegram" | "email">("all");
  const [statusFilter, setStatusFilter] = React.useState<"all" | "sent" | "failed" | "skipped">(
    "all",
  );

  React.useEffect(() => {
    setOffset(0);
  }, [digestFilterId]);

  const loadDeliveries = React.useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const client = createApiClient();
      const query: {
        limit: number;
        offset: number;
        channel?: "telegram" | "email";
        status?: "sent" | "failed" | "skipped";
        digestId?: string;
        q?: string;
      } = { limit: PAGE_SIZE, offset };

      if (channelFilter !== "all") query.channel = channelFilter;
      if (statusFilter !== "all") query.status = statusFilter;
      if (digestFilterId) query.digestId = digestFilterId;
      if (search.trim()) query.q = search.trim();

      const res = await client.admin.deliveries.$get({ query });
      if (!res.ok) {
        setDeliveries([]);
        setTotal(0);
        setLoadError(`The delivery log could not be loaded (HTTP ${res.status}).`);
        return;
      }
      const data = await res.json();
      setDeliveries(
        Array.isArray(data.deliveries) ? (data.deliveries as AdminDeliveryLogRow[]) : [],
      );
      setTotal(typeof data.total === "number" ? data.total : 0);
    } catch {
      setDeliveries([]);
      setTotal(0);
      setLoadError("The delivery log could not be reached.");
    } finally {
      setIsLoading(false);
    }
  }, [offset, channelFilter, statusFilter, digestFilterId, search]);

  React.useEffect(() => {
    void loadDeliveries();
  }, [loadDeliveries]);

  const canPageBack = offset > 0;
  const canPageForward = total > offset + PAGE_SIZE;

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
              }}
              placeholder="Search recipient, @handle, digest, or error..."
              className="pl-8 h-9 text-xs"
              aria-label="Search delivery logs"
            />
          </div>

          <Select
            value={channelFilter}
            onChange={(e) => {
              setChannelFilter(e.target.value as "all" | "telegram" | "email");
              setOffset(0);
            }}
            className="h-9 text-xs w-36"
            aria-label="Filter by delivery channel"
          >
            <SelectOption value="all">All Channels</SelectOption>
            <SelectOption value="telegram">Telegram</SelectOption>
            <SelectOption value="email">Email</SelectOption>
          </Select>

          <Select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as "all" | "sent" | "failed" | "skipped");
              setOffset(0);
            }}
            className="h-9 text-xs w-32"
            aria-label="Filter by delivery status"
          >
            <SelectOption value="all">All Statuses</SelectOption>
            <SelectOption value="sent">Sent</SelectOption>
            <SelectOption value="failed">Failed</SelectOption>
            <SelectOption value="skipped">Skipped</SelectOption>
          </Select>

          {digestFilterId && (
            <Button
              variant="secondary"
              size="sm"
              onClick={onClearDigestFilter}
              className="h-9 gap-1.5 text-xs cursor-pointer"
            >
              <span>Digest: {digestFilterId.slice(0, 8)}...</span>
              <X className="h-3 w-3" />
            </Button>
          )}
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadDeliveries()}
          disabled={isLoading}
          className="h-9 gap-1.5 text-xs cursor-pointer self-start md:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </Button>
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
          {isLoading && deliveries.length === 0 ? (
            <div className="p-6 space-y-3">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : deliveries.length === 0 ? (
            <div className="py-12">
              <EmptyState
                icon={<Send className="h-8 w-8 text-muted-foreground" />}
                title="No Delivery Attempts Recorded"
                description="Outbound Telegram and Email dispatches will appear here after the pipeline delivers a briefing."
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>Recipient</TableHead>
                  <TableHead>Audience</TableHead>
                  <TableHead>Channel</TableHead>
                  <TableHead>Digest</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Delivery Reference / Error</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {deliveries.map((row) => {
                  const timestamp = row.deliveredAt ?? row.createdAt;
                  const formattedTime = timestamp
                    ? new Date(timestamp).toLocaleString("en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "—";

                  return (
                    <TableRow key={row.id}>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                        {formattedTime}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col min-w-0">
                          <span className="text-xs font-semibold text-foreground truncate">
                            {row.recipientName}
                          </span>
                          <span className="text-[11px] text-muted-foreground font-mono truncate">
                            {row.recipientTarget}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={row.recipientType === "subscriber" ? "outline" : "secondary"}
                          className="text-[11px]"
                        >
                          {row.recipientType === "subscriber" ? "Newsletter" : "Signed-up User"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={row.channel === "telegram" ? "success" : "secondary"}
                          className="gap-1 capitalize"
                        >
                          {row.channel === "telegram" ? (
                            <Send className="h-3 w-3" />
                          ) : (
                            <Mail className="h-3 w-3" />
                          )}
                          <span>{row.channel}</span>
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-foreground max-w-[200px] truncate">
                        {row.digestTitle}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            row.status === "sent"
                              ? "success"
                              : row.status === "failed"
                                ? "destructive"
                                : "warning"
                          }
                          className="capitalize"
                        >
                          {row.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs font-mono text-muted-foreground max-w-[220px] truncate">
                        {row.status === "sent"
                          ? row.messageId || "Delivered"
                          : row.errorMessage || "—"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between gap-4 text-xs text-muted-foreground">
          <span>
            Showing {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total} deliveries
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
