"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource } = require("./_source");
const { loadParsingFixture } = require("./_parsing-fixture");

const constants = [
  "EPISODE_PATTERNS", "EPISODE_NUMBER_SOURCE", "EPISODE_MARKER_SOURCE", "EPISODE_RANGE_MARKER_SOURCE",
  "LABELED_EPISODE_RANGE_SOURCE", "COMMON_RESOLUTIONS", "NON_MAIN_EPISODE_PATTERN", "NON_MAIN_KEYWORD_PATTERN",
  "MIN_COLLECTION_PARSED_PARTS",
];
const functions = [
  "indexAiChapters", "matchAiChapter", "getEpisodeDisplayDurationSeconds", "parseEpisodeDurationText",
  "getEpisodeDisplayNo", "getEpisodeSortValue", "getCollectionInferenceSeasonInfo",
  "getAiPartEpisodeHint", "getQualifiedCollectionPartRows", "parseBareCollectionEpisodeTitle", "stripTrailingDurationText",
  "detectEpisodeNo", "normalizeTitleText", "isNonMainEpisodeTitle", "hasEpisodeRangeMarker", "hasMultipleEpisodeLabels",
  "normalizeEpisodeSeparators", "isTotalEpisodeCountMatch", "isEpisodeRangeMatch", "isCommonResolutionNumber", "parseChineseNumber",
];
const subject = { id: 1234, name: "Example S2", name_cn: "测试动画 第二季" };
const row = (sort, name_cn, duration = "00:24:00") => ({ id: 100 + sort * 10, type: 0, sort, name_cn, duration });
const episodes = [row(1, "初遇"), row(2, "重逢"), row(3, "海辺での約束")];
const tick = () => new Promise(setImmediate);

for (const [label, path] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(path);
  const api = loadParsingFixture(source, functions, {}, constants);
  const match = (title, items = episodes, duration = 1440, extras = {}) => {
    const fields = { videoTitle: title, partTitle: title, partNumber: 1, ...extras };
    return api.matchAiChapter(api.indexAiChapters(subject, items), fields, api.getAiPartEpisodeHint(fields, true), duration);
  };

  test(label + ": a unique chapter name, local number or continuous Bangumi label resolves without AI", () => {
    assert.equal(match("测试动画 第二季 · 重逢").chapter.id, 120);
    assert.equal(match("某番『海辺での約束』").chapter.id, 130);
    assert.equal(match("测试动画 第二季 第02话 重逢").chapter.id, 120);
    assert.equal(match("EP01", [row(13, "初遇"), row(14, "重逢")]).chapter.id, 230);
    assert.equal(match("第13集", [row(13, "初遇"), row(14, "重逢")]).chapter.episode, 1);
    assert.equal(match("第13集", episodes.map(item => ({ ...item, ep: item.sort + 12 }))).chapter.id, 110);
    assert.equal(match("第0集", [row(0, "序章"), ...episodes]).chapter.episode, 0);
    assert.equal(match("EP1.5", [episodes[0], row(1.5, "间章"), episodes[1]]).chapter.id, 115);
    const parts = [1, 2, 4, 5].map(n => ({ partNumber: n, partTitle: "(" + n + ")" }));
    assert.equal(match("全集 第1-12集", episodes, null, { partNumber: 3, partTitle: "(3)", nearbyParts: parts }).chapter.id, 130);
    assert.equal(match("第1话", episodes, null, { partNumber: 3, partTitle: "重逢", nearbyParts: parts }).chapter.id, 120);
    for (const p of [1, 2, 3]) {
      const nearbyParts = [1, 2, 3].filter(n => n !== p).map(n => ({ partNumber: n, partTitle: "(" + n + ")" }));
      assert.equal(match("合集", episodes, null, { partNumber: p, partTitle: "(" + p + ")", nearbyParts }).chapter.id, episodes[p - 1].id);
    }
    const season = Array.from({ length: 12 }, (_, i) => row(i + 1, "章节" + (i + 1)));
    const partsOfUpload = season.map(item => ({ partNumber: item.sort, partTitle: "(" + item.sort + ")" }));
    partsOfUpload.push({ partNumber: 13, partTitle: "(周更)" });
    for (const part of partsOfUpload) {
      const nearbyParts = partsOfUpload.filter(other => other !== part && Math.abs(other.partNumber - part.partNumber) <= 2);
      const decision = match(part.partTitle, season, 1440, { ...part, nearbyParts });
      assert.equal(decision.chapter?.id, season[part.partNumber - 1]?.id, part.partTitle);
      assert.equal(decision.candidates, undefined, "no model request for " + part.partTitle);
    }
  });

  test(label + ": duration can break a tie, but runtime, a P index or conflicting labels cannot decide alone", () => {
    const tied = [row(1, "起点", "24:00"), row(2, "起点", "45:00")];
    assert.equal(match("起点", tied, 2698).chapter.id, 120);
    assert.equal(match("测试动画", tied, 2698).chapter, undefined);
    assert.equal(match("起点", tied, null).chapter, undefined);
    assert.equal(match("第1话", tied, 2698).chapter, undefined);
    assert.equal(match("第1集 重逢").chapter, undefined);
    assert.equal(match("动画", episodes, 1440, { partNumber: 2, partTitle: "" }).chapter, undefined);
    assert.equal(match("第2话", [row(2, "初遇"), { ...row(2, "重逢"), id: 42 }]).chapter, undefined);
    assert.equal(match("第1话", [{ ...row(1, "初遇"), sort: null }]).chapter, undefined);
    const long = Array.from({ length: 120 }, (_, i) => row(i + 1, "第" + (i + 1) + "集"));
    const shortlist = match("第98集", long, 400).candidates;
    assert.equal(shortlist.length, 24);
    assert.ok(shortlist.some(item => item.sort === 98));
    assert.ok(shortlist.every((item, i) => !i || item.sort > shortlist[i - 1].sort));
  });

  test(label + ": specials, trailers, mismatched seasons and missing Bangumi chapters cannot select a main episode", () => {
    for (const title of ["SP 1", "OVA 第1集", "测试动画 第1集预告", "特别篇 2", "第1-3集", "(周更)", "测试动画 第三季 第1话"]) {
      const decision = match(title);
      assert.equal(decision.chapter, undefined, title);
      assert.equal(decision.candidates, undefined, title);
    }
    assert.equal(match("第1集", []).candidates, undefined);
  });

  test(label + ": wait for the correct bound subject, cancel an old choice, and retry only chapter matching", async () => {
    const state = { subjectId: subject.id, subject: null, episodes: [], whitelist: ["test"], accountVersion: 1,
      routeSelectionKey: "/video/BV1wnUizLE8M:p1" };
    const scheduled = new Set(), calls = [];
    const old = Promise.withResolvers();
    let title = "测试动画", outcome = old.promise, panel, duration = 1440, readError = false;
    const scope = loadParsingFixture(source, [...functions, "createAiTitles", "getNormalEpisodes", "escapeHtml"], {
      state, document: { hidden: false, addEventListener() {} },
      window: { setTimeout(fn) { scheduled.add(fn); return fn; }, clearTimeout(fn) { scheduled.delete(fn); } },
      render() { panel?.sync(); }, readAiEnabled: () => true, watchAiSettings() {},
      isSupportedWatchPage: () => true, isWhitelistedPage: list => list.includes("test"),
      STORAGE: { whitelist: "list" }, readValueFresh: async () => {
        if (readError) throw new Error("无法读取白名单");
        return JSON.stringify(state.whitelist);
      },
      parseList: JSON.parse, storedWhitelistText: value => value, getCurrentRouteSelectionKey: () => state.routeSelectionKey,
      isOfficialBangumiPage: () => false, isVideoCollectionSelectionAheadOfRoute: () => false,
      getCurrentVideoPartContext: () => ({ partNo: 1 }), getLongVideoEpisodeModeDecision: () => false,
      getActiveVideoElement: () => null, getLongVideoDurationSeconds: () => duration,
      collectAiTitleFields: () => ({ videoTitle: title, partTitle: title, partNumber: 1 }),
      requestAiTitle(fields) {
        calls.push(fields);
        if (outcome instanceof Error) throw outcome;
        return outcome;
      },
    }, constants);
    const flush = async () => {
      await tick();
      for (let i = 0; i < 10 && scheduled.size; i++) {
        const fn = scheduled.values().next().value;
        scheduled.delete(fn);
        fn();
        await tick();
      }
      assert.equal(scheduled.size, 0);
    };
    panel = scope.createAiTitles();
    await flush();
    panel.handle("ai-recognize");
    assert.equal(panel.keyword(), undefined);
    assert.equal(panel.episodeId(), null);
    state.subject = { ...subject, id: 999 };
    state.episodes = episodes;
    panel.sync();
    await flush();
    assert.equal(calls.length, 0);
    state.subject = subject;
    panel.sync();
    await flush();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].chapterMatch.candidates.length, 3);
    assert.ok(calls[0].chapterMatch.candidates.every(item => !("id" in item)));
    assert.equal(calls[0].chapterMatch.videoDurationSeconds, 1440);
    assert.equal(calls[0].chapterMatch.candidates[1].durationSeconds, 1440);
    state.subjectId = 9;
    state.subject = { id: 9, name_cn: "新条目" };
    state.episodes = [{ ...row(1, "重逢"), id: 87 }];
    title = "新条目 重逢";
    panel.sync();
    await flush();
    old.resolve({ choice: 2 });
    await flush();
    assert.equal(calls.length, 1);
    assert.equal(panel.episodeId(), 87);
    assert.match(panel.view().html, /新条目/);
    assert.match(panel.view().html, /章节标题/);
    assert.doesNotMatch(panel.view().html, /AI 建议|ai-search|测试动画/);
    state.episodes = [];
    panel.sync();
    await flush();
    assert.match(panel.view().html, /暂无正片章节/);
    assert.equal(panel.episodeId(), null);
    state.episodes = [...episodes];
    title = "新条目";
    outcome = { choice: null };
    panel.sync();
    await flush();
    assert.equal(calls.length, 2);
    assert.equal(panel.episodeId(), null);
    duration = 1438;
    state.episodes = structuredClone(episodes);
    panel.sync();
    await flush();
    assert.equal(calls.length, 2, "late duration and a fresh bundle cannot add a paid retry");
    outcome = { choice: 3 };
    panel.handle("ai-recognize");
    await flush();
    assert.equal(calls.length, 3);
    assert.equal(panel.episodeId(), 130);
    assert.ok(calls.every(call => call.chapterMatch));
    state.currentEpisodeNumberSource = "ordinal";
    state.currentEpisodeNo = 2;
    panel.sync();
    await flush();
    assert.equal(panel.episodeId(), undefined);
    assert.match(panel.view().html, /第 2 集/);
    assert.equal(calls.length, 3);
    state.currentEpisodeNumberSource = "";
    state.currentEpisodeNo = null;
    outcome = new Error("测试接口离线");
    panel.handle("ai-recognize");
    await flush();
    assert.match(panel.view().html, /测试接口离线.*已使用本地识别规则/);
    assert.equal(panel.episodeId(), undefined);
    assert.equal(calls.length, 4, "a service failure cannot retry by itself or start title cleanup");
    readError = true;
    panel.handle("ai-recognize");
    await flush();
    assert.equal(calls.length, 4);
    assert.match(panel.view().html, /无法读取白名单/);
    readError = false;
    const pending = Promise.withResolvers();
    outcome = pending.promise;
    panel.handle("ai-recognize");
    await flush();
    assert.equal(calls.length, 5);
    state.episodes = [{ ...row(1, "不同的章节"), id: 1111 }];
    pending.resolve({ choice: 1 });
    await flush();
    assert.equal(panel.episodeId(), null, "a late choice cannot point into a different chapter list");
    assert.equal(calls.length, 5);
  });
}
