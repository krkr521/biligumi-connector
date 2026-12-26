"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, extractConstants, extractObjectConstant, runInSandbox } = require("./_source");

const noop = () => {};
function fixture(file, favorites = [], paused = {}) {
  const source = readSource(file);
  const STORAGE = extractObjectConstant(source, "STORAGE");
  const constants = extractConstants(source, ["DEFAULT_LONG_VIDEO_EPISODE_OFFSET_SECONDS",
    "ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_AGE_MS", "ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_ENTRIES"]);
  const store = new Map([
    [STORAGE.danmakuFavorites, JSON.stringify(favorites)],
    [STORAGE.disabledAutoProgressVideos, JSON.stringify(paused)],
  ]);
  const read = key => JSON.parse(store.get(key));
  let queue = Promise.resolve();
  let activeLock = false;
  const locks = {
    request(name, options, callback) {
      assert.equal(name, "bindings");
      assert.equal(options.mode, "exclusive");
      const pending = queue.then(async () => {
        assert.equal(activeLock, false);
        activeLock = true;
        try { return await callback(); } finally { activeLock = false; }
      });
      queue = pending.catch(noop);
      return pending;
    },
  };
  function tab(key) {
    const mirror = new Map(store);
    const fresh = (name, fallback) => {
      assert.equal(activeLock, true, "fresh read outside the shared lock");
      return store.has(name) ? store.get(name) : fallback;
    };
    const write = (name, value) => {
      assert.equal(activeLock, true, "write outside the shared lock");
      store.set(name, value);
    };
    const api = {
      ...constants,
      Date: { now: () => 1712345678901 }, crypto: require("node:crypto").webcrypto,
      STORAGE, BINDINGS_LOCK_NAME: "bindings", navigator: { locks }, key, routeRefreshSeq: 1,
      state: { rawTitle: key, disabledAutoProgressVideos: read(STORAGE.disabledAutoProgressVideos),
        longVideoEpisodeVideoOffsets: {}, longVideoEpisodeModes: {}, animeMovieClassifications: {},
        danmakuFavorites: read(STORAGE.danmakuFavorites) },
      document: {}, location: { href: "https://www.bilibili.com/video/" + key },
      getCurrentVideoProgressKey: () => api.key, getLongVideoLegacyDecisionKey: () => api.key.split(":p")[0],
      getLongVideoDecisionKey: () => api.key, resetAutoWatchObservationState: noop,
      render: noop, renderDanmakuFavoritesList: noop, refreshCurrentEpisodeRecognitionState: noop,
      getActiveVideoElement: () => null, showDanmakuToast: message => api.toasts.push(message), toasts: [],
      findVisibleElement: () => ({ value: "当前输入" }), getDanmakuActionText: async () => "收藏弹幕",
      readValue: (name, fallback) => (file === EXTENSION_PATH ? mirror : store).get(name) ?? fallback,
      GM_getValue: fresh, GM_getValueFresh: fresh, GM_setValue: write,
      GM_setValueAsync: async (name, value) => {
        await new Promise(setImmediate);
        write(name, value);
      },
    };
    const names = [
      "recordEpisodeSync", "pruneSyncHistory", "initialSyncEntry", "getNormalEpisodes", "getEpisodeSortValue", "displaySubjectName", "writeJsonValue",
      "withBindingsLock", "isCurrentVideoAutoProgressDisabled", "setCurrentVideoAutoProgressDisabled",
      "syncVideoAutoProgressFromStorage", "refreshVideoAutoProgressMode",
      "runDanmakuEnhancementAction", "addCurrentDanmakuInputToFavorites", "addDanmakuFavorite",
      "deleteDanmakuFavorite", "normalizeDanmakuFavorites", "normalizeDanmakuText", "normalizeStoredDanmakuFavoriteText",
      "tryParseJson", "readJsonValue", "parseStoredJsonForUpdate", "readValueFresh", "readJsonValueFresh",
      "writeValue", "writeValueAsync", "writeJsonValueAsync", "updateStoredDanmakuFavorites",
      "updateLongVideoMap", "getLongVideoVideoOffsetSeconds", "normalizeLongVideoOffsetSeconds",
      "isInitialRecord", "normalizeStoredMap", "initialNumber", "initialBoolean",
      "setLongVideoVideoOffsetSeconds", "clearLongVideoVideoOffset",
      "setLongVideoEpisodeModeDecision", "clearLongVideoEpisodeModeDecision",
      "normalizeAnimeMovieClassifications", "cacheAnimeMovieClassification",
    ];
    return runInSandbox(names.map(name => extractFunction(source, name, {
      async: source.includes("  async function " + name + "("),
    })).join("\n"), api);
  }
  return { tab, store, STORAGE, read, paused: () => read(STORAGE.disabledAutoProgressVideos), favorites: () => read(STORAGE.danmakuFavorites) };
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  function episodeTab(db, subjectId, sorts) {
    const api = db.tab("tab-" + subjectId);
    Object.assign(api.state, {
      subjectId, subject: { id: subjectId, name: "Title " + subjectId }, syncHistory: {},
      episodes: sorts.map((sort, index) => ({ sort, id: subjectId * 10 + index, type: 0 })),
    });
    return api;
  }

  function resumeTab(batch = false) {
    const source = readSource(file);
    const STORAGE = extractObjectConstant(source, "STORAGE");
    const events = {}, signals = [], bindings = [], accounts = [];
    const state = { token: "fixture-a", accountVersion: 1, bindings: { OLD: 101 }, collectionMappings: {},
      opedSkipSeconds: 85, opedSkips: {}, apiRelayAutoFallbackEnabled: false };
    const values = { [STORAGE.token]: state.token, [STORAGE.bindings]: JSON.stringify(state.bindings),
      [STORAGE.episodeChange]: "initial" };
    const addEventListener = (name, fn) => { events[name] = fn; };
    const readValue = (key, fallback) => values[key] ?? fallback;
    const api = {
      STORAGE, state, document: { addEventListener, getElementById: () => null }, window: { addEventListener }, readValue,
      readValueFresh: async (key, fallback) => readValue(key, fallback),
      isSupportedWatchPage: () => true, bindEpisodeProgressChanges: () => value => signals.push(value),
      syncAccessTokenFromStorage(value) {
        if (value === state.token) return;
        accounts.push(value);
        state.token = value;
        state.accountVersion++;
      },
    };
    const batches = [];
    Object.assign(api, {
      LONG_VIDEO_MIN_DURATION_SECONDS: 3600, getActiveVideoElement: () => ({}),
      DEFAULT_OPED_SKIP_SECONDS: 85, refreshOpedSkipButton: noop, SETTINGS_ID: "settings",
      getLongVideoDurationSeconds: () => api.duration || 120,
      isCurrentVideoAutoProgressDisabled: () => !!state.disabledAutoProgressVideos?.current,
      refreshVideoAutoProgressMode: () => { api.refreshes++; }, refreshes: 0,
    });
    runInSandbox(["bindPlaybackReturn", "isInitialRecord", "tryParseJson", "normalizeStoredMap",
      "initialNumber", "initialBoolean", "syncVideoAutoProgressFromStorage", "syncAutoWatchThresholdsFromStorage",
      "syncApiRelayAutoFallbackFromStorage", "syncOpedSkipFromStorage", "getOpedSkipConfig", "getOpedSkipModeLabel",
      "initialOpedSkip", "normalizeOpedSkipSeconds", "hasOpedSkipSecondsOverride", "getGlobalOpedSkipSeconds",
      "applyStoredAutoWatchThresholds", "normalizeAutoWatchThreshold"].map(name => extractFunction(source, name)).join("\n"), api);
    const refresh = batch ? async keys => { batches.push(Array.from(keys)); await api.beforeRead?.(keys); } : undefined;
    if (label === "userscript") {
      api.DEFAULT_OPED_SKIP_HOTKEY = "Ctrl+Alt+ArrowRight";
      state.opedSkipHotkey = api.DEFAULT_OPED_SKIP_HOTKEY;
      runInSandbox(["syncOpedSkipHotkeyFromStorage", "normalizeHotkey", "normalizeHotkeyKey", "formatHotkey", "readSettingsHotkey"]
        .map(name => extractFunction(source, name)).join("\n"), api);
    }
    const notify = api.bindPlaybackReturn((...args) => bindings.push(args), refresh, api.syncOpedSkipHotkeyFromStorage);
    return { api, state, STORAGE, values, events, signals, bindings, accounts, notify, batches };
  }

  test(label + ": focus restores a missed resume and threshold without reading unused timeline maps", async () => {
    const { api, state, STORAGE, values, events, bindings, batches } = resumeTab(label === "extension");
    state.routeSelectionKey = "/VIDEO/BVTEST:p1";
    state.autoWatchThresholds = { 42: 100 };
    state.disabledAutoProgressVideos = { current: true };
    values[STORAGE.autoWatchThresholds] = '{"42":80}';
    values[STORAGE.longVideoEpisodeOffsets] = '{"mid:42":600}';
    events.focus();
    await new Promise(setImmediate);
    assert.equal(state.autoWatchThresholds[42], 80);
    assert.equal(api.refreshes, 1);
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), false);
    assert.deepEqual(bindings, []);
    if (label === "extension") {
      assert.equal(batches.length, 1);
      assert.ok(batches[0].includes(STORAGE.autoWatchThresholds));
      assert.ok(!batches[0].includes(STORAGE.longVideoEpisodeOffsets));
    }
    api.duration = 9240;
    events.focus();
    await new Promise(setImmediate);
    assert.equal(api.refreshes, 1);
    assert.deepEqual(bindings, [[STORAGE.longVideoEpisodeOffsets, "{}", values[STORAGE.longVideoEpisodeOffsets]]]);
  });

  test(label + ": a focus before media metadata refreshes timeline settings once, only for the active long player", async () => {
    for (const event of ["loadedmetadata", "durationchange", "playing"]) {
      const { api, state, STORAGE, events, bindings, batches } = resumeTab(label === "extension");
      const first = { duration: 120 }, active = { duration: NaN };
      state.routeSelectionKey = "/VIDEO/BVTEST:p1";
      api.getActiveVideoElement = () => first;
      events.focus();
      await new Promise(setImmediate);
      events.playing({ target: first });
      state.routeSelectionKey = "/VIDEO/BVTEST:p2";
      api.getActiveVideoElement = () => active;
      first.duration = 9240;
      events.loadedmetadata({ target: first });
      events.durationchange({ target: active });
      assert.deepEqual(bindings, []);
      active.duration = 9240;
      events[event]({ target: active });
      for (const name of ["loadedmetadata", "durationchange", "playing"]) events[name]({ target: active });
      assert.deepEqual(bindings, [[STORAGE.longVideoEpisodeModes]]);
      api.duration = 9240;
      events.focus();
      await new Promise(setImmediate);
      events.playing({ target: active });
      assert.equal(bindings.length, 1, "an ordinary focus already fetched the maps");
      if (label === "extension") assert.equal(batches.length, 2);
    }
  });

  test(label + ": a new part picks up missed pause and resume events before route settlement", async () => {
    const { api, state, STORAGE, values, events, bindings } = resumeTab(label === "extension");
    const key = STORAGE.disabledAutoProgressVideos;
    const active = { duration: NaN };
    state.routeRefreshPending = true;
    state.routeSelectionKey = "/";
    api.getCurrentRouteSelectionKey = () => "/VIDEO/BVTEST:p2";
    api.getActiveVideoElement = () => active;
    values[key] = '{"current":true}';
    await state.prepareVideoSelection(api.getCurrentRouteSelectionKey());
    assert.equal(state.disabledAutoProgressVideos.current, true);
    assert.equal(api.refreshes, 0, "do not start recognition for the outgoing part");
    assert.deepEqual(bindings, []);
    active.duration = 9240;
    events.loadedmetadata({ target: active });
    events.durationchange({ target: active });
    assert.deepEqual(bindings, [[STORAGE.longVideoEpisodeModes]]);
    values[key] = "{}";
    await state.prepareVideoSelection(api.getCurrentRouteSelectionKey());
    assert.equal(state.disabledAutoProgressVideos.current, undefined);
    assert.equal(api.refreshes, 0);
    assert.equal(bindings.length, 2, "an already loaded long player needs no further metadata event");
  });

  test(label + ": switching parts recovers the current session before reusing a subject", async () => {
    const { api, state, STORAGE, values, accounts, signals, batches } = resumeTab(label === "extension");
    const part = "/VIDEO/BVTEST:p2";
    api.getCurrentRouteSelectionKey = () => part;
    state.routeRefreshPending = true;
    values[STORAGE.token] = "fixture-b";
    values[STORAGE.episodeChange] = "101|tab|1|11|1001|2";
    await state.prepareVideoSelection(part);
    assert.deepEqual(accounts, ["fixture-b"]);
    assert.deepEqual(signals, [], "the new session loads its own progress");
    if (label === "extension") assert.deepEqual(batches, [[STORAGE.disabledAutoProgressVideos, STORAGE.token,
      STORAGE.episodeChange, STORAGE.bindings, STORAGE.bindingSubjects, STORAGE.collectionMappings]]);
    values[STORAGE.episodeChange] = "101|tab|2|22|1002|2";
    await state.prepareVideoSelection(part);
    await state.prepareVideoSelection(part);
    assert.deepEqual(signals, [values[STORAGE.episodeChange]], "an unchanged signal is not replayed");
    assert.deepEqual(accounts, ["fixture-b"]);
  });

  test(label + ": subsequent account and progress events win over the selection read", async () => {
    const { api, state, STORAGE, values, accounts, signals, notify } = resumeTab();
    const part = "/VIDEO/BVTEST:p2";
    api.getCurrentRouteSelectionKey = () => part;
    state.routeRefreshPending = true;
    values[STORAGE.episodeChange] = "101|tab|1|11|1001|2";
    const preparing = state.prepareVideoSelection(part);
    api.syncAccessTokenFromStorage("fixture-b");
    notify("101|tab|2|22|1002|2");
    await preparing;
    assert.deepEqual(accounts, ["fixture-b"]);
    assert.deepEqual(signals, ["101|tab|2|22|1002|2"]);
  });

  test(label + ": a focus or route read overtaken by a progress event rechecks once and preserves a newer event", async () => {
    for (const route of [false, true]) {
      for (const mode of ["unrelated", "owner", "empty", "newer", "older", "unclear", "twice", "failed", "abandoned"]) {
        const batch = label === "extension";
        const { api, state, STORAGE, values, events, signals, notify } = resumeTab(batch);
        const first = Promise.withResolvers(), second = Promise.withResolvers();
        const part = "/VIDEO/BVTEST:p2";
        Object.assign(state, { subjectId: 101, accountId: 77, routeRefreshPending: route });
        api.getCurrentRouteSelectionKey = () => part;
        const fresh = "101|peer|3|77|1001|0";
        const live = mode === "owner" ? "101|other|5|88|1001|2"
          : mode === "newer" ? "101|peer|2|77|1001|2"
          : mode === "older" ? "101|peer|4|77|1001|2"
          : mode === "unclear" ? "101|other|5|77|1001|2" : "202|other|4|77|2001|2";
        const key = STORAGE.episodeChange;
        values[key] = mode === "empty" ? "" : live;
        let reads = 0;
        api.beforeRead = () => { reads++; return first.promise; };
        const read = api.readValueFresh;
        api.readValueFresh = async (name, fallback) => {
          if (name !== key) return read(name, fallback);
          if (++reads === 1) await first.promise;
          else if (reads === 2) return second.promise;
          return values[key];
        };
        const pending = route ? state.prepareVideoSelection(part) : events.focus();
        await new Promise(setImmediate);
        notify(live);
        first.resolve();
        await new Promise(setImmediate);
        const later = "101|peer|4|77|1001|2";
        if (mode === "twice") notify(later);
        if (mode === "abandoned") {
          state.routeRefreshPending = false;
          api.document.hidden = true;
          events.visibilitychange();
        }
        if (mode === "failed") second.reject(new Error("temporarily unavailable"));
        else second.resolve(fresh);
        await pending;
        await new Promise(setImmediate);
        assert.equal(reads, 2, mode);
        const accept = ["unrelated", "owner", "empty", "newer"].includes(mode);
        assert.deepEqual(signals, [live, ...(accept ? [fresh] : mode === "twice" ? [later] : [])], mode);
        if (mode === "failed" || mode === "older") {
          values[key] = fresh;
          await state.catchUpEpisodeChange();
          assert.deepEqual(signals, mode === "failed" ? [live, fresh] : [live], mode);
        }
      }
    }
  });

  test(label + ": an old part read cannot erase a live pause or restart an abandoned route", async () => {
    const { api, state, values, STORAGE } = resumeTab(label === "extension");
    const reads = [];
    const part = "/VIDEO/BVTEST:p2";
    api.getCurrentRouteSelectionKey = () => part;
    api.readValueFresh = (key, fallback) => key === api.STORAGE.disabledAutoProgressVideos
      ? new Promise(resolve => reads.push(resolve)) : Promise.resolve(api.readValue(key, fallback));
    api.beforeRead = () => new Promise(resolve => reads.push(value => {
      values[STORAGE.disabledAutoProgressVideos] = value;
      resolve();
    }));
    state.routeRefreshPending = true;
    const first = state.prepareVideoSelection(part);
    const second = state.prepareVideoSelection(part);
    reads[1]('{"current":true}');
    await second;
    reads[0]("{}");
    await first;
    assert.equal(state.disabledAutoProgressVideos.current, true);
    const stale = state.prepareVideoSelection(part);
    api.syncVideoAutoProgressFromStorage('{"current":true,"other":true}');
    reads[2]("{}");
    await stale;
    assert.equal(state.disabledAutoProgressVideos.other, true);
    const abandoned = state.prepareVideoSelection(part);
    state.routeRefreshPending = false;
    reads[3]("{}");
    await abandoned;
    assert.equal(state.disabledAutoProgressVideos.current, true);
  });

  test(label + ": returning to a suspended player restores skip settings and relay revocations without saving drafts", async () => {
    const { api, state, STORAGE, values, events, bindings, signals, batches } = resumeTab(label === "extension");
    const seconds = { value: "85" }, enabled = { checked: true }, relay = { checked: true }, mode = {};
    const settings = { querySelector: name => name.includes("skip-seconds") ? seconds : name.includes("skip-enabled") ? enabled
      : name.includes("skip-mode") ? mode : name.includes("api-relay") ? relay : null };
    const snapshot = { subjectId: 101, opedSkipSeconds: 85, opedSkips: true };
    api.document.getElementById = () => settings;
    api.settingsDialogSnapshots = new WeakMap([[settings, snapshot]]);
    Object.assign(state, { settingsOpen: true, subjectId: 101, apiRelayAutoFallbackEnabled: true });
    values[STORAGE.opedSkipSeconds] = "64";
    values[STORAGE.opedSkips] = '{"101":{"enabled":false,"seconds":27}}';
    values[STORAGE.apiRelayAutoFallback] = "0";
    events.focus();
    await new Promise(setImmediate);
    assert.equal(state.apiRelayAutoFallbackEnabled, false);
    assert.equal(relay.checked, false);
    assert.equal(seconds.value, "64");
    assert.equal(enabled.checked, false);
    assert.match(mode.textContent, /27/);
    assert.equal(api.getOpedSkipConfig().seconds, 27);
    if (label === "extension") assert.equal(batches.length, 1);
    seconds.value = "49";
    values[STORAGE.opedSkipSeconds] = 55;
    const fresh = api.readValueFresh;
    api.readValueFresh = (key, fallback) => key === STORAGE.opedSkipSeconds
      ? Promise.reject(new Error("display-only numeric value")) : fresh(key, fallback);
    delete values[STORAGE.opedSkips];
    events.pageshow({ persisted: true });
    await new Promise(setImmediate);
    assert.equal(api.getOpedSkipConfig().seconds, 55);
    assert.equal(enabled.checked, true);
    assert.equal(seconds.value, "49");
    assert.equal(snapshot.opedSkipSeconds, 64);
    assert.deepEqual(bindings, []);
    assert.deepEqual(signals, []);
  });

  test(label + ": a pending or completed relay revocation wins over a delayed focus read", async () => {
    for (const pendingAtStart of [true, false]) {
      const { api, state, STORAGE, values, events } = resumeTab();
      state.apiRelayRevocationPending = pendingAtStart;
      state.apiRelayAutoFallbackEnabled = !pendingAtStart;
      values[STORAGE.apiRelayAutoFallback] = "1";
      const barrier = Promise.withResolvers();
      const read = api.readValueFresh;
      api.readValueFresh = (key, fallback) => key === STORAGE.bindings ? barrier.promise : read(key, fallback);
      events.focus();
      await new Promise(setImmediate);
      state.apiRelayRevocationPending = false;
      values[STORAGE.apiRelayAutoFallback] = "0";
      api.syncApiRelayAutoFallbackFromStorage("0");
      barrier.resolve(values[STORAGE.bindings]);
      await new Promise(setImmediate);
      assert.equal(state.apiRelayAutoFallbackEnabled, false);
    }
  });

  if (label === "userscript") test("userscript: OP/ED shortcuts follow remote edits and preserve unsaved captures", async () => {
    const { api, state, STORAGE, values, events } = resumeTab();
    const key = STORAGE.opedSkipHotkey;
    const input = { dataset: { hotkey: state.opedSkipHotkey }, value: "Ctrl+Alt+→" };
    const settings = { querySelector: () => input };
    const snapshot = { opedSkipHotkey: state.opedSkipHotkey };
    api.document.getElementById = () => settings;
    api.settingsDialogSnapshots = new WeakMap([[settings, snapshot]]);
    let notify;
    api.GM_addValueChangeListener = (name, listener) => { if (name === key) notify = listener; };
    runInSandbox(extractFunction(readSource(file), "bindAccessTokenChanges"), api);
    api.bindAccessTokenChanges();
    values[key] = "Alt+Shift+K";
    notify(key, "", "Alt+Shift+J", true);
    assert.equal(input.value, "Alt+Shift+K");
    assert.equal(snapshot.opedSkipHotkey, "Alt+Shift+K");
    values[key] = "";
    events.focus();
    await new Promise(setImmediate);
    assert.equal(state.opedSkipHotkey, "");
    assert.equal(input.dataset.hotkey, "");
    assert.equal(snapshot.opedSkipHotkey, "");
    input.dataset.hotkey = "Ctrl+Shift+P";
    delete values[key];
    events.pageshow({ persisted: true });
    await new Promise(setImmediate);
    assert.equal(state.opedSkipHotkey, api.DEFAULT_OPED_SKIP_HOTKEY);
    assert.equal(input.dataset.hotkey, "Ctrl+Shift+P");
    assert.equal(snapshot.opedSkipHotkey, "");
  });

  test(label + ": a late focus snapshot cannot signal a reversal of newer binding or timeline edits", async () => {
    const { api, state, STORAGE, values, events, bindings } = resumeTab();
    const pending = Promise.withResolvers();
    const read = api.readValueFresh;
    api.duration = 9240;
    state.routeSelectionKey = "/VIDEO/BVTEST:p1";
    state.longVideoEpisodeModes = { video: true };
    api.readValueFresh = (key, fallback) => key === STORAGE.longVideoEpisodeModes ? pending.promise : read(key, fallback);
    events.focus();
    await new Promise(setImmediate);
    state.bindings = { OLD: 202 };
    state.longVideoEpisodeModes = { video: false };
    pending.resolve('{"video":true}');
    await new Promise(setImmediate);
    assert.deepEqual(bindings, [], "a stale synthetic change could discard a valid playback sample");
    const again = Promise.withResolvers();
    values[STORAGE.longVideoEpisodeModes] = JSON.stringify(state.longVideoEpisodeModes);
    api.readValueFresh = (key, fallback) => key === STORAGE.bindings ? again.promise : read(key, fallback);
    events.focus();
    await new Promise(setImmediate);
    state.bindings = { ...state.bindings };
    again.resolve('{"OLD":303}');
    await new Promise(setImmediate);
    assert.deepEqual(bindings, [[STORAGE.bindings, '{"OLD":202}', '{"OLD":303}']]);
  });

  test(label + ": a focus read cannot save a threshold draft or undo a newer pause notification", async () => {
    const { api, state, STORAGE, values, events } = resumeTab();
    const pending = Promise.withResolvers();
    const read = api.readValueFresh;
    api.readValueFresh = (key, fallback) => key === STORAGE.disabledAutoProgressVideos ? pending.promise : read(key, fallback);
    const slider = { value: "90" }, settings = { querySelector: () => slider };
    const snapshot = { scopeKey: "42", autoWatchThresholds: 100 };
    api.SETTINGS_ID = "settings";
    api.document.getElementById = () => settings;
    api.settingsDialogSnapshots = new WeakMap([[settings, snapshot]]);
    state.settingsOpen = true;
    state.autoWatchThresholds = { 42: 100 };
    values[STORAGE.autoWatchThresholds] = '{"42":80}';
    events.focus();
    await new Promise(setImmediate);
    api.syncVideoAutoProgressFromStorage('{"current":true}');
    pending.resolve("{}");
    await new Promise(setImmediate);
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), true);
    assert.equal(state.autoWatchThresholds[42], 80);
    assert.equal(slider.value, "90");
    assert.equal(snapshot.autoWatchThresholds, 100);
  });

  test(label + ": a restored tab reconciles missed account, binding and episode notifications without polling the server", async () => {
    const { api, state, STORAGE, values, events, signals, bindings, accounts, notify } = resumeTab();
    values[STORAGE.token] = "fixture-b";
    values[STORAGE.bindings] = '{"OLD":202}';
    values[STORAGE.episodeChange] = "101|peer|2|22|1010|0";
    api.document.hidden = true;
    events.visibilitychange();
    events.pageshow({ persisted: false });
    await new Promise(setImmediate);
    assert.deepEqual(accounts, []);
    api.document.hidden = false;
    events.pageshow({ persisted: true });
    events.focus();
    await new Promise(setImmediate);
    assert.deepEqual(accounts, ["fixture-b"]);
    assert.deepEqual(signals, [values[STORAGE.episodeChange]]);
    assert.deepEqual(bindings, [[STORAGE.bindings, '{"OLD":101}', '{"OLD":202}']]);
    state.bindings = { OLD: 202 };
    notify(values[STORAGE.episodeChange] = "101|peer|3|22|1011|2");
    events.focus();
    await new Promise(setImmediate);
    assert.equal(signals.length, 2, "do not reapply an already delivered signal");
    assert.equal(bindings.length, 1, "focus by itself keeps drafts and playback intact");
    delete values[STORAGE.token];
    values[STORAGE.collectionMappings] = '{"OLD":[]}';
    events.visibilitychange();
    await new Promise(setImmediate);
    assert.deepEqual(accounts, ["fixture-b", ""]);
    assert.equal(signals.length, 2);
    assert.deepEqual(bindings.at(-1), [STORAGE.collectionMappings, "{}", '{"OLD":[]}']);
  });

  test(label + ": a competing storage event, another focus or a failed read cannot restore a stale account or episode", async () => {
    for (const mode of ["account", "focus", "notify", "hidden", "failed"]) {
      const { api, state, STORAGE, values, events, signals, accounts, notify } = resumeTab();
      const read = Promise.withResolvers();
      const fresh = api.readValueFresh;
      const held = mode === "notify" ? STORAGE.episodeChange : STORAGE.token;
      api.readValueFresh = async (key, fallback) => key === held ? read.promise : fresh(key, fallback);
      events.focus();
      await new Promise(setImmediate);
      if (mode === "account") api.syncAccessTokenFromStorage("fixture-b");
      if (mode === "hidden") {
        api.document.hidden = true;
        events.visibilitychange();
      }
      if (mode === "focus") {
        values[STORAGE.token] = "fixture-b";
        api.readValueFresh = fresh;
        events.focus();
      }
      if (mode === "notify") notify("delivered");
      if (mode === "failed") read.reject(new Error("unavailable"));
      else read.resolve("stale");
      await new Promise(setImmediate);
      const switched = mode === "account" || mode === "focus";
      assert.deepEqual(accounts, switched ? ["fixture-b"] : [], mode);
      assert.equal(state.token, switched ? "fixture-b" : "fixture-a", mode);
      assert.deepEqual(signals, mode === "notify" ? ["delivered"] : [], mode);
    }
  });

  test(label + ": sync history distinguishes EP0, missing numbers, duplicate sorts and ordinary episodes", async () => {
    const db = fixture(file);
    const a = episodeTab(db, 101, [0, null, "", "  ", "1", 1, 1011, 1.5]);
    const ids = a.state.episodes.map(ep => ep.id);
    await a.recordEpisodeSync(ids);
    assert.equal(a.state.syncHistory["101_0"].episodeId, 1010);
    await a.recordEpisodeSync(ids.toReversed());
    const stored = db.read(db.STORAGE.syncHistory);
    assert.equal(stored["101_0"].episodeId, 1010);
    assert.equal(stored["101_1"].episodeId, 1014);
    assert.equal(stored["101_1011"].episodeId, 1016, "the ID of an unnumbered episode cannot occupy a sort key");
    assert.equal(stored["101_1.5"].episodeId, 1017);
    const entries = Object.values(stored).sort((left, right) => left.episodeId - right.episodeId);
    assert.deepEqual(entries.map(entry => entry.episodeId), ids);
    assert.deepEqual(entries.map(entry => entry.episodeSort), [0, null, null, null, 1, 1, 1011, 1.5]);
    assert.deepEqual(structuredClone(a.state.syncHistory), stored);
  });

  test(label + ": the same chapter watched by two accounts keeps independent receipts and leaves unowned history alone", async () => {
    const db = fixture(file);
    const key = db.STORAGE.syncHistory;
    const legacy = { subjectId: 101, episodeId: 1010, syncedAt: 1, note: "older installation" };
    const malformed = { ...legacy, accountId: "invalid" };
    db.store.set(key, JSON.stringify({ "101_1": legacy, bad: malformed }));
    const a = episodeTab(db, 101, [1, 2]);
    const b = episodeTab(db, 101, [1, 2]);
    Object.assign(a.state, { accountId: 11, token: "fixture-a" });
    Object.assign(b.state, { accountId: 22, token: "fixture-b" });
    await Promise.all([a.recordEpisodeSync([1010]), b.recordEpisodeSync([1010])]);
    await a.recordEpisodeSync([1010, 1011]);
    const stored = db.read(key);
    assert.deepEqual(stored["101_1"], legacy);
    assert.deepEqual(stored.bad, malformed);
    assert.deepEqual(Object.values(stored).filter(row => row.episodeId === 1010 && Number.isInteger(row.accountId))
      .map(row => row.accountId).sort(), [11, 22]);
    assert.equal(Object.keys(stored).length, 5);
    assert.deepEqual(Object.values(a.state.syncHistory).map(row => row.accountId), [11, 11]);
    assert.deepEqual(Object.values(b.state.syncHistory).map(row => row.accountId), [22]);
    assert.doesNotMatch(JSON.stringify(stored), /fixture-/);
    const pending = a.recordEpisodeSync([1010]);
    a.state.accountId = 22;
    a.state.syncHistory = {};
    await pending;
    assert.deepEqual(a.state.syncHistory, {}, "a late storage callback cannot restore the previous account");
    a.state.accountId = null;
    const before = db.store.get(key);
    await a.recordEpisodeSync([1011]);
    assert.equal(db.store.get(key), before, "a missing profile does not authorize overwriting a legacy entry");
  });

  test(label + ": stale tabs merge only newly confirmed episodes under the shared lock before pruning", async () => {
    const db = fixture(file);
    const old = Object.fromEntries(Array.from({ length: 300 }, (_, i) => ["old_" + i,
      { subjectId: 7, episodeId: i + 1, syncedAt: i, extra: "legacy" }]));
    db.store.set(db.STORAGE.syncHistory, JSON.stringify(old));
    const a = episodeTab(db, 101, [1, 2]), b = episodeTab(db, 202, [1]);
    a.state.syncHistory = structuredClone(old);
    b.state.syncHistory = structuredClone(old);
    b.state.syncHistory.removed = { subjectId: 90, episodeId: 999, syncedAt: b.Date.now() };
    const first = a.recordEpisodeSync([1010]);
    const other = b.recordEpisodeSync([2020]);
    const last = a.recordEpisodeSync([1011]);
    Object.assign(a.state, { subjectId: 303, subject: { id: 303, name: "Different" }, episodes: [] });
    await Promise.all([first, other, last]);
    const saved = db.read(db.STORAGE.syncHistory);
    assert.equal(Object.keys(saved).length, 300);
    assert.equal(saved["101_1"].episodeId, 1010);
    assert.equal(saved["101_2"].subjectName, "Title 101");
    assert.equal(saved["202_1"].episodeId, 2020);
    assert.equal(saved.removed, undefined, "stale local records must not reappear");
    assert.deepEqual(saved.old_3, old.old_3);
    for (const key of ["old_0", "old_1", "old_2"]) assert.equal(saved[key], undefined);
    assert.equal(a.state.syncHistory["202_1"].episodeId, 2020);
  });

  test(label + ": damaged sync history and newer records survive stale or conflicting updates", async () => {
    const db = fixture(file);
    const a = episodeTab(db, 101, [1, 2, 3]);
    for (const damaged of ["{", "[]", "null", { native: "map" }]) {
      db.store.set(db.STORAGE.syncHistory, damaged);
      await a.recordEpisodeSync([1010]);
      assert.equal(db.store.get(db.STORAGE.syncHistory), damaged);
    }
    const old = {
      "101_1": { subjectId: 101, episodeId: 4321, syncedAt: 1, legacy: true },
      "101_2": { broken: true },
      "101_id:1011": { damaged: true },
      "101_3": { subjectId: 101, episodeId: "1012", syncedAt: a.Date.now() + 1, note: "newer" },
      unrelated: null,
    };
    db.store.set(db.STORAGE.syncHistory, JSON.stringify(old));
    await a.recordEpisodeSync([1010, 1011, 1012]);
    await a.recordEpisodeSync([1011]);
    const saved = db.read(db.STORAGE.syncHistory);
    for (const key of Object.keys(old)) assert.deepEqual(saved[key], old[key]);
    assert.deepEqual(Object.values(saved).map(entry => entry?.episodeId).filter(id => typeof id === "number").sort(), [1010, 1011, 4321]);
    assert.equal(Object.keys(saved).length, 7);
    assert.equal(a.state.syncHistory.unrelated, undefined);
  });

  test(label + ": cross-tab pauses invalidate the active video without resetting other observations", async () => {
    const { tab } = fixture(file);
    const api = tab("A:p2");
    let refreshes = 0;
    api.refreshCurrentEpisodeRecognitionState = () => { refreshes++; };
    api.syncVideoAutoProgressFromStorage('{"B":true}');
    assert.equal(refreshes, 0);
    api.syncVideoAutoProgressFromStorage('{"A":true}');
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), true, "legacy video key applies to P2");
    for (const value of ['{"A":true,"B":true}', "{", "[]", "null"]) api.syncVideoAutoProgressFromStorage(value);
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), true);
    assert.equal(refreshes, 1);
    api.syncVideoAutoProgressFromStorage('{"A":true,"A:p2":false}');
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), false);
    api.key = "A:p3";
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), true);
    api.syncVideoAutoProgressFromStorage(undefined);
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), false);
    assert.equal(refreshes, 3);
  });

  test(label + ": two tabs can change independent offsets, modes and movie classifications without overwriting each other", async () => {
    const { tab, STORAGE, read } = fixture(file);
    const a = tab("A:p2"), b = tab("B");
    const invalidate = async (action) => {
      a.state.longVideoDetectionCache = { stale: true };
      a.state.longVideoDetectionKeyMemo = { stale: true };
      await action();
      assert.equal(a.state.longVideoDetectionCache, null);
      assert.equal(a.state.longVideoDetectionKeyMemo, null);
    };
    await invalidate(() => Promise.all([a.setLongVideoVideoOffsetSeconds(0), b.setLongVideoVideoOffsetSeconds(120)]));
    await invalidate(() => Promise.all([a.setLongVideoEpisodeModeDecision(true), b.setLongVideoEpisodeModeDecision(false)]));
    await invalidate(() => Promise.all([a.cacheAnimeMovieClassification(1, true), b.cacheAnimeMovieClassification(2, false)]));
    assert.deepEqual(read(STORAGE.longVideoEpisodeVideoOffsets), { "A:p2": 0, B: 120 });
    assert.deepEqual(read(STORAGE.longVideoEpisodeModes), { "A:p2": true, B: false });
    const movies = read(STORAGE.animeMovieClassifications);
    assert.equal(movies[1].isMovie, true);
    assert.equal(movies[2].isMovie, false);
    await invalidate(() => a.clearLongVideoVideoOffset());
    await invalidate(() => a.clearLongVideoEpisodeModeDecision());
    assert.deepEqual(read(STORAGE.longVideoEpisodeVideoOffsets), { B: 120 });
    assert.deepEqual(read(STORAGE.longVideoEpisodeModes), { B: false });
  });

  test(label + ": unrelated writes preserve raw video preferences without enabling malformed entries", async () => {
    const { tab, store, STORAGE, read } = fixture(file, [], { A: true, "A:p3": null });
    store.set(STORAGE.longVideoEpisodeModes, JSON.stringify({ A: "false", B: false }));
    store.set(STORAGE.longVideoEpisodeVideoOffsets, JSON.stringify({ A: null, B: "0" }));
    const api = tab("X");
    await api.setLongVideoEpisodeModeDecision(true);
    await api.setLongVideoVideoOffsetSeconds(150);
    await api.setCurrentVideoAutoProgressDisabled(true);
    assert.deepEqual(read(STORAGE.longVideoEpisodeModes), { A: "false", B: false, X: true });
    assert.deepEqual(read(STORAGE.longVideoEpisodeVideoOffsets), { A: null, B: "0", X: 150 });
    assert.deepEqual(read(STORAGE.disabledAutoProgressVideos), { A: true, "A:p3": null, X: true });
    assert.deepEqual(structuredClone(api.state.longVideoEpisodeModes), { B: false, X: true });
    assert.deepEqual(structuredClone(api.state.longVideoEpisodeVideoOffsets), { B: 0, X: 150 });
    api.key = "A:p3";
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), true);
    assert.equal(api.getLongVideoVideoOffsetSeconds(), null);
    assert.equal(await api.updateLongVideoMap("longVideoEpisodeModes", () => null), false);
    assert.equal(api.state.longVideoEpisodeModes.A, undefined);
  });

  test(label + ": failed long-video writes leave memory, disk and detection caches intact", async () => {
    const { tab, store } = fixture(file);
    const a = tab("A");
    await a.setLongVideoVideoOffsetSeconds(123);
    await a.setLongVideoEpisodeModeDecision(true);
    a.state.longVideoDetectionCache = { active: true };
    a.state.longVideoDetectionKeyMemo = { fresh: true };
    const before = structuredClone(a.state);
    const persisted = new Map(store);
    a.writeJsonValueAsync = async () => { throw new Error("storage"); };
    for (const action of [
      () => a.setLongVideoVideoOffsetSeconds(456), () => a.clearLongVideoVideoOffset(),
      () => a.setLongVideoEpisodeModeDecision(false), () => a.clearLongVideoEpisodeModeDecision(),
      () => a.cacheAnimeMovieClassification(123, true),
    ]) {
      await assert.rejects(action, /storage/);
      assert.deepEqual(structuredClone(a.state), before);
      assert.deepEqual(store, persisted);
    }
  });

  test(label + ": corrupted JSON or wrong containers are never replaced with a new preference map or favorites list", async () => {
    const { tab, store, STORAGE } = fixture(file);
    const a = tab("A");
    for (const [key, action, wrongShape] of [
      [STORAGE.disabledAutoProgressVideos, () => a.setCurrentVideoAutoProgressDisabled(true), "[]"],
      [STORAGE.longVideoEpisodeModes, () => a.setLongVideoEpisodeModeDecision(true), "[]"],
      [STORAGE.longVideoEpisodeVideoOffsets, () => a.clearLongVideoVideoOffset(), "[]"],
      [STORAGE.animeMovieClassifications, () => a.cacheAnimeMovieClassification(1, true), "[]"],
      [STORAGE.danmakuFavorites, () => a.addDanmakuFavorite("新增"), "{}"],
    ]) {
      for (const raw of ["{", "", "null", "false", "1", '"string"', wrongShape]) {
        store.set(key, raw);
        await assert.rejects(action, /格式异常/);
        assert.equal(store.get(key), raw);
      }
    }
  });

  test(label + ": initial reads keep the requested JSON container shape", () => {
    const { tab, store, STORAGE } = fixture(file);
    const fallback = {};
    for (const raw of ["[]", "42", '"token"', "true", "{"]) {
      store.set(STORAGE.bindings, raw);
      assert.equal(tab("A").readJsonValue(STORAGE.bindings, fallback), fallback);
    }
    store.set(STORAGE.bindings, '{"BV":42}');
    assert.equal(tab("A").readJsonValue(STORAGE.bindings, fallback).BV, 42);
  });

  test(label + ": simultaneous pauses survive reloading both videos and resuming just one", async () => {
    const db = fixture(file, [], { legacy: true, A: true });
    const a = db.tab("A:p2"), b = db.tab("B");
    await Promise.all([a.setCurrentVideoAutoProgressDisabled(true), b.setCurrentVideoAutoProgressDisabled(true)]);
    assert.equal(db.tab("A:p2").isCurrentVideoAutoProgressDisabled(), true);
    assert.equal(db.tab("B").isCurrentVideoAutoProgressDisabled(), true);
    assert.deepEqual(db.paused(), { legacy: true, A: true, "A:p2": true, B: true });
    await a.setCurrentVideoAutoProgressDisabled(false);
    assert.deepEqual(db.paused(), { legacy: true, B: true });
  });

  test(label + ": a delayed pause affects only the captured video and a failed write cannot change local state", async () => {
    const db = fixture(file);
    const a = db.tab("A");
    let renders = 0;
    a.render = () => { renders++; };
    const pending = a.setCurrentVideoAutoProgressDisabled(true);
    a.key = "B";
    await pending;
    assert.deepEqual(db.paused(), { A: true });
    assert.equal(renders, 0);
    a.writeJsonValueAsync = async () => { throw new Error("storage"); };
    await assert.rejects(a.setCurrentVideoAutoProgressDisabled(true), /storage/);
    assert.equal(a.isCurrentVideoAutoProgressDisabled(), false);
  });

  test(label + ": two favorite additions survive, obsolete deletions never resurrect data", async () => {
    const db = fixture(file);
    const a = db.tab("A"), b = db.tab("B");
    await Promise.all([a.addDanmakuFavorite("第一条"), b.addDanmakuFavorite("第二条")]);
    assert.deepEqual(db.favorites().map(x => x.text), ["第二条", "第一条"]);
    const [second, first] = db.favorites();
    assert.notEqual(first.id, second.id);
    await a.deleteDanmakuFavorite(first.id);
    await b.addCurrentDanmakuInputToFavorites();
    assert.deepEqual(db.favorites().map(x => x.text), ["当前输入", "第二条"]);
    await b.deleteDanmakuFavorite(first.id);
    await a.deleteDanmakuFavorite(second.id);
    assert.deepEqual(db.favorites().map(x => x.text), ["当前输入"]);
  });

  test(label + ": favorites retain literal player action prefixes without replacing a different comment", async () => {
    const original = { id: "old", text: "这个视频", title: "原视频", url: "https://example.org", createdAt: 123 };
    const db = fixture(file, [original]);
    const a = db.tab("A");
    for (const value of ["收藏 这个视频", "★ 这个视频", "+1 这个视频"]) {
      a.findVisibleElement = () => ({ value });
      await a.addCurrentDanmakuInputToFavorites();
    }
    const list = db.favorites();
    assert.deepEqual(list.map(item => item.text), ["+1 这个视频", "★ 这个视频", "收藏 这个视频", "这个视频"]);
    assert.deepEqual(list.at(-1), original);
    const b = db.tab("B");
    assert.deepEqual(Array.from(b.normalizeDanmakuFavorites(list), item => item.text), list.map(item => item.text));
  });

  test(label + ": legacy favorites retain their IDs across delayed locked reads and another tab's writes", async () => {
    const db = fixture(file, ["收藏 旧格式", { text: "老对象" }]);
    const a = db.tab("A"), b = db.tab("B");
    const [oldString, oldObject] = a.normalizeDanmakuFavorites(db.favorites());
    a.Date.now = () => 1712345679999;
    await a.deleteDanmakuFavorite(oldString.id);
    assert.deepEqual(db.favorites().map(item => item.text), ["老对象"]);
    await b.addDanmakuFavorite("新收藏");
    await a.deleteDanmakuFavorite(oldObject.id);
    assert.deepEqual(db.favorites().map(item => item.text), ["新收藏"]);
    await b.addDanmakuFavorite("旧格式");
    await a.deleteDanmakuFavorite(oldString.id);
    assert.deepEqual(db.favorites().map(item => item.text), ["旧格式", "新收藏"]);
  });

  test(label + ": deduplication and 300-entry limit use the current list", async () => {
    const db = fixture(file, Array.from({ length: 300 }, (_, i) => ({ text: "entry" + i, id: String(i) })));
    const a = db.tab("A"), b = db.tab("B");
    await a.addDanmakuFavorite(" 新增  一 ");
    await b.addDanmakuFavorite("新增 二");
    await a.addDanmakuFavorite("新增 一");
    const items = db.favorites();
    assert.equal(items.length, 300);
    assert.deepEqual(items.slice(0, 2).map(x => x.text), ["新增 一", "新增 二"]);
    assert.equal(items.at(-1).text, "entry297");
    assert.equal(new Set(items.map(x => x.text)).size, 300);
  });

  test(label + ": failed fresh reads cannot turn into replacement writes", async () => {
    const db = fixture(file, [{ id: "old", text: "原内容" }], { A: true });
    const b = db.tab("B");
    b.GM_getValue = b.GM_getValueFresh = () => { throw new Error("read error"); };
    await assert.rejects(b.setCurrentVideoAutoProgressDisabled(true), /read error/);
    await assert.rejects(b.addDanmakuFavorite("新增"), /read error/);
    assert.deepEqual(db.paused(), { A: true });
    assert.deepEqual(db.favorites(), [{ id: "old", text: "原内容" }]);
  });

  test(label + ": storage failure reaches the action handler without optimistic success", async () => {
    const db = fixture(file, [{ id: "old", text: "原内容" }]);
    const a = db.tab("A");
    a.writeJsonValueAsync = async () => { throw new Error("storage"); };
    for (const action of ["danmaku-favorite", "danmaku-add-current", "danmaku-delete-favorite"]) {
      await a.runDanmakuEnhancementAction({ preventDefault: noop, stopPropagation: noop },
        { dataset: { action, favoriteId: "old" } });
    }
    assert.deepEqual(a.toasts, ["storage", "storage", "storage"]);
    assert.equal(a.state.danmakuFavorites[0].text, "原内容");
  });
}
