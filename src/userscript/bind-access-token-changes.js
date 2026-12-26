  function bindAccessTokenChanges() {
    if (typeof GM_addValueChangeListener !== "function") return;
    GM_addValueChangeListener(STORAGE.opedSkipHotkey, (_key, _previous, _value, remote) => {
      if (remote) syncOpedSkipHotkeyFromStorage();
    });
    for (const key of [STORAGE.opedSkipSeconds, STORAGE.opedSkips]) {
      GM_addValueChangeListener(key, (_key, _previous, _value, remote) => {
        if (remote) syncOpedSkipFromStorage(key, readValue(key, key === STORAGE.opedSkips ? "{}" : DEFAULT_OPED_SKIP_SECONDS, ""));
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
    GM_addValueChangeListener(STORAGE.apiRelayAutoFallback, (key, _previous, _value, remote) => {
      if (remote) syncApiRelayAutoFallbackFromStorage(readValue(key, "0"));
    });
    GM_addValueChangeListener(STORAGE.token, (key, previous, nextToken, remote) => {
      if (!remote) return;
      // An old replacement can arrive after the user switched back. Keep
      // the current selection, but retire work from before the interruption.
      const token = readValue(key, "");
      syncAccessTokenFromStorage(token, !!token && token === previous && previous !== nextToken);
    });
  }
