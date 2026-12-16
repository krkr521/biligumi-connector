  function init() {
    refreshBangumiStatus();
    bindAccessTokenChanges();
    normalizeStoredWhitelist();
    refreshPageContext();
    state.subjectId = getCurrentBinding();
    injectWhenReady();
    if (isScriptUpdateCheckActive()) checkScriptUpdate().catch(() => {});
    observeRouteChanges();
    hookHistoryNavigation();
    bindAutoWatchProgressEvents();
    bindScriptUpdateReturnReload();
    bindOpedSkipButtonEvents();
    bindDanmakuEnhancementEvents();
  }
