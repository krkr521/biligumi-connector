  function init() {
    state.aiTitles = createAiTitles();
    refreshBangumiStatus();
    bindAccessTokenChanges();
    const onBindingChange = bindCurrentBindingChanges();
    const onEpisodeChange = bindPlaybackReturn(onBindingChange, undefined, syncOpedSkipHotkeyFromStorage);
    if (typeof GM_addValueChangeListener === "function") {
      for (const key of [STORAGE.bindings, STORAGE.collectionMappings, STORAGE.longVideoEpisodeModes,
        STORAGE.longVideoEpisodeVideoOffsets, STORAGE.longVideoEpisodeOffsets, STORAGE.longVideoEpisodeGuess]) {
        GM_addValueChangeListener(key, (_key, before, after, remote) => {
          if (remote) onBindingChange(key, before, after);
        });
      }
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
