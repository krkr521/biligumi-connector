"use strict";

const assert = require("node:assert/strict");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");

const PARENT_SUBJECT = 246430;
// Fixture id only: these tests do not call Bangumi or modify browser storage.
const MINI_SUBJECT = 999001;
const BASE_KEY = "bili:md28224078";
const MINI_KEY = `${BASE_KEY}|section:元祖迷你`;
const seriesTitle = "BanG Dream! 梦想协奏曲 第三季";
const clone = (value) => JSON.parse(JSON.stringify(value));

function createSandbox(source, extension) {
  const storage = {
    bindings: { [BASE_KEY]: PARENT_SUBJECT },
    subjects: {
      [PARENT_SUBJECT]: { names: [seriesTitle] },
      [MINI_SUBJECT]: { names: ["元祖！BanG Dream！", "元祖！バンドリちゃん"] },
    },
    mappings: {},
  };
  const scope = {
    console, storage, section: "元祖迷你", routeRefreshSeq: 1, subjectSearchSeq: 0, subjectBindRequestSeq: 0, bindingsUpdateQueue: Promise.resolve(),
    BINDINGS_LOCK_NAME: "test-bindings", navigator: {},
    location: { pathname: "/bangumi/play/ss29308", href: "https://www.bilibili.com/bangumi/play/ss29308" },
    state: { subjectId: PARENT_SUBJECT, pageKey: MINI_KEY, message: "", bindingGuardMessage: "", bindings: {}, bindingSubjects: {}, searchResults: [] },
    STORAGE: { bindings: "bindings", bindingSubjects: "subjects", collectionMappings: "mappings" },
    readJsonValue: (key, fallback) => clone(storage[key] || fallback),
    readJsonValueFresh: async (key, fallback) => clone(storage[key] || fallback),
    writeJsonValue: (key, value) => { storage[key] = clone(value); },
    writeJsonValueAsync: async (key, value) => { storage[key] = clone(value); },
    isOfficialBangumiPage: () => true,
    getCurrentLongVideoPartBindingKey: () => "",
    getCurrentCollectionPartContext: () => null,
    getCurrentCollectionLayoutContext: () => null,
    normalizeCollectionMappings: (value) => value,
    normalizeBindingSubjects: (value) => value,
    buildCollectionRangeBindingProposal: async () => null,
    buildLongVideoRangeGroupBindingProposal: async () => null,
    getStoredSubjectDeclaredTotalEpisodeCount: () => null,
    resetSubjectSessionState(id) { scope.state.subjectId = id; }, refreshCurrentEpisodeRecognitionState: () => {},
    loadSubjectBundle: async () => {}, render: () => {},
    getOfficialBangumiBaseBindingKeys: () => [BASE_KEY],
    getSeriesTitle: () => seriesTitle,
    getPageOwnerInfo: () => ({}),
    shouldUseRawTitleForPreview: () => false,
    cleanTitle: (value) => String(value || "").trim(),
    normalizeTitleText: (value) => String(value || "").replace(/-番剧.*$/, ""),
    normalizeBindingToken: (value) => String(value || "").toLowerCase().replace(/\s+/g, ""),
    getCurrentRouteKey: () => scope.location.pathname,
    getBvIdFromUrl: () => "",
    getStableBiliSubjectKey: () => BASE_KEY,
  };
  Object.assign(scope, {
    getOfficialBangumiDistinctSectionTitle: () => scope.section,
    getPageTitle: () => `${seriesTitle}${scope.section}${scope.episode || 47}-番剧`,
    resolveCurrentPageTitle: () => `${seriesTitle} ${scope.section}`.trim(),
  });
  const names = [
    "normalizeBindings", "isUsableBindingEvidence", "normalizeBindingEpisodeTotal",
    "getCurrentBinding", "canReuseOfficialDirectBinding", "bindSubject", "resolveLongVideoBindingSubject", "getBindingKeysForCurrentPage", "getDirectBindingKeysForCurrentPage",
    "getOfficialBangumiSectionBindingKeys", "getOfficialBangumiSectionBindingKey", "getOfficialBangumiContextTitle",
    "getTitleBindingInfo", "getTitleEdition", "getTitleBindingKey", "getTitleBindingTitleToken", "doesCurrentTitleMatchSubjectEvidence",
    "isTitleEvidenceMatch", "hasTitleSeasonConflict", "getTitleSeasonNumber", "getTitleSeasonEvidence", "parseChineseTitleNumber", "parseChineseNumber", "normalizeTitleMatchToken",
    "getTitleSubdivisionInfo", "hasTitleSubdivisionConflict",
    "getTitleBigramDice", "extractAnimeWorkTitle", "extractQuotedWorkTitle", "migrateCurrentBindingKeys", "withBindingsLock",
    "captureRouteContext", "isRouteContextCurrent", "ensureRouteContext", "updateBindings", "mergeBindingKeys",
  ];
  runInSandbox(names.map((name) => extractFunction(source, name, { async: source.includes(`  async function ${name}(`) })).join("\n"), scope);
  return scope;
}

function createSeasonSwitchSandbox(source, label) {
  const scope = createSandbox(source, label === "extension");
  const timers = new Map();
  const noop = () => {};
  const link = () => ({ getAttribute: () => "/bangumi/media/md" + scope.mediaId });
  Object.assign(scope, {
    URL, section: "", mediaId: "28224078", title: seriesTitle,
    getPageTitle: () => scope.title + " 第1集",
    getSeriesTitle: () => scope.title, resolveCurrentPageTitle: () => scope.title,
    getCurrentSeasonSearchKeyword: () => scope.title,
    getPageInitialState: () => ({ season_id: 29308, media_id: 28224078 }),
    document: { querySelector: link, querySelectorAll: () => [link()] },
    window: { setTimeout: (fn, ms) => timers.set(ms, fn) },
    isCurrentVideoAutoProgressDisabled: () => true, isVideoCollectionSelectionAheadOfRoute: () => false,
    capturePanelRouteDraft: () => null,
    invalidatePageInitialState: noop, refreshPageInitialState: noop, removeModal: noop, settleInlineConfirm: noop,
    refreshBangumiStatus: noop, resetAutoWatchObservationState: noop, clearLongVideoBindingPrompt: noop,
    panelLoadProgress: { loadId: 1 }, finishPanelLoad: noop, refreshOpedSkipButton: noop,
    refreshDanmakuFavoriteButtons: noop, injectWhenReady: noop,
  });
  const names = ["getPathToken", "stripBiliPrefix", "getOfficialBangumiMediaIdFromDom", "getInitialBangumiIds", "getStableBiliSubjectKey",
    "getOfficialBangumiBaseBindingKeys", "getPageKey", "getCurrentRouteKey", "getCurrentRouteSelectionKey",
    "refreshPageContext", "refreshAfterRouteChange", "scheduleRouteRefresh"];
  runInSandbox(names.map(name => extractFunction(source, name)).join("\n"), scope);
  const visit = token => {
    scope.location.pathname = "/bangumi/play/" + token;
    scope.location.href = "https://www.bilibili.com" + scope.location.pathname;
  };
  return { scope, timers, visit };
}

require("node:test")("userscript: a new EP must not read a previous episode or overwrite its season while the DOM loads", async () => {
  const source = readSource(USERSCRIPT_PATH);
  const { scope, timers, visit } = createSeasonSwitchSandbox(source, "userscript");
  scope.window.__INITIAL_STATE__ = {
    season_id: 29308, media_id: 28224078, season_title: seriesTitle,
    epInfo: { id: 5161246, title: "第47集" },
  };
  Object.assign(scope, {
    getActiveEpisodeNodeText: () => "", getOfficialBangumiProgressEpisodeNo: () => null,
    getCurrentPartNoFromUrl: () => null,
  });
  runInSandbox(["getPageInitialState", "refreshPageInitialState", "invalidatePageInitialState",
    "getSeriesTitle", "getOfficialBangumiMediaTitleFromDom", "getActiveEpisodeText"]
    .map(name => extractFunction(source, name)).join("\n"), scope);
  visit("ep5161246");
  scope.refreshPageContext();
  scope.state.subjectId = scope.getCurrentBinding();
  await scope.bindingsUpdateQueue;
  assert.equal(scope.state.subjectId, PARENT_SUBJECT);
  assert.equal(scope.getActiveEpisodeText(), "第47集");
  const navigate = async token => {
    visit(token);
    scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
    for (const run of timers.values()) {
      run();
      await Promise.resolve();
      await scope.bindingsUpdateQueue;
    }
  };
  await navigate("ss29308");
  assert.equal(scope.state.subjectId, PARENT_SUBJECT, "the verified EP and SS share the same media");
  assert.equal(scope.storage.bindings["bili:ss29308"], PARENT_SUBJECT);
  scope.document = { querySelector: () => null, querySelectorAll: () => [] };
  scope.title = "另一部动画";
  await navigate("ep999999");
  assert.equal(scope.state.subjectId, null);
  assert.equal(scope.getActiveEpisodeText(), "");
  assert.equal(scope.storage.bindings[scope.getTitleBindingKey()], undefined);
  await scope.bindSubject(MINI_SUBJECT);
  assert.equal(scope.storage.bindings["/bangumi/play/ep999999"], MINI_SUBJECT);
  assert.equal(scope.storage.bindings["bili:ss29308"], PARENT_SUBJECT);
  scope.window.__INITIAL_STATE__ = { epInfo: { id: 999999, title: "第2集" }, season_id: 88888 };
  assert.equal(scope.getActiveEpisodeText(), "第2集", "the current episode is readable when it arrives");
});

async function checkSeasonSwitch(source, label) {
  for (const stage of ["delayed", "title-first", "same-title", "stale-at-timeout", "bound-at-timeout", "same-season-ep", "ep-first", "ep-at-timeout", "ep-to-same-ss"]) {
    const { scope, timers, visit } = createSeasonSwitchSandbox(source, label);
    const fromEP = stage.startsWith("ep-");
    if (fromEP) visit("ep5161246");
    scope.refreshPageContext();
    scope.state.subjectId = scope.getCurrentBinding();
    await scope.bindingsUpdateQueue;
    assert.equal(scope.storage.bindings["bili:ss29308"], fromEP ? undefined : PARENT_SUBJECT);
    const sameSeason = stage === "same-season-ep" || stage === "ep-to-same-ss";
    const destination = stage === "bound-at-timeout" ? MINI_SUBJECT : null;
    if (destination) scope.storage.bindings["bili:ss99999"] = destination;
    visit(sameSeason ? (fromEP ? "ss29308" : "ep5161246") : "ss99999");
    scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
    const newTitle = "无关联的新作品";
    for (const [ms, run] of timers) {
      if (ms === 350 && (stage === "title-first" || destination)) scope.title = newTitle;
      if (ms === 900 && !sameSeason && !stage.endsWith("-timeout")) {
        scope.mediaId = "888888";
        if (stage !== "same-title") scope.title = newTitle;
      }
      run();
      await Promise.resolve();
      await scope.bindingsUpdateQueue;
      if (sameSeason) {
        assert.equal(scope.state.routeRefreshPending, false, "same-season EP can use the unchanged live media");
        assert.equal(scope.state.subjectId, PARENT_SUBJECT);
      } else {
        if (ms < 3000 && scope.mediaId === "28224078") {
          assert.equal(scope.state.routeRefreshPending, true, label + " " + stage + " waits for the new season");
        }
        assert.notEqual(scope.storage.bindings["bili:ss99999"], PARENT_SUBJECT, label + " " + stage);
      }
    }
    assert.equal(scope.state.routeRefreshPending, false, "the forced pass must still settle");
    if (sameSeason) continue;
    assert.equal(scope.state.subjectId, destination, stage);
    assert.equal(scope.getCurrentBinding(), destination, "late reads must not resurrect the previous media");
    scope.mediaId = "888888";
    scope.title = newTitle;
    scope.refreshPageContext();
    assert.equal(scope.getCurrentBinding(), destination);
    await scope.bindingsUpdateQueue;
    visit("ep88888");
    scope.refreshPageContext();
    assert.equal(scope.getCurrentBinding(), destination, "EP inherits only a confirmed new season binding");
    await scope.bindingsUpdateQueue;
    assert.equal(scope.storage.bindings[BASE_KEY], PARENT_SUBJECT);
    assert.notEqual(scope.storage.bindings["bili:md888888"], PARENT_SUBJECT);
    assert.notEqual(scope.storage.bindings[scope.getTitleBindingKey()], PARENT_SUBJECT);
  }
}

(async () => {
  const userscript = readSource(USERSCRIPT_PATH);
  const extension = readSource(EXTENSION_PATH);
  for (const name of ["getCurrentBinding", "canReuseOfficialDirectBinding"]) {
    assert.equal(extractFunction(extension, name), extractFunction(userscript, name), `${name}: keep both implementations aligned`);
  }
  for (const [label, source] of [["userscript", userscript], ["extension", extension]]) {
    await checkSeasonSwitch(source, label);
    for (const stage of ["proposal", "lock"]) {
      const delayed = createSandbox(source, label === "extension");
      delayed.section = "";
      delayed.state.pageKey = BASE_KEY;
      if (stage === "proposal") {
        delayed.buildCollectionRangeBindingProposal = async () => { delayed.section = "元祖迷你"; return null; };
      } else {
        delayed.navigator.locks = { request: async (_name, _options, callback) => {
          delayed.section = "元祖迷你";
          return callback();
        } };
      }
      await assert.rejects(delayed.bindSubject(MINI_SUBJECT), /重新确认绑定/);
      assert.deepEqual(delayed.storage.bindings, { [BASE_KEY]: PARENT_SUBJECT }, label + " " + stage);
      assert.equal(delayed.state.subjectId, PARENT_SUBJECT);
    }
    const scope = createSandbox(source, label === "extension");
    // A distinct, unbound section never borrows the parent's existing S3 binding.
    assert.equal(scope.getCurrentBinding(), null);
    assert.equal(scope.getTitleBindingInfo().seasonNo, 3, "fixture preserves the parent-season evidence which caused the regression");
    await scope.bindSubject(MINI_SUBJECT);
    assert.equal(scope.storage.bindings[MINI_KEY], MINI_SUBJECT, "manual bind persists the exact section key");
    assert.equal(scope.storage.bindings[BASE_KEY], PARENT_SUBJECT, "binding the mini section preserves the parent anime binding");

    for (const episode of [44, 47, 44]) {
      scope.episode = episode;
      scope.routeRefreshSeq += 1;
      scope.location.pathname = episode === 44 ? "/bangumi/play/ep5161246" : "/bangumi/play/ss29308";
      scope.location.href = `https://www.bilibili.com${scope.location.pathname}`;
      scope.state.subjectId = null;
      scope.state.bindings = {};
      scope.state.bindingSubjects = {};
      scope.state.pageKey = scope.getOfficialBangumiSectionBindingKey();
      assert.equal(scope.state.pageKey, MINI_KEY);
      assert.equal(scope.getCurrentBinding(), MINI_SUBJECT, `${label}: episode ${episode} retrieves the saved mini binding with loaded name evidence`);
      assert.equal(scope.state.bindingGuardMessage, "");
    }

    scope.section = "其他短篇";
    scope.state.pageKey = scope.getOfficialBangumiSectionBindingKey();
    assert.equal(scope.getCurrentBinding(), null, "a different section cannot inherit the mini binding");
    assert.equal(scope.canReuseOfficialDirectBinding(MINI_SUBJECT, MINI_KEY), false, "a stale section key cannot claim the exemption");
    assert.equal(scope.canReuseOfficialDirectBinding(MINI_SUBJECT, `${BASE_KEY}|section:不存在的分区`), false);

    scope.section = "";
    scope.state.pageKey = BASE_KEY;
    assert.equal(scope.getCurrentBinding(), PARENT_SUBJECT, "returning to the main anime retrieves its own S3 binding");
    scope.storage.bindings[BASE_KEY] = MINI_SUBJECT;
    assert.equal(scope.getCurrentBinding(), null, "a non-S3 subject under the plain parent key is still rejected");
    assert.match(scope.state.bindingGuardMessage, /切换季度/);
    assert.equal(scope.canReuseOfficialDirectBinding(MINI_SUBJECT, BASE_KEY), false);
  }
  console.log("official section binding persistence tests passed");
})().catch((error) => { console.error(error); process.exitCode = 1; });

function createOfficialAliasSandbox(source, label) {
  const scope = createSandbox(source, label === "extension");
  const link = (id) => ({ getAttribute: () => "/bangumi/media/md" + id });
  Object.assign(scope, {
    section: "", mediaId: "28224078",
    // The SPA started on another season. Unbinding must not guess an SS
    // alias from this old value, even when both seasons use the same ID.
    getPageInitialState: () => ({ season_id: 8800, media_id: 8801 }),
    document: {
      querySelector: () => scope.mediaId ? link(scope.mediaId) : null,
      querySelectorAll: () => scope.mediaId ? [link(scope.mediaId)] : [link("8801"), link("8802")],
    },
    requestInlineConfirm: async () => true, clearLongVideoEpisodeModeDecision: async () => {},
    removeSubjectInfoPanel: () => {}, removeCharacterStrip: () => {},
    getCurrentLongVideoBindingSource: () => null, getCollectionPartBindingKey: () => "",
    getCrossOwnerTitleBinding: () => null, getNonMainTitleBinding: () => null,
    async visit(route) {
      scope.location.pathname = "/bangumi/play/" + route;
      scope.location.href = "https://www.bilibili.com" + scope.location.pathname;
      scope.routeRefreshSeq++;
      scope.state.routeSelectionKey = scope.location.pathname;
      scope.state.pageKey = scope.getPageKey();
      scope.state.subjectId = scope.getCurrentBinding();
      await scope.bindingsUpdateQueue;
      return scope.state.subjectId;
    },
  });
  const names = [
    "getPathToken", "stripBiliPrefix", "getOfficialBangumiMediaIdFromDom", "getInitialBangumiIds", "getStableBiliSubjectKey",
    "getOfficialBangumiBaseBindingKeys", "getPageKey", "canReuseTitleBinding", "getTitleBindingSubjectIdsByToken",
  ];
  runInSandbox([...names.map((name) => extractFunction(source, name)),
    extractFunction(source, "unbindSubject", { async: true })].join("\n"), scope);
  return scope;
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const { test } = require("node:test");
  test(label + ": an intermediate EP cannot lend its media to the next SS when the initial page still describes a different season", async () => {
    for (const mode of ["stale", "absent", "same-title", "known", "return"]) {
      const { scope, visit, timers } = createSeasonSwitchSandbox(readSource(file), label);
      const navigate = async (token, update) => {
        visit(token);
        timers.clear();
        scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
        for (const [ms, run] of timers) {
          update(ms);
          run();
          await Promise.resolve();
          await scope.bindingsUpdateQueue;
          if (token.startsWith("ss") && ms === 350) {
            assert.equal(scope.state.routeRefreshPending, mode !== "known", mode);
          }
        }
      };
      scope.storage.bindings["bili:md888888"] = MINI_SUBJECT;
      scope.refreshPageContext();
      scope.state.subjectId = scope.getCurrentBinding();
      await scope.bindingsUpdateQueue;
      assert.equal(scope.state.subjectId, PARENT_SUBJECT);
      const title = "元祖！BanG Dream！";
      await navigate("ep88888", () => {
        scope.mediaId = "888888";
        scope.title = title;
        if (mode === "known") scope.getPageInitialState = () => ({ season_id: 88888, media_id: 888888 });
        if (mode === "absent") scope.getPageInitialState = () => ({});
      });
      assert.equal(scope.state.subjectId, MINI_SUBJECT);

      const season = mode === "known" ? "ss88888" : mode === "return" ? "ss29308" : "ss99999";
      const nextTitle = mode === "return" ? seriesTitle : mode === "stale" || mode === "absent" ? "无关联的新作品" : title;
      await navigate(season, ms => {
        if (ms === 350) scope.title = nextTitle;
        if (ms === 900 && mode !== "known" && mode !== "absent") {
          scope.mediaId = mode === "return" ? "28224078" : "999999";
        }
      });
      const expected = mode === "known" ? MINI_SUBJECT : mode === "return" ? PARENT_SUBJECT : null;
      assert.equal(scope.state.subjectId, expected, mode);
      if (mode === "absent") scope.mediaId = "999999"; // later than the final route timer
      scope.refreshPageContext();
      assert.equal(scope.getCurrentBinding(), expected, mode);
      await scope.bindingsUpdateQueue;
      assert.equal(scope.storage.bindings["bili:ss29308"], PARENT_SUBJECT);
      assert.equal(scope.storage.bindings["bili:md888888"], MINI_SUBJECT);
      assert.equal(scope.storage.bindings["bili:ss99999"], undefined);
      assert.equal(scope.storage.bindings["bili:md999999"], undefined);
      if (mode === "known") assert.equal(scope.storage.bindings["bili:ss88888"], MINI_SUBJECT);
      if (mode === "stale" || mode === "absent") assert.equal(scope.storage.bindings[scope.getTitleBindingKey()], undefined);
    }
  });

  for (const section of ["", "元祖迷你"]) {
    test(label + ": an EP unbind survives an SS revisit for " + (section || "the main series"), async () => {
      const scope = createOfficialAliasSandbox(readSource(file), label);
      const id = section ? MINI_SUBJECT : PARENT_SUBJECT;
      const mediaKey = section ? MINI_KEY : BASE_KEY;
      const seasonKey = mediaKey.replace(BASE_KEY, "bili:ss29308");
      const otherKey = section ? BASE_KEY : MINI_KEY;
      const unrelated = { [otherKey]: id, "bili:ss8800": PARENT_SUBJECT, "bili:md8801": PARENT_SUBJECT, "title:123|other": id };
      scope.storage.bindings = { ...unrelated };
      scope.section = section;
      assert.equal(await scope.visit("ss29308"), null);
      await scope.bindSubject(id);
      assert.equal(scope.storage.bindings[seasonKey], id);
      assert.equal(scope.storage.bindings[mediaKey], id);
      if (!section) scope.storage.subjects = {};
      assert.equal(await scope.visit("ep5161246"), id);
      await scope.unbindSubject();
      assert.equal(await scope.visit("ep5161246"), null);
      scope.mediaId = "";
      assert.equal(await scope.visit("ss29308"), null, "the old SS cannot revive the binding before the media link loads");
      assert.equal(scope.storage.bindings[scope.getTitleBindingKey()], undefined, "the title cannot be repopulated either");
      scope.mediaId = "28224078";
      assert.equal(await scope.visit("ss29308"), null, "the old SS alias must not restore a deleted media binding");
      // A migration queued before unbinding in another tab can still have a valid source and URL.
      await scope.mergeBindingKeys(scope.getBindingKeysForCurrentPage(), id, seasonKey, scope.captureRouteContext());
      assert.equal(scope.storage.bindings[mediaKey], undefined);
      assert.equal(scope.storage.bindings[scope.getTitleBindingKey()], undefined);
      for (const [key, value] of Object.entries(unrelated)) assert.equal(scope.storage.bindings[key], value, key);
      scope.mediaId = "8801";
      scope.section = "";
      assert.equal(await scope.visit("ss8800"), PARENT_SUBJECT);
      scope.mediaId = "28224078";
      scope.section = section;
      assert.equal(await scope.visit("ep5161246"), null);
      await scope.bindSubject(id);
      assert.equal(scope.storage.bindings["unbound:" + mediaKey], undefined);
      assert.equal(await scope.visit("ss29308"), id);
    });
  }

  test(label + ": an EP replacement updates only its known matching SS alias, including the exact section", async () => {
    for (const section of ["", "元祖迷你"]) {
      const scope = createOfficialAliasSandbox(readSource(file), label);
      scope.section = section;
      scope.storage.subjects = {};
      const media = section ? MINI_KEY : BASE_KEY;
      const season = media.replace(BASE_KEY, "bili:ss29308");
      const other = section ? BASE_KEY : MINI_KEY;
      const unrelated = { [other]: PARENT_SUBJECT, [other.replace(BASE_KEY, "bili:ss29308")]: PARENT_SUBJECT,
        "bili:ss8800": PARENT_SUBJECT };
      scope.storage.bindings = { ...unrelated, [media]: PARENT_SUBJECT, [season]: PARENT_SUBJECT };
      await scope.visit("ss29308");
      assert.equal(await scope.visit("ep5161246"), PARENT_SUBJECT);
      await scope.bindSubject(MINI_SUBJECT);
      scope.mediaId = "";
      assert.equal(await scope.visit("ss29308"), MINI_SUBJECT);
      for (const [key, value] of Object.entries(unrelated)) assert.equal(scope.storage.bindings[key], value, key);
      scope.mediaId = "28224078";
      assert.equal(await scope.visit("ep5161246"), MINI_SUBJECT);
    }
  });

  test(label + ": an SS edit with a temporarily missing media link updates the confirmed duplicate only", async () => {
    for (const mode of ["unbind", "replace", "unknown"]) {
      const scope = createOfficialAliasSandbox(readSource(file), label);
      scope.storage.subjects = {};
      scope.storage.bindings["bili:ss29308"] = PARENT_SUBJECT;
      scope.storage.bindings["bili:md8801"] = PARENT_SUBJECT;
      if (mode !== "unknown") await scope.visit("ss29308");
      scope.mediaId = "";
      assert.equal(await scope.visit("ss29308"), PARENT_SUBJECT);
      if (mode === "replace") await scope.bindSubject(MINI_SUBJECT);
      else await scope.unbindSubject();
      assert.equal(scope.storage.bindings["bili:md8801"], PARENT_SUBJECT);
      scope.mediaId = "28224078";
      assert.equal(await scope.visit("ep5161246"), mode === "unknown" ? PARENT_SUBJECT
        : mode === "replace" ? MINI_SUBJECT : null, mode);
    }
  });

  test(label + ": an EP never edits a guessed SS or a season rebound in another tab", async () => {
    for (const mode of ["unknown", "replaced", "bind-race", "unbind-race"]) {
      const scope = createOfficialAliasSandbox(readSource(file), label);
      const season = "bili:ss29308";
      scope.storage.bindings[season] = PARENT_SUBJECT;
      scope.storage.bindings["bili:ss8800"] = PARENT_SUBJECT;
      if (mode !== "unknown") await scope.visit("ss29308");
      if (mode === "replaced") scope.storage.bindings[season] = MINI_SUBJECT;
      assert.equal(await scope.visit("ep5161246"), PARENT_SUBJECT);
      if (mode.endsWith("-race")) {
        scope.refreshCurrentBindingIfChanged = () => true;
        scope.navigator.locks = { request: async (_name, _options, callback) => {
          scope.storage.bindings[season] = MINI_SUBJECT;
          return callback();
        } };
      }
      if (mode === "bind-race") await assert.rejects(scope.bindSubject(111111), /重新确认绑定/);
      else await scope.unbindSubject();
      assert.equal(scope.storage.bindings[season], mode === "unknown" ? PARENT_SUBJECT : MINI_SUBJECT, mode);
      assert.equal(scope.storage.bindings["bili:ss8800"], PARENT_SUBJECT, mode);
      assert.equal(scope.storage.bindings[BASE_KEY], mode.endsWith("-race") ? PARENT_SUBJECT : undefined, mode);
      if (mode === "unknown") assert.equal(scope.storage.bindings["unbound:" + BASE_KEY], PARENT_SUBJECT);
      if (mode === "replaced") {
        scope.storage.subjects = {};
        assert.equal(await scope.visit("ss29308"), MINI_SUBJECT, "a later SS replacement must remain usable");
      }
    }
  });

  test(label + ": an official EP with ambiguous media links cannot inherit a same-title binding", async () => {
    const scope = createOfficialAliasSandbox(readSource(file), label);
    scope.mediaId = "";
    const titleKey = scope.getTitleBindingKey();
    scope.storage.bindings[titleKey] = PARENT_SUBJECT;
    assert.equal(await scope.visit("ep5161246"), null);
    assert.equal(scope.canReuseTitleBinding(PARENT_SUBJECT), true, "ordinary title inference would accept this name");
    assert.equal(scope.storage.bindings["/bangumi/play/ep5161246"], undefined);
    await scope.bindSubject(PARENT_SUBJECT);
    assert.equal(await scope.visit("ep5161246"), PARENT_SUBJECT, "an explicit EP binding remains usable");
    assert.equal(await scope.visit("ep5161247"), null);
    scope.mediaId = "28224078";
    assert.equal(await scope.visit("ep5161247"), PARENT_SUBJECT, "the exact media binding works once metadata arrives");
  });

  test(label + ": unbinding both official aliases allows an SS rebind before the media link loads", async () => {
    const scope = createOfficialAliasSandbox(readSource(file), label);
    assert.equal(await scope.visit("ss29308"), PARENT_SUBJECT);
    await scope.unbindSubject();
    assert.equal(scope.storage.bindings[BASE_KEY], undefined);
    assert.equal(scope.storage.bindings["bili:ss29308"], undefined);
    scope.mediaId = "";
    assert.equal(await scope.visit("ss29308"), null);
    await scope.bindSubject(PARENT_SUBJECT);
    scope.mediaId = "28224078";
    assert.equal(await scope.visit("ss29308"), PARENT_SUBJECT);
    assert.equal(await scope.visit("ep5161246"), PARENT_SUBJECT);
  });
}
