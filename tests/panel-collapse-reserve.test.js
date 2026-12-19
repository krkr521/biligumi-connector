"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  USERSCRIPT_PATH,
  EXTENSION_PATH,
  readSource,
  extractFunction,
  runInSandbox,
} = require("./_source");

function loadStabilizer(filePath) {
  const source = readSource(filePath);
  const functionSource = extractFunction(source, "stabilizePanelReserve");
  const sandbox = { window: {} };
  runInSandbox(`${functionSource}\n;globalThis.stabilizePanelReserve = stabilizePanelReserve;`, sandbox);
  return sandbox;
}

function panelWith(...classes) {
  const classNames = new Set(classes);
  return {
    classList: {
      contains(name) {
        return classNames.has(name);
      },
    },
  };
}

for (const [label, filePath] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const sandbox = loadStabilizer(filePath);
  const loadingPanel = panelWith("biligumi-panel-loading");
  const collapsedLoadingPanel = panelWith("biligumi-panel-loading", "biligumi-panel-collapsed");

  assert.equal(sandbox.stabilizePanelReserve(loadingPanel, 480), 480, `${label}: loading reserve starts at measured height`);
  assert.equal(sandbox.stabilizePanelReserve(loadingPanel, 72), 480, `${label}: expanded loading panel keeps its peak reserve`);
  assert.equal(sandbox.stabilizePanelReserve(collapsedLoadingPanel, 72), 72, `${label}: collapsed panel releases the old loading reserve`);
  assert.equal(sandbox.window.__biligumiStableReserve, 72, `${label}: collapsed measured height becomes the new reserve`);
}

assert.equal(
  extractFunction(readSource(EXTENSION_PATH), "stabilizePanelReserve"),
  extractFunction(readSource(USERSCRIPT_PATH), "stabilizePanelReserve"),
  "panel reserve stabilization must stay identical between userscript and extension",
);

function layoutHarness(source) {
  const callbacks = new Map();
  const sizes = new Map();
  class Observer {
    constructor(callback) { this.callback = callback; }
    observe(node) { this.node = node; callbacks.set(node, this.callback); }
    disconnect() { callbacks.delete(this.node); }
  }
  class SizeObserver {
    constructor(callback) { this.callback = callback; }
    observe(node) { this.node = node; sizes.set(node, this.callback); }
    disconnect() { sizes.delete(this.node); }
  }
  const api = {
    document: { body: {} }, panelLayoutReservation: null, MutationObserver: Observer, ResizeObserver: SizeObserver,
    window: { MutationObserver: Observer, ResizeObserver: SizeObserver, addEventListener() {}, requestAnimationFrame: fn => fn() },
    OFFICIAL_BANGUMI_EPISODE_LIST_SELECTOR: "#eplist_module", sizes,
    isBiliMusicOverlayMutation: () => false, repositions: 0,
    repositionPanel() { api.repositions++; },
    repaint(node, addedNodes = []) { callbacks.get(node)?.([{ target: node, addedNodes }]); },
  };
  runInSandbox(["watchPanelLayoutTarget", "reserveLayoutSpace", "clearReservedLayoutSpace", "bindViewportLayoutEvents"]
    .map(name => extractFunction(source, name)).join("\n"), api);
  api.bindViewportLayoutEvents();
  return api;
}

function anchor(margin, priority = "") {
  return { isConnected: true, style: {
    marginBottom: margin,
    getPropertyPriority() { return priority; },
    setProperty(name, value, nextPriority) {
      assert.equal(name, "margin-bottom");
      this.marginBottom = value;
      priority = nextPriority;
    },
  } };
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(file);
  test(label + ": a narrow sidebar that widens without a window resize can anchor the existing panel", () => {
    const api = layoutHarness(source);
    const panel = { style: {}, classList: { toggle() {} }, getBoundingClientRect: () => ({ height: 400 }) };
    const up = { ...anchor("8px"), getBoundingClientRect: () => ({ bottom: 120 }) };
    const column = { ...anchor("17px"), offsetWidth: 185, offsetHeight: 500, visibility: "visible",
      querySelector: () => ({ querySelector: () => up }), getBoundingClientRect: () => ({ left: 820, width: column.offsetWidth }) };
    api.document.getElementById = () => panel;
    api.document.querySelector = selector => selector === ".right-container" ? column : null;
    api.document.querySelectorAll = () => [column];
    api.window.getComputedStyle = node => node;
    Object.assign(api, {
      PANEL_ID: "panel", isVisible: () => true, hasOverlappingBiliMusicOverlay: () => false,
      findOfficialBangumiLayoutAnchor: () => null, stabilizePanelReserve: (_panel, value) => value,
    });
    runInSandbox(["findRightColumn", "layoutPanelWithoutOwningBiliDom"].map(name => extractFunction(source, name)).join("\n"), api);
    api.repositionPanel = api.layoutPanelWithoutOwningBiliDom;
    api.repositionPanel();
    for (let cycle = 0; cycle < 2; cycle++) {
      assert.equal(panel.style.position, "fixed");
      assert.equal(up.style.marginBottom, "8px");
      const resized = api.sizes.get(column);
      assert.equal(typeof resized, "function", "fixed layout should notice the sidebar widening");
      resized();
      assert.equal(api.sizes.get(column), resized, "the initial resize notification must not restart observation");
      column.offsetWidth = 350;
      resized();
      assert.equal(panel.style.position, "absolute");
      assert.equal(up.style.marginBottom, "424px");
      assert.equal(column.style.marginBottom, "17px");
      assert.equal(api.sizes.has(column), false);
      column.offsetWidth = 185;
      api.sizes.get(up)();
    }
    api.clearReservedLayoutSpace();
    assert.equal(api.sizes.size, 0);
    assert.equal(column.style.marginBottom, "17px");
  });
  test(label + ": a sidebar expanding after startup moves the panel without observing old anchors", () => {
    const api = layoutHarness(source);
    const first = anchor(""), second = anchor("");
    api.reserveLayoutSpace(first, 502);
    const resized = api.sizes.get(first);
    assert.equal(typeof resized, "function", "late list expansion needs a live size observer");
    resized();
    api.reserveLayoutSpace(first, 502);
    assert.equal(api.sizes.get(first), resized, "layout must not restart its own observer");
    api.reserveLayoutSpace(second, 502);
    assert.equal(api.sizes.has(first), false);
    resized();
    assert.equal(api.repositions, 1, "ignore a stale notification from the released anchor");
    api.clearReservedLayoutSpace();
    assert.equal(api.sizes.size, 0);
  });
  test(label + ": a list remounted after a separate removal frame exits fixed layout", () => {
    const api = layoutHarness(source);
    const branch = { nodeType: 1, matches: () => false, querySelector: () => null };
    api.repaint(api.document.body, [branch]);
    assert.equal(api.repositions, 0, "ordinary player mutations are unrelated");
    branch.querySelector = selector => selector.includes("#eplist_module") ? {} : null;
    api.repaint(api.document.body, [branch]);
    assert.equal(api.repositions, 1, "a delayed subtree contains the new episode list");
    api.reserveLayoutSpace(anchor(""), 502);
    api.repaint(api.document.body, [branch]);
    assert.equal(api.repositions, 1, "an existing anchor already tracks its own size");
  });
  test(label + ": a site redraw cannot silently remove an unchanged panel reservation", () => {
    const api = layoutHarness(source);
    const target = anchor("12px");
    api.reserveLayoutSpace(target, 502);
    api.repaint(target);
    assert.equal(api.repositions, 0, "the connector's own style update cannot queue another update");
    target.style.marginBottom = "18px";
    api.repaint(target);
    assert.equal(api.repositions, 1, "reposition without waiting for a scroll");
    api.reserveLayoutSpace(target, 502);
    assert.equal(target.style.marginBottom, "502px", "the list must remain below the panel");
    api.clearReservedLayoutSpace();
    assert.equal(target.style.marginBottom, "18px", "restore the latest site margin when switching to fixed layout");
    api.repaint(target);
    assert.equal(api.repositions, 1, "a released anchor is no longer observed");
  });
  test(label + ": replacing the sidebar anchor repositions the panel and releases only its own margin", () => {
    const api = layoutHarness(source);
    const first = anchor("12px", "important"), second = anchor("8px");
    api.reserveLayoutSpace(first, 502);
    api.reserveLayoutSpace(first, 72);
    first.isConnected = false;
    api.repaint(api.document.body);
    assert.equal(api.repositions, 1, "replace the anchor even after all scheduled layout checks have ended");
    api.reserveLayoutSpace(second, 72);
    assert.equal(first.style.marginBottom, "12px");
    assert.equal(first.style.getPropertyPriority("margin-bottom"), "important");
    assert.equal(second.style.marginBottom, "72px");
    second.style.marginBottom = "24px";
    api.clearReservedLayoutSpace();
    assert.equal(second.style.marginBottom, "24px", "never erase a newer style from the page");
  });
}
