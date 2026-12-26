"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");
const names = ["getPendingPanelProgressWrite", "capturePanelInputDrafts", "restorePanelInputDrafts", "bindPanelInputDrafts", "isPanelInputDraftContextCurrent"];
for (const name of names) assert.equal(extractFunction(readSource(USERSCRIPT_PATH), name), extractFunction(readSource(EXTENSION_PATH), name));
function input(value, defaultValue = "", options = {}) {
  return { value, defaultValue, selectionStart: 1, selectionEnd: 2, focusCalls: 0, selectionCalls: [],
    focus(options) { this.focusCalls += 1; this.focusOptions = options; },
    setSelectionRange(start, end) { this.selectionCalls.push([start, end]); }, ...options };
}
function load(file) {
  const sandbox = { state: { pageKey: "A", subjectId: 101, token: "token-a" }, routeRefreshSeq: 1,
    location: { href: "https://www.bilibili.com/video/BV1A" }, document: { activeElement: null }, panelInputDraftContexts: new WeakMap(), collapsedPanelDrafts: new WeakMap() };
  runInSandbox(names.map((name) => extractFunction(readSource(file), name)).join("\n"), sandbox);
  sandbox.panel = (inputs) => {
    const panel = { querySelector: (selector) => inputs[/data-role='([^']+)'/.exec(selector)?.[1]] || null };
    sandbox.bindPanelInputDrafts(panel);
    return panel;
  };
  return sandbox;
}
for (const file of [USERSCRIPT_PATH, EXTENSION_PATH]) {
  const api = load(file);
  // Untouched progress follows server changes, including while it has focus.
  for (const focused of [false, true]) {
    const old = input("0", "0"), oldPanel = api.panel({ progress: old });
    api.document.activeElement = focused ? old : null;
    const drafts = api.capturePanelInputDrafts(oldPanel), fresh = input("1", "1");
    api.restorePanelInputDrafts(api.panel({ progress: fresh }), drafts);
    assert.equal(fresh.value, "1");
    assert.equal(fresh.focusCalls, focused ? 1 : 0);
  }
  // Genuine edits survive multiple rebuilds, including blurred and empty drafts.
  for (const value of ["3", ""]) {
    api.document.activeElement = null;
    const drafts = api.capturePanelInputDrafts(api.panel({ progress: input(value, "1") }));
    const fresh = input("2", "2"), freshPanel = api.panel({ progress: fresh });
    api.restorePanelInputDrafts(freshPanel, drafts);
    assert.equal(fresh.value, value);
    assert.equal(fresh.focusCalls, 0);
    const next = input("2", "2");
    api.restorePanelInputDrafts(api.panel({ progress: next }), api.capturePanelInputDrafts(freshPanel));
    assert.equal(next.value, value);
  }
  // A saved edit stops being dirty once the server has caught up.
  const typedPanel = api.panel({ progress: input("3", "1") });
  const saved = input("3", "3"), savedPanel = api.panel({ progress: saved });
  api.restorePanelInputDrafts(savedPanel, api.capturePanelInputDrafts(typedPanel));
  assert.equal(api.capturePanelInputDrafts(savedPanel).length, 0);
  const search = input("药屋少女", "", { selectionStart: 2, selectionEnd: 4 });
  api.document.activeElement = search;
  const searchDrafts = api.capturePanelInputDrafts(api.panel({ "search-keyword": search }));
  const freshSearch = input("");
  api.restorePanelInputDrafts(api.panel({ "search-keyword": freshSearch }), searchDrafts);
  assert.equal(freshSearch.value, "药屋少女");
  assert.equal(freshSearch.focusOptions.preventScroll, true);
  assert.deepEqual(freshSearch.selectionCalls, [[2, 4]]);
  // Number inputs may lack selection support, or throw if it is invoked.
  for (const setSelectionRange of [undefined, () => { throw new Error("unsupported"); }]) {
    const old = input("12", "0"); api.document.activeElement = old;
    const drafts = api.capturePanelInputDrafts(api.panel({ progress: old }));
    const fresh = input("0", "0", { setSelectionRange });
    assert.doesNotThrow(() => api.restorePanelInputDrafts(api.panel({ progress: fresh }), drafts));
    assert.equal(fresh.value, "12"); assert.equal(fresh.focusCalls, 1);
  }
  // Old DOM cannot become a draft for a different route, subject or account.
  for (const change of [
    (s) => { s.state.pageKey = "B"; }, (s) => { s.routeRefreshSeq += 1; },
    (s) => { s.location.href += "?p=2"; }, (s) => { s.state.subjectId = 202; }, (s) => { s.state.token = "token-b"; },
  ]) {
    const scoped = load(file);
    const oldPanel = scoped.panel({ progress: input("9", "0"), "search-keyword": input("old", "") });
    const drafts = scoped.capturePanelInputDrafts(oldPanel); assert.equal(drafts.length, 2);
    change(scoped);
    assert.equal(scoped.capturePanelInputDrafts(oldPanel).length, 0);
    const fresh = input("1", "1");
    scoped.restorePanelInputDrafts(scoped.panel({ progress: fresh }), drafts);
    assert.equal(fresh.value, "1");
  }
  assert.equal(api.capturePanelInputDrafts(null).length, 0);
  assert.equal(api.capturePanelInputDrafts({}).length, 0);
  assert.doesNotThrow(() => api.restorePanelInputDrafts(null, searchDrafts));
  assert.doesNotThrow(() => api.restorePanelInputDrafts({}, []));
  assert.doesNotThrow(() => api.restorePanelInputDrafts(api.panel({}), searchDrafts));
  const source = readSource(file);
  assert.match(extractFunction(source, "bindPanelEvents"), /bindPanelInputDrafts\(panel\)/);
  const render = extractFunction(source, "render");
  assert.equal((render.match(/capturePanelInputDrafts\(/g) || []).length, 1);
  assert.equal((render.match(/restorePanelInputDrafts\(/g) || []).length, 3);
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  for (const [role, original, edited, standalone] of [
    ["progress", "2", "1", false], ["search-keyword", "", "待搜索的番名", true], ["search-keyword", "自动推荐", "", false],
  ]) {
    test(label + ": collapsing and expanding retains a " + (standalone ? "standalone " : "") + role + " edit only on the same panel", () => {
      for (const change of ["none", "route", "subject", "account", "replacement"]) {
        const api = load(file);
        const fields = { [role]: input(edited, original) };
        let panel = api.panel(fields);
        api.document.activeElement = fields[role];
        function render(collapsed, value) {
          api.state.panelCollapsed = !standalone && collapsed;
          api.state.standaloneSearchExpanded = standalone && !collapsed;
          const drafts = api.capturePanelInputDrafts(panel);
          fields[role] = collapsed ? null : input(value, value);
          api.bindPanelInputDrafts(panel);
          api.restorePanelInputDrafts(panel, drafts, standalone);
        }
        render(true);
        render(true); // asynchronous update while the field is unmounted
        if (change === "route") api.routeRefreshSeq++;
        if (change === "subject") api.state.subjectId = 202;
        if (change === "account") api.state.accountVersion = 2;
        if (change === "replacement") panel = api.panel(fields);
        render(false, original);
        assert.equal(fields[role].value, change === "none" ? edited : original, change);
        assert.equal(fields[role].focusCalls, 0, "expanding must not steal focus");
        fields[role].value = original;
        render(true);
        render(false, "updated");
        assert.equal(fields[role].value, "updated", "a consumed edit cannot override a later server value");
      }
    });
  }
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  for (const mode of ["search", "standalone", "progress"]) {
    const standalone = mode === "standalone";
    test(label + ": a late render keeps current " + mode + " controls mounted during an edit", () => {
      const api = load(file);
      const progress = mode === "progress";
      const field = progress ? input("2", "0") : input("新作donghua", "新作");
      const panel = api.panel({ [progress ? "progress" : "search-keyword"]: field });
      api.state.standaloneSearchExpanded = true;
      api.document.activeElement = progress ? null : field;
      api.document.getElementById = () => panel;
      const preserve = [];
      Object.assign(api, {
        PANEL_ID: "panel", SCRIPT_VERSION: "test", BGM_WEB_BASE: "https://bgm.tv",
        shouldRenderFullPanel: () => !standalone, getProgressInfo: () => ({ summary: "" }),
        updatePanelHtml: (_panel, _html, keep) => preserve.push(keep),
        bindPanelEvents: () => api.bindPanelInputDrafts(panel),
      });
      for (const name of [
        "hideEpisodeTooltip", "updateCurrentWhitelistLabel", "syncSettingsDialog", "removeSubjectInfoPanel",
        "removeCharacterStrip", "getNonMainPreviewKeyword", "renderStandaloneSearchPanel", "layoutPanelWithoutOwningBiliDom",
        "refreshOpedSkipButton", "isPanelLoadActive", "escapeHtml", "renderPanelProgressSlot", "renderSearchOrSubject",
        "renderCollectionMappingHint", "renderFooterLinks", "syncSubjectInfoPanel", "syncCharacterStrip", "getInlineAutoPreviewKeyword",
      ]) api[name] = () => "";
      runInSandbox(extractFunction(readSource(file), "render"), api);
      api.render();
      assert.deepEqual(preserve, [true], "a rebuild can lose a save click or commit unfinished pinyin");
      assert.equal(field.focusCalls, 0);
      assert.deepEqual(field.selectionCalls, []);
      api.routeRefreshSeq++;
      api.render();
      assert.deepEqual(preserve, [true, false], "a new route may replace the input");
      assert.equal(field.value, progress ? "0" : "新作");
    });
  }

  test(label + ": removing a retry notice never detaches the active search row", () => {
    const api = load(file);
    runInSandbox(extractFunction(readSource(file), "reconcilePanelChildren"), api);
    api.document.activeElement = input("新作donghua");
    const nodes = [];
    function element(className) {
      return {
        nodeType: 1, nodeName: "DIV", getAttribute: (name) => name === "class" ? className : null,
        get nextSibling() { return nodes[nodes.indexOf(this) + 1] || null; },
        isEqualNode: (other) => className === other.getAttribute("class"),
        contains: (field) => className === "biligumi-row" && field === api.document.activeElement,
        remove() { nodes.splice(nodes.indexOf(this), 1); },
      };
    }
    const row = element("biligumi-row");
    nodes.push(element("biligumi-notice"), row);
    const parent = {
      get firstChild() { return nodes[0]; },
      insertBefore(node, before) {
        assert.notEqual(node, row, "insertBefore detaches even a reused row and ends the IME session");
        node.remove();
        nodes.splice(before ? nodes.indexOf(before) : nodes.length, 0, node);
      },
    };
    api.reconcilePanelChildren(parent, { childNodes: [element("biligumi-row")] });
    assert.deepEqual(nodes, [row]);
  });
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  test(label + ": an explicit count survives a passive refresh only during the edit or its handoff to Update", () => {
    for (const mode of ["typing", "button", "automatic", "untouched", "untrusted", "blur", "refocus", "left button", "sent", "account", "rebind"]) {
      const api = load(file);
      api.state.accountVersion = 1;
      const listeners = {};
      const field = input("0", "0", { addEventListener(type, callback) { listeners[type] = callback; } });
      const update = { addEventListener(type, callback) { listeners["button-" + type] = callback; } };
      const panel = api.panel({ progress: field });
      const query = panel.querySelector;
      panel.querySelector = selector => selector.includes("save-progress") ? update : query(selector);
      api.document.activeElement = field;
      if (mode !== "untouched") listeners.input({ isTrusted: mode !== "untrusted" });
      if (["button", "automatic", "left button", "sent", "blur", "refocus"].includes(mode)) {
        const target = mode === "blur" || mode === "refocus" ? null : update;
        listeners.blur({ relatedTarget: target });
        api.document.activeElement = mode === "refocus" ? field : target;
        if (mode === "left button") {
          listeners["button-blur"]();
          api.document.activeElement = field;
        }
      }
      if (mode === "sent") api.state.manualProgressWrites = new Map([["1:101", { latest: {} }]]);
      if (mode === "automatic") api.state.autoEpisodeSyncing = {};
      if (mode === "account") api.state.accountVersion = 2;
      if (mode === "rebind") api.state.subjectId = 202;
      const interim = api.capturePanelInputDrafts(panel);
      api.bindPanelInputDrafts(panel);
      api.restorePanelInputDrafts(panel, interim);
      const current = input("1", "1");
      api.restorePanelInputDrafts(api.panel({ progress: current }), api.capturePanelInputDrafts(panel));
      assert.equal(current.value, ["typing", "button", "automatic"].includes(mode) ? "0" : "1", mode);
    }
  });

  test(label + ": an edit back to the old count survives an outstanding progress save", () => {
    for (const mode of ["manual", "automatic", "untrusted"]) {
      const api = load(file);
      api.state.accountVersion = 1;
      api.state.manualProgressWrites = new Map();
      if (mode === "automatic") api.state.autoEpisodeSyncing = {};
      else api.state.manualProgressWrites.set("1:101", { latest: {} });
      const listeners = {};
      const field = input("0", "2", { addEventListener(type, fn) { listeners[type] = fn; } });
      const panel = api.panel({ progress: field });
      field.value = "2";
      listeners.input?.({ isTrusted: mode !== "untrusted" });
      // Another render may precede the save response.
      const interim = input("2", "2"), interimPanel = api.panel({ progress: interim });
      api.restorePanelInputDrafts(interimPanel, api.capturePanelInputDrafts(panel));
      const saved = input("0", "0"), savedPanel = api.panel({ progress: saved });
      api.restorePanelInputDrafts(savedPanel, api.capturePanelInputDrafts(interimPanel));
      assert.equal(saved.value, mode !== "untrusted" ? "2" : "0");
      api.state.autoEpisodeSyncing = false;
      api.state.manualProgressWrites.clear();
      const current = input("1", "1");
      api.restorePanelInputDrafts(api.panel({ progress: current }), api.capturePanelInputDrafts(interimPanel));
      assert.equal(current.value, "1", "an old write cannot make fresh server counts look edited");
    }
  });
}
