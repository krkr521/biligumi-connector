"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction } = require("./_source");
const { loadParsingFixture } = require("./_parsing-fixture");

// A small DOM fixture, not a selector-to-result stub: ownership, ancestry and
// nested active classes must be resolved by the production code under test.
function matchesCompound(node, selector, scope) {
  if (selector.includes(":scope")) {
    if (node !== scope) return false;
    selector = selector.replace(":scope", "");
  }
  const attributes = [...selector.matchAll(/\[([^\s\]^*$=]+)\s*(?:(\^=|\*=|\$=|=)\s*['"]?([^'"\]]*)['"]?)?\]/g)];
  for (const [, name, operator, expected] of attributes) {
    const value = node.getAttribute(name);
    if (value == null) return false;
    if (operator === "=" && value !== expected) return false;
    if (operator === "*=" && !value.includes(expected)) return false;
    if (operator === "^=" && !value.startsWith(expected)) return false;
    if (operator === "$=" && !value.endsWith(expected)) return false;
  }
  const rest = selector.replace(/\[[^\]]*\]/g, "");
  const tag = rest.match(/^[a-z][\w-]*/i);
  if (tag && node.tagName.toLowerCase() !== tag[0].toLowerCase()) return false;
  for (const [, name] of rest.matchAll(/\.([\w-]+)/g)) {
    if (!node.classList.contains(name)) return false;
  }
  const id = rest.match(/#([\w-]+)/);
  return !id || node.getAttribute("id") === id[1];
}

function matchesSelector(node, selector, scope) {
  const group = selector.match(/:is\(([^()]+)\)/);
  if (group) return group[1].split(",").some(option => matchesSelector(node, selector.replace(group[0], option.trim()), scope));
  return selector.split(",").some((branch) => {
    const tokens = branch.trim().match(/(?:\[[^\]]*\]|[^\s>])+|>/g) || [];
    let candidate = node;
    let index = tokens.length - 1;
    if (!candidate || !matchesCompound(candidate, tokens[index--] || "", scope)) return false;
    while (index >= 0) {
      const direct = tokens[index] === ">";
      if (direct) index -= 1;
      const parentSelector = tokens[index--];
      candidate = candidate.parentElement;
      if (!direct) {
        while (candidate && !matchesCompound(candidate, parentSelector, scope)) candidate = candidate.parentElement;
      }
      if (!candidate || !matchesCompound(candidate, parentSelector, scope)) return false;
    }
    return true;
  });
}

function element(className = "", attributes = {}, children = [], text = "") {
  const node = {
    tagName: "DIV",
    className,
    children,
    parentElement: null,
    hidden: false,
    style: {},
    getAttribute(name) {
      if (name === "class") return this.className;
      return Object.prototype.hasOwnProperty.call(attributes, name) ? String(attributes[name]) : null;
    },
    hasAttribute(name) { return this.getAttribute(name) != null; },
    matches(selector) { return matchesSelector(this, selector, this); },
    closest(selector) {
      for (let ancestor = this; ancestor; ancestor = ancestor.parentElement) {
        if (matchesSelector(ancestor, selector, ancestor)) return ancestor;
      }
      return null;
    },
    querySelectorAll(selector) {
      const result = [];
      const visit = (parent) => {
        for (const child of parent.children) {
          if (matchesSelector(child, selector, this)) result.push(child);
          visit(child);
        }
      };
      visit(this);
      return result;
    },
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
    contains(other) {
      for (let ancestor = other; ancestor; ancestor = ancestor.parentElement) if (ancestor === this) return true;
      return false;
    },
    getClientRects() {
      for (let ancestor = this; ancestor; ancestor = ancestor.parentElement) {
        if (ancestor.hidden || ancestor.style.display === "none") return [];
      }
      return [{ width: 100, height: 20 }];
    },
  };
  node.classList = { contains: (name) => node.className.split(/\s+/).includes(name) };
  node.dataset = Object.fromEntries(Object.entries(attributes).filter(([key]) => key.startsWith("data-"))
    .map(([key, value]) => [key.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), String(value)]));
  Object.defineProperty(node, "textContent", { get: () => text + children.map((child) => child.textContent).join("") });
  for (const child of children) child.parentElement = node;
  return node;
}

const CURRENT_BVID = "BV1Nce56BENd";
const FIRST_BVID = "BV1AWTd6SEio";
const CURRENT_TITLE = "『碧蓝之海 第三季』第11话";

function partList(titles, activeIndex = 0, nestedActive = false, links = []) {
  const rows = titles.map((title, index) => element(
    `page-item${!nestedActive && index === activeIndex ? " active" : ""}`,
    { title, ...(links[index] ? { href: links[index] } : {}) },
    [element(`simple-base-item sub${nestedActive && index === activeIndex ? " active" : ""}`, {},
      [element("title", { title }, [], title)])],
  ));
  const list = element("page-list simple", {}, rows);
  return { root: element("multi-p", {}, [list]), list, rows };
}

function playerPartList(titles, activeIndex = -1, bvid = "", withCids = true) {
  const rows = titles.map((title, index) => element(
    `bpx-player-ctrl-eplist-multi-menu-item${index === activeIndex ? " bpx-state-multi-active-item" : ""}`,
    withCids ? { "data-cid": 39711540546 + index } : {}, [], title,
  ));
  const list = element("bpx-player-ctrl-eplist-episodes-content", {}, rows);
  const root = element("bpx-player-ctrl-eplist-episodes", bvid ? { "data-bvid": bvid } : {}, [list]);
  root.hidden = true;
  root.style.display = "none";
  return { root, rows };
}

function ugcFixture(currentParts = null, playerParts = null) {
  const foreign = partList(Array.from({ length: 8 }, (_, index) => `第一季${index + 1}`), 3, true);
  foreign.root.hidden = true;
  foreign.root.style.display = "none";
  const rows = Array.from({ length: 11 }, (_, index) => {
    const bvid = index === 0 ? FIRST_BVID : index === 10 ? CURRENT_BVID : `BVUGCITEM${index + 1}`;
    const title = `『碧蓝之海 第三季』第${index + 1}话`;
    const header = element(`simple-base-item head${index === 10 ? " active" : ""}`, {},
      [element("title", { title }, [], title)]);
    return element("pod-item video-pod__item simple", {
      "data-key": bvid,
      ...(index === 10 ? { "data-scrolled": "true" } : {}),
    }, [header, ...(index === 0 ? [foreign.root] : []), ...(index === 10 && currentParts ? [currentParts.root] : [])]);
  });
  const root = element("video-pod", {}, [element("video-pod__list section", {}, rows)]);
  return { document: element("document", {}, [root, ...(playerParts ? [playerParts.root] : [])]), rows, foreign };
}

function linkedVideoPod(titles, hrefs, activeIndex) {
  const links = hrefs.map(href => href ? { href } : {});
  const rows = titles.map((title, index) => element("video-pod__item simple", links[index], [
    element(`simple-base-item${index === activeIndex ? " active" : ""}`, {}, [element("title", { title }, [], title)]),
  ]));
  const root = element("video-pod", {}, [element("video-pod__list", {}, rows)]);
  return { document: element("document", {}, [root]), rows, links };
}

const constants = [
  "EPISODE_PATTERNS", "EPISODE_NUMBER_SOURCE", "EPISODE_MARKER_SOURCE", "EPISODE_RANGE_MARKER_SOURCE",
  "LABELED_EPISODE_RANGE_SOURCE", "COMMON_RESOLUTIONS", "NON_MAIN_EPISODE_PATTERN", "NON_MAIN_KEYWORD_PATTERN",
  "MIN_COLLECTION_PARSED_PARTS", "MAX_COLLECTION_SEGMENTS", "COLLECTION_PART_ROWS_CACHE_MS",
];
const functions = [
  "getBvIdFromUrl", "getCurrentPartNoFromUrl", "getArchivePartCount", "getVideoPartListNodes", "getVideoPartNodeHref", "getVideoPartNodeBvid", "isActiveVideoPartNode",
  "isVideoCollectionSelectionAheadOfRoute", "isCurrentVideoLabel", "getActiveEpisodeText", "getActiveEpisodeNodeText", "isVisible",
  "getVideoPartNodeTitle", "getCurrentVideoPartContext", "getLongVideoPartCacheKey", "getCollectionPartRows", "getQualifiedCollectionPartRows",
  "getCurrentCollectionLayoutContext", "getCurrentCollectionPartContext", "parseCollectionPartTitle",
  "parseBareCollectionEpisodeTitle", "parseChineseNumber", "parseCollectionFragment", "parseLongVideoPartTitle",
  "normalizeTitleText", "isNonMainEpisodeTitle", "isOfficialBangumiExtraTitle", "isPromotionOrClipTitle", "stripTrailingDurationText", "getCollectionLogicalEpisodeCount",
  "isCollectionRangeMappingEligible", "isOrdinaryEpisodeCollectionForTotal", "isCurrentOrdinaryEpisodeCollection",
  "normalizeBindingEpisodeTotal", "getDeclaredTotalEpisodeCount", "getStoredSubjectDeclaredTotalEpisodeCount", "getCollectionMappingRules",
  "getCollectionMappingResolution", "getCollectionMappingRule", "getCollectionMappedEpisodeNo",
  "detectCurrentEpisodeNo", "detectEpisodeNo", "isTotalEpisodeCountMatch", "isEpisodeRangeMatch",
  "hasEpisodeRangeMarker", "normalizeEpisodeSeparators", "isSeasonMarker", "hasMultipleEpisodeLabels", "isCommonResolutionNumber", "getCurrentVideoPartEpisodeNo",
  "formatCollectionTargetEpisodeLabel", "formatCollectionSourceRange", "formatCollectionTargetRange",
  "renderCollectionMappingHint",
];

function setup(source, document, { titles = [CURRENT_TITLE], urlPart = null, legacyMapping = false } = {}) {
  const href = `https://www.bilibili.com/video/${CURRENT_BVID}/${urlPart == null ? "" : `?p=${urlPart}`}`;
  const initial = {
    bvid: CURRENT_BVID,
    p: urlPart || 1,
    videoData: {
      bvid: CURRENT_BVID,
      videos: titles.length,
      pages: titles.map((part, index) => ({ page: index + 1, cid: 41896379615 + index, part })),
    },
  };
  const api = {
    URL,
    document,
    location: { href, pathname: `/video/${CURRENT_BVID}/` },
    getPageInitialState: () => initial,
    getPageTitle: () => CURRENT_TITLE,
    getCurrentDirectBindingSubjectId: () => 999,
    getOfficialBangumiProgressEpisodeNo: () => null,
    getOfficialBangumiProgress: () => null,
    formatEpisodeSort: (value) => String(value),
    escapeHtml: (value) => String(value),
    state: {
      subjectId: 999,
      subject: { id: 999, total_episodes: 12 },
      bindingSubjects: {},
      currentEpisodeNumberSource: "",
      collectionMappings: legacyMapping ? { [CURRENT_BVID.toUpperCase()]: [{
        id: "season:3:1-12", seasonKey: "season:3", sourceStart: 1, sourceEnd: 12, targetStart: 1,
        subjectId: 999, segmentCount: 1, autoProgress: true,
      }] } : {},
    },
  };
  loadParsingFixture(source, functions, api, constants);
  const vm = require("node:vm");
  vm.runInContext(extractFunction(source, "buildCollectionRangeBindingProposal", { async: true }), api);
  return api;
}

for (const [label, path] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(path);

  function aiFixture(titles, urlPart, document) {
    const api = setup(source, document, { titles, urlPart });
    loadParsingFixture(source, ["collectAiTitleFields", "getStaleVideoCaption", "normalizeBindingToken", "getAiSelectedVideo", "getAiPartEpisodeHint",
      "getAiPagePartTitle", "getAiCollectionUploads", "collectPublicCollectionUploads"], api, []);
    Object.assign(api, {
      getPageTitle: () => titles[urlPart - 1], getSeriesTitle: () => "", getBilibiliCollectionTitle: () => "",
      isOfficialBangumiPage: () => false,
    });
    return api;
  }

  test(label + ": a mixed archive waits for the current BV's own menu instead of trusting the H1", () => {
    const titles = ["第3话", "第4话"];
    const links = titles.map((_, i) => "/video/" + CURRENT_BVID + "/?p=" + (i + 1));
    const api = aiFixture(titles, 1, element("document"));
    const read = api.getPageInitialState;
    api.getPageInitialState = () => ({ archiveConflict: true });
    api.getPageTitle = () => "作品 第1话";
    api.state.routeSelectionKey = "/VIDEO/" + CURRENT_BVID.toUpperCase() + ":p1";
    for (const rows of [[], [partList(titles).root]]) {
      api.document = element("document", {}, rows);
      assert.equal(api.isVideoCollectionSelectionAheadOfRoute(), false);
      assert.equal(api.isVideoCollectionSelectionAheadOfRoute({ requireArchive: true }), true);
      assert.equal(api.detectCurrentEpisodeNo(api.getPageTitle()), null);
      assert.equal(api.collectAiTitleFields().partTitle, "");
    }
    api.document = element("document", {}, [partList(titles, 0, false, links).root]);
    assert.equal(api.isVideoCollectionSelectionAheadOfRoute({ requireArchive: true }), false);
    assert.equal(api.detectCurrentEpisodeNo(api.getPageTitle()), 3);
    assert.equal(api.collectAiTitleFields().partTitle, "第3话");
    api.getPageInitialState = read;
    api.document = element("document", {}, [partList(titles).root]);
    assert.equal(api.detectCurrentEpisodeNo(api.getPageTitle()), 3);
    api.document = element("document");
    Object.assign(read().videoData, { videos: 1, pages: [] });
    assert.equal(api.detectCurrentEpisodeNo(api.getPageTitle()), 1);
  });

  test(label + ": legacy episode labels stay with the upload that supplied them until updated", () => {
    const attrs = {};
    const title = "旧作 第2集";
    const node = element("video-episode-card__info-playing", {}, [], title);
    const doc = element("document", {}, [element("video-episode-card", attrs, [node])]);
    const api = aiFixture(["旧作"], 1, doc);
    const read = () => [api.getActiveEpisodeText(), api.collectAiTitleFields().selectedVideo];
    assert.deepEqual(read(), [title, title]);
    api.location = new URL("https://www.bilibili.com/video/" + FIRST_BVID);
    api.getPageTitle = () => "新作";
    assert.deepEqual(read(), ["", ""]);
    attrs["data-bvid"] = CURRENT_BVID;
    assert.deepEqual(read(), ["", ""]);
    attrs["data-bvid"] = FIRST_BVID;
    assert.deepEqual(read(), [title, title], "an explicit match permits the same label");
    delete attrs["data-bvid"];
    api.location = new URL("https://www.bilibili.com/video/" + CURRENT_BVID);
    assert.deepEqual(read(), ["", ""]);
  });

  test(label + ": updating a player clock alone does not give the next upload ownership of its episode label", () => {
    const title = "旧作 第2集";
    const node = element("video-episode-card__info-playing", {}, [element("title", {}, [], title), element("clock", {}, [], "02:00")]);
    const api = aiFixture(["旧作"], 1, element("document", {}, [node]));
    const read = () => [api.getActiveEpisodeText(), api.collectAiTitleFields().selectedVideo];
    assert.deepEqual(read(), [title, title]);
    api.location = new URL("https://www.bilibili.com/video/" + FIRST_BVID);
    node.children[1] = element("clock", {}, [], "01:59");
    assert.deepEqual(read(), ["", ""]);
    node.children[0] = element("title", {}, [], "新作 第1集");
    assert.deepEqual(read(), ["新作 第1集", "新作 第1集"]);
  });

  test(label + ": a reused secondary title cannot replace the new video's missing H1", () => {
    for (const name of ["tit", "media-title"]) {
      const node = element(name, {}, [], "旧作 第2集");
      const doc = element("document", {}, [node]);
      const api = aiFixture(["旧作"], 1, doc);
      loadParsingFixture(source, ["getPageTitle", "rememberVideoLabels", "getElementTitleText"], api, []);
      api.rememberVideoLabels(CURRENT_BVID);
      api.location = new URL("https://www.bilibili.com/video/" + FIRST_BVID);
      api.getConfirmedArchiveTitle = () => "";
      api.getCurrentRouteSelectionKey = () => "/VIDEO/" + FIRST_BVID.toUpperCase() + ":p1";
      doc.title = "新作 待确认";
      assert.equal(api.getPageTitle(), "新作 待确认");
      doc.children[0] = element(name, {}, [], "新作 第1集");
      assert.equal(api.getPageTitle(), "新作 第1集");
    }
  });

  test(label + ": AI omits a stale tab caption but preserves an independent current title or subtitle", () => {
    const titles = ["新作 01", "新作 02"];
    const { document } = ugcFixture(partList(titles, 0));
    const api = aiFixture(titles, 1, document);
    api.state.previousVideoHeadings = ["中间作品", "旧作第3集"];
    for (const title of ["旧作 第3集", "(3) 旧作 第3集_哔哩哔哩_bilibili", "（99+） 旧作 第3集", "中间作品"]) {
      document.title = title;
      const fields = api.collectAiTitleFields();
      assert.equal(fields.pageTitle, "");
      assert.equal(fields.videoTitle, titles[0]);
    }
    for (const title of ["新作 01_哔哩哔哩_bilibili", "新作 第3集", "第一话 重逢", "旧作 第3集 后日谈"]) {
      document.title = title;
      assert.equal(api.collectAiTitleFields().pageTitle, title);
    }
    api.state.previousVideoHeadings = ["新作01"];
    for (const count of ["(1)", "（5）", "(99+)"]) {
      document.title = count + " 新作 01_哔哩哔哩_bilibili";
      assert.equal(api.collectAiTitleFields().pageTitle, "新作 01_哔哩哔哩_bilibili");
    }
    for (const title of ["(12) 另一标题", "(12) 新作 01 后日谈", "(1) 新作 01_作品副标题"]) {
      document.title = title;
      assert.equal(api.collectAiTitleFields().pageTitle, title);
    }
    api.getPageTitle = () => "(12) 新作 01";
    document.title = "(12) 新作 01_哔哩哔哩_bilibili";
    assert.equal(api.collectAiTitleFields().pageTitle, document.title);
  });

  test(label + ": an unselected sidebar for the old archive cannot supply a conflicting series to AI", () => {
    const titles = ["剧集 01"];
    for (const mode of ["old", "unknown", "current", "selected", "unscoped", "initial"]) {
      const header = element("", { href: "/channel/collectiondetail?sid=1" }, [], "侧栏第三季");
      header.tagName = "A";
      const current = mode === "current" || mode === "selected";
      const row = element("video-pod__item", { "data-key": current ? CURRENT_BVID : FIRST_BVID }, [
        element("simple-base-item normal" + (mode === "selected" ? " active" : "")),
      ]);
      const menu = element("video-pod", {}, [
        element("video-pod__header", {}, [header]),
        element("video-pod__list", {}, mode === "unscoped" ? [] : [row]),
      ]);
      const doc = element("", {}, [menu]);
      const api = aiFixture(titles, 1, doc);
      api.getElementTitleText = el => el.textContent;
      loadParsingFixture(source, ["getBilibiliCollectionTitle", "isBilibiliCollectionArchiveTitle"], api, []);
      api.cleanTitle = title => title;
      if (mode !== "initial") api.state.previousVideoHeadings = ["旧作"];
      if (["old", "current", "selected"].includes(mode)) api.getPageInitialState().videoData.ugc_season = { title: "新作第二季" };
      const expected = mode === "unknown" ? "" : ["old", "current"].includes(mode) ? "新作第二季" : "侧栏第三季";
      assert.equal(api.collectAiTitleFields().collectionTitle, expected, mode);
      assert.equal(api.getBilibiliCollectionTitle(), expected, mode);
    }
  });

  test(label + ": AI gets a bounded ordered window of the selected BV, including reversed menus", () => {
    const titles = Array.from({ length: 12 }, (_, i) => "(" + (i + 1) + ")").concat("(周更)");
    const links = titles.map((_, i) => "/video/" + CURRENT_BVID + "/?p=" + (i + 1));
    for (const [p, numbers] of [[1, [2, 3]], [3, [1, 2, 4, 5]], [12, [10, 11, 13]], [13, [11, 12]]]) {
      const nested = ugcFixture(partList(titles, p - 1, true));
      const reversed = linkedVideoPod([...titles].reverse(), [...links].reverse(), titles.length - p);
      for (const { document } of [nested, reversed]) {
        const api = aiFixture(titles, p, document);
        // A complete, live menu takes precedence over stale initial titles.
        api.getPageInitialState().videoData.pages.forEach(row => { row.part = "stale"; });
        const fields = api.collectAiTitleFields();
        assert.equal(fields.partNumber, p);
        assert.equal(fields.partTitle, titles[p - 1]);
        assert.deepEqual(JSON.parse(JSON.stringify(fields.nearbyParts)),
          numbers.map(n => ({ partNumber: n, partTitle: titles[n - 1] })));
        if (p === 3) assert.equal(api.getAiPartEpisodeHint(fields), 3);
        if (p === 13) assert.equal(api.getAiPartEpisodeHint(fields), null);
      }
    }
  });

  test(label + ": a collection's outer upload labels stay separate from the selected archive and nested P labels", () => {
    const titles = Array.from({ length: 12 }, (_, i) => "(" + (i + 1) + ")");
    const { document, rows } = ugcFixture(partList(titles, 2, true));
    const api = aiFixture(titles, 3, document);
    const fields = api.collectAiTitleFields();
    assert.equal(fields.partTitle, "(3)");
    assert.deepEqual(JSON.parse(JSON.stringify(fields.collectionUploads)), {
      currentTitle: CURRENT_TITLE, otherTitles: ["『碧蓝之海 第三季』第1话"], currentPartCount: 12,
    });
    assert.deepEqual(Array.from(fields.nearbyParts, r => r.partTitle), ["(1)", "(2)", "(4)", "(5)"]);
    // An independently mounted list cannot provide titles for this archive.
    rows[10].children[0].className = "simple-base-item head";
    rows[0].children[0].className = "simple-base-item head active";
    assert.equal(api.collectAiTitleFields().collectionUploads, undefined);
  });

  test(label + ": same-upload P links cannot turn a different P into a collection heading", () => {
    const titles = ["先行预告 PV", "第2集"];
    const links = titles.map((_, i) => "/video/" + CURRENT_BVID + "/?p=" + (i + 1));
    for (const legacy of [false, true]) for (const selected of legacy ? [0, 1] : [1]) {
      for (const style of ["normal", "plain", "reversed"]) {
        const pod = linkedVideoPod(titles, links, selected);
        if (style !== "plain") for (const row of pod.rows) row.children[0].className += " normal";
        if (style === "reversed") pod.rows.reverse();
        const api = aiFixture(titles, 2, pod.document);
        api.getPageTitle = () => "测试动画";
        const video = api.getPageInitialState().videoData;
        if (legacy) {
          api.location = new URL("https://www.bilibili.com/video/av123/?p=2");
          loadParsingFixture(source, ["getCurrentAvEpisodePart"], api, []);
          video.aid = 123;
        }
        const pages = video.pages;
        delete video.pages;
        for (const preloaded of [false, true]) {
          if (preloaded && label === "userscript") video.pages = pages;
          if (preloaded && label === "extension") video.partTitles = { 1: titles[0], 2: titles[1] };
          assert.equal(api.isVideoCollectionSelectionAheadOfRoute({ requireArchive: true }), false);
          const fields = api.collectAiTitleFields();
          assert.equal(fields.partNumber, 2);
          assert.equal(fields.partTitle, preloaded || selected ? titles[1] : "");
          assert.equal(fields.nearbyParts[0].partTitle, titles[0]);
          assert.equal(fields.collectionUploads, undefined, style);
          assert.notEqual(fields.selectedVideo, titles[0]);
        }
      }
    }
  });

  test(label + ": a partially mounted P link is not a directory, while another BV still is", () => {
    const titles = ["先行预告 PV", "第2集"];
    const link = "/video/" + CURRENT_BVID + "/?p=1";
    for (const legacy of [false, true]) {
      const pod = linkedVideoPod([titles[0]], [link], 0);
      pod.rows[0].children[0].className += " normal";
      const api = aiFixture(titles, 2, pod.document);
      if (legacy) {
        api.location = new URL("https://www.bilibili.com/video/av123/?p=2");
        api.getPageInitialState().videoData.aid = 123;
        loadParsingFixture(source, ["getCurrentAvEpisodePart"], api, []);
      }
      const partial = api.collectAiTitleFields();
      assert.equal(partial.partTitle, titles[1]);
      assert.equal(partial.collectionUploads, undefined);
      assert.equal(partial.selectedVideo, "");
      const directory = linkedVideoPod(["本篇", "续集"], [link, "/video/" + FIRST_BVID + "/"], 0);
      for (const row of directory.rows) row.children[0].className += " normal";
      api.document = directory.document;
      assert.deepEqual(JSON.parse(JSON.stringify(api.collectAiTitleFields().collectionUploads)), {
        currentTitle: "本篇", otherTitles: ["续集"], currentPartCount: 2,
      });
    }
  });

  test(label + ": linked parts beside another upload keep the directory separate from the first P", () => {
    const base = "/video/" + CURRENT_BVID + "/";
    const titles = ["先行预告 PV", "第2集"];
    for (const legacy of [false, true]) for (const head of ["", "真实目录名"]) {
      const pod = linkedVideoPod([...titles, "续作", ...(head ? [head] : [])],
        [base + "?p=1", base + "?p=2", "/video/" + FIRST_BVID + "/", ...(head ? [base] : [])], 1);
      for (const row of pod.rows) row.children[0].className += " normal";
      if (head) pod.rows.at(-1).children[0].className = "simple-base-item head";
      const api = aiFixture(titles, 2, pod.document);
      api.getPageTitle = () => "本篇合集";
      if (legacy) {
        api.location = new URL("https://www.bilibili.com/video/av123/?p=2");
        api.getPageInitialState().videoData.aid = 123;
        loadParsingFixture(source, ["getCurrentAvEpisodePart"], api, []);
      }
      const fields = api.collectAiTitleFields();
      assert.equal(fields.partTitle, titles[1]);
      assert.equal(fields.nearbyParts[0].partTitle, titles[0]);
      assert.deepEqual(JSON.parse(JSON.stringify(fields.collectionUploads)), {
        currentTitle: head || "本篇合集", otherTitles: ["续作"], currentPartCount: 2,
      });
    }
  });

  test(label + ": a real upload heading takes precedence over a single linked P in either order", () => {
    const base = "/video/" + CURRENT_BVID + "/";
    const titles = ["预告", "第2集", "完结"];
    for (const first of [true, false]) {
      const pod = linkedVideoPod(first ? ["本篇", "预告", "续作"] : ["预告", "本篇", "续作"],
        [base, base, "/video/" + FIRST_BVID + "/"], first ? 1 : 0);
      for (const row of pod.rows) row.children[0].className += " normal";
      pod.rows[first ? 0 : 1].children[0].className = "simple-base-item head";
      const fields = aiFixture(titles, 2, pod.document).collectAiTitleFields();
      assert.equal(fields.partTitle, titles[1]);
      assert.equal(fields.collectionUploads.currentTitle, "本篇");
      assert.deepEqual([...fields.collectionUploads.otherTitles], ["续作"]);
    }
  });

  test(label + ": an incomplete P menu with a bare P1 link does not label P2 as its trailer", () => {
    const base = "/video/" + CURRENT_BVID + "/";
    const titles = ["先行预告 PV", "第2集", "第3集"];
    const pod = linkedVideoPod([titles[0], titles[2]], [base, base + "?p=3"], 0);
    pod.rows[0].children[0].className += " normal";
    const api = aiFixture(titles, 2, pod.document);
    const fields = api.collectAiTitleFields();
    assert.equal(fields.partTitle, titles[1]);
    assert.equal(fields.collectionUploads, undefined);
    assert.equal(fields.selectedVideo, "");
  });

  test(label + ": a lone linked P title is AI evidence only for the explicit active selection", () => {
    const titles = ["先行预告 PV", "第2集"];
    const link = "/video/" + CURRENT_BVID + "/?p=2";
    for (const legacy of [false, true]) {
      const pod = linkedVideoPod([titles[1]], [link], 0);
      const api = aiFixture(titles, 2, pod.document);
      api.getPageTitle = () => "测试动画";
      const video = api.getPageInitialState().videoData;
      delete video.pages;
      if (legacy) {
        api.location = new URL("https://www.bilibili.com/video/av123/?p=2");
        video.aid = 123;
        loadParsingFixture(source, ["getCurrentAvEpisodePart"], api, []);
      }
      const current = () => api.collectAiTitleFields().partTitle;
      assert.equal(current(), titles[1]);
      assert.ok(!(legacy ? api.getCurrentAvEpisodePart() : api.getCurrentVideoPartContext())?.title);
      for (const other of [link.replace("p=2", "p=1"), link + "&p=1", link.replace(CURRENT_BVID, FIRST_BVID),
        "https://example.invalid" + link, "?p=2"]) {
        pod.links[0].href = other;
        assert.equal(current(), "", other);
      }
      pod.links[0].href = link;
      const active = pod.rows[0].children[0];
      active.className = "simple-base-item";
      assert.equal(current(), "");
      active.className = "simple-base-item head active";
      assert.equal(current(), "", "a directory heading is not the playing P");
      active.className = "simple-base-item active";
      video.partTitles = { 2: "预载第2集" };
      assert.equal(current(), "预载第2集");
      delete video.partTitles;
      api.document = linkedVideoPod(titles, [link, link], 0).document;
      assert.equal(current(), "", "ambiguous links must not choose the first row");
      api.document = linkedVideoPod(titles, [link.replace("p=2", "p=1"), link], 1).document;
      assert.equal(current(), titles[1]);
    }
  });

  test(label + ": AV keeps one active linked P title throughout a progressive menu load", () => {
    const base = "/video/" + CURRENT_BVID + "/";
    const titles = ["先行预告 PV", "第2集", "第3集"];
    const menu = (parts) => linkedVideoPod(parts.map(i => titles[i - 1]),
      parts.map(i => i === 1 ? base : base + "?p=" + i), parts.indexOf(2));
    const api = aiFixture(titles, 2, menu([2]).document);
    api.location = new URL("https://www.bilibili.com/video/av123/?p=2");
    const video = api.getPageInitialState().videoData;
    video.aid = 123;
    delete video.pages;
    loadParsingFixture(source, ["getCurrentAvEpisodePart"], api, []);
    const title = () => api.collectAiTitleFields().partTitle;
    for (const parts of [[2], [1, 2], [3, 2], [2, 1], [1, 2, 3]]) {
      api.document = menu(parts).document;
      assert.equal(title(), titles[1]);
      assert.equal(!!api.getCurrentAvEpisodePart(), parts.length === 3, "partial menus cannot establish progress");
    }
    const two = menu([1, 2]);
    api.document = two.document;
    two.rows[0].children[0].className += " active";
    assert.equal(title(), "", "two active rows cannot establish the current P");
    video.partTitles = { 2: "预载第2集" };
    assert.equal(title(), "预载第2集");
  });

  test(label + ": a nested AV row cannot pose as its inactive outer heading", () => {
    const titles = ["先行预告 PV", "第2集"];
    for (const direct of [false, true]) {
      const menu = partList(titles, 0, true);
      const { document, rows } = ugcFixture(direct ? null : menu);
      const row = rows.at(-1);
      if (direct) {
        row.className += " multi-p";
        const sub = menu.rows[0].children[0];
        sub.parentElement = row;
        row.children.push(sub);
      }
      const api = aiFixture(titles, 2, document);
      api.location = new URL("https://www.bilibili.com/video/av123/?p=2");
      api.getPageInitialState().videoData.aid = 123;
      loadParsingFixture(source, ["getCurrentAvEpisodePart"], api, []);
      const head = row.children[0];
      head.className = "simple-base-item head";
      const fields = api.collectAiTitleFields();
      assert.equal(fields.collectionUploads, undefined);
      assert.equal(fields.selectedVideo, "");
      head.className += " active";
      const next = api.collectAiTitleFields();
      assert.equal(next.partTitle, titles[1]);
      assert.equal(next.nearbyParts[0].partTitle, titles[0]);
      assert.deepEqual(JSON.parse(JSON.stringify(next.collectionUploads)), {
        currentTitle: CURRENT_TITLE, otherTitles: ["『碧蓝之海 第三季』第1话"], currentPartCount: 2,
      });
    }
  });

  test(label + ": the outer directory cannot turn a URL P or partial page array into a declared total", () => {
    const titles = Array.from({ length: 12 }, (_, i) => "(" + (i + 1) + ")");
    const api = aiFixture(titles, 3, ugcFixture().document);
    const initial = api.getPageInitialState();
    for (const video of [{}, { pages: initial.videoData.pages.slice(0, 4) },
      { videos: 4, partTitles: { 3: "(3)", 4: "(4)" }, pageCountInferred: true }]) {
      initial.videoData = { bvid: CURRENT_BVID, ...video };
      const fields = api.collectAiTitleFields();
      assert.equal(fields.collectionUploads.currentTitle, CURRENT_TITLE);
      assert.equal(fields.collectionUploads.currentPartCount, undefined);
      assert.equal(fields.partNumber, 3);
      assert.equal(fields.currentPartCountInferred, true);
      assert.equal(fields.partTitle, video.pages || video.partTitles ? "(3)" : "");
    }
    initial.videoData = { bvid: CURRENT_BVID, videos: 12 };
    assert.equal(api.collectAiTitleFields().collectionUploads.currentPartCount, 12);
    initial.videoData = { bvid: CURRENT_BVID };
    api.document = ugcFixture(partList(titles, 2, true)).document;
    assert.equal(api.collectAiTitleFields().collectionUploads.currentPartCount, 12);
  });

  test(label + ": AI reads only public titles for the current BV, from full state or the worker snapshot", () => {
    const titles = ["01", "02", "03", "04"];
    const api = aiFixture(titles, 3, element("document"));
    const initial = api.getPageInitialState();
    const video = initial.videoData;
    const episodes = [
      { bvid: FIRST_BVID, title: "第2话", pages: [{ part: "foreign" }] },
      { bvid: CURRENT_BVID, title: "第1话" },
      { bvid: CURRENT_BVID, title: "重复投稿" },
      { bvid: "BV1bZNo6tErd", arc: { title: "第3话" } },
    ];
    video.ugc_season = { title: "合集", sections: [{ episodes }] };
    const expected = { currentTitle: "第1话", otherTitles: ["第2话", "第3话"] };
    const read = () => JSON.parse(JSON.stringify(api.collectAiTitleFields()));
    assert.deepEqual(read().collectionUploads, { ...expected, currentPartCount: 4 });
    initial.bvid = FIRST_BVID;
    assert.equal(read().collectionUploads, undefined);
    initial.bvid = CURRENT_BVID;
    video.ugc_season.sections = [];
    video.collectionUploads = { ...expected, secret: "not part of the request" };
    assert.deepEqual(read().collectionUploads, { ...expected, currentPartCount: 4 });
    video.bvid = FIRST_BVID;
    assert.equal(read().collectionUploads, undefined);
  });

  test(label + ": AI title hints require consecutive labels and never rely on the P index alone", () => {
    const read = titles => {
      const api = aiFixture(titles, 3, ugcFixture().document);
      const fields = api.collectAiTitleFields();
      return { api, fields, hint: api.getAiPartEpisodeHint(fields) };
    };
    const { api, fields, hint } = read(["(13)", "(14)", "(15)", "(16)", "(17)"]);
    assert.equal(fields.partTitle, "(15)");
    assert.equal(hint, 15);
    for (const titles of [["1", "2", "3"], ["1", "2", "3", "5", "6"], ["1", "2", "(周更)", "3", "4"]]) {
      assert.equal(read(titles).hint, null);
    }
    const initial = api.getPageInitialState();
    initial.videoData.pages[1].page = 1;
    assert.deepEqual(Array.from(api.collectAiTitleFields().nearbyParts, row => row.partNumber), [1, 4, 5]);
    initial.videoData.bvid = initial.bvid = FIRST_BVID;
    const switched = api.collectAiTitleFields();
    assert.equal(switched.nearbyParts, undefined);
    assert.equal(switched.partTitle, "");
  });

  function savedRangeFixture(count, total, autoProgress = true) {
    const titles = Array.from({ length: count }, (_, index) => "(" + (index + 1) + ")");
    const list = partList(titles, 2);
    const api = setup(source, element("document", {}, [list.root]), { titles, urlPart: 3 });
    loadParsingFixture(source, [
      "normalizeCollectionMappings", "normalizeCollectionMappingRule", "getCollectionBindingStartOptions",
      "reviseCollectionRangeBindingProposal", "renderCollectionBindingEditor", "formatEpisodeSort",
      "validateCollectionRangeBindingWrite", "sameCollectionMappingRule", "putCollectionMappingRule",
      "removeCollectionMappingRule", "getEpisodeSortValue", "getNormalEpisodes", "getEpisodeLabelLocalNo",
      "getCurrentNormalEpisode", "isCurrentCollectionPartAutoMarkEligible", "getCurrentBinding", "normalizeBindings",
    ], api, []);
    const { bvid } = api.getCurrentCollectionPartContext();
    const storage = { mappings: { [bvid]: [
      { seasonKey: "default", sourceStart: 1, sourceEnd: 1, targetStart: 1, subjectId: 888 },
      { seasonKey: "default", sourceStart: 3, sourceEnd: 6, targetStart: 1, subjectId: 999, autoProgress },
    ] } };
    Object.assign(api, {
      STORAGE: { collectionMappings: "mappings" }, readJsonValue: (key, fallback) => storage[key] || fallback,
      normalizeBindingSubjects: value => value, getCollectionPartDirectBindingSubjectId: () => null,
      getSubjectDeclaredTotalEpisodeCountForMapping: async () => total,
      getSubjectMainEpisodeInfoForMapping: async () => ({ episodeCount: total, hasEpisodeZero: false }),
    });
    api.state.subject.total_episodes = total;
    api.state.episodes = Array.from({ length: total }, (_, index) => ({ id: index + 100, sort: index + 1, type: 0 }));
    const reload = () => {
      api.state.subjectId = api.getCurrentBinding();
      api.state.currentEpisodeNo = api.detectCurrentEpisodeNo("测试动画 全集");
    };
    reload();
    return { api, bvid, storage, reload };
  }

  test(label + ": a saved offset still selects its target when the archive becomes ordinary", () => {
    // Originally six parts and a four-episode subject. The upload can shrink or the declared total can grow.
    for (const [count, total] of [[4, 4], [6, 6]]) {
      const { api } = savedRangeFixture(count, total);
      assert.match(api.renderCollectionMappingHint(), /当前：来源第3集 → Bangumi 第 01 集/);
      assert.equal(api.getCurrentNormalEpisode()?.sort, 1);
      assert.equal(api.getCurrentVideoPartEpisodeNo(), 1);
      assert.equal(api.state.currentEpisodeNumberSource, "ordinal");
      assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), true);
      api.state.currentEpisodeNo = 3;
      api.state.currentEpisodeNumberSource = "label";
      assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), false, "stale archive label");
    }
  });

  test(label + ": an ordinary archive cannot bypass a saved range's automatic progress setting", () => {
    const { api } = savedRangeFixture(4, 4, false);
    assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), false);
  });

  test(label + ": a partial numeric menu cannot bypass a saved episode offset", () => {
    const titles = ["1", "2", "3", "4", "5", "6"];
    for (const visible of [titles.slice(0, 2), ["1", "2", "", "", "", ""]]) {
      const list = partList(visible, 1);
      const api = setup(source, element("document", {}, [list.root]), { titles, urlPart: 2 });
      assert.equal(api.detectCurrentEpisodeNo("第2集"), 2, "ordinary uploads keep their known row");
      api.state.collectionMappings[CURRENT_BVID.toUpperCase()] = [{
        seasonKey: "default", sourceStart: 2, sourceEnd: 4, targetStart: 1, subjectId: 999, autoProgress: true,
      }];
      api.location = new URL("https://www.bilibili.com/video/" + CURRENT_BVID + "?p=1");
      assert.equal(api.detectCurrentEpisodeNo("第1集"), 1, "a rule for other episodes does not suspend P1");
      api.location.search = "?p=2";
      assert.equal(api.detectCurrentEpisodeNo("第2集"), null, "the two-row preview cannot authorize episode 2");
      const pending = api.getLongVideoPartCacheKey();
      api.document = element("document", {}, [partList(titles.slice(0, 4), 1).root]);
      assert.notEqual(api.getLongVideoPartCacheKey(), pending, "late rows trigger a fresh episode lookup");
      assert.equal(api.detectCurrentEpisodeNo("第2集"), 1, "enough context for the mapping even before P5 and P6");
      api.document = element("document", {}, [partList(["1", "2"], 1).root]);
      api.getPageInitialState().videoData.videos = 2;
      api.getPageInitialState().videoData.pages.length = 2;
      assert.equal(api.detectCurrentEpisodeNo("第2集"), 2, "an actual short archive keeps its ordinary P");
    }
  });

  test(label + ": non-episode rows cannot make a partial numeric offset look ready", () => {
    const titles = ["预告", "片尾", "1", "2", "3", "4"];
    const list = partList(titles.slice(0, 4), 3);
    const api = setup(source, element("document", {}, [list.root]), { titles, urlPart: 4 });
    api.state.collectionMappings[CURRENT_BVID.toUpperCase()] = [{
      seasonKey: "default", sourceStart: 2, sourceEnd: 4, targetStart: 1, subjectId: 999, autoProgress: true,
    }];
    assert.equal(api.detectCurrentEpisodeNo("第2集"), null);
    api.document = element("document", {}, [partList(titles, 3).root]);
    assert.equal(api.detectCurrentEpisodeNo("第2集"), 1);
  });

  test(label + ": adjusting a saved offset does not re-enable automatic progress", async () => {
    const { api } = savedRangeFixture(6, 4, false);
    const proposal = await api.buildCollectionRangeBindingProposal(999);
    assert.equal(api.reviseCollectionRangeBindingProposal(proposal, 2).rule.autoProgress, false);
  });

  test(label + ": reopening an unchanged offset keeps its confirmed tail if the P list shrinks", async () => {
    const { api, bvid, storage, reload } = savedRangeFixture(4, 6);
    const proposal = await api.buildCollectionRangeBindingProposal(999);
    assert.equal(proposal.rule.sourceEnd, 6, "keep the confirmed end, without extending to the new total");
    assert.match(api.renderCollectionBindingEditor(proposal), /已上传范围：未标季 第3-4集.*\n完整映射：未标季 第3-6集/);
    const moved = api.reviseCollectionRangeBindingProposal(proposal, 2);
    assert.equal(moved.rule.sourceEnd, 4, "a new start may only claim visible parts");
    const restored = api.reviseCollectionRangeBindingProposal(moved, 3);
    storage.mappings = api.state.collectionMappings;
    api.validateCollectionRangeBindingWrite(storage.mappings, restored);
    api.putCollectionMappingRule(storage.mappings, restored.rule);
    reload();
    assert.equal(api.getCollectionMappingRule().sourceEnd, 6);
    assert.equal(api.state.collectionMappings[bvid].length, 2);
  });

  test(label + ": an existing offset remains editable without affecting siblings or the archive fallback", async () => {
    const { api, bvid, storage, reload } = savedRangeFixture(6, 6);
    const mappings = api.state.collectionMappings;
    const sibling = mappings[bvid][0];
    const proposal = await api.buildCollectionRangeBindingProposal(999);
    assert.ok(proposal);
    const revised = api.reviseCollectionRangeBindingProposal(proposal, 2);
    assert.match(api.renderCollectionBindingEditor(revised), /当前播放：\(3\) → Bangumi 第 02 集/);
    api.validateCollectionRangeBindingWrite(mappings, revised);
    api.putCollectionMappingRule(mappings, revised.rule);
    storage.mappings = mappings;
    reload();
    assert.equal(api.getCurrentNormalEpisode()?.sort, 2);
    assert.deepEqual(api.state.collectionMappings[bvid][0], sibling);
    api.removeCollectionMappingRule(mappings, bvid, api.getCollectionMappingRule());
    reload();
    assert.equal(api.getCurrentNormalEpisode()?.sort, 3);
    assert.equal(api.state.currentEpisodeNumberSource, "label");
    assert.equal(await api.buildCollectionRangeBindingProposal(999), null);
    assert.deepEqual(Array.from(api.state.collectionMappings[bvid]), [sibling]);
  });

  test(`${label}: a single-P BV does not inherit UGC rows or another BV's hidden P list`, () => {
    const fixture = ugcFixture();
    const api = setup(source, fixture.document);
    assert.equal(fixture.document.querySelectorAll(".video-pod__list .video-pod__item").length, 11);
    assert.equal(fixture.document.querySelectorAll(".multi-p .page-list .page-item").length, 8);
    assert.equal(fixture.rows[10].classList.contains("active"), false);
    assert.ok(fixture.rows[10].querySelector(".simple-base-item.active"));
    assert.equal(api.getVideoPartListNodes().length, 0, "cross-BV UGC episodes are not this video's P list");
    assert.equal(api.getCurrentCollectionPartContext(), null);
  });

  test(`${label}: a stale UGC mapping cannot override the single-P video's episode 11 title`, async () => {
    const api = setup(source, ugcFixture().document, { legacyMapping: true });
    assert.equal(api.detectCurrentEpisodeNo(CURRENT_TITLE), 11);
    assert.equal(api.state.currentEpisodeNumberSource, "label");
    assert.equal(api.renderCollectionMappingHint(), "", "the unrelated saved rule must not be advertised as active");
    assert.equal(await api.buildCollectionRangeBindingProposal(999), null, "binding must stay out of the P-range editor");
  });

  test(`${label}: missing page-state counts still exclude cross-BV rows and hidden foreign P lists`, () => {
    const api = setup(source, ugcFixture().document, { legacyMapping: true });
    api.getPageInitialState = () => ({});
    assert.equal(api.getVideoPartListNodes().length, 0, "DOM ownership must work before page-state arrives");
    assert.equal(api.getCurrentCollectionPartContext(), null);
    assert.equal(api.detectCurrentEpisodeNo(CURRENT_TITLE), 11);
    assert.equal(api.renderCollectionMappingHint(), "");
    assert.equal(api.state.collectionMappings[CURRENT_BVID.toUpperCase()].length, 1,
      "ignoring an inapplicable old rule must not delete stored user data");
  });

  test(`${label}: a multi-P BV nested in UGC uses its own rows and nested active part`, () => {
    const titles = ["第一季1", "第一季2", "第一季3", "第一季4"];
    const own = partList(titles, 2, true);
    const fixture = ugcFixture(own);
    const api = setup(source, fixture.document, { titles });
    const actual = api.getVideoPartListNodes();
    assert.equal(actual.length, own.rows.length, "the preceding foreign BV's hidden 8P must be excluded");
    assert.ok(Array.from(actual).every((row, index) => row === own.rows[index]), "every returned P must belong to the current BV");
    const context = api.getCurrentVideoPartContext();
    assert.equal(context.partNo, 3);
    assert.equal(context.partCount, 4);
    assert.equal(context.title, titles[2]);
  });

  test(label + ": a UGC sidebar's selected P follows the same link order as recognition", () => {
    const titles = ["第3集", "第2集"];
    for (const order of [[2, 1], [1, 2]]) {
      const links = order.map(p => "/video/" + CURRENT_BVID + "/" + (p === 1 ? "" : "?p=" + p));
      for (const selected of [1, 2]) {
        const own = partList(order.map(p => titles[p - 1]), order.indexOf(selected), true, links);
        const fixture = ugcFixture(own);
        const api = setup(source, fixture.document, { titles, urlPart: 2 });
        assert.equal(api.getCurrentVideoPartContext().title, titles[1]);
        assert.equal(api.isVideoCollectionSelectionAheadOfRoute(), selected !== 2, order + " active P" + selected);
      }
    }
  });

  test(`${label}: an unowned player menu for another UGC archive cannot revive a stale mapping`, () => {
    for (const activeIndex of [-1, 2]) {
      const foreignPlayer = playerPartList(Array.from({ length: 8 }, (_, index) => `(${index + 1})`), activeIndex);
      const api = setup(source, ugcFixture(null, foreignPlayer).document, { legacyMapping: true });
      api.getPageInitialState = () => ({});
      assert.equal(api.getVideoPartListNodes().length, 0, "the player caches other UGC archives without BV ownership");
      assert.equal(api.getCurrentCollectionPartContext(), null);
      assert.equal(api.detectCurrentEpisodeNo(CURRENT_TITLE), 11);
      assert.equal(api.renderCollectionMappingHint(), "", "the sandbox's missing page-state must not produce an unmapped notice");
    }
  });

  test(`${label}: a current UGC archive's own P list wins over an unowned player menu`, () => {
    const titles = ["第一季1", "第一季2", "第一季3", "第一季4"];
    const own = partList(titles, 2, true);
    const foreignPlayer = playerPartList(Array.from({ length: 8 }, (_, index) => `(${index + 1})`), 1);
    const api = setup(source, ugcFixture(own, foreignPlayer).document, { titles });
    api.getPageInitialState = () => ({});
    const nodes = api.getVideoPartListNodes();
    assert.equal(nodes.length, 4);
    assert.ok(Array.from(nodes).every((node, index) => node === own.rows[index]));
    assert.equal(api.getCurrentCollectionPartContext().episodeNo, 3);
  });

  test(`${label}: a standalone player-only P list remains usable without page-state`, () => {
    const titles = ["第一季1", "第一季2", "第一季3", "第一季4"];
    const player = playerPartList(titles, 2);
    const api = setup(source, element("document", {}, [player.root]), { titles });
    api.getPageInitialState = () => ({});
    const nodes = api.getVideoPartListNodes();
    assert.equal(nodes.length, 4);
    assert.ok(Array.from(nodes).every((node, index) => node === player.rows[index]));
    assert.equal(api.getCurrentCollectionPartContext().episodeNo, 3);
  });

  test(label + ": a previous BV's unowned P rows cannot redirect a new single-video binding", () => {
    const titles = ["第一季 第1集", "第二季 第1集"];
    for (const list of [playerPartList(titles, 1, "", false), playerPartList(titles, -1), partList(titles, 1)]) {
      const api = setup(source, element("document", {}, [list.root]), { titles, urlPart: 2 });
      loadParsingFixture(source, ["getCurrentLongVideoPartBindingKey", "getBindingKeysForCurrentPage",
        "getDirectBindingKeysForCurrentPage"], api, []);
      Object.assign(api, {
        getOfficialBangumiSectionBindingKeys: () => [], getOfficialBangumiBaseBindingKeys: () => [],
        getStableBiliSubjectKey: api.getBvIdFromUrl, getTitleBindingKey: () => "",
      });
      const original = api.location;
      const partKey = "bili:" + CURRENT_BVID.toUpperCase() + ":p2";
      assert.deepEqual(Array.from(api.getBindingKeysForCurrentPage()), [partKey]);
      // The hosts discard an old page snapshot as soon as the new URL arrives.
      api.location = new URL("https://www.bilibili.com/video/" + FIRST_BVID + "/");
      api.getPageInitialState = () => ({});
      assert.deepEqual(Array.from(api.getBindingKeysForCurrentPage()), [FIRST_BVID, api.location.pathname]);
      assert.equal(api.getVideoPartListNodes().length, 0);
      assert.equal(api.detectCurrentEpisodeNo("另一部动画 第3集"), 3);
      api.location = original;
      assert.deepEqual(Array.from(api.getBindingKeysForCurrentPage()), [partKey]);
    }
  });

  test(label + ": new or recycled player rows can establish the next BV's P list without metadata", () => {
    const titles = ["第一季 第1集", "第二季 第1集"];
    for (const change of ["remount", "cid", "title", "owner"]) {
      const old = playerPartList(titles, 1, "", change !== "title");
      const api = setup(source, element("document", {}, [old.root]), { titles });
      api.getPageInitialState = () => ({});
      assert.equal(api.getCurrentVideoPartContext().seasonNo, 2);
      api.location = new URL("https://www.bilibili.com/video/" + FIRST_BVID + "/");
      assert.equal(api.getVideoPartListNodes().length, 0, change);
      if (change === "remount") api.document = element("document", {}, [old.root, playerPartList(titles, 1).root]);
      if (change === "owner") old.root.getAttribute = name => name === "data-bvid" ? FIRST_BVID : null;
      if (change === "cid") old.rows.forEach((row, index) => {
        row.getAttribute = name => name === "data-cid" ? String(101 + index) : null;
      });
      if (change === "title") old.rows.forEach((row, index) => {
        row.children.push(element("title", { title: "S3E" + (index + 1) }, [], "S3E" + (index + 1)));
      });
      assert.equal(api.getVideoPartListNodes().length, 2, change);
      assert.equal(api.getCurrentVideoPartContext().seasonNo, change === "title" ? 3 : 2, change);
    }
  });

  for (const [kind, makeList] of [["player", playerPartList], ["sidebar", partList]]) {
    test(label + ": a rejected " + kind + " menu cannot supply a missing episode label on the next BV", () => {
      const titles = ["第1集", "第2集"];
      const list = makeList(titles, 1);
      const api = setup(source, element("document", {}, [list.root]), { titles });
      assert.equal(api.getActiveEpisodeText(), titles[1], "a valid active row works without a URL P");
      assert.equal(api.getVideoPartListNodes().length, 2);
      api.location = new URL("https://www.bilibili.com/video/" + FIRST_BVID + "/");
      for (const initial of [{}, { videoData: { bvid: FIRST_BVID, videos: 1 } }]) {
        api.getPageInitialState = () => initial;
        assert.equal(api.getVideoPartListNodes().length, 0);
        assert.equal(api.getActiveEpisodeText(), "");
        assert.equal(api.detectCurrentEpisodeNo("另一部动画"), null);
      }
    });
  }

  test(label + ": a fallback EP number cannot override a trailer label in the same entry", () => {
    const number = "第2集", trailer = "第2集 预告片";
    for (const mode of ["text", "title", "aria", "wrapper", "hidden", "other", "subtitle"]) {
      const wrapper = mode === "wrapper";
      const hidden = mode === "hidden";
      const attrs = { href: "/bangumi/play/ep222" };
      if (mode === "title" || wrapper) attrs.title = trailer;
      if (mode === "aria") attrs["aria-label"] = trailer;
      if (mode === "text" || hidden) attrs.title = number;
      const label = mode === "text" || hidden ? trailer : mode === "subtitle" ? "第2集 幕后的黑手" : number;
      const row = element(hidden ? "bpx-player-ctrl-eplist-menu-item bpx-state-active" : wrapper ? "" : "active",
        attrs, [element(wrapper ? "active" : "title", {}, [], label)]);
      row.tagName = "A";
      row.hidden = hidden;
      const other = element("active", { href: "/bangumi/play/ep2223" }, [], "第3集 预告片");
      other.tagName = "A";
      const menu = element("ep-list", { title: "预告片" }, [other, row]);
      const api = setup(source, element("document", {}, [menu]));
      api.location = new URL("https://www.bilibili.com/bangumi/play/ep222");
      api.state.routeSelectionKey = api.location.pathname;
      api.isOfficialBangumiPage = () => true;
      const main = mode === "other" || mode === "subtitle";
      assert.equal(api.getActiveEpisodeText(undefined, true), main ? label : "", mode);
      assert.equal(api.detectCurrentEpisodeNo("测试动画"), main ? 2 : null, mode);
    }
  });

  test(label + ": active UGC headings identify only their own BV and official episode menus remain usable", () => {
    const current = setup(source, ugcFixture().document);
    assert.equal(current.detectCurrentEpisodeNo("动画合集"), 11);
    const titles = ["第1集", "第2集"];
    const links = [FIRST_BVID, CURRENT_BVID].map(bvid => "/video/" + bvid + "/");
    for (const index of [0, 1]) {
      const api = setup(source, linkedVideoPod(titles, links, index).document);
      assert.equal(api.detectCurrentEpisodeNo("动画合集"), index ? 2 : null);
    }
    for (const title of [titles[1], "第2集 EDEN", "第2集 幕后的黑手"]) {
      const player = playerPartList([titles[0], title], 1);
      const official = setup(source, element("document", {}, [player.root]));
      official.location = new URL("https://www.bilibili.com/bangumi/play/ep101");
      assert.equal(official.getActiveEpisodeText(), title);
    }
  });

  test(`${label}: a player P menu with explicit current BV ownership remains usable in UGC`, () => {
    const titles = ["第一季1", "第一季2", "第一季3", "第一季4"];
    const player = playerPartList(titles, 2, CURRENT_BVID);
    const api = setup(source, ugcFixture(null, player).document, { titles });
    api.getPageInitialState = () => ({});
    const nodes = api.getVideoPartListNodes();
    assert.equal(nodes.length, 4);
    assert.ok(Array.from(nodes).every((node, index) => node === player.rows[index]));
    assert.equal(api.getCurrentCollectionPartContext().episodeNo, 3);
  });

  test(`${label}: a stale single-P snapshot cannot suppress a new BV's real multi-P group`, () => {
    const titles = ["第一季1", "第一季2", "第一季3", "第一季4"];
    const own = partList(titles, 2, true);
    const api = setup(source, ugcFixture(own).document, { titles });
    for (const initial of [{}, { bvid: FIRST_BVID, videoData: {
      bvid: FIRST_BVID, videos: 1, pages: [{ page: 1, part: "另一个视频" }],
    } }]) {
      api.getPageInitialState = () => initial;
      const actual = api.getVideoPartListNodes();
      assert.equal(actual.length, 4);
      assert.ok(Array.from(actual).every((row, index) => row === own.rows[index]));
      assert.equal(api.getCurrentVideoPartContext().partNo, 3);
    }
  });

  test(label + ": labeled EP0 runs require alignment before P2 can resolve to the second main episode", () => {
    for (const titles of [
      ["第0集", "第1集", "第2集", "第3集"],
      ["EP00", "EP01", "EP02", "EP03"],
      ["第零话", "第一话", "第二话", "第三话"],
      ["ＥＰ００", "(1)", "第２話", "＃０３"],
    ]) {
      const list = partList(titles, 1);
      const api = setup(source, element("document", {}, [list.root]), { titles, urlPart: 2 });
      const context = api.getCurrentCollectionPartContext();
      assert.equal(context.groupStart, 0, titles.join(", "));
      assert.equal(context.episodeNo, 1);
      assert.equal(api.isCurrentOrdinaryEpisodeCollection(context), false);
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), null);
      api.state.collectionMappings[context.bvid] = [{
        seasonKey: "default", sourceStart: 0, sourceEnd: 3, targetStart: 1, subjectId: 999,
      }];
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), 2);
      assert.equal(api.state.currentEpisodeNumberSource, "ordinal");
    }
  });

  test(label + ": a missing BV part menu cannot turn the archive title into a watch target", () => {
    for (const urlPart of [null, 1, 2]) {
      const titles = ["第3集", "第2集"];
      const api = setup(source, element("document"), { titles, urlPart });
      const data = api.getPageInitialState().videoData;
      const heading = "测试动画 第1集";
      assert.equal(api.detectCurrentEpisodeNo(heading), null);
      delete data.pages;
      assert.equal(api.detectCurrentEpisodeNo(heading), null, "the current BV declares two videos");
      data.bvid = FIRST_BVID;
      assert.equal(api.detectCurrentEpisodeNo(heading), urlPart === 2 ? null : 1, "ignore stale archive metadata");
      data.bvid = CURRENT_BVID;
      api.document = element("document", {}, [partList(titles, (urlPart || 1) - 1).root]);
      assert.equal(api.detectCurrentEpisodeNo(heading), urlPart === 2 ? 2 : 3);
    }
  });

  test(label + ": alternate BV snapshots still distinguish an absent menu from a single upload", () => {
    const titles = ["第3集", "第2集"];
    const heading = "测试动画 第1集";
    for (const shape of ["videoInfo", "rootId", "pages"]) {
      const api = setup(source, element("document"), { titles });
      const initial = api.getPageInitialState();
      const data = initial.videoData;
      if (shape === "rootId") delete data.bvid;
      else {
        initial.videoInfo = data;
        delete initial.videoData;
      }
      if (shape === "pages") delete data.videos;
      assert.equal(api.detectCurrentEpisodeNo(heading), null, shape);
      api.document = element("document", {}, [partList(titles, 0).root]);
      assert.equal(api.detectCurrentEpisodeNo(heading), 3, shape);
      data.videos = 1;
      data.pages = data.pages.slice(0, 1);
      assert.equal(api.getVideoPartListNodes().length, 0, "a known single video ignores a stale menu");
      assert.equal(api.detectCurrentEpisodeNo(heading), 1);
      data.bvid = FIRST_BVID;
      assert.equal(api.getVideoPartListNodes().length, 2, "a foreign single video cannot suppress a real menu");
    }
  });

  test(label + ": an active placeholder is not an episode title but its real child label can arrive first", () => {
    const titles = ["加载中...", "第4集"];
    const parts = partList(titles, 0, true);
    const api = setup(source, element("document", {}, [parts.root]), { titles });
    assert.equal(api.detectCurrentEpisodeNo("动画 第1集"), null);
    const item = parts.rows[0].children[0];
    item.children.push(element("duration", {}, [], "11:52"));
    assert.equal(api.detectCurrentEpisodeNo("动画 第1集"), null, "adjacent cells need not have whitespace between them");
    item.children[0] = element("title", {}, [], "第3集 11:52");
    assert.equal(api.detectCurrentEpisodeNo("动画 第1集"), 3, "prefer the new text over a stale placeholder title");
    item.children[0] = element("title", {}, [], "Loading 第2集");
    assert.equal(api.detectCurrentEpisodeNo("动画 第1集"), 2, "keep real names that include Loading");
  });

  test(label + ": a linked P2 for this BV rules out an early single-page snapshot", () => {
    const heading = "测试动画 第1集";
    for (const nested of [false, true]) {
      const href = { href: "/video/" + CURRENT_BVID + "/?from=sidebar&p=02" };
      const anchor = element("simple-base-item", href, [], "第3集");
      anchor.tagName = "A";
      const first = element("video-pod__item active", { href: "/video/" + CURRENT_BVID }, [], "第2集");
      const second = nested ? element("video-pod__item", {}, [anchor]) : element("video-pod__item", href, [], "第3集");
      const doc = element("document", {}, [element("video-pod__list", {}, [first, second])]);
      const api = setup(source, doc);
      assert.equal(api.detectCurrentEpisodeNo(heading), null, "wait for the count to agree with the link");
      assert.equal(api.getCurrentVideoPartContext().partCount, 2);
      href.href = "/video/" + FIRST_BVID + "/?p=2";
      assert.equal(api.detectCurrentEpisodeNo(heading), 1, "another BV can have a P2");
      href.href = "/video/" + CURRENT_BVID + "/?p=1#?p=2";
      assert.equal(api.detectCurrentEpisodeNo(heading), 1, "ignore the fragment");
      href.href = "/video/" + CURRENT_BVID + "/?p=2";
      api.getPageInitialState().videoData.videos = 2;
      assert.equal(api.detectCurrentEpisodeNo(heading), 2, "the complete menu can identify P1");
    }
  });

  test(label + ": dedicated parts owned by this BV contradict an incomplete count even without links", () => {
    const heading = "测试动画 第1集";
    for (const urlPart of [null, 1]) {
      const titles = ["预告", "第2集"];
      const own = partList(titles, 0, true);
      const api = setup(source, ugcFixture(own).document, { urlPart });
      const data = api.getPageInitialState().videoData;
      for (const count of [1, undefined]) {
        data.videos = count;
        assert.equal(api.detectCurrentEpisodeNo(heading), null, "P1 is not the archive heading");
        assert.equal(api.getCurrentVideoPartContext().partCount, 2);
      }
      data.videos = 2;
      assert.equal(api.getCurrentVideoPartContext().title, "预告");
      assert.equal(api.detectCurrentEpisodeNo(heading), null);
      api.document = ugcFixture(partList(["第3集", "第2集"], 0, true)).document;
      assert.equal(api.detectCurrentEpisodeNo(heading), 3, "recover once the list and count agree");
      data.videos = 1;
      for (const other of [
        ugcFixture().document,
        ugcFixture(partList(["正片"], 0, true)).document,
        element("document", {}, [partList(titles).root]),
        ugcFixture(partList(titles, 0, true, ["", "/video/" + FIRST_BVID])).document,
      ]) {
        api.document = other;
        assert.equal(api.detectCurrentEpisodeNo(heading), 1, "do not count unowned or foreign rows");
      }
    }
  });

  test(label + ": wrapped rows contradict a stale count just like direct children", () => {
    const menu = partList(["预告", "第3集"], 0, true);
    const wrapper = element("list-items", {}, menu.rows.slice());
    wrapper.parentElement = menu.list;
    menu.list.children.splice(0, 2, wrapper);
    const api = setup(source, ugcFixture(menu).document, { urlPart: 1 });
    const data = api.getPageInitialState().videoData;
    data.videos = 1;
    assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), null);
    assert.equal(api.getCurrentVideoPartContext().partCount, 2);
    data.videos = 2;
    assert.equal(api.getCurrentVideoPartContext().title, "预告");
    assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), null);
  });

  test(label + ": a late unlinked P3 owned by this BV invalidates the old player list", () => {
    const titles = ["预告", "第2集", "第3集"];
    const player = playerPartList(["第1集", "第2集"], 0, CURRENT_BVID);
    const fixture = ugcFixture(partList(titles, 0, true), player);
    const api = setup(source, fixture.document, { titles: titles.slice(0, 2), urlPart: 1 });
    assert.equal(api.detectCurrentEpisodeNo("作品 第1集"), null, "the two-row player list is stale");
    api.getPageInitialState().videoData.videos = 3;
    assert.equal(api.getCurrentVideoPartContext().title, "预告");
  });

  test(label + ": a new same-BV P3 cannot revive a stale two-row player menu", () => {
    const titles = ["第1集", "第2集", "第3集"];
    for (const active of [-1, 1]) {
      const pod = linkedVideoPod(titles, titles.map((_, i) => "/video/" + CURRENT_BVID + "/?p=" + (i + 1)), active);
      const hidden = playerPartList(["第2集", "第1集"], 1, CURRENT_BVID);
      const api = setup(source, element("document", {}, [pod.document, hidden.root]), { titles: titles.slice(0, 2), urlPart: 2 });
      assert.equal(api.detectCurrentEpisodeNo("作品 第1集"), null, "the count is still for the old menu");
      api.getPageInitialState().videoData.videos = 3;
      assert.equal(api.detectCurrentEpisodeNo("作品 第1集"), 2, "the selected P can recover");
    }
  });

  test(label + ": an ordinary P switch cannot take its episode from the still-active adjacent row", () => {
    for (const titles of [["1", "2", "3", "4", "5"], ["第1集", "第2集", "第3集", "第4集", "第5集"]]) {
      for (const makeList of [partList, playerPartList]) {
        for (const active of [2, 3]) {
          const list = makeList(titles, active - 1);
          const api = setup(source, element("document", {}, [list.root]), { titles, urlPart: 2 });
          assert.equal(api.getCurrentVideoPartContext().partNo, 2);
          assert.equal(api.isVideoCollectionSelectionAheadOfRoute(), active !== 2);
          assert.equal(api.detectCurrentEpisodeNo("测试动画 全集"), 2);
          assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), 2, "the archive title may still describe P1");
        }
      }
    }
  });

  test(label + ": overlapping active parts cannot change an implicit selection to the first matching row", () => {
    const titles = ["第1集", "第2集", "第3集"];
    const pod = linkedVideoPod(titles, titles.map((_, i) => "/video/" + CURRENT_BVID + "/?p=" + (i + 1)), 2);
    for (const menu of [partList(titles, 2), playerPartList(titles, 2), pod]) {
      const doc = menu.document || element("document", {}, [menu.root]);
      const api = setup(source, doc, { titles });
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), 3);
      const mark = menu === pod ? menu.rows[1].children[0] : menu.rows[1];
      const old = mark.className;
      mark.className += old.includes("bpx-") ? " bpx-state-multi-active-item" : " active";
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), null, "no URL P can break the tie");
      assert.equal(api.getCurrentVideoPartContext().title, "");
      const explicit = setup(source, doc, { titles, urlPart: 3 });
      assert.equal(explicit.detectCurrentEpisodeNo("测试动画 第1集"), 3);
      assert.equal(explicit.isVideoCollectionSelectionAheadOfRoute(), false);
      const neither = setup(source, doc, { titles, urlPart: 1 });
      assert.equal(neither.isVideoCollectionSelectionAheadOfRoute(), true, "both markers contradict the URL");
      mark.className = old;
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), 3, "the original part can be recognized again");
    }
    pod.rows[2].className += " active";
    const same = setup(source, pod.document, { titles });
    assert.equal(same.detectCurrentEpisodeNo("测试动画 第1集"), 3, "two markers on one P still agree");
  });

  test(label + ": an ordinary multi-P title can veto the archive's stale episode without guessing from P order", () => {
    for (const [selected, expected] of [["第2集 预告", null], ["花絮", null], ["第2-3集", null],
      ["S1 2-4", null], ["第5集", 5], ["EP03", 3], ["无集号的副标题", 1],
      ["第１２集", 12], ["第２－３集", null], ["第２集 ＰＶ", null]]) {
      const titles = ["第1集", selected];
      const list = partList(titles, 1);
      const api = setup(source, element("document", {}, [list.root]), { titles, urlPart: 2 });
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), expected, selected);
    }
  });

  test(label + ": a mixed heading permits independent evidence only from the current episode row", () => {
    for (const [selected, expected] of [["第2集", 2], ["预告", null], ["未定", null]]) {
      const titles = ["PV", selected];
      const list = partList(titles, 1);
      const api = setup(source, element("document", {}, [list.root]), { titles, urlPart: 2 });
      const heading = "测试动画 第1集 + PV";
      assert.equal(api.detectCurrentEpisodeNo(heading), null);
      api.state.aiTitles = { canUsePartTitle: title => title === heading && selected !== "预告" };
      assert.equal(api.detectCurrentEpisodeNo(heading), expected, selected);
    }
  });

  test(label + ": quality tags do not turn fractional episode labels into multiple episodes", () => {
    for (const selected of ["EP1.5 / 1080P", "S1E1.5 + 4K"]) {
      const titles = ["第1集", selected];
      const list = partList(titles, 1);
      const api = setup(source, element("document", {}, [list.root]), { titles, urlPart: 2 });
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), 1.5, selected);
      assert.equal(api.state.currentEpisodeNumberSource, "label");
    }
  });

  test(label + ": short uploads isolate equivalent seasonal P titles and do not turn fragments into labels", () => {
    for (const [title, episode, isolated] of [
      ["S4E2", 2, true], ["Season IV EP2", 2, true], ["第4期第2话", 2, true],
      ["Season IV EP2 上半", null, true], ["第2集上", null, false],
      ["EP2.5", 2.5, false], ["S4E2.5", 2.5, true], ["第2集", 2, false],
    ]) {
      const titles = ["S4E1", title];
      const list = partList(titles, 1);
      const api = setup(source, element("document", {}, [list.root]), { titles, urlPart: 2 });
      loadParsingFixture(source, ["getCurrentLongVideoPartBindingKey"], api, []);
      const key = "bili:" + CURRENT_BVID.toUpperCase() + ":p2";
      assert.equal(api.getCurrentLongVideoPartBindingKey(), isolated ? key : "", title);
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), episode, title);
      api.getVideoPartListNodes = () => [list.rows[0]];
      assert.equal(api.getCurrentLongVideoPartBindingKey(), "", "missing P2 cannot take another row's season");
    }
  });

  test(label + ": a missing selected P cannot overwrite the archive pause or start time", async () => {
    const base = "bvid:" + CURRENT_BVID.toUpperCase();
    const titles = ["S1", "S2", "S3"];
    for (const urlPart of [null, 3]) {
      const partKey = base + ":p" + (urlPart || 1);
      const api = setup(source, element("document"), { titles, urlPart });
      if (urlPart) api.document = element("document", {}, [partList(titles.slice(0, 2), 0).root]);
      const writes = [];
      Object.assign(api, {
        isOfficialBangumiPage: () => false, refreshVideoAutoProgressMode: () => {},
        resetAutoWatchObservationState: () => {}, formatTimecode: String,
        updateLongVideoMap: async (name, update) => {
          writes.push(name);
          api.state[name] = update({ ...api.state[name] });
          return true;
        },
      });
      api.state.disabledAutoProgressVideos = urlPart ? { [base]: true } : {};
      api.state.longVideoEpisodeVideoOffsets = { [base]: 35, [partKey]: 10 };
      loadParsingFixture(source, ["getCurrentLongVideoPartBindingKey", "getLongVideoLegacyDecisionKey",
        "getLongVideoDecisionKey", "getCurrentVideoProgressKey", "isCurrentVideoAutoProgressDisabled",
        "getLongVideoVideoOffsetSeconds", "normalizeLongVideoOffsetSeconds", "renderLongVideoOffsetActions"], api, []);
      for (const name of ["setCurrentVideoAutoProgressDisabled", "setLongVideoVideoOffsetSeconds", "clearLongVideoVideoOffset"]) {
        require("node:vm").runInContext(extractFunction(source, name, { async: true }), api);
      }
      assert.equal(api.getLongVideoDecisionKey(), base);
      assert.equal(api.isCurrentVideoAutoProgressDisabled(), Boolean(urlPart));
      await api.setCurrentVideoAutoProgressDisabled(!urlPart);
      await api.setLongVideoVideoOffsetSeconds(45);
      await api.clearLongVideoVideoOffset();
      assert.deepEqual(writes, []);
      assert.equal((api.renderLongVideoOffsetActions().match(/\bdisabled\b/g) || []).length, 2);

      api.document = element("document", {}, [partList(titles, (urlPart || 1) - 1).root]);
      assert.equal(api.getCurrentVideoProgressKey(), partKey);
      assert.doesNotMatch(api.renderLongVideoOffsetActions(), /\bdisabled\b/);
      await api.setCurrentVideoAutoProgressDisabled(!urlPart);
      assert.deepEqual(api.state.disabledAutoProgressVideos, urlPart ? {} : { [partKey]: true });
      await api.setLongVideoVideoOffsetSeconds(45);
      assert.deepEqual(api.state.longVideoEpisodeVideoOffsets, { [base]: 35, [partKey]: 45 });
      await api.clearLongVideoVideoOffset();
      assert.deepEqual(api.state.longVideoEpisodeVideoOffsets, {});
    }
  });

  test(label + ": equivalent season labels keep tracking pauses on the selected P", async () => {
    const base = "bvid:" + CURRENT_BVID.toUpperCase();
    for (const labels of [["S1E1", "S1E2", "S2E1", "S2E2"],
      ["Season I EP1", "Season I EP2", "Season II EP1", "Season II EP2"],
      ["第1期第1话", "第1期第2话", "第2期第1话", "第2期第2话"]]) {
      let paused = {};
      const open = partNo => {
        const list = partList(labels, partNo - 1);
        const api = setup(source, element("document", {}, [list.root]), { titles: labels, urlPart: partNo });
        Object.assign(api, {
          isOfficialBangumiPage: () => false, refreshVideoAutoProgressMode: () => {},
          updateLongVideoMap: async (name, update) => {
            assert.equal(name, "disabledAutoProgressVideos");
            paused = api.state.disabledAutoProgressVideos = update({ ...paused });
          },
        });
        api.state.disabledAutoProgressVideos = paused;
        loadParsingFixture(source, ["getCurrentLongVideoPartBindingKey", "getLongVideoLegacyDecisionKey",
          "getLongVideoDecisionKey", "getCurrentVideoProgressKey", "isCurrentVideoAutoProgressDisabled"], api, []);
        require("node:vm").runInContext(extractFunction(source, "setCurrentVideoAutoProgressDisabled", { async: true }), api);
        return api;
      };
      await open(3).setCurrentVideoAutoProgressDisabled(true);
      assert.deepEqual(paused, { [base + ":p3"]: true }, labels[2]);
      assert.equal(open(1).isCurrentVideoAutoProgressDisabled(), false);
      await open(1).setCurrentVideoAutoProgressDisabled(true);
      await open(3).setCurrentVideoAutoProgressDisabled(false);
      assert.deepEqual(paused, { [base + ":p1"]: true });
      assert.equal(open(1).isCurrentVideoAutoProgressDisabled(), true);
      assert.equal(open(3).isCurrentVideoAutoProgressDisabled(), false);
    }
  });

  test(label + ": quality tags preserve mapped episode fragments", () => {
    for (const suffixes of [["上 / 1080P", "下 / 1080P"], [".1 + 4K", ".2 + 4K"]]) {
      const titles = [1, 2, 3].flatMap(episode => suffixes.map(suffix => "S3E" + episode + suffix));
      const list = partList(titles, 3);
      const api = setup(source, element("document", {}, [list.root]), { titles, urlPart: 4, legacyMapping: true });
      const part = api.getCurrentCollectionPartContext();
      assert.deepEqual([part?.episodeNo, part?.fragmentIndex, part?.segmentCount], [2, 2, 2], titles[3]);
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), 2, titles[3]);
      assert.equal(api.state.currentEpisodeNumberSource, "ordinal");
    }
  });

  test(label + ": quality suffixes preserve the selected part's season mapping", () => {
    for (const selected of ["S3E2-1080P", "S3E2 - 4K"]) {
      const titles = ["S3E1", selected, "S3E3", "S3E4", "S3E5"];
      const list = partList(titles, 1);
      const api = setup(source, element("document", {}, [list.root]), { titles, urlPart: 2, legacyMapping: true });
      assert.equal(api.getCurrentCollectionLayoutContext()?.currentKind, "episode", selected);
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), 2, selected);
      assert.equal(api.state.currentEpisodeNumberSource, "ordinal");
    }
  });

  test(label + ": bilingual subtitle tags preserve the complete long-video range", () => {
    for (const selected of ["S1E1-E3【中/日双语】", "S1E1-E3 中/英字幕", "第一季第1集至第3集（中、日）"]) {
      const titles = [selected, "S1E4-E6"];
      const list = partList(titles, 0);
      const api = setup(source, element("document", {}, [list.root]), { titles, urlPart: 1 });
      const layout = api.getCurrentCollectionLayoutContext();
      assert.equal(layout?.currentKind, "long-range", selected);
      assert.deepEqual([layout.currentLongVideo.episodeStart, layout.currentLongVideo.episodeEnd], [1, 3], selected);
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), null, selected);
    }
  });

  test(label + ": a P not yet in the list cannot borrow the active row's season or range", () => {
    const titles = ["S1 1-4", "S1 5-8"];
    const list = partList(titles, 1);
    const api = setup(source, element("document", {}, [list.root]), { titles, urlPart: 3 });
    const part = api.getCurrentVideoPartContext();
    assert.equal(part.partNo, 3);
    assert.equal(part.title, "");
    assert.equal(part.seasonNo, null);
    assert.equal(api.isVideoCollectionSelectionAheadOfRoute(), true);
    assert.equal(api.getActiveEpisodeText(), "");
  });

  function legacyPartFixture(titles, active = 1, owner = CURRENT_BVID, partNo = 2) {
    const menu = playerPartList(titles, active, owner);
    const api = setup(source, element("document", {}, [menu.root]), { titles, urlPart: partNo });
    api.location = new URL("https://www.bilibili.com/video/av000123/?p=0" + partNo);
    loadParsingFixture(source, ["getCurrentRouteKey", "getCurrentRouteSelectionKey", "getCurrentAvEpisodePart"], api, []);
    api.state.routeSelectionKey = api.getCurrentRouteSelectionKey();
    api.getPageInitialState().videoData.aid = 123;
    return { api, menu };
  }

  for (const legacy of [false, true]) {
    test(label + ": " + (legacy ? "an AV" : "a BV") + " row wrapped by its own link keeps the linked P order", () => {
      const titles = ["预告", "第3集"];
      for (const urlPart of [1, 2]) {
        const api = legacy ? legacyPartFixture(titles, urlPart - 1, "", urlPart).api
          : setup(source, null, { titles, urlPart });
        for (const pod of [false, true]) {
          const rows = [2, 1].map(p => {
            const row = element((pod ? "video-pod__item" : "page-item") + (p === urlPart ? " active" : ""), {}, [], titles[p - 1]);
            const href = (pod ? "" : "/video/" + CURRENT_BVID + "/") + "?p=" + p;
            const link = element("item-link", { href }, [row]);
            link.tagName = "A";
            return link;
          });
          const list = element(pod ? "video-pod__list" : "page-list", { "data-bvid": CURRENT_BVID }, rows);
          api.document = element("document", {}, [element(pod ? "video-pod" : "multi-p", {}, [list])]);
          assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), urlPart === 1 ? null : 3);
          assert.equal(api.getVideoPartListNodes(CURRENT_BVID)[urlPart - 1], rows[2 - urlPart].children[0]);
          assert.equal(api.isVideoCollectionSelectionAheadOfRoute(), false);
          const shared = element("item-link", { href: "?p=2" }, rows.map(link => link.children[0]));
          shared.tagName = "A";
          assert.equal(api.getVideoPartNodeHref(shared.children[0]), null, "a link covering both rows cannot identify a P");
        }
      }
    });

    test(label + ": a loading indicator in a linked " + (legacy ? "AV" : "BV") + " pod cannot restore an old player selection", () => {
      const titles = ["预告", "第3集"];
      const links = [2, 1].map(p => "/video/" + CURRENT_BVID + "/?p=" + p);
      for (const urlPart of [1, 2]) {
        const pod = linkedVideoPod([...titles].reverse(), links, 2 - urlPart);
        const player = playerPartList(["第1集", "第2集"], urlPart - 1);
        const api = legacy ? legacyPartFixture(titles, urlPart - 1, "", urlPart).api
          : setup(source, null, { titles, urlPart });
        api.document = element("document", {}, [pod.document, player.root]);
        const list = pod.rows[0].parentElement;
        const selected = pod.rows[2 - urlPart];
        const loading = element("loading", {}, [], "加载中");
        loading.parentElement = list;
        const detect = () => api.detectCurrentEpisodeNo("测试动画 第1集");
        const expected = urlPart === 1 ? null : 3;
        assert.equal(detect(), expected);
        for (const index of [0, 1, 2]) {
          list.children.splice(index, 0, loading);
          assert.equal(detect(), expected, "loading at index " + index);
          assert.equal(api.getVideoPartListNodes(CURRENT_BVID)[urlPart - 1], selected);
          list.children.splice(index, 1);
        }
        assert.equal(detect(), expected, "indicator removed");
        list.children[urlPart - 1] = loading;
        assert.equal(detect(), null, "a missing sibling is not a complete menu");

        const extra = element("video-pod__item", { href: "/video/" + CURRENT_BVID + "/?p=3" }, [], "第4集");
        const foreign = element("video-pod__item", { href: "/video/" + FIRST_BVID }, [], "第5集");
        for (const sibling of [extra, foreign]) {
          sibling.parentElement = list;
          list.children.push(sibling);
          assert.equal(detect(), null, "a different BV or out-of-range P cannot fill the gap");
          list.children.pop();
        }
      }
    });

    test(label + ": a loading sibling cannot displace the selected " + (legacy ? "AV" : "BV") + " part with an old player label", () => {
      for (const urlPart of [null, 1]) {
        const titles = ["预告", "第2集"];
        const player = playerPartList(["第1集", "第2集"], 0);
        const api = legacy ? legacyPartFixture(titles, 0, CURRENT_BVID, 1).api
          : setup(source, null, { titles, urlPart });
        if (legacy && !urlPart) api.location = new URL("https://www.bilibili.com/video/av123/");
        for (const reverse of [false, true]) {
          const rows = titles.map((title, i) => {
            const child = element("simple-base-item sub" + (i ? "" : " active"), reverse ? { href: "?p=" + (i + 1) } : {}, [], title);
            if (reverse) child.tagName = "A";
            return element("page-item", {}, [child]);
          });
          const list = element(urlPart ? "page-list" : "list-items", {}, reverse ? rows.reverse() : rows);
          const container = urlPart ? list : element("page-list", {}, [list]);
          const owner = element("multi-p", { "data-bvid": CURRENT_BVID }, [container]);
          api.document = element("document", {}, [owner, player.root]);
          const read = () => legacy ? api.getCurrentAvEpisodePart() : api.getCurrentVideoPartContext();
          const heading = "作品 第1集";
          assert.equal(read().title, "预告");
          for (const sibling of [element("loading", {}, [], "加载中"), element("page-item", { "data-bvid": FIRST_BVID }, [], "第4集")]) {
            sibling.parentElement = list;
            for (const index of [1, 2]) {
              list.children.splice(index, 0, sibling);
              assert.equal(api.detectCurrentEpisodeNo(heading), null, sibling.className + " at " + index);
              assert.equal(read()?.title, "预告");
              assert.equal(api.isVideoCollectionSelectionAheadOfRoute(), false);
              list.children.splice(index, 1);
            }
            // A replacement instead of an insertion leaves only one current
            // row. Wait for P2 rather than consulting the hidden menu.
            const other = reverse ? 0 : 1;
            const original = list.children[other];
            list.children[other] = sibling;
            assert.equal(api.detectCurrentEpisodeNo(heading), null, "the active P1 is still loading its siblings");
            assert.ok(!read()?.title);
            list.children[other] = original;
          }
          assert.equal(read().title, "预告");
        }
      }
    });

    test(label + ": an idle " + (legacy ? "AV" : "BV") + " part list with a loading sibling leaves the selected player intact", () => {
      const titles = ["第3集", "第2集"];
      const { root, list } = partList(["预告", "第2集"], -1);
      const loader = element("loading", {}, [], "加载中");
      loader.parentElement = list;
      list.children.unshift(loader);
      const player = playerPartList(titles, 0, CURRENT_BVID);
      const api = legacy ? legacyPartFixture(titles, 0, CURRENT_BVID, 1).api
        : setup(source, null, { titles, urlPart: 1 });
      api.document = element("document", {}, [root, player.root]);
      assert.equal(api.detectCurrentEpisodeNo("作品 第1集"), 3);
    });

    test(label + ": a selected but partial " + (legacy ? "AV" : "BV") + " sidebar cannot revive stale hidden player rows", () => {
      const titles = ["第1集", "第2集", "第3集"];
      const links = [2, 3].map(p => "/video/" + CURRENT_BVID + "/?p=" + p);
      for (const active of [0, 1]) {
        for (const owner of ["", CURRENT_BVID]) {
          const pod = linkedVideoPod(titles.slice(1), links, active);
          const nested = partList(titles.slice(1), active, true, links);
          const { api: av, menu } = legacyPartFixture(["第4集", "第5集", "第6集"], 1, owner);
          for (const sidebar of [pod.document, nested.root]) {
            const doc = element("document", {}, [sidebar, menu.root]);
            const api = legacy ? av : setup(source, doc, { titles, urlPart: 2 });
            api.document = doc;
            assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), null, "active P" + (active + 2));
          }
          const grouped = ugcFixture(nested, menu);
          const current = legacy ? av : setup(source, grouped.document, { titles, urlPart: 2 });
          current.document = grouped.document;
          assert.equal(current.detectCurrentEpisodeNo("测试动画 第1集"), null, "another archive also has an active P");
          const single = linkedVideoPod([titles[active + 1]], [links[active]], 0);
          current.document = element("document", {}, [single.document, menu.root]);
          assert.equal(current.detectCurrentEpisodeNo("测试动画 第1集"), null, "only the selected P has mounted");
          const complete = linkedVideoPod(titles, ["/video/" + CURRENT_BVID, ...links], 1);
          av.document = element("document", {}, [complete.document, menu.root]);
          const recovered = legacy ? av : setup(source, av.document, { titles, urlPart: 2 });
          assert.equal(recovered.detectCurrentEpisodeNo("测试动画 第1集"), 2);
        }
      }
    });

    test(label + ": a lone active part on a multi-P " + (legacy ? "AV" : "BV") + " takes precedence over the old player", () => {
      const titles = ["第1集", "第2集", "第3集"];
      const links = titles.map((_, i) => "/video/" + CURRENT_BVID + "/?p=0" + (i + 1));
      const direct = linkedVideoPod(titles.slice(0, 1), links.slice(0, 1), 0);
      const anchor = element("simple-base-item normal active", { href: links[0] }, [], titles[0]);
      anchor.tagName = "A";
      const nested = element("video-pod__list", {}, [element("video-pod__item", {}, [anchor])]);
      const first = "/video/" + CURRENT_BVID + "/";
      const barePart = partList(titles.slice(0, 1), 0, true, [first]);
      const unlinkedPart = partList(titles.slice(0, 1));
      for (const urlPart of [1, 2]) {
        const api = legacy ? legacyPartFixture(titles, urlPart - 1, "", urlPart).api
          : setup(source, direct.document, { titles, urlPart });
        const old = playerPartList(["第3集", "第2集", "第1集"], urlPart - 1);
        for (const sidebar of [direct.document, nested, barePart.root, unlinkedPart.root]) {
          api.document = element("document", {}, [sidebar, old.root]);
          assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), null, "P" + urlPart + " cannot use the previous menu");
        }
        const complete = linkedVideoPod([...titles].reverse(), [...links].reverse(), titles.length - urlPart);
        api.document = element("document", {}, [complete.document, old.root]);
        assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), urlPart, "a complete reversed menu recovers");
        const foreign = linkedVideoPod(["第3集"], [links[0].replace(CURRENT_BVID, FIRST_BVID)], 0);
        const own = playerPartList(titles, urlPart - 1, CURRENT_BVID);
        const heading = linkedVideoPod(["作品"], [links[0]], 0);
        heading.links[0]["data-key"] = CURRENT_BVID;
        heading.rows[0].children[0].className += " head";
        const bare = linkedVideoPod(["作品"], ["/video/" + CURRENT_BVID], 0);
        const idle = partList(titles.slice(0, 1), -1, false, [first]);
        const foreignPart = partList(titles.slice(0, 1), 0, false, ["/video/" + FIRST_BVID]);
        for (const sidebar of [foreign.document, heading.document, bare.document, idle.root, foreignPart.root]) {
          api.document = element("document", {}, [sidebar, own.root]);
          assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), urlPart, "a foreign P1 or UGC heading leaves the player available");
        }
      }
    });
  }

  test(label + ": an explicit P1 link alone still allows a single BV upload", () => {
    const single = linkedVideoPod(["作品"], ["/video/" + CURRENT_BVID + "/?p=1"], 0);
    const api = setup(source, single.document, { urlPart: 1 });
    assert.equal(api.detectCurrentEpisodeNo("作品 第2集"), 2);
    api.getPageInitialState = () => ({});
    assert.equal(api.detectCurrentEpisodeNo("作品 第2集"), 2, "no part count");
    const foreign = playerPartList(["第3集", "第4集"], 0, FIRST_BVID);
    api.document = element("document", {}, [single.document, foreign.root]);
    assert.equal(api.detectCurrentEpisodeNo("作品 第2集"), 2, "another archive's player is irrelevant");
    const old = playerPartList(["第3集", "第4集"], 0);
    api.document = element("document", {}, [single.document, old.root]);
    assert.equal(api.detectCurrentEpisodeNo("作品 第2集"), null, "the hidden menu is the only evidence of multiple parts");
  });

  test(label + ": AV links use a verified active P label instead of the archive's first episode", () => {
    for (const owner of [CURRENT_BVID, ""]) {
      const { api, menu } = legacyPartFixture(["第1集", "第3集"], 1, owner);
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), 3, "P2 names episode 3");
      assert.equal(api.state.currentEpisodeNumberSource, "label");
      assert.equal(api.state.currentEpisodePartKey, api.getLongVideoPartCacheKey());
      assert.equal(api.getCurrentVideoPartContext(), null, "episode evidence cannot establish a BV binding");
      api.getPageInitialState().videoData.pages.pop();
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), 3, "a partial page array cannot shrink the verified menu");
      menu.rows[1].className = "bpx-player-ctrl-eplist-multi-menu-item";
      assert.notEqual(api.state.currentEpisodePartKey, api.getLongVideoPartCacheKey(), "lost selection invalidates pending progress");
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), null);
    }
  });

  test(label + ": an unclear AV P selection cannot fall back to episode 1 or a foreign BV", () => {
    for (const [reason, change] of [
      ["no metadata", api => { api.getPageInitialState = () => ({}); }],
      ["missing aid", api => { delete api.getPageInitialState().videoData.aid; }],
      ["wrong aid", api => { api.getPageInitialState().videoData.aid = 124; }],
      ["conflicting aid", api => { api.getPageInitialState().aid = 124; }],
      ["conflicting BV", api => { api.getPageInitialState().bvid = FIRST_BVID; }],
      ["conflicting count", api => { api.getPageInitialState().videoData.videos = 1; }],
      ["partial list", api => { api.getPageInitialState().videoData.videos = 3; }],
      ["two active rows", (_, menu) => { menu.rows[0].className += " bpx-state-multi-active-item"; }],
    ]) {
      const { api, menu } = legacyPartFixture(["第1集", "第2集"]);
      change(api, menu);
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), null, reason);
    }
    for (const [title, active, owner] of [["第2集", 0], ["第2集", -1], ["第2集", 1, FIRST_BVID],
      ["下集预告", 1], ["第2集上", 1], ["第2-3集", 1], ["相遇", 1], ["S2E3", 1]]) {
      const { api } = legacyPartFixture(["第1集", title], active, owner);
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第1集"), null, title);
    }
  });

  test(label + ": explicit AV P1 distinguishes an active mismatch from a verified single video", () => {
    const mismatch = legacyPartFixture(["第1集", "第2集"], 1, CURRENT_BVID, 1);
    assert.equal(mismatch.api.detectCurrentEpisodeNo("测试动画 第1集"), null);
    const single = legacyPartFixture(["正片"], 0, CURRENT_BVID, 1);
    assert.equal(single.api.detectCurrentEpisodeNo("测试动画 第1集"), 1);
    const first = legacyPartFixture(["第3集", "第4集"], 0, CURRENT_BVID, 1);
    assert.equal(first.api.detectCurrentEpisodeNo("测试动画 第1集"), 3);
  });

  test(label + ": removing AV p=1 never changes which episode can be marked", () => {
    for (const [title, active, expected] of [["下集预告", 0, null], ["第2集", 0, 2], ["第2集", -1, null], ["第2集", 1, null]]) {
      const { api } = legacyPartFixture([title, "第3集"], active, CURRENT_BVID, 1);
      const heading = "测试动画 第1集";
      assert.equal(api.detectCurrentEpisodeNo(heading), expected);
      const key = api.getLongVideoPartCacheKey();
      for (const path of ["/video/av000123/", "/video/av123"]) {
        api.location = new URL(path, api.location);
        assert.equal(api.getCurrentRouteSelectionKey(), api.state.routeSelectionKey);
        assert.equal(api.detectCurrentEpisodeNo(heading), expected, title);
        assert.equal(api.getLongVideoPartCacheKey(), key);
      }
    }
  });

  test(label + ": an implicit AV P1 needs reliable ownership only when there is part evidence", () => {
    const heading = "测试动画 第1集";
    const { api } = legacyPartFixture(["第2集", "第3集"], 0, CURRENT_BVID, 1);
    api.location.search = "";
    const initial = api.getPageInitialState();
    initial.aid = 456;
    assert.equal(api.detectCurrentEpisodeNo(heading), null, "conflicting archive IDs");
    api.getPageInitialState = () => ({});
    assert.equal(api.detectCurrentEpisodeNo(heading), null, "menu without matching metadata");
    api.document = element("document");
    assert.equal(api.detectCurrentEpisodeNo(heading), 1, "an ordinary AV page still has a usable title");
    const key = api.state.currentEpisodePartKey;
    api.location.search = "?p=1";
    assert.equal(api.detectCurrentEpisodeNo(heading), 1, "a redundant P1 cannot hide the single video's title");
    assert.equal(api.getLongVideoPartCacheKey(), key);
    api.location.search = "";
    api.getPageInitialState = () => ({ videoData: { aid: 123, bvid: CURRENT_BVID, videos: 2 } });
    assert.notEqual(api.getLongVideoPartCacheKey(), key, "late multi-P metadata invalidates the title");
    assert.equal(api.detectCurrentEpisodeNo(heading), null, "multi-P metadata without a menu");
  });

  test(label + ": separate row wrappers in one AV menu cannot hide a second part", () => {
    const heading = "测试动画 第1集";
    const { api } = legacyPartFixture(["正片"], 0, CURRENT_BVID, 1);
    const list = (...rows) => element("page-list", {}, rows.map(row => element("list-item", {}, [row])));
    const menu = (...lists) => element("document", {}, [element("multi-p", { "data-bvid": CURRENT_BVID }, lists)]);
    const row = (title, owner = CURRENT_BVID) => element("page-item", { "data-bvid": owner }, [], title);
    for (const query of ["", "?p=1"]) {
      api.location.search = query;
      api.document = menu(list(row("预告"), row("第2集")));
      assert.equal(api.detectCurrentEpisodeNo(heading), null);
      api.document = menu(list(row("正片"), row("第2集", FIRST_BVID)));
      assert.equal(api.detectCurrentEpisodeNo(heading), 1, "different uploads are independent");
      api.document = menu(list(row("正片")), list(row("正片")));
      assert.equal(api.detectCurrentEpisodeNo(heading), 1, "independent lists are not combined");
    }
  });

  test(label + ": a verified single AV still uses its own UGC heading despite foreign P menus", () => {
    const { api } = legacyPartFixture(["正片"], 0, CURRENT_BVID, 1);
    api.location.search = "";
    api.document = ugcFixture().document;
    assert.equal(api.detectCurrentEpisodeNo("测试动画 第11集"), 11);
    assert.equal(api.detectCurrentEpisodeNo("动画合集"), 11, "own UGC header");
    const old = playerPartList(["第1集", "第2集"], 1, FIRST_BVID);
    api.document = element("document", {}, [old.root]);
    assert.equal(api.detectCurrentEpisodeNo("动画合集"), null, "foreign hidden player menu");
  });

  test(label + ": implicit and explicit AV P1 wait for the selected archive's linked part list", () => {
    const titles = ["第2集", "第3集"];
    const heading = "测试动画 第1集";
    const links = titles.map((_, i) => "/video/" + CURRENT_BVID + "/?from=sidebar&p=0" + (i + 1));
    const { api } = legacyPartFixture(titles, 0, CURRENT_BVID, 1);
    const full = api.getPageInitialState();
    for (const query of ["", "?p=1"]) {
      api.location.search = query;
      for (const initial of [{}, { videoData: { aid: 123, bvid: CURRENT_BVID } }]) {
        api.getPageInitialState = () => initial;
        for (const menu of [
          linkedVideoPod(titles, links, 0).document,
          linkedVideoPod(titles.slice(1), links.slice(1), 0).document,
          partList(titles.slice(1), 0, true, links.slice(1)).root,
          linkedVideoPod(titles, links.map(() => "/video/" + CURRENT_BVID), -1).document,
        ]) {
          api.document = element("document", {}, [menu]);
          assert.equal(api.detectCurrentEpisodeNo(heading), null, "the H1 is not the selected episode");
        }
      }
      api.document = linkedVideoPod(titles, links, 0).document;
      api.getPageInitialState = () => full;
      assert.equal(api.detectCurrentEpisodeNo(heading), 2);
      api.getPageInitialState = () => ({ videoData: { aid: 123, bvid: CURRENT_BVID, videos: 1 } });
      assert.equal(api.detectCurrentEpisodeNo(heading), null, "metadata still contradicts the current menu");
      api.document = linkedVideoPod(titles, links.map(link => link.replace(CURRENT_BVID, FIRST_BVID)), 0).document;
      assert.equal(api.detectCurrentEpisodeNo(heading), 1, "the other BV's parts are irrelevant");
      api.document = linkedVideoPod(titles, [FIRST_BVID, CURRENT_BVID].map(bv => "/video/" + bv), 1).document;
      assert.equal(api.detectCurrentEpisodeNo(heading), 1, "standalone videos in a UGC list are not parts");
      const href = { href: links[1] };
      const anchor = element("simple-base-item active", href, [], titles[1]);
      anchor.tagName = "A";
      api.document = element("document", {}, [element("video-pod__list", {}, [element("video-pod__item", {}, [anchor])])]);
      assert.equal(api.detectCurrentEpisodeNo(heading), null, "a lone nested P2 link contradicts a single video");
      href.href = links[1].replace(CURRENT_BVID, FIRST_BVID);
      assert.equal(api.detectCurrentEpisodeNo(heading), 1, "the nested P2 belongs to a different archive");
    }
  });

  test(`${label}: a 500-part menu checks shared ancestors once per scan even without an owner`, () => {
    const titles = Array.from({ length: 500 }, (_, index) => "第" + (index + 1) + "集");
    const { root, list } = partList(titles, 1);
    const document = element("document", {}, [root]);
    const api = setup(source, document, { titles, urlPart: 2 });
    let reads = 0;
    for (const ancestor of [list, root, document]) {
      const get = ancestor.getAttribute;
      ancestor.getAttribute = function (name) {
        if (["data-key", "data-bvid", "href"].includes(name)) reads++;
        return get.call(this, name);
      };
    }
    assert.equal(api.getVideoPartListNodes().length, 500);
    assert.ok(reads <= 9, "three owner attributes on three shared ancestors, got " + reads);
  });

  test(`${label}: each row overrides its parent and a reused menu rechecks its current BV`, () => {
    const parent = { "data-bvid": CURRENT_BVID };
    const first = {}, second = {};
    const list = element("page-list", {}, [element("page-item active", first), element("page-item", second)]);
    const document = element("document", {}, [element("multi-p", parent, [list])]);
    const api = setup(source, document, { titles: ["P1", "P2"] });
    assert.equal(api.getVideoPartListNodes().length, 2);
    second.href = "/video/" + FIRST_BVID + "/?p=2";
    assert.equal(api.getVideoPartListNodes().length, 0, "a sibling link names another BV");
    delete second.href;
    second["data-key"] = FIRST_BVID;
    assert.equal(api.getVideoPartListNodes().length, 0, "a sibling key names another BV");
    delete second["data-key"];
    assert.equal(api.getVideoPartListNodes().length, 2);
    parent["data-bvid"] = FIRST_BVID;
    assert.equal(api.getVideoPartListNodes().length, 0, "the same parent now belongs to a different BV");
    first["data-key"] = CURRENT_BVID;
    second.href = "/video/" + CURRENT_BVID + "/?p=2";
    assert.equal(api.getVideoPartListNodes().length, 2, "both rows have a closer direct owner");
  });

  test(label + ": conflicting BV attributes on an active P cannot select a foreign episode or an old player row", () => {
    const own = "/video/" + CURRENT_BVID + "/";
    const foreign = "/video/" + FIRST_BVID + "/";
    for (const [key, href, explicit] of [
      [CURRENT_BVID, foreign + "?p=2", ""],
      [FIRST_BVID, own + "?p=2", ""],
      [CURRENT_BVID, "?p=2", FIRST_BVID],
    ]) {
      const pod = linkedVideoPod(["第1集", "第3集"], [own, href], 1);
      Object.assign(pod.links[1], { "data-key": key, "data-bvid": explicit });
      const hidden = playerPartList(["第4集", "第5集"], 1, CURRENT_BVID);
      const api = setup(source, element("document", {}, [pod.document, hidden.root]), { titles: ["第1集", "第2集"], urlPart: 2 });
      assert.equal(api.detectCurrentEpisodeNo("作品 第1集"), null);
      assert.equal(api.getVideoPartListNodes().length, 0);
      pod.links[0].href = foreign;
      assert.equal(api.detectCurrentEpisodeNo("作品 第1集"), null, "a preceding foreign row cannot hide the active conflict");
      pod.links[0].href = own;
      Object.assign(pod.links[1], { "data-key": CURRENT_BVID, "data-bvid": CURRENT_BVID, href: own + "?p=2" });
      assert.equal(api.detectCurrentEpisodeNo("作品 第1集"), 3, "the row can be used when all identifiers agree");
    }
  });

  test(label + ": a disagreement between unrelated BVs cannot hide this archive's own player menu", () => {
    const links = [1, 2].map(n => "/video/" + FIRST_BVID + "/?p=" + n);
    const pod = linkedVideoPod(["第1集", "第3集"], links, 1);
    pod.links[1]["data-key"] = "BV1D4bV6AE8p";
    const player = playerPartList(["第1集", "第2集"], 1, CURRENT_BVID);
    const api = setup(source, element("document", {}, [pod.document, player.root]), { titles: ["第1集", "第2集"], urlPart: 2 });
    assert.equal(api.detectCurrentEpisodeNo("作品 第1集"), 2);
  });

  test(label + ": a single child episode link supplies the same BV and P as a linked row", () => {
    const own = "/video/" + CURRENT_BVID + "/";
    const links = [{ href: own + "?p=2" }, { href: own }];
    const rows = ["第2集", "第3集"].map((title, index) => {
      const link = element("simple-base-item", links[index], [element("title", {}, [], title)]);
      link.tagName = "A";
      return element("video-pod__item", {}, [link]);
    });
    const api = setup(source, element("document", {}, [element("video-pod__list", {}, rows)]),
      { titles: ["第3集", "第2集"], urlPart: 2 });
    assert.equal(api.detectCurrentEpisodeNo("作品 第1集"), 2);
    links[0].href = "/video/" + FIRST_BVID + "/?p=2";
    assert.equal(api.detectCurrentEpisodeNo("作品 第1集"), null);
    links[0].href = "https://space.bilibili.com/123?p=2";
    links[1].href = "#";
    assert.equal(api.detectCurrentEpisodeNo("作品 第1集"), 3, "unrelated child links leave DOM ordering alone");
  });

  test(label + ": query-only child links identify reversed parts within their owning BV", () => {
    const links = [{ href: "?p=2" }, { href: "?from=sidebar&p=01#?p=2" }];
    const attrs = [{ "data-key": CURRENT_BVID }, { "data-key": CURRENT_BVID }];
    const rows = ["第3集", "第2集"].map((title, index) => {
      const link = element("simple-base-item", links[index], [], title);
      link.tagName = "A";
      return element("video-pod__item", attrs[index], [link]);
    });
    const doc = element("document", {}, [element("video-pod__list", {}, rows)]);
    const api = setup(source, doc, { urlPart: 1 });
    const heading = "作品 第1集";
    assert.equal(api.detectCurrentEpisodeNo(heading), null, "the nested P2 rules out a single upload");
    api.getPageInitialState().videoData.videos = 2;
    assert.equal(api.detectCurrentEpisodeNo(heading), 2);
    rows[1].children[0].className += " active";
    assert.equal(api.isVideoCollectionSelectionAheadOfRoute(), false);
    assert.equal(api.detectCurrentEpisodeNo(heading), 2);
    attrs[0]["data-key"] = FIRST_BVID;
    assert.equal(api.detectCurrentEpisodeNo(heading), null, "a relative link cannot claim another BV's row");
    attrs[0]["data-key"] = CURRENT_BVID;
    links[0].href = "?tab=parts#?p=2";
    links[1].href = "#?p=1";
    assert.equal(api.getCurrentVideoPartContext().title, "第3集", "fragments do not change the P number");
  });

  test(`${label}: ordinary multi-P lists retain DOM selection and URL p precedence`, () => {
    const titles = ["开头", "中间", "结尾"];
    const ordinary = partList(titles, 2);
    const document = element("document", {}, [ordinary.root]);
    const api = setup(source, document, { titles });
    assert.ok(Array.from(api.getVideoPartListNodes()).every((row, index) => row === ordinary.rows[index]));
    assert.equal(api.getVideoPartListNodes().length, ordinary.rows.length);
    assert.equal(api.getCurrentVideoPartContext().partNo, 3);
    const urlApi = setup(source, document, { titles, urlPart: 2 });
    assert.equal(urlApi.getCurrentVideoPartContext().partNo, 2);
    assert.equal(urlApi.getCurrentVideoPartContext().title, "中间", "the active DOM row may lag behind a route change");
  });

  test(`${label}: linked video-pod rows for the same BV retain nested active P and URL precedence`, () => {
    const titles = ["开头", "中间", "结尾"];
    const fixture = linkedVideoPod(titles, titles.map((_, index) => `/video/${CURRENT_BVID}/?p=${index + 1}`), 2);
    const api = setup(source, fixture.document, { titles });
    const rows = api.getVideoPartListNodes();
    assert.equal(rows.length, 3, "same-BV P links must not be confused with separate UGC archives");
    assert.ok(Array.from(rows).every((row, index) => row === fixture.rows[index]));
    assert.equal(api.getCurrentVideoPartContext().partNo, 3);
    assert.equal(api.getCurrentVideoPartContext().title, "结尾");
    const urlApi = setup(source, fixture.document, { titles, urlPart: 2 });
    assert.equal(urlApi.getCurrentVideoPartContext().partNo, 2);
    assert.equal(urlApi.getCurrentVideoPartContext().title, "中间");
  });

  test(label + ": a reversed linked menu follows the P numbers for recognition and binding", () => {
    const titles = ["第3集", "第2集"];
    for (const first of ["?p=1", ""]) {
      for (const active of [-1, 0]) {
        const fixture = linkedVideoPod([...titles].reverse(),
          [`/video/${CURRENT_BVID}/?from=sidebar&p=2`, `/video/${CURRENT_BVID}/${first}`], active);
        const api = setup(source, fixture.document, { titles, urlPart: 2 });
        assert.equal(api.getCurrentVideoPartContext().title, titles[1]);
        assert.equal(api.isVideoCollectionSelectionAheadOfRoute(), false);
        assert.equal(api.detectCurrentEpisodeNo("动画 第1集"), 2);
        assert.equal(api.getActiveEpisodeText(), titles[1]);
        assert.equal(api.getVideoPartListNodes()[1], fixture.rows[0]);
      }
    }
  });

  test(label + ": a linked menu missing P2 cannot supply another episode in its place", () => {
    for (const parts of [[3, 4], [1, 1], [1, 3]]) {
      const fixture = linkedVideoPod(["第3集", "第4集"], parts.map(part => `/video/${CURRENT_BVID}/?p=${part}`), -1);
      const api = setup(source, fixture.document, { titles: ["第1集", "第2集", "第3集", "第4集"], urlPart: 2 });
      assert.equal(api.getCurrentVideoPartContext().title, "");
      assert.equal(api.detectCurrentEpisodeNo("动画 第1集"), null);
      api.location = new URL("https://www.bilibili.com/video/" + CURRENT_BVID);
      api.getPageInitialState = () => ({});
      assert.equal(api.detectCurrentEpisodeNo("动画 第3集"), null, "a rejected BV menu still rules out a single upload");
      api.location = new URL("https://www.bilibili.com/video/" + FIRST_BVID);
      assert.equal(api.detectCurrentEpisodeNo("动画 第3集"), 3, "a rejected foreign menu cannot block this archive");
    }
  });

  test(label + ": delayed links in a reversed menu cannot put another episode in the selected slot", () => {
    const href = part => part && "/video/" + CURRENT_BVID + "/" + (part === 1 ? "" : "?p=" + part);
    for (const [reversed, pending, urlPart] of [
      [["第2集", "第1集"], [null, 1], 2],
      [["第4集", "预告", "片花", "第1集"], [null, 3, 2, null], 1],
    ]) {
      const titles = [...reversed].reverse();
      const fixture = linkedVideoPod(reversed, pending.map(href), -1);
      const api = setup(source, fixture.document, { titles, urlPart });
      assert.equal(api.getCurrentVideoPartContext().title, "");
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第6集"), null);
      api.getPageInitialState = () => ({});
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第6集"), null, "wait even when the page has no videos/pages count");
      const player = playerPartList(titles, -1, CURRENT_BVID);
      const fallback = setup(source, element("document", {}, [fixture.document, player.root]), { titles, urlPart });
      assert.equal(fallback.detectCurrentEpisodeNo("测试动画 第6集"), urlPart);
      fixture.links.forEach((link, i) => { link.href = href(titles.length - i); });
      assert.equal(api.getVideoPartListNodes()[urlPart - 1], fixture.rows[titles.length - urlPart]);
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第6集"), urlPart);
    }
  });

  test(label + ": a shared archive href leaves the selected row and CID order intact", () => {
    const titles = ["第1集", "第2集"];
    const base = "/video/" + CURRENT_BVID + "/";
    for (const links of [[base, base], [null, "#"], [base, null]]) {
      const fixture = linkedVideoPod(titles, links, 1);
      fixture.links.forEach((link, i) => { link["data-cid"] = String(41896379615 + i); });
      const api = setup(source, fixture.document, { titles });
      assert.equal(api.getCurrentVideoPartContext().partNo, 2);
      assert.equal(api.detectCurrentEpisodeNo("测试动画 第6集"), 2);
    }
  });

  test(`${label}: href ownership rejects cross-BV video-pod rows even without data-key or page-state`, () => {
    const titles = Array.from({ length: 11 }, (_, index) => `『碧蓝之海 第三季』第${index + 1}话`);
    const hrefs = titles.map((_, index) => `/video/${index === 10 ? CURRENT_BVID : `BVUGCLINK${index + 1}`}/`);
    const fixture = linkedVideoPod(titles, hrefs, 10);
    const api = setup(source, fixture.document, { legacyMapping: true });
    api.getPageInitialState = () => ({});
    assert.equal(api.getVideoPartListNodes().length, 0);
    assert.equal(api.getCurrentCollectionPartContext(), null);
    assert.equal(api.detectCurrentEpisodeNo(CURRENT_TITLE), 11);
    assert.equal(api.renderCollectionMappingHint(), "");
  });

  test(`${label}: a real multi-season multi-P upload retains collection mapping`, () => {
    const titles = ["第一季1", "第一季2", "第一季3", "第一季4", "第二季1", "第二季2", "第二季3", "第二季4"];
    const parts = partList(titles, 5, true);
    const api = setup(source, element("document", {}, [parts.root]), { titles });
    api.state.collectionMappings[CURRENT_BVID.toUpperCase()] = [{
      id: "season:2:1-4", seasonKey: "season:2", sourceStart: 1, sourceEnd: 4, targetStart: 1,
      subjectId: 1000, segmentCount: 1, autoProgress: true,
    }];
    const context = api.getCurrentCollectionPartContext();
    assert.equal(context.seasonKey, "season:2");
    assert.equal(context.partNo, 6);
    assert.equal(context.episodeNo, 2);
    assert.equal(context.groupLogicalEpisodeCount, 4);
    assert.equal(api.detectCurrentEpisodeNo("多季合集"), 2);
    assert.equal(api.state.currentEpisodeNumberSource, "ordinal");
  });
}
