  function init() {
    refreshBangumiStatus();
    bindAccessTokenChanges();
    normalizeStoredWhitelist();
    refreshPageContext();
    state.subjectId = getCurrentBinding();
    injectWhenReady();
    if (isExtensionUpdateCheckActive()) checkExtensionUpdate().catch(() => {});
    observeRouteChanges();
    bindAutoWatchProgressEvents();
    bindOpedSkipButtonEvents();
    bindDanmakuEnhancementEvents();
  }
