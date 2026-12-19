  function bindAccessTokenChanges() {
    if (typeof GM_addValueChangeListener !== "function") return;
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
