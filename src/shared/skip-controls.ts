import type { AutoWatchObservation, Episode, EpisodeListState, LongVideoGuess } from "../types/episodes";
import type { AutoWatchFailure, AutoWatchSync } from "./auto-watch";

export type {
  applySingleEpisodeProgress,
  skipOpedForActiveVideo,
  getCurrentNormalEpisode,
  handleAutoWatchSeekEnd,
  resetAutoWatchObservationState,
  updateAutoWatchJumpState,
};

type EpisodeInference = { episodeId: number };
type SkipButtonPlacement = { host: HTMLElement; after: Element };

declare const state: EpisodeListState & AutoWatchObservation & AutoWatchSync & {
  autoWatchFailures: Record<string, AutoWatchFailure>;
  collectionMappings: import("../types/mapping").MappingTable;
  aiTitles?: { episodeId(): number | null | undefined; isNonMain?(): boolean };
  routeSelectionKey: string;
  longVideoEpisodeGuess?: LongVideoGuess | null;
  standaloneEpisodeInference: { result: EpisodeInference | null } | null;
};
declare const getActiveVideoElement: typeof import("./auto-watch").getActiveVideoElement;
declare const getCurrentRouteSelectionKey: typeof import("./api").getCurrentRouteSelectionKey;
declare const showError: typeof import("./relay").showError;
declare const isVideoCollectionSelectionAheadOfRoute: typeof import("./episode-recognition").isVideoCollectionSelectionAheadOfRoute;
declare const isCurrentVideoAutoProgressDisabled: typeof import("./long-video").isCurrentVideoAutoProgressDisabled;
declare const refreshLongVideoEpisodeGuess: typeof import("./timeline").refreshLongVideoEpisodeGuess;
declare const getLongVideoEpisodeModeDecision: typeof import("./long-video").getLongVideoEpisodeModeDecision;
declare const getAutoWatchProgressSample: typeof import("./auto-watch").getAutoWatchProgressSample;
declare const getNormalEpisodes: typeof import("./episodes").getNormalEpisodes;
declare const getCurrentCollectionPartContext: typeof import("./collection-layout").getCurrentCollectionPartContext;
declare const getCollectionMappingRule: typeof import("./collection-layout").getCollectionMappingRule;
declare const isPlaylistTargetCurrent: typeof import("./collection-layout").isPlaylistTargetCurrent;
declare const getEpisodeSortValue: typeof import("./episodes").getEpisodeSortValue;
declare const getEpisodeLabelLocalNo: typeof import("./parts").getEpisodeLabelLocalNo;
declare const getStandaloneEpisodeInferenceResult: typeof import("./inference").getStandaloneEpisodeInferenceResult;
declare const isCurrentEpisodeNumber: typeof import("./episodes").isCurrentEpisodeNumber;

  function handleOpedSkipButtonMouseDown(event: MouseEvent): void {
    event.preventDefault();
  }

  function releaseOpedSkipButtonFocus(button: HTMLElement | null): void {
    if (button && document.activeElement === button && typeof button.blur === "function") button.blur();
  }

  function handleOpedSkipButtonKeydown(event: KeyboardEvent): void {
    if (event.key !== "Enter" && event.key !== " ") return;
    handleOpedSkipButtonClick(event);
  }

  // @userscript oped-hotkey.ts

  function skipOpedForActiveVideo(selectedVideo?: HTMLVideoElement): void {
    // The page can update history before the connector observes a DOM change.
    if (state.routeRefreshPending || (state.routeSelectionKey && state.routeSelectionKey !== getCurrentRouteSelectionKey())
      || isVideoCollectionSelectionAheadOfRoute()) return;
    const config = getOpedSkipConfig();
    if (!config.enabled) return;
    const video = selectedVideo || getActiveVideoElement(true);
    if (!video) return;
    const currentTime = Number(video.currentTime) || 0;
    const duration = Number(video.duration);
    const target = Number.isFinite(duration) && duration > 0
      ? Math.min(duration, currentTime + config.seconds)
      : currentTime + config.seconds;
    try {
      video.currentTime = target;
      const actual = Number(video.currentTime);
      const skipped = actual - currentTime;
      // A PiP command may target a different player from the one being
      // tracked. Never use its time as the baseline for that other player.
      if (skipped > 0 && video === getActiveVideoElement()) {
        // A skip can be the first interaction with a replacement player.
        if (state.autoWatchLastVideo && state.autoWatchLastVideo !== video) resetAutoWatchObservationState();
        state.autoWatchLastVideo = video;
        // The browser dispatches seeking after currentTime has changed.
        state.autoWatchLastPlaybackTime = currentTime;
        if (skipped < AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS) state.autoWatchLastVideoTime = actual;
      }
      state.message = skipped > 0 ? `已跳过 ${Number(skipped.toFixed(1))} 秒。` : "当前视频无法继续向前跳过。";
      state.error = "";
      render();
    } catch (error) {
      showError(error);
    }
  }

  function shouldShowOpedSkipButton(): boolean {
    return getOpedSkipConfig().enabled;
  }

  function findOpedSkipButtonPlacement(): SkipButtonPlacement | null {
    // Only anchor to the rendered time label. Falling back to the bare
    // bottom-left container made the button flash at the video corner on
    // page load, before the control bar finished rendering.
    const timeNode = findOpedSkipTimeNode();
    if (timeNode && timeNode.parentElement && isVisible(timeNode.parentElement)) {
      return { host: timeNode.parentElement, after: timeNode };
    }
    return null;
  }

  function findOpedSkipTimeNode(): Element | null {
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

  function findOpedSkipTimeNodeByText(): Element | null {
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

  function isOpedSkipTimeText(value: string | null): boolean {
    return /^\s*\d{1,3}:\d{2}(?::\d{2})?\s*\/\s*\d{1,3}:\d{2}(?::\d{2})?(?:\s*跳OP\/ED)?\s*$/.test(String(value || ""));
  }

  function handleAutoWatchSeekEnd(video: HTMLVideoElement, cancelled = false): void {
    const start = state.autoWatchSeekStartTime;
    state.autoWatchSeekVideo = null;
    state.autoWatchSeekStartTime = null;
    state.autoWatchBoundary = null;
    if (cancelled || state.routeRefreshPending || isVideoCollectionSelectionAheadOfRoute() || isCurrentVideoAutoProgressDisabled()) return;
    const end = Number(video.currentTime);
    if (start == null || !Number.isFinite(start) || !Number.isFinite(end)) return;
    const longVideoGuess = refreshLongVideoEpisodeGuess(video);
    if (getLongVideoEpisodeModeDecision() === true && (!longVideoGuess || !longVideoGuess.active || !longVideoGuess.episode || !longVideoGuess.autoMarkSafe)) return;
    const currentEpisode = getCurrentNormalEpisode();
    if (!currentEpisode) return;
    const syncKey = `${state.subjectId}:${Number(currentEpisode.id)}:${getAutoWatchScopeKey()}`;
    const progress = getAutoWatchProgressSample(video, longVideoGuess);
    if (end - start >= AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS && progress) {
      state.autoWatchBlockedKey = syncKey;
      state.autoWatchInitialBlockThreshold = 0;
    }
  }

  function isNaturalAutoWatchTimeAdvance(lastTime: number, currentTime: number, lastObservedAt: number, now: number): boolean {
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

  function updateAutoWatchJumpState(video: HTMLVideoElement, syncKey: string, watchedPercent: number): boolean {
    const currentTime = Number(video.currentTime);
    if (!Number.isFinite(currentTime)) return true;
    const now = Date.now();
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      state.autoWatchSawHiddenSinceLastObservation = true;
    }
    if (state.autoWatchLastVideoKey && state.autoWatchLastVideoKey !== syncKey) {
      if (state.autoWatchBlockedKey !== syncKey) state.autoWatchBlockedKey = "";
      state.autoWatchInitialBlockThreshold = 0;
      state.autoWatchSeekVideo = null;
      state.autoWatchSeekStartTime = null;
      state.autoWatchLastObservedAt = 0;
      state.autoWatchSawHiddenSinceLastObservation = false;
    }
    const lastTime = state.autoWatchLastVideoKey === syncKey ? Number(state.autoWatchLastVideoTime) : 0;
    const lastObservedAt = state.autoWatchLastVideoKey === syncKey ? Number(state.autoWatchLastObservedAt) : 0;
    const threshold = getAutoWatchThreshold();
    // A lower threshold cannot earn a paused sample. Preserve that sample until
    // playback advances, so resuming works without weakening a seek or undo block.
    const below = state.autoWatchLastVideoKey === syncKey ? state.autoWatchBelowThresholdPercent : undefined;
    const waitForPlayback = below != null && below >= threshold && watchedPercent >= threshold
      && (video.paused || currentTime <= lastTime);
    if (!waitForPlayback) state.autoWatchBelowThresholdPercent = watchedPercent < threshold ? watchedPercent : undefined;
    if (state.autoWatchRecordedFragment && watchedPercent < threshold) state.autoWatchRecordedFragment = "";
    const firstObservationAtOrPastThreshold = !lastTime && watchedPercent >= threshold;
    // Explicit seeks are blocked in handleAutoWatchSeekEnd even below threshold.
    // Here only treat large currentTime gaps as jumps when wall-clock time cannot
    // explain them (background/throttle/tab restore must remain natural).
    const jumpedForward = lastTime > 0
      && currentTime - lastTime >= AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS
      && !isNaturalAutoWatchTimeAdvance(lastTime, currentTime, lastObservedAt, now);
    if (firstObservationAtOrPastThreshold || jumpedForward) {
      // A late increase can put the first observation below the saved
      // threshold. Never relax an explicit seek, jump or cancellation.
      state.autoWatchInitialBlockThreshold = firstObservationAtOrPastThreshold && state.autoWatchBlockedKey !== syncKey
        ? threshold : 0;
      state.autoWatchBlockedKey = syncKey;
    } else if (state.autoWatchBlockedKey === syncKey && lastTime > 0) {
      const raised = state.autoWatchInitialBlockThreshold > 0 && threshold > state.autoWatchInitialBlockThreshold
        && state.autoWatchLastVideoPercent < threshold;
      if (raised || (watchedPercent < threshold && currentTime < lastTime)) {
        state.autoWatchBlockedKey = "";
        state.autoWatchInitialBlockThreshold = 0;
      }
    }
    state.autoWatchLastVideoKey = syncKey;
    state.autoWatchLastVideoTime = currentTime;
    state.autoWatchLastVideoPercent = watchedPercent;
    state.autoWatchLastObservedAt = now;
    state.autoWatchSawHiddenSinceLastObservation = false;
    return waitForPlayback;
  }

  function resetAutoWatchObservationState(options?: { keepBelowThreshold?: boolean; collectionChanged?: boolean }): void {
    if (options?.collectionChanged) {
      // A new collection has no completed mark or retry to inherit. The
      // old episode list may already be empty after a private refresh.
      if (state.autoEpisodeSyncing) state.autoEpisodeSyncing.failureCancelled = true;
      state.autoEpisodeSyncLastKey = "";
      // Authentication failures and rate limits still apply account-wide.
      for (const key of Object.keys(state.autoWatchFailures || {})) {
        if (key.startsWith(`${state.subjectId}:`)) delete state.autoWatchFailures[key];
      }
    }
    delete state.autoWatchPendingSection;
    // A pause and immediate resume must still invalidate an older pending mark.
    state.autoWatchGeneration = (state.autoWatchGeneration || 0) + 1;
    // A delayed event can arrive after playback resumed. Keep a safe
    // baseline only when both the last sample and the live player are
    // below the threshold. A confirmed pause always performs a full reset.
    if (options?.keepBelowThreshold && !state.autoWatchBoundary && state.autoWatchLastVideo) {
      const live = getAutoWatchProgressSample(state.autoWatchLastVideo, null);
      if (live && Math.max(live.watchedPercent, state.autoWatchLastVideoPercent) < getAutoWatchThreshold()) return;
    }
    state.autoWatchBoundary = null;
    delete state.autoWatchBelowThresholdPercent;
    state.autoWatchLastVideo = null;
    state.autoWatchLastPlaybackTime = 0;
    state.autoWatchLastVideoKey = "";
    state.autoWatchLastVideoTime = 0;
    state.autoWatchLastVideoPercent = 0;
    state.autoWatchLastObservedAt = 0;
    state.autoWatchSawHiddenSinceLastObservation = false;
    state.autoWatchSeekVideo = null;
    state.autoWatchSeekStartTime = null;
    state.autoWatchBlockedKey = "";
    state.autoWatchInitialBlockThreshold = 0;
    state.autoWatchRecordedFragment = "";
  }

  function getCurrentNormalEpisode(episodes = getNormalEpisodes(), forDisplay = false): Episode | null {
    if (state.collectionMappings?.[getBvIdFromUrl().toUpperCase()]?.some(rule => rule.seasonKey === "playlist")) {
      const context = getCurrentCollectionPartContext();
      if (context?.seasonKey === "playlist") {
        const rule = getCollectionMappingRule(context);
        if (!rule || !isPlaylistTargetCurrent(rule, episodes)) return null;
      }
    }
    // Explicit collection mappings, official list positions and timelines
    // already identify an episode independently of title cleaning.
    let matchedId: number | undefined;
    if (state.currentEpisodeNumberSource !== "ordinal" || state.currentEpisodeNo == null) {
      const id = state.aiTitles?.episodeId();
      if (id !== undefined) {
        if (id == null || isCurrentVideoAutoProgressDisabled()) return null;
        if (forDisplay) return episodes.find(ep => ep.id === id) || null;
        matchedId = id;
      }
    }
    // A suggestion can highlight a chapter, but progress still requires
    // independent playback evidence for the same ID, even across seasons.
    const verified = (episode?: Episode) => matchedId == null || episode?.id === matchedId ? episode || null : null;
    if (state.currentEpisodeNo == null) return null;
    const currentNo = Number(state.currentEpisodeNo);
    if (!Number.isFinite(currentNo)) return null;
    // Official lists, collection mappings and timelines supply positions.
    // An out-of-bounds position must not fall back to a global episode label.
    if (state.currentEpisodeNumberSource === "ordinal") {
      if (state.aiTitles?.isNonMain?.()) return null;
      if (!Number.isInteger(currentNo) || currentNo < 1 || currentNo > episodes.length) return null;
      // A real EP0 establishes the first position. A blank sort tied with
      // it cannot establish where later chapters go, so do not guess them.
      const guess = state.longVideoEpisodeGuess;
      const verifiedRange = guess?.segment?.rangeApplied && guess.episode === episodes[currentNo - 1];
      if (!verifiedRange && currentNo > 1 && getEpisodeSortValue(episodes[0]) === 0) {
        for (let index = 1; index < currentNo; index++) {
          if (!Number.isFinite(getEpisodeSortValue(episodes[index]))) return null;
        }
      }
      return episodes[currentNo - 1];
    }
    if (state.currentEpisodeNumberSource === "label") {
      const directNo = getEpisodeLabelLocalNo(currentNo, episodes);
      if (directNo != null) return verified(episodes[directNo - 1]);
      const inferred = state.standaloneEpisodeInference?.result && getStandaloneEpisodeInferenceResult();
      return inferred ? verified(episodes.find((ep) => Number(ep.id) === inferred.episodeId)) : null;
    }
    return verified(episodes.find((ep, index) => isCurrentEpisodeNumber(ep, index + 1, episodes.length)));
  }

  function applySingleEpisodeProgress(episodeId: number, type: number): void {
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
