"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { EXTENSION_PATH, USERSCRIPT_PATH, repoRoot, readSource, extractFunction, extractObjectConstant, runInSandbox } = require("./_source");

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

// Run the installed script through bootstrap and its real state initializer.
// Stop at the page UI and the first-party deletion entry points.
function bootstrapFixture(hostname = "www.bilibili.com") {
  const listeners = new Set(), requests = [], callbacks = [], starts = [], banners = [];
  const messages = new Set();
  const href = "https://" + hostname + (hostname === "bgm.tv" ? "/subject/100" : "/video/BV1TEST");
  const runtime = {
    id: "test",
    onMessage: { addListener: fn => messages.add(fn), removeListener: fn => messages.delete(fn) },
    sendMessage(message, done) {
      assert.equal(message.type, "biligumi-read-page-state-v1");
      done({ ok: true, state: { schemaVersion: 1, href, identity: { bvid: "BV1TEST" }, pageCount: 1 } });
    },
  };
  const storage = {
    onChanged: { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) },
    local: { get(keys, callback) { requests.push(structuredClone(keys)); callbacks.push(callback); } },
  };
  runInSandbox(content
    .replace("  init();\n  bindExtensionBridge();", "  bindAccessTokenChanges(); starts.push(state); return;")
    .replace("    runBangumiDeleteBridgePage()", "    Promise.resolve(starts.push({ ...storageCache }))"), {
    starts, chrome: { runtime, storage }, location: { hostname, href }, URL, performance,
    window: { setTimeout, clearTimeout }, console: { warn() {} },
    document: {
      getElementById: () => null, createElement: () => ({ style: {} }), querySelectorAll: () => [],
      head: { appendChild() {} }, body: { appendChild: element => banners.push(element.id) },
    },
  });
  return {
    keys: extractObjectConstant(content, "STORAGE"), requests, starts, banners, listeners, messages,
    notify(changes, area = "local") { for (const listener of listeners) listener(changes, area); },
    async reply(items, error) {
      await deliver(runtime, callbacks.shift(), items, error);
      await new Promise(setImmediate);
    },
  };
}

test("extension: startup reconciles concurrent account, relay and pause changes before initializing", async () => {
  const { keys, requests, starts, listeners, notify, reply } = bootstrapFixture();
  const { token, apiRelayAutoFallback: relay, disabledAutoProgressVideos: paused } = keys;
  const initial = { [token]: "A", [relay]: "1", [paused]: "{}", [keys.panelCollapsed]: "1" };
  assert.deepEqual(requests, [Object.values(keys)]);
  assert.ok(!requests[0].includes("biligumi.ai"));
  notify({
    [token]: { oldValue: "A", newValue: "B" }, [relay]: { oldValue: "1", newValue: "0" },
    [paused]: { oldValue: "{}", newValue: '{"BV1TEST":true}' },
  });
  await reply(initial);
  assert.equal(starts.length, 0, "the old snapshot must not initialize the panel");
  assert.deepEqual(requests, [Object.values(keys), [token, relay, paused]]);
  notify({ [token]: { oldValue: "B" } });
  await reply({ [token]: "B", [relay]: "0", [paused]: '{"BV1TEST":true}' });
  assert.equal(starts.length, 0);
  assert.deepEqual(requests[2], [token]);
  await reply({});
  assert.equal(starts.length, 1);
  assert.equal(starts[0].token, "");
  assert.equal(starts[0].apiRelayAutoFallbackEnabled, false);
  assert.equal(starts[0].disabledAutoProgressVideos.BV1TEST, true);
  assert.equal(starts[0].panelCollapsed, true);
  assert.equal(listeners.size, 1);
  notify({ [relay]: { oldValue: "0", newValue: "1" } });
  assert.equal(starts[0].apiRelayAutoFallbackEnabled, false, "an event alone does not restore consent");
  await reply({ [relay]: "1" });
  assert.equal(starts[0].apiRelayAutoFallbackEnabled, true, "live changes still reach the page");
  notify({ [relay]: { oldValue: "1", newValue: "0" } });
  assert.equal(starts[0].apiRelayAutoFallbackEnabled, false, "revocation is immediate");
  await reply({ [relay]: "0" });
});

test("extension: failed startup removes its temporary command listener", async () => {
  const { messages, reply, starts } = bootstrapFixture();
  assert.equal(messages.size, 1);
  await reply({}, "unavailable");
  assert.equal(starts.length, 0);
  assert.equal(messages.size, 0);
  const bridge = bootstrapFixture("bgm.tv");
  assert.equal(bridge.messages.size, 0, "deletion pages never handle player commands");
  await bridge.reply({});
});

test("extension: unrelated writes do not delay startup or trigger an extra read", async () => {
  const { keys, requests, starts, notify, reply } = bootstrapFixture();
  notify({ [keys.token]: { newValue: "session-only" } }, "session");
  notify({ unrelated: { newValue: 123 } });
  await reply({ [keys.token]: "saved" });
  assert.deepEqual(requests, [Object.values(keys)]);
  assert.equal(starts[0].token, "saved");
});

test("extension: a delayed notification cannot replace a newer startup snapshot", async () => {
  const { keys, starts, notify, reply } = bootstrapFixture();
  notify({ [keys.token]: { oldValue: "A", newValue: "B" } });
  await reply({ [keys.token]: "C" });
  assert.equal(starts.length, 0);
  await reply({ [keys.token]: "C" });
  assert.equal(starts[0].token, "C");
});

test("extension: bridge startup only observes its task and never starts on an unconfirmed preload", async () => {
  for (const failure of ["first", "refresh", "none"]) {
    const { keys, starts, requests, notify, reply, listeners, banners } = bootstrapFixture("bgm.tv");
    const bridge = keys.deleteBridge;
    notify({ [keys.token]: { newValue: "other" } });
    notify({ [bridge]: { newValue: "ignored" } }, "session");
    if (failure !== "first") notify({ [bridge]: { oldValue: "old", newValue: "new" } });
    await reply({ [bridge]: "old" }, failure === "first" ? "unavailable" : null);
    assert.equal(starts.length, 0);
    if (failure !== "first") await reply({ [bridge]: "new" }, failure === "refresh" ? "unavailable" : null);
    assert.deepEqual(requests, failure === "first" ? [[bridge]] : [[bridge], [bridge]]);
    assert.deepEqual(structuredClone(starts), failure === "none" ? [{ [bridge]: "new" }] : []);
    assert.equal(listeners.size, failure === "none" ? 1 : 0);
    assert.equal(banners.length, failure === "none" ? 0 : 1);
  }
});

function storageFixture() {
  const runtime = { id: "test" }, callbacks = [], requests = [];
  const enqueue = (request, done) => { requests.push(request); callbacks.push(done); };
  let changed;
  const local = { set: enqueue, remove: enqueue, get: enqueue };
  const api = runInSandbox([
    "GM_getValue", "GM_getValueFresh", "GM_setValue", "GM_setValueAsync", "GM_setValuesAsync", "GM_deleteValue",
    "GM_deleteValueAsync", "isExtensionRuntimeAvailable", "isChromeStorageAvailable", "normalizeStorageKey",
    "beginStorageCacheUpdate", "refreshChromeStorage", "changeChromeStorage", "bindStorageMirrorUpdates",
  ].map(name => extractFunction(content, name)).join("\n"), {
    chrome: { runtime, storage: { local, onChanged: { addListener(fn) { changed = fn; } } } },
    location: { hostname: "www.bilibili.com" }, STORAGE_PREFIX: "", console: { warn() {} },
    STORAGE: extractObjectConstant(content, "STORAGE"), tokenStorageChangeHandler: null, relayStorageChangeHandler: null,
    storageCache: { key: "original" }, storageCacheRevisions: new Map(), showExtensionReloadRequired() {},
  });
  api.bindStorageMirrorUpdates();
  return {
    api, runtime, local, requests, read: () => api.GM_getValue("key", "missing"),
    complete: (index, error, value) => deliver(runtime, callbacks[index], { key: value }, error),
    change: (value, oldValue = api.storageCache.key) => changed({ key: { oldValue, newValue: value } }, "local"),
    notify: (key, oldValue, newValue) => changed({ [key]: { oldValue, newValue } }, "local"),
    reply: (index, items) => deliver(runtime, callbacks[index], items),
  };
}

test("extension: automatic relay checks consent, token and login revision in one read and joins concurrent updates", async () => {
  for (const change of ["none", "token", "relay", "local revoke", "failed update", "storage error"]) {
    const { api, requests, notify, reply, complete } = storageFixture();
    const token = api.STORAGE.token, relay = api.STORAGE.apiRelayAutoFallback;
    api.state = { token: "A", apiRelayAutoFallbackEnabled: true };
    const initial = { [token]: "A", [relay]: "1" };
    Object.assign(api.storageCache, initial);
    runInSandbox(["readAutomaticRelayAccess", "assertBgmReplayAllowed"]
      .map(name => extractFunction(content, name, { async: true })).join("\n"), api);
    const check = api.assertBgmReplayAllowed({ auth: true, authToken: "A", automaticRelay: true });
    assert.equal(requests.length, 1);
    assert.deepEqual(Array.from(requests[0]).sort(), [token, api.STORAGE.tokenRevision, relay].sort());
    const reason = change === "token" ? /Token 已更改/ : change.includes("error") || change === "failed update"
      ? /read failed/ : /自动回退已关闭/;
    const result = change === "none" ? check : assert.rejects(check, reason);
    if (change === "local revoke") api.state.apiRelayAutoFallbackEnabled = false;
    if (change === "token" || change === "relay" || change === "failed update") {
      const key = change === "relay" ? relay : token;
      notify(key, initial[key], change === "relay" ? "0" : "");
      if (key === token) assert.deepEqual(Array.from(requests[1]), [api.STORAGE.tokenRevision, key]);
      else assert.equal(requests[1], key);
      await reply(0, initial);
      if (change === "failed update") await complete(1, "read failed");
      else await reply(1, { [key]: change === "relay" ? "0" : "" });
    } else if (change === "storage error") await complete(0, "read failed");
    else await reply(0, initial);
    await result;
  }
});

for (const change of ["token", "relay", "failed refresh", "unchanged"]) {
  test("extension: overlapping automatic retries join a late conflict on the other key (" + change + ")", async () => {
    const { api, requests, notify, reply, complete } = storageFixture();
    const { token, apiRelayAutoFallback: relay } = api.STORAGE;
    const initial = { [token]: "A", [relay]: "1" };
    Object.assign(api.storageCache, initial);
    api.state = { token: "A", accountVersion: 1, apiRelayAutoFallbackEnabled: true };
    api.bgmApiRetryRequests = new Map();
    const sent = [];
    api.bgmRequestOnce = async (_method, url) => { sent.push(url); };
    runInSandbox(["readAutomaticRelayAccess", "assertBgmReplayAllowed", "bgmRequestWithRetry", "isRetryableApiError"]
      .map(name => extractFunction(content, name, { async: name !== "isRetryableApiError" })).join("\n"), api);
    const retry = id => api.bgmRequestWithRetry("GET", "https://api.bgmapi.com/v0/users/a/collections/" + id, undefined, {
      auth: true, authToken: "A", automaticRelay: true, replay: true, retryContext: { accountVersion: 1 }, maxRetries: 0,
    });
    const firstKey = change === "token" ? relay : token;
    const secondKey = change === "token" ? token : relay;
    const next = secondKey === relay ? "0" : "";
    // An earlier notification still needs confirmation when the first batch returns.
    const first = retry(101);
    notify(firstKey, firstKey === relay ? "0" : "", initial[firstKey]);
    await reply(0, initial);
    const results = Promise.allSettled([first, retry(202)]);
    notify(secondKey, initial[secondKey], next);
    await reply(1, { [firstKey]: initial[firstKey] });
    await new Promise(setImmediate);
    assert.deepEqual(sent, [], "the first batch must wait for the second key too");
    await reply(2, initial);
    if (change === "failed refresh") await complete(3, "read failed");
    else await reply(3, { [secondKey]: change === "unchanged" ? initial[secondKey] : next });
    for (const result of await results) {
      if (change === "unchanged") assert.equal(result.status, "fulfilled");
      else assert.match(result.reason.message, change === "token" ? /Token 已更改/ : change === "relay" ? /自动回退已关闭/ : /read failed/);
    }
    assert.equal(sent.length, change === "unchanged" ? 2 : 0);
    assert.equal(requests.length, 4, "join existing reads without another storage call");
  });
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
  assert.equal(requests[2], "key", "only the conflicting key needs a fresh snapshot");
  await complete(2, null, "other tab");
  await save;
  assert.equal(read(), "other tab");
  assert.equal(api.GM_getValue("second"), "enabled");
  await api.GM_setValuesAsync({});
  await assert.rejects(api.GM_setValuesAsync({ key: "bad", second: undefined }), /字符串/);
  assert.equal(requests.length, 3, "empty or invalid batches do not reach storage");
});

test("extension: late settings callbacks cannot revert the relay or token from a confirmed newer read", async () => {
  for (const field of ["apiRelayAutoFallbackEnabled", "token"]) {
    for (const enabling of [true, false]) {
      const { api, notify, reply } = storageFixture();
      const relay = field === "apiRelayAutoFallbackEnabled";
      const key = relay ? api.STORAGE.apiRelayAutoFallback : api.STORAGE.token;
      const before = relay ? (enabling ? "0" : "1") : (enabling ? "" : "old-token");
      const after = relay ? (enabling ? "1" : "0") : (enabling ? "next-token" : "");
      const input = {};
      api.storageCache[key] = before;
      Object.assign(api, {
        SETTINGS_ID: "settings",
        state: { token: relay ? "old-token" : before, accountVersion: 1, apiRelayAutoFallbackEnabled: before === "1", apiRelayRevocationPending: relay && !enabling },
        document: { getElementById: () => ({ querySelector: selector => selector.includes("auto-fallback") ? input : null }) },
        setAccessTokenState: value => { api.state.token = value; },
      });
      runInSandbox(["writeSettingsValues", "persistDialogSettings", "syncApiRelayAutoFallbackFromStorage"]
        .map(name => extractFunction(content, name, { async: name !== "syncApiRelayAutoFallbackFromStorage" })).join("\n"), api);
      api.relayStorageChangeHandler = api.syncApiRelayAutoFallbackFromStorage;
      const saving = api.persistDialogSettings({ [field]: relay ? enabling : after });
      notify(key, before, after);
      notify(key, after, before);
      await reply(0, {});
      await reply(1, { [key]: after });
      await reply(2, { [key]: before });
      await saving;
      assert.equal(api.storageCache[key], before);
      if (relay) {
        assert.equal(input.checked, !enabling);
        assert.equal(api.state.apiRelayAutoFallbackEnabled, !enabling);
        assert.equal(api.state.apiRelayRevocationPending, false);
      } else assert.equal(api.state.token, before);
    }
  }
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
  await complete(6, null, "other tab");
  await complete(3, null, "stale snapshot");
  assert.equal(await stale, "other tab");
  assert.equal(read(), "other tab");
  change(undefined);
  assert.equal(read(), "missing");
});

test("extension: stale storage events cannot win against a fresh snapshot or a committed write", async () => {
  for (const kind of ["get", "set", "delete"]) {
    for (const eventFirst of [true, false]) {
      const { api, change, read, complete, requests } = storageFixture();
      const expected = kind === "delete" ? undefined : "V2";
      const result = kind === "get" ? api.GM_getValueFresh("key", "missing")
        : kind === "set" ? api.GM_setValueAsync("key", expected) : api.GM_deleteValueAsync("key");
      if (eventFirst) change("V1", "original");
      await complete(0, null, expected);
      if (!eventFirst) change("V1", "original");
      assert.equal(requests[1], "key");
      await complete(1, null, expected);
      if (kind === "get") assert.equal(await result, "V2");
      else await result;
      assert.equal(read(), expected ?? "missing");
    }
  }
});

test("extension: concurrent mirror refreshes settle on the newest value without notifying a stale account", async () => {
  const { api, notify, requests, reply } = storageFixture();
  const key = api.STORAGE.token;
  const tokens = [];
  api.tokenStorageChangeHandler = token => tokens.push(token);
  api.storageCache[key] = "A";
  const first = api.GM_getValueFresh(key, "");
  notify(key, "A", "B");
  notify(key, "B", "C");
  assert.deepEqual(requests.map(keys => Array.from(keys)), Array(3).fill([api.STORAGE.tokenRevision, key]));
  await reply(1, { [key]: "B" });
  await reply(0, { [key]: "A" });
  assert.deepEqual(tokens, []);
  await reply(2, { [key]: "C" });
  assert.equal(await first, "C");
  assert.deepEqual(tokens, ["C"]);
  assert.equal(api.storageCache[key], "C");
  api.location.hostname = "bgm.tv";
  notify(key, "C", "D");
  notify(api.STORAGE.apiRelayAutoFallback, "0", "1");
  assert.equal(requests.length, 3);
  assert.deepEqual(tokens, ["C"]);
  const bridgeKey = api.STORAGE.deleteBridge + ".claim";
  const explicitRead = api.GM_getValueFresh(bridgeKey, "");
  await reply(3, { [bridgeKey]: "claim" });
  assert.equal(await explicitRead, "claim", "explicit bridge reads do not require a mirrored key");
});

function pendingAccountWork() {
  const fixture = storageFixture();
  const { api } = fixture;
  const key = api.STORAGE.token;
  const sent = [], rendered = [], scope = {};
  let finishLookup;
  Object.assign(api, {
    storageCache: { [key]: "A" },
    state: {
      token: "A", accountVersion: 1, username: "", accountId: null, subjectId: 101, collection: { type: 3 },
      collectionWriteScopes: new Map([[101, scope]]), collectionWrites: new Map(),
    },
    pendingRequests: new Map(), subjectBundleRequests: new Map(), bgmApiRetryRequests: new Map(),
    document: { getElementById: () => null }, SETTINGS_ID: "settings", settingsDialogSnapshots: new WeakMap(),
    resetAutoWatchObservationState() {}, refreshSettingsTokenHelp() {}, render: () => rendered.push(api.state.token),
    shouldRenderFullPanel: () => false,
    bgmRequest: () => new Promise(resolve => { finishLookup = resolve; }),
    bgmRequestOnce: async method => { sent.push(method); },
  });
  const asyncNames = ["readValueFresh", "assertBgmReplayAllowed", "bgmRequestWithRetry", "getCurrentUsername"];
  runInSandbox(["setAccessTokenState", "syncAccessTokenFromStorage", "isRetryableApiError", ...asyncNames]
    .map(name => extractFunction(content, name, { async: asyncNames.includes(name) })).join("\n"), api);
  api.tokenStorageChangeHandler = api.syncAccessTokenFromStorage;
  const lookup = api.getCurrentUsername();
  const write = api.bgmRequestWithRetry("PATCH", "https://api.bgm.tv/v0/users/-/collections/101", "{}", {
    auth: true, authToken: "A", retryContext: { accountVersion: 1 }, writeScope: scope, maxRetries: 0,
  });
  return { ...fixture, key, sent, rendered, scope, finishLookup, lookup, write };
}

test("extension: returning to the original account while a write checks storage retires earlier work", async () => {
  for (const middle of ["B", undefined]) {
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 0, 2]]) {
      const { api, key, sent, rendered, scope, notify, reply, finishLookup, lookup, write } = pendingAccountWork();
      const outcome = write.catch(error => error.message);
      notify(key, "A", middle);
      notify(key, middle, "A");
      for (const index of order) await reply(index, { [key]: index === 1 ? middle : "A" });
      finishLookup({ username: "old", id: 42 });
      assert.equal(await lookup, "");
      assert.match(await outcome, /请求已结束/);
      assert.deepEqual(sent, []);
      assert.deepEqual(rendered, ["A"], "no intermediate account is published");
      assert.equal(api.state.token, "A");
      assert.equal(api.state.accountVersion, 2);
      assert.equal(api.state.accountId, null);
      assert.equal(api.state.collection, null);
      assert.equal(scope.closed, true);
    }
  }
});

test("extension: duplicate storage notifications leave current account work alone", async () => {
  for (const previous of ["A", "earlier"]) {
    const { api, key, sent, rendered, scope, notify, reply, finishLookup, lookup, write } = pendingAccountWork();
    notify(key, previous, "A");
    await reply(0, { [key]: "A" });
    await reply(1, { [key]: "A" });
    finishLookup({ username: "current", id: 42 });
    await write;
    assert.equal(await lookup, "current");
    assert.deepEqual(sent, ["PATCH"]);
    assert.deepEqual(rendered, []);
    assert.equal(api.state.accountVersion, 1);
    assert.equal(scope.closed, undefined);
  }
});

test("extension: a newer successful read retires the previous account even if the mirror lags or fails", async () => {
  for (const failed of [false, true]) {
    const { api, key, sent, rendered, notify, complete, reply, finishLookup, lookup, write } = pendingAccountWork();
    const outcome = write.catch(error => error.message);
    notify(key, "A", "B");
    notify(key, "B", "A");
    if (failed) {
      await complete(2, "read failed");
      await reply(0, { [key]: "A" });
      assert.match(await outcome, /read failed/);
    }
    const next = api.GM_getValueFresh(key, "");
    await reply(3, { [key]: "A" });
    assert.equal(await next, "A");
    finishLookup({ username: "old", id: 42 });
    assert.equal(await lookup, "");
    assert.equal(api.state.accountVersion, 2);
    if (!failed) {
      await reply(2, { [key]: "A" });
      await reply(0, { [key]: "A" });
      assert.match(await outcome, /请求已结束/);
    }
    await reply(1, { [key]: "B" });
    assert.deepEqual(sent, []);
    assert.deepEqual(rendered, ["A"]);
  }
});

test("extension: a conflicting failed refresh blocks a stale read without undoing an acknowledged write", async () => {
  for (const failureFirst of [false, true]) {
    const { api, read, complete, change } = storageFixture();
    const failed = assert.rejects(api.GM_getValueFresh("key", "missing"), /read failed/);
    change("unconfirmed");
    if (failureFirst) await complete(1, "read failed");
    await complete(0, null, "original");
    if (!failureFirst) await complete(1, "read failed");
    await failed;
    const saved = api.GM_setValueAsync("key", "written");
    change("another event");
    await complete(2);
    await complete(3, "read failed");
    await saved;
    assert.equal(read(), "written");
    const latest = api.GM_getValueFresh("key", "");
    await complete(4, null, "next");
    assert.equal(await latest, "next");
  }
});

test("extension: a fresh read overtaking the event read still delivers the confirmed account", async () => {
  const { api, notify, reply } = storageFixture();
  const key = api.STORAGE.token;
  const tokens = [];
  api.tokenStorageChangeHandler = value => tokens.push(value);
  api.storageCache[key] = "A";
  const first = api.GM_getValueFresh(key, "");
  notify(key, "A", "B");
  const later = api.GM_getValueFresh(key, "");
  await reply(2, { [key]: "C" });
  assert.equal(await later, "C");
  await reply(1, { [key]: "B" });
  await reply(0, { [key]: "A" });
  assert.equal(await first, "C");
  assert.deepEqual(tokens, ["C"]);
});

test("both adapters use the requested display fallback but never swallow a fresh storage failure", async () => {
  for (const script of [content, readSource(USERSCRIPT_PATH)]) {
    const fail = () => { throw new Error("read failed"); };
    const api = runInSandbox(extractFunction(script, "readValue") + "\n"
      + extractFunction(script, "readValueFresh", { async: true }), { GM_getValue: fail, GM_getValueFresh: fail });
    assert.equal(api.readValue("missing", "fallback"), "fallback");
    assert.equal(api.readValue("missing", 42), 42);
    assert.equal(api.readValue("missing", "fallback", "invalid"), "invalid");
    await assert.rejects(api.readValueFresh("missing", "fallback"), /read failed/);
  }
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

function workerFixture(fetch) {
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
    URL, fetch, TextEncoder, AbortController, setTimeout, clearTimeout, chrome: {
      runtime, commands: { onCommand: event }, windows: { onFocusChanged: event },
      tabs, storage: { local: storage, session: storage },
    },
  });
  return {
    actions, messages, target, onRemoved, save: error => pendingSave(error),
    request: (type, options, sender = opener) => new Promise(done => send({ type, ...options }, sender, done)),
  };
}

test("worker: API and status redirects are validation failures before reading any response body", async () => {
  const endpoints = ["https://api.bgm.tv/v0/me", "https://api.bgmapi.com/v0/me", "https://bgmstat.us/api/status"];
  for (const url of endpoints) {
    for (const response of [
      { type: "opaqueredirect", status: 0, url: "" },
      ...[301, 302, 303, 307, 308].map(status => ({ status })),
      { status: 200, redirected: true }, { status: 200, url: "https://example.org/" },
    ]) {
      let calls = 0, bodyRead = false, cancelled = false;
      const { request } = workerFixture(async (target, options) => {
        calls++;
        assert.equal(target, url);
        assert.equal(options.redirect, "manual");
        return { url, ...response, body: { cancel: async () => { cancelled = true; } },
          text() { bodyRead = true; return "unexpected"; } };
      });
      const result = await request("biligumi-http-request", { request: { url } });
      assert.equal(result.ok, false);
      assert.equal(result.errorKind, "validation");
      assert.equal(bodyRead, false);
      assert.equal(cancelled, true);
      assert.equal(calls, 1);
    }
  }
});

test("worker: non-redirect HTTP responses and genuine network errors retain their categories", async () => {
  const url = "https://api.bgm.tv/v0/me";
  for (const status of [200, 300, 304, 403, 503]) {
    const { request } = workerFixture(async (target, options) => {
      assert.equal(Object.hasOwn(options, "body"), false, "an empty GET payload must be omitted");
      return { url: target, status, headers: new Map(), text: async () => "" };
    });
    const result = await request("biligumi-http-request", { request: { url, data: "" } });
    assert.equal(result.ok, true);
    assert.equal(result.response.status, status);
  }
  const { request } = workerFixture(async () => { throw new TypeError("offline"); });
  assert.equal((await request("biligumi-http-request", { request: { url } })).errorKind, "network");
});

test("worker: request body limits use UTF-8 bytes and GET rejects nonempty data", async () => {
  let calls = 0;
  const { request } = workerFixture(async url => {
    calls++;
    return { url, status: 204, headers: new Map(), text: async () => "" };
  });
  const url = "https://api.bgm.tv/v0/users/-/collections/101";
  const send = (method, data) => request("biligumi-http-request", { request: { url, method, data } });
  assert.equal((await send("PATCH", "a".repeat(64 * 1024))).ok, true);
  assert.equal((await send("PATCH", "猫".repeat(22 * 1024))).errorKind, "validation");
  assert.equal((await send("GET", "query")).errorKind, "validation");
  assert.equal(calls, 1);
});

test("worker: credentialed webpages validate the final URL before consuming the body", async () => {
  const url = "https://bgm.tv/subject/101";
  for (const finalUrl of [url, "https://bgm.tv/login?back=101", "https://bgm.tv/other",
    "https://example.org/subject/101", "https://api.bgm.tv/v0/me", ""]) {
    let bodyRead = false;
    const { request } = workerFixture(async (_url, options) => {
      assert.equal(options.redirect, "follow");
      assert.equal(options.credentials, "include");
      return { url: finalUrl, status: 200, headers: new Map(), text() { bodyRead = true; return "<html>"; } };
    });
    const result = await request("biligumi-http-request", { request: { url, withCredentials: true } });
    const allowed = finalUrl === url || finalUrl === "https://bgm.tv/login?back=101";
    assert.equal(result.ok, allowed, finalUrl);
    assert.equal(bodyRead, allowed, finalUrl);
    if (!allowed) assert.equal(result.errorKind, "validation");
  }
});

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

test("worker: PiP notifications require a top-level video sender, even with a valid payload URL", async () => {
  const { request } = workerFixture();
  for (const sender of [{ ...opener, frameId: 3 }, { ...opener, url: "https://bgm.tv/subject/1" },
    { frameId: 0, tab: { id: 12, url: "https://example.org/" } }]) {
    const reply = await request("biligumi-oped-page-state", { pip: true, url: opener.tab.url }, sender);
    assert.equal(reply.ok, false);
    assert.match(reply.error, /Blocked page-state sender/);
  }
});
