  function init() {
    refreshBangumiStatus();
    bindAccessTokenChanges();
    normalizeStoredWhitelist();
    refreshPageContext();
    state.subjectId = getCurrentBinding();
    injectWhenReady();
    if (isExtensionUpdateCheckActive()) checkExtensionUpdate().catch(() => {});
    observeRouteChanges();
    hookHistoryNavigation();
    bindAutoWatchProgressEvents();
    bindOpedSkipButtonEvents();
    bindDanmakuEnhancementEvents();
  }
