"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, extractConstants, runInSandbox } = require("./_source");

const noop = () => {};
const flush = () => new Promise((resolve) => setImmediate(resolve));

function harness(file) {
  const source = readSource(file);
  const writes = [], recorded = [], timers = [];
  const video = { duration: 100, currentTime: 0 };
  const state = {
    subjectId: 101, pageKey: "BVtest", bindings: { BVtest: 101 }, token: "test", accountVersion: 1, collectionWrites: new Map(),
    autoEpisodeSyncing: false, autoEpisodeSyncLastKey: "", autoWatchFailures: {}, currentEpisodeNo: 1,
  };
  const update = async (mutate) => mutate(state.bindings);
  const load = async () => {
    state.collection = scope.mergePendingCollection({ type: 3, rate: 4 });
    state.episodes = [{ id: state.subjectId * 10 + 1, sort: 1, type: 0 }];
    state.episodeCollections = [];
  };
  const scope = {
    state, subjectSearchSeq: 0, subjectBindRequestSeq: 0, finishPanelLoad: noop, routeRefreshSeq: 1, location: { href: "https://www.bilibili.com/video/BVtest" },
    window: { setTimeout: (callback) => timers.push(callback) },
    isSupportedWatchPage: () => true, isVideoCollectionSelectionAheadOfRoute: () => false,
    isCurrentVideoAutoProgressDisabled: () => false, isCurrentCollectionPartAutoMarkEligible: () => true,
    getActiveVideoElement: () => video, getAutoWatchThreshold: () => 80, getAutoWatchScopeKey: () => "scope",
    AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: 300, getLongVideoEpisodeModeDecision: () => false,
    refreshLongVideoEpisodeGuess: () => null, maybeOfferLongVideoAutoIdentify: noop,
    recordCurrentCollectionSegmentProgressIfNeeded: async () => true, clearCurrentCollectionSegmentProgress: noop,
    recordEpisodeSync: ([id]) => recorded.push(id), formatEpisodeSort: String, getEpisodeDisplayNo: () => 1,
    bgmRequest(path, { body }) {
      const done = Promise.withResolvers();
      writes.push({ path, id: body.episode_id?.[0], ...done });
      return done.promise;
    },
    getCurrentCollectionPartContext: () => null, getCollectionPartBindingKey: () => "",
    getCurrentVideoPartContext: () => null, getCurrentAvEpisodePart: () => null,
    getCurrentLongVideoBindingSource: () => null, getBindingKeysForCurrentPage: () => ["BVtest"],
    requestInlineConfirm: async () => true, updateBindings: update, withBindingsLock: task => task(),
    buildCollectionRangeBindingProposal: async () => null, buildLongVideoRangeGroupBindingProposal: async () => null,
    getStoredSubjectDeclaredTotalEpisodeCount: () => null, resolveLongVideoBindingSubject: (id) => ({ id }),
    getPageTitle: () => "第1集", getSeriesTitle: () => "", detectCurrentEpisodeNo: () => 1, refreshStandaloneEpisodeInference: async () => null,
    clearLongVideoEpisodeModeDecision: noop, removeSubjectInfoPanel: noop, removeCharacterStrip: noop,
    longVideoBindWaitSeq: 0, longVideoBindWaitTimer: 0, render: noop, loadSubjectBundle: load,
  };
  const names = [
    "checkAutoWatchProgress", "cancelPendingAutoWatch", "getLongVideoPartCacheKey", "getAutoWatchProgressSample", "getAutoWatchFailureRecord", "clearAutoWatchFailureRecord",
    "captureCollectionOperationContext", "isCollectionOperationContextCurrent", "patchEpisodes", "getCollectionWriteState", "retireCollectionProgress", "getPendingEpisodeProgress", "isEpisodeWriteUncertain",
    "expireEpisodeAcknowledgements", "confirmEpisodeProgress",
    "hasCollection", "ensureCollectionForEpisodeSync", "getEpisodeSortValue", "getNormalEpisodes", "getEpisodeCollectionType",
    "getCurrentNormalEpisode", "isCurrentEpisodeNumber", "updateAutoWatchJumpState", "applySingleEpisodeProgress",
    "resetSubjectSessionState", "writeCollectionEdit", "handleCollectionOperationFailure", "bindSubject", "unbindSubject", "refreshCurrentEpisodeRecognitionState", "resetAutoWatchObservationState",
    "rateSubject", "ensureToken", "getCollectionType", "getRateLevel", "mergePendingCollection", "collectionMatchesPatch",
    "clearLongVideoBindingPrompt", "stopLongVideoBindingWaitLoop",
    "captureRouteContext", "isRouteContextCurrent", "ensureRouteContext",
  ];
  runInSandbox(names.map((name) => extractFunction(source, name, {
    async: source.includes("  async function " + name + "("),
  })).join("\n"), scope);
  load();
  async function crossThreshold() {
    video.currentTime = 79;
    await scope.checkAutoWatchProgress();
    video.currentTime = 81;
    return scope.checkAutoWatchProgress();
  }
  return { scope, writes, recorded, timers, crossThreshold };
}

function directWatch(file, { av = false, group = false } = {}) {
  const source = readSource(file);
  const { scope, crossThreshold } = harness(file);
  const path = av ? "/video/av123/" : "/video/BVtest";
  const part = "bili:BVTEST:p2";
  const range = "bili:BVTEST:range:s1:1-24";
  const storage = {
    bindings: { [group ? range : av ? path : "BVtest"]: 101 }, modes: {}, videos: {}, owners: {}, reads: 0, writes: 0,
    whitelist: '["42"]', listReads: 0, paused: {}, thresholds: { scope: 80 }, mappings: {},
  };
  const patches = [];
  Object.assign(scope.state, {
    pageKey: path, bindings: structuredClone(storage.bindings), whitelist: ["42"],
    disabledAutoProgressVideos: {}, autoWatchThresholds: { ...storage.thresholds },
  });
  Object.assign(scope, {
    location: new URL("https://www.bilibili.com" + path + (group ? "?p=2" : "")),
    STORAGE: {
      bindings: "bindings", longVideoEpisodeModes: "modes", longVideoEpisodeVideoOffsets: "videos", longVideoEpisodeOffsets: "owners",
      whitelist: "whitelist", disabledAutoProgressVideos: "paused", autoWatchThresholds: "thresholds", collectionMappings: "mappings",
    },
    getPageOwnerInfo: () => ({ mid: "42" }),
    isNonMainEpisodeTitle: title => title === "PV",
    isWhitelistNewsNonMainTitle: title => title === "news",
    readValueFresh: async key => { storage.listReads++; return storage[key]; },
    navigator: {}, bindingsUpdateQueue: Promise.resolve(), URL,
    DEFAULT_LONG_VIDEO_EPISODE_OFFSET_SECONDS: 7200,
    DEFAULT_AUTO_WATCH_THRESHOLD: 50, getOfficialBangumiPlayingEpisodeId: () => "",
    getLongVideoOwnerKey: () => "mid:42",
    getCurrentCollectionLayoutContext: () => group ? { currentKind: "long-range" } : null,
    getCurrentLongVideoPartBindingKey: () => group ? part : "",
    getCurrentLongVideoRangeGroupKey: () => range,
    getOfficialBangumiSectionBindingKeys: () => [], getOfficialBangumiBaseBindingKeys: () => [],
    getStableBiliSubjectKey: () => "", canReuseOfficialDirectBinding: () => true,
    readJsonValueFresh: async key => { storage.reads++; return structuredClone(storage[key]); },
    writeJsonValueAsync: async (key, values) => { storage.writes++; storage[key] = structuredClone(values); },
    bgmRequest: async (url, { body }) => { patches.push([url, body.episode_id[0]]); },
  });
  const names = ["getBvIdFromUrl", "getDirectBindingKeysForCurrentPage", "getCurrentDirectBindingSubjectId",
    "getWhitelistCandidates", "normalizeWhitelistToken", "isWhitelistedPage", "matchesWhitelistEntry",
    "stripWhitelistComment", "sanitizeWhitelistToken", "isSuspiciousWhitelistToken", "storedWhitelistText", "parseList", "tryParseJson",
    "isOfficialBangumiPage", "isNonMainPreviewPage", "shouldUseRawTitleForPreview", "shouldRenderFullPanel", "isAutoWatchPageAllowed",
    "normalizeBindings", "normalizeCollectionMappings", "normalizeCollectionMappingRule",
    "withBindingsLock", "isAutoWatchDirectBindingCurrent", "recordCurrentCollectionSegmentProgressIfNeeded",
    "normalizeStoredMap", "initialBoolean", "initialNumber", "isInitialRecord", "normalizeLongVideoOffsetSeconds",
    "getAutoWatchThreshold", "normalizeAutoWatchThreshold", "applyStoredAutoWatchThresholds", "getCurrentVideoProgressKey", "isCurrentVideoAutoProgressDisabled",
    "getLongVideoLegacyDecisionKey", "getCurrentPartNoFromUrl", "getLongVideoDecisionKey", "isExplicitLongVideoPartRange",
    "getStoredLongVideoEpisodeModeDecision", "getLongVideoEpisodeModeDecision", "getLongVideoVideoOffsetSeconds", "getLongVideoOffsetSeconds", "isAutoWatchLongVideoContextCurrent",
    "mergeBindingKeys", "updateBindings"];
  runInSandbox(names.map(name => extractFunction(source, name, {
    async: source.includes("  async function " + name + "("),
  })).join("\n"), scope);
  return { scope, crossThreshold, storage, patches, part };
}

function ordinaryPlaylist(file) {
  const watch = directWatch(file);
  const { scope } = watch;
  const source = readSource(file);
  const titles = ["EP1", "EP2", "EP1", "EP2"];
  const current = { bvid: "BVTEST", partNo: 3, partCount: 4, title: titles[2] };
  scope.location.search = "?p=3";
  scope.state.routeSelectionKey = "/VIDEO/BVTEST:p3";
  scope.state.collectionMappings = {};
  Object.assign(scope, {
    ...extractConstants(source, ["MIN_COLLECTION_PARSED_PARTS", "MAX_COLLECTION_SEGMENTS"]),
    getCurrentVideoPartContext: () => current, getVideoPartListNodes: () => [],
    getCurrentRouteSelectionKey: () => "/VIDEO/BVTEST:p3",
    getTitleBindingKey: () => "title:series",
    getCollectionPartRows: () => titles.map((title, i) => ({ title, partNo: i + 1, parsed: null })),
    getQualifiedCollectionPartRows: () => [], hasMultipleEpisodeLabels: () => false,
  });
  runInSandbox(["getCurrentCollectionLayoutContext", "getCurrentCollectionPartContext", "getBindingKeysForCurrentPage",
    "getPlaylistRangeRows", "getPlaylistRangeAt", "sameCollectionMappingRule",
    "parseLongVideoPartTitle", "normalizeEpisodeSeparators", "parseChineseNumber"]
    .map(name => extractFunction(source, name)).join("\n"), scope);
  assert.equal(scope.getCurrentCollectionLayoutContext(), null);
  const rule = {
    seasonKey: "playlist", sourceStart: 3, sourceEnd: 4, targetStart: 1, subjectId: 202,
    segmentCount: 1, autoProgress: true, partTitles: titles.slice(2),
  };
  return { ...watch, rule, titles };
}

function bindingEvents(file) {
  const watch = ordinaryPlaylist(file);
  const { scope, storage } = watch;
  const { state } = scope;
  const source = readSource(file);
  const timers = [], loads = [], renders = [];
  scope.syncAccessTokenFromStorage = token => {
    if (state.token === token) return;
    state.token = token;
    state.accountVersion++;
  };
  scope.STORAGE.bindingSubjects = "subjects";
  scope.episodeContextRefreshSeq = 1;
  storage.subjects = {};
  Object.assign(scope, {
    getTitleBindingTitleToken: () => "series", getNonMainPreviewTitleToken: () => "",
    getTitleBindingKey: () => "title:42|series", getTitleBindingInfo: () => ({}),
    getCrossOwnerTitleBinding: () => null, getNonMainTitleBinding: () => null, canReuseTitleBinding: () => true,
    migrateCurrentBindingKeys: noop, readJsonValue: key => structuredClone(storage[key]),
    shouldRenderFullPanel: () => true, loadSubjectBundle: async () => { loads.push(state.subjectId); },
    showError: assert.fail, render: () => renders.push([state.subjectId, state.currentEpisodeNo]),
    detectCurrentEpisodeNo: () => scope.getCollectionMappedEpisodeNo(scope.getCurrentCollectionPartContext()) ?? 1,
    window: { setTimeout: callback => timers.push(callback) },
  });
  runInSandbox(["getCollectionMappingRules", "getCollectionMappingResolution", "getCollectionMappingRule",
    "getCollectionMappedEpisodeNo", "getCollectionPartDirectBindingSubjectId", "getCollectionPartBindingKey",
    "normalizeBindingSubjects", "isUsableBindingEvidence", "refreshCurrentBindingIfChanged", "getCurrentBinding",
    "bindCurrentBindingChanges", "refreshEpisodeContextIfChanged"].map(name => extractFunction(source, name)).join("\n"), scope);
  const notify = scope.bindCurrentBindingChanges();
  const change = (key, value) => {
    const previous = storage[key];
    storage[key] = value;
    notify(key, JSON.stringify(previous), JSON.stringify(value));
  };
  const settle = async () => {
    await flush();
    while (timers.length) {
      timers.shift()();
      await flush();
    }
  };
  return { ...watch, state, timers, loads, renders, change, notify, settle };
}

function longVideoEvents(file) {
  const watch = bindingEvents(file);
  const { scope, state, storage } = watch;
  const source = readSource(file);
  const key = scope.getLongVideoDecisionKey();
  const offset = { value: "00:00:00" }, guess = { checked: false };
  const dialog = { querySelector: selector => selector.includes("offset") ? offset : guess };
  const snapshot = { ownerKey: "mid:42", longVideoEpisodeOffsets: 0, longVideoEpisodeGuessEnabled: false };
  scope.STORAGE.longVideoEpisodeGuess = "guess";
  Object.assign(storage, { modes: { [key]: true }, videos: { [key]: 0 }, owners: { "mid:42": 0 }, guess: 0 });
  Object.assign(state, { longVideoEpisodeModes: { ...storage.modes }, longVideoEpisodeOffsets: { ...storage.owners },
    longVideoEpisodeVideoOffsets: { ...storage.videos }, longVideoEpisodeGuessEnabled: false, autoWatchLastVideoTime: 78 });
  Object.assign(scope, {
    document: { getElementById: () => dialog }, SETTINGS_ID: "settings", settingsDialogSnapshots: new Map([[dialog, snapshot]]),
    getLongVideoDurationSeconds: () => 9240, LONG_VIDEO_MIN_DURATION_SECONDS: 7200,
    refreshLongVideoSettingsHelp: noop, pad2: number => String(number).padStart(2, "0"),
    readValueFresh: async name => JSON.stringify(storage[name]),
  });
  runInSandbox(["bindLongVideoChanges", "syncLongVideoSettingsDraft", "refreshVideoAutoProgressMode", "formatTimecode", "parseTimecode"]
    .map(name => extractFunction(source, name)).join("\n"), scope);
  return { ...watch, key, offset, guess, snapshot };
}

function splitPlaylist(file) {
  const watch = ordinaryPlaylist(file);
  const { scope, storage, rule, titles } = watch;
  const { state } = scope;
  const source = readSource(file);
  titles.splice(2, 2, "第1话 上", "第1话 下");
  Object.assign(rule, { subjectId: 101, sourceEnd: 3, segmentCount: 2, partTitles: titles.slice(2), targetEpisodeIds: [1011] });
  Object.assign(storage, { token: state.token, progress: {}, mappings: { BVTEST: [rule] } });
  Object.assign(state, { accountId: 11, currentEpisodeNumberSource: "ordinal", collectionSegmentProgress: {},
    collectionMappings: scope.normalizeCollectionMappings(storage.mappings) });
  Object.assign(scope.STORAGE, { token: "token", collectionSegmentProgress: "progress" });
  Object.assign(scope, extractConstants(source, ["COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS", "COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES"]),
    { isCurrentOrdinaryEpisodeCollection: () => false, getCurrentRouteSelectionKey: () => state.routeSelectionKey });
  const names = ["getCollectionMappingRules", "getCollectionMappingResolution", "getCollectionMappingRule",
    "getCollectionMappedEpisodeNo", "isPlaylistTargetCurrent", "isCurrentCollectionPartAutoMarkEligible",
    "getCollectionSegmentProgressKey", "getCollectionSegmentCount", "normalizeCollectionSegmentProgress",
    "updateStoredCollectionSegmentProgress", "clearCurrentCollectionSegmentProgress"];
  runInSandbox(names.map(name => extractFunction(source, name, {
    async: source.includes("  async function " + name + "("),
  })).join("\n"), scope);
  const move = partNo => {
    Object.assign(scope.getCurrentVideoPartContext(), { partNo, title: titles[partNo - 1] });
    scope.location.search = "?p=" + partNo;
    state.routeSelectionKey = "/VIDEO/BVTEST:p" + partNo;
    state.currentEpisodePartKey = "";
    scope.resetAutoWatchObservationState();
  };
  move(3);
  return { ...watch, move };
}

function watchPreferences(file, draft = "80") {
  const watch = directWatch(file);
  const { scope, storage } = watch;
  const source = readSource(file);
  const extension = file === EXTENSION_PATH;
  const listeners = new Map();
  const replies = [];
  const slider = { value: draft };
  const snapshot = { scopeKey: "scope", autoWatchThresholds: 80 };
  const dialog = { querySelector: () => slider };
  scope.state.settingsOpen = true;
  const read = (key, fallback) => JSON.stringify(storage[key]) ?? fallback;
  let changed;
  Object.assign(scope, {
    document: { getElementById: () => dialog }, SETTINGS_ID: "settings",
    settingsDialogSnapshots: new Map([[dialog, snapshot]]), updateAutoWatchThresholdPreview: noop,
    syncApiRelayAutoFallbackFromStorage: noop, syncAccessTokenFromStorage: noop, syncOpedSkipFromStorage: noop,
    GM_addValueChangeListener: (key, listener) => listeners.set(key, listener), GM_getValue: read,
    storageCache: { paused: read("paused"), thresholds: read("thresholds") }, storageCacheRevisions: new Map(),
    STORAGE_PREFIX: "", isChromeStorageAvailable: () => true, isExtensionRuntimeAvailable: () => true,
    chrome: { runtime: {}, storage: { onChanged: { addListener: listener => { changed = listener; } },
      local: { get(key, done) {
        const value = read(key);
        replies.push(() => done({ [key]: value }));
      } } } },
  });
  const names = ["bindAccessTokenChanges", "syncAutoWatchThresholdsFromStorage", "syncVideoAutoProgressFromStorage", "invalidateVideoPauseChange",
    "handleAutoWatchSeekEnd", "isNaturalAutoWatchTimeAdvance",
    "refreshVideoAutoProgressMode", ...(extension ? ["bindStorageMirrorUpdates", "beginStorageCacheUpdate",
      "GM_getValue", "GM_getValueFresh", "refreshChromeStorage", "normalizeStorageKey"] : ["readValue"])];
  runInSandbox(names.map(name => extractFunction(source, name)).join("\n"), scope);
  scope.bindAccessTokenChanges();
  if (extension) scope.bindStorageMirrorUpdates();
  function save(key, next) {
    const oldValue = read(key);
    storage[key] = next;
    const newValue = read(key);
    return () => extension ? changed({ [key]: { oldValue, newValue } }, "local")
      : listeners.get(key)(key, oldValue, newValue, true);
  }
  async function settle() {
    for (const reply of replies.splice(0).reverse()) reply();
    await flush();
  }
  return { ...watch, slider, snapshot, save, settle };
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  test(label + ": a lowered threshold waits for a paused player to advance without lifting earlier blocks", async () => {
    for (const reason of ["resume", "local save", "already above", "undo", "seek", "jump", "raise", "rewind"]) {
      const { scope, patches, save, settle } = watchPreferences(file);
      const video = scope.getActiveVideoElement();
      video.duration = 1000;
      video.paused = true;
      const tick = async percent => {
        video.currentTime = percent * 10;
        await scope.checkAutoWatchProgress();
      };
      const start = reason === "already above" ? 85 : 70;
      await tick(start);
      const notify = save("thresholds", { scope: 50 });
      if (reason === "local save") scope.state.autoWatchThresholds = { scope: 50 };
      else notify();
      await settle();
      await tick(start);
      await tick(start);
      assert.equal(patches.length, 0, reason);
      if (reason === "undo") scope.cancelPendingAutoWatch([1011]);
      if (reason === "raise") {
        save("thresholds", { scope: 90 })();
        await settle();
      }
      if (reason === "rewind") await tick(45);
      video.paused = false;
      await tick(reason === "rewind" ? 45 : start);
      assert.equal(patches.length, 0, "playing at a stationary timestamp: " + reason);
      if (reason === "seek" || reason === "jump") {
        scope.AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS = 50;
        if (reason === "seek") {
          scope.state.autoWatchSeekStartTime = 700;
          video.currentTime = 770;
          scope.handleAutoWatchSeekEnd(video);
        }
        await tick(77);
        scope.AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS = 300;
      }
      await tick(reason === "rewind" ? 51 : reason === "raise" ? 91 : start + 8);
      assert.equal(patches.length, ["resume", "local save", "raise", "rewind"].includes(reason) ? 1 : 0, reason);
    }
  });

  test(label + ": a higher threshold can still be earned after the first sample exceeded the old one", async () => {
    for (const reason of ["first sample", "already above", "manual undo", "seek", "jump", "pause"]) {
      const { scope, patches, save, settle } = watchPreferences(file);
      const video = scope.getActiveVideoElement();
      video.duration = 1000;
      const tick = async time => {
        video.currentTime = time * 10;
        await scope.checkAutoWatchProgress();
      };
      const raised = save("thresholds", { scope: reason === "already above" ? 90 : 100 });
      await tick(reason === "already above" ? 92 : 85);
      if (reason === "manual undo") scope.cancelPendingAutoWatch([1011]);
      if (reason === "pause") save("paused", { "bvid:BVTEST": true })();
      if (reason === "seek" || reason === "jump") {
        scope.AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS = 50;
        if (reason === "seek") {
          scope.state.autoWatchSeekStartTime = 850;
          video.currentTime = 910;
          scope.handleAutoWatchSeekEnd(video);
        } else await tick(91);
        scope.AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS = 300;
      }
      raised();
      await settle();
      await tick(99);
      assert.equal(patches.length, 0, reason);
      await tick(100);
      assert.equal(patches.length, reason === "first sample" ? 1 : 0, reason);
    }
  });

  test(label + ": a fresh threshold check updates an untouched settings dialog before its notification", async () => {
    for (const draft of ["80", "90"]) {
      const { scope, crossThreshold, slider, snapshot, patches, save } = watchPreferences(file, draft);
      save("thresholds", { scope: 100 });
      await crossThreshold();
      assert.equal(scope.getAutoWatchThreshold(), 100);
      assert.equal(slider.value, draft === "80" ? "100" : "90");
      assert.equal(snapshot.autoWatchThresholds, draft === "80" ? 100 : 80);
      assert.deepEqual(patches, []);
    }
  });

  test(label + ": a late pause notification cannot strand a resumed player or revive a paused crossing", async () => {
    for (const reversed of [true, false]) {
      const { scope, crossThreshold, patches, save, settle } = watchPreferences(file);
      const gate = Promise.withResolvers();
      scope.bindingsUpdateQueue = gate.promise;
      const pending = crossThreshold();
      await flush();
      const pause = save("paused", { "bvid:BVTEST": true });
      if (!reversed) pause();
      save("paused", {})();
      if (reversed) {
        await settle();
        pause();
      }
      await settle();
      gate.resolve();
      await pending;
      assert.equal(scope.isCurrentVideoAutoProgressDisabled(), false);
      await scope.checkAutoWatchProgress();
      assert.deepEqual(patches, [], "the interruption retires the pending mark");
      await crossThreshold();
      assert.equal(patches.length, 1, "the next natural crossing still counts");
    }
  });

  test(label + ": stale pause events between samples keep playback below the threshold", async () => {
    for (const kind of ["delayed pause", "duplicate resume", "already crossed", "unrelated", "paused"]) {
      const { scope, save, settle, patches } = watchPreferences(file);
      const video = scope.getActiveVideoElement();
      const pause = save("paused", { "bvid:BVTEST": true });
      const resume = save("paused", {});
      resume();
      await settle();
      video.currentTime = 79;
      await scope.checkAutoWatchProgress();
      if (kind === "already crossed") video.currentTime = 81;
      if (kind === "duplicate resume") resume();
      else if (kind === "paused") save("paused", { "bvid:BVTEST": true })();
      else if (kind === "unrelated") save("paused", { "bvid:OTHER": true })();
      else pause();
      await settle();
      video.currentTime = 82;
      await scope.checkAutoWatchProgress();
      assert.equal(patches.length, kind === "already crossed" || kind === "paused" ? 0 : 1, kind);
    }
  });

  test(label + ": reordered threshold notifications respect the saved slider and an unsaved draft", async () => {
    for (const draft of ["80", "90"]) {
      for (const latest of [80, 60, undefined]) {
        const { scope, slider, snapshot, patches, save, settle } = watchPreferences(file, draft);
        const earlier = save("thresholds", { scope: 100 });
        save("thresholds", latest && { scope: latest })();
        await settle();
        earlier();
        await settle();
        const threshold = latest ?? 50;
        assert.equal(scope.getAutoWatchThreshold(), threshold);
        assert.equal(slider.value, draft === "80" ? String(threshold) : draft);
        assert.equal(snapshot.autoWatchThresholds, draft === "80" ? threshold : 80);
        for (const time of [threshold - 1, threshold + 1]) {
          scope.getActiveVideoElement().currentTime = time;
          await scope.checkAutoWatchProgress();
        }
        assert.equal(patches.length, 1);
      }
    }
  });

  test(label + ": removing a whitelist entry blocks fresh automatic writes and retries in already loaded tabs", async () => {
    for (const local of [true, false]) {
      const { scope, storage, crossThreshold, patches } = directWatch(file);
      storage.whitelist = '["420"]';
      if (local) scope.state.whitelist = ["420"];
      scope.getActiveVideoElement().currentTime = 60;
      await scope.checkAutoWatchProgress();
      assert.equal(storage.listReads, 0, "no storage reads for ordinary playback below the threshold");
      await crossThreshold();
      assert.deepEqual(patches, [], local ? "removed here" : "removed in another tab");
      storage.whitelist = '["42"]';
      await scope.checkAutoWatchProgress();
      assert.deepEqual(patches, [], "re-adding the uploader cannot claim a previous crossing");
      await crossThreshold();
      assert.equal(patches.length, 1);
    }
    const { scope, storage, crossThreshold } = directWatch(file);
    let retry;
    scope.bgmRequest = async (_url, options) => { retry = options.revalidateBinding; };
    await crossThreshold();
    storage.whitelist = '[]';
    assert.equal(await retry(), false, "the uploader was removed during backoff");
    assert.equal(storage.writes, 0);
  });

  test(label + ": a saved pause blocks a threshold and retry before storage notifications arrive", async () => {
    for (const [page, paused, blocked] of [
      ["bv", { "bvid:BVTEST": true }, true],
      ["av", { "aid:123": true }, true],
      ["av", { "aid:123": true, "aid:123:p1": false }, false],
      ["ep", { "bangumi:ep33": true }, true],
      ["ep", { "bangumi:ep34": true }, false],
      ["ss", { "bangumi:ep33": true }, true],
    ]) {
      const setup = () => {
        const watch = directWatch(file, { av: page === "av" });
        const { scope, storage } = watch;
        if (page === "ep" || page === "ss") {
          scope.location = new URL("https://www.bilibili.com/bangumi/play/" + (page === "ep" ? "ep33" : "ss22"));
          scope.getOfficialBangumiPlayingEpisodeId = () => "33";
          scope.getOfficialBangumiBaseBindingKeys = () => ["bili:md11"];
          storage.bindings = { "bili:md11": 101 };
        }
        return watch;
      };
      const { scope, storage, crossThreshold, patches } = setup();
      const gate = Promise.withResolvers();
      scope.bindingsUpdateQueue = gate.promise;
      const pending = crossThreshold();
      await flush();
      storage.paused = paused;
      gate.resolve();
      await pending;
      assert.equal(patches.length, blocked ? 0 : 1, page);
      if (blocked) {
        storage.paused = {};
        await scope.checkAutoWatchProgress();
        assert.equal(patches.length, 0, "resuming cannot credit a crossing from the pause");
        await crossThreshold();
        assert.equal(patches.length, 1, "rewatching can earn a new mark");
      }
      const retry = setup();
      let allowed;
      retry.scope.bgmRequest = async (_, options) => {
        retry.storage.paused = paused;
        allowed = await options.revalidateBinding();
      };
      await retry.crossThreshold();
      assert.equal(allowed, !blocked, "a pending retry must read the current pause for " + page);
    }
  });

  test(label + ": progress checks and dispatch share the settings lock, network replies never do", async () => {
    const source = readSource(file);
    for (const mode of ["normal", "pause", "threshold", "manual pause", "manual binding"]) {
      const { scope, storage, crossThreshold } = directWatch(file);
      const order = [], reply = Promise.withResolvers();
      Object.assign(scope.state, { collectionWriteScopes: new Map(), checkProgressBinding: id => storage.bindings.BVtest === id });
      Object.assign(scope.STORAGE, { token: "token", bindingSubjects: "subjects" });
      Object.assign(scope, {
        API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: {}, Error, bgmApiRetryRequests: new Map(),
        REQUEST_MAX_RETRIES: 1, REQUEST_RETRY_BASE_MS: 1, sleep: async () => {}, applyLocalEpisodeProgress: noop,
        getCurrentRouteSelectionKey: () => scope.state.routeSelectionKey,
        readValueFresh: async key => {
          if (key !== "token") return storage[key] ?? "{}";
          // Queue a competing save during the final asynchronous credential
          // read. No storage event reaches this panel before the reply.
          scope.withBindingsLock(async () => {
            order.push("save");
            if (order.length !== 4) return;
            if (mode.includes("pause")) storage.paused = { [scope.getCurrentVideoProgressKey()]: true };
            if (mode === "threshold") storage.thresholds = { scope: 100 };
            if (mode === "manual binding") storage.bindings = { BVtest: 202 };
          });
          await flush();
          return scope.state.token;
        },
        bgmRequestOnce: async method => {
          order.push(method);
          if (method === "GET") return { data: [], total: 0, offset: 0, limit: 200 };
          if (order.length === 1) return reply.promise;
          return null;
        },
      });
      const names = ["bgmRequest", "bgmRequestWithRetry", "beginCollectionWrite", "assertBgmReplayAllowed", "buildBgmApiUrl",
        "trackCollectionWrite", "isRelayEligibleTransportError", "isBgmApiRelayScopeActive", "captureBgmApiRetryContext",
        "isBgmApiRetryContextCurrent", "applyBgmApiRequestScope", "isRetryableApiError", "verifyTimedOutCollectionWrite",
        "readEpisodePages", "isEpisodePage", "isManualProgressBindingCurrent", "isBgmApiRelayConsumerCurrent",
        "handleAutoWatchSyncFailure", "showAutoWatchSyncNotice"];
      runInSandbox(names.map(name => extractFunction(source, name, {
        async: source.includes("  async function " + name + "("),
      })).join("\n"), scope);
      const pending = mode.startsWith("manual") ? scope.patchEpisodes([1011], 2, "", true) : crossThreshold();
      await flush();
      await flush();
      assert.deepEqual(order, ["PATCH", "save"], "a save may finish before a slow response");
      reply.reject(Object.assign(new Error("lost response"), { status: 503 }));
      if (mode === "manual binding") await assert.rejects(pending, /绑定/);
      else await pending;
      await flush();
      const retry = mode === "normal" || mode === "manual pause";
      assert.deepEqual(order, ["PATCH", "save", "GET", "save", ...(retry ? ["PATCH", "save"] : [])], mode);
    }
  });

  test(label + ": a delayed threshold notification cannot authorize a stale write or block the new setting", async () => {
    for (const [thresholds, expected] of [[{ scope: "100" }, 100], [{ scope: 60 }, 60], [{}, 50]]) {
      const { scope, storage, crossThreshold, patches } = directWatch(file);
      storage.thresholds = thresholds;
      await crossThreshold();
      assert.deepEqual(patches, [], "drop the observation made with the old threshold");
      assert.equal(scope.getAutoWatchThreshold(), expected);
      if (expected > 81) {
        scope.getActiveVideoElement().currentTime = expected - 1;
        await scope.checkAutoWatchProgress();
        assert.deepEqual(patches, []);
      }
      scope.getActiveVideoElement().currentTime = Math.max(82, expected);
      await scope.checkAutoWatchProgress();
      assert.equal(patches.length, 1, "use the updated threshold on the next observation");
      assert.equal(storage.writes, 0);
      const retry = directWatch(file);
      let allowed;
      retry.scope.bgmRequest = async (_, options) => {
        retry.storage.thresholds = thresholds;
        allowed = await options.revalidateBinding();
      };
      await retry.crossThreshold();
      assert.equal(allowed, false, "never retry with an obsolete threshold");
    }
    const { storage, crossThreshold, patches } = directWatch(file);
    storage.thresholds.other = 100;
    await crossThreshold();
    assert.equal(patches.length, 1, "other uploaders have independent thresholds");
  });

  test(label + ": automatic writes keep the same video and preview exceptions as the full panel", async () => {
    const { scope, storage } = directWatch(file);
    scope.state.nonMainPreviewEnabled = true;
    storage.whitelist = '[]';
    scope.state.rawTitle = "news";
    assert.equal(await scope.recordCurrentCollectionSegmentProgressIfNeeded(), false, "whitelist-only news is no longer eligible");
    scope.state.rawTitle = "PV";
    assert.equal(await scope.recordCurrentCollectionSegmentProgressIfNeeded(), true, "bound previews remain eligible");
    scope.state.rawTitle = "normal";
    scope.location = new URL("https://www.bilibili.com/video/BV1D4bV6AE8p/");
    storage.bindings = { BV1D4bV6AE8p: 101 };
    storage.whitelist = '["/video/BV1D4bV6AE8p"]';
    assert.equal(await scope.recordCurrentCollectionSegmentProgressIfNeeded(), true, "a remaining video entry still applies");
  });

  test(label + ": a blocked whole episode does not queue binding reads on every timeupdate", async () => {
    for (const reason of ["auth", "rate limit", "circuit", "cooldown", "already sent"]) {
      const { scope, storage, crossThreshold, patches } = directWatch(file);
      const key = "101:1011:scope";
      if (reason === "auth") scope.state.autoWatchAuthBlocked = true;
      if (reason === "rate limit") scope.state.autoWatchRateLimitRetryAt = Date.now() + 60000;
      if (reason === "circuit") scope.state.autoWatchFailures[key] = { circuitOpen: true };
      if (reason === "cooldown") scope.state.autoWatchFailures[key] = { retryAt: Date.now() + 60000 };
      if (reason === "already sent") scope.state.autoEpisodeSyncLastKey = key;
      await crossThreshold();
      for (let i = 0; i < 10; i++) await scope.checkAutoWatchProgress();
      assert.equal(storage.reads, 0, reason);
      assert.deepEqual(patches, [], reason);
      Object.assign(scope.state, {
        autoWatchAuthBlocked: false, autoWatchRateLimitRetryAt: 0, autoWatchFailures: {}, autoEpisodeSyncLastKey: "",
      });
      await scope.checkAutoWatchProgress();
      assert.ok(storage.reads > 0, reason);
      assert.equal(patches.length, 1, reason);
    }
  });

  test(label + ": rebinding a video cannot retroactively claim a rejected watch", async () => {
    for (const change of ["removed", "replaced", "mode"]) {
      const { scope, storage, crossThreshold, patches } = directWatch(file);
      if (change === "mode") storage.modes = { "bvid:BVTEST": true };
      else storage.bindings = change === "removed" ? { "unbound:BVtest": 101 } : { BVtest: 202 };
      await crossThreshold();
      assert.deepEqual(patches, []);
      const reads = storage.reads;
      storage.bindings = { BVtest: 101 };
      storage.modes = {};
      for (const time of [85, 90, 95, 100]) {
        scope.getActiveVideoElement().currentTime = time;
        await scope.checkAutoWatchProgress();
      }
      assert.deepEqual(patches, [], change);
      assert.equal(storage.reads, reads, "the rejected sample cannot keep polling the binding");
      await crossThreshold();
      assert.deepEqual(patches, [["/v0/users/-/collections/101/episodes", 1011]]);
    }
  });

  test(label + ": a direct BV cannot use the fallback threshold while its previous uploader is still mounted", async () => {
    const { scope, storage, patches, crossThreshold } = directWatch(file);
    const { state } = scope;
    state.whitelist = ["BVtest"];
    storage.whitelist = JSON.stringify(state.whitelist);
    scope.getActiveVideoElement().currentTime = 72;
    await scope.checkAutoWatchProgress();
    state.waitingForOwnerCard = {};
    assert.equal(scope.shouldRenderFullPanel(), true);
    await crossThreshold();
    assert.deepEqual(patches, []);
    assert.equal(state.autoWatchLastVideoTime, 0);
    const retired = state.autoWatchGeneration;
    await scope.checkAutoWatchProgress();
    assert.equal(state.autoWatchGeneration, retired, "a pending card only retires the old sample once");
    state.waitingForOwnerCard = null;
    await scope.checkAutoWatchProgress();
    assert.deepEqual(patches, [], "do not inherit an above-threshold sample");
    await crossThreshold();
    assert.deepEqual(patches, [["/v0/users/-/collections/101/episodes", 1011]]);
  });

  test(label + ": a pending uploader also stops a queued automatic mark and its retries", async () => {
    const { scope, patches, crossThreshold } = directWatch(file);
    const operation = {};
    assert.equal(await scope.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation), true);
    const gate = Promise.withResolvers();
    scope.bindingsUpdateQueue = gate.promise;
    const pending = crossThreshold();
    await flush();
    scope.state.waitingForOwnerCard = {};
    gate.resolve();
    await pending;
    assert.deepEqual(patches, []);
    assert.equal(await operation.revalidateBinding(), false);
  });

  test(label + ": remote owner offsets respect per-video overrides and preserve settings drafts", async () => {
    const { state, scope, change, settle, renders, offset, guess, snapshot } = longVideoEvents(file);
    state.settingsOpen = true;
    change("owners", { "mid:42": 600 });
    change("guess", 1);
    await settle();
    assert.deepEqual([offset.value, guess.checked, snapshot.longVideoEpisodeOffsets], ["00:10:00", true, 600]);
    assert.equal(state.autoWatchLastVideoTime, 78);
    assert.deepEqual(renders, []);
    offset.value = "00:03:00";
    snapshot.deferSettingUpdate = field => field === "longVideoEpisodeGuessEnabled";
    change("owners", { "mid:42": 660 });
    change("guess", 0);
    change("videos", {});
    await settle();
    assert.equal(state.autoWatchLastVideoTime, 0);
    assert.deepEqual([offset.value, guess.checked, snapshot.longVideoEpisodeOffsets], ["00:03:00", true, 600]);
    assert.equal(scope.getLongVideoVideoOffsetSeconds(), null);
    assert.equal(scope.getLongVideoOffsetSeconds(), 660);
    assert.equal(renders.length, 1);
  });

  test(label + ": remote modes dismiss only unsaved identification prompts and retire reversed crossings", async () => {
    for (const prompt of [{ mode: "identify" }, { mode: "bind" }, { mode: "identify", saving: true }]) {
      const { state, key, change, settle, renders } = longVideoEvents(file);
      state.longVideoBindingPrompt = prompt;
      change("modes", { [key]: false });
      change("modes", { [key]: true });
      await settle();
      assert.equal(state.autoWatchLastVideoTime, 0);
      assert.deepEqual(renders, []);
      change("modes", { [key]: false });
      await settle();
      assert.equal(state.longVideoBindingPrompt, prompt.mode === "bind" || prompt.saving ? prompt : null);
      assert.equal(renders.length, 1);
    }
  });

  test(label + ": outdated timeline reads, unrelated changes and short videos leave playback alone", async () => {
    const { scope, state, key, change, settle, renders, notify } = longVideoEvents(file);
    change("videos", { [key]: 0, other: 600 });
    notify("videos", JSON.stringify({ [key]: 600 }), JSON.stringify({ [key]: 0 }));
    await settle();
    assert.equal(state.autoWatchLastVideoTime, 78);
    assert.deepEqual(renders, []);
    const gate = Promise.withResolvers();
    const read = scope.readValueFresh;
    scope.readValueFresh = async name => {
      const value = await read(name);
      await gate.promise;
      return value;
    };
    change("videos", { [key]: 120 });
    await flush();
    change("videos", { [key]: 600 });
    gate.resolve();
    await settle();
    assert.equal(scope.getLongVideoVideoOffsetSeconds().seconds, 600);
    assert.equal(renders.length, 1);
    change("modes", {});
    await settle();
    scope.getLongVideoDurationSeconds = () => 120;
    state.autoWatchLastVideoTime = 78;
    change("guess", 1);
    await settle();
    assert.equal(state.autoWatchLastVideoTime, 78);
    assert.equal(renders.length, 2);
  });

  test(label + ": remote playlist claims and same-subject offsets update a settled partial menu only once", async () => {
    const { state, rule, loads, renders, change, settle } = bindingEvents(file);
    change("mappings", { BVTEST: [rule] });
    await settle();
    assert.deepEqual(renders, [[202, 1]]);
    change("mappings", { BVTEST: [{ ...rule, targetStart: 2 }] });
    await settle();
    assert.deepEqual(renders, [[202, 1], [202, 2]]);
    const generation = state.autoWatchGeneration;
    change("mappings", { BVTEST: [{ ...rule, targetStart: 2, createdAt: 1 }, { ...rule, sourceStart: 1, sourceEnd: 2 }] });
    change("bindings", { BVtest: 303 });
    await settle();
    assert.equal(state.autoWatchGeneration, generation);
    assert.equal(renders.length, 2);
    change("mappings", {});
    await settle();
    assert.deepEqual(loads, [202, 303]);
    assert.equal(state.subjectId, 303);
  });

  test(label + ": unrelated writes, local echoes and delayed notifications do not replace the current panel", async () => {
    const { state, storage, rule, change, notify, settle, renders } = bindingEvents(file);
    state.autoWatchLastVideoTime = 78;
    change("bindings", { ...storage.bindings, BVother: 303, "title:42|series": 303 });
    change("mappings", { BVOTHER: [rule] });
    notify("bindings", '{"BVtest":202}', '{"BVtest":101}');
    await settle();
    assert.equal(state.autoWatchLastVideoTime, 78);
    assert.deepEqual(renders, []);
    change("bindings", { "unbound:BVtest": 1 });
    await settle();
    assert.equal(state.subjectId, null);
    change("bindings", { "title:42|series": 404 });
    await settle();
    assert.equal(state.subjectId, 404);
  });

  test(label + ": a superseded binding read cannot render the old subject or change another route", async () => {
    for (const testCase of ["newer", "route", "pending", "selection"]) {
      const { scope, state, change, settle, timers, renders } = bindingEvents(file);
      const gate = Promise.withResolvers();
      const read = scope.readJsonValueFresh;
      scope.readJsonValueFresh = async key => {
        const value = await read(key);
        await gate.promise;
        return value;
      };
      change("bindings", { BVtest: 202 });
      timers.shift()();
      await flush();
      if (testCase === "newer") change("bindings", { BVtest: 303 });
      if (testCase === "route") scope.routeRefreshSeq++;
      if (testCase === "pending") state.routeRefreshPending = true;
      if (testCase === "selection") scope.isVideoCollectionSelectionAheadOfRoute = () => true;
      gate.resolve();
      await settle();
      assert.deepEqual(renders, testCase === "newer" ? [[303, 1]] : [], testCase);
    }
  });

  test(label + ": defer remote binding refresh while a prompt owns the page, even if a retry reads the fresh mapping", async () => {
    for (const key of ["inlineConfirm", "collectionDeleteConfirmContext", "apiRelayPrompt", "collectionEditorOpen", "longVideoBindingPrompt", "busy"]) {
      const { scope, state, change, settle, timers, renders, rule } = bindingEvents(file);
      state[key] = true;
      state.autoWatchLastVideoTime = 78;
      change("mappings", { BVTEST: [rule] });
      scope.refreshEpisodeContextIfChanged(1);
      await settle();
      assert.equal(state.autoWatchLastVideoTime, 0, key);
      assert.equal(timers.length, 0);
      assert.equal(state[key], true, key);
      assert.deepEqual(renders, [], key);
      if (key === "apiRelayPrompt") assert.equal(scope.getCurrentBinding(noop), 202);
      state[key] = false;
      state.resumeBindingRefresh?.();
      await settle();
      assert.deepEqual(renders, [[202, 1]], key);
    }
  });

  test(label + ": a delayed title poll keeps the editor draft when storage changes before its notification", async () => {
    for (const scenario of ["poll only", "before event", "queued event", "new title", "new route"]) {
      const { scope, state, storage, change, notify, settle, loads } = bindingEvents(file);
      if (scenario === "queued event") change("bindings", { BVtest: 202 });
      else storage.bindings = { BVtest: 202 };
      state.collectionEditorOpen = true;
      const editor = state.collectionEditorContext = { subjectId: 101 };
      scope.refreshEpisodeContextIfChanged(1);
      if (scenario === "before event") notify("bindings", '{"BVtest":101}', '{"BVtest":202}');
      state.resumeBindingRefresh?.();
      await settle();
      assert.equal(state.subjectId, 101, scenario);
      assert.equal(state.collectionEditorContext, editor, scenario);
      assert.deepEqual(loads, [], scenario);
      if (scenario === "new title") scope.episodeContextRefreshSeq++;
      if (scenario === "new route") scope.routeRefreshSeq++;
      state.collectionEditorOpen = false;
      state.collectionEditorContext = null;
      state.resumeBindingRefresh?.();
      await settle();
      assert.deepEqual(loads, scenario.startsWith("new ") ? [] : [202], scenario);
      assert.equal(state.resumeBindingRefresh, undefined, scenario);
    }
  });

  test(label + ": a normal busy load without a storage event still resolves late page data", async () => {
    const { scope, state, storage, settle, loads } = bindingEvents(file);
    state.busy = true;
    storage.bindings = { BVtest: 202 };
    scope.refreshEpisodeContextIfChanged(1);
    await settle();
    assert.deepEqual(loads, [202]);
    assert.equal(state.resumeBindingRefresh, undefined);
  });

  test(label + ": an unbind and immediate restoration retire the old playback without a duplicate load", async () => {
    const { state, change, settle, renders, loads } = bindingEvents(file);
    state.autoWatchLastVideoTime = 78;
    change("bindings", {});
    change("bindings", { BVtest: 101 });
    await settle();
    assert.equal(state.autoWatchLastVideoTime, 0);
    assert.deepEqual(renders, []);
    assert.deepEqual(loads, []);
  });

  test(label + ": manual validation reconciles a missed storage event after the panel is free", async () => {
    for (const kind of ["same", "other", "removed", "changed", "playlist", "changed again"]) {
      const { state, storage, rule, settle, loads, renders, change } = bindingEvents(file);
      state.busy = true;
      if (kind === "other") storage.bindings.BVother = 202;
      if (kind === "removed") storage.bindings = { "unbound:BVtest": 101 };
      if (kind.startsWith("changed")) storage.bindings = { BVtest: 202 };
      if (kind === "playlist") storage.mappings = { BVTEST: [{ ...rule, subjectId: 101, targetStart: 2 }] };
      assert.equal(state.checkProgressBinding(101), ["same", "other", "playlist"].includes(kind), kind);
      if (kind === "changed again") change("bindings", { BVtest: 303 });
      await settle();
      assert.deepEqual(renders, [], kind);
      state.busy = false;
      state.resumeBindingRefresh?.();
      await settle();
      const expected = kind === "removed" ? null : kind === "changed" ? 202 : kind === "changed again" ? 303 : 101;
      assert.equal(state.subjectId, expected, kind);
      assert.deepEqual(loads, expected && expected !== 101 ? [expected] : [], kind);
      if (kind === "playlist") assert.equal(state.currentEpisodeNo, 2);
      if (kind === "same" || kind === "other") assert.deepEqual(renders, [], kind);
    }
  });

  test(label + ": a delayed account notice cannot revive expired binding requests or cancel shared unbinds", async () => {
    const source = readSource(file);
    const names = ["updateLongVideoMap", "setLongVideoEpisodeModeDecision", "updateStoredCollectionMappings",
      "removeStalePlaylistRange", "removeCollectionMappingRule"];
    const helpers = names.map(name => extractFunction(source, name, {
      async: source.includes("  async function " + name + "("),
    })).join("\n");
    for (const action of ["bind", "manual mode", "automatic mode", "remove playlist", "unbind"]) {
      for (const change of ["same", "guest", "login", "replacement", "logout", "switch back", "newer read", "read failure"]) {
        const { scope, state, storage, rule, key } = longVideoEvents(file);
        runInSandbox(helpers, scope);
        scope.STORAGE.token = "token";
        scope.getLongVideoBindReadiness = () => ({ action: "auto" });
        if (change === "guest" || change === "login") state.token = "";
        else state.accountId = 11;
        storage.token = state.token;
        storage.guess = 1;
        state.longVideoEpisodeGuessEnabled = true;
        storage.modes = state.longVideoEpisodeModes = {};
        scope.readValueFresh = async name => {
          if (name === "token" && change === "read failure") throw new Error("read failed");
          if (name === "token" && change === "newer read") scope.syncAccessTokenFromStorage("latest");
          return String(storage[name]);
        };
        if (action === "remove playlist") {
          storage.mappings = { BVTEST: [{ ...rule, partTitles: ["EP1", "changed"] }] };
          state.collectionMappings = scope.normalizeCollectionMappings(storage.mappings);
          scope.formatCollectionSourceRange = () => "3–4";
          scope.clearCollectionSegmentProgressForRule = noop;
          scope.refreshCurrentBindingIfChanged = noop;
        }
        const gate = Promise.withResolvers();
        scope.bindingsUpdateQueue = gate.promise;
        const current = () => state.accountVersion === 1;
        const pending = action === "bind" ? scope.bindSubject(303, scope.captureRouteContext(), current)
          : action === "unbind" ? scope.unbindSubject()
          : action === "remove playlist" ? scope.removeStalePlaylistRange()
          : scope.setLongVideoEpisodeModeDecision(true, current, { subjectId: 303, mode: "bind", automatic: action === "automatic mode" });
        await flush();
        if (["login", "replacement", "newer read"].includes(change)) storage.token = "replacement";
        if (change === "logout") storage.token = "";
        if (change === "switch back") {
          scope.syncAccessTokenFromStorage("other");
          scope.syncAccessTokenFromStorage(storage.token);
        }
        gate.resolve();
        const title = action + " / " + change;
        if (change === "read failure" && action !== "unbind") await assert.rejects(pending, /read failed/, title);
        else await pending;
        const allowed = change === "same" || change === "guest" || action === "unbind";
        assert.equal(storage.writes, Number(allowed), title);
        if (action === "unbind") assert.equal(storage.bindings.BVtest, undefined, title);
        else {
          assert.equal(state.token, change === "newer read" ? "latest" : storage.token, title);
          if (action === "bind") assert.equal(storage.bindings.BVtest, allowed ? 303 : 101, title);
          if (action.endsWith("mode")) assert.equal(storage.modes[key], allowed ? true : undefined, title);
          if (action === "remove playlist") assert.equal(Boolean(storage.mappings.BVTEST), !allowed, title);
        }
      }
    }
  });

  test(label + ": a pending bind cannot overwrite a different choice made while the player was loading", async () => {
    const source = readSource(file);
    const helpers = ["updateLongVideoMap", "setLongVideoEpisodeModeDecision"]
      .map(name => extractFunction(source, name, { async: name === "setLongVideoEpisodeModeDecision" })).join("\n");
    for (const action of ["direct", "automatic", "manual"]) {
      for (const scenario of ["new", "other video", "same target", "explicit rebind", "conflict", "missed notice"]) {
        const { scope, state, storage, key, change, settle } = longVideoEvents(file);
        runInSandbox(helpers, scope);
        scope.STORAGE.token = "token";
        scope.readValueFresh = async name => String(storage[name]);
        scope.getLongVideoBindReadiness = () => ({ action: "auto" });
        storage.token = state.token;
        storage.guess = 1;
        state.longVideoEpisodeGuessEnabled = true;
        storage.modes = state.longVideoEpisodeModes = {};
        if (scenario !== "explicit rebind") {
          state.subjectId = null;
          storage.bindings = state.bindings = {};
        }
        state.longVideoBindingPrompt = { mode: "bind", subjectId: 303 };
        const gate = Promise.withResolvers();
        scope.bindingsUpdateQueue = gate.promise;
        const pending = action === "direct" ? scope.bindSubject(303)
          : scope.setLongVideoEpisodeModeDecision(true, () => true, { subjectId: 303, mode: "bind", automatic: action === "automatic" });
        await flush();
        if (scenario === "other video") change("bindings", { BVother: 202 });
        if (scenario === "same target") change("bindings", { BVtest: 303 });
        if (scenario === "conflict") change("bindings", { BVtest: 202 });
        if (scenario === "missed notice") storage.bindings = { BVtest: 202 };
        gate.resolve();
        const conflict = scenario === "conflict" || scenario === "missed notice";
        const label = action + " / " + scenario;
        if (conflict && action !== "manual") await assert.rejects(pending, /绑定已变化/, label);
        else if (action === "manual") assert.equal(await pending, !conflict, label);
        else await pending;
        assert.equal(storage.writes, conflict ? 0 : 1, label);
        if (action !== "direct") assert.equal(storage.modes[key], conflict ? undefined : true, label);
        if (scenario === "other video") assert.equal(storage.bindings.BVother, 202, label);
        if (conflict) {
          assert.equal(storage.bindings.BVtest, 202, label);
          state.longVideoBindingPrompt = null;
          state.resumeBindingRefresh?.();
          await settle();
          assert.equal(state.subjectId, 202, label);
        }
      }
    }
  });

  test(label + ": queued identification rechecks the binding and an earlier committed choice under the lock", async () => {
    for (const automatic of [true, false]) {
      for (const change of ["same", "other video", "unbind", "rebind", "playlist", "manual", "account", "logout"]) {
        const { scope, state, storage, key, rule, settle } = longVideoEvents(file);
        const source = readSource(file);
        runInSandbox(["updateLongVideoMap", "setLongVideoEpisodeModeDecision"]
          .map(name => extractFunction(source, name, { async: name === "setLongVideoEpisodeModeDecision" })).join("\n"), scope);
        scope.getLongVideoBindReadiness = () => ({ action: "auto" });
        scope.STORAGE.token = "token";
        storage.token = state.token;
        scope.readValueFresh = async name => String(storage[name]);
        storage.modes = state.longVideoEpisodeModes = {};
        storage.guess = 1;
        state.longVideoEpisodeGuessEnabled = true;
        const gate = Promise.withResolvers();
        scope.bindingsUpdateQueue = gate.promise;
        const pending = scope.setLongVideoEpisodeModeDecision(true, () => true, { subjectId: 101, mode: "identify", automatic });
        await flush();
        if (change === "other video") storage.bindings.BVother = 202;
        if (change === "unbind") storage.bindings = { "unbound:BVtest": 101 };
        if (change === "rebind") storage.bindings = { BVtest: 202 };
        if (change === "playlist") storage.mappings = { BVTEST: [rule] };
        if (change === "manual") storage.modes = { [key]: false };
        if (change === "account") storage.token = "next";
        if (change === "logout") storage.token = "";
        gate.resolve();
        const allowed = change === "same" || change === "other video";
        assert.equal(await pending, allowed, change);
        assert.equal(storage.modes[key], allowed ? true : change === "manual" ? false : undefined, change);
        assert.equal(storage.writes, Number(allowed), change);
        await settle();
        assert.equal(state.subjectId, change === "unbind" ? null : ["rebind", "playlist"].includes(change) ? 202 : 101, change);
      }
    }
  });

  test(label + ": identification accepts the same title alias before and after direct migration", async () => {
    for (const kind of ["title", "migrated", "replaced", "unbound"]) {
      const { scope, state, storage } = bindingEvents(file);
      scope.STORAGE.token = "token";
      storage.token = state.token;
      state.bindings = { "title:42|series": 101 };
      storage.bindings = { ...state.bindings };
      if (kind === "migrated") storage.bindings.BVtest = 101;
      if (kind === "replaced") storage.bindings["title:42|series"] = 202;
      if (kind === "unbound") storage.bindings["unbound:BVtest"] = 101;
      assert.equal(await state.isCurrentLongVideoBinding(101), kind === "title" || kind === "migrated", kind);
    }
  });

  test(label + ": a queued direct binding, removal or title migration cannot overwrite a newly confirmed playlist", async () => {
    for (const change of ["bind", "unbind", "migrate"]) {
      const { scope, storage, rule } = ordinaryPlaylist(file);
      const gate = Promise.withResolvers();
      scope.bindingsUpdateQueue = gate.promise;
      if (change === "migrate") storage.bindings = { "title:series": 101 };
      const before = structuredClone(storage.bindings);
      const pending = change === "bind" ? scope.bindSubject(303)
        : change === "unbind" ? scope.unbindSubject()
          : scope.mergeBindingKeys(scope.getBindingKeysForCurrentPage(), 101, "title:series", scope.captureRouteContext());
      await flush();
      storage.mappings = { BVTEST: [rule] };
      gate.resolve();
      await assert.rejects(pending, /播放列表映射已变化/, change);
      assert.deepEqual(storage.bindings, before);
      assert.equal(storage.writes, 0);
    }
  });

  test(label + ": check a new playlist claim even if a stale menu cannot recognize the range", async () => {
    for (const change of ["claimed", "changed", "unrelated", "paused", "removed", "last removed"]) {
      const { scope, storage, rule } = ordinaryPlaylist(file);
      const other = { ...rule, sourceStart: 1, sourceEnd: 2 };
      const paused = { ...rule, partTitles: ["EP1", "EP2 reupload"] };
      const before = change === "claimed" || change === "unrelated" ? [other] : [other, paused];
      scope.state.collectionMappings = scope.normalizeCollectionMappings({ BVTEST: before });
      assert.equal(scope.getCurrentCollectionLayoutContext().currentKind, "unmapped");
      const after = {
        claimed: [other, paused], changed: [other, { ...paused, subjectId: 303 }],
        unrelated: [{ ...other, subjectId: 303 }], paused: before, removed: [other], "last removed": [],
      }[change];
      storage.mappings = { BVTEST: after };
      const pending = scope.bindSubject(303);
      if (["claimed", "changed", "last removed"].includes(change)) {
        await assert.rejects(pending, /播放列表映射已变化/, change);
        assert.equal(storage.writes, 0, change);
      } else {
        await pending;
        assert.deepEqual(storage.bindings, { BVtest: 101, "bili:BVTEST:p3": 303 }, change);
      }
    }
  });

  test(label + ": a changed playlist title cannot reactivate an old long-video timeline for the same P", () => {
    const { scope, rule, titles } = ordinaryPlaylist(file);
    scope.getCurrentVideoPartContext().title = titles[2] = "S2E1-3";
    const other = { ...rule, sourceStart: 1, sourceEnd: 2 };
    scope.state.collectionMappings = scope.normalizeCollectionMappings({ BVTEST: [other] });
    assert.equal(scope.getCurrentCollectionLayoutContext().currentKind, "long-range");
    scope.state.collectionMappings = scope.normalizeCollectionMappings({ BVTEST: [other, rule] });
    assert.equal(scope.getCurrentCollectionLayoutContext().currentKind, "unmapped");
  });

  test(label + ": direct playback and retries recheck playlist ownership under the binding lock", async () => {
    for (const change of ["subject", "offset", "fragment", "disabled", "incomplete menu"]) {
      const { scope, storage, patches, crossThreshold, rule } = ordinaryPlaylist(file);
      if (change === "offset") Object.assign(rule, { subjectId: 101, targetStart: 3 });
      if (change === "fragment") Object.assign(rule, { sourceStart: 2, sourceEnd: 2, segmentCount: 2, partTitles: ["EP2", "EP1"] });
      if (change === "disabled") rule.autoProgress = false;
      if (change === "incomplete menu") rule.partTitles[1] = "another title";
      const operation = {};
      storage.mappings = { BVOTHER: [rule] };
      assert.equal(await scope.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation), true);
      const gate = Promise.withResolvers();
      scope.bindingsUpdateQueue = gate.promise;
      const pending = crossThreshold();
      await flush();
      storage.mappings.BVTEST = [rule];
      gate.resolve();
      await pending;
      assert.deepEqual(patches, [], change);
      assert.equal(await operation.revalidateBinding(), false, change);
      delete storage.mappings.BVTEST;
      scope.getActiveVideoElement().currentTime = 90;
      await scope.checkAutoWatchProgress();
      assert.deepEqual(patches, [], "removing the playlist cannot reuse the rejected sample");
      await crossThreshold();
      assert.deepEqual(patches, [["/v0/users/-/collections/101/episodes", 1011]], change);
    }
  });

  test(label + ": a missed removal or reset cannot resurrect a split episode in another tab", async () => {
    const source = readSource(file);
    const setup = () => {
      const player = splitPlaylist(file);
      const { scope, storage } = player;
      Object.assign(scope.state, { manualProgressWrites: new Map(), collectionWriteScopes: new Map() });
      scope.STORAGE.episodeChange = "event";
      scope.window.addEventListener = noop;
      scope.document = { addEventListener: noop, hasFocus: () => false };
      scope.readValue = key => storage[key] ?? "";
      scope.writeValueAsync = async (key, value) => { storage[key] = value; };
      storage.event = "";
      runInSandbox(["bindEpisodeProgressChanges", "bindPlaybackReturn", "readEpisodeRetryReceipts", "readCollectionRemovals"]
        .map(name => extractFunction(source, name)).join("\n"), scope);
      return player;
    };
    for (const mode of ["deleted", "reset", "replacement", "known", "other account", "unreadable", "rewatch",
      "delayed reset", "delayed undo", "delayed mark", "delayed wait"]) {
      const { scope, storage, crossThreshold, patches } = setup();
      const peer = setup();
      peer.scope.bindPlaybackReturn(noop);
      if (mode === "other account") peer.scope.state.accountId = 22;
      const operation = peer.scope.captureCollectionOperationContext();
      if (mode === "delayed mark") await peer.scope.state.notifyEpisodeChange(operation, [1011], 2);
      else if (mode === "delayed wait") await peer.scope.state.notifyEpisodeChange(operation, [1011], undefined, undefined, true);
      else if (mode === "delayed undo") await peer.scope.state.notifyEpisodeChange(operation, [1011], 0);
      else if (mode === "reset" || mode === "rewatch" || mode === "delayed reset") {
        operation.progressRetry = {};
        await peer.scope.state.notifyEpisodeChange(operation, [1011]);
      } else await peer.scope.state.notifyEpisodeChange(operation, undefined, "deleted");
      if (mode === "known") storage.event = peer.storage.event;
      const receive = scope.bindPlaybackReturn(noop);
      const read = scope.readValueFresh;
      let reads = 0;
      scope.readValueFresh = async key => {
        if (key === "event") {
          reads++;
          if (mode === "unreadable") throw new Error("storage unavailable");
        }
        return read(key);
      };
      if (mode.startsWith("delayed ")) {
        const older = peer.storage.event;
        await peer.scope.state.notifyEpisodeChange(operation, [1011], mode === "delayed reset" ? undefined : 0);
        storage.event = peer.storage.event;
        assert.equal(await scope.state.catchUpEpisodeChange(), true);
        const gate = Promise.withResolvers();
        scope.bindingsUpdateQueue = gate.promise;
        const rewatch = crossThreshold();
        await flush();
        receive(older);
        receive(storage.event);
        gate.resolve();
        await rewatch;
        assert.deepEqual(Object.values(storage.progress)[0]?.completed, [1], mode);
        assert.equal(reads, 2, "only the catch-up and the new fragment need a storage read");
        continue;
      }
      if (mode === "rewatch") {
        await crossThreshold();
        assert.equal(reads, 1);
        storage.progress = {};
        storage.event = peer.storage.event;
        await scope.checkAutoWatchProgress();
        assert.deepEqual(storage.progress, {}, "an ended timer cannot restore a cleared fragment");
        assert.equal(reads, 1, "repeated samples of the same fragment need no extra receipt read");
        await crossThreshold();
        assert.deepEqual(Object.values(storage.progress)[0]?.completed, [1], "one new crossing suffices");
        continue;
      }
      const gate = Promise.withResolvers();
      scope.bindingsUpdateQueue = gate.promise;
      const saving = crossThreshold();
      await flush();
      storage.event = peer.storage.event;
      if (mode === "replacement") {
        const fresh = splitPlaylist(file);
        fresh.move(4);
        await fresh.crossThreshold();
        storage.progress = structuredClone(fresh.storage.progress);
      }
      gate.resolve();
      await saving;
      const expected = mode === "replacement" ? [2] : mode === "known" || mode === "other account" ? [1] : [];
      assert.deepEqual(Object.values(storage.progress)[0]?.completed ?? [], expected, mode);
      assert.deepEqual(patches, [], mode);
      if (mode === "deleted" || mode === "replacement") assert.equal(scope.state.collection, null, mode);
    }
  });

  for (const mode of ["unchanged", "tracking", "switch", "late switch", "deletion", "undo"]) {
    const undo = mode === "undo";
    test(label + ": " + (undo ? "a remote undo keeps a rewatch" : "a no-op reset only retires a current crossing")
      + " queued during split cleanup (" + mode + ")", async () => {
      const source = readSource(file);
      const stored = { event: "", fragments: {} }, entered = Promise.withResolvers(), release = Promise.withResolvers();
      let tail = Promise.resolve();
      const lock = task => {
        const next = tail.then(task);
        tail = next.catch(noop);
        return next;
      };
      const open = (part, saving = false) => {
        const player = splitPlaylist(file);
        const { scope, storage, move } = player;
        move(part);
        const { state } = scope;
        Object.assign(state, { manualProgressWrites: new Map(), collectionWriteScopes: new Map(),
          checkProgressBinding: id => id === state.subjectId });
        scope.window.addEventListener = noop;
        Object.assign(scope.STORAGE, { episodeChange: "event", bindingSubjects: "subjects" });
        Object.assign(scope, {
          PANEL_ID: "panel", document: { addEventListener: noop, hasFocus: () => false, querySelector: () => ({ value: "0" }) },
          setBusy: noop, createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop, applyLocalEpisodeProgress: noop,
          bgmRequestPagedData: async () => ({ data: structuredClone(state.episodeCollections) }),
          withBindingsLock: lock,
          readValue: () => stored.event,
          readValueFresh: async key => key === "event" ? stored.event : storage[key] ?? "{}",
          readJsonValueFresh: async key => structuredClone(key === "progress" ? stored.fragments : storage[key]),
          writeValueAsync: async (_key, value) => {
            stored.event = value;
            if (saving && undo) { entered.resolve(true); await release.promise; }
          },
          writeJsonValueAsync: async (key, value) => {
            assert.equal(key, "progress");
            if (saving && !undo && !Object.keys(value).length) { entered.resolve(true); await release.promise; }
            stored.fragments = structuredClone(value);
          },
        });
        const names = ["bindEpisodeProgressChanges", "bindPlaybackReturn", "readEpisodeRetryReceipts", "readCollectionRemovals",
          "clearCollectionSegmentProgressForSubject", "saveProgressFromInput", "applyProgressTarget",
          "isManualProgressBindingCurrent", "finishManualProgressQueue", "inheritPendingEpisodeProgress",
          "acknowledgeEpisodeWrites", "markEpisodeProgressConflict", "readEpisodeWriteResult"];
        runInSandbox(names.map(name => extractFunction(source, name, {
          async: source.includes("  async function " + name + "("),
        })).join("\n"), scope);
        return { ...player, receive: scope.bindPlaybackReturn(noop) };
      };
      const first = open(3), peer = open(4, true);
      if (undo) peer.scope.state.episodeCollections = [{ episode: { id: 1011, type: 0, sort: 1 }, type: 2 }];
      else await peer.crossThreshold();
      const clearing = peer.scope.saveProgressFromInput();
      assert.equal(await Promise.race([entered.promise, clearing.then(() => false)]), true);
      // A missed reset cannot revive an earlier watch. A crossing earned
      // after receiving an undo must survive that undo's delayed cleanup.
      if (undo) first.receive(stored.event);
      const crossing = first.crossThreshold();
      await flush();
      if (mode !== "unchanged" && !undo) {
        peer.scope.location.href += "&spm_id_from=changed";
        peer.scope.routeRefreshSeq++;
        if (mode === "switch") peer.scope.state.accountVersion++;
        if (mode === "deletion") peer.scope.getCollectionWriteState(peer.scope.state.subjectId).deletionVersion = 1;
        peer.scope.state.confirmCurrentSession = async () => {
          if (mode === "late switch") peer.scope.state.accountVersion++;
          return true;
        };
      }
      release.resolve();
      await Promise.all([clearing, crossing]);
      if (["switch", "late switch", "deletion"].includes(mode)) {
        assert.equal(stored.event, "", "a retired account or deletion cannot publish the old reset");
        return;
      }
      assert.deepEqual(Object.values(stored.fragments).map(item => item.completed), undo ? [[1]] : []);
      const last = open(4);
      await last.crossThreshold();
      assert.equal(last.patches.length, undo ? 1 : 0);
    });
  }

  test(label + ": only a verified deletion retires that account's earlier split fragments", async () => {
    const source = readSource(file);
    for (const mode of ["deleted", "unverified", "renewed", "switch", "storage failed", "recreated"]) {
      const { scope, storage, crossThreshold } = splitPlaylist(file);
      await crossThreshold();
      const { state } = scope;
      const [key] = Object.keys(storage.progress);
      const original = structuredClone(storage.progress[key]);
      const other = key.replace(/\|11$/, "|22"), sibling = key.replace("|101|", "|202|");
      storage.progress[other] = storage.progress[sibling] = structuredClone(original);
      const history = { prior: { accountId: 11, episodeId: 1010 } };
      Object.assign(state, { syncHistory: history, manualProgressWrites: new Map(), collectionWriteScopes: new Map() });
      const read = scope.readJsonValueFresh, write = scope.writeJsonValueAsync;
      let locked = false, verified = 0;
      const notifications = [];
      const attempts = [];
      Object.assign(scope, {
        DELETE_VERIFY_ATTEMPTS: 1, createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        isBgmApiRelayScopeActive: () => true, setBusy: noop, getCurrentUsername: async () => "owner",
        trackCollectionWrite: task => task,
        withBindingsLock: async task => {
          if (locked) throw new Error("lock reentry");
          locked = true;
          try { return await task(); } finally { locked = false; }
        },
        readJsonValueFresh: async name => {
          if (name === "progress" && mode === "switch") {
            state.accountId = 22;
            state.accountVersion++;
          }
          return read(name);
        },
        writeJsonValueAsync: async (name, value) => {
          attempts.push([locked, name]);
          if (mode === "storage failed") throw new Error("storage failed");
          return write(name, value);
        },
        bgmRequest: async () => {
          assert.equal(locked, false);
          verified++;
          return mode === "unverified" ? { type: 3 } : null;
        },
        requestBangumiFirstPartyDelete: async (id, user, token, context) => {
          if (mode === "renewed") storage.token = "renewed";
          await scope.confirmCollectionDeletedViaApi(id, token, user, context);
          assert.equal(locked, false);
          // The old bridge may take time to release its task. A replacement
          // collection can earn an entirely new split during that delay.
          if (mode === "recreated") storage.progress[key] = { ...original, completed: [2] };
        },
      });
      state.notifyEpisodeChange = async (_context, _ids, status, _batch, _waiting, run) => {
        await run(() => notifications.push([status, locked, !!storage.progress[key]]));
      };
      runInSandbox(["deleteCollection", "clearCollectionSegmentProgressForSubject",
        "tryConfirmCollectionDeletedViaApi", "confirmCollectionDeletedViaApi"]
        .map(name => extractFunction(source, name, { async: true })).join("\n"), scope);
      const removing = scope.deleteCollection(101);
      if (mode === "unverified") await assert.rejects(removing, /无法确认/);
      else await removing;
      assert.equal(verified, 1, mode);
      const cleared = mode === "deleted" || mode === "recreated";
      assert.deepEqual(attempts, cleared || mode === "storage failed" ? [[true, "progress"]] : [], mode);
      assert.deepEqual(notifications, mode === "switch" || mode === "unverified" ? [] : [["deleted", true, !cleared]], mode);
      assert.deepEqual(storage.progress[key]?.completed, mode === "deleted" ? undefined : mode === "recreated" ? [2] : [1], mode);
      assert.deepEqual(storage.progress[other], original, mode);
      assert.deepEqual(storage.progress[sibling], original, mode);
      assert.equal(state.syncHistory, history);
      if (mode === "storage failed") assert.match(state.error, /分段记录未能清除/);
      if (mode === "deleted") {
        const fresh = splitPlaylist(file);
        fresh.storage.progress = structuredClone(storage.progress);
        fresh.move(4);
        await fresh.crossThreshold();
        assert.deepEqual(fresh.patches, [], "a fresh P2 cannot reuse the old P1");
      }
    }
  });

  test(label + ": a replacement collection cannot inherit a split or lose a new fragment to late deletion", async () => {
    const source = readSource(file);
    let now = Date.now();
    const player = () => {
      const watch = splitPlaylist(file);
      watch.scope.Date = { now: () => now };
      runInSandbox(extractFunction(source, "clearCollectionSegmentProgressForSubject", { async: true }), watch.scope);
      return watch;
    };
    for (const mode of ["local", "third page", "first fragment", "renewed token", "old player", "queued"]) {
      const old = player(), creator = player();
      await old.crossThreshold();
      const [key] = Object.keys(old.storage.progress);
      const other = key.replace(/\|11$/, "|22"), sibling = key.replace("|101|", "|202|");
      const legacy = structuredClone(old.storage.progress[key]);
      assert.deepEqual(legacy.completed, [1]);
      const active = mode === "local" ? creator : player();
      const { scope, storage, patches, crossThreshold, move } = active;
      storage.progress = { [other]: legacy, [sibling]: legacy };
      if (mode !== "first fragment") storage.progress[key] = legacy;
      const removedAt = ++now;
      if (mode !== "first fragment") move(4);
      const gate = Promise.withResolvers();
      let pending;
      if (mode === "queued") {
        scope.bindingsUpdateQueue = gate.promise;
        pending = crossThreshold();
        await flush();
      }
      const createdAt = ++now;
      creator.scope.getCollectionWriteState(101).collectionCreatedAt = createdAt;
      if (mode !== "local") {
        creator.storage.progress = structuredClone(storage.progress);
        await creator.scope.clearCollectionSegmentProgressForSubject(101, 11, () => true, undefined, undefined, undefined, { createdAt });
        storage.progress = structuredClone(creator.storage.progress);
      }
      if (mode === "renewed token") {
        scope.state.accountVersion++;
        storage.token = scope.state.token = "renewed";
      }
      if (mode === "old player") scope.getCollectionWriteState(101).collectionCreatedAt = removedAt - 1;
      now++;
      if (pending) {
        gate.resolve();
        await pending;
        await scope.checkAutoWatchProgress();
      } else await crossThreshold();
      assert.deepEqual(patches, [], mode);
      if (mode === "old player" || mode === "queued") {
        assert.equal(storage.progress[key], undefined, "a crossing from the previous collection cannot contribute");
        continue;
      }
      const first = mode === "first fragment";
      assert.deepEqual(storage.progress[key]?.completed, first ? [1] : [2], mode);
      assert.equal(storage.progress[key]?.collectionCreatedAt, createdAt, mode);
      old.storage.progress = structuredClone(storage.progress);
      await old.scope.clearCollectionSegmentProgressForSubject(101, 11, () => true, undefined, undefined, undefined, { removedAt });
      storage.progress = structuredClone(old.storage.progress);
      assert.equal(storage.progress[key]?.collectionCreatedAt, createdAt, mode);
      assert.deepEqual(storage.progress[other], legacy, mode);
      assert.deepEqual(storage.progress[sibling], legacy, mode);
      move(first ? 4 : 3);
      await crossThreshold();
      assert.deepEqual(patches, [["/v0/users/-/collections/101/episodes", 1011]], mode);
      assert.equal(storage.progress[key], undefined, mode);
    }
  });

  test(label + ": split creation records respect resets, expiry, account ownership and the watch cache limit", async () => {
    const { scope, storage, crossThreshold, move } = splitPlaylist(file);
    let now = Date.now();
    scope.Date = { now: () => now };
    runInSandbox(extractFunction(readSource(file), "clearCollectionSegmentProgressForSubject", { async: true }), scope);
    const clear = (options, before, allowed = true) => scope.clearCollectionSegmentProgressForSubject(
      101, 11, () => true, async () => allowed, undefined, before, options);
    await crossThreshold();
    const old = structuredClone(storage.progress), [key] = Object.keys(old);
    const createdAt = ++now;
    await clear({ createdAt }, undefined, false);
    assert.deepEqual(storage.progress, old, "a changed session cannot clear fragments or publish a creation");
    await clear({ createdAt });
    scope.resetAutoWatchObservationState({ collectionChanged: true });
    await crossThreshold();
    move(4);
    assert.equal(await scope.recordCurrentCollectionSegmentProgressIfNeeded(), true);
    await clear(undefined, old);
    assert.deepEqual(storage.progress[key]?.completed, [1, 2], "a queued reset cannot subtract the old P1 from the replacement");
    await clear(undefined, structuredClone(storage.progress));
    assert.equal(storage.progress[key], undefined, "a current reset still clears the new watch");
    move(3);
    await crossThreshold();
    assert.equal(storage.progress[key]?.collectionCreatedAt, createdAt, "reset keeps the current creation");
    await clear({ removedAt: ++now });
    assert.deepEqual(storage.progress, {});

    const records = {};
    for (let i = 0; i < scope.COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES; i++) records["part-" + i] = { completed: [1], updatedAt: now };
    for (let i = 1; i <= 40; i++) records["created|101|" + i] = { completed: [], updatedAt: now - i };
    for (const invalid of ["created|0|11", "created|101|0", "created|101|11|1", "created|101|9007199254740992"]) {
      records[invalid] = { completed: [], updatedAt: now };
    }
    records["created|101|41"] = { completed: [], updatedAt: now + 1 };
    const normalized = scope.normalizeCollectionSegmentProgress(records);
    assert.equal(Object.keys(normalized).length, scope.COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES + 32);
    assert.equal(normalized["created|101|32"].updatedAt, now - 32);
    now += 24 * 60 * 60 * 1000;
    assert.equal(Object.keys(scope.normalizeCollectionSegmentProgress(normalized)).length, scope.COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES);
  });

  test(label + ": a long-lived creator can finish parts started after its shared creation marker is gone", async () => {
    for (const expired of [true, false]) {
      const creator = splitPlaylist(file), fresh = splitPlaylist(file);
      const { scope, storage, move, crossThreshold, patches } = creator;
      let now = Date.now();
      scope.Date = fresh.scope.Date = { now: () => now };
      runInSandbox(extractFunction(readSource(file), "clearCollectionSegmentProgressForSubject", { async: true }), scope);
      scope.getCollectionWriteState(101).collectionCreatedAt = now;
      const create = id => scope.clearCollectionSegmentProgressForSubject(id, 11, () => true, undefined, undefined, undefined, { createdAt: now++ });
      await create(101);
      if (expired) now += 24 * 60 * 60 * 1000;
      else for (let i = 1; i <= 32; i++) await create(101 + i);
      fresh.storage.progress = structuredClone(storage.progress);
      await fresh.crossThreshold();
      storage.progress = structuredClone(fresh.storage.progress);
      assert.equal(storage.progress["created|101|11"], undefined);
      move(4);
      await crossThreshold();
      assert.deepEqual(patches, [["/v0/users/-/collections/101/episodes", 1011]]);
    }
  });

  test(label + ": an account change before a playlist fragment save cannot credit the old account", async () => {
    for (const change of ["switch", "logout", "rotate", "cooldown"]) {
      const { scope, storage, patches, crossThreshold, move } = splitPlaylist(file);
      const gate = Promise.withResolvers();
      scope.bindingsUpdateQueue = gate.promise;
      if (change === "cooldown") scope.state.autoWatchRateLimitRetryAt = Date.now() + 60000;
      const pending = crossThreshold();
      await flush();
      // The token write won the lock, but its event has not reached the player.
      storage.token = change === "logout" ? "" : change === "rotate" ? "renewed" : "other";
      gate.resolve();
      await pending;
      assert.deepEqual(storage.progress, {}, change);
      assert.equal(storage.writes, 0, change);
      scope.state.autoWatchRateLimitRetryAt = 0;
      storage.token = scope.state.token;
      scope.getActiveVideoElement().currentTime = 90;
      await scope.checkAutoWatchProgress();
      assert.deepEqual(storage.progress, {}, "returning cannot replay the rejected crossing");
      move(4);
      await crossThreshold();
      assert.deepEqual(patches, [], "the second P alone cannot complete this episode");
      assert.deepEqual(Object.values(storage.progress)[0].completed, [2]);
      move(3);
      await crossThreshold();
      assert.deepEqual(patches, [["/v0/users/-/collections/101/episodes", 1011]]);
      assert.deepEqual(storage.progress, {});
    }
  });

  test(label + ": short and explicitly ordinary videos do not read timeline offsets", async () => {
    for (const modes of [{}, { "bvid:BVTEST": false }]) {
      const { scope, storage, crossThreshold, patches } = directWatch(file);
      scope.state.longVideoEpisodeModes = modes;
      storage.modes = structuredClone(modes);
      const read = scope.readJsonValueFresh;
      scope.readJsonValueFresh = key => {
        assert.ok(["bindings", "mappings", "modes", "paused", "thresholds"].includes(key), "ordinary playback should not read " + key);
        return read(key);
      };
      await crossThreshold();
      assert.deepEqual(patches, [["/v0/users/-/collections/101/episodes", 1011]]);
    }
  });

  test(label + ": rebinding the same subject in a different playback mode invalidates the sampled episode", async () => {
    const key = "bvid:BVTEST";
    const { scope, storage, crossThreshold, patches } = directWatch(file);
    scope.state.longVideoEpisodeModes = { [key]: false };
    const gate = Promise.withResolvers();
    scope.bindingsUpdateQueue = gate.promise;
    const pending = crossThreshold();
    await flush();
    storage.modes = { [key]: true };
    gate.resolve();
    await pending;
    assert.deepEqual(patches, [], "the old whole-video threshold cannot mark the episode named in the title");

    scope.state.longVideoEpisodeModes = { [key]: true };
    scope.state.longVideoEpisodeGuess = { timeline: { startTime: 0 } };
    storage.videos = { [key]: 0 };
    storage.modes = { [key]: false };
    assert.equal(await scope.recordCurrentCollectionSegmentProgressIfNeeded(), false, "the old timeline was disabled");
    storage.modes = {};
    assert.equal(await scope.recordCurrentCollectionSegmentProgressIfNeeded(), false, "the saved decision was cleared");
    assert.equal(storage.writes, 0);
  });

  test(label + ": direct watches compare the sampled timeline with the effective saved start time", async () => {
    const { scope, storage } = directWatch(file, { group: true });
    const whole = "bvid:BVTEST", part = whole + ":p2";
    scope.getCurrentVideoPartContext = () => ({
      partCount: 3, partNo: 2, seasonNo: 1, episodeStart: 7, episodeEnd: 12,
    });
    const check = () => scope.recordCurrentCollectionSegmentProgressIfNeeded();
    scope.state.longVideoEpisodeModes = { [part]: true };
    scope.state.longVideoEpisodeGuess = { timeline: { startTime: 0 } };
    storage.modes = { [whole]: false, [part]: true };
    storage.videos = { [whole]: 60, [part]: "0" };
    storage.owners = { "mid:42": 120 };
    assert.equal(await check(), true, "a part-specific start wins over both whole-video and uploader defaults");
    storage.videos[part] = 90;
    assert.equal(await check(), false, "another tab calibrated this part");
    delete storage.videos[part];
    assert.equal(await check(), false, "removing the override reveals a different whole-video start");
    storage.videos[whole] = 0;
    assert.equal(await check(), true, "an equivalent effective start remains safe");
    storage.videos = {};
    assert.equal(await check(), false, "the uploader start now applies");
    storage.owners["mid:42"] = "0";
    assert.equal(await check(), true);
    storage.owners = {};
    assert.equal(await check(), false, "removing the uploader offset restores the default");
    scope.state.longVideoEpisodeGuess.timeline.startTime = 7200;
    assert.equal(await check(), true);
    storage.modes = { [whole]: true };
    assert.equal(await check(), false, "explicit ranges cannot inherit the whole-video mode");
    scope.getCurrentVideoPartContext = () => ({ partCount: 3, partNo: 2, seasonNo: 1 });
    assert.equal(await check(), true, "ordinary season parts can inherit it");
    assert.equal(storage.writes, 0);
  });

  for (const mode of ["BV removed", "BV replaced", "AV removed", "range removed", "part override"]) {
    test(label + ": a new direct binding decision in another tab blocks a stale PATCH (" + mode + ")", async () => {
      const { scope, crossThreshold, storage, patches, part } = directWatch(file, {
        av: mode.startsWith("AV"), group: mode.startsWith("range") || mode.startsWith("part"),
      });
      scope.getActiveVideoElement().currentTime = 60;
      await scope.checkAutoWatchProgress();
      assert.equal(storage.reads, 0, "no binding reads below the threshold");
      const gate = Promise.withResolvers();
      scope.bindingsUpdateQueue = gate.promise;
      const pending = crossThreshold();
      await flush();
      if (mode === "BV removed") storage.bindings = { "unbound:BVtest": 101, "/video/BVtest": 101 };
      else if (mode === "BV replaced") storage.bindings = { BVtest: 202 };
      else if (mode === "part override") storage.bindings[part] = 202;
      else storage.bindings = {};
      gate.resolve();
      await pending;
      await scope.checkAutoWatchProgress();
      assert.deepEqual(patches, []);
      assert.equal(storage.writes, 0, "an automatic watch cannot migrate or recreate a binding");
    });
  }

  test(label + ": saved AV and inherited range bindings still allow a watch", async () => {
    for (const options of [{ av: true }, { group: true }]) {
      const { crossThreshold, patches, storage } = directWatch(file, options);
      await crossThreshold();
      assert.deepEqual(patches, [["/v0/users/-/collections/101/episodes", 1011]]);
      assert.equal(storage.writes, 0);
    }
  });

  test(label + ": an automatic PATCH carries a read-only check for later binding changes", async () => {
    const { scope, storage, crossThreshold } = directWatch(file);
    let revalidate;
    scope.bgmRequest = async (url, options) => { revalidate = options.revalidateBinding; };
    await crossThreshold();
    assert.equal(await revalidate(), true);
    storage.bindings = { BVtest: 202 };
    assert.equal(await revalidate(), false);
    storage.bindings = { "unbound:BVtest": 101, "/video/BVtest": 101 };
    assert.equal(await revalidate(), false);
    assert.equal(storage.writes, 0);
  });

  test(label + ": an official watch respects the current section and live MD/SS aliases", async () => {
    for (const [section, bindings, expected] of [
      [false, { "bili:md11": 101, "bili:ss22": 202 }, 1],
      [false, { "bili:md11": 202, "bili:ss22": 101 }, 0],
      [false, { "unbound:bili:md11": 101, "bili:ss22": 101 }, 0],
      [true, { "bili:md11": 101 }, 0],
      [true, { "bili:md11": 202, "bili:ss22|section:mini": 101 }, 1],
    ]) {
      const { scope, storage, crossThreshold, patches } = directWatch(file);
      scope.location = new URL("https://www.bilibili.com/bangumi/play/ss22");
      scope.getOfficialBangumiSectionBindingKeys = () => section ? ["bili:md11|section:mini", "bili:ss22|section:mini"] : [];
      scope.getOfficialBangumiBaseBindingKeys = () => ["bili:md11", "bili:ss22"];
      storage.bindings = bindings;
      await crossThreshold();
      assert.equal(patches.length, expected, JSON.stringify(bindings));
    }
  });

  test(label + ": initial title migration can finish before a direct watch is checked", async () => {
    const { scope, crossThreshold, storage, patches } = directWatch(file);
    const title = "title:123|work";
    storage.bindings = { [title]: 101 };
    scope.state.bindings = structuredClone(storage.bindings);
    const gate = Promise.withResolvers();
    scope.bindingsUpdateQueue = gate.promise;
    const migration = scope.mergeBindingKeys(["BVtest"], 101, title, scope.captureRouteContext());
    const pending = crossThreshold();
    await flush();
    assert.deepEqual(patches, []);
    gate.resolve();
    await Promise.all([migration, pending]);
    assert.equal(storage.bindings.BVtest, 101);
    assert.equal(storage.writes, 1, "only the initial migration writes");
    assert.deepEqual(patches, [["/v0/users/-/collections/101/episodes", 1011]]);
  });

  for (const change of ["none", "other owner", "unbound", "replaced", "new route", "new session", "late season"]) {
    test(label + ": a title resolved at the last episode refresh migrates only while current (" + change + ")", async () => {
      const { scope, storage, crossThreshold, patches } = directWatch(file);
      const source = readSource(file);
      const names = ["refreshEpisodeContextIfChanged", "refreshCurrentBindingIfChanged", "getCurrentBinding",
        "migrateCurrentBindingKeys", "getBindingKeysForCurrentPage", "getCrossOwnerTitleBinding",
        "getUniqueTitleBindingByToken", "getTitleBindingSubjectIdsByToken"];
      runInSandbox(names.map(name => extractFunction(source, name)).join("\n"), scope);
      const title = "title:123|work";
      storage.bindings = { [change === "other owner" ? "title:456|work" : title]: 101 };
      scope.resetSubjectSessionState(null);
      Object.assign(scope, {
        episodeContextRefreshSeq: 1, readJsonValue: (key, fallback) => storage[key] ?? fallback,
        normalizeBindingSubjects: value => value, normalizeCollectionMappings: value => value,
        isOfficialBangumiPage: () => false, isWhitelistedOwner: () => true, canReuseTitleBinding: () => true,
        getTitleBindingKey: () => title, getTitleBindingTitleToken: () => "work",
        shouldRenderFullPanel: () => true, showError: assert.fail,
      });
      const gate = Promise.withResolvers();
      scope.bindingsUpdateQueue = gate.promise;
      scope.refreshEpisodeContextIfChanged(1);
      assert.equal(scope.state.subjectId, 101);
      assert.equal(scope.routeRefreshSeq, 2, "the previous session must still be invalidated");
      const pending = crossThreshold();
      await flush();
      if (change === "unbound") storage.bindings["unbound:BVtest"] = 101;
      if (change === "replaced") storage.bindings.BVtest = 202;
      if (change === "new route") scope.location.search = "?p=2";
      if (change === "new session") scope.routeRefreshSeq++;
      if (change === "late season") scope.getPageTitle = () => "【第二季】第1集";
      gate.resolve();
      await pending;
      const current = change === "none" || change === "other owner";
      assert.equal(storage.writes, current ? 1 : 0);
      assert.equal(storage.bindings.BVtest, current ? 101 : change === "replaced" ? 202 : undefined);
      assert.deepEqual(patches, current ? [["/v0/users/-/collections/101/episodes", 1011]] : []);
    });
  }

  test(label + ": deleting a collection before or during fragment tracking cannot consume a watch", async () => {
    for (const phase of ["before", "pending", "removed"]) {
      const { scope, writes, crossThreshold } = harness(file);
      const gate = Promise.withResolvers();
      scope.recordCurrentCollectionSegmentProgressIfNeeded = () => gate.promise;
      if (phase === "before") scope.state.collectionEditContext = { deleting: true };
      const check = crossThreshold();
      await flush();
      if (phase === "pending") scope.state.collectionEditContext = { deleting: true };
      if (phase === "removed") scope.state.collection = null;
      gate.resolve(true);
      await flush();
      assert.equal(writes.length, 0, phase);
      await check;
      assert.equal(scope.state.autoEpisodeSyncLastKey, "", phase);
    }
  });

  test(label + ": an ordinary P or episode change while progress is pending cancels the previous mark", async () => {
    for (const change of ["part", "title", "episode", "layout"]) {
      const { scope, writes, crossThreshold } = harness(file);
      const gate = Promise.withResolvers();
      const part = { bvid: "BVtest", partNo: 2, partCount: 3, title: "第1集" };
      scope.getCurrentVideoPartContext = () => part;
      scope.recordCurrentCollectionSegmentProgressIfNeeded = () => gate.promise;
      const check = crossThreshold();
      await flush();
      if (change === "part") part.partNo = 3;
      if (change === "title") part.title = "花絮";
      if (change === "episode") scope.state.currentEpisodeNo = null;
      if (change === "layout") scope.isCurrentCollectionPartAutoMarkEligible = () => false;
      gate.resolve(true);
      await flush();
      assert.equal(writes.length, 0, change);
      await check;
      assert.equal(scope.state.autoEpisodeSyncLastKey, "", change);
    }
  });

  test(label + ": an unknown or out-of-range episode cannot become an automatic watch target", () => {
    const { scope } = harness(file);
    scope.state.currentEpisodeNo = null;
    scope.isCurrentEpisodeNumber = () => { throw new Error("missing numbers must not reach ordinal matching"); };
    assert.equal(scope.getCurrentNormalEpisode(), null);
    scope.state.currentEpisodeNo = 2;
    scope.state.currentEpisodeNumberSource = "label";
    scope.getEpisodeLabelLocalNo = () => 2;
    assert.equal(scope.getCurrentNormalEpisode(), null);
  });

  test(label + ": unbinding during an automatic PATCH allows the new subject to sync on the same page", async () => {
    const { scope, writes, recorded, crossThreshold } = harness(file);
    const first = crossThreshold();
    await flush();
    assert.equal(writes[0].id, 1011);
    await scope.unbindSubject();
    writes[0].resolve();
    await first;
    await scope.bindSubject(202);
    const second = crossThreshold();
    await flush();
    assert.equal(writes.length, 2);
    assert.equal(writes[1].path, "/v0/users/-/collections/202/episodes");
    assert.equal(writes[1].id, 2021);
    writes[1].resolve();
    await second;
    assert.deepEqual(recorded, [2021]);
    assert.equal(scope.state.autoEpisodeSyncing, false);
  });

  test(label + ": a late completion cannot change progress or release a new PATCH after rebinding the same subject", async () => {
    const { scope, writes, recorded, timers, crossThreshold } = harness(file);
    const first = crossThreshold();
    await flush();
    await scope.unbindSubject();
    await scope.bindSubject(101);
    const second = crossThreshold();
    await flush();
    assert.equal(writes.length, 2);
    writes[0].resolve();
    await first;
    assert.ok(scope.state.autoEpisodeSyncing);
    assert.equal(scope.getEpisodeCollectionType(1011), 0);
    assert.deepEqual(recorded, []);
    assert.equal(timers.length, 0);
    writes[1].resolve();
    await second;
    assert.deepEqual(recorded, [1011]);
    assert.equal(scope.getEpisodeCollectionType(1011), 2);
    assert.equal(scope.state.autoEpisodeSyncing, false);
  });

  test(label + ": the previous binding cannot resume an automatic write after awaiting fragment storage", async () => {
    const { scope, writes, crossThreshold } = harness(file);
    const gate = Promise.withResolvers();
    scope.recordCurrentCollectionSegmentProgressIfNeeded = () => gate.promise;
    const first = crossThreshold();
    await flush();
    await scope.unbindSubject();
    await scope.bindSubject(101);
    gate.resolve(true);
    await flush();
    assert.equal(writes.length, 0);
    await first;
  });

  test(label + ": changing subjects directly never pairs old episodes with the new subject", async () => {
    const { scope, writes, crossThreshold } = harness(file);
    const gate = Promise.withResolvers();
    scope.loadSubjectBundle = () => gate.promise;
    const binding = scope.bindSubject(202);
    await flush();
    assert.equal(scope.state.subjectId, 202);
    const playback = crossThreshold();
    await flush();
    assert.equal(writes.length, 0);
    gate.resolve();
    await Promise.all([binding, playback]);
  });

  test(label + ": rebinding the same subject drops an old optimistic rating and binding prompt", async () => {
    const { scope, writes } = harness(file);
    const { state } = scope;
    state.longVideoBindingPrompt = { subjectId: 101, mode: "identify" };
    const rating = scope.rateSubject(8);
    await flush();
    assert.equal(state.pendingCollection.rate, 8);
    assert.equal(state.busy, true);
    await scope.unbindSubject();
    assert.equal(state.busy, false);
    assert.equal(state.ratingWrite, null);
    assert.equal(state.pendingCollection, null);
    assert.equal(state.longVideoBindingPrompt, null);
    await scope.bindSubject(101);
    writes[0].reject(new Error("old rating failed"));
    await rating;
    assert.equal(state.collection.rate, 4);
    assert.equal(state.error, "");
  });

  test(label + ": unbind keeps a replacement binding made during confirmation", async () => {
    const { scope } = harness(file);
    const gate = Promise.withResolvers();
    scope.requestInlineConfirm = () => gate.promise;
    scope.refreshCurrentBindingIfChanged = () => {
      scope.state.subjectId = scope.state.bindings.BVtest;
      return true;
    };
    scope.clearLongVideoEpisodeModeDecision = () => assert.fail("the new binding is still active");
    const unbind = scope.unbindSubject();
    scope.state.bindings.BVtest = 202;
    gate.resolve(true);
    await unbind;
    assert.equal(scope.state.bindings.BVtest, 202);
    assert.equal(scope.state.subjectId, 202);
    assert.match(scope.state.message, /变化|重新确认/);
  });

  test(label + ": a route change during unbind confirmation keeps ownership of the route refresh", async () => {
    const { scope } = harness(file);
    const gate = Promise.withResolvers();
    scope.requestInlineConfirm = () => gate.promise;
    const unbind = scope.unbindSubject();
    const route = scope.routeRefreshSeq;
    scope.state.routeRefreshPending = true;
    gate.resolve(true);
    await unbind;
    assert.equal(scope.routeRefreshSeq, route);
    assert.equal(scope.state.bindings.BVtest, 101);
    assert.equal(scope.state.subjectId, 101);
  });

  test(label + ": direct A to B to A rebinding retires writes, failures and open dialogs", async () => {
    const { scope, writes } = harness(file);
    const state = scope.state;
    const closed = [];
    scope.settleInlineConfirm = (ok) => { closed.push(ok); state.inlineConfirm = null; };
    scope.removeBgmApiRelayPrompt = () => { closed.push("relay"); state.apiRelayPrompt = null; };
    scope.removeModal = () => closed.push("editor");
    const rating = scope.rateSubject(9);
    Object.assign(state, {
      autoWatchFailures: { stale: {} }, autoWatchBlockedKey: "old", autoEpisodeSyncLastKey: "old",
      inlineConfirm: {}, apiRelayPrompt: {}, apiRelayRetryNotice: {}, previewCharacterFailedKey: "old",
      collectionDeleteConfirmContext: {}, collectionEditorOpen: true, collectionEditorContext: {},
      subjectBundleContext: { subjectId: 101 },
    });
    await scope.bindSubject(202);
    assert.deepEqual(closed, ["editor", false, "relay"]);
    assert.deepEqual(Object.keys(state.autoWatchFailures), []);
    for (const field of ["ratingWrite", "pendingCollection", "subjectBundleContext", "apiRelayRetryNotice",
      "collectionEditContext", "collectionRefreshContext", "collectionDeleteConfirmContext", "collectionEditorContext"]) {
      assert.equal(state[field], null, field);
    }
    assert.equal(state.previewCharacterFailedKey, "");
    assert.equal(state.autoEpisodeSyncLastKey, "");
    assert.equal(state.autoWatchBlockedKey, "");
    await scope.bindSubject(101);
    writes[0].resolve();
    await rating;
    assert.equal(state.collection.rate, 4);
    assert.equal(state.pendingCollection, null);
  });

  test(label + ": local cleanup after a successful episode PATCH cannot cause a retry or affect a new binding", async () => {
    for (const switchSubject of [false, true]) {
      const { scope, writes, recorded, timers, crossThreshold } = harness(file);
      const cleanup = Promise.withResolvers();
      scope.clearCurrentCollectionSegmentProgress = () => cleanup.promise;
      const task = crossThreshold();
      await flush();
      writes[0].resolve();
      await flush();
      assert.equal(scope.getEpisodeCollectionType(1011), 2);
      if (switchSubject) await scope.bindSubject(202);
      cleanup.reject(new Error("local quota"));
      await task;
      assert.deepEqual(recorded, [1011]);
      assert.deepEqual(Object.keys(scope.state.autoWatchFailures), []);
      if (switchSubject) {
        assert.equal(scope.state.error, "");
        assert.equal(timers.length, 0);
      } else {
        assert.match(scope.state.error, /清除本地分段/);
        await crossThreshold();
        assert.equal(writes.length, 1);
      }
    }
  });
}
