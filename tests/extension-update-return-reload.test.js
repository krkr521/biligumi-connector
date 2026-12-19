"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { repoRoot } = require("./_source");

const source = fs.readFileSync(path.join(repoRoot, "extension", "background.js"), "utf8");
const pendingKey = "biligumi.extensionUpdatePendingTabs";
const videoA = "https://www.bilibili.com/video/BV1111111111";
const videoB = "https://www.bilibili.com/video/BV2222222222";

function createWorker({
  store = {},
  session = true,
  supportsImmediate = true,
  tabs = [
    { id: 1, windowId: 10, url: videoA, active: false, status: "complete" },
    { id: 2, windowId: 11, url: videoB, active: false, status: "complete" },
  ],
  version = "0.3.27",
  now = 1_700_000_000_000,
} = {}) {
  const listeners = {};
  const reloaded = [];
  const tabMap = new Map(tabs.map((tab) => [tab.id, tab]));
  const event = (name) => ({ addListener(listener) { listeners[name] = listener; } });
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const area = {
    get(key, callback) {
      queueMicrotask(() => callback(key === null ? clone(store)
        : { [key]: Object.hasOwn(store, key) ? clone(store[key]) : undefined }));
    },
    set(items, callback) {
      queueMicrotask(() => {
        for (const [key, value] of Object.entries(items)) store[key] = clone(value);
        callback();
      });
    },
    remove(key, callback) {
      queueMicrotask(() => {
        for (const name of [key].flat()) delete store[name];
        callback();
      });
    },
  };
  const sandbox = {
    URL,
    Date: class extends Date { static now() { return now; } },
    chrome: {
      runtime: {
        onMessage: event("message"),
        onInstalled: event("installed"),
        onStartup: event("startup"),
        getManifest: () => ({ version }),
      },
      scripting: {
        async executeScript({ target, func, injectImmediately }) {
          const tab = tabMap.get(target.tabId);
          if (!supportsImmediate && injectImmediately !== undefined) throw new Error("Unexpected property: injectImmediately");
          if (tab.documentIdle && !injectImmediately) await tab.documentIdle;
          const timeOrigin = tab.timeOrigin ?? now - 5000;
          if (timeOrigin === "blocked") throw new Error("No site access");
          const result = vm.runInNewContext(`(${func})()`, {
            performance: { timeOrigin }, document: { readyState: tab.readyState ?? "complete" },
          });
          return [{ result }];
        },
      },
      commands: { onCommand: event("command") },
      storage: { local: area, session: session ? area : undefined },
      tabs: {
        onActivated: event("activated"),
        onUpdated: event("updated"),
        onRemoved: event("removed"),
        query(query, callback) {
          queueMicrotask(() => callback(Array.from(tabMap.values()).filter((tab) => {
            if (query.url) return /^https:\/\/www\.bilibili\.com\/(?:video|bangumi\/play)\//.test(tab.url);
            if (query.active && query.windowId !== undefined) return tab.active && tab.windowId === query.windowId;
            return query.active ? tab.active : true;
          })));
        },
        get(tabId, callback) { queueMicrotask(() => callback(tabMap.get(tabId))); },
        reload(tabId, callback) {
          reloaded.push(tabId);
          queueMicrotask(callback);
        },
      },
      windows: { WINDOW_ID_NONE: -1, onFocusChanged: event("focused") },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(source.replace(/\}\)\(\);\s*$/, `
    globalThis.waitForPendingUpdate = () => Promise.all([pendingUpdateQueue, runtimeStateUpdateQueue]);
  })();`), sandbox);
  return {
    store,
    area,
    tabMap,
    reloaded,
    emit: listeners,
    wait: () => sandbox.waitForPendingUpdate(),
    setNow: (value) => { now = value; },
  };
}

test("first upgrade marks all existing Bilibili tabs and reloads each only on return", async () => {
  const worker = createWorker({
    tabs: [
      { id: 1, windowId: 10, url: videoA, active: false, status: "complete" },
      { id: 2, windowId: 11, url: videoB, active: true, status: "complete" },
      { id: 3, windowId: 11, url: "https://www.bilibili.com/", active: false, status: "complete" },
      { id: 4, windowId: 11, url: videoA, active: false, status: "loading" },
      { id: 5, windowId: 11, url: videoA, active: false, status: "complete", discarded: true },
    ],
  });
  worker.emit.installed({ reason: "update", previousVersion: "0.3.26" });
  await worker.wait();
  assert.deepEqual(worker.store[pendingKey].tabs.map((tab) => tab.id), [1, 2]);
  assert.equal(worker.store[pendingKey].oldVersion, "0.3.26");
  assert.equal(worker.store[pendingKey].newVersion, "0.3.27");
  assert.deepEqual(worker.reloaded, [], "upgrade must not interrupt the active video");

  worker.tabMap.get(1).active = true;
  worker.emit.activated({ tabId: 1, windowId: 10 });
  worker.emit.focused(10);
  await worker.wait();
  assert.deepEqual(worker.reloaded, [1], "activation and focus must not reload twice");
  assert.deepEqual(worker.store[pendingKey].tabs.map((tab) => tab.id), [2]);

  worker.emit.focused(11);
  await worker.wait();
  assert.deepEqual(worker.reloaded, [1, 2]);
  assert.equal(worker.store[pendingKey], undefined);
});

test("a pending update never reloads a document that navigated while its marker was being consumed", async () => {
  for (const change of [{ url: "https://example.org/draft" }, { url: videoB }, { status: "loading" },
    { pendingUrl: "https://example.org/draft" }, { discarded: true }, { active: false }]) {
    const tab = { id: 1, windowId: 10, url: videoA, active: true, status: "complete" };
    const worker = createWorker({ tabs: [tab] });
    worker.emit.installed({ reason: "update", previousVersion: "0.3.26" });
    await worker.wait();
    const remove = worker.area.remove;
    worker.area.remove = (key, callback) => {
      if (key === pendingKey) Object.assign(tab, change);
      remove(key, callback);
    };
    worker.emit.activated({ tabId: 1, windowId: 10 });
    await worker.wait();
    assert.deepEqual(worker.reloaded, [], JSON.stringify(change));
    worker.area.remove = remove;
    if (change.active === false) {
      tab.active = true;
      worker.emit.activated({ tabId: 1, windowId: 10 });
      await worker.wait();
      assert.deepEqual(worker.reloaded, [1]);
    }
    assert.equal(worker.store[pendingKey], undefined);
  }
});

test("pending tabs survive MV3 worker suspension; ordinary switches before a real upgrade do nothing", async () => {
  const store = {};
  const tabs = [{ id: 7, windowId: 9, url: videoA, active: true, status: "complete" }];
  const first = createWorker({ store, tabs });
  first.emit.activated({ tabId: 7, windowId: 9 });
  first.emit.installed({ reason: "update", previousVersion: "0.3.27" });
  await first.wait();
  assert.deepEqual(first.reloaded, []);
  assert.equal(store[pendingKey], undefined);

  first.emit.installed({ reason: "update", previousVersion: "0.3.26" });
  await first.wait();
  const resumed = createWorker({ store, tabs });
  resumed.emit.activated({ tabId: 7, windowId: 9 });
  await resumed.wait();
  assert.deepEqual(resumed.reloaded, [7]);
  assert.equal(store[pendingKey], undefined);
});

test("SPA URL changes retain the marker, while natural reloads and tab closure clear it", async () => {
  const worker = createWorker();
  worker.emit.installed({ reason: "update", previousVersion: "0.3.26" });
  await worker.wait();

  const tabA = worker.tabMap.get(1);
  tabA.url = `${videoA}?p=2`;
  worker.emit.updated(1, { url: tabA.url }, tabA);
  await worker.wait();
  assert.deepEqual(worker.store[pendingKey].tabs.map((tab) => tab.id), [1, 2]);

  worker.emit.updated(1, { status: "loading" }, { ...tabA, status: "loading", pendingUrl: tabA.url });
  await worker.wait();
  assert.deepEqual(worker.store[pendingKey].tabs.map((tab) => tab.id), [2]);
  tabA.active = true;
  worker.emit.activated({ tabId: 1, windowId: 10 });
  await worker.wait();
  assert.deepEqual(worker.reloaded, []);

  worker.tabMap.delete(2);
  worker.emit.removed(2);
  await worker.wait();
  assert.equal(worker.store[pendingKey], undefined);
});

test("state-only history changes and same-URL reloads both report loading without a URL", async () => {
  for (const kind of ["replaceState", "pushState", "reload", "blocked"]) {
    const tab = { id: 1, windowId: 10, url: videoA, active: false, status: "complete" };
    const options = { tabs: [tab], store: {} };
    const first = createWorker(options);
    first.emit.installed({ reason: "update", previousVersion: "0.3.26" });
    await first.wait();
    const { createdAt } = options.store[pendingKey];
    first.emit.updated(1, { status: "loading" }, { ...tab, status: "loading" });
    if (kind === "reload") tab.timeOrigin = createdAt + 500;
    if (kind === "blocked") tab.timeOrigin = "blocked";
    first.emit.updated(1, { status: "complete" }, tab);
    await first.wait();
    assert.deepEqual(first.reloaded, []);
    const resumed = createWorker({ ...options, now: createdAt + 1000 });
    tab.active = true;
    resumed.emit.activated({ tabId: 1, windowId: 10 });
    resumed.emit.focused(10);
    await resumed.wait();
    assert.deepEqual(resumed.reloaded, kind.endsWith("State") ? [1] : [], kind);
    assert.equal(options.store[pendingKey], undefined);
  }
});

test("a slow child frame cannot hide a completed video document on return", async () => {
  for (const kind of ["child", "pending", "loading", "new document", "blocked", "old Chrome"]) {
    const tab = { id: 1, windowId: 10, url: videoA, active: false, status: "complete" };
    const worker = createWorker({ tabs: [tab], supportsImmediate: kind !== "old Chrome" });
    worker.emit.installed({ reason: "update", previousVersion: "0.3.26" });
    await worker.wait();
    const { createdAt } = worker.store[pendingKey];
    worker.setNow(createdAt + 1000);
    // Inserting an iframe can change tabs.get().status with no onUpdated event.
    Object.assign(tab, { active: true, status: "loading" });
    if (kind === "pending") tab.pendingUrl = videoB;
    if (kind === "loading") tab.readyState = "loading";
    if (kind === "new document") tab.timeOrigin = createdAt + 500;
    if (kind === "blocked") tab.timeOrigin = "blocked";
    worker.emit.activated({ tabId: 1, windowId: 10 });
    worker.emit.focused(10);
    await worker.wait();
    assert.deepEqual(worker.reloaded, kind === "child" ? [1] : [], kind);
    assert.equal(worker.store[pendingKey], undefined);
  }
});

test("a slow new document cannot delay reloading another tab on return", async () => {
  const first = { id: 1, windowId: 10, url: videoA, active: false, status: "complete" };
  const second = { id: 2, windowId: 11, url: videoB, active: false, status: "complete" };
  const worker = createWorker({ tabs: [first, second] });
  worker.emit.installed({ reason: "update", previousVersion: "0.3.26" });
  await worker.wait();
  const { createdAt } = worker.store[pendingKey];
  worker.setNow(createdAt + 1000);
  const idle = Promise.withResolvers();
  Object.assign(first, { active: true, status: "loading", readyState: "loading", timeOrigin: createdAt + 500, documentIdle: idle.promise });
  worker.emit.activated({ tabId: 1, windowId: 10 });
  second.active = true;
  worker.emit.activated({ tabId: 2, windowId: 11 });
  await new Promise(setImmediate);
  const early = worker.reloaded.slice();
  idle.resolve();
  await worker.wait();
  assert.deepEqual(early, [2]);
  assert.deepEqual(worker.reloaded, [2]);
});

test("Chrome reports loading with a new URL for both history updates and full navigations", async () => {
  for (const kind of ["replaceState", "pushState", "navigation", "blocked", "invalid"]) {
    const tab = { id: 1, windowId: 10, url: videoA, active: false, status: "complete" };
    const worker = createWorker({ tabs: [tab] });
    worker.emit.installed({ reason: "update", previousVersion: "0.3.26" });
    await worker.wait();
    const { createdAt } = worker.store[pendingKey];
    worker.setNow(createdAt + 1000);
    tab.url = kind === "replaceState" ? videoA + "?spm_id_from=333.123" : videoB;
    worker.emit.updated(1, { status: "loading", url: tab.url }, { ...tab, status: "loading" });
    if (kind === "navigation") tab.timeOrigin = createdAt + 500;
    if (kind === "blocked") tab.timeOrigin = "blocked";
    if (kind === "invalid") tab.timeOrigin = 0;
    worker.emit.updated(1, { status: "complete" }, tab);
    await worker.wait();
    assert.deepEqual(worker.reloaded, [], "background tab");
    tab.active = true;
    worker.emit.activated({ tabId: 1, windowId: 10 });
    worker.emit.focused(10);
    await worker.wait();
    assert.deepEqual(worker.reloaded, kind.endsWith("State") ? [1] : [], kind);
    assert.equal(worker.store[pendingKey], undefined, kind);
  }
});

test("browser restart, expiry, and version mismatch fail closed", async () => {
  const worker = createWorker();
  worker.emit.installed({ reason: "update", previousVersion: "0.3.26" });
  await worker.wait();
  worker.emit.startup();
  await worker.wait();
  worker.tabMap.get(1).active = true;
  worker.emit.activated({ tabId: 1, windowId: 10 });
  await worker.wait();
  assert.deepEqual(worker.reloaded, []);

  worker.emit.installed({ reason: "update", previousVersion: "0.3.26" });
  await worker.wait();
  worker.setNow(1_700_000_000_000 + 24 * 60 * 60 * 1000 + 1);
  worker.emit.activated({ tabId: 1, windowId: 10 });
  await worker.wait();
  assert.deepEqual(worker.reloaded, []);
  assert.equal(worker.store[pendingKey], undefined);

  worker.store[pendingKey] = {
    oldVersion: "0.3.26",
    newVersion: "0.3.28",
    createdAt: 1_700_000_000_000 + 24 * 60 * 60 * 1000 + 1,
    tabs: [{ id: 1, url: videoA }],
  };
  worker.emit.activated({ tabId: 1, windowId: 10 });
  await worker.wait();
  assert.deepEqual(worker.reloaded, []);
  assert.equal(worker.store[pendingKey], undefined);
});

test("discarded video tabs lose their update marker without a redundant reload", async () => {
  const worker = createWorker();
  worker.emit.installed({ reason: "update", previousVersion: "0.3.26" });
  await worker.wait();
  const first = worker.tabMap.get(1);
  first.discarded = true;
  worker.emit.updated(1, { discarded: true }, first);
  await worker.wait();
  assert.deepEqual(worker.store[pendingKey].tabs.map(tab => tab.id), [2]);
  const second = worker.tabMap.get(2);
  Object.assign(second, { discarded: true, active: true });
  worker.emit.activated({ tabId: 2, windowId: 11 });
  await worker.wait();
  assert.equal(worker.store[pendingKey], undefined);
  assert.deepEqual(worker.reloaded, []);
});

test("legacy local storage keeps runtime IDs across worker suspension but drops them on browser startup", async () => {
  const store = {
    __biligumiOpedRuntimeState: { lastPiPTabId: 9 },
    "__biligumiDeleteBridgeOpener.10": 7,
    "biligumi.bindings": '{"A":101}',
    "biligumi.deleteBridge": "active task",
  };
  const worker = createWorker({ session: false, store, supportsImmediate: false });
  assert.equal(store.__biligumiOpedRuntimeState.lastPiPTabId, 9);
  worker.emit.startup();
  await worker.wait();
  assert.deepEqual(store, { "biligumi.bindings": '{"A":101}', "biligumi.deleteBridge": "active task" });
  worker.emit.installed({ reason: "update", previousVersion: "0.3.26" });
  await worker.wait();
  worker.tabMap.get(1).active = true;
  worker.emit.activated({ tabId: 1, windowId: 10 });
  await worker.wait();
  assert.deepEqual(worker.reloaded, [1], "Chrome 95–101 still reloads completed tabs");
});
