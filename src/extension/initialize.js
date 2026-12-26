  function init() {
    state.aiTitles = createAiTitles();
    refreshBangumiStatus();
    bindAccessTokenChanges();
    bindingStorageChangeHandler = bindCurrentBindingChanges();
    episodeStorageChangeHandler = bindPlaybackReturn(bindingStorageChangeHandler, refreshChromeStorage);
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
