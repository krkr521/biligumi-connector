import type { Platform } from "../types/platform";
import type { CollectionOperationContext, CollectionState } from "../types/collection";
import type { AutoWatchObservation, AutoWatchSample, Episode, LongVideoGuess } from "../types/episodes";

export type {
  AutoWatchFailure,
  checkAutoWatchProgress,
  getActiveVideoElement,
  getAutoWatchProgressSample,
};

type AutoWatchFailure = { count: number; retryAt: number; circuitOpen: boolean };
type AutoEpisodeOperation = CollectionOperationContext & { writing?: boolean; applied?: Promise<void>; segmentProgressKey?: string };

export type AutoWatchSync = {
  autoEpisodeSyncing: false | AutoEpisodeOperation;
  autoEpisodeSyncLastKey: string;
};

declare const window: Window & { __biligumiAutoWatchEventsBound?: boolean };
declare const state: AutoWatchObservation & AutoWatchSync & Pick<CollectionState,
  "token" | "busy" | "collectionRefreshContext" | "collectionEditContext" | "accountVersion" | "manualProgressWrites"> & {
  routeSelectionKey: string;
  rawTitle: string;
  currentEpisodePartKey?: string;
  autoWatchAuthBlocked: boolean;
  autoWatchRateLimitRetryAt: number;
  autoWatchFailures: Record<string, AutoWatchFailure>;
};
declare const showError: typeof import("./relay").showError;
declare const handleAutoWatchSeekEnd: typeof import("./skip-controls").handleAutoWatchSeekEnd;
declare const isVideoCollectionSelectionAheadOfRoute: typeof import("./episode-recognition").isVideoCollectionSelectionAheadOfRoute;
declare const refreshEpisodeContextIfChanged: typeof import("./episode-recognition").refreshEpisodeContextIfChanged;
declare const isSupportedWatchPage: typeof import("./api").isSupportedWatchPage;
declare const isNonMainEpisodeTitle: typeof import("./titles").isNonMainEpisodeTitle;
declare const resetAutoWatchObservationState: typeof import("./skip-controls").resetAutoWatchObservationState;
declare const isCurrentVideoAutoProgressDisabled: typeof import("./long-video").isCurrentVideoAutoProgressDisabled;
declare const refreshLongVideoEpisodeGuess: typeof import("./timeline").refreshLongVideoEpisodeGuess;
declare const getLongVideoEpisodeModeDecision: typeof import("./long-video").getLongVideoEpisodeModeDecision;
declare const getLongVideoPartCacheKey: typeof import("./parts").getLongVideoPartCacheKey;
declare const hasCollection: typeof import("./episodes").hasCollection;
declare const isCurrentCollectionPartAutoMarkEligible: typeof import("./mapping").isCurrentCollectionPartAutoMarkEligible;
declare const getCurrentNormalEpisode: typeof import("./skip-controls").getCurrentNormalEpisode;
declare const getEpisodeCollectionType: typeof import("./episodes").getEpisodeCollectionType;
declare const captureCollectionOperationContext: Platform["captureCollectionOperationContext"];
declare const updateAutoWatchJumpState: typeof import("./skip-controls").updateAutoWatchJumpState;
declare const recordCurrentCollectionSegmentProgressIfNeeded: typeof import("./mapping").recordCurrentCollectionSegmentProgressIfNeeded;
declare const isCollectionOperationContextCurrent: Platform["isCollectionOperationContextCurrent"];
declare const patchEpisodes: typeof import("./deletion").patchEpisodes;
declare const applySingleEpisodeProgress: typeof import("./skip-controls").applySingleEpisodeProgress;
declare const clearCurrentCollectionSegmentProgress: typeof import("./mapping").clearCurrentCollectionSegmentProgress;
declare const getEpisodeDisplayNo: typeof import("./episodes").getEpisodeDisplayNo;
declare const formatEpisodeSort: typeof import("./episodes").formatEpisodeSort;
declare const loadSubjectBundle: Platform["loadSubjectBundle"];
declare const isRetryableApiError: typeof import("./api").isRetryableApiError;

  function bindAutoWatchProgressEvents(): void {
    if (window.__biligumiAutoWatchEventsBound) return;
    window.__biligumiAutoWatchEventsBound = true;
    document.addEventListener("timeupdate", () => {
      const now = Date.now();
      if (now - autoWatchTimeupdateLastRunAt < AUTO_WATCH_TIMEUPDATE_MIN_INTERVAL_MS) return;
      autoWatchTimeupdateLastRunAt = now;
      checkAutoWatchProgress().catch(showError);
    }, true);
    ["playing", "loadedmetadata", "durationchange", "ended"].forEach((eventName) => {
      document.addEventListener(eventName, () => {
        checkAutoWatchProgress().catch(showError);
      }, true);
    });
    document.addEventListener("seeking", (event) => {
      const video = event.target && (event.target as Element).tagName === "VIDEO" ? event.target as HTMLVideoElement : null;
      const active = getActiveVideoElement();
      if (!video || video.isConnected === false || video !== (active || state.autoWatchLastVideo)) return;
      // currentTime may already be the destination. Keep the first observed
      // position over a burst of seeking events from the same scrub gesture.
      if (state.autoWatchSeekVideo !== video || state.autoWatchSeekStartTime == null) {
        state.autoWatchSeekVideo = video;
        state.autoWatchSeekStartTime = state.autoWatchLastVideo === video ? state.autoWatchLastPlaybackTime : null;
      }
      state.autoWatchBoundary = null;
    }, true);
    document.addEventListener("seeked", (event) => {
      const video = state.autoWatchSeekVideo;
      if (!video || event.target !== video) return;
      const active = getActiveVideoElement();
      handleAutoWatchSeekEnd(video, video.isConnected === false || !!active && video !== active);
      checkAutoWatchProgress().catch(showError);
    }, true);
    for (const eventName of ["emptied", "abort"]) {
      document.addEventListener(eventName, (event) => {
        const video = state.autoWatchSeekVideo;
        if (video && event.target === video) handleAutoWatchSeekEnd(video, true);
      }, true);
    }
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        state.autoWatchSawHiddenSinceLastObservation = true;
      }
    });
    window.setInterval(() => {
      checkAutoWatchProgress().catch(showError);
    }, 5000);
  }

  async function checkAutoWatchProgress(): Promise<void> {
    if (state.routeRefreshPending || isVideoCollectionSelectionAheadOfRoute() || !isSupportedWatchPage() || isCurrentVideoAutoProgressDisabled()) {
      state.autoWatchBoundary = null;
      return;
    }
    // The official sidebar can keep the main series' ordinal visible on a
    // trailer or opening. Keep the display stable but never track the extra.
    const isOfficialExtra = () => /^\/bangumi\/play\//i.test(state.routeSelectionKey)
      && isNonMainEpisodeTitle(getPageTitle() || state.rawTitle);
    if (isOfficialExtra()) {
      resetAutoWatchObservationState();
      return;
    }
    const video = getActiveVideoElement();
    // A connected player can temporarily lose its layout in a hidden tab.
    // Only replacement or detachment invalidates the original seek position.
    const seekingVideo = state.autoWatchSeekVideo;
    if (seekingVideo) {
      const replaced = seekingVideo.isConnected === false || !!video && video !== seekingVideo;
      if (replaced || !seekingVideo.seeking) handleAutoWatchSeekEnd(seekingVideo, replaced);
    }
    // Seek detection follows the player even while a watched episode or an
    // outstanding write suppresses per-episode threshold observations.
    if (video && !video.seeking && Number.isFinite(video.currentTime)) {
      state.autoWatchLastVideo = video;
      state.autoWatchLastPlaybackTime = video.currentTime;
    }
    // A pending decision must not let a whole-video percentage mark the
    // episode named in the title. Confirmation samples the current player again.
    if (maybeOfferLongVideoAutoIdentify(video)) {
      state.autoWatchBoundary = null;
      return;
    }
    let longVideoGuess = video ? refreshLongVideoEpisodeGuess(video) : null;
    const longVideoModeEnabled = getLongVideoEpisodeModeDecision() === true;
    if (!video) return;
    if (!state.token || !state.subjectId || !hasCollection() || state.collectionEditContext?.deleting
      || video.seeking || state.autoWatchSeekStartTime != null) {
      state.autoWatchBoundary = null;
      return;
    }
    const previous = state.autoWatchBoundary;
    const threshold = getAutoWatchThreshold();
    const trackBoundary = longVideoModeEnabled && threshold === 100 && longVideoGuess?.active
      && longVideoGuess.autoMarkSafe && longVideoGuess.timeline && !video.seeking && state.autoWatchSeekStartTime == null;
    // At 100% inference already points at the next episode or the outro. Only
    // complete the previous episode on a continuous advance in the same timeline.
    let finishedEpisode: Episode | null = null;
    if (trackBoundary && longVideoGuess && previous && previous.video === video && previous.guess.timeline === longVideoGuess.timeline
        && previous.guess.episode !== longVideoGuess.episode && previous.syncKey === state.autoWatchLastVideoKey
        && isCollectionOperationContextCurrent(previous.context)) {
      // After a proven crossing the player can be stationary (including at
      // the outro) for the entire retry delay. Compare to the latest sample.
      const advance = longVideoGuess.currentTime - state.autoWatchLastVideoTime;
      const elapsed = Math.max(0, (Date.now() - state.autoWatchLastObservedAt) / 1000);
      if ((advance > 0 || (previous.completed && advance === 0))
        && advance < AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS && advance <= elapsed * 4 + 2
        && getEpisodeCollectionType(previous.guess.episode.id) !== 2) {
        previous.completed = true;
        finishedEpisode = previous.guess.episode;
        longVideoGuess = { ...previous.guess, episodeElapsed: previous.guess.episodeDuration };
      }
    }
    if (!finishedEpisode) state.autoWatchBoundary = null;
    if (!isCurrentCollectionPartAutoMarkEligible(longVideoGuess)) return;
    if (longVideoModeEnabled && (!longVideoGuess || !longVideoGuess.active || !longVideoGuess.episode || !longVideoGuess.autoMarkSafe)) return;
    const currentEpisode = finishedEpisode || getCurrentNormalEpisode();
    if (!currentEpisode || getEpisodeCollectionType(currentEpisode.id) === 2) return;
    if (longVideoGuess && longVideoGuess.active && (!longVideoGuess.episode || !longVideoGuess.autoMarkSafe)) return;
    const progress = getAutoWatchProgressSample(video, longVideoGuess);
    if (!progress) return;
    const watchedPercent = progress.watchedPercent;
    const context: AutoEpisodeOperation = captureCollectionOperationContext();
    const syncKey = `${state.subjectId}:${Number(currentEpisode.id)}:${getAutoWatchScopeKey()}`;
    if (finishedEpisode && previous?.syncKey !== syncKey) {
      state.autoWatchBoundary = null;
      return;
    }
    updateAutoWatchJumpState(video, syncKey, watchedPercent);
    if (state.autoWatchBlockedKey === syncKey) {
      state.autoWatchBoundary = null;
      return;
    }
    if (watchedPercent < threshold) {
      if (trackBoundary && longVideoGuess?.episode) state.autoWatchBoundary = { video, guess: longVideoGuess, syncKey, context, completed: false };
      return;
    }
    const verifyingProgress = () => state.manualProgressWrites?.get(`${state.accountVersion}:${state.subjectId}`)?.verifying;
    if (state.autoEpisodeSyncing || verifyingProgress()) return;
    const generation = state.autoWatchGeneration;
    // A reused player can change its selected P or title before the URL
    // changes, including while a fragment write or network retry is waiting.
    const partKey = getLongVideoPartCacheKey(longVideoGuess?.segment?.part ?? undefined);
    if (!longVideoGuess?.active && state.currentEpisodePartKey && state.currentEpisodePartKey !== partKey) {
      // A late title correction can precede the threshold sample itself.
      // Re-recognize the new P without transferring the old watch interval.
      resetAutoWatchObservationState();
      refreshEpisodeContextIfChanged(episodeContextRefreshSeq);
      return;
    }
    const canAutoMark = () => generation === state.autoWatchGeneration && !isCurrentVideoAutoProgressDisabled()
      && !state.routeRefreshPending && !isVideoCollectionSelectionAheadOfRoute() && !isOfficialExtra()
      && isCollectionOperationContextCurrent(context) && hasCollection() && !state.collectionEditContext?.deleting
      && partKey === getLongVideoPartCacheKey()
      && (longVideoGuess?.active || getCurrentNormalEpisode()?.id === currentEpisode.id)
      && isCurrentCollectionPartAutoMarkEligible(longVideoGuess);
    if (!(await recordCurrentCollectionSegmentProgressIfNeeded(canAutoMark, context))) return;
    if (!canAutoMark()
      || state.autoEpisodeSyncing || verifyingProgress() || getEpisodeCollectionType(currentEpisode.id) === 2) return;
    if (finishedEpisode && (state.autoWatchBoundary !== previous || video.seeking || getActiveVideoElement() !== video)) return;
    const clearCompletedBoundary = () => {
      if (finishedEpisode && state.autoWatchBoundary === previous) state.autoWatchBoundary = null;
    };
    const failure = getAutoWatchFailureRecord(syncKey);
    if (state.autoEpisodeSyncLastKey === syncKey || failure?.circuitOpen) {
      clearCompletedBoundary();
      return;
    }
    if (state.autoWatchAuthBlocked) return;
    const now = Date.now();
    if (state.autoWatchRateLimitRetryAt && now < state.autoWatchRateLimitRetryAt) return;
    if (failure && failure.retryAt && now < failure.retryAt) return;

    // Rebinding can start a new PATCH before the previous request settles.
    // Only the request that owns the slot may update the panel or release it.
    // A manual target can depend on this change as soon as the PATCH is
    // sent. It need not wait for local segment cleanup, or for a retry probe.
    let releaseProgress = () => {};
    context.applied = new Promise<void>(resolve => { releaseProgress = resolve; });
    state.autoEpisodeSyncing = context;
    state.autoEpisodeSyncLastKey = syncKey;
    const ownsSync = () => state.autoEpisodeSyncing === context && isCollectionOperationContextCurrent(context);
    try {
      try {
        if (!(await patchEpisodes([Number(currentEpisode.id)], 2, "", false, context, canAutoMark))) {
          if (ownsSync()) state.autoEpisodeSyncLastKey = "";
          return;
        }
      } catch (error) {
        if (!ownsSync()) return;
        state.autoEpisodeSyncLastKey = "";
        if (!canAutoMark()) return;
        handleAutoWatchSyncFailure(error, syncKey);
        return;
      }
      if (!ownsSync()) return;
      clearCompletedBoundary();
      if (!hasCollection() || state.collectionEditContext?.deleting) {
        state.autoEpisodeSyncLastKey = "";
        return;
      }
      applySingleEpisodeProgress(Number(currentEpisode.id), 2);
      releaseProgress();
      delete context.applied;
      clearAutoWatchFailureRecord(syncKey);
      let cleanupFailed = false;
      try {
        await clearCurrentCollectionSegmentProgress(context.segmentProgressKey);
      } catch (_) {
        // The episode has already been committed. A local cleanup error must
        // never schedule a second PATCH or trip the network circuit breaker.
        cleanupFailed = true;
      }
      if (!ownsSync()) return;
      if (state.collectionRefreshContext !== context || state.busy) {
        render();
        return;
      }
      state.message = `已自动标记第 ${formatEpisodeSort(getEpisodeDisplayNo(currentEpisode))} 集看过。`;
      state.error = cleanupFailed ? "章节已标记，但未能清除本地分段记录。" : "";
      render();
      window.setTimeout(() => {
        if (isCollectionOperationContextCurrent(context) && state.collectionRefreshContext === context && !state.busy) {
          loadSubjectBundle().catch(showError);
        }
      }, 900);
    } finally {
      releaseProgress();
      delete context.applied;
      if (state.autoEpisodeSyncing === context) state.autoEpisodeSyncing = false;
    }
  }

  function getAutoWatchProgressSample(video: HTMLVideoElement, longVideoGuess: LongVideoGuess | null): AutoWatchSample | null {
    const usesInferredEpisode = longVideoGuess?.active === true;
    const duration = usesInferredEpisode ? Number(longVideoGuess.episodeDuration) : Number(video && video.duration);
    const elapsed = usesInferredEpisode ? Number(longVideoGuess.episodeElapsed) : Number(video && video.currentTime);
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(elapsed) || elapsed <= 0) return null;
    return {
      duration,
      elapsed,
      watchedPercent: !usesInferredEpisode && video.ended ? 100 : Math.max(0, Math.min(100, Math.floor((elapsed / duration) * 100))),
      usesInferredEpisode,
    };
  }

  function getAutoWatchFailureRecord(syncKey: string): AutoWatchFailure | null {
    const failures = state.autoWatchFailures;
    if (!failures || typeof failures !== "object") return null;
    return failures[syncKey] || null;
  }

  function writeAutoWatchFailureRecord(syncKey: string, record: AutoWatchFailure | null): void {
    if (!state.autoWatchFailures || typeof state.autoWatchFailures !== "object") state.autoWatchFailures = {};
    if (record) state.autoWatchFailures[syncKey] = record;
    else delete state.autoWatchFailures[syncKey];
    const keys = Object.keys(state.autoWatchFailures);
    if (keys.length > AUTO_WATCH_FAILURE_RECORD_MAX_KEYS) {
      keys.slice(0, keys.length - AUTO_WATCH_FAILURE_RECORD_MAX_KEYS).forEach((key) => {
        delete state.autoWatchFailures[key];
      });
    }
  }

  function clearAutoWatchFailureRecord(syncKey: string): void {
    if (getAutoWatchFailureRecord(syncKey)) writeAutoWatchFailureRecord(syncKey, null);
    state.autoWatchAuthBlocked = false;
  }

  function handleAutoWatchSyncFailure(error: unknown, syncKey: string): void {
    const status = Number(error && typeof error === "object" && "status" in error ? error.status : undefined);
    if (status === 401 || status === 403) {
      state.autoWatchAuthBlocked = true;
      showAutoWatchSyncNotice(`自动标记已暂停：Bangumi 拒绝了访问凭证（${status}）；更新 Access Token 后自动恢复。`);
      return;
    }
    if (status === 429) {
      const retryAfterSeconds = Number(error && typeof error === "object" && "retryAfterSeconds" in error ? error.retryAfterSeconds : undefined);
      const cooldownSeconds = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? Math.max(1, Math.min(Math.ceil(retryAfterSeconds), AUTO_WATCH_RATE_LIMIT_MAX_SECONDS))
        : AUTO_WATCH_RATE_LIMIT_DEFAULT_SECONDS;
      state.autoWatchRateLimitRetryAt = Date.now() + cooldownSeconds * 1000;
      showAutoWatchSyncNotice(`自动标记已暂停：Bangumi 请求过于频繁（429），约 ${cooldownSeconds} 秒后自动恢复。`);
      return;
    }
    const message = error && typeof error === "object" && "message" in error && error.message || error;
    const previous: Partial<AutoWatchFailure> = getAutoWatchFailureRecord(syncKey) || {};
    const count = (Number(previous.count) || 0) + 1;
    if (!isRetryableApiError(error)) {
      writeAutoWatchFailureRecord(syncKey, { count, retryAt: 0, circuitOpen: true });
      showAutoWatchSyncNotice(`自动标记失败：${message}。已暂停当前集数的自动标记，切换视频或刷新页面后重试。`);
      return;
    }
    if (count >= AUTO_WATCH_MAX_FAILURE_ROUNDS) {
      writeAutoWatchFailureRecord(syncKey, { count, retryAt: 0, circuitOpen: true });
      showAutoWatchSyncNotice(`自动标记连续 ${count} 轮失败，已熔断当前集数的自动标记；切换集数、视频或页面后可恢复。`);
      return;
    }
    const cooldownMs = AUTO_WATCH_FAILURE_COOLDOWN_BASE_MS * Math.pow(2, count - 1);
    writeAutoWatchFailureRecord(syncKey, { count, retryAt: Date.now() + cooldownMs, circuitOpen: false });
    showAutoWatchSyncNotice(`自动标记失败：${message}；约 ${Math.round(cooldownMs / 1000)} 秒后自动重试。`);
  }

  function showAutoWatchSyncNotice(message: string): void {
    if (state.error === message) return;
    state.error = message;
    render();
  }

  function getActiveVideoElement(preferPictureInPicture = false): HTMLVideoElement | null {
    if (preferPictureInPicture) {
      const pip = document.pictureInPictureElement;
      if (pip?.tagName === "VIDEO" && pip.isConnected && (pip as HTMLVideoElement).readyState > 0) return pip as HTMLVideoElement;
    }
    return Array.from(document.querySelectorAll("video"))
      .filter((video) => {
        const rect = video.getBoundingClientRect();
        return video.readyState > 0 && rect.width > 120 && rect.height > 80;
      })
      .sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight))[0] || null;
  }
