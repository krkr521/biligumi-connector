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
  class Observer {
    constructor(callback) { this.callback = callback; }
    observe(node) { this.node = node; callbacks.set(node, this.callback); }
    disconnect() { callbacks.delete(this.node); }
  }
  const api = {
    document: { body: {} }, panelLayoutReservation: null, MutationObserver: Observer,
    window: { MutationObserver: Observer, addEventListener() {}, requestAnimationFrame: fn => fn() },
    isBiliMusicOverlayMutation: () => false, repositions: 0,
    repositionPanel() { api.repositions++; },
    repaint(node) { callbacks.get(node)?.([{ target: node }]); },
  };
  runInSandbox(["reserveLayoutSpace", "clearReservedLayoutSpace", "bindViewportLayoutEvents"]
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
