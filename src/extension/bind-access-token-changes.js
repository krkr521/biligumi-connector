  function bindAccessTokenChanges() {
    tokenStorageChangeHandler = syncAccessTokenFromStorage;
    relayStorageChangeHandler = syncApiRelayAutoFallbackFromStorage;
    videoProgressStorageChangeHandler = {
      invalidate: invalidateVideoPauseChange,
      sync: syncVideoAutoProgressFromStorage,
    };
    thresholdStorageChangeHandler = syncAutoWatchThresholdsFromStorage;
    opedStorageChangeHandler = syncOpedSkipFromStorage;
  }
