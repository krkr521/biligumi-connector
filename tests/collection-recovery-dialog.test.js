"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");

for (const [label, file] of [
  ["userscript", USERSCRIPT_PATH],
  ["extension", EXTENSION_PATH],
]) {
  const src = readSource(file);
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
