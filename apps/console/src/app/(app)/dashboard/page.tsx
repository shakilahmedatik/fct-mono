"use client";

import { createApiClient } from "@repo/api-client";
import { isBillingEnabled } from "@repo/shared-types/entitlements";
import { Badge, Button, Card } from "@repo/ui";
import { ExternalLink, RefreshCw, Send, X } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { useProfile } from "../../../lib/use-profile";
import { AudioDigestPlayer } from "./components/audio-digest-player";
import { DashboardHeader } from "./components/dashboard-header";
import { DashboardStats } from "./components/dashboard-stats";
import { DigestErrorState } from "./components/digest-error-state";
import { IntelligenceFeed } from "./components/intelligence-feed";
import type { DigestDetail, DigestItem } from "./components/types";

const SPEED_OPTIONS = [1.0, 1.25, 1.5, 2.0];
const SAVED_STORIES_STORAGE_KEY = "fc-saved-story-ids";
const TELEGRAM_GUIDE_DISMISSED_KEY = "fc-telegram-guide-dismissed";

export default function DashboardPage() {
  const [digest, setDigest] = React.useState<DigestDetail | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  // Audio Player State
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [playbackSpeed, setPlaybackSpeed] = React.useState(1.0);
  const [showTranscript, setShowTranscript] = React.useState(false);

  // Feed & Filter State
  const [searchQuery, setSearchQuery] = React.useState("");
  const [activeTab, setActiveTab] = React.useState("all");
  const [savedIds, setSavedIds] = React.useState<Set<string>>(() => {
    if (typeof window === "undefined") return new Set();
    try {
      const raw = window.localStorage.getItem(SAVED_STORIES_STORAGE_KEY);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? new Set(parsed.filter((id) => typeof id === "string"))
        : new Set();
    } catch {
      return new Set();
    }
  });
  const [feedbackSent, setFeedbackSent] = React.useState<Record<string, "helpful" | "not_helpful">>(
    {},
  );

  // Client-mounted formatted date to prevent SSR hydration mismatch
  const [currentDateFormatted, setCurrentDateFormatted] = React.useState("");

  const { profile, isLoading: profileLoading, refresh: refreshProfile } = useProfile();

  const [guideDismissed, setGuideDismissed] = React.useState(false);
  const [telegramLink, setTelegramLink] = React.useState<{
    deepLink: string;
    botUsername: string;
    token: string;
    expiresInSeconds: number;
  } | null>(null);
  const [isLinkingTelegram, setIsLinkingTelegram] = React.useState(false);
  const [isCheckingTelegram, setIsCheckingTelegram] = React.useState(false);
  const [telegramLinkError, setTelegramLinkError] = React.useState("");
  const [telegramCheckMessage, setTelegramCheckMessage] = React.useState("");

  React.useEffect(() => {
    try {
      if (window.localStorage.getItem(TELEGRAM_GUIDE_DISMISSED_KEY) === "1") {
        setGuideDismissed(true);
      }
    } catch {
      // Ignore storage read errors.
    }
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    const client = createApiClient();
    client.user.preferences
      .$get()
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        const speed = data?.preferences?.playbackSpeed;
        if (typeof speed === "number" && SPEED_OPTIONS.includes(speed)) {
          setPlaybackSpeed(speed);
        }
      })
      .catch(() => {
        // Default playback speed remains 1.0x.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleConnectTelegram = async () => {
    setIsLinkingTelegram(true);
    setTelegramLinkError("");
    setTelegramCheckMessage("");
    try {
      const client = createApiClient();
      const res = await client.user["telegram-link"].$post();
      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as { error?: string } | null;
        setTelegramLinkError(
          errData?.error ?? `Could not create Telegram link (HTTP ${res.status}).`,
        );
        return;
      }
      const data = await res.json();
      setTelegramLink(data);
    } catch {
      setTelegramLinkError("Could not reach the server to create a Telegram link.");
    } finally {
      setIsLinkingTelegram(false);
    }
  };

  const handleCheckTelegramConnection = React.useCallback(
    async (silent = false) => {
      setIsCheckingTelegram(true);
      try {
        const updated = await refreshProfile();
        if (updated?.telegramChatId) {
          setTelegramLink(null);
          setTelegramCheckMessage("");
        } else if (!silent) {
          setTelegramCheckMessage(
            "Not linked yet. Open @first_cup_tech_bot above, tap Start in Telegram, then click Check Connection again.",
          );
        }
      } finally {
        setIsCheckingTelegram(false);
      }
    },
    [refreshProfile],
  );

  React.useEffect(() => {
    if (!telegramLink || profile?.telegramChatId) return;
    const poll = () => {
      if (document.visibilityState === "visible") {
        void handleCheckTelegramConnection(true);
      }
    };
    const intervalId = window.setInterval(poll, 3000);
    window.addEventListener("focus", poll);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", poll);
    };
  }, [telegramLink, profile?.telegramChatId, handleCheckTelegramConnection]);

  const handleDismissGuide = () => {
    setGuideDismissed(true);
    try {
      window.localStorage.setItem(TELEGRAM_GUIDE_DISMISSED_KEY, "1");
    } catch {
      // Ignore storage quota errors.
    }
  };

  React.useEffect(() => {
    try {
      const now = new Date();
      const formatted = now.toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      });
      setCurrentDateFormatted(formatted);
    } catch {
      // Intentionally left blank — the date is decorative.
    }
  }, []);

  // Fetch data
  const loadDigest = React.useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);

    try {
      const client = createApiClient();
      const res = await client.digests.latest.$get();
      if (res.ok) {
        const data = await res.json();
        if (data.digest) {
          setDigest(data.digest as DigestDetail);
          setIsLoading(false);
          return;
        }
      }
      const publicRes = await client.digests.public.latest.$get();
      if (publicRes.ok) {
        const publicData = await publicRes.json();
        if (publicData.digest) {
          setDigest(publicData.digest as DigestDetail);
          setIsLoading(false);
          return;
        }
      }
      // The API answered but there is no digest to show.
      setDigest(null);
      setLoadError("There is no briefing available right now.");
    } catch {
      // Never substitute fabricated content: report the failure instead.
      setDigest(null);
      setLoadError(
        "We could not reach the briefing service. Your briefing was not loaded, so no content is shown.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadDigest();
  }, [loadDigest]);

  // Audio element reference & controls
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const totalDuration = digest?.audioBrief?.durationSec ?? 0;
  const audioUrl = digest?.audioBrief?.audioUrl;

  React.useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed]);

  // Fallback timer ticker when no real audio URL is attached
  React.useEffect(() => {
    if (!isPlaying || audioUrl) return;
    const interval = setInterval(() => {
      setCurrentTime((t) => {
        if (t >= totalDuration) {
          setIsPlaying(false);
          return 0;
        }
        return t + 1;
      });
    }, 1000 / playbackSpeed);

    return () => clearInterval(interval);
  }, [isPlaying, audioUrl, totalDuration, playbackSpeed]);

  // Audio controls
  const handleTogglePlay = () => {
    const audio = audioRef.current;
    if (audio && audioUrl) {
      if (isPlaying) {
        audio.pause();
        setIsPlaying(false);
      } else {
        audio
          .play()
          .then(() => setIsPlaying(true))
          .catch(() => setIsPlaying(false));
      }
    } else {
      setIsPlaying(!isPlaying);
    }
  };

  const handleSkipBack = () => {
    const target = Math.max(0, currentTime - 15);
    setCurrentTime(target);
    if (audioRef.current && audioUrl) {
      audioRef.current.currentTime = target;
    }
  };

  const handleSkipForward = () => {
    const target = Math.min(totalDuration, currentTime + 15);
    setCurrentTime(target);
    if (audioRef.current && audioUrl) {
      audioRef.current.currentTime = target;
    }
  };

  const handleNudge = (seconds: number) => {
    const target = Math.max(0, Math.min(totalDuration, currentTime + seconds));
    setCurrentTime(target);
    if (audioRef.current && audioUrl) {
      audioRef.current.currentTime = target;
    }
  };

  const handleCycleSpeed = () => {
    setPlaybackSpeed((curr) => {
      const idx = SPEED_OPTIONS.indexOf(curr);
      const nextSpeed = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
      if (audioRef.current) {
        audioRef.current.playbackRate = nextSpeed;
      }
      return nextSpeed;
    });
  };

  const handleSeek = (e: React.MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const target = Math.round(pct * totalDuration);
    setCurrentTime(target);
    if (audioRef.current && audioUrl) {
      audioRef.current.currentTime = target;
    }
  };

  // Bookmark toggle (persisted locally across reloads)
  const toggleBookmark = (id: string) => {
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(SAVED_STORIES_STORAGE_KEY, JSON.stringify(Array.from(next)));
        } catch {
          // Ignore storage quota errors
        }
      }
      return next;
    });
  };

  // Feedback action
  const handleFeedback = async (itemId: string, type: "helpful" | "not_helpful") => {
    setFeedbackSent((prev) => ({ ...prev, [itemId]: type }));
    if (!digest) return;
    try {
      const client = createApiClient();
      await client.digests[":id"].feedback.$post({
        param: { id: digest.id },
        json: { digestItemId: itemId, type },
      });
    } catch {
      // optimistic state preserved
    }
  };

  // Refresh latest published edition
  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await loadDigest();
    } finally {
      setIsRefreshing(false);
    }
  };

  // Filter items
  const allItems: DigestItem[] = digest?.items || [];

  const filteredItems = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      // Search matching
      const matchesSearch =
        !query ||
        item.title.toLowerCase().includes(query) ||
        (item.summary?.toLowerCase().includes(query) ?? false) ||
        (item.whyItMatters?.toLowerCase().includes(query) ?? false) ||
        item.source.toLowerCase().includes(query) ||
        item.topics.some((t) => t.toLowerCase().includes(query));

      if (!matchesSearch) return false;

      // Tab matching
      if (activeTab === "all") return true;
      if (activeTab === "saved") return savedIds.has(item.id);
      if (activeTab === "ai") {
        return item.topics.some((t) =>
          ["ai", "inference", "quantization", "agents", "llm"].includes(t.toLowerCase()),
        );
      }
      if (activeTab === "systems") {
        return item.topics.some((t) =>
          ["systems", "cloud-native", "kubernetes", "rust", "devops"].includes(t.toLowerCase()),
        );
      }
      if (activeTab === "database") {
        return item.topics.some((t) =>
          ["database", "caching", "backend", "postgres"].includes(t.toLowerCase()),
        );
      }
      return true;
    });
  }, [allItems, searchQuery, activeTab, savedIds]);

  // Tab counts
  const aiCount = allItems.filter((i) =>
    i.topics.some((t) => ["ai", "inference", "quantization", "agents"].includes(t.toLowerCase())),
  ).length;
  const systemsCount = allItems.filter((i) =>
    i.topics.some((t) =>
      ["systems", "cloud-native", "kubernetes", "rust"].includes(t.toLowerCase()),
    ),
  ).length;
  const dbCount = allItems.filter((i) =>
    i.topics.some((t) => ["database", "caching", "backend"].includes(t.toLowerCase())),
  ).length;

  const displayName = profile?.name?.split(/\s+/)[0] ?? null;
  const planLabel = isBillingEnabled()
    ? `${(profile?.plan ?? "FREE").toUpperCase()} SUBSCRIBER`
    : "EARLY ACCESS";

  return (
    <div className="space-y-6 sm:space-y-8 w-full">
      <DashboardHeader
        displayName={displayName}
        planLabel={planLabel}
        currentDateFormatted={currentDateFormatted}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
      />

      {!profileLoading && profile && !profile.telegramChatId && !guideDismissed && (
        <Card className="border-accent/40 bg-accent/5 p-5 sm:p-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-2.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="success" className="gap-1.5">
                  <Send className="h-3 w-3" />
                  <span>Quick Setup</span>
                </Badge>
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-foreground">
                  Connect Telegram to receive morning text &amp; audio briefings
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-muted-foreground max-w-3xl leading-relaxed">
                1. Click <strong>Connect Telegram Bot</strong> below to generate your verified
                one-time link. 2. Open Telegram and tap <strong>Start</strong> in{" "}
                <span className="font-mono text-foreground">@first_cup_tech_bot</span>. 3. Click{" "}
                <strong>Check Connection</strong> to verify.
              </p>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  isLoading={isLinkingTelegram}
                  onClick={handleConnectTelegram}
                  className="gap-1.5 cursor-pointer font-semibold"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Connect Telegram Bot</span>
                </Button>

                {telegramLink && (
                  <a
                    href={telegramLink.deepLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/15 px-3 py-1.5 text-xs font-semibold text-accent hover:bg-accent/25 transition-colors"
                  >
                    <span>Open @{telegramLink.botUsername}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  isLoading={isCheckingTelegram}
                  onClick={() => void handleCheckTelegramConnection(false)}
                  className="gap-1.5 cursor-pointer text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Check Connection</span>
                </Button>

                <Link
                  href="/preferences"
                  className="text-xs font-medium text-muted-foreground hover:text-foreground underline underline-offset-4 px-1"
                >
                  Manage in Preferences
                </Link>
              </div>

              {telegramLink && (
                <p className="text-[11px] font-mono text-muted-foreground break-all pt-1">
                  Fallback inside @{telegramLink.botUsername}: /start {telegramLink.token}
                </p>
              )}

              {telegramCheckMessage && (
                <p className="text-xs text-muted-foreground pt-1" role="status">
                  {telegramCheckMessage}
                </p>
              )}

              {telegramLinkError && (
                <p className="text-xs text-destructive pt-1" role="alert">
                  {telegramLinkError}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={handleDismissGuide}
              aria-label="Dismiss Telegram setup guide"
              className="self-end lg:self-start rounded-lg p-1.5 text-muted-foreground hover:bg-muted/60 hover:text-foreground cursor-pointer transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </Card>
      )}

      {loadError && !isLoading ? (
        <DigestErrorState message={loadError} onRetry={loadDigest} />
      ) : (
        <>
          <AudioDigestPlayer
            digest={digest}
            isPlaying={isPlaying}
            currentTime={currentTime}
            playbackSpeed={playbackSpeed}
            showTranscript={showTranscript}
            audioRef={audioRef}
            onTogglePlay={handleTogglePlay}
            onSkipBack={handleSkipBack}
            onSkipForward={handleSkipForward}
            onNudge={handleNudge}
            onCycleSpeed={handleCycleSpeed}
            onSeek={handleSeek}
            onToggleTranscript={() => setShowTranscript(!showTranscript)}
            onTimeUpdate={(e) => {
              setCurrentTime(Math.floor(e.currentTarget.currentTime));
            }}
            onEnded={() => {
              setIsPlaying(false);
              setCurrentTime(0);
            }}
          />

          <DashboardStats digest={digest} isLoading={isLoading} savedCount={savedIds.size} />

          <IntelligenceFeed
            items={allItems}
            filteredItems={filteredItems}
            isLoading={isLoading}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            searchQuery={searchQuery}
            onClearSearch={() => setSearchQuery("")}
            savedIds={savedIds}
            onToggleBookmark={toggleBookmark}
            feedbackSent={feedbackSent}
            onFeedback={handleFeedback}
            allCount={allItems.length}
            aiCount={aiCount}
            systemsCount={systemsCount}
            dbCount={dbCount}
          />
        </>
      )}
    </div>
  );
}
