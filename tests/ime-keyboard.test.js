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
    state: {}, SETTINGS_ID: "settings", PANEL_ID: "panel", API_RELAY_ID: "relay", DANMAKU_FAVORITES_OVERLAY_ID: "favorites",
    document: { getElementById: (id) => ({ panel, relay: {} })[id] },
    handleModalPointerDown() {}, handleModalPointerUp() {}, bindPlatformHotkeyInput() {},
    bindSettingsAutoSave() {}, trapSettingsInlineConfirmFocus: () => false,
    render() {}, removeModal: () => actions.push("close"),
    closeSettings: () => actions.push("settings"),
    settleInlineConfirm: (value) => actions.push(value),
    settleBgmApiRelayPrompt: (choice) => actions.push(choice),
    searchSubjects: async () => actions.push("search"), showError: assert.fail,
  };
  runInSandbox(["bindModalEvents", "closeCollectionEditor", "handlePanelKeydown", "handleBgmApiRelayKeydown", "isBehindDialog"]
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
  for (const dialog of ["settings", "favorites"]) {
    test(label + ": late panel and relay prompts leave focus and Escape with " + dialog, () => {
      const { api, wrapper, actions, key } = keyboard(source);
      const focus = () => actions.push("focus");
      const panel = { contains: () => true, querySelectorAll: () => [{ focus }], querySelector: () => ({ focus }) };
      const relay = { querySelector: () => ({ focus }) };
      const modal = { contains: node => node === modal };
      const roots = { panel, relay, [dialog]: modal };
      api.document.getElementById = id => roots[id];
      api.state.inlineConfirm = { context: "panel" };
      api.state.apiRelayPrompt = {};
      runInSandbox(["focusInlineConfirmButton", "mountBgmApiRelayPrompt"]
        .map(name => extractFunction(source, name)).join("\n"), api);
      api.focusInlineConfirmButton();
      api.state.inlineConfirm.collectionProposal = { startConfirmed: false };
      api.focusInlineConfirmButton();
      api.mountBgmApiRelayPrompt();
      key(api.handleBgmApiRelayKeydown, "Escape", { target: modal });
      if (dialog === "settings") {
        api.state.settingsOpen = true;
        key(api.handlePanelKeydown, "Escape", { target: {} });
        key(api.handlePanelKeydown, "Enter");
        key(wrapper.keydown, "Escape");
        assert.deepEqual(actions.splice(0), ["stop", "settings"]);
      }
      assert.deepEqual(actions, []);
      delete roots[dialog];
      api.focusInlineConfirmButton();
      api.mountBgmApiRelayPrompt();
      key(api.handleBgmApiRelayKeydown, "Escape", { target: relay });
      assert.deepEqual(actions, ["focus", "focus", "prevent", "stop", "cancel"]);
    });
  }

  test(label + ": the collection editor's own relay prompt remains accessible", () => {
    const { api, actions, key } = keyboard(source);
    const button = { focus: () => actions.push("focus") };
    const relay = { querySelector: () => button };
    const settings = { contains: node => node === relay || node === button };
    api.document.getElementById = id => ({ settings, relay })[id];
    api.state.apiRelayPrompt = {};
    api.state.collectionEditorOpen = true;
    runInSandbox(extractFunction(source, "mountBgmApiRelayPrompt"), api);
    api.mountBgmApiRelayPrompt();
    key(api.handleBgmApiRelayKeydown, "Escape", { target: relay });
    assert.deepEqual(actions, ["focus", "prevent", "stop", "cancel"]);
  });

  test(label + ": one Escape dismisses only the focused prompt", () => {
    const { api, actions } = keyboard(source);
    const relay = { contains: node => node === relay };
    api.document.getElementById = id => id === "relay" ? relay : null;
    api.state.apiRelayPrompt = {};
    api.state.inlineConfirm = { context: "panel" };
    for (const target of [relay, {}]) {
      const event = {
        key: "Escape", isTrusted: true, target, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {},
      };
      api.handlePanelKeydown(event);
      api.handleBgmApiRelayKeydown(event);
      assert.deepEqual(actions.splice(0), [target === relay ? "cancel" : false]);
    }
  });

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
