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
    "withBindingsLock",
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
      "DELETE_BRIDGE_PARAM", "BGM_WEB_BASE"]),
    STORAGE: extractObjectConstant(source, "STORAGE"), state: {}, render() {}, navigator: {}, bindingsUpdateQueue: Promise.resolve(),
    Date: { now: () => db.clock }, createDeleteBridgeNonce: () => nonce,
    readJsonValue: () => db.task, readJsonValueFresh: async () => db.task,
    writeJsonValueAsync: async (_key, value) => { db.task = value; },
    GM_deleteValue: () => { db.task = null; }, GM_deleteValueAsync: async () => { db.task = null; },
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

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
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
