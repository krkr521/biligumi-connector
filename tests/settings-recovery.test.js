"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, extractObjectConstant, runInSandbox } = require("./_source");

const noop = () => {};
const functions = (source, names) => names.map(name =>
  extractFunction(source, name, { async: source.includes("  async function " + name + "(") })).join("\n");

function settingsFixture(source, store = new Map()) {
  const STORAGE = extractObjectConstant(source, "STORAGE");
  if (!store.has(STORAGE.apiRelayAutoFallback)) store.set(STORAGE.apiRelayAutoFallback, "1");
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
    "persistDialogSettings", "writeSettingsValues", "writeValue", "hasAutomaticRelayConsent",
    "beginApiRelayRevocation", "syncApiRelayAutoFallbackFromStorage", "resetSettingsToDefaults",
    "showSettingsSaveError", "handlePanelClick", "getApiRelayAutoFallbackSetting", "getOpedSkipConfig",
    "normalizeAccessTokenInput", "isValidAccessToken", "getGlobalOpedSkipSeconds", "normalizeOpedSkipSeconds",
    "readSettingsHotkey", "getAutoWatchThreshold", "normalizeAutoWatchThreshold", "formatWhitelistForSettings",
    "parseWhitelistInput", "sanitizeWhitelistToken", "stripWhitelistComment", "getWhitelistComment",
    "normalizeWhitelistToken", "isSuspiciousWhitelistToken", "cleanOwnerName", "isSuspiciousOwnerName",
    "pruneWhitelistLabels", "readJsonValueFresh", "tryParseJson", "parseStoredJsonForUpdate",
    "queueClearSavedAccessToken",
  ]), {
    document: { getElementById: id => id === "settings" ? root : null },
    SETTINGS_ID: "settings", PANEL_ID: "panel", API_RELAY_ID: "relay", STORAGE,
    state: { settingsOpen: true, token: "A".repeat(40), whitelist: [], whitelistLabels: {}, characterStripEnabled: true,
      apiRelayAutoFallbackEnabled: relayEnabled, apiRelayRevocationPending: false,
      subjectInfoPanelEnabled: false, longVideoEpisodeGuessEnabled: false, opedSkipHotkey: "", opedSkipSeconds: 85,
      autoWatchThresholds: { scope: 80 }, opedSkips: { default: { enabled: true } } },
    BANGUMI_ACCESS_TOKEN_LENGTH: 40, getLongVideoSettingsContext: () => ({ ownerKey: "" }),
    parseTimecode: () => 0, normalizeLongVideoOffsetSeconds: () => 0, normalizeHotkey: String,
    getAutoWatchScopeKey: () => "scope", settingsPersistQueue: Promise.resolve(), withBindingsLock: run => run(),
    settingsDialogSnapshots: new WeakMap(), requestInlineConfirm: async () => true,
    readValueFresh: async key => { reads.push(key); return store.get(key) ?? "{"; },
    GM_setValue: write, GM_setValuesAsync: async values => Object.entries(values).forEach(([key, value]) => write(key, value)),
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
  return { api, inputs, errors, store, toggleRelay, reads: () => reads.length, writes };
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(file);
  test(label + ": unchanged settings close without touching corrupt storage", async () => {
    const { api, reads, errors } = settingsFixture(source);
    await api.closeSettings();
    assert.deepEqual(errors, []);
    assert.equal(reads(), 0);
    assert.equal(api.state.settingsOpen, false);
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

  test(label + ": queued clear skips the confirmation if the account changed before it ran", async () => {
    const { api } = settingsFixture(source);
    let prompts = 0;
    api.requestInlineConfirm = () => { prompts++; return false; };
    const queued = api.queueClearSavedAccessToken();
    api.state.token = "B".repeat(40);
    await queued;
    assert.equal(prompts, 0);
  });

  test(label + ": failed consecutive whitelist deletions can roll back after the sibling disappears", async () => {
    const rows = [], pending = [], input = {};
    const parent = {
      isConnected: true,
      insertBefore(row, sibling) {
        assert.ok(sibling === null || rows.includes(sibling), "insertBefore received a detached sibling");
        rows.splice(sibling ? rows.indexOf(sibling) : rows.length, 0, row);
        row.parentNode = parent;
      },
    };
    const settings = { querySelector: () => input, querySelectorAll: () => rows };
    const api = runInSandbox(functions(source, ["deleteWhitelistSettingItem", "syncSettingsWhitelistInput"]), {
      SETTINGS_ID: "settings", document: { getElementById: () => settings }, requestInlineConfirm: async () => true,
      queueApplySettingsFromDialog: () => new Promise(resolve => pending.push(resolve)),
    });
    for (const value of ["first", "second"]) rows.push({
      dataset: { value }, parentNode: parent, closest() { return this; },
      get nextSibling() { return rows[rows.indexOf(this) + 1] || null; },
      remove() { rows.splice(rows.indexOf(this), 1); this.parentNode = null; },
    });
    const [first, second] = rows.map(row => api.deleteWhitelistSettingItem(row));
    await new Promise(setImmediate);
    assert.equal(rows.length, 0);
    pending[0](false);
    await first;
    pending[1](false);
    await second;
    assert.equal(input.value, "first\nsecond");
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

test("userscript: keyboard space is capturable and alias lookup ignores the object prototype", () => {
  const api = runInSandbox(functions(readSource(USERSCRIPT_PATH), [
    "getKeyboardEventHotkey", "isModifierOnlyKey", "normalizeHotkeyKey", "normalizeHotkey",
  ]), {});
  assert.equal(api.getKeyboardEventHotkey({ key: " ", ctrlKey: true }), "Ctrl+Space");
  assert.equal(api.normalizeHotkeyKey("constructor"), "constructor");
  assert.equal(api.normalizeHotkeyKey("__proto__"), "__proto__");
});
