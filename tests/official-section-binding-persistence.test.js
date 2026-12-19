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
    "getTitleBindingInfo", "getTitleBindingKey", "getTitleBindingTitleToken", "doesCurrentTitleMatchSubjectEvidence",
    "isTitleEvidenceMatch", "hasTitleSeasonConflict", "getTitleSeasonNumber", "parseChineseTitleNumber", "parseChineseNumber", "normalizeTitleMatchToken",
    "getTitleSubdivisionInfo", "hasTitleSubdivisionConflict",
    "getTitleBigramDice", "extractAnimeWorkTitle", "extractQuotedWorkTitle", "migrateCurrentBindingKeys", "withBindingsLock",
    "captureRouteContext", "isRouteContextCurrent", "ensureRouteContext", "updateBindings", "mergeBindingKeys",
  ];
  runInSandbox(names.map((name) => extractFunction(source, name, { async: source.includes(`  async function ${name}(`) })).join("\n"), scope);
  return scope;
}

(async () => {
  const userscript = readSource(USERSCRIPT_PATH);
  const extension = readSource(EXTENSION_PATH);
  for (const name of ["getCurrentBinding", "canReuseOfficialDirectBinding"]) {
    assert.equal(extractFunction(extension, name), extractFunction(userscript, name), `${name}: keep both implementations aligned`);
  }
  for (const [label, source] of [["userscript", userscript], ["extension", extension]]) {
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
      scope.state.pageKey = scope.getPageKey();
      scope.state.subjectId = scope.getCurrentBinding();
      await scope.bindingsUpdateQueue;
      return scope.state.subjectId;
    },
  });
  const names = [
    "getPathToken", "stripBiliPrefix", "getOfficialBangumiMediaIdFromDom", "getStableBiliSubjectKey",
    "getOfficialBangumiBaseBindingKeys", "getPageKey", "canReuseTitleBinding", "getTitleBindingSubjectIdsByToken",
  ];
  runInSandbox([...names.map((name) => extractFunction(source, name)),
    extractFunction(source, "unbindSubject", { async: true })].join("\n"), scope);
  return scope;
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const { test } = require("node:test");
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
