"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, extractConstants, extractObjectConstant, runInSandbox,
} = require("./_source");

function fixture(file, additionalNames = []) {
  const source = readSource(file);
  const store = {};
  const api = {
    ...extractConstants(source, ["BINDINGS_LOCK_NAME", "MAX_COLLECTION_SEGMENTS",
      "COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS", "COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES"]),
    STORAGE: extractObjectConstant(source, "STORAGE"),
    state: { pageKey: "original" }, location: { href: "https://www.bilibili.com/video/BVtest" }, routeRefreshSeq: 1, store, writes: [], navigator: {}, bindingsUpdateQueue: Promise.resolve(),
    getPageTitle: () => "Series 第1集", getSeriesTitle: () => "", getCurrentCollectionLayoutContext: () => null,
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
    "isInitialRecord", "initialNumber", "normalizeStoredMap", "normalizeBindingSubjects", "normalizeBindingEpisodeTotal",
    "normalizeBindings", "isUsableBindingEvidence", "readJsonValue",
    ...additionalNames,
    "normalizeCollectionSegmentProgress", "updateStoredBindingSubjects", "updateStoredCollectionMappings",
    "updateStoredCollectionSegmentProgress", "migrateCurrentBindingKeys",
    "updateBindings", "mergeBindingKeys", "writeJsonValueAsync", "writeValueAsync", "captureRouteContext", "isRouteContextCurrent",
    ...(file === EXTENSION_PATH
      ? ["beginStorageCacheUpdate", "refreshChromeStorage", "changeChromeStorage",
        "normalizeStorageKey", "GM_getValue", "GM_getValueFresh", "GM_setValueAsync", "GM_setValuesAsync"]
      : ["writeValue"]),
  ];
  return runInSandbox(names.map(name => extractFunction(source, name, {
    async: source.includes("  async function " + name + "("),
  })).join("\n"), api);
}

for (const [platform, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const updateBindings = "updateBindings";
  test(platform + ": model exclusions follow their owning BV, part or season when bindings change", async () => {
    const api = fixture(file);
    const key = api.STORAGE.bindings;
    const archive = "ai-extra:BVTEST:p2|BVtest";
    const part = "ai-extra:BVTEST:p3|bili:BVTEST:p3";
    const season = "ai-extra:bangumi:ep20|bili:md2|section:main";
    const special = "ai-extra:bangumi:ep23|bili:md2|section:bonus";
    const initial = {
      BVtest: 101, "bili:BVTEST:p3": 101, [archive]: 101, [part]: 101,
      "bili:md2|section:main": 202, "bili:md2|section:bonus": 202, [season]: 202, [special]: 202,
    };
    api.store[key] = JSON.stringify(initial);
    await api.updateBindings(next => { delete next.BVtest; return false; });
    assert.deepEqual(JSON.parse(api.store[key]), initial);
    await api.updateBindings(next => {
      delete next.BVtest;
      next["bili:md2|section:main"] = 303;
    });
    await api.updateBindings(next => {
      next.BVtest = 101;
      next["bili:md2|section:main"] = 202;
    });
    const expected = { ...initial };
    delete expected[archive];
    delete expected[season];
    assert.deepEqual(JSON.parse(api.store[key]), expected);
    assert.deepEqual(structuredClone(api.state.bindings), expected);
  });

  test(platform + ": binding rereads publish numeric IDs and protect invalid stored entries", async () => {
    const api = fixture(file);
    const key = api.STORAGE.bindings;
    api.store[key] = '{"s1":"101"}';
    await api.updateBindings(next => { assert.equal(next.s1, 101); return false; });
    assert.equal(api.state.bindings.s1, 101);
    api.store[key] = '{"s1":"101","s2":[2]}';
    await assert.rejects(api.updateBindings(next => { next.s2 = 222; }), /格式异常/);
    assert.deepEqual(api.writes, []);
    await api.updateBindings(next => { next.s3 = 333; });
    assert.deepEqual(structuredClone(api.state.bindings), { s1: 101, s3: 333 });
    assert.deepEqual(JSON.parse(api.store[key]), { s1: 101, s2: [2], s3: 333 });
    assert.equal(api.readJsonValue("missing", null, "invalid"), null);
    api.store.missing = api.storageCache.missing = "{";
    assert.equal(api.readJsonValue("missing", null, "invalid"), "invalid");
  });

  test(platform + ": invalid binding evidence cannot be silently overwritten", async () => {
    const api = fixture(file, ["getDeclaredTotalEpisodeCount", "rememberBindingSubject",
      "extractSubjectBindingNames", "uniqueSubjectBindingNames", "normalizeTitleMatchToken"]);
    const key = api.STORAGE.bindingSubjects;
    for (const evidence of [{ names: "bad" }, { names: ["title", 7] }, { totalEpisodes: "bad" }, { updatedAt: [] }]) {
      const raw = api.store[key] = JSON.stringify({ 101: evidence });
      await assert.rejects(api.rememberBindingSubject({ id: 101, name: "new" }), /缓存记录格式异常/);
      assert.equal(api.store[key], raw);
    }
    assert.deepEqual(api.writes, []);
  });
  test(platform + ": updating names never turns malformed stored episode totals into zero", async () => {
    const api = fixture(file, ["getDeclaredTotalEpisodeCount", "rememberBindingSubject",
      "extractSubjectBindingNames", "uniqueSubjectBindingNames", "normalizeTitleMatchToken"]);
    const key = api.STORAGE.bindingSubjects;
    const other = { totalEpisodes: "bad", names: ["untouched", 5], extra: true };
    api.store[key] = JSON.stringify({ 101: { totalEpisodes: null }, 202: other });
    await api.rememberBindingSubject({ id: 101, name: "New name" });
    assert.equal(api.state.bindingSubjects[101].totalEpisodes, undefined);
    assert.deepEqual(structuredClone(api.state.bindingSubjects[202]), { names: ["untouched"] });
    const saved = JSON.parse(api.store[key]);
    assert.notEqual(saved[101].totalEpisodes, 0);
    assert.deepEqual(saved[202], other);
    await api.rememberBindingSubject({ id: 101, total_episodes: 0 });
    assert.equal(api.state.bindingSubjects[101].totalEpisodes, 0);
    assert.equal(JSON.parse(api.store[key])[101].totalEpisodes, 0);
    api.store[key] = JSON.stringify({ 101: "damaged", 202: other });
    await assert.rejects(api.rememberBindingSubject({ id: 101, name: "New name" }), /缓存记录格式异常/);
    assert.deepEqual(JSON.parse(api.store[key]), { 101: "damaged", 202: other });
    await api.rememberBindingSubject({ id: 303, name: "New title" });
    assert.equal(JSON.parse(api.store[key])[101], "damaged");
  });

  function movieFixture() {
    const api = fixture(file, ["classifyAnimeMovieSubject", "isEpisodePage", "getCachedAnimeMovieClassification",
      "getLoadedAnimeMovieClassification", "getAnimeMoviePlatformDecision", "isSingleEpisodeAnimeMovie",
      "getEpisodeDisplayDurationSeconds", "parseEpisodeDurationText", "cacheAnimeMovieClassification",
      "normalizeAnimeMovieClassifications", "resolveLongVideoBindingSubject", "updateLongVideoMap",
      "readEpisodePages", "getEpisodeSortValue", "getNormalEpisodes", "getLongVideoBindReadiness", "getLongVideoDurationSeconds",
      "getLongVideoBindReadinessForSubject", "classifyAnimeMovieSubjectWithTimeout"]);
    Object.assign(api, extractConstants(readSource(file), ["LONG_VIDEO_MIN_DURATION_SECONDS", "ANIME_MOVIE_MIN_EPISODE_DURATION_SECONDS",
      "ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_AGE_MS", "ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_ENTRIES"]), {
      animeMovieClassificationRequests: new Map(), isOfficialBangumiPage: () => false,
      getLongVideoDecisionKey: () => "bvid:BVTEST",
      getStoredLongVideoEpisodeModeDecision: () => null, getActiveVideoElement: () => ({ duration: 9600 }),
    });
    api.location.pathname = "/video/BVtest";
    Object.assign(api.state, { searchResults: [], animeMovieClassifications: {} });
    return api;
  }

  test(platform + ": a movie probe must see valid main episodes before updating its cache", async () => {
    const api = movieFixture();
    const movie = { id: 1001, type: 0, sort: 1, duration_seconds: 8500 };
    for (const invalid of [
      { total: 0, data: [] },
      { total: 1, data: [{ ...movie, duration_seconds: 0, duration: "" }] },
      { total: 1, data: [{ ...movie, type: 1 }] },
      { total: 1, data: [{ ...movie, duration_seconds: [8500] }] },
      { total: 1, data: [{ ...movie, duration_seconds: null, duration: ["02:20:00"] }] },
      { total: 1, data: [{}] },
      { total: 1, data: [movie], offset: 1 },
      { total: 2, data: [movie, movie] },
    ]) {
      api.bgmRequest = async () => invalid;
      assert.equal(await api.classifyAnimeMovieSubject(101), false);
      assert.equal(api.state.animeMovieClassifications[101], undefined);
      assert.deepEqual(api.writes, []);
    }
    api.bgmRequest = async () => ({ total: 1, data: [{ ...movie, duration_seconds: "8500" }] });
    assert.equal(await api.classifyAnimeMovieSubject(101), true, "retry a corrected episode list");
    assert.equal(api.state.animeMovieClassifications[101].isMovie, true);
  });

  test(platform + ": unknown loaded runtimes preserve movie evidence and normal binding choices without polling", async () => {
    const api = movieFixture();
    const key = api.STORAGE.animeMovieClassifications;
    const subject = { id: 101, type: 2, platform: "WEB" };
    Object.assign(api.state, { subjectId: 101, subject });
    let probes = 0;
    api.bgmRequest = async () => { probes++; return { total: 0, data: [] }; };
    const readiness = () => api.getLongVideoBindReadinessForSubject(101, api.getActiveVideoElement());
    for (const fields of [{ duration_seconds: 0, duration: "" }, { duration_seconds: [8500] }, { duration: ["02:20:00"] }]) {
      const row = { id: 1001, type: 0, sort: 1, subject_id: 101, ...fields };
      const page = await api.readEpisodePages(async () => ({ total: 1, data: [row] }),
        { progress: false, subjectId: 101, limit: 200, mainOnly: true });
      api.state.episodes = page.data;
      api.state.longVideoEpisodeGuessEnabled = false;
      assert.equal((await readiness()).action, "prompt");
      api.state.longVideoEpisodeGuessEnabled = true;
      assert.equal((await readiness()).action, "auto");
      assert.equal(api.state.animeMovieClassifications[101], undefined);
    }
    const cache = { 101: { isMovie: true, checkedAt: Date.now() } };
    api.store[key] = JSON.stringify(cache);
    api.state.animeMovieClassifications = cache;
    api.state.episodes = [{ id: 1001, type: 0, sort: 1, duration_seconds: 0, duration: "" }];
    assert.equal((await readiness()).reason, "anime_movie");
    assert.equal(await api.classifyAnimeMovieSubject(101), true);
    assert.deepEqual(api.writes, []);
    subject.platform = "TV";
    assert.equal((await readiness()).action, "auto");
    assert.equal(api.state.animeMovieClassifications[101].isMovie, false);
    subject.platform = "Movie";
    assert.equal(await api.classifyAnimeMovieSubject(101), true);
    assert.equal((await readiness()).reason, "anime_movie");
    assert.equal(api.state.animeMovieClassifications[101].isMovie, true);
    assert.equal(probes, 0);
  });

  test(platform + ": a broken movie cache cannot block initial TV binding or change a known classification", async () => {
    const api = fixture(file, ["getLongVideoBindReadinessForSubject", "getLongVideoBindReadiness",
      "getLongVideoDurationSeconds", "classifyAnimeMovieSubjectWithTimeout", "classifyAnimeMovieSubject",
      "getCachedAnimeMovieClassification", "getLoadedAnimeMovieClassification", "getAnimeMoviePlatformDecision",
      "isSingleEpisodeAnimeMovie", "getEpisodeDisplayDurationSeconds", "cacheAnimeMovieClassification",
      "normalizeAnimeMovieClassifications", "resolveLongVideoBindingSubject", "setLongVideoEpisodeModeDecision",
      "updateLongVideoMap", "initialBoolean", "requestBindSubject", "isEpisodePage"]);
    const key = api.STORAGE.animeMovieClassifications;
    const damaged = api.store[key] = '{"101":';
    const calls = [];
    const movie = { id: 1001, type: 0, sort: 1, duration_seconds: 5400 };
    Object.assign(api, extractConstants(readSource(file), [
      "LONG_VIDEO_MIN_DURATION_SECONDS", "LONG_VIDEO_BIND_WAIT_TIMEOUT_MS", "ANIME_MOVIE_MIN_EPISODE_DURATION_SECONDS",
      "ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_AGE_MS", "ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_ENTRIES",
    ]), {
      subjectSearchSeq: 0, subjectBindRequestSeq: 0, window: { setTimeout, clearTimeout },
      captureVideoPartBindingGuard: () => () => true,
      animeMovieClassificationRequests: new Map(), getStoredLongVideoEpisodeModeDecision: () => null,
      getNormalEpisodes: () => [movie], isOfficialBangumiPage: () => false, getActiveVideoElement: () => ({ duration: 8200 }),
      getLongVideoDecisionKey: () => "bvid:BVTEST", resetAutoWatchObservationState() {},
      bgmRequest: async () => ({ total: 1, data: [movie] }),
      showLongVideoBindingPrompt: id => calls.push(["prompt", id]),
      bindSubject: async id => calls.push(["bind", id]),
    });
    api.location.pathname = "/video/BVTEST";
    Object.assign(api.state, { searchResults: [{ id: 101, type: 2, platform: "TV" }], animeMovieClassifications: {} });
    await api.requestBindSubject(101);
    api.state.longVideoEpisodeGuessEnabled = true;
    api.store[api.STORAGE.longVideoEpisodeGuess] = "1";
    await api.requestBindSubject(101);
    assert.deepEqual(calls, [["prompt", 101], ["bind", 101]]);
    assert.deepEqual(api.writes, [api.STORAGE.longVideoEpisodeModes]);
    assert.equal(await api.classifyAnimeMovieSubject(202), true, "remote episode classification survives a cache read failure");
    api.state.subjectId = 303;
    assert.equal(await api.classifyAnimeMovieSubject(303), true, "loaded episode classification survives a cache read failure");
    assert.equal(api.store[key], damaged);
    assert.deepEqual(structuredClone(api.state.animeMovieClassifications), {});

    api.store[key] = "{}";
    api.failWrite = true;
    assert.equal(await api.classifyAnimeMovieSubject(101), false, "a failed write must also be non-fatal");
    assert.equal(api.store[key], "{}");
    assert.deepEqual(structuredClone(api.state.animeMovieClassifications), {});
  });

  const rows = [
    ["bindings", updateBindings, 123],
    ["bindingSubjects", "updateStoredBindingSubjects", { names: ["已保存"] }],
    ["collectionMappings", "updateStoredCollectionMappings",
      [{ id: "default:1-2", seasonKey: "default", sourceStart: 1, sourceEnd: 2, targetStart: 1, subjectId: 123,
        segmentCount: 1, targetEpisodeZero: false, autoProgress: true, createdAt: 123 }]],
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

  test(platform + ": mapping edits preserve unrelated raw records and untouched ranges on the same BV", async () => {
    const api = fixture(file);
    const key = api.STORAGE.collectionMappings;
    const rule = { seasonKey: "default", sourceStart: "1", sourceEnd: 3, targetStart: 1, subjectId: "123", extra: { revision: 1 } };
    const second = { ...rule, sourceStart: 4, sourceEnd: 5, subjectId: 456 };
    const original = {
      bvCurrent: [rule, second], bvMixed: [null, rule], BVINVALID: "damaged", legacy: { unknown: true },
      bvDuplicate: [rule], BVDUPLICATE: [second],
    };
    api.store[key] = JSON.stringify(original);
    await api.updateStoredCollectionMappings(draft => { draft.BVCURRENT.splice(0, 1); });
    assert.deepEqual(JSON.parse(api.store[key]), { ...original, bvCurrent: [second] });
    assert.equal(api.state.collectionMappings.BVCURRENT[0].subjectId, 456);
    assert.equal(api.state.collectionMappings.BVMIXED[0].subjectId, 123);
    assert.equal(api.state.collectionMappings.BVINVALID, undefined);
    assert.equal(api.state.collectionMappings.BVDUPLICATE, undefined);
    await api.updateStoredCollectionMappings(draft => { draft.BVCURRENT[0].subjectId = 789; });
    const saved = JSON.parse(api.store[key]);
    assert.equal(saved.bvCurrent[0].subjectId, 789);
    assert.deepEqual(saved.bvCurrent[0].extra, rule.extra);
    await api.updateStoredCollectionMappings(draft => { delete draft.BVCURRENT; });
    const { bvCurrent, ...others } = original;
    assert.deepEqual(JSON.parse(api.store[key]), others);
  });

  test(platform + ": a damaged or ambiguous BV cannot be overwritten by a normalized mapping edit", async () => {
    const api = fixture(file);
    const key = api.STORAGE.collectionMappings;
    const row = { seasonKey: "default", sourceStart: 1, sourceEnd: 2, subjectId: 123 };
    for (const stored of [{ bvA: "bad" }, { bvA: [null, row] }, { bvA: [row], BVA: [{ ...row, subjectId: 789 }] }]) {
      const before = api.store[key] = JSON.stringify(stored);
      await assert.rejects(api.updateStoredCollectionMappings(draft => {
        draft.BVA = [{ ...row, subjectId: 456 }];
      }), /格式异常|冲突/);
      assert.equal(api.store[key], before);
      assert.deepEqual(api.writes, []);
    }
  });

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

  test(platform + ": a damaged binding table can display the last exact key but cannot authorize a write or migration", () => {
    const api = fixture(file, ["getCurrentBinding"]);
    const key = api.STORAGE.bindings, mappings = api.STORAGE.collectionMappings;
    const set = (name, value) => { api.store[name] = api.storageCache[name] = value; };
    Object.assign(api, {
      getCurrentCollectionPartContext: () => null, getCurrentVideoPartContext: () => null,
      getDirectBindingKeysForCurrentPage: () => ["BVtest"], canReuseOfficialDirectBinding: () => true,
      getCurrentLongVideoPartBindingKey: () => "", isOfficialBangumiPage: () => false,
      getTitleBindingKey: () => "title:123|series", canReuseTitleBinding: () => true,
      getCrossOwnerTitleBinding: () => null, getNonMainTitleBinding: () => null, getTitleBindingInfo: () => ({}),
    });
    const read = (requireFresh = false) => api.getCurrentBinding(() => assert.fail("cannot migrate"), { requireFresh });
    set(key, JSON.stringify({ BVtest: 101, "title:123|series": 202 }));
    assert.equal(api.getCurrentBinding(() => {}), 101);
    for (const invalid of ["{", "[]", {}, null]) {
      set(key, invalid);
      assert.equal(read(), 101);
      assert.match(api.state.bindingGuardMessage, /读取异常/);
      assert.equal(read(true), null);
    }
    api.getDirectBindingKeysForCurrentPage = () => ["BVother"];
    assert.equal(read(), null, "a different archive cannot inherit a cached title");
    api.getDirectBindingKeysForCurrentPage = () => ["BVtest"];
    set(key, JSON.stringify({ BVtest: 303 }));
    set(mappings, "{");
    assert.equal(read(), 303, "do not ignore a readable replacement");
    assert.equal(read(true), null);
    set(mappings, "{}");
    set(key, "{}");
    assert.equal(read(), null);
    assert.equal(api.state.bindingGuardMessage, "");
    set(key, JSON.stringify({ BVtest: 101 }));
    assert.equal(api.getCurrentBinding(() => {}), 101);
    delete api.store[key];
    delete api.storageCache[key];
    assert.equal(read(), null, "an actual deletion does not revive a cached direct key");
    assert.deepEqual(api.writes, []);
  });

  test(platform + ": damaged mappings retain the displayed range until a readable update", () => {
    const api = fixture(file, ["getCurrentBinding"]);
    const key = api.STORAGE.collectionMappings;
    Object.assign(api, {
      getCurrentCollectionPartContext: () => ({}),
      getCollectionMappingRule: () => api.state.collectionMappings.BVOLD?.[0],
      getCollectionPartDirectBindingSubjectId: () => null, getCurrentDirectBindingSubjectId: () => null,
      getStoredSubjectDeclaredTotalEpisodeCount: () => null,
    });
    const [, , rules] = rows.find(([field]) => field === "collectionMappings");
    api.store[key] = api.storageCache[key] = JSON.stringify({ BVOLD: rules });
    assert.equal(api.getCurrentBinding(), 123);
    api.store[key] = api.storageCache[key] = "{";
    assert.equal(api.getCurrentBinding(), 123);
    assert.equal(api.getCurrentBinding(undefined, { requireFresh: true }), null);
    api.store[key] = api.storageCache[key] = "{}";
    assert.equal(api.getCurrentBinding(), null);
    assert.deepEqual(api.writes, []);
  });

  test(platform + ": editing a pending P cannot replace or remove the archive and title bindings", async () => {
    const api = fixture(file, [
      "getCurrentBinding", "bindSubject", "unbindSubject", "ensureRouteContext",
      "getBindingKeysForCurrentPage", "getDirectBindingKeysForCurrentPage",
      "getArchivePartCount", "getCurrentVideoPartContext", "getCurrentPartNoFromUrl", "getCurrentLongVideoPartBindingKey", "getCurrentLongVideoBindingSource",
    ]);
    const key = api.STORAGE.bindings, title = "title:123|series", partKey = "bili:BVTEST:p2";
    const original = { BVtest: 101, [title]: 101, [partKey]: 202 };
    const parts = [];
    const noop = () => {};
    Object.assign(api, {
      URL, location: new URL("https://www.bilibili.com/video/BVtest?p=2"),
      getBvIdFromUrl: () => "BVtest", getStableBiliSubjectKey: () => "BVtest", getTitleBindingKey: () => title,
      getVideoPartListNodes: () => parts, getVideoPartNodeTitle: row => row || "", isActiveVideoPartNode: () => false,
      getPageInitialState: () => ({ videoData: { bvid: "BVtest", videos: 5 } }),
      parseLongVideoPartTitle: () => null, parseCollectionPartTitle: row => row === "S2E1" ? { seasonNo: 2 } : null,
      getCurrentLongVideoRangeGroupKey: () => "", getCurrentLongVideoRangeGroupContext: () => null,
      getOfficialBangumiSectionBindingKeys: () => [], getOfficialBangumiBaseBindingKeys: () => [],
      getCurrentCollectionPartContext: () => null, getCollectionPartBindingKey: () => "",
      canReuseOfficialDirectBinding: () => true, getStoredSubjectDeclaredTotalEpisodeCount: () => null,
      buildCollectionRangeBindingProposal: async () => null, buildLongVideoRangeGroupBindingProposal: async () => null,
      requestInlineConfirm: async () => true, resolveLongVideoBindingSubject: id => ({ id }),
      resetSubjectSessionState(id) { api.state.subjectId = id; }, refreshCurrentEpisodeRecognitionState: noop,
      subjectSearchSeq: 0, subjectBindRequestSeq: 0, loadSubjectBundle: async () => {},
      clearLongVideoEpisodeModeDecision: noop, removeSubjectInfoPanel: noop, removeCharacterStrip: noop, render: noop,
    });
    api.state.pageKey = "BVtest";
    api.state.routeSelectionKey = "/VIDEO/BVTEST:p2";
    api.store[key] = api.storageCache[key] = JSON.stringify(original);
    api.state.subjectId = api.getCurrentBinding();
    assert.equal(api.state.subjectId, 101, "the archive may be displayed provisionally");
    await assert.rejects(api.unbindSubject(), /分P/);
    await assert.rejects(api.bindSubject(303), /分P/);
    // Other rows can identify a collection before the current row reveals
    // whether an existing mapping takes precedence over the stored P key.
    parts.push("S1E1", "", "S1E3", "S1E4", "S1E5");
    api.getCurrentCollectionLayoutContext = () => ({ currentKind: "unmapped", part: api.getCurrentVideoPartContext() });
    api.state.subjectId = api.getCurrentBinding();
    assert.equal(api.state.subjectId, 202);
    await assert.rejects(api.unbindSubject(), /分P/);
    parts.length = 0;
    api.getCurrentCollectionLayoutContext = () => null;
    api.state.subjectId = api.getCurrentBinding();
    // A sidebar can also disappear while ordinary archive keys wait for the lock.
    parts.push("第1集", "第2集");
    const gate = Promise.withResolvers();
    api.bindingsUpdateQueue = gate.promise;
    const migration = api.mergeBindingKeys(api.getBindingKeysForCurrentPage(), 101, "BVtest", api.captureRouteContext());
    const edit = api.bindSubject(303);
    await new Promise(setImmediate);
    parts.length = 0;
    gate.resolve();
    await migration;
    await assert.rejects(edit, /分P/);
    assert.deepEqual(api.writes, []);
    assert.deepEqual(JSON.parse(api.store[key]), original);
    // Once the selected row loads, retrying edits just the intended season.
    parts.push("S1E1", "S2E1");
    api.state.subjectId = api.getCurrentBinding();
    assert.equal(api.state.subjectId, 202);
    await api.bindSubject(303);
    assert.deepEqual(JSON.parse(api.store[key]), { ...original, [partKey]: 303 });
    await api.unbindSubject();
    assert.deepEqual(JSON.parse(api.store[key]), { BVtest: 101, [title]: 101 });
    parts.length = 0;
    api.location = new URL("https://www.bilibili.com/video/BVtest");
    api.state.routeSelectionKey = "/VIDEO/BVTEST:p1";
    api.state.subjectId = api.getCurrentBinding();
    await assert.rejects(api.unbindSubject(), /分P/);
    assert.deepEqual(JSON.parse(api.store[key]), { BVtest: 101, [title]: 101 });
  });

  test(platform + ": a manual unbind survives title reuse, pending migrations and a reload of just this video", async () => {
    for (const preview of [false, true]) {
      const api = fixture(file, [
        "getCurrentBinding", "getCurrentDirectBindingSubjectId", "bindSubject", "unbindSubject", "ensureRouteContext",
        "getCrossOwnerTitleBinding", "getNonMainTitleBinding", "getUniqueTitleBindingByToken", "getTitleBindingSubjectIdsByToken",
        "clearLongVideoEpisodeModeDecision", "updateLongVideoMap", "initialBoolean",
      ]);
      const source = "title:222|series", key = api.STORAGE.bindings;
      let slash = true;
      const direct = () => ["/video/" + api.state.pageKey, ...(slash ? ["/video/" + api.state.pageKey + "/"] : []), api.state.pageKey];
      const title = () => preview ? "" : "title:123|series";
      const noop = () => {};
      Object.assign(api, {
        isOfficialBangumiPage: () => false, isWhitelistedOwner: () => !preview, isNonMainPreviewPage: () => preview,
        getTitleBindingKey: title, getTitleBindingTitleToken: () => preview ? "" : "series", getNonMainPreviewTitleToken: () => "series",
        getTitleBindingInfo: () => ({ token: "series" }), canReuseTitleBinding: () => true, canReuseOfficialDirectBinding: () => true,
        getDirectBindingKeysForCurrentPage: direct, getBindingKeysForCurrentPage: () => [...direct(), title()].filter(Boolean),
        getCurrentLongVideoPartBindingKey: () => "", getCurrentLongVideoBindingSource: () => null,
        getCurrentCollectionPartContext: () => null, getCurrentCollectionLayoutContext: () => null, getCollectionPartBindingKey: () => "",
        buildCollectionRangeBindingProposal: async () => null, buildLongVideoRangeGroupBindingProposal: async () => null,
        getStoredSubjectDeclaredTotalEpisodeCount: () => null, resolveLongVideoBindingSubject: (id) => ({ id }),
        requestInlineConfirm: async () => true, resetSubjectSessionState(id) { api.state.subjectId = id; },
        getLongVideoDecisionKey: () => "bvid:BVTEST", getLongVideoLegacyDecisionKey: () => "bvid:BVTEST",
        resetAutoWatchObservationState: noop,
        removeSubjectInfoPanel: noop, removeCharacterStrip: noop, render: noop, refreshCurrentEpisodeRecognitionState: noop,
        subjectSearchSeq: 0, subjectBindRequestSeq: 0, loadSubjectBundle: async () => {},
      });
      api.state.pageKey = "BVtest";
      api.store[key] = api.storageCache[key] = JSON.stringify({ [source]: 101 });
      api.state.subjectId = api.getCurrentBinding();
      assert.equal(api.state.subjectId, 101);
      await api.bindingsUpdateQueue;
      assert.equal(JSON.parse(api.store[key]).BVtest, 101);
      assert.equal(JSON.parse(api.store[key])["/video/BVtest/"], 101);
      slash = false;
      api.state.subjectId = api.getCurrentBinding();
      await api.bindingsUpdateQueue;
      const modes = api.STORAGE.longVideoEpisodeModes;
      api.store[modes] = JSON.stringify({ "bvid:BVTEST": false, "bvid:BVTEST:p2": true, "bvid:OTHER": true });
      let releases = 0;
      api.navigator.locks = { async request(name, options, run) {
        const value = await run();
        if (++releases === 1) {
          // The next tab gets its turn immediately on release.
          const current = JSON.parse(api.store[modes]);
          assert.deepEqual(current, { "bvid:OTHER": true });
          api.store[modes] = JSON.stringify({ ...current, "bvid:BVTEST": true });
        }
        return value;
      } };
      await api.unbindSubject();
      delete api.navigator.locks;
      assert.equal(releases, 1, "the original unbind cannot queue another cleanup behind a later choice");
      assert.equal(JSON.parse(api.store[modes])["bvid:BVTEST"], true);
      assert.equal(api.state.subjectId, null);
      slash = true;
      assert.equal(JSON.parse(api.store[key])["/video/BVtest/"], undefined);
      assert.equal(JSON.parse(api.store[key])[source], 101);
      // Simulate an older installation which left a stale path alias behind.
      api.store[key] = api.storageCache[key] = JSON.stringify({ ...JSON.parse(api.store[key]), "/video/BVtest/": 101 });
      assert.equal(api.getCurrentBinding(), null);
      assert.equal(api.getCurrentDirectBindingSubjectId(), null);
      // A queued migration in another tab still has a current route and valid source.
      await api.mergeBindingKeys(api.getBindingKeysForCurrentPage(), 101, source, api.captureRouteContext(), "series");
      api.state.bindings = {};
      assert.equal(api.getCurrentBinding(), null);
      assert.equal(JSON.parse(api.store[key]).BVtest, undefined);
      api.state.pageKey = "BVother";
      assert.equal(api.getCurrentBinding(), 101);
      await api.bindingsUpdateQueue;
      api.state.pageKey = "BVtest";
      assert.equal(api.getCurrentBinding(), null);
      await api.bindSubject(202);
      assert.equal(api.getCurrentBinding(), 202);
      assert.equal(JSON.parse(api.store[key]).BVother, 101);
      assert.equal(JSON.parse(api.store[key])[source], 101);
      assert.equal(Object.keys(JSON.parse(api.store[key])).some(k => k.startsWith("unbound:")), false);
    }
  });

  test(platform + ": queued aliases must still describe the live title, owner and collection after waiting", async () => {
    for (const change of ["new title", "late season", "series", "owner", "part list", "direct"]) {
      const api = fixture(file);
      const gate = Promise.withResolvers();
      api.bindingsUpdateQueue = gate.promise;
      const title = "title:123|series";
      const source = change === "direct" ? "BVtest" : title;
      const original = { [source]: 101 };
      api.state.bindings = { ...original };
      api.store[api.STORAGE.bindings] = JSON.stringify(original);
      api.getBindingKeysForCurrentPage = () => ["BVtest", title];
      api.migrateCurrentBindingKeys(101, source);
      // A season tag can be stripped from the title key. A late multi-P
      // list can also keep the same archive keys while ruling out title reuse.
      if (change === "late season") api.getPageTitle = () => "【第二季】Series 第1集";
      if (change === "series") api.getSeriesTitle = () => "Series 第二季";
      if (change === "part list") api.getCurrentCollectionLayoutContext = () => ({ currentKind: "episode" });
      if (change === "owner") api.getBindingKeysForCurrentPage = () => ["BVtest", "title:456|series"];
      if (change === "new title" || change === "direct") {
        api.getPageTitle = () => "Other 第1集";
        api.getBindingKeysForCurrentPage = () => ["BVtest", "title:123|other"];
      }
      gate.resolve();
      await api.bindingsUpdateQueue;
      assert.deepEqual(api.writes, [], change);
      assert.deepEqual(JSON.parse(api.store[api.STORAGE.bindings]), original, change);
    }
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
