"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, extractConstants, extractObjectConstant, runInSandbox,
} = require("./_source");

const bindingHelpers = [
  "normalizeBindings", "isUsableBindingEvidence",
  "isInitialRecord", "initialNumber", "normalizeStoredMap", "normalizeBindingSubjects", "normalizeBindingEpisodeTotal",
];

// Run the actual startup initializer. Only storage reads are available here.
function readSnapshot(source, records) {
  const sandbox = extractConstants(source, [
    "STORAGE", "DEFAULT_OPED_SKIP_SECONDS", "MAX_COLLECTION_SEGMENTS",
    "ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_AGE_MS", "ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_ENTRIES",
    "COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS", "COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES",
  ]);
  const stored = new Map(Object.entries(records).map(([name, value]) => {
    assert.ok(sandbox.STORAGE[name]);
    return [sandbox.STORAGE[name], typeof value === "string" ? value : JSON.stringify(value)];
  }));
  sandbox.GM_getValue = (key, fallback) => stored.get(key) ?? fallback;
  runInSandbox([
    "readValue", "readJsonValue", "tryParseJson", "readListValue", "storedWhitelistText", "parseList", "stripWhitelistComment",
    "sanitizeWhitelistToken", "isSuspiciousWhitelistToken", "readInitialMap", ...bindingHelpers,
    "initialSyncEntry", "initialBoolean", "initialOpedSkip", "normalizeCollectionMappings", "normalizeCollectionMappingRule",
    "normalizeCollectionSegmentProgress",
    "normalizeAnimeMovieClassifications", "normalizeScoreDetailMode", "normalizeOpedSkipSeconds",
    "normalizeDanmakuFavorites", "normalizeStoredDanmakuFavoriteText", "normalizeDanmakuText",
  ].map(name => extractFunction(source, name)).join("\n"), sandbox);
  return structuredClone(extractObjectConstant(source, "state", sandbox));
}

for (const [platform, path] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(path);
  test(platform + " startup and route reload agree on the evidence required for a whole-BV binding", () => {
    const invalid = [null, "", "  ", false, true, -1, 0.25, "bad", "0x0", [], [0], {}, 2 ** 53];
    const entries = [...invalid.map((raw) => [raw, null]), [0, 0], ["0", 0], ["12", 12], [3, 3]];
    const context = { bvid: "BVTEST", seasonKey: "default", groupStart: 1, groupLogicalEpisodeCount: 4, segmentCount: 1 };
    const records = { bindings: { direct: 101 }, bindingSubjects: {}, collectionMappings: {} };
    const api = runInSandbox([
      ...bindingHelpers, "getDeclaredTotalEpisodeCount", "getStoredSubjectDeclaredTotalEpisodeCount",
      "getCollectionLogicalEpisodeCount", "isOrdinaryEpisodeCollectionForTotal", "getCurrentBinding",
      "normalizeCollectionMappings", "getCurrentDirectBindingSubjectId",
    ].map(name => extractFunction(source, name)).join("\n"), {
      state: readSnapshot(source, records), STORAGE: Object.fromEntries(Object.keys(records).map(key => [key, key])),
      readJsonValue: key => records[key],
      getCurrentCollectionPartContext: () => context, getCollectionMappingRule: () => null,
      getCollectionPartDirectBindingSubjectId: () => null, getDirectBindingKeysForCurrentPage: () => ["direct"],
      canReuseOfficialDirectBinding: () => true,
    });
    for (const [raw, expected] of entries) {
      const description = JSON.stringify(raw);
      records.bindingSubjects = { 101: { names: ["Title", 42], totalEpisodes: raw } };
      const initial = readSnapshot(source, records).bindingSubjects;
      assert.deepEqual(initial[101], { names: ["Title"], ...(expected == null ? {} : { totalEpisodes: expected }) }, description);
      api.state.bindingSubjects = records.bindingSubjects;
      assert.equal(api.getStoredSubjectDeclaredTotalEpisodeCount(101), expected, description);
      assert.equal(api.getDeclaredTotalEpisodeCount({ total_episodes: raw }), expected, description);
      assert.equal(api.getCurrentBinding(), expected === 0 || expected >= 4 ? 101 : null, description);
      assert.deepEqual(structuredClone(api.state.bindingSubjects), initial, description);
      assert.deepEqual(records.bindingSubjects[101].totalEpisodes, raw, "validation cannot rewrite storage");
    }
  });

  test(platform + " reads an existing login or an untagged older token without changing it", () => {
    for (const revision of ["", "legacy-upgraded"]) {
      const initial = readSnapshot(source, { token: "mock", ...(revision ? { tokenRevision: revision } : {}) });
      assert.equal(initial.token, "mock");
      assert.equal(initial.tokenRevision, revision);
      assert.equal(initial.accountVersion, 0);
    }
  });

  test(platform + " startup validates individual mapping rules and keeps legitimate episode zero", () => {
    const rule = { seasonKey: " S1 ", subjectId: "42", sourceStart: "0", sourceEnd: "12", targetStart: "1", createdAt: 20 };
    const state = readSnapshot(source, {
      collectionMappings: {
        bvTest: [rule, null, { ...rule, sourceStart: "" }, { ...rule, subjectId: 1.5 }, { ...rule, segmentCount: 0 }],
        BVempty: [{ ...rule, targetStart: 0 }],
        BVinvalid: rule,
        "invalid-key": [rule],
      },
    });
    assert.deepEqual(state.collectionMappings, {
      BVTEST: [{ id: "S1:0-12", seasonKey: "S1", subjectId: 42, sourceStart: 0, sourceEnd: 12, targetStart: 1,
        targetEpisodeZero: false, segmentCount: 1, autoProgress: true, createdAt: 20 }],
    });
    assert.deepEqual(readSnapshot(source, { collectionMappings: [rule] }).collectionMappings, {});
  });

  test(platform + " startup keeps valid map entries, zero offsets and disabled flags", () => {
    const state = readSnapshot(source, {
      bindings: { valid: "42", empty: "", bad: null, fraction: 1.2, invalid: 0, array: [12] },
      bindingSubjects: { valid: { names: ["标题", 2], totalEpisodes: "12", updatedAt: 30 }, bad: [] },
      whitelistLabels: { owner: "名字", invalid: {} },
      autoWatchThresholds: { owner: "90", bad: null },
      opedSkips: { default: { enabled: false, seconds: "79" }, bad: [] },
      longVideoEpisodeOffsets: { owner: 0, bad: "not a number" },
      longVideoEpisodeVideoOffsets: { video: "-8", bad: true },
      longVideoEpisodeModes: { video: false, bad: "false" },
      disabledAutoProgressVideos: { video: true, bad: [] },
      syncHistory: { valid: { subjectId: 42, episodeId: "32", episodeSort: 0, syncedAt: 100 }, bad: {},
        known: { accountId: 7, subjectId: 99, episodeId: 100, syncedAt: 102 },
        invalid: { accountId: 0, subjectId: 99, episodeId: 100, syncedAt: 102 } },
    });
    assert.deepEqual(state.bindings, { valid: 42 });
    assert.deepEqual(state.bindingSubjects, { valid: { names: ["标题"], totalEpisodes: 12, updatedAt: 30 } });
    assert.deepEqual(state.whitelistLabels, { owner: "名字" });
    assert.equal(state.autoWatchSeekVideo, null);
    assert.deepEqual(state.autoWatchThresholds, { owner: 90 });
    assert.deepEqual(state.opedSkips, { default: { enabled: false, seconds: 79 } });
    assert.deepEqual(state.longVideoEpisodeOffsets, { owner: 0 });
    assert.deepEqual(state.longVideoEpisodeVideoOffsets, { video: -8 });
    assert.deepEqual(state.longVideoEpisodeModes, { video: false });
    assert.deepEqual(state.disabledAutoProgressVideos, { video: true });
    assert.deepEqual(state.syncHistory, {
      valid: { subjectId: 42, episodeId: 32, episodeSort: 0, subjectName: "", syncedAt: 100 },
    });
  });

  test(platform + " startup checks container shapes and preserves danmaku metadata", () => {
    const invalid = readSnapshot(source, { bindings: [1, 2], syncHistory: "{", danmakuFavorites: { text: "bad" } });
    assert.deepEqual(invalid.bindings, {});
    assert.deepEqual(invalid.syncHistory, {});
    assert.deepEqual(invalid.danmakuFavorites, []);
    const favorite = { id: "id", text: "你好", title: "原题", url: "https://www.bilibili.com/video/BV1", createdAt: 123 };
    const state = readSnapshot(source, { danmakuFavorites: [favorite, "★  你好", "收藏 旧格式", null] });
    assert.equal(state.danmakuFavorites.length, 2);
    assert.deepEqual(state.danmakuFavorites[0], favorite);
    const legacy = state.danmakuFavorites[1];
    assert.equal(legacy.text, "旧格式");
    assert.equal(typeof legacy.id, "string");
    assert.equal(typeof legacy.createdAt, "number");
  });

  test(platform + " only persists whitelist labels changed by startup cleanup or migration", async () => {
    const writes = [];
    const state = readSnapshot(source, { whitelist: ["owner"], whitelistLabels: { owner: "名字" } });
    let raw = '["owner"]';
    const api = runInSandbox([
      "normalizeStoredWhitelist", "tryParseJson", "parseWhitelistInput", "parseList", "stripWhitelistComment",
      "getWhitelistComment", "cleanOwnerName", "isSuspiciousOwnerName", "sanitizeWhitelistToken",
      "isSuspiciousWhitelistToken", "pruneWhitelistLabels", "normalizeWhitelistToken",
      "readWhitelistForUpdate", "storedWhitelistText",
    ].map((name) => extractFunction(source, name, { async: source.includes("async function " + name + "(") })).join("\n"), {
      state, STORAGE: extractObjectConstant(source, "STORAGE"), readValue: () => raw,
      withBindingsLock: run => run(), readValueFresh: async () => raw, readJsonValueFresh: async () => ({ ...state.whitelistLabels }),
      writeJsonValueAsync: async (key, value) => {
        if (key === api.STORAGE.whitelist) raw = JSON.stringify(value);
        else writes.push({ ...value });
      },
    });
    await api.normalizeStoredWhitelist();
    assert.deepEqual(writes, []);
    state.whitelistLabels.stale = "过期";
    await api.normalizeStoredWhitelist();
    raw = '["owner # 新名字"]';
    await api.normalizeStoredWhitelist();
    await api.normalizeStoredWhitelist();
    assert.deepEqual(writes, [{ owner: "名字" }, { owner: "新名字" }]);
  });
}
