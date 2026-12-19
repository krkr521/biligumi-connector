  function bindAccessTokenChanges() {
    if (typeof GM_addValueChangeListener !== "function") return;
    for (const key of [STORAGE.opedSkipSeconds, STORAGE.opedSkips]) {
      GM_addValueChangeListener(key, (_key, _previous, value, remote) => {
        if (remote) syncOpedSkipFromStorage(key, value);
      });
    }
    GM_addValueChangeListener(STORAGE.autoWatchThresholds, (_key, _previous, value, remote) => {
      if (remote) syncAutoWatchThresholdsFromStorage(value);
    });
    GM_addValueChangeListener(STORAGE.disabledAutoProgressVideos, (_key, _previous, value, remote) => {
      if (remote) syncVideoAutoProgressFromStorage(value);
    });
    GM_addValueChangeListener(STORAGE.apiRelayAutoFallback, (_key, _previous, value, remote) => {
      if (remote) syncApiRelayAutoFallbackFromStorage(value);
    });
    GM_addValueChangeListener(STORAGE.token, (_key, _previous, nextToken, remote) => {
      if (remote) syncAccessTokenFromStorage(nextToken);
    });
  }
