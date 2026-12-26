import type { Platform } from "../types/platform";
import type { CollectionWriteScope, CollectionWriteState, ManualProgressQueue } from "../types/collection";
import type { ConnectorState } from "../types/initial-state";
import type { BindingEvidence } from "../types/storage";

export type {
  initialBoolean, initialNumber, initialSyncEntry, isInitialRecord, normalizeStoredMap,
  isUsableBindingEvidence, normalizeBindings, normalizeBindingEpisodeTotal, normalizeBindingSubjects,
};

declare const readValue: Platform["readValue"];

declare const readJsonValue: typeof import("./episodes").readJsonValue;
declare const readListValue: typeof import("./input").readListValue;
declare const normalizeCollectionMappings: typeof import("./episode-recognition").normalizeCollectionMappings;
declare const normalizeCollectionSegmentProgress: typeof import("./collection-layout").normalizeCollectionSegmentProgress;
declare const normalizeAnimeMovieClassifications: typeof import("./long-video").normalizeAnimeMovieClassifications;

  // Validate the startup snapshot without writing defaults over damaged data.
  function isInitialRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function readInitialMap<T>(key: string, parse: (item: unknown) => T | undefined): Record<string, T> {
    return normalizeStoredMap(readJsonValue(key, {}), parse);
  }

  function normalizeStoredMap<T>(stored: unknown, parse: (item: unknown) => T | undefined): Record<string, T> {
    if (!isInitialRecord(stored)) return {};
    const entries: [string, T][] = [];
    for (const [id, raw] of Object.entries(stored)) {
      const item = parse(raw);
      if (item !== undefined) entries.push([id, item]);
    }
    return Object.fromEntries(entries);
  }

  function initialNumber(value: unknown): number | undefined {
    if (typeof value === "string" && value.trim()) value = Number(value);
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
  }

  function initialBoolean(value: unknown): boolean | undefined {
    return typeof value === "boolean" ? value : undefined;
  }

  function initialOpedSkip(value: unknown): ConnectorState["opedSkips"][string] | undefined {
    if (!isInitialRecord(value)) return;
    const settings: ConnectorState["opedSkips"][string] = {};
    if (typeof value.enabled === "boolean") settings.enabled = value.enabled;
    const seconds = initialNumber(value.seconds);
    if (seconds !== undefined) settings.seconds = seconds;
    return settings;
  }

  function normalizeBindingEpisodeTotal(value: unknown): number | null {
    // Only an explicit zero is evidence of an unfinished series.
    const total = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;
    return typeof total === "number" && Number.isSafeInteger(total) && total >= 0 ? total : null;
  }

  function normalizeBindings(stored: unknown): Record<string, number> {
    const entries: [string, number][] = [];
    if (stored && typeof stored === "object" && !Array.isArray(stored)) {
      for (const [key, value] of Object.entries(stored)) {
        const id = typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;
        if (typeof id === "number" && Number.isSafeInteger(id) && id > 0) entries.push([key, id]);
      }
    }
    return Object.fromEntries(entries);
  }

  // Legacy caches can have an unknown (null) total. Malformed evidence must
  // not be interpreted as an absent record when migrating or updating a key.
  function isUsableBindingEvidence(value: unknown): boolean {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const entry = value as Record<string, unknown>;
    if (Object.hasOwn(entry, "names") && (!Array.isArray(entry.names) || entry.names.some(name => typeof name !== "string"))) return false;
    if (entry.totalEpisodes != null && normalizeBindingEpisodeTotal(entry.totalEpisodes) === null) return false;
    if (!Object.hasOwn(entry, "updatedAt")) return true;
    const time = typeof entry.updatedAt === "string" && /^\d+$/.test(entry.updatedAt) ? Number(entry.updatedAt) : entry.updatedAt;
    return typeof time === "number" && Number.isSafeInteger(time) && time >= 0;
  }

  function normalizeBindingSubjects(stored: unknown): Record<string, BindingEvidence> {
    return normalizeStoredMap(stored, (value) => {
      if (!isInitialRecord(value)) return;
      const evidence: BindingEvidence = {};
      if (Array.isArray(value.names)) evidence.names = value.names.filter((name): name is string => typeof name === "string");
      const count = normalizeBindingEpisodeTotal(value.totalEpisodes);
      if (count != null) evidence.totalEpisodes = count;
      const updated = initialNumber(value.updatedAt);
      if (updated !== undefined) evidence.updatedAt = updated;
      return evidence;
    });
  }

  function initialSyncEntry(value: unknown): ConnectorState["syncHistory"][string] | undefined {
    if (!isInitialRecord(value)) return;
    const subjectId = value.subjectId === null ? null : initialNumber(value.subjectId);
    const episodeId = initialNumber(value.episodeId);
    const syncedAt = initialNumber(value.syncedAt);
    const accountId = initialNumber(value.accountId);
    if (value.accountId !== undefined && (!accountId || !Number.isSafeInteger(accountId) || accountId < 1)) return;
    if (subjectId === undefined || episodeId === undefined || syncedAt === undefined) return;
    return {
      ...(accountId ? { accountId } : {}), subjectId, episodeId, syncedAt,
      episodeSort: initialNumber(value.episodeSort) ?? null,
      subjectName: typeof value.subjectName === "string" ? value.subjectName : "",
    };
  }

  const state = {
    pageKey: "",
    routeSelectionKey: "",
    unconfirmedVideoTitle: "",
    rawTitle: "",
    pageTitle: "",
    officialBangumiPlayingSection: null,
    observedSeasonEpisodeKey: "",
    officialBangumiSeasonMedia: null,
    username: "",
    accountId: null,
    accountVersion: 0,
    token: readValue(STORAGE.token, ""),
    tokenRevision: readValue(STORAGE.tokenRevision, "", "?"),
    bindings: normalizeBindings(readJsonValue(STORAGE.bindings, {})),
    bindingSubjects: normalizeBindingSubjects(readJsonValue(STORAGE.bindingSubjects, {})),
    collectionMappings: normalizeCollectionMappings(readJsonValue(STORAGE.collectionMappings, {})),
    collectionSegmentProgress: normalizeCollectionSegmentProgress(readJsonValue(STORAGE.collectionSegmentProgress, {})),
    whitelist: readListValue(STORAGE.whitelist, []),
    whitelistLabels: readInitialMap(STORAGE.whitelistLabels, (value) => typeof value === "string" ? value : undefined),
    subjectId: null,
    subject: null,
    subjectSearchOpen: false,
    subjectBundleContext: null,
    collectionWrites: new Map<string, CollectionWriteState>(),
    manualProgressWrites: new Map<string, ManualProgressQueue>(),
    routeRefreshPending: false,
    routeSubjectReuse: null,
    routeProgressOwner: null,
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
    collectionStatusKnown: false,
    episodes: [],
    episodeCollections: [],
    currentEpisodeNo: null,
    standaloneEpisodeInference: null,
    currentEpisodeNumberSource: "",
    bindingGuardMessage: "",
    busy: false,
    busyOwner: null,
    scoreDetailMode: normalizeScoreDetailMode(readValue(STORAGE.scoreDetailMode, "simple")),
    panelCollapsed: readValue(STORAGE.panelCollapsed, "0") === "1",
    panelCollapseSave: null,
    routePanelDraft: null,
    settingsOpen: false,
    apiRelayAutoFallbackEnabled: readValue(STORAGE.apiRelayAutoFallback, "0") === "1",
    apiRelayAutoFallbackConfirmationPending: false,
    apiRelayEnablePending: false,
    apiRelayRevocationPending: false,
    collectionEditorOpen: false,
    collectionEditorContext: null,
    collectionRefreshContext: null,
    collectionEditContext: null,
    collectionWriteScopes: new Map<string | symbol, CollectionWriteScope>(),
    collectionDeleteConfirmContext: null,
    pendingCollection: null,
    ratingWrite: null,
    message: "",
    error: "",
    searchResults: [],
    nonMainPreviewEnabled: true,
    autoWatchThresholds: readInitialMap(STORAGE.autoWatchThresholds, initialNumber),
    opedSkips: readInitialMap(STORAGE.opedSkips, initialOpedSkip),
    opedSkipSeconds: normalizeOpedSkipSeconds(readValue(STORAGE.opedSkipSeconds, DEFAULT_OPED_SKIP_SECONDS)),
    opedSkipHotkey: "",
    subjectInfoPanelEnabled: readValue(STORAGE.subjectInfoPanel, "0") === "1",
    characterStripEnabled: readValue(STORAGE.characterStrip, "1") !== "0",
    danmakuFavorites: normalizeDanmakuFavorites(readJsonValue(STORAGE.danmakuFavorites, [])),
    danmakuDraftRoute: null,
    longVideoEpisodeGuessEnabled: readValue(STORAGE.longVideoEpisodeGuess, "0") === "1",
    longVideoEpisodeOffsets: readInitialMap(STORAGE.longVideoEpisodeOffsets, initialNumber),
    longVideoEpisodeVideoOffsets: readInitialMap(STORAGE.longVideoEpisodeVideoOffsets, initialNumber),
    longVideoEpisodeModes: readInitialMap(STORAGE.longVideoEpisodeModes, initialBoolean),
    animeMovieClassifications: normalizeAnimeMovieClassifications(readJsonValue(STORAGE.animeMovieClassifications, {})),
    disabledAutoProgressVideos: readInitialMap(STORAGE.disabledAutoProgressVideos, initialBoolean),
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
    // The signed-in account is not known yet. Its history is merged from
    // storage under the binding lock on the first confirmed episode write.
    syncHistory: readInitialMap(STORAGE.syncHistory, value => {
      const entry = initialSyncEntry(value);
      return entry?.accountId ? undefined : entry;
    }),
    autoEpisodeSyncing: false,
    autoEpisodeSyncLastKey: "",
    autoWatchGeneration: 0,
    autoWatchBoundary: null,
    autoWatchLastVideo: null,
    autoWatchLastPlaybackTime: 0,
    autoWatchLastVideoKey: "",
    autoWatchLastVideoTime: 0,
    autoWatchLastVideoPercent: 0,
    autoWatchLastObservedAt: 0,
    autoWatchSawHiddenSinceLastObservation: false,
    autoWatchSeekVideo: null,
    autoWatchSeekStartTime: null,
    autoWatchBlockedKey: "",
    autoWatchInitialBlockThreshold: 0,
    autoWatchRecordedFragment: "",
    autoWatchAuthBlocked: false,
    autoWatchRateLimitRetryAt: 0,
    autoWatchFailures: {},
  } satisfies ConnectorState;
