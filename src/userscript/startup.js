  let settingsPersistQueue = Promise.resolve();
  let routeRefreshSeq = 0;
  let scriptUpdateCheckSeq = 0;
  let subjectSearchSeq = 0;
  let subjectBindRequestSeq = 0;
  let scriptUpdateCheckPromise = null;
  let scriptUpdateCheckFailed = false;
  let scriptUpdateOpening = false;
  let scriptUpdateReturn = null;
  let scriptUpdateState = readCachedScriptUpdateState();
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

  // @shared ai-client.ts

  // @shared ai-models.ts

  // @shared ai-form.ts

  state.opedSkipHotkey = normalizeHotkey(readValue(STORAGE.opedSkipHotkey, DEFAULT_OPED_SKIP_HOTKEY));
  init();
