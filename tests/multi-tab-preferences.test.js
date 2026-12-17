"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, extractObjectConstant, runInSandbox } = require("./_source");

const noop = () => {};
function fixture(file, favorites = [], paused = {}) {
  const source = readSource(file);
  const STORAGE = extractObjectConstant(source, "STORAGE");
  const store = new Map([
    [STORAGE.danmakuFavorites, JSON.stringify(favorites)],
    [STORAGE.disabledAutoProgressVideos, JSON.stringify(paused)],
  ]);
  const read = key => JSON.parse(store.get(key));
  let queue = Promise.resolve();
  let activeLock = false;
  const locks = {
    request(name, options, callback) {
      assert.equal(name, "bindings");
      assert.equal(options.mode, "exclusive");
      const pending = queue.then(async () => {
        assert.equal(activeLock, false);
        activeLock = true;
        try { return await callback(); } finally { activeLock = false; }
      });
      queue = pending.catch(noop);
      return pending;
    },
  };
  function tab(key) {
    const mirror = new Map(store);
    const api = {
      Date: { now: () => 1712345678901 }, crypto: require("node:crypto").webcrypto,
      STORAGE, BINDINGS_LOCK_NAME: "bindings", navigator: { locks }, key,
      state: { rawTitle: key, disabledAutoProgressVideos: read(STORAGE.disabledAutoProgressVideos),
        danmakuFavorites: read(STORAGE.danmakuFavorites) },
      document: {}, location: { href: "https://www.bilibili.com/video/" + key },
      getCurrentVideoProgressKey: () => api.key, getLongVideoLegacyDecisionKey: () => api.key.split(":p")[0],
      render: noop, renderDanmakuFavoritesList: noop, refreshCurrentEpisodeRecognitionState: noop,
      getActiveVideoElement: () => null, showDanmakuToast: message => api.toasts.push(message), toasts: [],
      findVisibleElement: () => ({ value: "当前输入" }), getDanmakuActionText: async () => "收藏弹幕",
      tryParseJson: JSON.parse, GM_getValue: name => store.get(name), readValue: name => store.get(name),
      readValueFresh: async name => store.get(name),
      readJsonValue: name => JSON.parse((file === EXTENSION_PATH ? mirror : store).get(name)),
      writeJsonValue: (name, value) => store.set(name, JSON.stringify(value)),
      writeJsonValueAsync: async (name, value) => {
        await new Promise(setImmediate);
        store.set(name, JSON.stringify(value));
      },
    };
    const names = [
      "withBindingsLock", "isCurrentVideoAutoProgressDisabled", "setCurrentVideoAutoProgressDisabled",
      "runDanmakuEnhancementAction", "addCurrentDanmakuInputToFavorites", "addDanmakuFavorite",
      "deleteDanmakuFavorite", "normalizeDanmakuFavorites", "normalizeDanmakuText", "normalizeStoredDanmakuFavoriteText",
      "parseStoredJsonForUpdate", "readJsonValueFresh", "updateStoredDanmakuFavorites",
    ];
    return runInSandbox(names.map(name => extractFunction(source, name, {
      async: source.includes("  async function " + name + "("),
    })).join("\n"), api);
  }
  return { tab, paused: () => read(STORAGE.disabledAutoProgressVideos), favorites: () => read(STORAGE.danmakuFavorites) };
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  test(label + ": simultaneous pauses survive reloading both videos and resuming just one", async () => {
    const db = fixture(file, [], { legacy: true, A: true });
    const a = db.tab("A:p2"), b = db.tab("B");
    await Promise.all([a.setCurrentVideoAutoProgressDisabled(true), b.setCurrentVideoAutoProgressDisabled(true)]);
    assert.equal(db.tab("A:p2").isCurrentVideoAutoProgressDisabled(), true);
    assert.equal(db.tab("B").isCurrentVideoAutoProgressDisabled(), true);
    assert.deepEqual(db.paused(), { legacy: true, A: true, "A:p2": true, B: true });
    await a.setCurrentVideoAutoProgressDisabled(false);
    assert.deepEqual(db.paused(), { legacy: true, B: true });
  });

  test(label + ": a delayed pause affects only the captured video and a failed write cannot change local state", async () => {
    const db = fixture(file);
    const a = db.tab("A");
    let renders = 0;
    a.render = () => { renders++; };
    const pending = a.setCurrentVideoAutoProgressDisabled(true);
    a.key = "B";
    await pending;
    assert.deepEqual(db.paused(), { A: true });
    assert.equal(renders, 0);
    a.writeJsonValueAsync = async () => { throw new Error("storage"); };
    await assert.rejects(a.setCurrentVideoAutoProgressDisabled(true), /storage/);
    assert.equal(a.isCurrentVideoAutoProgressDisabled(), false);
  });

  test(label + ": two favorite additions survive, obsolete deletions never resurrect data", async () => {
    const db = fixture(file);
    const a = db.tab("A"), b = db.tab("B");
    await Promise.all([a.addDanmakuFavorite("第一条"), b.addDanmakuFavorite("第二条")]);
    assert.deepEqual(db.favorites().map(x => x.text), ["第二条", "第一条"]);
    const [second, first] = db.favorites();
    assert.notEqual(first.id, second.id);
    await a.deleteDanmakuFavorite(first.id);
    await b.addCurrentDanmakuInputToFavorites();
    assert.deepEqual(db.favorites().map(x => x.text), ["当前输入", "第二条"]);
    await b.deleteDanmakuFavorite(first.id);
    await a.deleteDanmakuFavorite(second.id);
    assert.deepEqual(db.favorites().map(x => x.text), ["当前输入"]);
  });

  test(label + ": deduplication and 300-entry limit use the current list", async () => {
    const db = fixture(file, Array.from({ length: 300 }, (_, i) => ({ text: "entry" + i, id: String(i) })));
    const a = db.tab("A"), b = db.tab("B");
    await a.addDanmakuFavorite(" 新增  一 ");
    await b.addDanmakuFavorite("新增 二");
    await a.addDanmakuFavorite("新增 一");
    const items = db.favorites();
    assert.equal(items.length, 300);
    assert.deepEqual(items.slice(0, 2).map(x => x.text), ["新增 一", "新增 二"]);
    assert.equal(items.at(-1).text, "entry297");
    assert.equal(new Set(items.map(x => x.text)).size, 300);
  });

  test(label + ": failed fresh reads cannot turn into replacement writes", async () => {
    const db = fixture(file, [{ id: "old", text: "原内容" }], { A: true });
    const b = db.tab("B");
    b.GM_getValue = b.readValueFresh = () => { throw new Error("read error"); };
    await assert.rejects(b.setCurrentVideoAutoProgressDisabled(true), /read error/);
    await assert.rejects(b.addDanmakuFavorite("新增"), /read error/);
    assert.deepEqual(db.paused(), { A: true });
    assert.deepEqual(db.favorites(), [{ id: "old", text: "原内容" }]);
  });

  test(label + ": storage failure reaches the action handler without optimistic success", async () => {
    const db = fixture(file, [{ id: "old", text: "原内容" }]);
    const a = db.tab("A");
    a.writeJsonValueAsync = async () => { throw new Error("storage"); };
    for (const action of ["danmaku-favorite", "danmaku-add-current", "danmaku-delete-favorite"]) {
      await a.runDanmakuEnhancementAction({ preventDefault: noop, stopPropagation: noop },
        { dataset: { action, favoriteId: "old" } });
    }
    assert.deepEqual(a.toasts, ["storage", "storage", "storage"]);
    assert.equal(a.state.danmakuFavorites[0].text, "原内容");
  });
}
