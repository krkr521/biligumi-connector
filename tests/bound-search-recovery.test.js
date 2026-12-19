"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");

function createTab(file) {
  const source = readSource(file);
  const functions = [
    "getCollectionWriteState", "loadSubjectBundle", "loadSubjectBundleFresh", "createBgmApiRelayScope", "finishBgmApiRelayScope",
    "setBusy", "showError", "parseSubjectSearchResults", "supersedeSubjectSearch", "searchSubjects", "clearSearchResults", "isSubjectDataLoading",
    "renderSearchOrSubject", "renderSubjectLoadingSkeleton", "renderSearchForm", "renderInlineAutoPreview",
    "renderSearchResults", "renderSearchResult", "renderNonMainCandidate", "displaySubjectName",
    "escapeHtml", "parseBangumiSubjectId", "getBangumiSearchUrl", "handlePanelClick",
    "captureRouteContext", "isRouteContextCurrent", "blockPanelEvent", "handlePlatformAction",
  ];
  const noop = () => {};
  const tab = {
    state: { collectionWrites: new Map(), accountVersion: 0, pageKey: "video:A", subjectId: 101, subject: null, token: "", nonMainSearchSeq: 0,
      searchResults: [], busy: false, error: "", message: "", collectionDeleteConfirmSubjectId: null },
    subjectSearchSeq: 0, routeRefreshSeq: 1, location: { href: "https://www.bilibili.com/video/BV1A" },
    panelLoadProgress: { label: "" }, BGM_WEB_BASE: "https://bgm.tv", subjectBundleRequests: new Map(),
    bgmApiRetryRequests: new Map(), clearLongVideoBindingPrompt: noop, checkAutoWatchProgress: async () => {},
    beginPanelLoad: () => 1, advancePanelLoad: noop, finishPanelLoad: noop,
    candidates: [{ id: 202, name: "新条目" }], bindings: [],
    fetchSubject: async () => { throw new Error("403"); },
    bgmRequest: async path => {
      if (path === "/v0/subjects/101") return tab.fetchSubject();
      if (path.startsWith("/v0/search/subjects?")) return { data: tab.candidates };
      throw new Error("Unexpected request " + path);
    },
    bgmRequestPagedData: async () => ({ data: [] }), loadSubjectCharacters: async () => ({ characters: [] }),
    rememberBindingSubject: async () => {}, mergePendingCollection: () => null,
    refreshSubjectInfoLinksInBackground: noop, refreshStandaloneEpisodeInference: async () => {},
    getCurrentRouteSelectionKey: () => "video:A:p1", getInlineAutoPreviewKeyword: () => "",
    getSearchKeywordFromInput: () => "新条目", suggestSearchKeyword: () => "新条目", getBestSubjectCover: () => "",
    renderPanelNoticeSlot: () => "", renderInlineConfirm: () => "", renderLongVideoBindingPrompt: () => "",
    render: () => { tab.html = tab.renderSearchOrSubject(); },
    PANEL_ID: "panel", SETTINGS_ID: "settings", API_RELAY_ID: "relay",
    document: { getElementById: id => id === "panel" ? { contains: () => true } : null },
    shouldHandleModalAction: () => true,
    requestBindSubject: async id => { tab.bindings.push(id); },
  };
  return runInSandbox(functions.map(name => extractFunction(source, name, {
    async: source.includes("  async function " + name + "("),
  })).join("\n"), tab);
}

function clickCandidate(tab) {
  const candidate = tab.html.match(/data-action="(bind)" data-subject-id="(202)"/);
  assert.ok(candidate, "the search pane must contain candidate 202");
  const target = { dataset: { action: candidate[1], subjectId: candidate[2] }, closest: () => target };
  tab.handlePanelClick({ isTrusted: true, target, preventDefault() {}, stopPropagation() {} });
  assert.deepEqual(tab.bindings, [202]);
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  test(label + ": a malformed search response cannot break rendering or turn into a different binding", async () => {
    const tab = createTab(file);
    await tab.searchSubjects();
    const previous = tab.state.searchResults;
    for (const invalid of ["unavailable", { length: 1 }, [null], [{ id: [123] }], [{ id: 0 }], [{ id: 1.5 }]]) {
      tab.candidates = invalid;
      await tab.searchSubjects().catch(tab.showError);
      assert.match(tab.state.error, /搜索.*异常/);
      assert.equal(tab.state.busy, false);
      assert.equal(tab.state.searchResults, previous);
      assert.match(tab.html, /data-subject-id="202"/);
      assert.doesNotMatch(tab.html, /data-subject-id="123"/);
    }
    tab.candidates = [{ id: 303, name: "新搜索结果" }];
    await tab.searchSubjects();
    assert.equal(tab.state.error, "");
    assert.match(tab.html, /data-subject-id="303"/);
  });

  test(label + ": only complete Bangumi subject IDs and links can bypass candidate selection", async () => {
    const tab = createTab(file);
    tab.bindSubjectFromDirectInput = async id => { tab.bindings.push(id); };
    for (const value of [" 123 ", "https://bgm.tv/subject/123/", "bangumi.tv/subject/123?from=search",
      "//chii.in/subject/123#comments", "/subject/123/ep", "http://www.bangumi.tv/subject/123"]) {
      assert.equal(tab.parseBangumiSubjectId(value), 123, value);
      assert.equal(tab.getBangumiSearchUrl(value), "https://bgm.tv/subject/123");
    }
    for (const value of ["https://bgm.tv/subject/0000123456", "https://bgm.tv/subject/123abc",
      "https://example.org/subject/123", "https://example.org/?next=/subject/123", "mybgm.tv/subject/123",
      "https://bgm.tv/subject/0", "000", "1234567890"]) {
      assert.equal(tab.parseBangumiSubjectId(value), null, value);
      assert.match(tab.getBangumiSearchUrl(value), /\/subject_search\//);
      await tab.searchSubjects({ keyword: value });
      assert.deepEqual(tab.bindings, []);
    }
    await tab.searchSubjects({ keyword: "bgm.tv/subject/123" });
    assert.deepEqual(tab.bindings, [123]);
  });

  test(label + ": manual search after a failed bound subject request exposes a working bind button", async () => {
    const tab = createTab(file);
    await tab.loadSubjectBundle().catch(tab.showError);
    assert.match(tab.state.error, /403/);
    assert.match(tab.html, /data-role="search-keyword"/);
    await tab.searchSubjects();
    assert.equal(tab.state.searchResults[0].id, 202);
    assert.equal(tab.state.busy, false);
    assert.doesNotMatch(tab.html, /biligumi-loading-skeleton/);
    assert.equal(tab.isSubjectDataLoading(), false);
    clickCandidate(tab);
    tab.clearSearchResults();
    assert.match(tab.html, /data-role="search-keyword"/);
    tab.candidates = [];
    await tab.searchSubjects();
    assert.match(tab.html, /data-role="search-keyword"/);
    const retry = tab.loadSubjectBundle().catch(tab.showError);
    assert.equal(tab.isSubjectDataLoading(), true);
    assert.match(tab.html, /biligumi-loading-skeleton/);
    await retry;
  });

  test(label + ": a cancelled candidate selection cannot strand the previous lookup's spinner", async () => {
    const tab = createTab(file);
    await tab.searchSubjects();
    const lookup = Promise.withResolvers();
    tab.bgmRequest = () => lookup.promise;
    const pending = tab.searchSubjects();
    assert.equal(tab.state.busy, true);
    // A part change can make requestBindSubject return without starting a bundle.
    clickCandidate(tab);
    lookup.resolve({ data: [{ id: 303 }] });
    await pending;
    assert.equal(tab.state.busy, false);
    assert.equal(tab.state.message, "");
    assert.match(tab.html, /data-subject-id="202"/);
    assert.doesNotMatch(tab.html, /data-subject-id="303"/);
  });

  test(label + ": choosing a candidate leaves an unrelated operation's status alone", async () => {
    const tab = createTab(file);
    await tab.searchSubjects();
    const owner = {};
    tab.setBusy("正在刷新当前条目", owner);
    clickCandidate(tab);
    assert.equal(tab.state.busy, true);
    assert.equal(tab.state.busyOwner, owner);
    assert.equal(tab.state.message, "正在刷新当前条目");
  });

  test(label + ": an older bound subject response cannot hide a newer search", async () => {
    const tab = createTab(file);
    let finish;
    tab.fetchSubject = () => new Promise(resolve => { finish = resolve; });
    const pending = tab.loadSubjectBundle();
    await tab.searchSubjects();
    finish({ id: 101, name: "旧条目" });
    await pending;
    assert.equal(tab.state.subject.id, 101, "the subject cache may still be filled");
    clickCandidate(tab);
  });
}
