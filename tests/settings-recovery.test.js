"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, extractObjectConstant, runInSandbox } = require("./_source");

const noop = () => {};
const functions = (source, names) => names.map(name =>
  extractFunction(source, name, { async: source.includes("  async function " + name + "(") })).join("\n");

function settingsFixture(source) {
  const inputs = {
    token: { value: "" }, whitelist: { value: "" }, "character-strip": { checked: true },
    "oped-skip-enabled": { checked: true }, "oped-skip-seconds": { value: "85" },
    "oped-skip-hotkey": { value: "", dataset: { hotkey: "" } },
    "auto-watch-threshold": { value: "80" }, "save-error": { hidden: true }, "save-message": {},
  };
  let root = {
    contains: () => true,
    querySelector: selector => selector === ".biligumi-settings-dialog" ? {} : inputs[/settings-([\w-]+)/.exec(selector)?.[1]] || null,
  };
  const errors = [];
  let reads = 0;
  const api = runInSandbox(functions(source, [
    "closeSettings", "isSettingsDialogOpen", "queueApplySettingsFromDialog", "applySettingsFromDialog",
    "showSettingsSaveError", "handlePanelClick", "getApiRelayAutoFallbackSetting", "getOpedSkipConfig",
    "normalizeAccessTokenInput", "isValidAccessToken", "getGlobalOpedSkipSeconds", "normalizeOpedSkipSeconds",
    "readSettingsHotkey", "getAutoWatchThreshold", "normalizeAutoWatchThreshold", "formatWhitelistForSettings",
    "parseWhitelistInput", "sanitizeWhitelistToken", "stripWhitelistComment", "getWhitelistComment",
    "pruneWhitelistLabels", "readJsonValueFresh", "tryParseJson", "parseStoredJsonForUpdate",
    "queueClearSavedAccessToken",
  ]), {
    document: { getElementById: id => id === "settings" ? root : null },
    SETTINGS_ID: "settings", PANEL_ID: "panel", API_RELAY_ID: "relay", STORAGE: extractObjectConstant(source, "STORAGE"),
    state: { settingsOpen: true, token: "A".repeat(40), whitelist: [], whitelistLabels: {}, characterStripEnabled: true,
      subjectInfoPanelEnabled: false, longVideoEpisodeGuessEnabled: false, opedSkipHotkey: "", opedSkipSeconds: 85,
      autoWatchThresholds: { scope: 80 }, opedSkips: { default: { enabled: true } } },
    BANGUMI_ACCESS_TOKEN_LENGTH: 40, getLongVideoSettingsContext: () => ({ ownerKey: "" }),
    parseTimecode: () => 0, normalizeLongVideoOffsetSeconds: () => 0, normalizeHotkey: String,
    getAutoWatchScopeKey: () => "scope", settingsPersistQueue: Promise.resolve(), withBindingsLock: run => run(),
    readValueFresh: async () => { reads++; return "{"; },
    removeModal: () => { root = null; }, settleInlineConfirm: noop, handlePlatformAction: noop, render: noop,
    showError: error => errors.push(error.message), shouldHandleModalAction: () => true, blockPanelEvent: noop,
  });
  return { api, inputs, errors, reads: () => reads };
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

test("userscript: keyboard space is capturable and alias lookup ignores the object prototype", () => {
  const api = runInSandbox(functions(readSource(USERSCRIPT_PATH), [
    "getKeyboardEventHotkey", "isModifierOnlyKey", "normalizeHotkeyKey", "normalizeHotkey",
  ]), {});
  assert.equal(api.getKeyboardEventHotkey({ key: " ", ctrlKey: true }), "Ctrl+Space");
  assert.equal(api.normalizeHotkeyKey("constructor"), "constructor");
  assert.equal(api.normalizeHotkeyKey("__proto__"), "__proto__");
});
