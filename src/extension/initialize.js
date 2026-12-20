  function init() {
    state.aiTitles = createAiTitles();
    refreshBangumiStatus();
    bindAccessTokenChanges();
    episodeStorageChangeHandler = bindEpisodeProgressChanges();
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
