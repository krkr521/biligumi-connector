import type { CollectionState, CollectionWriteScope } from "../types/collection";
import type { EpisodeListState, AutoWatchObservation } from "../types/episodes";
import type { MappingTable, SegmentProgress } from "../types/mapping";

declare const STORAGE: Readonly<Record<string, string>>;
declare const DEFAULT_OPED_SKIP_SECONDS: number;
declare const DEFAULT_OPED_SKIP_HOTKEY: string;
declare function readValue(key: string, fallback: string): string;
declare function readValue(key: string, fallback: number): string | number;
declare function normalizeDanmakuFavorites(raw: unknown): { id: string; text: string }[];
declare function normalizeScoreDetailMode(mode: string): "simple" | "complex";
declare function normalizeOpedSkipSeconds(seconds: string | number): number;
declare function normalizeHotkey(key: string): string;
declare const readJsonValue: typeof import("./episodes").readJsonValue;
declare const readListValue: typeof import("./input").readListValue;
declare const normalizeCollectionMappings: typeof import("./episode-recognition").normalizeCollectionMappings;
declare const normalizeCollectionSegmentProgress: typeof import("./collection-layout").normalizeCollectionSegmentProgress;
declare const normalizeAnimeMovieClassifications: typeof import("./long-video").normalizeAnimeMovieClassifications;

// Validate the startup values against the same contracts used by the request,
// mapping and playback code. The remaining keys belong to the JS presentation layer.
type CoreState = CollectionState & EpisodeListState & AutoWatchObservation & {
  pageKey: string;
  routeSelectionKey: string;
  collectionMappings: MappingTable;
  collectionSegmentProgress: Record<string, SegmentProgress>;
  whitelist: string[];
  apiRelayAutoFallbackEnabled: boolean;
  autoWatchAuthBlocked: boolean;
  autoWatchRateLimitRetryAt: number;
  autoEpisodeSyncing: boolean;
  autoEpisodeSyncLastKey: string;
};

  const state = {
    pageKey: "",
    routeSelectionKey: "",
    rawTitle: "",
    pageTitle: "",
    officialBangumiPlayingSection: null,
    username: "",
    accountId: null,
    accountVersion: 0,
    token: readValue(STORAGE.token, ""),
    bindings: readJsonValue(STORAGE.bindings, {}),
    bindingSubjects: readJsonValue(STORAGE.bindingSubjects, {}),
    collectionMappings: normalizeCollectionMappings(readJsonValue(STORAGE.collectionMappings, {})),
    collectionSegmentProgress: normalizeCollectionSegmentProgress(readJsonValue(STORAGE.collectionSegmentProgress, {})),
    whitelist: readListValue(STORAGE.whitelist, []),
    whitelistLabels: readJsonValue(STORAGE.whitelistLabels, {}),
    subjectId: null,
    subject: null,
    subjectSearchOpen: false,
    subjectBundleContext: null,
    collectionWriteCount: 0,
    collectionWriteVersion: 0,
    routeRefreshPending: false,
    routeSubjectReuse: null,
    subjectInfoLinks: {},
    subjectInfoWebRows: [],
    characters: [],
    characterError: "",
    subjectImageRelayBase: "",
    previewSubject: null,
    previewCharacters: [],
    previewCharacterError: "",
    previewImageRelayBase: "",
    previewCharacterKey: "",
    previewCharacterBusy: false,
    previewCharacterFailedKey: "",
    collection: null,
    episodes: [],
    episodeCollections: [],
    currentEpisodeNo: null,
    standaloneEpisodeInference: null,
    currentEpisodeNumberSource: "",
    bindingGuardMessage: "",
    busy: false,
    scoreDetailMode: normalizeScoreDetailMode(readValue(STORAGE.scoreDetailMode, "simple")),
    panelCollapsed: readValue(STORAGE.panelCollapsed, "0") === "1",
    settingsOpen: false,
    apiRelayAutoFallbackEnabled: readValue(STORAGE.apiRelayAutoFallback, "0") === "1",
    apiRelayAutoFallbackConfirmationPending: false,
    collectionEditorOpen: false,
    collectionEditorContext: null,
    collectionRefreshContext: null,
    collectionEditContext: null,
    collectionWriteScopes: new Map<string, CollectionWriteScope>(),
    collectionDeleteConfirmContext: null,
    pendingCollection: null,
    message: "",
    error: "",
    searchResults: [],
    nonMainPreviewEnabled: true,
    autoWatchThresholds: readJsonValue(STORAGE.autoWatchThresholds, {}),
    opedSkips: readJsonValue(STORAGE.opedSkips, {}),
    opedSkipSeconds: normalizeOpedSkipSeconds(readValue(STORAGE.opedSkipSeconds, DEFAULT_OPED_SKIP_SECONDS)),
    opedSkipHotkey: normalizeHotkey(readValue(STORAGE.opedSkipHotkey, DEFAULT_OPED_SKIP_HOTKEY)),
    subjectInfoPanelEnabled: readValue(STORAGE.subjectInfoPanel, "0") === "1",
    characterStripEnabled: readValue(STORAGE.characterStrip, "1") !== "0",
    danmakuFavorites: normalizeDanmakuFavorites(readJsonValue(STORAGE.danmakuFavorites, [])),
    longVideoEpisodeGuessEnabled: readValue(STORAGE.longVideoEpisodeGuess, "0") === "1",
    longVideoEpisodeOffsets: readJsonValue(STORAGE.longVideoEpisodeOffsets, {}),
    longVideoEpisodeVideoOffsets: readJsonValue(STORAGE.longVideoEpisodeVideoOffsets, {}),
    longVideoEpisodeModes: readJsonValue(STORAGE.longVideoEpisodeModes, {}),
    animeMovieClassifications: normalizeAnimeMovieClassifications(readJsonValue(STORAGE.animeMovieClassifications, {})),
    disabledAutoProgressVideos: readJsonValue(STORAGE.disabledAutoProgressVideos, {}),
    longVideoEpisodeGuess: null,
    longVideoEpisodeRenderKey: "",
    longVideoDetectionCache: null,
    longVideoDetectionKeyMemo: null,
    longVideoBindingPrompt: null,
    inlineConfirm: null,
    apiRelayPrompt: null,
    apiRelayRetryNotice: null,
    longVideoIdentifyDismissedKey: "",
    nonMainResults: [],
    nonMainKeyword: "",
    nonMainBusy: false,
    nonMainError: "",
    nonMainSearched: false,
    nonMainSearchSeq: 0,
    standaloneSearchExpanded: false,
    syncHistory: readJsonValue(STORAGE.syncHistory, {}),
    autoEpisodeSyncing: false,
    autoEpisodeSyncLastKey: "",
    autoWatchBoundary: null,
    autoWatchLastVideoKey: "",
    autoWatchLastVideoTime: 0,
    autoWatchLastObservedAt: 0,
    autoWatchSawHiddenSinceLastObservation: false,
    autoWatchSeekStartTime: null,
    autoWatchBlockedKey: "",
    autoWatchAuthBlocked: false,
    autoWatchRateLimitRetryAt: 0,
    autoWatchFailures: {},
  } satisfies CoreState & Record<string, unknown>;
