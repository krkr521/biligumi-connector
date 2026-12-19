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
    "withBindingsLock", "withDeleteBridgeIntent", "failBangumiDeleteBridgeFromPage", "getDeleteBridgeErrorMessage",
  ];
  const nonce = "a".repeat(32);
  const db = { clock: 1000, opens: 0, checks: 0, removes: 0, task: null, intents: new Map() };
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
    readValueFresh: async key => key === api.STORAGE.token ? "token" : "",
    readJsonValue: () => db.task,
    readJsonValueFresh: async key => key === api.STORAGE.deleteBridge ? db.task : db.intents.get(key) ?? null,
    writeJsonValueAsync: async (key, value) => {
      if (key === api.STORAGE.deleteBridge) db.task = value;
      else db.intents.set(key, value);
    },
    deleteValueAsync: async key => {
      if (key === api.STORAGE.deleteBridge) db.task = null;
      else db.intents.delete(key);
    },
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

function failNextClaimRelease(api, onFailure) {
  const write = api.writeJsonValueAsync;
  const remove = api.deleteValueAsync;
  const key = api.STORAGE.deleteBridge + ".claim";
  api.deleteValueAsync = async k => {
    if (k === key) throw new Error("storage unavailable");
    return remove(k);
  };
  api.writeJsonValueAsync = async (k, value) => {
    if (k !== key || value !== null) return write(k, value);
    api.deleteValueAsync = remove;
    api.writeJsonValueAsync = write;
    onFailure?.();
    throw new Error("storage unavailable");
  };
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
  test(label + ": deletion rechecks the saved account after waiting for the storage lock", async () => {
    for (const saved of ["another account", "", null]) {
      const { api, db, start } = setup(file);
      const held = Promise.withResolvers();
      const entered = Promise.withResolvers();
      let token = "token";
      api.state.token = token;
      api.navigator.locks = { request: async (_name, _options, callback) => {
        entered.resolve();
        await held.promise;
        return callback();
      } };
      api.readValueFresh = async key => {
        assert.equal(key, api.STORAGE.token);
        if (token === null) throw new Error("storage unavailable");
        return token;
      };
      db.onTick = () => { db.task.status = "success"; };
      const deletion = start();
      await entered.promise;
      token = saved; // The other tab's change event has not arrived here yet.
      held.resolve();
      await assert.rejects(deletion, saved === null ? /storage unavailable/ : /账号已切换/);
      assert.equal(db.task, null);
      assert.equal(db.opens, 0);
      assert.equal(db.checks, 0);
    }
  });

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

  test(label + ": only another subject's unclaimed login can safely block deletion", async () => {
    for (const [patch, safe] of [
      [{}, true], [{ status: "awaiting-login", loginRequestedAt: 1000 }, true],
      [{ subjectId: 101 }, false], [{ subjectId: 0 }, false], [{ subjectId: "202" }, false],
      [{ expectedUsername: "other" }, false], [{ version: 2 }, false],
      [{ nonce: "invalid" }, false], [{ nonce: "a".repeat(32) }, false],
      [{ status: "processing", processingAt: 1000 }, false],
      [{ processingAt: 1000 }, false], [{ completedAt: 1000 }, false],
    ]) {
      const { db, start } = setup(file);
      const existing = db.task = {
        version: 1, nonce: "b".repeat(32), subjectId: 202, expectedUsername: "account",
        createdAt: db.clock, status: "pending", ...patch,
      };
      await assert.rejects(start(), error => {
        assert.match(error.message, /删除操作正在/);
        assert.equal(error.deleteNotSent === true, safe, JSON.stringify(patch));
        return true;
      });
      assert.equal(db.task, existing);
      assert.equal(db.opens, 0);
    }
  });

  test(label + ": only the original unclaimed delete task can report a preflight failure", async () => {
    for (const [errorCode, extra, safe] of [
      ["task-invalid", {}, true], ["task-expired", {}, true], ["bridge-failed", {}, true],
      ["task-expired", { processingAt: 1001 }, false], ["bridge-failed", { processingAt: 1001 }, false],
      ["remove-request-failed", {}, false], ["account-change", {}, false], ["unknown", {}, false],
      ["account-mismatch", { expectedUsername: "other" }, false], ["remove-token-missing", { subjectId: 202 }, false],
      ["account-mismatch", { createdAt: 999 }, false], ["remove-token-missing", { version: 2 }, false],
    ]) {
      const { db, start } = setup(file);
      db.onTick = () => {
        db.task = { ...db.task, status: "error", errorCode, completedAt: db.clock, ...extra };
      };
      await assert.rejects(start(), error => {
        assert.equal(error.deleteNotSent === true, safe, errorCode + JSON.stringify(extra));
        return true;
      });
    }
  });

  test(label + ": failed local cleanup cannot replace a verified result or prevent closing the bridge", async () => {
    for (const status of ["success", "error"]) {
      const { api, db, bridge, start } = setup(file);
      bridge.close = () => { bridge.closed = true; };
      db.onTick = () => { db.task.status = status; db.task.errorCode = "remove-token-missing"; };
      const write = api.writeJsonValueAsync;
      const remove = api.deleteValueAsync;
      api.console = { warn() {} };
      api.deleteValueAsync = async () => { throw new Error("storage unavailable"); };
      api.writeJsonValueAsync = async (key, value) => {
        if (value === null) throw new Error("storage unavailable");
        return write(key, value);
      };
      if (status === "success") await start();
      else await assert.rejects(start(), /删除令牌/);
      assert.equal(db.checks, status === "success" ? 1 : 0);
      assert.equal(bridge.closed, true);
      assert.equal(db.task.status, status);
      // A leftover terminal record does not block another deletion.
      api.deleteValueAsync = remove;
      api.writeJsonValueAsync = write;
      api.createDeleteBridgeNonce = () => "b".repeat(32);
      db.onTick = () => { db.task.status = "success"; };
      await api.requestBangumiFirstPartyDelete(202, "account", "token");
      assert.equal(db.task, null);
    }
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

  test(label + ": a failed cancellation write still reports the storage error", async () => {
    const { api, db, start, close } = setup(file);
    api.console = { warn() {} };
    db.onTick = () => {
      close();
      api.writeJsonValueAsync = async () => { throw new Error("storage unavailable"); };
    };
    await assert.rejects(start(), /storage unavailable/);
    assert.equal(db.task.status, "awaiting-login");
    assert.equal(db.checks, 0);
  });

  test(label + ": delayed cleanup checks the persisted nonce before touching a replacement", async () => {
    const { db, api, nonce } = setup(file);
    db.task = { nonce: "new", status: "pending" };
    api.readJsonValue = () => ({ nonce, status: "awaiting-login" });
    await api.clearDeleteBridgeTask(nonce);
    assert.equal(db.task?.nonce, "new");
  });

  test(label + ": a second subject can start between the first remove and its opener's next poll", async () => {
    for (const confirmed of [true, false]) {
      const { api, db, start } = setup(file);
      const checks = [], tabs = [];
      const polls = [Promise.withResolvers(), Promise.withResolvers()];
      const resume = [Promise.withResolvers(), Promise.withResolvers()];
      api.GM_openInTab = () => {
        const tab = { closed: false, close() { this.closed = true; } };
        tabs.push(tab);
        return tab;
      };
      let index = 0;
      api.sleep = async () => {
        const i = index++;
        polls[i].resolve();
        await resume[i].promise;
      };
      api.tryConfirmCollectionDeletedViaApi = async (...args) => { checks.push(args); return confirmed; };
      const first = start().catch(error => error);
      await polls[0].promise;
      await api.runBangumiDeleteBridgePage();
      assert.equal(db.task.status, "success");
      const nonce = "b".repeat(32);
      api.createDeleteBridgeNonce = () => nonce;
      const second = api.requestBangumiFirstPartyDelete(202, "account", "token");
      await polls[1].promise;
      resume[0].resolve();
      const result = await first;
      assert.equal(db.task.nonce, nonce);
      assert.equal(db.task.status, "pending");
      assert.deepEqual(tabs.map(tab => tab.closed), [true, false]);
      api.location = { pathname: "/subject/202", search: "?biligumi_delete_bridge=" + nonce };
      await api.runBangumiDeleteBridgePage();
      resume[1].resolve();
      await second;
      assert.equal(db.task, null);
      assert.equal(db.removes, 2);
      assert.equal(db.checks, 1);
      assert.deepEqual(checks, [[101, "token", "account"]]);
      if (confirmed) assert.equal(result, undefined);
      else assert.match(result.message, /替换|取消/);
    }
  });

  test(label + ": a replacement during the grace period stops polling the old status immediately", async () => {
    const { api, db, start } = setup(file);
    let polls = 0;
    db.onTick = () => {
      if (++polls === 1) {
        db.task.status = "processing";
        db.clock += api.DELETE_BRIDGE_TTL_MS;
      } else if (polls === 2) {
        db.task = { ...db.task, nonce: "b".repeat(32), subjectId: 202, status: "pending", createdAt: db.clock };
      }
    };
    api.tryConfirmCollectionDeletedViaApi = async () => { db.checks++; return true; };
    await start();
    assert.equal(db.task.subjectId, 202);
    assert.equal(db.checks, 1);
    assert.equal(polls, 2);
  });

  test(label + ": separate origin locks cannot cancel an active claim or delete after cancellation", async () => {
    for (const first of ["claim", "cancel", "stale cleanup"]) {
      const { api, db, nonce } = setup(file);
      db.task = { version: 1, nonce, subjectId: 101, expectedUsername: "account", createdAt: db.clock, status: "awaiting-login" };
      // Let the two origins enter their Web Locks independently and pause
      // one immediately after reading the shared task but before writing it.
      api.withBindingsLock = async operation => operation();
      const read = api.readJsonValueFresh;
      const entered = Promise.withResolvers();
      const release = Promise.withResolvers();
      let reads = 0;
      api.readJsonValueFresh = async key => {
        const value = await read(key);
        if (key === api.STORAGE.deleteBridge && ++reads === (first === "cancel" ? 2 : 1)) {
          entered.resolve();
          await release.promise;
        }
        return value;
      };
      const cancel = () => api.clearDeleteBridgeTask(nonce, "awaiting-login");
      const claim = () => api.runBangumiDeleteBridgePage();
      const paused = first === "claim" ? claim() : cancel();
      await entered.promise;
      if (first === "claim") assert.equal(await cancel(), false);
      else await claim();
      release.resolve();
      await paused;
      assert.equal(db.removes, first === "cancel" ? 0 : 1, first);
      assert.equal(db.task?.status, first === "cancel" ? undefined : "success", first);
      assert.equal(db.intents.size, 0);
    }
  });

  test(label + ": a suspended tab discards its snapshot when its own intent expires", async () => {
    for (const first of ["claim", "cancel", "replace"]) {
      const { api, db, nonce } = setup(file);
      db.task = { version: 1, nonce, subjectId: 101, expectedUsername: "account", createdAt: db.clock, status: "awaiting-login" };
      api.withBindingsLock = async callback => callback();
      api.createDeleteBridgeNonce = () => "b".repeat(32);
      if (first === "replace") db.clock += api.DELETE_BRIDGE_TTL_MS + 1;
      const entered = Promise.withResolvers();
      const gate = Promise.withResolvers();
      const read = api.readJsonValueFresh;
      let reads = 0;
      api.readJsonValueFresh = async key => {
        const observed = await read(key);
        if (key === api.STORAGE.deleteBridge && ++reads === (first === "claim" ? 1 : 2)) {
          entered.resolve();
          await gate.promise;
        }
        return observed;
      };
      const cancel = () => api.clearDeleteBridgeTask(nonce, "awaiting-login");
      const claim = () => api.runBangumiDeleteBridgePage();
      const paused = first === "claim" ? claim() : first === "cancel" ? cancel()
        : assert.rejects(api.requestBangumiFirstPartyDelete(202, "account", "token"), /删除操作正在/);
      await entered.promise;
      db.clock += api.DELETE_BRIDGE_GRACE_MS + 1;
      if (first === "claim") assert.equal(await cancel(), true);
      else await claim();
      gate.resolve();
      await paused;
      assert.equal(db.opens, 0);
      assert.equal(db.removes, first === "cancel" ? 1 : 0);
      assert.equal(db.task?.status, { claim: undefined, cancel: "success", replace: "error" }[first]);
      assert.equal(db.intents.size, 0);
    }
  });

  test(label + ": an expiring claim or terminal write cannot be overtaken by a new deletion", async () => {
    for (const phase of ["processing", "success"]) {
      const { api, db, nonce } = setup(file);
      db.task = { version: 1, nonce, subjectId: 101, expectedUsername: "account", createdAt: db.clock, status: "awaiting-login" };
      api.withBindingsLock = async callback => callback();
      api.createDeleteBridgeNonce = () => "b".repeat(32);
      const entered = Promise.withResolvers();
      const gate = Promise.withResolvers();
      const write = api.writeJsonValueAsync;
      api.writeJsonValueAsync = async (key, value) => {
        if (key === api.STORAGE.deleteBridge && value.status === phase) {
          entered.resolve();
          await gate.promise;
        }
        return write(key, value);
      };
      const expires = db.clock + api.DELETE_BRIDGE_TTL_MS;
      db.clock = expires - 1;
      if (phase === "success") {
        api.fetch = async () => {
          db.removes++;
          db.clock = expires + api.DELETE_BRIDGE_GRACE_MS;
          return { ok: true, text: async () => "done" };
        };
      }
      const old = api.runBangumiDeleteBridgePage();
      await entered.promise;
      db.clock += 2;
      await assert.rejects(api.requestBangumiFirstPartyDelete(202, "account", "token"), /删除操作正在/);
      assert.equal(db.opens, 0);
      gate.resolve();
      await old;
      assert.equal(db.removes, phase === "processing" ? 0 : 1);
      assert.equal(db.task.status, phase === "processing" ? "error" : "success");
      assert.equal(db.intents.size, 0);
      db.onTick = () => { assert.equal(db.task.subjectId, 202); db.task.status = "success"; };
      await api.requestBangumiFirstPartyDelete(202, "account", "token");
      assert.equal(db.opens, 1);
      assert.equal(db.task, null);
    }
  });

  test(label + ": an abandoned processing write releases only its own unsent claim", async () => {
    for (const phase of ["expired reply", "failed release", "new claim", "new task"]) {
      const { api, db, nonce } = setup(file);
      db.task = { version: 1, nonce, subjectId: 101, expectedUsername: "account", createdAt: db.clock, status: "pending" };
      let replacement;
      if (phase === "failed release") {
        failNextClaimRelease(api);
      } else {
        const write = api.writeJsonValueAsync;
        api.writeJsonValueAsync = async (key, value) => {
          await write(key, value);
          if (key !== api.STORAGE.deleteBridge || value?.status !== "processing") return;
          // The write is durable, but this tab is suspended before the reply.
          db.clock += api.DELETE_BRIDGE_GRACE_MS + 1;
          if (phase === "new claim") replacement = db.task = { ...value, processingAt: db.clock };
          if (phase === "new task") replacement = db.task = { ...value, nonce: "b".repeat(32) };
        };
      }
      await api.runBangumiDeleteBridgePage().catch(() => api.failBangumiDeleteBridgeFromPage("bridge-failed"));
      assert.equal(db.removes, 0);
      if (replacement) {
        assert.equal(db.task, replacement);
        continue;
      }
      assert.equal(db.task.status, "error", phase);
      assert.equal(db.intents.size, 0);
      api.createDeleteBridgeNonce = () => "b".repeat(32);
      db.onTick = () => { db.task.status = "success"; };
      await api.requestBangumiFirstPartyDelete(202, "account", "token");
      assert.equal(db.task, null);
    }
  });

  test(label + ": an expired login handoff reports failure without disturbing a newer login", async () => {
    for (const changed of [false, true]) {
      const { api, db, nonce } = setup(file);
      db.task = { version: 1, nonce, subjectId: 101, expectedUsername: "account", createdAt: db.clock, status: "pending" };
      api.parseBangumiWebUsername = () => "";
      api.location.assign = () => assert.fail("an abandoned handoff must not navigate");
      const write = api.writeJsonValueAsync;
      let replacement;
      api.writeJsonValueAsync = async (key, value) => {
        await write(key, value);
        if (key !== api.STORAGE.deleteBridge || value?.status !== "awaiting-login") return;
        db.clock += api.DELETE_BRIDGE_GRACE_MS + 1;
        if (changed) replacement = db.task = { ...value, loginRequestedAt: db.clock };
      };
      await api.runBangumiDeleteBridgePage();
      if (changed) assert.equal(db.task, replacement);
      else assert.equal(db.task.status, "error");
      assert.equal(db.removes, 0);
    }
  });

  test(label + ": a failed login intent release cannot invalidate a queued login redirect", async () => {
    const { api, db, nonce } = setup(file);
    db.task = { version: 1, nonce, subjectId: 101, expectedUsername: "account", createdAt: db.clock, status: "pending" };
    let second, redirects = 0;
    api.parseBangumiWebUsername = () => "";
    api.location.assign = () => { redirects++; };
    failNextClaimRelease(api, () => {
      db.clock++;
      second = api.runBangumiDeleteBridgePage();
    });
    await api.runBangumiDeleteBridgePage().catch(() => api.failBangumiDeleteBridgeFromPage("bridge-failed"));
    await second;
    assert.equal(redirects, 1);
    assert.equal(db.task.status, "awaiting-login");
    assert.equal(db.task.loginRequestedAt, db.clock);
  });

  test(label + ": a failed replacement cannot leave an unopened task blocking the next deletion", async () => {
    for (const changed of [false, true]) {
      const { api, db, nonce } = setup(file);
      db.task = { version: 1, nonce, subjectId: 101, expectedUsername: "account", createdAt: db.clock, status: "pending" };
      db.clock += api.DELETE_BRIDGE_TTL_MS + 1;
      api.createDeleteBridgeNonce = () => "b".repeat(32);
      const write = api.writeJsonValueAsync;
      let replacement = null;
      api.writeJsonValueAsync = async (key, value) => {
        await write(key, value);
        if (key !== api.STORAGE.deleteBridge || value?.subjectId !== 202) return;
        db.clock += api.DELETE_BRIDGE_GRACE_MS + 1;
        if (changed) replacement = db.task = { ...value, nonce: "c".repeat(32) };
      };
      await assert.rejects(api.requestBangumiFirstPartyDelete(202, "account", "token"), /删除操作正在/);
      assert.equal(db.opens, 0);
      assert.equal(db.task, replacement);
      if (changed) continue;
      api.createDeleteBridgeNonce = () => "d".repeat(32);
      db.onTick = () => { db.task.status = "success"; };
      await api.requestBangumiFirstPartyDelete(303, "account", "token");
      assert.equal(db.task, null);
    }
  });

  test(label + ": a new deletion can replace an abandoned intent without a late result overwriting it", async () => {
    const { api, db, nonce } = setup(file);
    const old = db.task = { version: 1, nonce, subjectId: 101, expectedUsername: "account", createdAt: db.clock,
      status: "processing", processingAt: db.clock };
    db.intents.set(api.STORAGE.deleteBridge + ".claim", { nonce, createdAt: db.clock });
    db.clock += api.DELETE_BRIDGE_TTL_MS + api.DELETE_BRIDGE_GRACE_MS + 1;
    api.withBindingsLock = async callback => callback();
    api.createDeleteBridgeNonce = () => "b".repeat(32);
    const write = api.writeJsonValueAsync;
    api.writeJsonValueAsync = async (key, value) => {
      if (key === api.STORAGE.deleteBridge && value.subjectId === 202) {
        assert.equal(await api.updateDeleteBridgeTask(old, { status: "success", completedAt: db.clock }), false);
      }
      return write(key, value);
    };
    db.onTick = () => { assert.equal(db.task.subjectId, 202); db.task.status = "success"; };
    await api.requestBangumiFirstPartyDelete(202, "account", "token");
    assert.equal(db.opens, 1);
    assert.equal(db.task, null);
    assert.equal(db.intents.size, 0);
  });

  test(label + ": stale login cancellation cannot suppress the result of a completed remove request", async () => {
    const { api, db, nonce } = setup(file);
    db.task = { version: 1, nonce, subjectId: 101, expectedUsername: "account", createdAt: db.clock, status: "pending" };
    api.fetch = async () => {
      db.intents.set(api.STORAGE.deleteBridge + ".cancel", { nonce, createdAt: db.clock, intent: "cancel" });
      return { ok: true, text: async () => "done" };
    };
    await api.runBangumiDeleteBridgePage();
    assert.equal(db.task.status, "success");
  });

  test(label + ": even unconditional timeout cleanup cannot remove a processing claim", async () => {
    const { api, db, nonce } = setup(file);
    db.task = { nonce, status: "processing", processingAt: db.clock };
    assert.equal(await api.clearDeleteBridgeTask(nonce), false);
    assert.equal(db.task.status, "processing");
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

  for (const automatic of [false, true]) {
    test(label + ": a previous deletion cannot use the new page's " + (automatic ? "automatic" : "manual") + " relay", async () => {
      for (const mode of ["current", "subject", "return", "account", "clear", "timeout", "replacement", "confirmed"]) {
        const { api: opener, db, bridge } = setup(file);
        const { api, calls, prompts } = verificationFixture(file, count => {
          if (mode === "confirmed" || count > 1) return null;
          throw Object.assign(new Error("network"), { isTransportFailure: true, transportKind: "connection", status: 0 });
        });
        Object.assign(api, {
          STORAGE: opener.STORAGE, location: { href: "https://www.bilibili.com/video/BV1A" },
          BGM_API_AUTO_FALLBACK_PROBE_TIMEOUT_MS: 2000, readValueFresh: async () => automatic ? "1" : "0",
        });
        const source = readSource(file);
        const names = ["captureCollectionOperationContext", "isCollectionOperationContextCurrent",
          "captureRouteContext", "isRouteContextCurrent", "hasAutomaticRelayConsent"];
        runInSandbox(names.map(name => extractFunction(source, name, { async: name === "hasAutomaticRelayConsent" })).join("\n"), api);
        Object.assign(api.state, { accountVersion: 1, token: "token", apiRelayAutoFallbackEnabled: automatic });
        Object.assign(opener, {
          state: api.state, isCollectionOperationContextCurrent: api.isCollectionOperationContextCurrent,
          confirmCollectionDeletedViaApi: api.confirmCollectionDeletedViaApi,
          tryConfirmCollectionDeletedViaApi: api.tryConfirmCollectionDeletedViaApi,
          GM_openInTab() {
            db.task.status = mode === "timeout" ? "awaiting-login" : "processing";
            return bridge;
          },
        });
        const context = api.captureCollectionOperationContext();
        db.onTick = () => {
          if (mode === "account" || mode === "clear") {
            api.state.token = mode === "clear" ? "" : "replacement";
            api.state.accountVersion++;
          } else if (mode !== "current") {
            api.routeRefreshSeq += 2;
            if (mode !== "return") api.state.subjectId = 202;
          }
          if (mode === "timeout") db.clock += opener.DELETE_BRIDGE_TTL_MS + 1;
          else if (mode === "replacement") db.task = null;
          else db.task.status = "success";
        };
        const deletion = opener.requestBangumiFirstPartyDelete(101, "account", "token", context);
        if (mode === "confirmed" || (mode === "current" && automatic)) await deletion;
        else await assert.rejects(deletion, /无法确认|替换|超时/);
        assert.equal(prompts.length, !automatic && mode === "current" ? 1 : 0, mode);
        assert.equal(calls.length, automatic && mode === "current" ? 2 : 1, mode);
        assert.equal(calls[0].url, "https://api.bgm.tv/v0/users/account/collections/101");
        assert.equal(calls[0].options.authToken, "token");
        if (mode !== "current") assert.equal(calls[0].options.maxRetries, 0, mode);
        if (calls[1]) assert.match(calls[1].url, /^https:\/\/api\.bgmapi\.com\//);
      }
    });
  }
}

test("extension: after an opener reload only a matching closed login can be replaced", async () => {
  for (const status of ["pending", "awaiting-login", "processing"]) {
    for (const closed of [false, true]) {
      const { api, db, nonce } = setup(EXTENSION_PATH);
      const task = db.task = { version: 1, nonce, subjectId: 101, expectedUsername: "account", createdAt: db.clock, status };
      api.createDeleteBridgeNonce = () => "b".repeat(32);
      const read = api.readValueFresh;
      api.readValueFresh = async key => key === api.STORAGE.deleteBridge + ".closed"
        ? closed ? nonce : "c".repeat(32) : read(key);
      if (closed && status !== "processing") {
        // Restoring a closed browser tab must not dispatch the old removal.
        await api.runBangumiDeleteBridgePage();
        assert.equal(db.removes, 0);
        db.onTick = () => { db.task.status = "success"; };
        await api.requestBangumiFirstPartyDelete(202, "account", "token");
        assert.equal(db.opens, 1);
        assert.equal(db.checks, 1);
      } else {
        await assert.rejects(api.requestBangumiFirstPartyDelete(202, "account", "token"), /删除操作正在/);
        assert.equal(db.opens, 0);
        assert.deepEqual(db.task, task);
      }
    }
  }
});

test("extension: a close notification cannot overtake a claim being written", async () => {
  const { api, db, nonce } = setup(EXTENSION_PATH);
  db.task = { version: 1, nonce, subjectId: 101, expectedUsername: "account", createdAt: db.clock, status: "awaiting-login" };
  api.createDeleteBridgeNonce = () => "b".repeat(32);
  const read = api.readValueFresh;
  api.readValueFresh = async key => {
    if (key !== api.STORAGE.deleteBridge + ".closed") return read(key);
    db.task = { ...db.task, status: "processing", processingAt: db.clock };
    return nonce;
  };
  await assert.rejects(api.requestBangumiFirstPartyDelete(202, "account", "token"), /正在更新/);
  assert.equal(db.opens, 0);
  assert.equal(db.task.status, "processing");
  assert.equal(db.task.nonce, nonce);
});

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
  const key = "biligumi.deleteBridge";
  stored[key] = JSON.stringify({ status: "awaiting-login", nonce: "a".repeat(32) });
  onRemoved(20);
  await new Promise(setImmediate);
  assert.equal(tab.closed, false);
  assert.equal(stored[key + ".closed"], undefined);
  onRemoved(21);
  await new Promise(setImmediate);
  assert.equal(tab.closed, true);
  assert.deepEqual(messages, [7]);
  assert.equal(events.size, 0);
  assert.equal(stored[key + ".closed"], "a".repeat(32));
  assert.equal(JSON.parse(stored[key]).status, "awaiting-login", "the worker cannot overwrite a changing task");
});
