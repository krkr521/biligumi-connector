"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, extractConstants, extractObjectConstant, runInSandbox } = require("./_source");

const noop = () => {};
const functions = (source, names) => names.map(name =>
  extractFunction(source, name, { async: source.includes("  async function " + name + "(") })).join("\n");

function settingsFixture(source, store = new Map()) {
  const STORAGE = extractObjectConstant(source, "STORAGE");
  if (!store.has(STORAGE.apiRelayAutoFallback)) store.set(STORAGE.apiRelayAutoFallback, "1");
  if (!store.has(STORAGE.token)) store.set(STORAGE.token, "A".repeat(40));
  const relayEnabled = store.get(STORAGE.apiRelayAutoFallback) === "1";
  const inputs = {
    token: { value: "" }, whitelist: { value: "" }, "character-strip": { checked: true },
    "api-relay-auto-fallback": { checked: relayEnabled }, discard: {},
    "subject-info-panel": { checked: false }, "long-video-episode-guess": { checked: false },
    "oped-skip-enabled": { checked: true }, "oped-skip-seconds": { value: "85" },
    "oped-skip-hotkey": { value: "", dataset: { hotkey: "" } },
    "auto-watch-threshold": { value: "80" }, "save-error": { hidden: true }, "save-message": {},
  };
  for (const input of Object.values(inputs)) {
    input.addEventListener = (type, listener) => { input[type] = listener; };
  }
  let root = {
    contains: () => true,
    querySelector: selector => selector === ".biligumi-settings-dialog" ? {} : inputs[/settings-([\w-]+)/.exec(selector)?.[1]] || null,
  };
  const errors = [], reads = [], writes = [];
  function write(key, value) {
    store.set(key, value);
    writes.push(key);
  }
  const api = runInSandbox(functions(source, [
    "closeSettings", "isSettingsDialogOpen", "queueApplySettingsFromDialog", "applySettingsFromDialog",
    "bindSettingsAutoSave", "getSettingsDialogSnapshot", "setAutoWatchThreshold", "setOpedSkipEnabled",
    "persistDialogSettings", "writeSettingsValues", "writeValue", "readValue", "hasAutomaticRelayConsent",
    ...(source.includes("  function GM_setValuesAsync(") ? ["GM_setValuesAsync", "GM_setValueAsync"] : []),
    "isInitialRecord", "normalizeStoredMap", "initialNumber", "initialOpedSkip",
    "beginApiRelayRevocation", "syncApiRelayAutoFallbackFromStorage", "resetSettingsToDefaults",
    "showSettingsSaveError", "handlePanelClick", "getApiRelayAutoFallbackSetting", "getOpedSkipConfig",
    "normalizeAccessTokenInput", "isValidAccessToken", "getGlobalOpedSkipSeconds", "normalizeOpedSkipSeconds",
    "readSettingsHotkey", "getAutoWatchThreshold", "normalizeAutoWatchThreshold", "formatWhitelistForSettings",
    "parseWhitelistInput", "sanitizeWhitelistToken", "stripWhitelistComment", "getWhitelistComment",
    "prepareWhitelistUpdate", "parseList", "getWhitelistLabel", "deleteWhitelistSettingItem", "syncSettingsWhitelistInput",
    "refreshSavedWhitelist", "renderWhitelistSettingsList", "getBilibiliSpaceUrlForWhitelistItem", "escapeHtml",
    "persistSettingsReset", "stageDefaultSettingsHotkey", "applyOpedSkipDefaults", "finishSettingsReset",
    "storedWhitelistText", "readWhitelistForUpdate", "getPreferredWhitelistCandidate", "updateCurrentWhitelistLabel",
    "writeJsonValueAsync",
    "normalizeWhitelistToken", "isSuspiciousWhitelistToken", "cleanOwnerName", "isSuspiciousOwnerName",
    "pruneWhitelistLabels", "readJsonValueFresh", "tryParseJson", "parseStoredJsonForUpdate",
    "queueClearSavedAccessToken", "clearSavedAccessToken", "cancelDeleteLoginForTokenChange", "setAccessTokenState", "syncAccessTokenFromStorage",
    "queueApiRelayRevocation", "clearOpedSkipSecondsOverride", "writeValueAsync",
  ]), {
    document: { getElementById: id => id === "settings" ? root : null },
    SETTINGS_ID: "settings", PANEL_ID: "panel", API_RELAY_ID: "relay", STORAGE,
    state: { settingsOpen: true, token: store.get(STORAGE.token), tokenRevision: store.get(STORAGE.tokenRevision) || "", accountVersion: 1,
      collectionWriteScopes: new Map(), collectionWrites: new Map(), whitelist: [], whitelistLabels: {}, characterStripEnabled: true,
      apiRelayAutoFallbackEnabled: relayEnabled, apiRelayRevocationPending: false,
      subjectInfoPanelEnabled: false, longVideoEpisodeGuessEnabled: false, opedSkipHotkey: "", opedSkipSeconds: 85,
      autoWatchThresholds: { scope: 80 }, opedSkips: { default: { enabled: true } } },
    subjectBundleRequests: new Map(), pendingRequests: new Map(), shouldRenderFullPanel: () => false,
    BANGUMI_ACCESS_TOKEN_LENGTH: 40, getLongVideoSettingsContext: () => ({ ownerKey: "" }),
    parseTimecode: () => 0, normalizeLongVideoOffsetSeconds: () => 0, normalizeHotkey: String, formatHotkey: String,
    getAutoWatchScopeKey: () => "scope", settingsPersistQueue: Promise.resolve(), withBindingsLock: run => run(),
    settingsDialogSnapshots: new WeakMap(), requestInlineConfirm: async () => true,
    readValueFresh: async (key, fallback) => {
      reads.push(key);
      return store.get(key) ?? ([STORAGE.whitelist, STORAGE.whitelistLabels].includes(key) ? fallback : "{");
    },
    GM_getValue: (key, fallback) => store.get(key) ?? fallback,
    changeChromeStorage: ({ set }, done) => {
      for (const [key, value] of Object.entries(set)) write(key, value);
      done();
    },
    GM_setValueAsync: async (key, value) => write(key, value),
    GM_setValue: write, GM_setValuesAsync: async values => Object.entries(values).forEach(([key, value]) => write(key, value)),
    DEFAULT_AUTO_WATCH_THRESHOLD: 80, DEFAULT_OPED_SKIP_HOTKEY: "",
    DEFAULT_CHARACTER_STRIP_ENABLED: true, DEFAULT_SUBJECT_INFO_PANEL_ENABLED: false, DEFAULT_OPED_SKIP_SECONDS: 85,
    refreshSettingsTokenHelp: noop, updateAutoWatchThresholdPreview: noop, refreshOpedSkipButton: noop,
    syncSubjectInfoPanel: noop, syncCharacterStrip: noop, layoutPanelWithoutOwningBiliDom: noop,
    resetAutoWatchObservationState: noop, clearLongVideoBindingPrompt: noop, maybeOfferLongVideoAutoIdentify: noop,
    removeModal: () => { root = null; }, settleInlineConfirm: noop, handlePlatformAction: noop, render: noop,
    showError: error => errors.push(error.message), shouldHandleModalAction: () => true, blockPanelEvent: noop,
  });
  api.bindSettingsAutoSave(root);
  const toggleRelay = checked => {
    const input = inputs["api-relay-auto-fallback"];
    input.checked = checked;
    return input.change();
  };
  const dialog = root;
  const reopen = () => {
    root = { ...dialog };
    api.state.settingsOpen = true;
    api.bindSettingsAutoSave(root);
  };
  return { api, inputs, errors, store, toggleRelay, reads: () => reads.length, writes, reopen };
}

function settingsSliderFixture(source) {
  const fixture = settingsFixture(source);
  const { api, inputs, store } = fixture;
  const root = api.document.getElementById("settings");
  root.addEventListener = noop;
  Object.assign(api, { bindPlatformHotkeyInput: noop, handleModalPointerDown: noop, handleModalPointerUp: noop });
  runInSandbox(functions(source, ["bindModalEvents", "updateAutoWatchThresholdPreview",
    "syncAutoWatchThresholdsFromStorage", "applyStoredAutoWatchThresholds"]), api);
  inputs["auto-watch-threshold-value"] = {};
  api.bindModalEvents(root);
  const slider = inputs["auto-watch-threshold"];
  const key = api.STORAGE.autoWatchThresholds;
  const move = value => {
    slider.value = String(value);
    slider.input();
    return api.settingsPersistQueue;
  };
  const peer = value => {
    store.set(key, JSON.stringify({ scope: value, other: 60 }));
    api.syncAutoWatchThresholdsFromStorage(store.get(key));
  };
  peer(50);
  return { ...fixture, slider, key, move, peer };
}

function holdSettingsLock(api) {
  const gate = Promise.withResolvers();
  const waiting = Promise.withResolvers();
  api.withBindingsLock = run => {
    waiting.resolve();
    return gate.promise.then(run);
  };
  return { waiting: waiting.promise, release: gate.resolve };
}

function waitingOwnerFixture(source) {
  const fixture = settingsFixture(source);
  const { api, inputs, store } = fixture;
  const settings = api.document.getElementById("settings");
  const threshold = inputs["auto-watch-threshold"];
  const offset = inputs["long-video-offset"] = { value: "00:00:00", disabled: true, setCustomValidity: noop };
  threshold.disabled = true;
  inputs["threshold-owner"] = {};
  inputs["offset-owner"] = {};
  runInSandbox(functions(source, ["syncPendingOwnerSettings", "formatLongVideoOwnerHelp", "formatTimecode",
    "parseTimecode", "normalizeLongVideoOffsetSeconds", "pad2"]), api);
  let owner = "";
  Object.assign(api, {
    getCurrentRouteSelectionKey: () => api.state.routeSelectionKey,
    getPageOwnerInfo: () => ({ mid: owner }), getAutoWatchScopeKey: () => owner || "scope",
    getAutoWatchScopeLabel: () => owner, refreshLongVideoSettingsHelp: noop,
    getLongVideoSettingsContext: () => ({ ownerKey: owner ? "mid:" + owner : "", ownerLabel: owner, offsetSeconds: owner ? 120 : 0 }),
  });
  Object.assign(api.state, { waitingForOwnerCard: {}, autoWatchThresholds: { scope: 80, 42: 100, 99: 70 } });
  store.set(api.STORAGE.autoWatchThresholds, JSON.stringify(api.state.autoWatchThresholds));
  store.set(api.STORAGE.longVideoEpisodeOffsets, '{"mid:42":120,"mid:99":300}');
  store.set(api.STORAGE.opedSkips, "{}");
  api.settingsDialogSnapshots.delete(settings);
  const snapshot = api.getSettingsDialogSnapshot(settings);
  const arrive = mid => {
    api.state.waitingForOwnerCard = null;
    owner = mid;
    api.syncPendingOwnerSettings(settings);
  };
  return { ...fixture, threshold, offset, snapshot, arrive };
}

function loginFixture(source, status = "awaiting-login") {
  const fixture = settingsFixture(source);
  const { api, store } = fixture;
  const key = api.STORAGE.deleteBridge;
  const task = { version: 1, nonce: "a".repeat(32), subjectId: 101,
    expectedUsername: "account", createdAt: Date.now(), status };
  store.set(key, JSON.stringify(task));
  let locked = false;
  const removals = [];
  Object.assign(api, {
    ...extractConstants(source, ["DELETE_BRIDGE_TTL_MS", "DELETE_BRIDGE_GRACE_MS", "DELETE_BRIDGE_PARAM"]),
    withBindingsLock: async run => {
      assert.equal(locked, false, "the token writer already holds the lock");
      locked = true;
      try { return await run(); } finally { locked = false; }
    },
    readValueFresh: async (key, fallback) => store.get(key) ?? fallback,
    deleteValueAsync: async key => store.delete(key),
    // Simulate a login page that cached the task before the account changed.
    readJsonValue: () => task, URLSearchParams,
    location: { pathname: "/subject/101", search: "?biligumi_delete_bridge=" + task.nonce },
    parseBangumiWebUsername: () => "account", parseSubjectRemoveHash: html => html === "done" ? "" : "hash",
    fetch: async path => { removals.push(path); return { ok: true, text: async () => "done" }; },
    window: { setTimeout() {} }, closeBangumiDeleteBridgeTab: noop,
  });
  api.document.documentElement = { outerHTML: "logged in" };
  runInSandbox(functions(source, ["runBangumiDeleteBridgePage", "isValidDeleteBridgeTask",
    "updateDeleteBridgeTask", "isActiveDeleteBridgeTask", "withDeleteBridgeIntent"]), api);
  return { ...fixture, task, key, removals };
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(file);
  test(label + ": clearing or replacing the token revokes an outstanding delete login even after the opener reloads", async () => {
    for (const status of ["pending", "awaiting-login", "processing", "success", "error"]) {
      for (const clear of [false, true]) {
        const { api, store, inputs, key, task, removals } = loginFixture(source, status);
        const next = clear ? "" : "B".repeat(40);
        if (clear) await api.queueClearSavedAccessToken();
        else {
          inputs.token.value = next;
          inputs.token.input();
          await api.settingsPersistQueue;
        }
        assert.equal(store.get(api.STORAGE.token), next);
        await api.runBangumiDeleteBridgePage();
        assert.deepEqual(removals, [], status);
        const result = JSON.parse(store.get(key));
        if (["pending", "awaiting-login"].includes(status)) {
          assert.equal(result.errorCode, "account-change");
          assert.equal(result.status, "error");
        } else assert.deepEqual(result, task);
      }
    }
  });

  test(label + ": token writes replace a non-secret login revision and failed writes retain the prior session", async () => {
    for (const fail of ["", "tokenRevision", "token"]) {
      const { api, store } = settingsFixture(source);
      const { token, tokenRevision } = api.STORAGE;
      const original = store.get(token);
      assert.equal(store.has(tokenRevision), false);
      await api.persistDialogSettings({ token: "B".repeat(40) });
      const saved = store.get(tokenRevision);
      assert.ok(saved && !saved.includes(original) && !saved.includes(store.get(token)));
      assert.equal(api.state.tokenRevision, saved);
      assert.equal(api.state.accountVersion, 2);
      await api.persistDialogSettings({ characterStripEnabled: false });
      assert.equal(store.get(tokenRevision), saved);
      if (fail) {
        const write = api.GM_setValue;
        api.GM_setValue = (key, value) => {
          if (key === api.STORAGE[fail]) throw new Error("storage failed");
          write(key, value);
        };
        api.changeChromeStorage = ({ set }, done) => {
          assert.ok(Object.hasOwn(set, tokenRevision) && Object.hasOwn(set, token));
          done(new Error("storage failed"));
        };
        await assert.rejects(api.persistDialogSettings({ token: original }), /storage failed|存储不可用/);
        assert.equal(store.get(tokenRevision), saved);
        assert.equal(store.get(token), "B".repeat(40));
        assert.equal(api.state.tokenRevision, saved);
        assert.equal(api.state.accountVersion, 2);
        continue;
      }
      await api.queueClearSavedAccessToken();
      const cleared = store.get(tokenRevision);
      assert.notEqual(cleared, saved);
      assert.equal(store.get(token), "");
      await api.persistDialogSettings({ token: original });
      assert.notEqual(store.get(tokenRevision), cleared);
      assert.equal(api.state.tokenRevision, store.get(tokenRevision));
      assert.equal(api.state.token, original);
      assert.equal(api.state.accountVersion, 4);
    }
  });

  test(label + ": a failed token replacement cannot revive a login or cancel another account's newer task on retry", async () => {
    const { api, store, inputs, key, task, removals } = loginFixture(source);
    const save = api.writeSettingsValues;
    api.writeSettingsValues = async () => { throw new Error("quota"); };
    inputs.token.value = "B".repeat(40);
    assert.equal(await api.queueApplySettingsFromDialog(), false);
    assert.equal(store.get(api.STORAGE.token), "A".repeat(40));
    await api.runBangumiDeleteBridgePage();
    assert.deepEqual(removals, []);
    api.writeSettingsValues = save;
    const replacement = { ...task, nonce: "c".repeat(32), expectedUsername: "another" };
    // The other tab has committed both writes before its notification arrives.
    store.set(api.STORAGE.token, "C".repeat(40));
    store.set(key, JSON.stringify(replacement));
    await api.queueApplySettingsFromDialog();
    assert.equal(store.get(api.STORAGE.token), "C".repeat(40));
    assert.deepEqual(JSON.parse(store.get(key)), replacement);
  });

  test(label + ": an overlapping first-party claim cannot race a token clear", async () => {
    const { api, store, inputs, key, task } = loginFixture(source);
    store.set(key + ".claim", JSON.stringify({ nonce: task.nonce, intent: "claim", createdAt: Date.now() }));
    await api.queueClearSavedAccessToken();
    assert.equal(inputs["save-error"].hidden, false);
    assert.equal(store.get(api.STORAGE.token), "A".repeat(40));
    assert.deepEqual(JSON.parse(store.get(key)), task);
    assert.equal(store.has(key + ".cancel"), false);
    const claimed = { ...task, status: "processing", processingAt: Date.now() };
    store.set(key, JSON.stringify(claimed));
    store.delete(key + ".claim");
    await api.queueApplySettingsFromDialog({ closing: true });
    assert.equal(store.get(api.STORAGE.token), "");
    assert.deepEqual(JSON.parse(store.get(key)), claimed);
  });

  test(label + ": unchanged settings close without touching corrupt storage", async () => {
    const { api, reads, errors } = settingsFixture(source);
    await api.closeSettings();
    assert.deepEqual(errors, []);
    assert.equal(reads(), 0);
    assert.equal(api.state.settingsOpen, false);
  });

  test(label + ": finishing a video offset change preserves the open settings draft and its queued save", async () => {
    const { api, inputs, store, reopen } = settingsFixture(source);
    runInSandbox(functions(source, [
      "remountSettingsDialog", "refreshLongVideoSettingsHelp", "formatVideoOffsetHelp", "formatTimecode",
      "normalizeLongVideoOffsetSeconds", "pad2",
    ]), api);
    const lock = Promise.withResolvers();
    const video = { videoOffsetSeconds: 150, statusText: "当前检测：已设置" };
    const dialog = api.document.getElementById("settings");
    Object.assign(api, {
      withBindingsLock: task => lock.promise.then(task), getLongVideoSettingsContext: () => video,
      mountModal: reopen, renderSettingsDialog: noop, syncSettingsUpdateUi: noop, syncSettingsExtensionUpdateUi: noop,
    });
    const offset = inputs["video-offset-help"] = {};
    const status = inputs["long-video-status"] = {};
    inputs.token.value = "abc";
    inputs["oped-skip-seconds"].value = "72";
    const save = api.queueApplySettingsFromDialog();
    await new Promise(setImmediate);
    api.remountSettingsDialog();
    lock.resolve();
    assert.equal(await save, true);
    assert.equal(store.get(api.STORAGE.opedSkipSeconds), "72");
    assert.equal(api.document.getElementById("settings"), dialog);
    assert.equal(inputs.token.value, "abc");
    assert.match(offset.textContent, /00:02:30/);
    assert.equal(status.textContent, video.statusText);
    video.videoOffsetSeconds = null;
    video.statusText = "当前检测：已清除";
    api.remountSettingsDialog();
    assert.match(offset.textContent, /未设置/);
    assert.equal(status.textContent, video.statusText);
    assert.equal(api.document.getElementById("settings"), dialog);
  });

  test(label + ": clearing skip seconds preserves the draft on focus and restores the shown value on blur", async () => {
    const { api, inputs, writes, store } = settingsFixture(source);
    const seconds = inputs["oped-skip-seconds"];
    const key = api.STORAGE.opedSkipSeconds;
    store.set(key, "50"); // edited in another tab after the dialog opened
    seconds.value = "";
    api.document.activeElement = seconds;
    inputs["character-strip"].checked = false;
    assert.equal(await api.queueApplySettingsFromDialog(), true);
    assert.equal(api.state.characterStripEnabled, false);
    assert.equal(seconds.value, "");
    api.document.activeElement = null;
    seconds.blur();
    await api.settingsPersistQueue;
    assert.equal(seconds.value, "85");
    assert.equal(store.get(key), "50");
    assert.equal(writes.includes(key), false);
    seconds.value = "0";
    seconds.blur();
    await api.settingsPersistQueue;
    assert.equal(store.get(key), "1");
  });

  test(label + ": a failed score display change stays retryable on the same button", async () => {
    const { api, store } = settingsFixture(source);
    runInSandbox(functions(source, [
      "setScoreDetailMode", "normalizeScoreDetailMode", "renderScoreModeToggle", "readValue", "withBindingsLock",
    ]), api);
    const key = api.STORAGE.scoreDetailMode;
    store.set(key, "simple");
    api.state.scoreDetailMode = "simple";
    api.state.settingsOpen = false;
    api.navigator = {};
    api.bindingsUpdateQueue = Promise.resolve();
    api.document.getElementById = id => id === api.PANEL_ID ? { contains: () => true } : null;
    let failing = true;
    if (label === "userscript") {
      const write = api.GM_setValue;
      api.GM_setValue = (...args) => {
        if (failing) throw new Error("quota");
        write(...args);
      };
    } else {
      const runtime = { id: "test" };
      const local = { set(values, done) {
        queueMicrotask(() => {
          if (failing) runtime.lastError = { message: "quota" };
          else store.set(key, values[key]);
          done();
          delete runtime.lastError;
        });
      } };
      Object.assign(api, {
        chrome: { runtime, storage: { local } }, STORAGE_PREFIX: "", storageCache: { [key]: "simple" },
        storageCacheRevisions: new Map(), showExtensionReloadRequired: noop, console: { warn: noop },
      });
      runInSandbox(functions(source, [
        "GM_setValue", "GM_setValueAsync", "GM_setValuesAsync", "changeChromeStorage", "beginStorageCacheUpdate",
        "normalizeStorageKey", "isExtensionRuntimeAvailable", "isChromeStorageAvailable",
      ]), api);
    }
    const click = mode => {
      const target = { dataset: { action: "set-score-mode", mode }, closest() { return this; } };
      api.handlePanelClick({ isTrusted: true, target });
      return new Promise(setImmediate);
    };
    const reload = () => api.normalizeScoreDetailMode(api.readValue(key, "simple"));
    await click("complex");
    assert.equal(api.state.scoreDetailMode, "simple");
    assert.equal(reload(), "simple");
    assert.match(api.state.error, /评分.*失败/);
    failing = false;
    await click("complex");
    assert.equal(api.state.error, "");
    assert.equal(api.state.scoreDetailMode, "complex");
    assert.equal(reload(), "complex");
    assert.match(api.renderScoreModeToggle(reload()), /active" data-action="set-score-mode" data-mode="complex"/);
    // The other tab saved a different mode after this panel was rendered.
    store.set(key, "simple");
    await click("complex");
    assert.equal(reload(), "complex");
    await Promise.all([click("simple"), click("complex")]);
    assert.equal(api.state.scoreDetailMode, "complex");
    assert.equal(reload(), "complex");
  });

  test(label + ": revoking automatic relay persists independently of a damaged, dirty settings map", async () => {
    const { api, inputs, store, toggleRelay, writes, reads } = settingsFixture(source);
    const keys = api.STORAGE;
    store.set(keys.autoWatchThresholds, "{");
    store.set(keys.opedSkips, "[]");
    inputs["auto-watch-threshold"].value = "90";
    const revoke = toggleRelay(false);
    assert.equal(api.state.apiRelayAutoFallbackEnabled, false, "pause synchronously");
    await revoke;
    assert.equal(reads(), 0);
    assert.deepEqual(writes, [keys.apiRelayAutoFallback]);
    assert.equal(store.get(keys.apiRelayAutoFallback), "0");
    assert.equal(api.state.apiRelayRevocationPending, false);
    assert.equal(inputs["api-relay-auto-fallback"].checked, false);
    await api.closeSettings();
    assert.equal(api.state.settingsOpen, true, "the separate threshold draft still needs repair");
    assert.equal(store.get(keys.autoWatchThresholds), "{");
    assert.equal(store.get(keys.opedSkips), "[]");
    inputs["auto-watch-threshold"].value = "80";
    await api.closeSettings();
    assert.equal(api.state.settingsOpen, false);
  });

  test(label + ": a failed relay revocation remains paused through unrelated saves and retries on close", async () => {
    const { api, store, inputs, toggleRelay } = settingsFixture(source);
    const key = api.STORAGE.apiRelayAutoFallback;
    let attempts = 0;
    const write = api.writeSettingsValues;
    api.writeSettingsValues = async (values, committed) => {
      if (key in values && ++attempts <= 2) throw new Error("quota exhausted");
      return write(values, committed);
    };
    await toggleRelay(false);
    assert.equal(store.get(key), "1");
    api.syncApiRelayAutoFallbackFromStorage("1");
    assert.equal(api.state.apiRelayAutoFallbackEnabled, false);
    assert.equal(await api.hasAutomaticRelayConsent(), false);
    assert.equal(inputs["api-relay-auto-fallback"].checked, false);
    assert.equal(inputs.discard.disabled, true);
    assert.match(inputs["save-message"].textContent, /quota exhausted.*暂停自动回退/);
    inputs["character-strip"].checked = false;
    assert.equal(await api.queueApplySettingsFromDialog(), true);
    assert.equal(store.get(api.STORAGE.characterStrip), "0");
    assert.equal(inputs["save-error"].hidden, false);
    await api.closeSettings({ discard: true });
    assert.equal(api.state.settingsOpen, true);
    const target = { dataset: { action: "settings-cancel" }, closest() { return this; } };
    for (const expected of [2, 3]) {
      api.handlePanelClick({ isTrusted: true, target });
      await api.settingsPersistQueue;
      await new Promise(setImmediate);
      assert.equal(attempts, expected);
      assert.equal(api.state.settingsOpen, expected === 2);
      assert.equal(api.state.apiRelayRevocationPending, expected === 2);
      assert.equal(store.get(key), expected === 2 ? "1" : "0");
      assert.equal(await api.hasAutomaticRelayConsent(), false);
    }
  });

  test(label + ": cancelling an enable restores the current consent even if another tab changed it", async () => {
    for (const [remoteEnable, failure] of [[false, false], [false, true], [true, false], [true, true]]) {
      const { api, store, inputs, toggleRelay, writes, errors } = settingsFixture(source);
      const key = api.STORAGE.apiRelayAutoFallback;
      store.set(key, "0");
      api.syncApiRelayAutoFallbackFromStorage("0");
      const gate = Promise.withResolvers();
      api.requestInlineConfirm = () => gate.promise;
      const pending = toggleRelay(true);
      if (remoteEnable) {
        store.set(key, "1");
        api.syncApiRelayAutoFallbackFromStorage("1");
      }
      if (failure) gate.reject(new Error("dialog closed"));
      else gate.resolve(false);
      await pending;
      assert.equal(inputs["api-relay-auto-fallback"].checked, remoteEnable);
      assert.equal(await api.hasAutomaticRelayConsent(), remoteEnable);
      assert.deepEqual(writes, []);
      assert.deepEqual(errors, failure ? ["dialog closed"] : []);
    }
  });

  test(label + ": an in-flight enable cannot resume relay after a later revoke", async () => {
    const { api, store, inputs, toggleRelay } = settingsFixture(source);
    const key = api.STORAGE.apiRelayAutoFallback;
    store.set(key, "0");
    api.syncApiRelayAutoFallbackFromStorage("0");
    api.requestInlineConfirm = async () => false;
    await toggleRelay(true);
    assert.equal(inputs["api-relay-auto-fallback"].checked, false);
    assert.equal(store.get(key), "0");
    let enable;
    api.requestInlineConfirm = async () => true;
    const write = api.writeSettingsValues;
    api.writeSettingsValues = async (values, committed) => {
      if (values[key] === "0") throw new Error("storage unavailable");
      await new Promise(resolve => { enable = resolve; });
      return write(values, committed);
    };
    const enabling = toggleRelay(true);
    await new Promise(setImmediate);
    const revoking = toggleRelay(false);
    enable();
    await Promise.all([enabling, revoking]);
    assert.equal(store.get(key), "1");
    assert.equal(api.state.apiRelayRevocationPending, true);
    assert.equal(await api.hasAutomaticRelayConsent(), false);
    assert.equal(inputs["api-relay-auto-fallback"].checked, false);
    api.writeSettingsValues = write;
    await api.closeSettings();
    assert.equal(store.get(key), "0");
  });

  test(label + ": resetting defaults revokes relay even if a preference map cannot be read", async () => {
    const { api, store, writes } = settingsFixture(source);
    await assert.rejects(api.resetSettingsToDefaults(), /格式异常/);
    assert.deepEqual(writes, [api.STORAGE.apiRelayAutoFallback]);
    assert.equal(store.get(api.STORAGE.apiRelayAutoFallback), "0");
    assert.equal(api.state.apiRelayAutoFallbackEnabled, false);
  });

  test(label + ": a queued relay revocation survives BV navigation and a fresh tab reads it as off", async () => {
    const { api, inputs, toggleRelay, store, writes } = settingsFixture(source);
    const gate = Promise.withResolvers();
    api.withBindingsLock = callback => gate.promise.then(callback);
    inputs["character-strip"].checked = false;
    inputs["character-strip"].change();
    await new Promise(setImmediate);
    const revoked = toggleRelay(false);
    assert.equal(api.state.apiRelayAutoFallbackEnabled, false);
    api.removeModal();
    gate.resolve();
    await revoked;
    assert.deepEqual(writes, [api.STORAGE.apiRelayAutoFallback], "only the revocation outlives the dialog");
    assert.equal(api.state.apiRelayRevocationPending, false);
    assert.equal(settingsFixture(source, store).api.state.apiRelayAutoFallbackEnabled, false);
  });

  test(label + ": failed detached revocation pauses fallback through remote updates until retry", async () => {
    const { api, toggleRelay, store, reopen } = settingsFixture(source);
    const write = api.writeSettingsValues;
    api.writeSettingsValues = async () => { throw new Error("storage offline"); };
    const revoke = toggleRelay(false);
    api.removeModal();
    await revoke;
    assert.equal(api.state.apiRelayRevocationPending, true);
    assert.match(api.state.error, /本页已暂停自动回退/);
    api.syncApiRelayAutoFallbackFromStorage("1");
    assert.equal(await api.hasAutomaticRelayConsent(), false);
    reopen();
    await api.closeSettings({ discard: true });
    assert.equal(api.state.settingsOpen, true);
    api.writeSettingsValues = write;
    await api.closeSettings();
    assert.equal(store.get(api.STORAGE.apiRelayAutoFallback), "0");
    assert.equal(api.state.settingsOpen, false);
  });

  test(label + ": failed reset while relay is already off leaves discard available", async () => {
    const { api, store, inputs } = settingsFixture(source);
    const key = api.STORAGE.apiRelayAutoFallback;
    store.set(key, "0");
    api.syncApiRelayAutoFallbackFromStorage("0");
    store.set(api.STORAGE.autoWatchThresholds, "{}");
    store.set(api.STORAGE.opedSkips, "{}");
    const writes = [];
    api.writeSettingsValues = async values => { writes.push(values); throw new Error("quota"); };
    await assert.rejects(api.resetSettingsToDefaults(), /quota/);
    assert.equal(writes.length, 1);
    assert.ok(!(key in writes[0]));
    assert.equal(api.state.apiRelayRevocationPending, false);
    assert.equal(inputs.discard.disabled, false);
    await api.closeSettings({ discard: true });
    assert.equal(api.state.settingsOpen, false);
  });

  test(label + ": saving one preference does not activate malformed values from another UP or subject", async () => {
    const { api, inputs, store } = settingsFixture(source);
    const keys = api.STORAGE;
    const badSkip = { enabled: "false", seconds: null };
    store.set(keys.autoWatchThresholds, JSON.stringify({ scope: 80, other: null }));
    store.set(keys.opedSkips, JSON.stringify({ default: { enabled: false }, 101: { enabled: true }, 202: badSkip }));
    api.state.subjectId = 101;
    const settings = api.document.getElementById("settings");
    api.settingsDialogSnapshots.delete(settings);
    api.getSettingsDialogSnapshot(settings);
    inputs["auto-watch-threshold"].value = "90";
    inputs["oped-skip-enabled"].checked = false;
    assert.equal(await api.queueApplySettingsFromDialog(), true);
    assert.deepEqual(JSON.parse(store.get(keys.autoWatchThresholds)), { scope: 90, other: null });
    assert.deepEqual(JSON.parse(store.get(keys.opedSkips))[202], badSkip);
    api.getAutoWatchScopeKey = () => "other";
    api.state.subjectId = 202;
    assert.equal(api.getAutoWatchThreshold(), api.DEFAULT_AUTO_WATCH_THRESHOLD);
    assert.deepEqual(structuredClone(api.getOpedSkipConfig()), { enabled: false, seconds: 85 });
  });

  test(label + ": pending owner controls never save a fallback and become editable in the same dialog", async () => {
    const { api, store, threshold, offset, inputs, snapshot, arrive } = waitingOwnerFixture(source);
    threshold.value = "50";
    inputs["oped-skip-seconds"].value = "73";
    await api.queueApplySettingsFromDialog();
    assert.equal(store.get(api.STORAGE.opedSkipSeconds), "73");
    assert.deepEqual(JSON.parse(store.get(api.STORAGE.autoWatchThresholds)), { scope: 80, 42: 100, 99: 70 });
    inputs["oped-skip-seconds"].value = "57";
    arrive("42");
    assert.deepEqual([threshold.value, threshold.disabled, offset.value, offset.disabled], ["100", false, "00:02:00", false]);
    assert.equal(inputs["oped-skip-seconds"].value, "57");
    assert.equal(snapshot.scopeKey, "42");
    assert.match(inputs["threshold-owner"].textContent, /42/);
    assert.match(inputs["offset-owner"].textContent, /42/);
  });

  test(label + ": pending reset confirmation does not acquire an uploader that arrived meanwhile", async () => {
    const { api, store, threshold, arrive } = waitingOwnerFixture(source);
    const gate = Promise.withResolvers();
    api.requestInlineConfirm = () => gate.promise;
    const reset = api.resetSettingsToDefaults();
    arrive("42");
    gate.resolve(true);
    await reset;
    assert.equal(threshold.value, "100");
    assert.deepEqual(JSON.parse(store.get(api.STORAGE.autoWatchThresholds)), { scope: 80, 42: 100, 99: 70 });
  });

  test(label + ": a saved shorthand offset follows peers without replacing a live or incomplete draft", async () => {
    for (const value of ["12:00", "12", "12 分钟", "12.5", "0", "2", "00:12:00"]) {
      const { api, store, writes, offset, arrive } = waitingOwnerFixture(source);
      arrive("42");
      runInSandbox(functions(source, ["syncLongVideoSettingsDraft"]), api);
      const key = api.STORAGE.longVideoEpisodeOffsets;
      api.getLongVideoOffsetSeconds = owner => JSON.parse(store.get(key))[owner];
      offset.value = value;
      assert.equal(await api.queueApplySettingsFromDialog(), true);
      assert.equal(api.getLongVideoOffsetSeconds("mid:42"), api.parseTimecode(value));
      const count = writes.length;
      store.set(key, '{"mid:42":840,"mid:99":300}');
      api.syncLongVideoSettingsDraft();
      assert.equal(offset.value, "00:14:00", value);
      await api.closeSettings();
      assert.equal(writes.length, count, "closing cannot restore the old offset");
    }
    for (const [value, next] of [["2", "2"], ["2", "2:30"], ["2", "2:"], ["31", "2"], ["31:", "2"], ["12:"], ["47"]]) {
      const { api, offset, arrive } = waitingOwnerFixture(source);
      arrive("42");
      runInSandbox(functions(source, ["syncLongVideoSettingsDraft"]), api);
      let seconds = 840;
      api.getLongVideoOffsetSeconds = () => seconds;
      let blur;
      if (next) {
        api.document.activeElement = offset;
        offset.addEventListener = (name, listener, options) => {
          assert.equal(name, "blur");
          assert.equal(options.once, true);
          blur = listener;
        };
      }
      offset.value = value;
      api.syncLongVideoSettingsDraft();
      assert.equal(offset.value, value);
      if (!next) continue;
      offset.value = next;
      seconds = 900;
      api.document.activeElement = null;
      blur();
      assert.equal(offset.value, next === "2" ? "00:15:00" : next);
    }
  });

  test(label + ": an owner change during a queued edit cannot redirect its threshold or offset", async () => {
    const { api, store, threshold, offset, arrive } = waitingOwnerFixture(source);
    const gate = Promise.withResolvers();
    api.withBindingsLock = task => gate.promise.then(task);
    arrive("42");
    threshold.value = "90";
    offset.value = "00:07:00";
    const saving = api.queueApplySettingsFromDialog();
    await new Promise(setImmediate);
    arrive("99");
    gate.resolve();
    assert.equal(await saving, true);
    assert.deepEqual(JSON.parse(store.get(api.STORAGE.autoWatchThresholds)), { scope: 80, 42: 90, 99: 70 });
    assert.deepEqual(JSON.parse(store.get(api.STORAGE.longVideoEpisodeOffsets)), { "mid:42": 420, "mid:99": 300 });
  });

  test(label + ": reset uses the subject and UP displayed when the settings dialog opened", async () => {
    for (const original of [101, null]) {
      const { api, inputs, store } = settingsFixture(source);
      const keys = api.STORAGE;
      const skips = { 101: { enabled: false, seconds: 123 }, 202: { enabled: false, seconds: 234 } };
      api.state.subjectId = original;
      api.state.opedSkips = structuredClone(skips);
      api.state.autoWatchThresholds = { scope: 90, other: 70 };
      store.set(keys.autoWatchThresholds, JSON.stringify(api.state.autoWatchThresholds));
      store.set(keys.opedSkips, JSON.stringify(skips));
      const settings = api.document.getElementById("settings");
      if (original) inputs["oped-skip-mode"] = { textContent: "沿用已保存的专属时长 123 秒" };
      api.settingsDialogSnapshots.delete(settings);
      api.getSettingsDialogSnapshot(settings);
      // A P list or owner can arrive after the dialog was rendered.
      api.state.subjectId = 202;
      api.getAutoWatchScopeKey = () => "other";
      await api.resetSettingsToDefaults();
      assert.deepEqual(JSON.parse(store.get(keys.autoWatchThresholds)), { scope: 80, other: 70 });
      assert.deepEqual(JSON.parse(store.get(keys.opedSkips)), {
        default: { enabled: true }, 101: original ? { enabled: true } : skips[101], 202: skips[202],
      });
      if (original) assert.equal(inputs["oped-skip-mode"].textContent, "跟随全局默认时长");
    }
  });

  test(label + ": retry and close replays a failed reset, preserving later edits and unrelated scopes", async () => {
    const { api, inputs, store, writes } = settingsFixture(source);
    const keys = api.STORAGE;
    store.set(keys.apiRelayAutoFallback, "0");
    api.syncApiRelayAutoFallbackFromStorage("0");
    store.set(keys.autoWatchThresholds, "{}");
    store.set(keys.opedSkips, "{}");
    inputs["character-strip"].checked = false;
    assert.equal(await api.queueApplySettingsFromDialog(), true);
    const click = async action => {
      const target = { dataset: { action }, closest() { return this; } };
      api.handlePanelClick({ isTrusted: true, target });
      await new Promise(setImmediate);
      await api.settingsPersistQueue;
    };
    const write = api.writeSettingsValues;
    api.writeSettingsValues = async () => { throw new Error("quota"); };
    await click("settings-reset");
    assert.equal(inputs["save-error"].hidden, false);
    assert.equal(api.state.characterStripEnabled, false);
    assert.equal(store.get(keys.characterStrip), "0");
    assert.equal(inputs["character-strip"].checked, true, "show the pending reset");
    await click("settings-cancel");
    assert.equal(api.state.settingsOpen, true, "a failed retry must keep the dialog and intent");
    api.writeSettingsValues = write;
    inputs["oped-skip-seconds"].value = "73";
    assert.equal(await api.queueApplySettingsFromDialog(), true);
    assert.equal(inputs["save-error"].hidden, false, "an unrelated save does not cancel the reset");
    store.set(keys.autoWatchThresholds, '{"elsewhere":60}');
    store.set(keys.opedSkips, '{"456":{"enabled":false,"seconds":42}}');
    await click("settings-cancel");
    assert.equal(api.state.settingsOpen, false);
    assert.equal(store.get(keys.characterStrip), "1");
    assert.equal(api.state.characterStripEnabled, true);
    assert.equal(store.get(keys.opedSkipSeconds), "73");
    assert.deepEqual(JSON.parse(store.get(keys.autoWatchThresholds)), { elsewhere: 60, scope: 80 });
    assert.deepEqual(JSON.parse(store.get(keys.opedSkips)), { default: { enabled: true }, 456: { enabled: false, seconds: 42 } });
    for (const key of [keys.token, keys.whitelist, keys.whitelistLabels, keys.apiRelayAutoFallback]) {
      assert.ok(!writes.includes(key));
    }
  });

  test(label + ": editing a subject switch during reset recovery still resets its duration and global switch", async () => {
    const { api, inputs, store } = settingsFixture(source);
    const keys = api.STORAGE;
    api.state.subjectId = 101;
    api.state.opedSkips = { default: { enabled: false }, 101: { enabled: true, seconds: 125 }, 202: { enabled: false, seconds: 26 } };
    inputs["oped-skip-mode"] = { textContent: "沿用已保存的专属时长 125 秒" };
    const settings = api.document.getElementById("settings");
    api.settingsDialogSnapshots.delete(settings);
    api.getSettingsDialogSnapshot(settings);
    store.set(keys.apiRelayAutoFallback, "0");
    api.syncApiRelayAutoFallbackFromStorage("0");
    store.set(keys.autoWatchThresholds, "{}");
    store.set(keys.opedSkips, JSON.stringify(api.state.opedSkips));
    const write = api.writeSettingsValues;
    api.writeSettingsValues = async () => { throw new Error("quota"); };
    await assert.rejects(api.resetSettingsToDefaults(), /quota/);
    api.writeSettingsValues = write;
    inputs["oped-skip-enabled"].checked = false;
    inputs["oped-skip-enabled"].change();
    await api.closeSettings();
    assert.equal(api.state.settingsOpen, false);
    assert.equal(inputs["oped-skip-mode"].textContent, "跟随全局默认时长");
    assert.deepEqual(JSON.parse(store.get(keys.opedSkips)), {
      default: { enabled: true }, 101: { enabled: false }, 202: { enabled: false, seconds: 26 },
    });
  });

  test(label + ": resetting defaults keeps the token draft and edits made during the reset", async () => {
    const { api, inputs, store, writes } = settingsFixture(source);
    const keys = api.STORAGE;
    store.set(keys.autoWatchThresholds, "{}");
    store.set(keys.opedSkips, "{}");
    inputs["character-strip"].checked = false;
    inputs["oped-skip-seconds"].value = "45";
    inputs["oped-skip-hotkey"].dataset.hotkey = "K";
    inputs.token.value = "incomplete";
    inputs.token.input();
    assert.equal(await api.queueApplySettingsFromDialog(), true);
    const gate = Promise.withResolvers();
    api.withBindingsLock = callback => gate.promise.then(callback);
    const reset = api.resetSettingsToDefaults();
    await new Promise(setImmediate);
    inputs["oped-skip-seconds"].value = "76";
    inputs["oped-skip-seconds"].change();
    gate.resolve();
    await reset;
    await api.settingsPersistQueue;
    assert.equal(inputs.token.value, "incomplete");
    assert.equal(inputs["character-strip"].checked, true);
    assert.equal(inputs["oped-skip-hotkey"].dataset.hotkey, label === "userscript" ? "" : "K");
    assert.equal(store.get(keys.opedSkipSeconds), "76");
    const count = writes.length;
    await api.closeSettings();
    assert.equal(api.state.settingsOpen, false);
    assert.equal(store.get(keys.characterStrip), "1");
    assert.equal(writes.length, count, "no stale form value is replayed on close");
    assert.equal(store.get(keys.token), "A".repeat(40));
  });

  test(label + ": a queued reset cannot be undone on close by another tab's earlier notification", async () => {
    const { api, inputs, store } = settingsFixture(source);
    runInSandbox(functions(source, ["syncAutoWatchThresholdsFromStorage", "applyStoredAutoWatchThresholds",
      "syncOpedSkipFromStorage", "syncLongVideoSettingsDraft",
      ...(label === "userscript" ? ["syncOpedSkipHotkeyFromStorage"] : [])]), api);
    api.refreshLongVideoSettingsHelp = noop;
    const key = api.STORAGE.autoWatchThresholds;
    const { waiting, release } = holdSettingsLock(api);
    store.set(api.STORAGE.opedSkips, "{}");
    // An unrelated save holds up the reset.
    inputs["character-strip"].checked = false;
    const prior = api.queueApplySettingsFromDialog();
    await waiting;
    const reset = api.resetSettingsToDefaults();
    await new Promise(setImmediate);
    store.set(key, '{"scope":100,"other":60}');
    api.syncAutoWatchThresholdsFromStorage(store.get(key));
    api.state.longVideoEpisodeGuessEnabled = true;
    api.syncLongVideoSettingsDraft();
    api.syncOpedSkipFromStorage(api.STORAGE.opedSkipSeconds, "50");
    if (label === "userscript") {
      store.set(api.STORAGE.opedSkipHotkey, "Alt+K");
      api.syncOpedSkipHotkeyFromStorage();
    }
    assert.equal(inputs["oped-skip-seconds"].value, "85");
    assert.equal(inputs["long-video-episode-guess"].checked, false);
    inputs["oped-skip-seconds"].value = "67";
    inputs["oped-skip-seconds"].change();
    release();
    assert.equal(await prior, true);
    await reset;
    assert.deepEqual(JSON.parse(store.get(key)), { scope: 80, other: 60 });
    await api.closeSettings();
    assert.deepEqual(JSON.parse(store.get(key)), { scope: 80, other: 60 });
    assert.equal(inputs["auto-watch-threshold"].value, "80");
    assert.equal(store.get(api.STORAGE.longVideoEpisodeGuess), "0");
    assert.equal(store.get(api.STORAGE.opedSkipSeconds), "67", "a later manual edit wins");
    if (label === "userscript") assert.equal(store.get(api.STORAGE.opedSkipHotkey), "");
  });

  test(label + ": an earlier save queued before reset cannot publish a partial new draft", async () => {
    const { api, inputs, store, offset, arrive } = waitingOwnerFixture(source);
    arrive("42");
    const { waiting, release } = holdSettingsLock(api);
    const { opedSkipSeconds, longVideoEpisodeOffsets } = api.STORAGE;
    const durations = [];
    const write = api.writeSettingsValues;
    api.writeSettingsValues = async (values, committed) => {
      if (opedSkipSeconds in values) durations.push(values[opedSkipSeconds]);
      return write(values, committed);
    };
    inputs["character-strip"].checked = false;
    const first = api.queueApplySettingsFromDialog();
    await waiting;
    offset.value = "00:03:00"; // an owner preference unaffected by the reset
    const queued = api.queueApplySettingsFromDialog();
    const reset = api.resetSettingsToDefaults();
    await new Promise(setImmediate);
    const seconds = inputs["oped-skip-seconds"];
    api.document.activeElement = seconds;
    seconds.value = "6"; // still typing; no blur/change has been emitted
    release();
    await Promise.all([first, queued, reset]);
    assert.equal(JSON.parse(store.get(longVideoEpisodeOffsets))["mid:42"], 180);
    assert.equal(seconds.value, "6");
    seconds.value = "67";
    seconds.change();
    await api.closeSettings();
    assert.equal(store.get(opedSkipSeconds), "67");
    assert.deepEqual(durations, ["85", "67"]);
  });

  test(label + ": reset protects stored consent, pending confirmation and in-flight enable", async () => {
    for (const mode of ["remote", "confirm", "enable"]) {
      const { api, store, toggleRelay, inputs } = settingsFixture(source);
      const key = api.STORAGE.apiRelayAutoFallback;
      api.syncApiRelayAutoFallbackFromStorage("0");
      if (mode !== "remote") store.set(key, "0");
      if (mode === "confirm") api.state.apiRelayAutoFallbackConfirmationPending = true;
      const gate = Promise.withResolvers();
      const write = api.writeSettingsValues;
      api.writeSettingsValues = async (values, committed) => {
        if (values[key] === "0") throw new Error("revocation failed");
        await gate.promise;
        await write(values, committed);
      };
      const enable = mode === "enable" ? toggleRelay(true) : null;
      await new Promise(setImmediate);
      const reset = api.resetSettingsToDefaults();
      if (enable) {
        await new Promise(setImmediate);
        assert.equal(api.state.apiRelayRevocationPending, true, "pause before the enable commits");
        gate.resolve();
        await enable;
      }
      await assert.rejects(reset, /revocation failed/);
      assert.equal(api.state.apiRelayAutoFallbackEnabled, false, mode);
      assert.equal(api.state.apiRelayRevocationPending, true, mode);
      assert.equal(inputs.discard.disabled, true, mode);
      await api.closeSettings({ discard: true });
      assert.equal(api.state.settingsOpen, true, mode);
    }
  });

  test(label + ": editing only a threshold in an older dialog preserves other tabs' globals and scopes", async () => {
    const older = settingsFixture(source);
    const { api, inputs, store, writes } = older;
    const keys = api.STORAGE;
    store.set(keys.autoWatchThresholds, '{"other":60}');
    store.set(keys.opedSkips, '{"123":{"enabled":true}}');
    const newer = settingsFixture(source, store);
    newer.inputs.whitelist.value = "12345 # 新增";
    newer.inputs["character-strip"].checked = false;
    newer.inputs["subject-info-panel"].checked = true;
    newer.inputs["long-video-episode-guess"].checked = true;
    newer.inputs["oped-skip-seconds"].value = "70";
    newer.inputs["oped-skip-enabled"].checked = false;
    newer.inputs["oped-skip-hotkey"].dataset.hotkey = "G";
    await newer.api.applySettingsFromDialog();
    assert.deepEqual(JSON.parse(store.get(keys.whitelist)), ["12345"]);
    assert.deepEqual(JSON.parse(store.get(keys.whitelistLabels)), { 12345: "新增" });
    assert.equal(store.get(keys.opedSkipSeconds), "70");
    assert.equal(store.get(keys.subjectInfoPanel), "1");
    const expected = new Map(store);
    expected.set(keys.autoWatchThresholds, '{"other":60,"scope":90}');
    // Even refreshing part of the in-memory state should not dirty the old UI.
    api.state.characterStripEnabled = false;
    api.state.opedSkipSeconds = 70;
    inputs["auto-watch-threshold"].value = "90";
    await api.applySettingsFromDialog();
    await api.closeSettings();
    assert.equal(api.state.settingsOpen, false);
    assert.deepEqual(writes, [keys.autoWatchThresholds]);
    assert.equal(older.reads(), 1);
    assert.deepEqual(store, expected);
    assert.deepEqual({ ...api.state.autoWatchThresholds }, { other: 60, scope: 90 });
  });

  test(label + ": a second edit while saving compares against the committed draft", async () => {
    const { api, inputs, writes, store } = settingsFixture(source);
    const key = api.STORAGE.opedSkipSeconds;
    let release;
    const write = api.writeSettingsValues;
    api.writeSettingsValues = async (values, committed) => {
      if (!release) await new Promise(resolve => { release = resolve; });
      return write(values, committed);
    };
    inputs["oped-skip-seconds"].value = "45";
    const first = api.queueApplySettingsFromDialog();
    await new Promise(setImmediate);
    inputs["oped-skip-seconds"].value = "85";
    const next = api.queueApplySettingsFromDialog();
    release();
    await Promise.all([first, next]);
    await api.closeSettings();
    assert.deepEqual(writes, [key, key]);
    assert.equal(store.get(key), "85");
    assert.equal(api.state.opedSkipSeconds, 85);
  });

  test(label + ": a late notification cannot replace a slider edit queued while waiting for the lock", async () => {
    const { api, inputs, store } = settingsFixture(source);
    runInSandbox(functions(source, ["syncAutoWatchThresholdsFromStorage", "applyStoredAutoWatchThresholds"]), api);
    const key = api.STORAGE.autoWatchThresholds;
    const { waiting, release } = holdSettingsLock(api);
    const slider = inputs["auto-watch-threshold"];
    slider.value = "90";
    const earlier = api.queueApplySettingsFromDialog();
    await waiting;
    slider.value = "80";
    const later = api.queueApplySettingsFromDialog();
    // The other tab owns the lock and is finishing a change to this uploader.
    store.set(key, '{"scope":100,"other":60}');
    api.syncAutoWatchThresholdsFromStorage(store.get(key));
    release();
    assert.equal(await earlier, true);
    assert.equal(await later, true);
    assert.deepEqual(JSON.parse(store.get(key)), { scope: 80, other: 60 });
    assert.equal(slider.value, "80");
  });

  test(label + ": a rejected pending save cannot drop the queued return to a former baseline", async () => {
    const { api, inputs, store } = settingsFixture(source);
    runInSandbox(functions(source, ["syncAutoWatchThresholdsFromStorage", "applyStoredAutoWatchThresholds"]), api);
    const key = api.STORAGE.autoWatchThresholds;
    const { waiting, release } = holdSettingsLock(api);
    let fail = true;
    const read = api.readValueFresh;
    api.readValueFresh = async (name, fallback) => {
      if (name === key && fail) { fail = false; throw Error("temporary read error"); }
      return read(name, fallback);
    };
    const slider = inputs["auto-watch-threshold"];
    slider.value = "90";
    const earlier = api.queueApplySettingsFromDialog();
    await waiting;
    slider.value = "80";
    const later = api.queueApplySettingsFromDialog();
    store.set(key, '{"scope":100,"other":60}');
    api.syncAutoWatchThresholdsFromStorage(store.get(key));
    release();
    assert.equal(await earlier, false);
    assert.equal(await later, true);
    await api.closeSettings();
    assert.deepEqual(JSON.parse(store.get(key)), { scope: 80, other: 60 });
    assert.equal(slider.value, "80");
  });

  test(label + ": failure while waiting for settings cannot discard queued edits for the original owner", async () => {
    const { api, inputs, store, arrive, offset } = waitingOwnerFixture(source);
    arrive("42");
    const keys = api.STORAGE;
    runInSandbox(functions(source, ["syncOpedSkipFromStorage", "syncLongVideoSettingsDraft",
      ...(label === "userscript" ? ["syncOpedSkipHotkeyFromStorage"] : [])]), api);
    const { waiting, release } = holdSettingsLock(api);
    const write = api.writeSettingsValues;
    api.writeSettingsValues = async () => {
      api.writeSettingsValues = write;
      throw Error("temporary write error");
    };
    const edit = changed => {
      offset.value = changed ? "00:03:00" : "00:02:00";
      inputs["long-video-episode-guess"].checked = changed;
      inputs["oped-skip-enabled"].checked = !changed;
      inputs["oped-skip-seconds"].value = changed ? "71" : "85";
      inputs["oped-skip-hotkey"].dataset.hotkey = changed ? "Alt+G" : "";
    };
    edit(true);
    const earlier = api.queueApplySettingsFromDialog();
    await waiting;
    edit(false);
    const later = api.queueApplySettingsFromDialog();
    // The peer edits the same fields and one other owner's offset.
    store.set(keys.longVideoEpisodeOffsets, '{"mid:42":240,"mid:99":600}');
    store.set(keys.longVideoEpisodeGuess, "1");
    api.getLongVideoOffsetSeconds = owner => JSON.parse(store.get(keys.longVideoEpisodeOffsets))[owner];
    api.state.longVideoEpisodeGuessEnabled = true;
    api.syncLongVideoSettingsDraft();
    store.set(keys.opedSkipSeconds, "65");
    api.syncOpedSkipFromStorage(keys.opedSkipSeconds, "65");
    store.set(keys.opedSkips, '{"default":{"enabled":false},"703":{"enabled":false}}');
    api.syncOpedSkipFromStorage(keys.opedSkips, store.get(keys.opedSkips));
    if (label === "userscript") {
      store.set(keys.opedSkipHotkey, "Alt+K");
      api.syncOpedSkipHotkeyFromStorage();
    }
    release();
    assert.equal(await earlier, false);
    assert.equal(await later, true);
    await api.closeSettings();
    assert.deepEqual(JSON.parse(store.get(keys.longVideoEpisodeOffsets)), { "mid:42": 120, "mid:99": 600 });
    assert.equal(store.get(keys.longVideoEpisodeGuess), "0");
    assert.equal(store.get(keys.opedSkipSeconds), "85");
    assert.deepEqual(JSON.parse(store.get(keys.opedSkips)), { default: { enabled: true }, 703: { enabled: false } });
    if (label === "userscript") assert.equal(store.get(keys.opedSkipHotkey), "");
  });

  test(label + ": a slider edit after a failure uses the peer value received while the draft was visible", async () => {
    for (const method of ["readValueFresh", "writeSettingsValues"]) {
      const { api, inputs, store, slider, key, move, peer } = settingsSliderFixture(source);
      const original = api[method];
      api[method] = async () => { throw Error("temporary failure"); };
      assert.equal(await move(60), false);
      api[method] = original;
      peer(100);
      assert.equal(slider.value, "60");
      assert.equal(await move(50), true);
      assert.equal(inputs["auto-watch-threshold-value"].textContent, "50%");
      assert.equal(inputs["save-error"].hidden, true);
      await api.closeSettings();
      assert.deepEqual(JSON.parse(store.get(key)), { scope: 50, other: 60 });
      assert.equal(api.getAutoWatchThreshold(), 50);
    }
  });

  test(label + ": queued slider edits survive another field's lock and a partially retried reset", async () => {
    for (const reset of [false, true]) {
      const { api, inputs, store, slider, key, move, peer } = settingsSliderFixture(source);
      if (reset) {
        store.set(api.STORAGE.opedSkips, "{}");
        store.set(key, "{");
        await assert.rejects(api.resetSettingsToDefaults(), /本地存储数据格式异常/);
        store.set(key, '{"scope":90,"other":60}');
        assert.equal(await move(50), true, "the slider has been saved, other defaults still await retry");
      }
      const { waiting, release } = holdSettingsLock(api);
      inputs["character-strip"].checked = false;
      inputs["character-strip"].change();
      await waiting;
      move(60);
      const latest = move(50);
      peer(100);
      release();
      assert.equal(await latest, true);
      await api.closeSettings();
      assert.equal(slider.value, "50");
      assert.deepEqual(JSON.parse(store.get(key)), { scope: 50, other: 60 });
    }
  });

  test(label + ": only a committed duration edit can supersede a peer after a failed save", async () => {
    for (const action of ["change", "blur", "discard"]) {
      const { api, inputs, store } = settingsFixture(source);
      runInSandbox(functions(source, ["syncOpedSkipFromStorage"]), api);
      const key = api.STORAGE.opedSkipSeconds;
      const input = inputs["oped-skip-seconds"];
      input.value = "72";
      if (action !== "blur") {
        const write = api.writeSettingsValues;
        api.writeSettingsValues = async () => { throw Error("temporary failure"); };
        input.change();
        assert.equal(await api.settingsPersistQueue, false);
        api.writeSettingsValues = write;
      }
      store.set(key, "56");
      api.syncOpedSkipFromStorage(key, "56");
      assert.equal(input.value, "72");
      if (action !== "discard") {
        input.value = "85"; // blur alone means typing was canceled before the value changed
        input[action]();
      }
      await api.closeSettings({ discard: action === "discard" });
      assert.equal(store.get(key), action === "change" ? "85" : "56");
    }
  });

  test(label + ": a failed read releases the draft guard so clean controls still follow other tabs", async () => {
    const { api, inputs } = settingsFixture(source);
    runInSandbox(functions(source, ["syncAutoWatchThresholdsFromStorage", "applyStoredAutoWatchThresholds"]), api);
    const slider = inputs["auto-watch-threshold"];
    slider.value = "90";
    assert.equal(await api.queueApplySettingsFromDialog(), false);
    api.syncAutoWatchThresholdsFromStorage('{"scope":100}');
    assert.equal(slider.value, "90", "the failed draft remains visible");
    slider.value = "80";
    api.syncAutoWatchThresholdsFromStorage('{"scope":60}');
    assert.equal(slider.value, "60");
  });

  test(label + ": a retry writes only fields omitted from the last successful storage callback", async () => {
    const { api, inputs, writes, store } = settingsFixture(source);
    const { characterStrip, subjectInfoPanel } = api.STORAGE;
    inputs["character-strip"].checked = false;
    inputs["subject-info-panel"].checked = true;
    const write = api.GM_setValue;
    const batch = api.GM_setValuesAsync;
    api.GM_setValue = (key, value) => {
      if (key === subjectInfoPanel) throw new Error("quota");
      write(key, value);
    };
    api.GM_setValuesAsync = async () => { throw new Error("quota"); };
    assert.equal(await api.queueApplySettingsFromDialog(), false);
    assert.equal(api.state.subjectInfoPanelEnabled, false);
    const partial = file === USERSCRIPT_PATH;
    assert.equal(api.state.characterStripEnabled, !partial);
    if (partial) store.set(characterStrip, "1"); // a second tab changed the already saved field
    api.GM_setValue = write;
    api.GM_setValuesAsync = batch;
    await api.closeSettings();
    assert.equal(api.state.settingsOpen, false);
    assert.deepEqual(writes, [characterStrip, subjectInfoPanel]);
    assert.equal(store.get(characterStrip), partial ? "1" : "0");
    assert.equal(store.get(subjectInfoPanel), "1");
  });

  test(label + ": a persistent storage error keeps the draft visible and discard exits without retrying", async () => {
    const { api, reads, errors, inputs } = settingsFixture(source);
    inputs["auto-watch-threshold"].value = "90";
    for (const attempt of [1, 2]) {
      await api.closeSettings();
      assert.equal(api.state.settingsOpen, true);
      assert.equal(inputs["save-error"].hidden, false);
      assert.match(inputs["save-message"].textContent, /保存失败.*格式异常/);
      assert.equal(inputs["auto-watch-threshold"].value, "90");
      assert.equal(errors.length, attempt);
      assert.equal(reads(), attempt);
    }
    const markup = extractFunction(source, "renderSettingsDialog");
    assert.match(markup, /data-role="settings-save-message" role="alert"/);
    assert.match(markup, /data-action="settings-discard">放弃修改并关闭/);
    const target = { dataset: { action: "settings-discard" }, closest() { return this; } };
    api.handlePanelClick({ target, isTrusted: true });
    assert.equal(api.state.settingsOpen, false);
    assert.equal(api.state.autoWatchThresholds.scope, 80);
    assert.equal(reads(), 2);
  });

  test(label + ": retire a stale token-clear confirmation while keeping other drafts and choices", async () => {
    for (const change of ["switch", "logout", "interrupted", "duplicate", "unrelated"]) {
      const { api, inputs, store, writes } = settingsFixture(source);
      const original = api.state.token;
      const next = change === "logout" ? "" : ["duplicate", "interrupted"].includes(change) ? original : "B".repeat(40);
      inputs.whitelist.value = "我的未提交白名单";
      let removed = 0;
      Object.assign(api, { mountSettingsInlineConfirm: noop, removeSettingsInlineConfirm: () => { removed++; } });
      runInSandbox(functions(source, ["requestInlineConfirm", "settleInlineConfirm"]), api);
      const pending = change === "unrelated" ? api.requestInlineConfirm({ context: "settings", message: "保留这个设置选择" })
        : api.queueClearSavedAccessToken();
      await Promise.resolve();
      const prompt = api.state.inlineConfirm;
      assert.ok(prompt, change);
      store.set(api.STORAGE.token, next);
      api.syncAccessTokenFromStorage(next, change === "interrupted");
      const keep = change === "duplicate" || change === "unrelated";
      assert.equal(api.state.inlineConfirm, keep ? prompt : null, change);
      assert.equal(removed, keep ? 0 : 1, change);
      if (keep) api.settleInlineConfirm(false);
      else prompt.resolve(true);
      await pending;
      assert.equal(inputs.whitelist.value, "我的未提交白名单");
      assert.equal(store.get(api.STORAGE.token), next, change);
      assert.deepEqual(writes, [], change);
    }
  });

  test(label + ": a confirmed clear discards the original incomplete token, even on retry", async () => {
    for (const retry of [false, true]) {
      const { api, inputs, store } = settingsFixture(source);
      inputs.token.value = "incomplete";
      inputs.token.input();
      inputs.token.blur();
      const write = api.writeValueAsync;
      if (retry) api.writeValueAsync = async () => { throw new Error("clear failed"); };
      await api.queueClearSavedAccessToken();
      if (retry) {
        assert.equal(inputs["save-error"].hidden, false);
        assert.equal(store.get(api.STORAGE.token), "A".repeat(40));
        inputs.token.blur();
        api.writeValueAsync = write;
      }
      await api.closeSettings();
      assert.equal(api.state.settingsOpen, false);
      assert.equal(inputs.token.value, "");
      assert.equal(api.state.token, "");
      assert.equal(store.get(api.STORAGE.token), "");
    }
  });

  test(label + ": a draft edit during the token read supersedes confirmation, even with the same text", async () => {
    const { api, inputs, store, writes } = settingsFixture(source);
    inputs.token.value = "incomplete";
    inputs.token.input();
    api.readValueFresh = async key => {
      inputs.token.value = "other";
      inputs.token.input();
      inputs.token.value = "incomplete";
      inputs.token.input();
      return store.get(key);
    };
    await api.queueClearSavedAccessToken();
    await api.closeSettings();
    assert.deepEqual(writes, []);
    assert.equal(store.get(api.STORAGE.token), "A".repeat(40));
    assert.equal(inputs.token.value, "incomplete");
  });

  test(label + ": an early token notification cannot leave a stale draft or a stale failure alert", async () => {
    const { api, inputs, store } = settingsFixture(source);
    inputs.token.value = "incomplete";
    inputs.token.input();
    const write = api.writeValueAsync;
    api.writeValueAsync = async () => { throw new Error("quota"); };
    await api.queueClearSavedAccessToken();
    assert.equal(inputs["save-error"].hidden, false);
    api.writeValueAsync = async (key, value) => {
      await write(key, value);
      api.syncAccessTokenFromStorage(value);
    };
    await api.queueClearSavedAccessToken();
    assert.equal(inputs.token.value, "");
    assert.equal(inputs["save-error"].hidden, true);
    assert.equal(store.get(api.STORAGE.token), "");
    assert.equal(api.state.accountVersion, 2);
  });

  test(label + ": the save-error retry button retries the confirmed token clear, including repeat failure", async () => {
    const { api, inputs, store, writes } = settingsFixture(source);
    const write = api.writeValueAsync;
    let attempts = 0, prompts = 0;
    api.requestInlineConfirm = async () => { prompts++; return true; };
    api.writeValueAsync = async (...args) => {
      if (++attempts < 3) throw new Error("clear failed");
      await write(...args);
    };
    await api.queueClearSavedAccessToken();
    assert.equal(inputs["save-error"].hidden, false);
    assert.equal(store.get(api.STORAGE.token), "A".repeat(40));
    inputs["character-strip"].checked = false;
    await api.queueApplySettingsFromDialog();
    assert.equal(inputs["save-error"].hidden, false, "an unrelated save cannot dismiss the error");
    const target = { dataset: { action: "settings-cancel" }, closest() { return this; } };
    for (const expected of [2, 3]) {
      api.handlePanelClick({ target, isTrusted: true });
      await api.settingsPersistQueue;
      await new Promise(setImmediate);
      assert.equal(attempts, expected);
      assert.equal(api.state.settingsOpen, expected === 2);
      assert.equal(api.state.token, expected === 2 ? "A".repeat(40) : "");
      assert.equal(store.get(api.STORAGE.token), api.state.token);
    }
    assert.deepEqual(writes, [api.STORAGE.characterStrip, api.STORAGE.tokenRevision, api.STORAGE.token]);
    assert.equal(prompts, 1);
  });

  test(label + ": a 40-character IME preedit cannot replace the account before commit", async () => {
    for (const commit of [false, true]) {
      const { api, inputs, store, writes } = settingsFixture(source);
      const key = api.STORAGE.token, original = store.get(key), prefix = "B".repeat(39);
      inputs.token.value = prefix;
      inputs.token.input();
      inputs.token.value = prefix + "x";
      inputs.token.input({ isComposing: true });
      await api.settingsPersistQueue;
      assert.equal(store.get(key), original);
      assert.equal(inputs.token.value, prefix + "x");
      // Chromium delivers the final input with isComposing still set.
      inputs.token.value = commit ? prefix + "y" : prefix;
      inputs.token.input({ isComposing: true });
      inputs.token.compositionend();
      await api.settingsPersistQueue;
      assert.equal(store.get(key), commit ? prefix + "y" : original);
      assert.equal(inputs.token.value, commit ? "" : prefix);
      assert.deepEqual(writes, commit ? [api.STORAGE.tokenRevision, key] : []);
    }
  });

  test(label + ": queued saves and closing do not commit an IME draft or revive it after a remote login", async () => {
    const { api, inputs, store, writes } = settingsFixture(source);
    const key = api.STORAGE.token, original = store.get(key);
    inputs["character-strip"].checked = false;
    inputs["character-strip"].change();
    inputs.token.value = "B".repeat(40);
    inputs.token.input({ isComposing: true });
    await api.closeSettings();
    assert.equal(store.get(key), original);
    assert.equal(api.state.settingsOpen, true);
    assert.equal(inputs.token.value, "B".repeat(40));
    store.set(key, "C".repeat(40));
    api.syncAccessTokenFromStorage(store.get(key));
    inputs.token.value = "B".repeat(39) + "y";
    inputs.token.input({ isComposing: true });
    inputs.token.compositionend();
    await api.closeSettings();
    assert.equal(api.state.settingsOpen, false);
    assert.equal(store.get(key), "C".repeat(40));
    assert.deepEqual(writes, [api.STORAGE.characterStrip]);
  });

  test(label + ": delayed token replacement checks the live draft and current account inside the lock", async () => {
    for (const mode of ["blank", "invalid", "replace", "remote", "undelivered", "clear", "ABA", "during-read"]) {
      const { api, inputs, store, writes } = settingsFixture(source);
      const key = api.STORAGE.token, original = store.get(key), next = "C".repeat(40);
      const gate = Promise.withResolvers();
      let locked = false;
      api.withBindingsLock = run => { locked = true; return gate.promise.then(run); };
      inputs["character-strip"].checked = false;
      inputs.token.value = "B".repeat(40);
      inputs.token.input();
      await new Promise(setImmediate);
      assert.equal(locked, true);
      if (["blank", "invalid", "replace"].includes(mode)) {
        inputs.token.value = mode === "replace" ? next : mode === "blank" ? "" : "incomplete";
        inputs.token.input();
      } else if (mode === "ABA") {
        api.setAccessTokenState(next);
        api.setAccessTokenState(original);
      } else if (mode === "during-read") {
        api.readValueFresh = async () => {
          store.set(key, next);
          api.syncAccessTokenFromStorage(next);
          return original;
        };
      } else {
        store.set(key, mode === "clear" ? "" : next);
        if (mode === "remote") api.syncAccessTokenFromStorage(next);
      }
      gate.resolve();
      await api.settingsPersistQueue;
      const expected = ["blank", "invalid", "ABA"].includes(mode) ? original : mode === "clear" ? "" : next;
      assert.equal(store.get(key), expected, mode);
      assert.equal(api.state.token, expected, mode);
      assert.equal(inputs.token.value, mode === "invalid" ? "incomplete" : "", mode);
      assert.equal(store.get(api.STORAGE.characterStrip), "0", mode);
      assert.equal(writes.filter(k => k === key).length, mode === "replace" ? 1 : 0, mode);
    }
  });

  test(label + ": retrying a failed replacement cannot revive a draft after a remote account change", async () => {
    for (const notify of [true, false]) {
      const { api, inputs, store, writes } = settingsFixture(source);
      const key = api.STORAGE.token;
      const write = api.writeSettingsValues;
      api.writeSettingsValues = async () => { throw new Error("out of space"); };
      inputs.token.value = "B".repeat(40);
      inputs.token.input();
      await api.settingsPersistQueue;
      assert.equal(inputs.token.value, "B".repeat(40));
      api.writeSettingsValues = write;
      store.set(key, "C".repeat(40));
      if (notify) api.syncAccessTokenFromStorage(store.get(key));
      inputs["character-strip"].checked = false;
      inputs["character-strip"].change();
      await api.settingsPersistQueue;
      assert.equal(api.state.token, "C".repeat(40));
      assert.equal(store.get(key), api.state.token);
      assert.equal(inputs.token.value, "");
      assert.deepEqual(writes, [api.STORAGE.characterStrip]);
    }
  });

  test(label + ": an early notification for our own token write does not discard a newer paste", async () => {
    const { api, inputs, store, writes } = settingsFixture(source);
    const write = api.writeSettingsValues;
    api.writeSettingsValues = async (values, commit) => {
      if (values[api.STORAGE.token] === "B".repeat(40)) {
        inputs.token.value = "C".repeat(40);
        inputs.token.input();
        api.syncAccessTokenFromStorage("B".repeat(40));
      }
      return write(values, commit);
    };
    inputs.token.value = "B".repeat(40);
    inputs.token.input();
    await api.settingsPersistQueue;
    await api.settingsPersistQueue;
    assert.equal(api.state.token, "C".repeat(40));
    assert.equal(store.get(api.STORAGE.token), api.state.token);
    assert.deepEqual(writes, [api.STORAGE.tokenRevision, api.STORAGE.token, api.STORAGE.tokenRevision, api.STORAGE.token]);
    assert.equal(inputs.token.value, "");
  });

  test(label + ": a paste during the clear write survives its own notification but cannot replace a remote login", async () => {
    for (const mode of ["early", "callback", "remote", "partial", "blank"]) {
      const { api, inputs, store, writes, errors } = settingsFixture(source);
      const key = api.STORAGE.token;
      const write = api.writeValueAsync;
      const entered = Promise.withResolvers(), gate = Promise.withResolvers();
      api.writeValueAsync = async (name, value) => {
        entered.resolve();
        await gate.promise;
        await write(name, value);
        if (mode !== "callback") api.syncAccessTokenFromStorage(value);
        if (mode === "remote") {
          store.set(key, "C".repeat(40));
          api.syncAccessTokenFromStorage(store.get(key));
        }
      };
      const clear = api.queueClearSavedAccessToken();
      await entered.promise;
      inputs.token.value = mode === "partial" ? "unfinished" : "B".repeat(40);
      inputs.token.input();
      if (mode === "blank") {
        inputs.token.value = "";
        inputs.token.input();
      }
      gate.resolve();
      await clear;
      await api.settingsPersistQueue;
      const replacement = mode === "early" || mode === "callback";
      const expected = replacement ? "B".repeat(40) : mode === "remote" ? "C".repeat(40) : "";
      assert.equal(store.get(key), expected, mode);
      assert.equal(api.state.token, expected, mode);
      assert.equal(inputs.token.value, mode === "partial" ? "unfinished" : "", mode);
      const saved = [api.STORAGE.tokenRevision, key];
      assert.deepEqual(writes, replacement ? saved.concat(saved) : saved, mode);
      assert.deepEqual(errors, []);
    }
  });

  test(label + ": token clear retry cannot delete another draft, account, stored token or dialog", async () => {
    for (const mode of ["paste", "remote", "undelivered", "ABA", "discard", "navigate", "during-read"]) {
      const { api, store, inputs, reopen } = settingsFixture(source);
      const key = api.STORAGE.token;
      const original = store.get(key), next = "B".repeat(40);
      const write = api.writeValueAsync;
      api.writeValueAsync = async () => { throw new Error("clear failed"); };
      await api.queueClearSavedAccessToken();
      assert.equal(inputs["save-error"].hidden, false);
      api.writeValueAsync = write;
      if (mode === "paste") {
        inputs.token.value = next;
        inputs.token.input();
        await api.settingsPersistQueue;
      } else if (mode === "remote" || mode === "undelivered") {
        store.set(key, next);
        if (mode === "remote") api.syncAccessTokenFromStorage(next);
      } else if (mode === "ABA") {
        api.setAccessTokenState(next);
        api.setAccessTokenState(original);
      } else if (mode === "discard") {
        await api.closeSettings({ discard: true });
        reopen();
      } else if (mode === "navigate") {
        api.removeModal();
        reopen();
      } else {
        api.readValueFresh = async () => {
          store.set(key, next);
          api.syncAccessTokenFromStorage(next);
          return original;
        };
      }
      await api.closeSettings();
      assert.equal(api.state.settingsOpen, false, mode);
      assert.equal(store.get(key), ["ABA", "discard", "navigate"].includes(mode) ? original : next, mode);
      assert.equal(api.state.token, store.get(key), mode);
    }
  });

  test(label + ": retrying clear via the clear button itself dismisses the save error notice", async () => {
    const { api, store, inputs } = settingsFixture(source);
    const write = api.writeValueAsync;
    api.writeValueAsync = async () => { throw new Error("clear failed"); };
    await api.queueClearSavedAccessToken();
    assert.equal(inputs["save-error"].hidden, false);
    assert.equal(api.state.token, "A".repeat(40));
    api.writeValueAsync = write;
    await api.queueClearSavedAccessToken();
    assert.equal(api.state.token, "");
    assert.equal(store.get(api.STORAGE.token), "");
    assert.equal(inputs["save-error"].hidden, true);
  });

  test(label + ": queued clear skips the confirmation if the account changed before it ran", async () => {
    const { api } = settingsFixture(source);
    let prompts = 0;
    api.requestInlineConfirm = () => { prompts++; return false; };
    const queued = api.queueClearSavedAccessToken();
    api.state.token = "B".repeat(40);
    await queued;
    assert.equal(prompts, 0);
  });

  test(label + ": re-enabling subject info consumes the cached or pending supplement without a second request", async () => {
    for (const finishWhileHidden of [true, false]) {
      const { api, inputs } = settingsFixture(source);
      const supplement = Promise.withResolvers();
      const calls = [];
      Object.assign(api.state, { subjectId: 101, subjectInfoLinks: {}, subjectInfoWebRows: [] });
      Object.assign(api, {
        subjectInfoLinkCache: new Map(), subjectInfoLinkRequests: new Map(),
        bgmWebRequest: path => { calls.push(path); return supplement.promise; },
        parseSubjectInfoSupplement: value => ({ rows: [{ key: "导演", value }], links: { director: value } }),
      });
      runInSandbox(functions(source, ["loadSubjectInfoSupplement", "refreshSubjectInfoLinksInBackground"]), api);
      const checkbox = inputs["subject-info-panel"];
      const toggle = async checked => {
        checkbox.checked = checked;
        checkbox.change();
        assert.equal(await api.settingsPersistQueue, true);
        assert.equal(api.state.subjectInfoPanelEnabled, checked);
      };
      await toggle(true);
      assert.deepEqual(calls, ["/subject/101"]);
      await toggle(false);
      if (finishWhileHidden) {
        supplement.resolve("制作人员");
        await new Promise(setImmediate);
        assert.equal(api.subjectInfoLinkCache.has("101"), true);
        assert.deepEqual(api.state.subjectInfoWebRows, []);
      }
      await toggle(true);
      if (!finishWhileHidden) supplement.resolve("制作人员");
      await new Promise(setImmediate);
      assert.deepEqual(api.state.subjectInfoWebRows, [{ key: "导演", value: "制作人员" }]);
      assert.equal(api.state.subjectInfoLinks.director, "制作人员");
      assert.deepEqual(calls, ["/subject/101"]);
    }
  });

  test(label + ": an automatic UP rename merges under lock and leaves unreadable labels intact", async () => {
    const { api, store, writes } = settingsFixture(source);
    const { whitelist, whitelistLabels } = api.STORAGE;
    api.state.whitelist = ["12345", "67890"];
    api.state.whitelistLabels = { 12345: "old", 67890: "old" };
    store.set(whitelist, '["12345","67890"]');
    const gate = Promise.withResolvers();
    let locks = 0;
    Object.assign(api, {
      getPageOwnerInfo: () => ({ mid: "12345", name: "changed" }),
      getStableBiliSubjectKey: () => "", getCurrentRouteKey: () => "",
      captureRouteContext: () => ({}), isRouteContextCurrent: () => true,
      withBindingsLock: run => { locks++; return gate.promise.then(run); },
    });
    const updating = api.updateCurrentWhitelistLabel();
    api.updateCurrentWhitelistLabel();
    assert.equal(locks, 1);
    store.set(whitelistLabels, '{"12345":"old","67890":"newer"}');
    gate.resolve();
    await updating;
    assert.deepEqual(JSON.parse(store.get(whitelistLabels)), { 12345: "changed", 67890: "newer" });
    api.state.whitelistLabels["12345"] = "old";
    for (const bad of ["{", "[]", '{"12345":null}']) {
      store.set(whitelistLabels, bad);
      await api.updateCurrentWhitelistLabel();
      assert.equal(store.get(whitelistLabels), bad);
    }
    store.set(whitelist, '["67890"]');
    store.set(whitelistLabels, '{"67890":"newer"}');
    await api.updateCurrentWhitelistLabel();
    assert.deepEqual([...api.state.whitelist], ["67890"]);
    assert.deepEqual(writes, [whitelistLabels]);
  });

  test(label + ": whitelist edits protect malformed JSON, preserve UID text and reject split owner names", async () => {
    const { api, store } = settingsFixture(source);
    for (const raw of ["null", "true", "false", '"name"', "[{}]", "[null]", "[123]", "{", "[not valid"]) {
      store.set(api.STORAGE.whitelist, raw);
      await assert.rejects(api.prepareWhitelistUpdate("", "other"), /白名单数据格式异常/);
    }
    store.set(api.STORAGE.whitelist, "12345");
    const result = await api.prepareWhitelistUpdate("", "other # one,two");
    assert.deepEqual([...result.items], ["12345", "other"]);
    assert.equal(result.labels.other, "one,two");
    store.set(api.STORAGE.whitelist, "12345 # first，67890 # second");
    const migrated = await api.prepareWhitelistUpdate("", "other");
    assert.deepEqual([...migrated.items], ["12345", "67890", "other"]);
    assert.equal(migrated.labels["67890"], "second");
    api.getStableBiliSubjectKey = () => "bili:BVTEST";
    for (const name of ["甲,乙", "甲，乙", "甲;乙", "甲；乙", "甲#乙", "12345"]) {
      api.getPageOwnerInfo = () => ({ name });
      assert.equal(api.getPreferredWhitelistCandidate(), "bili:BVTEST");
    }
  });

  test(label + ": a whitelist save displays the merged rows and advances the dialog baseline", async () => {
    for (const added of [false, true]) {
      const { api, inputs, store, writes } = settingsFixture(source);
      const settings = api.document.getElementById("settings");
      const snapshot = api.getSettingsDialogSnapshot(settings);
      snapshot.whitelist = "12345\n67890";
      inputs.whitelist.value = "67890"; // remove 12345 while another tab removes 67890
      inputs.token.value = "unfinished";
      const list = inputs["whitelist-list"] = {};
      const { whitelist, whitelistLabels } = api.STORAGE;
      store.set(whitelist, added ? '["12345","99999"]' : '["12345"]');
      store.set(whitelistLabels, added ? '{"99999":"新频道"}' : "{}");
      assert.equal(await api.queueApplySettingsFromDialog(), true);
      assert.deepEqual(JSON.parse(store.get(whitelist)), added ? ["99999"] : []);
      assert.equal(inputs.whitelist.value, added ? "99999 # 新频道" : "");
      assert.equal(snapshot.whitelist, inputs.whitelist.value);
      assert.equal(list.outerHTML, api.renderWhitelistSettingsList());
      assert.equal(inputs.token.value, "unfinished");
      await api.closeSettings();
      assert.deepEqual(writes, [whitelist, whitelistLabels]);
    }
  });

  test(label + ": a later whitelist draft survives an in-flight merge", async () => {
    const { api, inputs, store } = settingsFixture(source);
    const settings = api.document.getElementById("settings");
    api.getSettingsDialogSnapshot(settings).whitelist = "12345\n67890";
    inputs.whitelist.value = "67890";
    inputs["whitelist-list"] = {};
    store.set(api.STORAGE.whitelist, '["12345","67890","99999"]');
    const first = Promise.withResolvers();
    const write = api.writeSettingsValues;
    api.writeSettingsValues = async (...args) => { await first.promise; return write(...args); };
    const removing = api.queueApplySettingsFromDialog();
    await new Promise(setImmediate);
    inputs.whitelist.value = "55555 # 追加"; // also remove 67890
    const next = api.queueApplySettingsFromDialog();
    first.resolve();
    assert.equal(await removing, true);
    assert.equal(await next, true);
    assert.deepEqual(JSON.parse(store.get(api.STORAGE.whitelist)), ["99999", "55555"]);
    assert.equal(inputs.whitelist.value, "99999\n55555 # 追加");
  });

  test(label + ": deleting a whitelist row keeps keyboard focus inside settings", async () => {
    for (const fromRow of [true, false]) {
      const { api, inputs } = settingsFixture(source);
      const settings = api.document.getElementById("settings");
      settings.contains = element => element === inputs.token || element === settings;
      settings.focus = () => { api.document.activeElement = settings; };
      const button = { closest: () => row };
      const row = {
        dataset: { value: "12345" },
        remove() { if (api.document.activeElement === button) api.document.activeElement = null; },
      };
      api.document.activeElement = fromRow ? button : inputs.token;
      settings.querySelectorAll = () => [];
      await api.deleteWhitelistSettingItem(button);
      assert.equal(api.document.activeElement, fromRow ? settings : inputs.token);
    }
  });

  test(label + ": a confirmed removal follows the same UID after the whitelist was redrawn", async () => {
    const { api, inputs, store } = settingsFixture(source);
    const settings = api.document.getElementById("settings");
    const confirmation = Promise.withResolvers();
    api.requestInlineConfirm = () => confirmation.promise;
    const old = { dataset: { value: "12345 # 旧名" }, closest() { return this; }, remove: noop };
    const pending = api.deleteWhitelistSettingItem(old);
    old.isConnected = false;
    const rows = ["12345 # 新名", "67890"].map(value => ({
      dataset: { value }, remove() { rows.splice(rows.indexOf(this), 1); },
    }));
    settings.querySelectorAll = () => rows;
    api.getSettingsDialogSnapshot(settings).whitelist = inputs.whitelist.value = "12345 # 新名\n67890";
    store.set(api.STORAGE.whitelist, '["12345","67890"]');
    confirmation.resolve(true);
    await pending;
    assert.deepEqual(JSON.parse(store.get(api.STORAGE.whitelist)), ["67890"]);
    assert.equal(inputs.whitelist.value, "67890");
  });

  test(label + ": a pending whitelist removal never changes messages in another dialog", async () => {
    const { api, reopen } = settingsFixture(source);
    const queued = Promise.withResolvers();
    const row = { dataset: { value: "a" }, closest: () => row, remove() {} };
    api.syncSettingsWhitelistInput = noop;
    api.queueApplySettingsFromDialog = () => queued.promise;
    const removing = api.deleteWhitelistSettingItem(row);
    await new Promise(setImmediate);
    reopen();
    api.state.message = "new route";
    queued.resolve(true);
    await removing;
    assert.equal(api.state.message, "new route");
  });

  test(label + ": a remote account change preserves invalid draft feedback and cancels relay UI", () => {
    const { api, inputs } = settingsFixture(source);
    inputs["token-help"] = { classList: { add: noop, remove: noop } };
    inputs.token.value = "abc";
    api.state.apiRelayRetryNotice = { mode: "subject" };
    api.state.apiRelayPrompt = {};
    api.removeBgmApiRelayPrompt = () => { api.state.apiRelayPrompt = null; };
    runInSandbox(functions(source, ["refreshSettingsTokenHelp"]), api);
    api.syncAccessTokenFromStorage("Z".repeat(40));
    assert.match(inputs["token-help"].textContent, /当前 3 位/);
    assert.equal(api.state.apiRelayPrompt, null);
    assert.equal(api.state.apiRelayRetryNotice, null);
  });

  test(label + ": adding from a stale tab does not restore a deleted entry or overwrite other labels", async () => {
    const { api, store } = settingsFixture(source);
    const { whitelist, whitelistLabels } = api.STORAGE;
    api.state.whitelist = ["12345", "67890"];
    api.state.whitelistLabels = { 12345: "原来", 67890: "旧名称" };
    Object.assign(api, {
      location: { href: "https://www.bilibili.com/video/BV1NEW" }, routeRefreshSeq: 1,
      getPreferredWhitelistCandidate: () => "99999", getPageOwnerInfo: () => ({ name: "外部新增" }),
    });
    runInSandbox(functions(source, ["addCurrentPageToWhitelist", "captureRouteContext", "isRouteContextCurrent"]), api);
    const gate = Promise.withResolvers();
    api.withBindingsLock = callback => gate.promise.then(callback);
    const adding = api.addCurrentPageToWhitelist();
    store.set(whitelist, '["67890","11111"]');
    store.set(whitelistLabels, '{"12345":"原来","67890":"新名称","11111":"并发新增"}');
    gate.resolve();
    await adding;
    assert.deepEqual(JSON.parse(store.get(whitelist)), ["67890", "11111", "99999"]);
    assert.deepEqual(JSON.parse(store.get(whitelistLabels)), { 67890: "新名称", 11111: "并发新增", 99999: "外部新增" });
    assert.deepEqual([...api.state.whitelist], ["67890", "11111", "99999"]);
  });

  for (const firstSaved of [false, true]) test(label + ": a failed second deletion rolls back when the first "
    + (firstSaved ? "succeeded" : "failed"), async () => {
    const { api, inputs } = settingsFixture(source);
    const settings = api.document.getElementById("settings");
    const snapshot = api.getSettingsDialogSnapshot(settings);
    const rows = [], pending = [];
    api.state.whitelist = ["first", "second"];
    snapshot.whitelist = inputs.whitelist.value = "first\nsecond";
    const parent = {
      isConnected: true,
      querySelector: () => rows[0],
      replaceWith() { this.isConnected = false; },
      insertBefore(row, sibling) {
        assert.ok(sibling === null || rows.includes(sibling), "insertBefore received a detached sibling");
        rows.splice(sibling ? rows.indexOf(sibling) : rows.length, 0, row);
        row.parentNode = parent;
      },
    };
    inputs["whitelist-list"] = parent;
    settings.querySelectorAll = () => parent.isConnected ? rows : [];
    api.createWhitelistEmptyNode = noop;
    api.queueApplySettingsFromDialog = () => new Promise(resolve => pending.push(resolve));
    for (const value of ["first", "second"]) rows.push({
      dataset: { value }, parentNode: parent, closest() { return this; },
      get nextSibling() { return rows[rows.indexOf(this) + 1] || null; },
      remove() { rows.splice(rows.indexOf(this), 1); this.parentNode = null; },
    });
    const [first, second] = rows.map(row => api.deleteWhitelistSettingItem(row));
    await new Promise(setImmediate);
    assert.equal(rows.length, 0);
    if (firstSaved) {
      snapshot.whitelist = "second";
      api.state.whitelist = ["second", "third"]; // a concurrent addition was merged
    }
    pending[0](firstSaved);
    await first;
    pending[1](false);
    await second;
    assert.equal(inputs.whitelist.value, firstSaved ? "second\nthird" : "first\nsecond");
    assert.equal(snapshot.whitelist, inputs.whitelist.value);
    if (firstSaved) assert.equal(parent.outerHTML, api.renderWhitelistSettingsList());
  });
}

test("userscript: retrying a partial whitelist save commits labels without rewriting the list", async () => {
  const { api, inputs, store, writes } = settingsFixture(readSource(USERSCRIPT_PATH));
  const { whitelist, whitelistLabels } = api.STORAGE;
  inputs.whitelist.value = "12345 # 新增";
  const write = api.GM_setValue;
  api.GM_setValue = (key, value) => {
    if (key === whitelistLabels) throw new Error("quota");
    write(key, value);
  };
  assert.equal(await api.queueApplySettingsFromDialog(), false);
  assert.deepEqual(writes, [whitelist]);
  api.GM_setValue = write;
  await api.closeSettings();
  assert.equal(api.state.settingsOpen, false);
  assert.deepEqual(writes, [whitelist, whitelistLabels]);
  assert.deepEqual(JSON.parse(store.get(whitelistLabels)), { 12345: "新增" });
});

test("userscript: retrying a label failure keeps the deleted row removed and honors a concurrent addition", async () => {
  const { api, inputs, store, writes } = settingsFixture(readSource(USERSCRIPT_PATH));
  const { whitelist, whitelistLabels } = api.STORAGE;
  const settings = api.document.getElementById("settings");
  const rows = [];
  const parent = {
    isConnected: true,
    insertBefore(row, sibling) {
      rows.splice(sibling ? rows.indexOf(sibling) : rows.length, 0, row);
      row.parentNode = parent;
    },
  };
  for (const value of ["12345 # 原来", "67890 # 保留"]) rows.push({
    dataset: { value }, parentNode: parent, closest() { return this; },
    get nextSibling() { return rows[rows.indexOf(this) + 1] || null; },
    remove() { rows.splice(rows.indexOf(this), 1); this.parentNode = null; },
  });
  settings.querySelectorAll = () => rows;
  api.state.whitelist = ["12345", "67890"];
  api.state.whitelistLabels = { 12345: "原来", 67890: "保留" };
  store.set(whitelist, JSON.stringify(api.state.whitelist));
  store.set(whitelistLabels, JSON.stringify(api.state.whitelistLabels));
  api.syncSettingsWhitelistInput(settings);
  api.settingsDialogSnapshots.delete(settings);
  api.getSettingsDialogSnapshot(settings);
  const write = api.GM_setValue;
  api.GM_setValue = (key, value) => {
    if (key === whitelistLabels) throw new Error("quota");
    write(key, value);
  };
  await api.deleteWhitelistSettingItem(rows[0]);
  assert.equal(inputs["save-error"].hidden, false);
  assert.equal(rows.length, 1);
  assert.equal(inputs.whitelist.value, "67890 # 保留");
  assert.deepEqual(JSON.parse(store.get(whitelist)), ["67890"]);
  api.GM_setValue = write;
  store.set(whitelist, '["67890","99999"]');
  store.set(whitelistLabels, '{"12345":"原来","67890":"新名称","99999":"外部新增"}');
  await api.closeSettings();
  assert.equal(api.state.settingsOpen, false);
  assert.deepEqual(writes, [whitelist, whitelistLabels]);
  assert.deepEqual(JSON.parse(store.get(whitelist)), ["67890", "99999"]);
  assert.deepEqual([...api.state.whitelist], ["67890", "99999"]);
  assert.deepEqual(JSON.parse(store.get(whitelistLabels)), { 67890: "新名称", 99999: "外部新增" });
});

test("userscript: manually saving the last failed reset field clears the retry state", async () => {
  const { api, inputs, store } = settingsFixture(readSource(USERSCRIPT_PATH));
  const keys = api.STORAGE;
  store.set(keys.autoWatchThresholds, "{}");
  store.set(keys.opedSkips, "{}");
  inputs["oped-skip-mode"] = { textContent: "custom" };
  const write = api.GM_setValue;
  api.GM_setValue = (key, value) => {
    if (key === keys.opedSkipHotkey) throw new Error("quota");
    write(key, value);
  };
  await assert.rejects(api.resetSettingsToDefaults(), /油猴存储不可用/);
  const snapshot = api.getSettingsDialogSnapshot(api.document.getElementById("settings"));
  assert.deepEqual(Object.keys(snapshot.pendingReset.defaults), ["opedSkipHotkey"]);
  inputs["save-error"].hidden = false;
  api.GM_setValue = write;
  inputs["oped-skip-hotkey"].dataset.hotkey = "Ctrl+Shift+L";
  assert.equal(await api.queueApplySettingsFromDialog(), true);
  assert.equal(snapshot.pendingReset, undefined);
  assert.equal(inputs["save-error"].hidden, true);
  assert.match(inputs["oped-skip-mode"].textContent, /跟随全局默认/);
  assert.equal(store.get(keys.opedSkipHotkey), "Ctrl+Shift+L");
});

test("userscript: a partial reset retries only uncommitted preferences", async () => {
  const { api, inputs, store, writes } = settingsFixture(readSource(USERSCRIPT_PATH));
  const keys = api.STORAGE;
  store.set(keys.autoWatchThresholds, "{}");
  store.set(keys.opedSkips, "{}");
  inputs["character-strip"].checked = false;
  assert.equal(await api.queueApplySettingsFromDialog(), true);
  const write = api.GM_setValue;
  api.GM_setValue = (key, value) => {
    if (key === keys.subjectInfoPanel) throw new Error("quota");
    write(key, value);
  };
  await assert.rejects(api.resetSettingsToDefaults(), /油猴存储不可用/);
  assert.equal(store.get(keys.characterStrip), "1");
  api.GM_setValue = write;
  store.set(keys.characterStrip, "0");
  const count = writes.length;
  await api.closeSettings();
  assert.equal(api.state.settingsOpen, false);
  assert.ok(!writes.slice(count).includes(keys.characterStrip));
  assert.equal(store.get(keys.characterStrip), "0");
  assert.equal(store.get(keys.subjectInfoPanel), "0");
});

test("userscript: keyboard space is capturable and alias lookup ignores the object prototype", () => {
  const api = runInSandbox(functions(readSource(USERSCRIPT_PATH), [
    "getKeyboardEventHotkey", "isModifierOnlyKey", "normalizeHotkeyKey", "normalizeHotkey",
  ]), {});
  assert.equal(api.getKeyboardEventHotkey({ key: " ", ctrlKey: true }), "Ctrl+Space");
  assert.equal(api.normalizeHotkeyKey("constructor"), "constructor");
  assert.equal(api.normalizeHotkeyKey("__proto__"), "__proto__");
});

function shortcutFixture(hotkey) {
  const source = readSource(USERSCRIPT_PATH);
  const { api, inputs, store, writes } = settingsFixture(source);
  runInSandbox(functions(source, [
    "bindPlatformHotkeyInput", "captureOpedSkipHotkeyInput", "setOpedSkipHotkeyInputValue",
    "getKeyboardEventHotkey", "isModifierOnlyKey", "normalizeHotkeyKey", "normalizeHotkey", "formatHotkey",
    "isCapturingOpedSkipHotkey", "isEditableTarget", "handleOpedSkipHotkey",
  ]), api);
  const input = inputs["oped-skip-hotkey"];
  const settings = api.document.getElementById("settings");
  const key = api.STORAGE.opedSkipHotkey;
  store.set(key, hotkey);
  api.state.opedSkipHotkey = hotkey;
  api.bindPlatformHotkeyInput(settings);
  api.settingsDialogSnapshots.delete(settings);
  api.getSettingsDialogSnapshot(settings);
  let skips = 0;
  api.shouldShowOpedSkipButton = () => true;
  api.skipOpedForActiveVideo = () => { skips++; };
  return { api, input, store, key, writes, skips: () => skips };
}

function shortcutEvent(key, properties = {}) {
  return {
    key, target: {}, defaultPrevented: false, stopped: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.stopped = true; },
    ...properties,
  };
}

test("userscript: Tab navigation leaves the recorded shortcut intact", async () => {
  const { api, input, store, key, writes } = shortcutFixture("Ctrl+Shift+L");
  for (const shiftKey of [false, true]) {
    const event = shortcutEvent("Tab", { shiftKey, currentTarget: input, target: input });
    input.keydown(event);
    assert.equal(event.defaultPrevented || event.stopped, false);
    assert.equal(input.dataset.hotkey, "Ctrl+Shift+L");
  }
  await api.closeSettings();
  assert.equal(store.get(key), "Ctrl+Shift+L");
  assert.ok(!writes.includes(key));
});

test("userscript: a previously stored Tab shortcut cannot trap focus or skip playback", async () => {
  for (const shiftKey of [false, true]) {
    const stored = shiftKey ? "Shift+Tab" : "Tab";
    const { api, skips, store, key, writes } = shortcutFixture(stored);
    await api.closeSettings();
    const event = shortcutEvent("Tab", { shiftKey });
    api.handleOpedSkipHotkey(event);
    assert.equal(event.defaultPrevented || event.stopped, false);
    assert.equal(skips(), 0);
    assert.equal(store.get(key), stored);
    assert.ok(!writes.includes(key));
  }
});

test("userscript: Enter and Space activate the focused control even when bound to skip", async () => {
  for (const key of ["Enter", " "]) {
    const { api, skips } = shortcutFixture(key === " " ? "Space" : key);
    await api.closeSettings();
    const button = { closest: selector => selector.includes("button") ? button : null };
    const host = { closest: () => null };
    for (const event of [
      shortcutEvent(key, { target: button }),
      shortcutEvent(key, { target: host, composedPath: () => [button, host, {}] }),
    ]) {
      api.handleOpedSkipHotkey(event);
      assert.equal(event.defaultPrevented || event.stopped, false);
      assert.equal(skips(), 0);
    }
    api.handleOpedSkipHotkey(shortcutEvent(key, { target: host }));
    assert.equal(skips(), 1);
  }
});

test("userscript: typing inside a shadow editor or composing text does not trigger a shortcut", async () => {
  const { api, input, store, key, skips } = shortcutFixture("Ctrl+Shift+L");
  input.keydown(shortcutEvent("Process", { keyCode: 229, currentTarget: input, target: input }));
  assert.equal(input.dataset.hotkey, "Ctrl+Shift+L");
  input.keydown(shortcutEvent("k", { currentTarget: input, target: input }));
  await api.closeSettings();
  assert.equal(store.get(key), "K");

  const editor = { closest: selector => selector.includes("textarea") ? editor : null };
  const host = { closest: () => null };
  for (const event of [
    shortcutEvent("k", { target: editor }),
    shortcutEvent("k", { target: host, composedPath: () => [editor, {}, host] }),
    shortcutEvent("k", { isComposing: true }),
    shortcutEvent("k", { keyCode: 229 }),
  ]) {
    api.handleOpedSkipHotkey(event);
    assert.equal(event.defaultPrevented || event.stopped, false);
    assert.equal(skips(), 0);
  }
  api.handleOpedSkipHotkey(shortcutEvent("k", { target: host, composedPath: () => [host] }));
  assert.equal(skips(), 1);
});

for (const [label, path] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(path);

  test(label + ": resuming a duration edit during a slow close keeps the new draft open", async () => {
    for (const time of [true, false]) for (const queued of [false, true]) {
      const { api, store, offset, inputs, arrive } = waitingOwnerFixture(source);
      offset.addEventListener = (type, listener) => { offset[type] = listener; };
      api.bindSettingsAutoSave(api.document.getElementById("settings"));
      arrive("42");
      const input = time ? offset : inputs["oped-skip-seconds"];
      const current = () => time ? JSON.parse(store.get(api.STORAGE.longVideoEpisodeOffsets))["mid:42"]
        : Number(store.get(api.STORAGE.opedSkipSeconds));
      const { waiting, release } = holdSettingsLock(api);
      if (queued) {
        inputs["character-strip"].checked = false;
        inputs["character-strip"].change();
        await waiting;
      }
      api.document.activeElement = input;
      input.value = time ? "13" : "82";
      input.input();
      const closing = api.closeSettings();
      if (!queued) await waiting;
      input.value = time ? "4" : "7";
      input.input();
      release();
      await closing;
      assert.equal(current(), time ? 780 : 82);
      assert.equal(api.state.settingsOpen, true);
      assert.equal(input.value, time ? "4" : "7");
      input.value = time ? "4:30" : "71";
      input.input();
      await api.closeSettings();
      assert.equal(current(), time ? 270 : 71);
      assert.equal(api.state.settingsOpen, false);
    }
  });

  test(label + ": a queued close keeps explicit durations but cannot replay unchanged text over a peer", async () => {
    for (const time of [true, false]) for (const mode of ["unchanged", "queued", "saving", "invalid", "changed"]) {
      const { api, inputs, store, offset, writes, arrive } = waitingOwnerFixture(source);
      offset.addEventListener = (type, listener) => { offset[type] = listener; };
      offset.reportValidity = noop;
      api.bindSettingsAutoSave(api.document.getElementById("settings"));
      arrive("42");
      runInSandbox(functions(source, ["syncLongVideoSettingsDraft", "syncOpedSkipFromStorage"]), api);
      const key = api.STORAGE[time ? "longVideoEpisodeOffsets" : "opedSkipSeconds"];
      const current = () => time ? JSON.parse(store.get(key))["mid:42"] : Number(store.get(key));
      api.getLongVideoOffsetSeconds = current;
      const input = time ? offset : inputs["oped-skip-seconds"];
      const { waiting, release } = holdSettingsLock(api);
      if (mode !== "saving") {
        inputs["character-strip"].checked = false;
        inputs["character-strip"].change();
        await waiting;
      }
      api.document.activeElement = input;
      const enter = value => { input.value = value; input.input(); };
      if (mode !== "unchanged") enter(time ? "13" : "82");
      const restore = mode === "queued" || mode === "saving";
      if (restore) {
        input.change();
        if (mode === "saving") await waiting;
        enter(time ? "2" : "85");
      }
      const closing = api.closeSettings();
      if (mode === "unchanged") {
        if (time) {
          store.set(key, '{"mid:42":840}');
          api.syncLongVideoSettingsDraft();
        } else {
          store.set(key, "54");
          api.syncOpedSkipFromStorage(key, "54");
        }
      }
      if (mode === "invalid" || mode === "changed") {
        enter(mode === "invalid" ? (time ? "4:" : "") : (time ? "4:30" : "67"));
        api.document.activeElement = null;
        input.change();
        input.blur();
      } else enter("4");
      release();
      await closing;
      await api.settingsPersistQueue;
      assert.equal(api.state.settingsOpen, true);
      if (mode === "unchanged") {
        assert.equal(current(), time ? 840 : 54);
        assert.equal(writes.includes(key), false);
      } else if (restore) assert.equal(current(), time ? 120 : 85, mode);
      else if (mode === "invalid") assert.equal(current(), time ? 780 : 82);
      else assert.equal(current(), time ? 270 : 67);
    }
  });

  test(label + ": clearing or undoing the skip duration follows the latest peer value on blur", async () => {
    for (const clear of [true, false]) {
      const { api, inputs, store, writes } = settingsFixture(source);
      runInSandbox(functions(source, ["syncOpedSkipFromStorage"]), api);
      const input = inputs["oped-skip-seconds"];
      const key = api.STORAGE.opedSkipSeconds;
      api.document.activeElement = input;
      input.value = clear ? "" : "6";
      store.set(key, "54");
      api.syncOpedSkipFromStorage(key, "54");
      assert.equal(input.value, clear ? "" : "6");
      if (clear) input.change();
      else input.value = "85"; // undo without a change event
      api.document.activeElement = null;
      input.blur();
      assert.equal(await api.settingsPersistQueue, true);
      assert.equal(input.value, "54");
      await api.closeSettings();
      assert.equal(writes.includes(key), false);
      assert.equal(store.get(key), "54");
    }
  });

  test(label + ": older saves leave partially typed durations alone until a change or close", async () => {
    for (const field of ["longVideoEpisodeOffsets", "opedSkipSeconds"]) {
      for (const action of ["blur", "change", "close", "queued", "superseded"]) {
        const { api, inputs, store, writes, offset, arrive } = waitingOwnerFixture(source);
        offset.addEventListener = (type, listener) => { offset[type] = listener; };
        offset.reportValidity = noop;
        const dialog = api.document.getElementById("settings");
        api.bindSettingsAutoSave(dialog);
        arrive("42");
        runInSandbox(functions(source, ["syncLongVideoSettingsDraft", "syncOpedSkipFromStorage"]), api);
        const key = api.STORAGE[field];
        const time = field === "longVideoEpisodeOffsets";
        const input = time ? offset : inputs["oped-skip-seconds"];
        const current = () => time ? JSON.parse(store.get(key))["mid:42"] : Number(store.get(key));
        api.getLongVideoOffsetSeconds = current;
        const { waiting, release } = holdSettingsLock(api);
        inputs["character-strip"].checked = false;
        inputs["character-strip"].change();
        await waiting;
        inputs["oped-skip-enabled"].checked = false;
        inputs["oped-skip-enabled"].change();

        const queued = action === "queued" || action === "superseded";
        if (queued) {
          if (action === "superseded") {
            input.value = time ? "8" : "75";
            input.change();
          }
          input.value = time ? "9:00" : "76";
          input.change();
          input.blur();
        }
        // A different tab commits during the wait. The user is still typing
        // in the focused control, possibly after a previous committed edit.
        api.document.activeElement = input;
        input.value = time ? "1" : "6";
        if (time) {
          store.set(key, '{"mid:42":840,"mid:99":300}');
          api.syncLongVideoSettingsDraft();
        } else {
          store.set(key, "54");
          api.syncOpedSkipFromStorage(key, "54");
        }
        release();
        assert.equal(await api.settingsPersistQueue, true);
        const saved = queued ? (time ? 540 : 76) : (time ? 840 : 54);
        assert.equal(current(), saved, field + " " + action);
        assert.equal(input.value, time ? "1" : "6");
        assert.equal(writes.filter(item => item === key).length, Number(queued));

        if (action === "blur") {
          input.value = time ? "12:" : "";
          api.document.activeElement = null;
          input.change();
          input.blur();
        } else {
          input.value = time ? "12:00" : "68";
          if (action !== "close") {
            input.change(); // Enter can commit while the control still has focus.
            assert.equal(await api.settingsPersistQueue, true);
            assert.equal(current(), time ? 720 : 68);
          }
        }
        await api.closeSettings();
        assert.equal(current(), action === "blur" ? saved : (time ? 720 : 68));
        assert.equal(api.state.settingsOpen, false);
        if (time) assert.equal(JSON.parse(store.get(key))["mid:99"], 300);
      }
    }
  });
}
