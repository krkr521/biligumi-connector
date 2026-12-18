"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");
const { loadParsingFixture } = require("./_parsing-fixture");

const constants = [
  "EPISODE_PATTERNS", "EPISODE_NUMBER_SOURCE", "EPISODE_MARKER_SOURCE",
  "EPISODE_RANGE_MARKER_SOURCE", "LABELED_EPISODE_RANGE_SOURCE", "COMMON_RESOLUTIONS",
  "NON_MAIN_EPISODE_PATTERN", "NON_MAIN_KEYWORD_PATTERN", "LONG_VIDEO_MIN_DURATION_SECONDS", "DEFAULT_EPISODE_DURATION_SECONDS",
  "DEFAULT_LONG_VIDEO_EPISODE_OFFSET_SECONDS", "LONG_VIDEO_DISPLAY_OVERFLOW_TOLERANCE_SECONDS",
  "LONG_VIDEO_AUTO_MARK_OVERFLOW_TOLERANCE_SECONDS",
];
const functions = [
  "detectCurrentEpisodeNo", "detectEpisodeNo", "isNonMainEpisodeTitle", "normalizeTitleText", "isTotalEpisodeCountMatch",
  "isEpisodeRangeMatch", "hasEpisodeRangeMarker", "parseChineseNumber", "isCommonResolutionNumber",
  "getNormalEpisodes", "getCurrentNormalEpisode", "isCurrentEpisodeNumber", "getEpisodeLabelLocalNo", "getEpisodeCollectionTypes",
  "getCollectionMappedEpisodeNo", "parseLongVideoPartTitle", "isExplicitLongVideoPartRange",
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
    refreshCurrentBindingIfChanged: () => false,
    isVideoCollectionSelectionAheadOfRoute: () => false,
    refreshStandaloneEpisodeInference: async () => null,
    getCurrentCollectionPartContext: () => api.collection,
    isCurrentOrdinaryEpisodeCollection: () => false,
    getCollectionMappingRule: () => api.rule,
    getCurrentCollectionLayoutContext: () => null,
    getOfficialBangumiProgressEpisodeNo: () => api.officialOrdinal,
    getActiveEpisodeText: () => "",
    getCurrentVideoPartEpisodeNo: () => null,
    getCurrentVideoPartContext: () => api.part,
    isOfficialBangumiPage: () => api.officialOrdinal != null,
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

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(file);
  test(label + ": only an actual zero sort can identify EP0", () => {
    const api = setup(source);
    const rows = episodes([null, "", " ", "0", 1]);
    assert.equal(api.getEpisodeLabelLocalNo(0, rows.slice(0, 3)), null);
    assert.equal(api.getEpisodeLabelLocalNo(0, rows), 4);
    assert.equal(api.getEpisodeLabelLocalNo(null, rows), null);
    assert.equal(api.getEpisodeDisplayNo(rows[2], 3, rows), 3);
    assert.equal(api.getEpisodeDisplayNo(rows[3], 4, rows), 0);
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
    const api = runInSandbox(extractFunction(source, "parseOfficialBangumiProgressEpisodeNo"), {});
    assert.equal(api.parseOfficialBangumiProgressEpisodeNo("正片（1024 / 1200）"), 1024);
    assert.equal(api.parseOfficialBangumiProgressEpisodeNo("正片 (999/1200)"), 999);
    assert.equal(api.parseOfficialBangumiProgressEpisodeNo("正片 (1201/1200)"), null);
    assert.equal(api.parseOfficialBangumiProgressEpisodeNo("正片 (0/1200)"), null);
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
    Object.assign(api, {
      ensureToken() {}, ensureCollectionForEpisodeSync() {},
      patchEpisodes: async (ids, type) => writes.push([Array.from(ids), type]),
    });
    runInSandbox(extractFunction(source, "toggleEpisode", { async: true }), api);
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
