  function handlePanelClick(event) {
    const panel = document.getElementById(PANEL_ID);
    const settings = document.getElementById(SETTINGS_ID);
    const apiRelay = document.getElementById(API_RELAY_ID);
    const inPanel = Boolean(panel && panel.contains(event.target));
    const inSettings = Boolean(settings && settings.contains(event.target));
    const inApiRelay = Boolean(apiRelay && apiRelay.contains(event.target));
    if (!inPanel && !inSettings && !inApiRelay) return;
    // A background refresh can focus a panel button behind the dialog.
    // Its keyboard click must not replace the draft or submit another change.
    if (state.routeRefreshPending || (settings && inPanel && !inSettings)) {
      blockPanelEvent(event);
      return;
    }
    if (!event.isTrusted) {
      blockPanelEvent(event);
      return;
    }

    const target = event.target.closest("[data-action]");
    const actionRoot = inPanel ? panel : (inSettings ? settings : apiRelay);
    if (!target || !actionRoot || !actionRoot.contains(target)) return;

    const action = target.dataset.action;
    if (action === "noop") return;
    if (!shouldHandleModalAction(event, actionRoot, target, action)) {
      blockPanelEvent(event);
      return;
    }

    blockPanelEvent(event);

    handlePanelClick.pendingCollectionDialog = null;
    if (action === "bind" && (target.disabled || state.aiTitles?.bindingPending?.())) return;
    if (state.collectionEditContext?.deleting && (action === "refresh" || action === "unbind")) return;
    if (state.collectionDeleteConfirmContext !== null && action !== "confirm-delete-collection" && action !== "cancel-delete-collection") {
      state.collectionDeleteConfirmContext = null;
    }

    if (action === "toggle-panel") togglePanelCollapsed();
    if (action === "toggle-standalone-search") toggleStandaloneSearchExpanded();
    if (action === "set-score-mode") setScoreDetailMode(target.dataset.mode).catch(showError);
    // The page can remount its part menu between rendering and clicking.
    if ((action === "set-auto-progress-mode" || action === "capture-long-video-video-offset"
      || action === "clear-long-video-video-offset") && !getCurrentVideoProgressKey()) {
      render(true);
      return;
    }
    if (action === "set-auto-progress-mode") {
      setCurrentVideoAutoProgressDisabled(target.dataset.mode === "paused").catch(showError);
    }
    if (action === "capture-long-video-video-offset") {
      captureLongVideoVideoOffsetFromPlayer().catch(showError);
    }
    if (action === "clear-long-video-video-offset") {
      clearLongVideoVideoOffset()
        .then((cleared) => {
          if (cleared) {
            state.error = "";
            state.message = "已清除本视频专属首集开始时间。";
            if (!isCurrentVideoAutoProgressDisabled()) {
              const video = getActiveVideoElement();
              if (video) refreshLongVideoEpisodeGuess(video);
            }
            remountSettingsDialog();
            render();
          }
        })
        .catch(showError);
    }
    if (action === "settings") openSettings();
    if (inPanel && action === "ai-recognize") state.aiTitles?.retry();
    if (action === "settings-cancel") closeSettings();
    if (action === "settings-discard" && inSettings) closeSettings({ discard: true });
    handlePlatformAction(action);
    if (action === "settings-reset") resetSettingsToDefaults().catch((error) => showSettingsSaveError(error, settings));
    if (action === "clear-settings-token") queueClearSavedAccessToken();
    if (action === "open-whitelist-space") openWhitelistSpace(target);
    if (action === "delete-whitelist-item") deleteWhitelistSettingItem(target).catch(showError);
    if (action === "edit-rate") setEditorRate(Number(target.dataset.rate));
    if (action === "add-edit-tag") addEditorTag(target.dataset.tag || "");
    if (action === "add-whitelist") addCurrentPageToWhitelist().catch(showError);
    if (action === "refresh") {
      if (!collapsedPanelDrafts.get(panel)?.waitingForProgress) collapsedPanelDrafts.delete(panel);
      refreshBangumiStatus();
      const pending = pruneBgmApiRelayPrompt();
      if (pending) settleBgmApiRelayPrompt("official", { readsOnly: true });
      const notice = getCurrentBgmApiRelayRetryNotice();
      const retryImages = !notice || notice.mode === "subject" ? captureFailedSubjectImageRetry() : undefined;
      if (notice) retryBgmApiRelayNotice().then(retryImages).catch(showError);
      // A pending retry can already be resuming a replacement search.
      // Reloading the old subject would close the search and hide its results.
      else if (!pending || (state.subjectId && !state.subjectSearchOpen)) {
        // On an unbound official page the render below starts the preview.
        // Release its cached result or failure only on an explicit refresh.
        if (!state.subjectId && state.characterStripEnabled && !state.previewCharacterBusy && isOfficialBangumiPage()) {
          state.previewSubject = null;
          state.previewImageRelayBase = "";
          state.previewCharacters = [];
          state.previewCharacterError = "";
          state.previewCharacterFailedKey = "";
        }
        loadSubjectBundle(null, undefined, "", true).then(retryImages).catch(showError);
      }
    }
    if (action === "refresh-non-main") retryNonMainPreviewSearch();
    if (action === "search") searchSubjects().catch(showError);
    if (action === "open-bangumi-search") openBangumiSearchFromInput();
    if (action === "clear-search") clearSearchResults();
    if (action === "bind" || (action === "edit-collection-mapping" && state.subjectId)) {
      // An older ID lookup can still be in flight while a candidate is visible.
      const subjectId = action === "bind" ? target.dataset.subjectId : state.subjectId;
      supersedeSubjectSearch();
      if (state.longVideoBindingPrompt?.mode === "bind") clearLongVideoBindingPrompt({ render: true });
      // Once superseded the lookup cannot clear its own status. The new
      // binding may end early if the player switches parts before it loads.
      if (state.busy && !state.busyOwner) {
        state.busy = false;
        state.busyOwner = null;
        state.message = "";
        render();
      }
      requestBindSubject(Number(subjectId)).catch(showError);
    }
    if (action === "inline-confirm-accept") settleInlineConfirm(true);
    if (action === "inline-confirm-secondary") settleInlineConfirm("secondary");
    if (action === "inline-confirm-cancel") settleInlineConfirm(false);
    if (action === "dismiss-api-relay") settleBgmApiRelayPrompt("cancel");
    if (action === "retry-official-api") settleBgmApiRelayPrompt("official");
    if (action === "use-api-relay") settleBgmApiRelayPrompt(target.dataset.relay || "cancel");
    if (action === "dismiss-api-relay-retry") dismissBgmApiRelayRetryNotice();
    if (action === "retry-official-api-notice") retryBgmApiRelayNotice("official").catch(showError);
    if (action === "use-api-relay-notice") retryBgmApiRelayNotice(target.dataset.relay || "cancel").catch(showError);
    if (action === "confirm-long-video-bind") resolveLongVideoBindingPrompt(true).catch(showError);
    if (action === "decline-long-video-bind") resolveLongVideoBindingPrompt(false).catch(showError);
    if (action === "retry-long-video-bind-wait") retryLongVideoBindingWait();
    if (action === "cancel-long-video-bind") cancelLongVideoBindingPrompt();
    if (inPanel && action === "remove-playlist-range") removeStalePlaylistRange().catch(showError);
    if (action === "unbind") unbindSubject().catch(showError);
    if (action === "edit-collection" || action === "delete-collection") {
      const open = action === "edit-collection" ? openCollectionEditor : showCollectionDeleteConfirmation;
      if (!state.token || !state.confirmCurrentSession) return open();
      // A later click, a settings dialog or a navigation can supersede
      // this intention while another tab's account change is still in transit.
      const context = captureCollectionOperationContext();
      // The click targeted an existing record. A late 404 must not turn
      // its editor into a POST, or a replacement inherit the old click.
      const writes = getCollectionWriteState(context.subjectId);
      const deletion = writes.deletionVersion;
      const marker = handlePanelClick.pendingCollectionDialog = {};
      const current = () => handlePanelClick.pendingCollectionDialog === marker
        && !state.routeRefreshPending && !state.settingsOpen && !state.collectionEditorOpen
        && isCollectionOperationContextCurrent(context) && hasCollection() && writes.deletionVersion === deletion;
      return state.confirmCurrentSession().then(confirmed => {
        if (confirmed && current()) open();
      }).catch(error => { if (current()) showError(error); });
    }
    if (action === "collection-cancel") closeCollectionEditor();
    if (action === "collection-save") saveCollectionEditor().catch(showError);
    if (action === "set-collection-type") updateCollection({ type: Number(target.dataset.type) }).catch(showError);
    if (action === "cancel-delete-collection") cancelCollectionDeleteConfirmation();
    if (action === "confirm-delete-collection") confirmDeleteCollection().catch(showError);
    if (action === "cycle-type") cycleCollectionType().catch(showError);
    if (action === "rate-star") rateSubject(Number(target.dataset.rate)).catch(showError);
    if (action === "rate-clear") rateSubject(0).catch(showError);
    if (action === "save-progress") saveProgressFromInput().catch(showError);
    if (action === "toggle-episode") toggleEpisode(Number(target.dataset.episodeId), target.dataset.done === "1").catch(showError);
  }

  function blockPanelEvent(event) {
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
  }

  function handleUpdateRequest(request) {
    const settings = document.getElementById(SETTINGS_ID)?.querySelector(".biligumi-update-meta");
    const host = settings || document.getElementById(PANEL_ID)?.querySelector(".biligumi-update-banner");
    if (!host) return request.catch(showError);
    // Keep a late failure attached to its original dialog and attempt.
    host.querySelector("[data-role='update-error']")?.remove();
    const warning = document.createElement("div");
    warning.dataset.role = "update-error";
    warning.className = settings ? "biligumi-update-status warning" : "biligumi-notice error";
    warning.setAttribute("role", "alert");
    warning.hidden = true;
    host.appendChild(warning);
    request.then(() => warning.remove(), (error) => {
      warning.textContent = error?.message || String(error);
      warning.hidden = false;
    });
  }

  // @platform handle-panel-click.js

  function handlePanelKeydown(event) {
    if (state.routeRefreshPending) return;
    if (!event.isTrusted || event.isComposing || event.keyCode === 229) return;
    if (event.key !== "Escape" && event.key !== "Enter") return;
    // A redraw can leave focus on the body while a modal is still open.
    if (document.getElementById(SETTINGS_ID)) return;
    if (event.key === "Escape") {
      if (state.inlineConfirm?.context === "panel") {
        if (state.apiRelayPrompt && document.getElementById(API_RELAY_ID)?.contains(event.target)) return;
        event.preventDefault();
        event.stopPropagation();
        // Escape dismisses the prompt without taking its secondary action.
        settleInlineConfirm(false);
      }
      return;
    }
    const panel = document.getElementById(PANEL_ID);
    if (!panel || !panel.contains(event.target)) return;

    const input = event.target.closest("[data-role='search-keyword']");
    if (!input || !panel.contains(input)) return;

    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();

    if (input.closest(".biligumi-free-search-panel")) {
      openBangumiSearchFromInput();
      return;
    }
    searchSubjects().catch(showError);
  }

  function handlePanelContextMenu(event) {
    if (state.routeRefreshPending) return;
    const panel = document.getElementById(PANEL_ID);
    if (!panel || !panel.contains(event.target)) return;

    const target = event.target.closest("[data-action='toggle-episode']");
    if (!target || !panel.contains(target)) return;
    if (!event.isTrusted) return;

    const discussionUrl = getEpisodeDiscussionUrl(target.dataset.episodeId);
    if (!discussionUrl) return;

    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();

    const opened = window.open(discussionUrl, "_blank", "noopener,noreferrer");
    if (opened) opened.opener = null;
  }

  function handleRatePreviewEvent(event) {
    const star = event.target.closest("[data-rate]");
    if (!star) return;
    previewRate(Number(star.dataset.rate));
  }

  function handleRatePreviewLeave(event) {
    const starBox = event.currentTarget;
    const next = event.relatedTarget;
    if (next && starBox.contains(next)) return;
    previewRate(getRate());
  }

  function previewRate(score) {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const safeScore = Math.max(0, Math.min(10, Number(score) || 0));
    const label = panel.querySelector("[data-role='rate-preview']");
    if (label) label.textContent = formatRatePreview(safeScore);
    panel.querySelectorAll(".biligumi-star").forEach((star) => {
      const value = Number(star.dataset.rate) || 0;
      star.classList.toggle("preview", value <= safeScore);
      star.classList.toggle("active", value <= safeScore);
    });
  }

  function setEditorRate(rate) {
    const safeRate = Math.max(0, Math.min(10, Math.round(Number(rate) || 0)));
    const dialog = document.getElementById(SETTINGS_ID);
    if (!dialog) return;
    const input = dialog.querySelector("[data-role='edit-rate']");
    const label = dialog.querySelector("[data-role='edit-rate-label']");
    if (input) input.value = String(safeRate);
    if (label) label.textContent = formatRatePreview(safeRate);
    dialog.querySelectorAll("[data-action='edit-rate']").forEach((star) => {
      star.classList.toggle("active", Number(star.dataset.rate) <= safeRate);
      star.classList.toggle("preview", false);
    });
  }

  function previewEditorRate(rate) {
    const dialog = document.getElementById(SETTINGS_ID);
    if (!dialog) return;
    const safeRate = Math.max(0, Math.min(10, Math.round(Number(rate) || 0)));
    const label = dialog.querySelector("[data-role='edit-rate-label']");
    if (label) label.textContent = formatRatePreview(safeRate);
    dialog.querySelectorAll("[data-action='edit-rate']").forEach((star) => {
      star.classList.toggle("preview", Number(star.dataset.rate) <= safeRate);
    });
  }

  function restoreEditorRatePreview() {
    const dialog = document.getElementById(SETTINGS_ID);
    const input = dialog && dialog.querySelector("[data-role='edit-rate']");
    if (!input) return;
    previewEditorRate(Number(input.value));
    dialog.querySelectorAll("[data-action='edit-rate']").forEach((star) => star.classList.remove("preview"));
  }

  function addEditorTag(tag) {
    const input = document.querySelector(`#${SETTINGS_ID} [data-role='edit-tags']`);
    if (!input || !tag) return;
    const editor = state.collectionEditorContext;
    const saved = editor?.initialCollection?.tags;
    const restored = input.value === input.defaultValue?.replace(/[\r\n]/g, "");
    const tags = parseTags(input.value, saved, restored ? undefined : editor?.selectedTags);
    if (tags.includes(tag) || tags.length >= 10) return;
    tags.push(tag);
    if (editor) editor.selectedTags = tags;
    input.value = tags.join(" ");
  }

  function isPanelSleeping() {
    if (shouldRenderFullPanel()) return state.panelCollapsed;
    const nonMainKeyword = getNonMainPreviewKeyword();
    return !nonMainKeyword
      && !state.standaloneSearchExpanded
      && !state.longVideoBindingPrompt
      && !(state.inlineConfirm && state.inlineConfirm.context === "panel");
  }

  // @platform panel-collapse.js

  async function setScoreDetailMode(mode) {
    const nextMode = normalizeScoreDetailMode(mode);
    const failure = "评分显示模式保存失败，请重试。";
    // Another tab may have changed the saved mode. Commit each explicit
    // choice in click order and only switch the display after confirmation.
    try {
      await withBindingsLock(() => writeValueAsync(STORAGE.scoreDetailMode, nextMode));
      state.scoreDetailMode = nextMode;
      if (state.error === failure) state.error = "";
    } catch (_) {
      state.error = failure;
    }
    render();
  }

  // @platform toggle-standalone-search-expanded.js

  async function cycleCollectionType() {
    const order = [3, 2, 1, 4, 5];
    const current = getCollectionType();
    const next = order[(Math.max(0, order.indexOf(current)) + 1) % order.length];
    await updateCollection({ type: next });
  }

  function parseSubjectSearchResults(response) {
    const results = response?.data;
    if (!Array.isArray(results) || results.some(subject => !Number.isSafeInteger(subject?.id) || subject.id <= 0)) {
      throw new Error("Bangumi 搜索结果格式异常，请重试。");
    }
    return results;
  }

  function supersedeSubjectSearch() {
    // Invalidate before dismissing so unrelated confirmations stay open.
    const searchId = ++subjectSearchSeq;
    const pending = state.inlineConfirm;
    if (pending?.context === "panel" && pending.isCurrent && !pending.isCurrent()) settleInlineConfirm(false);
    return searchId;
  }

  // A typed work name can be searched immediately. An ID or a subject URL
  // uses the same button to bind directly, including when submitted by Enter.
  function syncAiBindingSearch(panel) {
    const button = panel.querySelector('[data-action="search"]');
    if (!button || (button.disabled && !button.hasAttribute("data-ai-waiting"))) return;
    const input = panel.querySelector('[data-role="search-keyword"]');
    if (!input) return;
    const pending = state.aiTitles?.bindingPending?.();
    if (pending && !panelEventNodes.has(input)) {
      panelEventNodes.add(input);
      input.addEventListener("input", () => syncAiBindingSearch(panel));
    }
    const keyword = pending && getSearchKeywordFromInput();
    if (pending && (!keyword || parseBangumiSubjectId(keyword))) {
      button.disabled = true;
      button.dataset.aiWaiting = "";
      button.title = keyword ? "AI 正在识别，完成后可绑定" : "AI 正在识别，可输入番名手动搜索";
    } else if (button.hasAttribute("data-ai-waiting")) {
      button.disabled = false;
      delete button.dataset.aiWaiting;
      button.removeAttribute("title");
    }
  }

  async function searchSubjects(options = {}) {
    const keyword = options.keyword ?? getSearchKeywordFromInput({ allowFallback: options.allowFallback !== false });
    // An AI title such as "86" is a literal query, never a binding command.
    const directSubjectId = options.literal ? null : parseBangumiSubjectId(keyword);
    if ((!keyword || directSubjectId) && state.aiTitles?.bindingPending?.()) return;
    const searchId = supersedeSubjectSearch();
    const origin = {
      pageKey: state.pageKey,
      routeSeq: routeRefreshSeq,
      href: location.href,
      subjectId: state.subjectId,
      token: state.token,
      accountVersion: state.accountVersion,
    };
    const isRequestActive = () => searchId === subjectSearchSeq
      && origin.pageKey === state.pageKey
      && origin.routeSeq === routeRefreshSeq
      && origin.href === location.href
      && origin.token === state.token
      && origin.accountVersion === state.accountVersion;
    const isCurrent = () => isRequestActive() && origin.subjectId === state.subjectId;
    clearLongVideoBindingPrompt();
    if (!keyword) throw new Error("请输入番名再搜索");
    // Keep replacement controls mounted when setBusy clears an earlier load error,
    // even if the old subject data arrives after the search.
    if (state.subjectId && !state.subject) state.subjectSearchOpen = true;
    if (state.apiRelayRetryNotice?.mode === "search") state.apiRelayRetryNotice = state.apiRelayRetryNotice.next || null;
    if (state.apiRelayRetryNotice?.mode === "subject") state.apiRelayRetryNotice = null;
    if (options.openWeb) openBangumiSearch(keyword);

    if (directSubjectId) {
      try {
        await bindSubjectFromDirectInput(directSubjectId, isRequestActive, options.relayScope);
      } catch (error) {
        if (isRequestActive()) throw error;
      }
      return;
    }
    try {
      setBusy("正在搜索 Bangumi...");
      const response = await bgmRequest("/v0/search/subjects?limit=8", {
        relayMode: "search",
        relayKeyword: keyword,
        relayScope: options.relayScope,
        method: "POST",
        body: { keyword, sort: "match", filter: { type: [2] } },
        dedup: true,
      });
      if (!isCurrent()) return;
      state.searchResults = parseSubjectSearchResults(response);
      state.message = state.searchResults.length ? "请选择正确的 Bangumi 条目绑定。" : "没有搜到结果，可以换个关键词。";
      state.error = "";
      state.busy = false;
      state.busyOwner = null;
      render();
      checkAutoWatchProgress().catch((error) => {
        if (isCurrent()) showError(error);
      });
    } catch (error) {
      if (isCurrent()) throw error;
    }
  }

  function clearSearchResults() {
    supersedeSubjectSearch();
    if (state.subject) state.subjectSearchOpen = false;
    state.searchResults = [];
    clearLongVideoBindingPrompt();
    state.message = "";
    state.error = "";
    state.busy = false;
    state.busyOwner = null;
    render();
  }

  function getSearchKeywordFromInput(options = {}) {
    const input = document.querySelector(`#${PANEL_ID} [data-role='search-keyword']`);
    const typed = input && input.value.trim();
    if (typed) return typed;
    return options.allowFallback === false ? "" : state.aiTitles?.inputKeyword() ?? suggestSearchKeyword();
  }

  function openBangumiSearchFromInput() {
    const keyword = getSearchKeywordFromInput({ allowFallback: false });
    if (!keyword) {
      showError(new Error("请输入番名再打开 Bangumi 搜索"));
      return;
    }
    openBangumiSearch(keyword);
  }

  function openBangumiSearch(keyword) {
    const url = getBangumiSearchUrl(keyword);
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (opened) opened.opener = null;
  }

  function getBangumiSearchUrl(keyword) {
    const directSubjectId = parseBangumiSubjectId(keyword);
    if (directSubjectId) return `${BGM_WEB_BASE}/subject/${directSubjectId}`;
    return `${BGM_WEB_BASE}/subject_search/${encodeURIComponent(String(keyword || "").trim())}?cat=all`;
  }

  function ensureNonMainPreviewSearch(keyword, relayScope = null) {
    if (state.routeRefreshPending) return;
    const searchKeyword = String(keyword || "").trim();
    if (!searchKeyword) return;
    if (state.nonMainKeyword === searchKeyword && (state.nonMainBusy || state.nonMainSearched || state.nonMainError)) return;
    const seq = ++state.nonMainSearchSeq;
    if (state.apiRelayRetryNotice?.mode === "preview") state.apiRelayRetryNotice = state.apiRelayRetryNotice.next || null;
    state.nonMainKeyword = searchKeyword;
    state.nonMainBusy = true;
    state.nonMainError = "";
    state.nonMainResults = [];
    state.nonMainSearched = false;
    const promise = loadNonMainPreviewCandidates(searchKeyword, seq, relayScope)
      .catch((error) => {
        if (seq !== state.nonMainSearchSeq) return;
        state.nonMainBusy = false;
        state.nonMainSearched = true;
        state.nonMainError = error && error.message ? error.message : "轻量匹配失败。";
        render();
      })
      .finally(() => {
        if (nonMainPreviewRequests.get(searchKeyword) === promise) nonMainPreviewRequests.delete(searchKeyword);
      });
    nonMainPreviewRequests.set(searchKeyword, promise);
    render();
  }

  function retryNonMainPreviewSearch(relayScope = null, retryKeyword = "") {
    const keyword = retryKeyword || state.nonMainKeyword || getNonMainPreviewKeyword() || getInlineAutoPreviewKeyword();
    state.nonMainKeyword = "";
    state.nonMainResults = [];
    state.nonMainError = "";
    state.nonMainBusy = false;
    state.nonMainSearched = false;
    state.nonMainSearchSeq += 1;
    ensureNonMainPreviewSearch(keyword, relayScope);
  }

  async function loadNonMainPreviewCandidates(keyword, seq, relayScope = null) {
    const limit = state.aiTitles?.keyword() === keyword ? 8 : 2;
    const response = await bgmRequest("/v0/search/subjects?limit=" + limit, {
      relayMode: "preview",
      relayKeyword: keyword,
      relayScope,
      method: "POST",
      body: { keyword, sort: "match", filter: { type: [2] } },
      dedup: true,
    });
    if (seq !== state.nonMainSearchSeq) return;
    state.nonMainResults = parseSubjectSearchResults(response).slice(0, limit);
    if (limit > 2) state.aiTitles?.preparePreview?.();
    state.nonMainBusy = false;
    state.nonMainError = "";
    state.nonMainSearched = true;
    render();
  }
