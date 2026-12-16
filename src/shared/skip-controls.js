  function handleOpedSkipButtonMouseDown(event) {
    event.preventDefault();
  }

  function releaseOpedSkipButtonFocus(button) {
    if (button && document.activeElement === button && typeof button.blur === "function") button.blur();
  }

  function handleOpedSkipButtonKeydown(event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    handleOpedSkipButtonClick(event);
  }

  function handleOpedSkipHotkey(event) {
    if (event.repeat) return;
    if (isCapturingOpedSkipHotkey(event.target) || isEditableTarget(event.target)) return;
    const hotkey = getKeyboardEventHotkey(event);
    if (!hotkey || hotkey !== state.opedSkipHotkey || !shouldShowOpedSkipButton()) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    skipOpedForActiveVideo();
  }

  function skipOpedForActiveVideo() {
    const config = getOpedSkipConfig();
    if (!config.enabled) return;
    const video = getActiveVideoElement();
    if (!video) return;
    const currentTime = Number(video.currentTime) || 0;
    const duration = Number(video.duration);
    const target = Number.isFinite(duration) && duration > 0
      ? Math.min(duration, currentTime + config.seconds)
      : currentTime + config.seconds;
    try {
      video.currentTime = target;
      state.autoWatchLastVideoTime = target;
      state.message = `已跳过 ${config.seconds} 秒。`;
      state.error = "";
      render();
    } catch (error) {
      showError(error);
    }
  }

  function shouldShowOpedSkipButton() {
    return getOpedSkipConfig().enabled;
  }

  function findOpedSkipButtonPlacement() {
    // Only anchor to the rendered time label. Falling back to the bare
    // bottom-left container made the button flash at the video corner on
    // page load, before the control bar finished rendering.
    const timeNode = findOpedSkipTimeNode();
    if (timeNode && timeNode.parentElement && isVisible(timeNode.parentElement)) {
      return { host: timeNode.parentElement, after: timeNode };
    }
    return null;
  }

  function findOpedSkipTimeNode() {
    const selectors = [
      ".bpx-player-control-wrap .bpx-player-ctrl-time",
      ".bpx-player-control-wrap [class*='ctrl-time']",
      ".bpx-player-control-wrap [class*='control-time']",
      ".bpx-player-control-wrap [class*='ControlTime']",
      ".bpx-player-control-wrap [class*='time']",
    ];
    const nodes = selectors
      .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
      .filter((node, index, list) => list.indexOf(node) === index)
      .filter((node) => isVisible(node) && isOpedSkipTimeText(node.textContent));
    return nodes[0] || findOpedSkipTimeNodeByText();
  }

  function findOpedSkipTimeNodeByText() {
    const controlWrap = document.querySelector(".bpx-player-control-wrap");
    if (!controlWrap) return null;
    const nodes = Array.from(controlWrap.querySelectorAll("*"))
      .filter((node) => isVisible(node) && isOpedSkipTimeText(node.textContent));
    return nodes.sort((a, b) => {
      const aArea = a.clientWidth * a.clientHeight;
      const bArea = b.clientWidth * b.clientHeight;
      return aArea - bArea;
    })[0] || null;
  }

  function isOpedSkipTimeText(value) {
    return /^\s*\d{1,2}:\d{2}(?::\d{2})?\s*\/\s*\d{1,2}:\d{2}(?::\d{2})?(?:\s*跳OP\/ED)?\s*$/.test(String(value || ""));
  }

  function handleAutoWatchSeekEnd(video) {
    state.autoWatchBoundary = null;
    if (state.routeRefreshPending || isVideoCollectionSelectionAheadOfRoute()) return;
    if (isCurrentVideoAutoProgressDisabled()) {
      state.autoWatchSeekStartTime = null;
      return;
    }
    const start = Number(state.autoWatchSeekStartTime);
    const end = Number(video.currentTime);
    state.autoWatchSeekStartTime = null;
    if (!Number.isFinite(start) || !Number.isFinite(end)) return;
    const longVideoGuess = refreshLongVideoEpisodeGuess(video);
    if (getLongVideoEpisodeModeDecision() === true && (!longVideoGuess || !longVideoGuess.active || !longVideoGuess.episode || !longVideoGuess.autoMarkSafe)) return;
    const currentEpisode = getCurrentNormalEpisode();
    if (!currentEpisode) return;
    const syncKey = `${state.subjectId}:${Number(currentEpisode.id)}:${getAutoWatchScopeKey()}`;
    const progress = getAutoWatchProgressSample(video, longVideoGuess);
    if (end - start >= AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS && progress) {
      state.autoWatchBlockedKey = syncKey;
    }
  }

  function isNaturalAutoWatchTimeAdvance(lastTime, currentTime, lastObservedAt, now) {
    const videoDelta = currentTime - lastTime;
    if (!(videoDelta >= AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS)) return true;
    if (state.autoWatchSawHiddenSinceLastObservation) return true;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return true;
    const observedAt = Number(lastObservedAt);
    if (!Number.isFinite(observedAt) || observedAt <= 0) return true;
    const wallDeltaSec = Math.max(0, (Number(now) - observedAt) / 1000);
    // Allow up to 4x playback plus a small slack so background timer coalescing
    // and modest speed-ups stay natural; silent seeks have tiny wall deltas.
    return videoDelta <= wallDeltaSec * 4 + 30;
  }

  function updateAutoWatchJumpState(video, syncKey, watchedPercent) {
    const currentTime = Number(video.currentTime);
    if (!Number.isFinite(currentTime)) return;
    const now = Date.now();
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      state.autoWatchSawHiddenSinceLastObservation = true;
    }
    if (state.autoWatchLastVideoKey && state.autoWatchLastVideoKey !== syncKey) {
      if (state.autoWatchBlockedKey !== syncKey) state.autoWatchBlockedKey = "";
      state.autoWatchSeekStartTime = null;
      state.autoWatchLastObservedAt = 0;
      state.autoWatchSawHiddenSinceLastObservation = false;
    }
    const lastTime = state.autoWatchLastVideoKey === syncKey ? Number(state.autoWatchLastVideoTime) : 0;
    const lastObservedAt = state.autoWatchLastVideoKey === syncKey ? Number(state.autoWatchLastObservedAt) : 0;
    const firstObservationAtOrPastThreshold = !lastTime && watchedPercent >= getAutoWatchThreshold();
    // Explicit seeks are blocked in handleAutoWatchSeekEnd even below threshold.
    // Here only treat large currentTime gaps as jumps when wall-clock time cannot
    // explain them (background/throttle/tab restore must remain natural).
    const jumpedForward = lastTime > 0
      && currentTime - lastTime >= AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS
      && !isNaturalAutoWatchTimeAdvance(lastTime, currentTime, lastObservedAt, now);
    if (firstObservationAtOrPastThreshold || jumpedForward) {
      state.autoWatchBlockedKey = syncKey;
    } else if (
      state.autoWatchBlockedKey === syncKey
      && watchedPercent < getAutoWatchThreshold()
      && lastTime > 0
      && currentTime < lastTime
    ) {
      state.autoWatchBlockedKey = "";
    }
    state.autoWatchLastVideoKey = syncKey;
    state.autoWatchLastVideoTime = currentTime;
    state.autoWatchLastObservedAt = now;
    state.autoWatchSawHiddenSinceLastObservation = false;
  }

  function resetAutoWatchObservationState() {
    state.autoWatchBoundary = null;
    state.autoWatchLastVideoKey = "";
    state.autoWatchLastVideoTime = 0;
    state.autoWatchLastObservedAt = 0;
    state.autoWatchSawHiddenSinceLastObservation = false;
    state.autoWatchSeekStartTime = null;
    state.autoWatchBlockedKey = "";
  }

  function getCurrentNormalEpisode(episodes = getNormalEpisodes()) {
    const currentNo = Number(state.currentEpisodeNo);
    if (!Number.isFinite(currentNo)) return null;
    if (state.currentEpisodeNo != null && state.currentEpisodeNumberSource === "label") {
      const directNo = getEpisodeLabelLocalNo(currentNo, episodes);
      if (directNo != null) return episodes[directNo - 1];
      const inferred = state.standaloneEpisodeInference?.result && getStandaloneEpisodeInferenceResult();
      return inferred ? episodes.find((ep) => Number(ep.id) === inferred.episodeId) || null : null;
    }
    return episodes.find((ep, index) => isCurrentEpisodeNumber(ep, index + 1, episodes.length)) || null;
  }

  function applySingleEpisodeProgress(episodeId, type) {
    const byId = new Map(getNormalEpisodes().map((ep) => [Number(ep.id), ep]));
    const episode = byId.get(Number(episodeId));
    if (!episode) return;
    const existing = state.episodeCollections.find((entry) => entry.episode && Number(entry.episode.id) === Number(episodeId));
    if (existing) {
      existing.type = type;
    } else {
      state.episodeCollections.push({ episode, type, updated_at: 0 });
    }
  }
