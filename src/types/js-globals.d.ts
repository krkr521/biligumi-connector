import type { DanmakuFavorite } from "./initial-state";
import type { CollectionOperationContext, RelayHost, RelayMode, RelayScope, RetryContext, RetryNotice } from "./collection";
import type { BilibiliPageState, BilibiliVideo, InferenceSubject, VideoOwner } from "./inference";
import type { CollectionPart } from "./mapping";
import type { BindingPrompt, IsCurrentRequest, RouteContext } from "./storage";
import type { CollectionEditorContext } from "./transport";
import type { RangeProposal } from "../shared/mapping";

type StorageKey =
  | "animeMovieClassifications" | "apiRelayAutoFallback" | "autoWatchThresholds" | "bindingSubjects"
  | "bindings" | "characterStrip" | "collectionMappings" | "collectionSegmentProgress"
  | "danmakuFavorites" | "deleteBridge" | "disabledAutoProgressVideos" | "longVideoEpisodeGuess"
  | "longVideoEpisodeModes" | "longVideoEpisodeOffsets" | "longVideoEpisodeVideoOffsets" | "nonMainPreview"
  | "opedSkipHotkey" | "opedSkipSeconds" | "opedSkips" | "panelCollapsed"
  | "scoreDetailMode" | "subjectInfoPanel" | "syncHistory" | "episodeChange" | "token" | "tokenRevision"
  | "whitelist" | "whitelistLabels";

// Shared JavaScript runs in the same classic-script closure as the TS
// fragments. Keep one signature per JS symbol, and use typeof import for
// calls between typed modules. These declarations are absent from the worker.
declare global {
  const ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_AGE_MS: number;
  const ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_ENTRIES: number;
  const ANIME_MOVIE_MIN_EPISODE_DURATION_SECONDS: number;
  const API_BASE: string;
  const API_RELAY_ID: string;
  const AUTO_PREVIEW_TITLE_PATTERN: RegExp;
  const AUTO_WATCH_FAILURE_COOLDOWN_BASE_MS: number;
  const AUTO_WATCH_FAILURE_RECORD_MAX_KEYS: number;
  const AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: number;
  const AUTO_WATCH_MAX_FAILURE_ROUNDS: number;
  const AUTO_WATCH_RATE_LIMIT_DEFAULT_SECONDS: number;
  const AUTO_WATCH_RATE_LIMIT_MAX_SECONDS: number;
  const AUTO_WATCH_TIMEUPDATE_MIN_INTERVAL_MS: number;
  const BGM_API_AUTO_FALLBACK_PROBE_TIMEOUT_MS: number;
  const BGM_API_RELAYS: Readonly<Record<RelayHost, string>>;
  const BGM_API_REQUEST_TIMEOUT_MS: number;
  const BGM_WEB_BASE: string;
  const BINDINGS_LOCK_NAME: string;
  const COLLECTION_COMMENT_MAX_LENGTH: number;
  const COLLECTION_PART_ROWS_CACHE_MS: number;
  const COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS: number;
  const COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES: number;
  const DANMAKU_FAVORITES_OVERLAY_ID: string;
  const DEFAULT_EPISODE_DURATION_SECONDS: number;
  const DEFAULT_LONG_VIDEO_EPISODE_OFFSET_SECONDS: number;
  const DEFAULT_OPED_SKIP_SECONDS: number;
  const DELETE_BRIDGE_PARAM: string;
  const DELETE_BRIDGE_TTL_MS: number;
  const DELETE_VERIFY_ATTEMPTS: number;
  const DELETE_VERIFY_POLL_MS: number;
  const EPISODE_MARKER_SOURCE: string;
  const EPISODE_NUMBER_SOURCE: string;
  const EPISODE_RANGE_MARKER_SOURCE: string;
  const EPISODE_TOOLTIP_ID: string;
  const LABELED_EPISODE_RANGE_SOURCE: string;
  const LONG_VIDEO_AUTO_MARK_OVERFLOW_TOLERANCE_SECONDS: number;
  const LONG_VIDEO_BIND_WAIT_TIMEOUT_MS: number;
  const LONG_VIDEO_DETECTION_KEY_MEMO_MS: number;
  const LONG_VIDEO_DISPLAY_OVERFLOW_TOLERANCE_SECONDS: number;
  const LONG_VIDEO_MIN_DURATION_SECONDS: number;
  const MAX_COLLECTION_SEGMENTS: number;
  const MIN_COLLECTION_PARSED_PARTS: number;
  const NON_MAIN_EPISODE_PATTERN: RegExp;
  const NON_MAIN_KEYWORD_PATTERN: RegExp;
  const PANEL_ID: string;
  const REQUEST_DEDUP_TTL: number;
  const REQUEST_MAX_RETRIES: number;
  const REQUEST_RETRY_BASE_MS: number;
  const SCRIPT_VERSION: string;
  const SETTINGS_ID: string;
  const STORAGE: Readonly<Record<StorageKey, string>>;
  const WHITELIST_NEWS_NON_MAIN_PATTERN: RegExp;
  const bgmApiRetryRequests: Map<object, RetryNotice>;
  function advancePanelLoad(label: string, loadId?: number): void;
  function beginLongVideoBindingWait(subjectId: number, context: RouteContext, options: { isCurrentRequest: IsCurrentRequest }): void;
  function beginPanelLoad(total: number, label: string): number;
  function canReuseOfficialDirectBinding(subjectId: number, bindingKey?: string, reportConflict?: boolean): boolean;
  function bindSubject(subjectId: number, context?: RouteContext, isCurrentRequest?: IsCurrentRequest): Promise<void>;
  function captureBgmApiRetryContext(): RetryContext;
  function clearLongVideoBindingPrompt(): void;
  function ensureOfficialCharacterStripPreview(): void;
  function ensureToken(): void;
  function finishPanelLoad(loadId?: number): void;
  function getAutoWatchScopeKey(): string;
  function getAutoWatchThreshold(): number;
  function getBilibiliCollectionTitle(): string;
  function getBvIdFromUrl(): string;
  function getCollectionBindingStartOptions(context: CollectionPart): { sourceStart: number }[];
  function getCurrentBinding(scheduleMigration?: (run: () => void) => void): number | null;
  function getDeclaredTotalEpisodeCount(subject: InferenceSubject): number | null;
  function getDirectBindingKeysForCurrentPage(): string[];
  function getInitialOwnerInfo(initial: BilibiliPageState, videoData: BilibiliVideo): VideoOwner;
  function getOfficialBangumiSectionTitle(): string;
  function getOfficialBangumiPlayingEpisodeId(): string;
  function isOfficialBangumiExtraTitle(value: string): boolean;
  function isOfficialBangumiEpisodeExtra(episodeId: string, snapshot?: BilibiliPageState): boolean;
  function getOpedSkipConfig(): { enabled: boolean; seconds: number };
  function getPageInitialState(): BilibiliPageState;
  function getPageInitialState(options: { fresh: true }): BilibiliPageState | Promise<BilibiliPageState | null>;
  function getPageOwnerInfo(): VideoOwner;
  function getPageTitle(preservePunctuation?: boolean): string;
  function getPrimaryDomOwnerInfo(): VideoOwner;
  function getSeriesTitle(): string;
  function getSubjectInfoHref(value: string): string;
  function getWhitelistCandidates(owner?: VideoOwner): string[];
  function handleOpedSkipButtonClick(event: KeyboardEvent | MouseEvent): void;
  function isBgmApiRetryContextCurrent(context: RetryContext, mode?: RelayMode | "all"): boolean;
  function isVisible(element: Element): boolean;
  function isWhitelistedOwner(): boolean;
  function maybeOfferLongVideoAutoIdentify(video?: HTMLVideoElement | null): boolean;
  function normalizeDanmakuFavorites(raw: unknown): DanmakuFavorite[];
  function normalizeScoreDetailMode(mode: string): "simple" | "complex";
  function normalizeOpedSkipSeconds(seconds: string | number): number;
  function cleanOwnerName(text: string): string;
  function pruneWhitelistLabels(labels: Record<string, string>, items: string[]): Record<string, string>;
  function normalizeSubjectInfoKey(key: string): string;
  function normalizeSubjectInfoLinkText(value: string): string;
  function normalizeWhitelistToken(value: string): string;
  function refreshCollectionAfterSave(context: CollectionOperationContext, searchSeq?: number): Promise<void>;
  function remountSettingsDialog(): void;
  function removeCharacterStrip(): void;
  function removeModal(): void;
  function removeSubjectInfoPanel(): void;
  function render(preserveContent?: boolean): void;
  function requestBangumiFirstPartyDelete(
    subjectId: number, username: string, token: string, context: CollectionOperationContext,
  ): Promise<void>;
  function resolveLongVideoBindingSubject(subjectId: number | null): InferenceSubject | null;
  function retryNonMainPreviewSearch(relayScope: RelayScope, keyword?: string): void;
  function reviseCollectionRangeBindingProposal(proposal: RangeProposal, sourceStart: number): RangeProposal;
  function searchSubjects(options: { relayScope: RelayScope; keyword?: string; literal?: boolean }): Promise<void>;
  function setBusy(message: string, owner?: object): void;
  function setCollectionEditorSaving(context: CollectionEditorContext, saving: boolean): void;
  function settleInlineConfirm(choice: boolean | "secondary"): void;
  function shouldAutoShowOfficialBangumiPanel(): boolean;
  function shouldRenderFullPanel(whitelist?: string[]): boolean;
  function isAutoWatchPageAllowed(): Promise<boolean>;
  function showLongVideoBindingPrompt(subjectId: number, context: RouteContext, options: BindingPrompt): void;
  function stripOfficialBangumiProgressSuffix(value: string): string;
  function syncCharacterStrip(): void;
  function syncSubjectInfoPanel(): void;
  let autoWatchTimeupdateLastRunAt: number;
  let bindingsUpdateQueue: Promise<unknown>;
  let episodeContextObserver: MutationObserver | null;
  let episodeContextObserverStopTimer: number;
  let episodeContextRefreshSeq: number;
  let episodeContextRefreshTimer: number;
  let episodeTooltipViewportBound: boolean;
  let routeRefreshSeq: number;
  let subjectBindRequestSeq: number;
  let subjectSearchSeq: number;
}
