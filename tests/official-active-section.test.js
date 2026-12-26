"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");
const { loadParsingFixture } = require("./_parsing-fixture");

const functions = [
  "getOfficialBangumiSectionTitle", "getOfficialBangumiPlayingSectionTitle", "getRouteHrefWithoutTracking",
  "getOfficialBangumiInitialEpisode", "getInitialBangumiIds", "stripBiliPrefix",
  "stripOfficialBangumiProgressSuffix", "extractOfficialBangumiSectionTitleFromPageTitle",
  "normalizeOfficialBangumiSectionTitle", "isOfficialBangumiSectionContainedInSeries",
  "getOfficialBangumiDistinctSectionTitle", "getOfficialBangumiContextTitle",
  "resolveCurrentPageTitle", "getOfficialBangumiSectionBindingKey",
  "getOfficialBangumiSectionBindingKeys", "isVisible",
];
const seriesTitle = "BanG Dream! 梦想协奏曲 第三季";

// Mirror the observed DOM hierarchy: both panels have a selected SectionTabs
// button, but only the actual playing EP has EpisodeVirtualList_activeItem.
function makePanel(title, episodes, selectedTab = title) {
  const panel = {
    className: "SectionPanel_panel__rImmk",
    heading: { textContent: title },
    selectedTab: { className: "SectionTabs_tab__gqNSD SectionTabs_active__cms8S", textContent: selectedTab },
    querySelector(selector) {
      assert.equal(selector, "h3");
      return this.heading;
    },
  };
  const scroll = { className: "scroll", parentElement: panel };
  const canvas = { className: "virtualCanvas", parentElement: scroll };
  const row = { className: "EpisodeVirtualList_virtualRow", parentElement: canvas };
  panel.links = episodes.map(({ id, active = false, grid = false, visible = true, text = "" }) => ({
    className: `${grid ? "EpisodeVirtualList_numberItem__GLWgO" : "EpisodeVirtualList_listItem__QZXPZ"}${active ? (grid ? " EpisodeVirtualList_activeNumber__Sm49O" : " EpisodeVirtualList_activeItem__yHjGZ") : ""}`,
    textContent: text,
    parentElement: row,
    offsetWidth: visible ? 80 : 0,
    getClientRects: () => [],
    getAttribute: (name) => name === "href" ? `/bangumi/play/ep${id}` : null,
    matches(selector) {
      assert.equal(selector, "[class*='EpisodeVirtualList_activeItem'], [class*='EpisodeVirtualList_activeNumber']");
      return /EpisodeVirtualList_active(?:Item|Number)/.test(this.className);
    },
    closest(selector) {
      assert.equal(selector, "[class*='SectionPanel_panel']");
      let ancestor = this.parentElement;
      while (ancestor && !ancestor.className.includes("SectionPanel_panel")) ancestor = ancestor.parentElement;
      return ancestor || null;
    },
  }));
  return panel;
}

function setup(source) {
  const api = {
    URL,
    state: {},
    panels: [],
    mediaId: "28224078",
    legacySection: "",
    rawTitle: seriesTitle,
    location: { pathname: "/bangumi/play/ss29308", href: "https://www.bilibili.com/bangumi/play/ss29308?spm_id_from=333.337.0.0" },
    isOfficialBangumiPage: () => true,
    getSeriesTitle: () => seriesTitle,
    getOfficialBangumiMediaIdFromDom: () => api.mediaId,
    getPageTitle: () => api.rawTitle,
    getPageInitialState: () => api.initial || {},
    shouldUseRawTitleForPreview: () => false,
    getOfficialBangumiBaseBindingKeys: () => ["bili:md28224078", "bili:ss29308"],
    cleanTitle: (value) => String(value || "").trim(),
    normalizeTitleText: (value) => String(value || "").trim(),
    normalizeBindingToken: (value) => String(value || "").toLowerCase().replace(/\s+/g, ""),
    document: {
      querySelectorAll(selector) {
        if (selector.includes("eplist_ep_list_progress") || selector.includes("eplist_list_title")) return api.progress || [];
        const id = api.location.pathname.match(/\/ep(\d+)/)?.[1] || "";
        assert.equal(selector, "[class*='SectionPanel_panel'] a[href*='/bangumi/play/ep" + id + "']");
        return api.panels.flatMap(panel => panel.links).filter(link => link.getAttribute("href").includes("/ep" + id));
      },
      querySelector(selector) {
        if (selector.includes("SectionSelector_sectionItem") && api.legacySection) return { textContent: api.legacySection };
        return null;
      },
    },
  };
  return runInSandbox(functions.map((name) => extractFunction(source, name)).join("\n"), api);
}

function setupProgress(source) {
  const api = setup(source);
  api.state.episodes = [];
  api.initial = { season_id: 29308, media_id: 28224078, epInfo: { id: 307454 } };
  api.state.disabledAutoProgressVideos = { "bangumi:ep307454": true };
  api.visit = path => {
    api.location.pathname = "/bangumi/play/" + path;
    api.location.href = "https://www.bilibili.com" + api.location.pathname;
  };
  const names = ["getCurrentVideoProgressKey", "getLongVideoLegacyDecisionKey",
    "isCurrentVideoAutoProgressDisabled", "getOfficialBangumiPlayingEpisodeId",
    "getNormalEpisodes", "getEpisodeSortValue", "getOfficialBangumiProgressEpisodeNo", "getOfficialBangumiProgress", "parseOfficialBangumiProgressEpisodeNo",
    "detectEpisodeNo", "isNonMainEpisodeTitle", "isOfficialBangumiExtraTitle", "isPromotionOrClipTitle", "isAutoPreviewTitle", "isTotalEpisodeCountMatch", "isEpisodeRangeMatch", "hasEpisodeRangeMarker",
    "normalizeEpisodeSeparators", "isSeasonMarker", "hasMultipleEpisodeLabels", "parseChineseNumber", "isCommonResolutionNumber"];
  return loadParsingFixture(source, names, api, [
    "EPISODE_PATTERNS", "EPISODE_NUMBER_SOURCE", "EPISODE_MARKER_SOURCE", "EPISODE_RANGE_MARKER_SOURCE",
    "LABELED_EPISODE_RANGE_SOURCE", "COMMON_RESOLUTIONS", "NON_MAIN_EPISODE_PATTERN", "NON_MAIN_KEYWORD_PATTERN", "AUTO_PREVIEW_TITLE_PATTERN",
  ]);
}

const sources = [["userscript", readSource(USERSCRIPT_PATH)], ["extension", readSource(EXTENSION_PATH)]];
for (const name of functions) assert.equal(extractFunction(sources[0][1], name), extractFunction(sources[1][1], name), `${name} must stay mirrored`);

for (const [label, source] of sources) {
  test(label + ": simultaneous progress indicators follow only the playing section", () => {
    const progress = textContent => ({ textContent, offsetWidth: 80 });
    const main = progress("正片 (2/6)");
    const child = { ...progress("(2/6)"), closest: () => main };
    const preview = progress("预告 (3/4)");
    for (const path of ["ss29308", "md28224078", "ep307455"]) {
      const api = setupProgress(source);
      api.visit(path);
      api.legacySection = "预告";
      api.progress = [preview, child, main];
      assert.equal(api.getOfficialBangumiProgress(), null, "the selected browsing tab cannot identify playback");
      api.panels = [makePanel("预告", [{ id: 307454 }]), makePanel("正片", [{ id: 307455, active: true }])];
      assert.equal(api.getOfficialBangumiProgress()?.text, main.textContent, path);
      api.progress = [main, child, progress("正片（2 / 6）"), preview];
      api.panels = [];
      assert.equal(api.getOfficialBangumiProgressEpisodeNo(), 2, "virtualization keeps the confirmed section");
      api.progress.push(progress("正片 (3/6)"));
      assert.equal(api.getOfficialBangumiProgress(), null, "two visible positions conflict in the playing section");
      api.progress = [main, preview];
      if (path.startsWith("ep")) api.visit("ep307454");
      else {
        api.panels = [makePanel("预告", [{ id: 307454, active: true }]), makePanel("正片", [{ id: 307455, active: true }])];
        assert.equal(api.getOfficialBangumiProgress(), null, "overlapping active episodes invalidate the cached choice");
      }
      api.panels = [makePanel("预告", [{ id: 307454, active: true }]), makePanel("正片", [{ id: 307455 }])];
      assert.equal(api.getOfficialBangumiProgress()?.text, preview.textContent);
    }
    const legacy = setupProgress(source);
    legacy.progress = [child, main];
    assert.equal(legacy.getOfficialBangumiProgress()?.text, main.textContent);
    legacy.progress = [progress("(2/6)")];
    assert.equal(legacy.getOfficialBangumiProgressEpisodeNo(), 2);
  });

  test(label + ": official SS and MD links honor the pause saved for this EP, never for the entire season", () => {
    const api = setupProgress(source);
    for (const path of ["ss29308", "md28224078"]) {
      api.visit(path);
      assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307454");
      assert.equal(api.isCurrentVideoAutoProgressDisabled(), true);
      api.initial.epInfo.id = 307455;
      assert.equal(api.isCurrentVideoAutoProgressDisabled(), false);
      api.initial.epInfo.id = 307454;
    }
    for (const path of ["ss29309", "md28224079"]) {
      api.visit(path);
      assert.equal(api.getCurrentVideoProgressKey(), "", "an old snapshot cannot identify another season");
    }
    api.visit("ss29308");
    api.mediaId = "99999";
    assert.equal(api.getCurrentVideoProgressKey(), "", "live media contradicts the preload");
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), false, "an absent list alone is not a conflicting selection");
    api.mediaId = "28224078";
    api.initial = { season_id: 29308 };
    assert.equal(api.getCurrentVideoProgressKey(), "", "do not build a key from a season or a list position");
  });

  test(label + ": a resumed EP on a season page wins over stale metadata and survives virtual list unmount", () => {
    const api = setupProgress(source);
    api.panels = [
      makePanel("正片", [{ id: 307454, active: true, visible: false }, { id: 307455, active: true }]),
    ];
    assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455");
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), false);
    api.panels = [];
    assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455");
    api.panels = [makePanel("正片", [{ id: 307454, active: true, grid: true }])];
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), true);
    api.panels.push(makePanel("正片", [{ id: 307455, active: true }]));
    assert.equal(api.getCurrentVideoProgressKey(), "", "ambiguous active items cannot be used to edit a pause");
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), true, "block writes until the playing EP is known");
    api.visit("ep307455");
    assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455");
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), false);
  });

  test(label + ": only matching season evidence establishes an offscreen episode before the first row", () => {
    const api = setupProgress(source);
    api.initial.epInfo.title = "1";
    assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307454");
    assert.ok(!api.state.officialBangumiPlayingSection, "a generic heading is not evidence of the first EP");
    api.rawTitle = seriesTitle + " 第2集";
    assert.equal(api.getCurrentVideoProgressKey(), "");
    assert.ok(!api.state.officialBangumiPlayingSection?.episodeId);
    api.rawTitle = seriesTitle;
    assert.equal(api.getCurrentVideoProgressKey(), "", "a disappearing label cannot resolve a conflict");
    api.visit("ep307455");
    assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455");
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), false);
    api.visit("ep307454");
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), true);
  });

  test(label + ": a single main feature can recover from a trailer without mounting an episode row", () => {
    const progress = (textContent, visible = true) => ({ textContent, offsetWidth: visible ? 80 : 0, getClientRects: () => [] });
    for (const path of ["ss29308", "md28224078"]) {
      const api = setupProgress(source);
      api.visit(path);
      api.rawTitle = seriesTitle + " 预告片";
      api.initial.epInfo = { id: 307454, title: "预告片" };
      assert.equal(api.getCurrentVideoProgressKey(), "");
      api.rawTitle = seriesTitle;
      api.initial.epInfo = { id: 307455, title: "正片" };
      api.progress = [progress("正片 (1/1)")];
      assert.equal(api.getCurrentVideoProgressKey(), "", "the bound subject's episodes have not loaded");
      api.state.episodes = [{ id: 101, type: 0, sort: 1 }, { id: 102, type: 0, sort: 2 }];
      assert.equal(api.getCurrentVideoProgressKey(), "", "a multi-episode list cannot use a bare heading");
      api.state.episodes.pop();
      api.state.subject = { total_episodes: 12 };
      assert.equal(api.getCurrentVideoProgressKey(), "", "a partial season is not a single feature");
      api.state.subject.total_episodes = 1;
      for (const text of ["正片 (1/12)", "预告 (1/1)", "花絮 (1/1)", ""]) {
        api.progress = [progress(text), progress("正片 (1/1)", false)];
        assert.equal(api.getCurrentVideoProgressKey(), "", text);
      }
      api.progress = [progress("正片 (1/1)"), progress("正片 (1/12)")];
      assert.equal(api.getCurrentVideoProgressKey(), "", "conflicting visible progress");
      api.progress = [progress(path.startsWith("ss") ? "(1/1)" : "正片（1 / 1）")];
      assert.equal(api.getOfficialBangumiProgressEpisodeNo(), 1, "the visible ordinal identifies the only chapter");
      for (const title of ["1", "第0集", "预告", "第1~3集"]) {
        api.initial.epInfo.title = title;
        assert.equal(api.getCurrentVideoProgressKey(), "", title);
      }
      api.initial.epInfo.title = "正片";
      for (const title of ["另一部作品", "", seriesTitle + " 第0集", seriesTitle + " 第1~3集", seriesTitle + " 预告片"]) {
        api.rawTitle = title;
        assert.equal(api.getCurrentVideoProgressKey(), "", title);
      }
      api.rawTitle = seriesTitle;
      assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455");
      assert.equal(api.isCurrentVideoAutoProgressDisabled(), false, "the trailer's pause belongs to the trailer");
      api.state.disabledAutoProgressVideos["bangumi:ep307455"] = true;
      assert.equal(api.isCurrentVideoAutoProgressDisabled(), true, "the main feature keeps its own pause");
    }
  });

  test(label + ": only a verified single feature can replace a cached offscreen trailer", () => {
    for (const path of ["ss29308", "md28224078"]) {
      const api = setupProgress(source);
      api.visit(path);
      api.state.episodes = [{ id: 101, type: 0, sort: 1 }];
      api.state.subject = { total_episodes: 1 };
      api.rawTitle = seriesTitle + " 预告片";
      api.initial.epInfo = { id: 307454, title: "预告片" };
      const trailer = makePanel("预告", [{ id: 307454, active: true, text: "预告片" }]);
      api.panels = [trailer];
      assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307454");
      api.panels = [];
      api.rawTitle = seriesTitle;
      api.progress = [{ textContent: "正片 (1/1)", offsetWidth: 80 }];
      api.location.href += "?spm_id_from=333.337.0.0";
      assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307454", "the preload still points at the trailer");
      assert.equal(api.isCurrentVideoAutoProgressDisabled(), true);
      api.initial.epInfo = { id: 307455, title: "正片" };
      api.state.subject.total_episodes = 12;
      assert.equal(api.getCurrentVideoProgressKey(), "", "a bare title cannot identify a multi-episode season");
      api.state.subject.total_episodes = 1;
      api.progress.push({ textContent: "预告 (1/1)", offsetWidth: 80 });
      assert.equal(api.getCurrentVideoProgressKey(), "", "both progress labels are visible");
      api.progress.pop();
      api.rawTitle = seriesTitle + " 预告片";
      assert.equal(api.getCurrentVideoProgressKey(), "", "the heading still identifies the trailer");
      api.rawTitle = seriesTitle;
      assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455");
      assert.equal(api.getOfficialBangumiPlayingSectionTitle(), "");
      assert.equal(api.isCurrentVideoAutoProgressDisabled(), false);
      assert.equal(api.state.disabledAutoProgressVideos["bangumi:ep307454"], true);
      api.panels = [trailer, makePanel("正片", [{ id: 307455, active: true, text: "正片" }])];
      assert.equal(api.getCurrentVideoProgressKey(), "", "conflicting active items");
      api.panels = [];
      assert.equal(api.getCurrentVideoProgressKey(), "", "losing both items cannot resolve the conflict");
    }
  });

  for (const path of ["ep307455", "ss29308", "md28224078"]) {
    test(label + ": " + path + " keeps a trailer label when the same EP switches to a number grid", () => {
      const api = setupProgress(source);
      api.visit(path);
      const trailer = { id: 307455, text: "第2集 预告片", active: true };
      const grid = { id: 307455, text: "2", active: true, grid: true };
      const read = (...rows) => {
        api.panels = [makePanel("正片", rows)];
        api.getOfficialBangumiPlayingSectionTitle();
        return api.state.officialBangumiPlayingSection.episodeText;
      };
      assert.equal(read(trailer), trailer.text);
      api.location.href += "?spm_id_from=333.337.0.0";
      assert.equal(read(grid), trailer.text);
      assert.equal(read({ ...grid, text: "０２" }), trailer.text);
      assert.equal(read(), trailer.text, "scrolling away preserves the trailer");
      assert.equal(read({ ...trailer, text: "第2集 再会" }), "第2集 再会", "a full label can correct the row");
      assert.equal(read(trailer), trailer.text);
      if (path.startsWith("ep")) api.visit("ep307456");
      assert.equal(read({ ...grid, id: 307456, text: "3" }), "3", "the next EP cannot inherit the trailer");
    });

    test(label + ": " + path + " prefers a visible full EP label in either grid and list order", () => {
      const trailer = { id: 307455, text: "预告片", active: true };
      const grid = { id: 307455, text: "2", active: true, grid: true };
      for (const rows of [[grid, trailer], [trailer, grid], [{ ...trailer, visible: false }, grid]]) {
        const api = setupProgress(source);
        api.visit(path);
        api.panels = [makePanel("正片", rows)];
        api.getOfficialBangumiPlayingSectionTitle();
        const text = api.state.officialBangumiPlayingSection.episodeText;
        assert.equal(text, rows[0].visible === false ? grid.text : trailer.text);
        assert.equal(api.isNonMainEpisodeTitle(text), rows[0].visible !== false);
      }
    });
  }

  test(label + ": tracking cleanup cannot undo a paused, offscreen EP on SS or MD pages", () => {
    for (const path of ["ss29308", "md28224078"]) {
      const api = setupProgress(source);
      api.visit(path);
      const href = api.location.href;
      api.panels = [makePanel("正片", [{ id: 307455, active: true, text: "第2集" }])];
      api.state.disabledAutoProgressVideos = { [api.getCurrentVideoProgressKey()]: true };
      api.panels = [];
      for (const suffix of ["?spm_id_from=333.337.0.0", "?vd_source=test&from_spmid=2", ""]) {
        api.location.href = href + suffix;
        assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455");
        assert.equal(api.isCurrentVideoAutoProgressDisabled(), true);
        assert.equal(api.state.officialBangumiPlayingSection.href, api.location.href);
      }
      api.panels = [makePanel("正片", [{ id: 307454, active: true }])];
      api.location.href = href + "?spmid=new";
      assert.equal(api.isCurrentVideoAutoProgressDisabled(), false, "a new playing row still wins");
      for (const suffix of ["?cid=456", "?t=15", "?ep_id=307454", "#other"]) {
        api.location.href = href;
        api.panels = [makePanel("正片", [{ id: 307455, active: true }])];
        assert.equal(api.isCurrentVideoAutoProgressDisabled(), true);
        api.panels = [];
        api.location.href = href + suffix;
        assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307454", suffix);
      }
    }
  });

  test(label + ": an offscreen playing row cannot override the next verified SS or MD episode", () => {
    for (const path of ["ss29308", "md28224078"]) {
      const api = setupProgress(source);
      api.visit(path);
      api.state.disabledAutoProgressVideos = { "bangumi:ep307456": true };
      api.initial.epInfo = { id: 307455, title: "2" };
      api.rawTitle = seriesTitle + " 第2集";
      api.panels = [makePanel("正片", [{ id: 307455, active: true, text: "第2集" }])];
      assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455");
      api.panels = [];
      api.location.href += "?spm_id_from=333.337.0.0";
      api.initial.epInfo = { id: 307456, title: "3" };
      assert.equal(api.isCurrentVideoAutoProgressDisabled(), true, "a fresh EP cannot use the stale heading");
      api.rawTitle = seriesTitle + " 第3集";
      assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307456");
      assert.equal(api.isCurrentVideoAutoProgressDisabled(), true);
      assert.equal(api.getOfficialBangumiPlayingSectionTitle(), "", "do not borrow the prior row's section");
      assert.equal(api.state.officialBangumiPlayingSection.offscreen, true);
      api.panels = [makePanel("正片", [{ id: 307457, active: true, text: "第4集" }])];
      assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307457", "a live row still wins");
      assert.equal(api.isCurrentVideoAutoProgressDisabled(), false);
    }
  });

  test(label + ": a changed heading waits for matching metadata or a live row without crediting the wrong EP", () => {
    const api = setupProgress(source);
    api.initial.epInfo = { id: 307454, title: "1" };
    api.rawTitle = seriesTitle + " 第1集";
    api.panels = [makePanel("正片", [{ id: 307455, active: true, text: "第2集" }])];
    assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455");
    api.panels = [];
    api.rawTitle += " 更新";
    assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455", "cosmetic changes to a stale heading do not override a resumed episode");
    api.rawTitle = seriesTitle + " 第3集";
    assert.equal(api.getCurrentVideoProgressKey(), "", "the old preload is not a confirmation");
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), true);
    api.initial.epInfo = { id: 307456, title: "3" };
    api.initial.media_id = 99999;
    assert.equal(api.getCurrentVideoProgressKey(), "", "a different media snapshot cannot supply an EP");
    api.initial.media_id = 28224078;
    api.initial.epInfo.title = "4";
    assert.equal(api.getCurrentVideoProgressKey(), "", "the new label must agree with the heading");
    api.panels = [makePanel("正片", [{ id: 307455, active: true, text: "第2集" }])];
    assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455");
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), false);
    api.visit("ep307454");
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), true, "an explicit EP route wins");
  });

  test(label + ": only new media in the active season player refreshes an offscreen episode", () => {
    const api = setupProgress(source);
    const video = {}, refreshed = [];
    api.rawTitle = api.state.rawTitle = seriesTitle + " 第2集";
    api.panels = [makePanel("正片", [{ id: 307455, active: true, text: "第2集" }])];
    api.document.addEventListener = (name, fn) => { if (name === "loadedmetadata") api.loaded = fn; };
    Object.assign(api, {
      MutationObserver: class { observe() {} }, hookHistoryNavigation() {},
      getPageKey: () => "bili:ss29308", getActiveVideoElement: () => video,
      scheduleRouteRefresh: () => refreshed.push(api.rawTitle),
    });
    runInSandbox(extractFunction(source, "observeRouteChanges"), api);
    api.observeRouteChanges();
    api.loaded({ target: video });
    api.panels = [];
    assert.equal(api.getCurrentVideoProgressKey(), "bangumi:ep307455");
    api.loaded({ target: {} });
    api.state.routeRefreshPending = true;
    api.loaded({ target: video });
    assert.deepEqual(refreshed, []);
    api.state.routeRefreshPending = false;
    api.loaded({ target: video });
    assert.deepEqual(refreshed, [api.rawTitle], "the heading may still name the previous episode");
  });

  test(label + ": playing a different EP without changing the SS URL refreshes tracking once per switch", () => {
    const api = setupProgress(source);
    const changes = [];
    api.document.addEventListener = () => {};
    Object.assign(api, {
      MutationObserver: class { constructor(callback) { api.mutate = callback; } observe() {} },
      getPageKey: () => "bili:ss29308",
      mutationTouchesOfficialBangumiEpisodeList: () => true,
      hookHistoryNavigation: () => {},
      refreshVideoAutoProgressMode: () => changes.push(api.isCurrentVideoAutoProgressDisabled()),
      scheduleEpisodeContextRefresh: () => {},
    });
    runInSandbox(extractFunction(source, "observeRouteChanges"), api);
    api.observeRouteChanges();
    for (const id of [307454, 307455, 307455, 307454]) {
      api.panels = [makePanel("正片", [{ id, active: true }])];
      api.mutate([{ type: "attributes" }]);
      api.panels = [];
      api.mutate([{ type: "childList" }]);
    }
    assert.deepEqual(changes, [false, true]);
  });

  test(label + ": crossing 999 episodes never creates a new section or merges an attached work", () => {
    const api = setup(source);
    Object.assign(api, { getCurrentLongVideoPartBindingKey: () => "", getCurrentCollectionLayoutContext: () => null });
    runInSandbox(extractFunction(source, "getDirectBindingKeysForCurrentPage"), api);
    for (const [episode, progress] of [[998, "(998/999)"], [999, "（999 / 1200）"], [1024, "(1024/1200)"], [1025, "（1025/1200）"]]) {
      api.location.pathname = "/bangumi/play/ep" + episode;
      api.location.href = "https://www.bilibili.com" + api.location.pathname;
      api.legacySection = "正片" + progress;
      assert.deepEqual([...api.getDirectBindingKeysForCurrentPage()], api.getOfficialBangumiBaseBindingKeys());
      api.legacySection = "元祖迷你动画" + progress;
      assert.equal(api.getDirectBindingKeysForCurrentPage()[0], "bili:md28224078|section:元祖迷你");
    }
  });

  test(`${label}: ss history resumes the attached work despite a season-only document title`, () => {
    const api = setup(source);
    const main = makePanel("正片", [{ id: 307454 }], "第三季");
    const mini = makePanel("元祖迷你动画", [{ id: 5732269, active: true, text: "元祖迷你47 Sauna..." }]);
    api.panels = [main, mini];
    api.legacySection = "第三季";
    assert.equal(api.getOfficialBangumiSectionTitle(), "元祖迷你动画");
    assert.equal(api.resolveCurrentPageTitle(), `${seriesTitle} 元祖迷你`);
    assert.equal(api.getOfficialBangumiSectionBindingKey(), "bili:md28224078|section:元祖迷你");
    main.selectedTab.textContent = "第二季";
    mini.selectedTab.textContent = "PV";
    assert.equal(api.getOfficialBangumiSectionTitle(), "元祖迷你动画", "browsing tabs does not change the playing work");
  });

  test(`${label}: the EP route wins over an old active item in a different panel`, () => {
    const api = setup(source);
    api.location.pathname = "/bangumi/play/ep5732269";
    api.location.href = "https://www.bilibili.com/bangumi/play/ep5732269";
    api.panels = [
      makePanel("正片", [{ id: 307454, active: true }]),
      makePanel("元祖迷你动画", [{ id: 5732269 }]),
    ];
    assert.equal(api.getOfficialBangumiSectionTitle(), "元祖迷你动画");
    api.location.pathname = "/bangumi/play/ep307454";
    api.location.href = "https://www.bilibili.com/bangumi/play/ep307454";
    assert.equal(api.getOfficialBangumiSectionTitle(), "正片");
    assert.equal(api.getOfficialBangumiSectionBindingKey(), "", "switching to the main work restores its season binding");
  });

  test(`${label}: a browsed attached-work panel cannot replace the playing main work`, () => {
    const api = setup(source);
    api.panels = [
      makePanel("正片", [{ id: 307454, active: true }], "第三季"),
      makePanel("元祖迷你动画", [{ id: 5732269 }]),
    ];
    api.legacySection = "元祖迷你动画";
    assert.equal(api.getOfficialBangumiSectionTitle(), "正片");
    assert.equal(api.resolveCurrentPageTitle(), seriesTitle);
  });

  test(`${label}: hidden old active items do not mask the visible playing section`, () => {
    const api = setup(source);
    api.panels = [
      makePanel("正片", [{ id: 307454, active: true, visible: false }]),
      makePanel("元祖迷你动画", [{ id: 5732269, active: true }]),
    ];
    assert.equal(api.getOfficialBangumiSectionTitle(), "元祖迷你动画");
  });

  test(`${label}: virtual unmount preserves the confirmed section until a new playing item appears`, () => {
    const api = setup(source);
    api.panels = [makePanel("元祖迷你动画", [{ id: 5732269, active: true }])];
    assert.equal(api.getOfficialBangumiSectionBindingKey(), "bili:md28224078|section:元祖迷你");
    api.panels = [makePanel("正片", [{ id: 307454 }], "第三季")];
    api.legacySection = "第三季";
    assert.equal(api.getOfficialBangumiSectionBindingKey(), "bili:md28224078|section:元祖迷你");
    api.panels = [makePanel("正片", [{ id: 307454, active: true, grid: true }])];
    assert.equal(api.getOfficialBangumiSectionTitle(), "正片", "the number-grid playing marker replaces the cached attached work");
    assert.equal(api.getOfficialBangumiSectionBindingKey(), "");
  });

  test(`${label}: a different route or live media identity cannot inherit the cached playing section`, () => {
    const api = setup(source);
    api.panels = [makePanel("元祖迷你动画", [{ id: 5732269, active: true }])];
    assert.equal(api.getOfficialBangumiPlayingSectionTitle(), "元祖迷你动画");
    api.panels = [];
    api.mediaId = "99999";
    assert.equal(api.getOfficialBangumiPlayingSectionTitle(), "");
    api.mediaId = "28224078";
    assert.equal(api.getOfficialBangumiPlayingSectionTitle(), "", "restoring a media id must not resurrect its cleared cache");
    api.panels = [makePanel("元祖迷你动画", [{ id: 5732269, active: true }])];
    assert.equal(api.getOfficialBangumiPlayingSectionTitle(), "元祖迷你动画");
    api.panels = [];
    api.location.pathname = "/bangumi/play/ss31861";
    api.location.href = "https://www.bilibili.com/bangumi/play/ss31861";
    assert.equal(api.getOfficialBangumiPlayingSectionTitle(), "");
  });

  test(`${label}: leaving the official page clears the cache before returning to the same ss URL`, () => {
    const api = setup(source);
    api.panels = [makePanel("元祖迷你动画", [{ id: 5732269, active: true }])];
    assert.equal(api.getOfficialBangumiPlayingSectionTitle(), "元祖迷你动画");
    api.panels = [];
    const originalHref = api.location.href;
    api.location.href = "https://www.bilibili.com/video/BV1other";
    api.location.pathname = "/video/BV1other";
    Object.assign(api, {
      routeRefreshSeq: 0,
      getCurrentRouteSelectionKey: () => "/VIDEO/BV1OTHER:p1",
      invalidatePageInitialState() {},
      refreshPageInitialState: () => Promise.resolve(),
      removeModal() {},
      settleInlineConfirm() {},
      render() {},
      window: { setTimeout() {} },
    });
    runInSandbox(extractFunction(source, "scheduleRouteRefresh"), api);
    api.scheduleRouteRefresh(seriesTitle);
    assert.equal(api.state.officialBangumiPlayingSection, null);
    api.location.href = originalHref;
    api.location.pathname = "/bangumi/play/ss29308";
    assert.equal(api.getOfficialBangumiPlayingSectionTitle(), "");
  });

  test(`${label}: ambiguous active items and selected tabs alone provide no playing section`, () => {
    const api = setup(source);
    api.panels = [
      makePanel("正片", [{ id: 307454, active: true }]),
      makePanel("元祖迷你动画", [{ id: 5732269, active: true }]),
    ];
    assert.equal(api.getOfficialBangumiPlayingSectionTitle(), "");
    api.panels = [makePanel("元祖迷你动画", [{ id: 5732269 }], "PV")];
    assert.equal(api.getOfficialBangumiPlayingSectionTitle(), "");
    assert.equal(api.resolveCurrentPageTitle(), seriesTitle);
  });

  test(`${label}: legacy section selectors and episode-title fallbacks remain usable`, () => {
    const api = setup(source);
    api.legacySection = "元祖迷你动画 (47/52)";
    assert.equal(api.getOfficialBangumiSectionTitle(), "元祖迷你动画");
    api.legacySection = "";
    api.rawTitle = `${seriesTitle}元祖迷你47`;
    assert.equal(api.getOfficialBangumiSectionTitle(), "元祖迷你");
  });
}
