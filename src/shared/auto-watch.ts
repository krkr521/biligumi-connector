import type { CollectionOperationContext, CollectionState } from "../types/collection";
import type { AutoWatchObservation, AutoWatchSample, Episode, LongVideoGuess } from "../types/episodes";

type AutoWatchFailure = { count: number; retryAt: number; circuitOpen: boolean };

declare const window: Window & { __biligumiAutoWatchEventsBound?: boolean };
declare const state: AutoWatchObservation & Pick<CollectionState, "token" | "busy"> & {
  autoEpisodeSyncing: boolean;
  autoEpisodeSyncLastKey: string;
  autoWatchAuthBlocked: boolean;
  autoWatchRateLimitRetryAt: number;
  autoWatchFailures: Record<string, AutoWatchFailure>;
};
declare const AUTO_WATCH_TIMEUPDATE_MIN_INTERVAL_MS: number;
declare const AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: number;
declare const AUTO_WATCH_FAILURE_RECORD_MAX_KEYS: number;
declare const AUTO_WATCH_RATE_LIMIT_MAX_SECONDS: number;
declare const AUTO_WATCH_RATE_LIMIT_DEFAULT_SECONDS: number;
declare const AUTO_WATCH_MAX_FAILURE_ROUNDS: number;
declare const AUTO_WATCH_FAILURE_COOLDOWN_BASE_MS: number;
declare let autoWatchTimeupdateLastRunAt: number;
declare function showError(error: unknown): void;
declare function handleAutoWatchSeekEnd(video: HTMLVideoElement): void;
declare function isVideoCollectionSelectionAheadOfRoute(): boolean;
declare function isSupportedWatchPage(): boolean;
declare function isCurrentVideoAutoProgressDisabled(): boolean;
declare function maybeOfferLongVideoAutoIdentify(video: HTMLVideoElement | null): boolean;
declare function refreshLongVideoEpisodeGuess(video: HTMLVideoElement): LongVideoGuess | null;
declare function getLongVideoEpisodeModeDecision(): boolean | null;
declare function hasCollection(): boolean;
declare function getAutoWatchThreshold(): number;
declare function isCurrentCollectionPartAutoMarkEligible(guess: LongVideoGuess | null): boolean;
declare function getCurrentNormalEpisode(): Episode | null;
declare function getEpisodeCollectionType(episodeId: number): number;
declare function captureCollectionOperationContext(): CollectionOperationContext;
declare function getAutoWatchScopeKey(): string;
declare function updateAutoWatchJumpState(video: HTMLVideoElement, syncKey: string, watchedPercent: number): void;
declare function recordCurrentCollectionSegmentProgressIfNeeded(): Promise<boolean>;
declare function isCollectionOperationContextCurrent(context: CollectionOperationContext): boolean;
declare function patchEpisodes(ids: number[], type: 0 | 2, message: string, reload: boolean, context: CollectionOperationContext): Promise<boolean>;
declare function applySingleEpisodeProgress(episodeId: number, type: number): void;
declare function clearCurrentCollectionSegmentProgress(): Promise<void>;
declare function getEpisodeDisplayNo(episode: Episode): number;
declare function formatEpisodeSort(sort: number): string;
declare function render(): void;
declare function loadSubjectBundle(): Promise<void>;
declare function isRetryableApiError(error: unknown): boolean;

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
      if (video) {
        // At "seeking", currentTime may already be the destination.
        state.autoWatchSeekStartTime = state.autoWatchBoundary?.guess.currentTime ?? (Number(video.currentTime) || 0);
        state.autoWatchBoundary = null;
      }
    }, true);
    document.addEventListener("seeked", (event) => {
      const video = event.target && (event.target as Element).tagName === "VIDEO" ? event.target as HTMLVideoElement : null;
      if (video) handleAutoWatchSeekEnd(video);
      checkAutoWatchProgress().catch(showError);
    }, true);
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
    const previous = state.autoWatchBoundary;
    state.autoWatchBoundary = null;
    if (state.routeRefreshPending || isVideoCollectionSelectionAheadOfRoute()) return;
    if (!isSupportedWatchPage()) return;
    if (isCurrentVideoAutoProgressDisabled()) return;
    const video = getActiveVideoElement();
    maybeOfferLongVideoAutoIdentify(video);
    let longVideoGuess = video ? refreshLongVideoEpisodeGuess(video) : null;
    const longVideoModeEnabled = getLongVideoEpisodeModeDecision() === true;
    if (!video || !state.token || !state.subjectId || !hasCollection() || state.autoEpisodeSyncing) return;
    const threshold = getAutoWatchThreshold();
    const trackBoundary = longVideoModeEnabled && threshold === 100 && longVideoGuess?.active
      && longVideoGuess.autoMarkSafe && longVideoGuess.timeline && !video.seeking && state.autoWatchSeekStartTime == null;
    // At 100% inference already points at the next episode or the outro. Only
    // complete the previous episode on a continuous advance in the same timeline.
    let finishedEpisode: Episode | null = null;
    if (trackBoundary && longVideoGuess && previous && previous.video === video && previous.guess.timeline === longVideoGuess.timeline
        && previous.guess.episode !== longVideoGuess.episode && previous.syncKey === state.autoWatchLastVideoKey) {
      const advance = longVideoGuess.currentTime - previous.guess.currentTime;
      const elapsed = Math.max(0, (Date.now() - state.autoWatchLastObservedAt) / 1000);
      if (advance > 0 && advance < AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS && advance <= elapsed * 4 + 2) {
        finishedEpisode = previous.guess.episode;
        longVideoGuess = { ...previous.guess, episodeElapsed: previous.guess.episodeDuration };
      }
    }
    if (!isCurrentCollectionPartAutoMarkEligible(longVideoGuess)) return;
    if (longVideoModeEnabled && (!longVideoGuess || !longVideoGuess.active || !longVideoGuess.episode || !longVideoGuess.autoMarkSafe)) return;
    const currentEpisode = finishedEpisode || getCurrentNormalEpisode();
    if (!currentEpisode || getEpisodeCollectionType(currentEpisode.id) === 2) return;
    if (longVideoGuess && longVideoGuess.active && (!longVideoGuess.episode || !longVideoGuess.autoMarkSafe)) return;
    const progress = getAutoWatchProgressSample(video, longVideoGuess);
    if (!progress) return;
    const watchedPercent = progress.watchedPercent;
    const context = captureCollectionOperationContext();
    const syncKey = `${state.subjectId}:${Number(currentEpisode.id)}:${getAutoWatchScopeKey()}`;
    if (finishedEpisode && previous?.syncKey !== syncKey) return;
    updateAutoWatchJumpState(video, syncKey, watchedPercent);
    if (state.autoWatchBlockedKey === syncKey) return;
    if (watchedPercent < threshold) {
      if (trackBoundary && longVideoGuess?.episode) state.autoWatchBoundary = { video, guess: longVideoGuess, syncKey };
      return;
    }
    if (!(await recordCurrentCollectionSegmentProgressIfNeeded())) return;
    if (!isCollectionOperationContextCurrent(context) || state.autoEpisodeSyncing) return;
    if (state.autoEpisodeSyncLastKey === syncKey) return;
    if (state.autoWatchAuthBlocked) return;
    const failure = getAutoWatchFailureRecord(syncKey);
    if (failure && failure.circuitOpen) return;
    const now = Date.now();
    if (state.autoWatchRateLimitRetryAt && now < state.autoWatchRateLimitRetryAt) return;
    if (failure && failure.retryAt && now < failure.retryAt) return;

    state.autoEpisodeSyncing = true;
    state.autoEpisodeSyncLastKey = syncKey;
    try {
      if (!(await patchEpisodes([Number(currentEpisode.id)], 2, "", false, context))) return;
      applySingleEpisodeProgress(Number(currentEpisode.id), 2);
      await clearCurrentCollectionSegmentProgress();
      if (!isCollectionOperationContextCurrent(context)) return;
      clearAutoWatchFailureRecord(syncKey);
      state.busy = false;
      state.message = `已自动标记第 ${formatEpisodeSort(getEpisodeDisplayNo(currentEpisode))} 集看过。`;
      state.error = "";
      render();
      window.setTimeout(() => {
        if (isCollectionOperationContextCurrent(context)) loadSubjectBundle().catch(showError);
      }, 900);
    } catch (error) {
      if (!isCollectionOperationContextCurrent(context)) return;
      state.autoEpisodeSyncLastKey = "";
      handleAutoWatchSyncFailure(error, syncKey);
    } finally {
      if (isCollectionOperationContextCurrent(context)) state.autoEpisodeSyncing = false;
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
      watchedPercent: Math.max(0, Math.min(100, Math.floor((elapsed / duration) * 100))),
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
    state.busy = false;
    state.error = message;
    render();
  }

  function getActiveVideoElement(): HTMLVideoElement | null {
    return Array.from(document.querySelectorAll("video"))
      .filter((video) => {
        const rect = video.getBoundingClientRect();
        return video.readyState > 0 && rect.width > 120 && rect.height > 80;
      })
      .sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight))[0] || null;
  }
