"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, extractConstants, extractObjectConstant, runInSandbox,
} = require("./_source");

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
    "readValue", "readJsonValue", "tryParseJson", "readListValue", "parseList", "stripWhitelistComment",
    "sanitizeWhitelistToken", "isSuspiciousWhitelistToken", "isInitialRecord", "readInitialMap", "initialNumber",
    "initialBindingEvidence", "initialSyncEntry", "normalizeCollectionMappings", "normalizeCollectionMappingRule",
    "normalizeCollectionSegmentProgress",
    "normalizeAnimeMovieClassifications", "normalizeScoreDetailMode", "normalizeOpedSkipSeconds",
    "normalizeDanmakuFavorites", "normalizeStoredDanmakuFavoriteText", "normalizeDanmakuText",
  ].map(name => extractFunction(source, name)).join("\n"), sandbox);
  return structuredClone(extractObjectConstant(source, "state", sandbox));
}

for (const [platform, path] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(path);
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
      syncHistory: { valid: { subjectId: 42, episodeId: "32", episodeSort: 0, syncedAt: 100 }, bad: {} },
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

  test(platform + " only persists whitelist labels changed by startup cleanup or migration", () => {
    const writes = [];
    const state = readSnapshot(source, { whitelist: ["owner"], whitelistLabels: { owner: "名字" } });
    let raw = '["owner"]';
    const api = runInSandbox([
      "normalizeStoredWhitelist", "tryParseJson", "parseWhitelistInput", "parseList", "stripWhitelistComment",
      "getWhitelistComment", "cleanOwnerName", "isSuspiciousOwnerName", "sanitizeWhitelistToken",
      "isSuspiciousWhitelistToken", "pruneWhitelistLabels", "normalizeWhitelistToken",
    ].map((name) => extractFunction(source, name)).join("\n"), {
      state, STORAGE: extractObjectConstant(source, "STORAGE"), readValue: () => raw,
      writeListValue: (_key, items) => { raw = JSON.stringify(items); },
      writeJsonValue: (_key, labels) => writes.push({ ...labels }),
    });
    api.normalizeStoredWhitelist();
    assert.deepEqual(writes, []);
    state.whitelistLabels.stale = "过期";
    api.normalizeStoredWhitelist();
    raw = '["owner # 新名字"]';
    api.normalizeStoredWhitelist();
    api.normalizeStoredWhitelist();
    assert.deepEqual(writes, [{ owner: "名字" }, { owner: "新名字" }]);
  });
}
