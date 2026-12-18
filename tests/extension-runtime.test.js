"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { EXTENSION_PATH, repoRoot, readSource, extractFunction, runInSandbox } = require("./_source");

const content = readSource(EXTENSION_PATH);
const background = readSource(path.join(repoRoot, "extension/background.js"));
const bridgeUrl = "https://bgm.tv/subject/100?biligumi_delete_bridge=" + "d".repeat(32);
const opener = { frameId: 0, tab: { id: 1, url: "https://www.bilibili.com/video/BV1TEST" } };

// Chrome exposes lastError only inside the callback.
function deliver(runtime, callback, result, error) {
  return new Promise(resolve => queueMicrotask(() => {
    if (error) runtime.lastError = { message: error };
    try {
      callback(result);
    } finally {
      delete runtime.lastError;
      resolve();
    }
  }));
}

function storageFixture() {
  const runtime = { id: "test" }, callbacks = [], requests = [];
  const enqueue = (request, done) => { requests.push(request); callbacks.push(done); };
  let changed;
  const local = { set: enqueue, remove: enqueue, get: enqueue };
  const api = runInSandbox([
    "GM_getValue", "GM_getValueFresh", "GM_setValue", "GM_setValueAsync", "GM_setValuesAsync", "GM_deleteValue",
    "GM_deleteValueAsync", "isExtensionRuntimeAvailable", "isChromeStorageAvailable", "normalizeStorageKey",
    "beginStorageCacheUpdate", "changeChromeStorage", "bindStorageMirrorUpdates",
  ].map(name => extractFunction(content, name)).join("\n"), {
    chrome: { runtime, storage: { local, onChanged: { addListener(fn) { changed = fn; } } } },
    location: { hostname: "www.bilibili.com" }, STORAGE_PREFIX: "", console: { warn() {} },
    storageCache: { key: "original" }, storageCacheRevisions: new Map(), showExtensionReloadRequired() {},
  });
  api.bindStorageMirrorUpdates();
  return {
    api, runtime, local, requests, read: () => api.GM_getValue("key", "missing"),
    complete: (index, error, value) => deliver(runtime, callbacks[index], { key: value }, error),
    change: value => changed({ key: { newValue: value } }, "local"),
  };
}

test("extension: a settings batch uses one storage write and commits each still-current key only on success", async () => {
  const { api, read, complete, change, requests } = storageFixture();
  const values = { key: "draft", second: "enabled" };
  const failed = assert.rejects(api.GM_setValuesAsync(values), /quota/);
  assert.equal(requests.length, 1);
  assert.deepEqual({ ...requests[0] }, values);
  assert.equal(read(), "original");
  assert.equal(api.GM_getValue("second", "missing"), "missing");
  await complete(0, "quota");
  await failed;
  assert.equal(read(), "original");
  assert.equal(api.GM_getValue("second", "missing"), "missing");
  const save = api.GM_setValuesAsync(values);
  values.second = "mutated after dispatch";
  change("other tab");
  await complete(1);
  await save;
  assert.equal(read(), "other tab");
  assert.equal(api.GM_getValue("second"), "enabled");
  await api.GM_setValuesAsync({});
  await assert.rejects(api.GM_setValuesAsync({ key: "bad", second: undefined }), /字符串/);
  assert.equal(requests.length, 2, "empty or invalid batches do not reach storage");
});

test("extension: writes and deletes publish only after success, including asynchronous lastError", async () => {
  const { api, read, complete } = storageFixture();
  for (const [index, action] of ["GM_setValue", "GM_deleteValue", "GM_setValueAsync", "GM_deleteValueAsync"].entries()) {
    const pending = api[action]("key", "draft");
    assert.equal(read(), "original", action);
    const failed = pending && assert.rejects(pending, /quota/);
    await complete(index, "quota");
    await failed;
    assert.equal(read(), "original", action);
  }
  const save = api.GM_setValueAsync("key", "saved");
  assert.equal(read(), "original");
  await complete(4);
  await save;
  assert.equal(read(), "saved");
  const remove = api.GM_deleteValueAsync("key");
  assert.equal(read(), "saved");
  await complete(5);
  await remove;
  assert.equal(read(), "missing");
});

test("extension: unavailable contexts and synchronous remove exceptions preserve the last committed value", async () => {
  const { api, local, runtime, read } = storageFixture();
  local.remove = () => { throw new Error("storage unavailable"); };
  assert.throws(() => api.GM_deleteValue("key"), /storage unavailable/);
  await assert.rejects(api.GM_deleteValueAsync("key"), /storage unavailable/);
  assert.equal(read(), "original");
  delete runtime.id;
  assert.equal(api.isExtensionRuntimeAvailable(), false);
  assert.throws(() => api.GM_deleteValue("key"), /失效/);
  await assert.rejects(api.GM_deleteValueAsync("key"), /失效/);
  assert.equal(read(), "original");
});

test("extension: old completions cannot revert later writes or storage.onChanged events", async () => {
  const { api, read, change, complete } = storageFixture();
  api.GM_setValue("key", "old");
  const remove = api.GM_deleteValueAsync("key");
  const save = api.GM_setValueAsync("key", "latest");
  await complete(2);
  await save;
  await complete(0, "old write failed");
  await complete(1);
  await remove;
  assert.equal(read(), "latest");

  const stale = api.GM_getValueFresh("key", "");
  const failed = assert.rejects(api.GM_setValueAsync("key", "late"), /failed/);
  api.GM_deleteValue("key");
  change("other tab");
  await complete(4, "failed");
  await failed;
  await complete(5);
  await complete(3, null, "stale snapshot");
  assert.equal(await stale, "other tab");
  assert.equal(read(), "other tab");
  change(undefined);
  assert.equal(read(), "missing");
});

test("extension: dismiss renders the banner only after the new version reaches the storage cache", async () => {
  const { api, complete, requests } = storageFixture();
  const errors = [], rendered = [];
  Object.assign(api, {
    STORAGE: { extensionUpdateDismissedVersion: "dismissed" },
    SCRIPT_VERSION: "1.0", extensionUpdateState: { status: "available", remoteVersion: "2.0" },
    escapeHtml: String, render: () => rendered.push(api.renderExtensionUpdateBanner()),
    showError: error => errors.push(error.message),
  });
  runInSandbox(["readValue", "writeValueAsync", "handlePlatformAction", "dismissExtensionUpdateNotice",
    "isExtensionUpdateNoticeVisible", "renderExtensionUpdateBanner"]
    .map(name => extractFunction(content, name, { async: ["writeValueAsync", "dismissExtensionUpdateNotice"].includes(name) }))
    .join("\n"), api);
  assert.match(api.renderExtensionUpdateBanner(), /v2\.0/);
  api.handlePlatformAction("dismiss-extension-update");
  assert.equal(requests[0].dismissed, "2.0");
  assert.deepEqual(rendered, []);
  await complete(0, "quota");
  await new Promise(setImmediate);
  assert.deepEqual(errors, ["quota"]);
  assert.equal(api.isExtensionUpdateNoticeVisible(), true);
  api.handlePlatformAction("dismiss-extension-update");
  await complete(1);
  await new Promise(setImmediate);
  assert.deepEqual(rendered, [""]);
  api.extensionUpdateState.remoteVersion = "3.0";
  assert.equal(api.isExtensionUpdateNoticeVisible(), true);
});

function tabFixture() {
  const listeners = new Set(), messages = [];
  const runtime = {
    id: "test",
    onMessage: { addListener(fn) { listeners.add(fn); }, removeListener(fn) { listeners.delete(fn); } },
    sendMessage(message, callback) { messages.push({ message, callback }); },
  };
  const api = runInSandbox(["GM_openInTab", "GM_closeTab", "isExtensionRuntimeAvailable"]
    .map(name => extractFunction(content, name)).join("\n"), { chrome: { runtime } });
  return {
    tab: api.GM_openInTab(bridgeUrl), listeners, messages, api, runtime,
    notify(tabId) { for (const listener of listeners) listener({ type: "biligumi-delete-bridge-closed", tabId }); },
    reply(index, result, error) { return deliver(runtime, messages[index].callback, result, error); },
  };
}

test("extension: a close event arriving before ready belongs only to the matching tab", async () => {
  const { tab, listeners, notify, reply } = tabFixture();
  let closed = 0;
  tab.onclose = () => { closed += 1; };
  notify(12);
  notify(13);
  assert.equal(tab.closed, false);
  await reply(0, { ok: true, tabId: 13 });
  await tab.ready;
  assert.equal(tab.closed, true);
  assert.equal(closed, 1);
  assert.equal(listeners.size, 0);
  notify(13);
  assert.equal(tab.closed, true);
  assert.equal(closed, 1);
  assert.equal(listeners.size, 0);
});

test("extension: invalidation during bridge cleanup, focus and close does not strand ready or throw", async () => {
  const invalid = () => { throw new Error("Extension context invalidated"); };
  const failed = tabFixture();
  failed.runtime.onMessage.removeListener = invalid;
  const rejection = assert.rejects(failed.tab.ready, /open delete bridge/);
  await failed.reply(0, { ok: false });
  await rejection;

  const lost = tabFixture();
  const lostReady = assert.rejects(lost.tab.ready, /open delete bridge/);
  delete lost.api.chrome.runtime;
  await lost.reply(0, { ok: true, tabId: 13 });
  await lostReady;

  const { api, tab, runtime, reply } = tabFixture();
  await reply(0, { ok: true, tabId: 13 });
  await tab.ready;
  runtime.onMessage.removeListener = invalid;
  runtime.sendMessage = invalid;
  assert.doesNotThrow(() => tab.focus());
  assert.doesNotThrow(() => tab.close());
  let closed = 0;
  api.window = { close() { closed++; } };
  api.GM_closeTab();
  assert.equal(closed, 1);
});

test("extension: close before ready sends exactly one close and failed opens drop their listener", async () => {
  const { tab, messages, reply, notify, listeners } = tabFixture();
  tab.close();
  tab.close();
  notify(12);
  await reply(0, { ok: true, tabId: 13 });
  await tab.ready;
  assert.deepEqual(messages.map(item => item.message.type), ["biligumi-open-delete-bridge", "biligumi-close-delete-bridge"]);
  assert.equal(messages[1].message.tabId, 13);
  await reply(1, { ok: true });
  assert.equal(tab.closed, true);
  assert.equal(listeners.size, 0);

  const failed = tabFixture();
  const rejection = assert.rejects(failed.tab.ready, /open delete bridge/);
  await failed.reply(0, { ok: true, tabId: null });
  await rejection;
  assert.equal(failed.listeners.size, 0);
});

function workerFixture() {
  let send, onRemoved, pendingSave;
  const event = { addListener() {} }, stored = {}, messages = [], actions = [];
  const runtime = { onMessage: { addListener(fn) { send = fn; } }, onInstalled: event, onStartup: event };
  const target = { id: 14, openerTabId: 1, url: "", pendingUrl: bridgeUrl };
  const storage = {
    get(key, done) { done({ [key]: stored[key] }); },
    set(items, done) {
      pendingSave = error => {
        if (!error) Object.assign(stored, items);
        return deliver(runtime, done, undefined, error);
      };
    },
    remove(key, done) { delete stored[key]; done(); },
  };
  const tabs = {
    onActivated: event, onUpdated: event, onRemoved: { addListener(fn) { onRemoved = fn; } },
    create(_, done) { actions.push("create"); done(target); },
    get(_, done) { done(target); },
    update(id, _, done) { actions.push("focus " + id); done(target); },
    remove(id, done) { actions.push("remove " + id); done(); },
    sendMessage(id, message, done) { messages.push([id, message.type, message.tabId]); done(); },
  };
  runInSandbox(background, {
    URL, chrome: {
      runtime, commands: { onCommand: event }, windows: { onFocusChanged: event },
      tabs, storage: { local: storage, session: storage },
    },
  });
  return {
    actions, messages, target, onRemoved, save: error => pendingSave(error),
    request: (type, options, sender = opener) => new Promise(done => send({ type, ...options }, sender, done)),
  };
}

test("worker: bridge requires a top-level opener and validates pending navigation, owner and tab ID", async () => {
  const { request, actions, target } = workerFixture();
  const wrongFrame = await request("biligumi-open-delete-bridge", { url: bridgeUrl }, { ...opener, frameId: 2 });
  assert.equal(wrongFrame.ok, false);
  const focus = () => request("biligumi-focus-delete-bridge", { tabId: 14 });
  const close = () => request("biligumi-close-delete-bridge", { tabId: 14 });
  assert.equal((await focus()).ok, true);
  assert.equal((await close()).ok, true);
  for (const change of [{ pendingUrl: "https://example.org/" }, { openerTabId: 2 }, { id: undefined }]) {
    const before = { ...target };
    Object.assign(target, change);
    assert.equal((await focus()).ok, false);
    assert.equal((await close()).ok, false);
    Object.assign(target, before);
  }
  assert.deepEqual(actions, ["focus 14", "remove 14"]);
});

test("worker: tab closing while the opener ID is being saved still notifies the correct opener", async () => {
  const { request, save, onRemoved, messages } = workerFixture();
  const opened = request("biligumi-open-delete-bridge", { url: bridgeUrl });
  await new Promise(setImmediate);
  onRemoved(14);
  await save();
  assert.equal((await opened).ok, true);
  assert.deepEqual(messages, [[1, "biligumi-delete-bridge-closed", 14]]);
});

test("worker: storage.lastError does not acknowledge the bridge or poison subsequent PiP state", async () => {
  const { request, save, actions } = workerFixture();
  const opened = request("biligumi-open-delete-bridge", { url: bridgeUrl });
  await new Promise(setImmediate);
  await save("storage unavailable");
  assert.equal((await opened).ok, false);
  assert.deepEqual(actions, ["create", "remove 14"]);
  for (const error of ["storage unavailable", null]) {
    const update = request("biligumi-oped-page-state", { pip: true });
    await new Promise(setImmediate);
    await save(error);
    assert.equal((await update).ok, !error);
  }
});
