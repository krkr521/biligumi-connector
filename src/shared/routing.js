  // @platform initialize.js

  function observeRouteChanges() {
    let lastHref = location.href;
    let lastPageKey = getPageKey();
    let lastSelectionKey = state.routeSelectionKey;
    const playingEpisode = () => /^\/bangumi\/play\/(?:ss|md)\d+\/?$/i.test(location.pathname) ? getCurrentVideoProgressKey() : "";
    // A metadata or delayed recognition pass can advance an offscreen
    // season without a list mutation. Compare against that EP on return.
    state.observedSeasonEpisodeKey = playingEpisode();
    const resumeOwner = () => {
      if (!state.waitingForOwnerCard || state.routeRefreshPending || state.routeSelectionKey !== getCurrentRouteSelectionKey()) return;
      const slot = state.waitingForOwnerCard;
      const owner = getPageOwnerInfo();
      // Only an empty placeholder may disappear into a genuine ownerless
      // page. Removing the previous video's card is not a positive signal.
      if (!owner.mid && !owner.name && (slot.isConnected || slot !== state.waitingForOwnerCard || state.replacingOwnerCard)) return;
      state.waitingForOwnerCard = null;
      state.replacingOwnerCard = false;
      if (state.deferBindingRefresh?.(() => refreshEpisodeContextIfChanged(episodeContextRefreshSeq))) {
        render(true);
        return;
      }
      if (refreshCurrentBindingIfChanged()) return;
      if (state.subjectId && !state.subject && !state.busy && shouldRenderFullPanel()) loadSubjectBundle().catch(showError);
      else {
        refreshCurrentEpisodeRecognitionState();
        render(true);
      }
    };
    state.resumeOwnerCard = resumeOwner;
    // The extension's first snapshot can precede uploader metadata. Recheck
    // on playback as well, only for the active video with an unresolved card.
    const refreshOwner = event => {
      if (!state.waitingForOwnerCard || state.routeRefreshPending || event.target !== getActiveVideoElement()
        || state.routeSelectionKey !== getCurrentRouteSelectionKey()) return;
      Promise.resolve(refreshPageInitialState()).then(resumeOwner, resumeOwner);
    };
    document.addEventListener("playing", refreshOwner, true);
    // An identical H1 can be rendered after the last scheduled page read.
    // Use the normal route pass so binding migration keeps its write context.
    document.addEventListener("loadedmetadata", event => {
      if (state.routeRefreshPending) return;
      // Advancing an SS/MD player need not change the URL. An offscreen
      // episode can require a fresh extension snapshot to resolve its ID.
      refreshOwner(event);
      const seasonChanged = /^\/bangumi\/play\/(?:ss|md)\d+\/?$/i.test(location.pathname)
        && (state.officialBangumiPlayingSection?.offscreen || getPageTitle() !== state.rawTitle);
      if ((state.unconfirmedVideoTitle || seasonChanged) && event.target === getActiveVideoElement()) {
        scheduleRouteRefresh(state.rawTitle, state.pageKey);
      }
    }, true);
    const checkRoute = (mutations) => {
      state.aiTitles?.observe(mutations);
      const hrefChanged = lastHref !== location.href;
      if (!hrefChanged && !state.routeRefreshPending && mutations.length) {
        const bvid = /^\/video\/(BV\w+):p\d+$/i.exec(state.routeSelectionKey)?.[1];
        if (bvid) rememberVideoLabels(bvid, mutations);
      }
      // The previous menu can disappear well before the new collection
      // arrives. Resume the ordinary fallback only for an unanswered page.
      if (!hrefChanged && !state.routeRefreshPending && state.staleCollectionHeader
        && !state.subjectId && !state.subject && !state.nonMainKeyword && !state.panelCollapsed
        && !state.searchResults?.length && mutations.some(change => {
          const target = change.target.nodeType === 1 ? change.target : change.target.parentElement;
          const selector = ".video-pod, #multi_page";
          return target?.closest?.(selector) || Array.from(change.addedNodes || []).some(node =>
            node.matches?.(selector) || node.querySelector?.(selector));
        }) && !isVideoCollectionSelectionAheadOfRoute()) {
        const keyword = state.aiTitles?.keyword() ?? getInlineAutoPreviewKeyword();
        if (keyword) ensureNonMainPreviewSearch(keyword);
      }
      const card = state.waitingForOwnerCard;
      if (!hrefChanged && card && (!card.isConnected || mutations.some(change => change.target === card
        || (change.attributeName !== "class" && card.contains(change.target))))) resumeOwner();
      if (!hrefChanged && state.unconfirmedVideoTitle && !state.routeRefreshPending
        && mutations.some(mutation => mutation.type !== "attributes")) {
        const title = normalizeBindingToken(normalizeTitleText(getPageTitle()));
        if (!title) return;
        const heading = title === state.unconfirmedVideoTitle
          && (document.querySelector("h1.video-title, h1, .video-title") || document.querySelector("title"));
        const redrawn = heading && mutations.some(mutation => heading.contains(mutation.target)
          || Array.from(mutation.addedNodes || []).some(node => node === heading || node.contains(heading)));
        if (title !== state.unconfirmedVideoTitle || redrawn) scheduleRouteRefresh(state.rawTitle, state.pageKey);
        return;
      }
      // Class mutations fire constantly across the whole player UI, so bail out
      // cheaply unless the batch actually touches the official episode list.
      if (!hrefChanged && (!isOfficialBangumiPage() || !mutations.some(mutationTouchesOfficialBangumiEpisodeList))) return;
      const currentPageKey = getPageKey();
      const previousEpisode = state.observedSeasonEpisodeKey;
      state.observedSeasonEpisodeKey = playingEpisode();
      if (!hrefChanged && lastPageKey === currentPageKey) {
        // SS/MD playback can advance without a URL or section change long
        // after the initial episode observer stopped. Drop the old sample.
        if (previousEpisode !== state.observedSeasonEpisodeKey && !state.routeRefreshPending) {
          state.aiTitles?.sync();
          state.rawTitle = getPageTitle();
          refreshVideoAutoProgressMode();
          scheduleEpisodeContextRefresh();
        }
        return;
      }
      const previousRawTitle = state.rawTitle;
      const previousPageKey = state.pageKey || lastPageKey;
      const selectionKey = getCurrentRouteSelectionKey();
      // The intermediate archive can have rendered its H1 before its first
      // route timer. Going back then changes the URL but not the committed key.
      if (state.routeRefreshPending && /:p\d+$/.test(lastSelectionKey) && /:p\d+$/.test(selectionKey)
        && lastSelectionKey.replace(/:p\d+$/, "") !== selectionKey.replace(/:p\d+$/, "")) {
        const heading = normalizeBindingToken(normalizeTitleText(getPageTitle()));
        if (heading && heading !== normalizeBindingToken(normalizeTitleText(previousRawTitle))) {
          state.unconfirmedVideoTitle = heading;
        }
      }
      lastSelectionKey = selectionKey;
      const previousHref = lastHref;
      lastHref = location.href;
      lastPageKey = currentPageKey;
      scheduleRouteRefresh(previousRawTitle, previousPageKey, previousHref);
    };
    const observer = new MutationObserver(checkRoute);
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["class", "href"],
    });
    // A page-world pushState bypasses an isolated content script's history
    // wrapper. Share the same href check with DOM and back/forward events.
    hookHistoryNavigation(() => checkRoute([]));
  }

  function mutationTouchesOfficialBangumiEpisodeList(mutation) {
    const target = mutation && mutation.target;
    const targetElement = target && (target.nodeType === 1 ? target : target.parentElement);
    const selector = OFFICIAL_BANGUMI_EPISODE_LIST_SELECTOR;
    if (targetElement && targetElement.closest && targetElement.closest(selector)) return true;
    return Array.from(mutation && mutation.addedNodes || []).some((node) => (
      node && node.nodeType === 1 && (
        (node.matches && node.matches(selector))
        || (node.closest && node.closest(selector))
        || (node.querySelector && node.querySelector(selector))
      )
    ));
  }

  function hookHistoryNavigation(notify) {
    window.navigation?.addEventListener?.("currententrychange", notify);
    ["pushState", "replaceState"].forEach((method) => {
      const original = history[method];
      if (typeof original !== "function") return;
      history[method] = function (...args) {
        const result = original.apply(this, args);
        notify();
        return result;
      };
    });
    window.addEventListener("popstate", notify);
  }

  function getRouteHrefWithoutTracking(href) {
    const url = new URL(href);
    for (const key of ["spm_id_from", "from_spmid", "spmid", "vd_source", "share_source", "share_medium"]) url.searchParams.delete(key);
    return url.href;
  }

  function scheduleRouteRefresh(previousRawTitle, previousPageKey = state.pageKey, previousHref = "") {
    // Search links may be rewritten only to add/remove tracking parameters.
    // Refresh the page-state snapshot without waiting for an unchanged H1.
    const selection = getCurrentRouteSelectionKey();
    const pendingSelection = state.routeRefreshPending ? state.pendingVideoSelection : null;
    const sameSelection = Boolean(state.routeSelectionKey)
      && selection === state.routeSelectionKey
      && getPageKey() === state.pageKey
      && !isVideoCollectionSelectionAheadOfRoute();
    const unchangedTitle = sameSelection
      && normalizeBindingToken(getPageTitle()) === normalizeBindingToken(state.rawTitle);
    // Only carry edited fields across a tracking rewrite. The old route's
    // network requests still expire when routeRefreshSeq advances below.
    if (!unchangedTitle) state.routePanelDraft = null;
    else if (!state.routeRefreshPending) state.routePanelDraft = capturePanelRouteDraft();
    // Only metadata rewrites can carry a live watch across the bridge.
    // Keep all other query parameters (including cid and t) significant.
    const owner = state.collectionRefreshContext;
    const manual = owner && state.manualProgressWrites?.get(`${owner.accountVersion}:${owner.subjectId}`);
    // A threshold crossing can queue behind this batch's lock. Its unsent
    // mark expires with the route, but the submitted batch still owns its reply.
    const automatic = state.autoEpisodeSyncing;
    const previousOperation = op => op?.pageContext?.href === previousHref && op.pageContext.routeSeq === routeRefreshSeq
      && op.pageContext.pageKey === state.pageKey && op.subjectId === state.subjectId
      && op.accountVersion === state.accountVersion && op.token === state.token;
    // Either writer can acquire its lock first. They may have sampled the
    // same page before either one could share the other's acknowledgements.
    const overlap = automatic?.submitted?.size && manual?.submitted && (manual.submitted.size || manual.progress?.confirmed.size)
      && (manual.refreshOwner === owner || automatic === owner) && previousOperation(automatic) && previousOperation(manual.refreshOwner);
    // A completed click can still be awaiting its GET, and an applied
    // playback mark can still be deleting its exact fragment snapshot.
    const submitted = overlap || (manual?.submitted?.size && manual.refreshOwner === owner && (!automatic?.writing || !automatic.applied))
      ? manual.submitted : null;
    // A reset may still be queued for fragment cleanup after a previous
    // metadata refresh accepted its reply. Follow only that direct successor.
    const retry = manual?.latest?.progressRetry;
    const clearing = owner && retry?.tracking?.successor === owner ? retry : null;
    const restoringDanmaku = state.danmakuDraftRoute === routeRefreshSeq;
    const submission = state.collectionEditorContext?.saving && state.collectionEditorContext.submission;
    const trackingOnly = unchangedTitle && previousHref && !state.unconfirmedVideoTitle
      && (state.autoWatchLastVideo || owner?.progressRefresh || submitted || clearing || owner?.episodeTrackingReady || restoringDanmaku || submission)
      && getRouteHrefWithoutTracking(previousHref) === getRouteHrefWithoutTracking(location.href);
    // Only the immediately preceding route can supply a confirmed watch or
    // undo. A second tracking rewrite can arrive while the bridge is pending.
    if (!trackingOnly) state.routeProgressOwner = null;
    else if (!state.routeRefreshPending) {
      state.routeProgressOwner = (owner?.progressRefresh?.confirmed.size || submitted || clearing)
        && previousOperation(owner) && !state.collectionEditContext?.deleting ? owner : null;
      if (submitted && state.routeProgressOwner) {
        // Wait only for dispatched PATCHes, never a queued click or the
        // second half of a target. The original operation stays expired.
        const sent = [...submitted];
        const clicks = sent.length;
        if (overlap) sent.push(...automatic.submitted);
        const writes = getCollectionWriteState(owner.subjectId);
        const { version, count, readSeq, publishedRead } = writes;
        // Each reply releases its own lock. A different page can undo the
        // first accepted mark before the other reply reaches this bridge.
        const replies = sent.map(([request]) => Promise.resolve(request).then(() => writes.remoteProgressVersion));
        owner.episodeTrackingReady = Promise.allSettled(replies).then(results => {
          if (state.routeProgressOwner !== owner || state.collectionRefreshContext !== owner) return;
          const progress = { ...manual.progress, confirmed: new Map(manual.progress.confirmed) };
          results.forEach((result, index) => {
            const { ids, type, current, finalTarget } = sent[index][1];
            if (result.status !== "fulfilled" || !current()) return;
            // The applied count is no longer a draft. A newer edit of
            // that very same number, or an unfinished half, still is.
            if (finalTarget && manual.latest === owner && state.routePanelDraft?.role === "progress"
              && state.routePanelDraft.value === owner.progressInput) state.routePanelDraft = null;
            confirmEpisodeProgress(progress, ids, type);
            const remote = writes.progressStale?.acknowledged;
            if (result.value !== writes.remoteProgressVersion && remote && !expireEpisodeAcknowledgements(remote)) {
              for (const id of ids) if (remote.confirmed.has(id) && remote.confirmed.get(id) !== type) {
                (progress.changedElsewhere ??= new Set()).add(id);
              }
            }
            if (index >= clicks && automatic.segmentProgressKey && automatic.segmentProgressSnapshot) {
              owner.trackingSegment = [automatic.segmentProgressKey, automatic.segmentProgressSnapshot];
            }
            const changes = owner.trackingChanges ??= new Map();
            for (const id of ids) changes.set(id, type);
          });
          owner.progressRefresh = { ...progress, version: version + count, readSeq, publishedRead };
        });
      }
    }
    let playback = trackingOnly && state.autoWatchLastVideo ? state.routePlayback : null;
    if (trackingOnly && state.autoWatchLastVideo && !state.routeRefreshPending && state.autoWatchLastVideoKey && state.subject && state.collection
      && !state.busy && !state.collectionEditContext?.deleting && !subjectBundleRequests.size
      && !state.manualProgressWrites?.has(`${state.accountVersion}:${state.subjectId}`)
      && (!automatic || (automatic.writing && automatic === state.collectionRefreshContext
        && automatic.pageContext.href === previousHref && automatic.pageContext.routeSeq === routeRefreshSeq))) {
      playback = {
        automatic, subject: state.subject, token: state.token, accountVersion: state.accountVersion,
        generation: state.autoWatchGeneration, video: state.autoWatchLastVideo, src: state.autoWatchLastVideo.currentSrc,
        part: getLongVideoPartCacheKey(), episode: state.currentEpisodeNo, source: state.currentEpisodeNumberSource,
        boundary: state.autoWatchBoundary,
      };
    }
    state.routePlayback = playback;
    if (!state.routeRefreshPending) {
      const bundle = state.subjectBundleContext;
      // Capture before setting busy, and retain the decision across duplicate
      // history/observer notifications. A partially saved bundle is not reusable.
      state.routeSubjectReuse = bundle && state.subject
        && Number(state.subject.id) === Number(state.subjectId)
        && bundle.subjectId === Number(state.subjectId)
        && bundle.token === String(state.token || "")
        && bundle.collectionRefreshContext === state.collectionRefreshContext
        && !state.busy && !state.autoEpisodeSyncing && !getCollectionWriteState(bundle.subjectId).count
        && !state.pendingCollection && !state.error && !state.inlineConfirm
        && !state.longVideoBindingPrompt && !state.apiRelayPrompt
        && !state.searchResults.length && !subjectBundleRequests.size
        ? bundle : null;
    }
    state.routeRefreshPending = true;
    if (state.officialBangumiPlayingSection && state.officialBangumiPlayingSection.href !== location.href) state.officialBangumiPlayingSection = null;
    const seq = ++routeRefreshSeq;
    // A player can update tracking parameters just after the send click.
    // Only carry the right to restore the original input, never the send.
    if (trackingOnly && restoringDanmaku) state.danmakuDraftRoute = seq;
    invalidatePageInitialState();
    const bridge = refreshPageInitialState();
    // An A → B → A switch can finish before B's first settle timer.
    // Compare with the last observed selection and share its in-flight
    // storage read across any intervening tracking rewrites.
    const preparing = pendingSelection?.selection === selection ? pendingSelection.ready
      : selection !== (pendingSelection?.selection ?? state.routeSelectionKey) && /^\/video\//i.test(selection)
        ? Promise.allSettled([state.prepareVideoSelection?.(selection), state.aiTitles?.reconcileAccess?.()]) : undefined;
    state.pendingVideoSelection = { selection, ready: preparing };
    const tracking = state.routeProgressOwner?.episodeTrackingReady;
    const reset = tracking ? state.routeProgressOwner.progressRetry : state.routeProgressOwner && clearing;
    const pageInitialStateReady = preparing || tracking ? Promise.allSettled([bridge, preparing, tracking]) : bridge;
    // A tracking rewrite or late heading can leave the current editor
    // intact. Recheck its actual binding when the page snapshot arrives.
    // Carry the draft across tracking rewrites, never the authority to send
    // the old request again. The route snapshot still checks the binding.
    if (trackingOnly && submission) submission.tracking = true;
    const keepDraft = sameSelection && (unchangedTitle || state.unconfirmedVideoTitle)
      && (!state.collectionEditorContext?.saving || (trackingOnly && submission));
    if (!keepDraft) {
      state.settingsOpen = false;
      state.collectionEditorOpen = false;
      state.collectionEditorContext = null;
      removeModal();
    }
    state.panelCollapseSave = null;
    state.collectionDeleteConfirmContext = null;
    state.apiRelayRetryNotice = null;
    if (typeof removeBgmApiRelayPrompt === "function") removeBgmApiRelayPrompt();
    settleInlineConfirm(false);
    state.busy = true;
    state.busyOwner = null;
    state.message = "正在等待 B站页面更新...";
    state.error = "";
    state.searchResults = [];
    if (state.routeSubjectReuse) {
      const panel = document.getElementById(PANEL_ID);
      if (panel) panel.inert = true;
      hideEpisodeTooltip();
    } else {
      render();
    }
    if (unchangedTitle) {
      const refresh = () => {
        if (seq !== routeRefreshSeq) {
          // A second metadata rewrite can overtake this bridge. A reply
          // already waiting for it must follow the newer check as well.
          const latest = playback?.automatic?.trackingReady || reset?.tracking?.ready;
          return latest === ready ? undefined : latest;
        }
        // A new sidebar selection can begin while the page-state read is pending.
        // Re-enter the normal settle checks if playback is no longer unchanged.
        if (getCurrentRouteSelectionKey() !== state.routeSelectionKey
          || getPageKey() !== state.pageKey
          || normalizeBindingToken(getPageTitle()) !== normalizeBindingToken(state.rawTitle)
          || isVideoCollectionSelectionAheadOfRoute()) {
          scheduleRouteRefresh(previousRawTitle, previousPageKey);
          return;
        }
        refreshAfterRouteChange(seq, previousRawTitle, previousPageKey, true, clearing);
      };
      const ready = Promise.resolve(pageInitialStateReady).then(refresh, refresh);
      if (playback?.automatic) playback.automatic.trackingReady = ready;
      if (reset?.publishReset) reset.tracking = { ready, successor: clearing ? owner : undefined };
      return;
    }
    [350, 900, 1800, 3000].forEach((delay, index, list) => {
      window.setTimeout(() => {
        const refresh = () => refreshAfterRouteChange(seq, previousRawTitle, previousPageKey, index === list.length - 1);
        Promise.resolve(pageInitialStateReady).then(refresh, refresh);
      }, delay);
    });
  }

  // @shared refresh-after-route-change.js

  function rememberVideoLabels(bvid, changes) {
    // A numbered H1 can make fallback labels unnecessary until the next
    // upload. Remember the labels even if the player mounts them late.
    const selector = ".video-episode-card__info-playing, .video-episode-card__info-title--active, "
      + ".bpx-player-ctrl-eplist-episodes-title.bpx-state-multi-active-item, .bpx-player-ctrl-eplist-episodes-title-text, "
      + ".media-title, .media-info-title, .media-name, .tit, .cur-list .on, .episode-list .active, .ep-list .active, .list-box .on, "
      + ".video-pod__item.simple .simple-base-item.active.head .title[title], "
      + "[class*='eplist'][class*='active'], [class*='episode'][class*='active'], [class*='Episode'][class*='active']";
    const scan = root => {
      for (const node of root.querySelectorAll(selector)) isCurrentVideoLabel(node, bvid);
    };
    if (!changes) return scan(document);
    // Seek bars, counters and danmaku change constantly. Only examine new
    // subtrees or the node whose label changed. Never rescan the document.
    for (const change of changes) {
      const target = change.target?.nodeType === 1 ? change.target : change.target?.parentElement;
      if (target?.matches?.(selector)) isCurrentVideoLabel(target, bvid);
      for (const node of change.addedNodes || []) {
        if (node.nodeType !== 1) continue;
        if (node.matches(selector)) isCurrentVideoLabel(node, bvid);
        if (node.childElementCount) scan(node);
      }
    }
  }

  function refreshPageContext() {
    const rawTitle = getPageTitle();
    state.pageKey = getPageKey();
    const selection = getCurrentRouteSelectionKey();
    // Tracking parameters and part changes do not resolve a missing uploader.
    if (state.waitingForOwnerCard && state.routeSelectionKey.replace(/:p\d+$/, "") !== selection.replace(/:p\d+$/, "")) {
      state.waitingForOwnerCard = null;
      state.replacingOwnerCard = false;
    }
    const bvid = /^\/video\/(BV\w+):p\d+$/i.exec(selection)?.[1];
    if (bvid && selection.replace(/:p\d+$/, "") !== state.routeSelectionKey.replace(/:p\d+$/, "")) rememberVideoLabels(bvid);
    state.routeSelectionKey = selection;
    state.rawTitle = rawTitle;
    state.pageTitle = resolveCurrentPageTitle(rawTitle);
    state.currentEpisodeNo = isCurrentVideoAutoProgressDisabled({ observeSeasonEpisode: true })
      ? null
      : detectCurrentEpisodeNo(rawTitle);
    // Match the unbound search keyword without consulting the previous subject,
    // which is still present until the new route's binding has been resolved.
    const previewKeyword = shouldUseRawTitleForPreview(rawTitle) ? cleanTitle(rawTitle)
      : getCurrentSeasonSearchKeyword() || getCurrentPageSearchKeyword() || cleanTitle(getBilibiliCollectionTitle());
    if (previewKeyword !== state.nonMainKeyword) {
      state.nonMainKeyword = "";
      state.nonMainResults = [];
      state.nonMainError = "";
      state.nonMainBusy = false;
      state.nonMainSearched = false;
      state.nonMainSearchSeq += 1;
    }
  }

  function getCurrentBinding(scheduleMigration = run => run(), { requireFresh = false } = {}) {
    if (state.message === state.bindingGuardMessage) state.message = "";
    state.bindingGuardMessage = "";
    if (state.unconfirmedVideoTitle) {
      const title = normalizeBindingToken(normalizeTitleText(getPageTitle()));
      if (title && (title !== state.unconfirmedVideoTitle
        || normalizeBindingToken(normalizeTitleText(getConfirmedArchiveTitle(state.routeSelectionKey))) === title)) {
        state.unconfirmedVideoTitle = "";
      }
    }
    const bindings = readJsonValue(STORAGE.bindings, {}, null);
    const mappings = readJsonValue(STORAGE.collectionMappings, {}, null);
    const failed = bindings === null || mappings === null;
    // A deleted key is an empty table. An unreadable one can only supply
    // the last known direct or mapped display, never aliases or writes.
    if (failed) {
      state.bindingGuardMessage = "本地绑定或合集映射读取异常，已暂停按标题自动绑定。";
      state.message = state.bindingGuardMessage;
      if (requireFresh) return null;
    }
    state.bindings = normalizeBindings(bindings ?? state.bindings);
    // Missing metadata is normal on first use. A damaged cache must not let a
    // title match silently create a new direct binding without its evidence.
    const subjectCache = readJsonValue(STORAGE.bindingSubjects, {}, null);
    state.bindingSubjects = normalizeBindingSubjects(subjectCache);
    const hasUsableCache = (id) => {
      if (subjectCache === null) return false;
      if (!subjectCache || !Object.hasOwn(subjectCache, id)) return true;
      return isUsableBindingEvidence(subjectCache[id]);
    };
    state.collectionMappings = normalizeCollectionMappings(mappings ?? state.collectionMappings);
    const collectionContext = getCurrentCollectionPartContext();
    if (collectionContext) {
      const collectionRule = getCollectionMappingRule(collectionContext);
      if (collectionRule) return Number(collectionRule.subjectId) || null;
      const isolatedSubjectId = getCollectionPartDirectBindingSubjectId(collectionContext);
      if (isolatedSubjectId) return isolatedSubjectId;
      const directSubjectId = getCurrentDirectBindingSubjectId();
      const declaredTotalEpisodes = getStoredSubjectDeclaredTotalEpisodeCount(directSubjectId);
      if (
        directSubjectId
        && declaredTotalEpisodes != null
        && isOrdinaryEpisodeCollectionForTotal(collectionContext, declaredTotalEpisodes)
      ) return directSubjectId;
      return null;
    }
    const collectionLayout = getCurrentCollectionLayoutContext();
    const directKeys = getDirectBindingKeysForCurrentPage();
    if (directKeys.some(key => state.bindings["unbound:" + key])) return null;
    // A late menu can split this BV into several seasons. Until the selected
    // row is known, read existing direct keys without creating new aliases.
    const part = /^\/video\/BV/i.test(state.routeSelectionKey) ? getCurrentVideoPartContext() : null;
    const waitingForPart = part && part.partCount > 1 && !part.title;
    const migrate = (...args) => scheduleMigration(() => migrateCurrentBindingKeys(...args));
    for (const key of directKeys) {
      const raw = state.bindings[key];
      const directSubjectId = typeof raw === "string" ? Number(raw) : raw;
      if (!Number.isSafeInteger(directSubjectId) || directSubjectId <= 0 || !canReuseOfficialDirectBinding(directSubjectId, key)) continue;
      if (failed) return directSubjectId;
      // A later exact key (for example ss after md) can still be valid.
      if (state.message === state.bindingGuardMessage) state.message = "";
      state.bindingGuardMessage = "";
      if (!waitingForPart && hasUsableCache(directSubjectId) && !/^bili:BV[\w]+:range:s\d+:\d+-\d+$/i.test(key)) migrate(directSubjectId, key);
      return directSubjectId;
    }
    if (failed || collectionLayout || waitingForPart || state.unconfirmedVideoTitle) return null;
    if (getCurrentLongVideoPartBindingKey()) return null;
    // Even an EP with missing or ambiguous media links must not inherit
    // another season's title and persist it as an exact episode binding.
    if (isOfficialBangumiPage()) return null;
    const canInfer = (id) => {
      if (hasUsableCache(id)) return canReuseTitleBinding(id);
      state.bindingGuardMessage = "本地条目缓存异常，已暂停按标题自动绑定。";
      state.message = state.bindingGuardMessage;
      return false;
    };
    const titleKey = getTitleBindingKey();
    const sameOwner = titleKey && state.bindings[titleKey];
    const sameOwnerSubjectId = typeof sameOwner === "string" ? Number(sameOwner) : sameOwner;
    if (Number.isSafeInteger(sameOwnerSubjectId) && sameOwnerSubjectId > 0 && canInfer(sameOwnerSubjectId)) {
      migrate(sameOwnerSubjectId, titleKey);
      return sameOwnerSubjectId;
    }
    const crossOwnerSubjectId = getCrossOwnerTitleBinding();
    if (crossOwnerSubjectId && canInfer(crossOwnerSubjectId)) {
      migrate(crossOwnerSubjectId, "", getTitleBindingTitleToken());
      return crossOwnerSubjectId;
    }
    const nonMainSubjectId = getNonMainTitleBinding();
    if (nonMainSubjectId && canInfer(nonMainSubjectId)) {
      migrate(nonMainSubjectId, "", getNonMainPreviewTitleToken());
      return nonMainSubjectId;
    }
    const titleInfo = getTitleBindingInfo();
    if (!state.bindingGuardMessage && titleInfo.lowConfidence && getTitleBindingSubjectIdsByToken(titleInfo.token).length) {
      state.bindingGuardMessage = "检测到低置信度标题，已有标题绑定但无法唯一、可靠地确认同一部番；请搜索并确认正确条目。";
      state.message = state.bindingGuardMessage;
    }
    return null;
  }

  // A suspended tab can miss storage events. Confirm the local account
  // before replaying the last progress notice or resuming its bindings.
  function bindPlaybackReturn(onBindingChange, refreshStorage, refreshHotkey) {
    let seen = readValue(STORAGE.episodeChange, "");
    const receive = bindEpisodeProgressChanges(() => seen);
    let changeRevision = 0;
    let revision = 0;
    let timelineDeferred = false;
    const notify = (value, missed = false) => {
      if (typeof value !== "string" || value === seen) return;
      const previous = seen;
      const tag = v => /^([a-z0-9]{1,16}:\d{1,12}):(\d{1,12})$/.exec(String(v).split("|", 12)[11] || "");
      const next = tag(value), lastSeen = tag(previous);
      const ordered = next && lastSeen && next[1] === lastSeen[1];
      if (ordered && Number(next[2]) < Number(lastSeen[2])) {
        // Recover uncovered chapters without replacing the newer snapshot.
        receive(value, false, previous, true);
        return;
      }
      if (!ordered && missed && typeof previous === "string" && previous) {
        // The same sender orders its messages. A late storage snapshot
        // cannot supersede a newer event from that page.
        const [, sender, sequence] = value.split("|", 3);
        const [, last, number] = previous.split("|", 3);
        if (sender && sender === last && Number(sequence) < Number(number)) return;
      }
      changeRevision++;
      seen = value;
      receive(value, missed, previous);
    };
    const readChange = () => readValueFresh(STORAGE.episodeChange, "").catch(() => null);
    const consumeChange = async (value, prior, current) => {
      if (!current()) return false;
      // An unrelated listener can be older than a just-committed reset.
      // Re-read once after the event. Never apply another overtaken read.
      if (prior !== changeRevision) {
        const latest = changeRevision;
        value = await readChange();
        if (latest !== changeRevision || !current()) return false;
        if (value && value !== seen) {
          const [target, sender, sequence, account] = String(seen).split("|", 4);
          const [, next, number] = value.split("|", 3);
          const other = sender && ((state.subjectId && Number(target) > 0 && Number(target) !== state.subjectId)
            || (state.accountId && Number(account) > 0 && Number(account) !== state.accountId));
          // A second snapshot can still lag behind a live event for this
          // series. Only that sender can establish a newer sequence.
          if (!other && !(sender && next === sender && Number(number) > Number(sequence))) return false;
        }
      }
      if (value === null) return null;
      if (value) notify(value, true);
      return true;
    };
    // An earlier writer can release its lock before this tab's listener
    // fires, with no queueing delay to flag that its local count is stale.
    state.catchUpEpisodeChange = async stored => {
      const prior = changeRevision, version = state.accountVersion, subject = state.subjectId;
      return consumeChange(stored ?? await readChange(), prior, () => version === state.accountVersion && subject === state.subjectId);
    };
    const reconcile = async () => {
      const request = ++revision;
      if (document.hidden) return;
      const version = state.accountVersion;
      const token = await readValueFresh(STORAGE.token, "");
      if (request !== revision || version !== state.accountVersion) return;
      syncAccessTokenFromStorage(token);
      if (!isSupportedWatchPage()) return;
      state.aiTitles?.reconcileAccess?.();
      const prior = changeRevision;
      const account = state.accountVersion;
      refreshHotkey?.();
      const fields = ["bindings", "collectionMappings", "autoWatchThresholds", "disabledAutoProgressVideos",
        "opedSkipSeconds", "opedSkips"];
      // A revocation can still be saving, or awaiting a user retry. Its
      // previous consent must not become effective again after this read.
      if (!state.apiRelayRevocationPending) fields.push("apiRelayAutoFallback");
      // Avoid loading every video's offsets for ordinary short clips or
      // official episodes. An open settings dialog can use these values too.
      const archive = /^\/video\//i.test(state.routeSelectionKey);
      if (archive || state.settingsOpen) fields.push("longVideoEpisodeGuess");
      const timeline = archive && (state.settingsOpen || state.longVideoEpisodeGuess?.active
        || getLongVideoDurationSeconds(getActiveVideoElement()) > LONG_VIDEO_MIN_DURATION_SECONDS);
      timelineDeferred = archive && !timeline;
      if (timeline) {
        fields.push("longVideoEpisodeModes", "longVideoEpisodeVideoOffsets", "longVideoEpisodeOffsets");
      }
      if (token) fields.unshift("episodeChange");
      const toggle = name => name === "longVideoEpisodeGuess" || name === "apiRelayAutoFallback";
      const current = name => state[toggle(name) ? name + "Enabled" : name];
      const previous = fields.map(current);
      // The extension refreshes its mirror in a single local read. Direct
      // userscript reads are synchronous and need no additional permission.
      if (refreshStorage) await refreshStorage(fields.map(name => STORAGE[name]));
      const values = await Promise.all(fields.map(name => {
        // Older installations can store a numeric duration instead of text.
        if (name === "opedSkipSeconds") return readValue(STORAGE[name], DEFAULT_OPED_SKIP_SECONDS, "");
        const fallback = name === "episodeChange" ? "" : toggle(name) ? "0" : "{}";
        return refreshStorage ? readValue(STORAGE[name], fallback, "") : readValueFresh(STORAGE[name], fallback).catch(() => null);
      }));
      if (request !== revision || account !== state.accountVersion) return;
      for (const [index, name] of fields.entries()) {
        const stored = values[index];
        if (name === "episodeChange") {
          if (prior === changeRevision) {
            if (stored) notify(stored, true);
          } else {
            const current = () => request === revision && account === state.accountVersion;
            await consumeChange(stored, prior, current);
            if (!current()) return;
          }
          continue;
        }
        if (!stored) continue;
        const live = current(name);
        if (name === "opedSkipSeconds") {
          if (live === previous[index] && initialNumber(stored) !== live) syncOpedSkipFromStorage(STORAGE[name], stored);
          continue;
        }
        const before = toggle(name) ? (live ? "1" : "0") : JSON.stringify(live || {});
        if (stored === before || (toggle(name) ? stored !== "0" && stored !== "1" : !isInitialRecord(tryParseJson(stored)))) continue;
        // A real edit during the read wins. Resolving the same binding can
        // also rebuild its map without changing the active playback.
        if (live !== previous[index]) {
          if (name !== "bindings" && name !== "collectionMappings") continue;
          if (before !== JSON.stringify(previous[index] || {})) continue;
        }
        if (name === "autoWatchThresholds") syncAutoWatchThresholdsFromStorage(stored);
        else if (name === "disabledAutoProgressVideos") syncVideoAutoProgressFromStorage(stored);
        else if (name === "apiRelayAutoFallback") syncApiRelayAutoFallbackFromStorage(stored);
        else if (name === "opedSkips") syncOpedSkipFromStorage(STORAGE[name], stored);
        else onBindingChange(STORAGE[name], before, stored);
      }
    };
    const resume = () => { reconcile().catch(() => {}); };
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", event => { if (event.persisted) resume(); });
    document.addEventListener("visibilitychange", resume);
    // Focus can precede the real media duration or even the active P.
    // Reuse the locked preference refresh once a long player is confirmed.
    const resumeTimeline = video => {
      if (!timelineDeferred || !Number.isFinite(video?.duration) || video.duration <= LONG_VIDEO_MIN_DURATION_SECONDS
        || video !== getActiveVideoElement()) return;
      if (!/^\/video\//i.test(state.routeRefreshPending ? getCurrentRouteSelectionKey() : state.routeSelectionKey)) return;
      timelineDeferred = false;
      onBindingChange(STORAGE.longVideoEpisodeModes);
    };
    const mediaReady = event => resumeTimeline(event.target);
    for (const name of ["loadedmetadata", "durationchange", "playing"]) document.addEventListener(name, mediaReady, true);
    let selectionRevision = 0;
    state.prepareVideoSelection = async selection => {
      const request = ++selectionRevision;
      timelineDeferred = true;
      const previous = state.disabledAutoProgressVideos;
      const version = state.accountVersion, prior = changeRevision;
      const keys = [STORAGE.disabledAutoProgressVideos, STORAGE.token];
      if (state.token) keys.push(STORAGE.episodeChange);
      // The userscript reads these maps directly in getCurrentBinding.
      // Refresh the extension's mirror before reusing a subject bundle.
      if (refreshStorage) await refreshStorage([...keys, STORAGE.bindings, STORAGE.bindingSubjects, STORAGE.collectionMappings]);
      const [value, token, episode] = await Promise.all(keys.map(key => {
        const fallback = key === STORAGE.disabledAutoProgressVideos ? "{}" : "";
        return refreshStorage ? readValue(key, fallback, "") : readValueFresh(key, fallback).catch(() => null);
      }));
      const active = () => request === selectionRevision && state.routeRefreshPending && selection === getCurrentRouteSelectionKey();
      if (!active()) return;
      if (version === state.accountVersion && token !== null) {
        syncAccessTokenFromStorage(token);
        if (episode !== undefined && version === state.accountVersion) {
          if (prior === changeRevision) {
            if (episode) notify(episode, true);
          } else {
            await consumeChange(episode, prior, () => active() && version === state.accountVersion);
            if (!active() || version !== state.accountVersion) return;
          }
        }
      }
      // The pending route will apply the new scope itself. Do not restart
      // recognition on the old episode or undo a newer live pause event.
      const stored = value && tryParseJson(value);
      if (previous === state.disabledAutoProgressVideos && isInitialRecord(stored)) {
        state.disabledAutoProgressVideos = normalizeStoredMap(stored, initialBoolean);
      }
      if (timelineDeferred) resumeTimeline(getActiveVideoElement());
    };
    return notify;
  }

  function bindCurrentBindingChanges() {
    let pending, onLongVideoChange, scheduled = false;
    const describe = (bindings, mappings) => {
      const layout = getCurrentCollectionLayoutContext(mappings);
      const part = getCurrentCollectionPartContext();
      const { rule, ambiguous } = getCollectionMappingResolution(part, mappings);
      const selected = rule || layout?.playlistRule;
      const direct = !rule && ((part && getCollectionPartDirectBindingSubjectId(part, bindings))
        || getCurrentDirectBindingSubjectId(bindings));
      const aliases = [];
      if (!direct && !layout && !isOfficialBangumiPage() && !getCurrentLongVideoPartBindingKey()
        && !getDirectBindingKeysForCurrentPage().some(key => bindings["unbound:" + key])) {
        const tokens = [getTitleBindingTitleToken(), getNonMainPreviewTitleToken()].filter(Boolean);
        for (const key of Object.keys(bindings).sort()) {
          if (key.startsWith("title:") && tokens.some(token => key.endsWith("|" + token))) aliases.push([key, bindings[key]]);
        }
      }
      const nonMain = state.aiTitles?.isNonMain?.(bindings);
      const signature = JSON.stringify([layout?.currentKind, layout?.singleEpisodeSeason, ambiguous,
        selected && { ...selected, createdAt: undefined }, direct, aliases, nonMain]);
      return { signature, subjectId: selected?.subjectId || direct, aliases, ambiguous, nonMain };
    };
    const signature = (bindings, mappings) => describe(bindings, mappings).signature;
    const editing = () => state.inlineConfirm || state.apiRelayPrompt
      || state.collectionEditorOpen || state.longVideoBindingPrompt || state.collectionDeleteConfirmContext
      || state.collectionEditContext?.deleting;
    const blocked = () => state.routeRefreshPending || state.routeSelectionKey !== getCurrentRouteSelectionKey()
      || isVideoCollectionSelectionAheadOfRoute() || editing() || state.busy;
    // Late title or uploader data can reveal a rebind before its storage event.
    // Keep one retry until the open editor or confirmation releases the page.
    // A pending storage refresh already owns that retry under the binding lock.
    state.deferBindingRefresh = retry => {
      if (pending) return Boolean(blocked());
      if (!editing()) return false;
      const route = captureRouteContext();
      state.resumeBindingRefresh = () => {
        if (blocked()) return;
        delete state.resumeBindingRefresh;
        window.setTimeout(() => { if (isRouteContextCurrent(route)) retry(); }, 0);
      };
      return true;
    };
    const schedule = () => {
      if (scheduled) return;
      delete state.resumeBindingRefresh;
      if (!isRouteContextCurrent(pending?.route)) {
        pending = null;
        return;
      }
      if (blocked()) {
        pending.deferred = true;
        state.resumeBindingRefresh = schedule;
        return;
      }
      scheduled = true;
      window.setTimeout(() => {
        const request = pending;
        withBindingsLock(async () => {
          const [bindings, mappings] = await Promise.all([
            readJsonValueFresh(STORAGE.bindings, {}),
            readJsonValueFresh(STORAGE.collectionMappings, {}),
            readValueFresh(STORAGE.bindingSubjects, "{}"),
          ]);
          if (request !== pending || !isRouteContextCurrent(request.route)) return;
          if (blocked()) {
            request.deferred = true;
            state.resumeBindingRefresh = schedule;
            return;
          }
          // A relay retry can refresh the storage snapshots while the old
          // panel is still visible. A local rebind already reset playback.
          const current = request.deferred && request.generation === state.autoWatchGeneration
            ? request.current : signature(state.bindings, state.collectionMappings);
          const next = signature(normalizeBindings(bindings), normalizeCollectionMappings(mappings));
          if ((!request.recheck && current === next) || refreshCurrentBindingIfChanged() || !state.subjectId) return;
          // The same subject can move to a different chapter or fragment.
          refreshCurrentEpisodeRecognitionState();
          render(true);
        }).catch(() => {}).finally(() => {
          scheduled = false;
          if (request !== pending) schedule();
          else if (!state.resumeBindingRefresh) pending = null;
        });
      }, 0);
    };
    const recheckBinding = current => {
      if (!pending || !isRouteContextCurrent(pending.route)) {
        resetAutoWatchObservationState();
        pending = { route: captureRouteContext(), current, generation: state.autoWatchGeneration };
      }
      pending.recheck = true;
      schedule();
    };
    // Resolving a click updates the in-memory maps. If a listener missed
    // a change, comparing those maps on focus would now hide the stale UI.
    state.checkProgressBinding = subjectId => {
      const current = signature(state.bindings, state.collectionMappings);
      const matched = getCurrentBinding(() => {}, { requireFresh: true }) === subjectId;
      if (!matched || current !== signature(state.bindings, state.collectionMappings)) {
        recheckBinding(current);
      }
      return matched;
    };
    // Bindings are shared. Only recheck actions that already expire with
    // a session change, in case their storage notice is still in transit.
    state.checkTokenRevision = (token, revision) => {
      if (typeof revision !== "string") throw new Error("无法确认当前登录状态，请刷新后重试。");
      if (!token || token !== state.token || state.tokenRevision === undefined || state.tokenRevision === revision) return;
      // The same token can return after a logout while the tab was asleep.
      syncAccessTokenFromStorage(token, true);
      throw new Error("登录状态已变更，请刷新后重试。");
    };
    state.confirmCurrentSession = async () => {
      const version = state.accountVersion;
      const token = await readValueFresh(STORAGE.token, "");
      if (version !== state.accountVersion) return false;
      if (token === String(state.token || "")) return true;
      syncAccessTokenFromStorage(token);
      return false;
    };
    // A bind may be waiting for media metadata while another tab commits
    // a different choice. Compare the live target with the displayed one.
    state.checkPendingVideoBinding = (subjectId, bindings, mappings, dismissPrompt = false) => {
      const latest = describe(bindings, mappings);
      if (!latest.subjectId || latest.subjectId === subjectId || latest.subjectId === state.subjectId) return true;
      const current = pending?.current ?? signature(state.bindings, state.collectionMappings);
      if (current === latest.signature) return true;
      recheckBinding(current);
      // A manual mode prompt closes on false. Automatic acceptance would
      // fall back to a regular bind, so stop that operation explicitly.
      if (dismissPrompt) return false;
      throw new Error("当前视频的绑定已变化，请重新确认。");
    };
    // Identification belongs to the existing binding. An unbind can finish
    // while the original prompt or the binding lock still delays the panel.
    state.isCurrentLongVideoBinding = async (subjectId, mode = "identify", automatic = false) => {
      const route = captureRouteContext();
      const [bindings, mappings] = await Promise.all([STORAGE.bindings, STORAGE.collectionMappings]
        .map(key => readJsonValueFresh(key, {})));
      if (!await state.confirmCurrentSession() || !isRouteContextCurrent(route)) return false;
      if (mode === "bind") return state.checkPendingVideoBinding(subjectId, normalizeBindings(bindings), normalizeCollectionMappings(mappings), !automatic);
      if (Number(state.subjectId) !== subjectId) return false;
      const latest = describe(normalizeBindings(bindings), normalizeCollectionMappings(mappings));
      const current = pending?.current ?? signature(state.bindings, state.collectionMappings);
      if (!pending && latest.signature !== current) {
        resetAutoWatchObservationState();
        pending = { route, current, generation: state.autoWatchGeneration };
        schedule();
      }
      if (latest.ambiguous || latest.nonMain) return false;
      if (latest.subjectId) return latest.subjectId === subjectId;
      return latest.signature === current && latest.aliases.some(([, id]) => id === subjectId);
    };
    return (key, before, after) => {
      if (key !== STORAGE.bindings && key !== STORAGE.collectionMappings) {
        onLongVideoChange ??= bindLongVideoChanges();
        return onLongVideoChange(key, before, after);
      }
      if (!isSupportedWatchPage() || state.routeRefreshPending
        || state.routeSelectionKey !== getCurrentRouteSelectionKey() || isVideoCollectionSelectionAheadOfRoute()) return;
      const event = value => key === STORAGE.bindings
        ? signature(normalizeBindings(tryParseJson(value)), state.collectionMappings)
        : signature(state.bindings, normalizeCollectionMappings(tryParseJson(value)));
      const previous = event(before), next = event(after);
      if (previous === next) return;
      // Even a fast unbind/rebind to the original ID retires old playback.
      const current = signature(state.bindings, state.collectionMappings);
      if (state.subjectId && previous === current) resetAutoWatchObservationState();
      const recheck = pending?.recheck && isRouteContextCurrent(pending.route);
      pending = { route: captureRouteContext(), current, generation: state.autoWatchGeneration, recheck };
      schedule();
    };
  }

  function canReuseOfficialDirectBinding(subjectId, bindingKey = "", reportConflict = true) {
    if (!isOfficialBangumiPage()) return true;
    // A distinct section is an independently bound work. Its parent media's
    // season number must not invalidate the exact binding for that section.
    if (bindingKey.includes("|section:") && getOfficialBangumiSectionBindingKeys().includes(bindingKey)) return true;
    const evidence = state.bindingSubjects && state.bindingSubjects[String(subjectId)];
    const names = evidence && Array.isArray(evidence.names) ? evidence.names : [];
    if (!names.length) return true;
    const titleInfo = getTitleBindingInfo();
    if (hasTitleSubdivisionConflict(titleInfo.subdivisionTitles || titleInfo.sourceTitle, names)) {
      if (!reportConflict) return false;
      state.bindingGuardMessage = "检测到官方番剧已切换季度或篇章，旧绑定缺少一致的 Part / cour / 分部证据；请重新选择 Bangumi 条目。";
      state.message = state.bindingGuardMessage;
      return false;
    }
    const currentSeason = titleInfo.seasonNo || getTitleSeasonNumber(titleInfo.sourceTitle);
    const evidenceSeasons = names.map(getTitleSeasonNumber).filter((value) => value > 0);
    const hasCurrentSeason = evidenceSeasons.includes(currentSeason);
    // Bidirectional season guard:
    // - S2+ pages reject evidence that does not claim the current season (incl. unseasoned S1 names).
    // - When both sides have known seasons, any mismatch is rejected (S1 page vs S2 evidence).
    const knownSeasonsDisagree = evidenceSeasons.length > 0 && currentSeason > 0 && !hasCurrentSeason;
    const laterSeasonWithoutMatchingEvidence = currentSeason > 1 && !hasCurrentSeason;
    if (knownSeasonsDisagree || laterSeasonWithoutMatchingEvidence) {
      if (!reportConflict) return false;
      state.bindingGuardMessage = "检测到官方番剧已切换季度，旧绑定与当前季度不一致；请为当前季度重新选择 Bangumi 条目。";
      state.message = state.bindingGuardMessage;
      return false;
    }
    return true;
  }

  // @shared migrate-current-binding-keys.js

  function injectWhenReady(forceRefresh) {
    if (!isSupportedWatchPage()) {
      cancelInjectRetry();
      return;
    }
    const existing = document.getElementById(PANEL_ID);
    if (existing && !forceRefresh) {
      repositionPanel();
      return;
    }
    if (existing) existing.remove();

    const host = findRightColumn(true);
    if (!host) {
      scheduleInjectRetry(forceRefresh);
      return;
    }
    cancelInjectRetry();

    const panel = document.createElement("section");
    panel.id = PANEL_ID;
    panel.className = "biligumi-panel";
    placePanel(host, panel);
    render();
    schedulePanelReposition();
    bindViewportLayoutEvents();
    scheduleEpisodeContextRefresh();

    if (shouldRenderFullPanel() && state.subjectId) {
      // A transient progress 404 prevents bundle reuse, but this automatic
      // read still needs to reconcile the prior route's acknowledged writes.
      const confirmed = state.collectionRefreshContext?.progressRefresh
        ? getPendingEpisodeProgress(getCollectionWriteState(Number(state.subjectId))) : undefined;
      loadSubjectBundle(null, confirmed).catch(showError);
    }
  }

  function scheduleInjectRetry(forceRefresh) {
    if (injectRetryTimer) return;
    injectRetryTimer = window.setTimeout(() => {
      injectRetryTimer = 0;
      if (!isSupportedWatchPage()) return;
      injectWhenReady(forceRefresh);
    }, 800);
  }

  function cancelInjectRetry() {
    if (!injectRetryTimer) return;
    window.clearTimeout(injectRetryTimer);
    injectRetryTimer = 0;
  }

  function findRightColumn(allowNarrow = false) {
    const playerSibling = ".bpx-player-sending-area + div";
    const selectors = [
      ".right-container",
      playerSibling,
      ".video-container-v1 .right-container",
      "#app .right",
      ".player-auxiliary-area",
      ".media-right",
      ".plp-r",
      ".plp-r-wrap",
    ];
    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (el && el.offsetWidth > 240) return el;
      // A named sidebar can start in the same fixed layout used on resize.
      // Keep the width guard for anchoring and for generic player siblings.
      if (allowNarrow && selector !== playerSibling && el && el.offsetWidth > 0 && el.offsetHeight > 0
        && window.getComputedStyle(el).visibility === "visible") return el;
    }

    const candidates = Array.from(document.querySelectorAll("aside, [class*='right'], [class*='Right']"));
    return candidates.find((el) => el.offsetWidth > 260 && el.offsetHeight > 120) || null;
  }

  function findPanelInsertReference(host) {
    const children = getVisibleChildren(host);
    const keywordReference = children.find((child) => {
      const text = (child.textContent || "").replace(/\s+/g, "");
      return ["弹幕列表", "接下来播放", "相关推荐", "相关视频", "视频推荐"].some((keyword) => text.includes(keyword));
    });
    if (keywordReference) return keywordReference;

    const deepKeywordReference = findDirectChildByText(host, ["弹幕列表", "接下来播放", "相关推荐", "相关视频", "视频推荐"]);
    if (deepKeywordReference) return deepKeywordReference;

    const directUpInfo = children.find((child) => {
      const text = (child.textContent || "").replace(/\s+/g, "");
      return text.includes("发消息") || text.includes("今天你想看些什么");
    });
    if (directUpInfo && directUpInfo.nextElementSibling && directUpInfo.nextElementSibling.id !== PANEL_ID) {
      return directUpInfo.nextElementSibling;
    }

    const deepUpInfo = findDirectChildByText(host, ["发消息", "今天你想看些什么"]);
    if (deepUpInfo && deepUpInfo.nextElementSibling && deepUpInfo.nextElementSibling.id !== PANEL_ID) {
      return deepUpInfo.nextElementSibling;
    }

    const selectorReference = [
      "[class*='danmaku']",
      "[class*='Danmaku']",
      "[class*='recommend']",
      "[class*='Recommend']",
      "[class*='rec-list']",
      "[class*='video-card']",
    ]
      .map((selector) => host.querySelector(selector))
      .map((node) => getDirectChild(host, node))
      .find((node) => node && node.id !== PANEL_ID && isVisible(node));
    if (selectorReference) return selectorReference;

    return children.length > 2 ? children[2] : null;
  }

  function placePanel(host, panel) {
    document.body.appendChild(panel);
    layoutPanelWithoutOwningBiliDom();
  }

  function schedulePanelReposition() {
    [250, 1000, 2500, 5000].forEach((delay) => {
      window.setTimeout(repositionPanel, delay);
    });
  }

  function bindViewportLayoutEvents() {
    if (window.__biligumiViewportEventsBound) return;
    window.__biligumiViewportEventsBound = true;
    window.addEventListener("scroll", () => window.requestAnimationFrame(repositionPanel), { passive: true });
    window.addEventListener("resize", () => window.requestAnimationFrame(repositionPanel), { passive: true });
    if (window.MutationObserver && document.body) {
      // A redraw can remove the anchor and insert its replacement a frame later.
      const anchors = OFFICIAL_BANGUMI_EPISODE_LIST_SELECTOR + ", .up-panel-container, .up-info-container";
      const addsAnchor = mutation => Array.from(mutation.addedNodes).some(node =>
        node.nodeType === 1 && (node.matches(anchors) || node.querySelector(anchors)));
      const observer = new MutationObserver((mutations) => {
        if (panelLayoutReservation?.target.isConnected === false
          || ((!panelLayoutReservation || panelLayoutReservation.widthOnly) && mutations.some(addsAnchor))
          || mutations.some(isBiliMusicOverlayMutation)) {
          window.requestAnimationFrame(repositionPanel);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      window.__biligumiMusicOverlayObserver = observer;
    }
  }

  function repositionPanel() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) {
      clearReservedLayoutSpace();
      return;
    }
    if (panel.parentElement !== document.body) document.body.appendChild(panel);
    layoutPanelWithoutOwningBiliDom();
  }

  function layoutPanelWithoutOwningBiliDom() {
    const panel = document.getElementById(PANEL_ID);
    const rightColumn = findRightColumn();
    const inner = rightColumn && rightColumn.querySelector(".right-container-inner");
    const upPanel = inner && inner.querySelector(".up-panel-container, .up-info-container");
    const officialAnchor = rightColumn && findOfficialBangumiLayoutAnchor(rightColumn);
    const layoutAnchor = upPanel && isVisible(upPanel)
      ? upPanel
      : (officialAnchor || (
        rightColumn && !isOfficialBangumiPage()
          ? findPanelInsertReference(rightColumn)
          : null
      ));
    if (panel) {
      panel.classList.toggle("biligumi-panel-under-bili-overlay", Boolean(rightColumn && hasOverlappingBiliMusicOverlay(rightColumn)));
    }
    if (!panel || !rightColumn || !layoutAnchor || !isVisible(layoutAnchor)) {
      if (panel) {
        const fixedRect = rightColumn && typeof rightColumn.getBoundingClientRect === "function"
          ? rightColumn.getBoundingClientRect()
          : null;
        panel.style.position = "fixed";
        panel.style.margin = "0";
        panel.style.top = "96px";
        // Page scrolling cannot reveal a fixed footer below the viewport.
        panel.style.maxHeight = "calc(100vh - 112px)";
        panel.style.overflowY = "auto";
        if (
          fixedRect
          && Number.isFinite(fixedRect.left)
          && Number.isFinite(fixedRect.width)
          && fixedRect.width > 240
        ) {
          panel.style.left = `${Math.round(fixedRect.left)}px`;
          panel.style.right = "auto";
          panel.style.width = `${Math.round(fixedRect.width)}px`;
        } else {
          panel.style.left = "auto";
          panel.style.right = "16px";
          panel.style.width = "min(350px, calc(100vw - 32px))";
        }
      }
      // A narrow sidebar can expand after the startup timers finish without
      // a viewport resize. Leave its own margin untouched while fixed.
      const narrow = panel && !rightColumn && window.ResizeObserver && findRightColumn(true);
      if (narrow) watchPanelLayoutTarget(narrow, true);
      else clearReservedLayoutSpace();
      return;
    }

    panel.style.position = "absolute";
    panel.style.margin = "0";
    panel.style.maxHeight = "";
    panel.style.overflowY = "";

    const scrollX = window.scrollX || window.pageXOffset || 0;
    const scrollY = window.scrollY || window.pageYOffset || 0;
    const rightRect = rightColumn.getBoundingClientRect();
    const anchorRect = layoutAnchor.getBoundingClientRect();
    panel.style.left = `${Math.round(rightRect.left + scrollX)}px`;
    panel.style.top = `${Math.round(anchorRect.bottom + scrollY + 12)}px`;
    panel.style.width = `${Math.round(rightRect.width)}px`;
    panel.style.right = "auto";

    const measuredReserve = Math.ceil(panel.getBoundingClientRect().height + 24);
    reserveLayoutSpace(layoutAnchor, stabilizePanelReserve(panel, measuredReserve));
  }

  function hasOverlappingBiliMusicOverlay(rightColumn) {
    const rightRect = rightColumn.getBoundingClientRect();
    return Array.from(document.querySelectorAll("#bgm-entry, #musicApp, [class*='musicPcDetailPlayer']"))
      .some((node) => isVisible(node) && isBiliMusicOverlayNode(node) && horizontallyOverlaps(node, rightRect, 0.5));
  }

  function isBiliMusicOverlayMutation(mutation) {
    const nodes = [mutation.target, ...mutation.addedNodes, ...mutation.removedNodes];
    return nodes.some((node) => isBiliMusicOverlayNode(node));
  }

  function isBiliMusicOverlayNode(node) {
    if (!node || node.nodeType !== 1) return false;
    const element = node;
    const className = String(element.className || "");
    if (element.id === "bgm-entry" || element.id === "musicApp" || className.includes("musicPcDetailPlayer")) return true;
    return Boolean(element.querySelector && element.querySelector("#bgm-entry, #musicApp, [class*='musicPcDetailPlayer']"));
  }

  function horizontallyOverlaps(node, referenceRect, minRatio) {
    const rect = node.getBoundingClientRect();
    const overlap = Math.min(rect.right, referenceRect.right) - Math.max(rect.left, referenceRect.left);
    const baseWidth = Math.min(rect.width, referenceRect.width);
    return baseWidth > 0 && overlap / baseWidth >= minRatio;
  }

  function findOfficialBangumiLayoutAnchor(rightColumn) {
    if (!isOfficialBangumiPage()) return null;
    const selectorModules = Array.from(rightColumn.querySelectorAll(OFFICIAL_BANGUMI_EPISODE_LIST_SELECTOR))
      .map((node) => getDirectChild(rightColumn, node) || node)
      .filter(isVisible);
    const semanticModule = getVisibleChildren(rightColumn).find((node) => {
      const text = (node.textContent || "").replace(/\s+/g, "");
      return /^(?:正片|选集|剧集)(?:[（(]|$)/.test(text);
    });
    const modules = Array.from(new Set([
      ...selectorModules,
      ...(semanticModule ? [semanticModule] : []),
    ]));
    const mainList = modules.find((node) => {
      const text = (node.textContent || "").replace(/\s+/g, "");
      return text.includes("正片") || text.includes("选集") || text.includes("剧集");
    });
    return mainList || modules[0] || null;
  }

  function watchPanelLayoutTarget(target, widthOnly) {
    if (panelLayoutReservation?.target !== target || panelLayoutReservation.widthOnly !== widthOnly) {
      clearReservedLayoutSpace(widthOnly);
      const next = { target, widthOnly, observer: null, resizeObserver: null };
      if (window.ResizeObserver) {
        // A list can expand long after startup. The reserved margin is
        // outside its border box, so it does not trigger another resize.
        next.resizeObserver = new ResizeObserver(() => {
          if (next === panelLayoutReservation && (!widthOnly || target.offsetWidth > 240)) {
            window.requestAnimationFrame(repositionPanel);
          }
        });
        next.resizeObserver.observe(target, { box: "border-box" });
      }
      if (!widthOnly && window.MutationObserver) {
        // Watch only the active anchor. The site can replace its inline style
        // without resizing the viewport or changing the height of the panel.
        next.observer = new MutationObserver(() => {
          if (next === panelLayoutReservation && target.style.marginBottom !== next.margin) {
            window.requestAnimationFrame(repositionPanel);
          }
        });
        next.observer.observe(target, { attributes: true, attributeFilter: ["style"] });
      }
      panelLayoutReservation = next;
    }
    return panelLayoutReservation;
  }

  function reserveLayoutSpace(target, reserve) {
    const current = watchPanelLayoutTarget(target, false);
    const style = target.style;
    const priority = style.getPropertyPriority("margin-bottom");
    if (style.marginBottom !== current.margin || priority !== current.priority) {
      current.original = style.marginBottom;
      current.priority = priority;
    }
    current.margin = `${reserve}px`;
    if (style.marginBottom !== current.margin) style.setProperty("margin-bottom", current.margin, priority);
  }

  function clearReservedLayoutSpace(resetPeak = true) {
    if (resetPeak) window.__biligumiStableReserve = 0;
    const previous = panelLayoutReservation;
    if (!previous) return;
    panelLayoutReservation = null;
    previous.observer?.disconnect();
    previous.resizeObserver?.disconnect();
    if (previous.widthOnly) return;
    const style = previous.target.style;
    if (style.marginBottom === previous.margin && style.getPropertyPriority("margin-bottom") === previous.priority) {
      style.setProperty("margin-bottom", previous.original, previous.priority);
    }
  }

  function findDirectChildByText(host, keywords) {
    const normalizedKeywords = keywords.map((keyword) => keyword.replace(/\s+/g, ""));
    const nodes = Array.from(host.querySelectorAll("*")).slice(0, 400);
    for (const node of nodes) {
      if (node.id === PANEL_ID || node.closest(`#${PANEL_ID}`)) continue;
      const text = (node.textContent || "").replace(/\s+/g, "");
      if (!text || !normalizedKeywords.some((keyword) => text.includes(keyword))) continue;
      const child = getDirectChild(host, node);
      if (child && child.id !== PANEL_ID && isVisible(child)) return child;
    }
    return null;
  }

  function getVisibleChildren(host) {
    return Array.from(host.children).filter((child) => {
      const tagName = child.tagName && child.tagName.toLowerCase();
      return child.id !== PANEL_ID && tagName !== "script" && tagName !== "style" && isVisible(child);
    });
  }

  function getDirectChild(host, node) {
    let current = node;
    while (current && current.parentElement && current.parentElement !== host) {
      current = current.parentElement;
    }
    return current && current.parentElement === host ? current : null;
  }

  function isVisible(node) {
    return Boolean(node && (node.offsetWidth || node.offsetHeight || node.getClientRects().length));
  }

  function render(preserveContent = false) {
    state.resumeBindingRefresh?.();
    state.resumeEpisodeCheck?.();
    hideEpisodeTooltip();
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    panel.inert = Boolean(state.routeRefreshPending);
    state.aiTitles?.sync();
    const inputDrafts = capturePanelInputDrafts(panel);
    // A replacement input can restore text, but not the IME's composition range.
    if (inputDrafts.some(draft => draft.focused && draft.role === "search-keyword")) preserveContent = true;
    // The previous save can take its lock or finish while the user is
    // targeting the next save. Keep the controls mounted for a current edit,
    // including the interval before the button starts matching :active.
    if (inputDrafts.some(draft => draft.edited && draft.role === "progress")) preserveContent = true;
    updateCurrentWhitelistLabel();
    syncSettingsDialog();

    if (!shouldRenderFullPanel()) {
      removeSubjectInfoPanel();
      removeCharacterStrip();
      const nonMainKeyword = getNonMainPreviewKeyword();
      const collapseStandalonePanel = !nonMainKeyword && !state.standaloneSearchExpanded && !state.longVideoBindingPrompt && !(state.inlineConfirm && state.inlineConfirm.context === "panel");
      panel.className = `biligumi-panel biligumi-free-search-panel${collapseStandalonePanel ? " biligumi-panel-collapsed" : ""}${state.nonMainBusy ? " biligumi-panel-loading" : ""}`;
      updatePanelHtml(panel, renderStandaloneSearchPanel(nonMainKeyword), preserveContent);
      bindPanelEvents();
      restorePanelInputDrafts(panel, inputDrafts, true);
      layoutPanelWithoutOwningBiliDom();
      if (nonMainKeyword) ensureNonMainPreviewSearch(nonMainKeyword);
      refreshOpedSkipButton();
      return;
    }

    panel.className = `biligumi-panel${state.panelCollapsed ? " biligumi-panel-collapsed" : ""}${isPanelLoadActive() ? " biligumi-panel-loading" : ""}`;
    const progress = getProgressInfo();
    const progressSummary = !state.collectionStatusKnown && progress.total ? `正片 ${progress.total} 集` : progress.summary;
    const safeSubjectId = Number(state.subjectId) || 0;
    const bangumiUrl = safeSubjectId ? `${BGM_WEB_BASE}/subject/${safeSubjectId}` : `${BGM_WEB_BASE}/`;
    const subjectName = state.subject ? displaySubjectName(state.subject) : "Bangumi";

    const deleting = state.collectionEditContext?.deleting ? " disabled" : "";
    const headerHtml = `
      <div class="biligumi-head" data-action="toggle-panel" title="${state.panelCollapsed ? "展开 Bangumi 面板" : "折叠 Bangumi 面板"}">
        <div class="biligumi-title" title="${escapeHtml(subjectName)}">${escapeHtml(subjectName)}</div>
        <div class="biligumi-actions" data-action="noop">
          ${state.subjectId ? `<button class="biligumi-icon-btn" data-action="unbind" title="解绑当前 B站页面"${deleting}>解绑</button>` : `<button class="biligumi-icon-btn" disabled title="当前页面未绑定">未绑</button>`}
          <button class="biligumi-icon-btn" data-action="refresh" title="刷新"${deleting}>↻</button>
          <button class="biligumi-icon-btn" data-action="settings" title="设置 Access Token / 白名单">⚙</button>
        </div>
      </div>
      ${state.panelCollapseSave?.failed ? '<div class="biligumi-notice error" role="status">面板折叠状态未保存，下次切换时会重新保存。</div>' : ""}
    `;

    if (state.panelCollapsed) {
      updatePanelHtml(panel, `${headerHtml}${renderInlineConfirm()}`, preserveContent);
      bindPanelEvents();
      restorePanelInputDrafts(panel, inputDrafts);
      layoutPanelWithoutOwningBiliDom();
      syncSubjectInfoPanel();
      syncCharacterStrip();
      refreshOpedSkipButton();
      return;
    }

    // A credential rejection may arrive while tracking is paused. Show
    // the active account gate on resume without owning the page's error.
    const panelError = state.error || (state.autoWatchAuthBlocked && state.token && state.subjectId
      && !state.busy && !state.routeRefreshPending && hasCollection() && !isCurrentVideoAutoProgressDisabled()
      ? "自动标记已暂停。Bangumi 拒绝了访问凭证，请在设置中更新 Access Token。" : "");
    updatePanelHtml(panel, `
      ${headerHtml}
      ${renderPanelProgressSlot()}
      ${renderSearchOrSubject()}
      ${renderCollectionMappingHint()}
      ${state.message ? `<div class="biligumi-notice">${escapeHtml(state.message)}</div>` : ""}
      ${panelError ? `<div class="biligumi-notice error">${escapeHtml(panelError)}</div>` : ""}
      <div class="biligumi-foot">
        <span>${state.busy ? "处理中..." : progressSummary} · v${SCRIPT_VERSION}</span>
        ${state.aiTitles?.footer() || ""}
        ${renderFooterLinks(state.subjectId ? bangumiUrl : "", "打开 Bangumi")}
      </div>
    `, preserveContent);

    bindPanelEvents();
    restorePanelInputDrafts(panel, inputDrafts);
    if (!state.subjectId && state.aiTitles) syncAiBindingSearch(panel);
    layoutPanelWithoutOwningBiliDom();
    syncSubjectInfoPanel();
    syncCharacterStrip();
    refreshOpedSkipButton();
    const inlineAutoKeyword = !state.subjectId && !state.subject
      ? state.aiTitles?.keyword() ?? getInlineAutoPreviewKeyword() : "";
    if (inlineAutoKeyword) ensureNonMainPreviewSearch(inlineAutoKeyword);
  }

  function renderFooterLinks(bangumiUrl, bangumiLabel) {
    return `<span class="biligumi-foot-links">
      <a class="biligumi-status-link" href="${BGM_STATUS_URL}" target="_blank" rel="noreferrer" title="${escapeHtml(getBangumiStatusTitle())}">${escapeHtml(bangumiStatus.issue || "查看 status")}</a>
      ${bangumiUrl ? `<a href="${escapeHtml(bangumiUrl)}" target="_blank" rel="noreferrer">${escapeHtml(bangumiLabel)}</a>` : ""}
    </span>`;
  }

  function getBangumiStatusTitle() {
    const hint = bangumiStatus.unavailable ? "暂时无法读取实时状态，点击查看状态页" : "查看 Bangumi 实时状态";
    return [hint, bangumiStatus.history].filter(Boolean).join("\n");
  }

  function summarizeBangumiStatus(components) {
    if (!Array.isArray(components)) return null;
    const services = [
      ["api", ["api.bgm.tv"]],
      ["网页", ["bgm.tv", "bangumi.tv"]],
      ["next", ["next.bgm.tv/p1"]],
    ];
    const groups = { down: [], degraded: [], ok: [] };
    for (const [name, domains] of services) {
      const readings = components.filter(item => domains.includes(item?.domain)).map(item => item.status);
      const worst = ["down", "degraded", "ok"].find(status => readings.includes(status));
      if (worst) groups[worst].push(name);
    }
    const { down, degraded, ok } = groups;
    if (!down.length && !degraded.length && !ok.length) return null;
    const issues = [];
    if (down.length) issues.push(`${down.join("、")} 中断`);
    if (degraded.length) issues.push(`${degraded.join("、")} 降级`);
    return issues.join("，");
  }

  function getBangumiStatusHistory(xml) {
    // The feed uses 23:59:59Z to sort entries by their Beijing reporting date.
    const atom = "http://www.w3.org/2005/Atom";
    const feed = new DOMParser().parseFromString(xml, "application/xml");
    const entry = feed.getElementsByTagNameNS(atom, "entry")[0];
    if (!entry) return "";
    const title = entry.getElementsByTagNameNS(atom, "title")[0]?.textContent.trim();
    const day = entry.getElementsByTagNameNS(atom, "updated")[0]?.textContent.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
    return title && day ? `最近一条订阅记录（北京时间 ${day}） ${title}` : "";
  }

  function requestBangumiStatusText(endpoint, accept) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "GET",
        url: `${BGM_STATUS_URL}api/${endpoint}`,
        headers: { Accept: accept },
        anonymous: true,
        responseType: "text",
        timeout: 5000,
        onload(response) {
          if (response.status >= 200 && response.status < 300) resolve(response.responseText);
          else reject(new Error(`状态站 HTTP ${response.status}`));
        },
        onerror: reject,
        ontimeout: reject,
        onabort: reject,
      });
    });
  }

  function refreshBangumiStatus() {
    const checkId = ++bangumiStatusCheckId;
    function update(patch) {
      if (checkId !== bangumiStatusCheckId) return;
      Object.assign(bangumiStatus, patch);
      const link = document.getElementById(PANEL_ID)?.querySelector(".biligumi-status-link");
      if (link) {
        const label = bangumiStatus.issue || "查看 status";
        if (link.textContent !== label) {
          link.textContent = label;
          layoutPanelWithoutOwningBiliDom();
        }
        link.title = getBangumiStatusTitle();
      }
    }

    const current = requestBangumiStatusText("status", "application/json")
      .then(text => summarizeBangumiStatus(JSON.parse(text)?.components))
      .catch(() => null)
      .then(issue => update({ issue: issue || "", unavailable: issue === null }));
    const history = requestBangumiStatusText("feed.atom", "application/atom+xml")
      .then(getBangumiStatusHistory)
      .catch(() => "")
      .then(history => update({ history }));
    return Promise.all([current, history]);
  }

  function updatePanelHtml(panel, html, preserveContent = false) {
    if (preserveContent && panelMarkupCache.get(panel) === html) return;
    if (preserveContent && panelMarkupCache.has(panel)) {
      const template = document.createElement("template");
      template.innerHTML = html;
      reconcilePanelChildren(panel, template.content);
    } else {
      panel.innerHTML = html;
    }
    panelMarkupCache.set(panel, html);
  }

  function reconcilePanelChildren(parent, nextParent) {
    const key = (node) => node.nodeType === 1
      ? [node.nodeName, node.id, node.getAttribute("data-role"), node.getAttribute("data-action"),
        node.getAttribute("data-episode-id"), (node.getAttribute("class") || "").split(/\s+/)[0]].join("|")
      : String(node.nodeType);
    let current = parent.firstChild;
    for (const next of Array.from(nextParent.childNodes)) {
      const nextKey = key(next);
      if (!current || key(current) !== nextKey) {
        let match = current && current.nextSibling;
        while (match && key(match) !== nextKey) match = match.nextSibling;
        const node = match || next.cloneNode(true);
        if (match && match.contains(document.activeElement)) {
          // Moving the focused row would detach it and commit unfinished IME
          // text. Move the preceding siblings past it instead (e.g. a retry notice).
          const after = match.nextSibling;
          while (current !== match) {
            const sibling = current.nextSibling;
            parent.insertBefore(current, after);
            current = sibling;
          }
        } else {
          parent.insertBefore(node, current);
        }
        current = node;
      }
      if (!current.isEqualNode(next)) {
        if (current.nodeType === 1) {
          for (const attribute of Array.from(current.attributes)) {
            if (!next.hasAttribute(attribute.name)) current.removeAttribute(attribute.name);
          }
          for (const attribute of Array.from(next.attributes)) {
            if (current.getAttribute(attribute.name) !== attribute.value) current.setAttribute(attribute.name, attribute.value);
          }
          reconcilePanelChildren(current, next);
        } else {
          current.nodeValue = next.nodeValue;
        }
      }
      current = current.nextSibling;
    }
    while (current) {
      const next = current.nextSibling;
      current.remove();
      current = next;
    }
  }

  function getPendingPanelProgressWrite() {
    return state.manualProgressWrites?.get(`${state.accountVersion}:${state.subjectId}`)?.latest || state.autoEpisodeSyncing;
  }

  function capturePanelRouteDraft() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return null;
    // Search and progress are mutually exclusive. An intermediate loading
    // skeleton can span several rewrites before either field is available.
    const folded = collapsedPanelDrafts.get(panel);
    const draft = capturePanelInputDrafts(panel, true).find(item => item.edited)
      || folded?.drafts.find(item => item.edited);
    if (!draft || !isPanelInputDraftContextCurrent(draft.context, true)) return null;
    return {
      role: draft.role, value: draft.value, edited: true, focused: false,
      standalone: folded?.standalone ?? !shouldRenderFullPanel(),
      expanded: state.standaloneSearchExpanded,
      context: { ...draft.context, editedDuring: null },
    };
  }

  function capturePanelInputDrafts(panel, allowHrefChange = false) {
    const drafts = [];
    if (!panel || typeof panel.querySelector !== "function") return drafts;
    ["search-keyword", "progress"].forEach((role) => {
      const input = panel.querySelector(`[data-role='${role}']`);
      if (!input) return;
      const context = panelInputDraftContexts.get(input);
      if (!isPanelInputDraftContextCurrent(context, allowHrefChange)) return;
      const focused = document.activeElement === input;
      // A passive read can arrive while a user is re-entering the displayed
      // count, including between pressing Update and releasing the button.
      const pending = context.editing || context.editedDuring ? getPendingPanelProgressWrite() : null;
      const submitting = pending && pending !== state.autoEpisodeSyncing;
      const editing = context.editing && (focused || (document.activeElement && !submitting
        && document.activeElement === panel.querySelector("[data-action='save-progress']")));
      const edited = input.value !== input.defaultValue || Boolean(editing || (context.editedDuring && context.editedDuring === pending));
      if (!edited && !focused) return;
      drafts.push({
        role,
        value: input.value,
        edited,
        editing,
        focused,
        context,
        selectionStart: typeof input.selectionStart === "number" ? input.selectionStart : null,
        selectionEnd: typeof input.selectionEnd === "number" ? input.selectionEnd : null,
      });
    });
    return drafts;
  }

  function restorePanelInputDrafts(panel, drafts, standalone = false) {
    if (!panel || !Array.isArray(drafts)) return;
    // Folding or loading can temporarily remove the fields. Keep edits local
    // to this panel, without stealing focus when the field reappears.
    const saved = collapsedPanelDrafts.get(panel);
    collapsedPanelDrafts.delete(panel);
    const collapsed = standalone ? !state.standaloneSearchExpanded : state.panelCollapsed;
    const pending = !state.routeRefreshPending && state.routePanelDraft;
    if (pending) {
      state.routePanelDraft = null;
      if (pending.standalone === standalone && !drafts.some(draft => draft.edited)) drafts = [pending];
    }
    if (saved?.standalone === standalone && (!drafts.length
      || (saved.waitingForProgress && !drafts.some(draft => draft.edited)))) drafts = saved.drafts;
    if (!drafts.length) return;
    // A failed load can temporarily show a search box in place of the
    // progress field. Keep the count unless the user edits that search.
    const waitingForProgress = !collapsed && !standalone && !state.subjectSearchOpen && drafts[0].role === "progress";
    const awaitingField = state.subjectId && !state.subject && (!state.error || waitingForProgress)
      && !panel.querySelector(`[data-role='${drafts[0].role}']`);
    if (collapsed || awaitingField) {
      const edits = drafts.filter(draft => draft.edited && isPanelInputDraftContextCurrent(draft.context))
        .map(draft => ({ ...draft, focused: false }));
      if (edits.length) collapsedPanelDrafts.set(panel, { standalone, drafts: edits, waitingForProgress });
      return;
    }
    drafts.forEach((draft) => {
      if (!isPanelInputDraftContextCurrent(draft.context)) return;
      const input = panel.querySelector(`[data-role='${draft.role}']`);
      if (!input) return;
      if (draft.editing) panelInputDraftContexts.get(input).editing = true;
      if (draft.edited && draft.context.editedDuring && input.defaultValue === draft.value) {
        panelInputDraftContexts.get(input).editedDuring = draft.context.editedDuring;
      }
      if (draft.focused && document.activeElement === input && input.value === draft.value) return;
      if (draft.edited && input.value !== draft.value) input.value = draft.value;
      if (!draft.focused) return;
      input.focus({ preventScroll: true });
      if (draft.selectionStart != null && typeof input.setSelectionRange === "function") {
        try {
          input.setSelectionRange(draft.selectionStart, draft.selectionEnd != null ? draft.selectionEnd : draft.selectionStart);
        } catch (_error) {
          // Some input types (e.g. number) do not support selection ranges.
        }
      }
    });
  }

  function bindPanelInputDrafts(panel) {
    ["search-keyword", "progress"].forEach((role) => {
      const input = panel.querySelector(`[data-role='${role}']`);
      if (!input) return;
      const previousContext = panelInputDraftContexts.get(input);
      if (!previousContext && role === "progress") {
        // Re-entering the old count while a write is pending is a new target.
        // Scope it to that write so untouched fields keep following readbacks.
        input.addEventListener?.("input", event => {
          if (!event.isTrusted) return;
          const context = panelInputDraftContexts.get(input);
          context.editing = true;
          const pending = getPendingPanelProgressWrite();
          if (pending?.progressInput !== undefined) delete pending.progressInput;
          context.editedDuring = input.value === input.defaultValue ? pending : null;
        });
        input.addEventListener?.("blur", event => {
          if (!panelInputDraftContexts.get(input).editing) return;
          const finish = () => { panelInputDraftContexts.get(input).editing = false; };
          const next = event.relatedTarget;
          if (next && next === panel.querySelector("[data-action='save-progress']")) {
            next.addEventListener("blur", finish, { once: true });
          } else finish();
        });
      }
      if (previousContext && !isPanelInputDraftContextCurrent(previousContext)) input.value = input.defaultValue;
      panelInputDraftContexts.set(input, {
        pageKey: state.pageKey,
        routeSelectionKey: state.routeSelectionKey,
        routeSeq: routeRefreshSeq,
        href: location.href,
        subjectId: state.subjectId,
        token: state.token,
        accountVersion: state.accountVersion,
        // A replacement collection can share the same subject and page.
        deletionVersion: role === "progress"
          ? state.collectionWrites?.get(`${state.accountVersion}:${state.subjectId}`)?.deletionVersion ?? 0 : undefined,
      });
    });
  }

  function isPanelInputDraftContextCurrent(context, allowHrefChange = false) {
    return Boolean(context
      && context.pageKey === state.pageKey
      && context.routeSelectionKey === state.routeSelectionKey
      && context.routeSeq === routeRefreshSeq
      && (allowHrefChange || context.href === location.href)
      && context.subjectId === state.subjectId
      && context.token === state.token
      && (context.deletionVersion === undefined
        || context.deletionVersion === (state.collectionWrites?.get(`${state.accountVersion}:${state.subjectId}`)?.deletionVersion ?? 0))
      && context.accountVersion === state.accountVersion);
  }

  function syncSubjectInfoPanel() {
    if (!state.subjectInfoPanelEnabled || !shouldRenderFullPanel() || !state.subjectId || !state.subject) {
      removeSubjectInfoPanel();
      return;
    }

    const host = findSubjectInfoInsertHost();
    if (!host) {
      scheduleSubjectInfoSyncRetry();
      return;
    }
    cancelSubjectInfoSyncRetry();

    let box = document.getElementById(SUBJECT_INFO_ID);
    if (!box) {
      box = document.createElement("section");
      box.id = SUBJECT_INFO_ID;
    }
    box.className = host.officialCompact
      ? "biligumi-subject-overview biligumi-subject-official-compact"
      : host.sideLayout
        ? "biligumi-subject-overview biligumi-subject-sidebar"
        : "biligumi-subject-overview";

    if (host.mode === "after" && box.previousElementSibling !== host.node) {
      host.node.insertAdjacentElement("afterend", box);
    } else if (host.mode === "before" && box.nextElementSibling !== host.node) {
      host.node.parentElement.insertBefore(box, host.node);
    }
    syncSubjectSideLayout(host);

    updatePanelHtml(box, renderSubjectInfoPanel(), true);
  }
