  // @platform handle-panel-click.js

  function handlePanelKeydown(event) {
    if (state.routeRefreshPending) return;
    if (!event.isTrusted) return;
    if (event.key === "Escape") {
      const settings = document.getElementById(SETTINGS_ID);
      if (state.inlineConfirm && state.inlineConfirm.context === "panel" && !(settings && settings.contains(event.target))) {
        event.preventDefault();
        event.stopPropagation();
        settleInlineConfirm(false);
      }
      return;
    }
    if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return;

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
    const tags = parseTags(input.value);
    if (!tags.includes(tag) && tags.length < 10) tags.push(tag);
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

  function setScoreDetailMode(mode) {
    const nextMode = normalizeScoreDetailMode(mode);
    if (nextMode === state.scoreDetailMode) return;
    state.scoreDetailMode = nextMode;
    writeValue(STORAGE.scoreDetailMode, state.scoreDetailMode);
    render();
  }

  // @platform toggle-standalone-search-expanded.js

  async function cycleCollectionType() {
    const order = [3, 2, 1, 4, 5];
    const current = getCollectionType();
    const next = order[(Math.max(0, order.indexOf(current)) + 1) % order.length];
    await updateCollection({ type: next });
  }

  async function searchSubjects(options = {}) {
    const searchId = ++subjectSearchSeq;
    const origin = {
      pageKey: state.pageKey,
      routeSeq: routeRefreshSeq,
      href: location.href,
      subjectId: state.subjectId,
      token: state.token,
    };
    const isRequestActive = () => searchId === subjectSearchSeq
      && origin.pageKey === state.pageKey
      && origin.routeSeq === routeRefreshSeq
      && origin.href === location.href
      && origin.token === state.token;
    const isCurrent = () => isRequestActive() && origin.subjectId === state.subjectId;
    clearLongVideoBindingPrompt();
    const keyword = options.keyword ?? getSearchKeywordFromInput({ allowFallback: options.allowFallback !== false });
    if (!keyword) throw new Error("请输入番名再搜索");
    // Keep replacement controls mounted when setBusy clears an earlier load error,
    // even if the old subject data arrives after the search.
    if (state.subjectId && !state.subject) state.subjectSearchOpen = true;
    if (state.apiRelayRetryNotice?.mode === "search") state.apiRelayRetryNotice = null;
    if (options.openWeb) openBangumiSearch(keyword);

    const directSubjectId = parseBangumiSubjectId(keyword);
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
      state.searchResults = response.data || [];
      state.message = state.searchResults.length ? "请选择正确的 Bangumi 条目绑定。" : "没有搜到结果，可以换个关键词。";
      state.error = "";
      state.busy = false;
      render();
      checkAutoWatchProgress().catch((error) => {
        if (isCurrent()) showError(error);
      });
    } catch (error) {
      if (isCurrent()) throw error;
    }
  }

  function clearSearchResults() {
    subjectSearchSeq += 1;
    if (state.subject) state.subjectSearchOpen = false;
    state.searchResults = [];
    clearLongVideoBindingPrompt();
    state.message = "";
    state.error = "";
    state.busy = false;
    render();
  }

  function getSearchKeywordFromInput(options = {}) {
    const input = document.querySelector(`#${PANEL_ID} [data-role='search-keyword']`);
    const typed = input && input.value.trim();
    if (typed) return typed;
    return options.allowFallback === false ? "" : suggestSearchKeyword();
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
    if (state.apiRelayRetryNotice?.mode === "preview") state.apiRelayRetryNotice = null;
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
    const response = await bgmRequest("/v0/search/subjects?limit=2", {
      relayMode: "preview",
      relayKeyword: keyword,
      relayScope,
      method: "POST",
      body: { keyword, sort: "match", filter: { type: [2] } },
      dedup: true,
    });
    if (seq !== state.nonMainSearchSeq) return;
    state.nonMainResults = (response.data || []).slice(0, 2);
    state.nonMainBusy = false;
    state.nonMainError = "";
    state.nonMainSearched = true;
    render();
  }
