  function bindAccessTokenChanges() {
    tokenStorageChangeHandler = syncAccessTokenFromStorage;
    relayStorageChangeHandler = syncApiRelayAutoFallbackFromStorage;
    videoProgressStorageChangeHandler = syncVideoAutoProgressFromStorage;
  }
