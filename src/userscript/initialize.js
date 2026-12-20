  function init() {
    state.aiTitles = createAiTitles();
    refreshBangumiStatus();
    bindAccessTokenChanges();
    const onEpisodeChange = bindEpisodeProgressChanges();
    if (typeof GM_addValueChangeListener === "function") {
      GM_addValueChangeListener(STORAGE.episodeChange, (_key, _previous, value, remote) => {
        if (remote) onEpisodeChange(value);
      });
    }
    normalizeStoredWhitelist();
    refreshPageContext();
    state.subjectId = getCurrentBinding();
    injectWhenReady();
    if (isScriptUpdateCheckActive()) checkScriptUpdate().catch(() => {});
    observeRouteChanges();
    bindAutoWatchProgressEvents();
    bindScriptUpdateReturnReload();
    bindOpedSkipButtonEvents();
    bindDanmakuEnhancementEvents();
  }
