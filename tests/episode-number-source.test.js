"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");
const { loadParsingFixture } = require("./_parsing-fixture");

const constants = [
  "EPISODE_PATTERNS", "EPISODE_NUMBER_SOURCE", "EPISODE_MARKER_SOURCE",
  "EPISODE_RANGE_MARKER_SOURCE", "LABELED_EPISODE_RANGE_SOURCE", "COMMON_RESOLUTIONS",
  "NON_MAIN_EPISODE_PATTERN", "NON_MAIN_KEYWORD_PATTERN", "AUTO_PREVIEW_TITLE_PATTERN", "LONG_VIDEO_MIN_DURATION_SECONDS", "DEFAULT_EPISODE_DURATION_SECONDS",
  "DEFAULT_LONG_VIDEO_EPISODE_OFFSET_SECONDS", "LONG_VIDEO_DISPLAY_OVERFLOW_TOLERANCE_SECONDS", "ANIME_MOVIE_MIN_EPISODE_DURATION_SECONDS",
  "LONG_VIDEO_AUTO_MARK_OVERFLOW_TOLERANCE_SECONDS", "MAX_COLLECTION_SEGMENTS",
];
const functions = [
  "detectCurrentEpisodeNo", "hasOfficialOrdinalConflict", "detectEpisodeNo", "isNonMainEpisodeTitle", "isOfficialBangumiExtraTitle", "isPromotionOrClipTitle", "isAutoPreviewTitle", "normalizeTitleText", "isTotalEpisodeCountMatch",
  "isEpisodeRangeMatch", "hasEpisodeRangeMarker", "normalizeEpisodeSeparators", "isSeasonMarker", "hasMultipleEpisodeLabels", "parseChineseNumber", "isCommonResolutionNumber",
  "getEpisodeSortValue", "getNormalEpisodes", "getCurrentNormalEpisode", "isCurrentEpisodeNumber", "getEpisodeLabelLocalNo", "getEpisodeCollectionTypes",
  "getCollectionMappedEpisodeNo", "parseLongVideoPartTitle", "isExplicitLongVideoPartRange", "getLongVideoPartCacheKey",
  "selectLongVideoEpisodeSegment", "getLongVideoEpisodeSegment", "getLongVideoDetection",
  "getAnimeMoviePlatformDecision", "buildLongVideoEpisodeTimeline", "getEpisodeDurationSeconds",
  "parseEpisodeDurationText", "normalizeLongVideoOffsetSeconds", "median", "inferLongVideoEpisode",
  "refreshLongVideoEpisodeGuess", "refreshEpisodeContextIfChanged", "getEpisodeDisplayNo", "getEpisodeLocalNo",
];
function episodes(sorts) {
  return sorts.map((sort, index) => ({ id: 1000 + index, type: 0, sort, duration_seconds: 1440 }));
}
function setup(source) {
  const api = {
    state: { subjectId: 111, currentEpisodeNo: null, currentEpisodeNumberSource: "", episodes: [], longVideoEpisodeRenderKey: "" },
    location: { pathname: "/video/BVTEST" }, officialOrdinal: null, collection: null, rule: null, part: null,
    episodeContextRefreshSeq: 1, rawTitle: "", getPageTitle: () => api.rawTitle,
    resolveCurrentPageTitle: title => "series:" + title,
    refreshCurrentBindingIfChanged: () => false,
    isVideoCollectionSelectionAheadOfRoute: () => false,
    refreshStandaloneEpisodeInference: async () => null,
    getCurrentCollectionPartContext: () => api.collection,
    isCurrentOrdinaryEpisodeCollection: () => false,
    getCollectionMappingRule: () => api.rule,
    getCurrentCollectionLayoutContext: () => null,
    getOfficialBangumiProgressEpisodeNo: () => api.officialOrdinal,
    getOfficialBangumiProgress: () => api.officialOrdinal ? { position: api.officialOrdinal } : null,
    getActiveEpisodeText: () => "",
    getCurrentVideoPartEpisodeNo: () => null,
    getCurrentVideoPartContext: () => api.part,
    isOfficialBangumiPage: () => api.officialOrdinal != null,
    getPageInitialState: () => ({}),
    resolveLongVideoBindingSubject: () => null,
    getLoadedAnimeMovieClassification: () => false,
    getCachedAnimeMovieClassification: () => false,
    getLongVideoDurationSeconds: (video) => video.duration,
    getLongVideoEpisodeModeDecision: () => true,
    getLongVideoOwnerKey: () => "mid:42",
    getEffectiveLongVideoOffsetSeconds: () => 0,
    isCurrentVideoAutoProgressDisabled: () => false,
    getLongVideoDetectionCacheKey: () => "test",
    render: () => {}, formatTimecode: (value) => String(value),
  };
  return loadParsingFixture(source, functions, api, constants);
}
function currentSort(api, title) {
  api.state.currentEpisodeNo = api.detectCurrentEpisodeNo(title);
  return api.getCurrentNormalEpisode()?.sort ?? null;
}

function setupAutoIdentification(source) {
  const api = setup(source);
  const video = { duration: 6 * 1440, currentTime: 0 };
  const saves = [], marked = [];
  let stored = {};
  Object.assign(api.state, {
    token: "test", subject: { id: 111 }, episodes: episodes([1, 2, 3, 4, 5, 6]), episodeCollections: [],
    isCurrentLongVideoBinding: async (id, mode) => mode === "bind" || id === api.state.subjectId,
    longVideoEpisodeGuessEnabled: true, longVideoEpisodeModes: {}, longVideoIdentifyDismissedKey: "",
    pageKey: "BVTEST", autoWatchFailures: {}, collectionWrites: new Map(),
  });
  assert.equal(currentSort(api, "测试动画 第1集 开始连播"), 1);
  Object.assign(api, {
    routeRefreshSeq: 1, longVideoAutoAcceptInFlight: false, AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: 300,
    STORAGE: { longVideoEpisodeModes: "modes", longVideoEpisodeGuess: "enabled" }, classifyAnimeMovieSubject: async () => false,
    readValueFresh: async () => api.state.longVideoEpisodeGuessEnabled ? "1" : "0",
    displaySubjectName: () => "测试动画", isSupportedWatchPage: () => true, hasCollection: () => true,
    getActiveVideoElement: () => video, getAutoWatchThreshold: () => 80, getAutoWatchScopeKey: () => "test",
    isCurrentCollectionPartAutoMarkEligible: () => true, recordCurrentCollectionSegmentProgressIfNeeded: async () => true,
    clearCurrentCollectionSegmentProgress: async () => {}, captureCollectionOperationContext: () => ({}),
    isCollectionOperationContextCurrent: () => true, patchEpisodes: async ([id]) => { marked.push(id); return true; },
    withBindingsLock: async (fn) => {
      const gate = Promise.withResolvers();
      saves.push(gate);
      await gate.promise;
      return fn();
    },
    readJsonValueFresh: async () => stored, writeJsonValueAsync: async (_, next) => { stored = next; },
    showError: (error) => assert.fail(error), longVideoBindWaitSeq: 0, longVideoBindWaitTimer: 0,
  });
  const names = [
    "maybeOfferLongVideoAutoIdentify", "applyLongVideoAutoAccept", "getLongVideoBindReadiness",
    "getLongVideoDecisionKey", "getCurrentLongVideoPartBindingKey", "parseCollectionPartTitle", "stripTrailingDurationText", "parseCollectionFragment",
    "getLongVideoLegacyDecisionKey", "getStoredLongVideoEpisodeModeDecision", "getLongVideoEpisodeModeDecision",
    "getLongVideoIdentifyDismissKey", "captureRouteContext", "isRouteContextCurrent",
    "setLongVideoEpisodeModeDecision", "updateLongVideoMap", "buildLongVideoBindingPromptState",
    "captureVideoPartBindingGuard", "clearLongVideoBindingPrompt",
    "isInitialRecord", "normalizeStoredMap", "initialBoolean",
    "resolveLongVideoBindingPrompt", "stopLongVideoBindingWaitLoop", "checkAutoWatchProgress", "getCollectionWriteState", "getPendingEpisodeProgress",
    "expireEpisodeAcknowledgements", "confirmEpisodeProgress",
    "isSameAutoWatchTimeline", "observeLongVideoAutoWatch", "getAutoWatchProgressSample", "getAutoWatchFailureRecord", "clearAutoWatchFailureRecord",
    "updateAutoWatchJumpState", "resetAutoWatchObservationState", "getEpisodeCollectionType", "applySingleEpisodeProgress",
  ];
  runInSandbox(names.map((name) => extractFunction(source, name, {
    async: source.includes("  async function " + name + "("),
  })).join("\n"), api);
  return {
    api, saves, marked, flush: () => new Promise(setImmediate),
    sample: async (time) => { video.currentTime = time; await api.checkAutoWatchProgress(); },
  };
}

function setupGrid(source, sorts) {
  const api = setup(source);
  api.state.episodes = episodes(sorts);
  api.state.episodeCollections = [];
  Object.assign(api, {
    renderLongVideoEpisodeHint: () => "", renderAutoProgressModeToggle: () => "",
    getEpisodeAirState: () => "aired", escapeHtml: String,
  });
  const functions = ["renderEpisodeGrid", "getEpisodeCollectionType", "getWatchedCount", "getProgressInfo", "formatEpisodeSort"];
  runInSandbox(functions.map((name) => extractFunction(source, name)).join("\n"), api);
  return api;
}

function setupAiVideo(source, title, kind) {
  const fixture = setupAutoIdentification(source);
  const { api } = fixture;
  api.part = { bvid: "BVTEST", partNo: 1, partCount: 1, title: "", episodeStart: null, episodeEnd: null };
  api.rawTitle = title;
  api.kind = kind;
  api.state.longVideoEpisodeGuessEnabled = false;
  api.state.aiTitles = {
    longVideoKind: id => id === 111 ? api.kind : null,
    longVideoSingle: id => id === 111 ? api.single ?? null : null,
    longVideoSpan: id => id === 111 ? api.span ?? null : null,
    longVideoPending: () => api.pending,
    episodeId: () => undefined,
  };
  api.resolveLongVideoBindingSubject = id => id === 111 ? api.state.subject : null;
  api.state.subject = { id: 111, type: 2, platform: "TV", total_episodes: 6 };
  api.LONG_VIDEO_DETECTION_KEY_MEMO_MS = 2500;
  runInSandbox(["getAiLongVideoAdvice", "hasLongVideoSeasonConflict", "getCollectionInferenceSeasonInfo", "getLongVideoDetectionCacheKey",
    "showLongVideoBindingPrompt", "resetLongVideoEpisodeGuess"]
    .map(name => extractFunction(source, name)).join("\n"), api);
  return fixture;
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(file);
  test(label + ": a reaction with a season range uses the current P, checks the season and keeps timing safeguards", async () => {
    const { api, marked, sample } = setupAiVideo(source, "【租借女友 第1-5季】4K超清未删减完整版 reaction", "multi");
    const title = "第三季1-12";
    Object.assign(api.part, { partNo: 3, partCount: 5, title }, api.parseLongVideoPartTitle(title));
    api.span = { start: 1, end: 12, evidence: "1-12" };
    api.state.episodes = episodes(Array.from({ length: 12 }, (_, i) => i + 1));
    Object.assign(api.state.subject, { name_cn: "租借女友 第二季", total_episodes: 12 });
    const video = api.getActiveVideoElement();
    video.duration = 21232;
    assert.equal(api.getLongVideoEpisodeModeDecision(), null, "another season with the same episode count");
    api.state.longVideoEpisodeGuessEnabled = true;
    assert.equal(api.getLongVideoBindReadiness(video).action, "prompt", "automatic defaults cannot accept a season conflict");
    api.state.subject.name_cn = "银魂 第二季";
    assert.equal(api.getLongVideoBindReadiness(video).action, "prompt", "short series names also have season markers");
    api.kind = null;
    assert.equal(api.getLongVideoBindReadiness(video).action, "prompt", "a missing verdict cannot bypass a visible season conflict");
    api.state.subject.name_cn = "租借女友 第三季";
    api.kind = "multi";
    assert.equal(api.getLongVideoBindReadiness(video).reason, "recognized_video");
    const padded = api.getLongVideoDetection(video);
    assert.equal(padded.segment.episodes.length, 12);
    assert.equal(padded.autoMarkSafe, false);
    video.duration = 12 * 1440;
    await sample(1145);
    await sample(1165);
    assert.deepEqual(marked, [1000], "the explicit range and timeline agree");
    api.part.title = "第三季1-12 无剪辑";
    await sample(1440 + 1145);
    await sample(1440 + 1165);
    assert.equal(api.state.longVideoEpisodeGuess.episodeNo, 2);
    assert.equal(api.state.longVideoEpisodeGuess.autoMarkSafe, false);
    assert.deepEqual(marked, [1000], "ambiguous wording permits a preview only");
  });

  test(label + ": unverified AI responses remain pending confirmation even with automatic identification enabled", async () => {
    const { api, marked, saves, sample } = setupAiVideo(source, "第二季 从开篇连播到终幕", "unverified");
    api.state.longVideoEpisodeGuessEnabled = true;
    assert.equal(api.getLongVideoBindReadiness(api.getActiveVideoElement()).action, "prompt");
    await sample(1145);
    await sample(1165);
    assert.equal(saves.length, 0);
    assert.deepEqual(marked, []);
  });

  test(label + ": a locally recognized endpoint can corroborate a semantic span, but a bare single cannot", () => {
    const { api } = setupAiVideo(source, "租借女友", "multi");
    api.state.episodes = episodes(Array.from({ length: 12 }, (_, i) => i + 13));
    api.state.subject.total_episodes = 12;
    for (const [title, evidence, expected] of [
      ["下半场 · 第七集一路看到季终", "第七集一路看到季终", true],
      ["第二季第七集一路看到季终", "第七集一路看到季终", true],
      ["从EP7刷到最后", "从EP7刷到最后", true],
      ["从EP19刷到最后", "从EP19刷到最后", true],
      ["第7集", "第7集", null],
      ["第8集一路看到季终", "第8集一路看到季终", null],
      ["从EP7刷到最后", "刷到最后", null],
    ]) {
      api.part = { bvid: "BVTEST", partNo: 2, partCount: 2, title, ...api.parseLongVideoPartTitle(title) };
      api.span = { start: 7, end: 12, evidence };
      assert.equal(api.getLongVideoEpisodeModeDecision(), expected, title);
      if (expected) {
        const detection = api.getLongVideoDetection(api.getActiveVideoElement());
        assert.equal(detection.segment.firstEpisodeNo, 7);
        assert.equal(detection.autoMarkSafe, false);
      }
    }
  });

  test(label + ": a single reaction follows ordinary episode progress while a recap earns none", async () => {
    for (const [kind, title, expected] of [
      ["single", "租借女友 第3集 reaction", [1002]],
      ["commentary", "租借女友 第3集 速看解说", []],
    ]) {
      const { api, sample, marked } = setupAiVideo(source, title, kind);
      assert.equal(currentSort(api, title), 3);
      assert.equal(api.getLongVideoEpisodeModeDecision(), false);
      await sample(6900);
      await sample(6930);
      assert.deepEqual(marked, expected, title);
    }
  });

  test(label + ": a verified playlist row identifies a padded single P without supplying progress", async () => {
    const { api, sample, marked, saves } = setupAiVideo(source, "【测试动画 第一至三季】reaction", "single");
    api.state.subject.name_cn = "测试动画 第三季";
    api.state.longVideoEpisodeGuessEnabled = true;
    const video = api.getActiveVideoElement();
    const title = "第三季1";
    api.part = { bvid: "BVTEST", partNo: 13, partCount: 18, title, ...api.parseLongVideoPartTitle(title) };
    assert.equal(currentSort(api, api.rawTitle), null);
    assert.equal(api.getLongVideoBindReadiness(video).action, "prompt", "the classification alone is insufficient");
    api.single = 1;
    api.state.subjectId = null;
    assert.equal(api.getLongVideoBindReadiness(video, 111).reason, "recognized_video", "before binding");
    api.state.subjectId = 111;
    assert.equal(api.getLongVideoEpisodeModeDecision(), false);
    await sample(6900);
    await sample(6930);
    assert.ok(!api.state.longVideoBindingPrompt);
    assert.equal(api.state.currentEpisodeNo, null);
    assert.deepEqual(marked, []);
    assert.equal(saves.length, 0);

    api.collection = { ...api.part, episodeNo: 13 };
    api.rule = { sourceStart: 13, targetStart: 1, subjectId: 111 };
    assert.equal(currentSort(api, api.rawTitle), 1, "the confirmed collection provides the ordinal");
    await sample(6900);
    await sample(6930);
    assert.deepEqual(marked, [1000]);
    assert.equal(saves.length, 0);
    api.state.longVideoEpisodeModes = { "bvid:BVTEST:p13": true };
    assert.equal(api.getLongVideoEpisodeModeDecision(), true, "a saved choice still wins");
    assert.equal(api.getLongVideoBindReadiness(video).reason, "decision_known");
  });

  test(label + ": a proposed single cannot override a conflicting label, season or playback position", async () => {
    const { api, sample, marked, saves } = setupAiVideo(source, "测试动画", "single");
    const video = api.getActiveVideoElement();
    api.state.longVideoEpisodeGuessEnabled = true;
    api.state.subject.name_cn = "测试动画 第三季";
    api.state.currentEpisodeNo = null;
    for (const [title, position] of [
      ["第三季1", 2], ["第三季第2集", 1], ["第二季1", 1], ["第三季1-6", 1], ["第三季1、3", 1],
      ["第三季1 上", 1], ["初见", 0], ["初见", 1.5], ["初见", 7],
    ]) {
      api.part = { bvid: "BVTEST", partNo: 13, partCount: 18, title, ...api.parseLongVideoPartTitle(title) };
      api.single = position;
      assert.equal(api.getLongVideoBindReadiness(video).action, "prompt", title + " / " + position);
    }
    api.single = 1;
    assert.equal(api.getLongVideoEpisodeModeDecision(), false, "the row also works with a subtitle alone");
    runInSandbox(extractFunction(source, "isAutoWatchLongVideoContextCurrent", { async: true }), api);
    api.state.currentEpisodeNo = 2;
    for (const sourceName of ["label", "ordinal"]) {
      api.state.currentEpisodeNumberSource = sourceName;
      assert.equal(api.getLongVideoBindReadiness(video).action, "prompt");
      assert.equal(await api.isAutoWatchLongVideoContextCurrent(), false, "revalidate before a queued write");
    }
    await sample(6900);
    await sample(6930);
    assert.deepEqual(marked, []);
    assert.equal(saves.length, 0);
    api.state.currentEpisodeNo = null;
    api.state.episodes = episodes([13, 14, 15, 16, 17, 18]);
    const title = "第三季 第13集";
    api.part = { ...api.part, title, ...api.parseLongVideoPartTitle(title) };
    assert.equal(api.getLongVideoEpisodeModeDecision(), false, "global episode 13 is the first local chapter");
  });

  test(label + ": a range understood only by AI previews consecutive chapters without recording progress", async () => {
    const { api, sample, marked, saves } = setupAiVideo(source, "租借女友 全季连映 reaction", "multi");
    const title = "第二季 · 从开篇连播到终幕";
    Object.assign(api.part, { partNo: 2, partCount: 5, title }, api.parseLongVideoPartTitle(title));
    Object.assign(api.state.subject, { name_cn: "租借女友 第二季", total_episodes: 12 });
    api.state.episodes = episodes(Array.from({ length: 12 }, (_, i) => i + 13));
    const video = api.getActiveVideoElement();
    video.duration = 12 * 1440;
    const span = { start: 1, end: 12, evidence: "从开篇连播到终幕" };
    for (const invalid of [null, { ...span, evidence: "" }, { ...span, evidence: "全季连映" }, { ...span, end: 13 }]) {
      api.span = invalid;
      assert.equal(api.getLongVideoEpisodeModeDecision(), null, JSON.stringify(invalid));
    }
    api.span = span;
    assert.equal(api.getLongVideoBindReadiness(video).reason, "recognized_video");
    for (const [index, enabled] of [false, true].entries()) {
      api.state.longVideoEpisodeGuessEnabled = enabled;
      await sample(index * 1440 + 1145);
      await sample(index * 1440 + 1165);
      assert.equal(api.state.longVideoEpisodeGuess.episode.sort, 13 + index);
      assert.equal(api.state.longVideoEpisodeGuess.autoMarkSafe, false);
    }
    assert.deepEqual(marked, []);
    assert.equal(saves.length, 0);
    const key = api.getLongVideoDetectionCacheKey(video);
    api.span = { ...span, start: 7 };
    assert.notEqual(api.getLongVideoDetectionCacheKey(video), key, "a revised AI span invalidates the same P's timeline");
    api.span = span;
    api.state.longVideoEpisodeModes = { "bvid:BVTEST:p2": false };
    assert.equal(api.getLongVideoEpisodeModeDecision(), false);
    api.state.longVideoEpisodeModes = {};
    api.state.episodes.at(-1).sort = 25;
    assert.equal(api.getLongVideoEpisodeModeDecision(), null, "episode 24 is missing");
    api.state.episodes.at(-1).sort = 24;
    api.part = { bvid: "BVTEST", partNo: 2, partCount: 2, title: "下半场 · 第七回一路看到季终" };
    api.span = { start: 7, end: 12, evidence: "第七回一路看到季终" };
    video.duration = 6 * 1440;
    await sample(1145);
    await sample(1165);
    const guess = api.state.longVideoEpisodeGuess;
    assert.equal(guess.episodeNo, 7);
    assert.deepEqual(Array.from(guess.segment.episodes, ep => ep.sort), [19, 20, 21, 22, 23, 24]);
    assert.equal(guess.autoMarkSafe, false);
    assert.deepEqual(marked, []);
  });

  test(label + ": AI long-video ranges use actual chapters, preserve offsets and stay preview-only by default", async () => {
    const { api, saves, marked, sample } = setupAiVideo(source, "动画 第三季下半部 07–12 一口气看完", "multi");
    api.state.episodes = episodes(Array.from({ length: 12 }, (_, i) => i + 1));
    api.state.subject.total_episodes = 12;
    const video = api.getActiveVideoElement();
    assert.equal(api.getLongVideoBindReadiness(video).reason, "recognized_video");
    assert.equal(api.getLongVideoBindReadiness(video, 222).action, "prompt", "selection belongs to one subject");
    assert.equal(api.getLongVideoEpisodeModeDecision(), true);
    await sample(1145);
    await sample(1165);
    assert.deepEqual(marked, []);
    assert.equal(api.state.currentEpisodeNo, 7);
    assert.equal(api.state.longVideoEpisodeGuess.autoMarkSafe, false);
    api.state.longVideoEpisodeGuessEnabled = true;
    await sample(1440 + 1145);
    await sample(1440 + 1165);
    assert.equal(api.state.longVideoEpisodeGuess.autoMarkSafe, true);
    assert.deepEqual(marked, [1007]);
    video.duration += 7 * 1440;
    const padded = api.getLongVideoDetection(video);
    assert.equal(padded.autoMarkSafe, false);
    assert.equal(padded.segment.firstEpisodeNo, 7, "padding must not change the range");
    assert.equal(saves.length, 0, "the temporary decision never creates a BV preference");
  });

  test(label + ": AI long-video decisions are scoped to this P and cannot replace a stored mode", () => {
    const { api } = setupAiVideo(source, "动画 第一季全6集", "multi");
    const video = api.getActiveVideoElement();
    const readiness = () => api.getLongVideoBindReadiness(video);
    assert.equal(readiness().reason, "recognized_video");
    api.state.longVideoEpisodeModes = { "bvid:BVTEST": false };
    assert.equal(api.getLongVideoEpisodeModeDecision(), false);
    assert.equal(readiness().reason, "decision_known");
    api.state.longVideoEpisodeModes = {};
    Object.assign(api.part, { partCount: 6, title: "第五话 未删减版" });
    assert.equal(readiness().action, "prompt", "a whole-BV count cannot justify a range for a single P");
    api.kind = "single";
    assert.equal(readiness().reason, "recognized_video");
    api.state.longVideoEpisodeGuessEnabled = true;
    assert.equal(readiness().action, "bind", "a padded episode is not a compilation");
    api.state.longVideoEpisodeModes = { "bvid:BVTEST": true };
    assert.equal(api.getLongVideoEpisodeModeDecision(), true);
    api.state.longVideoEpisodeModes = {};
    api.state.longVideoEpisodeGuessEnabled = false;
    api.part.title = "剧场版 完整版";
    api.kind = "movie";
    assert.equal(readiness().action, "prompt", "a conflicting TV season is not evidence for a film");
    api.state.subject = { id: 111, type: 2, platform: "WEB", total_episodes: 1 };
    api.state.episodes = episodes([1]);
    assert.equal(readiness().reason, "recognized_video");
    video.duration = 1000;
    assert.equal(readiness().reason, "short_duration");
  });

  test(label + ": AI long-video auto-watch checks the current toggle and video offset under the binding lock", async () => {
    const { api } = setupAiVideo(source, "动画 第一季全6集", "multi");
    runInSandbox(extractFunction(source, "isAutoWatchLongVideoContextCurrent", { async: true }), api);
    api.state.longVideoEpisodeGuessEnabled = true;
    api.state.longVideoEpisodeGuess = api.getLongVideoDetection(api.getActiveVideoElement());
    assert.equal(api.state.longVideoEpisodeGuess.autoMarkSafe, true);
    api.STORAGE.longVideoEpisodeGuess = "enabled";
    api.STORAGE.longVideoEpisodeVideoOffsets = "videoOffsets";
    runInSandbox(["initialNumber", "getLongVideoVideoOffsetSeconds"].map(name => extractFunction(source, name)).join("\n"), api);
    api.readValueFresh = async key => key === "enabled" ? "1" : "0";
    api.readJsonValueFresh = async key => key === "videoOffsets" ? { "bvid:BVTEST": 0 } : {};
    assert.equal(await api.isAutoWatchLongVideoContextCurrent(), true);
    api.readValueFresh = async () => "0";
    assert.equal(await api.isAutoWatchLongVideoContextCurrent(), false, "another tab disabled the feature");
    api.readValueFresh = async () => "1";
    api.readJsonValueFresh = async key => key === "videoOffsets" ? { "bvid:BVTEST": 3600 } : {};
    assert.equal(await api.isAutoWatchLongVideoContextCurrent(), false, "another tab recalibrated the timeline");
  });

  test(label + ": AI long-video suggestions need compatible local labels and episode bounds", () => {
    const { api } = setupAiVideo(source, "动画", "multi");
    const video = api.getActiveVideoElement();
    for (const title of ["动画", "动画 第5集", "动画 全12话", "动画 07–12", "动画 01–03、05–06", "动画 01–06 解说速看",
      "动画 01–03+05", "动画 01–03集下", "动画 第5集 01–03"]) {
      api.rawTitle = title;
      assert.equal(api.getLongVideoBindReadiness(video).action, "prompt", title);
      assert.equal(api.getLongVideoEpisodeModeDecision(), null, title);
    }
    api.rawTitle = "动画 第一季01–06一口气看完";
    assert.equal(api.getLongVideoEpisodeModeDecision(), true);
    api.state.episodes = episodes([1, 2, 3, 5, 5, 6]);
    assert.equal(api.getLongVideoEpisodeModeDecision(), null, "a missing chapter cannot be supplied by the model");
    api.rawTitle = "动画 第一季全6集";
    assert.equal(api.getLongVideoEpisodeModeDecision(), null, "totals cannot validate a duplicate chapter");
  });

  test(label + ": pending AI long-video decisions suppress automatic prompts, but preserve manual binds", async () => {
    const { api, saves, marked, sample } = setupAiVideo(source, "动画 第1集", null);
    api.pending = true;
    await sample(6900);
    assert.ok(!api.state.longVideoBindingPrompt);
    api.pending = false;
    await sample(6930);
    assert.equal(api.state.longVideoBindingPrompt.mode, "identify", "unknown falls back to existing UI");
    api.kind = "commentary";
    await sample(6940);
    assert.equal(api.state.longVideoBindingPrompt, null);
    api.showLongVideoBindingPrompt(111, api.captureRouteContext(), { mode: "bind", durationSeconds: 8640 });
    await sample(6950);
    assert.equal(api.state.longVideoBindingPrompt.mode, "bind");
    assert.deepEqual(marked, []);
    assert.equal(saves.length, 0);
  });

  test(label + ": AI commentary cannot earn progress even when identified during a pending watch", async () => {
    const { api, marked, sample } = setupAiVideo(source, "动画 第1集 解说速看", null);
    api.getActiveVideoElement().duration = 100;
    await sample(79);
    let pending = false;
    api.recordCurrentCollectionSegmentProgressIfNeeded = async () => {
      pending = true;
      api.kind = "commentary";
      return true;
    };
    await sample(81);
    assert.equal(pending, true);
    await sample(82);
    assert.deepEqual(marked, []);
  });
  test(label + ": a repeated season between episode labels cannot become an ordinary watch target", () => {
    const api = setup(source);
    api.state.episodes = episodes([11, 12, 13]);
    for (const title of ["Season IV EP12-Season IV EP13", "4th Season EP12 - 4th Season EP13",
      "シーズン4 第12話～シーズン4 第13話", "Ｓ４Ｅ１２＋Ｓｅａｓｏｎ Ｆｏｕｒ ＥＰ１３"]) {
      assert.equal(currentSort(api, title), null, title);
      api.part = { partCount: 2, partNo: 2, title };
      assert.equal(currentSort(api, "作品 第11集"), null, title);
      api.part = null;
    }
    assert.equal(currentSort(api, "Season IV EP12 - 1080P"), 12);
  });
  test(label + ": an unconfirmed heading cannot highlight a stale episode or enable long-video mode", async () => {
    const { api, saves, sample, flush } = setupAutoIdentification(source);
    api.state.unconfirmedVideoTitle = "测试动画第1集";
    assert.equal(currentSort(api, "测试动画 第1集"), null);
    await sample(120);
    await flush();
    assert.equal(saves.length, 0, "do not classify the new archive from the previous player's duration");
    api.state.unconfirmedVideoTitle = "";
    assert.equal(currentSort(api, "另一部动画 第2集"), 2);
    await sample(120);
    await flush();
    assert.equal(saves.length, 1);
    saves[0].resolve();
    await flush();
  });

  test(label + ": movie lookup completion uses current duration, player and identification settings", async () => {
    for (const [change, expected] of [
      ["short", "short_duration"], ["replacement", "short_duration"], ["removed", "duration_unknown"],
      ["disabled", "long_duration"], ["enabled", "auto_identify"], ["known", "decision_known"],
      ["movie", "anime_movie"], ["timeout", "short_duration"],
    ]) {
      const { api } = setupAutoIdentification(source);
      const classification = Promise.withResolvers();
      api.classifyAnimeMovieSubjectWithTimeout = () => classification.promise;
      api.getLongVideoDurationSeconds = video => video?.duration || 0;
      api.state.longVideoEpisodeGuessEnabled = change !== "enabled";
      runInSandbox(extractFunction(source, "getLongVideoBindReadinessForSubject", { async: true }), api);
      const video = api.getActiveVideoElement();
      const pending = api.getLongVideoBindReadinessForSubject(111, video);
      if (["short", "movie", "timeout"].includes(change)) video.duration = 1440;
      if (change === "replacement") api.getActiveVideoElement = () => ({ duration: 1440 });
      if (change === "removed") api.getActiveVideoElement = () => null;
      if (change === "disabled") api.state.longVideoEpisodeGuessEnabled = false;
      if (change === "enabled") api.state.longVideoEpisodeGuessEnabled = true;
      if (change === "known") api.state.longVideoEpisodeModes = { "bvid:BVTEST": false };
      classification.resolve(change === "timeout" ? null : change === "movie");
      const result = await pending;
      assert.equal(result.reason, expected, change);
      if (expected === "short_duration") assert.equal(result.durationSeconds, 1440);
    }
  });

  test(label + ": playback recognizes a late BV part without a watch from the missing menu", async () => {
    const { api, marked, sample } = setupAutoIdentification(source);
    api.getActiveVideoElement().duration = 100;
    api.part = { bvid: "BVTEST", partNo: 2, partCount: 2, title: "" };
    api.rawTitle = "测试动画 第1集";
    api.state.currentEpisodeNo = api.detectCurrentEpisodeNo(api.rawTitle);
    await sample(79);
    await sample(81);
    assert.deepEqual(marked, []);
    assert.equal(api.state.currentEpisodeNo, null);
    api.part.title = "第2集";
    await sample(82);
    await sample(83);
    assert.equal(api.state.currentEpisodeNo, 2);
    assert.deepEqual(marked, [], "do not inherit the previous crossing");
    await sample(79);
    await sample(81);
    assert.deepEqual(marked, [1001]);
  });

  test(label + ": a long BV waits for the selected part before identifying or marking an episode", async () => {
    for (const mode of ["legacy", "automatic", "prompt"]) {
      const { api, marked, sample, saves } = setupAutoIdentification(source);
      api.part = { bvid: "BVTEST", partNo: 2, partCount: 2, title: "" };
      api.rawTitle = "测试动画 第1集";
      api.state.currentEpisodeNo = api.detectCurrentEpisodeNo(api.rawTitle);
      api.state.longVideoEpisodeGuessEnabled = mode !== "prompt";
      api.getLongVideoDetectionCacheKey = () => api.getLongVideoPartCacheKey();
      if (mode === "legacy") api.state.longVideoEpisodeModes = { "bvid:BVTEST": true };
      await sample(1151);
      await sample(1153);
      assert.deepEqual(marked, [], mode);
      assert.equal(api.state.currentEpisodeNo, null, mode);
      assert.equal(saves.length, 0, mode);
      assert.ok(!api.state.longVideoBindingPrompt, mode);
      if (mode !== "legacy") continue;
      api.part.title = "第二部分";
      await sample(1154);
      assert.deepEqual(marked, [], "do not credit the missing part's crossing");
      await sample(1151);
      await sample(1153);
      assert.deepEqual(marked, [1000]);
    }
  });

  test(label + ": a late part rechecks its binding even while tracking is paused or in compilation mode", async () => {
    for (const mode of ["paused part", "paused archive", "compilation", "excluded"]) {
      const { api, sample, marked } = setupAutoIdentification(source);
      const { state } = api;
      state.routeSelectionKey = "/VIDEO/BVTEST:p2";
      api.getCurrentRouteSelectionKey = () => state.routeSelectionKey;
      api.getActiveVideoElement().duration = mode === "compilation" ? 8640 : 100;
      state.longVideoEpisodeModes = { "bvid:BVTEST": mode === "compilation" };
      api.part = { bvid: "BVTEST", partNo: 2, partCount: 2, title: mode === "excluded" ? "花絮" : "" };
      api.rawTitle = "测试动画 第1集";
      api.isCurrentVideoAutoProgressDisabled = () => mode === "paused archive" || (mode === "paused part" && api.part.seasonNo === 2);
      state.currentEpisodeNo = api.isCurrentVideoAutoProgressDisabled() ? null : api.detectCurrentEpisodeNo(api.rawTitle);
      const reads = [];
      api.refreshCurrentBindingIfChanged = () => { reads.push(api.part.title); return false; };
      await sample(5);
      api.part = { ...api.part, title: "S2E1", seasonNo: 2 };
      await sample(6);
      await sample(7);
      assert.deepEqual(reads, ["S2E1"], mode);
      assert.deepEqual(marked, []);
    }
  });

  test(label + ": a late menu re-enables progress controls even when the episode and binding stay unchanged", async () => {
    for (const paused of [false, true]) {
      const { api, sample } = setupAutoIdentification(source);
      const { state } = api;
      loadParsingFixture(source, ["getCurrentVideoProgressKey", "isCurrentVideoAutoProgressDisabled", "renderAutoProgressModeToggle"], api, []);
      state.routeSelectionKey = "/VIDEO/BVTEST:p3";
      state.currentEpisodeNo = null;
      state.disabledAutoProgressVideos = paused ? { "bvid:BVTEST": true } : {};
      state.longVideoEpisodeModes = { "bvid:BVTEST": true };
      api.getCurrentRouteSelectionKey = () => state.routeSelectionKey;
      api.part = { bvid: "BVTEST", partNo: 3, partCount: 3, title: "" };
      api.isVideoCollectionSelectionAheadOfRoute = () => paused && !api.part.title;
      let toggle;
      api.render = () => { toggle = api.renderAutoProgressModeToggle(); };
      api.render();
      assert.match(toggle, /data-disabled="1"/);
      await sample(5);
      api.part = { ...api.part, title: "S3", seasonNo: 3 };
      await sample(6);
      assert.doesNotMatch(toggle, /data-disabled="1"/);
      assert.equal(api.getCurrentVideoProgressKey(), "bvid:BVTEST:p3");
      assert.equal(state.currentEpisodeNo, null);
    }
  });

  test(label + ": a corrected ordinary P cannot transfer the previous episode's watch interval", async () => {
    for (const title of ["花絮", "第2集", "第1集"]) {
      const { api, marked, sample } = setupAutoIdentification(source);
      api.getActiveVideoElement().duration = 100;
      api.part = { bvid: "BVTEST", partNo: 2, partCount: 3, title: "第1集" };
      api.rawTitle = "全集";
      api.state.currentEpisodeNo = api.detectCurrentEpisodeNo(api.rawTitle);
      await sample(79);
      api.part.title = title;
      await sample(81);
      await sample(82);
      assert.deepEqual(marked, title === "第1集" ? [1000] : [], title);
      if (title === "花絮") assert.equal(api.state.currentEpisodeNo, null);
      if (title === "第2集") {
        assert.equal(api.state.currentEpisodeNo, 2);
        await sample(79);
        await sample(81);
        assert.deepEqual(marked, [1001]);
      }
    }
  });

  test(label + ": a blank heading cannot preserve a watch across a corrected or lost part", async () => {
    for (const av of [true, false]) for (const scheduled of [true, false]) {
      for (const next of ["", "花絮", "第2集", "第3集"]) {
        const { api, sample, marked } = setupAutoIdentification(source);
        api.location = new URL("https://www.bilibili.com/video/" + (av ? "av123" : "BVTEST") + "/?p=2");
        api.state.routeSelectionKey = av ? "/VIDEO/AV123:p2" : "/VIDEO/BVTEST:p2";
        api.getCurrentRouteSelectionKey = () => api.state.routeSelectionKey;
        api.getCurrentPartNoFromUrl = () => 2;
        api.getActiveVideoElement().duration = 100;
        let part = { bvid: "BVTEST", partNo: 2, partCount: 2, title: "第2集" };
        if (av) api.getCurrentAvEpisodePart = () => part;
        else api.getCurrentVideoPartContext = () => part;
        api.state.currentEpisodeNo = api.detectCurrentEpisodeNo("测试动画 第1集");
        assert.equal(api.state.currentEpisodeNo, 2);
        await sample(75);
        api.rawTitle = "";
        part = av && !next ? null : { ...part, title: next };
        if (scheduled) api.refreshEpisodeContextIfChanged(1);
        await sample(77);
        await sample(79);
        await sample(81);
        const expected = next === "第2集" ? 2 : next === "第3集" ? 3 : null;
        assert.equal(api.state.currentEpisodeNo, expected, api.state.routeSelectionKey + " / " + next);
        assert.deepEqual(marked, expected ? [999 + expected] : []);
      }
    }
  });

  test(label + ": refreshing unchanged chapters preserves pending retries without inventing a 100% crossing", async () => {
    for (const change of ["metadata", "id", "timing", "part", "watched", "boundary"]) {
      const { api, sample, marked } = setupAutoIdentification(source);
      const video = api.getActiveVideoElement();
      const { state } = api;
      state.longVideoEpisodeModes = { "bvid:BVTEST": true };
      api.getAutoWatchThreshold = () => change === "boundary" ? 100 : 90;
      api.Date = { now: () => 100000 + video.currentTime * 1000 };
      if (change === "boundary") {
        await sample(1438);
      } else {
        state.autoWatchRateLimitRetryAt = 100000 + 1445000;
        for (const time of [1295, 1296, 1440, 1441]) await sample(time);
      }
      // A complete progress refresh also republishes a fresh chapter array.
      const previous = state.longVideoEpisodeGuess.timeline;
      state.episodes = structuredClone(state.episodes);
      state.longVideoDetectionCache = null;
      state.longVideoDetectionKeyMemo = null;
      state.episodes[0].name = "updated";
      if (change === "id") state.episodes[0].id = 2000;
      if (change === "timing") {
        state.episodes[0].duration_seconds -= 10;
        state.episodes[1].duration_seconds += 10;
      }
      if (change === "part") api.part = { bvid: "BVTEST", partNo: 2, partCount: 2, title: "P2" };
      if (change === "watched") state.episodeCollections = [{ episode: { id: 1000 }, type: 2 }];
      if (change === "boundary") {
        await sample(1439);
        assert.deepEqual(marked, [], "fresh chapter objects are not a boundary");
        await sample(1440);
      } else {
        await sample(1445);
      }
      assert.notEqual(state.longVideoEpisodeGuess.timeline, previous);
      assert.deepEqual(marked, change === "metadata" || change === "boundary" ? [1000] : [], change);
    }
  });

  test(label + ": a corrected part range invalidates the timeline before a threshold mark or retry", async () => {
    for (const changeDuringSave of [false, true]) {
      const { api, marked, sample } = setupAutoIdentification(source);
      api.state.episodes = episodes(Array.from({ length: 12 }, (_, index) => index + 1));
      runInSandbox(["getLongVideoDetectionCacheKey", "isCurrentCollectionPartAutoMarkEligible"]
        .map(name => extractFunction(source, name)).join("\n"), api);
      api.getCurrentCollectionLayoutContext = () => ({ currentKind: "long-range" });
      api.LONG_VIDEO_DETECTION_KEY_MEMO_MS = 2500;
      let now = 10000;
      api.Date = { now: () => now };
      api.state.longVideoEpisodeModes = { "bvid:BVTEST:p1": true };
      api.getAutoWatchThreshold = () => 50;
      const part = title => ({ bvid: "BVTEST", partNo: 1, partCount: 2, title, ...api.parseLongVideoPartTitle(title) });
      api.part = part("S2 1-6");
      await sample(719);
      assert.equal(api.state.currentEpisodeNo, 1);
      now += 1000;
      const correct = () => { api.part = part("S2 7-12"); };
      if (changeDuringSave) api.recordCurrentCollectionSegmentProgressIfNeeded = async () => { correct(); return true; };
      else correct();
      await sample(720);
      assert.deepEqual(marked, [], "chapter 1 no longer belongs to this part");
      await sample(719);
      assert.equal(api.state.currentEpisodeNo, 7);
      await sample(720);
      assert.deepEqual(marked, [1006]);
    }
  });

  for (const [path, title] of [["ss29308", "测试动画 第1集"], ["md28224078", "测试动画"]]) {
    function seasonPlayback() {
      const { api, marked, sample } = setupAutoIdentification(source);
      const route = "/bangumi/play/" + path;
      const row = (id, textContent) => ({
        textContent, matches: () => true, getAttribute: name => name === "href" ? "/bangumi/play/ep" + id : null,
        closest: () => ({ querySelector: () => ({ textContent: "正片" }) }),
      });
      const links = [row(307454, "第1集")];
      const initial = { season_id: 29308, media_id: 28224078, epInfo: { id: 307454, title: "1" } };
      api.state.routeSelectionKey = route;
      api.state.pageKey = "bili:md28224078";
      api.state.disabledAutoProgressVideos = { "bangumi:ep307454": true };
      api.rawTitle = title;
      api.getActiveVideoElement().duration = 100;
      Object.assign(api, {
        getCurrentRouteSelectionKey: () => route, location: { pathname: route, href: "https://www.bilibili.com" + route },
        getBvIdFromUrl: () => "", isVisible: () => true, isOfficialBangumiPage: () => true,
        URL, getSeriesTitle: () => "测试动画", getOfficialBangumiMediaIdFromDom: () => "28224078",
        getPageInitialState: () => initial,
        getActiveEpisodeText: () => links[0]?.textContent || "第1集", document: { querySelectorAll: () => links },
      });
      api.getOfficialBangumiProgress = () => null;
      runInSandbox(["getOfficialBangumiPlayingSectionTitle", "getOfficialBangumiPlayingEpisodeId", "getRouteHrefWithoutTracking",
        "isOfficialBangumiEpisodeExtra",
        "getOfficialBangumiInitialEpisode", "getInitialBangumiIds", "stripBiliPrefix",
        "getCurrentVideoProgressKey", "getLongVideoLegacyDecisionKey", "isCurrentVideoAutoProgressDisabled",
        "stripOfficialBangumiProgressSuffix"].map(name => extractFunction(source, name)).join("\n"), api);
      return { api, marked, sample, links, initial, row };
    }

    test(label + ": " + path + " a foreign section's lone counter cannot supply an AI ordinal or earn progress", async () => {
      for (const direct of path.startsWith("ss") ? [false, true] : [false]) {
        for (const phase of ["ready", "preview", "late", "unmounted", "queued", "same", "bare"]) {
          const { api, marked, sample, links, initial, row } = seasonPlayback();
          if (direct) {
            const route = "/bangumi/play/ep307455";
            api.location = new URL("https://www.bilibili.com" + route);
            api.getCurrentRouteSelectionKey = () => route;
            api.state.routeSelectionKey = route;
          }
          api.rawTitle = "测试动画 第2集";
          initial.epInfo = { id: 307455, title: "第2集" };
          const counter = { textContent: ({
            preview: "预告 (3/4)", same: "正片 (3/6)", bare: "(3/6)",
          })[phase] || "元祖迷你动画 (3/6)" };
          const showRow = () => { links[0] = row(307455, "第2集"); };
          const late = ["late", "unmounted", "queued"].includes(phase);
          if (late) links.length = 0;
          else showRow();
          api.document.querySelectorAll = selector => selector.includes("eplist_") ? [counter] : links;
          runInSandbox(["getOfficialBangumiProgressEpisodeNo", "getOfficialBangumiProgress",
            "parseOfficialBangumiProgressEpisodeNo", "collectAiTitleFields"]
            .map(name => extractFunction(source, name)).join("\n"), api);
          api.refreshEpisodeContextIfChanged(1);
          if (late) assert.equal(api.state.currentEpisodeNo, 3);
          if (phase === "queued") {
            api.recordCurrentCollectionSegmentProgressIfNeeded = async () => { showRow(); return true; };
            await sample(79);
            await sample(81);
            assert.deepEqual(marked, [], "the late row retires the queued mark");
          } else if (late) {
            showRow();
            if (phase === "unmounted") counter.textContent = "";
            await sample(10);
          }
          const trusted = phase === "same" || phase === "bare";
          const fields = api.collectAiTitleFields();
          assert.equal(fields.selectedVideo, "第2集");
          assert.equal(fields.officialEpisodePosition, trusted ? 3 : undefined, phase);
          assert.equal(api.state.currentEpisodeNo, trusted ? 3 : 2, phase);
          await sample(79);
          await sample(81);
          assert.deepEqual(marked, [trusted ? 1002 : 1001], phase);
        }
      }
    });

    test(label + ": " + path + " a late section correction can only reuse the same continuous playback", async () => {
      for (const mode of ["same", "unrelated undo", "undo", "seek", "source", "account", "pause", "first", "other EP", "trailer",
        "watched counter", "waiting", "waiting undo", "sent", "lost"]) {
        const { api, marked, sample, links, initial, row } = seasonPlayback();
        api.rawTitle = "测试动画 第2集";
        initial.epInfo = { id: 307455, title: "第2集" };
        links.length = 0;
        const video = api.getActiveVideoElement();
        video.currentSrc = "media-1";
        api.state.accountVersion = 1;
        const counter = { textContent: "元祖迷你动画 (3/6)" };
        api.document.querySelectorAll = selector => selector.includes("eplist_") ? [counter] : links;
        runInSandbox(["getOfficialBangumiProgress", "parseOfficialBangumiProgressEpisodeNo", "cancelPendingAutoWatch"]
          .map(name => extractFunction(source, name)).join("\n"), api);
        api.refreshEpisodeContextIfChanged(1);
        assert.equal(api.state.currentEpisodeNo, 3);
        if (mode === "watched counter") api.applySingleEpisodeProgress(1002, 2);
        if (mode !== "first") await sample(79);
        const append = () => {
          links[0] = row(mode === "other EP" ? 307456 : 307455, mode === "trailer" ? "第2集 预告" : "第2集");
        };
        const held = ["waiting", "waiting undo", "sent", "lost"].includes(mode);
        const reached = Promise.withResolvers(), resume = Promise.withResolvers();
        if (held) {
          api.captureCollectionOperationContext = () => ({ subjectId: 111, accountVersion: 1 });
          api.handleAutoWatchSyncFailure = () => {};
          api.patchEpisodes = async ([id], _type, _message, _reload, _context, current) => {
            if (id === 1002) {
              reached.resolve();
              await resume.promise;
              if (mode === "lost") {
                api.getCollectionWriteState(111, 1).unverifiedEpisodes = new Map([[id, 2]]);
                throw new Error("reply lost");
              }
              if (mode !== "sent" && !current()) return false;
            }
            marked.push(id);
            return true;
          };
        } else api.recordCurrentCollectionSegmentProgressIfNeeded = async () => { append(); return true; };
        const pending = sample(81);
        await (held ? reached.promise : pending);
        assert.deepEqual(marked, [], mode);
        append();
        if (mode.endsWith("undo")) api.cancelPendingAutoWatch([mode === "unrelated undo" ? 1004 : 1001]);
        if (mode === "seek") api.state.autoWatchBlockedKey = api.state.autoWatchLastVideoKey;
        if (mode === "source") video.currentSrc = "media-2";
        if (mode === "account") api.state.accountVersion++;
        if (mode === "pause") api.resetAutoWatchObservationState();
        api.refreshEpisodeContextIfChanged(1);
        await sample(82);
        resume.resolve();
        await pending;
        await sample(83);
        const recover = ["same", "unrelated undo", "waiting", "watched counter"].includes(mode);
        assert.deepEqual(marked, recover ? [1001] : mode === "sent" ? [1002] : [], mode);
      }
    });

    test(label + ": " + path + " an old EP in a secondary menu or preload cannot identify the playing EP", async () => {
      for (const direct of path.startsWith("ss") ? [false, true] : [false]) {
        for (const mode of ["stale", "nested", "hidden", "preload", "current", "unlinked"]) {
          const { api, initial, links, row, marked, sample } = seasonPlayback();
          if (direct) {
            const route = "/bangumi/play/ep307455";
            api.location = new URL("https://www.bilibili.com" + route);
            api.getCurrentRouteSelectionKey = () => route;
            api.state.routeSelectionKey = route;
          }
          api.rawTitle = "测试动画";
          api.state.currentEpisodeNo = null;
          api.state.disabledAutoProgressVideos = {};
          links[0] = row(307455, "");
          initial.epInfo = mode === "preload" ? { id: 307455, title: "第2集" }
            : direct ? {} : { id: 307454, title: "第1集" };
          const old = row(3074553, "第1集");
          const current = row(307455, "第2集");
          const active = mode === "nested" ? [{ ...old, getAttribute: () => null, closest: () => old }]
            : mode === "current" ? [old, current]
            : mode === "unlinked" ? [{ ...current, getAttribute: () => null, closest: () => null }] : [old];
          for (const item of active) item.querySelectorAll = () => [];
          api.getCurrentPartNoFromUrl = () => null;
          api.document.querySelectorAll = selector => selector.includes("SectionPanel_panel") ? links
            : selector.includes(mode === "hidden" ? "bpx-player-ctrl-eplist-menu-item" : ".ep-list .active") ? active : [];
          api.document.querySelector = selector => api.document.querySelectorAll(selector)[0];
          runInSandbox(["getOfficialBangumiProgressEpisodeNo", "getActiveEpisodeText", "getActiveEpisodeNodeText", "collectAiTitleFields"]
            .map(name => extractFunction(source, name)).join("\n"), api);
          api.refreshEpisodeContextIfChanged(1);
          const found = ["preload", "current", "unlinked"].includes(mode);
          assert.equal(api.collectAiTitleFields().episodeLabel, found ? "第2集" : "", mode);
          await sample(79);
          await sample(81);
          assert.deepEqual(marked, found ? [1001] : [], mode);
        }
      }
    });

    test(label + ": " + path + " a resumed episode cannot inherit the old heading or its blank-page highlight", async () => {
      for (const mode of ["subtitle", "blank", "resumed", "trailer", "current", "preview", "first-preview", "different-preview"]) {
        const { api, initial, links, row, marked, sample } = seasonPlayback();
        const old = ["trailer", "different-preview"].includes(mode) ? "第1集 预告片" : "第1集";
        api.rawTitle = "测试动画 " + (mode === "different-preview" ? "第2集 预告片" : old);
        api.state.currentEpisodeNo = null;
        api.state.disabledAutoProgressVideos = {};
        initial.epInfo.title = old;
        links[0] = row(307454, old);
        api.getActiveEpisodeText = () => "";
        runInSandbox(["getOfficialBangumiProgressEpisodeNo", "collectAiTitleFields"]
          .map(name => extractFunction(source, name)).join("\n"), api);
        if (!["resumed", "first-preview"].includes(mode)) api.refreshEpisodeContextIfChanged(1);
        links[0] = row(307455, mode === "trailer" || mode.endsWith("preview") ? "第2集" : "樱花开了");
        if (mode === "blank") api.rawTitle = "";
        if (mode === "current") api.rawTitle = "测试动画 第2集";
        if (mode === "preview") api.rawTitle = "测试动画 第2集 预告片";
        if (mode === "first-preview") api.rawTitle = "测试动画 第1集 Trailer";
        api.document.title = api.rawTitle;
        api.refreshEpisodeContextIfChanged(1);
        const fields = api.collectAiTitleFields();
        assert.equal(fields.selectedVideo, links[0].textContent);
        assert.equal(fields.videoTitle, mode === "current" || mode.endsWith("preview") ? api.rawTitle : "", mode);
        assert.equal(fields.pageTitle, fields.videoTitle);
        await sample(79);
        await sample(81);
        const ready = ["trailer", "current"].includes(mode);
        assert.deepEqual(marked, ready ? [1001] : [], mode);
        if (!ready) {
          assert.equal(api.state.currentEpisodeNo, null, mode);
          api.rawTitle = "测试动画 第2集";
          api.refreshEpisodeContextIfChanged(1);
          assert.equal(api.collectAiTitleFields().videoTitle, api.rawTitle);
          await sample(10);
          await sample(79);
          await sample(81);
          assert.deepEqual(marked, [1001], mode);
        }
      }
    });

    function singleFeaturePlayback() {
      const playback = seasonPlayback();
      const { api, links } = playback;
      const progress = { textContent: "正片 (1/1)" };
      api.state.episodes = episodes([1]);
      api.state.subject.total_episodes = 1;
      api.state.disabledAutoProgressVideos = {};
      api.rawTitle = "测试动画";
      api.getActiveEpisodeText = () => links[0]?.textContent || "";
      api.document.querySelectorAll = selector => selector.includes("eplist_") ? [progress] : links;
      runInSandbox(["getOfficialBangumiProgressEpisodeNo", "getOfficialBangumiProgress", "parseOfficialBangumiProgressEpisodeNo"]
        .map(name => extractFunction(source, name)).join("\n"), api);
      return { ...playback, progress };
    }

    test(label + ": " + path + " a film panel can show the single feature's counter beside the work name", async () => {
      for (const label of ["正片 (1/1)", "剧场版 (1/1)", "预告 (1/1)", "正片 (1/12)"]) {
        const { api, links, initial, row, marked, sample, progress } = singleFeaturePlayback();
        links[0] = row(307455, "正片");
        links[0].closest = () => ({ querySelector: () => ({ textContent: "剧场版" }) });
        initial.epInfo = { id: 307455, title: "正片" };
        progress.textContent = label;
        api.refreshEpisodeContextIfChanged(1);
        await sample(79);
        await sample(81);
        assert.deepEqual(marked, ["正片 (1/1)", "剧场版 (1/1)"].includes(label) ? [1000] : [], label);
      }
    });

    test(label + ": " + path + " an offscreen trailer cannot block its verified single feature", async () => {
      const { api, links, initial, row, marked, sample } = singleFeaturePlayback();
      links[0] = row(307454, "预告片");
      initial.epInfo = { id: 307454, title: "预告片" };
      api.state.disabledAutoProgressVideos = { "bangumi:ep307454": true };
      api.refreshEpisodeContextIfChanged(1);
      links.length = 0;
      initial.epInfo = { id: 307455, title: "正片" };
      api.refreshEpisodeContextIfChanged(1);
      await sample(79);
      await sample(81);
      assert.deepEqual(marked, [1000]);
      assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455");
      assert.equal(api.state.disabledAutoProgressVideos["bangumi:ep307454"], true);
    });

    test(label + ": " + path + " a playing trailer overrides the feature ordinal even with an unchanged heading", async () => {
      for (const offscreen of [false, true]) {
        const { api, links, initial, row, marked, sample, progress } = singleFeaturePlayback();
        links[0] = row(307455, "正片");
        initial.epInfo = { id: 307455, title: "正片" };
        api.refreshEpisodeContextIfChanged(1);
        await sample(1);
        links[0] = row(307454, "预告片");
        initial.epInfo = { id: 307454, title: "预告片" };
        if (!offscreen) progress.textContent = "预告 (1/1)";
        api.refreshEpisodeContextIfChanged(1);
        assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307454");
        if (offscreen) links.length = 0;
        await sample(79);
        await sample(81);
        assert.deepEqual(marked, [], "a visible or cached trailer must not count towards the feature");
        links[0] = row(307455, "第1集 特典的秘密");
        initial.epInfo = { id: 307455, title: "正片" };
        progress.textContent = "正片 (1/1)";
        api.refreshEpisodeContextIfChanged(1);
        await sample(79);
        await sample(81);
        assert.deepEqual(marked, [1000], "a normal episode can still contain 特典 in its name");
      }
    });

    test(label + ": " + path + " only the playing episode's own extra metadata can veto a feature ordinal", async () => {
      for (const mode of ["panel", "progress", "preload", "subtitle", "late", "other", "normal"]) {
        const { api, links, initial, row, marked, sample, progress } = singleFeaturePlayback();
        links[0] = row(307455, "第1集");
        initial.epInfo = { id: mode === "other" ? 307454 : 307455, title: ["preload", "other"].includes(mode) ? "预告片" : "1" };
        if (mode === "subtitle") initial.epInfo.long_title = "第1集 预告片";
        if (mode === "panel") links[0].closest = () => ({ querySelector: () => ({ textContent: "预告" }) });
        if (mode === "progress") {
          links.length = 0;
          progress.textContent = "预告片 (1/1)";
        }
        api.refreshEpisodeContextIfChanged(1);
        assert.equal(api.state.currentEpisodeNo, 1);
        if (mode === "late") api.recordCurrentCollectionSegmentProgressIfNeeded = async () => {
          initial.epInfo.title = "第1集 预告片";
          return true;
        };
        await sample(79);
        await sample(81);
        assert.deepEqual(marked, ["other", "normal"].includes(mode) ? [1000] : [], mode);
      }
    });

    test(label + ": " + path + " subtitle words can identify an official episode with or without a mounted list", async () => {
      for (const source of ["row", "heading", "both", "late", "preview"]) {
        const { api, links, initial, row, marked, sample } = seasonPlayback();
        const name = source === "preview" ? "第2集 预告片" : "第2集 幕后的黑手";
        api.state.disabledAutoProgressVideos = {};
        api.rawTitle = source === "row" ? "测试动画" : "测试动画 第2集 EDEN";
        initial.epInfo = { id: 307455, title: source === "heading" ? "第2话 OPERATION STRIX" : "2" };
        if (source === "heading") links.length = 0;
        else links[0] = row(307455, name);
        api.refreshEpisodeContextIfChanged(1);
        if (source === "late") api.recordCurrentCollectionSegmentProgressIfNeeded = async () => {
          api.rawTitle = "测试动画 第2集 OP";
          return true;
        };
        await sample(79);
        await sample(81);
        assert.deepEqual(marked, ["late", "preview"].includes(source) ? [] : [1001], source);
      }
    });

    test(label + ": " + path + " returning to an earlier playing row after an offscreen switch invalidates pending marks", async () => {
      for (const update of ["metadata", "delayed", "paused"]) {
        const { api, sample, marked, links, initial, row } = seasonPlayback();
        links.length = 0;
        api.rawTitle = "测试动画 第1集";
        if (update !== "paused") api.state.disabledAutoProgressVideos = {};
        api.document.addEventListener = (name, fn) => { if (name === "loadedmetadata") api.loaded = fn; };
        Object.assign(api, {
          getActiveEpisodeText: () => links[0]?.textContent || "", getPageKey: () => api.state.pageKey,
          shouldUseRawTitleForPreview: () => false, getCurrentSeasonSearchKeyword: () => "测试动画",
          MutationObserver: class { constructor(callback) { api.mutate = callback; } observe() {} },
          hookHistoryNavigation: () => {}, mutationTouchesOfficialBangumiEpisodeList: () => true,
          scheduleEpisodeContextRefresh: () => {},
          scheduleRouteRefresh: () => {
            api.refreshPageContext();
            api.refreshCurrentEpisodeRecognitionState();
          },
        });
        runInSandbox(["observeRouteChanges", "refreshPageContext", "refreshVideoAutoProgressMode",
          "refreshCurrentEpisodeRecognitionState"].map(name => extractFunction(source, name)).join("\n"), api);
        api.refreshPageContext();
        api.observeRouteChanges();
        api.rawTitle = "测试动画 第2集";
        initial.epInfo = { id: 307455, title: "2" };
        if (update === "delayed") api.refreshEpisodeContextIfChanged(1);
        else api.loaded({ target: api.getActiveVideoElement() });
        assert.equal(api.state.currentEpisodeNo, 2);

        const lock = Promise.withResolvers();
        api.recordCurrentCollectionSegmentProgressIfNeeded = () => lock.promise;
        await sample(79);
        const waiting = sample(81);
        links.push(row(307454, "第1集"));
        api.mutate([{ type: "childList" }]);
        lock.resolve(true);
        await waiting;
        assert.deepEqual(marked, [], "the offscreen EP2 must not send after EP1 returns");
        assert.equal(api.state.currentEpisodeNo, update === "paused" ? null : 1, update);
        await sample(79);
        api.mutate([{ type: "attributes" }]);
        await sample(81);
        assert.deepEqual(marked, update === "paused" ? [] : [1000], "the same row must preserve EP1 playback");
      }
    });

    function pausedSeason(headingFirst) {
      const playback = seasonPlayback();
      const { api, initial, links } = playback;
      links.length = 0;
      let stored = { "bangumi:ep307454": true, "bangumi:ep307455": true };
      api.state.disabledAutoProgressVideos = stored;
      api.rawTitle = headingFirst ? "测试动画 第2集" : "测试动画 第1集";
      if (!headingFirst) initial.epInfo = { id: 307455, title: "2" };
      Object.assign(api, {
        getActiveEpisodeText: () => "", getPageKey: () => api.state.pageKey,
        shouldUseRawTitleForPreview: () => false, getCurrentSeasonSearchKeyword: () => "测试动画",
        withBindingsLock: fn => fn(), readJsonValueFresh: async () => stored,
        writeJsonValueAsync: async (_, value) => { stored = value; },
        render: () => { playback.toggle = api.renderAutoProgressModeToggle(); },
      });
      const names = ["refreshPageContext", "setCurrentVideoAutoProgressDisabled", "syncVideoAutoProgressFromStorage",
        "refreshVideoAutoProgressMode", "refreshCurrentEpisodeRecognitionState", "tryParseJson", "renderAutoProgressModeToggle"];
      runInSandbox(names.map(name => extractFunction(source, name, { async: name === "setCurrentVideoAutoProgressDisabled" })).join("\n"), api);
      api.refreshPageContext();
      api.render();
      assert.match(playback.toggle, /data-disabled="1"/);
      return playback;
    }

    test(label + ": " + path + " resuming a paused EP without a row cannot mark the previous heading", async () => {
      for (const remote of [false, true]) {
        const { api, marked, sample } = pausedSeason(false);
        await api.setCurrentVideoAutoProgressDisabled(false);
        assert.equal(api.state.disabledAutoProgressVideos["bangumi:ep307455"], true, "no change while the heading conflicts");
        api.rawTitle = "测试动画 第2集";
        // A settings event can precede the next delayed episode observation.
        if (remote) api.syncVideoAutoProgressFromStorage('{"bangumi:ep307454":true}');
        else {
          api.render();
          await api.setCurrentVideoAutoProgressDisabled(false);
        }
        assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455");
        assert.equal(api.state.disabledAutoProgressVideos["bangumi:ep307454"], true);
        assert.equal(api.state.disabledAutoProgressVideos["bangumi:ep307455"], undefined);
        await sample(79);
        await sample(81);
        assert.deepEqual(marked, [1001], "EP1 is still paused");
        assert.equal(api.state.currentEpisodeNo, 2);
      }
    });

    test(label + ": " + path + " resolving a conflict re-enables the toggle even on a paused EP", async () => {
      for (const [headingFirst, viaPlayback] of [[true, false], [false, false], [false, true]]) {
        const playback = pausedSeason(headingFirst);
        const { api, initial, sample, marked } = playback;
        api.rawTitle = "测试动画 第2集";
        initial.epInfo = { id: 307455, title: "2" };
        if (viaPlayback) await sample(5);
        else api.refreshEpisodeContextIfChanged(1);
        assert.doesNotMatch(playback.toggle, /data-disabled="1"/);
        assert.match(playback.toggle, /biligumi-auto-progress-mode paused/);
        assert.equal(api.state.currentEpisodeNo, null);
        await sample(79);
        await sample(81);
        assert.deepEqual(marked, []);
      }
    });

    test(label + ": " + path + " keeps a resumed EP's label when the heading lags or the playing row unmounts", async () => {
      const { api, marked, sample, links, row } = seasonPlayback();
      api.refreshEpisodeContextIfChanged(1);
      assert.equal(api.state.currentEpisodeNo, null, "the first EP is paused");
      links.push(row(307455, "第2集"));
      api.refreshEpisodeContextIfChanged(1);
      assert.equal(api.getCurrentVideoProgressKey(), "");
      await sample(79);
      await sample(81);
      assert.deepEqual(marked, [], "overlapping active rows cannot enable writes for a paused EP");
      links.shift();
      api.refreshEpisodeContextIfChanged(1);
      assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455");
      links.length = 0;
      api.location.href += "?share_source=copy_web&share_medium=android";
      api.refreshEpisodeContextIfChanged(1);
      await sample(79);
      await sample(81);
      assert.deepEqual(marked, [1001], "do not write to the paused first episode");
      links.push(row(307454, "第1集"));
      api.refreshEpisodeContextIfChanged(1);
      assert.equal(api.state.currentEpisodeNo, null);

      // A grid and a list showing the same EP agree. A second ID can
      // appear during a retry, before the route observer has run.
      links.splice(0, links.length, row(307456, "第3集"), row(307456, "3"));
      api.refreshEpisodeContextIfChanged(1);
      assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307456");
      assert.equal(api.state.currentEpisodeNo, 3);
      let retried = false;
      api.patchEpisodes = async ([id], type, message, reload, context, canContinue) => {
        retried = true;
        links.push(row(307455, "第2集"));
        if (!canContinue()) return false;
        marked.push(id);
        return true;
      };
      await sample(79);
      await sample(81);
      assert.equal(retried, true);
      assert.deepEqual(marked, [1001], "the previous EP cannot retry during a conflict");
    });

    test(label + ": " + path + " returning to the paused opening EP cannot credit the resumed EP", async () => {
      for (const mounted of [true, false]) {
        const { api, marked, sample, links, initial, row } = seasonPlayback();
        links[0] = row(307455, "第2集");
        api.rawTitle = "测试动画 第1集";
        api.refreshEpisodeContextIfChanged(1);
        assert.equal(api.state.currentEpisodeNo, 2);
        if (!mounted) links.length = 0;
        if (mounted) api.rawTitle = "测试动画 第2集";
        else initial.epInfo = { id: 307455, title: "2" };
        api.refreshEpisodeContextIfChanged(1);
        assert.equal(api.state.currentEpisodeNo, 2, "one piece of evidence has caught up");
        initial.epInfo = { id: 307455, title: "2" };
        api.rawTitle = "测试动画 第2集";
        api.refreshEpisodeContextIfChanged(1);
        assert.equal(api.state.currentEpisodeNo, 2);
        links.length = 0;
        api.location.href += "?spm_id_from=333.337.0.0";
        api.rawTitle = "测试动画 第1集";
        initial.epInfo = { id: 307454, title: "1" };
        api.refreshEpisodeContextIfChanged(1);
        await sample(79);
        await sample(81);
        assert.deepEqual(marked, []);
        assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307454");
        assert.equal(api.state.currentEpisodeNo, null);
      }
    });

    test(label + ": " + path + " successive offscreen switches cannot use the previous EP's pause setting", async () => {
      const { api, marked, sample, links, initial, row } = seasonPlayback();
      api.state.disabledAutoProgressVideos = { "bangumi:ep307457": true };
      links[0] = row(307455, "第2集");
      api.rawTitle = "测试动画 第2集";
      initial.epInfo = { id: 307455, title: "2" };
      api.refreshEpisodeContextIfChanged(1);
      links.length = 0;
      api.rawTitle = "测试动画 第3集";
      initial.epInfo = { id: 307456, title: "3" };
      api.refreshEpisodeContextIfChanged(1);
      assert.equal(api.state.currentEpisodeNo, 3);
      api.rawTitle = "测试动画 第4集";
      api.refreshEpisodeContextIfChanged(1);
      await sample(79);
      await sample(81);
      assert.deepEqual(marked, [], "the stale EP3 snapshot must not enable EP4");
      initial.epInfo = { id: 307457, title: "4" };
      api.refreshEpisodeContextIfChanged(1);
      assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307457");
      assert.equal(api.state.currentEpisodeNo, null);
      links.push(row(307458, "第5集"));
      api.refreshEpisodeContextIfChanged(1);
      await sample(79);
      await sample(81);
      assert.deepEqual(marked, [1004], "the live EP5 row takes precedence over the stale EP4 title");
    });

    test(label + ": " + path + " without any episode row waits for a matching title and preload on each switch", async () => {
      for (const headingFirst of [true, false]) {
        const { api, marked, sample, links, initial } = seasonPlayback();
        links.length = 0;
        api.getActiveEpisodeText = () => "";
        api.rawTitle = "测试动画 第1集";
        if (headingFirst) api.state.disabledAutoProgressVideos = { "bangumi:ep307455": true };
        api.refreshEpisodeContextIfChanged(1);
        assert.equal(api.state.currentEpisodeNo, headingFirst ? 1 : null);
        api.location.href += "?spm_id_from=333.337.0.0";
        if (headingFirst) api.rawTitle = "测试动画 第2集";
        else initial.epInfo = { id: 307455, title: "2" };
        api.refreshEpisodeContextIfChanged(1);
        await sample(79);
        await sample(81);
        assert.deepEqual(marked, [], "the pause key and the episode number must come from the same EP");
        assert.equal(api.state.currentEpisodeNo, null);
        api.rawTitle = "测试动画 第2集";
        initial.epInfo = { id: 307455, title: "2" };
        api.refreshEpisodeContextIfChanged(1);
        assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455");
        assert.equal(api.state.currentEpisodeNo, headingFirst ? null : 2);
        await sample(79);
        await sample(81);
        assert.deepEqual(marked, headingFirst ? [] : [1001]);
      }
    });

    test(label + ": " + path + " rejects an ambiguous first load until a matching label or playing row appears", async () => {
      for (const [heading, preload] of [["第2集", "1"], ["第1~3集", "1"], ["第1集", "第1~3集"],
        ["第1集 预告", "1"], ["第1集", "第1集 预告"]]) {
        const { api, marked, sample, links, initial } = seasonPlayback();
        api.state.disabledAutoProgressVideos = {};
        links.length = 0;
        api.getActiveEpisodeText = () => "";
        api.rawTitle = "测试动画 " + heading;
        initial.epInfo.title = preload;
        api.refreshEpisodeContextIfChanged(1);
        await sample(79);
        await sample(81);
        assert.deepEqual(marked, [], heading + " / " + preload);
        assert.equal(api.getCurrentVideoProgressKey(), "");
        assert.equal(api.state.currentEpisodeNo, null);
        api.rawTitle = "测试动画 第1集";
        initial.epInfo.title = "1";
        api.refreshEpisodeContextIfChanged(1);
        assert.equal(api.state.currentEpisodeNo, 1);
      }
    });

    test(label + ": " + path + " losing the only episode label stops writes until a playing row appears", async () => {
      for (const rawTitle of ["测试动画", "", "测试动画 第1~3集"]) {
        const { api, marked, sample, links, row } = seasonPlayback();
        api.state.disabledAutoProgressVideos = {};
        links.length = 0;
        api.getActiveEpisodeText = () => links[0]?.textContent || "";
        api.rawTitle = "测试动画 第1集";
        api.refreshEpisodeContextIfChanged(1);
        assert.equal(api.state.currentEpisodeNo, 1);
        await sample(79);
        api.rawTitle = rawTitle;
        await sample(81);
        assert.deepEqual(marked, [], "the preloaded title cannot authorize a write while recognition is pending");
        api.refreshEpisodeContextIfChanged(1);
        assert.equal(api.state.currentEpisodeNo, null);
        api.rawTitle = "测试动画";
        links.push(row(307454, "第1集"));
        api.refreshEpisodeContextIfChanged(1);
        assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307454");
        assert.equal(api.state.currentEpisodeNo, 1);
      }
    });
  }

  test(label + ": a visible official ordinal cannot auto-mark a preview or opening as the main episode", async () => {
    const normal = ["测试动画 第2集", "测试动画 第2集 情报战", "测试动画 第2话 EDEN"];
    for (const title of ["测试动画 第2集 预告", "测试动画 PV2", "测试动画 OP", "late-preview", ...normal]) {
      const { api, marked, sample } = setupAutoIdentification(source);
      api.isOfficialBangumiEpisodeExtra = () => false;
      runInSandbox(["getOfficialBangumiProgressEpisodeNo", "getOfficialBangumiProgress", "parseOfficialBangumiProgressEpisodeNo"]
        .map(name => extractFunction(source, name)).join("\n"), api);
      const route = "/bangumi/play/ep222";
      api.state.routeSelectionKey = route;
      api.state.pageKey = "bili:md111";
      api.rawTitle = title === "late-preview" ? "测试动画 第2集" : title;
      api.getActiveVideoElement().duration = 100;
      Object.assign(api, {
        getCurrentRouteSelectionKey: () => route, location: { pathname: route, href: "https://www.bilibili.com" + route },
        getBvIdFromUrl: () => "", isVisible: () => true, isOfficialBangumiPage: () => true,
        document: { querySelectorAll: selector => selector.includes("eplist_ep_list_progress") ? [{ textContent: "(2/6)" }] : [] },
      });
      api.state.currentEpisodeNo = api.detectCurrentEpisodeNo(api.rawTitle);
      assert.equal(api.state.currentEpisodeNo, 2);
      if (title === "late-preview") api.recordCurrentCollectionSegmentProgressIfNeeded = async () => {
        api.rawTitle += " 预告";
        return true;
      };
      await sample(79);
      await sample(81);
      assert.deepEqual(marked, normal.includes(title) ? [1001] : [], title);
    }
  });

  test(label + ": official episode labels distinguish complete extras from subtitle prefixes", () => {
    const { isOfficialBangumiExtraTitle } = loadParsingFixture(source,
      ["isOfficialBangumiExtraTitle", "isPromotionOrClipTitle", "normalizeTitleText"], {}, ["NON_MAIN_EPISODE_PATTERN"]);
    for (const title of ["第2集 幕后的黑手", "情报战", "OPERATION STRIX", "EDEN", "插入曲的故事"]) {
      assert.equal(isOfficialBangumiExtraTitle(title), false, title);
    }
    for (const title of ["第2集 预告片", "第2集 Trailer", "片段", "花絮！", "幕后 (1/1)", "情报【第二季】", "ＮＣＯＰ", "ED2", "OP完整版", "OP/ED", "插入曲「测试」", "插入歌"]) {
      assert.equal(isOfficialBangumiExtraTitle(title), true, title);
    }
  });

  test(label + ": official subtitle parsing leaves the ordinary upload exclusions in place", () => {
    const api = setup(source);
    runInSandbox(["getActiveEpisodeNodeText", "stripTrailingDurationText"].map(name => extractFunction(source, name)).join("\n"), api);
    api.isVisible = () => true;
    for (const subtitle of ["EDEN", "OPERATION STRIX", "幕后的黑手", "情报战"]) {
      const title = "测试动画 第2集 " + subtitle;
      const row = { textContent: title, getAttribute: () => null, querySelectorAll: () => [] };
      assert.equal(api.detectEpisodeNo(title), null);
      api.location.pathname = "/bangumi/play/ep222";
      api.state.routeSelectionKey = api.location.pathname;
      assert.equal(api.detectCurrentEpisodeNo(title), 2, title);
      assert.equal(api.getActiveEpisodeNodeText(row), title);
      assert.equal(api.getActiveEpisodeNodeText({ ...row, textContent: "第2集 预告片" }), "");
      api.location.pathname = "/video/BVTEST";
      api.state.routeSelectionKey = "/VIDEO/BVTEST:p1";
      assert.equal(api.detectCurrentEpisodeNo(title), null);
      assert.equal(api.getActiveEpisodeNodeText(row), "");
    }
  });

  test(label + ": a direct EP with a series-only heading checks the matching row before auto marking", async () => {
    for (const [mode, subtitle] of [
      ["row"], ["late"], ["section"], ["preload"], ["progress"], ["foreign", "第2集 预告片"], ["hidden"], ["normal"], ["offscreen"],
      ["normal", "幕后的黑手"], ["normal", "情报战"], ["normal", "OPERATION STRIX"], ["normal", "EDEN"],
      ["longTitle", "第2集 预告片"], ["longTitle", "插入曲「测试」"], ["longTitle", "插入歌"],
    ]) {
      const { api, marked, sample } = setupAutoIdentification(source);
      const route = "/bangumi/play/ep222";
      api.state.routeSelectionKey = route;
      api.state.pageKey = "bili:md111";
      api.rawTitle = "测试动画";
      api.getActiveVideoElement().duration = 100;
      const id = mode === "foreign" ? 2223 : 222;
      const row = {
        textContent: ["row", "offscreen", "foreign", "hidden"].includes(mode) ? "预告片" : "第2集",
        getAttribute: () => "/bangumi/play/ep" + id,
        closest: () => ({ querySelector: () => ({ textContent: mode === "section" ? "预告" : "正片" }) }),
      };
      if (mode === "normal" && subtitle) row.textContent += " " + subtitle;
      const info = { id, title: ["preload", "foreign"].includes(mode) ? "PV2" : "2", long_title: subtitle };
      const links = ["preload", "longTitle", "progress"].includes(mode) ? [] : [row];
      const ordinal = { textContent: mode === "progress" ? "预告 (2/6)" : "正片 (2/6)" };
      Object.assign(api, {
        URL, location: new URL("https://www.bilibili.com" + route), getCurrentRouteSelectionKey: () => route,
        getSeriesTitle: () => "测试动画", getOfficialBangumiMediaIdFromDom: () => "111",
        getBvIdFromUrl: () => "", getPageInitialState: () => ({ epInfo: info, media_id: 111 }),
        isVisible: node => node !== row || mode !== "hidden", isOfficialBangumiPage: () => true,
        document: { querySelectorAll: selector => selector.includes("SectionPanel_panel") ? links
          : selector.includes("eplist_ep_list_progress") ? [ordinal] : [] },
      });
      runInSandbox(["getOfficialBangumiProgressEpisodeNo", "getOfficialBangumiProgress", "parseOfficialBangumiProgressEpisodeNo",
        "isOfficialBangumiEpisodeExtra",
        "getOfficialBangumiPlayingSectionTitle", "stripOfficialBangumiProgressSuffix", "getOfficialBangumiInitialEpisode",
        "getInitialBangumiIds", "stripBiliPrefix", "getRouteHrefWithoutTracking"]
        .map(name => extractFunction(source, name)).join("\n"), api);
      api.state.currentEpisodeNo = api.detectCurrentEpisodeNo(api.rawTitle);
      assert.equal(api.state.currentEpisodeNo, 2);
      if (mode === "late") api.recordCurrentCollectionSegmentProgressIfNeeded = async () => {
        row.textContent = "片头曲";
        return true;
      };
      await sample(79);
      if (mode === "offscreen") links.length = 0;
      await sample(81);
      assert.deepEqual(marked, ["normal", "hidden", "foreign"].includes(mode) ? [1001] : [], subtitle || mode);
    }
  });

  test(label + ": direct EP rechecks late metadata at the threshold, without changing the selected episode", async () => {
    for (const mode of ["partial", "idOnly", "stale", "corrected", "normal", "unrelated", "noMetadata"]) {
      const { api, marked, sample } = setupAutoIdentification(source);
      const route = "/bangumi/play/ep222";
      const initial = mode === "stale" ? {} : { epInfo: {
        id: 222, title: mode === "idOnly" ? "" : "2", long_title: mode === "corrected" ? "暂定" : "",
      } };
      let freshReads = 0;
      const late = { epInfo: {
        id: mode === "unrelated" ? 223 : 222,
        title: "2", long_title: mode === "normal" ? "情报战" : "第2集 预告片",
      } };
      Object.assign(api.state, { routeSelectionKey: route, pageKey: "bili:md111" });
      api.rawTitle = "测试动画";
      api.getActiveVideoElement().duration = 100;
      Object.assign(api, {
        URL, location: new URL("https://www.bilibili.com" + route), getCurrentRouteSelectionKey: () => route,
        getSeriesTitle: () => api.rawTitle, getOfficialBangumiMediaIdFromDom: () => "111",
        getBvIdFromUrl: () => "", isVisible: () => true, isOfficialBangumiPage: () => true,
        getPageInitialState: options => {
          if (!options?.fresh) return initial;
          freshReads++;
          return Promise.resolve(mode === "noMetadata" ? {} : late);
        },
        document: { querySelectorAll: selector => selector.includes("eplist_ep_list_progress")
          ? [{ textContent: "正片 (2/6)" }] : [] },
      });
      runInSandbox(["getOfficialBangumiProgressEpisodeNo", "getOfficialBangumiProgress", "parseOfficialBangumiProgressEpisodeNo",
        "isOfficialBangumiEpisodeExtra", "getOfficialBangumiPlayingSectionTitle", "stripOfficialBangumiProgressSuffix",
        "getOfficialBangumiInitialEpisode", "getInitialBangumiIds", "stripBiliPrefix", "getRouteHrefWithoutTracking"]
        .map(name => extractFunction(source, name)).join("\n"), api);
      api.state.currentEpisodeNo = api.detectCurrentEpisodeNo(api.rawTitle);
      await sample(10);
      await sample(79);
      assert.equal(freshReads, 0, "no bridge read before a mark is eligible");
      await sample(81);
      await sample(85);
      assert.deepEqual(marked, ["normal", "unrelated", "noMetadata"].includes(mode) ? [1001] : [], mode);
      assert.equal(api.state.currentEpisodeNo, 2, mode);
      assert.equal(freshReads, 1, mode);
    }
  });

  test(label + ": a pending EP metadata check belongs only to the original playback", async () => {
    for (const change of ["duplicate", "pause", "route", "account", "player", "undo", "unavailable", "manual mark"]) {
      const { api, marked, sample, flush } = setupAutoIdentification(source);
      const { state } = api;
      const route = "/bangumi/play/ep222";
      const gate = Promise.withResolvers();
      let reads = 0;
      Object.assign(state, { routeSelectionKey: route, pageKey: "bili:md111" });
      api.rawTitle = "测试动画 第1集";
      api.getActiveVideoElement().duration = 100;
      Object.assign(api, {
        location: new URL("https://www.bilibili.com" + route), getCurrentRouteSelectionKey: () => api.location.pathname,
        getBvIdFromUrl: () => "", isOfficialBangumiPage: () => true, isOfficialBangumiEpisodeExtra: () => false,
        getPageInitialState: options => { if (!options?.fresh) return {}; reads++; return gate.promise; },
      });
      runInSandbox(extractFunction(source, "cancelPendingAutoWatch"), api);
      await sample(79);
      const first = sample(81);
      const next = sample(82);
      await flush();
      assert.deepEqual(marked, []);
      assert.equal(reads, 1);
      if (change === "pause") api.isCurrentVideoAutoProgressDisabled = () => true;
      if (change === "account") api.isCollectionOperationContextCurrent = () => false;
      if (change === "route") api.location.pathname = "/bangumi/play/ep223";
      if (change === "player") api.getActiveVideoElement = () => ({ currentTime: 82, duration: 100 });
      if (change === "undo") api.cancelPendingAutoWatch([1000]);
      if (change === "manual mark") state.episodeCollections = [{ episode: { id: 1000 }, type: 2 }];
      gate.resolve(change === "unavailable" ? null : { epInfo: { id: 222, title: "1" } });
      await Promise.all([first, next]);
      assert.deepEqual(marked, change === "duplicate" ? [1000] : [], change);
      if (change === "unavailable") {
        api.getPageInitialState = () => ({ epInfo: { id: 222, title: "1" } });
        await sample(83);
        assert.deepEqual(marked, [1000], "a later successful read permits a legitimate mark");
      }
    }
  });

  test(label + ": another visible section cannot redirect or suppress automatic EP progress", async () => {
    for (const other of ["第一季 (3/4)", "预告 (2/4)"]) {
      const { api, marked, sample } = setupAutoIdentification(source);
      const route = "/bangumi/play/ep222";
      api.state.routeSelectionKey = route;
      api.state.pageKey = "bili:md111";
      api.state.episodes = episodes([0, 1, 2, 3, 4, 5]);
      api.rawTitle = "测试动画";
      api.getActiveVideoElement().duration = 100;
      const row = {
        textContent: "第1集", getAttribute: () => route,
        closest: () => ({ querySelector: () => ({ textContent: "正片" }) }),
      };
      const foreign = { textContent: other };
      const current = { textContent: "正片 (2/6)" };
      Object.assign(api, {
        URL, location: new URL("https://www.bilibili.com" + route), getCurrentRouteSelectionKey: () => route,
        getSeriesTitle: () => api.rawTitle, getOfficialBangumiMediaIdFromDom: () => "111",
        getBvIdFromUrl: () => "", getPageInitialState: () => ({ epInfo: { id: 222, title: "1" }, media_id: 111 }),
        isVisible: () => true, isOfficialBangumiPage: () => true,
        document: { querySelectorAll: selector => selector.includes("SectionPanel_panel") ? [row]
          : selector.includes("eplist_ep_list_progress") ? (selector.startsWith("#") ? [foreign] : [foreign, current]) : [] },
      });
      runInSandbox(["getOfficialBangumiProgressEpisodeNo", "getOfficialBangumiProgress", "parseOfficialBangumiProgressEpisodeNo",
        "isOfficialBangumiEpisodeExtra", "getOfficialBangumiPlayingSectionTitle", "stripOfficialBangumiProgressSuffix",
        "getOfficialBangumiInitialEpisode", "getInitialBangumiIds", "stripBiliPrefix", "getRouteHrefWithoutTracking"]
        .map(name => extractFunction(source, name)).join("\n"), api);
      api.state.currentEpisodeNo = api.detectCurrentEpisodeNo(api.rawTitle);
      await sample(79);
      await sample(81);
      assert.deepEqual(marked, [1001], other);
      assert.equal(api.state.currentEpisodeNo, 2);
    }
  });

  test(label + ": pending long-video mode cannot mark the title episode using the whole-video threshold", async () => {
    const { api, saves, marked, sample, flush } = setupAutoIdentification(source);
    await sample(6910.5);
    await sample(6913.25);
    assert.equal(saves.length, 1);
    assert.deepEqual(marked, []);
    saves[0].resolve();
    await flush();
    assert.equal(api.state.currentEpisodeNo, 5);
    assert.deepEqual(marked, [], "a first sample beyond threshold must still obey the seek guard");
    await sample(6910);
    await sample(6913);
    assert.deepEqual(marked, [1004], "the fifth fixture episode has ID 1004");
  });

  test(label + ": an identify prompt and its queued choice expire on an account change without removing saved modes", async () => {
    for (const phase of ["same", "before-click", "queued", "logout", "switch-back", "interrupted", "saved-yes", "saved-no"]) {
      const { api, saves, marked, sample, flush } = setupAiVideo(source, "测试动画 第3集 速看解说", "unverified");
      const { state } = api;
      Object.assign(state, { accountVersion: 1, accountId: 11, collectionWriteScopes: new Map(), longVideoEpisodeGuessEnabled: true });
      Object.assign(api, { pendingRequests: new Map(), subjectBundleRequests: new Map() });
      runInSandbox(extractFunction(source, "setAccessTokenState"), api);
      await sample(1140);
      assert.equal(state.longVideoBindingPrompt.mode, "identify");
      const key = api.getLongVideoDecisionKey();
      const original = state.longVideoBindingPrompt;
      if (phase === "before-click") {
        api.setAccessTokenState("other");
        assert.equal(state.longVideoBindingPrompt, null);
      }
      const pending = api.resolveLongVideoBindingPrompt(phase !== "saved-yes");
      assert.equal(saves.length, phase === "before-click" ? 0 : 1, phase);
      const saved = { unrelated: true };
      if (phase.startsWith("saved-")) saved[key] = phase === "saved-yes";
      await api.writeJsonValueAsync("modes", saved);
      if (phase === "interrupted") api.setAccessTokenState("test", true);
      else if (phase !== "before-click") api.setAccessTokenState(phase === "same" ? "test" : phase === "logout" ? "" : "other");
      if (phase === "switch-back") api.setAccessTokenState("test");
      assert.equal(state.longVideoBindingPrompt, phase === "same" ? original : null, phase);
      saves[0]?.resolve();
      await pending;
      await flush();
      assert.equal(state.longVideoBindingPrompt, null, phase);
      assert.deepEqual(structuredClone(await api.readJsonValueFresh("modes")),
        phase === "same" ? { ...saved, [key]: true } : saved, phase);
      assert.deepEqual(marked, [], phase);
      if (phase === "same" || phase === "queued") {
        if (phase === "queued") {
          await sample(1144);
          assert.notEqual(state.longVideoBindingPrompt, original);
          assert.ok(state.longVideoBindingPrompt?.isCurrentRequest());
          api.kind = "commentary";
        }
        await sample(1145);
        await sample(1165);
        assert.deepEqual(marked, phase === "same" ? [1000] : [], phase);
      }
    }
  });

  test(label + ": mode storage failure waits for an explicit retry and preserves foreground work", async () => {
    const { api, saves, marked, sample, flush } = setupAutoIdentification(source);
    await sample(6909);
    const owner = {};
    Object.assign(api.state, { busy: true, busyOwner: owner, message: "保存中", error: "" });
    saves[0].reject(new Error("storage failure"));
    await flush();
    assert.equal(api.state.busy, true);
    assert.equal(api.state.busyOwner, owner);
    assert.equal(api.state.message, "保存中");
    assert.equal(api.state.error, "");
    api.state.busy = false;
    await sample(6910);
    await sample(6913);
    assert.equal(saves.length, 1);
    assert.deepEqual(marked, []);
    assert.equal(api.state.longVideoBindingPrompt.mode, "identify");
    const retry = api.resolveLongVideoBindingPrompt(true);
    saves[1].resolve();
    await retry;
    assert.equal(api.state.currentEpisodeNo, 5);
    assert.equal(api.state.longVideoBindingPrompt, null);
  });

  test(label + ": a pending mode save accepts only the first choice and restores controls on failure", async () => {
    for (const phase of ["prompt", "timeout"]) {
      const { api, saves } = setupAutoIdentification(source);
      const enabled = phase === "prompt";
      runInSandbox(["cancelLongVideoBindingPrompt", "clearLongVideoBindingPrompt", "retryLongVideoBindingWait",
        "renderLongVideoBindingPrompt", "resetLongVideoEpisodeGuess"].map(name => extractFunction(source, name)).join("\n"), api);
      api.escapeHtml = String;
      api.beginLongVideoBindingWait = () => assert.fail("a pending save cannot be restarted");
      api.state.longVideoEpisodeGuessEnabled = false;
      if (!enabled) api.getActiveVideoElement().duration = 0;
      const pending = api.buildLongVideoBindingPromptState(111, api.captureRouteContext(), { mode: "identify", phase });
      api.state.longVideoBindingPrompt = pending;
      const first = api.resolveLongVideoBindingPrompt(enabled);
      const duplicate = api.resolveLongVideoBindingPrompt(!enabled);
      assert.equal(saves.length, 1, "conflicting clicks must not queue a second write");
      api.cancelLongVideoBindingPrompt();
      api.retryLongVideoBindingWait();
      assert.equal(api.state.longVideoBindingPrompt, pending);
      assert.equal(api.state.longVideoIdentifyDismissedKey, "");
      assert.doesNotMatch(api.renderLongVideoBindingPrompt(), /data-action=/);
      saves[0].reject(new Error("cannot save"));
      await assert.rejects(first, /cannot save/);
      await duplicate;
      assert.match(api.renderLongVideoBindingPrompt(), /data-action="confirm-long-video-bind"/);
      assert.equal(api.getLongVideoEpisodeModeDecision(), null);
      const retry = api.resolveLongVideoBindingPrompt(enabled);
      saves[1].resolve();
      await retry;
      assert.equal(api.state.longVideoBindingPrompt, null);
      assert.equal(api.getLongVideoEpisodeModeDecision(), enabled);
      assert.match(api.state.message, enabled ? /已启用/ : /按普通视频/);
    }
  });

  test(label + ": identifying an existing binding cannot save a mode for a changed part or subject", async () => {
    for (const change of ["auto", "subject", "dismiss"]) {
      const { api, saves, sample, flush } = setupAutoIdentification(source);
      api.part = { bvid: "BVTEST", partNo: 1, partCount: 2, title: "S1", seasonNo: 1 };
      const move = () => Object.assign(api.part, { partNo: 2, seasonNo: 2, title: "S2" });
      if (change === "auto") {
        await sample(200);
        move();
        saves[0].resolve();
        await flush();
      } else {
        api.state.longVideoBindingPrompt = api.buildLongVideoBindingPromptState(111, api.captureRouteContext(),
          { mode: "identify", phase: "timeout" });
        if (change === "dismiss") {
          runInSandbox(extractFunction(source, "cancelLongVideoBindingPrompt"), api);
          move();
          api.cancelLongVideoBindingPrompt();
          assert.equal(api.state.longVideoIdentifyDismissedKey, "");
        } else {
          const save = api.resolveLongVideoBindingPrompt(false);
          api.state.subjectId = 222;
          saves[0].resolve();
          await save;
        }
      }
      assert.ok(!api.state.longVideoBindingPrompt, change);
      assert.deepEqual(Object.keys(api.state.longVideoEpisodeModes), [], change);
    }
  });

  test(label + ": queued automatic identification respects updated metadata, settings and manual modes", async () => {
    for (const change of ["duration", "player", "disabled", "remote-off", "manual", "legacy"]) {
      const { api, saves, sample, flush } = setupAutoIdentification(source);
      if (change === "legacy") api.part = { bvid: "BVTEST", partNo: 2, partCount: 3, title: "S2", seasonNo: 2 };
      const writes = [];
      api.writeJsonValueAsync = async (_, next) => writes.push(next);
      await sample(100);
      assert.equal(saves.length, 1);
      if (change === "duration") api.getActiveVideoElement().duration = 1440;
      if (change === "player") api.getActiveVideoElement = () => ({ duration: 1440, currentTime: 0 });
      if (change === "disabled") api.state.longVideoEpisodeGuessEnabled = false;
      if (change === "remote-off") api.readValueFresh = async () => "0";
      const hasManualMode = change === "manual" || change === "legacy";
      if (hasManualMode) api.readJsonValueFresh = async () => ({ "bvid:BVTEST": false });
      saves[0].resolve();
      await flush();
      assert.deepEqual(writes, [], change);
      assert.equal(api.getLongVideoEpisodeModeDecision(), hasManualMode ? false : null);
      assert.doesNotMatch(api.state.message || "", /已自动识别/);
      assert.equal(api.longVideoAutoAcceptInFlight, false);
    }
  });

  test(label + ": binding a long video cannot save an archive mode for an unresolved part", async () => {
    for (const automatic of [true, false]) {
      const { api, saves, flush } = setupAutoIdentification(source);
      api.state.longVideoEpisodeGuessEnabled = automatic;
      api.part = { bvid: "BVTEST", partNo: 2, partCount: 2, title: "" };
      const video = api.getActiveVideoElement();
      assert.equal(api.getLongVideoBindReadiness(video, 222).reason, "part_pending");
      api.part = { ...api.part, partNo: 1, partCount: 1 };
      assert.equal(api.getLongVideoBindReadiness(video, 222).action, automatic ? "auto" : "prompt");
      const writes = [];
      api.writeJsonValueAsync = async (_, next) => writes.push(next);
      const pending = api.setLongVideoEpisodeModeDecision(automatic, () => true, { subjectId: 222, mode: "bind", automatic });
      await flush();
      api.part = { ...api.part, partCount: 2 };
      saves[0].resolve();
      await assert.rejects(pending, /分P/);
      assert.deepEqual(writes, []);
    }
  });

  test(label + ": a manual bind re-evaluates a queued auto decision and keeps the chosen subject", async () => {
    for (const change of ["short", "disabled", "remote-off", "waiting", "manual", "metadata"]) {
      const { api, saves, flush } = setupAutoIdentification(source);
      const actions = [];
      runInSandbox(extractFunction(source, "requestBindSubject", { async: true }), api);
      Object.assign(api, {
        subjectBindRequestSeq: 0, subjectSearchSeq: 0, LONG_VIDEO_BIND_WAIT_TIMEOUT_MS: 8000,
        getLongVideoBindReadinessForSubject: async id => api.getLongVideoBindReadiness(api.getActiveVideoElement(), id),
        bindSubject: async id => actions.push(["bind", id]),
        showLongVideoBindingPrompt: id => actions.push(["prompt", id]),
        beginLongVideoBindingWait: id => actions.push(["wait", id]),
        writeJsonValueAsync: async () => actions.push("save"),
      });
      if (change === "metadata") {
        runInSandbox(extractFunction(source, "beginLongVideoBindingWait"), api);
        api.getActiveVideoElement().addEventListener = () => {};
        api.window = { setInterval: () => 1, clearInterval() {} };
        api.LONG_VIDEO_BIND_WAIT_POLL_MS = 100;
      }
      const bind = change === "metadata"
        ? api.beginLongVideoBindingWait(222, api.captureRouteContext())
        : api.requestBindSubject(222);
      await flush();
      assert.equal(saves.length, 1);
      if (change === "short") api.getActiveVideoElement().duration = 1440;
      if (change === "disabled" || change === "metadata") api.state.longVideoEpisodeGuessEnabled = false;
      if (change === "remote-off") api.readValueFresh = async () => "0";
      if (change === "waiting") api.getActiveVideoElement().duration = 0;
      if (change === "manual") api.readJsonValueFresh = async () => ({ "bvid:BVTEST": false });
      saves[0].resolve();
      await bind;
      await flush();
      const expected = ["disabled", "remote-off", "metadata"].includes(change) ? "prompt" : change === "waiting" ? "wait" : "bind";
      assert.deepEqual(actions, [[expected, 222]], change);
    }
  });

  test(label + ": playback notices a verified AV part arriving after the last episode refresh", async () => {
    const { api, marked, sample } = setupAutoIdentification(source);
    api.location = new URL("https://www.bilibili.com/video/av123/");
    api.state.routeSelectionKey = "/VIDEO/AV123:p1";
    api.getCurrentRouteSelectionKey = () => api.state.routeSelectionKey;
    api.getCurrentPartNoFromUrl = () => null;
    api.getActiveVideoElement().duration = 100;
    api.rawTitle = "测试动画 第1集";
    api.getCurrentAvEpisodePart = () => null;
    api.state.currentEpisodeNo = api.detectCurrentEpisodeNo(api.rawTitle);
    await sample(79);
    assert.equal(api.state.currentEpisodeNo, null);
    api.getCurrentAvEpisodePart = () => ({ bvid: "BVTEST", partNo: 1, partCount: 2, title: "第2集" });
    await sample(81);
    assert.deepEqual(marked, [], "the unverified interval cannot earn a mark");
    assert.equal(api.state.currentEpisodeNo, 2, "switch to the confirmed P1 title");
    await sample(79);
    await sample(81);
    assert.deepEqual(marked, [1001]);
  });

  test(label + ": legacy AV links save a usable mode per part and read only that part's duration", async () => {
    const { api, saves, sample, flush } = setupAutoIdentification(source);
    runInSandbox(["getCurrentPartNoFromUrl", "getCurrentAvEpisodePart", "getLongVideoDurationSeconds", "getCurrentVideoProgressKey",
      "resetLongVideoEpisodeGuess"].map(name => extractFunction(source, name)).join("\n"), api);
    api.URL = URL;
    api.state.pageKey = "/video/av123/";
    api.location = { pathname: api.state.pageKey, href: "https://www.bilibili.com/video/av123/" };
    api.getPageInitialState = () => ({
      videoData: { videos: 2, pages: [{ page: 1, duration: 8640 }, { page: 2, duration: 1440 }] },
    });
    await sample(6910);
    assert.equal(saves.length, 1, "automatic recognition must have a durable key on AV pages");
    saves[0].resolve();
    await flush();
    assert.equal(api.getLongVideoEpisodeModeDecision(), true);
    assert.equal(api.getCurrentVideoProgressKey(), "aid:123:p1");
    assert.equal(api.state.currentEpisodeNo, 5);
    api.location.href += "?p=2";
    assert.equal(api.getLongVideoEpisodeModeDecision(), null);
    assert.equal(api.getLongVideoDurationSeconds(null), 1440);
    assert.equal(api.getCurrentVideoProgressKey(), "aid:123:p2");
    api.state.longVideoBindingPrompt = api.buildLongVideoBindingPromptState(111, api.captureRouteContext(),
      { mode: "identify", phase: "prompt" });
    const save = api.resolveLongVideoBindingPrompt(false);
    saves[1].resolve();
    await save;
    assert.equal(api.getLongVideoEpisodeModeDecision(), false);
    assert.deepEqual(structuredClone(api.state.longVideoEpisodeModes), { "aid:123:p1": true, "aid:123:p2": false });
    // A padded AV link is the same numeric archive, with the same P settings.
    api.location = new URL("https://www.bilibili.com/video/av000123?p=02");
    assert.equal(api.getCurrentVideoProgressKey(), "aid:123:p2");
    assert.equal(api.getLongVideoEpisodeModeDecision(), false);
    api.location.search = "";
    assert.equal(api.getLongVideoEpisodeModeDecision(), true);
    api.location.pathname = "/video/av0000/";
    assert.equal(api.getCurrentVideoProgressKey(), "");
  });

  test(label + ": a stale identification prompt releases ordinary playback when the active player is short or a movie", async () => {
    for (const change of ["short", "movie", "timeout", "manual", "saving", "unknown"]) {
      const { api, marked, saves } = setupAutoIdentification(source);
      runInSandbox(extractFunction(source, "showLongVideoBindingPrompt"), api);
      api.state.longVideoEpisodeGuessEnabled = false;
      const manual = change === "manual";
      if (manual) api.showLongVideoBindingPrompt(202, api.captureRouteContext(), { mode: "bind", durationSeconds: 8640 });
      else assert.equal(api.maybeOfferLongVideoAutoIdentify(), true);
      const pending = api.state.longVideoBindingPrompt;
      assert.equal(pending.durationSeconds, 8640);
      if (change === "saving") pending.saving = true;
      if (change === "timeout") pending.phase = "timeout";
      const movie = change === "movie";
      if (movie) {
        api.state.subject = { id: 111, type: 2, platform: "Movie" };
        api.resolveLongVideoBindingSubject = () => api.state.subject;
        api.state.episodes = episodes([1]);
      }
      const video = { duration: movie ? 8640 : change === "unknown" ? 0 : 1440, currentTime: 0 };
      api.getActiveVideoElement = () => video;
      for (const percent of [0.79, 0.81]) {
        video.currentTime = video.duration * percent;
        await api.checkAutoWatchProgress();
      }
      const ordinary = ["short", "movie", "timeout"].includes(change);
      assert.equal(api.state.longVideoBindingPrompt, ordinary ? null : pending, change);
      assert.deepEqual(marked, ordinary ? [1000] : [], change);
      assert.equal(saves.length, 0, "metadata must not save a mode");
    }
  });

  test(label + ": only a confirmed single-episode movie can resume ordinary auto-watch over an old long-video mode", async () => {
    for (const change of ["Movie", "剧场版", "WEB", "TV", "multiple", "incomplete", "cached", "stale", "changed mode", "resumed"]) {
      const { api, sample, marked, saves } = setupAutoIdentification(source);
      runInSandbox(["getLoadedAnimeMovieClassification", "isSingleEpisodeAnimeMovie", "getEpisodeDisplayDurationSeconds",
        "isAutoWatchLongVideoContextCurrent"].map(name => extractFunction(source, name, {
        async: name === "isAutoWatchLongVideoContextCurrent",
      })).join("\n"), api);
      const { state } = api;
      const platform = ["剧场版", "WEB", "TV"].includes(change) ? change : change === "cached" ? "WEB" : "Movie";
      state.subject = { id: change === "stale" ? 222 : 111, type: 2, platform, total_episodes: change === "incomplete" ? 6 : 1 };
      api.resolveLongVideoBindingSubject = id => state.subject.id === id ? state.subject : null;
      state.episodes = episodes(change === "multiple" ? [1, 2] : [1]);
      state.episodes[0].duration_seconds = change === "cached" ? null : 8640;
      api.getCachedAnimeMovieClassification = () => true;
      state.longVideoEpisodeModes = { "bvid:BVTEST": true };
      state.longVideoEpisodeVideoOffsets = { "bvid:BVTEST": 37 };
      api.readJsonValueFresh = async key => key === "modes" ? { "bvid:BVTEST": change !== "changed mode" } : {};
      api.recordCurrentCollectionSegmentProgressIfNeeded = () => api.isAutoWatchLongVideoContextCurrent();
      if (change !== "resumed") await sample(6900);
      await sample(6930);
      assert.deepEqual(marked, ["Movie", "剧场版", "WEB"].includes(change) ? [1000] : [], change);
      assert.equal(saves.length, 0);
      assert.equal(state.longVideoEpisodeVideoOffsets["bvid:BVTEST"], 37);
      state.subject = { id: 111, type: 2, platform: "TV" };
      state.episodes = episodes([1, 2, 3, 4, 5, 6]);
      assert.equal(api.getLongVideoEpisodeModeDecision(), true, "restoring the series keeps its mode");
    }
  });

  test(label + ": cancelling a metadata wait resumes safely for short and automatically identified videos", async () => {
    for (const duration of [1440, 8640]) {
      const { api, saves, marked, sample, flush } = setupAutoIdentification(source);
      runInSandbox(["cancelLongVideoBindingPrompt", "clearLongVideoBindingPrompt"].map(
        name => extractFunction(source, name)).join("\n"), api);
      const video = api.getActiveVideoElement();
      video.duration = 0;
      api.state.longVideoBindingPrompt = { mode: "identify", phase: "timeout" };
      api.cancelLongVideoBindingPrompt();
      assert.equal(api.state.longVideoBindingPrompt, null);
      assert.equal(api.maybeOfferLongVideoAutoIdentify(video), true, "no title-based watch while duration is unknown");
      assert.equal(api.state.longVideoBindingPrompt, null, "waiting stays cancelled");
      video.duration = duration;
      if (duration === 1440) {
        assert.equal(api.maybeOfferLongVideoAutoIdentify(video), false);
        assert.equal(saves.length, 0);
      } else {
        await sample(6910);
        await sample(6913);
        assert.equal(saves.length, 1);
        saves[0].resolve();
        await flush();
        assert.equal(api.state.currentEpisodeNo, 5);
      }
      assert.equal(api.state.longVideoIdentifyDismissedKey, "");
      assert.deepEqual(marked, []);
    }
  });

  test(label + ": changing the automatic default keeps a pending manual rebind to the selected subject", async () => {
    for (const phase of ["waiting", "timeout", "prompt"]) {
      const pending = { mode: "bind", phase, subjectId: 202, isCurrentRequest: () => true };
      const settings = { querySelector: selector => selector.includes("long-video-episode-guess") ? { checked: true } : null };
      const snapshot = { longVideoEpisodeGuessEnabled: false };
      const state = { subjectId: 101, longVideoBindingPrompt: pending };
      const api = runInSandbox(extractFunction(source, "applySettingsFromDialog", { async: true }), {
        state, SETTINGS_ID: "settings", document: { getElementById: () => settings },
        isSettingsDialogOpen: () => true, getSettingsDialogSnapshot: () => snapshot,
        readSettingsHotkey: () => undefined, normalizeAccessTokenInput: () => "",
        parseTimecode: () => null, isValidAccessToken: () => false,
        withBindingsLock: fn => fn(), persistDialogSettings: async (changes, committed) => {
          Object.assign(state, changes);
          Object.keys(changes).forEach(committed);
        },
        resetAutoWatchObservationState: () => {}, refreshSettingsTokenHelp: () => {}, refreshOpedSkipButton: () => {},
        clearLongVideoBindingPrompt: () => assert.fail("cleared binding " + phase),
        maybeOfferLongVideoAutoIdentify: () => assert.fail("started identification for old subject"),
      });
      assert.ok(await api.applySettingsFromDialog());
      assert.equal(state.longVideoEpisodeGuessEnabled, true);
      assert.equal(state.longVideoBindingPrompt, pending);
    }
  });

  test(label + ": a late first-part failure cannot clear the next part's mode guard", async () => {
    const { api, saves, marked, sample, flush } = setupAutoIdentification(source);
    api.part = { bvid: "BVTEST", partNo: 1, partCount: 2, seasonNo: 1, title: "S1" };
    await sample(6909);
    api.part = { ...api.part, partNo: 2, title: "S2", seasonNo: 2 };
    api.routeRefreshSeq++;
    await sample(6910);
    assert.equal(saves.length, 2);
    saves[0].reject(new Error("stale"));
    await flush();
    await sample(6913);
    assert.equal(saves.length, 2);
    assert.ok(!api.state.longVideoBindingPrompt);
    assert.deepEqual(marked, []);
    saves[1].resolve();
    await flush();
    assert.equal(api.state.currentEpisodeNo, 5);
  });

  test(label + ": only an actual zero sort can identify EP0", () => {
    const api = setup(source);
    const rows = episodes([null, "", " ", "0", 1]);
    assert.equal(api.getEpisodeLabelLocalNo(0, rows.slice(0, 3)), null);
    assert.equal(api.getEpisodeLabelLocalNo(0, rows), 4);
    assert.equal(api.getEpisodeLabelLocalNo(null, rows), null);
    assert.equal(api.getEpisodeDisplayNo(rows[2], 3, rows), 3);
    assert.equal(api.getEpisodeDisplayNo(rows[3], 4, rows), 0);
  });

  test(label + ": an unnumbered chapter cannot take EP0's position or hide explicit labels", () => {
    for (const blank of [null, "", " "]) {
      const api = setupGrid(source, [blank, "0", 1, 2]);
      api.officialOrdinal = 1;
      assert.equal(currentSort(api, "番名 第0集"), "0");
      const grid = api.renderEpisodeGrid();
      assert.match(grid, /class="biligumi-episode [^"]*current"[^>]*data-episode-id="1001"[^>]*>0<\/button>/);
      assert.deepEqual([...grid.matchAll(/data-episode-id="\d+"[^>]*>([^<]+)<\/button>/g)].map(match => match[1]),
        ["0", "?", "01", "02"], "a blank sort must not duplicate a valid number");
      assert.equal(api.getNormalEpisodes().length, 4, "retain manual access to every chapter");
      api.officialOrdinal = null;
      assert.equal(currentSort(api, "番名 第1集"), 1);
      assert.equal(api.getCurrentNormalEpisode().id, 1002);
    }
  });

  test(label + ": a chapter tied with EP0 does not advertise guessed numbering or automatic marking", () => {
    const api = setupGrid(source, [null, 0, 1, 2, 3, 4]);
    const video = { duration: 6 * 1440, currentTime: 1700 };
    api.getActiveVideoElement = () => video;
    api.renderLongVideoOffsetActions = () => "";
    api.getAutoWatchThreshold = () => 80;
    runInSandbox(extractFunction(source, "renderLongVideoEpisodeHint"), api);
    api.refreshLongVideoEpisodeGuess(video);
    const hint = api.renderLongVideoEpisodeHint();
    assert.match(hint, /第 \? 集/);
    assert.match(hint, /不会自动标记/);
  });

  test(label + ": mixed blank sorts cannot redirect an official threshold mark", async () => {
    for (const [sorts, position, expected] of [
      [[null, 0, 1, 2], 1, [1001]],
      [[1, 2, " ", "0"], 1, [1003]],
      [[null, 0, 1, 2], 2, []],
      [[null, 0, 1, 2], 3, []],
      [[2, 0, 1], 2, [1002]],
    ]) {
      const { api, marked, sample } = setupAutoIdentification(source);
      runInSandbox(extractFunction(source, "isEpisodePage"), api);
      api.state.episodes = episodes(sorts);
      assert.equal(api.isEpisodePage({ data: api.state.episodes, total: sorts.length }, false, 111), true);
      api.state.routeSelectionKey = "/bangumi/play/ep222";
      api.state.pageKey = "bili:md111";
      api.getCurrentRouteSelectionKey = () => api.state.routeSelectionKey;
      api.getBvIdFromUrl = () => "";
      api.officialOrdinal = position;
      api.isOfficialBangumiEpisodeExtra = () => false;
      api.rawTitle = "番名 第" + (position - 1) + "集";
      api.getActiveVideoElement().duration = 100;
      currentSort(api, api.rawTitle);
      await sample(79);
      await sample(81);
      assert.deepEqual(marked, expected, JSON.stringify({ sorts, position }));
    }
  });

  test(label + ": a verified range can still start after an unnumbered chapter", () => {
    const api = setupGrid(source, [null, 0, 1, 2, 3, 4, 5, 6]);
    api.part = { title: "S1 1-6", ...api.parseLongVideoPartTitle("S1 1-6") };
    const guess = api.refreshLongVideoEpisodeGuess({ duration: 6 * 1440, currentTime: 120 });
    assert.equal(guess.segment.rangeApplied, true);
    assert.equal(guess.autoMarkSafe, true);
    assert.equal(api.getCurrentNormalEpisode()?.sort, 1);
  });

  test(label + ": fractional season offsets round-trip and sub-episode labels have no redundant zero", () => {
    const api = setupGrid(source, [14, 15, 15.1]);
    const target = api.state.episodes[2];
    assert.equal(api.getEpisodeDisplayNo(target), 2.1);
    assert.equal(api.getEpisodeLabelLocalNo(2.1), 3);
    assert.equal(api.formatEpisodeSort(-1), "?");
    assert.equal(api.formatEpisodeSort(0.5), "0.5");
    assert.equal(api.formatEpisodeSort(1.5), "01.5");
    runInSandbox(extractFunction(source, "getRateLevel"), api);
    assert.equal(api.getRateLevel(0), "未评价");
    assert.equal(api.getRateLevel(-1), "未评价");
    assert.equal(api.getRateLevel(1, false), "不忍直视");
  });

  test(label + ": official progress supports long-running series past episode 999", () => {
    const api = runInSandbox([extractFunction(source, "parseOfficialBangumiProgressEpisodeNo"),
      extractFunction(source, "stripOfficialBangumiProgressSuffix")].join("\n"), {});
    assert.equal(api.parseOfficialBangumiProgressEpisodeNo("正片（1024 / 1200）"), 1024);
    assert.equal(api.parseOfficialBangumiProgressEpisodeNo("正片 (999/1200)"), 999);
    assert.equal(api.parseOfficialBangumiProgressEpisodeNo("正片 (1201/1200)"), null);
    assert.equal(api.parseOfficialBangumiProgressEpisodeNo("正片 (0/1200)"), null);
    for (const text of ["年度（2024/2025）特别篇", "季度 (1/2) 总集篇", "正片（0/6）", "正片 (7/6)"]) {
      assert.equal(api.stripOfficialBangumiProgressSuffix(text), text);
      assert.equal(api.parseOfficialBangumiProgressEpisodeNo(text), null);
    }
    assert.equal(api.stripOfficialBangumiProgressSuffix("季度 (1/2) 总集篇（3 / 6） "), "季度 (1/2) 总集篇");
    assert.equal(api.parseOfficialBangumiProgressEpisodeNo("季度 (1/2) 总集篇（3 / 6） "), 3);
  });

  test(`${label}: ordinary labels and official ordinals select different EP0 positions`, () => {
    const api = setup(source);
    api.state.episodes = episodes(Array.from({ length: 13 }, (_, index) => index));
    assert.equal(currentSort(api, "UBW 第1集"), 1);
    assert.equal(api.state.currentEpisodeNumberSource, "label");
    assert.equal(currentSort(api, "UBW 第0集"), 0);
    api.officialOrdinal = 2;
    assert.equal(currentSort(api, "UBW 第1集"), 1);
    assert.equal(api.state.currentEpisodeNumberSource, "ordinal");
    api.officialOrdinal = 1;
    assert.equal(currentSort(api, "UBW 第0集"), 0);
  });

  test(`${label}: fractional entries do not displace following explicit integer labels`, () => {
    const api = setup(source);
    api.state.episodes = episodes([1, 1.5, 2, 3]);
    assert.equal(currentSort(api, "番名 第2集"), 2);
    assert.equal(currentSort(api, "番名 第1.5集"), 1.5);
    assert.equal(api.getEpisodeDisplayNo(api.getCurrentNormalEpisode()), 1.5);
    assert.equal(currentSort(api, "番名 第3集"), 3);
    assert.equal(currentSort(api, "番名 第4集"), null, "an absent sort must not select another list position");
  });

  for (const count of [12, 100, 500, 1000]) {
    test(label + ": one episode sort and label lookup for a grid of " + count, () => {
      const api = setupGrid(source, Array.from({ length: count }, (_, i) => count - i));
      const normal = api.getNormalEpisodes;
      const resolve = api.getEpisodeLabelLocalNo;
      let sorts = 0;
      let labels = 0;
      let progressReads = 0;
      api.getNormalEpisodes = () => { sorts += 1; return normal(); };
      api.getEpisodeLabelLocalNo = (...args) => { labels += 1; return resolve(...args); };
      api.state.episodeCollections = api.state.episodes.map((ep) => ({
        type: ep.sort % 2 === 0 ? 2 : 0,
        episode: { get id() { progressReads += 1; return ep.id; } },
      }));
      api.state.currentEpisodeNumberSource = "label";
      api.state.currentEpisodeNo = count;
      assert.equal(api.getCurrentNormalEpisode().sort, count);
      const lookup = [sorts, labels];
      sorts = labels = 0;
      const html = api.renderEpisodeGrid();
      assert.deepEqual({ lookup, grid: [sorts, labels] }, { lookup: [1, 1], grid: [1, 1] });
      assert.ok(progressReads <= count * 2, "the grid and summary should reuse one progress lookup per ID");
      assert.ok(html.includes(count / 2 + "/" + count + " 已看"));
      assert.equal((html.match(/data-done="1"/g) || []).length, count / 2);
      assert.match(html, /class="biligumi-episode [^"]*current"[^>]*data-episode-id="1000"[^>]*data-done="1"/);
    });
  }

  test(label + ": grid indexes reflect in-place edits, replaced lists and ambiguous labels", () => {
    const api = setupGrid(source, [0, 1, 1.5, 2, 2]);
    const first = api.state.episodes[0];
    api.state.episodeCollections = [
      { episode: first, type: 0 }, { episode: first, type: 2 },
      { episode: { id: 999 }, type: 2 }, { episode: null, type: 2 },
    ];
    assert.equal(currentSort(api, "番名 第2集"), null);
    const original = api.renderEpisodeGrid();
    assert.doesNotMatch(original, /class="biligumi-episode [^"]*current"/);
    assert.ok(original.includes("0/5 已看"), "a duplicate collection entry follows the existing first-match rule");
    api.state.episodeCollections[0].type = 2;
    assert.equal(currentSort(api, "番名 第0集"), 0);
    const edited = api.renderEpisodeGrid();
    assert.match(edited, /class="biligumi-episode done [^"]*current"[^>]*data-done="1">0<\/button>/);
    assert.ok(edited.includes("1/5 已看"));
    api.state.episodes = episodes([13, 14, 15, 16, 17]);
    api.state.episodeCollections = [{ episode: api.state.episodes[1], type: 2 }];
    assert.equal(currentSort(api, "番名 第2集"), 14);
    const replaced = api.renderEpisodeGrid();
    assert.match(replaced, /data-episode-id="1000" data-done="0">01<\/button>/);
    assert.match(replaced, /class="biligumi-episode done [^"]*current"[^>]*data-episode-id="1001" data-done="1">02<\/button>/);
    assert.ok(replaced.includes("1/5 已看"));
  });

  test(label + ": fractional labels, the current highlight and the clicked episode ID agree", async () => {
    const api = setupGrid(source, [1, 1.5, 2, 3]);
    const writes = [];
    api.state.manualProgressWrites = new Map();
    Object.assign(api, {
      ensureToken() {}, ensureCollectionForEpisodeSync() {},
      captureCollectionOperationContext: () => ({ accountVersion: 0, subjectId: 101 }),
      isCollectionOperationContextCurrent: context => context.subjectId === 101,
      patchEpisodes: async (ids, type) => writes.push([Array.from(ids), type]),
    });
    runInSandbox([extractFunction(source, "cancelPendingAutoWatch"), extractFunction(source, "finishManualProgressQueue"),
      extractFunction(source, "toggleEpisode", { async: true })].join("\n"), api);
    assert.equal(currentSort(api, "番名 第2集"), 2);
    const buttons = [...api.renderEpisodeGrid().matchAll(/class="biligumi-episode ([^"]*)"[^>]*data-episode-id="(\d+)"[^>]*>([^<]+)<\/button>/g)];
    assert.deepEqual(buttons.map((match) => match[3]), ["01", "01.5", "02", "03"]);
    assert.deepEqual(buttons.filter((match) => match[1].includes("current")).map((match) => match[3]), ["02"]);
    const button = buttons.find((match) => match[3] === "03");
    await api.toggleEpisode(Number(button[2]), false);
    assert.deepEqual(writes, [[[api.state.episodes.find((ep) => ep.sort === 3).id], 2]]);

    api.state.episodes = episodes([13, 14, 15]);
    assert.deepEqual(api.state.episodes.map((ep) => api.getEpisodeDisplayNo(ep)), [1, 2, 3]);
  });

  test(label + ": an unchanged official ordinal can confirm a late subtitle before the list disappears", () => {
    const api = setup(source);
    const renders = [];
    api.render = (keepPanel) => renders.push(keepPanel);
    api.state.routeSelectionKey = "/bangumi/play/ep123";
    api.getCurrentRouteSelectionKey = () => api.state.routeSelectionKey;
    api.getLongVideoEpisodeModeDecision = () => null;
    api.isOfficialBangumiPage = () => true;
    api.officialOrdinal = 3;
    for (const title of ["加载中", "再会", " ", "再会 预告"]) {
      api.rawTitle = title;
      api.refreshEpisodeContextIfChanged(1);
    }
    assert.equal(api.state.rawTitle, "再会");
    assert.equal(api.state.pageTitle, "series:再会");
    api.getCurrentRouteSelectionKey = () => "/bangumi/play/ep124";
    api.rawTitle = "下一话";
    api.refreshEpisodeContextIfChanged(1);
    assert.equal(api.state.rawTitle, "再会", "a different EP cannot supply the subtitle");
    api.getCurrentRouteSelectionKey = () => api.state.routeSelectionKey;
    api.rawTitle = "再会";
    api.officialOrdinal = null;
    api.refreshEpisodeContextIfChanged(1);
    assert.equal(api.state.currentEpisodeNo, 3);
    assert.deepEqual(renders, [true], "no extra refresh when only the subtitle changed");
  });

  test(label + ": virtual list removal cannot replace the playing EP's official ordinal with a label", () => {
    for (const [title, route, expected] of [
      ["测试动画 第2集", "ep123", 1002],
      ["第2集 新标题", "ep123", 1002],
      ["第2集 预告", "ep123", null],
      ["测试动画 第2集", "ep124", null],
    ]) {
      const api = setup(source);
      api.state.episodes = episodes([1, 2, 3, 4, 5, 6]);
      api.state.routeSelectionKey = "/bangumi/play/ep123";
      api.getCurrentRouteSelectionKey = () => api.state.routeSelectionKey;
      api.getLongVideoEpisodeModeDecision = () => null;
      api.rawTitle = "测试动画 第2集";
      api.officialOrdinal = 3;
      api.refreshEpisodeContextIfChanged(1);
      api.officialOrdinal = null;
      api.rawTitle = title;
      api.getCurrentRouteSelectionKey = () => "/bangumi/play/" + route;
      api.refreshEpisodeContextIfChanged(1);
      api.refreshEpisodeContextIfChanged(1);
      assert.equal(api.getCurrentNormalEpisode()?.id ?? null, expected, title + " " + route);
      if (expected) assert.equal(api.state.currentEpisodeNumberSource, "ordinal");
    }
  });

  test(label + ": resuming auto-watch without the list keeps the ordinal until the EP changes", () => {
    const api = setup(source);
    api.state.episodes = episodes([1, 2, 3, 4, 5, 6]);
    api.state.routeSelectionKey = "/bangumi/play/ep123";
    api.getCurrentRouteSelectionKey = () => api.state.routeSelectionKey;
    api.rawTitle = "测试动画 第2集";
    api.officialOrdinal = 3;
    assert.equal(currentSort(api, api.rawTitle), 3);
    api.officialOrdinal = null;
    api.state.currentEpisodeNo = null;
    assert.equal(currentSort(api, api.rawTitle), 3);
    assert.equal(api.state.currentEpisodeNumberSource, "ordinal");
    api.state.routeSelectionKey = "/bangumi/play/ep124";
    assert.equal(currentSort(api, "测试动画 第4集"), 4);
    assert.equal(api.state.currentEpisodeNumberSource, "label");
  });

  test(label + ": late layout and title evidence can invalidate a stale episode without losing transient blank titles", () => {
    for (const [kind, ordinary, title, clear] of [
      [null, false, "  ", false],
      ["episode", true, "", false],
      ["episode", false, "", true],
      ["unmapped", false, "", true],
      ["long-range", false, "", true],
      [null, false, "番名 花絮", true],
    ]) {
      const api = setup(source);
      api.state.currentEpisodeNo = 3;
      api.rawTitle = title;
      api.getLongVideoEpisodeModeDecision = () => null;
      api.getCurrentCollectionLayoutContext = () => kind && { currentKind: kind };
      api.collection = kind === "episode" ? { episodeNo: 3 } : null;
      api.isCurrentOrdinaryEpisodeCollection = () => ordinary;
      const renders = [];
      api.render = keepPanel => renders.push(keepPanel);
      api.refreshEpisodeContextIfChanged(1);
      api.refreshEpisodeContextIfChanged(1);
      assert.equal(api.state.currentEpisodeNo, clear ? null : 3, String(kind));
      assert.deepEqual(renders, clear ? [true] : [], String(kind));
      if (clear) assert.equal(api.state.rawTitle, title);
    }
  });

  test(`${label}: a hidden official list preserves the confirmed ordinal only for the same EP and subtitle`, () => {
    for (const [title, route, layout, expected] of [
      ["再会", "ep123", null, 3],
      [" 再会_哔哩哔哩_bilibili", "ep123", null, 3],
      ["   ", "ep123", null, 3],
      ["   ", "ep124", null, null],
      ["再会", "ep124", null, null],
      ["新标题", "ep123", null, null],
      ["再会 预告", "ep123", null, null],
      ["再会", "ep123", "unmapped", null],
      ["再会", "ep123", "long-range", null],
    ]) {
      const api = setup(source);
      api.state.routeSelectionKey = "/bangumi/play/ep123";
      api.getCurrentRouteSelectionKey = () => "/bangumi/play/" + route;
      api.getLongVideoEpisodeModeDecision = () => null;
      api.isOfficialBangumiPage = () => true;
      api.rawTitle = "再会";
      api.officialOrdinal = 3;
      api.refreshEpisodeContextIfChanged(1);
      assert.equal(api.state.currentEpisodeNo, 3);
      assert.equal(api.state.currentEpisodeNumberSource, "ordinal");
      api.officialOrdinal = null;
      api.rawTitle = title;
      api.getCurrentCollectionLayoutContext = () => layout && { currentKind: layout };
      const renders = [];
      api.render = keepPanel => renders.push(keepPanel);
      api.refreshEpisodeContextIfChanged(1);
      api.refreshEpisodeContextIfChanged(1);
      assert.equal(api.state.currentEpisodeNo, expected, [title, route, layout].join(" "));
      assert.deepEqual(renders, expected === 3 ? [] : [true]);
    }
  });

  test(`${label}: a late EP0 title refresh does not confuse zero with an unset number`, () => {
    const api = setup(source);
    api.state.episodes = episodes([0, 1, 2]);
    api.rawTitle = "番名 第0集";
    api.getLongVideoEpisodeModeDecision = () => null;
    api.refreshEpisodeContextIfChanged(1);
    assert.equal(api.state.currentEpisodeNo, 0);
    assert.equal(api.getCurrentNormalEpisode().sort, 0);
  });

  test(`${label}: delayed official ordinal evidence rerenders even when its numeric value is unchanged`, () => {
    const api = setup(source);
    api.state.episodes = episodes([0, 1, 2]);
    api.rawTitle = "番名 第1集";
    assert.equal(currentSort(api, api.rawTitle), 1);
    api.officialOrdinal = 1;
    api.getLongVideoEpisodeModeDecision = () => null;
    let renders = 0;
    api.render = () => { renders += 1; };
    api.refreshEpisodeContextIfChanged(1);
    assert.equal(api.state.currentEpisodeNo, 1);
    assert.equal(api.getCurrentNormalEpisode().sort, 0);
    assert.equal(renders, 1);
  });

  test(label + ": an out-of-bounds official or mapped position cannot select a matching global label", () => {
    const sorts = Array.from({ length: 12 }, (_, index) => 13 + index);
    for (const kind of ["official", "mapping"]) {
      const api = setupGrid(source, sorts);
      if (kind === "official") api.officialOrdinal = 13;
      else {
        api.collection = { episodeNo: 13, fragmentIndex: 1 };
        api.rule = { sourceStart: 1, targetStart: 1 };
      }
      assert.equal(currentSort(api, "番名 第13集"), null, kind);
      assert.equal(api.state.currentEpisodeNumberSource, "ordinal");
      assert.doesNotMatch(api.renderEpisodeGrid(), /class="biligumi-episode [^"]*current"/);
      if (kind === "official") api.officialOrdinal = 12;
      else api.collection.episodeNo = 12;
      assert.equal(currentSort(api, "番名 第12集"), 24, kind);
    }
    const api = setupGrid(source, sorts);
    assert.equal(currentSort(api, "番名 第13集"), 13);
    assert.equal(api.state.currentEpisodeNumberSource, "label");
  });

  test(label + ": explicit ranges require each integer label once, without discarding fractional chapters", () => {
    for (const [sorts, expected] of [
      [[13, 14, 15, 16, 17, 18], true],
      [[13, 14, 15, 15.5, 16, 17, 18], true],
      [[13, 14, 16, 17, 18], false],
      [[13, 14, 15.5, 16, 17, 18], false],
      [[13, 14, 16, 16, 17, 18], false],
      [[13, 14, 15, 15, 16, 17, 18], false],
      [[13, 14, 15, 15.5, 15.5, 16, 17, 18], false],
    ]) {
      for (const title of ["S2 13-18", "S2 1-6"]) {
        const api = setupGrid(source, sorts);
        api.part = api.parseLongVideoPartTitle(title);
        // Keep the timeline within the duration tolerance so only the
        // numbering evidence can prevent a mistaken automatic mark.
        const video = { duration: Math.max(6, sorts.length) * 1440, currentTime: 4080 };
        const guess = api.refreshLongVideoEpisodeGuess(video);
        const detail = title + " " + sorts;
        assert.equal(guess?.segment.rangeApplied, expected, detail);
        assert.equal(guess?.segment.rangeFallback, !expected, detail);
        assert.equal(guess?.autoMarkSafe, expected, detail);
        if (expected) {
          assert.equal(guess.episode.sort, 15);
          assert.deepEqual(Array.from(guess.segment.episodes, episode => episode.sort), sorts);
        }
      }
    }
  });

  test(`${label}: later seasons preserve local numbering and explicit global ranges`, () => {
    const api = setup(source);
    api.state.episodes = episodes(Array.from({ length: 13 }, (_, index) => index + 12));
    assert.equal(currentSort(api, "番名 第二季 第1集"), 12);
    assert.equal(currentSort(api, "番名 第二季 第13集"), 24);
    for (const title of ["S2 1-13", "S2 12-24"]) {
      const segment = api.selectLongVideoEpisodeSegment(api.getNormalEpisodes(), api.parseLongVideoPartTitle(title));
      assert.equal(segment.rangeApplied, true);
      assert.equal(segment.firstEpisodeNo, 1);
      assert.deepEqual(Array.from(segment.episodes, (episode) => episode.sort), Array.from({ length: 13 }, (_, index) => index + 12));
    }
  });

  test(`${label}: collection mapping keeps explicit ordinal EP0 shifts and split-part semantics`, () => {
    const api = setup(source);
    api.state.episodes = episodes([0, 1, 2]);
    api.collection = { episodeNo: 0, fragmentIndex: 2 };
    api.rule = { sourceStart: 0, targetStart: 1 };
    assert.equal(currentSort(api, "0.2"), 0);
    assert.equal(api.state.currentEpisodeNumberSource, "ordinal");
    api.collection.episodeNo = 1;
    assert.equal(currentSort(api, "1.2"), 1);
    api.state.episodes = episodes([1, 2, 3]);
    api.collection.episodeNo = 0;
    assert.equal(currentSort(api, "0.2"), 1, "a source EP0 still maps to ordinal 1 when the target has no EP0");
  });

  test(`${label}: explicit long-video labels skip EP0 and inference retains actual ordinal identity`, () => {
    const api = setup(source);
    api.state.episodes = episodes(Array.from({ length: 13 }, (_, index) => index));
    api.part = api.parseLongVideoPartTitle("第一季 第1集-第6集");
    const guess = api.refreshLongVideoEpisodeGuess({ duration: 6 * 1440, currentTime: 1200 });
    assert.equal(guess.autoMarkSafe, true);
    assert.equal(guess.episode.sort, 1);
    assert.equal(guess.episodeNo, 2, "timeline identities remain local ordinals for the full Bangumi list");
    assert.equal(api.state.currentEpisodeNumberSource, "ordinal");
    assert.equal(api.getCurrentNormalEpisode().sort, 1);
    assert.deepEqual(Array.from(guess.segment.episodes, (episode) => episode.sort), [1, 2, 3, 4, 5, 6]);
    const zeroRange = api.parseLongVideoPartTitle("第一季 第0集-第5集");
    assert.equal(api.isExplicitLongVideoPartRange(zeroRange), true);
    const segment = api.selectLongVideoEpisodeSegment(api.getNormalEpisodes(), zeroRange);
    assert.deepEqual(Array.from(segment.episodes, (episode) => episode.sort), [0, 1, 2, 3, 4, 5]);
    assert.equal(segment.firstEpisodeNo, 1);
    assert.equal(api.isExplicitLongVideoPartRange(api.parseLongVideoPartTitle("S2")), false);
  });
}
