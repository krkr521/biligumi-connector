  function bindAutoWatchProgressEvents() {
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
      const video = event.target && event.target.tagName === "VIDEO" ? event.target : null;
      if (video) {
        // At "seeking", currentTime may already be the destination.
        state.autoWatchSeekStartTime = state.autoWatchBoundary?.guess.currentTime ?? (Number(video.currentTime) || 0);
        state.autoWatchBoundary = null;
      }
    }, true);
    document.addEventListener("seeked", (event) => {
      const video = event.target && event.target.tagName === "VIDEO" ? event.target : null;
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

  async function checkAutoWatchProgress() {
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
    let finishedEpisode = null;
    if (trackBoundary && previous && previous.video === video && previous.guess.timeline === longVideoGuess.timeline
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
    if (finishedEpisode && previous.syncKey !== syncKey) return;
    updateAutoWatchJumpState(video, syncKey, watchedPercent);
    if (state.autoWatchBlockedKey === syncKey) return;
    if (watchedPercent < threshold) {
      if (trackBoundary) state.autoWatchBoundary = { video, guess: longVideoGuess, syncKey };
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

  function getAutoWatchProgressSample(video, longVideoGuess) {
    const usesInferredEpisode = Boolean(longVideoGuess && longVideoGuess.active);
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

  function getAutoWatchFailureRecord(syncKey) {
    const failures = state.autoWatchFailures;
    if (!failures || typeof failures !== "object") return null;
    return failures[syncKey] || null;
  }

  function writeAutoWatchFailureRecord(syncKey, record) {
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

  function clearAutoWatchFailureRecord(syncKey) {
    if (getAutoWatchFailureRecord(syncKey)) writeAutoWatchFailureRecord(syncKey, null);
    state.autoWatchAuthBlocked = false;
  }

  function handleAutoWatchSyncFailure(error, syncKey) {
    const status = Number(error && error.status);
    if (status === 401 || status === 403) {
      state.autoWatchAuthBlocked = true;
      showAutoWatchSyncNotice(`自动标记已暂停：Bangumi 拒绝了访问凭证（${status}）；更新 Access Token 后自动恢复。`);
      return;
    }
    if (status === 429) {
      const retryAfterSeconds = Number(error && error.retryAfterSeconds);
      const cooldownSeconds = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? Math.max(1, Math.min(Math.ceil(retryAfterSeconds), AUTO_WATCH_RATE_LIMIT_MAX_SECONDS))
        : AUTO_WATCH_RATE_LIMIT_DEFAULT_SECONDS;
      state.autoWatchRateLimitRetryAt = Date.now() + cooldownSeconds * 1000;
      showAutoWatchSyncNotice(`自动标记已暂停：Bangumi 请求过于频繁（429），约 ${cooldownSeconds} 秒后自动恢复。`);
      return;
    }
    const previous = getAutoWatchFailureRecord(syncKey) || {};
    const count = (Number(previous.count) || 0) + 1;
    if (!isRetryableApiError(error)) {
      writeAutoWatchFailureRecord(syncKey, { count, retryAt: 0, circuitOpen: true });
      showAutoWatchSyncNotice(`自动标记失败：${error && error.message ? error.message : error}。已暂停当前集数的自动标记，切换视频或刷新页面后重试。`);
      return;
    }
    if (count >= AUTO_WATCH_MAX_FAILURE_ROUNDS) {
      writeAutoWatchFailureRecord(syncKey, { count, retryAt: 0, circuitOpen: true });
      showAutoWatchSyncNotice(`自动标记连续 ${count} 轮失败，已熔断当前集数的自动标记；切换集数、视频或页面后可恢复。`);
      return;
    }
    const cooldownMs = AUTO_WATCH_FAILURE_COOLDOWN_BASE_MS * Math.pow(2, count - 1);
    writeAutoWatchFailureRecord(syncKey, { count, retryAt: Date.now() + cooldownMs, circuitOpen: false });
    showAutoWatchSyncNotice(`自动标记失败：${error && error.message ? error.message : error}；约 ${Math.round(cooldownMs / 1000)} 秒后自动重试。`);
  }

  function showAutoWatchSyncNotice(message) {
    if (state.error === message) return;
    state.busy = false;
    state.error = message;
    render();
  }

  function getActiveVideoElement() {
    return Array.from(document.querySelectorAll("video"))
      .filter((video) => {
        const rect = video.getBoundingClientRect();
        return video.readyState > 0 && rect.width > 120 && rect.height > 80;
      })
      .sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight))[0] || null;
  }
