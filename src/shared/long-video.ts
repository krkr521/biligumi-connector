import type { BgmPage, CollectionState } from "../types/collection";
import type { ActiveDetection, Episode, EpisodeListState, LongVideoDetection, LongVideoGuess } from "../types/episodes";
import type { BilibiliPageState, InferenceSubject } from "../types/inference";

export type {
  getCurrentVideoProgressKey,
  getEffectiveLongVideoOffsetSeconds,
  getLongVideoBindReadinessForSubject,
  getLongVideoDecisionKey,
  getLongVideoDetection,
  getLongVideoDurationSeconds,
  getLongVideoEpisodeModeDecision,
  getLongVideoOwnerInfo,
  getLongVideoVideoOffsetSeconds,
  isCurrentVideoAutoProgressDisabled,
  normalizeAnimeMovieClassifications,
  refreshCurrentEpisodeRecognitionState,
  setLongVideoEpisodeModeDecision,
};

type Owner = { mid?: number | string; uid?: number | string; name?: string; username?: string };
type VideoInfo = { bvid?: string; duration?: number; owner?: Owner };
type VideoPage = BilibiliPageState & VideoInfo & { videoData?: VideoInfo; videoInfo?: VideoInfo };
type VideoOffset = { key: string; seconds: number };
type VideoSettings = {
  ownerKey: string;
  ownerLabel: string;
  offsetSeconds: number;
  videoKey: string;
  videoOffsetSeconds: number | null;
  statusText: string;
};
type MovieSubject = InferenceSubject & { platform?: string };
type MovieClassification = { isMovie: boolean; checkedAt: number | string };
type MovieCache = Record<string, MovieClassification>;
type VideoFlags = Record<string, boolean>;
type BindReadiness =
  | { action: "bind"; reason: "not_applicable" | "anime_movie" | "decision_known" | "short_duration"; durationSeconds?: number }
  | { action: "wait"; reason: "duration_unknown"; waitingFor: "duration"; statusText: string; durationSeconds: 0 }
  | { action: "auto"; reason: "auto_identify"; durationSeconds: number }
  | { action: "prompt"; reason: "long_duration"; durationSeconds: number };

declare const state: Pick<CollectionState, "subjectId" | "message" | "error"> & Pick<EpisodeListState, "currentEpisodeNo"> & {
  rawTitle: string;
  autoEpisodeSyncLastKey: string;
  disabledAutoProgressVideos: VideoFlags;
  longVideoEpisodeGuessEnabled: boolean;
  longVideoEpisodeModes: VideoFlags;
  longVideoEpisodeOffsets: Record<string, number>;
  longVideoEpisodeVideoOffsets: Record<string, number>;
  animeMovieClassifications: MovieCache;
  longVideoEpisodeGuess: LongVideoGuess | null;
  longVideoDetectionCache: { key: string; value: ActiveDetection } | null;
  longVideoDetectionKeyMemo: { cheapKey: string; fullKey: string; stamp: number } | null;
};
declare const STORAGE: {
  longVideoEpisodeVideoOffsets: string;
  disabledAutoProgressVideos: string;
  longVideoEpisodeModes: string;
  animeMovieClassifications: string;
};
declare const DEFAULT_LONG_VIDEO_EPISODE_OFFSET_SECONDS: number;
declare const ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_AGE_MS: number;
declare const ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_ENTRIES: number;
declare const ANIME_MOVIE_MIN_EPISODE_DURATION_SECONDS: number;
declare const LONG_VIDEO_MIN_DURATION_SECONDS: number;
declare const LONG_VIDEO_DISPLAY_OVERFLOW_TOLERANCE_SECONDS: number;
declare const LONG_VIDEO_AUTO_MARK_OVERFLOW_TOLERANCE_SECONDS: number;
declare const animeMovieClassificationRequests: Map<string, Promise<boolean>>;
declare function getPrimaryDomOwnerInfo(): Owner;
declare function getPageInitialState(): VideoPage;
declare function getInitialOwnerInfo(initial: VideoPage, videoData: VideoInfo): Owner;
declare const getLongVideoOwnerKey: typeof import("./parts").getLongVideoOwnerKey;
declare const getLongVideoOwnerLabel: typeof import("./parts").getLongVideoOwnerLabel;
declare const normalizeLongVideoOffsetSeconds: typeof import("./timeline").normalizeLongVideoOffsetSeconds;
declare const isOfficialBangumiPage: typeof import("./video-page").isOfficialBangumiPage;
declare function writeJsonValueAsync(key: string, value: unknown): Promise<void>;
declare function readJsonValueFresh(key: string, fallback: VideoFlags): VideoFlags | Promise<VideoFlags>;
declare function withBindingsLock<T>(callback: () => Promise<T>): Promise<T>;
declare const resetAutoWatchObservationState: typeof import("./skip-controls").resetAutoWatchObservationState;
declare const getActiveVideoElement: typeof import("./auto-watch").getActiveVideoElement;
declare function render(): void;
declare const formatTimecode: typeof import("./timeline").formatTimecode;
declare const refreshLongVideoEpisodeGuess: typeof import("./timeline").refreshLongVideoEpisodeGuess;
declare const resetLongVideoEpisodeGuess: typeof import("./timeline").resetLongVideoEpisodeGuess;
declare function remountSettingsDialog(): void;
declare const detectCurrentEpisodeNo: typeof import("./titles").detectCurrentEpisodeNo;
declare function getPageTitle(): string;
declare const refreshStandaloneEpisodeInference: typeof import("./inference").refreshStandaloneEpisodeInference;
declare const getCurrentVideoPartContext: typeof import("./parts").getCurrentVideoPartContext;
declare const isExplicitLongVideoPartRange: typeof import("./parts").isExplicitLongVideoPartRange;
declare const getEpisodeDisplayDurationSeconds: typeof import("./timeline").getEpisodeDisplayDurationSeconds;
declare const getNormalEpisodes: typeof import("./episodes").getNormalEpisodes;
declare function resolveLongVideoBindingSubject(subjectId: number | null): MovieSubject | null;
declare const bgmRequest: typeof import("./relay").bgmRequest;
declare const getLongVideoEpisodeSegment: typeof import("./parts").getLongVideoEpisodeSegment;
declare const buildLongVideoEpisodeTimeline: typeof import("./timeline").buildLongVideoEpisodeTimeline;

  function getLongVideoOwnerInfo(): Owner {
    const domOwner = getPrimaryDomOwnerInfo();
    if (domOwner && (domOwner.mid || domOwner.uid)) return domOwner;
    const initial = getPageInitialState();
    const videoData = initial.videoData || initial.videoInfo || {};
    const currentBvidMatch = location.pathname.match(/\/video\/(BV[\w]+)/i);
    const currentBvid = currentBvidMatch ? currentBvidMatch[1].toUpperCase() : "";
    const initialBvid = String(videoData.bvid || initial.bvid || "").toUpperCase();
    if (currentBvid && initialBvid && currentBvid !== initialBvid) return {};
    return getInitialOwnerInfo(initial, videoData);
  }

  function getLongVideoOffsetSeconds(ownerKey = getLongVideoOwnerKey()): number {
    const stored = ownerKey && state.longVideoEpisodeOffsets && state.longVideoEpisodeOffsets[ownerKey];
    return stored === undefined
      ? DEFAULT_LONG_VIDEO_EPISODE_OFFSET_SECONDS
      : normalizeLongVideoOffsetSeconds(stored);
  }

  function getCurrentVideoProgressKey(): string {
    if (isOfficialBangumiPage()) {
      const match = location.pathname.match(/\/bangumi\/play\/ep(\d+)/i);
      return match ? `bangumi:ep${match[1]}` : "";
    }
    return getLongVideoDecisionKey() || "";
  }

  function isCurrentVideoAutoProgressDisabled(): boolean {
    const map = state.disabledAutoProgressVideos;
    if (!map || typeof map !== "object") return false;
    const key = getCurrentVideoProgressKey();
    if (key && Object.prototype.hasOwnProperty.call(map, key)) return map[key] === true;
    const legacyKey = getLongVideoLegacyDecisionKey();
    if (legacyKey && legacyKey !== key && Object.prototype.hasOwnProperty.call(map, legacyKey)) return map[legacyKey] === true;
    return false;
  }

  function getLongVideoVideoOffsetSeconds(): VideoOffset | null {
    if (!state.longVideoEpisodeVideoOffsets || typeof state.longVideoEpisodeVideoOffsets !== "object") return null;
    const key = getLongVideoDecisionKey();
    if (key && Object.prototype.hasOwnProperty.call(state.longVideoEpisodeVideoOffsets, key)) {
      return { key, seconds: normalizeLongVideoOffsetSeconds(state.longVideoEpisodeVideoOffsets[key]) };
    }
    const legacyKey = getLongVideoLegacyDecisionKey();
    if (legacyKey && legacyKey !== key && Object.prototype.hasOwnProperty.call(state.longVideoEpisodeVideoOffsets, legacyKey)) {
      return { key: legacyKey, seconds: normalizeLongVideoOffsetSeconds(state.longVideoEpisodeVideoOffsets[legacyKey]) };
    }
    return null;
  }

  function getEffectiveLongVideoOffsetSeconds(ownerKey = getLongVideoOwnerKey()): number {
    const videoOffset = getLongVideoVideoOffsetSeconds();
    if (videoOffset) return videoOffset.seconds;
    return getLongVideoOffsetSeconds(ownerKey);
  }

  async function setLongVideoVideoOffsetSeconds(seconds: number): Promise<boolean> {
    const key = getCurrentVideoProgressKey() || getLongVideoDecisionKey();
    if (!key) return false;
    const normalized = normalizeLongVideoOffsetSeconds(seconds);
    state.longVideoEpisodeVideoOffsets = {
      ...(state.longVideoEpisodeVideoOffsets && typeof state.longVideoEpisodeVideoOffsets === "object" ? state.longVideoEpisodeVideoOffsets : {}),
      [key]: normalized,
    };
    await writeJsonValueAsync(STORAGE.longVideoEpisodeVideoOffsets, state.longVideoEpisodeVideoOffsets);
    state.longVideoDetectionCache = null;
    resetAutoWatchObservationState();
    return true;
  }

  async function clearLongVideoVideoOffset(): Promise<boolean> {
    const key = getCurrentVideoProgressKey() || getLongVideoDecisionKey();
    if (!key || !state.longVideoEpisodeVideoOffsets || typeof state.longVideoEpisodeVideoOffsets !== "object") return false;
    const legacyKey = getLongVideoLegacyDecisionKey();
    const next = { ...state.longVideoEpisodeVideoOffsets };
    let changed = false;
    if (Object.prototype.hasOwnProperty.call(next, key)) { delete next[key]; changed = true; }
    if (legacyKey && legacyKey !== key && Object.prototype.hasOwnProperty.call(next, legacyKey)) { delete next[legacyKey]; changed = true; }
    if (!changed) return false;
    state.longVideoEpisodeVideoOffsets = next;
    await writeJsonValueAsync(STORAGE.longVideoEpisodeVideoOffsets, state.longVideoEpisodeVideoOffsets);
    state.longVideoDetectionCache = null;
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
    const ok = await setLongVideoVideoOffsetSeconds(currentTime);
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
    state.currentEpisodeNo = isCurrentVideoAutoProgressDisabled()
      ? null
      : detectCurrentEpisodeNo(state.rawTitle || getPageTitle());
    refreshStandaloneEpisodeInference().catch(() => {});
  }

  async function setCurrentVideoAutoProgressDisabled(disabled: boolean): Promise<void> {
    const key = getCurrentVideoProgressKey();
    if (!key) return;
    const legacyKey = getLongVideoLegacyDecisionKey();
    await withBindingsLock(async () => {
      const stored = await readJsonValueFresh(STORAGE.disabledAutoProgressVideos, {});
      const next: VideoFlags = stored && typeof stored === "object" && !Array.isArray(stored) ? { ...stored } : {};
      if (disabled) next[key] = true;
      else {
        delete next[key];
        if (legacyKey && legacyKey !== key) delete next[legacyKey];
      }
      await writeJsonValueAsync(STORAGE.disabledAutoProgressVideos, next);
      state.disabledAutoProgressVideos = next;
    });
    if (key !== getCurrentVideoProgressKey()) return;
    state.longVideoDetectionCache = null;
    if (disabled) {
      if (state.longVideoEpisodeGuess) resetLongVideoEpisodeGuess(false);
    }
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
      videoKey: getCurrentVideoProgressKey() || getLongVideoDecisionKey() || "",
      videoOffsetSeconds: videoOffset ? videoOffset.seconds : null,
      statusText: ` 当前检测：${detection.reason}`,
    };
  }

  function getLongVideoLegacyDecisionKey(): string {
    const match = location.pathname.match(/\/video\/(BV[\w]+)/i);
    return match ? `bvid:${match[1].toUpperCase()}` : "";
  }

  function getLongVideoDecisionKey(): string {
    const legacyKey = getLongVideoLegacyDecisionKey();
    const part = getCurrentVideoPartContext();
    return legacyKey && part && part.partCount > 1 && part.seasonNo
      ? `${legacyKey}:p${part.partNo}`
      : legacyKey;
  }

  function getLongVideoEpisodeModeDecision(): boolean | null {
    const key = getLongVideoDecisionKey();
    if (!key || !state.longVideoEpisodeModes) return null;
    if (Object.prototype.hasOwnProperty.call(state.longVideoEpisodeModes, key)) return state.longVideoEpisodeModes[key] === true;
    if (isExplicitLongVideoPartRange(getCurrentVideoPartContext())) return null;
    const legacyKey = getLongVideoLegacyDecisionKey();
    if (legacyKey && legacyKey !== key && Object.prototype.hasOwnProperty.call(state.longVideoEpisodeModes, legacyKey)) {
      return state.longVideoEpisodeModes[legacyKey] === true;
    }
    return null;
  }

  function getLongVideoDurationSeconds(video: HTMLVideoElement | null): number {
    const direct = Number(video && video.duration);
    if (Number.isFinite(direct) && direct > 0) return direct;
    const initial = getPageInitialState();
    const videoData = initial.videoData || initial.videoInfo || {};
    const currentBvidMatch = location.pathname.match(/\/video\/(BV[\w]+)/i);
    const currentBvid = currentBvidMatch ? currentBvidMatch[1].toUpperCase() : "";
    const initialBvid = String(videoData.bvid || initial.bvid || "").toUpperCase();
    const fallback = Number(videoData.duration || initial.duration);
    return (!currentBvid || !initialBvid || currentBvid === initialBvid) && Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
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
    state.animeMovieClassifications = normalizeAnimeMovieClassifications({
      ...state.animeMovieClassifications,
      [key]: { isMovie: Boolean(isMovie), checkedAt: Date.now() },
    });
    await writeJsonValueAsync(STORAGE.animeMovieClassifications, state.animeMovieClassifications);
    state.longVideoDetectionCache = null;
    state.longVideoDetectionKeyMemo = null;
  }

  function isSingleEpisodeAnimeMovie(episodes: Episode[]): boolean {
    const normalEpisodes = Array.isArray(episodes) ? episodes : [];
    return normalEpisodes.length === 1
      && getEpisodeDisplayDurationSeconds(normalEpisodes[0]) > ANIME_MOVIE_MIN_EPISODE_DURATION_SECONDS;
  }

  function getLoadedAnimeMovieClassification(subjectId: number | null): boolean | null {
    const safeSubjectId = Number(subjectId);
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0 || Number(state.subjectId) !== safeSubjectId) return null;
    const episodes = getNormalEpisodes();
    return episodes.length ? isSingleEpisodeAnimeMovie(episodes) : null;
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
    const subject = resolveLongVideoBindingSubject(safeSubjectId);
    const platformDecision = getAnimeMoviePlatformDecision(subject);
    const cached = getCachedAnimeMovieClassification(safeSubjectId);
    if (platformDecision !== null) {
      if (cached === platformDecision) return Promise.resolve(platformDecision);
      return cacheAnimeMovieClassification(safeSubjectId, platformDecision).then(() => platformDecision);
    }
    const requestKey = String(safeSubjectId);
    const existing = animeMovieClassificationRequests.get(requestKey);
    if (existing) return existing;
    const loaded = getLoadedAnimeMovieClassification(safeSubjectId);
    if (loaded !== null && loaded === cached) return Promise.resolve(loaded);
    if (loaded === null && cached !== null) return Promise.resolve(cached);
    const request = (async () => {
      let episodes = loaded === null ? [] : getNormalEpisodes();
      if (!episodes.length) {
        let response;
        try {
          response = await bgmRequest(`/v0/episodes?subject_id=${safeSubjectId}&type=0&limit=2&offset=0`) as Partial<BgmPage<Episode>> | null;
        } catch (_) {
          return false;
        }
        const total = Number(response && response.total);
        const data = Array.isArray(response?.data) ? response.data : [];
        if (!Number.isInteger(total) || total < 0 || (total === 1 && data.length !== 1)) return false;
        episodes = total === 1 ? data : [];
        const isMovie = total === 1 && isSingleEpisodeAnimeMovie(episodes);
        await cacheAnimeMovieClassification(safeSubjectId, isMovie);
        return isMovie;
      }
      const isMovie = isSingleEpisodeAnimeMovie(episodes);
      await cacheAnimeMovieClassification(safeSubjectId, isMovie);
      return isMovie;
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
    if (isMovie !== true) return readiness;
    return { action: "bind", reason: "anime_movie", durationSeconds: readiness.durationSeconds };
  }

  function shouldOfferLongVideoBindingPrompt(video: HTMLVideoElement | null): boolean {
    return getLongVideoBindReadiness(video).action === "prompt";
  }

  function getLongVideoBindReadiness(video: HTMLVideoElement | null, subjectId = state.subjectId): BindReadiness {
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
    if (getLongVideoEpisodeModeDecision() !== null) {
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

  async function setLongVideoEpisodeModeDecision(enabled: boolean): Promise<void> {
    const key = getLongVideoDecisionKey();
    if (!key) return;
    state.longVideoEpisodeModes = { ...state.longVideoEpisodeModes, [key]: Boolean(enabled) };
    await writeJsonValueAsync(STORAGE.longVideoEpisodeModes, state.longVideoEpisodeModes);
    state.longVideoDetectionCache = null;
    resetAutoWatchObservationState();
  }

  async function clearLongVideoEpisodeModeDecision(): Promise<void> {
    const key = getLongVideoDecisionKey();
    const legacyKey = getLongVideoLegacyDecisionKey();
    if (!key) return;
    const next = { ...state.longVideoEpisodeModes };
    delete next[key];
    if (legacyKey) {
      delete next[legacyKey];
      const partPrefix = `${legacyKey}:p`;
      for (const k of Object.keys(next)) {
        if (k.startsWith(partPrefix)) delete next[k];
      }
    }
    state.longVideoEpisodeModes = next;
    await writeJsonValueAsync(STORAGE.longVideoEpisodeModes, state.longVideoEpisodeModes);
    state.longVideoDetectionCache = null;
    resetAutoWatchObservationState();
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
