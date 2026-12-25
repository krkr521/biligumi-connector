"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource } = require("./_source");
const { loadParsingFixture } = require("./_parsing-fixture");

const span = { start: 1, end: 12, evidence: "从开篇连播到终幕" };
const multi = choice => ({ choice, videoKind: "multi", ranges: [], episodeSpan: { ...span } });

function fixture(source, bound = false, partTitle = "第二季 " + span.evidence) {
  const title = "测试动画 reaction";
  const subjects = [101, 202].map((id, i) => ({ id, type: 2, name_cn: "测试动画 第" + (i + 1) + "季", eps: 12 }));
  const parts = ["第一季", partTitle, "第二季重播 " + span.evidence, "第二季速看"];
  const part = { bvid: "BVTEST", partCount: parts.length, partNo: 2, title: parts[1] };
  const state = { whitelist: [part.bvid], accountVersion: 1, routeSelectionKey: "/video/BVTEST:p2",
    ...(bound ? { subjectId: 202, subject: subjects[1], episodes: Array.from({ length: 12 }, (_, i) => ({ sort: i + 1 })) }
      : { nonMainKeyword: "测试动画", nonMainResults: subjects }) };
  const calls = [];
  const model = { reply: multi(bound ? 1 : 2), duration: 22936 };
  const api = loadParsingFixture(source, ["createAiTitles", "aiSearchTerms", "preserveAiTitleLanguage",
    "getAiPlaylistSource", "aiPlaylistCandidates", "mergeAiPlaylistTail", "validateAiPlaylistLabels", "aiPlaylistRangeAt", "aiPlaylistMedia"], {
    state, document: { hidden: false, addEventListener() {} },
    window: { setTimeout(fn) { queueMicrotask(fn); return 1; }, clearTimeout() {} },
    render() {}, watchAiSettings() {}, readAiEnabled: () => true,
    isSupportedWatchPage: () => true, isWhitelistedPage: list => list.includes(part.bvid),
    STORAGE: { whitelist: "list" }, readValueFresh: () => JSON.stringify(state.whitelist),
    storedWhitelistText: raw => raw, parseList: JSON.parse, getCurrentRouteSelectionKey: () => state.routeSelectionKey,
    isOfficialBangumiPage: () => false, isVideoCollectionSelectionAheadOfRoute: () => false,
    getPageTitle: () => title, getVideoPartListNodes: () => parts, getVideoPartNodeTitle: value => value,
    getCurrentVideoPartContext: () => part, getLongVideoEpisodeModeDecision: () => null,
    getActiveVideoElement: () => null, getLongVideoDurationSeconds: () => model.duration,
    getNormalEpisodes: () => state.episodes, indexAiChapters: (_, rows) => ({ rows }),
    getAiEchoRecovery: () => model.recovery || null, aiPlaylistExtra: () => false,
    expandAiTitleCandidates: results => results, aiRecoveryChoiceAllowed: subject => subject?.id === 202,
    getCollectionInferenceSeasonInfo: () => null, parseCollectionPartTitle: () => null, aiPlaylistNumber: () => null,
    getCurrentCollectionPartContext: () => model.context, getCollectionMappingRule: () => model.rule,
    getCollectionMappedEpisodeNo: () => model.position,
    collectAiTitleFields: () => ({ videoTitle: title, partNumber: part.partNo, partTitle: part.title }),
    requestAiTitle(fields) {
      calls.push(fields);
      if (fields.playlistMatch && model.reply instanceof Error) throw model.reply;
      return fields.playlistMatch ? model.reply : { title: "测试动画", kind: "compilation", episode: null };
    },
  }, ["LONG_VIDEO_MIN_DURATION_SECONDS"]);
  const panel = api.createAiTitles();
  const flush = () => new Promise(setImmediate);
  const select = n => {
    part.partNo = n;
    part.title = parts[n - 1];
    state.routeSelectionKey = "/video/BVTEST:p" + n;
    panel.sync();
    return flush();
  };
  return { panel, state, calls, model, flush, select };
}

for (const [label, path] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(path);

  test(label + ": a long-video preview scopes the span to the recommended subject and account", async () => {
    const { panel, state, calls, flush } = fixture(source);
    await flush();
    assert.equal(calls.length, 2);
    assert.equal(calls[1].playlistMatch.includeEpisodeSpan, true);
    assert.equal(panel.preview().preferred.id, 202);
    assert.equal(panel.longVideoKind(202), "multi");
    assert.deepEqual(structuredClone(panel.longVideoSpan(202)), span);
    assert.equal(panel.longVideoSpan(101), null, "binding another candidate must not reuse this span");
    state.accountVersion++;
    assert.equal(panel.longVideoSpan(202), null);
  });

  test(label + ": bound long videos request a span without playlist rows and discard a late part", async () => {
    const { panel, calls, model, flush, select } = fixture(source, true);
    await flush();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].playlistMatch.includeEpisodeSpan, true);
    assert.equal(calls[0].playlistMatch.parts.length, 0);
    assert.deepEqual(structuredClone(panel.longVideoSpan(202)), span);
    const old = Promise.withResolvers();
    model.reply = old.promise;
    await select(3);
    assert.equal(calls[1].partNumber, 3);
    assert.equal(panel.longVideoSpan(202), null);
    model.reply = { choice: 1, videoKind: "commentary", ranges: [], episodeSpan: null };
    await select(4);
    old.resolve(multi(1));
    await flush();
    assert.equal(panel.longVideoKind(202), "commentary");
    assert.equal(panel.longVideoSpan(202), null);
  });

  test(label + ": ordinary playlists do not request a long-video span at the two-hour threshold", async () => {
    const { calls, model, panel, flush } = fixture(source);
    model.duration = 7200;
    model.reply = { choice: 2, videoKind: "single", ranges: [] };
    await flush();
    assert.notEqual(calls[1].playlistMatch.includeEpisodeSpan, true);
    assert.equal(panel.preview().issue, "未识别集数");
  });

  test(label + ": only a validated one-part-per-episode row supports a long single episode", async () => {
    for (const segments of [1, 2]) {
      const { panel, model, flush, state } = fixture(source);
      model.reply = { choice: 2, videoKind: "single", ranges: [{ first: 1, last: 2, choice: 2, episode: 3, segments }] };
      await flush();
      assert.equal(panel.longVideoKind(202), "single");
      assert.equal(panel.longVideoSingle(202), segments === 1 ? 4 : null);
      assert.equal(panel.longVideoSingle(101), null);
      assert.equal(panel.longVideoKind(101), "unverified");
      state.accountVersion++;
      assert.equal(panel.longVideoSingle(202), null);
    }
  });

  test(label + ": a movie can be the active range, an ambiguous OVA must not displace a valid TV range", async () => {
    for (const [title, kind, platform] of [["【剧场版】", "movie", "剧场版"], ["【OVA】", "single", "OVA"]]) {
      const { panel, state, model, flush } = fixture(source, false, title);
      Object.assign(state.nonMainResults[1], { platform, eps: 1 });
      state.nonMainResults.push({ id: 303, type: 2, name_cn: "其他篇", platform: "OVA", eps: 4 });
      model.reply = { choice: 2, videoKind: kind, ranges: [
        { first: 1, last: 1, episode: 1, segments: 1, choice: 1 },
        { first: 2, last: 2, episode: 1, segments: 1, choice: 2 },
      ] };
      await flush();
      const preview = panel.preview();
      assert.equal(preview.ranges[0].first, 1);
      assert.equal(preview.ranges.length, kind === "movie" ? 2 : 1);
      assert.equal(preview.preferred?.id, kind === "movie" ? 202 : undefined);
      assert.equal(panel.longVideoKind(202), kind === "movie" ? "movie" : "unverified");
    }
  });

  test(label + ": a confirmed playlist can restore a single episode after reload without calling the model", async () => {
    const { panel, state, model, calls, flush } = fixture(source, true);
    Object.assign(state, { collectionMappings: {}, currentEpisodeNumberSource: "ordinal", currentEpisodeNo: 3 });
    Object.assign(model, { context: { seasonKey: "playlist", segmentCount: 1 }, rule: { subjectId: 202 }, position: 3 });
    await flush();
    assert.equal(panel.longVideoSingle(202), 3);
    assert.equal(calls.length, 0);
    model.context.segmentCount = 2;
    assert.equal(panel.longVideoSingle(202), null);
    model.context.segmentCount = 1;
    model.rule = null;
    assert.equal(panel.longVideoSingle(202), null);
  });

  test(label + ": a rejected alias or inconsistent row cannot silently select the automatic long-video default", async () => {
    for (const recovery of [null, { keyword: "测试动画", season: 2 }]) {
      const { panel, model, flush } = fixture(source);
      model.recovery = recovery;
      model.reply = recovery ? multi(1) : { ...multi(2), ranges: [{ first: 1, last: 4, choice: 2, episode: 1, segments: 1 }] };
      await flush();
      assert.equal(panel.longVideoKind(101), "unverified");
      assert.equal(panel.longVideoKind(202), "unverified");
      assert.equal(panel.longVideoSpan(202), null);
      assert.equal(panel.preview().preferred, undefined);
    }
  });

  test(label + ": invalid video evidence and missing choices require confirmation for this selection only", async () => {
    for (const bound of [false, true]) {
      for (const reply of [
        { choice: null, videoKind: "multi", episodeSpan: null, ranges: [] },
        Object.assign(new Error("bad span"), { errorKind: "invalid-video" }),
      ]) {
        const { panel, model, flush, state } = fixture(source, bound);
        model.reply = reply;
        await flush();
        assert.equal(panel.longVideoKind(202), "unverified");
        assert.equal(panel.longVideoSpan(202), null);
        state.accountVersion++;
        assert.equal(panel.longVideoKind(202), null);
      }
    }
  });
}
