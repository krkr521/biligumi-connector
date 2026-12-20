"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");
const { loadParsingFixture } = require("./_parsing-fixture");

const range = (first, last, episode, segments = 1, choice = 1) => ({ first, last, episode, segments, choice });
const clone = value => JSON.parse(JSON.stringify(value));
const show = { id: 100, name: "Example S3", name_cn: "测试动画 第三季", eps: 4, type: 2 };
const chapters = Array.from({ length: 4 }, (_, i) => ({ id: 1001 + i, subject_id: 100, type: 0, sort: 38 + i, ep: i + 1 }));
const parts = ["38上", "38下", "39", "幕后花絮", "40（补档）", "第41话预告", "41"];
const ranges = [range(1, 2, 1, 2), range(3, 3, 2), range(5, 5, 3), range(7, 7, 4)];

for (const [platform, path] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(path);
  const api = loadParsingFixture(source, [
    "normalizeTitleText", "isNonMainEpisodeTitle", "stripTrailingDurationText", "parseChineseNumber",
    "parseCollectionFragment", "normalizeEpisodeSeparators", "hasMultipleEpisodeLabels", "hasEpisodeRangeMarker",
    "parseCollectionPartTitle", "detectEpisodeNo", "isTotalEpisodeCountMatch", "isEpisodeRangeMatch",
    "isCommonResolutionNumber", "getEpisodeSortValue", "getCollectionInferenceAirDay", "getCollectionInferenceSeasonInfo",
    "aiPlaylistExtra", "aiPlaylistNumber", "validateAiPlaylistLabels", "aiPlaylistNumbersAgree", "verifyAiPlaylistChapters",
    "mergeAiPlaylistTail", "getUnboundPlaylistRanges",
  ], {}, [
    "MAX_COLLECTION_SEGMENTS", "NON_MAIN_EPISODE_PATTERN", "NON_MAIN_KEYWORD_PATTERN",
    "EPISODE_PATTERNS", "EPISODE_NUMBER_SOURCE", "EPISODE_MARKER_SOURCE", "EPISODE_RANGE_MARKER_SOURCE",
    "LABELED_EPISODE_RANGE_SOURCE", "COMMON_RESOLUTIONS",
  ]);

  test(platform + ": playlist checks real labels, offsets, fragments and partial-season numbering", () => {
    assert.equal(api.validateAiPlaylistLabels(parts, ranges, [show]), true);
    assert.equal(api.aiPlaylistNumbersAgree(parts, ranges, chapters), true);
    for (const [i, bad] of [[0, "38下"], [1, "38上"], [2, "38"], [4, "42（补档）"], [6, "第41话预告"],
      [6, "41-42"], [6, "解说"], [6, "S2E41"], [6, "（周更）"]]) {
      assert.equal(api.validateAiPlaylistLabels(parts.with(i, bad), ranges, [show]), false, bad);
    }
    assert.equal(api.validateAiPlaylistLabels(parts, [range(1, 1, 1)], [show]), false);
    assert.equal(api.aiPlaylistNumbersAgree(["39", "40"], [range(1, 2, 1)], chapters), false);
    assert.equal(api.aiPlaylistNumbersAgree(["2", "3"], [range(1, 2, 2)], chapters), true);
    assert.equal(api.aiPlaylistNumbersAgree(["2", "3"], [range(1, 2, 1)], chapters), false);
    const season = Array.from({ length: 12 }, (_, i) => ({ sort: i + 1 }));
    assert.equal(api.aiPlaylistNumbersAgree(["第6话", "第7话"], [range(1, 2, 6)], season), true);
    assert.equal(api.aiPlaylistNumbersAgree(["第6话", "第7话"], [range(1, 2, 1)], season), false);
  });

  test(platform + ": an appended tail cannot change the old mapping or split an already confirmed episode", () => {
    const before = [range(1, 4, 1)];
    assert.deepEqual(clone(api.mergeAiPlaylistTail(before, [range(3, 6, 3)], 4)), [range(1, 6, 1)]);
    assert.deepEqual(before, [range(1, 4, 1)]);
    assert.equal(api.mergeAiPlaylistTail(before, [range(3, 6, 1)], 4), null);
    assert.equal(api.mergeAiPlaylistTail(before, [range(4, 7, 4, 2)], 4), null);
    const source = { bvid: "BV123", parts: ["1", "2", "3", "4", "5", "6"] };
    assert.deepEqual(clone(api.getUnboundPlaylistRanges(source, [range(1, 6, 1)],
      [{ sourceStart: 1, partTitles: ["1", "2", "3"] }], { "bili:BV123:p5": 99 })),
    [range(4, 4, 4), range(6, 6, 6)]);
    assert.deepEqual(clone(api.getUnboundPlaylistRanges(source, [range(1, 6, 1, 2)], [], { "bili:BV123:p2": 99 })),
      [range(3, 6, 2, 2)]);
  });

  test(platform + ": refuse incomplete or ambiguous episode evidence and inconsistent candidate metadata", () => {
    const valid = (rows, subject = show) => api.verifyAiPlaylistChapters(show, subject, rows, 4);
    assert.equal(valid([...chapters].reverse()), true);
    assert.equal(valid(chapters.slice(1)), false);
    for (const bad of [{ id: chapters[1].id }, { sort: 1.5 }, { sort: 45 }, { subject_id: 99 }, { type: 1 }, { sort: null }]) {
      assert.equal(valid(chapters.with(0, { ...chapters[0], ...bad })), false);
    }
    assert.equal(valid(chapters, { ...show, total_episodes: 5 }), false);
    assert.equal(valid(chapters, { ...show, id: 999 }), false);
    assert.equal(valid(chapters, { ...show, name: "Other", name_cn: "" }), false);
  });

  test(platform + ": changing a manual binding or source during approval retires the entire playlist draft", async () => {
    const bvid = "BV123";
    const item = { results: [show], preferred: show, source: { bvid, parts, partNo: 1 }, ranges };
    let locked = {}, active = item;
    const writes = [];
    const scope = runInSandbox(["confirmAiPlaylistBinding", "aiPlaylistRangeAt", "getUnboundPlaylistRanges",
      "formatPlaylistBindingPrompt", "aiPlaylistPartLabel"].map(name => extractFunction(source, name, {
      async: name === "confirmAiPlaylistBinding",
    })).join("\n"), {
      state: { bindings: {}, aiTitles: { preview: () => active } },
      getCollectionMappingRules: () => [], getCurrentCollectionPartContext: () => null,
      verifyPlaylistBinding: async () => true, displaySubjectName: row => row.name_cn, requestInlineConfirm: async () => true,
      updateStoredCollectionMappings: async update => update({}, locked),
      putCollectionMappingRule: (table, rule) => writes.push(rule), validateCollectionRangeBindingWrite() {},
    });
    const save = () => scope.confirmAiPlaylistBinding(item, show.id, () => true);
    for (locked of [{ BV123: 99 }, { "bili:BV123:p7": 200 }, { "/video/BV123/": 400 }]) {
      await assert.rejects(save(), /绑定已变化/);
      assert.equal(writes.length, 0);
    }
    locked = {};
    scope.requestInlineConfirm = async () => { active = null; return true; };
    await assert.rejects(save(), /候选已变化/);
    assert.equal(writes.length, 0);
    active = item;
    item.source.parts = ["S3E1", "S3E2", "S3E3", "S3E4"];
    item.ranges = [range(1, 4, 1)];
    scope.requestInlineConfirm = async () => true;
    scope.getCurrentCollectionPartContext = () => ({ seasonKey: "season:3" });
    scope.state.aiTitles.keyword = () => "测试动画 第三季";
    scope.getCompleteSeasonSource = () => null;
    scope.detectEpisodeNo = title => Number(title.at(-1));
    assert.equal(await save(), true, "an explicit season still offers the reviewed range even when numbered 1 to N");
    assert.equal(writes.length, 1);
  });
}
