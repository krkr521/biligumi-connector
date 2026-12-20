  function bindAccessTokenChanges() {
    if (typeof GM_addValueChangeListener !== "function") return;
    for (const key of [STORAGE.opedSkipSeconds, STORAGE.opedSkips]) {
      GM_addValueChangeListener(key, (_key, _previous, value, remote) => {
        if (remote) syncOpedSkipFromStorage(key, value);
      });
    }
    // Notifications can arrive after a newer edit. Use the stored snapshot
    // for playback and keep a pause transition even if it already ended.
    GM_addValueChangeListener(STORAGE.autoWatchThresholds, (key, _previous, _value, remote) => {
      if (remote) syncAutoWatchThresholdsFromStorage(readValue(key, "{}", ""));
    });
    GM_addValueChangeListener(STORAGE.disabledAutoProgressVideos, (key, oldValue, newValue, remote) => {
      if (!remote) return;
      invalidateVideoPauseChange(oldValue, newValue);
      syncVideoAutoProgressFromStorage(readValue(key, "{}", ""));
    });
    GM_addValueChangeListener(STORAGE.apiRelayAutoFallback, (_key, _previous, value, remote) => {
      if (remote) syncApiRelayAutoFallbackFromStorage(value);
    });
    GM_addValueChangeListener(STORAGE.token, (_key, _previous, nextToken, remote) => {
      if (remote) syncAccessTokenFromStorage(nextToken);
    });
  }
