"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");

function keyboard(source) {
  const actions = [];
  const input = { closest: (selector) => selector.includes("search-keyword") ? input : null };
  const panel = { contains: (target) => target === input };
  const wrapper = {
    querySelector: () => null,
    addEventListener(type, callback) { this[type] = callback; },
  };
  const api = {
    state: {}, SETTINGS_ID: "settings", PANEL_ID: "panel", API_RELAY_ID: "relay",
    document: { getElementById: (id) => ({ panel, relay: {} })[id] },
    handleModalPointerDown() {}, handleModalPointerUp() {}, bindPlatformHotkeyInput() {},
    bindSettingsAutoSave() {}, trapSettingsInlineConfirmFocus: () => false,
    render() {}, removeModal: () => actions.push("close"),
    closeSettings: () => actions.push("settings"),
    settleInlineConfirm: (value) => actions.push(value),
    settleBgmApiRelayPrompt: (choice) => actions.push(choice),
    searchSubjects: async () => actions.push("search"), showError: assert.fail,
  };
  runInSandbox(["bindModalEvents", "closeCollectionEditor", "handlePanelKeydown", "handleBgmApiRelayKeydown"]
    .map((name) => extractFunction(source, name)).join("\n"), api);
  api.bindModalEvents(wrapper);
  const key = (handler, name, flags = {}) => handler({
    key: name, isTrusted: true, target: input, ...flags,
    preventDefault() { actions.push("prevent"); },
    stopPropagation() { actions.push("stop"); },
  });
  return { api, wrapper, actions, key };
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(file);
  for (const flags of [{ isComposing: true }, { isComposing: false, keyCode: 229 }]) {
    test(label + ": Escape keeps the collection draft during IME input " + JSON.stringify(flags), () => {
      const { api, wrapper, actions, key } = keyboard(source);
      const draft = {};
      Object.assign(api.state, { collectionEditorOpen: true, collectionEditorContext: draft });
      key(wrapper.keydown, "Escape", flags);
      assert.equal(api.state.collectionEditorOpen, true);
      assert.equal(api.state.collectionEditorContext, draft);
      assert.deepEqual(actions, []);
      key(wrapper.keydown, "Escape");
      assert.equal(api.state.collectionEditorOpen, false);
      assert.deepEqual(actions, ["stop", "close"]);
    });

    test(label + ": IME keys leave pending prompts and search untouched " + JSON.stringify(flags), () => {
      const { api, wrapper, actions, key } = keyboard(source);
      api.state.inlineConfirm = { context: "settings" };
      key(wrapper.keydown, "Escape", flags);
      api.state.inlineConfirm = { context: "panel" };
      key(api.handlePanelKeydown, "Escape", flags);
      key(api.handleBgmApiRelayKeydown, "Escape", flags);
      key(api.handlePanelKeydown, "Enter", flags);
      assert.deepEqual(actions, []);
      key(api.handlePanelKeydown, "Escape");
      key(api.handleBgmApiRelayKeydown, "Escape");
      key(api.handlePanelKeydown, "Enter");
      assert.deepEqual(actions, ["prevent", "stop", false, "prevent", "stop", "cancel", "prevent", "stop", "search"]);
    });
  }
}
