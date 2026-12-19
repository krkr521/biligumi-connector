  function bindAccessTokenChanges() {
    tokenStorageChangeHandler = syncAccessTokenFromStorage;
    relayStorageChangeHandler = syncApiRelayAutoFallbackFromStorage;
    videoProgressStorageChangeHandler = syncVideoAutoProgressFromStorage;
    thresholdStorageChangeHandler = syncAutoWatchThresholdsFromStorage;
    opedStorageChangeHandler = syncOpedSkipFromStorage;
  }
