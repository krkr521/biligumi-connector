  let settingsPersistQueue = Promise.resolve();
  let routeRefreshSeq = 0;
  let extensionUpdateCheckSeq = 0;
  let subjectSearchSeq = 0;
  let subjectBindRequestSeq = 0;
  let extensionUpdateCheckPromise = null;
  let extensionUpdateChecking = false;
  let extensionUpdateCheckFailed = false;
  let extensionUpdateOpening = false;
  let extensionUpdateState = {
    status: "idle",
    currentVersion: SCRIPT_VERSION,
    remoteVersion: "",
    source: null,
    checkedAt: 0,
  };
  let longVideoBindWaitSeq = 0;
  let longVideoBindWaitTimer = 0;
  let episodeContextRefreshSeq = 0;
  let episodeContextRefreshTimer = 0;
  let episodeContextObserver = null;
  let episodeContextObserverStopTimer = 0;
  let subjectInfoSyncTimer = 0;
  let characterStripSyncTimer = 0;
  let injectRetryTimer = 0;
  let autoWatchTimeupdateLastRunAt = 0;
  let longVideoAutoAcceptInFlight = false;

  init();
  bindExtensionBridge();
