"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource } = require("./_source");
const { loadParsingFixture } = require("./_parsing-fixture");
const archive = require("./fixtures/ai-numbered-parts.json");

const constants = [
  "EPISODE_PATTERNS", "EPISODE_NUMBER_SOURCE", "EPISODE_MARKER_SOURCE", "EPISODE_RANGE_MARKER_SOURCE",
  "LABELED_EPISODE_RANGE_SOURCE", "COMMON_RESOLUTIONS", "NON_MAIN_EPISODE_PATTERN", "NON_MAIN_KEYWORD_PATTERN",
  "MIN_COLLECTION_PARSED_PARTS", "LONG_VIDEO_MIN_DURATION_SECONDS",
];
const functions = [
  "indexAiChapters", "matchAiChapter", "isPromotionOrClipTitle", "getEpisodeDisplayDurationSeconds", "parseEpisodeDurationText",
  "getEpisodeDisplayNo", "getEpisodeSortValue", "getCollectionInferenceSeasonInfo",
  "getAiPartEpisodeHint", "getQualifiedCollectionPartRows", "parseBareCollectionEpisodeTitle", "stripTrailingDurationText",
  "detectEpisodeNo", "normalizeTitleText", "isNonMainEpisodeTitle", "isOfficialBangumiExtraTitle", "hasEpisodeRangeMarker", "hasMultipleEpisodeLabels",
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

  test(label + ": an unnumbered chapter retains its actual metadata without inventing an episode label", () => {
    for (const invalid of [null, undefined, "", " ", "??", -1]) {
      const unknown = { ...row(12, "前奏"), sort: invalid, ep: 16 };
      const { rows } = api.indexAiChapters(subject, [unknown, ...episodes]);
      assert.deepEqual(Array.from(rows, item => [item.episode, item.sort, item.ep]), [
        [null, null, 16], [1, 1, null], [2, 2, null], [3, 3, null],
      ]);
      assert.equal(rows[0].titleCn, "前奏");
      assert.equal(match("第16集 前奏", [unknown, ...episodes]).chapter?.id, unknown.id);
      assert.equal(match("第1集", [unknown, ...episodes]).chapter?.id, episodes[0].id);
    }
    const labels = api.indexAiChapters(subject, [row(13), row(13.5), row(14)]).rows;
    assert.deepEqual(Array.from(labels, x => x.episode), [1, 1.5, 2]);
  });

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
  });

  test(label + ": BV1wnUizLE8M matches Bangumi 536270 even for 32:42 uploads of 23:40 episodes", () => {
    const index = api.indexAiChapters(archive.subject, archive.episodes);
    const part = item => ({ partNumber: item.page, partTitle: item.part });
    for (const item of archive.pages) {
      const nearbyParts = archive.pages.filter(other => other !== item && Math.abs(item.page - other.page) <= 2).map(part);
      const fields = { videoTitle: archive.title, selectedVideo: item.part, ...part(item), nearbyParts };
      const decision = api.matchAiChapter(index, fields, api.getAiPartEpisodeHint(fields, true), item.duration);
      // The final placeholder must stay unmatched even though Bangumi lists a real episode 13.
      const expected = item.page === 13 ? undefined : archive.episodes.find(row => row.sort === item.page);
      assert.equal(decision.chapter?.id, expected?.id, item.part);
      assert.equal(decision.candidates, undefined, "no model request for " + item.part);
    }
  });

  test(label + ": runtime cannot veto an unambiguous label or resolve a tie, a P index or conflicting labels", () => {
    const tied = [row(1, "起点", "24:00"), row(2, "起点", "45:00")];
    assert.equal(match("起点", tied, 2698).chapter, undefined);
    assert.equal(match("测试动画", tied, 2698).chapter, undefined);
    assert.equal(match("起点", tied, null).chapter, undefined);
    for (const seconds of [180, 1440, 2698, 4000, null]) {
      assert.equal(match("第1话", tied, seconds).chapter.id, 110);
      assert.equal(match("重逢", episodes, seconds).chapter.id, 120);
      assert.equal(match("第1集 重逢", episodes, seconds).chapter, undefined);
    }
    assert.equal(match("第1集 起点", [row(1, "别处", "24:00"), tied[1]], 2700).chapter, undefined);
    assert.equal(match("动画", episodes, 1440, { partNumber: 2, partTitle: "" }).chapter, undefined);
    assert.equal(match("第2话", [row(2, "初遇"), { ...row(2, "重逢"), id: 42 }]).chapter, undefined);
    assert.equal(match("第1话", [{ ...row(1, "初遇"), sort: null }]).chapter, undefined);
    const long = Array.from({ length: 120 }, (_, i) => row(i + 1, "第" + (i + 1) + "集"));
    long[0].name_cn = "起点";
    const shortlist = match("第98集 起点", long, 400).candidates;
    assert.equal(shortlist.length, 24);
    assert.ok(shortlist.some(item => item.sort === 1));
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

  test(label + ": official subtitles keep their word boundaries in both promo and chapter checks", () => {
    const index = api.indexAiChapters(subject, episodes);
    const official = videoTitle => api.matchAiChapter(index, { videoTitle, episodeLabel: "2" }, null, 1440, true);
    for (const title of ["第2集 幕后的黑手", "第2集 采访者", "第2集 情报战", "第2集 OPERATION STRIX", "第2集 EDEN", "第2集 插入曲的故事"]) {
      assert.equal(api.isPromotionOrClipTitle(title, true), false, title);
      assert.equal(official(title).chapter?.id, 120, title);
    }
    for (const title of ["第2集 预告片", "幕后 (1/1)", "第2集 宣传片", "第2集 片段", "第2集 Trailer", "第2集 PV2",
      "第2集 幕后花絮！", "第2集 预告：下一集", "第2集 片段合集", "第2集 番宣/先導片"]) {
      assert.equal(api.isPromotionOrClipTitle(title, true), true, title);
      assert.equal(official(title).chapter, undefined, title);
    }
  });

  test(label + ": a resumed official row outranks a lagging cover, and a list position is never a chapter label", () => {
    const index = api.indexAiChapters(subject, [row(0, "序章"), ...episodes]);
    const fields = { videoTitle: "测试动画 第1话 初遇", officialEpisodePosition: 3 };
    for (const selectedVideo of ["第2集 重逢", "2", "２"]) {
      const match = api.matchAiChapter(index, { ...fields, selectedVideo }, null, 1440, true);
      assert.equal(match.chapter?.id, 120, selectedVideo);
    }
    assert.equal(api.matchAiChapter(index, { ...fields, videoTitle: "测试动画" }, null, 1440, true).chapter, undefined);
    assert.equal(api.matchAiChapter(index, { ...fields, selectedVideo: "第2集 预告片" }, null, 1440, true).chapter, undefined);
    for (const videoTitle of ["特别篇 第2集", "第2集 PV", "第1-3集"]) {
      const result = api.matchAiChapter(index, { ...fields, videoTitle, selectedVideo: "2" }, null, 1440, true);
      assert.equal(result.chapter, undefined);
      assert.equal(result.candidates, undefined);
    }
  });

  test(label + ": a known multi-part upload uses the first P even before any neighbor loads", () => {
    const hints = { currentPartCount: 3, partTitle: "第1话" };
    for (const title of ["测试动画 第3集", "测试动画 1–3集", "测试动画 PV"]) {
      assert.equal(match(title, episodes, 1440, hints).chapter.id, 110, title);
    }
    assert.equal(match("测试动画 第3集", episodes, 1440, { ...hints, partTitle: "" }).issue, "缺少分 P 标题");
    assert.deepEqual(Object.keys(match("测试动画 第3集", episodes, 1440, { ...hints, partTitle: "正式 PV" })), []);
    assert.equal(match("测试动画 第3集", episodes, 1440, { currentPartCount: 1, partTitle: "" }).chapter.id, 130);
  });

  test(label + ": a mixed upload uses the playing row, including P1, for promo detection", () => {
    const heading = "测试动画 第1-3集 + PV / CM 合集";
    const nearbyParts = [{ partNumber: 2, partTitle: "Official Trailer 1" }];
    assert.equal(match(heading, episodes, 1440, { partTitle: "第1集", nearbyParts }).chapter.id, 110);
    const collectionUploads = { currentTitle: heading, currentPartCount: 4, otherTitles: ["预告"] };
    assert.equal(match(heading, episodes, 1440, { partTitle: "第1集", collectionUploads }).chapter.id, 110);
    assert.equal(match(heading, episodes, 1440, { partTitle: "", collectionUploads }).issue, "缺少分 P 标题");
    assert.equal(match(heading, episodes, 1440, { partTitle: "第2集", partNumber: 3 }).chapter.id, 120);
    for (const partTitle of ["Official Trailer 1", "TEASER #2", "第2话 CM", "ＴＶＣＭ第1弹", "PV1", "NCOP", "第1集 片段"]) {
      assert.deepEqual(Object.keys(match(heading, episodes, 60, { partTitle, partNumber: 2 })), [], partTitle);
    }
    for (const title of ["OVA", "OAD", "剧场版", "SP", "OPEN", "Clover", "trailerhouse", "第1-12集"]) {
      assert.equal(api.isPromotionOrClipTitle(title), false, title);
    }
  });

  test(label + ": wait for the correct bound subject, cancel an old choice, and retry only chapter matching", async () => {
    const state = { subjectId: subject.id, subject: null, episodes: [], whitelist: ["test"], accountVersion: 1,
      routeSelectionKey: "/video/BV1wnUizLE8M:p1" };
    const scheduled = new Set(), calls = [];
    const old = Promise.withResolvers();
    let title = "测试动画", outcome = old.promise, panel, duration = 1440, readError = false;
    let pageTitle = "测试动画", seriesTitle = "";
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
      getPageTitle: () => title,
      collectAiTitleFields: () => ({ pageTitle, videoTitle: title, partTitle: title, partNumber: 1, seriesTitle }),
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
    panel.retry();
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
    assert.equal(panel.footer(), "", "the old request cannot show a message on a resolved chapter");
    state.episodes = [];
    panel.sync();
    await flush();
    assert.match(panel.footer(), /暂无正片章节/);
    assert.doesNotMatch(panel.footer(), /ai-recognize/);
    assert.equal(panel.episodeId(), null);
    state.episodes = [...episodes];
    title = "新条目";
    outcome = { choice: null };
    panel.sync();
    await flush();
    assert.equal(calls.length, 2);
    assert.equal(panel.episodeId(), null);
    assert.match(panel.footer(), /未识别集数/);
    assert.match(panel.footer(), /data-action="ai-recognize"/);
    duration = 1438;
    state.episodes = structuredClone(episodes);
    panel.sync();
    await flush();
    assert.equal(calls.length, 2, "late duration and a fresh bundle cannot add a paid retry");
    const waitingForModel = Promise.withResolvers();
    outcome = waitingForModel.promise;
    panel.retry();
    await flush();
    assert.equal(panel.footer(), "", "the issue clears while retrying");
    duration = 1962;
    pageTitle = "(1) 新条目";
    panel.sync();
    await flush();
    waitingForModel.resolve({ choice: 3 });
    await flush();
    assert.equal(calls.length, 3);
    assert.equal(panel.episodeId(), 130);
    assert.equal(panel.footer(), "");
    duration = 1420;
    panel.sync();
    await flush();
    assert.equal(panel.episodeId(), 130, "late media metadata cannot clear an existing choice");
    seriesTitle = "同系列的侧栏";
    panel.sync();
    await flush();
    assert.equal(panel.episodeId(), 130, "a late sidebar must retain the same candidate on the same list");
    assert.equal(calls.length, 3);
    assert.ok(calls.every(call => call.chapterMatch));
    state.currentEpisodeNumberSource = "ordinal";
    state.currentEpisodeNo = 2;
    panel.sync();
    await flush();
    assert.equal(panel.episodeId(), undefined);
    assert.equal(panel.footer(), "");
    assert.equal(calls.length, 3);
    state.currentEpisodeNumberSource = "";
    state.currentEpisodeNo = null;
    outcome = new Error('测试接口离线"><img>');
    panel.retry();
    await flush();
    assert.match(panel.footer(), /测试接口离线.*已使用本地识别规则/);
    assert.match(panel.footer(), /AI 识别失败/);
    assert.doesNotMatch(panel.footer(), /<img>/);
    assert.equal(panel.episodeId(), undefined);
    assert.equal(calls.length, 4, "a service failure cannot retry by itself or start title cleanup");
    readError = true;
    panel.retry();
    await flush();
    assert.equal(calls.length, 4);
    assert.match(panel.footer(), /无法读取白名单/);
    readError = false;
    const pending = Promise.withResolvers();
    outcome = pending.promise;
    panel.retry();
    await flush();
    assert.equal(calls.length, 5);
    state.episodes = [{ ...row(1, "不同的章节"), id: 1111 }];
    pending.resolve({ choice: 1 });
    await flush();
    assert.equal(panel.episodeId(), null, "a late choice cannot point into a different chapter list");
    assert.equal(calls.length, 5);
    title = "新条目 冬季篇";
    outcome = { choice: 1 };
    panel.sync();
    await flush();
    assert.equal(calls.length, 6, "new playback evidence can resolve a previously ambiguous selection");
    assert.equal(calls.at(-1).partTitle, title);
    assert.equal(panel.episodeId(), 1111);
  });
}
