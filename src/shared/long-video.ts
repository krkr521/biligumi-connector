import type { Platform } from "../types/platform";
import type { BgmPage, CollectionState } from "../types/collection";
import type { ActiveDetection, Episode, EpisodeListState, LongVideoDetection, LongVideoGuess } from "../types/episodes";
import type { VideoOwner as Owner, InferenceSubject } from "../types/inference";

export type {
  getCurrentVideoProgressKey,
  getEffectiveLongVideoOffsetSeconds,
  getLongVideoBindReadiness,
  getLongVideoBindReadinessForSubject,
  getLongVideoDecisionKey,
  getLongVideoDetection,
  getLongVideoDurationSeconds,
  getLongVideoEpisodeModeDecision,
  getLongVideoOwnerInfo,
  getLongVideoVideoOffsetSeconds,
  isAutoWatchLongVideoContextCurrent,
  isCurrentVideoAutoProgressDisabled,
  normalizeAnimeMovieClassifications,
  refreshCurrentEpisodeRecognitionState,
  setLongVideoEpisodeModeDecision,
};

type VideoOffset = { key: string; seconds: number };
type VideoSettings = {
  ownerKey: string;
  ownerLabel: string;
  offsetSeconds: number;
  videoKey: string;
  videoOffsetSeconds: number | null;
  statusText: string;
};
type MovieSubject = InferenceSubject;
type MovieClassification = { isMovie: boolean; checkedAt: number | string };
type MovieCache = Record<string, MovieClassification>;
type VideoFlags = Record<string, boolean>;
type LongVideoMaps = {
  longVideoEpisodeVideoOffsets: Record<string, number>;
  longVideoEpisodeModes: VideoFlags;
  disabledAutoProgressVideos: VideoFlags;
  animeMovieClassifications: MovieCache;
};
type BindReadiness =
  | { action: "bind"; reason: "not_applicable" | "anime_movie" | "decision_known" | "short_duration" | "part_pending"; durationSeconds?: number }
  | { action: "wait"; reason: "duration_unknown"; waitingFor: "duration"; statusText: string; durationSeconds: 0 }
  | { action: "auto"; reason: "auto_identify"; durationSeconds: number }
  | { action: "prompt"; reason: "long_duration"; durationSeconds: number };

export type LongVideoState = Pick<CollectionState, "subjectId" | "message" | "error"> & Pick<EpisodeListState, "currentEpisodeNo"> & LongVideoMaps & {
  rawTitle: string;
  observedSeasonEpisodeKey: string;
  subject: InferenceSubject | null;
  autoEpisodeSyncLastKey: string;
  longVideoEpisodeGuessEnabled: boolean;
  longVideoEpisodeOffsets: Record<string, number>;
  longVideoEpisodeGuess: LongVideoGuess | null;
  longVideoDetectionCache: { key: string; value: ActiveDetection } | null;
  longVideoDetectionKeyMemo: { cheapKey: string; fullKey: string; stamp: number } | null;
};
declare const state: LongVideoState & Pick<import("../types/initial-state").ConnectorState, "officialBangumiPlayingSection" | "routeSelectionKey">;
declare const normalizeStoredMap: typeof import("./initial-state").normalizeStoredMap;
declare const isInitialRecord: typeof import("./initial-state").isInitialRecord;
declare const tryParseJson: typeof import("./episodes").tryParseJson;
declare const initialBoolean: typeof import("./initial-state").initialBoolean;
declare const initialNumber: typeof import("./initial-state").initialNumber;
declare const animeMovieClassificationRequests: Map<string, Promise<boolean>>;
declare const getLongVideoOwnerKey: typeof import("./parts").getLongVideoOwnerKey;
declare const getLongVideoOwnerLabel: typeof import("./parts").getLongVideoOwnerLabel;
declare const normalizeLongVideoOffsetSeconds: typeof import("./timeline").normalizeLongVideoOffsetSeconds;
declare const isOfficialBangumiPage: typeof import("./video-page").isOfficialBangumiPage;
declare const writeJsonValueAsync: Platform["writeJsonValueAsync"];
declare const readJsonValueFresh: Platform["readJsonValueFresh"];
declare const withBindingsLock: Platform["withBindingsLock"];
declare const resetAutoWatchObservationState: typeof import("./skip-controls").resetAutoWatchObservationState;
declare const getActiveVideoElement: typeof import("./auto-watch").getActiveVideoElement;
declare const formatTimecode: typeof import("./timeline").formatTimecode;
declare const refreshLongVideoEpisodeGuess: typeof import("./timeline").refreshLongVideoEpisodeGuess;
declare const resetLongVideoEpisodeGuess: typeof import("./timeline").resetLongVideoEpisodeGuess;
declare const detectCurrentEpisodeNo: typeof import("./titles").detectCurrentEpisodeNo;
declare const refreshStandaloneEpisodeInference: typeof import("./inference").refreshStandaloneEpisodeInference;
declare const getCurrentVideoPartContext: typeof import("./parts").getCurrentVideoPartContext;
declare const getCurrentLongVideoPartBindingKey: typeof import("./parts").getCurrentLongVideoPartBindingKey;
declare const getCurrentPartNoFromUrl: typeof import("./episodes").getCurrentPartNoFromUrl;
declare const isExplicitLongVideoPartRange: typeof import("./parts").isExplicitLongVideoPartRange;
declare const getEpisodeDisplayDurationSeconds: typeof import("./timeline").getEpisodeDisplayDurationSeconds;
declare const getNormalEpisodes: typeof import("./episodes").getNormalEpisodes;
declare const bgmRequest: typeof import("./relay").bgmRequest;
declare const isEpisodePage: typeof import("./api").isEpisodePage;
declare const getLongVideoEpisodeSegment: typeof import("./parts").getLongVideoEpisodeSegment;
declare const buildLongVideoEpisodeTimeline: typeof import("./timeline").buildLongVideoEpisodeTimeline;

  function getLongVideoOwnerInfo(): Owner {
    return getPageOwnerInfo();
  }

  function getLongVideoOffsetSeconds(ownerKey = getLongVideoOwnerKey(), offsets = state.longVideoEpisodeOffsets): number {
    if (!ownerKey) return DEFAULT_LONG_VIDEO_EPISODE_OFFSET_SECONDS;
    return normalizeLongVideoOffsetSeconds(offsets?.[ownerKey]);
  }

  function getCurrentVideoProgressKey(): string {
    if (isOfficialBangumiPage()) {
      const id = location.pathname.match(/\/bangumi\/play\/ep(\d+)/i)?.[1] || getOfficialBangumiPlayingEpisodeId();
      return id ? `bangumi:ep${id}` : "";
    }
    return getLongVideoDecisionKey(true);
  }

  function isCurrentVideoAutoProgressDisabled(options?: { observeSeasonEpisode?: boolean; paused?: VideoFlags }): boolean {
    const map = options?.paused ?? state.disabledAutoProgressVideos;
    if (!map || typeof map !== "object") return false;
    const key = getCurrentVideoProgressKey();
    // Only recognition commits the EP. A pause-button render or a pending
    // write can see the new row before the route observer has processed it.
    if (options?.observeSeasonEpisode && /^\/bangumi\/play\/(?:ss|md)\d+$/i.test(state.routeSelectionKey)) {
      state.observedSeasonEpisodeKey = key;
    }
    // Two active EPs can overlap while the season player switches. Block
    // recognition and retries until they agree, without saving a pause.
    const playing = state.officialBangumiPlayingSection;
    if (!key && playing?.episodeConflict && playing.href === location.href) return true;
    if (key && Object.prototype.hasOwnProperty.call(map, key)) return map[key] === true;
    const legacyKey = getLongVideoLegacyDecisionKey();
    if (legacyKey && legacyKey !== key && Object.prototype.hasOwnProperty.call(map, legacyKey)) return map[legacyKey] === true;
    return false;
  }

  function getLongVideoVideoOffsetSeconds(offsets = state.longVideoEpisodeVideoOffsets): VideoOffset | null {
    if (!offsets || typeof offsets !== "object") return null;
    const key = getLongVideoDecisionKey();
    if (key && Object.prototype.hasOwnProperty.call(offsets, key)) {
      return { key, seconds: normalizeLongVideoOffsetSeconds(offsets[key]) };
    }
    const legacyKey = getLongVideoLegacyDecisionKey();
    if (legacyKey && legacyKey !== key && Object.prototype.hasOwnProperty.call(offsets, legacyKey)) {
      return { key: legacyKey, seconds: normalizeLongVideoOffsetSeconds(offsets[legacyKey]) };
    }
    return null;
  }

  function getEffectiveLongVideoOffsetSeconds(ownerKey = getLongVideoOwnerKey()): number {
    const videoOffset = getLongVideoVideoOffsetSeconds();
    if (videoOffset) return videoOffset.seconds;
    return getLongVideoOffsetSeconds(ownerKey);
  }

  // Called under the binding lock. Rebinding the same subject can change
  // which episode a threshold belongs to, even with the same URL and ID.
  async function isAutoWatchLongVideoContextCurrent(): Promise<boolean> {
    if (!getLongVideoLegacyDecisionKey()) return true;
    const mode = getStoredLongVideoEpisodeModeDecision();
    const modes = normalizeStoredMap(await readJsonValueFresh(STORAGE.longVideoEpisodeModes, {}), initialBoolean);
    if (getStoredLongVideoEpisodeModeDecision(modes) !== mode) return false;
    if (!mode || getLongVideoEpisodeModeDecision() !== true) return true;

    const start = state.longVideoEpisodeGuess?.timeline.startTime;
    const videos = normalizeStoredMap(await readJsonValueFresh(STORAGE.longVideoEpisodeVideoOffsets, {}), initialNumber);
    const videoOffset = getLongVideoVideoOffsetSeconds(videos);
    if (videoOffset) return videoOffset.seconds === start;
    const owners = normalizeStoredMap(await readJsonValueFresh(STORAGE.longVideoEpisodeOffsets, {}), initialNumber);
    return getLongVideoOffsetSeconds(getLongVideoOwnerKey(), owners) === start;
  }

  // Each key stores a map shared by many videos and tabs. Publish the new
  // snapshot only after it is durable, while still holding the shared lock.
  function updateLongVideoMap<K extends keyof LongVideoMaps>(
    name: K,
    update: (draft: (typeof state)[K]) => (typeof state)[K] | null,
  ): Promise<boolean> {
    return withBindingsLock(async () => {
      const latest = await readJsonValueFresh(STORAGE[name], {}) as (typeof state)[K];
      const next = update({ ...latest });
      if (next) await writeJsonValueAsync(STORAGE[name], next);
      // Preserve other tabs' raw entries on disk, but use the same parsers
      // as startup before a saved or cancelled edit reaches playback.
      const stored = next ?? latest;
      if (name === "animeMovieClassifications") {
        state.animeMovieClassifications = normalizeAnimeMovieClassifications(stored);
      } else if (name === "longVideoEpisodeVideoOffsets") {
        state.longVideoEpisodeVideoOffsets = normalizeStoredMap(stored, initialNumber);
      } else if (name === "longVideoEpisodeModes") {
        state.longVideoEpisodeModes = normalizeStoredMap(stored, initialBoolean);
      } else {
        state.disabledAutoProgressVideos = normalizeStoredMap(stored, initialBoolean);
      }
      state.longVideoDetectionCache = null;
      state.longVideoDetectionKeyMemo = null;
      return next !== null;
    });
  }

  async function setLongVideoVideoOffsetSeconds(seconds: number): Promise<boolean> {
    const key = getCurrentVideoProgressKey();
    if (!key) return false;
    const normalized = normalizeLongVideoOffsetSeconds(seconds);
    await updateLongVideoMap("longVideoEpisodeVideoOffsets", (next) => {
      next[key] = normalized;
      return next;
    });
    if (key === getCurrentVideoProgressKey()) resetAutoWatchObservationState();
    return true;
  }

  async function clearLongVideoVideoOffset(): Promise<boolean> {
    const key = getCurrentVideoProgressKey();
    if (!key) return false;
    const legacyKey = getLongVideoLegacyDecisionKey();
    const hadOffset = getLongVideoVideoOffsetSeconds() !== null;
    const changed = await updateLongVideoMap("longVideoEpisodeVideoOffsets", (next) => {
      if (!(key in next) && !(legacyKey && legacyKey in next)) return null;
      delete next[key];
      if (legacyKey) delete next[legacyKey];
      return next;
    });
    if ((!changed && !hadOffset) || key !== getCurrentVideoProgressKey()) return false;
    resetAutoWatchObservationState();
    return true;
  }

  async function captureLongVideoVideoOffsetFromPlayer(): Promise<void> {
    const video = getActiveVideoElement();
    const currentTime = Number(video && video.currentTime);
    if (!video || !Number.isFinite(currentTime) || currentTime < 0) {
      state.error = "找不到播放器进度，请在视频播放页再试。";
      state.message = "";
      render();
      return;
    }
    const key = getCurrentVideoProgressKey();
    const ok = await setLongVideoVideoOffsetSeconds(currentTime);
    if (key !== getCurrentVideoProgressKey()) return;
    if (!ok) {
      state.error = "当前页面无法保存本视频首集开始时间。";
      state.message = "";
      render();
      return;
    }
    state.error = "";
    state.message = `已把本视频首集开始时间设为 ${formatTimecode(currentTime)}。`;
    if (!isCurrentVideoAutoProgressDisabled()) {
      refreshLongVideoEpisodeGuess(video);
    }
    remountSettingsDialog();
    render();
  }

  function refreshCurrentEpisodeRecognitionState(): void {
    state.autoEpisodeSyncLastKey = "";
    resetAutoWatchObservationState();
    state.currentEpisodeNo = isCurrentVideoAutoProgressDisabled({ observeSeasonEpisode: true })
      ? null
      : detectCurrentEpisodeNo(state.rawTitle || getPageTitle());
    refreshStandaloneEpisodeInference().catch(() => {});
  }

  async function setCurrentVideoAutoProgressDisabled(disabled: boolean): Promise<void> {
    const key = getCurrentVideoProgressKey();
    if (!key) return;
    const legacyKey = getLongVideoLegacyDecisionKey();
    await updateLongVideoMap("disabledAutoProgressVideos", (next) => {
      if (disabled) next[key] = true;
      else {
        delete next[key];
        if (legacyKey && legacyKey !== key) delete next[legacyKey];
      }
      return next;
    });
    if (key === getCurrentVideoProgressKey()) refreshVideoAutoProgressMode();
  }

  function invalidateVideoPauseChange(oldValue: unknown, newValue: unknown): void {
    // Several events can share one final storage snapshot. Even a pause
    // that has already ended must retire the previous threshold crossing.
    const paused = (value: unknown) => {
      const stored = value == null ? {} : typeof value === "string" ? tryParseJson(value) : null;
      if (!isInitialRecord(stored)) return;
      return isCurrentVideoAutoProgressDisabled({ paused: normalizeStoredMap(stored, initialBoolean) });
    };
    const before = paused(oldValue);
    const after = paused(newValue);
    if (before != null && after != null && before !== after) resetAutoWatchObservationState({ keepBelowThreshold: true });
  }

  function syncVideoAutoProgressFromStorage(value: unknown): void {
    // Removing the key clears the preferences. A damaged notification must
    // not resume a paused video or erase its last usable preferences.
    const stored = value == null ? {} : typeof value === "string" ? tryParseJson(value) : null;
    if (!isInitialRecord(stored)) return;
    const wasDisabled = isCurrentVideoAutoProgressDisabled();
    state.disabledAutoProgressVideos = normalizeStoredMap(stored, initialBoolean);
    if (wasDisabled !== isCurrentVideoAutoProgressDisabled()) refreshVideoAutoProgressMode();
  }

  function refreshVideoAutoProgressMode(): void {
    // A season can advance while paused, before the episode observer runs.
    // Resume against the same live heading used to resolve the pause key.
    if (/^\/bangumi\/play\/(?:ss|md)\d+$/i.test(state.routeSelectionKey)) state.rawTitle = getPageTitle();
    const disabled = isCurrentVideoAutoProgressDisabled();
    if (disabled && state.longVideoEpisodeGuess) resetLongVideoEpisodeGuess(false);
    refreshCurrentEpisodeRecognitionState();
    if (!disabled) {
      const video = getActiveVideoElement();
      if (video) refreshLongVideoEpisodeGuess(video);
    }
    render();
  }

  function getLongVideoSettingsContext(): VideoSettings {
    const ownerKey = getLongVideoOwnerKey();
    const detection = getLongVideoDetection(getActiveVideoElement());
    const videoOffset = getLongVideoVideoOffsetSeconds();
    return {
      ownerKey,
      ownerLabel: getLongVideoOwnerLabel(),
      offsetSeconds: getLongVideoOffsetSeconds(ownerKey),
      videoKey: getCurrentVideoProgressKey(),
      videoOffsetSeconds: videoOffset ? videoOffset.seconds : null,
      statusText: ` 当前检测：${detection.reason}`,
    };
  }

  function getLongVideoLegacyDecisionKey(): string {
    const match = location.pathname.match(/\/video\/(BV[\w]+)/i);
    if (match) return `bvid:${match[1].toUpperCase()}`;
    const av = location.pathname.match(/^\/video\/av0*([1-9]\d*)\/?$/i);
    return av ? `aid:${av[1]}` : "";
  }

  function getLongVideoDecisionKey(requirePartTitle = false): string {
    const legacyKey = getLongVideoLegacyDecisionKey();
    // AV links lack a reliable BV identity for matching sidebar parts.
    if (legacyKey.startsWith("aid:")) return `${legacyKey}:p${getCurrentPartNoFromUrl() || 1}`;
    const part = getCurrentVideoPartContext();
    // Until the selected row loads, an archive preference is readable but
    // the missing title could still identify a separate season for edits.
    if (requirePartTitle && part && part.partCount > 1 && !part.title) return "";
    // Keep equivalent season labels (e.g. S2 and Season II) scoped just
    // like their bindings, including pauses and per-video start times.
    return legacyKey && part && getCurrentLongVideoPartBindingKey(part)
      ? `${legacyKey}:p${part.partNo}`
      : legacyKey;
  }

  function getStoredLongVideoEpisodeModeDecision(modes = state.longVideoEpisodeModes): boolean | null {
    const key = getLongVideoDecisionKey();
    if (!key || !modes) return null;
    if (Object.prototype.hasOwnProperty.call(modes, key)) return modes[key] === true;
    if (isExplicitLongVideoPartRange(getCurrentVideoPartContext())) return null;
    const legacyKey = getLongVideoLegacyDecisionKey();
    if (legacyKey && legacyKey !== key && Object.prototype.hasOwnProperty.call(modes, legacyKey)) {
      return modes[legacyKey] === true;
    }
    return null;
  }

  function getLongVideoEpisodeModeDecision(): boolean | null {
    const mode = getStoredLongVideoEpisodeModeDecision();
    // A previous binding can leave a compilation preference on this video.
    // Only live evidence of a single film can override it for playback.
    // Cached classifications and incomplete series must never enable a
    // whole-video mark in place of a missing episode timeline.
    const subject = state.subject;
    if (!mode || !subject || subject.id !== state.subjectId
      || Number(subject.total_episodes) > 1 || Number(subject.eps) > 1) return mode;
    const platform = getAnimeMoviePlatformDecision(subject);
    if (platform === false) return mode;
    const episodes = getNormalEpisodes();
    if (episodes.length === 1 && (platform === true || isSingleEpisodeAnimeMovie(episodes) === true)) return false;
    return mode;
  }

  function getLongVideoDurationSeconds(video: HTMLVideoElement | null): number {
    const direct = Number(video && video.duration);
    if (Number.isFinite(direct) && direct > 0) return direct;
    const initial = getPageInitialState();
    const videoData = initial.videoData || initial.videoInfo || {};
    const currentBvidMatch = location.pathname.match(/\/video\/(BV[\w]+)/i);
    const currentBvid = currentBvidMatch ? currentBvidMatch[1].toUpperCase() : "";
    const initialBvid = String(videoData.bvid || initial.bvid || "").toUpperCase();
    if (currentBvid && initialBvid && currentBvid !== initialBvid) return 0;
    // On a multi-P upload the root duration is the sum of all parts. The
    // extension bridge may expose only the count, so wait for metadata then.
    const pages = Array.isArray(videoData.pages) ? videoData.pages : [];
    if (!pages.length && Number(videoData.videos) > 1) return 0;
    const part = getCurrentVideoPartContext();
    const partNo = part?.partNo ?? getCurrentPartNoFromUrl() ?? 1;
    if (partNo > 1 || pages.length > 1 || Number(videoData.videos) > 1 || (part?.partCount ?? 0) > 1) {
      const page = pages[partNo - 1];
      if (page?.page != null && Number(page.page) !== partNo) return 0;
      const duration = Number(page?.duration);
      return Number.isFinite(duration) && duration > 0 ? duration : 0;
    }
    const fallback = Number(videoData.duration || initial.duration);
    return Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
  }

  function normalizeAnimeMovieClassifications(value: unknown): MovieCache {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const now = Date.now();
    const entries: [string, unknown][] = Object.entries(value);
    return Object.fromEntries(entries
      .filter((pair): pair is [string, MovieClassification] => {
        const [subjectId, entry] = pair;
        return /^\d+$/.test(subjectId)
          && entry !== null && typeof entry === "object"
          && "isMovie" in entry && typeof entry.isMovie === "boolean"
          && "checkedAt" in entry && Number.isFinite(Number(entry.checkedAt))
          && now - Number(entry.checkedAt) <= ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_AGE_MS;
      })
      .sort((left, right) => Number(right[1].checkedAt) - Number(left[1].checkedAt))
      .slice(0, ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_ENTRIES));
  }

  function getCachedAnimeMovieClassification(subjectId: number | null): boolean | null {
    const key = String(Number(subjectId) || "");
    if (!key) return null;
    const normalized = normalizeAnimeMovieClassifications(state.animeMovieClassifications);
    state.animeMovieClassifications = normalized;
    const entry = normalized[key];
    return entry ? entry.isMovie === true : null;
  }

  async function cacheAnimeMovieClassification(subjectId: number, isMovie: boolean): Promise<void> {
    const key = String(Number(subjectId) || "");
    if (!key) return;
    await updateLongVideoMap("animeMovieClassifications", (next) => {
      next[key] = { isMovie: Boolean(isMovie), checkedAt: Date.now() };
      return normalizeAnimeMovieClassifications(next);
    });
  }

  function isSingleEpisodeAnimeMovie(episodes: Episode[]): boolean | null {
    // Neither an empty list nor a missing runtime is evidence against a movie.
    // Apply the same checks to the short probe and the loaded episode list.
    if (!Array.isArray(episodes) || !episodes.length) return null;
    if (episodes.length > 1) return false;
    const { duration_seconds: seconds, duration } = episodes[0];
    if ((seconds != null && typeof seconds !== "number" && typeof seconds !== "string")
      || (duration != null && typeof duration !== "string")) return null;
    const runtime = getEpisodeDisplayDurationSeconds(episodes[0]);
    return runtime ? runtime > ANIME_MOVIE_MIN_EPISODE_DURATION_SECONDS : null;
  }

  function getLoadedAnimeMovieClassification(subjectId: number | null): boolean | null {
    const safeSubjectId = Number(subjectId);
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0 || Number(state.subjectId) !== safeSubjectId) return null;
    return isSingleEpisodeAnimeMovie(getNormalEpisodes());
  }

  function getAnimeMoviePlatformDecision(subject: MovieSubject | null): boolean | null {
    if (!subject || Number(subject.type) !== 2) return subject ? false : null;
    const platform = String(subject.platform || "").trim();
    if (!platform) return null;
    const normalized = platform.toUpperCase();
    if (platform === "剧场版" || normalized === "MOVIE") return true;
    if (["TV", "OVA"].includes(normalized)) return false;
    return null;
  }

  function classifyAnimeMovieSubject(subjectId: number): Promise<boolean> {
    const safeSubjectId = Number(subjectId);
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0) return Promise.resolve(false);
    const remember = async (isMovie: boolean) => {
      // Cache updates still reject corrupt storage without modifying it.
      // A known classification remains usable even if it cannot be cached.
      await cacheAnimeMovieClassification(safeSubjectId, isMovie).catch(() => {});
      return isMovie;
    };
    const subject = resolveLongVideoBindingSubject(safeSubjectId);
    const platformDecision = getAnimeMoviePlatformDecision(subject);
    const cached = getCachedAnimeMovieClassification(safeSubjectId);
    if (platformDecision !== null) {
      if (cached === platformDecision) return Promise.resolve(platformDecision);
      return remember(platformDecision);
    }
    const requestKey = String(safeSubjectId);
    const existing = animeMovieClassificationRequests.get(requestKey);
    if (existing) return existing;
    const loaded = getLoadedAnimeMovieClassification(safeSubjectId);
    if (loaded !== null && loaded === cached) return Promise.resolve(loaded);
    if (loaded === null && cached !== null) return Promise.resolve(cached);
    // Player updates can repeatedly revisit an episode with no usable
    // runtime. Wait for a normal refresh instead of probing on each update.
    if (loaded === null && Number(state.subjectId) === safeSubjectId && getNormalEpisodes().length) return Promise.resolve(false);
    const request = (async () => {
      if (loaded !== null) return remember(loaded);
      let response;
      try {
        response = await bgmRequest(`/v0/episodes?subject_id=${safeSubjectId}&type=0&limit=2&offset=0`) as Partial<BgmPage<Episode>> | null;
      } catch (_) {
        return false;
      }
      const total = response?.total;
      const data = response?.data;
      if (!isEpisodePage(response, false, safeSubjectId, true) || typeof total !== "number"
        || (response.offset != null && response.offset !== 0)
        || !Array.isArray(data) || data.length !== Math.min(2, total)
        || new Set(data.map((item) => item.id)).size !== data.length) return false;
      const decision = isSingleEpisodeAnimeMovie(data);
      return decision === null ? false : remember(decision);
    })().finally(() => animeMovieClassificationRequests.delete(requestKey));
    animeMovieClassificationRequests.set(requestKey, request);
    return request;
  }

  function classifyAnimeMovieSubjectWithTimeout(subjectId: number, timeoutMs?: number): Promise<boolean | null> {
    const classification = classifyAnimeMovieSubject(subjectId);
    const waitMs = Number(timeoutMs);
    if (!Number.isFinite(waitMs)) return classification;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => resolve(null), Math.max(0, waitMs));
      classification.then((result) => {
        window.clearTimeout(timer);
        resolve(result);
      }, (error) => {
        window.clearTimeout(timer);
        reject(error);
      });
    });
  }

  async function getLongVideoBindReadinessForSubject(subjectId: number, video: HTMLVideoElement | null, options: { classificationTimeoutMs?: number } = {}): Promise<BindReadiness> {
    const readiness = getLongVideoBindReadiness(video, subjectId);
    if (readiness.reason === "anime_movie") {
      classifyAnimeMovieSubject(subjectId).catch(() => {});
      return readiness;
    }
    if (!["prompt", "auto"].includes(readiness.action)) return readiness;
    const isMovie = await classifyAnimeMovieSubjectWithTimeout(subjectId, options.classificationTimeoutMs);
    // Metadata, the active player and the user's preference can all change
    // while the episode lookup is pending, including when it times out.
    if (isMovie !== true) return getLongVideoBindReadiness(getActiveVideoElement(), subjectId);
    return { action: "bind", reason: "anime_movie", durationSeconds: readiness.durationSeconds };
  }

  function shouldOfferLongVideoBindingPrompt(video: HTMLVideoElement | null): boolean {
    return getLongVideoBindReadiness(video).action === "prompt";
  }

  function getLongVideoBindReadiness(video: HTMLVideoElement | null, subjectId = state.subjectId, modes = state.longVideoEpisodeModes): BindReadiness {
    if (isOfficialBangumiPage() || !/\/video\//i.test(location.pathname)) {
      return { action: "bind", reason: "not_applicable" };
    }
    const safeSubjectId = Number(subjectId);
    const subject = resolveLongVideoBindingSubject(safeSubjectId);
    const platformDecision = getAnimeMoviePlatformDecision(subject);
    const loadedMovieClassification = getLoadedAnimeMovieClassification(safeSubjectId);
    if (platformDecision === true
      || (platformDecision === null && (loadedMovieClassification === true
        || (loadedMovieClassification === null && getCachedAnimeMovieClassification(safeSubjectId) === true)))) {
      return { action: "bind", reason: "anime_movie" };
    }
    if (getStoredLongVideoEpisodeModeDecision(modes) !== null) {
      return { action: "bind", reason: "decision_known" };
    }
    const duration = getLongVideoDurationSeconds(video);
    if (!Number.isFinite(duration) || duration <= 0) {
      return {
        action: "wait",
        reason: "duration_unknown",
        waitingFor: "duration",
        statusText: "正在读取视频时长…",
        durationSeconds: 0,
      };
    }
    if (duration > LONG_VIDEO_MIN_DURATION_SECONDS) {
      // Let the normal binding guard report the missing row. Neither
      // identification nor a prompt can choose an archive-wide mode yet.
      if (/^\/video\/BV/i.test(location.pathname) && !getLongVideoDecisionKey(true)) {
        return { action: "bind", reason: "part_pending" };
      }
      if (state.longVideoEpisodeGuessEnabled) {
        return {
          action: "auto",
          reason: "auto_identify",
          durationSeconds: duration,
        };
      }
      return {
        action: "prompt",
        reason: "long_duration",
        durationSeconds: duration,
      };
    }
    return {
      action: "bind",
      reason: "short_duration",
      durationSeconds: duration,
    };
  }

  async function setLongVideoEpisodeModeDecision(enabled: boolean, canSave?: () => boolean, autoSubjectId?: number): Promise<boolean> {
    // Guarded requests can wait for the current row until they acquire
    // the lock. An unguarded call must identify its destination up front.
    let key = getLongVideoDecisionKey(!canSave);
    if (!key) return false;
    const changed = await updateLongVideoMap("longVideoEpisodeModes", (next) => {
      if (canSave && !canSave()) return null;
      // A newly loaded season title can narrow a still-current choice from
      // the whole BV to the selected part while the lock is pending.
      if (canSave) key = getLongVideoDecisionKey(true);
      if (!key) throw new Error("当前分P标题尚未加载，请等待分P列表显示后重试。");
      if (autoSubjectId != null) {
        // The shared lock may have been held by a settings change or a
        // manual choice in another tab. Automatic defaults must yield to both.
        const modes = normalizeStoredMap(next, initialBoolean);
        if (getLongVideoBindReadiness(getActiveVideoElement(), autoSubjectId, modes).action !== "auto") return null;
      }
      next[key] = Boolean(enabled);
      return next;
    });
    if (changed && key === getLongVideoDecisionKey()) resetAutoWatchObservationState();
    return changed;
  }

  async function clearLongVideoEpisodeModeDecision(): Promise<void> {
    const key = getLongVideoDecisionKey();
    const legacyKey = getLongVideoLegacyDecisionKey();
    if (!key) return;
    await updateLongVideoMap("longVideoEpisodeModes", (next) => {
      delete next[key];
      if (!legacyKey) return next;
      delete next[legacyKey];
      const partPrefix = `${legacyKey}:p`;
      for (const k of Object.keys(next)) {
        if (k.startsWith(partPrefix)) delete next[k];
      }
      return next;
    });
    if (key === getLongVideoDecisionKey()) resetAutoWatchObservationState();
  }

  function getLongVideoDetection(video: HTMLVideoElement | null): LongVideoDetection {
    if (isOfficialBangumiPage() || !/\/video\//i.test(location.pathname)) return { active: false, reason: "仅支持普通 B站视频页。" };
    const platformDecision = getAnimeMoviePlatformDecision(resolveLongVideoBindingSubject(state.subjectId));
    const loadedMovieClassification = getLoadedAnimeMovieClassification(state.subjectId);
    if (platformDecision === true
      || (platformDecision === null && (loadedMovieClassification === true
        || (loadedMovieClassification === null && getCachedAnimeMovieClassification(state.subjectId) === true)))) {
      return { active: false, reason: "当前 Bangumi 条目已识别为动画电影。", suppressHint: true };
    }
    const duration = getLongVideoDurationSeconds(video);
    if (!Number.isFinite(duration) || duration <= 0) return { active: false, reason: "正在等待播放器时长。" };
    if (duration <= LONG_VIDEO_MIN_DURATION_SECONDS) return { active: false, reason: `视频未超过 ${formatTimecode(LONG_VIDEO_MIN_DURATION_SECONDS)}。` };
    const decision = getLongVideoEpisodeModeDecision();
    if (decision === null) return { active: false, reason: "绑定时尚未确认此视频是否包含连续多集正片。" };
    if (!decision) return { active: false, reason: "当前视频已选择按普通视频处理。" };
    const ownerKey = getLongVideoOwnerKey();
    if (!ownerKey) return { active: false, reason: "尚未识别当前 UP 的 UID。" };
    if (!state.subjectId) return { active: false, reason: "当前视频尚未绑定 Bangumi 条目。" };
    const allEpisodes = getNormalEpisodes();
    let segment = getLongVideoEpisodeSegment(allEpisodes);
    // A BV-wide preference cannot tell us which season or range is playing.
    if (segment.part && segment.part.partCount > 1 && !segment.part.title) {
      return { active: false, reason: "正在等待当前分P标题。" };
    }
    let episodes = segment.episodes;
    const minimumEpisodes = segment.rangeApplied ? 1 : 4;
    if (episodes.length < minimumEpisodes) return { active: false, reason: `Bangumi 可用正片章节少于 ${minimumEpisodes} 集。` };
    const startOffset = getEffectiveLongVideoOffsetSeconds(ownerKey);
    let timeline = buildLongVideoEpisodeTimeline(episodes, startOffset, segment.firstEpisodeNo);
    let rangeTimingMismatch = segment.rangeApplied && duration - timeline.endTime > LONG_VIDEO_DISPLAY_OVERFLOW_TOLERANCE_SECONDS;
    if (rangeTimingMismatch && episodes.length < allEpisodes.length) {
      const fallbackTimeline = buildLongVideoEpisodeTimeline(allEpisodes, startOffset, 1);
      if (Math.max(0, fallbackTimeline.endTime - duration) <= LONG_VIDEO_DISPLAY_OVERFLOW_TOLERANCE_SECONDS) {
        segment = { ...segment, episodes: allEpisodes, firstEpisodeNo: 1, rangeApplied: false, rangeFallback: true };
        episodes = allEpisodes;
        timeline = fallbackTimeline;
        rangeTimingMismatch = false;
      }
    }
    const overflowSeconds = Math.max(0, timeline.endTime - duration);
    if (overflowSeconds > LONG_VIDEO_DISPLAY_OVERFLOW_TOLERANCE_SECONDS) {
      return {
        active: false,
        reason: "首集起点加全季时长已超过视频总长，请校准首集开始时间。",
        canCalibrateOffset: true,
      };
    }
    const trailingOverflowSeconds = Math.max(0, duration - timeline.endTime);
    const timelineCoverageMismatch = !segment.rangeApplied
      && trailingOverflowSeconds > LONG_VIDEO_DISPLAY_OVERFLOW_TOLERANCE_SECONDS;
    const autoMarkSafe = !segment.rangeFallback
      && !rangeTimingMismatch
      && !timelineCoverageMismatch
      && timeline.safeForAutoMark
      && overflowSeconds <= LONG_VIDEO_AUTO_MARK_OVERFLOW_TOLERANCE_SECONDS;
    return {
      active: true,
      reason: segment.rangeFallback
        ? `分P标注的 ${segment.rangeLabel || "章节范围"} 与当前 Bangumi 条目或视频时长不吻合，已按整季显示推测且不会自动标记。`
        : rangeTimingMismatch
        ? `分P标注的 ${segment.rangeLabel || "章节范围"} 对应正片时长明显短于视频，仅显示推测且不会自动标记。`
        : timelineCoverageMismatch
        ? "视频总长明显超过推测的整季时间线，仅显示推测且不会自动标记。"
        : autoMarkSafe
        ? "条件已满足，将按分集局部进度推测。"
        : "条件已满足，但分集时长不完整或时间线与视频不完全吻合，仅显示推测，不自动标记。",
      duration,
      timeline,
      autoMarkSafe,
      segment,
      rangeTimingMismatch,
      timelineCoverageMismatch,
    };
  }
