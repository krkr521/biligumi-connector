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
  test(label + ": danmaku favorites contain keyboard actions without closing on IME Escape", () => {
    const actions = [];
    const first = { focus: () => actions.push("first") };
    const last = { focus: () => actions.push("last") };
    const outside = {};
    const overlay = {
      contains: target => target !== outside, querySelectorAll: () => [first, last],
      querySelector: () => last,
    };
    const api = {
      DANMAKU_FAVORITES_OVERLAY_ID: "favorites", SETTINGS_ID: "settings",
      document: { getElementById: id => id === "favorites" ? overlay : null },
      closeDanmakuFavoritesDialog: () => actions.push("close"), hideDanmakuHoverBar() {},
    };
    runInSandbox(extractFunction(source, "handleDanmakuEnhancementKeydown"), api);
    const key = (target, key, extra) => api.handleDanmakuEnhancementKeydown({
      key, target, isTrusted: true, ...extra,
      preventDefault: () => actions.push("prevent"), stopPropagation() {}, stopImmediatePropagation() {},
    });
    key(last, "Escape", { isComposing: true });
    key(last, "Escape", { keyCode: 229 });
    key(last, "Escape", { isTrusted: false });
    key(first, "Tab");
    key(last, "Tab", { shiftKey: true });
    key(last, "Enter");
    assert.deepEqual(actions, []);
    key(last, "Tab");
    key(first, "Tab", { shiftKey: true });
    assert.deepEqual(actions, ["prevent", "first", "prevent", "last"]);
    actions.length = 0;
    key(outside, "Enter");
    key(outside, " ");
    key(last, "Escape");
    assert.deepEqual(actions, ["prevent", "last", "prevent", "last", "prevent", "close"]);
  });
  test(label + ": Tab wraps inside the modal without landing on hidden or unchecked controls", () => {
    const { api, wrapper, actions, key } = keyboard(source);
    const control = options => ({
      tabIndex: 0, getClientRects: () => [{}], focus() { api.document.activeElement = this; }, ...options,
    });
    const first = control({ type: "radio", checked: true });
    const last = control({ type: "button" });
    wrapper.querySelectorAll = () => [
      control({ getClientRects: () => [] }), control({ type: "radio", checked: false }),
      first, last, control({ tabIndex: -1 }),
    ];
    api.document.activeElement = wrapper;
    key(wrapper.keydown, "Tab", { shiftKey: true });
    assert.equal(api.document.activeElement, last);
    key(wrapper.keydown, "Tab");
    assert.equal(api.document.activeElement, first);
    key(wrapper.keydown, "Tab", { shiftKey: true });
    assert.equal(api.document.activeElement, last);
    actions.length = 0;
    key(wrapper.keydown, "Tab", { isComposing: true });
    key(wrapper.keydown, "Tab", { shiftKey: true });
    assert.deepEqual(actions, [], "IME and ordinary movement within the dialog remain native");
  });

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
