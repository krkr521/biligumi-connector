"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");

const noop = () => {};
const flush = () => new Promise((resolve) => setImmediate(resolve));

function harness(file) {
  const source = readSource(file);
  const writes = [], recorded = [], timers = [];
  const video = { duration: 100, currentTime: 0 };
  const state = {
    subjectId: 101, pageKey: "BVtest", bindings: { BVtest: 101 }, token: "test", accountVersion: 1, collectionWrites: new Map(),
    autoEpisodeSyncing: false, autoEpisodeSyncLastKey: "", autoWatchFailures: {}, currentEpisodeNo: 1,
  };
  const update = async (mutate) => mutate(state.bindings);
  const load = async () => {
    state.collection = scope.mergePendingCollection({ type: 3, rate: 4 });
    state.episodes = [{ id: state.subjectId * 10 + 1, sort: 1, type: 0 }];
    state.episodeCollections = [];
  };
  const scope = {
    state, subjectSearchSeq: 0, subjectBindRequestSeq: 0, finishPanelLoad: noop, routeRefreshSeq: 1, location: { href: "https://www.bilibili.com/video/BVtest" },
    window: { setTimeout: (callback) => timers.push(callback) },
    isSupportedWatchPage: () => true, isVideoCollectionSelectionAheadOfRoute: () => false,
    isCurrentVideoAutoProgressDisabled: () => false, isCurrentCollectionPartAutoMarkEligible: () => true,
    getActiveVideoElement: () => video, getAutoWatchThreshold: () => 80, getAutoWatchScopeKey: () => "scope",
    AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: 300, getLongVideoEpisodeModeDecision: () => false,
    refreshLongVideoEpisodeGuess: () => null, maybeOfferLongVideoAutoIdentify: noop,
    recordCurrentCollectionSegmentProgressIfNeeded: async () => true, clearCurrentCollectionSegmentProgress: noop,
    recordEpisodeSync: ([id]) => recorded.push(id), formatEpisodeSort: String, getEpisodeDisplayNo: () => 1,
    bgmRequest(path, { body }) {
      const done = Promise.withResolvers();
      writes.push({ path, id: body.episode_id?.[0], ...done });
      return done.promise;
    },
    getCurrentCollectionPartContext: () => null, getCollectionPartBindingKey: () => "",
    getCurrentVideoPartContext: () => null,
    getCurrentLongVideoBindingSource: () => null, getBindingKeysForCurrentPage: () => ["BVtest"],
    requestInlineConfirm: async () => true, updateBindings: update,
    buildCollectionRangeBindingProposal: async () => null, buildLongVideoRangeGroupBindingProposal: async () => null,
    getStoredSubjectDeclaredTotalEpisodeCount: () => null, resolveLongVideoBindingSubject: (id) => ({ id }),
    getPageTitle: () => "第1集", detectCurrentEpisodeNo: () => 1, refreshStandaloneEpisodeInference: async () => null,
    clearLongVideoEpisodeModeDecision: noop, removeSubjectInfoPanel: noop, removeCharacterStrip: noop,
    longVideoBindWaitSeq: 0, longVideoBindWaitTimer: 0, render: noop, loadSubjectBundle: load,
  };
  const names = [
    "checkAutoWatchProgress", "getLongVideoPartCacheKey", "getAutoWatchProgressSample", "getAutoWatchFailureRecord", "clearAutoWatchFailureRecord",
    "captureCollectionOperationContext", "isCollectionOperationContextCurrent", "patchEpisodes", "getCollectionWriteState", "getPendingEpisodeProgress", "isEpisodeWriteUncertain",
    "hasCollection", "ensureCollectionForEpisodeSync", "getEpisodeSortValue", "getNormalEpisodes", "getEpisodeCollectionType",
    "getCurrentNormalEpisode", "isCurrentEpisodeNumber", "updateAutoWatchJumpState", "applySingleEpisodeProgress",
    "resetSubjectSessionState", "writeCollectionEdit", "handleCollectionOperationFailure", "bindSubject", "unbindSubject", "refreshCurrentEpisodeRecognitionState", "resetAutoWatchObservationState",
    "rateSubject", "ensureToken", "getCollectionType", "getRateLevel", "mergePendingCollection", "collectionMatchesPatch",
    "clearLongVideoBindingPrompt", "stopLongVideoBindingWaitLoop",
    "captureRouteContext", "isRouteContextCurrent", "ensureRouteContext",
  ];
  runInSandbox(names.map((name) => extractFunction(source, name, {
    async: source.includes("  async function " + name + "("),
  })).join("\n"), scope);
  load();
  async function crossThreshold() {
    video.currentTime = 79;
    await scope.checkAutoWatchProgress();
    video.currentTime = 81;
    return scope.checkAutoWatchProgress();
  }
  return { scope, writes, recorded, timers, crossThreshold };
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  test(label + ": deleting a collection before or during fragment tracking cannot consume a watch", async () => {
    for (const phase of ["before", "pending", "removed"]) {
      const { scope, writes, crossThreshold } = harness(file);
      const gate = Promise.withResolvers();
      scope.recordCurrentCollectionSegmentProgressIfNeeded = () => gate.promise;
      if (phase === "before") scope.state.collectionEditContext = { deleting: true };
      const check = crossThreshold();
      await flush();
      if (phase === "pending") scope.state.collectionEditContext = { deleting: true };
      if (phase === "removed") scope.state.collection = null;
      gate.resolve(true);
      await flush();
      assert.equal(writes.length, 0, phase);
      await check;
      assert.equal(scope.state.autoEpisodeSyncLastKey, "", phase);
    }
  });

  test(label + ": an ordinary P or episode change while progress is pending cancels the previous mark", async () => {
    for (const change of ["part", "title", "episode", "layout"]) {
      const { scope, writes, crossThreshold } = harness(file);
      const gate = Promise.withResolvers();
      const part = { bvid: "BVtest", partNo: 2, partCount: 3, title: "第1集" };
      scope.getCurrentVideoPartContext = () => part;
      scope.recordCurrentCollectionSegmentProgressIfNeeded = () => gate.promise;
      const check = crossThreshold();
      await flush();
      if (change === "part") part.partNo = 3;
      if (change === "title") part.title = "花絮";
      if (change === "episode") scope.state.currentEpisodeNo = null;
      if (change === "layout") scope.isCurrentCollectionPartAutoMarkEligible = () => false;
      gate.resolve(true);
      await flush();
      assert.equal(writes.length, 0, change);
      await check;
      assert.equal(scope.state.autoEpisodeSyncLastKey, "", change);
    }
  });

  test(label + ": an unknown or out-of-range episode cannot become an automatic watch target", () => {
    const { scope } = harness(file);
    scope.state.currentEpisodeNo = null;
    scope.isCurrentEpisodeNumber = () => { throw new Error("missing numbers must not reach ordinal matching"); };
    assert.equal(scope.getCurrentNormalEpisode(), null);
    scope.state.currentEpisodeNo = 2;
    scope.state.currentEpisodeNumberSource = "label";
    scope.getEpisodeLabelLocalNo = () => 2;
    assert.equal(scope.getCurrentNormalEpisode(), null);
  });

  test(label + ": unbinding during an automatic PATCH allows the new subject to sync on the same page", async () => {
    const { scope, writes, recorded, crossThreshold } = harness(file);
    const first = crossThreshold();
    await flush();
    assert.equal(writes[0].id, 1011);
    await scope.unbindSubject();
    writes[0].resolve();
    await first;
    await scope.bindSubject(202);
    const second = crossThreshold();
    await flush();
    assert.equal(writes.length, 2);
    assert.equal(writes[1].path, "/v0/users/-/collections/202/episodes");
    assert.equal(writes[1].id, 2021);
    writes[1].resolve();
    await second;
    assert.deepEqual(recorded, [2021]);
    assert.equal(scope.state.autoEpisodeSyncing, false);
  });

  test(label + ": a late completion cannot change progress or release a new PATCH after rebinding the same subject", async () => {
    const { scope, writes, recorded, timers, crossThreshold } = harness(file);
    const first = crossThreshold();
    await flush();
    await scope.unbindSubject();
    await scope.bindSubject(101);
    const second = crossThreshold();
    await flush();
    assert.equal(writes.length, 2);
    writes[0].resolve();
    await first;
    assert.ok(scope.state.autoEpisodeSyncing);
    assert.equal(scope.getEpisodeCollectionType(1011), 0);
    assert.deepEqual(recorded, []);
    assert.equal(timers.length, 0);
    writes[1].resolve();
    await second;
    assert.deepEqual(recorded, [1011]);
    assert.equal(scope.getEpisodeCollectionType(1011), 2);
    assert.equal(scope.state.autoEpisodeSyncing, false);
  });

  test(label + ": the previous binding cannot resume an automatic write after awaiting fragment storage", async () => {
    const { scope, writes, crossThreshold } = harness(file);
    const gate = Promise.withResolvers();
    scope.recordCurrentCollectionSegmentProgressIfNeeded = () => gate.promise;
    const first = crossThreshold();
    await flush();
    await scope.unbindSubject();
    await scope.bindSubject(101);
    gate.resolve(true);
    await flush();
    assert.equal(writes.length, 0);
    await first;
  });

  test(label + ": changing subjects directly never pairs old episodes with the new subject", async () => {
    const { scope, writes, crossThreshold } = harness(file);
    const gate = Promise.withResolvers();
    scope.loadSubjectBundle = () => gate.promise;
    const binding = scope.bindSubject(202);
    await flush();
    assert.equal(scope.state.subjectId, 202);
    const playback = crossThreshold();
    await flush();
    assert.equal(writes.length, 0);
    gate.resolve();
    await Promise.all([binding, playback]);
  });

  test(label + ": rebinding the same subject drops an old optimistic rating and binding prompt", async () => {
    const { scope, writes } = harness(file);
    const { state } = scope;
    state.longVideoBindingPrompt = { subjectId: 101, mode: "identify" };
    const rating = scope.rateSubject(8);
    await flush();
    assert.equal(state.pendingCollection.rate, 8);
    assert.equal(state.busy, true);
    await scope.unbindSubject();
    assert.equal(state.busy, false);
    assert.equal(state.ratingWrite, null);
    assert.equal(state.pendingCollection, null);
    assert.equal(state.longVideoBindingPrompt, null);
    await scope.bindSubject(101);
    writes[0].reject(new Error("old rating failed"));
    await rating;
    assert.equal(state.collection.rate, 4);
    assert.equal(state.error, "");
  });

  test(label + ": unbind keeps a replacement binding made during confirmation", async () => {
    const { scope } = harness(file);
    const gate = Promise.withResolvers();
    scope.requestInlineConfirm = () => gate.promise;
    scope.refreshCurrentBindingIfChanged = () => {
      scope.state.subjectId = scope.state.bindings.BVtest;
      return true;
    };
    scope.clearLongVideoEpisodeModeDecision = () => assert.fail("the new binding is still active");
    const unbind = scope.unbindSubject();
    scope.state.bindings.BVtest = 202;
    gate.resolve(true);
    await unbind;
    assert.equal(scope.state.bindings.BVtest, 202);
    assert.equal(scope.state.subjectId, 202);
    assert.match(scope.state.message, /变化|重新确认/);
  });

  test(label + ": a route change during unbind confirmation keeps ownership of the route refresh", async () => {
    const { scope } = harness(file);
    const gate = Promise.withResolvers();
    scope.requestInlineConfirm = () => gate.promise;
    const unbind = scope.unbindSubject();
    const route = scope.routeRefreshSeq;
    scope.state.routeRefreshPending = true;
    gate.resolve(true);
    await unbind;
    assert.equal(scope.routeRefreshSeq, route);
    assert.equal(scope.state.bindings.BVtest, 101);
    assert.equal(scope.state.subjectId, 101);
  });

  test(label + ": direct A to B to A rebinding retires writes, failures and open dialogs", async () => {
    const { scope, writes } = harness(file);
    const state = scope.state;
    const closed = [];
    scope.settleInlineConfirm = (ok) => { closed.push(ok); state.inlineConfirm = null; };
    scope.removeBgmApiRelayPrompt = () => { closed.push("relay"); state.apiRelayPrompt = null; };
    scope.removeModal = () => closed.push("editor");
    const rating = scope.rateSubject(9);
    Object.assign(state, {
      autoWatchFailures: { stale: {} }, autoWatchBlockedKey: "old", autoEpisodeSyncLastKey: "old",
      inlineConfirm: {}, apiRelayPrompt: {}, apiRelayRetryNotice: {}, previewCharacterFailedKey: "old",
      collectionDeleteConfirmContext: {}, collectionEditorOpen: true, collectionEditorContext: {},
      subjectBundleContext: { subjectId: 101 },
    });
    await scope.bindSubject(202);
    assert.deepEqual(closed, ["editor", false, "relay"]);
    assert.deepEqual(Object.keys(state.autoWatchFailures), []);
    for (const field of ["ratingWrite", "pendingCollection", "subjectBundleContext", "apiRelayRetryNotice",
      "collectionEditContext", "collectionRefreshContext", "collectionDeleteConfirmContext", "collectionEditorContext"]) {
      assert.equal(state[field], null, field);
    }
    assert.equal(state.previewCharacterFailedKey, "");
    assert.equal(state.autoEpisodeSyncLastKey, "");
    assert.equal(state.autoWatchBlockedKey, "");
    await scope.bindSubject(101);
    writes[0].resolve();
    await rating;
    assert.equal(state.collection.rate, 4);
    assert.equal(state.pendingCollection, null);
  });

  test(label + ": local cleanup after a successful episode PATCH cannot cause a retry or affect a new binding", async () => {
    for (const switchSubject of [false, true]) {
      const { scope, writes, recorded, timers, crossThreshold } = harness(file);
      const cleanup = Promise.withResolvers();
      scope.clearCurrentCollectionSegmentProgress = () => cleanup.promise;
      const task = crossThreshold();
      await flush();
      writes[0].resolve();
      await flush();
      assert.equal(scope.getEpisodeCollectionType(1011), 2);
      if (switchSubject) await scope.bindSubject(202);
      cleanup.reject(new Error("local quota"));
      await task;
      assert.deepEqual(recorded, [1011]);
      assert.deepEqual(Object.keys(scope.state.autoWatchFailures), []);
      if (switchSubject) {
        assert.equal(scope.state.error, "");
        assert.equal(timers.length, 0);
      } else {
        assert.match(scope.state.error, /清除本地分段/);
        await crossThreshold();
        assert.equal(writes.length, 1);
      }
    }
  });
}
