"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox,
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

function routeHarness(source, extension, extraNames = []) {
  const collectionRefreshContext = {};
  const bundle = { subjectId: 101, token: "token-a", collectionRefreshContext };
  const scope = {
    Promise,
    routeRefreshSeq: 1,
    episodeContextRefreshSeq: 1,
    subjectSearchSeq: 0,
    subjectBundleRequests: new Map(),
    panelLoadProgress: { loadId: 1 },
    PANEL_ID: "panel",
    location: { href: "https://www.bilibili.com/video/BV1A?p=1" },
    panel: { inert: false },
    fullPanel: true,
    paused: false,
    next: { pageKey: "video:B", rawTitle: "Series episode 2", subjectId: 101, episodeNo: 2 },
    timers: [],
    renders: [],
    injections: [],
    recognitions: [],
    repositionCount: 0,
    episodeScheduleCount: 0,
    statusChecks: 0,
    state: {
      collectionWriteScopes: new Map(), pageKey: "video:A", routeSelectionKey: "video:A:p1", rawTitle: "Series episode 1", pageTitle: "Series",
      subjectId: 101, token: "token-a", subject: { id: 101, name: "Series" },
      subjectBundleContext: bundle, collectionRefreshContext,
      subjectInfoLinks: { Studio: "/person/7" }, subjectInfoWebRows: [{ key: "Studio", value: "Studio" }],
      characters: [{ id: 7 }], characterError: "",
      subjectImageRelayBase: "https://api.bgmapi.com", previewImageRelayBase: "https://api.bgmapi.com",
      collection: { type: 3, rate: 8 }, episodes: [{ id: 1001, sort: 1 }, { id: 1002, sort: 2 }],
      episodeCollections: [{ episode: { id: 1001 }, type: 2 }],
      currentEpisodeNo: 1, currentEpisodeNumberSource: "label",
      routeRefreshPending: false, routeSubjectReuse: null, collectionWrites: new Map(), accountVersion: 0,
      busy: false, error: "", message: "Synced", searchResults: [], pendingCollection: null,
      autoEpisodeSyncing: false, autoEpisodeSyncLastKey: "old-episode",
      autoWatchFailures: { old: { retryAt: 123 } }, autoWatchLastVideoKey: "old-video",
      autoWatchLastVideoTime: 700, autoWatchLastObservedAt: 500,
      autoWatchSawHiddenSinceLastObservation: true, autoWatchSeekStartTime: 690, autoWatchBlockedKey: "old-video",
      longVideoEpisodeGuess: { active: true }, longVideoEpisodeRenderKey: "old-guess",
      longVideoDetectionCache: {}, longVideoDetectionKeyMemo: {}, longVideoIdentifyDismissedKey: "old-part",
      inlineConfirm: null, longVideoBindingPrompt: null, apiRelayPrompt: null,
      bindingGuardMessage: "", standaloneSearchExpanded: false,
    },
    panelInputDraftContexts: new WeakMap(), collapsedPanelDrafts: new WeakMap(),
    invalidatePageInitialState: noop,
    refreshPageInitialState: () => Promise.resolve(),
    removeModal: noop,
    removeBgmApiRelayPrompt: noop,
    settleInlineConfirm: noop,
    hideEpisodeTooltip: noop,
    clearLongVideoBindingPrompt: noop,
    finishPanelLoad: noop,
    refreshBangumiStatus: () => { scope.statusChecks += 1; },
    refreshOpedSkipButton: noop,
    refreshDanmakuFavoriteButtons: noop,
    showError: (error) => { throw error; },
    refreshStandaloneEpisodeInference: async () => {},
    isVideoCollectionSelectionAheadOfRoute: () => false,
    normalizeBindingToken: (value) => String(value || "").toLowerCase(),
  };
  scope.window = { setTimeout: (callback, delay) => { scope.timers.push({ callback, delay }); return scope.timers.length; } };
  scope.document = { getElementById: () => scope.panel };
  scope.getPageTitle = () => scope.next.rawTitle;
  scope.getPageKey = () => scope.next.pageKey;
  scope.getCurrentRouteSelectionKey = () => scope.next.routeSelectionKey || `${scope.next.pageKey}:p1`;
  scope.getCurrentBinding = () => scope.next.subjectId;
  scope.shouldRenderFullPanel = () => scope.fullPanel;
  scope.isCurrentVideoAutoProgressDisabled = () => scope.paused;
  scope.detectCurrentEpisodeNo = () => {
    scope.recognitions.push({ subjectId: scope.state.subjectId, guess: scope.state.longVideoEpisodeGuess });
    scope.state.currentEpisodeNumberSource = "ordinal";
    return scope.next.episodeNo;
  };
  scope.refreshPageContext = () => {
    scope.state.pageKey = scope.next.pageKey;
    scope.state.routeSelectionKey = scope.getCurrentRouteSelectionKey();
    scope.state.rawTitle = scope.next.rawTitle;
    // Recognition must run again after binding resolution and player reset.
    scope.state.currentEpisodeNo = -1;
  };
  scope.render = (incremental = false) => { scope.renders.push(incremental); };
  scope.injectWhenReady = (force) => { scope.injections.push(force); };
  scope.repositionPanel = () => { scope.repositionCount += 1; };
  scope.scheduleEpisodeContextRefresh = () => { scope.episodeScheduleCount += 1; };
  const names = [
    "getRouteHrefWithoutTracking", "scheduleRouteRefresh", "refreshAfterRouteChange", "getStaleVideoCaption", "normalizeTitleText", "schedulePanelReposition", "resetAutoWatchObservationState",
    "refreshCurrentEpisodeRecognitionState", "getCollectionWriteState", "retireCollectionProgress", "trackCollectionWrite", "collectionMatchesPatch",
    "getPendingEpisodeProgress", "reconcileEpisodeProgress", "markEpisodeProgressConflict",
    "expireEpisodeAcknowledgements", "confirmEpisodeProgress",
    "captureCollectionOperationContext", "isCollectionOperationContextCurrent",
    "captureRouteContext", "isRouteContextCurrent", "capturePanelRouteDraft", "capturePanelInputDrafts",
    "isPanelInputDraftContextCurrent", "restorePanelInputDrafts", "bindPanelInputDrafts", "getPendingPanelProgressWrite",
    ...extraNames,
  ];
  runInSandbox(functions(source, [...new Set(names)]), scope);
  return scope;
}

function beginRoute(scope) {
  scope.scheduleRouteRefresh(scope.state.rawTitle, scope.state.pageKey);
  return scope.routeRefreshSeq;
}

function videoHistoryHarness(source, extension, bindings) {
  const scope = routeHarness(source, extension, [
    "observeRouteChanges", "rememberVideoLabels", "hookHistoryNavigation", "getCurrentRouteKey", "getCurrentRouteSelectionKey",
    "getCurrentPartNoFromUrl", "getBvIdFromUrl", "getConfirmedArchiveTitle", "matchesVideoAid", "getCurrentBinding", "getBindingKeysForCurrentPage",
    "getDirectBindingKeysForCurrentPage", "migrateCurrentBindingKeys", "mergeBindingKeys",
  ]);
  const events = {};
  const listen = (name, callback) => { events[name] = callback; };
  Object.assign(scope.window, { addEventListener: listen, navigation: { addEventListener: listen } });
  scope.document.addEventListener = listen;
  Object.assign(scope, {
    URL, location: new URL("https://www.bilibili.com/video/BVOLD"), history: {},
    MutationObserver: class { constructor(callback) { events.mutate = callback; } observe() {} },
    STORAGE: { bindings: "bindings" },
    readJsonValue: key => key === "bindings" ? { ...bindings } : {},
    normalizeBindings: value => value, normalizeBindingSubjects: value => value,
    normalizeCollectionMappings: value => value, updateBindings: async update => update(bindings),
    getPageInitialState: () => scope.snapshot || {}, getStableBiliSubjectKey: () => "",
    getCurrentVideoPartContext: () => null, getSeriesTitle: () => "",
    getTitleBindingKey: () => "title:123|" + scope.normalizeTitleText(scope.getPageTitle()),
    getCurrentCollectionPartContext: () => null, getCurrentCollectionLayoutContext: () => null,
    getCurrentLongVideoPartBindingKey: () => "", getOfficialBangumiSectionBindingKeys: () => [],
    getOfficialBangumiBaseBindingKeys: () => [], isOfficialBangumiPage: () => false,
    canReuseOfficialDirectBinding: () => true, canReuseTitleBinding: () => true,
    getCrossOwnerTitleBinding: () => null, getNonMainTitleBinding: () => null, getTitleBindingInfo: () => ({}),
  });
  scope.next.rawTitle = scope.state.rawTitle;
  scope.next.pageKey = scope.state.pageKey = scope.getCurrentRouteKey();
  scope.state.routeSelectionKey = scope.getCurrentRouteSelectionKey();
  scope.observeRouteChanges();
  const visit = path => {
    scope.location.href = new URL(path, scope.location).href;
    scope.next.pageKey = scope.getCurrentRouteKey();
    events.currententrychange();
  };
  return { scope, visit, events };
}

function completeRoute(scope, seq = scope.routeRefreshSeq) {
  scope.refreshAfterRouteChange(seq, "Series episode 1", "video:A", true);
}

async function fireTimers(scope) {
  const timers = scope.timers.splice(0);
  timers.forEach(({ callback }) => callback());
  await Promise.resolve();
  await Promise.resolve();
}

function assertReloaded(scope, message) {
  assert.equal(scope.state.subject, null, message);
  assert.equal(scope.state.subjectBundleContext, null, message);
  assert.equal(scope.state.subjectImageRelayBase, "", message);
  assert.equal(scope.state.previewImageRelayBase, "", message);
  for (const field of ["characters", "episodes", "episodeCollections"]) assert.equal(scope.state[field].length, 0, message);
  assert.equal(scope.state.collection, null, message);
  assert.deepEqual(scope.injections, [true], message);
  assert.equal(scope.renders.includes(true), false, message);
  assert.equal(scope.state.routeRefreshPending, false, message);
}

function bundleHarness(source, extension) {
  const scope = routeHarness(source, extension, [
    "loadSubjectBundle", "loadSubjectBundleFresh", "loadSubjectBundlePreservingLocal", "parseCollectionResponse",
    "createBgmApiRelayScope", "replaceBgmApiRelayScope", "isBgmApiRelayScopeActive", "finishBgmApiRelayScope",
  ]);
  scope.setBusy = (message, owner = null) => { scope.state.busy = true; scope.state.busyOwner = owner; scope.state.message = message; };
  scope.bgmApiRetryRequests = new Map();
  scope.pendingRequests = new Map();
  scope.getCollectionReadPath = async () => "/v0/users/account-a/collections/101";
  scope.beginPanelLoad = () => 2;
  scope.advancePanelLoad = noop;
  scope.bgmRequest = async (path) => path.startsWith("/v0/subjects/")
    ? { id: 101, name: "Loaded Series" } : { type: 3, rate: 9 };
  scope.bgmRequestPagedData = async (path) => ({ data: path.startsWith("/v0/episodes?")
    ? [{ id: 1001, sort: 1 }] : [{ episode: { id: 1001 }, type: 2 }] });
  scope.loadSubjectCharacters = async () => ({ characters: [{ id: 8 }], error: "" });
  scope.rememberBindingSubject = async () => {};
  scope.mergePendingCollection = (collection) => collection;
  scope.refreshSubjectInfoLinksInBackground = noop;
  scope.checkAutoWatchProgress = async () => {};
  scope.state.subjectBundleContext = null;
  return scope;
}

for (const [label, file, extension] of [["userscript", USERSCRIPT_PATH, false], ["extension", EXTENSION_PATH, true]]) {
  const source = readSource(file);

  test(label + ": a tracking rewrite carries only current episode acknowledgements, never the old operation", async () => {
    for (const mode of ["tracking", "duplicate", "unavailable", "expired", "part", "late part", "binding",
      "account", "token", "cid", "seek", "pending", "write", "read", "published", "initially stale", "replaced", "unverified", "deleting"]) {
      const scope = routeHarness(source, extension);
      scope.URL = URL;
      const { state } = scope;
      const owner = scope.captureCollectionOperationContext();
      const writes = scope.getCollectionWriteState(101);
      const createdAt = Date.now() - (mode === "expired" ? 300001 : 10000);
      const confirmed = new Map([[1001, 2], [1002, 0]]);
      owner.progressRefresh = { version: 0, readSeq: 0, publishedRead: 0, confirmed, createdAt };
      state.collectionRefreshContext = state.subjectBundleContext.collectionRefreshContext = owner;
      if (mode === "unavailable") state.subjectBundleContext = null;
      if (mode === "initially stale") owner.pageContext.routeSeq--;
      if (mode === "unverified") {
        delete owner.progressRefresh;
        writes.unverifiedEpisodes = confirmed;
      }
      if (mode === "deleting") state.collectionEditContext = { deleting: true };
      const prior = scope.location.href;
      scope.next = { pageKey: state.pageKey, rawTitle: state.rawTitle, subjectId: mode === "binding" ? 202 : 101, episodeNo: 1 };
      if (mode === "part") scope.next.routeSelectionKey = "video:A:p2";
      scope.location.href += mode === "cid" ? "&cid=50" : mode === "seek" ? "&t=120" : "&spm_id_from=x";
      scope.scheduleRouteRefresh(state.rawTitle, state.pageKey, prior);
      if (mode === "duplicate") {
        const from = scope.location.href;
        scope.location.href += "&vd_source=test";
        scope.scheduleRouteRefresh(state.rawTitle, state.pageKey, from);
      }
      if (mode === "late part") scope.next.routeSelectionKey = "video:A:p2";
      if (mode === "account") state.accountVersion++;
      if (mode === "token") state.token = "token-b";
      if (mode === "pending") writes.count++;
      if (mode === "write") writes.version++;
      if (mode === "read") writes.readSeq++;
      if (mode === "published") writes.publishedRead++;
      if (mode === "replaced") state.collectionRefreshContext = null;
      await fireTimers(scope);
      await fireTimers(scope);
      assert.equal(scope.isCollectionOperationContextCurrent(owner), false, mode);
      const pending = scope.getPendingEpisodeProgress(writes);
      if (["tracking", "duplicate", "unavailable"].includes(mode)) {
        assert.deepEqual(new Map(pending), confirmed, mode);
        assert.notEqual(pending, confirmed);
        assert.equal(state.collectionRefreshContext.progressRefresh.createdAt, createdAt);
        if (mode !== "unavailable") assert.equal(state.subjectBundleContext.collectionRefreshContext, state.collectionRefreshContext);
      } else assert.equal(pending, undefined, mode);
    }
  });

  test(label + ": a pending manual PATCH survives a tracking rewrite only on the same selection", async () => {
    for (const mode of ["batch", "single", "bridge first", "duplicate", "undo", "failure", "part", "video", "seek",
      "binding", "account", "deletion", "replacement", "newer write", "newer read"]) {
      const scope = routeHarness(source, extension, [
        "patchEpisodes", "toggleEpisode", "finishManualProgressQueue", "inheritPendingEpisodeProgress", "isEpisodeWriteUncertain",
      ]);
      const { state } = scope;
      const network = deferred(), bridge = deferred(), history = [];
      Object.assign(scope, {
        URL, getNormalEpisodes: () => state.episodes, hasCollection: () => Boolean(state.collection),
        ensureCollectionForEpisodeSync: noop, ensureToken: noop, setBusy: noop, cancelPendingAutoWatch: noop,
        refreshPageInitialState: () => bridge.promise, recordEpisodeSync: ids => history.push(...ids),
        bgmRequest: () => scope.trackCollectionWrite(network.promise, 101, 0),
      });
      scope.next = { pageKey: state.pageKey, rawTitle: state.rawTitle, subjectId: mode === "binding" ? 202 : 101, episodeNo: 1 };
      const writes = scope.getCollectionWriteState(101);
      const owner = scope.captureCollectionOperationContext();
      state.manualProgressWrites = new Map([["0:101", { latest: owner, tail: null }]]);
      const type = mode === "undo" ? 0 : 2;
      const submit = mode === "single" ? scope.toggleEpisode(1002, false)
        : scope.patchEpisodes([1002], type, "", false, owner);
      assert.equal(writes.count, 1, mode);
      const prior = scope.location.href;
      if (mode === "part") scope.next.routeSelectionKey = "video:A:p2";
      if (mode === "video") scope.next.pageKey = "video:B";
      scope.location.href += mode === "seek" ? "&t=12" : "&spm_id_from=x";
      scope.scheduleRouteRefresh(state.rawTitle, state.pageKey, prior);
      if (mode === "duplicate") {
        const from = scope.location.href;
        scope.location.href += "&vd_source=x";
        scope.scheduleRouteRefresh(state.rawTitle, state.pageKey, from);
      }
      if (mode === "bridge first") {
        bridge.resolve();
        await new Promise(setImmediate);
      }
      if (mode === "account") state.accountVersion++;
      if (mode === "deletion") writes.deletionVersion = 1;
      if (mode === "replacement") state.collectionRefreshContext = null;
      if (mode === "newer write") writes.version++;
      if (mode === "newer read") writes.readSeq++;
      if (mode === "failure") network.reject(Object.assign(new Error("denied"), { status: 400 }));
      else network.resolve();
      await submit;
      bridge.resolve();
      await new Promise(setImmediate);
      await fireTimers(scope);
      assert.equal(scope.isCollectionOperationContextCurrent(owner), false, mode);
      const keep = ["batch", "single", "bridge first", "duplicate", "undo"].includes(mode);
      assert.deepEqual(new Map(scope.getPendingEpisodeProgress(writes)), new Map(keep ? [[1002, type]] : []), mode);
      assert.deepEqual(history, keep && type === 2 ? [1002] : [], mode);
    }
  });

  test(label + ": a tracking rewrite accepts each submitted click and playback reply once", async () => {
    for (const start of ["click", "playback", "separate samples"]) {
      const cases = ["both", "undo", "click rejected", "playback rejected", "both rejected", "duplicate",
        "account", "binding", "part", "deletion", "peer undo"];
      if (start === "playback") cases.push("click reading", "peer during read");
      if (start === "click") cases.push("playback cleaning");
      for (const mode of cases) {
        const scope = routeHarness(source, extension, [
          "patchEpisodes", "toggleEpisode", "finishManualProgressQueue", "inheritPendingEpisodeProgress",
          "isEpisodeWriteUncertain", "applySingleEpisodeProgress", "bindEpisodeProgressChanges",
          "readEpisodeRetryReceipts", "readCollectionRemovals", "getEpisodeCollectionType", "applyLocalEpisodeProgress",
        ]);
        const { state } = scope;
        const click = deferred(), mark = deferred(), read = deferred(), bridge = deferred();
        const sent = [], history = [], cleared = [];
        Object.assign(scope, {
          URL, getNormalEpisodes: () => state.episodes, hasCollection: () => Boolean(state.collection),
          ensureCollectionForEpisodeSync: noop, ensureToken: noop, setBusy: noop, cancelPendingAutoWatch: noop,
          refreshPageInitialState: () => bridge.promise, recordEpisodeSync: ids => history.push(...ids),
          clearCurrentCollectionSegmentProgress: async (...args) => { cleared.push(args); },
          loadSubjectBundle: () => read.promise,
          bgmRequest: (_path, { body }) => {
            const id = body.episode_id[0];
            sent.push(id);
            return scope.trackCollectionWrite(id === 1001 ? click.promise : mark.promise, 101, 0);
          },
        });
        const episodes = state.episodes;
        state.manualProgressWrites = new Map();
        state.accountId = 11;
        scope.window.addEventListener = noop;
        const receive = scope.bindEpisodeProgressChanges();
        state.notifyEpisodeChange = async () => {};
        const first = start === "click" ? 1002 : 1001;
        if (mode !== "undo") state.episodeCollections = [];
        const writes = scope.getCollectionWriteState(101);
        const automatic = Object.assign(scope.captureCollectionOperationContext(), {
          applied: read.promise, progress: { confirmed: new Map(), createdAt: Date.now() },
          segmentProgressKey: "BV|split|101|2|11", segmentProgressSnapshot: "original",
        });
        const submitMark = () => {
          state.autoEpisodeSyncing = automatic;
          return scope.patchEpisodes([1002], 2, "", false, automatic);
        };
        let playback;
        if (start === "playback") playback = submitMark();
        const manual = scope.toggleEpisode(1001, mode === "undo");
        const queue = state.manualProgressWrites.get("0:101");
        if (start === "click") automatic.progress = queue.progress;
        if (!playback) playback = submitMark();
        assert.equal(writes.count, 2);
        if (mode === "click reading" || mode === "peer during read") {
          // The click finished while its refresh is waiting on the other write.
          click.resolve();
          await new Promise(setImmediate);
          assert.deepEqual(history, [1001]);
        }
        if (mode === "playback cleaning") {
          mark.resolve();
          assert.equal(await playback, true);
          scope.confirmEpisodeProgress(automatic.progress, [1002], 2);
          delete automatic.applied;
          assert.deepEqual(history, [1002]);
        }
        scope.next = { pageKey: state.pageKey, rawTitle: state.rawTitle, subjectId: mode === "binding" ? 202 : 101, episodeNo: 1 };
        if (mode === "part") scope.next.routeSelectionKey = "video:A:p2";
        const rewrite = () => {
          const prior = scope.location.href;
          scope.location.href += "&spm_id_from=x";
          scope.scheduleRouteRefresh(state.rawTitle, state.pageKey, prior);
        };
        rewrite();
        if (mode === "duplicate") rewrite();
        if (mode === "account") state.accountVersion++;
        if (mode === "deletion") writes.deletionVersion = 1;
        const failedClick = mode === "click rejected" || mode === "both rejected";
        const failedMark = mode === "playback rejected" || mode === "both rejected";
        const finish = (gate, failed) => failed ? gate.reject(Object.assign(Error("denied"), { status: 403 })) : gate.resolve();
        if (first === 1002) finish(mark, failedMark);
        else finish(click, failedClick);
        await new Promise(setImmediate);
        if (mode.startsWith("peer")) receive("101|peer|1|11|" + first + "|0");
        if (first === 1002) finish(click, failedClick);
        else finish(mark, failedMark);
        read.resolve();
        bridge.resolve();
        await Promise.all([manual, playback]);
        await new Promise(setImmediate);
        const retired = ["account", "binding", "part", "deletion"].includes(mode);
        const accepted = new Map();
        if (!retired && !failedClick) accepted.set(1001, mode === "undo" ? 0 : 2);
        if (!retired && !failedMark) accepted.set(1002, 2);
        const message = start + "/" + mode;
        assert.deepEqual(sent.sort(), [1001, 1002], message);
        assert.deepEqual(history.sort(), [...accepted.keys()].filter(id => accepted.get(id) === 2), message);
        const pending = scope.getPendingEpisodeProgress(writes);
        assert.deepEqual(new Map(pending), accepted, message);
        if (mode.startsWith("peer")) {
          // A full GET corroborates the other page's undo of the earlier reply.
          state.episodes = episodes;
          state.episodeCollections = episodes.filter(ep => ep.id !== first).map(episode => ({ episode, type: 2 }));
          scope.reconcileEpisodeProgress(writes, ++writes.readSeq, pending);
          assert.equal(scope.getEpisodeCollectionType(first), 0, message);
          assert.equal(scope.getEpisodeCollectionType(first === 1001 ? 1002 : 1001), 2, message);
        }
        const clean = accepted.has(1002) && mode !== "playback cleaning";
        assert.deepEqual(cleared, clean ? [["BV|split|101|2|11", "original"]] : [], message);
      }
    }
  });

  test(label + ": a reset crossing a tracking rewrite clears only the old fragments under the notification lock", async () => {
    for (const mode of ["same", "duplicate", "new fragment", "late rewrite", "during write", "queued automatic",
      "after bridge", "after read", "after switch", "after binding", "after part",
      "binding", "missed change", "account", "token", "cancelled", "lost storage", "failed cleanup"]) {
      const scope = routeHarness(source, extension, [
        "patchEpisodes", "applyProgressTarget", "inheritPendingEpisodeProgress", "isEpisodeWriteUncertain",
        "isManualProgressBindingCurrent", "clearCollectionSegmentProgressForSubject", "updateStoredCollectionSegmentProgress",
        "normalizeCollectionSegmentProgress",
      ]);
      const { state } = scope;
      const network = deferred(), bridge = deferred(), storage = deferred(), events = [];
      const following = mode.startsWith("after ");
      const entry = { completed: [1], updatedAt: Date.now() };
      let rows = { "BV|old|101|1|11": entry, "BV|split|101|2|11": entry,
        "BV|peer|101|1|12": entry, "BV|other|202|1|11": entry };
      let held = false, reentered = false, locks = 0;
      Object.assign(scope, {
        URL, STORAGE: { token: "token", collectionSegmentProgress: "segments" },
        MAX_COLLECTION_SEGMENTS: 32, COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS: 86400000, COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES: 100,
        getNormalEpisodes: () => state.episodes, hasCollection: () => Boolean(state.collection),
        getEpisodeCollectionType: id => id === 1001 ? 2 : 0,
        ensureCollectionForEpisodeSync: noop, setBusy: noop, cancelPendingAutoWatch: noop,
        refreshPageInitialState: () => bridge.promise,
        bgmRequest: () => scope.trackCollectionWrite(network.promise, 101, 0),
        withBindingsLock: async task => {
          if (mode === "late rewrite" || following) await storage.promise;
          locks++;
          if (held) reentered = true;
          held = true;
          try { return await task(); } finally { held = false; }
        },
        readValueFresh: async key => key === "token" ? mode === "token" ? "token-b" : state.token : "{}",
        readJsonValueFresh: async key => {
          if (mode === "lost storage" && !held) throw Error("offline");
          return key === "segments" ? structuredClone(rows) : {};
        },
        writeJsonValueAsync: async (_key, value) => {
          if (mode === "failed cleanup") throw Error("offline");
          events.push(["clear", held]);
          rows = value;
          if (mode === "during write") rewrite();
        },
      });
      Object.assign(state, {
        accountId: 11, checkProgressBinding: () => mode !== "missed change",
        notifyEpisodeChange: async () => events.push(["notify", held]),
      });
      const owner = scope.captureCollectionOperationContext();
      owner.progressRetry = {};
      const queue = { latest: owner, tail: null };
      state.manualProgressWrites = new Map([["0:101", queue]]);
      const submit = scope.applyProgressTarget(0, owner, queue, [1001, 1002]);
      // A new crossing on episode 2 waits for the exclusive reset lock.
      // Only the reset crossed the network before navigation.
      let automatic;
      if (mode === "queued automatic") {
        scope.navigator = { locks: { request: (_name, _options, task) => storage.promise.then(() => task({})) } };
        state.autoEpisodeSyncing = scope.captureCollectionOperationContext();
        automatic = scope.patchEpisodes([1002], 2, "", false, state.autoEpisodeSyncing);
        assert.equal(state.autoEpisodeSyncing.writing, undefined);
      }
      scope.next = { pageKey: state.pageKey, rawTitle: state.rawTitle, subjectId: mode === "binding" ? 202 : 101, episodeNo: 1 };
      const rewrite = () => {
        const prior = scope.location.href;
        scope.location.href += "&spm_id_from=x";
        scope.scheduleRouteRefresh(state.rawTitle, state.pageKey, prior);
      };
      if (mode !== "late rewrite" && mode !== "during write") rewrite();
      if (mode === "account") state.accountVersion++;
      if (mode === "cancelled") queue.latest = {};
      network.resolve();
      await new Promise(setImmediate);
      assert.equal(held, false, mode);
      if (mode === "new fragment" || mode === "duplicate") {
        rows["BV|split|101|2|11"] = { completed: [1, 2], updatedAt: entry.updatedAt + 1 };
        rows["BV|new|101|3|11"] = entry;
      }
      if (mode === "late rewrite") {
        // The reply has arrived. A new watch can use the very same key
        // before the metadata rewrite and the old cleanup get their turn.
        rows["BV|split|101|2|11"] = { ...entry, updatedAt: entry.updatedAt + 1 };
        rewrite();
        storage.resolve();
        await new Promise(setImmediate);
        assert.equal(held, false, mode);
      }
      if (mode === "duplicate") rewrite();
      bridge.resolve();
      if (following) {
        await new Promise(setImmediate);
        assert.equal(state.routeRefreshPending, false, mode);
        assert.equal(owner.progressRetry.tracking.successor, state.collectionRefreshContext, mode);
        if (mode === "after switch") state.accountVersion++;
        if (mode === "after binding") scope.next.subjectId = 202;
        if (mode === "after part") scope.next.routeSelectionKey = "video:A:p2";
        if (mode === "after read") scope.getCollectionWriteState(101).readSeq++;
        rewrite();
        storage.resolve();
      }
      await submit;
      if (automatic) {
        storage.resolve();
        assert.equal(await automatic, false, "the queued mark must expire with the route");
      }
      if (mode === "after read") assert.equal(state.collectionRefreshContext.progressRefresh, undefined);
      const accepted = ["same", "duplicate", "new fragment", "late rewrite", "during write", "queued automatic",
        "after bridge", "after read"].includes(mode);
      assert.equal(reentered, false, mode);
      assert.equal(/本地分段/.test(state.error), mode === "lost storage" || mode === "failed cleanup", mode);
      if (mode === "during write") assert.equal(locks, 1, "cleared fragments and cancellation stay in one lock");
      assert.deepEqual(events, accepted ? [["clear", true], ["notify", true]] : [["notify", true]], mode);
      assert.equal(Object.hasOwn(rows, "BV|old|101|1|11"), !accepted, mode);
      assert.equal(Object.hasOwn(rows, "BV|split|101|2|11"), !accepted || ["new fragment", "duplicate", "late rewrite"].includes(mode), mode);
      if (mode === "new fragment" || mode === "duplicate" || mode === "late rewrite") {
        const split = rows["BV|split|101|2|11"];
        assert.deepEqual(Array.from(split.completed), [mode === "late rewrite" ? 1 : 2], mode);
        assert.equal(split.updatedAt, entry.updatedAt + 1, mode);
      }
      assert.equal(Object.hasOwn(rows, "BV|new|101|3|11"), mode === "new fragment" || mode === "duplicate", mode);
      assert.ok(rows["BV|peer|101|1|12"] && rows["BV|other|202|1|11"], mode);
    }
  });

  test(label + ": a tracking rewrite keeps only unsubmitted counts when the other tab changes progress", async () => {
    for (const mode of ["submitted", "same number", "other number", "first half", "rejected", "queued"]) {
      const scope = routeHarness(source, extension, ["patchEpisodes", "inheritPendingEpisodeProgress", "isEpisodeWriteUncertain"]);
      const { state } = scope;
      const network = deferred(), listeners = {};
      Object.assign(scope, {
        URL, getNormalEpisodes: () => state.episodes, hasCollection: () => true,
        ensureCollectionForEpisodeSync: noop, recordEpisodeSync: noop,
        bgmRequest: () => scope.trackCollectionWrite(network.promise, 101, 0),
      });
      const field = { value: "2", defaultValue: "1", addEventListener: (name, fn) => { listeners[name] = fn; } };
      scope.panel.querySelector = selector => selector.includes("progress") ? field : null;
      scope.bindPanelInputDrafts(scope.panel);
      const owner = scope.captureCollectionOperationContext();
      owner.progressInput = field.value;
      const manual = { latest: owner, tail: null };
      state.manualProgressWrites = new Map([["0:101", manual]]);
      const target = mode === "first half" ? undefined : [1001, 1002];
      const sent = scope.patchEpisodes([1002], 2, "", false, owner, undefined, target);
      if (mode.endsWith("number")) {
        field.value = mode === "same number" ? "2" : "";
        listeners.input({ isTrusted: true });
      }
      if (mode === "queued") manual.latest = scope.captureCollectionOperationContext();
      const prior = scope.location.href;
      scope.next = { pageKey: state.pageKey, rawTitle: state.rawTitle, subjectId: 101, episodeNo: 1 };
      scope.location.href += "&spm_id_from=test";
      scope.scheduleRouteRefresh(state.rawTitle, state.pageKey, prior);
      if (mode === "rejected") network.reject(Object.assign(new Error("denied"), { status: 403 }));
      else network.resolve();
      await sent;
      await new Promise(setImmediate);
      await fireTimers(scope);
      const fresh = { value: "0", defaultValue: "0" };
      const replacement = { querySelector: selector => selector.includes("progress") ? fresh : null };
      scope.bindPanelInputDrafts(replacement);
      scope.restorePanelInputDrafts(replacement, []);
      assert.equal(fresh.value, mode === "submitted" ? "0" : field.value, mode);
    }
  });

  for (const role of ["progress", "search-keyword"]) {
    test(label + ": only a tracking rewrite transfers the edited " + role + " to a replacement panel", async () => {
      for (const mode of ["tracking", "duplicate", "part", "late part", "binding", "token", "account", "untouched"]) {
        const scope = routeHarness(source, extension);
        const { state } = scope;
        scope.fullPanel = role === "progress";
        if (!scope.fullPanel) {
          state.standaloneSearchExpanded = true;
          state.subjectId = state.subject = state.subjectBundleContext = null;
        }
        const priorRoute = scope.captureRouteContext();
        const edited = role === "progress" ? "0" : "待搜索的作品";
        const field = { value: mode === "untouched" ? "1" : edited, defaultValue: "1" };
        scope.document.activeElement = field;
        scope.panel.querySelector = selector => selector.includes(role) ? field : null;
        scope.bindPanelInputDrafts(scope.panel);
        scope.next = { pageKey: state.pageKey, rawTitle: state.rawTitle, subjectId: state.subjectId, episodeNo: 1 };
        scope.location.href += "&spm_id_from=tracking";
        if (mode === "part") scope.next.routeSelectionKey = "video:A:p2";
        if (mode === "binding") scope.next.subjectId = 202;
        beginRoute(scope);
        if (mode === "duplicate") beginRoute(scope);
        if (mode === "late part") scope.next.routeSelectionKey = "video:A:p2";
        if (mode === "token") state.token = "token-b";
        if (mode === "account") state.accountVersion++;
        await fireTimers(scope);
        await fireTimers(scope);
        assert.equal(scope.isRouteContextCurrent(priorRoute), false, mode);
        const fresh = { value: "2", defaultValue: "2" };
        const replacement = { querySelector: selector => selector.includes(role) ? fresh : null };
        scope.bindPanelInputDrafts(replacement);
        scope.restorePanelInputDrafts(replacement, [], !scope.fullPanel);
        const keep = mode === "tracking" || mode === "duplicate";
        assert.equal(fresh.value, keep ? edited : "2", mode);
        assert.equal(state.routePanelDraft, null, mode);
        if (!scope.fullPanel) assert.equal(state.standaloneSearchExpanded, keep, mode);
      }
    });
  }

  test(label + ": retrying a failed tracking rewrite restores only the same progress draft", async () => {
    for (const mode of ["ok", "failed", "twice", "zero", "focus", "account", "part", "binding", "returned",
      "search", "removed", "unmounted", "folded"]) {
      const scope = routeHarness(source, extension, ["showError", "renderSearchOrSubject", "handlePanelClick"]);
      const { state } = scope;
      Object.assign(scope, {
        URL, SETTINGS_ID: "settings", API_RELAY_ID: "relay", shouldHandleModalAction: () => true,
        blockPanelEvent: noop, handlePlatformAction: noop, pruneBgmApiRelayPrompt: noop,
        getCurrentBgmApiRelayRetryNotice: noop, captureFailedSubjectImageRetry: noop,
        loadSubjectBundle: async () => { state.error = ""; scope.render(); },
        renderPanelNoticeSlot: () => "", renderSubjectLoadingSkeleton: () => "loading",
        renderSearchForm: () => '<input data-role="search-keyword">', renderInlineAutoPreview: () => "",
        renderLongVideoBindingPrompt: () => "", renderInlineConfirm: () => "", renderSearchResults: () => "",
        normalizeScoreDetailMode: () => "", renderCollectionSection: () => state.collection ? '<input data-role="progress">' : "",
        renderScoreBox: () => "",
      });
      // A missing progress page prevents reuse even if only the URL tracking
      // parameters have changed. The next panel starts with no input field.
      state.subjectBundleContext = null;
      const prior = scope.location.href;
      const original = mode === "zero" ? { value: "0", defaultValue: "" } : { value: "2", defaultValue: "1" };
      scope.panel.querySelector = selector => selector.includes("progress") ? original : null;
      scope.bindPanelInputDrafts(scope.panel);
      scope.next = { pageKey: state.pageKey, rawTitle: state.rawTitle, subjectId: 101, episodeNo: 1 };
      scope.location.href += "&spm_id_from=tracking";
      scope.scheduleRouteRefresh(state.rawTitle, state.pageKey, prior);
      await fireTimers(scope);
      await fireTimers(scope);
      assert.equal(state.subject, null);
      assert.equal(scope.injections.length, 1);
      let field, role;
      const refresh = { dataset: { action: "refresh" }, closest: () => refresh };
      scope.document.getElementById = id => id === scope.PANEL_ID ? scope.panel : null;
      scope.panel = { contains: node => node === refresh, querySelector: selector => role && selector.includes(role) ? field : null };
      scope.render = () => {
        const drafts = scope.capturePanelInputDrafts(scope.panel);
        const html = state.panelCollapsed ? "" : scope.renderSearchOrSubject();
        role = html.match(/data-role="([^"]+)"/)?.[1];
        const value = role === "progress" ? "1" : "";
        field = role && { value, defaultValue: value, focus: noop };
        scope.bindPanelInputDrafts(scope.panel);
        scope.restorePanelInputDrafts(scope.panel, drafts);
      };
      scope.render();
      if (mode !== "ok") {
        scope.showError(new Error("temporary failure"));
        assert.equal(role, "search-keyword");
        if (mode === "focus") scope.document.activeElement = field;
        if (mode === "account") state.accountVersion++;
        if (mode === "part") state.routeSelectionKey = "video:A:p2";
        if (mode === "binding" || mode === "returned") {
          state.subjectId = 202;
          scope.render();
          if (mode === "returned") state.subjectId = 101;
        }
        if (mode === "search") {
          field.value = "another title";
          assert.equal(scope.capturePanelRouteDraft().value, field.value);
        }
        if (mode === "unmounted") scope.panel = { ...scope.panel };
        if (mode === "folded") { state.panelCollapsed = true; scope.render(); }
        if (mode === "removed") { state.subject = { id: 101 }; state.collection = null; scope.render(); }
        const retry = () => scope.handlePanelClick({ isTrusted: true, target: refresh });
        if (mode === "twice") { retry(); scope.showError(new Error("temporary failure")); }
        retry();
        assert.equal(state.error, "");
      }
      state.panelCollapsed = false;
      state.subject = { id: state.subjectId };
      state.collection = { type: 3 };
      scope.render();
      const keep = ["ok", "failed", "twice", "zero", "focus"].includes(mode);
      assert.equal(field.value, keep ? original.value : "1", mode);
    }
  });

  test(label + ": a folded progress draft belongs to the original collection even after a tracking rewrite", async () => {
    for (const mode of ["deleted", "other", "same"]) {
      const scope = routeHarness(source, extension, ["bindEpisodeProgressChanges", "readEpisodeRetryReceipts", "readCollectionRemovals",
        "getNormalEpisodes", "getEpisodeSortValue", "cancelPendingAutoWatch"]);
      const { state } = scope;
      scope.URL = URL;
      scope.window.addEventListener = noop;
      state.accountId = 77;
      state.manualProgressWrites = new Map();
      const receive = scope.bindEpisodeProgressChanges();
      let input = { value: "0", defaultValue: "1" };
      scope.panel.querySelector = selector => selector.includes("progress") ? input : null;
      scope.bindPanelInputDrafts(scope.panel);
      scope.render = () => {
        const drafts = scope.capturePanelInputDrafts(scope.panel);
        input = state.panelCollapsed ? null : { value: "1", defaultValue: "1" };
        scope.bindPanelInputDrafts(scope.panel);
        scope.restorePanelInputDrafts(scope.panel, drafts);
      };
      state.panelCollapsed = true;
      scope.render();
      const id = mode === "other" ? 202 : 101;
      if (mode !== "same") receive(id + "|peer|1|77||deleted||||" + JSON.stringify([["peer:1", 77, id, Date.now()]]));
      if (mode === "deleted") assert.equal(state.collection, null);
      const prior = scope.location.href;
      scope.next = { pageKey: state.pageKey, rawTitle: state.rawTitle, subjectId: 101, episodeNo: 1 };
      scope.location.href += "&spm_id_from=tracking";
      scope.scheduleRouteRefresh(state.rawTitle, state.pageKey, prior);
      await fireTimers(scope);
      await fireTimers(scope);
      if (scope.injections.length) scope.panel = { querySelector: scope.panel.querySelector };
      state.subject = { id: 101 };
      state.collection = { type: 3 };
      state.collectionStatusKnown = true;
      scope.render();
      state.panelCollapsed = false;
      scope.render();
      assert.equal(input.value, mode === "deleted" ? "1" : "0", mode);
    }
  });

  test(label + ": an in-flight editor follows tracking rewrites without losing a failed comment or resending a save", async () => {
    for (const mode of ["session", "failed", "early failure", "accepted", "early success", "twice", "post", "part", "binding", "token", "seek", "reopened", "removed"]) {
      const scope = bundleHarness(source, extension);
      runInSandbox(functions(source, [
        "saveCollectionEditor", "setCollectionEditorSaving", "closeCollectionEditor", "syncSettingsDialog", "writeCollectionEdit",
        "ensureToken", "getCollectionType", "hasCollection", "handleCollectionOperationFailure", "setAccessTokenState", "mergePendingCollection",
      ]), scope);
      const { state } = scope, gate = deferred(), requests = [];
      const fields = { type: { value: "3" }, rate: { value: "8" }, tags: { value: "" }, comment: { value: "my draft" }, private: { checked: false } };
      const notice = { innerHTML: "" };
      const dialog = { querySelectorAll: () => Object.values(fields), querySelector: () => notice };
      Object.assign(scope, {
        URL, SETTINGS_ID: "settings", COLLECTION_COMMENT_MAX_LENGTH: 380, parseTags: () => [], refreshCollectionAfterSave: noop,
        renderBgmApiRelayPrompt: () => "", renderBgmApiRetryNotice: () => "", escapeHtml: String,
        bgmRequest: async (path, options) => {
          if (!options.method) return path.startsWith("/v0/subjects/") ? { id: 101, name: "Series" } : original;
          requests.push(options);
          if (requests.length === 1 && mode !== "session") return scope.trackCollectionWrite(gate.promise, 101, 0);
        },
      });
      scope.document.getElementById = id => id === "settings" ? dialog : scope.panel;
      scope.document.querySelector = key => key.includes("collection-dialog") ? dialog : fields[/edit-(\w+)/.exec(key)?.[1]];
      const original = mode === "post" ? null : { ...state.collection, tags: [], private: false, comment: "before" };
      Object.assign(state, { collection: original, collectionStatusKnown: true, collectionEditorOpen: true,
        collectionEditorContext: { ...scope.captureRouteContext(), subjectId: 101, initialCollection: original } });
      if (mode === "session") state.confirmCurrentSession = () => gate.promise;
      const saving = scope.saveCollectionEditor();
      assert.equal(fields.comment.disabled, true);
      const bridge = deferred();
      if (mode.startsWith("early")) scope.refreshPageInitialState = () => bridge.promise;
      const previous = scope.location.href;
      scope.next = { pageKey: state.pageKey, rawTitle: state.rawTitle, subjectId: mode === "binding" ? 202 : 101, episodeNo: 1 };
      scope.location.href += mode === "seek" ? "&t=9" : "&spm_id_from=new";
      scope.scheduleRouteRefresh(state.rawTitle, state.pageKey, previous);
      if (mode === "twice") {
        const before = scope.location.href;
        scope.location.href += "&vd_source=tracker";
        scope.scheduleRouteRefresh(state.rawTitle, state.pageKey, before);
      }
      if (mode === "part") scope.next.routeSelectionKey = "video:A:p2";
      if (mode === "token") scope.setAccessTokenState("token-b");
      const finish = () => ["accepted", "early success", "reopened", "session", "removed"].includes(mode)
        ? gate.resolve(true) : gate.reject(Object.assign(new Error("denied"), { status: 403 }));
      if (mode.startsWith("early")) {
        finish();
        await saving;
        if (mode === "early failure") await scope.saveCollectionEditor();
        bridge.resolve();
      }
      await fireTimers(scope);
      await fireTimers(scope);
      if (mode === "reopened") state.collectionEditorContext = { ...scope.captureRouteContext(), subjectId: 101, saving: true };
      if (mode === "removed") {
        state.collectionEditorContext.removed = true;
        state.ratingWrite = null;
        state.pendingCollection = null;
      }
      const reload = ["part", "binding", "token", "seek", "reopened"].includes(mode) ? null : scope.loadSubjectBundle();
      if (!mode.startsWith("early")) finish();
      await Promise.all([saving, reload]);
      assert.equal(requests.length, mode === "session" ? 0 : 1, mode);
      if (reload) {
        const accepted = mode === "accepted" || mode === "early success";
        assert.equal(state.collection?.comment, accepted ? "my draft" : original?.comment, mode);
        assert.equal(state.collectionStatusKnown, true);
      }
      if (mode === "reopened") {
        assert.equal(state.collectionEditorContext.saving, true);
        assert.equal(fields.comment.disabled, true);
        continue;
      }
      const keep = ["failed", "early failure", "session", "twice", "post", "removed"].includes(mode);
      assert.equal(state.collectionEditorOpen, keep, mode);
      if (!keep) continue;
      assert.equal(fields.comment.disabled, false, mode);
      assert.equal(fields.comment.value, "my draft", mode);
      scope.syncSettingsDialog();
      if (mode === "removed") {
        assert.match(notice.innerHTML, /收藏记录已变化/);
        await assert.rejects(scope.saveCollectionEditor(), /收藏记录已变化/);
        assert.equal(requests.length, 1);
        continue;
      }
      assert.match(notice.innerHTML, /保留编辑内容/);
      await scope.saveCollectionEditor();
      assert.equal(requests.at(-1).method, mode === "post" ? "POST" : "PATCH", mode);
      assert.equal(requests.at(-1).body.comment, "my draft", mode);
      assert.equal(state.collectionEditorOpen, false, mode);
    }
  });

  for (const dialog of ["settings", "collection"]) {
    test(label + ": preserve the " + dialog + " draft only while playback and binding stay unchanged", async () => {
      for (const mode of ["tracking", "late title", "part", "binding", "late part", "saving", "dismissed"]) {
        if (dialog === "settings" && mode === "saving") continue;
        const scope = routeHarness(source, extension);
        const { state } = scope;
        const old = { ...scope.captureRouteContext(), subjectId: state.subjectId, initialCollection: state.collection };
        state.settingsOpen = dialog === "settings";
        state.collectionEditorOpen = dialog === "collection";
        if (state.collectionEditorOpen) state.collectionEditorContext = old;
        if (mode === "saving") old.saving = true;
        let removed = false;
        scope.removeModal = () => { removed = true; };
        scope.next = { pageKey: state.pageKey, rawTitle: state.rawTitle, subjectId: state.subjectId, episodeNo: 1 };
        scope.location.href += "&spm_id_from=tracking";
        if (mode === "late title") {
          state.unconfirmedVideoTitle = state.rawTitle;
          scope.next.rawTitle = "Confirmed episode";
        }
        if (mode === "part") scope.next.routeSelectionKey = "video:A:p2";
        if (mode === "binding") scope.next.subjectId = 202;
        beginRoute(scope);
        if (mode === "late part") scope.next.routeSelectionKey = "video:A:p2";
        if (mode === "dismissed") {
          state.settingsOpen = false;
          state.collectionEditorOpen = false;
          state.collectionEditorContext = null;
        }
        await fireTimers(scope);
        await fireTimers(scope);
        assert.equal(scope.isRouteContextCurrent(old), false, "earlier operations remain expired");
        const kept = mode === "tracking" || mode === "late title";
        assert.equal(Boolean(state.settingsOpen), kept && dialog === "settings", mode);
        assert.equal(Boolean(state.collectionEditorOpen), kept && dialog === "collection", mode);
        if (kept) assert.equal(removed, false, mode);
        if (kept && dialog === "collection") {
          assert.equal(scope.isRouteContextCurrent(state.collectionEditorContext), true, mode);
          assert.equal(state.collectionEditorContext.initialCollection, old.initialCollection);
        } else assert.equal(state.collectionEditorContext ?? null, null, mode);
      }
    });
  }

  test(`${label}: a part change preserves only accepted edits for the same subject and account`, async () => {
    for (const mode of ["saved", "missing", "draft", "draft after save", "expired", "account", "subject"]) {
      const scope = bundleHarness(source, extension);
      runInSandbox(functions(source, [
        "rateSubject", "ensureToken", "hasCollection", "getRateLevel", "writeCollectionEdit",
        "handleCollectionOperationFailure", "mergePendingCollection", "setAccessTokenState",
      ]), scope);
      const draft = deferred();
      scope.state.collection = { type: 3, rate: 4, comment: "kept" };
      scope.bgmRequest = async (path, { method, body }) => {
        if (method === "PATCH") return body.rate === 7 ? scope.trackCollectionWrite(draft.promise, 101, 0) : undefined;
        if (path.startsWith("/v0/subjects/")) return { id: scope.state.subjectId };
        return mode === "missing" ? null : { type: 3, rate: 4, comment: "remote" };
      };
      if (mode !== "draft") {
        await scope.rateSubject(9);
        assert.equal(scope.state.collection.rate, 9);
      }
      const optimistic = mode.startsWith("draft") ? scope.rateSubject(7) : null;
      if (optimistic) assert.equal(scope.state.collection.rate, 7);
      if (mode === "expired") scope.state.pendingCollection.createdAt -= 301000;
      if (mode === "account") scope.setAccessTokenState("token-b");
      scope.location.href = "https://www.bilibili.com/video/BV1A?p=2";
      scope.next = { pageKey: "video:A", routeSelectionKey: "video:A:p2", rawTitle: "Series episode 2",
        subjectId: mode === "subject" ? 202 : 101, episodeNo: 2 };
      completeRoute(scope, beginRoute(scope));
      assertReloaded(scope, mode);
      const loading = scope.loadSubjectBundle();
      if (optimistic) draft.reject(new Error("unconfirmed draft"));
      await Promise.all([loading, optimistic]);
      const retained = ["saved", "missing", "draft after save"].includes(mode);
      assert.equal(scope.state.collection.rate, retained ? 9 : 4, mode);
      assert.equal(scope.state.collection.comment, mode === "missing" ? "kept" : "remote", mode);
      assert.equal(scope.state.pendingCollection?.rate ?? null, retained ? 9 : null, mode);
      assert.equal(scope.state.ratingWrite, null, mode);
      assert.equal(scope.state.error, "", mode);
    }
  });

  test(`${label}: a rating accepted across a part change wins over the previous save and stale GETs`, async () => {
    for (const mode of ["first", "second", "stale GET", "before route settles", "before load", "token", "subject"]) {
      const scope = bundleHarness(source, extension);
      const gate = deferred();
      const reads = [];
      const patches = [];
      const inputs = { type: { value: "3" }, rate: {}, tags: { value: "" }, comment: { value: "edited" }, private: {} };
      Object.assign(scope, {
        SUBJECT_TYPES: { 3: "在看" }, COLLECTION_COMMENT_MAX_LENGTH: 380, SETTINGS_ID: "settings",
        getCommonTags: () => [], escapeHtml: String, formatRatePreview: String, refreshCollectionAfterSave: async () => {},
        mountModal: (_action, html) => { inputs.rate.value = /data-role="edit-rate" value="(\d+)"/.exec(html)[1]; },
      });
      scope.document.querySelector = (query) => inputs[/edit-(type|rate|tags|comment|private)/.exec(query)?.[1]] || null;
      runInSandbox(functions(source, [
        "rateSubject", "ensureToken", "hasCollection", "getRate", "getRateLevel", "writeCollectionEdit",
        "handleCollectionOperationFailure", "mergePendingCollection", "setAccessTokenState", "getCollectionType",
        "openCollectionEditor", "renderCollectionEditorDialog", "saveCollectionEditor", "setCollectionEditorSaving", "parseTags",
      ]), scope);
      const switched = mode === "token" || mode === "subject";
      let accepted = false;
      scope.state.collection = { type: 3, rate: 4 };
      scope.bgmRequest = async (path, { method, body }) => {
        if (method === "PATCH") {
          patches.push({ ...body });
          if (body.rate === 7 && !body.comment) await scope.trackCollectionWrite(gate.promise, 101, 0);
          return;
        }
        if (path.startsWith("/v0/subjects/")) return { id: scope.state.subjectId };
        reads.push(accepted);
        return { type: 3, rate: accepted && !switched && mode !== "stale GET" ? 7 : 4 };
      };
      if (mode !== "first") await scope.rateSubject(9);
      reads.length = 0;
      const rating = scope.rateSubject(7);
      const finish = async () => { accepted = true; gate.resolve(); await rating; };
      scope.location.href = "https://www.bilibili.com/video/BV1A?p=2";
      scope.next = { pageKey: "video:A", routeSelectionKey: "video:A:p2", rawTitle: "Series episode 2",
        subjectId: mode === "subject" ? 202 : 101, episodeNo: 2 };
      const seq = beginRoute(scope);
      if (mode === "before route settles") await finish();
      completeRoute(scope, seq);
      if (mode === "before load") await finish();
      if (mode === "token") scope.setAccessTokenState("token-b");
      const load = scope.loadSubjectBundle();
      await new Promise(setImmediate);
      if (!accepted) {
        if (switched) assert.equal(scope.state.collection.rate, 4, "new target does not wait for the previous write");
        else assert.deepEqual(reads, [], "no user data read until the write settles");
        await finish();
      }
      await load;
      assert.equal(scope.state.ratingWrite, null, mode);
      assert.equal(scope.state.collection.rate, switched ? 4 : 7, mode);
      assert.equal(scope.state.pendingCollection?.rate ?? null, mode === "stale GET" ? 7 : null, mode);
      scope.openCollectionEditor();
      await scope.saveCollectionEditor();
      assert.equal(patches.at(-1).comment, "edited", mode);
      assert.equal(inputs.rate.value, switched ? "4" : "7", mode);
      assert.equal(Object.hasOwn(patches.at(-1), "rate"), false, mode);
    }
  });

  test(`${label}: deleting during a part change retires the previous rating even before the new route settles`, async () => {
    const scope = bundleHarness(source, extension);
    runInSandbox(functions(source, ["ensureToken", "hasCollection", "deleteCollection", "mergePendingCollection"]), scope);
    const entered = deferred();
    const removed = deferred();
    scope.getCurrentUsername = async () => "account-a";
    scope.requestBangumiFirstPartyDelete = async () => { entered.resolve(); await removed.promise; };
    scope.bgmRequest = async (path) => path.startsWith("/v0/subjects/") ? { id: 101 } : null;
    scope.state.pendingCollection = {
      subjectId: 101, accountVersion: 0, rate: 8, snapshot: scope.state.collection, createdAt: Date.now(),
    };
    const removal = scope.deleteCollection(101);
    await entered.promise;
    scope.location.href = "https://www.bilibili.com/video/BV1A?p=2";
    scope.next = { pageKey: "video:A", routeSelectionKey: "video:A:p2", rawTitle: "Series episode 2", subjectId: 101, episodeNo: 2 };
    const seq = beginRoute(scope);
    removed.resolve();
    await removal;
    completeRoute(scope, seq);
    await scope.loadSubjectBundle();
    assert.equal(scope.state.collectionEditContext, null);
    assert.equal(scope.state.pendingCollection, null);
    assert.equal(scope.state.collection, null);
  });

  test(`${label}: page history changes are observed once across execution worlds`, () => {
    for (const native of [true, false]) {
      const events = {}, scheduled = [];
      let observer;
      const location = new URL("https://www.bilibili.com/video/BV1OLD");
      const add = (type, listener) => { events[type] = listener; };
      const scope = {
        location, window: { addEventListener: add, navigation: native ? { addEventListener: add } : undefined },
        getCurrentRouteSelectionKey: () => location.pathname,
        state: { pageKey: "old", rawTitle: "title" }, document: { documentElement: {}, addEventListener: add },
        MutationObserver: class {
          constructor(callback) { this.notify = callback; }
          observe(_root, options) { this.options = options; observer = this; }
        },
        history: {
          replaceState(_state, _title, href) {
            location.href = new URL(href, location.href).href;
            events.currententrychange?.();
          },
        },
        getPageKey: () => location.pathname, isOfficialBangumiPage: () => false,
        scheduleRouteRefresh: (...args) => scheduled.push(args),
      };
      runInSandbox(functions(source, ["observeRouteChanges", "hookHistoryNavigation", "normalizeTitleText"]), scope);
      scope.observeRouteChanges();
      // A page-world pushState bypasses the content script's history wrapper.
      location.pathname = "/video/BV1NEW";
      if (native) events.currententrychange?.();
      else if (observer.options.characterData) observer.notify([{ type: "characterData" }]);
      assert.deepEqual(scheduled, [["title", "old", "https://www.bilibili.com/video/BV1OLD"]]);
      observer.notify([{ type: "childList" }]);
      scope.history.replaceState({}, "", "?p=2");
      events.popstate();
      observer.notify([{ type: "attributes" }]);
      assert.equal(scheduled.length, 2);
      scope.state.unconfirmedVideoTitle = "title";
      scope.normalizeBindingToken = value => value;
      scope.getPageTitle = () => "";
      observer.notify([{ type: "childList" }]);
      assert.equal(scheduled.length, 2, "a temporarily absent H1 must not start another route pass");
      scope.getPageTitle = () => "a delayed title";
      if (observer.options.characterData) observer.notify([{ type: "characterData" }]);
      assert.equal(scheduled.length, 3, "a new title can arrive after the last episode refresh");
    }
  });

  test(`${label}: route selection distinguishes P and ignores tracking parameters`, () => {
    const scope = { URL, location: { href: "https://www.bilibili.com/video/BV1SXTd6fEnC?p=1&spm_id_from=old" } };
    runInSandbox(functions(source, ["getCurrentRouteSelectionKey", "getCurrentRouteKey", "getCurrentPartNoFromUrl"]), scope);
    const first = scope.getCurrentRouteSelectionKey();
    scope.location.href = "https://www.bilibili.com/video/BV1SXTd6fEnC?p=2&spm_id_from=new";
    assert.notEqual(scope.getCurrentRouteSelectionKey(), first);
    const second = scope.getCurrentRouteSelectionKey();
    scope.location.href = "https://www.bilibili.com/video/BV1SXTd6fEnC?p=2&spm_id_from=other";
    assert.equal(scope.getCurrentRouteSelectionKey(), second);
  });

  test(`${label}: legacy AV routes reset playback on part changes without losing the archive key`, () => {
    const scope = { URL, location: { href: "https://www.bilibili.com/video/av123/" } };
    runInSandbox(functions(source, ["getCurrentRouteSelectionKey", "getCurrentRouteKey", "getCurrentPartNoFromUrl"]), scope);
    const archive = scope.getCurrentRouteKey();
    const first = scope.getCurrentRouteSelectionKey();
    scope.location.href += "?p=2";
    assert.notEqual(scope.getCurrentRouteSelectionKey(), first);
    assert.equal(scope.getCurrentRouteKey(), archive);
    const second = scope.getCurrentRouteSelectionKey();
    scope.location.href = "https://www.bilibili.com/video/av000123?p=2";
    assert.equal(scope.getCurrentRouteSelectionKey(), second);
    scope.location.href = "https://www.bilibili.com/video/AV000123/";
    assert.equal(scope.getCurrentRouteSelectionKey(), first);
  });

  test(`${label}: a sidebar BV or P selection ahead of the URL is recognized as a partial transition`, () => {
    let selected = [{ bvid: "BV1GfeJ6PEWC", activePart: 1, itemClass: "normal" }];
    const item = ({ bvid }) => ({ getAttribute: () => bvid });
    const scope = {
      getBvIdFromUrl: () => "BV1D4bV6AE8p",
      getCurrentPartNoFromUrl: () => 2,
      getVideoPartListNodes: () => Array.from({ length: 7 }, (_, index) => ({ active: index + 1 === selected[0].activePart })),
      isActiveVideoPartNode: (node) => node.active,
      document: { querySelectorAll: (selector) => selected.filter((record) => (
        !selector.includes(":is(.head, .normal)") || ["head", "normal"].includes(record.itemClass)
      )).map((record) => ({
        closest: () => item(record),
      })) },
    };
    runInSandbox(functions(source, ["isVideoCollectionSelectionAheadOfRoute"]), scope);
    assert.equal(scope.isVideoCollectionSelectionAheadOfRoute(), true);
    selected = [{ bvid: "BV1D4bV6AE8p", activePart: 3, itemClass: "head" }];
    assert.equal(scope.isVideoCollectionSelectionAheadOfRoute(), true, "same-BV P3 is ahead of the URL's P2");
    selected = [{ bvid: "BV1D4bV6AE8p", activePart: 2, itemClass: "head" }];
    assert.equal(scope.isVideoCollectionSelectionAheadOfRoute(), false);
    selected = [{ bvid: "BV1GfeJ6PEWC", activePart: 1, itemClass: "normal" }, { bvid: "BV1D4bV6AE8p", activePart: 2, itemClass: "page-item" }];
    assert.equal(scope.isVideoCollectionSelectionAheadOfRoute(), true, "a stale P active in the old BV cannot outvote the new single-P active item");
    selected = [{ bvid: "BV1D4bV6AE8p", activePart: 2, itemClass: "head" }, { bvid: "BV1GfeJ6PEWC", activePart: 1, itemClass: "normal" }];
    assert.equal(scope.isVideoCollectionSelectionAheadOfRoute(), false, "ambiguous active markers do not override the current route");
  });

  test(`${label}: a settled same-subject route preserves the complete bundle and resets episode observations`, () => {
    const scope = routeHarness(source, extension);
    const retained = Object.fromEntries([
      "subject", "subjectBundleContext", "subjectInfoLinks", "subjectInfoWebRows", "characters", "subjectImageRelayBase",
      "collection", "episodes", "episodeCollections",
    ].map((field) => [field, scope.state[field]]));
    const oldOperation = scope.captureCollectionOperationContext();
    const oldSeq = scope.routeRefreshSeq;
    const loadId = scope.panelLoadProgress.loadId;
    const seq = beginRoute(scope);
    assert.equal(scope.state.routeRefreshPending, true);
    assert.equal(scope.panel.inert, true);
    assert.equal(scope.renders.length, 0, "the pending route must not replace the settled display with loading UI");
    assert.equal(scope.isCollectionOperationContextCurrent(oldOperation), false, "old writes expire as soon as navigation starts");
    completeRoute(scope, seq);
    for (const [field, value] of Object.entries(retained)) assert.equal(scope.state[field], value, `${field} is reused by identity`);
    assert.equal(scope.state.currentEpisodeNo, 2);
    assert.equal(scope.state.currentEpisodeNumberSource, "ordinal");
    assert.deepEqual(scope.recognitions, [{ subjectId: 101, guess: null }]);
    assert.equal(scope.state.autoEpisodeSyncLastKey, "");
    assert.equal(Object.keys(scope.state.autoWatchFailures).length, 0);
    assert.equal(scope.state.autoWatchLastVideoKey, "");
    assert.equal(scope.state.autoWatchLastVideoTime, 0);
    assert.equal(scope.state.autoWatchLastObservedAt, 0);
    assert.equal(scope.state.autoWatchSawHiddenSinceLastObservation, false);
    assert.equal(scope.state.autoWatchSeekStartTime, null);
    assert.equal(scope.state.autoWatchBlockedKey, "");
    for (const field of ["longVideoEpisodeGuess", "longVideoDetectionCache", "longVideoDetectionKeyMemo"]) assert.equal(scope.state[field], null);
    assert.equal(scope.state.longVideoIdentifyDismissedKey, "");
    assert.equal(scope.state.busy, false);
    assert.equal(scope.state.routeRefreshPending, false);
    assert.equal(scope.state.routeSubjectReuse, null);
    assert.equal(scope.routeRefreshSeq, oldSeq + 2);
    assert.equal(scope.panelLoadProgress.loadId, loadId + 1, "old load-progress callbacks are invalidated");
    assert.deepEqual(scope.renders, [true]);
    assert.deepEqual(scope.injections, []);
    assert.equal(scope.repositionCount, 1);
    assert.equal(scope.episodeScheduleCount, 1);
    assert.equal(scope.isCollectionOperationContextCurrent(oldOperation), false);
    assert.equal(scope.isCollectionOperationContextCurrent(scope.captureCollectionOperationContext()), true);
  });

  test(`${label}: a reused panel follows a layout anchor that expands after navigation settles`, () => {
    const scope = routeHarness(source, extension, ["repositionPanel", "layoutPanelWithoutOwningBiliDom"]);
    let anchorBottom = 100;
    const anchor = { getBoundingClientRect: () => ({ bottom: anchorBottom }) };
    const rightColumn = {
      querySelector: () => ({ querySelector: () => anchor }),
      getBoundingClientRect: () => ({ left: 900, width: 340 }),
    };
    scope.document.body = {};
    Object.assign(scope.panel, {
      parentElement: scope.document.body,
      style: {},
      classList: { toggle: noop },
      getBoundingClientRect: () => ({ height: 400 }),
    });
    scope.findRightColumn = () => rightColumn;
    scope.findOfficialBangumiLayoutAnchor = () => null;
    scope.hasOverlappingBiliMusicOverlay = () => false;
    scope.isVisible = () => true;
    scope.reserveLayoutSpace = noop;
    scope.stabilizePanelReserve = (_panel, reserve) => reserve;
    const panel = scope.panel;
    const subject = scope.state.subject;
    beginRoute(scope);
    scope.timers.length = 0;
    completeRoute(scope);
    assert.equal(panel.style.top, "112px");
    const layoutTimers = scope.timers.splice(0).sort((left, right) => left.delay - right.delay);
    for (const timer of layoutTimers.filter(({ delay }) => delay < 600)) timer.callback();
    anchorBottom += 140;
    for (const timer of layoutTimers.filter(({ delay }) => delay >= 600)) timer.callback();
    assert.equal(panel.style.top, "252px", "late Bilibili layout changes must reposition the retained panel without scrolling");
    assert.equal(scope.panel, panel);
    assert.equal(scope.state.subject, subject);
    assert.deepEqual(scope.injections, [], "layout recovery must not remount or reload the subject");
  });

  test(`${label}: repeated route notifications and a rapid second navigation keep one reusable snapshot`, async () => {
    const scope = routeHarness(source, extension);
    const original = scope.state.subjectBundleContext;
    beginRoute(scope);
    const firstSeq = scope.routeRefreshSeq;
    beginRoute(scope);
    assert.equal(scope.state.routeSubjectReuse, original, "the duplicate must not recapture busy=true as a failed candidate");
    scope.next = { pageKey: "video:C", rawTitle: "Series episode 3", subjectId: 101, episodeNo: 3 };
    beginRoute(scope);
    completeRoute(scope, firstSeq);
    assert.equal(scope.state.pageKey, "video:A", "a superseded route callback must not consume the latest DOM");
    await fireTimers(scope);
    assert.equal(scope.state.pageKey, "video:C");
    assert.equal(scope.state.currentEpisodeNo, 3);
    assert.equal(scope.state.subjectBundleContext, original);
    assert.deepEqual(scope.renders, [true]);
    assert.equal(scope.episodeScheduleCount, 1);
    assert.deepEqual(scope.injections, []);
  });

  test(`${label}: route reuse waits for page-state readiness and ignores a superseded pending bridge`, async () => {
    const scope = routeHarness(source, extension);
    const oldBridge = deferred();
    const newBridge = deferred();
    scope.refreshPageInitialState = () => oldBridge.promise;
    beginRoute(scope);
    const firstTimers = scope.timers.splice(0);
    firstTimers[0].callback();
    await Promise.resolve();
    assert.equal(scope.state.pageKey, "video:A");
    scope.refreshPageInitialState = () => newBridge.promise;
    scope.next = { pageKey: "video:C", rawTitle: "Series episode 3", subjectId: 101, episodeNo: 3 };
    beginRoute(scope);
    scope.timers[0].callback();
    oldBridge.resolve();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(scope.state.pageKey, "video:A");
    assert.equal(scope.renders.length, 0);
    newBridge.resolve();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(scope.state.pageKey, "video:C");
    assert.deepEqual(scope.renders, [true]);
  });

  test(`${label}: a tab caption lagging several BVs is retained only while it is visible`, () => {
    const scope = routeHarness(source, extension);
    const move = title => {
      Object.assign(scope.next, { pageKey: "video:" + title, rawTitle: title });
      const seq = beginRoute(scope);
      scope.refreshAfterRouteChange(seq, scope.state.rawTitle, scope.state.pageKey, false);
    };
    scope.document.title = "Series episode 1_哔哩哔哩_bilibili";
    move("Next");
    scope.document.title = "(99+) " + scope.document.title;
    move("Another");
    move("More");
    assert.deepEqual(Array.from(scope.state.previousVideoHeadings), ["another", "series episode 1"]);
    assert.equal(scope.getStaleVideoCaption(), "series episode 1");
    scope.document.title = "More — an alternative title";
    move("Last");
    assert.deepEqual(Array.from(scope.state.previousVideoHeadings), ["more"]);
    assert.equal(scope.getStaleVideoCaption(), "");
    scope.document.title = "Series episode 1";
    assert.equal(scope.getStaleVideoCaption(), "");
  });

  test(`${label}: a same-key and same-title route still settles at the forced pass`, () => {
    const scope = routeHarness(source, extension);
    scope.next.pageKey = scope.state.pageKey;
    scope.next.rawTitle = scope.state.rawTitle;
    const seq = beginRoute(scope);
    scope.refreshAfterRouteChange(seq, scope.state.rawTitle, scope.state.pageKey, false);
    assert.equal(scope.state.routeRefreshPending, true);
    assert.equal(scope.renders.length, 0);
    scope.refreshAfterRouteChange(seq, scope.state.rawTitle, scope.state.pageKey, true);
    assert.equal(scope.state.currentEpisodeNo, 2);
    assert.equal(scope.statusChecks, 0, "an unchanged playback selection must not request status again");
    assert.deepEqual(scope.renders, [true]);
  });

  test(`${label}: a same-BV part switch settles on the first ready pass despite an unchanged H1`, () => {
    const scope = routeHarness(source, extension);
    scope.next.pageKey = scope.state.pageKey;
    scope.next.rawTitle = scope.state.rawTitle;
    scope.next.routeSelectionKey = "video:A:p2";
    const originalPanel = scope.panel;
    const originalBundle = scope.state.subjectBundleContext;
    const seq = beginRoute(scope);
    scope.refreshAfterRouteChange(seq, scope.state.rawTitle, scope.state.pageKey, false);
    assert.equal(scope.state.routeRefreshPending, false);
    assert.equal(scope.state.routeSelectionKey, "video:A:p2");
    assert.equal(scope.statusChecks, 1, "a settled part switch must start one status check");
    assert.equal(scope.state.subjectBundleContext, originalBundle);
    assert.equal(scope.panel, originalPanel);
    assert.equal(scope.state.currentEpisodeNo, 2);
    assert.deepEqual(scope.renders, [true]);
    assert.deepEqual(scope.injections, []);
  });

  test(`${label}: a P selection ahead of the URL leaves the old panel reusable`, () => {
    const scope = routeHarness(source, extension, ["refreshEpisodeContextIfChanged"]);
    const originalPanel = scope.panel;
    const originalBundle = scope.state.subjectBundleContext;
    scope.isVideoCollectionSelectionAheadOfRoute = () => true;
    scope.refreshCurrentBindingIfChanged = () => { scope.state.subject = null; scope.state.subjectBundleContext = null; };
    scope.refreshEpisodeContextIfChanged(scope.episodeContextRefreshSeq);
    assert.equal(scope.state.subjectBundleContext, originalBundle);
    scope.isVideoCollectionSelectionAheadOfRoute = () => false;
    scope.next.pageKey = scope.state.pageKey;
    scope.next.rawTitle = scope.state.rawTitle;
    scope.next.routeSelectionKey = "video:A:p3";
    const seq = beginRoute(scope);
    scope.refreshAfterRouteChange(seq, scope.state.rawTitle, scope.state.pageKey, false);
    assert.equal(scope.state.subjectBundleContext, originalBundle);
    assert.equal(scope.panel, originalPanel);
    assert.deepEqual(scope.renders, [true]);
    assert.deepEqual(scope.injections, []);
  });

  test(`${label}: official ep routes with an unchanged H1 and page key keep the existing settle delay`, () => {
    const scope = routeHarness(source, extension);
    scope.state.routeSelectionKey = "/bangumi/play/ep101";
    scope.next.pageKey = scope.state.pageKey;
    scope.next.rawTitle = scope.state.rawTitle;
    scope.next.routeSelectionKey = "/bangumi/play/ep102";
    const seq = beginRoute(scope);
    scope.refreshAfterRouteChange(seq, scope.state.rawTitle, scope.state.pageKey, false);
    assert.equal(scope.state.routeRefreshPending, true);
    scope.refreshAfterRouteChange(seq, scope.state.rawTitle, scope.state.pageKey, true);
    assert.equal(scope.state.routeRefreshPending, false);
    assert.deepEqual(scope.renders, [true]);
  });

  test(label + ": only the waiting video can pick up a silent owner update on playback", async () => {
    const { scope, events } = videoHistoryHarness(source, extension, { BVOLD: 101 });
    const target = {};
    let reads = 0, owner = {};
    scope.getActiveVideoElement = () => target;
    scope.getPageOwnerInfo = () => owner;
    scope.refreshCurrentBindingIfChanged = () => false;
    scope.refreshPageInitialState = async () => { reads++; };
    events.playing({ target });
    const slot = scope.state.waitingForOwnerCard = { isConnected: true };
    events.playing({ target: {} });
    scope.state.routeRefreshPending = true;
    events.playing({ target });
    scope.state.routeRefreshPending = false;
    assert.equal(reads, 0);
    events.loadedmetadata({ target });
    await new Promise(setImmediate);
    assert.equal(reads, 1);
    assert.equal(scope.state.waitingForOwnerCard, slot);
    owner = { mid: "42" };
    events.playing({ target });
    await new Promise(setImmediate);
    assert.equal(scope.state.waitingForOwnerCard, null);
    events.playing({ target });
    assert.equal(reads, 2);
    assert.deepEqual(scope.renders, [true]);
  });

  test(label + ": late evidence for an identical title triggers one current-page check without polling", async () => {
    for (const signal of ["heading", "replacement", "metadata", "different title", "superseded"]) {
      const bindings = { BVOLD: 101, "title:123|Series episode 1": 101 };
      const { scope, visit, events } = videoHistoryHarness(source, extension, bindings);
      visit("/video/BVNEW");
      await fireTimers(scope);
      assert.equal(scope.state.subjectId, null);
      const video = {}, titleText = {}, heading = { contains: node => node === titleText };
      const read = deferred();
      let reads = 0, refreshes = 0;
      scope.document.querySelector = () => heading;
      scope.getActiveVideoElement = () => video;
      scope.refreshPageInitialState = () => { reads++; return read.promise; };
      const refresh = scope.refreshPageContext;
      scope.refreshPageContext = () => { refreshes++; refresh(); };
      scope.updateBindings = async update => {
        // The storage lock resumes after binding resolution, when the
        // originating route sequence must still be current.
        await Promise.resolve();
        return update(bindings);
      };
      events.mutate([{ type: "characterData", target: {} }]);
      events.loadedmetadata?.({ target: {} });
      assert.equal(reads, 0, "ignore other players and incidental DOM updates");
      if (signal === "metadata") events.loadedmetadata?.({ target: video });
      else if (signal === "replacement") events.mutate([{ type: "childList", target: {}, addedNodes: [heading] }]);
      else events.mutate([{ type: "characterData", target: titleText }]);
      assert.equal(reads, 1, signal);
      events.loadedmetadata({ target: video });
      assert.equal(reads, 1, "the pending bridge already covers this event");
      assert.equal(scope.timers.length, 0);
      if (signal === "superseded") visit("/video/BVTHIRD");
      scope.snapshot = { videoData: {
        bvid: "BVNEW", title: signal === "different title" ? "Unrelated series" : "Series episode 1",
      } };
      read.resolve(scope.snapshot);
      await new Promise(setImmediate);
      const confirmed = signal !== "different title" && signal !== "superseded";
      assert.equal(scope.state.subjectId, confirmed ? 101 : null, signal);
      assert.equal(bindings.BVNEW, confirmed ? 101 : undefined, signal);
      assert.equal(bindings.BVTHIRD, undefined);
      if (signal === "superseded") assert.equal(refreshes, 0);
      if (confirmed) {
        assert.equal(refreshes, 1, "the ordinary page pass commits the confirmed binding");
        assert.equal(scope.state.unconfirmedVideoTitle, "");
        events.loadedmetadata({ target: video });
        assert.equal(reads, 1, "confirmation ends the watch");
      }
    }
  });

  for (const destination of ["BVOLD", "av0003003", "BVNEXT"]) {
    test(label + ": interrupted navigation cannot propagate an intermediate title to " + destination, async () => {
      const returning = destination === "BVOLD";
      const alias = "title:123|Intermediate series";
      const bindings = { BVOLD: 101, "title:123|Series episode 1": 101 };
      if (!returning) bindings[alias] = 202;
      const { scope, visit } = videoHistoryHarness(source, extension, bindings);
      visit("/video/BVMIDDLE");
      scope.next.rawTitle = "Intermediate series";
      visit("/video/" + destination);
      visit("?spm_id_from=tracking");
      await fireTimers(scope);
      assert.equal(scope.state.subjectId, returning ? 101 : null);
      assert.equal(bindings[alias], returning ? undefined : 202);
      assert.equal(bindings["/video/" + destination], returning ? 101 : undefined);
      assert.equal(bindings.BVMIDDLE, undefined);

      scope.next.rawTitle = returning ? "Series episode 1" : "Next series";
      assert.equal(scope.getCurrentBinding(), returning ? 101 : null);
      assert.equal(scope.state.unconfirmedVideoTitle, "");
      if (returning) {
        visit("/video/BVMIDDLE");
        scope.next.rawTitle = "Intermediate series";
        scope.snapshot = { videoData: { bvid: "BVMIDDLE", title: scope.next.rawTitle } };
        await fireTimers(scope);
        assert.equal(scope.state.subjectId, null);
        assert.equal(bindings.BVMIDDLE, undefined);
      }
    });
  }

  test(label + ": the forced route pass must not migrate the previous archive's title to a new BV", async () => {
    for (const mode of ["stale", "missing", "fallback-title", "direct", "new-metadata-first", "same-title", "late-same-title"]) {
      const bindings = mode === "direct" ? { BVNEW: 202 } : {};
      const { scope, visit } = videoHistoryHarness(source, extension, bindings);
      const title = scope.state.rawTitle;
      const oldTitleKey = "title:123|" + title;
      const newTitleKey = "title:123|Another series";
      if (mode !== "direct") Object.assign(bindings, { [oldTitleKey]: 101, [newTitleKey]: 303 });
      const metadata = { bvid: "BVNEW", title };
      scope.snapshot = mode === "missing" || mode === "late-same-title" ? {}
        : { videoData: mode === "same-title" ? metadata : mode === "new-metadata-first"
          ? { bvid: "BVNEW", title: "Another series" } : { bvid: "BVOLD", title } };
      if (mode === "fallback-title") scope.next.rawTitle += "_哔哩哔哩_bilibili";
      visit("/video/BVNEW/");
      await fireTimers(scope);
      if (mode === "same-title") {
        assert.equal(scope.state.subjectId, 101, "current metadata confirms the identical H1");
        assert.equal(bindings.BVNEW, 101);
        continue;
      }
      if (mode === "direct") {
        assert.equal(scope.state.subjectId, 202, "a direct binding remains valid");
        assert.equal(bindings[oldTitleKey], undefined, "do not add the previous title to the direct binding");
        continue;
      }
      assert.equal(scope.state.subjectId, null, mode);
      assert.equal(bindings.BVNEW, undefined, mode);
      assert.equal(bindings["/video/BVNEW"], undefined, mode);
      visit("?spm_id_from=tracking");
      await fireTimers(scope);
      assert.equal(scope.getCurrentBinding(), null, "tracking cleanup cannot validate a stale title");
      if (mode === "late-same-title") {
        scope.snapshot = { videoData: metadata };
        assert.equal(scope.getCurrentBinding(), 101, "late metadata can confirm a real identical title");
      } else {
        scope.next.rawTitle = "Another series";
        assert.equal(scope.getCurrentBinding(), 303, "late H1 restores normal title matching");
        assert.equal(bindings.BVNEW, 303);
      }
    }
  });

  test(`${label}: a new BV waits for its H1 before resolving the binding`, () => {
    const scope = routeHarness(source, extension);
    const originalPanel = scope.panel;
    const originalBundle = scope.state.subjectBundleContext;
    scope.next.rawTitle = scope.state.rawTitle;
    scope.next.subjectId = null; // The old H1 does not identify the new archive yet.
    const seq = beginRoute(scope);
    scope.refreshAfterRouteChange(seq, scope.state.rawTitle, scope.state.pageKey, false);
    assert.equal(scope.state.routeRefreshPending, true);
    assert.equal(scope.state.subjectBundleContext, originalBundle);
    assert.equal(scope.state.subjectId, 101);
    assert.deepEqual(scope.injections, []);
    scope.next.rawTitle = "Series episode 2";
    scope.next.subjectId = 101;
    scope.refreshAfterRouteChange(seq, scope.state.rawTitle, scope.state.pageKey, false);
    assert.equal(scope.state.routeRefreshPending, false);
    assert.equal(scope.state.subjectBundleContext, originalBundle);
    assert.equal(scope.panel, originalPanel);
    assert.deepEqual(scope.renders, [true]);
    assert.deepEqual(scope.injections, []);
  });

  test(`${label}: a stable binding page key does not hide a cross-BV title transition`, () => {
    const scope = routeHarness(source, extension);
    scope.next.pageKey = scope.state.pageKey;
    scope.next.routeSelectionKey = "video:B:p1";
    scope.next.rawTitle = scope.state.rawTitle;
    scope.next.subjectId = null;
    const seq = beginRoute(scope);
    scope.refreshAfterRouteChange(seq, scope.state.rawTitle, scope.state.pageKey, false);
    assert.equal(scope.state.routeRefreshPending, true);
    assert.equal(scope.state.subjectId, 101);
    scope.next.rawTitle = "Series episode 2";
    scope.next.subjectId = 101;
    scope.refreshAfterRouteChange(seq, scope.state.rawTitle, scope.state.pageKey, false);
    assert.equal(scope.state.routeRefreshPending, false);
    assert.deepEqual(scope.renders, [true]);
    assert.deepEqual(scope.injections, []);
  });

  test(`${label}: active sidebar BV, route, and H1 may settle in that order without dropping the panel`, () => {
    const scope = routeHarness(source, extension, ["refreshEpisodeContextIfChanged"]);
    const originalPanel = scope.panel;
    const originalBundle = scope.state.subjectBundleContext;
    let bindingChecks = 0;
    let sidebarAhead = true;
    scope.isVideoCollectionSelectionAheadOfRoute = () => sidebarAhead;
    scope.refreshCurrentBindingIfChanged = () => { bindingChecks += 1; scope.state.subject = null; };
    scope.next.pageKey = scope.state.pageKey;
    scope.next.rawTitle = scope.state.rawTitle;
    scope.next.subjectId = null;
    scope.refreshEpisodeContextIfChanged(scope.episodeContextRefreshSeq);
    assert.equal(bindingChecks, 0);
    assert.equal(scope.state.subjectBundleContext, originalBundle);
    assert.equal(scope.state.subject?.id, 101);
    sidebarAhead = false;
    scope.next.pageKey = "video:B";
    const seq = beginRoute(scope);
    scope.refreshAfterRouteChange(seq, scope.state.rawTitle, scope.state.pageKey, false);
    assert.equal(scope.state.routeRefreshPending, true, "the new BV still shows the previous H1");
    scope.next.rawTitle = "Series episode 2";
    scope.next.subjectId = 101;
    scope.refreshAfterRouteChange(seq, scope.state.rawTitle, scope.state.pageKey, false);
    assert.equal(scope.state.subjectBundleContext, originalBundle);
    assert.equal(scope.panel, originalPanel);
    assert.deepEqual(scope.injections, []);
    assert.deepEqual(scope.renders, [true]);
  });

  test(`${label}: changed subject, unbound page, token, and panel eligibility force a fresh bundle`, () => {
    const cases = [
      ["different subject", (scope) => { scope.next.subjectId = 202; }],
      ["unbound", (scope) => { scope.next.subjectId = null; }],
      ["changed token", (scope) => { scope.state.token = "token-b"; }],
      ["search-only panel", (scope) => { scope.fullPanel = false; }],
      ["new collection operation", (scope) => { scope.state.collectionRefreshContext = {}; }],
      ["replaced snapshot with the same values", (scope) => { scope.state.subjectBundleContext = { ...scope.state.subjectBundleContext }; }],
    ];
    for (const [name, change] of cases) {
      const scope = routeHarness(source, extension);
      beginRoute(scope);
      change(scope);
      completeRoute(scope);
      assertReloaded(scope, name);
      assert.equal(scope.recognitions[0].subjectId, scope.next.subjectId, `${name}: recognize only after resolving the new binding`);
    }
  });

  test(`${label}: incomplete or unconfirmed state cannot be captured for reuse`, () => {
    const cases = [
      ["busy", (scope) => { scope.state.busy = true; }],
      ["automatic episode mutation", (scope) => { scope.state.autoEpisodeSyncing = true; }],
      ["write count despite idle UI", (scope) => { scope.getCollectionWriteState(101).count = 1; }],
      ["pending optimistic collection", (scope) => { scope.state.pendingCollection = { subjectId: 101, rate: 9 }; }],
      ["failed prior operation", (scope) => { scope.state.error = "Read failed"; }],
      ["unfinished initial load", (scope) => { scope.state.subject = null; }],
      ["no completed snapshot", (scope) => { scope.state.subjectBundleContext = null; }],
      ["loaded subject differs", (scope) => { scope.state.subject = { id: 202 }; }],
      ["snapshot subject differs", (scope) => { scope.state.subjectBundleContext.subjectId = 202; }],
      ["snapshot belongs to old token", (scope) => { scope.state.subjectBundleContext.token = "token-old"; }],
      ["snapshot predates latest write", (scope) => { scope.state.collectionRefreshContext = {}; }],
      ["in-flight bundle despite idle UI", (scope) => { scope.subjectBundleRequests.set("pending", {}); }],
      ["inline confirmation", (scope) => { scope.state.inlineConfirm = {}; }],
      ["long-video prompt", (scope) => { scope.state.longVideoBindingPrompt = {}; }],
      ["relay prompt", (scope) => { scope.state.apiRelayPrompt = {}; }],
      ["unresolved search", (scope) => { scope.state.searchResults = [{ id: 202 }]; }],
    ];
    for (const [name, change] of cases) {
      const scope = routeHarness(source, extension);
      change(scope);
      beginRoute(scope);
      assert.equal(scope.state.routeSubjectReuse, null, name);
      completeRoute(scope);
      assertReloaded(scope, name);
    }
  });

  test(`${label}: token A to B to A during pending navigation cannot revive the snapshot of cleared collection data`, () => {
    const scope = routeHarness(source, extension, ["setAccessTokenState"]);
    scope.pendingRequests = new Map();
    const original = scope.state.subjectBundleContext;
    beginRoute(scope);
    assert.equal(scope.state.routeSubjectReuse, original);
    assert.equal(scope.setAccessTokenState("token-b"), true);
    assert.equal(scope.state.subjectBundleContext, null);
    assert.equal(scope.state.collection, null);
    assert.equal(scope.state.episodeCollections.length, 0);
    assert.equal(scope.setAccessTokenState("token-a"), true);
    assert.equal(scope.state.token, original.token, "the token string alone matches the pre-navigation snapshot again");
    assert.equal(scope.state.subjectBundleContext, null, "switching back must require a clean account-data read");
    assert.equal(scope.state.routeSubjectReuse, original, "the earlier candidate cannot override snapshot invalidation");
    completeRoute(scope);
    assertReloaded(scope, "an account roundtrip must not preserve the cleared mutable bundle");
  });

  test(`${label}: paused episode tracking is recomputed without discarding a settled bundle`, () => {
    const scope = routeHarness(source, extension);
    const subject = scope.state.subject;
    scope.paused = true;
    beginRoute(scope);
    completeRoute(scope);
    assert.equal(scope.state.subject, subject);
    assert.equal(scope.state.currentEpisodeNo, null);
    assert.equal(scope.recognitions.length, 0);
    assert.deepEqual(scope.renders, [true]);
  });

  test(`${label}: a removed panel is mounted again even when subject data was reusable`, () => {
    const scope = routeHarness(source, extension);
    const subject = scope.state.subject;
    beginRoute(scope);
    scope.panel = null;
    completeRoute(scope);
    assert.equal(scope.state.subject, subject);
    assert.deepEqual(scope.injections, [true]);
    assert.equal(scope.renders.includes(true), false);
  });

  test(`${label}: collection writes invalidate captured snapshots on start, resolution, and rejection`, async () => {
    const scope = routeHarness(source, extension);
    const first = deferred();
    const second = deferred();
    beginRoute(scope);
    const firstTask = scope.trackCollectionWrite(first.promise, 101, scope.state.accountVersion);
    const secondTask = scope.trackCollectionWrite(second.promise, 101, scope.state.accountVersion);
    assert.equal(scope.getCollectionWriteState(101).count, 2);
    assert.equal(scope.state.subjectBundleContext, null);
    scope.state.subjectBundleContext = { subjectId: 101, token: "token-a", collectionRefreshContext: scope.state.collectionRefreshContext };
    first.resolve("saved");
    assert.equal(await firstTask, "saved");
    assert.equal(scope.getCollectionWriteState(101).count, 1);
    assert.equal(scope.state.subjectBundleContext, null, "a read racing the completed write cannot stay reusable");
    scope.state.subjectBundleContext = { subjectId: 101, token: "token-a", collectionRefreshContext: scope.state.collectionRefreshContext };
    const failed = assert.rejects(secondTask, /write rejected/);
    second.reject(new Error("write rejected"));
    await failed;
    assert.equal(scope.getCollectionWriteState(101).count, 0);
    assert.equal(scope.state.subjectBundleContext, null);
    scope.state.busy = false;
    completeRoute(scope);
    assertReloaded(scope, "a captured candidate cannot revive after both writes finish");
  });

  test(`${label}: a fresh snapshot in a gap between writes cannot revive the captured route candidate`, async () => {
    const scope = routeHarness(source, extension);
    beginRoute(scope);
    const original = scope.state.routeSubjectReuse;
    await scope.trackCollectionWrite(Promise.resolve(), 101, scope.state.accountVersion);
    scope.state.subjectBundleContext = { ...original };
    assert.equal(scope.getCollectionWriteState(101).count, 0);
    completeRoute(scope);
    assertReloaded(scope, "equal values do not make a replacement snapshot the captured snapshot");
  });

  test(`${label}: a completed delayed progress refresh expires while its local progress remains available`, () => {
    const scope = routeHarness(source, extension);
    const completedProgress = scope.state.episodeCollections;
    const context = scope.captureCollectionOperationContext();
    let delayedReads = 0;
    const delayedRefresh = () => {
      if (scope.isCollectionOperationContextCurrent(context)) delayedReads += 1;
    };
    beginRoute(scope);
    completeRoute(scope);
    delayedRefresh();
    assert.equal(delayedReads, 0);
    assert.equal(scope.state.episodeCollections, completedProgress);
    assert.equal(scope.state.episodeCollections[0].type, 2);
  });

  test(`${label}: pending navigation and sidebar selection ahead of URL stop old-episode side effects`, async () => {
    const scope = routeHarness(source, extension, ["checkAutoWatchProgress", "handleAutoWatchSeekEnd", "refreshEpisodeContextIfChanged"]);
    let watchChecks = 0;
    let seekChecks = 0;
    let episodeChecks = 0;
    scope.isSupportedWatchPage = () => { watchChecks += 1; return false; };
    scope.isCurrentVideoAutoProgressDisabled = () => { seekChecks += 1; return true; };
    scope.refreshCurrentBindingIfChanged = () => { episodeChecks += 1; };
    scope.state.routeRefreshPending = true;
    await scope.checkAutoWatchProgress();
    scope.handleAutoWatchSeekEnd({ currentTime: 900 });
    scope.refreshEpisodeContextIfChanged(scope.episodeContextRefreshSeq);
    assert.equal(watchChecks, 0);
    assert.equal(seekChecks, 0);
    assert.equal(episodeChecks, 0);
    assert.equal(scope.state.autoWatchSeekStartTime, null, "a stale seek must not carry into a later route");
    scope.state.routeRefreshPending = false;
    scope.state.autoWatchSeekStartTime = 690;
    scope.isVideoCollectionSelectionAheadOfRoute = () => true;
    await scope.checkAutoWatchProgress();
    scope.handleAutoWatchSeekEnd({ currentTime: 900 });
    scope.refreshEpisodeContextIfChanged(scope.episodeContextRefreshSeq);
    assert.equal(watchChecks, 0);
    assert.equal(seekChecks, 0);
    assert.equal(episodeChecks, 0);
    assert.equal(scope.state.autoWatchSeekStartTime, null, "a stale seek must not carry into a later route");
    scope.isVideoCollectionSelectionAheadOfRoute = () => false;
    scope.state.currentEpisodeNo = null;
    await scope.checkAutoWatchProgress();
    scope.handleAutoWatchSeekEnd({ currentTime: 900 });
    scope.refreshEpisodeContextIfChanged(scope.episodeContextRefreshSeq - 1);
    assert.equal(episodeChecks, 0, "old timer sequence remains invalid after the pending gate opens");
    scope.refreshEpisodeContextIfChanged(scope.episodeContextRefreshSeq);
    assert.equal(watchChecks, 1);
    assert.equal(seekChecks, 2);
    assert.equal(episodeChecks, 1);
    assert.equal(scope.state.autoWatchSeekStartTime, null);
  });

  test(`${label}: successful bundle reads record subject, token, and write context only when no write is pending`, async () => {
    for (const loader of ["loadSubjectBundle", "loadSubjectBundlePreservingLocal"]) {
      for (const writeCount of [0, 1]) {
        const scope = bundleHarness(source, extension);
        scope.getCollectionWriteState(101).count = writeCount;
        await scope[loader](null);
        assert.equal(scope.state.subject.name, "Loaded Series");
        if (writeCount) assert.equal(scope.state.subjectBundleContext, null, loader);
        else {
          const context = scope.state.subjectBundleContext;
          assert.equal(context.subjectId, 101, loader);
          assert.equal(context.token, "token-a", loader);
          assert.equal(context.collectionRefreshContext, scope.state.collectionRefreshContext, loader);
        }
        assert.equal(scope.subjectBundleRequests.size, 0);
      }
    }
  });

  test(`${label}: a bundle completing after a route, token, or write-context change cannot create a reusable snapshot`, async () => {
    for (const loader of ["loadSubjectBundle", "loadSubjectBundlePreservingLocal"]) {
      for (const change of ["route", "token", "subject", "write-context"]) {
        const scope = bundleHarness(source, extension);
        const entered = deferred();
        const gate = deferred();
        scope.rememberBindingSubject = async () => { entered.resolve(); await gate.promise; };
        const task = scope[loader](null);
        await entered.promise;
        if (change === "route") scope.routeRefreshSeq += 1;
        if (change === "token") scope.state.token = "token-b";
        if (change === "subject") scope.state.subjectId = 202;
        if (change === "write-context") scope.state.collectionRefreshContext = {};
        const currentSubject = scope.state.subject;
        gate.resolve();
        await task;
        assert.equal(scope.state.subjectBundleContext, null, `${loader}: ${change}`);
        assert.equal(scope.state.subject, currentSubject, `${loader}: ${change}`);
        assert.equal(scope.subjectBundleRequests.size, 0);
      }
    }
  });

  test(`${label}: reads spanning a successful or failed write remain ineligible even after the write count returns to zero`, async () => {
    for (const loader of ["loadSubjectBundle", "loadSubjectBundlePreservingLocal"]) {
      for (const start of ["write already pending", "write starts during read"]) {
        for (const outcome of ["success", "failure"]) {
          const scope = bundleHarness(source, extension);
          const entered = deferred();
          const readGate = deferred();
          const writeGate = deferred();
          scope.rememberBindingSubject = async () => { entered.resolve(); await readGate.promise; };
          let writing;
          if (start === "write already pending") writing = scope.trackCollectionWrite(writeGate.promise, 101, scope.state.accountVersion);
          const loading = scope[loader](null);
          await entered.promise;
          if (start === "write starts during read") writing = scope.trackCollectionWrite(writeGate.promise, 101, scope.state.accountVersion);
          if (outcome === "failure") {
            const rejected = assert.rejects(writing, /write failed/);
            writeGate.reject(new Error("write failed"));
            await rejected;
          } else {
            writeGate.resolve();
            await writing;
          }
          assert.equal(scope.getCollectionWriteState(101).count, 0);
          readGate.resolve();
          await loading;
          const scenario = `${loader}: ${start}, ${outcome}`;
          assert.equal(scope.state.subjectBundleContext, null, `${scenario}: finishing last must not certify the older read`);
          beginRoute(scope);
          assert.equal(scope.state.routeSubjectReuse, null, `${scenario}: the next episode must refetch mutable data`);
          completeRoute(scope);
          assertReloaded(scope, scenario);

          scope.rememberBindingSubject = async () => {};
          await scope[loader](null);
          assert.equal(scope.state.subjectBundleContext.subjectId, 101, `${scenario}: a subsequent clean read can restore reuse`);
          assert.equal(scope.state.subjectBundleContext.collectionRefreshContext, scope.state.collectionRefreshContext);
        }
      }
    }
  });

  test(`${label}: authenticated collection mutation requests engage the write tracker while reads and searches do not`, async () => {
    const cases = [
      ["POST", "/v0/users/-/collections/101", true, 101],
      ["PATCH", "/v0/users/-/collections/101", true, 101],
      ["PATCH", "/v0/users/-/collections/101/episodes", true, 101],
      ["PATCH", "/v0/users/-/collections/202/episodes", true, 202],
      ["DELETE", "/v0/users/-/collections/101", true, 101],
      ["GET", "/v0/users/-/collections/101", true, null],
      ["POST", "/v0/search/subjects", false, null],
    ];
    for (const [method, path, auth, writeSubject] of cases) {
      const scope = routeHarness(source, extension, [
        "bgmRequest", "beginCollectionWrite", "applyBgmApiRequestScope", "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent", "isBgmApiRelayScopeActive",
      ]);
      const gate = deferred();
      const context = scope.state.subjectBundleContext;
      scope.API_BASE = "https://example.invalid";
      scope.BGM_API_RELAYS = {};
      scope.pendingRequests = new Map();
      scope.REQUEST_DEDUP_TTL = 1000;
      scope.buildBgmApiUrl = (value, base) => `${base}${value}`;
      scope.bgmRequestWithRetry = () => gate.promise;
      scope.isRelayEligibleTransportError = () => false;
      const request = scope.bgmRequest(path, { method, auth });
      const expectedBundle = writeSubject === 101 ? null : context;
      for (const id of [101, 202]) {
        assert.equal(scope.getCollectionWriteState(id).count, writeSubject === id ? 1 : 0, `${method} ${path}`);
      }
      assert.equal(scope.state.subjectBundleContext, expectedBundle, `${method} ${path}`);
      gate.resolve({ ok: true });
      await request;
      for (const id of [101, 202]) {
        const writes = scope.getCollectionWriteState(id);
        assert.equal(writes.count, 0);
        assert.equal(writes.version, writeSubject === id ? 2 : 0);
      }
      assert.equal(scope.state.subjectBundleContext, expectedBundle);
    }
  });
}
