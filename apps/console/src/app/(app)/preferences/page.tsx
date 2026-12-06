"use client";

import { createApiClient } from "@repo/api-client";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Label,
  Select,
  SelectOption,
  Switch,
} from "@repo/ui";
import {
  AlertCircle,
  Clock,
  ExternalLink,
  Headphones,
  Layers,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
} from "lucide-react";
import * as React from "react";
import { useProfile } from "../../../lib/use-profile";

export interface TopicOption {
  id: string;
  label: string;
  category: string;
  description: string;
}

type SkillLevel = "beginner" | "intermediate" | "advanced";

const TOPIC_CATALOG: TopicOption[] = [
  {
    id: "ai",
    label: "Artificial Intelligence & LLMs",
    category: "AI & Models",
    description:
      "Frontier model releases, reasoning techniques, agent frameworks, and inference optimization.",
  },
  {
    id: "systems",
    label: "Distributed Systems & Rust",
    category: "Infrastructure",
    description:
      "Consensus algorithms, kernel architecture, memory safety, and high-throughput networking.",
  },
  {
    id: "backend",
    label: "Backend Architecture & Bun",
    category: "Runtimes",
    description:
      "Microservices design, API gateways, Bun/Node execution engines, and async streaming.",
  },
  {
    id: "frontend",
    label: "Frontend & Next.js",
    category: "Web & UI",
    description:
      "React Server Components, Next.js architecture, Tailwind v4, web performance, and edge rendering.",
  },
  {
    id: "database",
    label: "Postgres & Vector Databases",
    category: "Data",
    description:
      "pgvector embeddings, indexing algorithms, distributed SQL, and vector similarity search.",
  },
  {
    id: "devops",
    label: "Cloud & DevOps",
    category: "Cloud",
    description:
      "Kubernetes orchestration, container runtimes, GitOps pipelines, and multi-cloud resilience.",
  },
  {
    id: "security",
    label: "Cybersecurity & Auth",
    category: "Security",
    description:
      "Zero-trust architectures, OAuth2/OIDC, cryptographic protocols, and supply chain security.",
  },
];

const AUDIO_SPEEDS = [
  { value: "1", label: "1.0x — Standard Speed" },
  { value: "1.25", label: "1.25x — Brisk Briefing" },
  { value: "1.5", label: "1.5x — Rapid Listen" },
  { value: "2", label: "2.0x — Double Speed" },
];

export default function PreferencesPage() {
  // Real persisted user-facing preferences
  const [selectedTopics, setSelectedTopics] = React.useState<string[]>([
    "ai",
    "systems",
    "backend",
    "database",
  ]);
  const [audioEnabled, setAudioEnabled] = React.useState(true);
  const [playbackSpeed, setPlaybackSpeed] = React.useState("1");
  const [emailDigest, setEmailDigest] = React.useState(false);
  const [channelEnabled, setChannelEnabled] = React.useState(false);

  // Telegram verified profile state
  const { refresh: refreshGlobalProfile } = useProfile();
  const [telegramId, setTelegramId] = React.useState("");
  const [telegramUsername, setTelegramUsername] = React.useState("");
  const [isCheckingTelegram, setIsCheckingTelegram] = React.useState(false);
  const [telegramCheckMessage, setTelegramCheckMessage] = React.useState<{
    kind: "success" | "info" | "error";
    text: string;
  } | null>(null);
  const [telegramLink, setTelegramLink] = React.useState<{
    deepLink: string;
    botUsername: string;
    token: string;
    expiresInSeconds: number;
  } | null>(null);
  const [isLinkingTelegram, setIsLinkingTelegram] = React.useState(false);
  const [telegramLinkError, setTelegramLinkError] = React.useState("");

  // Skill level preserved transparently from account
  const [skillLevel, setSkillLevel] = React.useState<SkillLevel>("intermediate");

  // Save / Load State
  const [isSaving, setIsSaving] = React.useState(false);
  const [saveStatus, setSaveStatus] = React.useState<"idle" | "success" | "error">("idle");
  const [saveMessage, setSaveMessage] = React.useState("");
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState("");

  const refreshTelegramProfile = React.useCallback(
    async (silent = false) => {
      setIsCheckingTelegram(true);
      try {
        const client = createApiClient();
        const profileRes = await client.user.me.$get();
        if (!profileRes.ok) {
          if (!silent) {
            setTelegramCheckMessage({
              kind: "error",
              text: `Could not verify Telegram status (HTTP ${profileRes.status}). Please try again.`,
            });
          }
          return;
        }
        const profileData = await profileRes.json();
        const chatId = profileData?.user?.telegramChatId;
        const username = profileData?.user?.telegramUsername;
        const nextChatId = typeof chatId === "string" ? chatId : "";
        const nextUsername = typeof username === "string" ? username : "";
        setTelegramId(nextChatId);
        setTelegramUsername(nextUsername);
        if (nextChatId.length > 0) {
          setChannelEnabled(true);
          setTelegramLink(null);
          setTelegramCheckMessage({
            kind: "success",
            text: nextUsername
              ? `Connected to @${nextUsername}! Daily Telegram delivery is enabled.`
              : "Telegram account connected! Daily Telegram delivery is enabled.",
          });
          void refreshGlobalProfile();
        } else if (!silent) {
          setTelegramCheckMessage({
            kind: "info",
            text: "Not linked yet. Open @first_cup_tech_bot using the Open button, tap Start in Telegram, then click Check Connection.",
          });
        }
      } catch {
        if (!silent) {
          setTelegramCheckMessage({
            kind: "error",
            text: "Could not reach the server to verify your Telegram connection.",
          });
        }
      } finally {
        setIsCheckingTelegram(false);
      }
    },
    [refreshGlobalProfile],
  );

  React.useEffect(() => {
    if (!telegramLink || telegramId) return;
    const poll = () => {
      if (document.visibilityState === "visible") {
        void refreshTelegramProfile(true);
      }
    };
    const intervalId = window.setInterval(poll, 3000);
    window.addEventListener("focus", poll);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", poll);
    };
  }, [telegramLink, telegramId, refreshTelegramProfile]);

  React.useEffect(() => {
    let cancelled = false;

    async function loadPreferences() {
      try {
        const client = createApiClient();
        const res = await client.user.preferences.$get();
        if (!cancelled && !res.ok) {
          setLoadError(`We could not load your preferences (HTTP ${res.status}).`);
          setIsLoading(false);
          return;
        }
        const data = res.ok ? await res.json() : null;
        const preferences = data?.preferences;
        if (cancelled) return;

        if (preferences) {
          if (Array.isArray(preferences.topics) && preferences.topics.length > 0) {
            setSelectedTopics(preferences.topics as string[]);
          }
          if (typeof preferences.skillLevel === "string") {
            setSkillLevel(preferences.skillLevel as SkillLevel);
          }
          if (typeof preferences.audioEnabled === "boolean") {
            setAudioEnabled(preferences.audioEnabled);
          }
          if (typeof preferences.channelEnabled === "boolean") {
            setChannelEnabled(preferences.channelEnabled);
          }
          if (typeof preferences.playbackSpeed === "number") {
            const normalized = String(preferences.playbackSpeed);
            setPlaybackSpeed(normalized === "1.0" ? "1" : normalized);
          }
          if (typeof preferences.emailDigest === "boolean") {
            setEmailDigest(preferences.emailDigest);
          }
        }

        const profileRes = await client.user.me.$get();
        if (!cancelled && profileRes.ok) {
          const profileData = await profileRes.json();
          const chatId = profileData?.user?.telegramChatId;
          const username = profileData?.user?.telegramUsername;
          if (typeof chatId === "string") {
            setTelegramId(chatId);
          }
          if (typeof username === "string") {
            setTelegramUsername(username);
          }
        }

        if (!cancelled) {
          setLoadError("");
          setIsLoading(false);
        }
      } catch {
        if (!cancelled) {
          setLoadError("We could not load your preferences. Please reload the page.");
          setIsLoading(false);
        }
      }
    }

    loadPreferences();
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleTopic = (id: string, checked: boolean) => {
    setSaveStatus("idle");
    setSelectedTopics((prev) => (checked ? [...prev, id] : prev.filter((t) => t !== id)));
  };

  const handleResetDefaults = () => {
    setSelectedTopics(["ai", "systems", "backend", "database"]);
    setAudioEnabled(true);
    setPlaybackSpeed("1");
    setEmailDigest(false);
    setSaveStatus("idle");
    setSaveMessage("");
  };

  const handleGenerateTelegramLink = async () => {
    setIsLinkingTelegram(true);
    setTelegramLinkError("");
    setTelegramCheckMessage(null);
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

  const handleSave = async () => {
    setIsSaving(true);
    setSaveStatus("idle");
    setSaveMessage("");

    try {
      const client = createApiClient();
      const payload = {
        topics: selectedTopics,
        deliveryHour: 0,
        timezone: "UTC",
        skillLevel,
        audioEnabled,
        channelEnabled: Boolean(telegramId.trim()) && channelEnabled,
        deliveryCadence: "daily" as const,
        voicePersona: "alloy",
        playbackSpeed: Number.parseFloat(playbackSpeed) || 1,
        emailDigest,
        emailAlerts: false,
      };

      const res = await client.user.preferences.$put({
        json: payload,
      });

      if (!res.ok) {
        const errorData = (await res.json().catch(() => null)) as unknown as {
          error?: string;
        } | null;
        setSaveStatus("error");
        setSaveMessage(
          errorData?.error ??
            `Your preferences were not saved (HTTP ${res.status}). Please try again.`,
        );
        return;
      }

      setSaveStatus("success");
      setSaveMessage(
        `Saved ${selectedTopics.length} topic interests, audio settings, and active delivery channels.`,
      );
    } catch {
      setSaveStatus("error");
      setSaveMessage(
        "Your preferences were not saved — the server could not be reached. Please try again.",
      );
    } finally {
      setIsSaving(false);
      setTimeout(() => {
        setSaveStatus("idle");
      }, 6000);
    }
  };

  return (
    <div className="space-y-8 w-full pb-12">
      {/* Header */}
      <div className="border-b border-border/40 pb-6">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
          Subscriber Preferences
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Configure your topic interests, audio playback speed, email delivery, and Telegram bot
          connection.
        </p>
      </div>

      {/* Load failure banner */}
      {loadError && (
        <Alert variant="destructive" role="alert">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Preferences Unavailable</AlertTitle>
          <AlertDescription className="text-xs mt-0.5">{loadError}</AlertDescription>
        </Alert>
      )}

      {/* Save Success Alert Banner */}
      {saveStatus === "success" && (
        <Alert variant="success" className="animate-in fade-in-50 duration-200">
          <AlertTitle className="font-semibold text-sm">Preferences Synchronized</AlertTitle>
          <AlertDescription className="text-xs mt-0.5">{saveMessage}</AlertDescription>
        </Alert>
      )}

      {/* Save Failure Alert Banner */}
      {saveStatus === "error" && (
        <Alert variant="destructive" role="alert" className="animate-in fade-in-50 duration-200">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle className="font-semibold text-sm">Preferences Not Saved</AlertTitle>
          <AlertDescription className="text-xs mt-0.5">{saveMessage}</AlertDescription>
        </Alert>
      )}

      {/* 1. Tracked Topics */}
      <Card className="border-border/80 bg-card shadow-xs">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 space-y-0 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-accent" />
              <CardTitle className="text-base font-bold">Topic Interests</CardTitle>
            </div>
            <CardDescription className="text-xs mt-1">
              Highlight topics you follow across your daily engineering briefings.
            </CardDescription>
          </div>
          <Badge variant="outline" className="font-mono text-xs self-start sm:self-auto">
            {selectedTopics.length} of {TOPIC_CATALOG.length} Active
          </Badge>
        </CardHeader>

        <CardContent className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2">
          {TOPIC_CATALOG.map((topic) => {
            const isChecked = selectedTopics.includes(topic.id);
            return (
              <div
                key={topic.id}
                className={`flex items-start sm:items-center justify-between gap-4 p-3.5 rounded-xl border transition-colors ${
                  isChecked
                    ? "border-accent/30 bg-accent/5"
                    : "border-border/50 bg-background/50 hover:bg-muted/30"
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-foreground">{topic.label}</span>
                    <Badge variant={isChecked ? "success" : "secondary"} className="text-[10px]">
                      {topic.category}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {topic.description}
                  </p>
                </div>
                <div className="pt-1 sm:pt-0 shrink-0">
                  <Switch
                    checked={isChecked}
                    onCheckedChange={(val) => toggleTopic(topic.id, val)}
                    aria-label={`Toggle subscription for ${topic.label}`}
                  />
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* 2. Audio & Global Publishing Schedule */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="border-border/80 bg-card shadow-xs">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Headphones className="h-4 w-4 text-accent" />
                <CardTitle className="text-base font-bold">Daily Audio Briefing</CardTitle>
              </div>
              <Switch
                checked={audioEnabled}
                onCheckedChange={setAudioEnabled}
                aria-label="Toggle voice briefings"
              />
            </div>
            <CardDescription className="text-xs mt-1">
              Include the narrated MP3 briefing alongside your written edition and Telegram message.
            </CardDescription>
          </CardHeader>

          {audioEnabled && (
            <CardContent className="space-y-3 pt-2">
              <div className="space-y-1.5">
                <Label htmlFor="playback-speed">Default Player Speed</Label>
                <Select
                  id="playback-speed"
                  value={playbackSpeed}
                  onChange={(e) => setPlaybackSpeed(e.target.value)}
                >
                  {AUDIO_SPEEDS.map((sp) => (
                    <SelectOption key={sp.value} value={sp.value}>
                      {sp.label}
                    </SelectOption>
                  ))}
                </Select>
                <p className="text-[11px] text-muted-foreground">
                  Applied automatically whenever you open the dashboard audio player.
                </p>
              </div>
            </CardContent>
          )}
        </Card>

        <Card className="border-border/80 bg-card shadow-xs">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-accent" />
                <CardTitle className="text-base font-bold">Global Dispatch Schedule</CardTitle>
              </div>
              <Badge variant="outline" className="font-mono text-[10px] uppercase">
                Daily
              </Badge>
            </div>
            <CardDescription className="text-xs mt-1">
              One shared daily edition is compiled and delivered automatically each morning.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2">
            <div className="rounded-xl border border-border/60 bg-background/60 p-4 space-y-1">
              <div className="text-sm font-semibold text-foreground font-mono">
                00:00 UTC &middot; 06:00 AM BST
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                New briefings publish simultaneously on the web reader, Console dashboard, Email,
                and Telegram once compilation and audio synthesis complete.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 3. Delivery Channels */}
      <Card className="border-border/80 bg-card shadow-xs">
        <CardHeader className="pb-4">
          <div className="flex items-center gap-2">
            <Send className="h-4 w-4 text-accent" />
            <CardTitle className="text-base font-bold">Delivery Channels</CardTitle>
          </div>
          <CardDescription className="text-xs mt-1">
            Choose where each morning edition is delivered.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5 pt-2">
          {/* Email Toggle */}
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-border/40">
            <div className="space-y-0.5 min-w-0">
              <span className="text-sm font-semibold text-foreground">
                Daily Morning Briefing Email (Optional)
              </span>
              <p className="text-xs text-muted-foreground">
                Off by default for signed-up accounts (Telegram is used by default). Enable this to
                also receive the formatted HTML edition in your inbox.
              </p>
            </div>
            <Switch
              checked={emailDigest}
              onCheckedChange={setEmailDigest}
              aria-label="Toggle daily email digest"
            />
          </div>

          {/* Telegram Channel */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-foreground">Telegram Delivery</span>
                  <Badge variant={telegramId ? "success" : "secondary"} className="text-[10px]">
                    {telegramId
                      ? telegramUsername
                        ? `Linked (@${telegramUsername})`
                        : `Linked (${telegramId})`
                      : "Not linked"}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {telegramId
                    ? "Your Telegram chat is verified with @first_cup_tech_bot."
                    : "Link your Telegram account with @first_cup_tech_bot to receive your daily summary and audio file directly in Telegram."}
                </p>
              </div>
              <Switch
                checked={Boolean(telegramId) && channelEnabled}
                disabled={!telegramId}
                onCheckedChange={setChannelEnabled}
                aria-label="Toggle Telegram delivery"
              />
            </div>

            <div className="rounded-xl border border-border/60 bg-background/60 p-4 space-y-3">
              <p className="text-xs text-muted-foreground">
                <strong>How linking works:</strong> Click{" "}
                <span className="text-foreground font-medium">
                  {telegramId ? "Reconnect Telegram Bot" : "Connect Telegram Bot"}
                </span>
                , open <span className="font-mono text-foreground">@first_cup_tech_bot</span> in
                Telegram, press <strong>Start</strong>, then click{" "}
                <span className="text-foreground font-medium">Check Connection</span>.
              </p>

              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  variant="outline"
                  size="sm"
                  type="button"
                  isLoading={isLinkingTelegram}
                  onClick={handleGenerateTelegramLink}
                  className="text-xs cursor-pointer gap-1.5"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{telegramId ? "Reconnect Telegram Bot" : "Connect Telegram Bot"}</span>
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
                  variant="ghost"
                  size="sm"
                  type="button"
                  isLoading={isCheckingTelegram}
                  onClick={() => void refreshTelegramProfile(false)}
                  className="text-xs cursor-pointer gap-1.5"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Check Connection</span>
                </Button>
              </div>

              {telegramLink && (
                <p className="text-[11px] text-muted-foreground font-mono break-all">
                  Link expires in {Math.round(telegramLink.expiresInSeconds / 60)}m. Manual fallback
                  command inside @{telegramLink.botUsername}: /start {telegramLink.token}
                </p>
              )}

              {telegramCheckMessage && (
                <p
                  className={`text-xs ${
                    telegramCheckMessage.kind === "success"
                      ? "text-accent font-medium"
                      : telegramCheckMessage.kind === "error"
                        ? "text-destructive"
                        : "text-muted-foreground"
                  }`}
                  role="status"
                >
                  {telegramCheckMessage.text}
                </p>
              )}

              {telegramLinkError && (
                <p className="text-[11px] text-destructive" role="alert">
                  {telegramLinkError}
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-border/40">
        <Button
          variant="outline"
          size="sm"
          type="button"
          onClick={handleResetDefaults}
          className="gap-2 cursor-pointer text-xs self-start sm:self-auto"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Reset Defaults</span>
        </Button>

        <Button
          variant="primary"
          type="button"
          isLoading={isSaving}
          disabled={isLoading || Boolean(loadError)}
          onClick={handleSave}
          className="gap-2 font-semibold cursor-pointer shadow-sm w-full sm:w-auto"
        >
          <Save className="h-4 w-4" />
          <span>Save Preferences</span>
        </Button>
      </div>
    </div>
  );
}
