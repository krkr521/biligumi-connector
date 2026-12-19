"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, extractConstants, runInSandbox } = require("./_source");

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function install(source, names, sandbox) {
  runInSandbox(names.map((name) => extractFunction(source, name, {
    async: source.includes(`  async function ${name}(`),
  })).join("\n"), sandbox);
  return sandbox;
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(file);

  test(`${label}: normalized and EP-prefixed decimal labels still need real split-list evidence`, () => {
    const api = install(source, [
      "normalizeTitleText", "isNonMainEpisodeTitle", "stripTrailingDurationText", "parseChineseNumber",
      "parseCollectionFragment", "normalizeEpisodeSeparators", "hasMultipleEpisodeLabels", "parseCollectionPartTitle", "getQualifiedCollectionPartRows",
    ], extractConstants(source, ["NON_MAIN_EPISODE_PATTERN", "NON_MAIN_KEYWORD_PATTERN", "MAX_COLLECTION_SEGMENTS", "MIN_COLLECTION_PARSED_PARTS"]));
    const rows = (titles) => titles.map((title, index) => ({ title, partNo: index + 1, parsed: api.parseCollectionPartTitle(title) }));
    for (const titles of [
      ["１．１", "２．１", "３．１", "４．１"],
      ["EP1.5", "EP2.5", "EP3.5", "EP4.5"],
      ["1.5:说明", "2.5:说明", "3.5:说明", "4.5:说明"],
    ]) assert.equal(api.getQualifiedCollectionPartRows(rows(titles)).length, 0, titles.join(", "));
    assert.equal(api.getQualifiedCollectionPartRows(rows(["ＥＰ１．１", "ＥＰ１．２", "ＥＰ２．１", "ＥＰ２．２"])).length, 4);
  });

  test(`${label}: newly uploaded previews never inherit the reserved main-episode range`, () => {
    const rule = { seasonKey: "season:4", sourceStart: 12, sourceEnd: 19, targetStart: 1, subjectId: 633836, autoProgress: true };
    let nodes;
    const api = install(source, [
      "normalizeTitleText", "isNonMainEpisodeTitle", "stripTrailingDurationText",
      "normalizeEpisodeSeparators", "hasMultipleEpisodeLabels", "parseCollectionPartTitle", "parseBareCollectionEpisodeTitle", "parseChineseNumber", "parseCollectionFragment",
      "getCollectionPartRows", "getQualifiedCollectionPartRows", "getCurrentCollectionLayoutContext",
      "getCurrentCollectionPartContext", "getCollectionMappingResolution", "getCollectionMappingRule",
      "getCollectionMappedEpisodeNo", "isCurrentCollectionPartAutoMarkEligible",
    ], {
      ...extractConstants(source, ["NON_MAIN_EPISODE_PATTERN", "NON_MAIN_KEYWORD_PATTERN"]),
      MAX_COLLECTION_SEGMENTS: 8, MIN_COLLECTION_PARSED_PARTS: 4, COLLECTION_PART_ROWS_CACHE_MS: 0,
      getBvIdFromUrl: () => "BVABC", getVideoPartListNodes: () => nodes,
      getVideoPartNodeTitle: (node) => node.title,
      isActiveVideoPartNode: (node) => node === nodes.at(-1),
      getCurrentVideoPartContext: () => ({ bvid: "BVABC", partCount: nodes.length, partNo: nodes.length, title: nodes.at(-1).title }),
      parseLongVideoPartTitle: () => null,
      getPageTitle: () => "Re：从零开始的异世界生活 全四季",
      getCollectionMappingRules: () => [rule],
      isCurrentOrdinaryEpisodeCollection: () => false,
      state: { subjectId: 633836, currentEpisodeNumberSource: "ordinal", currentEpisodeNo: 5 },
    });
    for (const title of ["第四季16", "第四季16 决战", "第四季16 预告", "第四季16 总集篇", "第四季16 PV"]) {
      nodes = Array.from({ length: 16 }, (_, index) => ({ title: index === 15 ? title : `第四季${index + 1}` }));
      const special = /预告|总集篇|PV/.test(title);
      const layout = api.getCurrentCollectionLayoutContext();
      const context = api.getCurrentCollectionPartContext();
      assert.equal(layout.currentKind, special ? "unmapped" : "episode", title);
      assert.equal(api.getCollectionMappingResolution(context).rule?.subjectId || null, special ? null : 633836, title);
      assert.equal(api.getCollectionMappedEpisodeNo(context), special ? null : 5, title);
      assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), !special, title);
    }
  });

  function sourceBindingHarness({ pauseStorage = false, changeDuringLookup = false } = {}) {
    const bvid = "BVSAFETYSOURCE";
    let live = {
      bvid, seasonKey: "season:4", seasonNo: 4, partNo: 30, episodeNo: 14, title: "第四季14",
      collectionTitle: "Re：从零开始的异世界生活 全四季", groupStart: 1, groupEnd: 15,
      groupLogicalEpisodeCount: 15, segmentCount: 1, fragmentIndex: 1,
      sourceEpisodes: Array.from({ length: 15 }, (_, index) => ({
        episodeNo: index + 1, partNo: index + 17, fragmentIndex: 1, fragmentCount: 1, title: "第四季" + (index + 1),
      })),
    };
    const shown = deferred();
    const storageEntered = deferred();
    const storageGate = deferred();
    const storage = { mappings: {}, bindings: {} };
    const writes = [];
    const activations = [];
    let confirmations = 0;
    const api = {
      subjectSearchSeq: 0, subjectBindRequestSeq: 0, routeRefreshSeq: 1, MAX_COLLECTION_SEGMENTS: 8,
      state: { pageKey: "unchanged-url", token: "same-token", subjectId: 999, collectionMappings: {}, bindings: {} },
      LONG_VIDEO_BIND_WAIT_TIMEOUT_MS: 8000, PANEL_ID: "panel", SETTINGS_ID: "settings",
      STORAGE: { collectionMappings: "mappings", bindings: "bindings" },
      captureRouteContext: () => ({ pageKey: "unchanged-url", routeSeq: 1 }),
      isRouteContextCurrent: () => true, ensureRouteContext() {},
      getActiveVideoElement: () => null,
      getLongVideoBindReadinessForSubject: async () => ({ action: "bind" }),
      getBindingKeysForCurrentPage: () => [],
      getCurrentBinding: () => null,
      getCollectionPartRows() {},
      getCurrentCollectionPartContext: () => {
        // Model the normal short-lived cache, including reused nodes whose text changes.
        if (!api.getCollectionPartRows.cache) api.getCollectionPartRows.cache = structuredClone(live);
        return api.getCollectionPartRows.cache;
      },
      getCollectionMappingResolution: () => ({ rule: null, ambiguous: false }),
      getCollectionMappingRules: () => [],
      getSubjectDeclaredTotalEpisodeCountForMapping: async () => {
        if (changeDuringLookup) live = { ...live, episodeNo: 5, title: "第四季5" };
        return 8;
      },
      getSubjectMainEpisodeInfoForMapping: async () => ({ episodeCount: 8, hasEpisodeZero: false }),
      isCollectionRangeMappingEligible: () => true,
      inferCollectionRangeBindingStart: async () => null,
      getStoredSubjectDeclaredTotalEpisodeCount: () => 8,
      isOrdinaryEpisodeCollectionForTotal: () => false,
      getCollectionPartBindingKey: () => "",
      formatCollectionRangeBindingPrompt: () => "选择第一集",
      document: { getElementById: () => null },
      focusInlineConfirmButton() {},
      render: () => {
        if (api.state.inlineConfirm) {
          confirmations += 1;
          shown.resolve();
        }
      },
      withBindingsLock: async (callback) => {
        storageEntered.resolve();
        if (pauseStorage) await storageGate.promise;
        return callback();
      },
      readJsonValue: (key, fallback) => structuredClone(storage[key] || fallback),
      readJsonValueFresh: async (key, fallback) => structuredClone(storage[key] || fallback),
      writeJsonValue: (key, value) => { storage[key] = structuredClone(value); writes.push(key); },
      writeJsonValueAsync: async (key, value) => { storage[key] = structuredClone(value); writes.push(key); },
      updateBindings: async () => {},
      resetAutoWatchObservationState() {}, clearLongVideoBindingPrompt() {}, finishPanelLoad() {},
      removeSubjectInfoPanel() {}, removeCharacterStrip() {},
      resolveLongVideoBindingSubject: (id) => ({ id }),
      refreshCurrentEpisodeRecognitionState() { activations.push(["recognize", api.state.subjectId]); },
      async loadSubjectBundle() { activations.push(["load", api.state.subjectId]); },
    };
    install(source, [
      "getCollectionBindingSourceSignature", "ensureCollectionBindingSourceCurrent",
      "getCollectionBindingStartOptions", "reviseCollectionRangeBindingProposal", "buildCollectionRangeBindingProposal",
      "normalizeCollectionMappingRule", "normalizeCollectionMappings", "putCollectionMappingRule",
      "sameCollectionMappingRule", "validateCollectionRangeBindingWrite", "updateStoredCollectionMappings", "normalizeBindings",
      "requestInlineConfirm", "settleInlineConfirm", "handleCollectionBindingStartChange",
      "requestBindSubject", "resetSubjectSessionState", "bindSubject",
    ], api);
    return {
      api, shown, storageEntered, storageGate, storage, writes, activations,
      confirmations: () => confirmations,
      change: (update) => { live = update(structuredClone(live)); },
      chooseAndAccept: () => {
        api.handleCollectionBindingStartChange({ isTrusted: true, target: { value: "12" }, stopPropagation() {} });
        api.settleInlineConfirm(true);
      },
    };
  }

  test(label + ": saving a range leaves independent archive, title and part bindings intact", async () => {
    for (const concurrent of [false, true]) {
      const { api, storage, shown, chooseAndAccept, writes } = sourceBindingHarness();
      const part = "bili:BVSAFETYSOURCE:p30";
      const title = "title:123|sample";
      const archive = "/video/BVSAFETYSOURCE";
      storage.bindings = { BVSAFETYSOURCE: 400, [archive]: 400, [part]: 633836, [title]: 500 };
      api.state.bindings = structuredClone(storage.bindings);
      api.getBindingKeysForCurrentPage = () => concurrent ? [part] : [archive, "BVSAFETYSOURCE", title];
      install(source, ["updateBindings"], api);
      const write = api.writeJsonValueAsync;
      api.writeJsonValueAsync = async (key, value) => {
        await write(key, value);
        if (concurrent && key === "mappings") storage.bindings[part] = 888;
      };
      const binding = api.requestBindSubject(633836);
      await shown.promise;
      chooseAndAccept();
      await binding;
      assert.equal(storage.mappings.BVSAFETYSOURCE[0].subjectId, 633836);
      assert.deepEqual(storage.bindings, { BVSAFETYSOURCE: 400, [archive]: 400,
        [part]: concurrent ? 888 : 633836, [title]: 500 });
      assert.deepEqual(writes, ["mappings"]);
    }
  });

  function longVideoBindingHarness() {
    const harness = sourceBindingHarness({ pauseStorage: true });
    const { api, storage } = harness;
    const part = "bili:BVTEST:p1", group = "bili:BVTEST:range:s1:1-8";
    storage.bindings = { [part]: 999, [group]: 101 };
    api.state.bindings = structuredClone(storage.bindings);
    const titles = ["S1 1-4", "S1 5-8"];
    Object.assign(api, {
      getBindingKeysForCurrentPage: () => [part],
      getCurrentCollectionPartContext: () => null,
      buildCollectionRangeBindingProposal: async () => null,
      getSubjectMainEpisodeCountForMapping: async () => 8,
      getVideoPartListNodes: () => titles,
      getVideoPartNodeTitle: title => title,
      getCurrentVideoPartContext: () => ({ bvid: "BVTEST", partNo: 1, partCount: 2, ...api.parseLongVideoPartTitle(titles[0]) }),
      formatLongVideoRangeGroupBindingPrompt: () => "确认范围",
    });
    install(source, ["updateBindings", "buildLongVideoRangeGroupBindingProposal", "getCurrentLongVideoRangeGroupContext",
      "isExplicitLongVideoPartRange", "normalizeEpisodeSeparators", "hasMultipleEpisodeLabels", "parseLongVideoPartTitle", "parseChineseNumber", "applyLongVideoRangeGroupBinding"], api);
    return { ...harness, part, group, titles };
  }

  test(label + ": a long-video part rebind cannot recreate a range another tab removed", async () => {
    for (const change of ["removed", "rebound", "unchanged", "confirmed"]) {
      const { api, storage, part, group, shown, storageEntered, storageGate } = longVideoBindingHarness();
      if (change === "confirmed") delete storage.bindings[group];
      const binding = api.bindSubject(101);
      if (change === "confirmed") {
        await shown.promise;
        api.settleInlineConfirm(true);
      }
      await storageEntered.promise;
      if (change === "removed") delete storage.bindings[group];
      if (change === "rebound") storage.bindings[group] = 303;
      storageGate.resolve();
      await binding;
      assert.equal(storage.bindings[group], change === "removed" ? undefined : change === "rebound" ? 303 : 101, change);
      assert.equal(storage.bindings[part], ["rebound", "removed"].includes(change) ? 101 : undefined, change);
      assert.equal(api.state.subjectId, 101);
    }
  });

  test(label + ": the same group endpoints cannot hide changed part boundaries during a long-video bind", async () => {
    const { api, storage, titles, storageEntered, storageGate, writes } = longVideoBindingHarness();
    const original = structuredClone(storage.bindings);
    const binding = api.bindSubject(101);
    await storageEntered.promise;
    titles.splice(0, 2, "S1 1-3", "S1 4-8");
    storageGate.resolve();
    await assert.rejects(binding, /分P.*变化/);
    assert.deepEqual(storage.bindings, original);
    assert.deepEqual(writes, []);
    assert.equal(api.state.subjectId, 999);
  });

  test(label + ": a stale unbind cannot remove the new part or group, clear its mode or claim success", async () => {
    for (const change of ["rebind", "removed", "fallback", "override", "boundaries", "navigation"]) {
      const { api, storage, part, group, titles, shown, storageEntered, storageGate, writes } = longVideoBindingHarness();
      if (change === "override") {
        delete storage.bindings[part];
        api.state.bindings = structuredClone(storage.bindings);
        api.state.subjectId = 101;
      }
      let cleared = false;
      Object.assign(api, {
        getCurrentLongVideoPartBindingKey: () => part,
        clearLongVideoEpisodeModeDecision: async () => { cleared = true; },
        refreshCurrentBindingIfChanged: () => {
          api.state.subjectId = storage.bindings[part] || storage.bindings[group] || null;
          return true;
        },
      });
      install(source, ["unbindSubject", "getCurrentLongVideoBindingSource"], api);
      const task = api.unbindSubject();
      await shown.promise;
      if (change === "rebind") storage.bindings[part] = 202;
      api.settleInlineConfirm(true);
      await storageEntered.promise;
      if (change === "removed") delete storage.bindings[part];
      if (change === "fallback") storage.bindings[group] = 303;
      if (change === "override") storage.bindings[part] = 404;
      if (change === "boundaries") titles.splice(0, 2, "S1 1-3", "S1 4-8");
      if (change === "navigation") api.state.routeRefreshPending = true;
      const before = structuredClone(storage.bindings);
      storageGate.resolve();
      await task;
      assert.deepEqual(writes, [], change);
      assert.deepEqual(storage.bindings, before, change);
      assert.equal(cleared, false, change);
      assert.equal(api.state.subjectId, before[part] || before[group], change);
      if (change !== "navigation") assert.match(api.state.message, /变化|重新确认/, change);
    }
  });

  test(label + ": removing a mapping reveals the saved part and retires its mapped episode", async () => {
    const { api, storage, shown } = sourceBindingHarness();
    const bvid = "BVSAFETYSOURCE", part = "bili:" + bvid + ":p30";
    const rule = { id: "season:4:12-19", seasonKey: "season:4", sourceStart: 12, sourceEnd: 19, targetStart: 1,
      subjectId: 101, segmentCount: 1, autoProgress: true, targetEpisodeZero: false };
    storage.bindings[part] = 101;
    storage.mappings[bvid] = [{ ...rule }];
    Object.assign(api.state, { subjectId: 101, currentEpisodeNo: 3 });
    Object.assign(api, {
      getCollectionMappingRule: () => rule, getCollectionPartBindingKey: () => part,
      getCurrentBinding: () => { api.state.bindings = storage.bindings; return storage.bindings[part]; },
      clearLongVideoEpisodeModeDecision: async () => assert.fail("the part remains bound"),
      clearCollectionSegmentProgressForRule: async () => {},
      refreshCurrentBindingIfChanged: () => false,
      refreshCurrentEpisodeRecognitionState: () => { api.state.currentEpisodeNo = null; },
    });
    install(source, ["unbindSubject", "removeCollectionMappingRule", "formatCollectionSourceRange"], api);
    const task = api.unbindSubject();
    await shown.promise;
    api.settleInlineConfirm(true);
    await task;
    assert.equal(api.state.subjectId, 101);
    assert.equal(api.state.currentEpisodeNo, null);
    assert.deepEqual(storage.mappings, {});
    assert.equal(storage.bindings[part], 101);
    assert.match(api.state.message, /独立绑定/);
  });

  test(label + ": removing a range immediately restores an eligible archive binding, just like a reload", async () => {
    const { api, storage, shown, activations } = sourceBindingHarness();
    const bvid = "BVSAFETYSOURCE";
    const rule = { id: "default:4", seasonKey: "default", sourceStart: 4, sourceEnd: 6, targetStart: 1,
      subjectId: 200, segmentCount: 1, autoProgress: true, targetEpisodeZero: false };
    storage.bindings[bvid] = 100;
    storage.mappings[bvid] = [{ ...rule }];
    Object.assign(api.state, { subjectId: 200, currentEpisodeNo: 1 });
    Object.assign(api, {
      getCurrentCollectionPartContext: () => ({ bvid, partNo: 4, episodeNo: 4, seasonKey: "default", groupStart: 1, groupEnd: 6 }),
      getCollectionMappingRule: () => storage.mappings[bvid]?.[0] || null,
      getDirectBindingKeysForCurrentPage: () => [bvid],
      getStoredSubjectDeclaredTotalEpisodeCount: id => id === 100 ? 6 : 3,
      normalizeBindingSubjects: value => value, canReuseOfficialDirectBinding: () => true, shouldRenderFullPanel: () => true,
      showError: assert.fail, clearCollectionSegmentProgressForRule: async () => {},
      clearLongVideoEpisodeModeDecision: async () => assert.fail("the archive still owns this video"),
    });
    install(source, ["unbindSubject", "removeCollectionMappingRule", "formatCollectionSourceRange", "getCurrentBinding",
      "refreshCurrentBindingIfChanged", "getCollectionPartDirectBindingSubjectId", "getCurrentDirectBindingSubjectId",
      "getCollectionLogicalEpisodeCount", "isOrdinaryEpisodeCollectionForTotal", "getCollectionPartBindingKey"], api);
    const task = api.unbindSubject();
    await shown.promise;
    api.settleInlineConfirm(true);
    await task;
    assert.equal(api.state.subjectId, 100);
    assert.equal(api.getCurrentBinding(), 100);
    assert.deepEqual(activations, [["recognize", 100], ["load", 100]]);
    assert.match(api.state.message, /整条视频/);
    assert.deepEqual(storage.mappings, {});
  });

  test(label + ": cleanup failures cannot leave an already removed mapping active in the panel", async () => {
    for (const failure of ["progress", "mode"]) {
      const { api, storage, shown } = sourceBindingHarness();
      const bvid = "BVSAFETYSOURCE";
      const rule = { id: "season:4:12-19", seasonKey: "season:4", sourceStart: 12, sourceEnd: 19, targetStart: 1,
        subjectId: 101, segmentCount: 2, autoProgress: true, targetEpisodeZero: false };
      storage.mappings[bvid] = [{ ...rule }];
      Object.assign(api.state, { subjectId: 101, currentEpisodeNo: 3 });
      api.getCollectionMappingRule = () => rule;
      api.clearLongVideoEpisodeModeDecision = async () => { if (failure === "mode") throw new Error("offline"); };
      api.clearCollectionSegmentProgressForRule = async () => { if (failure === "progress") throw new Error("offline"); };
      install(source, ["unbindSubject", "removeCollectionMappingRule", "formatCollectionSourceRange"], api);
      const task = api.unbindSubject();
      await shown.promise;
      api.settleInlineConfirm(true);
      await task;
      assert.deepEqual(storage.mappings, {});
      assert.equal(api.state.subjectId, null);
      assert.equal(api.state.currentEpisodeNo, null);
      assert.match(api.state.message, /已删除/);
      assert.match(api.state.error, failure === "progress" ? /分段/ : /长视频/);
    }
  });

  test(label + ": unbinding compares the entire confirmed range under the lock before touching progress", async () => {
    const bvid = "BVSAFETYSOURCE";
    const rule = {
      id: "season:4:12-19", seasonKey: "season:4", sourceStart: 12, sourceEnd: 19, targetStart: 1,
      subjectId: 101, segmentCount: 2, autoProgress: true, targetEpisodeZero: false,
    };
    for (const change of [{ subjectId: 202 }, { targetStart: 2 }, { targetEpisodeZero: true },
      { autoProgress: false }, { segmentCount: 3 }, { sourceEnd: 20 }, "removed", "duplicate", "unchanged"]) {
      const { api, storage, writes, shown, storageEntered, storageGate } = sourceBindingHarness({ pauseStorage: true });
      const oldKey = [bvid, rule.id, 101, 3, 88].join("|");
      const newKey = [bvid, rule.id, 202, 3, 88].join("|");
      const saved = { completed: [1], updatedAt: Date.now() };
      storage.progress = { [oldKey]: saved, [newKey]: saved };
      storage.mappings[bvid] = [{ ...rule }];
      api.STORAGE.collectionSegmentProgress = "progress";
      api.state.subjectId = 101;
      api.getCollectionMappingRule = () => rule;
      api.clearLongVideoEpisodeModeDecision = async () => {};
      Object.assign(api, extractConstants(source, ["COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS", "COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES"]));
      install(source, ["unbindSubject", "removeCollectionMappingRule", "formatCollectionSourceRange",
        "clearCollectionSegmentProgressForRule", "updateStoredCollectionSegmentProgress", "normalizeCollectionSegmentProgress"], api);
      const pending = api.unbindSubject();
      await shown.promise;
      if (change.subjectId) storage.mappings[bvid] = [{ ...rule, ...change }];
      api.settleInlineConfirm(true);
      await storageEntered.promise;
      if (change === "removed") delete storage.mappings[bvid];
      else if (change === "duplicate") storage.mappings[bvid].push({ ...rule, subjectId: 202 });
      else if (typeof change === "object") storage.mappings[bvid] = [{ ...rule, ...change }];
      const before = structuredClone(storage);
      storageGate.resolve();
      if (change === "unchanged") {
        await pending;
        assert.deepEqual(writes, ["mappings", "progress"]);
        assert.deepEqual(storage.mappings, {});
        assert.deepEqual(storage.progress, { [newKey]: saved });
        assert.equal(api.state.subjectId, null);
      } else {
        await assert.rejects(pending, /重新确认解绑/);
        assert.deepEqual(writes, []);
        assert.deepEqual(storage, before);
        assert.equal(api.state.subjectId, 101);
      }
    }
  });

  test(`${label}: source changes during metadata lookup reject the old proposal before showing confirmation`, async () => {
    const harness = sourceBindingHarness({ changeDuringLookup: true });
    await assert.rejects(harness.api.requestBindSubject(633836), /分P列表|当前集已变化/);
    assert.equal(harness.confirmations(), 0);
    assert.deepEqual(harness.writes, []);
    assert.equal(harness.api.state.subjectId, 999);
  });

  test(`${label}: the real manual-first-P bind chain refuses changed source semantics on the same route`, async () => {
    const changes = [
      (live) => ({ ...live, episodeNo: 5, title: "第四季5" }),
      (live) => ({ ...live, seasonKey: "season:5" }),
      (live) => ({ ...live, sourceEpisodes: live.sourceEpisodes.map((row, index) => index === 11 ? { ...row, partNo: 40 } : row) }),
      (live) => ({ ...live, sourceEpisodes: live.sourceEpisodes.map((row, index) => index === 11 ? { ...row, title: "第四季12 总集篇" } : row) }),
      (live) => ({ ...live, sourceEpisodes: live.sourceEpisodes.map((row, index) => index === 11 ? { ...row, fragmentCount: 2 } : row) }),
      (live) => ({ ...live, groupEnd: 16, sourceEpisodes: [...live.sourceEpisodes, { episodeNo: 16, partNo: 32, fragmentIndex: 1, title: "第四季16" }] }),
    ];
    for (const change of changes) {
      const harness = sourceBindingHarness();
      const binding = harness.api.requestBindSubject(633836);
      await harness.shown.promise;
      harness.change(change);
      harness.chooseAndAccept();
      await assert.rejects(binding, /分P列表|当前集已变化/);
      assert.deepEqual(harness.writes, []);
      assert.deepEqual(harness.storage.mappings, {});
      assert.equal(harness.api.state.subjectId, 999, "a stale source must not select a different subject in the current panel");
    }
  });

  test(`${label}: source changes while waiting for the storage lock cannot pass the final write check`, async () => {
    const harness = sourceBindingHarness({ pauseStorage: true });
    const binding = harness.api.requestBindSubject(633836);
    await harness.shown.promise;
    harness.chooseAndAccept();
    await harness.storageEntered.promise;
    harness.change((live) => ({ ...live, episodeNo: 5, title: "第四季5" }));
    harness.storageGate.resolve();
    await assert.rejects(binding, /分P列表|当前集已变化/);
    assert.deepEqual(harness.writes, []);
    assert.deepEqual(harness.storage.mappings, {});
    assert.equal(harness.api.state.subjectId, 999);
  });

  test(`${label}: equivalent DOM rerenders preserve a user's first-P choice and source changes still allow cancel`, async () => {
    const stable = sourceBindingHarness();
    const binding = stable.api.requestBindSubject(633836);
    await stable.shown.promise;
    stable.change((live) => ({
      ...live, unrelatedDomRevision: 2, title: "  " + live.title + "  ",
      sourceEpisodes: live.sourceEpisodes.map((row) => ({ ...row, title: "  " + row.title + "  " })),
    }));
    stable.chooseAndAccept();
    await binding;
    assert.deepEqual(stable.writes, ["mappings"]);
    assert.deepEqual(stable.activations, [["recognize", 633836], ["load", 633836]],
      "refresh the mapped current episode for the new subject before loading its bundle");
    assert.equal(stable.storage.mappings.BVSAFETYSOURCE[0].sourceStart, 12);
    assert.equal(stable.storage.mappings.BVSAFETYSOURCE[0].sourceEnd, 19);

    const canceled = sourceBindingHarness();
    const pending = canceled.api.requestBindSubject(633836);
    await canceled.shown.promise;
    canceled.change((live) => ({ ...live, episodeNo: 5, title: "第四季5" }));
    canceled.api.settleInlineConfirm(false);
    await assert.doesNotReject(pending);
    assert.deepEqual(canceled.writes, []);
    assert.equal(canceled.api.state.subjectId, 999);
  });


  function bindingHarness({ pauseReadiness = false } = {}) {
    const pending = new Map([[101, deferred()], [202, deferred()]]);
    const entered = new Map([[101, deferred()], [202, deferred()]]);
    const confirmations = [];
    const collectionContext = { bvid: "BVSAFETY", seasonKey: "season:4", partNo: 14, episodeNo: 14, groupStart: 1, groupEnd: 15 };
    const api = {
      subjectSearchSeq: 0, subjectBindRequestSeq: 0, routeRefreshSeq: 1,
      state: { pageKey: "same-page", token: "same-token", busy: false, error: "" },
      LONG_VIDEO_BIND_WAIT_TIMEOUT_MS: 8000,
      captureRouteContext: () => ({ pageKey: "same-page", routeSeq: 1 }),
      isRouteContextCurrent: () => true, ensureRouteContext() {},
      getActiveVideoElement: () => null,
      getLongVideoBindReadinessForSubject: async (id) => {
        if (!pauseReadiness) return { action: "bind" };
        entered.get(id).resolve();
        return pending.get(id).promise;
      },
      getBindingKeysForCurrentPage: () => [],
      buildCollectionRangeBindingProposal: async (id) => {
        entered.get(id).resolve();
        if (!pauseReadiness) await pending.get(id).promise;
        return { subjectId: id, context: collectionContext };
      },
      getCurrentCollectionPartContext: () => collectionContext,
      getStoredSubjectDeclaredTotalEpisodeCount: () => null,
      formatCollectionRangeBindingPrompt: (_proposal, id) => String(id),
      requestInlineConfirm: async (options) => { confirmations.push(Number(options.message)); return false; },
      render() {},
      showLongVideoBindingPrompt: (id) => confirmations.push(id),
      beginLongVideoBindingWait: (id) => confirmations.push(id),
      setLongVideoEpisodeModeDecision: async () => { throw new Error("unexpected automatic decision"); },
    };
    install(source, ["getCollectionBindingSourceSignature", "ensureCollectionBindingSourceCurrent", "requestBindSubject", "bindSubject"], api);
    return { api, pending, entered, confirmations };
  }

  test(`${label}: a slow earlier candidate cannot replace the latest candidate's first-P prompt`, async () => {
    const { api, pending, entered, confirmations } = bindingHarness();
    const first = api.requestBindSubject(101);
    await entered.get(101).promise;
    const second = api.requestBindSubject(202);
    await entered.get(202).promise;
    pending.get(202).resolve();
    await second;
    assert.deepEqual(confirmations, [202]);
    pending.get(101).resolve();
    await first;
    assert.deepEqual(confirmations, [202], "the stale relation lookup must not open a new confirmation");
  });

  test(`${label}: only the latest click survives an out-of-order readiness result`, async () => {
    const { api, pending, entered, confirmations } = bindingHarness({ pauseReadiness: true });
    const first = api.requestBindSubject(101);
    await entered.get(101).promise;
    const second = api.requestBindSubject(202);
    await entered.get(202).promise;
    pending.get(202).resolve({ action: "bind" });
    await second;
    pending.get(101).resolve({ action: "prompt" });
    await first;
    assert.deepEqual(confirmations, [202], "a stale readiness result must not replace the selected candidate");
  });

  test(`${label}: a failed earlier lookup cannot surface an error after another candidate is selected`, async () => {
    const { api, pending, entered, confirmations } = bindingHarness();
    const first = api.requestBindSubject(101);
    await entered.get(101).promise;
    const second = api.requestBindSubject(202);
    await entered.get(202).promise;
    pending.get(101).reject(new Error("stale lookup failed"));
    await assert.doesNotReject(first);
    pending.get(202).resolve();
    await second;
    assert.deepEqual(confirmations, [202]);
  });
}
