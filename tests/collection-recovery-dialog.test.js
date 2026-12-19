"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");

for (const [label, file] of [
  ["userscript", USERSCRIPT_PATH],
  ["extension", EXTENSION_PATH],
]) {
  const src = readSource(file);
  test(label + ": keyboard clicks behind a dialog cannot replace its draft or write a rating", () => {
    const actions = [];
    const panel = { contains: target => target.inPanel };
    const dialog = { contains: target => target.inDialog };
    const relay = { contains: target => target.inRelay };
    const roots = { panel, dialog, relay };
    const api = runInSandbox(["handlePanelClick", "blockPanelEvent"].map(name => extractFunction(src, name)).join("\n"), {
      PANEL_ID: "panel", SETTINGS_ID: "dialog", API_RELAY_ID: "relay",
      document: { getElementById: id => roots[id] }, state: { collectionEditorOpen: true },
      shouldHandleModalAction: () => true, handlePlatformAction() {}, showError() {},
      openCollectionEditor: () => actions.push("edit"), openSettings: () => actions.push("settings"),
      rateSubject: async () => actions.push("rate"), closeCollectionEditor: () => actions.push("cancel"),
      settleInlineConfirm: accepted => actions.push(accepted), settleBgmApiRelayPrompt: answer => actions.push(answer),
    });
    const click = (action, location) => {
      const target = { ...location, dataset: { action }, closest() { return this; } };
      api.handlePanelClick({ isTrusted: true, detail: 0, target, preventDefault() {}, stopPropagation() {} });
    };
    click("edit-collection", { inPanel: true });
    click("settings", { inPanel: true });
    click("rate-star", { inPanel: true });
    click("use-api-relay", { inPanel: true, inRelay: true });
    assert.deepEqual(actions, []);
    click("retry-official-api", { inDialog: true, inRelay: true });
    click("collection-cancel", { inDialog: true });
    api.state.collectionEditorOpen = false;
    api.state.settingsOpen = true;
    click("settings", { inPanel: true });
    click("edit-collection", { inPanel: true });
    click("inline-confirm-accept", { inDialog: true, inPanel: true });
    click("inline-confirm-cancel", { inDialog: true });
    click("dismiss-api-relay", { inRelay: true });
    assert.deepEqual(actions, ["official", "cancel", true, false, "cancel"]);
    delete roots.dialog;
    api.state.settingsOpen = false;
    click("settings", { inPanel: true });
    assert.equal(actions.at(-1), "settings");
  });

  test(label + ": recovery actions belong to the open collection form, not the underlying panel", () => {
    const editor = { saving: true };
    let removed = 0;
    const slot = { innerHTML: "" };
    const host = {
      querySelector(sel) {
        return sel === "[data-role='collection-recovery']" ? slot : null;
      },
    };
    const state = { collectionEditorOpen: true, collectionEditorContext: editor, error: "" };
    const api = runInSandbox(
      ["syncSettingsDialog", "renderBgmApiRelayPrompt", "closeCollectionEditor"]
        .map((name) => extractFunction(src, name))
        .join("\n"),
      {
        state,
        API_RELAY_ID: "relay",
        SETTINGS_ID: "modal",
        document: { getElementById: () => host },
        renderBgmApiRetryNotice: () => "",
        escapeHtml: (x) => x.replace(/</g, "&lt;"),
        pruneBgmApiRelayPrompt: () => state.apiRelayPrompt,
        removeModal() {
          removed++;
        },
        render() {},
      },
    );
    state.apiRelayPrompt = { authenticated: true };
    api.syncSettingsDialog();
    assert.match(slot.innerHTML, /data-action="retry-official-api"/);
    assert.match(slot.innerHTML, /data-action="dismiss-api-relay"/);
    assert.match(slot.innerHTML, /Authorization/);
    assert.equal(api.renderBgmApiRelayPrompt(), "");
    api.closeCollectionEditor();
    assert.equal(removed, 0, "a backdrop click cannot discard a submission");
    state.apiRelayPrompt = null;
    editor.saving = false;
    state.error = "请求未完成 <markup>";
    api.syncSettingsDialog();
    assert.doesNotMatch(slot.innerHTML, /retry-official-api|<markup>/);
    assert.match(slot.innerHTML, /请求未完成/);
    state.error = "";
    api.syncSettingsDialog();
    assert.equal(slot.innerHTML, "");
    api.closeCollectionEditor();
    assert.equal(removed, 1);
    state.apiRelayPrompt = { authenticated: true };
    assert.match(api.renderBgmApiRelayPrompt(), /retry-official-api/);
  });
}
