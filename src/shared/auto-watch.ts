import type { Platform } from "../types/platform";
import type { CollectionOperationContext, CollectionState, ManualProgressQueue } from "../types/collection";
import type { AutoWatchObservation, AutoWatchSample, LongVideoGuess, PlayingEpisode } from "../types/episodes";
import type { BilibiliPageState } from "../types/inference";
import type { AutoWatchMapping } from "./mapping";

export type {
  AutoWatchFailure,
  cancelPendingAutoWatch,
  checkAutoWatchProgress,
  getActiveVideoElement,
  getAutoWatchProgressSample,
};

type AutoWatchFailure = { count: number; retryAt: number; circuitOpen: boolean };
type VideoSourceOwner = { selection: string; src: string; duration: number; time: number; preload?: boolean };
type AutoEpisodeOperation = CollectionOperationContext & AutoWatchMapping & Pick<ManualProgressQueue, "progress" | "submitted"> & {
  writing?: boolean;
  failureCancelled?: boolean;
  trackingReady?: Promise<void>;
  applied?: Promise<void>;
};

export type AutoWatchSync = {
  autoEpisodeSyncing: false | AutoEpisodeOperation;
  autoEpisodeSyncLastKey: string;
};

declare const window: Window & { __biligumiAutoWatchEventsBound?: boolean };
declare const state: AutoWatchObservation & AutoWatchSync & Pick<import("./long-video").LongVideoState, "aiTitles"> & Pick<CollectionState,
  "token" | "busy" | "collectionRefreshContext" | "collectionEditContext" | "accountVersion" | "manualProgressWrites" | "resumeEpisodeCheck" | "catchUpEpisodeChange"> & {
  routeSelectionKey: string;
  currentEpisodeNumberSource: import("../types/episodes").EpisodeListState["currentEpisodeNumberSource"];
  officialEpisodeOrdinal?: import("../types/episodes").EpisodeListState["officialEpisodeOrdinal"];
  officialBangumiPlayingSection: import("../types/initial-state").ConnectorState["officialBangumiPlayingSection"];
  routePlayback?: object | null;
  waitingForOwnerCard?: Element | null;
  resumeOwnerCard?: () => void;
  unconfirmedVideoTitle: string;
  rawTitle: string;
  currentEpisodePartKey?: string;
  autoWatchEpisodeCheck?: { generation: number; syncKey: string };
  autoWatchEpisodeSrc?: string;
  observedSeasonEpisodeKey?: string;
  videoSourceSelection?: VideoSourceOwner;
  videoSourceOwners?: WeakMap<HTMLVideoElement, VideoSourceOwner>;
  autoWatchAuthBlocked: boolean;
  autoWatchRateLimitRetryAt: number;
  autoWatchFailures: Record<string, AutoWatchFailure>;
};
declare const showError: typeof import("./relay").showError;
declare const handleAutoWatchSeekEnd: typeof import("./skip-controls").handleAutoWatchSeekEnd;
declare const getLongVideoDurationSeconds: typeof import("./long-video").getLongVideoDurationSeconds;
declare const hasOfficialOrdinalConflict: typeof import("./episodes").hasOfficialOrdinalConflict;
declare const isVideoCollectionSelectionAheadOfRoute: typeof import("./episode-recognition").isVideoCollectionSelectionAheadOfRoute;
declare const refreshEpisodeContextIfChanged: typeof import("./episode-recognition").refreshEpisodeContextIfChanged;
declare const isSupportedWatchPage: typeof import("./api").isSupportedWatchPage;
declare const getCurrentRouteSelectionKey: typeof import("./api").getCurrentRouteSelectionKey;
declare const resetAutoWatchObservationState: typeof import("./skip-controls").resetAutoWatchObservationState;
declare const isCurrentVideoAutoProgressDisabled: typeof import("./long-video").isCurrentVideoAutoProgressDisabled;
declare const getCurrentVideoProgressKey: typeof import("./long-video").getCurrentVideoProgressKey;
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
declare const getCollectionWriteState: typeof import("./api").getCollectionWriteState;
declare const getPendingEpisodeProgress: typeof import("./deletion").getPendingEpisodeProgress;
declare const confirmEpisodeProgress: typeof import("./deletion").confirmEpisodeProgress;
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
        // The player can reuse the same element after unloading its media.
        if (eventName === "emptied") {
          state.videoSourceOwners?.delete(event.target as HTMLVideoElement);
          if (state.autoWatchLastVideo === event.target) resetAutoWatchObservationState();
        }
        if (state.autoWatchBoundary?.video === event.target) state.autoWatchBoundary = null;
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

  // Cancel a reset immediately, even if it needs no PATCH. A manual mark
  // only supersedes an earned retry once the write has succeeded.
  function cancelPendingAutoWatch(episodeIds: readonly number[]): void {
    if (!episodeIds.length) return;
    // An undo may name the corrected episode before the row has mounted.
    const section = state.autoWatchPendingSection;
    if (section) {
      const cancelled = section.cancelled ??= new Set<number>();
      for (const id of episodeIds) cancelled.add(id);
    }
    // Remember a manual cancellation even if the player is replaced before
    // the outstanding PATCH settles and its observation is discarded.
    const previous = state.autoEpisodeSyncLastKey;
    if (previous && episodeIds.some(id => previous.startsWith(`${state.subjectId}:${id}:`))) {
      if (state.autoEpisodeSyncing) state.autoEpisodeSyncing.failureCancelled = true;
      // An undo retires the completed mark too, allowing a later rewatch.
      state.autoEpisodeSyncLastKey = "";
    }
    const boundary = state.autoWatchBoundary;
    const key = state.autoWatchLastVideoKey;
    const sampled = key && episodeIds.find(id => key.startsWith(`${state.subjectId}:${id}:`));
    const threshold = sampled ? getAutoWatchThreshold() : 0;
    const video = state.autoWatchLastVideo;
    const seeking = video && (video.seeking || state.autoWatchSeekVideo === video);
    // A manual reset can arrive between two throttled timeupdates. Include
    // the live position in the cancellation, even just past a chapter end.
    // Keep the sampled chapter's clock and never establish a new binding.
    if (threshold && state.autoWatchLastVideoPercent < threshold && video && video.isConnected !== false
      && !seeking && video.currentTime > state.autoWatchLastVideoTime
      && video === getActiveVideoElement()) {
      const guess = boundary?.guess;
      const live = guess?.stage === "episode" && guess.episode.id === sampled && boundary?.video === video
        ? getAutoWatchProgressSample(video, { ...guess, episodeElapsed: guess.episodeElapsed + (video.currentTime - guess.currentTime) })
        : !boundary && !getLongVideoEpisodeModeDecision() ? getAutoWatchProgressSample(video, null) : null;
      if (live && live.watchedPercent >= threshold) {
        state.autoWatchLastVideoTime = video.currentTime;
        state.autoWatchLastVideoPercent = live.watchedPercent;
      }
    }
    if (threshold && state.autoWatchLastVideoPercent >= threshold) {
      // Keep the old crossing blocked, even after its queue entry is gone.
      state.autoWatchBlockedKey = key;
      state.autoWatchInitialBlockThreshold = 0;
      // Ordinary checks may still be awaiting fragment storage or a retry.
      if (!boundary) state.autoWatchGeneration = (state.autoWatchGeneration || 0) + 1;
    } else if (sampled && (seeking || getEpisodeCollectionType(sampled) === 2)) {
      // Neither a seek in progress nor a previously watched episode has
      // a reliable baseline. Require a new observation below the threshold.
      state.autoWatchLastVideoKey = "";
    }
    if (!boundary) return;
    const ids = new Set(episodeIds);
    for (const [key, entry] of boundary.pending) {
      if (!ids.has(entry.episode.id)) continue;
      boundary.pending.delete(key);
      // Repeated samples above the threshold must not enqueue it again.
      if (boundary.syncKey === key) {
        state.autoWatchBlockedKey = key;
        state.autoWatchInitialBlockThreshold = 0;
      }
    }
  }

  function isSameAutoWatchTimeline(before: LongVideoGuess, after: LongVideoGuess): boolean {
    const a = before.timeline;
    const b = after.timeline;
    if (a === b) return true;
    // A progress refresh replaces the chapter objects even if the player,
    // chapter order and timing are unchanged. Compare only on a rebuild.
    if (!a.safeForAutoMark || !b.safeForAutoMark || a.items.length !== b.items.length
      || before.duration !== after.duration
      || getLongVideoPartCacheKey(before.segment.part) !== getLongVideoPartCacheKey(after.segment.part)) return false;
    return a.items.every((item, index) => {
      const other = b.items[index];
      return item.episode.id === other.episode.id && item.localNo === other.localNo
        && item.startTime === other.startTime && item.endTime === other.endTime;
    });
  }

  // Sample the live episode even while an older PATCH is waiting for a retry.
  // Pending entries belong to one continuous playback of one safe timeline.
  function observeLongVideoAutoWatch(video: HTMLVideoElement, guess: LongVideoGuess, threshold: number): PlayingEpisode | null {
    const now = Date.now();
    if (guess.episode && !isCurrentCollectionPartAutoMarkEligible(guess)) {
      state.autoWatchBoundary = null;
      return null;
    }
    const scopeKey = getAutoWatchScopeKey();
    const previous = state.autoWatchBoundary;
    const advance = previous ? guess.currentTime - previous.guess.currentTime : 0;
    const continuous = previous && previous.video === video && isSameAutoWatchTimeline(previous.guess, guess)
      && previous.scopeKey === scopeKey && previous.threshold === threshold && isCollectionOperationContextCurrent(previous.context)
      && advance >= 0 && advance < AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS
      && advance <= Math.max(0, (now - previous.observedAt) / 1000) * 4 + 2;
    const pending = continuous ? previous.pending : new Map<string, PlayingEpisode>();
    // A throttled timer can cross both the threshold and the episode end.
    // Only credit the preceding episode if its last unblocked sample was
    // below the threshold. A completed or cancelled mark must not requeue.
    if (continuous && advance > 0 && previous.guess.episode && previous.guess.episodePercent < threshold
      && previous.guess.episode.id !== guess.episode?.id && previous.syncKey && previous.syncKey === state.autoWatchLastVideoKey
      && previous.syncKey !== state.autoWatchBlockedKey) {
      pending.set(previous.syncKey, previous.guess);
    }
    let syncKey = "";
    if (guess.episode && getEpisodeCollectionType(guess.episode.id) !== 2) {
      const progress = getAutoWatchProgressSample(video, guess);
      if (progress) {
        const key = `${state.subjectId}:${guess.episode.id}:${scopeKey}`;
        const waitForPlayback = updateAutoWatchJumpState(video, key, progress.watchedPercent);
        if (!waitForPlayback && state.autoWatchBlockedKey !== key) {
          syncKey = key;
          if (progress.watchedPercent >= threshold && !pending.has(key)) pending.set(key, guess);
        }
      }
    }
    state.autoWatchBoundary = {
      video, guess, syncKey, scopeKey, threshold, observedAt: now, pending,
      context: continuous ? previous.context : captureCollectionOperationContext(),
    };

    let next: PlayingEpisode | null = null;
    for (const [key, entry] of pending) {
      const failure = getAutoWatchFailureRecord(key);
      if (getEpisodeCollectionType(entry.episode.id) === 2 || failure?.circuitOpen
        || (!state.autoEpisodeSyncing && state.autoEpisodeSyncLastKey === key)) {
        pending.delete(key);
      } else if (!next && (!failure || failure.retryAt <= now)) {
        next = entry;
      }
    }
    return state.autoWatchAuthBlocked || now < state.autoWatchRateLimitRetryAt ? null : next;
  }

  async function checkAutoWatchProgress(): Promise<void> {
    if (state.routeRefreshPending && state.routePlayback) return;
    // Even an unresolved heading or uploader owns its player. Keep the
    // source identity separate from permission to sample or write progress.
    if ((state.waitingForOwnerCard || state.unconfirmedVideoTitle) && state.routeSelectionKey && !state.routeRefreshPending
      && state.routeSelectionKey === getCurrentRouteSelectionKey() && !isVideoCollectionSelectionAheadOfRoute()) {
      getActiveVideoElement(false, true);
    }
    // The page snapshot can confirm a reused card without any DOM mutation.
    // Discard the old sample even when this check resolves the new owner.
    if (state.waitingForOwnerCard && !state.routeRefreshPending && !isVideoCollectionSelectionAheadOfRoute()) {
      if (state.autoWatchLastVideoKey || state.autoWatchBoundary) resetAutoWatchObservationState();
      state.resumeOwnerCard?.();
      return;
    }
    // A direct BV binding may load before Bilibili replaces the old heading
    // and player. Never transfer that player's threshold to the new subject.
    if (state.routeRefreshPending || state.unconfirmedVideoTitle || isVideoCollectionSelectionAheadOfRoute({ requireArchive: true })
      || !isSupportedWatchPage()) {
      state.autoWatchBoundary = null;
      return;
    }
    // Playback events can precede the DOM notification for a page-world
    // navigation. Never capture the new href with the old episode.
    if (state.routeSelectionKey && state.routeSelectionKey !== getCurrentRouteSelectionKey()) {
      resetAutoWatchObservationState();
      return;
    }
    // A late menu can select a different subject, including one with its
    // own pause or compilation setting. Resolve it before applying either.
    const partKey = getLongVideoPartCacheKey();
    const previousPartKey = state.currentEpisodePartKey;
    if (previousPartKey || /^\/video\/BV/i.test(state.routeSelectionKey)) state.currentEpisodePartKey = partKey;
    const progressKeyReady = state.waitingForProgressKey && getCurrentVideoProgressKey();
    if ((previousPartKey && previousPartKey !== partKey) || progressKeyReady) {
      resetAutoWatchObservationState();
      refreshEpisodeContextIfChanged(episodeContextRefreshSeq, previousPartKey);
      // Paused and compilation videos may keep the same subject and
      // episode, so the context refresh need not have redrawn the controls.
      if (progressKeyReady && state.waitingForProgressKey) {
        state.waitingForProgressKey = false;
        render(true);
      }
      return;
    }
    // A paused part or extra is still the owner of this media source.
    const video = getActiveVideoElement(false, true);
    if (isCurrentVideoAutoProgressDisabled()) {
      state.autoWatchBoundary = null;
      return;
    }
    // The official sidebar can keep the main series' ordinal visible on a
    // trailer or opening. Keep the display stable but never track the extra.
    const directId = /^\/bangumi\/play\/ep(\d+)$/i.exec(state.routeSelectionKey)?.[1];
    const isOfficialExtra = () => {
      if (!/^\/bangumi\/play\//i.test(state.routeSelectionKey)) return false;
      const heading = getPageTitle() || state.rawTitle;
      const playing = state.officialBangumiPlayingSection;
      if (isOfficialBangumiExtraTitle(heading) && !(playing?.staleHeading === heading && playing.href === location.href)) return true;
      const extra = isOfficialBangumiEpisodeExtra(directId || "");
      if (state.officialEpisodeOrdinal?.section && hasOfficialOrdinalConflict()) {
        // The playing row can mount after the last scheduled context check.
        refreshEpisodeContextIfChanged(episodeContextRefreshSeq);
        return extra || hasOfficialOrdinalConflict();
      }
      return extra;
    };
    if (isOfficialExtra()) {
      resetAutoWatchObservationState();
      return;
    }
    const src = directId && video?.currentSrc;
    // The episode key alone cannot prove continuity when a preloaded
    // player takes over or the same EP player swaps its media source.
    const previousVideo = state.autoWatchLastVideo;
    const sourceChanged = directId && video && state.autoWatchLastVideoKey && state.autoWatchEpisodeSrc !== src;
    if (previousVideo && (previousVideo.isConnected === false || (video && video !== previousVideo) || sourceChanged)) {
      resetAutoWatchObservationState();
    }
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
      state.autoWatchEpisodeSrc = src;
      state.autoWatchLastPlaybackTime = video.currentTime;
    }
    // Neither a pending compilation decision nor a recap naming the exact
    // episode can earn credit for watching the original. Recheck the same
    // classification after every asynchronous step until the write.
    const videoKind = () => state.subjectId ? state.aiTitles?.longVideoKind?.(state.subjectId) : null;
    const sampledKind = videoKind();
    const videoPosition = () => {
      if (!state.subjectId) return null;
      if (sampledKind === "single") return state.aiTitles?.longVideoSingle?.(state.subjectId);
      if (sampledKind === "multi") return state.aiTitles?.longVideoSpan?.(state.subjectId);
      return null;
    };
    const sampledPosition = videoPosition();
    if (maybeOfferLongVideoAutoIdentify(video) || sampledKind === "commentary") {
      state.autoWatchBoundary = null;
      return;
    }
    let longVideoGuess = video ? refreshLongVideoEpisodeGuess(video) : null;
    const longVideoModeEnabled = getLongVideoEpisodeModeDecision() === true;
    if (!video) {
      if (state.autoWatchBoundary?.video.isConnected === false) state.autoWatchBoundary = null;
      return;
    }
    if (!state.token || !state.subjectId || !hasCollection() || state.collectionEditContext?.deleting
      || video.seeking || state.autoWatchSeekStartTime != null) {
      state.autoWatchBoundary = null;
      return;
    }
    const threshold = getAutoWatchThreshold();
    // An explicitly allowed BV can render before its uploader is known.
    // Its fallback threshold cannot stand in for the new uploader's choice.
    if (state.waitingForOwnerCard) {
      if (state.autoWatchLastVideoKey || state.autoWatchBoundary) resetAutoWatchObservationState();
      return;
    }
    if (longVideoModeEnabled && longVideoGuess?.active && longVideoGuess.autoMarkSafe && longVideoGuess.timeline) {
      longVideoGuess = observeLongVideoAutoWatch(video, longVideoGuess, threshold);
      if (!longVideoGuess) return;
    } else {
      state.autoWatchBoundary = null;
    }
    const boundary = state.autoWatchBoundary;
    if (!isCurrentCollectionPartAutoMarkEligible(longVideoGuess)) {
      state.autoWatchBoundary = null;
      return;
    }
    if (longVideoModeEnabled && (!longVideoGuess || !longVideoGuess.active || !longVideoGuess.episode || !longVideoGuess.autoMarkSafe)) return;
    const currentEpisode = boundary ? longVideoGuess?.episode : getCurrentNormalEpisode();
    if (!currentEpisode) return;
    const watched = getEpisodeCollectionType(currentEpisode.id) === 2;
    const playing = state.officialBangumiPlayingSection;
    const ordinal = state.officialEpisodeOrdinal;
    const episode = directId ? "bangumi:ep" + directId : state.observedSeasonEpisodeKey;
    // A sidebar can provisionally point to an already watched episode.
    // Observe the player until its own section appears, without writing.
    const provisional = !boundary && ordinal?.section && ordinal.routeKey === state.routeSelectionKey && episode
      && (!playing?.episodeId || (playing.offscreen && !playing.title && !playing.episodeConflict
        && episode === "bangumi:ep" + playing.episodeId));
    if (watched && !provisional) return;
    if (longVideoGuess && longVideoGuess.active && (!longVideoGuess.episode || !longVideoGuess.autoMarkSafe)) return;
    const context: AutoEpisodeOperation = captureCollectionOperationContext();
    const scopeKey = getAutoWatchScopeKey();
    const syncKey = `${state.subjectId}:${Number(currentEpisode.id)}:${scopeKey}`;
    if (!boundary) {
      const progress = getAutoWatchProgressSample(video, longVideoGuess);
      if (!progress) return;
      const recorded = state.autoWatchRecordedFragment;
      const previous = state.autoWatchPendingSection;
      if (previous && (!ordinal || previous.key !== syncKey)) {
        // The old target may be queued behind another tab. Its outcome
        // decides whether the next sample can reuse this playback clock.
        if (state.autoEpisodeSyncing && previous.key === state.autoEpisodeSyncLastKey) return;
        delete state.autoWatchPendingSection;
        // The same Bilibili episode can lose an unrelated sidebar counter
        // while waiting for storage. Carry only the playback clock, never
        // the write or its eligibility, into the corrected label's checks.
        if (!ordinal && state.currentEpisodeNumberSource === "label" && episode === previous.episode
          && playing?.episodeId && !playing.offscreen && playing.episodeText && playing.href === location.href
          && episode === "bangumi:ep" + playing.episodeId && !previous.cancelled?.has(currentEpisode.id)
          && playing.title && playing.title !== previous.section && !playing.episodeConflict
          && previous.key === state.autoWatchLastVideoKey && previous.generation === state.autoWatchGeneration
          && previous.subjectId === state.subjectId && previous.accountVersion === state.accountVersion
          && previous.scopeKey === scopeKey && previous.threshold === threshold && previous.src === video.currentSrc
          && !state.autoWatchBlockedKey && !state.autoEpisodeSyncing && previous.key !== state.autoEpisodeSyncLastKey) {
          state.autoWatchLastVideoKey = syncKey;
        }
      }
      const waitForPlayback = updateAutoWatchJumpState(video, syncKey, progress.watchedPercent);
      if (provisional && ordinal?.section && episode && video.currentSrc && progress.watchedPercent < threshold
        && !state.autoWatchBlockedKey) {
        state.autoWatchPendingSection = { key: syncKey, episode, section: ordinal.section, src: video.currentSrc,
          subjectId: state.subjectId, accountVersion: state.accountVersion, scopeKey, threshold, generation: state.autoWatchGeneration };
      }
      // A rewind retires this fragment. Consume a missed reset while still
      // below the threshold so it cannot cancel the next genuine crossing.
      if (recorded && progress.watchedPercent < threshold) {
        await state.catchUpEpisodeChange?.();
        return;
      }
      if (watched || waitForPlayback || state.autoWatchBlockedKey === syncKey || progress.watchedPercent < threshold) return;
    }
    const manualProgressPending = () => {
      const queue = state.manualProgressWrites?.get(`${state.accountVersion}:${state.subjectId}`);
      // A queued count can still fail its list check. Keep earlier retries
      // pending until the target is validated or rejected.
      if (queue?.verifying || (boundary && queue?.tail)) return true;
      // Independent episodes can still be marked during a foreground write.
      if (queue?.marking) {
        for (const ids of queue.marking.values()) if (ids.includes(currentEpisode.id)) return true;
      }
      return false;
    };
    if (state.autoEpisodeSyncing || manualProgressPending()) return;
    const generation = state.autoWatchGeneration;
    let episodeReadFailed = false;
    // A reused player can change its selected P or title before the URL
    // changes, including while a fragment write or network retry is waiting.
    const canAutoMark = () => generation === state.autoWatchGeneration && !isCurrentVideoAutoProgressDisabled()
      && videoKind() === sampledKind && videoPosition() === sampledPosition
      && (!directId || (!episodeReadFailed && state.routeSelectionKey === getCurrentRouteSelectionKey()
        && video.isConnected !== false && video.currentSrc === src && getActiveVideoElement() === video && !video.seeking))
      && !state.routeRefreshPending && !state.unconfirmedVideoTitle
      && !isVideoCollectionSelectionAheadOfRoute({ requireArchive: true }) && !isOfficialExtra()
      && isCollectionOperationContextCurrent(context) && hasCollection() && !state.collectionEditContext?.deleting
      && getAutoWatchThreshold() === threshold && getAutoWatchScopeKey() === scopeKey && !state.waitingForOwnerCard
      && partKey === getLongVideoPartCacheKey()
      && (!boundary || (state.autoWatchBoundary?.pending === boundary.pending && boundary.pending.get(syncKey) === longVideoGuess
        && video.isConnected !== false && !video.seeking && getActiveVideoElement() === video && scopeKey === boundary.scopeKey))
      && (longVideoGuess?.active || getCurrentNormalEpisode()?.id === currentEpisode.id)
      && isCurrentCollectionPartAutoMarkEligible(longVideoGuess, context.isSegmentCurrent);
    const syncBlocked = () => {
      const failure = getAutoWatchFailureRecord(syncKey);
      const now = Date.now();
      return state.autoEpisodeSyncLastKey === syncKey || state.autoWatchAuthBlocked || !!failure?.circuitOpen
        || now < state.autoWatchRateLimitRetryAt || now < (failure?.retryAt ?? 0);
    };
    // A blocked request can still earn a local fragment. Whole episodes
    // need no storage lock until a PATCH is possible again.
    if (!(await recordCurrentCollectionSegmentProgressIfNeeded(canAutoMark, context, {
      fragmentsOnly: syncBlocked(),
      onBindingChange: () => {
        // Restoring this ID must not credit playback from an unbound video.
        // A later crossing below and back above the threshold can earn it again.
        if ((!state.autoEpisodeSyncing || state.autoEpisodeSyncing === context)
          && canAutoMark() && getEpisodeCollectionType(currentEpisode.id) !== 2) {
          cancelPendingAutoWatch([currentEpisode.id]);
        }
      },
    }))) return;
    const readyToSend = () => canAutoMark() && !state.autoEpisodeSyncing && !manualProgressPending()
      && getEpisodeCollectionType(currentEpisode.id) !== 2 && !syncBlocked();
    if (!readyToSend()) return;
    const writes = getCollectionWriteState(context.subjectId, context.accountVersion);
    // A direct EP can acquire its trailer subtitle long after the extension
    // preloaded the episode number. Keep bridge reads outside the storage lock.
    if (directId) {
      const pending = state.autoWatchEpisodeCheck;
      if (pending && pending.generation === generation && pending.syncKey === syncKey) return;
      const check = state.autoWatchEpisodeCheck = { generation, syncKey };
      const isMainEpisode = (snapshot: BilibiliPageState | null) => {
        // A failed bridge can recover on the next sample. It must not trip
        // the API circuit breaker or discard an otherwise valid crossing.
        if (!snapshot) {
          episodeReadFailed = true;
          return false;
        }
        if (!isOfficialBangumiEpisodeExtra(directId, snapshot)) return true;
        resetAutoWatchObservationState();
        return false;
      };
      try {
        const snapshot = await getPageInitialState({ fresh: true });
        if (state.autoWatchEpisodeCheck !== check || !readyToSend() || !isMainEpisode(snapshot)) return;
      } finally {
        if (state.autoWatchEpisodeCheck === check) delete state.autoWatchEpisodeCheck;
      }
      // Only an immediate first PATCH can reuse the threshold read. A
      // previous write or a verification GET can delay even that attempt.
      // A shared progress lock can delay the first send behind another tab.
      let immediate = !writes.count && !writes.unverifiedEpisodes?.has(currentEpisode.id)
        && (typeof navigator === "undefined" || !navigator.locks?.request);
      const binding = context.revalidateBinding;
      const current = () => state.autoEpisodeSyncing === context && canAutoMark();
      context.revalidateBinding = async authorize => {
        if (!current()) return false;
        if (immediate) immediate = false;
        else {
          const snapshot = await getPageInitialState({ fresh: true });
          if (!current() || !isMainEpisode(snapshot)) return false;
        }
        return !binding || binding(authorize);
      };
    }

    // One delayed GET can cover several consecutive marks. Carry forward
    // only the confirmed IDs from an uninterrupted series on this page.
    const previousRefresh = state.collectionRefreshContext?.progressRefresh;
    const previousRead = writes.readSeq;
    const deletionVersion = writes.deletionVersion;
    const manual = state.manualProgressWrites?.get(`${context.accountVersion}:${context.subjectId}`);
    // The automatic PATCH may overlap a click on a different episode.
    // Either request can finish last and own the next refresh.
    const shared = manual?.refreshOwner && manual.refreshOwner === state.collectionRefreshContext
      && isCollectionOperationContextCurrent(manual.refreshOwner) ? manual : undefined;
    const pending = shared?.progress ? undefined : getPendingEpisodeProgress(writes);
    // A rating or status edit may now own the same live manual queue.
    const progress = shared?.progress ?? (pending && pending === manual?.progress?.confirmed ? manual.progress : {
      confirmed: new Map(pending),
      createdAt: pending && previousRefresh ? previousRefresh.createdAt : Date.now(),
      verifiedEarlier: pending ? previousRefresh?.verifiedEarlier : undefined,
      changedElsewhere: pending ? previousRefresh?.changedElsewhere : undefined,
    });
    context.progress = progress;
    const { confirmed } = progress;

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
        const active = state.autoEpisodeSyncLastKey === syncKey;
        state.autoEpisodeSyncLastKey = "";
        if (state.autoWatchPendingSection?.key === syncKey && writes.unverifiedEpisodes?.has(currentEpisode.id)) {
          delete state.autoWatchPendingSection;
        }
        // A rejected automatic mark changes the refresh owner too. Preserve
        // unrelated acknowledgements without extending their expiry.
        if (state.collectionRefreshContext === context && writes.readSeq === previousRead) {
          if (writes.unverifiedEpisodes?.has(currentEpisode.id)) confirmed.delete(currentEpisode.id);
          const { version, readSeq, publishedRead } = writes;
          if (confirmed.size) context.progressRefresh = Object.assign(progress, { version: version + writes.count, readSeq, publishedRead });
        }
        if (context.failureCancelled || !hasCollection() || state.collectionEditContext?.deleting) return;
        // A pause can be saved and reversed while the PATCH is in flight.
        // Keep the account limit without reviving a stale retry or notice.
        const paused = !active || isCurrentVideoAutoProgressDisabled();
        handleAutoWatchSyncFailure(error, !paused && canAutoMark() ? syncKey : null, paused);
        return;
      }
      if (!ownsSync()) return;
      boundary?.pending.delete(syncKey);
      // The bridge can still be waiting for login or be cancelled. Keep
      // an accepted PATCH visible until a verified removal retires it.
      if (!hasCollection() || writes.deletionVersion !== deletionVersion) {
        state.autoEpisodeSyncLastKey = "";
        return;
      }
      applySingleEpisodeProgress(Number(currentEpisode.id), 2);
      confirmEpisodeProgress(progress, [currentEpisode.id], 2);
      const { version, readSeq, publishedRead } = writes;
      // Each already-started transport advances the version once at settlement.
      // An overlapping edit may finish later, but any new write must invalidate it.
      // A newer edit may already be reading with this same progress object.
      // Its read sequence belongs to that edit, even while our PATCH settles.
      if (state.collectionRefreshContext === context) {
        context.progressRefresh = Object.assign(progress, { version: version + writes.count, readSeq, publishedRead });
      }
      releaseProgress();
      delete context.applied;
      clearAutoWatchFailureRecord(syncKey);
      let cleanupError = "";
      try {
        await clearCurrentCollectionSegmentProgress(context.segmentProgressKey, context.segmentProgressSnapshot);
      } catch (_) {
        // The episode has already been committed. A local cleanup error must
        // never schedule a second PATCH or trip the network circuit breaker.
        cleanupError = "章节已标记，但未能清除本地分段记录。";
      }
      if (!ownsSync()) return;
      if (state.collectionRefreshContext !== context || state.busy) {
        render();
        return;
      }
      state.message = `已自动标记第 ${formatEpisodeSort(getEpisodeDisplayNo(currentEpisode))} 集看过。`;
      state.error = cleanupError;
      render();
      window.setTimeout(async () => {
        if (writes.idle) await writes.idle;
        // A successful reload rebuilds the timeline. Let other earned
        // episodes finish first so the refresh cannot invalidate their queue.
        if (isCollectionOperationContextCurrent(context) && state.collectionRefreshContext === context && !state.busy
          && !state.autoWatchBoundary?.pending.size && getPendingEpisodeProgress(writes) === confirmed) {
          loadSubjectBundle(null, confirmed, cleanupError).catch(showError);
        }
      }, 900);
    } finally {
      releaseProgress();
      delete context.applied;
      delete context.revalidateBinding;
      delete context.isSegmentCurrent;
      if (state.autoEpisodeSyncing === context) {
        state.autoEpisodeSyncing = false;
        state.resumeEpisodeCheck?.();
      }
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

  function handleAutoWatchSyncFailure(error: unknown, syncKey: string | null, silent = false): void {
    const status = Number(error && typeof error === "object" && "status" in error ? error.status : undefined);
    if (status === 401 || status === 403) {
      state.autoWatchAuthBlocked = true;
      if (!silent) showAutoWatchSyncNotice(`自动标记已暂停：Bangumi 拒绝了访问凭证（${status}）；更新 Access Token 后自动恢复。`);
      else if (!state.error && !isCurrentVideoAutoProgressDisabled()) render(true);
      return;
    }
    if (status === 429) {
      const retryAfterSeconds = Number(error && typeof error === "object" && "retryAfterSeconds" in error ? error.retryAfterSeconds : undefined);
      const cooldownSeconds = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? Math.max(1, Math.min(Math.ceil(retryAfterSeconds), AUTO_WATCH_RATE_LIMIT_MAX_SECONDS))
        : AUTO_WATCH_RATE_LIMIT_DEFAULT_SECONDS;
      state.autoWatchRateLimitRetryAt = Date.now() + cooldownSeconds * 1000;
      if (!silent) showAutoWatchSyncNotice(`自动标记已暂停：Bangumi 请求过于频繁（429），约 ${cooldownSeconds} 秒后自动恢复。`);
      return;
    }
    if (!syncKey) return;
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

  function getActiveVideoElement(preferPictureInPicture = false, observeSource = false): HTMLVideoElement | null {
    if (preferPictureInPicture) {
      const pip = document.pictureInPictureElement;
      if (pip?.tagName === "VIDEO" && pip.isConnected && (pip as HTMLVideoElement).readyState > 0) return pip as HTMLVideoElement;
    }
    const route = state.routeSelectionKey;
    const selection = /^\/bangumi\/play\/(?:ss|md)\d+$/i.test(route) ? state.observedSeasonEpisodeKey
      : route?.replace(/^\/bangumi\/play\/ep(\d+)$/i, "bangumi:ep$1");
    const previous = state.videoSourceSelection;
    const archive = selection && /^\/video\//i.test(selection);
    const near = (a: number, b: number) => a > 0 && b > 0 && Math.abs(a - b) <= 3;
    const active = Array.from(document.querySelectorAll("video"))
      .filter((video) => {
        if (video.isConnected === false || video.hidden || !(video.readyState > 0)) return false;
        // A new title, active part and uploader can all precede the player
        // switch. Keep the old duration and playback on their own part or EP.
        const owner = state.videoSourceOwners?.get(video);
        const sameSource = video.currentSrc && owner?.src === video.currentSrc;
        if (sameSource && selection && owner.selection !== selection) {
          if (owner.preload) {
            // A just-preloaded quality switch still matches the previous
            // player. Defer to a known conflicting length on the new route.
            const expected = archive && getLongVideoDurationSeconds(null);
            if (expected && near(owner.duration, video.duration) && !near(expected, video.duration)) return false;
          } else {
            // A reused MediaSource URL alone cannot prove a switch. Require
            // a reset and a new part duration that excludes the old media.
            if (!archive || !(video.currentTime < owner.time) || !Number.isFinite(owner.duration)
              || !(owner.duration > 0) || near(video.duration, owner.duration)) return false;
            const expected = getLongVideoDurationSeconds(null);
            if (near(expected, owner.duration) || !near(expected, video.duration)) return false;
          }
        } else if ((!sameSource || owner.preload || video.currentTime < owner.time)
          && archive && video.currentSrc && previous?.selection === selection
          && previous.duration > 0 && Number.isFinite(video.duration) && video.duration > 0
          && Math.abs(previous.duration - video.duration) > 3) {
          // The replacement may start well before navigation. Require the
          // declared duration to corroborate the previously observed media.
          const expected = getLongVideoDurationSeconds(null);
          if (near(expected, previous.duration) && !near(expected, video.duration)) return false;
        }
        const rect = video.getBoundingClientRect();
        if (!(rect.width > 120 && rect.height > 80)) return false;
        // The previous player can retain a larger layout box after a switch.
        // Opacity on a wrapper is not inherited by the video. Check the
        // rendered subtree independently of the tab's foreground state.
        if (typeof video.checkVisibility === "function") {
          return video.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
        }
        // On older browsers only visibility is inherited. A child can
        // override it, but cannot undo zero opacity on a player wrapper.
        for (let node: HTMLElement | null = video; node; node = node.parentElement) {
          const style = typeof window !== "undefined" && typeof window.getComputedStyle === "function"
            ? window.getComputedStyle(node) : node.style;
          if (style?.display === "none" || style?.opacity === "0") return false;
          if (node === video && (style?.visibility === "hidden" || style?.visibility === "collapse")) return false;
        }
        return true;
      })
      .sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight))[0] || null;
    if (observeSource && active?.currentSrc && selection) {
      const owners = state.videoSourceOwners ||= new WeakMap();
      let owner = owners.get(active);
      if (owner?.src !== active.currentSrc || owner.selection !== selection || owner.preload) {
        const source = { selection, src: active.currentSrc, duration: active.duration, time: active.currentTime };
        // Replacement media can start just before navigation. Do not
        // attribute it to an already loaded episode on a preload or
        // the first playing event alone. Wait for a playback sample.
        if (previous?.selection === selection && previous.src !== active.currentSrc) {
          const played = active.played;
          const last = played.length - 1;
          if (last < 0 || played.end(last) - played.start(last) < AUTO_WATCH_TIMEUPDATE_MIN_INTERVAL_MS / 1000) {
            if (near(previous.duration, active.duration)) owners.set(active, { ...source, preload: true });
            return active;
          }
        }
        owner = source;
        owners.set(active, owner);
      }
      if (Number.isFinite(active.duration) && active.duration > 0) owner.duration = active.duration;
      owner.time = active.currentTime;
      state.videoSourceSelection = owner;
    }
    return active;
  }
