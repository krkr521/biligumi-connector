"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, extractConstants, extractObjectConstant, runInSandbox,
} = require("./_source");

function fixture(file) {
  const source = readSource(file);
  const store = {};
  const api = {
    ...extractConstants(source, ["BINDINGS_LOCK_NAME", "MAX_COLLECTION_SEGMENTS",
      "COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS", "COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES"]),
    STORAGE: extractObjectConstant(source, "STORAGE"),
    state: { pageKey: "original" }, location: { href: "https://www.bilibili.com/video/BVtest" }, routeRefreshSeq: 1, store, writes: [], navigator: {}, bindingsUpdateQueue: Promise.resolve(),
    GM_getValue(key, fallback) {
      if (api.failRead === key) throw new Error("read failed");
      return Object.hasOwn(store, key) ? store[key] : fallback;
    },
    GM_setValue(key, value) {
      if (api.failWrite) throw new Error("write failed");
      api.writes.push(key);
      store[key] = value;
    },
    storageCache: {}, storageCacheRevisions: new Map(), STORAGE_PREFIX: "", isChromeStorageAvailable: () => true,
    isExtensionRuntimeAvailable: () => true, showExtensionReloadRequired() {},
    chrome: { runtime: {}, storage: { local: {
      get(key, done) {
        if (api.failRead === key) throw new Error("read failed");
        done(store);
      },
      set(items, done) {
        const [key, value] = Object.entries(items)[0];
        api.GM_setValue(key, value);
        done();
      },
    } } },
  };
  const names = [
    "readValue", "readValueFresh", "readJsonValueFresh", "parseStoredJsonForUpdate", "tryParseJson",
    "withBindingsLock", "normalizeCollectionMappingRule", "normalizeCollectionMappings",
    "normalizeCollectionSegmentProgress", "updateStoredBindingSubjects", "updateStoredCollectionMappings",
    "updateStoredCollectionSegmentProgress", "migrateCurrentBindingKeys",
    "updateBindings", "mergeBindingKeys", "writeJsonValueAsync", "writeValueAsync", "captureRouteContext", "isRouteContextCurrent",
    ...(file === EXTENSION_PATH
      ? ["beginStorageCacheUpdate", "changeChromeStorage",
        "normalizeStorageKey", "GM_getValue", "GM_getValueFresh", "GM_setValueAsync", "GM_setValuesAsync"]
      : ["writeValue"]),
  ];
  return runInSandbox(names.map(name => extractFunction(source, name, {
    async: source.includes("  async function " + name + "("),
  })).join("\n"), api);
}

for (const [platform, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const updateBindings = "updateBindings";
  const rows = [
    ["bindings", updateBindings, 123],
    ["bindingSubjects", "updateStoredBindingSubjects", { names: ["已保存"] }],
    ["collectionMappings", "updateStoredCollectionMappings",
      [{ seasonKey: "default", sourceStart: 1, sourceEnd: 2, targetStart: 1, subjectId: 123 }]],
    ["collectionSegmentProgress", "updateStoredCollectionSegmentProgress", { completed: [1], updatedAt: Date.now() }],
  ];

  for (const [field, update, row] of rows) {
    test(platform + ": " + field + " keeps the saved data and local snapshot on failed I/O", async () => {
      const api = fixture(file);
      const key = api.STORAGE[field];
      const before = api.store[key] = JSON.stringify({ BVOLD: row });
      const local = api.state[field] = {};
      const add = () => api[update](draft => { draft.BVNEW = row; });
      api.failRead = key;
      await assert.rejects(add(), /read failed/);
      api.failRead = null;
      api.store[key] = "[]";
      await assert.rejects(add(), /格式异常/);
      assert.equal(api.store[key], "[]");
      api.store[key] = before;
      api.failWrite = true;
      await assert.rejects(add(), /write failed|油猴存储不可用/);
      assert.equal(api.store[key], before);
      assert.equal(api.state[field], local);
      assert.deepEqual(local, {});
      assert.deepEqual(api.writes, []);

      api.failWrite = false;
      await add();
      assert.deepEqual(api.writes, [key]);
      const saved = JSON.parse(api.store[key]);
      assert.deepEqual(Object.keys(saved).sort(), ["BVNEW", "BVOLD"]);
      assert.deepEqual(structuredClone(api.state[field]), saved);
    });
  }

  test(platform + ": malformed values cannot be treated as a missing binding map", async () => {
    const api = fixture(file);
    const key = api.STORAGE.bindings;
    api.store[key] = api.storageCache[key] = { old: 123 };
    assert.equal(api.readValue(key, ""), "", "a malformed cached value never escapes as a string");
    for (const [field, update] of rows) {
      const key = api.STORAGE[field];
      for (const raw of [{ old: 123 }, null, "", "{", "null", "[]", "false", "0", '"bad"']) {
        api.store[key] = raw;
        const unexpected = () => assert.fail("the mutator must not run");
        await assert.rejects(api[update](unexpected), /格式异常/);
        assert.equal(api.store[key], raw);
      }
      delete api.store[key];
    }
    assert.deepEqual(api.writes, []);
    delete api.store[key];
    await api[updateBindings](draft => { draft.first = 321; });
    assert.deepEqual(JSON.parse(api.store[key]), { first: 321 });
    api.store[api.STORAGE.deleteBridge] = "null";
    assert.equal(await api.readJsonValueFresh(api.STORAGE.deleteBridge, null), null);
  });

  test(platform + ": a failed migration never publishes the missing alias locally", async () => {
    const api = fixture(file);
    api.state.bindings = { original: 101 };
    api.store[api.STORAGE.bindings] = JSON.stringify(api.state.bindings);
    api.getBindingKeysForCurrentPage = () => ["original", "alias"];
    api.failWrite = true;
    const warning = new Promise(resolve => { api.console = { warn: resolve }; });
    api.migrateCurrentBindingKeys(101, "original");
    assert.equal(api.state.bindings.alias, undefined);
    await warning;
    assert.deepEqual(api.state.bindings, { original: 101 });
    assert.deepEqual(api.writes, []);
  });

  test(platform + ": cancelling a mutation never publishes its draft, even for nested records", async () => {
    const api = fixture(file);
    for (const [field, update, row] of rows) {
      const key = api.STORAGE[field];
      const original = api.store[key] = JSON.stringify({ BVOLD: row });
      await api[update]((draft) => {
        if (field === "bindingSubjects") draft.BVOLD.names.push("discard");
        draft.BVNEW = row;
        return false;
      });
      assert.equal(api.store[key], original);
      assert.equal(api.state[field].BVNEW, undefined);
      if (field === "bindingSubjects") assert.deepEqual([...api.state[field].BVOLD.names], ["已保存"]);
    }
    assert.deepEqual(api.writes, []);
  });

  test(platform + ": storage read and serialization errors reject asynchronously", async () => {
    const api = fixture(file);
    api.failRead = api.STORAGE.bindings;
    await assert.rejects(api.readValueFresh(api.failRead, "{}"), /read failed/);
    const cycle = {};
    cycle.self = cycle;
    await assert.rejects(api.writeJsonValueAsync(api.STORAGE.bindings, cycle), /circular/i);
    assert.deepEqual(api.writes, []);
  });

  test(platform + ": queued migration checks source, aliases, title conflicts and URL under lock", async () => {
    for (const kind of ["deleted", "rebound", "conflict", "navigation", "title", "unchanged"]) {
      const api = fixture(file);
      const gate = Promise.withResolvers();
      const tasks = [];
      api.navigator.locks = { request(name, { mode }, callback) {
        assert.equal(name, api.BINDINGS_LOCK_NAME);
        assert.equal(mode, "exclusive");
        const task = gate.promise.then(callback);
        tasks.push(task);
        return task;
      } };
      const key = api.STORAGE.bindings;
      const source = kind === "title" ? "title:123|series" : "original";
      api.state.bindings = { [source]: 101 };
      api.getBindingKeysForCurrentPage = () => ["original", "alias", "third"];
      const migrate = () => kind === "title" ? api.migrateCurrentBindingKeys(101, "", "series")
        : api.migrateCurrentBindingKeys(101, "original");
      migrate();
      assert.equal(tasks.length, 1);
      if (kind === "navigation") api.location.href += "?p=2";
      const latest = kind === "deleted" ? {}
        : kind === "rebound" ? { original: 202 }
        : kind === "conflict" ? { original: 101, alias: 202 }
        : kind === "title" ? { [source]: 101, "title:456|series": 202 } : { original: 101 };
      api.store[key] = JSON.stringify(latest);
      gate.resolve();
      await tasks[0];
      if (kind === "unchanged") {
        assert.deepEqual(JSON.parse(api.store[key]), { original: 101, alias: 101, third: 101 });
        migrate();
        assert.equal(tasks.length, 1, "fully migrated pages must not take another lock");
        assert.deepEqual(api.writes, [key]);
      } else {
        assert.deepEqual(api.writes, []);
        assert.deepEqual(JSON.parse(api.store[key]), latest);
      }
    }
  });
}
