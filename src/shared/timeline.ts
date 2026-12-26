import type {
  ActiveDetection, Episode, EpisodeListState, EpisodeTimeline,
  LongVideoDetection, LongVideoGuess,
} from "../types/episodes";

export type {
  buildLongVideoEpisodeTimeline,
  formatTimecode,
  getActiveEpisodeText,
  getEpisodeDisplayDurationSeconds,
  normalizeLongVideoOffsetSeconds,
  refreshLongVideoEpisodeGuess,
  resetLongVideoEpisodeGuess,
};

type DurationRange = { minSeconds: number; maxSeconds: number };

declare const state: EpisodeListState & Pick<import("./long-video").LongVideoState, "aiTitles" | "longVideoEpisodeGuessEnabled"> & {
  pageKey: string;
  unconfirmedVideoTitle: string;
  rawTitle: string;
  officialBangumiPlayingSection: import("../types/initial-state").ConnectorState["officialBangumiPlayingSection"];
  subjectId: number | null;
  longVideoDetectionKeyMemo: { cheapKey: string; fullKey: string; stamp: number } | null;
  longVideoDetectionCache: { key: string; value: ActiveDetection } | null;
  longVideoEpisodeGuess: LongVideoGuess | null;
  longVideoEpisodeRenderKey: string;
};
declare const getLongVideoDurationSeconds: typeof import("./long-video").getLongVideoDurationSeconds;
declare const getLongVideoPartCacheKey: typeof import("./parts").getLongVideoPartCacheKey;
declare const getLongVideoEpisodeModeDecision: typeof import("./long-video").getLongVideoEpisodeModeDecision;
declare const getEffectiveLongVideoOffsetSeconds: typeof import("./long-video").getEffectiveLongVideoOffsetSeconds;
declare const isCurrentVideoAutoProgressDisabled: typeof import("./long-video").isCurrentVideoAutoProgressDisabled;
declare const getLongVideoDetection: typeof import("./long-video").getLongVideoDetection;
declare const resetAutoWatchObservationState: typeof import("./skip-controls").resetAutoWatchObservationState;
declare const detectCurrentEpisodeNo: typeof import("./titles").detectCurrentEpisodeNo;
declare const getLongVideoVideoOffsetSeconds: typeof import("./long-video").getLongVideoVideoOffsetSeconds;
declare const getCurrentVideoProgressKey: typeof import("./long-video").getCurrentVideoProgressKey;
declare const getActiveVideoElement: typeof import("./auto-watch").getActiveVideoElement;
declare const getEpisodeDisplayNo: typeof import("./episodes").getEpisodeDisplayNo;
declare const getEpisodeSortValue: typeof import("./episodes").getEpisodeSortValue;
declare const escapeHtml: typeof import("./episodes").escapeHtml;
declare const pad2: typeof import("./episodes").pad2;
declare const getActiveEpisodeNodeText: typeof import("./episodes").getActiveEpisodeNodeText;
declare const getCurrentPartNoFromUrl: typeof import("./episodes").getCurrentPartNoFromUrl;
declare const getVideoPartListNodes: typeof import("./parts").getVideoPartListNodes;
declare const getVideoPartNodeBvid: typeof import("./parts").getVideoPartNodeBvid;
declare const isCurrentVideoLabel: typeof import("./parts").isCurrentVideoLabel;
declare const getOfficialBangumiProgressEpisodeNo: typeof import("./episodes").getOfficialBangumiProgressEpisodeNo;

  function buildLongVideoEpisodeTimeline(episodes: Episode[], offsetSeconds: number, firstEpisodeNo = 1): EpisodeTimeline {
    const normalized = episodes.map((episode) => getEpisodeDurationSeconds(episode));
    const knownDurations = normalized.filter((value) => Number.isFinite(value) && value > 0);
    const fallbackDuration = knownDurations.length ? median(knownDurations) : DEFAULT_EPISODE_DURATION_SECONDS;
    const startOffset = normalizeLongVideoOffsetSeconds(offsetSeconds);
    let cursor = startOffset;
    const items = episodes.map((episode, index) => {
      const knownDuration = normalized[index];
      const duration = knownDuration || fallbackDuration;
      const item = { episode, localNo: firstEpisodeNo + index, startTime: cursor, endTime: cursor + duration, duration, durationEstimated: !knownDuration };
      cursor = item.endTime;
      return item;
    });
    return {
      items,
      startTime: startOffset,
      endTime: cursor,
      knownDurationCount: knownDurations.length,
      safeForAutoMark: knownDurations.length === episodes.length
        && (getEpisodeSortValue(episodes[0]) !== 0 || episodes.every(episode => Number.isFinite(getEpisodeSortValue(episode)))),
    };
  }

  function getEpisodeDurationSeconds(episode: Episode): number {
    const parsed = Number(episode && episode.duration_seconds);
    if (Number.isFinite(parsed) && parsed >= 60 && parsed <= 3 * 60 * 60) return Math.round(parsed);
    return parseEpisodeDurationText(episode && episode.duration);
  }

  // Display-only duration: same formats as the long-video parser, but without
  // the [60s, 3h] safety window so short specials / long films still show.

  function getEpisodeDisplayDurationSeconds(episode: Episode): number {
    const parsed = Number(episode && episode.duration_seconds);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 24 * 60 * 60) return Math.round(parsed);
    return parseEpisodeDurationText(episode && episode.duration, { minSeconds: 1, maxSeconds: 24 * 60 * 60 });
  }

  function parseEpisodeDurationText(value: string | undefined, options?: DurationRange): number {
    const minSeconds = options && Number.isFinite(options.minSeconds) ? options.minSeconds : 60;
    const maxSeconds = options && Number.isFinite(options.maxSeconds) ? options.maxSeconds : 3 * 60 * 60;
    const text = String(value || "").trim().toLowerCase();
    if (!text) return 0;
    if (/^\d{1,3}:\d{2}(?::\d{2})?$/.test(text)) {
      const parts = text.split(":").map(Number);
      if (parts[parts.length - 1] >= 60 || (parts.length === 3 && parts[1] >= 60)) return 0;
      const seconds = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
      return Number.isFinite(seconds) && seconds >= minSeconds && seconds <= maxSeconds ? Math.round(seconds) : 0;
    }
    const compact = text.replace(/\s+/g, "");
    const unitPattern = /(\d+(?:\.\d+)?)(hours?|hrs?|hr|h|小时|小時|minutes?|mins?|min|m|分钟|分鐘|分|seconds?|secs?|sec|s|秒)/gi;
    let seconds = 0;
    let cursor = 0;
    let matched = false;
    const seenUnits = new Set<string>();
    for (const match of compact.matchAll(unitPattern)) {
      if (match.index !== cursor) return 0;
      const amount = Number(match[1]);
      const unit = String(match[2] || "").toLowerCase();
      const kind = /^(?:h|小)/i.test(unit) ? "hours" : (/^(?:m|分)/i.test(unit) ? "minutes" : "seconds");
      if (!Number.isFinite(amount) || seenUnits.has(kind)) return 0;
      seenUnits.add(kind);
      seconds += amount * (kind === "hours" ? 3600 : kind === "minutes" ? 60 : 1);
      cursor = match.index + match[0].length;
      matched = true;
    }
    if (!matched || cursor !== compact.length) return 0;
    return Number.isFinite(seconds) && seconds >= minSeconds && seconds <= maxSeconds ? Math.round(seconds) : 0;
  }

  function inferLongVideoEpisode(video: HTMLVideoElement | null, detection: LongVideoDetection | null): LongVideoGuess | null {
    if (!video || !detection || !detection.active || !detection.timeline) return null;
    const currentTime = video.currentTime;
    if (!Number.isFinite(currentTime) || currentTime < 0) return null;
    const timeline = detection.timeline;
    if (currentTime < timeline.startTime) {
      return { stage: "prelude", episode: null, currentTime, ...detection };
    }
    const item = timeline.items.find((entry) => currentTime < entry.endTime);
    if (!item) return { stage: "outro", episode: null, currentTime, ...detection };
    const episodeElapsed = Math.max(0, currentTime - item.startTime);
    return {
      stage: "episode",
      episode: item.episode,
      episodeNo: item.localNo,
      episodeElapsed,
      episodeDuration: item.duration,
      episodePercent: Math.max(0, Math.min(100, Math.floor((episodeElapsed / item.duration) * 100))),
      currentTime,
      ...detection,
    };
  }

  function getLongVideoDetectionCacheKey(video: HTMLVideoElement | null): string {
    const now = Date.now();
    // The sidebar may correct the range of the same BV/P while the player
    // keeps running. Check it even inside the short settings memo window.
    const partKey = getLongVideoPartCacheKey();
    const duration = getLongVideoDurationSeconds(video);
    const aiKind = state.subjectId && state.aiTitles?.longVideoKind && duration > LONG_VIDEO_MIN_DURATION_SECONDS
      ? state.aiTitles.longVideoKind(state.subjectId) : null;
    const span = aiKind === "multi" && state.subjectId ? state.aiTitles?.longVideoSpan?.(state.subjectId) : null;
    const aiKey = aiKind ? JSON.stringify([aiKind, span, getPageTitle(), state.longVideoEpisodeGuessEnabled]) : "";
    const cheapKey = [
      state.pageKey,
      partKey,
      aiKey,
      String(location.search || ""),
      String(state.subjectId || 0),
      String(state.episodes.length),
      String(Math.round(duration)),
    ].join("|");
    const memo = state.longVideoDetectionKeyMemo;
    if (memo && memo.cheapKey === cheapKey && now - memo.stamp < LONG_VIDEO_DETECTION_KEY_MEMO_MS) {
      return memo.fullKey;
    }
    const fullKey = [
      state.pageKey,
      partKey,
      aiKey,
      String(state.subjectId || 0),
      String(state.episodes.length),
      String(Math.round(duration)),
      String(getLongVideoEpisodeModeDecision()),
      String(getEffectiveLongVideoOffsetSeconds()),
    ].join("|");
    state.longVideoDetectionKeyMemo = { cheapKey, fullKey, stamp: now };
    return fullKey;
  }

  function refreshLongVideoEpisodeGuess(video: HTMLVideoElement | null): LongVideoGuess | null {
    if (state.unconfirmedVideoTitle || isCurrentVideoAutoProgressDisabled()) {
      if (state.longVideoEpisodeGuess) resetLongVideoEpisodeGuess(true);
      return null;
    }
    const detectionCacheKey = getLongVideoDetectionCacheKey(video);
    const cachedDetection = state.longVideoDetectionCache;
    const detection = cachedDetection && cachedDetection.key === detectionCacheKey
      ? cachedDetection.value
      : getLongVideoDetection(video);
    if (detection.active && (!cachedDetection || cachedDetection.key !== detectionCacheKey)) {
      state.longVideoDetectionCache = { key: detectionCacheKey, value: detection };
    }
    if (!detection.active) {
      if (state.longVideoEpisodeGuess) resetLongVideoEpisodeGuess(true);
      return null;
    }
    const guess = inferLongVideoEpisode(video, detection);
    if (!guess) return null;
    const nextEpisodeNo = guess.episode ? Number(guess.episodeNo) : null;
    const renderKey = `${guess.stage}:${nextEpisodeNo || 0}:${guess.stage === "episode" ? Math.floor(guess.episodePercent / 10) : 0}`;
    const changed = renderKey !== state.longVideoEpisodeRenderKey || Number(state.currentEpisodeNo) !== Number(nextEpisodeNo);
    state.longVideoEpisodeGuess = guess;
    state.longVideoEpisodeRenderKey = renderKey;
    state.currentEpisodeNo = nextEpisodeNo;
    state.currentEpisodeNumberSource = "ordinal";
    if (changed) render();
    return guess;
  }

  function resetLongVideoEpisodeGuess(shouldRender = false): void {
    const hadGuess = Boolean(state.longVideoEpisodeGuess);
    state.longVideoEpisodeGuess = null;
    state.longVideoEpisodeRenderKey = "";
    state.longVideoDetectionCache = null;
    state.longVideoDetectionKeyMemo = null;
    resetAutoWatchObservationState();
    state.currentEpisodeNo = isCurrentVideoAutoProgressDisabled()
      ? null
      : detectCurrentEpisodeNo(state.rawTitle || getPageTitle());
    if (shouldRender && hadGuess) render();
  }

  function renderLongVideoOffsetActions(): string {
    const videoOffset = getLongVideoVideoOffsetSeconds();
    const disabled = getCurrentVideoProgressKey() ? "" : "disabled";
    const captureButton = `<button type="button" class="biligumi-button" data-action="capture-long-video-video-offset" ${disabled} title="把当前播放进度设为本视频首集起点">取当前进度为首集起点</button>`;
    const meta = videoOffset
      ? `<span class="biligumi-long-video-hint-meta">本视频起点 ${escapeHtml(formatTimecode(videoOffset.seconds))}</span>
         <button type="button" class="biligumi-button" data-action="clear-long-video-video-offset" ${disabled} title="清除本视频专属首集起点">清除</button>`
      : "";
    return `<div class="biligumi-long-video-hint-actions">${captureButton}${meta}</div>`;
  }

  function renderLongVideoEpisodeHint(): string {
    const longVideoModeEnabled = getLongVideoEpisodeModeDecision() === true;
    const video = getActiveVideoElement();
    const detection = longVideoModeEnabled ? getLongVideoDetection(video) : null;
    if (detection?.suppressHint) return "";
    const guess = state.longVideoEpisodeGuess;
    if (!guess || !guess.active || !detection?.active) {
      if (isCurrentVideoAutoProgressDisabled() || !longVideoModeEnabled) return "";
      const duration = getLongVideoDurationSeconds(video);
      if (!Number.isFinite(duration) || duration <= LONG_VIDEO_MIN_DURATION_SECONDS) return "";
      if (!detection || detection.active) return "";
      const reason = String(detection.reason || "当前参数无法推测分集。");
      const canCalibrateOffset = detection.canCalibrateOffset === true;
      const calibrationHelp = canCalibrateOffset ? " 请把播放进度移到第一集正片真正开始的位置，再设置起点。" : "";
      const actions = canCalibrateOffset ? renderLongVideoOffsetActions() : "";
      return `<div class="biligumi-long-video-hint"><div class="biligumi-long-video-hint-text">实验推测暂不可用：${escapeHtml(reason)}${calibrationHelp}</div>${actions}</div>`;
    }
    const actions = renderLongVideoOffsetActions();
    let text = "";
    if (guess.stage === "prelude") {
      text = `实验推测：正片尚未开始；当前起点为 ${escapeHtml(formatTimecode(guess.timeline.startTime))}。`;
    } else if (guess.stage === "outro") {
      text = "实验推测：全季正片已播放完，当前可能是结尾防审核片段。";
    } else {
      const name = String(guess.episode && (guess.episode.name_cn || guess.episode.name) || "").trim();
      const segment = guess.segment || {};
      const partNote = segment.rangeApplied
        ? ` · 分P ${escapeHtml(segment.rangeLabel || segment.part?.title || "")}`
        : (segment.rangeFallback ? ` · ${escapeHtml(segment.rangeLabel || "分P范围")} 无法与条目对应，已按整季估算` : "");
      const safety = guess.autoMarkSafe ? "" : " · 仅显示推测，不会自动标记";
      const autoMark = guess.autoMarkSafe ? ` · 达到设置的 ${getAutoWatchThreshold()}% 后自动标记` : "";
      const displayNo = getEpisodeDisplayNo(guess.episode, guess.episodeNo);
      text = `实验推测：第 ${Number.isFinite(displayNo) ? displayNo : "?"} 集 · 本集约 ${guess.episodePercent}%${name ? ` · ${escapeHtml(name)}` : ""}${partNote}${autoMark}${safety}`;
    }
    return `<div class="biligumi-long-video-hint"><div class="biligumi-long-video-hint-text">${text}</div>${actions}</div>`;
  }

  function parseTimecode(value: string | number): number | null {
    const text = String(value ?? "").trim();
    if (!text) return null;
    if (/^\d+(?:\.\d+)?\s*(?:分钟|分鐘|分|min|mins|minute|minutes)$/i.test(text)) {
      return normalizeLongVideoOffsetSeconds(Number.parseFloat(text) * 60);
    }
    if (/^\d+(?:\.\d+)?$/.test(text)) return normalizeLongVideoOffsetSeconds(Number(text) * 60);
    if (!/^\d{1,3}:\d{2}(?::\d{2})?$/.test(text)) return null;
    const parts = text.split(":").map(Number);
    if (parts.some((part) => !Number.isFinite(part)) || parts.slice(1).some((part) => part >= 60)) return null;
    return normalizeLongVideoOffsetSeconds(parts.length === 3
      ? parts[0] * 3600 + parts[1] * 60 + parts[2]
      : parts[0] * 60 + parts[1]);
  }

  function normalizeLongVideoOffsetSeconds(value: unknown): number {
    if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return DEFAULT_LONG_VIDEO_EPISODE_OFFSET_SECONDS;
    const seconds = Number(value);
    return Number.isFinite(seconds) ? Math.max(0, Math.min(24 * 60 * 60, Math.round(seconds))) : DEFAULT_LONG_VIDEO_EPISODE_OFFSET_SECONDS;
  }

  function formatTimecode(value: number): string {
    const seconds = normalizeLongVideoOffsetSeconds(value);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const rest = seconds % 60;
    return `${pad2(hours)}:${pad2(minutes)}:${pad2(rest)}`;
  }

  function median(values: number[]): number {
    const sorted = values.slice().sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
  }

  // @shared binding-store.ts

  function getActiveEpisodeText(archiveBvid = getBvIdFromUrl(), domOnly = false): string {
    const urlPart = getCurrentPartNoFromUrl();
    const bvid = String(archiveBvid || "").toUpperCase();
    const parts = bvid ? getVideoPartListNodes(bvid) : [];
    if (urlPart && parts.length) return getActiveEpisodeNodeText(parts[urlPart - 1] || null, false);
    // A legacy menu and the preload can still name the preceding EP after
    // a history resume. Neither may contradict the route or the playing row.
    const playing = state.officialBangumiPlayingSection;
    const episodeId = bvid ? "" : /^\/bangumi\/play\/ep0*([1-9]\d*)\/?$/i.exec(location.pathname)?.[1]
      || (playing && playing.href === location.href ? playing.episodeId : "");
    const readActive = (selector: string, visible = true) => {
      if (!bvid && !episodeId) return getActiveEpisodeNodeText(document.querySelector(selector), visible);
      // A generic active selector must not revive a rejected or stale P
      // list. UGC headers identify the current archive independently.
      for (const el of Array.from(document.querySelectorAll(selector))) {
        if (episodeId) {
          const link = "a[href*='/bangumi/play/ep']";
          const href = el.getAttribute("href") || el.closest(link)?.getAttribute("href");
          const hrefs = href ? [href] : Array.from(el.querySelectorAll(link), node => node.getAttribute("href"));
          if (hrefs.some(value => {
            const id = /\/bangumi\/play\/ep0*([1-9]\d*)(?:[/?#]|$)/i.exec(value || "")?.[1];
            return id && id !== episodeId;
          })) continue;
          const text = getActiveEpisodeNodeText(el, visible);
          if (text) return text;
          continue;
        }
        const row = el.closest(".page-item, .bpx-player-ctrl-eplist-multi-menu-item, .video-pod__item");
        if (row && !parts.includes(row)
          && !(row.classList.contains("video-pod__item") && getVideoPartNodeBvid(row) === bvid)) continue;
        const text = getActiveEpisodeNodeText(el, visible);
        if (text && (row || isCurrentVideoLabel(el, bvid))) return text;
      }
      return "";
    };
    const selectors = [
      ".video-pod__item.active",
      ".video-pod [class*='video-pod__item'][class*='active']",
      ".video-pod [class*='base-item'][class*='active']",
      ".multi-p .page-item.active",
      ".multi-p .page-item.on",
      ".multi-p [class*='page-item'][class*='active']",
      ".multi-p [class*='simple-base-item'][class*='active']",
      ".multi-p [class*='simple-base-item'][class*='on']",
      ".video-episode-card__info-playing",
      ".video-episode-card__info-title--active",
      ".cur-list .on",
      ".episode-list .active",
      ".ep-list .active",
      ".list-box .on",
      "[class*='eplist'][class*='active']",
      "[class*='episode'][class*='active']",
      "[class*='Episode'][class*='active']",
      "[class*='playing']",
    ];
    for (const selector of selectors) {
      const text = readActive(selector);
      if (text) return text;
    }
    const officialProgressNo = !domOnly && getOfficialBangumiProgressEpisodeNo();
    if (officialProgressNo) return `第${officialProgressNo}话`;

    const hiddenPlayerSelectors = [
      ".bpx-player-ctrl-eplist-menu-item.bpx-state-active",
      "[class*='bpx-player-ctrl-eplist-menu-item'][class*='bpx-state-active']",
      "[class*='eplist'][class*='active']",
    ];
    for (const selector of hiddenPlayerSelectors) {
      const text = readActive(selector, false);
      if (text) return text;
    }
    if (domOnly) return "";
    const initial = getPageInitialState();
    const epInfo = initial.epInfo || initial.ep_info || initial.epInfoV2 || {};
    if (episodeId) {
      const rawId = epInfo.id || epInfo.ep_id || epInfo.epId || initial.ep_id || initial.epId;
      const id = /^(?:ep)?0*([1-9]\d*)$/i.exec(String(rawId || ""))?.[1];
      if (id && id !== episodeId) return "";
    }
    return epInfo.long_title || epInfo.title || epInfo.share_copy || "";
  }
