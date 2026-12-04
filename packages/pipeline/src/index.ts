// =============================================================================
// @repo/pipeline — Shared Pipeline Package
// Used by both apps/api (playground) and apps/worker (production)
// =============================================================================

// AI
export {
  AI_PROVIDER_IDS,
  type AIProviderConfig,
  type AIProviderId,
  type AIProviderStatus,
  type AISettings,
  aiConfigStorage,
  type CompletionOptions,
  generateCompletion,
  generateEmbedding,
  getActiveAIConfig,
  getAIConfigForProvider,
  getAIProviderStatuses,
  getAISettings,
  getDefaultAISettings,
  saveAISettings,
  testAIConnection,
  toSerializableAIConfig,
} from "./ai";
// Audio
export {
  AUDIO_PROVIDERS,
  type AudioProviderId,
  type AudioProviderStatus,
  type AudioSettings,
  type AudioVoiceOption,
  generateAudio,
  getActiveAudioSettings,
  getAudioProviderStatuses,
  getAudioSettings,
  getEnabledProviders,
  getProviderDefinition,
  isProviderConfigured,
  saveAudioSettings,
} from "./audio";
// Sanitize — trust boundary for LLM-generated content
export {
  escapeTelegramHtml,
  isSafeHttpUrl,
  sanitizeHtmlContent,
  sanitizePlainText,
} from "./sanitize";
// Sources
export {
  DEFAULT_SOURCES,
  fetchForemSignals,
  fetchGitHubSignals,
  fetchHackerNewsSignals,
  fetchRedditSignals,
  fetchRssFeedSignals,
  getAllCategories,
  getEnabledSources,
  getSeedFallbackSignals,
  type IngestionResult,
  ingestAllSources,
  ingestFromSources,
  mergeSourceConfig,
  parseRssXml,
  type SourceFetchResult,
} from "./sources";
// Stages
export {
  type AudioScriptOptions,
  calculateEngagementScore,
  calculateFreshnessScore,
  cleanUrl,
  clusterAndPersistStories,
  clusterSignalsInMemory,
  computeContentHash,
  cosineSimilarity,
  deserializeEmbedding,
  EMBEDDING_DIM,
  extractTopics,
  formatBlogDate,
  generateAndPersistBlogPost,
  generateBlogPreview,
  generateDailyAudioScript,
  generateWhyItMatters,
  normalizeSignals,
  processUserCohorts,
  type RankingOptions,
  rankAndSelectStories,
  SOURCE_WEIGHTS,
  serializeEmbedding,
} from "./stages";
// Types
export * from "./types";
