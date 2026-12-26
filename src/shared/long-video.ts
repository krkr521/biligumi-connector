import type { Platform } from "../types/platform";
import type { BgmPage, CollectionState } from "../types/collection";
import type { ActiveDetection, Episode, EpisodeListState, EpisodeSegment, LongVideoDetection, LongVideoGuess } from "../types/episodes";
import type { VideoOwner as Owner, InferenceSubject } from "../types/inference";
import type { AiEpisodeSpan } from "./ai-client";
import type { BindingMode } from "../types/storage";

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
type LongVideoDecisionTarget = { subjectId: number; mode: BindingMode; automatic?: boolean };
type AiVideoKind = "single" | "multi" | "movie" | "commentary" | "unverified" | "unavailable";
type AiVideoAdvice = { kind: AiVideoKind; segment?: EpisodeSegment; inferredSpan?: boolean };
type LongVideoMaps = {
  longVideoEpisodeVideoOffsets: Record<string, number>;
  longVideoEpisodeModes: VideoFlags;
  disabledAutoProgressVideos: VideoFlags;
  animeMovieClassifications: MovieCache;
};
type BindReadiness =
  | { action: "bind"; reason: "recognized_video"; durationSeconds: number }
  | { action: "bind"; reason: "not_applicable" | "anime_movie" | "decision_known" | "short_duration" | "part_pending"; durationSeconds?: number }
  | { action: "wait"; reason: "duration_unknown"; waitingFor: "duration"; statusText: string; durationSeconds: 0 }
  | { action: "auto"; reason: "auto_identify"; durationSeconds: number }
  | { action: "prompt"; reason: "long_duration"; durationSeconds: number };

export type LongVideoState = Pick<CollectionState, "subjectId" | "message" | "error" | "confirmCurrentSession"> & Pick<EpisodeListState, "currentEpisodeNo" | "currentEpisodeNumberSource"> & LongVideoMaps & {
  aiTitles?: {
    isNonMain?(): boolean;
    longVideoPending?(subjectId: number): boolean;
    longVideoKind?(subjectId: number): AiVideoKind | null;
    longVideoSingle?(subjectId: number): number | null;
    longVideoSpan?(subjectId: number): AiEpisodeSpan | null;
  };
  rawTitle: string;
  observedSeasonEpisodeKey: string;
  subject: InferenceSubject | null;
  autoEpisodeSyncLastKey: string;
  longVideoEpisodeGuessEnabled: boolean;
  isCurrentLongVideoBinding?: (subjectId: number, mode?: BindingMode, automatic?: boolean) => Promise<boolean>;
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
declare const readValueFresh: Platform["readValueFresh"];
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
declare const getEpisodeLabelLocalNo: typeof import("./parts").getEpisodeLabelLocalNo;
declare const getEpisodeSortValue: typeof import("./episodes").getEpisodeSortValue;
declare const parseLongVideoPartTitle: typeof import("./parts").parseLongVideoPartTitle;
declare const selectLongVideoEpisodeSegment: typeof import("./parts").selectLongVideoEpisodeSegment;
declare const detectEpisodeNo: typeof import("./titles").detectEpisodeNo;
declare const hasEpisodeRangeMarker: typeof import("./titles").hasEpisodeRangeMarker;
declare const EPISODE_PATTERNS: readonly RegExp[];
declare const hasMultipleEpisodeLabels: typeof import("./titles").hasMultipleEpisodeLabels;
declare const isNonMainEpisodeTitle: typeof import("./titles").isNonMainEpisodeTitle;
declare const normalizeEpisodeSeparators: typeof import("./titles").normalizeEpisodeSeparators;
declare const parseChineseNumber: typeof import("./collection-layout").parseChineseNumber;
declare const parseCollectionPartTitle: typeof import("./collection-layout").parseCollectionPartTitle;
declare const getCollectionInferenceSeasonInfo: typeof import("./collection-layout").getCollectionInferenceSeasonInfo;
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
    // A trailer never writes a pause preference for the upload or its other parts.
    if (state.aiTitles?.isNonMain?.()) return true;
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
    // A temporary compilation decision has no saved mode. Its offsets
    // still have to agree with the timeline used for the progress sample.
    const decision = getLongVideoEpisodeModeDecision();
    if (decision !== true) {
      // A newly conflicting playlist position can invalidate a single
      // episode while its progress write waits for the binding lock.
      if (decision === null && state.subjectId && state.aiTitles?.longVideoSingle?.(state.subjectId) != null
        && getLongVideoDurationSeconds(getActiveVideoElement()) > LONG_VIDEO_MIN_DURATION_SECONDS) return false;
      return !state.longVideoEpisodeGuess?.active;
    }
    if (mode === null && (state.longVideoEpisodeGuess?.autoMarkSafe === false || !state.longVideoEpisodeGuessEnabled
      || await readValueFresh(STORAGE.longVideoEpisodeGuess, "0") !== "1")) return false;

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
    target?: LongVideoDecisionTarget,
    run = withBindingsLock,
  ): Promise<boolean> {
    return run(async () => {
      const latest = await readJsonValueFresh(STORAGE[name], {}) as (typeof state)[K];
      // The preference listener can be queued behind this automatic save.
      // A disabled default must also cause a pending bind to ask again.
      if (target?.automatic && state.longVideoEpisodeGuessEnabled
        && await readValueFresh(STORAGE.longVideoEpisodeGuess, "0") !== "1") state.longVideoEpisodeGuessEnabled = false;
      if (target?.mode === "identify" && !await state.isCurrentLongVideoBinding?.(target.subjectId)) return false;
      if (target?.mode === "bind" && state.isCurrentLongVideoBinding
        && !await state.isCurrentLongVideoBinding(target.subjectId, target.mode, target.automatic)) return false;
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
    if (!key || state.aiTitles?.isNonMain?.()) return;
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

  function hasLongVideoSeasonConflict(subject: MovieSubject, part = getCurrentVideoPartContext()): boolean {
    if (!part) return false;
    // A short work name can still have a reliable season marker, even
    // when it is too short for the collection matching heuristic.
    const seasonOf = (text: string) => parseLongVideoPartTitle(text)?.seasonNo || getCollectionInferenceSeasonInfo(text)?.seasonNo;
    const season = part.partCount > 1 ? part.seasonNo || seasonOf(part.title) : seasonOf(getPageTitle(true));
    if (!season) return false;
    const bound = seasonOf(subject.name_cn || "") || seasonOf(subject.name || "");
    return !!bound && bound !== season;
  }

  // A model verdict only applies to this selection. Never put it into the
  // user's BV-wide mode map, or use the upload duration to choose episodes.
  function getAiLongVideoAdvice(kind: AiVideoKind, subjectId: number, duration: number): AiVideoAdvice | null {
    if (!(duration > LONG_VIDEO_MIN_DURATION_SECONDS) || !/^\/video\/BV/i.test(location.pathname)) return null;
    if (kind === "unverified" || kind === "unavailable") return null;
    if (kind === "commentary") return { kind };
    const part = getCurrentVideoPartContext();
    if (!part) return null;
    // A multi-P heading often describes an entire season even when each
    // part contains a single episode. Only its own label can support a range.
    const label = part.partCount > 1 ? part.title : getPageTitle(true);
    const title = normalizeEpisodeSeparators(label).trim();
    if (!title || isNonMainEpisodeTitle(title)) return null;
    // A word describing editing or narration can be negated or refer to an
    // extra layer. A grounded span can still be previewed, never auto-marked.
    const ambiguous = /解[说說]|速看|混剪|[盘盤][点點]|[讲講]解|切片|片段|剪[辑輯]/.test(title);
    const span = kind === "multi" ? state.aiTitles?.longVideoSpan?.(subjectId) : null;
    if (ambiguous && !span) return null;
    const subject = state.subjectId === subjectId && state.subject?.id === subjectId
      ? state.subject : resolveLongVideoBindingSubject(subjectId);
    if (!subject || (subject.type != null && subject.type !== 2)) return null;
    const parsed = part.partCount > 1 ? part : parseLongVideoPartTitle(title);
    if (hasLongVideoSeasonConflict(subject, part)) return null;
    const episodes = state.subjectId === subjectId ? getNormalEpisodes() : [];
    const declared = Number(subject.total_episodes) || Number(subject.eps);
    const count = episodes.length || declared;
    if (kind === "movie") {
      return /[剧劇][场場]版|[电電]影|\bmovie\b/i.test(title) && getAnimeMoviePlatformDecision(subject) !== false
        && count === 1 && !(declared > 1) ? { kind } : null;
    }
    if (getAnimeMoviePlatformDecision(subject) === true) return null;
    const total = title.match(/[全共]\s*([\d零〇一二两兩三四五六七八九十百]+)\s*[集话話]/);
    const ranges = [...title.matchAll(/(?<![a-z\d.])(?:(?:第|ep?\.?)\s*)?(\d{1,3})\s*[集话話]?\s*[-~至到]\s*(?:第|ep?\.?)?\s*(\d{1,3})(?![a-z\d.季年月日])/gi)];
    if (kind === "single") {
      if (ranges.length || total || /全集|[连連]播/.test(title) || hasEpisodeRangeMarker(title)
        || (parsed?.episodeStart != null && parsed.episodeStart !== parsed.episodeEnd)) return null;
      const label = detectEpisodeNo(title, { allowBare: part.partCount > 1, allowZero: true });
      const position = state.aiTitles?.longVideoSingle?.(subjectId);
      if (position == null) {
        if (label == null || (episodes.length && getEpisodeLabelLocalNo(label, episodes) == null)) return null;
        return { kind };
      }
      // A validated one-P episode can resolve the video type even when the
      // label is opaque. Never turn this suggestion into a progress source.
      if (part.partCount <= 1 || !Number.isSafeInteger(position) || position < 1 || !(position <= count)) return null;
      const local = parseCollectionPartTitle(title);
      if (local && local.fragmentCount > 1) return null;
      // Before binding, a high label can be cumulative across seasons.
      // Once loaded, require the real chapter list and playback to agree.
      const conflicts = (value: number | null | undefined) => value != null && (episodes.length
        ? getEpisodeLabelLocalNo(value, episodes) !== position
        : value > 0 && value <= count && value !== position);
      if (conflicts(label) || conflicts(parsed?.episodeStart) || conflicts(local?.episodeNo)) return null;
      if (episodes.length && state.currentEpisodeNo != null && !state.longVideoEpisodeGuess?.active
        && (state.currentEpisodeNumberSource === "ordinal" ? state.currentEpisodeNo !== position : conflicts(state.currentEpisodeNo))) return null;
      return { kind };
    }
    if (kind !== "multi" || !(count > 1) || ranges.length > 1) return null;
    if (span && (!Number.isSafeInteger(span.start) || !Number.isSafeInteger(span.end)
      || span.start < 1 || span.end <= span.start || span.end > count
      || !span.evidence.trim() || !label.replace(/\s+/g, " ").includes(span.evidence))) return null;
    const range = ranges[0];
    if (range) {
      const tail = title.slice(range.index + range[0].length).replace(/^\s*[集话話]/, "");
      if (hasMultipleEpisodeLabels(tail, true) || detectEpisodeNo(title.slice(0, range.index) + " " + tail) != null) return null;
    }
    const start = range ? Number(range[1]) : parsed?.episodeStart;
    const end = range ? Number(range[2]) : parsed?.episodeEnd;
    if (start == null || end == null || (!range && start === end)) {
      const whole = !!total || /全集/.test(title);
      if (declared > 0 && declared !== count) return null;
      // One explicit episode can be the start or end of a run. Require
      // more evidence than the number itself and never override a conflict.
      const known = start ?? detectEpisodeNo(title, { allowBare: !whole, allowZero: true });
      if (known != null) {
        if (whole || !span) return null;
        const position = episodes.length ? getEpisodeLabelLocalNo(known, episodes) : known;
        const evidence = normalizeEpisodeSeparators(span.evidence);
        if ((position !== span.start && position !== span.end)
          || detectEpisodeNo(evidence, { allowBare: true, allowZero: true }) !== known) return null;
        const marker = EPISODE_PATTERNS.find(pattern => pattern.test(evidence));
        if (!marker || !/\p{L}/u.test(evidence.replace(marker, ""))) return null;
      }
      if (whole && (count < 4 || (total && parseChineseNumber(total[1]) !== count)
        || (span && (span.start !== 1 || span.end !== count)))) return null;
      // An unfamiliar expression can describe a continuous run. It must
      // come from this part, and cannot override a known label or a gap.
      if (!whole && (!span || hasMultipleEpisodeLabels(title))) return null;
      if (episodes.length) {
        const first = getEpisodeSortValue(episodes[0]);
        if (!Number.isSafeInteger(first) || episodes.some((ep, i) => getEpisodeSortValue(ep) !== first + i)) return null;
      }
      if (!span || whole) return { kind, inferredSpan: ambiguous };
      return { kind, inferredSpan: true, segment: {
        episodes: episodes.slice(span.start - 1, span.end), firstEpisodeNo: span.start, part,
        rangeApplied: true, rangeFallback: false, rangeLabel: `AI 推测第${span.start}–${span.end}集`,
      } };
    }
    if (end <= start || end - start + 1 > count || (parsed?.episodeStart != null && parsed.episodeStart !== start)
      || (parsed?.episodeEnd != null && parsed.episodeEnd !== end)) return null;
    // Candidate metadata is enough to skip a question before binding.
    // Always recheck the actual chapter ordinals when the bundle loads.
    if (!episodes.length) return { kind };
    const segment = selectLongVideoEpisodeSegment(episodes, {
      ...part, episodeStart: start, episodeEnd: end, rangeLabel: "第" + start + "–" + end + "集",
    });
    if (!segment.rangeApplied || (span && (span.start !== segment.firstEpisodeNo
      || span.end !== segment.firstEpisodeNo + segment.episodes.length - 1))) return null;
    return { kind, segment, inferredSpan: ambiguous };
  }

  function getLongVideoEpisodeModeDecision(): boolean | null {
    const mode = getStoredLongVideoEpisodeModeDecision();
    if (mode === null && state.subjectId) {
      const kind = state.aiTitles?.longVideoKind?.(state.subjectId);
      if (kind) {
        const duration = getLongVideoDurationSeconds(getActiveVideoElement());
        const advice = getAiLongVideoAdvice(kind, state.subjectId, duration);
        if (advice) return advice.kind === "multi";
      }
    }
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
    if (!pages.length && !videoData.partDuration && Number(videoData.videos) > 1) return 0;
    const part = getCurrentVideoPartContext();
    const partNo = part?.partNo ?? getCurrentPartNoFromUrl() ?? 1;
    if (partNo > 1 || pages.length > 1 || Number(videoData.videos) > 1 || (part?.partCount ?? 0) > 1) {
      const page = pages.length ? pages[partNo - 1] : videoData.partDuration;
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
    if (isOfficialBangumiPage() || !/\/video\//i.test(location.pathname) || state.aiTitles?.isNonMain?.()) {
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
      const kind = state.aiTitles?.longVideoKind?.(safeSubjectId);
      if (kind && getAiLongVideoAdvice(kind, safeSubjectId, duration)) {
        return { action: "bind", reason: "recognized_video", durationSeconds: duration };
      }
      // An unverified AI verdict (e.g. a different season) must not turn
      // into a permanent multi-episode preference via the automatic default.
      if (!kind && state.longVideoEpisodeGuessEnabled
        && (!(subject?.name_cn || subject?.name) || !hasLongVideoSeasonConflict(subject))) {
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

  async function setLongVideoEpisodeModeDecision(
    enabled: boolean, canSave?: () => boolean, target?: LongVideoDecisionTarget,
  ): Promise<boolean> {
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
      if (target?.mode === "identify" || target?.automatic) {
        // A queued identification prompt can outlive an explicit choice
        // saved in another tab. A fresh binding has its own confirmation.
        const modes = normalizeStoredMap(next, initialBoolean);
        if (target.mode === "identify" && getStoredLongVideoEpisodeModeDecision(modes) !== null) return null;
        if (target.automatic && (getLongVideoBindReadiness(getActiveVideoElement(), target.subjectId, modes).action !== "auto"
          || state.aiTitles?.longVideoPending?.(target.subjectId))) return null;
      }
      next[key] = Boolean(enabled);
      return next;
    }, target);
    if (changed && key === getLongVideoDecisionKey()) resetAutoWatchObservationState();
    return changed;
  }

  async function clearLongVideoEpisodeModeDecision(run?: Platform["withBindingsLock"]): Promise<void> {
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
    }, undefined, run);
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
    const advice = state.aiTitles?.longVideoKind?.(state.subjectId) === "multi" && getStoredLongVideoEpisodeModeDecision() === null
      ? getAiLongVideoAdvice("multi", state.subjectId, duration) : null;
    let segment = advice?.segment ?? getLongVideoEpisodeSegment(allEpisodes);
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
    if (!advice && rangeTimingMismatch && episodes.length < allEpisodes.length) {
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
    const previewOnly = advice && (advice.inferredSpan || !state.longVideoEpisodeGuessEnabled);
    const autoMarkSafe = !previewOnly && !segment.rangeFallback
      && !rangeTimingMismatch
      && !timelineCoverageMismatch
      && timeline.safeForAutoMark
      && overflowSeconds <= LONG_VIDEO_AUTO_MARK_OVERFLOW_TOLERANCE_SECONDS;
    return {
      active: true,
      reason: advice?.inferredSpan
        ? "当前分 P 的范围仅由 AI 推测，不会自动标记。"
        : previewOnly
        ? "已识别为多集长视频。开启长视频自动识别后，满足时间线条件时可自动标记。"
        : segment.rangeFallback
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
