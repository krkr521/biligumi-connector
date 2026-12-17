"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const { repoRoot, USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction,
  extractConstants, extractObjectConstant, runInSandbox } = require("./_source");

function setup(file) {
  const source = readSource(file);
  const names = [
    "requestBangumiFirstPartyDelete", "isActiveDeleteBridgeTask", "bringDeleteBridgeToForeground",
    "clearDeleteBridgeTask", "runBangumiDeleteBridgePage", "isValidDeleteBridgeTask", "updateDeleteBridgeTask",
    "withBindingsLock", "failBangumiDeleteBridgeFromPage",
  ];
  const nonce = "a".repeat(32);
  const db = { clock: 1000, opens: 0, checks: 0, removes: 0, task: null };
  const bridge = { closed: false, close() {}, focus() {} };
  function close() {
    bridge.closed = true;
    if (bridge.onclose) bridge.onclose();
  }
  const api = {
    ...extractConstants(source, ["DELETE_BRIDGE_TTL_MS", "DELETE_BRIDGE_POLL_MS", "DELETE_BRIDGE_GRACE_MS",
      "DELETE_BRIDGE_PARAM", "BGM_WEB_BASE", "BINDINGS_LOCK_NAME"]),
    STORAGE: extractObjectConstant(source, "STORAGE"), state: {}, render() {}, navigator: {}, bindingsUpdateQueue: Promise.resolve(),
    Date: { now: () => db.clock }, createDeleteBridgeNonce: () => nonce,
    readJsonValue: () => db.task, readJsonValueFresh: async () => db.task,
    writeJsonValueAsync: async (_key, value) => { db.task = value; },
    deleteValueAsync: async () => { db.task = null; },
    GM_openInTab() {
      db.opens++;
      db.task.status = "awaiting-login";
      bridge.closed = false;
      return bridge;
    },
    confirmCollectionDeletedViaApi: async () => { db.checks++; },
    tryConfirmCollectionDeletedViaApi: async () => { db.checks++; return false; },
    sleep: async ms => { db.clock += ms; db.onTick(); },
    location: { pathname: "/subject/101", search: "?biligumi_delete_bridge=" + nonce }, URLSearchParams,
    document: { documentElement: { outerHTML: "" } }, parseBangumiWebUsername: () => "account",
    parseSubjectRemoveHash: html => html === "done" ? "" : "hash",
    fetch: async () => { db.removes++; return { ok: true, text: async () => "done" }; },
    window: { setTimeout() {} }, closeBangumiDeleteBridgeTab() {},
  };
  runInSandbox(names.map(name => extractFunction(source, name, {
    async: source.includes("  async function " + name + "("),
  })).join("\n"), api);
  const start = () => api.requestBangumiFirstPartyDelete(101, "account", "token");
  return { db, api, start, close, bridge, nonce };
}

// Use the real request map and relay prompt. No expiry callbacks are run while
// polling, even when both the GET cache and the poll interval are 500 ms.
function verificationFixture(file, respond) {
  const source = readSource(file);
  const calls = [], delays = [], prompts = [];
  const api = {
    ...extractConstants(source, ["DELETE_VERIFY_ATTEMPTS", "DELETE_VERIFY_POLL_MS", "REQUEST_DEDUP_TTL", "API_BASE", "API_RELAY_ID"]),
    state: { token: "snapshot", subjectId: 101, pageKey: "current" },
    BGM_API_RELAYS: { "api.bgmapi.com": "https://api.bgmapi.com" },
    pendingRequests: new Map(), bgmApiRetryRequests: new Map(),
    subjectSearchSeq: 0, routeRefreshSeq: 0, getCurrentRouteSelectionKey: () => "current",
    document: { addEventListener() {}, removeEventListener() {}, getElementById() { return null; } },
    window: { setTimeout() {} }, render() {},
    sleep: async ms => { delays.push(ms); },
    bgmRequestWithRetry: async (method, url, data, options) => {
      calls.push({ method, url, data, options });
      return respond(calls.length);
    },
    mountBgmApiRelayPrompt: () => {
      prompts.push(api.state.apiRelayPrompt);
      api.settleBgmApiRelayPrompt("cancel");
    },
  };
  const names = [
    "tryConfirmCollectionDeletedViaApi", "confirmCollectionDeletedViaApi",
    "createBgmApiRelayScope", "finishBgmApiRelayScope", "isBgmApiRelayScopeActive",
    "isBgmApiRelayConsumerCurrent", "isBgmApiRetryContextCurrent", "captureBgmApiRetryContext",
    "bgmRequest", "buildBgmApiUrl", "applyBgmApiRequestScope", "isRelayEligibleTransportError",
    "requestBgmApiFallbackChoice", "pruneBgmApiRelayPrompt", "settleBgmApiRelayPrompt",
    "removeBgmApiRelayPrompt", "handleBgmApiRelayKeydown",
  ];
  runInSandbox(names.map(name => extractFunction(source, name, {
    async: source.includes("  async function " + name + "("),
  })).join("\n"), api);
  return { calls, delays, prompts, api, confirm: () => api.tryConfirmCollectionDeletedViaApi(101, "snapshot", "a/b") };
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  test(label + ": a bridge closed before the open reply cancels only a still-pending task", async () => {
    const { api, start, db } = setup(file);
    api.GM_openInTab = () => ({ closed: true, ready: Promise.resolve(), close() {} });
    await assert.rejects(start(), /取消.*登录|登录.*取消/);
    assert.equal(db.task, null);
    assert.equal(db.clock, 1000, "do not wait for the login TTL");
    assert.equal(db.checks, 0);
  });

  test(label + ": closing the login page releases the matching task and allows immediate retry", async () => {
    const { db, start, close, bridge } = setup(file);
    db.onTick = () => {
      if (file === USERSCRIPT_PATH) close();
      else if (bridge.onclose) bridge.onclose();
    };
    await assert.rejects(start(), /取消.*登录|登录.*取消/);
    assert.equal(db.task, null);
    assert.ok(db.clock < 5000);
    assert.equal(db.checks, 0);
    db.onTick = () => { db.task.status = "success"; };
    await start();
    assert.equal(db.opens, 2);
    assert.equal(db.checks, 1);
  });

  test(label + ": closing a processing tab keeps the delete verification active", async () => {
    const { db, start, close } = setup(file);
    let ticks = 0;
    db.onTick = () => {
      if (++ticks === 1) { db.task.status = "processing"; close(); }
      else db.task.status = "success";
    };
    await start();
    assert.equal(db.checks, 1);
    assert.equal(ticks, 2);
  });

  test(label + ": a stale awaiting-login mirror cannot cancel a processing task", async () => {
    const { db, api, start, close } = setup(file);
    let stale;
    api.readJsonValue = () => stale || db.task;
    db.onTick = () => {
      if (!stale) {
        stale = { ...db.task };
        close();
        db.task.status = "processing";
      } else {
        stale = null;
        db.task.status = "success";
      }
    };
    await start();
    assert.equal(db.checks, 1);
  });

  test(label + ": delayed cleanup checks the persisted nonce before touching a replacement", async () => {
    const { db, api, nonce } = setup(file);
    db.task = { nonce: "new", status: "pending" };
    api.readJsonValue = () => ({ nonce, status: "awaiting-login" });
    await api.clearDeleteBridgeTask(nonce);
    assert.equal(db.task?.nonce, "new");
  });

  test(label + ": canceled or already claimed tasks cannot send a delete from an obsolete bridge", async () => {
    const { db, api, nonce } = setup(file);
    const old = { version: 1, nonce, subjectId: 101, expectedUsername: "account",
      createdAt: db.clock, status: "awaiting-login" };
    api.readJsonValue = () => old;
    for (const newer of [null, { ...old, nonce: "new" }, { ...old, status: "processing" }]) {
      db.task = newer;
      await api.runBangumiDeleteBridgePage();
      assert.equal(db.removes, 0);
      assert.equal(db.task, newer);
    }
    db.task = old;
    await Promise.all([api.runBangumiDeleteBridgePage(), api.runBangumiDeleteBridgePage()]);
    assert.equal(db.removes, 1);
    assert.equal(db.task.status, "success");
  });

  test(label + ": reloaded and stale bridge pages preserve a claim and terminal results", async () => {
    const { api, db, nonce } = setup(file);
    const pending = { version: 1, nonce, subjectId: 101, expectedUsername: "account", createdAt: db.clock, status: "pending" };
    for (const newer of [
      { ...pending, status: "processing", processingAt: db.clock },
      { ...pending, status: "success", completedAt: db.clock },
      { ...pending, status: "error", errorCode: "remove-token-missing", completedAt: db.clock },
    ]) {
      db.task = newer;
      api.parseBangumiWebUsername = () => "other-account";
      for (const snapshot of [newer, pending]) {
        api.readJsonValue = () => snapshot;
        await api.runBangumiDeleteBridgePage();
        await api.failBangumiDeleteBridgeFromPage("bridge-failed");
        assert.equal(db.task, newer);
      }
      assert.equal(await api.updateDeleteBridgeTask(pending, { status: "success", completedAt: db.clock }), false);
      assert.equal(db.removes, 0);
    }
  });

  test(label + ": malformed statuses never authorize a delete", async () => {
    const { api, db, nonce } = setup(file);
    for (const status of [["pending"], ["awaiting-login"], ["processing"], null]) {
      db.task = { version: 1, nonce, subjectId: 101, expectedUsername: "account", createdAt: db.clock, status };
      assert.equal(api.isActiveDeleteBridgeTask(db.task), false);
      assert.equal(api.isValidDeleteBridgeTask(db.task, nonce, 101), false);
      await api.runBangumiDeleteBridgePage();
      assert.equal(db.removes, 0);
    }
  });

  test(label + ": only the original processing claim can publish success or failure", async () => {
    const { api, db, nonce } = setup(file);
    const pending = { version: 1, nonce, subjectId: 101, expectedUsername: "account", createdAt: db.clock, status: "pending" };
    for (const replacement of [{ status: "success" }, { status: "error", errorCode: "account-mismatch" }, { processingAt: 999 }]) {
      for (const ok of [true, false]) {
        db.task = pending;
        let current;
        api.fetch = async () => {
          assert.equal(db.task.status, "processing");
          current = db.task = { ...db.task, ...replacement };
          return { ok, text: async () => "done" };
        };
        await api.runBangumiDeleteBridgePage();
        assert.equal(db.task, current);
      }
    }
    db.task = pending;
    api.fetch = async () => ({ ok: true, text: async () => { throw new Error("lost response"); } });
    await api.runBangumiDeleteBridgePage();
    assert.equal(db.task.status, "error");
    assert.equal(db.task.errorCode, "remove-request-failed");
  });

  test(label + ": a delayed claim rechecks account identity and TTL under the Web Lock", async () => {
    const { api, db, nonce } = setup(file);
    const pending = { version: 1, nonce, subjectId: 101, expectedUsername: "account", createdAt: db.clock, status: "pending" };
    for (const change of ["username", "expired"]) {
      db.task = pending;
      api.navigator.locks = { request: async (key, options, callback) => {
        assert.equal(key, api.BINDINGS_LOCK_NAME);
        assert.equal(options.mode, "exclusive");
        if (change === "username") db.task = { ...pending, expectedUsername: "replacement" };
        else db.clock += api.DELETE_BRIDGE_TTL_MS + 1;
        return callback();
      } };
      await api.runBangumiDeleteBridgePage();
      assert.equal(db.removes, 0);
      if (change === "username") assert.equal(db.task.status, "pending");
      else assert.equal(db.task.errorCode, "task-expired");
    }
  });

  test(label + ": deletion polls six fresh reads in one scope and requires a 404", async () => {
    for (const deleted of [false, true]) {
      const { api, calls, delays, confirm } = verificationFixture(file, count => {
        if (count === 2) throw Object.assign(new Error("unavailable"), { status: 503 });
        if (count === 3) return undefined;
        return count === 6 && deleted ? null : { type: 3 };
      });
      assert.equal(await confirm(), deleted);
      assert.equal(calls.length, 6);
      assert.deepEqual(delays, [500, 500, 500, 500, 500]);
      assert.equal(api.pendingRequests.size, 0);
      const scope = calls[0].options.relayScope;
      assert.equal(scope.closed, true);
      for (const { method, url, options } of calls) {
        assert.equal(method, "GET");
        assert.equal(url, "https://api.bgm.tv/v0/users/a%2Fb/collections/101");
        assert.equal(options.authToken, "snapshot");
        assert.equal(options.allow404, true);
        assert.equal(options.dedup, false);
        assert.equal(options.relayScope, scope);
      }
    }
  });

  test(label + ": declining a relay ends deletion verification without another prompt", async () => {
    const { calls, delays, prompts, confirm } = verificationFixture(file, () => {
      throw Object.assign(new Error("network"), { isTransportFailure: true, transportKind: "connection", status: 0 });
    });
    assert.equal(await confirm(), false);
    assert.equal(calls.length, 1);
    assert.equal(prompts.length, 1);
    assert.equal(calls[0].options.relayScope.choice, "cancel");
    assert.equal(calls[0].options.relayScope.closed, true);
    assert.deepEqual(delays, []);
  });
}

test("extension: only the opened tab can notify its opener of closure after a worker restart", async () => {
  const worker = readSource(path.join(repoRoot, "extension/background.js"));
  const source = readSource(EXTENSION_PATH);
  const parent = { id: 7, url: "https://www.bilibili.com/video/BV1234567890" };
  const events = new Set(), messages = [], stored = {};
  const event = () => ({ addListener() {} });
  const storage = {
    get(key, cb) { cb({ [key]: stored[key] }); },
    set(data, cb) { Object.assign(stored, data); cb?.(); },
    remove(key, cb) { delete stored[key]; cb?.(); },
  };
  let onRemoved, onMessage;
  function restart() {
    runInSandbox(worker, {
      URL,
      chrome: {
        storage: { session: storage, local: storage },
        commands: { onCommand: event() }, windows: { onFocusChanged: event() },
        runtime: { onInstalled: event(), onStartup: event(), onMessage: { addListener: cb => { onMessage = cb; } } },
        tabs: {
          onActivated: event(), onUpdated: event(), onRemoved: { addListener: cb => { onRemoved = cb; } },
          create(opts, cb) { cb({ ...opts, id: 21 }); },
          sendMessage(id, msg, cb) {
            messages.push(id);
            for (const listener of events) listener(msg, {}, () => {});
            cb?.();
          },
        },
      },
    });
  }
  restart();
  const api = runInSandbox(extractFunction(source, "GM_openInTab"), {
    isExtensionRuntimeAvailable: () => true,
    chrome: { runtime: {
      sendMessage: (msg, cb) => onMessage(msg, { tab: parent, frameId: 0 }, cb),
      onMessage: { addListener: cb => events.add(cb), removeListener: cb => events.delete(cb) },
    } },
  });
  const tab = api.GM_openInTab("https://bgm.tv/subject/101?biligumi_delete_bridge=" + "a".repeat(32));
  await tab.ready;
  restart();
  onRemoved(20);
  await new Promise(setImmediate);
  assert.equal(tab.closed, false);
  onRemoved(21);
  await new Promise(setImmediate);
  assert.equal(tab.closed, true);
  assert.deepEqual(messages, [7]);
  assert.equal(events.size, 0);
});
