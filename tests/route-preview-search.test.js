"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const {
  repoRoot, USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox,
} = require("./_source");

const noop = () => {};

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function functions(source, names) {
  return names.map((name) => extractFunction(source, name, {
    async: source.includes(`  async function ${name}(`),
  })).join("\n");
}

// Exercise the real route scheduler, page-context refresh, render, and preview
// request lifecycle together. Only unrelated DOM markup/layout and the network
// boundary are substituted, so an extra render really can start another search.
function harness(source, mode = "inline") {
  const scope = {
    URL, Promise,
    routeRefreshSeq: 7,
    subjectBundleRequests: new Map(),
    nonMainPreviewRequests: new Map(),
    panelLoadProgress: { loadId: 1 },
    PANEL_ID: "panel", SCRIPT_VERSION: "test", EXTENSION_VERSION: "test",
    BGM_WEB_BASE: "https://bgm.tv",
    location: { href: "https://www.bilibili.com/video/BV1TEST?p=1&spm_id_from=old" },
    nextRawTitle: "第1话 示例动画",
    requests: [], timers: [], renderCount: 0, invalidationCount: 0,
    panel: { inert: false, className: "", innerHTML: "" },
    state: {
      pageKey: "", routeSelectionKey: "", rawTitle: "第1话 示例动画", pageTitle: "示例动画",
      subjectId: null, subject: null, subjectBundleContext: null,
      routeRefreshPending: false, routeSubjectReuse: null,
      busy: false, error: "", message: "", searchResults: [],
      nonMainKeyword: "", nonMainResults: [], nonMainBusy: false,
      nonMainError: "", nonMainSearched: false, nonMainSearchSeq: 3,
      standaloneSearchExpanded: false, inlineConfirm: null, longVideoBindingPrompt: null,
      bindingGuardMessage: "", token: "", autoEpisodeSyncing: false,
    },
    getOfficialBangumiSectionBindingKey: () => "",
    getStableBiliSubjectKey: () => "",
    isOfficialBangumiPage: () => false,
    isWhitelistedPage: () => mode === "inline",
    isNonMainPreviewPage: () => mode === "raw",
    shouldUseRawTitleForPreview: () => mode === "raw",
    isAutoPreviewTitle: () => true,
    isStandaloneBilibiliPartTitle: () => false,
    cleanTitle: (title) => String(title || "").replace(/^第\d+话\s*/, ""),
    isCurrentVideoAutoProgressDisabled: () => false,
    isVideoCollectionSelectionAheadOfRoute: () => false,
    detectCurrentEpisodeNo: () => 1,
    normalizeBindingToken: (title) => String(title || "").toLowerCase(),
    getCurrentBinding: () => null,
    resetAutoWatchObservationState: noop,
    refreshBangumiStatus: noop,
    refreshCurrentEpisodeRecognitionState: noop,
    refreshPageInitialState: () => Promise.resolve(),
    getProgressInfo: () => ({ summary: "" }),
    capturePanelRouteDraft: () => null,
    capturePanelInputDrafts: () => [],
    escapeHtml: (value) => String(value),
    displaySubjectName: () => "示例动画",
  };
  scope.window = {
    setTimeout: (callback, delay) => {
      scope.timers.push({ callback, delay });
      return scope.timers.length;
    },
  };
  scope.document = { getElementById: () => scope.panel, querySelectorAll: () => [] };
  scope.getPageTitle = () => scope.nextRawTitle;
  scope.resolveCurrentPageTitle = scope.cleanTitle;
  scope.getCurrentSeasonSearchKeyword = () => "";
  scope.getBilibiliCollectionTitle = () => "";
  scope.invalidatePageInitialState = () => { scope.invalidationCount += 1; };
  scope.updatePanelHtml = (panel, html) => { panel.innerHTML = html; };
  scope.bgmRequest = (path, options) => {
    const request = deferred();
    scope.requests.push({ ...request, path, options });
    return request.promise;
  };
  for (const name of [
    "removeModal", "removeBgmApiRelayPrompt", "settleInlineConfirm", "hideEpisodeTooltip",
    "clearLongVideoBindingPrompt", "finishPanelLoad", "refreshOpedSkipButton", "refreshDanmakuFavoriteButtons",
    "updateCurrentWhitelistLabel", "syncSettingsDialog", "removeSubjectInfoPanel", "removeCharacterStrip",
    "bindPanelEvents", "restorePanelInputDrafts", "layoutPanelWithoutOwningBiliDom", "syncSubjectInfoPanel",
    "syncCharacterStrip", "repositionPanel", "schedulePanelReposition", "scheduleEpisodeContextRefresh",
  ]) scope[name] = noop;
  // Keep the real render's automatic-search calls while omitting unrelated HTML.
  for (const name of [
    "renderStandaloneSearchPanel", "renderPanelProgressSlot", "renderSearchOrSubject",
    "renderCollectionMappingHint", "renderInlineConfirm", "renderFooterLinks",
  ]) scope[name] = () => "<div>preview panel</div>";
  scope.isPanelLoadActive = () => scope.state.busy;
  runInSandbox(functions(source, [
    "scheduleRouteRefresh", "refreshAfterRouteChange", "getStaleVideoCaption", "rememberVideoLabels", "refreshPageContext", "normalizeTitleText",
    "getPageKey", "getCurrentRouteSelectionKey", "getCurrentRouteKey", "getCurrentPartNoFromUrl",
    "getNonMainPreviewKeyword", "getInlineAutoPreviewKeyword", "shouldAutoShowOfficialBangumiPanel",
    "suggestSearchKeyword", "getCurrentPageSearchKeyword",
    "ensureNonMainPreviewSearch", "retryNonMainPreviewSearch", "parseSubjectSearchResults", "loadNonMainPreviewCandidates",
    "render", "shouldRenderFullPanel",
  ]), scope);
  scope.state.pageKey = scope.getPageKey();
  scope.state.routeSelectionKey = scope.getCurrentRouteSelectionKey();
  const realRender = scope.render;
  scope.render = (...args) => { scope.renderCount += 1; return realRender(...args); };
  scope.injectWhenReady = () => scope.render();
  return scope;
}

function previewState(scope) {
  return Object.fromEntries([
    "nonMainKeyword", "nonMainResults", "nonMainBusy", "nonMainError", "nonMainSearched", "nonMainSearchSeq",
  ].map((key) => [key, scope.state[key]]));
}

function ownerHarness(source, label) {
  const scope = harness(source);
  scope.location = new URL(scope.location.href);
  scope.state.whitelist = ["420"];
  scope.DEFAULT_AUTO_WATCH_THRESHOLD = 50;
  scope.DEFAULT_LONG_VIDEO_EPISODE_OFFSET_SECONDS = 7200;
  scope.state.autoWatchThresholds = { 420: 20, 42: 90 };
  scope.state.longVideoEpisodeOffsets = { "mid:420": 600, "mid:42": 3600 };
  const anchor = {
    mid: "420", textContent: "旧频道", closest: () => null,
    getAttribute(name) { return name === "href" ? "https://space.bilibili.com/" + this.mid : ""; },
  };
  scope.document.querySelector = selector => selector.startsWith(".up-name[") ? anchor : null;
  scope.document.querySelectorAll = selector => selector === "a[href*='space.bilibili.com/42']" ? [anchor] : [];
  runInSandbox(functions(source, [
    "getPageInitialState", "getPageOwnerInfo", "matchesVideoAid", "getInitialOwnerInfo", "getPrimaryDomOwnerInfo",
    "findDomOwnerByRole", "uniqueElements", "isNonOwnerSpaceAnchor", "ownerInfoFromAnchor",
    "findDomOwnerNameByMid", "getSpaceMidFromHref", "getOwnerNameNearAnchor", "cleanOwnerName", "isSuspiciousOwnerName",
    "isWhitelistedPage", "isWhitelistedOwner", "getWhitelistCandidates", "matchesWhitelistEntry", "getBvIdFromUrl",
    "normalizeWhitelistToken", "sanitizeWhitelistToken", "isSuspiciousWhitelistToken", "getPreferredWhitelistCandidate",
    "getAutoWatchScopeKey", "getAutoWatchThreshold", "normalizeAutoWatchThreshold", "getLongVideoOwnerInfo",
    "getLongVideoOwnerKey", "getLongVideoOffsetSeconds", "normalizeLongVideoOffsetSeconds",
    ...(label === "extension" ? ["getBridgedInitialState", "toInitialStateCompat"] : []),
  ]), scope);
  const collector = { URL, location: scope.location };
  if (label === "extension") {
    runInSandbox(functions(readSource(path.join(repoRoot, "extension", "background.js")), [
      "collectBilibiliPublicPageState", "normalizeBilibiliPublicPageState",
      "normalizeBilibiliStateHref", "normalizeNumericId", "normalizePublicText",
    ]), collector);
  }
  const snapshot = (bvid, owner, aid, root = {}) => {
    const initial = { ...root, videoData: { bvid, owner, aid } };
    if (label === "extension") {
      collector.__INITIAL_STATE__ = initial;
      const raw = collector.collectBilibiliPublicPageState();
      const normalized = collector.normalizeBilibiliPublicPageState(raw);
      for (const state of [raw, normalized]) assert.doesNotMatch(JSON.stringify(state), /"aid":/);
      scope.bridgedInitialStateHref = scope.location.href;
      scope.bridgedInitialState = scope.toInitialStateCompat(normalized);
    } else scope.window.__INITIAL_STATE__ = initial;
  };
  return { scope, anchor, snapshot };
}

async function settle(request, response, reject = false) {
  if (reject) request.reject(response);
  else request.resolve(response);
  await new Promise(setImmediate);
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(file);

  test(label + ": the next BV can settle before its uploader card is replaced", async () => {
    const { scope, anchor, snapshot } = ownerHarness(source, label);
    snapshot("BV1TEST", { mid: 420, name: "旧频道" });
    assert.equal(scope.shouldRenderFullPanel(), true);
    assert.equal(scope.getAutoWatchThreshold(), 20);
    assert.equal(scope.getLongVideoOffsetSeconds(), 600);

    scope.location.href = "https://www.bilibili.com/video/BV1NEXT?p=2";
    scope.nextRawTitle = "第2话 另一部动画";
    snapshot("BV1NEXT", { mid: 42, name: "新频道" });
    scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
    scope.timers[0].callback();
    await new Promise(setImmediate);
    assert.equal(scope.state.routeRefreshPending, false);
    assert.equal(scope.state.routeSelectionKey, "/VIDEO/BV1NEXT:p2");
    assert.deepEqual({
      page: scope.isWhitelistedPage(), owner: scope.isWhitelistedOwner(), full: scope.shouldRenderFullPanel(),
      candidate: scope.getPreferredWhitelistCandidate(), threshold: scope.getAutoWatchThreshold(),
      offset: scope.getLongVideoOffsetSeconds(), requests: scope.requests.length,
    }, { page: false, owner: false, full: false, candidate: "42", threshold: 90, offset: 3600, requests: 0 });

    // A later rename from the right uploader is still authoritative across parts.
    scope.location.search = "?p=3";
    snapshot("BV1NEXT", { mid: 42, name: "新频道" });
    anchor.mid = "42";
    anchor.textContent = "改名后的频道";
    assert.equal(scope.getPageOwnerInfo().name, "改名后的频道");
    assert.equal(scope.getLongVideoOffsetSeconds(), 3600);
    scope.state.whitelist = ["42"];
    assert.equal(scope.shouldRenderFullPanel(), true);
  });

  test(label + ": an empty uploader slot waits for its owner, without disabling ordinary ownerless pages", () => {
    const { scope, snapshot } = ownerHarness(source, label);
    snapshot("BV1TEST", {});
    scope.document.querySelector = () => null;
    assert.equal(scope.getAutoWatchThreshold(), 50);
    assert.ok(!scope.state.waitingForOwnerCard);
    const slot = {};
    scope.document.querySelector = selector => selector === ".up-info-container, .up-panel-container" ? slot : null;
    assert.equal(scope.getPageOwnerInfo().mid, "");
    assert.equal(scope.state.waitingForOwnerCard, slot);
    assert.equal(scope.state.ownerCards.has(slot), false);
    snapshot("BV1TEST", { mid: 42, name: "新频道" });
    assert.equal(scope.getAutoWatchThreshold(), 90);
    assert.equal(scope.state.waitingForOwnerCard, slot);
    scope.state.waitingForOwnerCard = null;
    assert.equal(scope.getPageOwnerInfo().mid, "42");
    assert.ok(!scope.state.waitingForOwnerCard);
  });

  test(label + ": removing an old uploader in stages and rewriting tracking parameters cannot enable a fallback threshold", () => {
    const { scope, anchor, snapshot } = ownerHarness(source, label);
    scope.document.addEventListener = scope.hookHistoryNavigation = noop;
    scope.MutationObserver = class { observe() {} };
    runInSandbox(functions(source, ["observeRouteChanges"]), scope);
    scope.observeRouteChanges();
    snapshot("BV1TEST", { mid: 420 });
    assert.equal(scope.getPageOwnerInfo().mid, "420");
    scope.location.href = "https://www.bilibili.com/video/BVNEW/";
    scope.refreshPageContext();
    assert.equal(scope.getPageOwnerInfo().mid, "");
    assert.equal(scope.state.waitingForOwnerCard, anchor);
    const slot = { isConnected: true };
    anchor.isConnected = false;
    scope.document.querySelector = selector => selector === ".up-info-container, .up-panel-container" ? slot : null;
    scope.state.resumeOwnerCard();
    assert.equal(scope.state.waitingForOwnerCard, slot);
    slot.isConnected = false;
    scope.document.querySelector = () => null;
    scope.state.resumeOwnerCard();
    assert.equal(scope.state.waitingForOwnerCard, slot);
    for (const search of ["?spm_id_from=changed", "?p=2"]) {
      scope.location.search = search;
      scope.refreshPageContext();
      assert.equal(scope.state.waitingForOwnerCard, slot);
    }
    scope.location.pathname = "/video/BVTHIRD/";
    scope.refreshPageContext();
    assert.equal(scope.state.waitingForOwnerCard, null);
    assert.equal(scope.state.replacingOwnerCard, false);
  });

  test(label + ": a mounted uploader card only covers the confirmed archive until the new owner arrives", () => {
    const { scope, anchor, snapshot } = ownerHarness(source, label);
    snapshot("BV1TEST", { mid: 420, name: "旧频道" });
    assert.equal(scope.isWhitelistedPage(["420"], true), true);
    scope.location.href = "https://www.bilibili.com/video/BV1D4bV6AE8p/?p=2";
    scope.state.pageKey = scope.getPageKey();
    scope.state.routeSelectionKey = scope.getCurrentRouteSelectionKey();
    for (const entry of ["420", "旧频道"]) assert.equal(scope.isWhitelistedPage([entry], true), false);
    assert.equal(scope.isWhitelistedPage(["BV1D4bV6AE8p"], true), true);
    assert.equal(scope.getAutoWatchThreshold(), scope.DEFAULT_AUTO_WATCH_THRESHOLD);
    assert.equal(scope.getLongVideoOffsetSeconds(), scope.DEFAULT_LONG_VIDEO_EPISODE_OFFSET_SECONDS);
    anchor.mid = "42";
    anchor.textContent = "新频道";
    assert.equal(scope.isWhitelistedPage(["42"], true), true);
    assert.equal(scope.getLongVideoOffsetSeconds(), 3600);
    snapshot("BV1D4bV6AE8p", { mid: 420, name: "旧频道" });
    assert.equal(scope.isWhitelistedPage(["420"], true), true);
    assert.equal(scope.getAutoWatchThreshold(), 20);
  });

  test(label + ": conflicting archive IDs cannot authorize a recycled uploader card or its replacement link", () => {
    const { scope, anchor, snapshot } = ownerHarness(source, label);
    const slot = {};
    anchor.closest = selector => selector === ".up-info-container, .up-panel-container" ? slot : null;
    snapshot("BV1TEST", { mid: 420 });
    assert.equal(scope.isWhitelistedPage(["420"], true), true);
    scope.location.href = "https://www.bilibili.com/video/BV1D4bV6AE8p/";
    scope.state.pageKey = scope.getPageKey();
    scope.state.routeSelectionKey = scope.getCurrentRouteSelectionKey();
    snapshot("BV1D4bV6AE8p", { mid: 420 }, undefined, { bvid: "BV1TEST" });
    for (const link of [anchor, { ...anchor }]) {
      scope.document.querySelector = selector => selector.startsWith(".up-name[") ? link : null;
      assert.equal(scope.isWhitelistedPage(["420"], true), false);
      assert.equal(scope.state.waitingForOwnerCard, link);
    }
    snapshot("BV1D4bV6AE8p", { mid: 42 });
    assert.equal(scope.isWhitelistedPage(["42"], true), true);
    assert.equal(scope.getAutoWatchThreshold(), 90);
  });

  test(label + ": AV navigation cannot use a missing or conflicting archive identity for its uploader", () => {
    const { scope, anchor, snapshot } = ownerHarness(source, label);
    const old = { mid: 420, name: "旧频道" };
    snapshot("BV1TEST", old);
    assert.equal(scope.shouldRenderFullPanel(), true);
    scope.location.href = "https://www.bilibili.com/video/av0001002/";
    scope.state.pageKey = scope.getPageKey();
    scope.state.routeSelectionKey = scope.getCurrentRouteSelectionKey();
    scope.document.querySelector = () => null;
    for (const [aid, root] of [[undefined], [1001], [1002, { aid: 1001 }], [1002, { bvid: "BV1NEXT" }]]) {
      snapshot("BV1TEST", old, aid, root);
      assert.equal(scope.shouldRenderFullPanel(), false);
      assert.equal(scope.isWhitelistedOwner(), false);
      assert.equal(scope.getAutoWatchThreshold(), 50);
      assert.equal(scope.getLongVideoOffsetSeconds(), 7200);
      assert.ok(!scope.state.waitingForOwnerCard);
      assert.equal(scope.isWhitelistedPage(["/video/av1002"], true), true);
    }
    const slot = {};
    scope.document.querySelector = selector => selector === ".up-info-container, .up-panel-container" ? slot : null;
    snapshot("BV1TEST", old);
    assert.equal(scope.getPageOwnerInfo().mid, "");
    assert.equal(scope.state.waitingForOwnerCard, slot);
    scope.document.querySelector = selector => selector.startsWith(".up-name[") ? anchor : null;
    anchor.mid = "42";
    anchor.textContent = "新频道";
    assert.equal(scope.getAutoWatchThreshold(), 90);
    scope.document.querySelector = () => null;
    snapshot("BV1NEXT", old, "av001002");
    assert.equal(scope.getAutoWatchThreshold(), 20);
  });

  test(label + ": an AV cannot inherit the same link redrawn inside the previous BV uploader card", () => {
    const { scope, anchor, snapshot } = ownerHarness(source, label);
    const slot = {};
    anchor.closest = selector => selector.includes(".up-info-container") ? slot : null;
    const owner = { mid: 420, name: "旧频道" };
    snapshot("BV1TEST", owner);
    assert.equal(scope.isWhitelistedOwner(), true);
    scope.location.href = "https://www.bilibili.com/video/av1002/";
    scope.state.pageKey = scope.getPageKey();
    scope.state.routeSelectionKey = scope.getCurrentRouteSelectionKey();
    const clone = { ...anchor };
    scope.document.querySelector = selector => selector.startsWith(".up-name[") ? clone : null;
    snapshot("BV1TEST", owner);
    assert.equal(scope.isWhitelistedOwner(), false);
    assert.equal(scope.state.waitingForOwnerCard, clone);
    snapshot("BV1NEXT", owner);
    assert.equal(scope.isWhitelistedOwner(), true, "a new snapshot can confirm another upload by the same author");
  });

  test(label + ": only a verified AV may supersede the old uploader card", async () => {
    const { scope, anchor, snapshot } = ownerHarness(source, label);
    scope.location.href = "https://www.bilibili.com/video/av1001";
    scope.state.pageKey = scope.getPageKey();
    scope.state.routeSelectionKey = scope.getCurrentRouteSelectionKey();
    snapshot("BV1TEST", { mid: 420, name: "旧频道" }, 1001);
    assert.equal(scope.shouldRenderFullPanel(), true);

    scope.location.href = "https://www.bilibili.com/video/av0001002/?p=2";
    scope.nextRawTitle = "第2话 另一部动画";
    const owner = { mid: 42, name: "新频道" };
    for (const aid of [1001, undefined, "ep1002", [1002]]) {
      snapshot("BV1NEXT", owner, aid);
      assert.equal(scope.getPreferredWhitelistCandidate(), "420");
      assert.equal(scope.getLongVideoOffsetSeconds(), 600);
    }
    snapshot("BV1NEXT", owner, 1002);
    scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
    scope.timers[0].callback();
    await new Promise(setImmediate);
    assert.equal(scope.state.routeRefreshPending, false);
    assert.deepEqual({
      page: scope.isWhitelistedPage(), owner: scope.isWhitelistedOwner(), full: scope.shouldRenderFullPanel(),
      candidate: scope.getPreferredWhitelistCandidate(), threshold: scope.getAutoWatchThreshold(),
      offset: scope.getLongVideoOffsetSeconds(), requests: scope.requests.length,
    }, { page: false, owner: false, full: false, candidate: "42", threshold: 90, offset: 3600, requests: 0 });

    snapshot("", owner, "av001002");
    assert.equal(scope.getPreferredWhitelistCandidate(), "42");
    anchor.mid = "42";
    anchor.textContent = "改名后的频道";
    assert.equal(scope.getPageOwnerInfo().name, "改名后的频道");
  });

  test(label + ": an uploader from a different BV or without a UID cannot replace the current card", () => {
    const { scope, snapshot } = ownerHarness(source, label);
    snapshot("BV1NEXT", { mid: 42, name: "其他频道" });
    assert.equal(scope.getPreferredWhitelistCandidate(), "420");
    assert.equal(scope.getLongVideoOffsetSeconds(), 600);
    snapshot("BV1TEST", { name: "其他频道" });
    assert.equal(scope.getPreferredWhitelistCandidate(), "420");
    if (label === "userscript") {
      // The extension's MAIN collector already normalizes both forms.
      scope.window.__INITIAL_STATE__ = { bvid: "BV1TEST", owner: { mid: "unknown" } };
      assert.equal(scope.getPreferredWhitelistCandidate(), "420");
      scope.window.__INITIAL_STATE__.owner.mid = 42;
      assert.equal(scope.getPreferredWhitelistCandidate(), "42");
    }
  });

  test(label + ": an uploader name lookup cannot use a longer UID with the same prefix", () => {
    const { scope, anchor, snapshot } = ownerHarness(source, label);
    scope.document.querySelector = () => null;
    scope.state.whitelist = ["旧频道"];
    snapshot("BV1TEST", { mid: 42 });
    assert.equal(scope.getPageOwnerInfo().name, "");
    assert.equal(scope.isWhitelistedPage(), false);
    anchor.mid = "42";
    assert.equal(scope.isWhitelistedPage(), true);
  });

  test(label + ": malformed automatic candidates leave a retryable preview instead of publishing invalid rows", async () => {
    const scope = harness(source);
    scope.ensureNonMainPreviewSearch("示例动画");
    await settle(scope.requests[0], { data: [{ id: [101] }] });
    assert.equal(scope.state.nonMainBusy, false);
    assert.match(scope.state.nonMainError, /搜索.*异常/);
    assert.equal(scope.state.nonMainResults.length, 0);
    scope.retryNonMainPreviewSearch();
    await settle(scope.requests[1], { data: [{ id: 202 }] });
    assert.equal(scope.state.nonMainResults[0].id, 202);
  });

  test(`${label}: tracking-only URL updates unlock on bridge readiness without a delayed pass or another preview search`, async () => {
    const scope = harness(source);
    const bridge = deferred();
    scope.refreshPageInitialState = () => bridge.promise;
    scope.state.nonMainKeyword = "示例动画";
    scope.state.nonMainResults = [{ id: 101, name: "示例动画" }];
    scope.state.nonMainSearched = true;
    const preview = previewState(scope);
    const seq = scope.routeRefreshSeq;
    scope.location.href = "https://www.bilibili.com/video/BV1TEST?p=1&spm_id_from=new&from_spmid=tracking";
    scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
    assert.equal(scope.state.routeRefreshPending, true, "the bridge must still refresh its href-bound snapshot");
    assert.equal(scope.timers.length, 0, "tracking metadata does not need the 350/900/1800/3000ms DOM settle loop");
    assert.equal(scope.requests.length, 0);
    bridge.resolve();
    await new Promise(setImmediate);
    assert.equal(scope.state.routeRefreshPending, false);
    assert.equal(scope.state.busy, false);
    assert.equal(scope.panel.inert, false);
    assert.equal(scope.routeRefreshSeq, seq + 2, "href-bound manual requests are expired even for tracking updates");
    assert.equal(scope.invalidationCount, 1);
    assert.equal(scope.timers.length, 0);
    assert.equal(scope.requests.length, 0);
    assert.deepEqual(previewState(scope), preview);
  });

  test(`${label}: only new video selections wait for the latest local playback preferences`, async () => {
    for (const [previous, target] of [
      ["", "BV1TEST?p=2"], ["", "BV1NEXT?p=1"], ["/", "av321?p=1"],
    ]) {
      const scope = harness(source);
      const ready = deferred(), selected = [], access = deferred();
      let checks = 0;
      scope.syncAiBindingSearch = () => {};
      scope.state.aiTitles = {
        sync() {}, keyword() {}, inputKeyword() {}, footer() { return ""; },
        reconcileAccess() { checks++; return access.promise; },
      };
      if (previous) scope.state.routeSelectionKey = previous;
      scope.state.prepareVideoSelection = key => { selected.push(key); return ready.promise; };
      scope.location.href = "https://www.bilibili.com/video/" + target;
      scope.nextRawTitle = "第2话 新动画";
      scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
      assert.deepEqual(selected, [scope.getCurrentRouteSelectionKey()]);
      scope.timers[0].callback();
      await new Promise(setImmediate);
      assert.equal(scope.state.routeRefreshPending, true);
      assert.equal(scope.requests.length, 0);
      ready.resolve();
      await new Promise(setImmediate);
      assert.equal(scope.state.routeRefreshPending, true, "the new selection still needs its current AI settings");
      access.resolve();
      await new Promise(setImmediate);
      assert.equal(scope.state.routeRefreshPending, false);
      assert.equal(scope.state.routeSelectionKey, selected[0]);
      scope.location.href += "&spm_id_from=tracking";
      scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
      await new Promise(setImmediate);
      assert.equal(selected.length, 1, "tracking updates should not repeat storage reads");
      assert.equal(checks, 1);
    }
  });

  test(label + ": a quick return to the last part checks it again and shares the read across tracking changes", async () => {
    const scope = harness(source);
    const last = scope.state.routeSelectionKey, ready = deferred(), selected = [];
    scope.state.prepareVideoSelection = key => { selected.push(key); return ready.promise; };
    scope.location.href = "https://www.bilibili.com/video/BV1TEST?p=2";
    scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
    const next = scope.getCurrentRouteSelectionKey();
    scope.location.href += "&spm_id_from=tracking";
    scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
    scope.location.href = "https://www.bilibili.com/video/BV1TEST?p=1";
    scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
    scope.location.href += "&spm_id_from=tracking";
    scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
    await new Promise(setImmediate);
    assert.deepEqual(selected, [next, last]);
    assert.equal(scope.state.routeRefreshPending, true);
    ready.resolve();
    await new Promise(setImmediate);
    assert.equal(scope.state.routeRefreshPending, false);
    assert.equal(scope.state.routeSelectionKey, last);
  });

  test(`${label}: a same-BV part change still locks the panel and waits for route settlement`, () => {
    const scope = harness(source);
    const seq = scope.routeRefreshSeq;
    scope.location.href = "https://www.bilibili.com/video/BV1TEST?p=2&spm_id_from=new";
    scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
    assert.equal(scope.state.routeRefreshPending, true);
    assert.equal(scope.state.busy, true);
    assert.equal(scope.panel.inert, true);
    assert.equal(scope.routeRefreshSeq, seq + 1);
    assert.equal(scope.timers.length, 4);
    assert.equal(scope.invalidationCount, 1);
  });

  test(`${label}: a title change on the same route still uses the DOM settlement passes`, () => {
    const scope = harness(source);
    scope.location.href = "https://www.bilibili.com/video/BV1TEST?p=1&spm_id_from=new";
    scope.nextRawTitle = "第1话 新动画";
    scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
    assert.equal(scope.state.routeRefreshPending, true);
    assert.equal(scope.timers.length, 4, "a title transition is not merely tracking metadata");
  });

  test(`${label}: a sidebar selection ahead of the URL prevents a tracking update from settling playback early`, () => {
    const scope = harness(source);
    scope.isVideoCollectionSelectionAheadOfRoute = () => true;
    scope.location.href = "https://www.bilibili.com/video/BV1TEST?p=1&spm_id_from=new";
    scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
    assert.equal(scope.state.routeRefreshPending, true);
    assert.equal(scope.panel.inert, true);
    assert.equal(scope.timers.length, 4, "the new sidebar selection still needs the route and H1 to catch up");
    scope.render();
    assert.equal(scope.requests.length, 0, "the previous playback selection cannot start a preview during navigation");
  });

  test(`${label}: a sidebar navigation beginning while the metadata bridge awaits falls back to normal route settlement`, async () => {
    const scope = harness(source);
    const bridge = deferred();
    let sidebarAhead = false;
    scope.refreshPageInitialState = () => bridge.promise;
    scope.isVideoCollectionSelectionAheadOfRoute = () => sidebarAhead;
    const oldPageKey = scope.state.pageKey;
    const oldSelectionKey = scope.state.routeSelectionKey;
    scope.location.href = "https://www.bilibili.com/video/BV1TEST?p=1&spm_id_from=new";
    scope.scheduleRouteRefresh(scope.state.rawTitle, oldPageKey);
    assert.equal(scope.state.routeRefreshPending, true);
    assert.equal(scope.timers.length, 0, "the initial metadata selection may wait directly on its bridge");
    sidebarAhead = true;
    bridge.resolve();
    await new Promise(setImmediate);
    assert.equal(scope.state.routeRefreshPending, true, "a newer sidebar selection must invalidate the bridge's original fast-path decision");
    assert.equal(scope.panel.inert, true);
    assert.equal(scope.state.pageKey, oldPageKey);
    assert.equal(scope.state.routeSelectionKey, oldSelectionKey);
    assert.equal(scope.requests.length, 0, "the obsolete selection cannot search or become bindable");
    assert.equal(scope.timers.length, 4, "the new navigation uses normal DOM settlement passes");
    const timers = scope.timers.splice(0).sort((left, right) => left.delay - right.delay);
    timers[0].callback();
    await new Promise(setImmediate);
    assert.equal(scope.state.routeRefreshPending, true, "the sidebar has changed but the route and H1 have not");
    scope.location.href = "https://www.bilibili.com/video/BV1NEXT?p=1";
    sidebarAhead = false;
    timers[1].callback();
    await new Promise(setImmediate);
    assert.equal(scope.state.routeRefreshPending, true, "a new BV route still displaying the old H1 cannot settle yet");
    assert.equal(scope.requests.length, 0);
    scope.nextRawTitle = "第1话 新动画";
    timers[2].callback();
    await new Promise(setImmediate);
    assert.equal(scope.state.routeRefreshPending, false);
    assert.equal(scope.panel.inert, false);
    assert.equal(scope.state.pageKey, scope.getPageKey());
    assert.equal(scope.state.routeSelectionKey, scope.getCurrentRouteSelectionKey());
    assert.equal(scope.requests.length, 1);
    assert.equal(scope.requests[0].options.body.keyword, "新动画");
    await settle(scope.requests[0], { data: [{ id: 202, name: "新动画" }] });
    timers[3].callback();
    await new Promise(setImmediate);
    assert.equal(scope.requests.length, 1, "the final superseded pass cannot search again");
  });

  test(`${label}: repeated real renders during route waiting defer the preview until one settled search`, async () => {
    const scope = harness(source);
    const oldTitle = scope.state.rawTitle;
    const oldPageKey = scope.state.pageKey;
    scope.location.href = "https://www.bilibili.com/video/BV1TEST?p=2";
    scope.scheduleRouteRefresh(oldTitle, oldPageKey);
    const seq = scope.routeRefreshSeq;
    for (let count = 0; count < 5; count += 1) scope.render();
    assert.equal(scope.requests.length, 0, "waiting renders must not send an unusable preview request");
    assert.equal(scope.state.nonMainBusy, false);
    assert.equal(scope.state.nonMainSearchSeq, 3);
    scope.refreshAfterRouteChange(seq, oldTitle, oldPageKey, false);
    assert.equal(scope.state.routeRefreshPending, false);
    assert.equal(scope.panel.inert, false);
    assert.equal(scope.requests.length, 1);
    assert.equal(scope.requests[0].options.body.keyword, "示例动画");
    for (let count = 0; count < 5; count += 1) scope.render();
    assert.equal(scope.requests.length, 1, "the in-flight settled search is reused");
    await settle(scope.requests[0], { data: [{ id: 101, name: "示例动画" }] });
    for (const { callback } of scope.timers.splice(0)) callback();
    await new Promise(setImmediate);
    scope.render();
    assert.equal(scope.requests.length, 1, "late route passes and completed-preview renders cannot search again");
    assert.equal(scope.state.nonMainResults[0].id, 101);
  });

  for (const mode of ["inline", "raw"]) {
    for (const status of ["complete", "busy", "error"]) {
      test(`${label}: ${mode} preview refresh preserves same-keyword ${status} state and reuses its search`, async () => {
        const scope = harness(source, mode);
        if (status === "busy") {
          scope.ensureNonMainPreviewSearch("示例动画");
        } else {
          scope.state.nonMainKeyword = "示例动画";
          scope.state.nonMainSearched = true;
          scope.state.nonMainResults = status === "complete" ? [{ id: 101, name: "示例动画" }] : [];
          scope.state.nonMainError = status === "error" ? "previous preview failure" : "";
        }
        const before = previewState(scope);
        const requestCount = scope.requests.length;
        scope.nextRawTitle = "第2话 示例动画";
        scope.refreshPageContext();
        assert.equal(scope.state.rawTitle, scope.nextRawTitle);
        assert.deepEqual(previewState(scope), before);
        assert.equal(scope.state.nonMainResults, before.nonMainResults, "retain already displayed candidates by identity");
        scope.render();
        assert.equal(scope.requests.length, requestCount);
        if (status === "busy") {
          await settle(scope.requests[0], { data: [{ id: 101, name: "示例动画" }] });
          assert.equal(scope.state.nonMainResults[0].id, 101, "the retained request can still complete");
          assert.equal(scope.state.nonMainBusy, false);
          scope.render();
          assert.equal(scope.requests.length, 1);
        }
      });
    }
  }

  test(`${label}: page preview preservation derives its title while the previous route's binding is still present`, () => {
    const scope = harness(source);
    scope.state.subjectId = 999;
    scope.state.subject = { id: 999, name: "previous bound series" };
    scope.displaySubjectName = (subject) => subject.name;
    scope.state.nonMainKeyword = "示例动画";
    scope.state.nonMainResults = [{ id: 101, name: "示例动画" }];
    scope.state.nonMainSearched = true;
    const before = previewState(scope);
    assert.equal(scope.getInlineAutoPreviewKeyword(), "", "the display helper is gated by the previous binding");
    assert.equal(scope.suggestSearchKeyword(), "previous bound series");
    scope.nextRawTitle = "第2话 示例动画";
    scope.refreshPageContext();
    assert.deepEqual(previewState(scope), before, "page refresh must derive the new title without the old subject gate");
  });

  for (const rejectOld of [false, true]) {
    test(`${label}: changed preview keyword expires an old ${rejectOld ? "failure" : "success"} before searching the new title`, async () => {
      const scope = harness(source);
      scope.ensureNonMainPreviewSearch("示例动画");
      const oldSeq = scope.state.nonMainSearchSeq;
      scope.nextRawTitle = "第1话 新动画";
      scope.refreshPageContext();
      assert.equal(scope.state.pageTitle, "新动画");
      assert.equal(scope.state.nonMainKeyword, "");
      assert.equal(scope.state.nonMainResults.length, 0);
      assert.equal(scope.state.nonMainError, "");
      assert.equal(scope.state.nonMainBusy, false);
      assert.equal(scope.state.nonMainSearched, false);
      assert.equal(scope.state.nonMainSearchSeq, oldSeq + 1);
      scope.render();
      assert.equal(scope.requests.length, 2);
      assert.equal(scope.requests[1].options.body.keyword, "新动画");
      await settle(scope.requests[1], { data: [{ id: 202, name: "新动画" }] });
      const latest = previewState(scope);
      const renders = scope.renderCount;
      await settle(scope.requests[0], rejectOld ? new Error("obsolete preview failed") : { data: [{ id: 101 }] }, rejectOld);
      assert.deepEqual(previewState(scope), latest);
      assert.equal(scope.state.nonMainResults[0].id, 202);
      assert.equal(scope.renderCount, renders, "an expired response cannot replace or rerender the latest preview");
      assert.equal(scope.nonMainPreviewRequests.size, 0);
      scope.render();
      assert.equal(scope.requests.length, 2);
    });
  }
}
