"use client";

import { createApiClient } from "@repo/api-client";
import { isBillingEnabled } from "@repo/shared-types/entitlements";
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

  const { profile } = useProfile();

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
    <div className="space-y-8">
      <DashboardHeader
        displayName={displayName}
        planLabel={planLabel}
        currentDateFormatted={currentDateFormatted}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
      />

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
