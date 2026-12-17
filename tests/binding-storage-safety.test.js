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
    state: {}, store, writes: [], navigator: {}, bindingsUpdateQueue: Promise.resolve(),
    GM_getValue(key, fallback) {
      if (api.failRead === key) throw new Error("read failed");
      return Object.hasOwn(store, key) ? store[key] : fallback;
    },
    GM_setValue(key, value) {
      if (api.failWrite) throw new Error("write failed");
      api.writes.push(key);
      store[key] = value;
    },
    storageCache: {}, STORAGE_PREFIX: "", isChromeStorageAvailable: () => true,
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
    ...(file === EXTENSION_PATH
      ? ["updateBindings", "mergeBindingKeys", "writeJsonValueAsync", "writeValueAsync",
        "normalizeStorageKey", "GM_getValue", "GM_getValueFresh", "GM_setValueAsync"]
      : ["updateStoredBindings", "writeJsonValue", "writeValue"]),
  ];
  return runInSandbox(names.map(name => extractFunction(source, name, {
    async: source.includes("  async function " + name + "("),
  })).join("\n"), api);
}

for (const [platform, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const updateBindings = file === EXTENSION_PATH ? "updateBindings" : "updateStoredBindings";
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
    for (const raw of [{ old: 123 }, null, "", "{", "null", "[]", "false", "0", '"bad"']) {
      api.store[key] = raw;
      const unexpected = () => assert.fail("the mutator must not run");
      await assert.rejects(api[updateBindings](unexpected), /格式异常/);
      await assert.rejects(api.updateStoredCollectionMappings(unexpected), /格式异常/);
      assert.equal(api.store[key], raw);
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
    api.migrateCurrentBindingKeys(101);
    assert.equal(api.state.bindings.alias, undefined);
    await warning;
    assert.deepEqual(api.state.bindings, { original: 101 });
    assert.deepEqual(api.writes, []);
  });
}
