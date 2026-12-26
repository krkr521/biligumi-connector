  function refreshAfterRouteChange(seq, previousRawTitle, previousPageKey, force, clearing = null) {
    if (seq !== routeRefreshSeq) return;
    const currentRawTitle = getPageTitle();
    const titleChanged = normalizeBindingToken(currentRawTitle) !== normalizeBindingToken(previousRawTitle);
    // An unknown previous key (first load) must not force a refresh on its own.
    const pageKeyChanged = Boolean(previousPageKey) && getPageKey() !== previousPageKey;
    // The binding key deliberately ignores ?p=, but a same-BV part switch is
    // still a new playback selection even when the archive's H1 stays fixed.
    const routeSelectionKey = getCurrentRouteSelectionKey();
    const routeSelectionChanged = routeSelectionKey !== state.routeSelectionKey;
    const previousArchiveKey = state.routeSelectionKey.replace(/:p\d+$/i, "");
    const currentArchiveKey = routeSelectionKey.replace(/:p\d+$/i, "");
    const bothVideoRoutes = /:p\d+$/i.test(state.routeSelectionKey) && /:p\d+$/i.test(routeSelectionKey);
    const videoChanged = bothVideoRoutes && previousArchiveKey !== currentArchiveKey;
    // While the H1 is being replaced getPageTitle falls back to document.title,
    // which can be the same old heading with the Bilibili suffix attached.
    const oldHeading = videoChanged && normalizeBindingToken(normalizeTitleText(previousRawTitle));
    const newHeading = videoChanged && normalizeBindingToken(normalizeTitleText(currentRawTitle));
    const waitingForHeading = videoChanged && (newHeading
      ? newHeading === oldHeading || newHeading === state.unconfirmedVideoTitle
      : oldHeading || state.unconfirmedVideoTitle);
    const sameVideoPartChanged = bothVideoRoutes && previousArchiveKey === currentArchiveKey && routeSelectionChanged;
    // On SS links the URL alone changes the page key. The title and the
    // canonical media link can each lag behind it, in either order.
    const nextSeason = routeSelectionChanged && routeSelectionKey.match(/^\/bangumi\/play\/(ss\d+)$/i)?.[1].toLowerCase();
    if (!force && nextSeason) {
      if (/^\/bangumi\/play\/ss\d+$/i.test(state.routeSelectionKey) && previousRawTitle && !titleChanged) return;
      const previous = state.officialBangumiSeasonMedia;
      if (previous && previous.season !== nextSeason) {
        const mediaId = getOfficialBangumiMediaIdFromDom();
        if (!mediaId || mediaId === previous.mediaId) return;
      }
    }
    // Bilibili can update the BV route before replacing the old H1. Do not
    // resolve the new binding against the previous archive's title.
    if (!force && (waitingForHeading || (previousRawTitle && !titleChanged && !pageKeyChanged && !sameVideoPartChanged))) return;
    routeRefreshSeq += 1;
    if (state.danmakuDraftRoute === seq && !titleChanged && !pageKeyChanged && !routeSelectionChanged) {
      state.danmakuDraftRoute = routeRefreshSeq;
    }

    if (routeSelectionChanged) refreshBangumiStatus();
    // A timeout lets us display a direct BV/AV binding. It does not make
    // the previous archive's H1 safe to use as an alias for the new one.
    // A replaced H1 can precede the browser caption by several seconds.
    // An unconfirmed intermediate screen provides no new heading to retain.
    if (videoChanged && oldHeading && oldHeading !== state.unconfirmedVideoTitle) {
      // On A → B → C the caption may still be A. Retain only the immediate
      // predecessor and, if still visible, the single older caption.
      const lingering = getStaleVideoCaption();
      state.previousVideoHeadings = lingering && lingering !== oldHeading ? [oldHeading, lingering] : [oldHeading];
    }
    if (!bothVideoRoutes) delete state.previousVideoHeadings;
    if (videoChanged || !bothVideoRoutes) {
      delete state.staleCollectionHeader;
      state.unconfirmedVideoTitle = waitingForHeading ? newHeading || state.unconfirmedVideoTitle || oldHeading : "";
    }
    const previousSubjectId = Number(state.subjectId);
    refreshPageContext();
    state.subjectId = getCurrentBinding();
    if (state.settingsOpen || state.collectionEditorOpen) {
      const editor = state.collectionEditorContext;
      if (routeSelectionChanged || pageKeyChanged || previousSubjectId !== Number(state.subjectId)
        || (state.collectionEditorOpen && (editor?.subjectId !== previousSubjectId || editor.pageKey !== state.pageKey))) {
        state.settingsOpen = false;
        state.collectionEditorOpen = false;
        state.collectionEditorContext = null;
        removeModal();
      } else if (state.collectionEditorOpen) {
        // Issue a new context for future saves. Old requests and callbacks
        // must retain their expired href and sequence.
        state.collectionEditorContext = { ...editor, ...captureRouteContext() };
      }
    }
    // The bridge may now reveal a different part, episode or binding.
    // Renew only the sampled timeline and its own pending automatic PATCH.
    const playback = state.routePlayback;
    const keepPlayback = playback && !titleChanged && !pageKeyChanged && !routeSelectionChanged
      && previousSubjectId === Number(state.subjectId) && state.subject === playback.subject
      && Number(state.subject.id) === previousSubjectId && state.token === playback.token && state.accountVersion === playback.accountVersion
      && state.autoWatchGeneration === playback.generation && state.autoEpisodeSyncing === playback.automatic
      && state.autoWatchBoundary === playback.boundary && !isCurrentVideoAutoProgressDisabled()
      && playback.video === getActiveVideoElement() && playback.video.currentSrc === playback.src && !playback.video.seeking
      && playback.part === getLongVideoPartCacheKey() && shouldRenderFullPanel()
      && (playback.boundary ? getLongVideoEpisodeModeDecision() === true
        : playback.episode === state.currentEpisodeNo && playback.source === state.currentEpisodeNumberSource);
    const bundle = state.routeSubjectReuse;
    const reuseSubject = keepPlayback || Boolean(bundle && bundle === state.subjectBundleContext
      && bundle.subjectId === Number(state.subjectId)
      && bundle.token === String(state.token || "")
      && bundle.collectionRefreshContext === state.collectionRefreshContext
      && !getCollectionWriteState(bundle.subjectId).count && shouldRenderFullPanel());
    state.routeRefreshPending = false;
    state.routePlayback = null;
    state.routeSubjectReuse = null;
    const owner = state.routeProgressOwner;
    state.routeProgressOwner = null;
    let progress = null;
    if (owner && owner === state.collectionRefreshContext && (owner.progressRefresh || clearing)
      && !titleChanged && !pageKeyChanged && !routeSelectionChanged && (state.collection || (clearing && !state.collectionStatusKnown))
      && !state.collectionEditContext?.deleting && (!state.autoEpisodeSyncing?.writing || owner.episodeTrackingReady)
      && shouldRenderFullPanel()) {
      // Transfer only the acknowledgement. Old manual callbacks must keep
      // their expired page context, and the original five-minute clock stands.
      const next = {
        subjectId: owner.subjectId, token: owner.token, accountVersion: owner.accountVersion,
        pageContext: captureRouteContext(), progressRefresh: owner.progressRefresh,
      };
      const writes = getCollectionWriteState(owner.subjectId);
      const confirmed = getPendingEpisodeProgress(writes, next);
      if (confirmed?.size) {
        // Only newly accepted replies complete pending checks and history.
        // Carried acknowledgements have already done so on the old route.
        const marks = [];
        for (const [id, type] of owner.trackingChanges || []) {
          writes.unverifiedEpisodes?.delete(id);
          writes.acknowledgedConflicts?.delete(id);
          if (type === 2) marks.push(id);
        }
        if (marks.length) recordEpisodeSync(marks);
        if (owner.trackingSegment) clearCurrentCollectionSegmentProgress(...owner.trackingSegment).catch(() => {
          if (state.collectionRefreshContext !== next || !isCollectionOperationContextCurrent(next) || state.error) return;
          state.error = "章节已标记，但未能清除本地分段记录。";
          render();
        });
        next.progressRefresh = { ...owner.progressRefresh, confirmed: new Map(confirmed) };
        progress = next;
      } else if (clearing && isCollectionOperationContextCurrent(next)) {
        // A newer read can retire the acknowledgement while the storage
        // lock is busy. Carry only the right to finish the original cleanup.
        delete next.progressRefresh;
        progress = next;
      }
      if (progress) {
        const reset = clearing || owner.progressRetry;
        if (reset?.tracking) reset.tracking.successor = next;
        state.collectionRefreshContext = next;
        if (state.subjectBundleContext?.collectionRefreshContext === owner) {
          state.subjectBundleContext = { ...state.subjectBundleContext, collectionRefreshContext: next };
        }
      }
    }
    if (!reuseSubject) {
      state.subject = null;
      state.subjectSearchOpen = false;
      state.subjectImageRelayBase = "";
      state.subjectBundleContext = null;
      state.subjectInfoLinks = {};
      state.subjectInfoWebRows = [];
      state.characters = [];
      state.characterError = "";
      // A write still in flight may succeed or roll back to an earlier save.
      // Keep its confirmation for this account and subject, never its draft.
      const write = state.ratingWrite;
      const pending = write ? null : state.pendingCollection;
      state.ratingWrite = write && !state.collectionEditContext?.deleting
        && write.context.subjectId === Number(state.subjectId) && write.context.accountVersion === state.accountVersion
        && write.context.token === String(state.token || "") ? { ...write, carried: true } : null;
      state.pendingCollection = pending && !state.collectionEditContext?.deleting
        && pending.subjectId === Number(state.subjectId) && pending.accountVersion === state.accountVersion
        && Date.now() - pending.createdAt <= 5 * 60 * 1000 ? pending : null;
      state.collectionEditContext = null;
      state.collectionRefreshContext = progress;
      state.collection = null;
      state.collectionStatusKnown = false;
      state.episodes = [];
      if (!progress) state.episodeCollections = [];
    }
    state.previewSubject = null;
    state.previewImageRelayBase = "";
    state.previewCharacters = [];
    state.previewCharacterError = "";
    state.previewCharacterKey = "";
    state.previewCharacterBusy = false;
    state.previewCharacterFailedKey = "";
    state.collectionDeleteConfirmContext = null;
    state.apiRelayRetryNotice = null;
    if (typeof removeBgmApiRelayPrompt === "function") removeBgmApiRelayPrompt();
    state.busy = false;
    state.busyOwner = null;
    state.message = state.bindingGuardMessage || "";
    if (state.routePanelDraft) {
      const context = { ...state.routePanelDraft.context, routeSeq: routeRefreshSeq, href: location.href };
      if (routeSelectionChanged || pageKeyChanged || !isPanelInputDraftContextCurrent(context)) state.routePanelDraft = null;
      else state.routePanelDraft.context = context;
    }
    state.standaloneSearchExpanded = Boolean(state.routePanelDraft?.expanded);
    if (keepPlayback) {
      if (playback.automatic) Object.assign(playback.automatic.pageContext, captureRouteContext());
      if (playback.boundary) {
        playback.boundary.context = captureCollectionOperationContext();
        state.currentEpisodeNo = playback.episode;
        state.currentEpisodeNumberSource = playback.source;
      }
      checkAutoWatchProgress().catch(showError);
    } else {
      state.autoEpisodeSyncing = false;
      state.autoEpisodeSyncLastKey = "";
      state.autoWatchFailures = {};
      resetAutoWatchObservationState();
      state.longVideoEpisodeGuess = null;
      state.longVideoEpisodeRenderKey = "";
      state.longVideoDetectionCache = null;
      state.longVideoDetectionKeyMemo = null;
      clearLongVideoBindingPrompt();
      settleInlineConfirm(false);
      state.longVideoIdentifyDismissedKey = "";
      refreshCurrentEpisodeRecognitionState();
    }
    panelLoadProgress.loadId += 1;
    finishPanelLoad();
    refreshOpedSkipButton();
    refreshDanmakuFavoriteButtons();
    if (reuseSubject && document.getElementById(PANEL_ID)) {
      render(true);
      repositionPanel();
      schedulePanelReposition();
      scheduleEpisodeContextRefresh();
      state.resumeRouteEpisodeCheck?.();
    } else {
      injectWhenReady(true);
    }
    // The player's metadata may have fired while the route was pending.
    // A later bridge reply can confirm an unchanged H1 or uploader card.
    if ((videoChanged && state.unconfirmedVideoTitle) || ((videoChanged || titleChanged) && state.waitingForOwnerCard)) {
      Promise.resolve(refreshPageInitialState()).then(state.resumeOwnerCard, state.resumeOwnerCard);
    }
  }
