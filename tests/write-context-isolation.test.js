"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, extractObjectConstant, extractConstants } = require("./_source");

const noop = () => {};
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function sandbox(source, extension, names, extra = {}) {
  const timers = [];
  const state = {
    subjectId: 101, pageKey: "page-A", token: "TOKEN_A", username: "account_A", accountId: 77,
    subject: { id: 101, name: "A" }, collection: { type: 3, rate: 4, comment: "A" },
    collectionStatusKnown: true,
    collectionWrites: new Map(), collectionWriteScopes: new Map(), pendingCollection: null, episodes: [{ id: 1001, type: 0, sort: 1 }, { id: 1002, type: 0, sort: 2 }],
    episodeCollections: [], syncHistory: {}, manualProgressWrites: new Map(),
  };
  const scope = {
    state, timers, routeRefreshSeq: 1, subjectSearchSeq: 0, location: { href: "https://www.bilibili.com/video/A", hostname: "www.bilibili.com" },
    window: { setTimeout: (callback) => timers.push(callback) },
    document: { querySelector: () => ({ value: "1" }), getElementById: () => null },
    PANEL_ID: "panel", SETTINGS_ID: "settings", STORAGE: extractObjectConstant(source, "STORAGE"),
    pendingRequests: new Map(), subjectBundleRequests: new Map(), render: noop, showError: noop,
    isVideoCollectionSelectionAheadOfRoute: () => false,
    getCurrentBinding: () => state.subjectId,
    withBindingsLock: callback => callback(), readJsonValueFresh: async () => ({}), writeJsonValueAsync: async () => {},
    readValueFresh: async (key, fallback) => key === scope.STORAGE.token ? "TOKEN_A" : fallback,
    displaySubjectName: (subject) => subject.name,
    loadSubjectBundle: async () => {}, loadSubjectBundlePreservingLocal: async () => {}, refreshCollectionAfterSave: async () => {},
    refreshSettingsTokenHelp: noop, shouldRenderFullPanel: () => false,
    ...extra,
  };
  state.checkProgressBinding = id => scope.getCurrentBinding() === id;
  const functions = [...new Set([
    "captureCollectionOperationContext", "isCollectionOperationContextCurrent", "setAccessTokenState", "resetAutoWatchObservationState", "getCollectionWriteState", "retireCollectionProgress", "trackCollectionWrite",
    "finishManualProgressQueue", "reconcileEpisodeProgress", "markEpisodeProgressConflict", "inheritPendingEpisodeProgress", "needsEpisodeProgressRecheck",
    "expireEpisodeAcknowledgements", "confirmEpisodeProgress", "readEpisodeRetryReceipts", "readCollectionRemovals", "isEpisodeRetrySuperseded", "isManualProgressBindingCurrent",
    "writeCollectionEdit", "handleCollectionOperationFailure", "cancelPendingAutoWatch", "getPendingEpisodeProgress", "applyProgressTarget", "ensureToken", "hasCollection", "getCollectionType", "ensureCollectionForEpisodeSync",
    "initialSyncEntry", "normalizeStoredMap", "initialNumber", "isInitialRecord",
    "getEpisodeSortValue", "getNormalEpisodes", "getEpisodeCollectionType", "collectionMatchesPatch", "setBusy", "applySingleEpisodeProgress", "isEpisodeWriteUncertain", "acknowledgeEpisodeWrites", "readEpisodeWriteResult",
    "captureRouteContext", "isRouteContextCurrent", "ensureRouteContext",
    ...names,
  ])];
  vm.createContext(scope);
  vm.runInContext(functions.map((name) => extractFunction(source, name, {
    async: source.includes(`  async function ${name}(`),
  })).join("\n") + `\n;globalThis.api = { ${functions.join(",")} };`, scope);
  return scope;
}

function changeContext(scope, kind) {
  if (kind === "token") scope.api.setAccessTokenState("TOKEN_B");
  if (kind === "route") {
    scope.routeRefreshSeq += 1;
    scope.location.href = "https://www.bilibili.com/video/B";
    scope.state.pageKey = "page-B";
    scope.state.subjectId = 202;
    scope.state.subject = { id: 202, name: "B" };
    scope.state.episodes = [{ id: 2001, type: 0, sort: 1 }];
  }
  scope.state.collection = { type: 3, rate: 2, comment: "B" };
  scope.state.episodeCollections = [];
}

async function testProgress(source, extension) {
  for (const kind of ["success", "token", "route"]) {
    const gate = deferred();
    const calls = [];
    const scope = sandbox(source, extension, ["saveProgressFromInput", "patchEpisodes", "recordEpisodeSync", "pruneSyncHistory", "applyLocalEpisodeProgress"], {
      bgmRequest: async (path, options) => { calls.push({ path, options }); if (calls.length === 1) await gate.promise; },
    });
    scope.state.episodeCollections = [{ episode: scope.state.episodes[1], type: 2 }];
    const task = scope.api.saveProgressFromInput();
    assert.equal(calls.length, 1);
    if (kind !== "success") changeContext(scope, kind);
    gate.resolve();
    await task;
    assert.equal(calls.length, kind === "success" ? 2 : 1, `${kind}: cancel the second mutation when the operation expires`);
    assert.ok(calls.every(({ options }) => options.authToken === "TOKEN_A"));
    if (kind === "success") {
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      assert.equal(scope.api.getEpisodeCollectionType(1002), 0);
    } else {
      assert.equal(scope.state.collection.comment, "B");
      assert.equal(scope.state.episodeCollections.length, 0);
      assert.equal(scope.timers.length, 0);
    }
  }
}

function progressSandbox(source, extension, extra, names = [], withBundle = false) {
  const build = withBundle
    ? (names, extra) => bundleSandbox(source, extension, extra, names)
    : (names, extra) => sandbox(source, extension, names, extra);
  return build([
    "checkAutoWatchProgress", "getAutoWatchProgressSample", "patchEpisodes", "recordEpisodeSync", "pruneSyncHistory",
    "toggleEpisode", "saveProgressFromInput", "applyLocalEpisodeProgress", ...names,
  ], {
    isSupportedWatchPage: () => true, isCurrentVideoAutoProgressDisabled: () => false,
    getActiveVideoElement: () => ({ duration: 100, currentTime: 90 }), maybeOfferLongVideoAutoIdentify: noop,
    refreshLongVideoEpisodeGuess: () => null, getLongVideoEpisodeModeDecision: () => false,
    isCurrentCollectionPartAutoMarkEligible: () => true, getAutoWatchScopeKey: () => "scope",
    getLongVideoPartCacheKey: () => "single",
    updateAutoWatchJumpState: noop, getAutoWatchThreshold: () => 80,
    recordCurrentCollectionSegmentProgressIfNeeded: async () => true, getAutoWatchFailureRecord: () => null,
    clearCurrentCollectionSegmentProgress: async () => {}, clearCollectionSegmentProgressForSubject: async () => {},
    clearAutoWatchFailureRecord: noop,
    formatEpisodeSort: String, getEpisodeDisplayNo: (episode) => episode.sort,
    handleAutoWatchSyncFailure: (error) => { throw error; },
    ...extra,
  });
}

async function testAutomaticProgress(source, extension) {
  for (const kind of ["success", "token", "route"]) {
    const gate = deferred();
    const calls = [];
    const scope = progressSandbox(source, extension, {
      recordCurrentCollectionSegmentProgressIfNeeded: () => gate.promise,
      bgmRequest: async (path, options) => { calls.push({ path, options }); },
    });
    scope.getCurrentNormalEpisode = () => scope.state.episodes[0];
    const first = scope.api.checkAutoWatchProgress();
    const overlapping = scope.api.checkAutoWatchProgress();
    if (kind !== "success") changeContext(scope, kind);
    gate.resolve(true);
    await Promise.all([first, overlapping]);
    assert.equal(calls.length, kind === "success" ? 1 : 0, "the storage await cannot resume into another route/account or duplicate the write");
    if (kind === "success") assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
    else assert.equal(scope.state.collection.comment, "B");
  }
}

function bundleSandbox(source, extension, extra, names = []) {
  return sandbox(source, extension, [
    "loadSubjectBundle", "loadSubjectBundleFresh", "loadSubjectBundlePreservingLocal", "mergePendingCollection", "parseCollectionResponse", "applyLocalEpisodeProgress",
    "normalizeCollectionSegmentProgress", "createBgmApiRelayScope", "finishBgmApiRelayScope", "isBgmApiRelayScopeActive", "replaceBgmApiRelayScope",
    "beginPanelLoad", "advancePanelLoad", "finishPanelLoad", "showError", ...names,
  ], {
    ...extractConstants(source, ["COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS", "COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES", "MAX_COLLECTION_SEGMENTS"]),
    subjectBundleRequests: new Map(), bgmApiRetryRequests: new Map(),
    panelLoadProgress: { loadId: 0, total: 0, done: 0, label: "" }, updatePanelProgressBar: noop,
    getCollectionReadPath: async () => "/v0/users/account_A/collections/101",
    refreshSubjectInfoLinksInBackground: noop, checkAutoWatchProgress: async () => {},
    refreshStandaloneEpisodeInference: async () => null, rememberBindingSubject: async () => {},
    bgmRequest: async (path) => path.startsWith("/v0/subjects/") ? { id: 101, name: "A" } : { type: 3, rate: 9, comment: "A response" },
    bgmRequestPagedData: async (path) => ({ data: path.startsWith("/v0/episodes?") ? [{ id: 1001, type: 0, sort: 1 }] : [] }),
    loadSubjectCharacters: async () => ({ characters: [], error: "" }),
    ...extra,
  });
}

async function testBundle(source, extension) {
  for (const name of ["loadSubjectBundleFresh", "loadSubjectBundlePreservingLocal"]) {
    for (const kind of ["success", "token", "route", "route-error", "token-error", "write", "write-error", "search", "search-error"]) {
      const entered = deferred();
      const gate = deferred();
      const scope = bundleSandbox(source, extension, {
        rememberBindingSubject: async () => { entered.resolve(); await gate.promise; },
      });
      const context = scope.api.captureCollectionOperationContext();
      if (name === "loadSubjectBundlePreservingLocal") scope.api.setBusy("foreground refresh");
      const task = name === "loadSubjectBundleFresh"
        ? scope.api[name](101, "TOKEN_A", context.pageContext) : scope.api[name](null);
      await entered.promise;
      assert.equal(scope.state.busy, true);
      assert.equal(scope.state.message, name === "loadSubjectBundleFresh" ? "正在读取 Bangumi 数据..." : "foreground refresh");
      assert.equal(scope.panelLoadProgress.loadId, name === "loadSubjectBundleFresh" ? 1 : 0);
      if (kind.startsWith("search")) {
        scope.subjectSearchSeq += 1;
        scope.state.searchResults = [{ id: 202 }];
        scope.state.message = "newer search";
        scope.state.error = "newer search error";
        scope.state.busy = true;
      } else if (kind.startsWith("write")) {
        scope.state.collectionRefreshContext = {};
        scope.state.collection = { type: 2, rate: 8, comment: "B" };
        scope.state.pendingCollection = null;
      } else if (kind !== "success") changeContext(scope, kind.startsWith("route") ? "route" : "token");
      if (kind.endsWith("-error")) gate.reject(new Error("late storage failure"));
      else gate.resolve();
      await task;
      assert.equal(scope.panelLoadProgress.total, 0);
      assert.equal(scope.state.collection.comment, kind === "success" || kind === "search" ? "A response" : kind === "search-error" ? "A" : "B", `${name}: ${kind}`);
      if (kind === "success" || kind.startsWith("write")) {
        if (name === "loadSubjectBundleFresh") {
          assert.equal(scope.state.busy, false, "both completion and interruption must release the foreground spinner");
          assert.equal(scope.state.busyOwner, null);
          assert.doesNotMatch(scope.state.message, /正在读取/);
        } else {
          assert.equal(scope.state.busy, true, "a background refresh must leave foreground activity alone");
          assert.equal(scope.state.message, "foreground refresh");
        }
      }
      if (kind.startsWith("route")) assert.equal(scope.state.episodes[0].id, 2001);
      if (kind.startsWith("search")) {
        assert.equal(scope.state.searchResults[0].id, 202);
        assert.equal(scope.state.message, "newer search");
        assert.equal(scope.state.error, "newer search error");
        assert.equal(scope.state.busy, true, "a valid bundle may refresh data without finishing a newer search's UI state");
      }
    }
  }
}

async function testRateAndDelete(source, extension) {
  for (const kind of ["success", "failure", "token", "route", "refresh-failure"]) {
    const gate = deferred();
    const calls = [];
    const scope = sandbox(source, extension, ["rateSubject"], {
      getRateLevel: () => "", bgmRequest: (path, options) => { calls.push({ path, options }); return gate.promise; },
      loadSubjectBundlePreservingLocal: async () => { if (kind === "refresh-failure") throw new Error("refresh failed"); },
    });
    const task = scope.api.rateSubject(9);
    if (kind === "token" || kind === "route") changeContext(scope, kind);
    if (kind === "success" || kind === "refresh-failure") gate.resolve();
    else gate.reject(new Error("request failed"));
    if (kind === "failure") await assert.rejects(task, /request failed/);
    else if (kind === "refresh-failure") await assert.rejects(task, /refresh failed/);
    else await task;
    assert.equal(scope.state.collection.rate, kind === "success" || kind === "refresh-failure" ? 9 : kind === "failure" ? 4 : 2);
    if (kind === "refresh-failure") assert.equal(scope.state.pendingCollection.rate, 9, "a committed rating survives a failed follow-up read");
    assert.equal(calls[0].options.authToken, "TOKEN_A");
    if (kind === "success") {
      changeContext(scope, "route");
      for (const callback of scope.timers) callback();
      assert.equal(scope.state.collection.comment, "B");
    }
  }
  for (const kind of ["success", "token", "route"]) {
    const entered = deferred();
    const gate = deferred();
    const scope = sandbox(source, extension, ["deleteCollection"], {
      getCurrentUsername: async () => "account_A",
      requestBangumiFirstPartyDelete: async (_subjectId, _username, token) => {
        assert.equal(token, "TOKEN_A"); entered.resolve(); await gate.promise;
      },
    });
    scope.state.ratingWrite = { context: scope.api.captureCollectionOperationContext() };
    const task = scope.api.deleteCollection(101);
    await entered.promise;
    if (kind !== "success") changeContext(scope, kind);
    gate.resolve();
    await task;
    assert.equal(scope.state.collection && scope.state.collection.comment, kind === "success" ? null : "B");
    if (kind === "success") assert.equal(scope.state.ratingWrite, null);
  }
  const calls = [];
  const scope = sandbox(source, extension, ["tryConfirmCollectionDeletedViaApi", "createBgmApiRelayScope", "finishBgmApiRelayScope"], {
    DELETE_VERIFY_ATTEMPTS: 1, bgmApiRetryRequests: new Map(),
    bgmRequest: async (path, options) => { calls.push({ path, options }); return null; },
  });
  scope.api.setAccessTokenState("TOKEN_B");
  assert.equal(await scope.api.tryConfirmCollectionDeletedViaApi(101, "TOKEN_A", "account_A"), true);
  assert.equal(calls[0].path, "/v0/users/account_A/collections/101");
  assert.equal(calls[0].options.authToken, "TOKEN_A");
}

async function testEditor(source, extension) {
  for (const existing of [false, true]) {
  for (const kind of ["failure", "success", "route", "token"]) {
    const gate = deferred();
    const methods = [];
    const commentInput = { value: "draft", disabled: false };
    const controls = [commentInput, { disabled: false }];
    let removed = 0;
    const scope = sandbox(source, extension, ["saveCollectionEditor", "setCollectionEditorSaving", "mergePendingCollection"], {
      COLLECTION_COMMENT_MAX_LENGTH: 380, parseTags: () => [], removeModal: () => { removed += 1; },
      document: { querySelector: (query) => query.includes(".biligumi-collection-dialog") ? { querySelectorAll: () => controls }
        : query.includes("edit-type") ? { value: "3" } : query.includes("edit-rate") ? { value: "8" }
          : query.includes("edit-comment") ? commentInput : { value: "", checked: false } },
      bgmRequest: (_path, options) => { methods.push(options.method); return gate.promise; },
    });
    const previousCollection = existing ? { type: 3, rate: 4, comment: "saved comment" } : null;
    scope.state.collection = previousCollection;
    const editorContext = () => ({ ...scope.api.captureCollectionOperationContext().pageContext, subjectId: scope.state.subjectId });
    scope.state.collectionEditorContext = editorContext();
    scope.state.collectionEditorOpen = true;
    const task = scope.api.saveCollectionEditor();
    assert.equal(scope.state.collectionEditorOpen, true);
    assert.ok(controls.every((input) => input.disabled));
    await scope.api.saveCollectionEditor();
    assert.equal(methods.length, 1, "a second click cannot submit a duplicate write");
    if (kind === "route" || kind === "token") changeContext(scope, kind);
    if (kind === "success") gate.resolve();
    else gate.reject(new Error("request failed"));
    if (kind === "failure") {
      await assert.rejects(task, /request failed/);
      assert.equal(scope.state.collection, previousCollection, "failed create/update restores the previous saved state");
      assert.equal(scope.state.pendingCollection, null);
      assert.equal(scope.api.mergePendingCollection(null), null);
      assert.equal(scope.state.collectionEditorOpen, true);
      assert.equal(removed, 0, "failure preserves the original editor DOM");
      assert.equal(commentInput.value, "draft");
      assert.ok(controls.every((input) => !input.disabled));
      scope.bgmRequest = async (_path, options) => { methods.push(options.method); };
      await scope.api.saveCollectionEditor();
      assert.deepEqual(methods, existing ? ["PATCH", "PATCH"] : ["POST", "POST"]);
      assert.equal(scope.state.collection.comment, "draft");
      assert.equal(removed, 1);
    } else {
      await task;
      assert.equal(scope.state.collection.comment, kind === "success" ? "draft" : "B");
      if (kind === "token") {
        assert.equal(scope.state.collectionEditorOpen, false);
        assert.equal(scope.state.collectionEditorContext, null, "an old account's editor cannot be submitted under the new token");
      }
    }
  }
  }
}

function settingsSandbox(source, extension, store, tokenInput) {
  const scope = sandbox(source, extension, [
    "closeSettings", "queueApplySettingsFromDialog", "applySettingsFromDialog", "persistDialogSettings", "writeSettingsValues",
    "isInitialRecord", "normalizeStoredMap", "initialNumber", "initialOpedSkip",
    "getSettingsDialogSnapshot", "formatWhitelistForSettings",
    "readSettingsHotkey", "setOpedSkipEnabled", "clearSavedAccessToken", "getApiRelayAutoFallbackSetting",
    "normalizeAccessTokenInput", "isValidAccessToken", "syncAccessTokenFromStorage", "syncApiRelayAutoFallbackFromStorage",
    "syncAutoWatchThresholdsFromStorage", "applyStoredAutoWatchThresholds", "syncOpedSkipFromStorage", "getOpedSkipModeLabel", "tryParseJson",
    "bindAccessTokenChanges", "queueClearSavedAccessToken", "cancelDeleteLoginForTokenChange", "showSettingsSaveError",
    ...(extension ? ["bindStorageMirrorUpdates", "beginStorageCacheUpdate"] : ["writeValue", "readValue"]),
  ], {
    BANGUMI_ACCESS_TOKEN_LENGTH: 40, requestInlineConfirm: async () => true,
    isSettingsDialogOpen: () => true, getLongVideoSettingsContext: () => ({ ownerKey: "" }),
    parseTimecode: () => 0, normalizeLongVideoOffsetSeconds: () => 0, normalizeAutoWatchThreshold: () => 80,
    normalizeOpedSkipSeconds: () => 90, normalizeHotkey: () => "", parseWhitelistInput: () => ({ items: [], labels: {} }),
    pruneWhitelistLabels: () => ({}), setAutoWatchThreshold: noop, updateAutoWatchThresholdPreview: noop,
    syncSubjectInfoPanel: noop, syncCharacterStrip: noop, layoutPanelWithoutOwningBiliDom: noop, refreshOpedSkipButton: noop,
    getAutoWatchScopeKey: () => "scope", withBindingsLock: callback => callback(), settingsDialogSnapshots: new WeakMap(),
    getAutoWatchThreshold: () => 80, getOpedSkipConfig: () => ({ enabled: true }),
    readJsonValueFresh: async (key, fallback) => JSON.parse(store[key] ?? JSON.stringify(fallback)),
    readValueFresh: async (key, fallback) => store[key] ?? fallback,
    GM_getValue: (key, fallback) => store[key] ?? fallback,
    GM_setValuesAsync: async (values) => { Object.assign(store, values); },
    GM_setValue: (key, value) => { store[key] = value; },
    writeValueAsync: async (key, value) => { store[key] = value; },
    writeListValue: noop, writeListValueAsync: async () => {}, writeJsonValueAsync: async () => {},
    settingsPersistQueue: Promise.resolve(), tokenStorageChangeHandler: null, relayStorageChangeHandler: null,
    videoProgressStorageChangeHandler: null, syncVideoAutoProgressFromStorage: noop, invalidateVideoPauseChange: noop, thresholdStorageChangeHandler: null,
    opedStorageChangeHandler: null,
  });
  Object.assign(scope.state, { token: "A".repeat(40), subjectId: null, settingsOpen: true, characterStripEnabled: true,
    subjectInfoPanelEnabled: false, longVideoEpisodeGuessEnabled: false, longVideoEpisodeOffsets: {}, whitelist: [], whitelistLabels: {} });
  const settings = { querySelector: (query) => query.includes("settings-token") ? tokenInput
    : query.includes("settings-long-video-offset") ? { value: "0", setCustomValidity: noop }
      : query.includes("settings-oped-skip-hotkey") ? { value: "", dataset: {} } : { value: "", checked: false } };
  scope.document = { getElementById: () => settings };
  return scope;
}

function observeAccount(b, extension) {
  const key = b.STORAGE.token;
  const revision = b.STORAGE.tokenRevision;
  let listener;
  if (extension) {
    b.storageCache = { [key]: b.state.token };
    b.storageCacheRevisions = new Map();
    b.isChromeStorageAvailable = () => true;
    b.GM_getValueFresh = async (name, fallback) => {
      const publish = b.api.beginStorageCacheUpdate(name);
      const stored = b.GM_getValue(name);
      await Promise.resolve();
      await publish(stored);
      return b.storageCache[name] ?? fallback;
    };
    b.chrome = { storage: { onChanged: { addListener: callback => { listener = callback; } } } };
    b.api.bindAccessTokenChanges();
    b.api.bindStorageMirrorUpdates();
    return (oldValue, newValue, area = "local", tag) =>
      listener({ ...(tag && { [revision]: tag }), [key]: { oldValue, newValue } }, area);
  }
  const listeners = {};
  b.GM_addValueChangeListener = (name, callback) => { listeners[name] = callback; };
  b.api.bindAccessTokenChanges();
  return (oldValue, newValue, area = "local", tag) => {
    if (tag) listeners[revision]?.(revision, tag.oldValue, tag.newValue, area === "local");
    if (oldValue !== undefined || newValue !== undefined) listeners[key](key, oldValue, newValue, area === "local");
  };
}

async function testTokenPersistence(source, extension) {
  const key = "biligumi.token";
  const store = { [key]: "A".repeat(40) };
  const a = settingsSandbox(source, extension, store, { value: "" });
  const inputB = { value: "" };
  const b = settingsSandbox(source, extension, store, inputB);
  await a.api.queueClearSavedAccessToken();
  assert.equal(store[key], "");
  // Even before a remote event is delivered, unrelated settings must not restore credentials.
  await b.api.applySettingsFromDialog();
  assert.equal(store[key], "");
  b.api.syncAccessTokenFromStorage("");
  assert.equal(b.state.token, "");
  assert.equal(b.state.collection, null);
  assert.equal(b.state.pendingCollection, null);
  assert.equal(b.state.episodeCollections.length, 0);
  assert.equal(b.state.autoWatchAuthBlocked, false);
  inputB.value = "B".repeat(40);
  await b.api.applySettingsFromDialog();
  assert.equal(store[key], "B".repeat(40));
  assert.equal(b.state.token, store[key]);
  assert.equal(inputB.value, "");
  const notify = observeAccount(b, extension);
  notify(b.state.token, "ignored", "sync");
  assert.equal(b.state.token, "B".repeat(40), "events from other storage areas cannot replace the account");
  const remoteToken = async value => {
    const previous = store[key];
    store[key] = value;
    notify(previous, value);
    await new Promise(setImmediate);
  };
  await remoteToken("");
  if (extension) assert.equal(b.storageCache[key], "");
  assert.equal(b.state.token, "");
  const replacement = "R".repeat(40);
  await remoteToken(replacement);
  assert.equal(b.state.token, replacement, "a replacement credential propagates through the actual storage listener");
  await b.api.applySettingsFromDialog();
  assert.equal(store[key], replacement, "saving unrelated settings cannot overwrite another tab's replacement token");
  const savedCollection = { type: 3, comment: "current account" };
  const editor = { subjectId: 101 };
  Object.assign(b.state, { collection: savedCollection, collectionEditorOpen: true, collectionEditorContext: editor });
  await remoteToken(replacement);
  assert.equal(b.state.collection, savedCollection);
  assert.equal(b.state.collectionEditorContext, editor, "an unchanged-token event preserves the current editor");
  await remoteToken("N".repeat(40));
  assert.equal(b.state.collection, null);
  assert.equal(b.state.collectionEditorOpen, false);
  assert.equal(b.state.collectionEditorContext, null, "a different account discards the old editor context");

  const c = settingsSandbox(source, extension, store, { value: "" });
  const confirmation = deferred();
  c.requestInlineConfirm = () => confirmation.promise;
  const clearTask = c.api.queueClearSavedAccessToken();
  await Promise.resolve();
  c.api.syncAccessTokenFromStorage("C".repeat(40));
  store[key] = "C".repeat(40);
  confirmation.resolve(true);
  await clearTask;
  assert.equal(c.state.token, "C".repeat(40), "a confirmation for the old token cannot clear a newly selected account");
  assert.equal(store[key], "C".repeat(40));
}

test("extension writes require the captured URL in addition to the route sequence", () => {
  const scope = sandbox(readSource(EXTENSION_PATH), true, []);
  const context = scope.api.captureCollectionOperationContext();
  assert.equal(context.pageContext.href, scope.location.href);
  assert.equal(scope.api.isCollectionOperationContextCurrent(context), true);
  const { pageKey, routeSeq } = context.pageContext;
  assert.equal(scope.api.isCollectionOperationContextCurrent({ ...context, pageContext: { pageKey, routeSeq } }), false);
  scope.location.href += "?p=2";
  assert.equal(scope.api.isCollectionOperationContextCurrent(context), false);
});

test("write, account and editor context isolation", { timeout: 15000 }, async () => {
  const userscriptSource = readSource(USERSCRIPT_PATH);
  const extensionSource = readSource(EXTENSION_PATH);
  for (const name of ["captureCollectionOperationContext", "isCollectionOperationContextCurrent"]) {
    assert.equal(extractFunction(extensionSource, name), extractFunction(userscriptSource, name), `${name}: keep account/subject/route guards aligned`);
  }
  for (const name of ["updateCollection", "rateSubject", "deleteCollection", "saveProgressFromInput", "patchEpisodes", "checkAutoWatchProgress", "setAccessTokenState", "syncAccessTokenFromStorage", "syncApiRelayAutoFallbackFromStorage", "showCollectionDeleteConfirmation", "confirmDeleteCollection", "getCurrentUsername", "setCollectionEditorSaving", "refreshCollectionAfterSave", "collectionMatchesPatch", "mergePendingCollection"]) {
    const options = { async: userscriptSource.includes(`  async function ${name}(`) };
    assert.equal(extractFunction(extensionSource, name, options), extractFunction(userscriptSource, name, options), `${name}: keep write behavior aligned across both builds`);
  }
  const saveBody = (source) => extractFunction(source, "saveCollectionEditor", { async: true })
    .split("    const context = captureCollectionOperationContext();")[1];
  assert.equal(saveBody(extensionSource), saveBody(userscriptSource), "editor write and reconciliation stay aligned after platform-specific validation");
  for (const [label, path] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
    const source = readSource(path);
    const extension = label === "extension";
    await testProgress(source, extension);
    await testAutomaticProgress(source, extension);
    await testBundle(source, extension);
    await testRateAndDelete(source, extension);
    await testEditor(source, extension);
    await testTokenPersistence(source, extension);
  }
  console.log("write context isolation tests passed");
});

for (const [label, path] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(path);
  const extension = label === "extension";

  test(label + ": a subject load confirms the stored account before using private reads", async () => {
    for (const kind of ["same", "me", "switch", "logout", "failure", "guest"]) {
      const entered = deferred();
      const gate = deferred();
      const hold = async () => { entered.resolve(); await gate.promise; };
      let stored = "TOKEN_A";
      let failed = false;
      let checks = 0;
      let privateReads = 0;
      const scope = bundleSandbox(source, extension, {
        settingsDialogSnapshots: new WeakMap(),
        readValueFresh: async key => {
          assert.equal(key, scope.STORAGE.token);
          checks++;
          if (failed) throw new Error("storage failure");
          return stored;
        },
        bgmRequest: async path => {
          if (path === "/v0/me") { await hold(); return { id: 77, username: "account_A" }; }
          if (path.startsWith("/v0/subjects/")) return { id: 101, name: "public" };
          privateReads++;
          return { type: 3, comment: "A response" };
        },
        rememberBindingSubject: async () => { if (kind !== "me") await hold(); },
      }, ["bindCurrentBindingChanges", "syncAccessTokenFromStorage", "getCollectionReadPath", "getCurrentUsername"]);
      scope.api.bindCurrentBindingChanges();
      const { state } = scope;
      if (kind === "me") state.username = "";
      if (kind === "guest") stored = state.token = "";
      const pending = scope.api.loadSubjectBundleFresh(101, state.token);
      await Promise.race([entered.promise, pending.then(() => assert.fail("read ended too soon"))]);
      if (kind === "me" || kind === "switch") stored = "TOKEN_B";
      if (kind === "logout") stored = "";
      failed = kind === "failure";
      gate.resolve();
      if (failed) await assert.rejects(pending, /storage failure/);
      else await pending;
      assert.equal(state.token, stored, kind);
      assert.equal(privateReads, kind === "me" || kind === "guest" ? 0 : 1, kind);
      if (failed) assert.equal(state.collection.comment, "A");
      else if (kind === "same") assert.equal(state.collection.comment, "A response");
      else assert.equal(state.collection, null, kind);
      if (kind === "guest") {
        assert.equal(checks, 0);
        assert.equal(state.subject.name, "public");
      }
    }
  });

  test(label + ": delayed account events cannot restore an earlier selection after a quick return", async () => {
    for (const middle of ["B", ""]) {
      for (const next of ["A", "C"]) {
        const store = {};
        const b = settingsSandbox(source, extension, store, { value: "" });
        Object.assign(b.state, { token: "A", accountVersion: 1, accountId: 77 });
        store[b.STORAGE.token] = next;
        const notify = observeAccount(b, extension);
        const seen = [];
        b.render = () => seen.push(b.state.token);
        notify(middle, next);
        await new Promise(setImmediate);
        notify("A", middle);
        await new Promise(setImmediate);
        assert.deepEqual(seen, [next], "an obsolete selection must not replace the confirmed account");
        assert.equal(b.state.token, next);
        assert.equal(b.state.accountVersion, 2);
        assert.equal(b.state.accountId, null);
        assert.equal(b.state.collection, null);
      }
    }
  });

  test(label + ": ending a foreground operation releases its owner on every path", () => {
    assert.doesNotMatch(source, /state\.busy = false;(?!\s*state\.busyOwner = null;)/);
    const scope = bundleSandbox(source, extension);
    scope.api.setBusy("loading", {});
    scope.api.showError(new Error("load failed"));
    assert.equal(scope.state.error, "load failed");
    assert.equal(scope.state.busy, false);
    assert.equal(scope.state.busyOwner, null);
  });

  test(label + ": a bundle finishing after another foreground operation starts cannot release it", async () => {
    const entered = deferred();
    const release = deferred();
    const scope = bundleSandbox(source, extension, {
      rememberBindingSubject: async () => { entered.resolve(); await release.promise; },
    });
    const refresh = scope.api.loadSubjectBundle();
    await entered.promise;
    const owner = {};
    scope.api.setBusy("new foreground", owner);
    scope.state.error = "new failure";
    release.resolve();
    await refresh;
    assert.equal(scope.state.busy, true);
    assert.equal(scope.state.busyOwner, owner);
    assert.equal(scope.state.message, "new foreground");
    assert.equal(scope.state.error, "new failure");
    assert.equal(scope.state.collection.rate, 9, "the same subject can still receive its data");
  });

  test(label + ": an outstanding delete login blocks only its account and subject", async () => {
    for (const change of ["subject", "account"]) {
      const login = deferred();
      const entered = deferred();
      const scope = bundleSandbox(source, extension, {
        requestBangumiFirstPartyDelete: async () => { entered.resolve(); await login.promise; },
        bgmRequest: async (path) => path.startsWith("/v0/subjects/") ? { id: scope.state.subjectId }
          : { type: 3, comment: "new account or subject" },
        getCollectionReadPath: async (id) => "/v0/users/new/collections/" + id,
      }, ["deleteCollection", "getCurrentUsername", "refreshCollectionAfterSave"]);
      scope.state.accountVersion = 1;
      const deleting = scope.api.deleteCollection(101);
      await entered.promise;
      const old = scope.api.getCollectionWriteState(101, 1);
      assert.equal(old.count, 1);
      assert.ok(old.idle);
      if (change === "subject") changeContext(scope, "route");
      else changeContext(scope, "token");
      scope.state.collectionRefreshContext = null;
      const id = scope.state.subjectId;
      const current = scope.api.getCollectionWriteState(id);
      assert.notEqual(old, current);
      const loading = scope.api.loadSubjectBundle();
      await new Promise(setImmediate);
      assert.equal(scope.state.busy, false, "new bundle finishes before login");
      assert.equal(scope.state.subject.id, id);
      assert.equal(scope.state.collection.comment, "new account or subject");
      await loading;
      const snapshot = scope.state.subjectBundleContext;
      assert.ok(snapshot);
      const editor = scope.api.captureCollectionOperationContext();
      scope.state.collectionEditContext = scope.state.collectionRefreshContext = editor;
      scope.api.setBusy("saving", editor);
      const readback = scope.api.refreshCollectionAfterSave(editor);
      await new Promise(setImmediate);
      assert.equal(scope.state.busy, false, "editor readback also finishes before login");
      assert.equal(old.count, 1);
      await readback;
      login.resolve();
      await deleting;
      assert.equal(old.idle, null);
      assert.equal(old.version, 2, "version survives the transition to idle");
      assert.equal(current.version, 0);
      assert.equal(scope.state.subjectBundleContext, snapshot, "old completion cannot invalidate the new bundle");
      assert.equal(scope.state.collection.comment, "new account or subject");
    }
  });

  test(label + ": a new account must finish its collection lookup before the first POST", async () => {
    for (const outcome of ["unavailable", "missing", "existing"]) {
      const account = deferred();
      const collection = deferred();
      const methods = [];
      const scope = bundleSandbox(source, extension, {
        getCollectionReadPath: () => account.promise,
        SUBJECT_TYPES: { 1: "想看" }, escapeHtml: String,
        bgmRequest: async (path, options) => {
          if (options.method) { methods.push(options.method); return; }
          if (path.startsWith("/v0/subjects/")) return { id: 101 };
          return collection.promise;
        },
      }, ["renderCollectionSection", "updateCollection"]);
      scope.api.setAccessTokenState("TOKEN_B");
      const read = scope.api.loadSubjectBundle().catch(scope.api.showError);
      const assertUnavailable = async () => {
        assert.doesNotMatch(scope.api.renderCollectionSection(), /set-collection-type/);
        // Even a click dispatched by an old button cannot create a record.
        await scope.api.updateCollection({ type: 1 });
        assert.deepEqual(methods, []);
      };
      await assertUnavailable();
      account.resolve("/v0/users/account_B/collections/101");
      await new Promise(setImmediate);
      await assertUnavailable();
      if (outcome === "unavailable") collection.reject(new Error("读取失败"));
      else collection.resolve(outcome === "missing" ? null : { type: 3 });
      await read;
      if (outcome === "unavailable") {
        assert.match(scope.state.error, /读取失败/);
        await assertUnavailable();
        scope.bgmRequest = async (path, options) => {
          if (options.method) { methods.push(options.method); return; }
          return path.startsWith("/v0/subjects/") ? { id: 101 } : null;
        };
        await scope.api.loadSubjectBundle();
      }
      if (outcome !== "existing") assert.match(scope.api.renderCollectionSection(), /set-collection-type/);
      scope.loadSubjectBundle = async () => {};
      await scope.api.updateCollection({ type: 1 });
      assert.deepEqual(methods, [outcome === "existing" ? "PATCH" : "POST"]);
    }
  });

  test(label + ": a malformed private response cannot retire another valid subject load", async () => {
    const held = deferred(), entered = deferred();
    let count = 0;
    const scope = bundleSandbox(source, extension, {
      bgmRequest: async path => {
        if (path.startsWith("/v0/subjects/")) return { id: 101, name: "current subject" };
        if (++count > 1) return { type: 0 };
        entered.resolve();
        return held.promise;
      },
    });
    scope.state.subject = null;
    const valid = scope.api.loadSubjectBundleFresh(101, scope.state.token);
    await entered.promise;
    await assert.rejects(scope.api.loadSubjectBundleFresh(101, scope.state.token), /收藏数据格式异常/);
    held.resolve({ type: 3, comment: "confirmed" });
    await valid;
    assert.equal(scope.state.collection.comment, "confirmed");
    assert.equal(scope.state.subject?.name, "current subject");
  });

  test(label + ": malformed account and collection reads preserve a known collection and its next PATCH", async () => {
    for (const [endpoint, result] of [
      ["account", {}], ["account", { username: [] }], ["account", { username: " " }],
      ["collection", {}], ["collection", { type: 6 }], ["collection", { type: [3] }],
      ["collection", { type: 3, subject_id: 202 }], ["collection", { type: 3, subject: { id: 202 } }],
    ]) {
      const methods = [];
      const scope = bundleSandbox(source, extension, {
        bgmRequest: async (path, options) => {
          if (options.method) { methods.push(options.method); return; }
          if (path === "/v0/me") return endpoint === "account" ? result : { username: "A", id: 1 };
          if (path.startsWith("/v0/subjects/")) return { id: 101 };
          return result;
        },
      }, ["getCurrentUsername", "getCollectionReadPath", "updateCollection"]);
      scope.state.username = "";
      const saved = scope.state.collection;
      const progress = scope.state.episodeCollections = [{ episode: { id: 1001 }, type: 2 }];
      await scope.api.loadSubjectBundle().catch(scope.api.showError);
      assert.match(scope.state.error, /账号|收藏/, endpoint);
      assert.equal(scope.state.collection, saved);
      assert.equal(scope.state.episodeCollections, progress);
      assert.equal(scope.state.busy, false);
      assert.equal(scope.api.hasCollection(), true);
      scope.loadSubjectBundle = async () => {};
      await scope.api.updateCollection({ type: 2 });
      assert.deepEqual(methods, ["PATCH"]);
    }
  });

  test(label + ": a progress-only 404 cannot confirm a lost undo or discard the last known episodes", async () => {
    let missing = true;
    const scope = bundleSandbox(source, extension, {
      bgmRequest: async path => {
        if (path.startsWith("/v0/subjects/")) return { id: 101 };
        if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes, total: 2 };
        if (path.includes("episodes?")) return missing ? null : { data: [], total: 0 };
        return { type: 3, subject_id: 101 };
      },
    }, ["appendQuery", "bgmRequestPagedData", "readEpisodePages", "isEpisodePage"]);
    const writes = scope.api.getCollectionWriteState(101);
    writes.unverifiedEpisodes = new Map([[1001, 0]]);
    const previous = scope.state.episodeCollections = [{ episode: { id: 1001 }, type: 2 }];
    await scope.api.loadSubjectBundle();
    assert.equal(scope.state.episodeCollections, previous);
    assert.equal(writes.unverifiedEpisodes.get(1001), 0);
    assert.equal(scope.state.subjectBundleContext, null);
    assert.match(scope.state.message, /进度/);
    missing = false;
    await scope.api.loadSubjectBundle();
    assert.equal(scope.state.episodeCollections.length, 0);
    assert.equal(writes.unverifiedEpisodes.size, 0);
  });

  test(label + ": an explicit collection 404 still removes stale collection and progress", async () => {
    const scope = bundleSandbox(source, extension, {
      bgmRequest: async path => path.startsWith("/v0/subjects/") ? { id: 101 } : null,
      bgmRequestPagedData: async path => path.startsWith("/v0/episodes?") ? { data: [] } : { data: [], notFound: true },
    });
    scope.state.episodeCollections = [{ episode: { id: 1001 }, type: 2 }];
    await scope.api.loadSubjectBundle();
    assert.equal(scope.state.collection, null);
    assert.equal(scope.state.episodeCollections.length, 0);
    assert.equal(scope.state.error, "");
  });

  test(label + ": a temporary collection and progress 404 preserves a pending rating and its episode changes", async () => {
    for (const action of ["editor", "rating"]) {
      const input = { value: "1" }, patches = [];
      let unavailable = true;
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => input }, getRateLevel: () => "", getCurrentNormalEpisode: () => null, sleep: async () => {},
        bgmRequest: (path, { method, body }) => {
          if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : unavailable ? null : { type: 3, rate: 8 };
          if (body.episode_id) patches.push([Array.from(body.episode_id), body.type]);
          return scope.api.trackCollectionWrite(Promise.resolve(), 101, scope.state.accountVersion);
        },
        bgmRequestPagedData: async path => path.startsWith("/v0/episodes?") ? { data: scope.state.episodes }
          : unavailable ? { data: [], notFound: true } : { data: [] },
      }, ["rateSubject", "refreshCollectionAfterSave"], true);
      await scope.api.saveProgressFromInput();
      if (action === "rating") {
        await scope.api.rateSubject(8);
        await scope.api.loadSubjectBundle();
      } else {
        const context = scope.api.captureCollectionOperationContext();
        await scope.api.writeCollectionEdit(context, { rate: 8 }, "saving");
        await scope.api.refreshCollectionAfterSave(context);
      }
      assert.equal(scope.state.collection.rate, 8);
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      input.value = "0";
      if (action === "editor") {
        await assert.rejects(scope.api.saveProgressFromInput(), /无法确认/);
        assert.equal(patches.length, 1);
      }
      unavailable = false;
      for (const timer of scope.timers.splice(0)) timer();
      await new Promise(setImmediate);
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      await scope.api.saveProgressFromInput();
      assert.deepEqual(patches, [[[1001], 2], [[1001], 0]]);
    }
  });

  test(label + ": a batch after a progress-only 404 requires a complete read before writing or clearing fragments", async () => {
    for (const mode of ["reset", "prefix", "empty", "404", "offline", "partial", "refresh", "editor",
      "single", "single-refresh", "batch-refresh", "batch-offline", "batch-offline-first", "batch-independent"]) {
      const patches = [];
      const input = { value: mode === "prefix" ? "1" : "0" };
      const missingRead = mode === "single-refresh" || mode === "batch-offline-first" ? 2 : 1;
      let reads = 0, cleared = 0;
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => input },
        clearCollectionSegmentProgressForSubject: async () => { cleared++; },
        bgmRequest: async (path, options) => {
          if (options.method === "PATCH") {
            patches.push([Array.from(options.body.episode_id), options.body.type]);
            return scope.api.trackCollectionWrite(Promise.resolve(), 101, scope.state.accountVersion);
          }
          if (path.startsWith("/v0/subjects/")) return { id: 101 };
          if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes, total: 2 };
          if (!path.includes("/episodes?")) return { type: 3, subject_id: 101 };
          reads++;
          if (reads === missingRead || mode === "404") return null;
          if (mode === "offline" || (mode === "batch-offline" && reads === 2)
            || (mode === "batch-offline-first" && reads === 1)) throw new Error("offline");
          if (mode === "empty") return { data: [], total: 0 };
          const offset = Number(new URL(path, "https://api.bgm.tv").searchParams.get("offset"));
          // The replica can lag a just-confirmed click on the first episode.
          const data = offset ? [] : [{ episode: { id: 1002, type: 0 }, type: 2 }];
          return { data, total: mode === "partial" ? 2 : 1, offset };
        },
      }, ["appendQuery", "bgmRequestPagedData", "readEpisodePages", "isEpisodePage", "refreshCollectionAfterSave"], true);
      scope.state.accountId = 77;
      if (mode === "single" || mode === "single-refresh") await scope.api.toggleEpisode(1001, false);
      if (mode.startsWith("batch-")) {
        input.value = "1";
        await scope.api.saveProgressFromInput();
        input.value = "0";
      }
      if (mode === "batch-offline-first") await assert.rejects(scope.api.loadSubjectBundle(), /offline/);
      if (mode === "editor") {
        const edit = scope.api.captureCollectionOperationContext();
        scope.state.collectionRefreshContext = scope.state.collectionEditContext = edit;
        await scope.api.refreshCollectionAfterSave(edit);
      } else if (mode !== "single") await scope.api.loadSubjectBundle();
      assert.equal(reads, missingRead, mode);
      if (mode === "refresh" || mode === "batch-independent") await scope.api.loadSubjectBundle();
      if (mode === "batch-offline") await assert.rejects(scope.api.loadSubjectBundle(), /offline/);
      const save = scope.api.saveProgressFromInput();
      if (["404", "offline", "partial"].includes(mode)) {
        await assert.rejects(save, /无法确认/, mode);
        assert.deepEqual(patches, []);
        assert.equal(cleared, 0);
        assert.doesNotMatch(scope.state.message, /已提交|已经是/);
      } else {
        await save;
        let expected = [[[1002], 0]];
        if (mode === "empty") expected = [];
        if (mode === "prefix") expected = [[[1001], 2], [[1002], 0]];
        if (mode.startsWith("single") || mode.startsWith("batch-")) expected = [[[1001], 2], [[1001, 1002], 0]];
        if (mode === "batch-independent") expected = [[[1001], 2], [[1002], 0]];
        assert.deepEqual(patches, expected, mode);
        assert.equal(cleared, mode === "prefix" ? 0 : 1);
        assert.equal(scope.api.getEpisodeCollectionType(1002), 0);
      }
      assert.equal(reads, missingRead + (mode === "partial" || mode === "batch-offline" ? 2 : 1), mode);
      assert.equal(scope.state.busy, false);
      assert.equal(scope.state.manualProgressWrites.size, 0);
    }
  });

  test(label + ": a batch recheck cannot lose a watch recovered by a full refresh or repeat it for an unrelated lost reply", async () => {
    for (const mode of ["lost", "lost keep", "missing", "missing keep", "focus", "focus first", "focus first keep",
      "focus first missing keep", "focus after keep", "missing first", "editor", "rejected", "independent", "ignored", "lost undo"]) {
      const keep = mode.endsWith("keep"), input = { value: keep ? "1" : "0" };
      const restore = mode === "focus after keep";
      const remote = new Set(mode === "missing first" ? [1001] : []), patches = [];
      let histories = 0, cleaned = 0, phase = "lost", focused;
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => input },
        window: { addEventListener: (name, callback) => { if (name === "focus") focused = callback; }, setTimeout: noop },
        clearCollectionSegmentProgressForSubject: async () => { cleaned++; },
        writeValueAsync: async () => {}, writeJsonValueAsync: async () => { histories++; },
        bgmRequest: (path, { method, body }) => {
          if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3, rate: 8 };
          const write = async () => {
            if (!body.episode_id) return;
            patches.push([Array.from(body.episode_id), body.type]);
            if (phase === "lost") {
              // Only EP1 reached the server. Neither click got a reply.
              if (body.type === 0) remote.delete(1001);
              else if (body.episode_id[0] === 1001) remote.add(1001);
              throw Object.assign(new Error("lost"), { transportKind: "ipc" });
            }
            if (phase === "rejected") throw Object.assign(new Error("denied"), { status: 403 });
            for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
          };
          return scope.api.trackCollectionWrite(write(), 101, scope.state.accountVersion);
        },
        bgmRequestPagedData: async path => {
          if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
          if (phase === "missing") return { data: [], notFound: true };
          if (phase === "fresh") return { data: [...remote].map(id => ({ episode: { id }, type: 2 })) };
          // A different replica can still predate the recovered watch.
          return { data: mode === "ignored" ? [{ episode: { id: 1001 }, type: 3 }] : [] };
        },
      }, ["bindEpisodeProgressChanges", "refreshCollectionAfterSave"], true);
      scope.state.accountId = 77;
      scope.api.bindEpisodeProgressChanges();
      const two = mode.startsWith("lost") || mode === "editor" || mode === "rejected";
      if (mode === "missing first") {
        phase = "missing";
        await scope.api.loadSubjectBundle();
      } else {
        await assert.rejects(scope.api.toggleEpisode(1001, false), /lost/);
        if (two) await assert.rejects(scope.api.toggleEpisode(1002, false), /lost/);
      }
      if (mode.startsWith("focus first")) focused();
      phase = "fresh";
      if (mode === "editor") {
        const context = scope.api.captureCollectionOperationContext();
        await scope.api.writeCollectionEdit(context, { rate: 8 }, "saving");
        await scope.api.refreshCollectionAfterSave(context);
      } else await scope.api.loadSubjectBundle();
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      await new Promise(setImmediate);
      assert.equal(histories, mode === "missing first" ? 0 : 1);
      if (mode === "independent") {
        remote.clear();
        await scope.api.loadSubjectBundle();
        assert.equal(scope.api.getEpisodeCollectionType(1001), 0);
      }
      if (mode === "lost undo") {
        phase = "lost";
        await assert.rejects(scope.api.toggleEpisode(1001, true), /lost/);
      }
      if (restore) remote.clear();
      if (restore || mode === "focus" || mode === "missing first") focused();
      else if (!two && (!mode.startsWith("focus first") || mode === "focus first missing keep")) {
        phase = "missing";
        await scope.api.loadSubjectBundle();
      }
      if (mode === "ignored") remote.clear();
      patches.length = 0;
      if (mode === "rejected") {
        phase = "rejected";
        await assert.rejects(scope.api.saveProgressFromInput(), /denied/);
        assert.deepEqual(patches.pop(), [[1001, 1002], 0]);
        assert.equal(cleaned, 0);
      }
      phase = "lag";
      await scope.api.saveProgressFromInput();
      const ids = keep || ["ignored", "independent", "lost undo"].includes(mode) ? [] : [1001];
      if (two) ids.push(1002);
      const expected = restore ? [[[1001], 2]] : ids.length ? [[ids, 0]] : [];
      assert.deepEqual(patches, expected, mode);
      assert.deepEqual([...remote], keep ? [1001] : [], mode);
      assert.equal(scope.api.getEpisodeCollectionType(1001), keep ? 2 : mode === "ignored" ? 3 : 0, mode);
      assert.equal(cleaned, keep ? 0 : 1);
      await scope.api.saveProgressFromInput();
      assert.equal(patches.length, expected.length, "no repeat on the next identical target");
      assert.equal(histories, restore ? 2 : mode === "missing first" ? 0 : 1, mode);
      assert.equal(scope.state.manualProgressWrites.size, 0);
    }
  });

  test(label + ": rechecking an already recorded watch after a rejected reset does not record it again", async () => {
    for (const mode of ["manual", "automatic", "replacement", "delete"]) {
      const input = { value: "1" };
      let histories = 0, focused, stale = true, patches = 0;
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => input }, window: { addEventListener: (name, fn) => { if (name === "focus") focused = fn; }, setTimeout: noop },
        getCurrentUsername: async () => "account_A", requestBangumiFirstPartyDelete: async () => {},
        getCurrentNormalEpisode: () => scope.state.episodes[0], readValueFresh: async () => "TOKEN_A",
        writeValueAsync: async () => {}, writeJsonValueAsync: async () => { histories++; },
        bgmRequest: async (path, { method }) => {
          if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
          if (++patches === 2) throw Object.assign(new Error("denied"), { status: 403 });
          if (patches === 3) throw Object.assign(new Error("lost"), { transportKind: "ipc" });
        },
        bgmRequestPagedData: async path => ({ data: path.startsWith("/v0/episodes?") ? scope.state.episodes
          : stale ? [] : [{ episode: { id: 1001 }, type: 2 }] }),
      }, ["bindEpisodeProgressChanges", "deleteCollection"], true);
      scope.api.bindEpisodeProgressChanges();
      await scope.api.saveProgressFromInput();
      focused();
      input.value = "0";
      await assert.rejects(scope.api.saveProgressFromInput(), /denied/);
      assert.equal(histories, 1);
      stale = false;
      if (mode === "automatic") await scope.api.checkAutoWatchProgress();
      else if (mode === "delete") await scope.api.deleteCollection(101);
      else {
        if (mode === "replacement") await assert.rejects(scope.api.toggleEpisode(1001, false), /lost/);
        await scope.api.loadSubjectBundle();
      }
      await new Promise(setImmediate);
      assert.equal(histories, mode === "replacement" ? 2 : 1, mode);
      const writes = scope.api.getCollectionWriteState(101);
      assert.equal(writes.unverifiedEpisodes.size, 0);
      assert.equal(writes.acknowledgedConflicts?.size || 0, 0);
      assert.equal(patches, mode === "replacement" ? 3 : 2);
    }
  });

  test(label + ": a refresh started before an episode reply keeps its acknowledgement across the private reread", async () => {
    for (const action of ["batch", "automatic", "undo", "single"]) {
      for (const mode of ["lagging", "404", "offline", "independent"]) {
        const patch = deferred(), entered = deferred(), patches = [];
        const undo = action === "undo", input = { value: undo ? "0" : "1" };
        const remote = new Set(undo ? [1001] : []);
        let reads = 0;
        const scope = progressSandbox(source, extension, {
          document: { querySelector: () => input },
          getCurrentNormalEpisode: () => scope.state.episodes[0],
          bgmRequest: (path, { method, body }) => {
            if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
            const write = async () => {
              if (patches.push([Array.from(body.episode_id), body.type]) === 1) {
                entered.resolve();
                await patch.promise;
              }
              for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
            };
            return scope.api.trackCollectionWrite(write(), 101, scope.state.accountVersion);
          },
          bgmRequestPagedData: async path => {
            if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
            reads++;
            if (reads === 2 && mode === "offline") throw new Error("offline");
            if ((reads === 2 && mode === "404") || (reads === 3 && mode === "offline")) return { data: [], notFound: true };
            // Even a valid page can still show the state from before the PATCH.
            return { data: undo ? [{ episode: { id: 1001 }, type: 2 }] : [] };
          },
        }, [], true);
        if (undo) scope.api.applySingleEpisodeProgress(1001, 2);
        const first = action === "automatic" ? scope.api.checkAutoWatchProgress()
          : action === "single" ? scope.api.toggleEpisode(1001, false) : scope.api.saveProgressFromInput();
        await entered.promise;
        const refresh = scope.api.loadSubjectBundle();
        await new Promise(setImmediate);
        assert.equal(reads, 1);
        patch.resolve();
        await Promise.all([first.catch(scope.api.showError), refresh.catch(scope.api.showError)]);
        assert.equal(reads, 2, action + " " + mode);
        assert.equal(scope.state.error || "", mode === "offline" ? "offline" : "");
        assert.equal(scope.api.getEpisodeCollectionType(1001), undo ? 0 : 2, action + " " + mode);
        if (mode === "offline") await scope.api.loadSubjectBundle();
        if (mode === "independent") {
          // A later independent refresh can see another client's edit.
          undo ? remote.add(1001) : remote.delete(1001);
          await scope.api.loadSubjectBundle();
        }
        input.value = undo ? "1" : "0";
        await scope.api.saveProgressFromInput();
        const expected = [[[1001], undo ? 0 : 2]];
        if (mode !== "independent") expected.push([[1001], undo ? 2 : 0]);
        assert.deepEqual(patches, expected, action + " " + mode);
        assert.equal(remote.has(1001), undo);
        assert.equal(scope.state.busy, false);
      }
    }
  });

  test(label + ": A to B to A starts three independent bundles even when /v0/me is delayed", async () => {
    for (const staleFirst of [true, false]) {
      const accounts = [];
      const scope = bundleSandbox(source, extension, {
        bgmRequest: async (path, options) => {
          if (path === "/v0/me") {
            const gate = deferred();
            accounts.push({ gate, token: options.authToken });
            return gate.promise;
          }
          if (path.startsWith("/v0/subjects/")) return { id: 101 };
          assert.equal(path, "/v0/users/new_A/collections/101");
          return { type: 3, rate: 9 };
        },
      }, ["getCurrentUsername", "getCollectionReadPath"]);
      Object.assign(scope.state, { username: "", accountVersion: 0, collectionRefreshContext: null });
      const first = scope.api.loadSubjectBundle();
      assert.equal(scope.state.busy, true);
      scope.api.setAccessTokenState("TOKEN_B");
      assert.equal(scope.state.busy, false);
      assert.equal(scope.state.busyOwner, null);
      assert.equal(scope.subjectBundleRequests.size, 0);
      const second = scope.api.loadSubjectBundle();
      scope.api.setAccessTokenState("TOKEN_A");
      const last = scope.api.loadSubjectBundle();
      assert.deepEqual(accounts.map(({ token }) => token), ["TOKEN_A", "TOKEN_B", "TOKEN_A"]);
      const owner = scope.state.busyOwner;
      const finishStale = async () => {
        accounts[0].gate.resolve({ username: "old_A", id: 11 });
        accounts[1].gate.reject(new Error("stale B"));
        await Promise.all([first, second]);
      };
      if (staleFirst) {
        await finishStale();
        assert.equal(scope.state.username, "");
        assert.equal(scope.subjectBundleRequests.size, 1);
        assert.equal(scope.state.busyOwner, owner);
        assert.equal(scope.state.busy, true);
      }
      accounts[2].gate.resolve({ username: "new_A", id: 33 });
      await last;
      if (!staleFirst) await finishStale();
      assert.equal(scope.subjectBundleRequests.size, 0);
      assert.equal(scope.state.username, "new_A");
      assert.equal(scope.state.accountId, 33);
      assert.equal(scope.state.collection.rate, 9);
      assert.equal(scope.state.busy, false);
      assert.equal(scope.state.busyOwner, null);
      assert.equal(scope.state.error, "");
      assert.match(scope.state.message, /已同步/);
    }
  });

  test(label + ": a failed episode PATCH is reported while a second episode is saving or after it finishes", async () => {
    for (const pending of [true, false]) {
      const gates = [deferred(), deferred()];
      const errors = [];
      const scope = bundleSandbox(source, extension, {
        render: () => errors.push(scope.state.error),
        bgmRequest: async (path, { method, body }) => {
          if (method === "PATCH") return gates[body.episode_id[0] - 1001].promise;
          return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
        },
        bgmRequestPagedData: async (path) => ({
          data: path.startsWith("/v0/episodes?") ? scope.state.episodes : [{ episode: scope.state.episodes[1], type: 2 }],
        }),
      }, ["toggleEpisode", "patchEpisodes", "recordEpisodeSync", "pruneSyncHistory"]);
      const first = scope.api.toggleEpisode(1001, false);
      const second = scope.api.toggleEpisode(1002, false);
      const { busyOwner, message } = scope.state;
      assert.equal(busyOwner, scope.state.collectionRefreshContext);
      if (pending) {
        gates[0].reject(new Error("episode 1 failed (500)"));
        await first;
        assert.equal(scope.state.error, "episode 1 failed (500)");
        assert.equal(errors.at(-1), scope.state.error);
        assert.equal(scope.state.busy, true);
        assert.equal(scope.state.busyOwner, busyOwner);
        assert.equal(scope.state.message, message);
      }
      gates[1].resolve();
      await second;
      assert.equal(scope.state.busy, false);
      assert.equal(scope.state.busyOwner, null);
      if (!pending) {
        gates[0].reject(new Error("episode 1 failed (429)"));
        await assert.rejects(first, /episode 1 failed \(429\)/);
      }
      assert.equal(scope.api.getEpisodeCollectionType(1001), 0);
      assert.equal(scope.api.getEpisodeCollectionType(1002), 2);
    }
  });

  test(label + ": a completed manual refresh cannot swallow a rating failure, read failure or delayed refresh", async () => {
    for (const outcome of ["write failed", "read failed", "success"]) {
      const write = deferred();
      const timers = [];
      let reads = 0;
      const scope = bundleSandbox(source, extension, {
        getRateLevel: () => "",
        window: { setTimeout: (callback, ms) => timers.push({ callback, ms }) },
        bgmRequest: async (path, options) => {
          if (options.method === "PATCH") return write.promise;
          if (path.startsWith("/v0/subjects/")) return { id: 101 };
          if (++reads === 2 && outcome === "read failed") throw new Error(outcome);
          return { type: 3, rate: reads === 1 ? 4 : 9 };
        },
      }, ["rateSubject"]);
      const rating = scope.api.rateSubject(9);
      await scope.api.loadSubjectBundle();
      assert.equal(scope.state.busy, false);
      assert.equal(scope.state.busyOwner, null);
      assert.equal(scope.state.message, "已同步 Bangumi 数据。");
      if (outcome === "write failed") write.reject(new Error(outcome));
      else write.resolve();
      if (outcome === "success") {
        await rating;
        assert.match(scope.state.message, /评分已更新为 9/);
        assert.equal(reads, 2);
        assert.deepEqual(timers.map(({ ms }) => ms), [1200]);
        timers[0].callback();
        await new Promise(setImmediate);
        assert.equal(reads, 3);
      } else {
        await assert.rejects(rating, new RegExp(outcome));
        assert.equal(timers.length, 0);
      }
      assert.equal(scope.state.collection.rate, outcome === "write failed" ? 4 : 9);
      assert.equal(scope.state.busy, false);
      assert.equal(scope.state.busyOwner, null);
    }
  });

  test(label + ": rating write and read errors render without ending an active manual refresh", async () => {
    for (const outcome of ["write failed", "read failed"]) {
      const write = deferred();
      const entered = deferred();
      const release = deferred();
      const errors = [];
      const scope = bundleSandbox(source, extension, {
        getRateLevel: () => "", render: () => errors.push(scope.state.error),
        rememberBindingSubject: async () => { entered.resolve(); await release.promise; },
        bgmRequest: async (path, options) => {
          if (options.method === "PATCH") return write.promise;
          if (path.startsWith("/v0/subjects/")) return { id: 101 };
          if (errors.length > 0 && options.relayScope !== scope.state.busyOwner) throw new Error("read failed");
          return { type: 3, rate: 4 };
        },
      }, ["rateSubject"]);
      const rating = scope.api.rateSubject(9);
      const refresh = scope.api.loadSubjectBundle();
      await entered.promise;
      const { busyOwner, message } = scope.state;
      if (outcome === "write failed") write.reject(new Error(outcome));
      else write.resolve();
      await rating;
      assert.equal(errors.at(-1), outcome);
      assert.equal(scope.state.busy, true);
      assert.equal(scope.state.busyOwner, busyOwner);
      assert.equal(scope.state.message, message);
      assert.equal(scope.state.collection.rate, outcome === "write failed" ? 4 : 9);
      release.resolve();
      await refresh;
      assert.equal(scope.state.error, outcome);
      assert.equal(scope.state.busy, false);
      assert.equal(scope.state.busyOwner, null);
    }
  });

  for (const action of ["toggleEpisode", "saveProgressFromInput"]) {
    test(label + ": silent auto-watch overlapping " + action + " preserves both commits and releases the spinner", async () => {
      const foreground = deferred();
      const writes = [];
      const renders = [];
      const scope = progressSandbox(source, extension, {
        getCurrentNormalEpisode: () => scope.state.episodes[1],
        render: () => renders.push(scope.state.busy),
        bgmRequest: async (_path, { body }) => {
          writes.push(...body.episode_id);
          if (body.episode_id.includes(1001)) await foreground.promise;
        },
      });
      const task = action === "toggleEpisode" ? scope.api.toggleEpisode(1001, false) : scope.api.saveProgressFromInput();
      assert.equal(scope.state.busy, true);
      const message = scope.state.message;
      await scope.api.checkAutoWatchProgress();
      assert.deepEqual(writes, [1001, 1002]);
      assert.equal(scope.state.busy, true, "the silent operation cannot end a pending foreground write");
      assert.equal(scope.state.message, message);
      assert.equal(scope.api.getEpisodeCollectionType(1002), 2);
      foreground.resolve();
      await task;
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      assert.equal(scope.api.getEpisodeCollectionType(1002), 2, "only the episodes in the foreground PATCH should change");
      assert.equal(scope.state.busy, false);
      assert.equal(renders.at(-1), false);
      assert.doesNotMatch(scope.state.message, /正在/);
    });
  }

  test(label + ": a failed optional cache cannot block a direct binding or approve an inferred one", async () => {
    for (const binding of ["direct", "part", "range", "unverified"]) {
      const scope = bundleSandbox(source, extension, {
        getCurrentDirectBindingSubjectId: () => binding === "direct" ? 101 : null,
        getCollectionPartDirectBindingSubjectId: () => binding === "part" ? 101 : null,
        getCollectionMappingRule: () => binding === "range" ? { subjectId: 101 } : null,
        rememberBindingSubject: async () => { throw new Error("damaged cache"); },
      });
      scope.state.subject = null;
      const run = scope.api.loadSubjectBundle();
      if (binding === "unverified") {
        await assert.rejects(run, /damaged cache/);
        assert.equal(scope.state.subject, null);
        continue;
      }
      await run;
      assert.equal(scope.state.subject.id, 101);
      assert.equal(scope.state.collection.rate, 9);
      assert.equal(scope.state.busy, false);
      assert.match(scope.state.message, /缓存未能更新/);
      scope.rememberBindingSubject = async () => {};
      await scope.api.loadSubjectBundle();
      assert.doesNotMatch(scope.state.message, /缓存/);
    }
  });

  test(label + ": a blocked or failed history save cannot stall or replay a confirmed PATCH", async () => {
    for (const failure of ["read", "write", "lock"]) {
      const gate = deferred();
      let locks = 0, patches = 0;
      const scope = progressSandbox(source, extension, {
        bgmRequest: async () => { patches++; },
        withBindingsLock(callback) {
          locks++;
          if (failure === "lock") throw new Error("lock unavailable");
          return gate.promise.then(callback);
        },
        readJsonValueFresh: async () => {
          if (failure === "read") throw new Error("read error");
          return {};
        },
        writeJsonValueAsync: async () => { throw new Error("write error"); },
      });
      await scope.api.saveProgressFromInput();
      assert.equal(locks, 1);
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      assert.equal(scope.state.syncHistory["101_1"].episodeId, 1001);
      assert.match(scope.state.message, /已提交/);
      gate.resolve();
      await new Promise(setImmediate);
      await scope.api.saveProgressFromInput();
      assert.equal(patches, 1);
      assert.equal(scope.state.error, "");
    }
  });

  test(label + ": a queued undo checks lost replies and keeps confirmed writes despite a history failure", async () => {
    for (const failure of ["history", "ipc", "verification", "stale read", "rejected"]) {
      const gate = deferred();
      const input = { value: "1" };
      const writes = [];
      let remote = 0;
      let reads = 0;
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => input },
        writeJsonValueAsync: async () => { if (failure === "history") throw new Error("storage full"); },
        bgmRequest: async (_path, { body }) => {
          writes.push(body.type);
          assert.deepEqual(Array.from(body.episode_id), [1001]);
          if (writes.length === 1) await gate.promise;
          if (failure === "rejected") throw Object.assign(new Error("denied"), { status: 403 });
          remote = body.type;
          if (failure === "ipc" || failure === "stale read") throw Object.assign(new Error("reply lost"), { transportKind: "ipc" });
          if (failure === "verification" && body.type === 2) throw Object.assign(new Error("read failed"), { writeUncertain: true });
        },
        createBgmApiRelayScope: choice => ({ choice }), finishBgmApiRelayScope: noop,
        bgmRequestPagedData: async (path, options) => {
          assert.equal(path, "/v0/users/-/collections/101/episodes?episode_type=0");
          assert.equal(options.authToken, "TOKEN_A");
          assert.equal(options.dedup, false);
          assert.equal(options.relayScope.choice, reads === 0 ? "" : "official");
          reads++;
          if (failure === "stale read" && reads === 1) return { data: [] };
          return { data: remote ? [{ episode: { id: 1001 }, type: remote }] : [] };
        },
      });
      const first = scope.api.saveProgressFromInput();
      input.value = "0";
      const latest = scope.api.saveProgressFromInput();
      gate.resolve();
      await Promise.all([first, latest]);
      assert.deepEqual(writes, failure === "rejected" ? [2] : [2, 0], failure);
      assert.equal(reads, { history: 0, ipc: 2, "stale read": 2, verification: 1, rejected: 0 }[failure]);
      assert.equal(remote, 0);
      assert.equal(scope.api.getEpisodeCollectionType(1001), 0);
      assert.equal(scope.state.busy, false);
      assert.equal(scope.state.manualProgressWrites.size, 0);
    }
  });

  test(label + ": a manual verification can use an authorized relay but cancellation never forwards a token", async () => {
    for (const choice of ["cancel", "api.bgmapi.com", "auto"]) {
      const requests = [];
      let prompts = 0;
      const scope = progressSandbox(source, extension, {
        ...extractConstants(source, ["BGM_API_AUTO_FALLBACK_PROBE_TIMEOUT_MS"]),
        API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: { "api.bgmapi.com": "https://api.bgmapi.com" },
        getCurrentRouteSelectionKey: () => "page-A", bgmApiRetryRequests: new Map(),
        requestBgmApiFallbackChoice: async () => { prompts++; return choice; },
        readValueFresh: async key => key === scope.STORAGE.token ? "TOKEN_A" : "", getCurrentBinding: () => 101,
        hasAutomaticRelayConsent: async () => choice === "auto",
        bgmRequestWithRetry: async (method, url, _data, options) => {
          requests.push([method, new URL(url).hostname, options.authToken]);
          if (url.startsWith("https://api.bgm.tv/")) {
            throw Object.assign(new Error("offline"), { isTransportFailure: true, transportKind: "connection" });
          }
          return { data: [{ episode: { id: 1001 }, type: 2 }], total: 1, offset: 0 };
        },
      }, ["bgmRequest", "bgmRequestPagedData", "readEpisodePages", "isEpisodePage", "appendQuery",
        "buildBgmApiUrl", "isRelayEligibleTransportError", "isBgmApiRelayScopeActive", "createBgmApiRelayScope",
        "finishBgmApiRelayScope", "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent", "applyBgmApiRequestScope"]);
      scope.state.apiRelayAutoFallbackEnabled = choice === "auto";
      const writes = scope.api.getCollectionWriteState(101);
      writes.unverifiedEpisodes = new Map([[1001, 2]]);
      const save = scope.api.saveProgressFromInput();
      if (choice === "cancel") await assert.rejects(save, /无法确认/);
      else await save;
      assert.equal(prompts, choice === "auto" ? 0 : 1);
      const expected = [["GET", "api.bgm.tv", "TOKEN_A"]];
      if (choice !== "cancel") expected.push(["GET", "api.bgmapi.com", "TOKEN_A"]);
      assert.deepEqual(requests, expected);
      assert.equal(writes.unverifiedEpisodes.size, choice === "cancel" ? 1 : 0);
      assert.equal(scope.state.busy, false);
      assert.equal(scope.state.syncHistory["101_1"]?.episodeId, choice === "cancel" ? undefined : 1001);
    }
  });

  test(label + ": automatic retry after a 503 verifies even when relay probing has disabled immediate retries", async () => {
    for (const result of ["saved", "missing", "unavailable", "token-changed"]) {
      let clock = 10000;
      let histories = 0;
      const requests = [];
      const scope = progressSandbox(source, extension, {
        ...extractConstants(source, ["BGM_API_AUTO_FALLBACK_PROBE_TIMEOUT_MS", "AUTO_WATCH_FAILURE_COOLDOWN_BASE_MS",
          "AUTO_WATCH_MAX_FAILURE_ROUNDS", "AUTO_WATCH_FAILURE_RECORD_MAX_KEYS"]),
        API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: { "api.bgmapi.com": "https://api.bgmapi.com" },
        getCurrentRouteSelectionKey: () => "page-A", bgmApiRetryRequests: new Map(),
        Date: { now: () => clock }, getCurrentNormalEpisode: () => scope.state.episodes[0],
        readValueFresh: async () => requests.length && result === "token-changed" ? "TOKEN_B" : "TOKEN_A",
        writeJsonValueAsync: async () => { histories++; },
        bgmRequestOnce: async (method, url, _data, options) => {
          requests.push(method);
          assert.equal(options.authToken, "TOKEN_A");
          assert.equal(options.maxRetries, 0);
          if (requests.length === 1 || result === "unavailable") throw Object.assign(new Error("gateway"), { status: 503 });
          if (method === "GET") {
            assert.match(url, /\/episodes\?episode_type=0&limit=200&offset=0$/);
            return { data: result === "saved" ? [{ episode: { id: 1001 }, type: 2 }] : [] };
          }
          return null;
        },
      }, ["bgmRequest", "bgmRequestWithRetry", "assertBgmReplayAllowed", "beginCollectionWrite", "bgmRequestPagedData", "readEpisodePages",
        "isEpisodePage", "appendQuery", "buildBgmApiUrl", "isRelayEligibleTransportError", "isBgmApiRelayScopeActive",
        "createBgmApiRelayScope", "finishBgmApiRelayScope", "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent",
        "applyBgmApiRequestScope", "handleAutoWatchSyncFailure", "isRetryableApiError", "getAutoWatchFailureRecord",
        "writeAutoWatchFailureRecord", "clearAutoWatchFailureRecord", "showAutoWatchSyncNotice"]);
      scope.state.apiRelayAutoFallbackEnabled = true;
      await scope.api.checkAutoWatchProgress();
      await scope.api.checkAutoWatchProgress();
      assert.deepEqual(requests, ["PATCH"]);
      assert.equal(scope.api.getCollectionWriteState(101).unverifiedEpisodes.get(1001), 2);
      clock += scope.AUTO_WATCH_FAILURE_COOLDOWN_BASE_MS;
      await scope.api.checkAutoWatchProgress();
      assert.deepEqual(requests, result === "token-changed" ? ["PATCH"]
        : result === "missing" ? ["PATCH", "GET", "PATCH"] : ["PATCH", "GET"], result);
      const confirmed = result === "saved" || result === "missing";
      assert.equal(histories, confirmed ? 1 : 0);
      assert.equal(scope.api.getEpisodeCollectionType(1001), confirmed ? 2 : 0);
      assert.equal(scope.api.getCollectionWriteState(101).unverifiedEpisodes.size, confirmed ? 0 : 1);
    }
  });

  test(label + ": switching accounts requires a new playback observation before auto-watch", async () => {
    const video = { duration: 100, currentTime: 79 };
    const writes = [];
    const scope = progressSandbox(source, extension, {
      getActiveVideoElement: () => video, getCurrentNormalEpisode: () => scope.state.episodes[0],
      AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: 300,
      bgmRequest: async (_path, options) => writes.push(options.authToken),
    }, ["updateAutoWatchJumpState", "isNaturalAutoWatchTimeAdvance"]);
    await scope.api.checkAutoWatchProgress();
    video.currentTime = 80;
    await scope.api.checkAutoWatchProgress();
    assert.deepEqual(writes, ["TOKEN_A"]);
    scope.state.autoWatchFailures = { stale: { circuitOpen: true } };
    changeContext(scope, "token");
    await scope.api.checkAutoWatchProgress();
    assert.deepEqual(writes, ["TOKEN_A"], "the paused frame belongs to account A");
    assert.deepEqual(Object.keys(scope.state.autoWatchFailures), []);
    video.currentTime = 79;
    await scope.api.checkAutoWatchProgress();
    video.currentTime = 80;
    await scope.api.checkAutoWatchProgress();
    assert.deepEqual(writes, ["TOKEN_A", "TOKEN_B"]);
  });

  test(label + ": pausing while a fragment is saved retires the automatic write, even after resuming", async () => {
    for (const mode of ["pause", "resume", "remote pause", "remote resume"]) {
      const gate = deferred();
      const patches = [];
      const scope = progressSandbox(source, extension, {
        getCurrentNormalEpisode: () => scope.state.episodes[0],
        recordCurrentCollectionSegmentProgressIfNeeded: () => gate.promise,
        bgmRequest: async (_path, { body }) => patches.push(body.type),
        withBindingsLock: async callback => callback(), readJsonValueFresh: async () => ({}), writeJsonValueAsync: noop,
        getCurrentVideoProgressKey: () => "video-a", getLongVideoLegacyDecisionKey: () => "video-a",
        refreshStandaloneEpisodeInference: async () => {}, detectCurrentEpisodeNo: () => 1, getPageTitle: () => "episode 1",
      }, ["setCurrentVideoAutoProgressDisabled", "isCurrentVideoAutoProgressDisabled", "updateLongVideoMap", "refreshCurrentEpisodeRecognitionState",
        "isInitialRecord", "normalizeStoredMap", "initialBoolean", "tryParseJson", "syncVideoAutoProgressFromStorage", "refreshVideoAutoProgressMode"]);
      const check = scope.api.checkAutoWatchProgress();
      if (mode.startsWith("remote")) {
        scope.api.syncVideoAutoProgressFromStorage(JSON.stringify({ "video-a": true }));
        if (mode.endsWith("resume")) scope.api.syncVideoAutoProgressFromStorage("{}");
      } else {
        await scope.api.setCurrentVideoAutoProgressDisabled(true);
        if (mode === "resume") await scope.api.setCurrentVideoAutoProgressDisabled(false);
      }
      gate.resolve(true);
      await check;
      assert.deepEqual(patches, []);
      await scope.api.toggleEpisode(1001, false);
      assert.deepEqual(patches, [2], "manual toggles are independent of tracking");
    }
  });

  test(label + ": a pending automatic retry cannot supersede a manual verification or follow a stale subject", async () => {
    for (const change of ["manual", "route", "token", "deleted", "paused"]) {
      const gate = deferred();
      const entered = deferred();
      let reads = 0;
      const patches = [];
      const scope = progressSandbox(source, extension, {
        getCurrentUsername: async () => "account_A", requestBangumiFirstPartyDelete: async () => {},
        getCurrentNormalEpisode: () => scope.state.episodes[0],
        readValueFresh: async () => "TOKEN_A",
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        bgmRequestPagedData: async () => {
          if (++reads === 1) { entered.resolve(); return gate.promise; }
          return { data: [] };
        },
        bgmRequest: async (_path, { body }) => patches.push(body.type),
      }, ["deleteCollection"]);
      scope.api.getCollectionWriteState(101).unverifiedEpisodes = new Map([[1001, 2]]);
      const retry = scope.api.checkAutoWatchProgress();
      await entered.promise;
      if (change === "manual") await scope.api.saveProgressFromInput();
      else if (change === "deleted") await scope.api.deleteCollection(101);
      else if (change === "paused") scope.isCurrentVideoAutoProgressDisabled = () => true;
      else changeContext(scope, change);
      gate.resolve({ data: [] });
      await retry;
      assert.deepEqual(patches, change === "manual" ? [2] : [], change);
      assert.equal(reads, change === "manual" ? 2 : 1);
      assert.equal(Object.keys(scope.state.syncHistory).length, change === "manual" ? 1 : 0);
    }
  });

  test(label + ": a full refresh acknowledges only matching writes and records confirmed history once", async () => {
    let histories = 0;
    const scope = bundleSandbox(source, extension, {
      writeJsonValueAsync: async () => { histories++; },
      bgmRequestPagedData: async path => ({ data: path.startsWith("/v0/episodes?") ? scope.state.episodes
        : [{ episode: { id: 1001 }, type: 2 }, { episode: { id: 1002 }, type: 2 }] }),
    }, ["recordEpisodeSync", "pruneSyncHistory"]);
    const writes = scope.api.getCollectionWriteState(101);
    writes.unverifiedEpisodes = new Map([[1001, 2], [1002, 0]]);
    await scope.api.loadSubjectBundle();
    await scope.api.loadSubjectBundle();
    assert.deepEqual([...writes.unverifiedEpisodes], [[1002, 0]]);
    assert.deepEqual(Object.keys(scope.state.syncHistory), ["101_1"]);
    assert.equal(histories, 1);
  });

  test(label + ": editor readback acknowledges a lost episode reply before the next progress target", async () => {
    for (const mode of ["mark", "undo", "mismatch", "unavailable"]) {
      const undo = mode !== "mark", patches = [];
      let reads = 0;
      const watched = [{ episode: { id: 1001 }, type: 2 }];
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => ({ value: undo ? "0" : "1" }) },
        bgmRequest: async (path, { method, body }) => {
          if (method !== "PATCH") return { type: 3, comment: "new" };
          if (body.episode_id) patches.push([Array.from(body.episode_id), body.type]);
          const lost = body.episode_id && patches.length === 1;
          const result = lost ? Promise.reject(Object.assign(new Error("lost"), { transportKind: "ipc" })) : Promise.resolve();
          return scope.api.trackCollectionWrite(result, 101, scope.state.accountVersion);
        },
        bgmRequestPagedData: async () => {
          // A later replica can still show the state before the toggle.
          if (++reads > 1) return { data: undo ? watched : [] };
          if (mode === "unavailable") return { data: [], notFound: true };
          if (mode === "mismatch") return { data: [{ episode: { id: 1001 }, type: 1 }] };
          return { data: undo ? [] : watched };
        },
      }, ["refreshCollectionAfterSave"], true);
      if (undo) scope.state.episodeCollections = watched;
      await assert.rejects(scope.api.toggleEpisode(1001, undo), /lost/);
      const edit = scope.api.captureCollectionOperationContext();
      await scope.api.writeCollectionEdit(edit, { comment: "new" }, "saving");
      await scope.api.refreshCollectionAfterSave(edit);
      const pending = scope.api.getCollectionWriteState(101).unverifiedEpisodes;
      if (mode === "mark" || mode === "undo") {
        await scope.api.saveProgressFromInput();
        assert.deepEqual(patches, [[[1001], undo ? 0 : 2]], mode);
        assert.equal(reads, 1);
        assert.equal(pending.size, 0);
      } else assert.equal(pending.get(1001), 0, mode);
      assert.deepEqual(Object.keys(scope.state.syncHistory), undo ? [] : ["101_1"]);
    }
  });

  test(label + ": immediate verification after a lost episode reply records only newly confirmed watches", async () => {
    const scope = progressSandbox(source, extension, {
      createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
      bgmRequest: async () => { throw Object.assign(new Error("lost"), { transportKind: "ipc" }); },
      bgmRequestPagedData: async () => ({ data: [{ episode: { id: 1001 }, type: 2 }] }),
    });
    await scope.api.saveProgressFromInput();
    assert.match(scope.state.message, /进度已提交/);
    assert.equal(scope.state.syncHistory["101_1"].episodeId, 1001);
    assert.equal(scope.api.getCollectionWriteState(101).unverifiedEpisodes.size, 0);
  });

  test(label + ": a lost reset needs the exact status of the submitted IDs, including on later pages", async () => {
    for (const status of [1, 3, 0, null]) {
      const patches = [];
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => ({ value: "0" }) },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        bgmRequest: async (path, options) => {
          if (options.method === "PATCH") {
            patches.push([Array.from(options.body.episode_id), options.body.type]);
            throw Object.assign(new Error("reply lost"), { transportKind: "ipc" });
          }
          const offset = Number(new URL(path, "https://api.bgm.tv").searchParams.get("offset"));
          const data = [{ episode: { id: 1002, type: 0 }, type: 1 }];
          if (status !== null) data.push({ episode: { id: 1001, type: 0 }, type: status });
          return { total: data.length, offset, limit: 1, data: data.slice(offset, offset + 1) };
        },
      }, ["appendQuery", "bgmRequestPagedData", "readEpisodePages", "isEpisodePage"]);
      scope.state.episodeCollections = scope.state.episodes.map((episode, index) => ({ episode, type: index ? 1 : 2 }));
      const save = scope.api.saveProgressFromInput();
      const writes = scope.api.getCollectionWriteState(101);
      if (status === 0 || status === null) {
        await save;
        assert.match(scope.state.message, /已提交/);
        assert.equal(writes.unverifiedEpisodes.size, 0);
      } else {
        await assert.rejects(save, /reply lost/);
        assert.doesNotMatch(scope.state.message, /已提交|已经是/);
        assert.equal(writes.unverifiedEpisodes.get(1001), 0);
        assert.equal(scope.timers.length, 0);
      }
      assert.deepEqual(patches, [[[1001], 0]]);
      assert.equal(scope.api.getEpisodeCollectionType(1001), status ?? 0);
      assert.equal(scope.api.getEpisodeCollectionType(1002), 1);
      assert.equal(scope.state.manualProgressWrites.size, 0);
    }
  });

  test(label + ": verification owns the manual queue and cannot be silently superseded by automatic progress", async () => {
    const gate = deferred();
    const patches = [];
    const scope = progressSandbox(source, extension, {
      getCurrentNormalEpisode: () => scope.state.episodes[1],
      createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
      bgmRequestPagedData: () => gate.promise,
      bgmRequest: async (_path, { body }) => patches.push([...body.episode_id]),
    });
    scope.api.getCollectionWriteState(101).unverifiedEpisodes = new Map([[1001, 0]]);
    const manual = scope.api.saveProgressFromInput();
    assert.equal(scope.state.busy, true);
    assert.match(scope.state.message, /正在核对/);
    await scope.api.checkAutoWatchProgress();
    assert.deepEqual(patches, []);
    gate.resolve({ data: [] });
    await manual;
    assert.deepEqual(patches, [[1001]]);
    assert.equal(scope.state.busy, false);
    assert.equal(scope.state.manualProgressWrites.size, 0);
    await scope.api.checkAutoWatchProgress();
    assert.deepEqual(patches, [[1001], [1002]]);
  });

  test(label + ": a rejected undo stays rejected even if the previous lost write still has a stale read", async () => {
    const scope = progressSandbox(source, extension, {
      document: { querySelector: () => ({ value: "0" }) },
      createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
      bgmRequestPagedData: async () => ({ data: [] }),
      bgmRequest: async () => { throw Object.assign(new Error("denied"), { status: 403 }); },
    });
    scope.api.getCollectionWriteState(101).unverifiedEpisodes = new Map([[1001, 2]]);
    await assert.rejects(scope.api.saveProgressFromInput(), /denied/);
    assert.doesNotMatch(scope.state.message, /已提交|已经是/);
    assert.equal(scope.state.busy, false);
  });

  function progressLocks() {
    const held = new Set();
    return {
      held,
      async request(name, options, callback) {
        const mode = options.mode || "exclusive";
        const prior = [...held].filter(lock => lock.name === name && (mode === "exclusive" || lock.mode === "exclusive"));
        if (options.ifAvailable && prior.length) return callback(null);
        const lock = { name, mode, ...deferred() };
        held.add(lock);
        try {
          if (prior.length) await Promise.all(prior.map(item => item.promise));
          return await (callback || options)(lock);
        } finally {
          held.delete(lock);
          lock.resolve();
        }
      },
    };
  }

  test(label + ": a second tab's count waits for earlier clicks and automatic PATCHes, not their refresh or cleanup", async () => {
    for (const mode of ["mark", "undo", "automatic", "reset", "rejected"]) {
      const automatic = mode === "automatic" || mode === "reset";
      const remote = new Set(mode === "undo" || mode === "reset" ? [1001] : []);
      const target = mode === "undo" ? 2 : mode === "reset" ? 0 : 1;
      const sent = deferred(), patch = deferred(), cleanup = deferred();
      const events = [], locks = progressLocks();
      const tab = first => progressSandbox(source, extension, {
        navigator: { locks }, document: { querySelector: () => ({ value: String(target) }) },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        getCurrentNormalEpisode: () => a.state.episodes[1],
        loadSubjectBundle: () => cleanup.promise, clearCurrentCollectionSegmentProgress: () => cleanup.promise,
        bgmRequestPagedData: async () => {
          events.push("read");
          return { data: [...remote].map(id => ({ episode: { id }, type: 2 })) };
        },
        bgmRequest: async (_path, { body }) => {
          events.push([Array.from(body.episode_id), body.type]);
          if (first) {
            sent.resolve();
            await patch.promise;
            if (mode === "rejected") throw Object.assign(new Error("rejected"), { status: 403 });
          }
          for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
        },
      });
      const a = tab(true), b = tab(false);
      for (const id of remote) for (const scope of [a, b]) scope.api.applySingleEpisodeProgress(id, 2);
      const earlier = automatic ? a.api.checkAutoWatchProgress()
        : a.api.toggleEpisode(mode === "undo" ? 1001 : 1002, mode === "undo");
      const first = mode === "rejected" ? assert.rejects(earlier, /rejected/) : earlier;
      await sent.promise;
      const last = b.api.saveProgressFromInput();
      await new Promise(setImmediate);
      assert.equal(events.length, 1, mode);
      patch.resolve();
      await last;
      assert.equal(locks.held.size, 0, mode);
      cleanup.resolve();
      await first;
      assert.equal(events[1], "read");
      assert.deepEqual([...remote].sort(), [1001, 1002].slice(0, target), mode);
      for (const id of [1001, 1002]) assert.equal(b.api.getEpisodeCollectionType(id), remote.has(id) ? 2 : 0);
      assert.equal(b.state.busy, false);
    }
  });

  test(label + ": opposing clicks on one episode are ordered across tabs while other episodes can run independently", async () => {
    for (const mode of ["watch", "undo", "automatic", "independent"]) {
      const locks = progressLocks(), sent = deferred(), gate = deferred();
      const watched = new Set(mode === "undo" ? [1001] : []);
      const calls = [];
      const makeTab = first => progressSandbox(source, extension, {
        navigator: { locks },
        getCurrentNormalEpisode: () => a.state.episodes[0],
        bgmRequest: async (_path, { body }) => {
          const id = body.episode_id[0];
          calls.push([id, body.type]);
          if (first) {
            sent.resolve();
            await gate.promise;
          }
          if (body.type === 2) watched.add(id);
          else watched.delete(id);
        },
      });
      const a = makeTab(true), b = makeTab(false);
      if (mode === "undo") a.api.applySingleEpisodeProgress(1001, 2);
      else if (mode !== "independent") b.api.applySingleEpisodeProgress(1001, 2);
      const first = mode === "automatic" ? a.api.checkAutoWatchProgress() : a.api.toggleEpisode(1001, mode === "undo");
      await sent.promise;
      const next = mode === "independent" ? b.api.toggleEpisode(1002, false) : b.api.toggleEpisode(1001, mode !== "undo");
      await new Promise(setImmediate);
      const early = calls.length;
      gate.resolve();
      await Promise.all([first, next]);
      assert.equal(early, mode === "independent" ? 2 : 1, mode);
      assert.deepEqual([...watched].sort(), mode === "independent" ? [1001, 1002] : mode === "undo" ? [1001] : [], mode);
      assert.equal(locks.held.size, 0);
    }
  });

  test(label + ": a saved count covers recent changes even after another header or a cold start", async () => {
    for (const mode of ["mixed", "other series", "other account", "other account fresh", "cold",
      "cold mixed", "recheck", "rewatch", "unrelated", "expired", "known", "older read", "older undo"]) {
      const mixed = mode.includes("mixed"), cold = mode.startsWith("cold");
      const initial = mixed ? [1002] : ["recheck", "rewatch", "older undo"].includes(mode) ? [1001] : [];
      const remote = new Set(initial), locks = progressLocks(), patches = [];
      let now = 1000000, stored = "", reads = 0;
      const tab = (name, target, rows = initial) => {
        const scope = progressSandbox(source, extension, {
          navigator: { locks }, BINDINGS_LOCK_NAME: "storage", Date: { now: () => now },
          window: { setTimeout: noop, addEventListener: noop },
          document: { addEventListener: noop, querySelector: () => ({ value: String(target) }) },
          readValue: () => stored,
          readValueFresh: async key => key === scope.STORAGE.episodeChange ? stored : scope.state.token,
          writeValueAsync: async (_key, value) => { stored = value; },
          createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
          bgmRequestPagedData: async () => {
            reads++;
            const ids = mode.endsWith("fresh") ? [...remote] : initial;
            return { data: ids.map(id => ({ episode: { id }, type: 2 })) };
          },
          bgmRequest: async (_path, { body }) => {
            if (name === "second") patches.push([Array.from(body.episode_id), body.type]);
            for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
          },
        }, ["bindPlaybackReturn", "bindEpisodeProgressChanges", "withBindingsLock"]);
        scope.state.accountVersion = 1;
        scope.api.bindPlaybackReturn(noop);
        for (const id of rows) scope.api.applySingleEpisodeProgress(id, 2);
        return scope;
      };
      const first = tab("first", 1);
      const count = ["recheck", "rewatch", "known", "older undo"].includes(mode) ? 1 : 0;
      const older = mode.startsWith("older");
      let second = cold || mode === "known" || older ? null : tab("second", count);
      if (mode === "recheck" || mode === "rewatch" || mode === "older undo") {
        await first.api.toggleEpisode(1001, true);
        if (mode === "rewatch") await first.api.toggleEpisode(1001, false);
      } else if (mode === "other series") await first.api.toggleEpisode(1001, false);
      else if (!["unrelated", "expired"].includes(mode)) await first.api.saveProgressFromInput();
      if (mode === "expired") {
        await first.state.notifyEpisodeChange(first.api.captureCollectionOperationContext(), [1001], 2);
        now += 300001;
      }
      // First GET agrees with a completed write. A later verification
      // against another replica can still show the pre-write count.
      if (older) second = tab("second", count, [...remote]);
      if (!["mixed", "cold", "known"].includes(mode)) {
        const other = tab("other", 1);
        if (mode === "other series" || older) other.state.subjectId = 202;
        else other.state.accountId = 88;
        await other.state.notifyEpisodeChange(other.api.captureCollectionOperationContext(), [1001], 2);
      }
      second ??= tab("second", count, mode === "known" ? [1001] : initial);
      reads = 0;
      await second.api.saveProgressFromInput();
      assert.deepEqual([...remote].sort(), count ? [1001] : [], mode);
      const changed = !["known", "unrelated", "expired", "rewatch"].includes(mode);
      assert.equal(patches.length, Number(changed), mode);
      if (["known", "unrelated", "expired"].includes(mode)) assert.equal(reads, 0, mode);
      await new Promise(setImmediate); // allow the separate sync-history update to finish
      assert.equal(locks.held.size, 0, mode);
    }
  });

  test(label + ": a lost single or failed batch verification cannot hide a change from a new tab", async () => {
    for (const mode of ["mark", "undo", "automatic", "batch", "batch reset", "fresh", "other account", "expired", "denied",
      "single waiting", "undo waiting", "automatic waiting", "batch waiting", "batch cancelled"]) {
      const undo = mode.startsWith("undo") || mode === "batch reset";
      const waiting = mode.endsWith("waiting");
      const asked = deferred(), choice = deferred();
      const original = undo ? [1001] : [];
      const remote = new Set(original), locks = progressLocks(), sent = [];
      let stored = "", reads = 0, clock = 10000000;
      const tab = first => {
        const value = first ? undo ? "0" : "1" : undo || mode === "fresh" ? "1" : "0";
        const scope = progressSandbox(source, extension, {
          navigator: { locks }, BINDINGS_LOCK_NAME: "storage", Date: { now: () => clock },
          document: { addEventListener: noop, querySelector: () => ({ value }) },
          window: { addEventListener: noop, setTimeout: noop },
          createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop, handleAutoWatchSyncFailure: noop,
          readValue: () => stored,
          readValueFresh: async key => key === scope.STORAGE.episodeChange ? stored : scope.state.token,
          writeValueAsync: async (_key, value) => { stored = value; },
          bgmRequestPagedData: async () => {
            if (first) throw new Error("verification unavailable");
            reads++;
            const ids = mode === "fresh" ? [...remote] : original;
            return { data: ids.map(id => ({ episode: { id }, type: 2 })) };
          },
          bgmRequest: async (_path, { body, withoutProgressLock }) => {
            if (first && mode === "denied") throw Object.assign(new Error("denied"), { status: 403 });
            if (!first) sent.push([Array.from(body.episode_id), body.type]);
            for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
            if (first && (waiting || mode === "batch cancelled")) {
              await withoutProgressLock(() => {
                asked.resolve();
                return waiting ? choice.promise : Promise.resolve("cancel");
              });
            }
            if (first) throw Object.assign(new Error("lost"), { writeUncertain: true });
          },
        }, ["bindPlaybackReturn", "bindEpisodeProgressChanges", "withBindingsLock"]);
        scope.state.accountVersion = 1;
        if (!first && mode === "other account") scope.state.accountId = 88;
        scope.getCurrentNormalEpisode = () => scope.state.episodes[0];
        scope.api.bindPlaybackReturn(noop);
        for (const id of original) scope.api.applySingleEpisodeProgress(id, 2);
        return scope;
      };
      const a = tab(true);
      const saving = mode.startsWith("automatic") ? a.api.checkAutoWatchProgress()
        : mode.startsWith("batch") ? assert.rejects(a.api.saveProgressFromInput(), /lost|取消/)
          : assert.rejects(a.api.toggleEpisode(1001, undo), /lost|denied/);
      if (waiting) await asked.promise;
      else await saving;
      assert.equal(a.api.getEpisodeCollectionType(1001), undo ? 2 : 0, mode);
      assert.equal(Object.keys(a.state.syncHistory).length, 0, mode);
      if (mode === "expired") clock += 300001;
      const b = tab(false);
      await b.api.saveProgressFromInput();
      if (waiting) {
        const latest = stored;
        choice.resolve("cancel");
        await saving;
        assert.equal(stored, latest, "a late cancellation cannot replace the new tab's confirmation");
      }
      const ignored = ["other account", "expired", "denied"].includes(mode);
      assert.equal(reads, ignored ? 0 : 1, mode);
      assert.deepEqual(sent, ignored || mode === "fresh" ? [] : [[[1001], undo ? 2 : 0]], mode);
      if (!ignored) assert.deepEqual([...remote], mode === "fresh" ? [1001] : original, mode);
    }
  });

  test(label + ": a batch after another tab's PATCH cannot skip an undo or mark on a lagging replica", async () => {
    for (const mode of ["reset", "undo", "mixed", "rejected reset", "repeated", "other account"]) {
      const undo = mode === "undo", repeated = mode === "repeated";
      const initial = undo ? [1001] : [];
      const remote = new Set(initial), listeners = [], sent = [];
      let cleaned = 0;
      const tab = first => {
        const scope = progressSandbox(source, extension, {
          document: { querySelector: () => ({ value: first || repeated || undo ? "2" : mode === "mixed" ? "1" : "0" }) },
          createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
          clearCollectionSegmentProgressForSubject: async () => { cleaned++; },
          writeValueAsync: async (_key, value) => { for (const notify of listeners) notify(value); },
          bgmRequestPagedData: async () => ({
            data: (repeated ? [...remote] : initial).map(id => ({ episode: { id }, type: 2 })),
          }),
          bgmRequest: async (_path, { body }) => {
            sent.push([Array.from(body.episode_id), body.type]);
            if (!first && mode === "rejected reset" && sent.length === 2) {
              throw Object.assign(new Error("denied"), { status: 403 });
            }
            for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
          },
        }, ["bindEpisodeProgressChanges"]);
        scope.state.accountId = !first && mode === "other account" ? 88 : 77;
        scope.window.addEventListener = noop;
        listeners.push(scope.api.bindEpisodeProgressChanges());
        for (const id of initial) scope.api.applySingleEpisodeProgress(id, 2);
        return scope;
      };
      const a = tab(true), b = tab(false);
      if (undo) await a.api.toggleEpisode(1001, true);
      else await a.api.saveProgressFromInput();
      assert.equal(b.api.getEpisodeCollectionType(1001), undo ? 2 : 0);
      if (mode === "rejected reset") {
        await assert.rejects(b.api.saveProgressFromInput(), /denied/);
        assert.equal(cleaned, 0);
      }
      await b.api.saveProgressFromInput();
      if (mode === "other account" || repeated) assert.equal(sent.length, 1, mode);
      const expected = mode === "other account" || repeated || undo ? [1001, 1002] : mode === "mixed" ? [1001] : [];
      assert.deepEqual([...remote].sort(), expected, mode);
      assert.equal(cleaned, Number(!repeated && !undo && mode !== "mixed"), mode);
    }
  });

  test(label + ": only recent, unsuperseded cross-tab writes can contradict an empty progress check", async () => {
    for (const mode of ["fresh", "expired", "newer reset", "other status", "local undo"]) {
      let clock = 100000, focus;
      const patches = [];
      const scope = progressSandbox(source, extension, {
        Date: { now: () => clock },
        document: { querySelector: () => ({ value: "0" }) },
        window: { addEventListener: (_name, callback) => { focus = callback; }, setTimeout: noop },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        clearCollectionSegmentProgressForSubject: async () => {}, writeValueAsync: async () => {},
        bgmRequestPagedData: async () => ({ data: mode === "other status" ? [{ episode: { id: 1001 }, type: 1 }] : [] }),
        bgmRequest: async (_path, { body }) => { patches.push([Array.from(body.episode_id), body.type]); },
      }, ["bindEpisodeProgressChanges"]);
      scope.state.accountId = 77;
      const receive = scope.api.bindEpisodeProgressChanges();
      receive("101|a|1|77|1001|2");
      if (mode === "newer reset") receive("101|a|2|77|1001|0");
      if (mode === "local undo") await scope.api.toggleEpisode(1001, true);
      clock += mode === "expired" ? 300001 : 500;
      focus();
      await scope.api.saveProgressFromInput();
      assert.deepEqual(patches, ["fresh", "local undo"].includes(mode) ? [[[1001], 0]] : [], mode);
    }
  });

  test(label + ": a waiting shared lock cannot reserve a transport, deadlock a reset or outlive its episode", async () => {
    for (const mode of ["reset", "pause", "route", "token", "removed", "click first", "playback first"]) {
      const locks = progressLocks(), gate = deferred(), video = { duration: 100, currentTime: 79 };
      const held = locks.request("biligumi-connector-progress-v1:101", () => gate.promise);
      const patches = [];
      const scope = progressSandbox(source, extension, {
        navigator: { locks }, document: { querySelector: () => ({ value: "0" }) },
        getCurrentNormalEpisode: () => scope.state.episodes[0],
        getActiveVideoElement: () => video, AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: 300,
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        bgmRequestPagedData: async () => ({ data: [] }),
        bgmRequest: async (_path, { body }) => patches.push(body),
      }, ["updateAutoWatchJumpState", "isNaturalAutoWatchTimeAdvance"]);
      await scope.api.checkAutoWatchProgress();
      const reset = mode === "reset" ? scope.api.saveProgressFromInput() : null;
      await new Promise(setImmediate);
      video.currentTime = 81;
      const mark = ["reset", "pause", "playback first"].includes(mode) ? scope.api.checkAutoWatchProgress()
        : scope.api.toggleEpisode(1001, false);
      await new Promise(setImmediate);
      const overlap = mode === "click first" ? scope.api.checkAutoWatchProgress()
        : mode === "playback first" ? scope.api.toggleEpisode(1001, false) : null;
      await new Promise(setImmediate);
      assert.equal([...locks.held].at(-1).mode, "shared");
      assert.equal(!!scope.state.autoEpisodeSyncing?.writing, false);
      assert.equal(scope.api.getCollectionWriteState(101).count, 0);
      if (mode === "token" || mode === "route") changeContext(scope, mode);
      if (mode === "pause") scope.isCurrentVideoAutoProgressDisabled = () => true;
      if (mode === "removed") scope.state.episodes.shift();
      gate.resolve();
      await Promise.all([held, reset, overlap, mode === "removed" ? assert.rejects(mark, /章节列表已变化/) : mark]);
      assert.deepEqual(patches.map(body => [Array.from(body.episode_id), body.type]), overlap ? [[[1001], 2]] : [], mode);
      assert.equal(locks.held.size, 0);
      assert.equal(scope.state.manualProgressWrites.size, 0);
    }
  });

  test(label + ": a relay choice and a later local batch do not hold progress locks against each other", async () => {
    for (const automatic of [true, false]) {
      const locks = progressLocks(), asked = deferred(), choice = deferred(), attempts = [];
      let watched = false;
      const scope = progressSandbox(source, extension, {
        navigator: { locks }, document: { querySelector: () => ({ value: "0" }) },
        API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: {}, getCurrentRouteSelectionKey: () => "page-A",
        getCurrentNormalEpisode: () => scope.state.episodes[0],
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        requestBgmApiFallbackChoice: () => { asked.resolve(); return choice.promise; },
        bgmRequestWithRetry: async (_method, _url, data) => {
          attempts.push([...locks.held].map(lock => lock.mode));
          if (attempts.length === 1) throw Object.assign(new Error("lost"), { isTransportFailure: true, transportKind: "connection" });
          watched = JSON.parse(data).type === 2;
        },
        bgmRequestPagedData: async () => ({ data: watched ? [{ episode: { id: 1001 }, type: 2 }] : [] }),
      }, ["bgmRequest", "beginCollectionWrite", "buildBgmApiUrl", "isRelayEligibleTransportError", "isBgmApiRelayScopeActive",
        "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent", "applyBgmApiRequestScope"]);
      const mark = automatic ? scope.api.checkAutoWatchProgress() : scope.api.toggleEpisode(1001, false);
      await asked.promise;
      scope.api.getCollectionWriteState(101).progressStale = {};
      const reset = scope.api.saveProgressFromInput();
      await new Promise(setImmediate);
      assert.equal(locks.held.size, 0);
      choice.resolve("official");
      await Promise.all([mark, reset]);
      assert.deepEqual(attempts, [["shared", "exclusive"], ["shared", "exclusive"], ["exclusive"]]);
      assert.equal(watched, false);
      assert.equal(locks.held.size, 0);
      assert.equal(scope.state.manualProgressWrites.size, 0);
    }
  });

  test(label + ": late episode replies after an account switch require the original account to verify its progress", async () => {
    for (const mode of ["overlap", "reset", "lost", "denied", "other", "renewed", "logout", "unfocused", "return later",
      "before deletion", "after deletion", "storage failure"]) {
      const locks = progressLocks(), gate = deferred(), sent = [], reads = [];
      const reset = mode === "reset", overlap = mode === "overlap", original = reset ? [1001] : [];
      const remote = new Map([[77, new Set(original)], [88, new Set()]]);
      const removal = "101|peer|1|77||deleted||||" + JSON.stringify([["peer:1", 77, 101, Date.now()]]);
      let signal = mode === "after deletion" ? removal : "", target = reset ? "0" : "1";
      const scope = progressSandbox(source, extension, {
        navigator: { locks }, BINDINGS_LOCK_NAME: "storage", window: { addEventListener: noop, setTimeout: fn => scope.timers.push(fn) },
        document: { addEventListener: noop, hasFocus: () => mode !== "unfocused", querySelector: () => ({ value: target }) },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        getCurrentNormalEpisode: () => scope.state.episodes[1],
        readValue: () => signal,
        readValueFresh: async key => key === scope.STORAGE.episodeChange ? signal : scope.state.token,
        writeValueAsync: async (_key, value) => {
          if (mode === "storage failure") throw new Error("storage failed");
          signal = value;
        },
        bgmRequestPagedData: async (_path, { authToken }) => {
          reads.push(authToken);
          return { data: Array.from(remote.get(scope.state.accountId), id => ({ episode: { id }, type: 2 })) };
        },
        bgmRequest: (_path, { authToken, body }) => {
          const account = scope.state.accountId;
          sent.push([authToken, Array.from(body.episode_id), body.type]);
          return scope.api.trackCollectionWrite(gate.promise.then(() => {
            if (mode === "denied" && sent.length === 1) throw Object.assign(new Error("denied"), { status: 403 });
            if (mode !== "before deletion") for (const id of body.episode_id) {
              if (body.type === 2) remote.get(account).add(id);
              else remote.get(account).delete(id);
            }
            if (mode === "lost" && sent.length === 1) throw Object.assign(new Error("lost"), { writeUncertain: true });
          }), 101, scope.state.accountVersion);
        },
      }, ["bindPlaybackReturn", "bindEpisodeProgressChanges", "withBindingsLock"]);
      const { state, api } = scope;
      state.accountVersion = 1;
      api.bindPlaybackReturn(noop);
      if (reset) api.applySingleEpisodeProgress(1001, 2);
      const click = reset ? api.saveProgressFromInput() : api.toggleEpisode(1001, false);
      const playback = overlap && api.checkAutoWatchProgress();
      await new Promise(setImmediate);
      assert.equal(sent.length, overlap ? 2 : 1, mode);
      api.setAccessTokenState(mode === "logout" ? "" : "TOKEN_B");
      if (mode === "before deletion") signal = removal;
      const onB = mode === "other" || mode === "return later";
      if (!onB && mode !== "logout") api.setAccessTokenState(mode === "renewed" ? "TOKEN_A2" : "TOKEN_A");
      if (state.token) {
        Object.assign(state, { accountId: onB ? 88 : 77, collection: { type: 3 }, collectionStatusKnown: true });
        if (reset) api.applySingleEpisodeProgress(1001, 2);
      }
      gate.resolve();
      await Promise.all([click, playback]);
      assert.equal(api.getEpisodeCollectionType(1001), reset ? 2 : 0, "no direct application of an old response");
      assert.equal(api.getEpisodeCollectionType(1002), 0, mode);
      assert.deepEqual(Object.keys(state.syncHistory), [], mode);
      if (mode === "before deletion") assert.equal(signal, removal);
      else if (mode !== "denied" && mode !== "storage failure") assert.equal(signal.split("|")[3], "77", mode);
      for (const timer of scope.timers.splice(0)) await timer();
      const recheck = !onB && !["logout", "before deletion", "denied", "unfocused"].includes(mode);
      assert.deepEqual(reads, recheck ? [state.token] : [], mode);
      assert.equal(api.getEpisodeCollectionType(1001), recheck && !reset ? 2 : 0, mode);
      assert.equal(api.getEpisodeCollectionType(1002), overlap ? 2 : 0, mode);
      if (!state.token) continue;
      // Even a later login with a stale initial GET must see the receipt
      // before deciding that an explicit zero needs no PATCH.
      if (mode === "return later") {
        api.setAccessTokenState("TOKEN_A");
        Object.assign(state, { accountId: 77, collection: { type: 3 }, collectionStatusKnown: true });
      }
      target = mode === "other" || reset ? "1" : "0";
      await api.saveProgressFromInput();
      assert.deepEqual([...remote.get(state.accountId)], target === "1" ? [1001] : [], mode);
      if (mode === "other") {
        assert.deepEqual(sent[1], ["TOKEN_B", [1001], 2]);
        assert.deepEqual([...remote.get(77)], [1001]);
      }
      await new Promise(setImmediate);
      assert.equal(locks.held.size, 0, mode);
    }
  });

  test(label + ": a missed logout and same-token login cannot authorize a pending PATCH or its replay", async () => {
    for (const mode of ["same", "restored", "legacy", "legacy writer", "initial read error", "failed read", "relay", "relay restored", "relay failed read"]) {
      const locks = progressLocks(), waiting = deferred(), release = deferred();
      const requests = [], store = new Map();
      const replay = mode.startsWith("relay");
      let unreadable = false;
      const get = (key, fallback) => {
        if (unreadable && key === scope.STORAGE.tokenRevision) throw new Error("storage failed");
        return store.get(key) ?? fallback;
      };
      const scope = progressSandbox(source, extension, {
        URL, navigator: { locks }, BINDINGS_LOCK_NAME: "storage", REQUEST_MAX_RETRIES: 0,
        API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: {}, bgmApiRetryRequests: new Map(),
        document: { addEventListener: noop, querySelector: () => ({ value: "1" }) },
        window: { addEventListener: noop, setTimeout: noop }, getCurrentRouteSelectionKey: () => "page-A",
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop, bgmRequestPagedData: async () => ({ data: [] }),
        GM_getValue: get, GM_getValueFresh: async (key, fallback) => get(key, fallback),
        syncApiRelayAutoFallbackFromStorage: noop, syncVideoAutoProgressFromStorage: noop, invalidateVideoPauseChange: noop,
        syncOpedSkipFromStorage: noop, syncAutoWatchThresholdsFromStorage: noop,
        writeValueAsync: async (key, value) => { store.set(key, value); },
        syncAccessTokenFromStorage: (token, interrupted) => scope.api.setAccessTokenState(token, interrupted),
        requestBgmApiFallbackChoice: () => { waiting.resolve(); return release.promise; },
        bgmRequestOnce: async method => {
          requests.push(method);
          if (replay && requests.length === 1) throw Object.assign(new Error("lost"), { isTransportFailure: true, transportKind: "connection" });
          if (method === "GET") return { data: [], total: 0, limit: 200, offset: 0 };
          return null;
        },
      }, ["readValue", "readValueFresh", "bindCurrentBindingChanges", "bindPlaybackReturn", "bindEpisodeProgressChanges",
        "bindAccessTokenChanges", ...(extension ? ["bindStorageMirrorUpdates", "beginStorageCacheUpdate"] : []),
        "withBindingsLock", "bgmRequestWithRetry", "assertBgmReplayAllowed", "isRetryableApiError", "verifyTimedOutCollectionWrite",
        "readEpisodePages", "isEpisodePage", "bgmRequest", "beginCollectionWrite", "buildBgmApiUrl", "isRelayEligibleTransportError",
        "isBgmApiRelayScopeActive", "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent", "applyBgmApiRequestScope"]);
      const { token, tokenRevision } = scope.STORAGE;
      store.set(token, scope.state.token);
      if (mode !== "legacy") store.set(tokenRevision, "prior");
      unreadable = mode === "initial read error";
      Object.assign(scope.state, { accountVersion: 1, tokenRevision: scope.api.readValue(tokenRevision, "", "?") });
      unreadable = false;
      const notify = observeAccount(scope, extension);
      const current = scope.state.checkProgressBinding;
      scope.api.bindCurrentBindingChanges();
      scope.state.checkProgressBinding = current;
      scope.api.bindPlaybackReturn(noop);
      const held = replay ? null : locks.request("biligumi-connector-progress-v1:101", () => {
        waiting.resolve();
        return release.promise;
      });
      const pending = replay ? scope.api.toggleEpisode(1001, false) : scope.api.saveProgressFromInput();
      assert.equal(await Promise.race([waiting.promise.then(() => true), pending.then(() => false)]), true);
      await new Promise(setImmediate);
      unreadable = mode.endsWith("failed read");
      if (mode === "legacy writer") {
        if (!extension) {
          // Failed GM saves roll the tag back without a token event.
          notify(undefined, undefined, "local", { oldValue: "prior", newValue: "failed" });
          notify(undefined, undefined, "local", { oldValue: "failed", newValue: "prior" });
        }
        // An older tab switches away and back without updating the tag.
        notify(scope.state.token, "B");
        notify("B", scope.state.token);
        await new Promise(setImmediate);
        assert.equal(scope.state.accountVersion, 2, mode);
      }
      if (mode.endsWith("restored") || mode === "legacy") {
        // A different page saved and cleared its token before either
        // listener ran. Only the new session tag distinguishes this login.
        store.set(tokenRevision, "replacement");
      }
      release.resolve("official");
      await held;
      if (unreadable) await pending.catch(error => assert.match(error.message, /storage failed|存储|无法确认|已结束/));
      else await pending;
      const expected = mode === "same" ? ["PATCH"] : mode === "relay" ? ["PATCH", "GET", "PATCH"] : replay ? ["PATCH"] : [];
      assert.deepEqual(requests, expected, mode);
      if (mode === "initial read error" || unreadable) {
        unreadable = false;
        assert.equal(await scope.state.confirmCurrentSession(), true, "a healthy read restores normal checks");
        assert.equal(scope.state.tokenRevision, "prior");
        assert.deepEqual(requests, expected, "recovery must not replay the canceled request");
      }
      if (store.get(tokenRevision) === "replacement") {
        assert.equal(scope.state.accountVersion, 2, mode);
        const context = scope.api.captureCollectionOperationContext();
        notify(scope.state.token, "", "local", { oldValue: mode === "legacy" ? undefined : "prior", newValue: "cleared" });
        notify("", scope.state.token, "local", { oldValue: "cleared", newValue: "replacement" });
        await new Promise(setImmediate);
        assert.equal(scope.state.accountVersion, 2, "a delayed notification cannot interrupt this new login");
        assert.equal(scope.api.isCollectionOperationContextCurrent(context), true);
      }
    }
  });

  test(label + ": a later action in another tab can retire a single waiting for the relay decision", async () => {
    for (const mode of ["undo", "unchanged reset", "different episode", "different account", "without locks",
      "stored undo", "stored other episode", "stored other account", "stored other subject", "stored unchanged",
      "failed notification", "failed notification then reset", "unknown account", "legacy overwrite"]) {
      const locks = progressLocks(), entered = deferred(), choice = deferred();
      const pendingSignals = [];
      let attempts = 0;
      let stored = "101|old|1|77|1001|0";
      const failed = mode.startsWith("failed notification"), unknown = mode === "unknown account";
      const scope = progressSandbox(source, extension, {
        navigator: mode === "without locks" ? {} : { locks },
        readValueFresh: async () => stored,
        window: { addEventListener: noop, setTimeout: noop },
        writeValueAsync: async (_key, value) => {
          await new Promise(setImmediate);
          pendingSignals.push({ signal: value.split("|").slice(3, 5), held: locks.held.size > 0 });
          if (failed) throw new Error("storage unavailable");
          stored = value;
        },
        API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: {}, getCurrentRouteSelectionKey: () => "page-A",
        requestBgmApiFallbackChoice: () => { entered.resolve(); return choice.promise; },
        bgmRequestWithRetry: async () => {
          if (++attempts === 1) throw Object.assign(new Error("lost"), { isTransportFailure: true, transportKind: "connection" });
        },
        loadSubjectBundle: async () => { scope.state.busy = false; scope.state.busyOwner = null; },
      }, ["bindEpisodeProgressChanges", "bgmRequest", "beginCollectionWrite", "buildBgmApiUrl", "isRelayEligibleTransportError",
        "isBgmApiRelayScopeActive", "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent", "applyBgmApiRequestScope"]);
      scope.state.accountId = unknown ? null : 77;
      const notify = scope.api.bindEpisodeProgressChanges();
      const pending = scope.api.toggleEpisode(1001, false);
      await entered.promise;
      await new Promise(setImmediate);
      assert.deepEqual(pendingSignals, [{ signal: unknown ? [] : ["77", "1001"], held: mode !== "without locks" }]);
      assert.equal(locks.held.size, 0);
      const account = mode.endsWith("account") ? 88 : 77;
      const target = mode.endsWith("episode") ? "1002|0" : mode === "unchanged reset" ? "1001,1002"
        : mode === "stored unchanged" ? "1002|0|1001" : "1001|0";
      const preserved = stored.split("|")[7];
      if (mode === "legacy overwrite") stored = "101|old|2|77|1002|0";
      else if (mode !== "failed notification") {
        stored = (mode.endsWith("subject") ? "202" : "101") + "|other|1|" + account + "|" + target;
        if (mode.startsWith("different") || mode.startsWith("stored other")) stored += "||" + preserved;
      }
      if (!mode.startsWith("stored") && !failed && !unknown) notify(stored);
      choice.resolve("official");
      await pending;
      const valid = mode.startsWith("different") || mode.startsWith("stored other") || mode === "failed notification" || unknown;
      assert.equal(attempts, valid ? 2 : 1, mode);
      assert.equal(scope.api.getEpisodeCollectionType(1001), valid ? 2 : 0);
      assert.equal(scope.state.busy, false);
      assert.equal(locks.held.size, 0);
      assert.equal(scope.state.manualProgressWrites.size, 0);
      assert.equal(scope.api.getCollectionWriteState(101).pendingEpisodeReplies.size, 0);
    }
  });

  test(label + ": progress order applies only to covered targets in the same storage chain", async () => {
    for (const mode of ["overlap", "missing receipt", "other subject", "other account", "clear", "legacy",
      "aged first", "expired", "deleted", "expired deletion"]) {
      let stored = "", now = Date.now();
      const open = () => progressSandbox(source, extension, {
        Date: { now: () => now }, document: { addEventListener: noop, hasFocus: () => false },
        window: { addEventListener: noop, setTimeout: noop }, readValue: () => stored,
        readValueFresh: async () => stored, writeValueAsync: async (_key, value) => { stored = value; },
      }, ["bindEpisodeProgressChanges", "bindPlaybackReturn"]);
      const player = open(), a = open(), b = open();
      const receive = player.api.bindPlaybackReturn(noop);
      a.api.bindEpisodeProgressChanges();
      b.api.bindEpisodeProgressChanges();
      const deletion = mode === "deleted" || mode === "expired deletion";
      const publish = (tab, ids) => tab.state.notifyEpisodeChange(tab.api.captureCollectionOperationContext(),
        deletion ? undefined : ids, deletion ? "deleted" : 0);
      const older = await publish(a, [1001, 1002]);
      if (mode === "clear") stored = "";
      if (mode === "legacy") stored = "101|old|1|77|1001|0";
      if (mode === "other subject") b.state.subjectId = 202;
      if (mode === "other account") b.state.accountId = 88;
      if (mode === "aged first") now += 300001;
      const fresh = await publish(b, [1001]);
      if (mode.startsWith("other") || mode === "missing receipt") {
        // Even if ordinary receipts are missing, only the same account,
        // subject and episode in the newer header can be superseded.
        const fields = fresh.split("|");
        fields[8] = fields[10] = "";
        stored = fields.join("|");
      }
      assert.equal(await player.state.catchUpEpisodeChange(), true);
      const replacement = { type: 3 }, cancelled = [];
      player.state.collection = replacement;
      player.cancelPendingAutoWatch = ids => cancelled.push(...ids);
      if (mode === "expired") now += 300001;
      if (mode === "expired deletion") now += 86400001;
      receive(older);
      assert.equal(player.state.collection, replacement, mode);
      const expected = deletion || mode === "overlap" || mode === "expired" ? []
        : mode === "missing receipt" || mode === "aged first" ? [1002] : [1001, 1002];
      assert.deepEqual(cancelled, expected, mode);
    }
  });

  test(label + ": delayed resets cannot cancel a new retry after a later reset has already been read", async () => {
    for (const mode of ["same tab", "another sender", "single", "carried", "overflow", "fresh reset"]) {
      const locks = progressLocks(), entered = deferred(), choice = deferred();
      let stored = "", attempts = 0;
      const shared = {
        navigator: { locks }, window: { addEventListener: noop, setTimeout: noop },
        document: { addEventListener: noop, hasFocus: () => false, querySelector: () => ({ value: "0" }) },
        readValue: () => stored,
        readValueFresh: async key => key === first.STORAGE.token ? first.state.token : stored,
        writeValueAsync: async (_key, value) => { stored = value; },
      };
      const first = progressSandbox(source, extension, {
        ...shared, API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: {}, getCurrentRouteSelectionKey: () => "page-A",
        requestBgmApiFallbackChoice: () => { entered.resolve(); return choice.promise; },
        bgmRequestWithRetry: async () => {
          if (++attempts === 1) throw Object.assign(new Error("lost"), { isTransportFailure: true, transportKind: "connection" });
        },
      }, ["bindEpisodeProgressChanges", "bindPlaybackReturn", "bgmRequest", "beginCollectionWrite",
        "buildBgmApiUrl", "isRelayEligibleTransportError", "isBgmApiRelayScopeActive",
        "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent", "applyBgmApiRequestScope"]);
      first.state.accountId = 77;
      const receive = first.api.bindPlaybackReturn(noop);
      const open = () => {
        const tab = progressSandbox(source, extension, { ...shared, bgmRequest: async () => {} }, ["bindEpisodeProgressChanges"]);
        tab.state.accountId = 77;
        tab.api.bindEpisodeProgressChanges();
        return tab;
      };
      const peer = open(), another = open();
      const reset = async tab => {
        if (mode === "single") await tab.state.notifyEpisodeChange(tab.api.captureCollectionOperationContext(), [1001], 0);
        else await tab.api.saveProgressFromInput();
        return stored;
      };
      const older = await reset(peer);
      const newer = await reset(mode === "another sender" ? another : peer);
      assert.notEqual(older, newer);
      another.state.accountId = 88;
      if (mode === "carried") await reset(another);
      assert.equal(await first.state.catchUpEpisodeChange(), true);
      const pending = first.api.toggleEpisode(1001, false);
      assert.equal(await Promise.race([entered.promise.then(() => true), pending.then(() => false)]), true);
      await new Promise(setImmediate);
      assert.equal(locks.held.size, 0);
      // These events were queued before the rewatch. Only a reset issued
      // after the click may interrupt its pending relay decision.
      receive(older);
      receive(newer);
      if (mode === "overflow") for (let i = 0; i < 40; i++) receive(await reset(another));
      if (mode === "fresh reset") receive(await reset(peer));
      choice.resolve("official");
      await pending;
      assert.equal(attempts, mode === "fresh reset" ? 1 : 2, mode);
      assert.equal(first.api.getEpisodeCollectionType(1001), mode === "fresh reset" ? 0 : 2, mode);
    }
  });

  test(label + ": a relay retry sees a later reset before a delayed storage listener can deliver it", async () => {
    for (const mode of ["click", "playback", "zero without PATCH", "batch", "overwritten", "batch overwritten",
      "expired", "batch expired", "evicted", "batch evicted"]) {
      const batch = mode.startsWith("batch");
      const locks = progressLocks(), asked = deferred(), choice = deferred(), storing = deferred(), publish = deferred();
      let stored = "", attempts = 0;
      let now = Date.now();
      const video = { duration: 100, currentTime: 79 };
      const shared = {
        Date: { now: () => now },
        navigator: { locks }, window: { addEventListener: noop, setTimeout: noop },
        writeValueAsync: async (_key, signal) => { stored = signal; },
        clearCollectionSegmentProgressForSubject: async () => {},
      };
      const first = progressSandbox(source, extension, {
        ...shared, API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: {}, getCurrentRouteSelectionKey: () => "page-A",
        getCurrentBinding: () => 101, getCurrentNormalEpisode: () => first.state.episodes[0],
        getActiveVideoElement: () => video, AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: 300,
        readValueFresh: async key => key === first.STORAGE.token ? first.state.token : stored,
        requestBgmApiFallbackChoice: () => { asked.resolve(); return choice.promise; },
        bgmRequestWithRetry: async () => {
          if (++attempts === 1) throw Object.assign(new Error("lost"), { isTransportFailure: true, transportKind: "connection" });
        },
      }, ["updateAutoWatchJumpState", "isNaturalAutoWatchTimeAdvance", "bindEpisodeProgressChanges",
        "bgmRequest", "beginCollectionWrite", "buildBgmApiUrl", "isRelayEligibleTransportError",
        "isBgmApiRelayScopeActive", "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent", "applyBgmApiRequestScope"]);
      const other = progressSandbox(source, extension, {
        ...shared, readValueFresh: async () => stored, document: { querySelector: () => ({ value: "0" }) },
        writeValueAsync: async (_key, signal) => { storing.resolve(); await publish.promise; stored = signal; },
        bgmRequest: async () => {},
      }, ["bindEpisodeProgressChanges"]);
      for (const tab of [first, other]) {
        tab.state.accountId = 77;
        tab.api.bindEpisodeProgressChanges();
      }
      if (mode === "playback") {
        await first.api.checkAutoWatchProgress();
        video.currentTime = 81;
      }
      const pending = mode === "playback" ? first.api.checkAutoWatchProgress()
        : batch ? first.api.saveProgressFromInput() : first.api.toggleEpisode(1001, false);
      const completed = batch ? assert.rejects(pending, /已变化/) : pending;
      await asked.promise;
      await new Promise(setImmediate);
      assert.equal(locks.held.size, 0);
      if (mode !== "zero without PATCH") other.api.applySingleEpisodeProgress(1001, 2);
      const reset = mode === "click" ? other.api.toggleEpisode(1001, true) : other.api.saveProgressFromInput();
      await storing.promise;
      if (/overwritten|expired|evicted/.test(mode)) {
        // Neither event has reached the first tab. Only the unrelated
        // episode (or a new account) is visible in the latest notification.
        publish.resolve();
        await reset;
        if (batch) other.state.accountId = 88;
        if (mode.endsWith("expired")) now += 24 * 60 * 60 * 1000 + 1;
        if (mode.endsWith("evicted")) {
          for (let i = 0; i < 33; i++) {
            await other.state.notifyEpisodeChange(other.api.captureCollectionOperationContext(), [2000 + i], undefined, undefined, true);
          }
        }
        await other.state.notifyEpisodeChange(other.api.captureCollectionOperationContext(), [1002], 2);
      }
      choice.resolve("official");
      await new Promise(setImmediate);
      const early = attempts;
      publish.resolve();
      await reset;
      await completed;
      assert.equal(early, 1, mode);
      assert.equal(attempts, 1, mode);
      assert.equal(first.api.getEpisodeCollectionType(1001), 0);
      assert.equal(locks.held.size, 0);
      assert.equal(first.state.manualProgressWrites.size, 0);
      assert.equal(other.state.manualProgressWrites.size, 0);
      if (mode === "playback") {
        video.currentTime = 82;
        await first.api.checkAutoWatchProgress();
        assert.equal(attempts, 1, "remaining above the threshold must not restore an old retry");
      }
      // A fresh explicit click after this reset still owns its own retry.
      attempts = 0;
      await first.api.toggleEpisode(1001, false);
      assert.equal(attempts, 2);
      assert.equal(first.api.getEpisodeCollectionType(1001), 2);
      assert.equal(locks.held.size, 0);
    }
  });

  test(label + ": relay receipts retain independent tabs and expire without accumulating a watch history", async () => {
    const locks = progressLocks();
    let stored = "", now = Date.now(), active = 0, peak = 0;
    const tab = (account = 77, subject = 101) => {
      const scope = progressSandbox(source, extension, {
        navigator: { locks }, BINDINGS_LOCK_NAME: "storage", Date: { now: () => now },
        window: { addEventListener: noop, setTimeout: noop },
        readValueFresh: async () => { peak = Math.max(peak, ++active); return stored; },
        writeValueAsync: async (_, value) => { await new Promise(setImmediate); stored = value; active--; },
      }, ["bindEpisodeProgressChanges", "withBindingsLock"]);
      Object.assign(scope.state, { accountId: account, subjectId: subject });
      scope.api.bindEpisodeProgressChanges();
      return { ...scope.api, send: (id, waiting, covered, type = 2) => scope.state.notifyEpisodeChange(
        scope.api.captureCollectionOperationContext(), [id], waiting ? undefined : type, covered, waiting) };
    };
    const a = tab(), b = tab(), other = tab(88), unrelated = tab(77, 202);
    const invalid = signal => a.isEpisodeRetrySuperseded(signal, stored);
    const first = await a.send(1001, false);
    const recent = () => JSON.parse(stored.split("|")[10] || "[]");
    const original = value => value.split("|").slice(0, 10).join("|").replace(/\|+$/, "");
    assert.match(original(first), /^101\|[a-z0-9]+\|1\|77\|1001\|2$/, "existing tabs read the same six fields");
    assert.deepEqual(recent().map(row => row.slice(1)), [[77, 101, now, 2, [1001]]]);
    const [one, two, three] = await Promise.all([a.send(1001, true), b.send(1002, true), a.send(1003, true)]);
    await Promise.all([other.send(1001), unrelated.send(1002), b.send(1004)]);
    assert.deepEqual([one, two, three].map(invalid), [false, false, false]);
    const replacement = await b.send(1001, true);
    assert.equal(invalid(one), true);
    assert.equal(invalid(replacement), false);
    const reset = await b.send(1002, false, [1002, 1003]);
    assert.deepEqual(reset.split("|").slice(3, 7), ["77", "1002", "2", "1003"]);
    await other.send(1002);
    assert.deepEqual([replacement, two, three].map(invalid), [false, true, true]);
    await Promise.all(Array.from({ length: 40 }, (_, index) => a.send(2000 + index, true)));
    assert.equal(peak, 1);
    assert.equal(active, 0);
    assert.equal(locks.held.size, 0);
    assert.equal(a.readEpisodeRetryReceipts(stored).length, 32);
    assert.equal(invalid(one), true, "eviction cannot revive a superseded mark");
    assert.ok(stored.length < 4096);
    assert.doesNotMatch(stored, /TOKEN_A|account_A/);
    now += 24 * 60 * 60 * 1000 + 1;
    await a.send(1005);
    assert.equal(original(stored).split("|").length, 6);
    assert.deepEqual(recent().map(row => row.slice(1)), [[77, 101, now, 2, [1005]]]);
    for (const tail of ["[", "null", "x".repeat(4097), '[["x:1",77,101,"1",0]]']) {
      stored = "101|tab|1|77|1002|2||" + tail;
      await b.send(1001);
      assert.equal(original(stored).split("|").length, 6);
      stored = "101|tab|1|77|1002|2|||" + tail;
      await b.send(1001);
      assert.equal(original(stored).split("|").length, 6);
      stored = "101|tab|1|77|1002|2|||||" + tail;
      await b.send(1001);
      assert.deepEqual(recent().map(row => row.slice(1)), [[77, 101, now, 2, [1001]]]);
    }
    const pending = await a.send(9001, true);
    const cancelled = () => a.readEpisodeRetryReceipts(stored, true);
    for (let id = 1001; id <= 1040; id++) await b.send(id, false, undefined, 0);
    assert.equal(cancelled().length, 32);
    assert.equal(recent().length, 32);
    assert.deepEqual(recent().at(-1).slice(1), [77, 101, now, 0, [1040]]);
    await b.send(1040, false, undefined, 0);
    assert.equal(cancelled().filter(row => row[3] === 1040).length, 1, "coalesce repeated undo");
    await other.send(1040, false, undefined, 0);
    await unrelated.send(1040, false, undefined, 0);
    assert.equal(cancelled().filter(row => row[3] === 1040).length, 3, "scope by subject and account");
    assert.equal(invalid(pending), false);
    assert.doesNotMatch(stored, /TOKEN_A|account_A/);
    now += 5 * 60 * 1000 + 1;
    await b.send(1040);
    assert.equal(original(stored).split("|").length, 8, "expiring a cancellation preserves waiting relay receipts");
    assert.deepEqual(recent().map(row => row.slice(1)), [[77, 101, now, 2, [1040]]]);
    assert.equal(invalid(pending), false);
  });

  test(label + ": a pending episode invalidates only the earlier confirmation for that account and ID", () => {
    const scope = progressSandbox(source, extension, {
      window: { addEventListener: noop, setTimeout: noop },
    }, ["bindEpisodeProgressChanges"]);
    scope.state.accountId = 77;
    const receive = scope.api.bindEpisodeProgressChanges();
    receive("101|tab|1|77|1001,1002|2");
    const writes = scope.api.getCollectionWriteState(101);
    const confirmations = () => Array.from(writes.progressStale.acknowledged.confirmed, ([id, type]) => [id, type]);
    receive("101|another|2|88|1002");
    assert.deepEqual(confirmations(), [[1001, 2], [1002, 2]]);
    receive("101|tab|3|77|1002");
    assert.deepEqual(confirmations(), [[1001, 2]]);
    assert.deepEqual([...writes.progressStale.affected], [1001, 1002]);
    receive("101|tab|4|77|1002|0");
    assert.deepEqual(confirmations(), [[1001, 2], [1002, 0]]);
  });

  test(label + ": a queued click or the second PATCH in a batch must still belong to the displayed subject", async () => {
    for (const mode of ["click", "click rebind", "click removed", "batch", "batch rebind", "batch removed"]) {
      const single = mode.startsWith("click");
      const changed = mode.includes(" ");
      const locks = progressLocks(), gate = deferred(), entered = deferred();
      let binding = 101;
      const patches = [];
      const scope = progressSandbox(source, extension, {
        navigator: { locks }, API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: {},
        URL, bgmApiRetryRequests: new Map(), REQUEST_MAX_RETRIES: 0,
        getCurrentRouteSelectionKey: () => "page-A", getCurrentBinding: () => binding,
        bgmRequestOnce: async (method, _url, data) => {
          assert.equal(method, "PATCH");
          const { episode_id, type } = JSON.parse(data);
          patches.push([episode_id, type]);
          if (!single && patches.length === 1) {
            entered.resolve();
            await gate.promise;
          }
          return null;
        },
      }, ["bgmRequest", "bgmRequestWithRetry", "beginCollectionWrite", "assertBgmReplayAllowed",
        "buildBgmApiUrl", "isRelayEligibleTransportError", "isBgmApiRelayScopeActive",
        "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent", "applyBgmApiRequestScope", "isRetryableApiError"]);
      scope.api.applySingleEpisodeProgress(1002, 2);
      const holding = single && locks.request("biligumi-connector-progress-v1:101", () => gate.promise);
      const saving = single ? scope.api.toggleEpisode(1001, false) : scope.api.saveProgressFromInput();
      if (single) await new Promise(setImmediate);
      else await entered.promise;
      assert.deepEqual(patches, single ? [] : [[[1001], 2]], mode);
      // Only storage changed. A suspended listener cannot invalidate the panel yet.
      binding = mode.endsWith("removed") ? null : changed ? 202 : 101;
      gate.resolve();
      if (changed) await assert.rejects(saving, /绑定|映射/, mode);
      else await saving;
      await holding;
      await new Promise(setImmediate);
      assert.deepEqual(patches, single ? (changed ? [] : [[[1001], 2]])
        : changed ? [[[1001], 2]] : [[[1001], 2], [[1002], 0]], mode);
      assert.equal(scope.api.getEpisodeCollectionType(1002), single || changed ? 2 : 0, mode);
      if (!single) assert.equal(scope.api.getEpisodeCollectionType(1001), 2, mode);
      assert.equal(locks.held.size, 0, mode);
      assert.equal(scope.state.manualProgressWrites.size, 0, mode);
    }
  });

  test(label + ": manual batch recovery releases the lock, then checks the saved target before replay", async () => {
    for (const mode of ["retry", "read", "read changed", "lost success", "undo", "cancel", "undo cancelled", "lock failure", "storage failure",
      "signal", "newer", "different account", "rebound", "token", "stored token", "chapters", "missed change",
      "read reset overwritten", "read cancel", "single", "single rebound", "single removed",
      "single rebind during GET", "single reorder during GET", "single remove during GET",
      "batch rebind during GET", "batch reorder during GET", "read direct", "read direct rebind during GET",
      "read auto", "read auto rebind during GET", "read direct reset", "read direct reset rebind during GET"]) {
      const locks = progressLocks(), asked = deferred(), choice = deferred(), calls = [];
      const verify = mode.startsWith("read");
      const undo = mode.startsWith("undo"), cancel = mode === "cancel" || mode === "undo cancelled";
      const single = mode.startsWith("single");
      const direct = mode.startsWith("read direct"), automatic = mode.startsWith("read auto");
      const reset = mode.startsWith("read direct reset");
      let bindingChecks = 0, cleanups = 0;
      let signal = "", token = "TOKEN_A", binding = 101, failed = false, focus;
      const remote = new Set(reset ? [] : undo ? [1002] : [1001]);
      const scope = progressSandbox(source, extension, {
        navigator: { locks }, API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: { "api.bgmapi.com": "https://api.bgmapi.com" },
        document: { querySelector: () => ({ value: reset ? "0" : undo ? "1" : "2" }) },
        clearCollectionSegmentProgressForSubject: async () => { cleanups++; },
        BGM_API_AUTO_FALLBACK_PROBE_TIMEOUT_MS: 1000, hasAutomaticRelayConsent: async () => true,
        readAutomaticRelayAccess: async () => ({ enabled: true, token }),
        window: { addEventListener: (_name, callback) => { focus = callback; }, setTimeout: noop },
        URL, bgmApiRetryRequests: new Map(), REQUEST_MAX_RETRIES: 0,
        writeValueAsync: async (_key, value) => { signal = value; },
        getCurrentRouteSelectionKey: () => "page-A", getCurrentBinding: () => { bindingChecks++; return binding; },
        readValueFresh: async key => key === scope.STORAGE.token ? token : signal,
        requestBgmApiFallbackChoice: () => { asked.resolve(); return choice.promise; },
        bgmRequestOnce: async (method, url, data) => {
          assert.deepEqual([...locks.held].map(lock => lock.mode), single ? ["shared", "exclusive"] : ["exclusive"], mode);
          const body = data && JSON.parse(data);
          calls.push([method, new URL(url).hostname, body?.type]);
          if (!direct && !failed && (!undo || body?.type === 0)) {
            assert.equal(bindingChecks, verify ? 0 : undo ? 2 : 1, "check the current binding before each PATCH");
            failed = true;
            if (mode === "lost success") remote.add(1002);
            throw Object.assign(new Error("lost"), { status: 0, isTransportFailure: true, transportKind: "connection" });
          }
          if (method === "GET") {
            if (mode.includes("rebind during")) binding = 202;
            if (mode.includes("reorder during")) scope.state.episodes[1].sort = 0;
            if (mode.includes("remove during")) scope.state.episodes.pop();
            return { data: [...remote].map(id => ({ episode: { id }, type: 2 })) };
          }
          for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
          return null;
        },
      }, ["bindEpisodeProgressChanges", "bgmRequest", "bgmRequestWithRetry", "assertBgmReplayAllowed", "beginCollectionWrite",
        "verifyTimedOutCollectionWrite", "bgmRequestPagedData", "readEpisodePages", "isEpisodePage", "appendQuery",
        "buildBgmApiUrl", "isRelayEligibleTransportError", "isRetryableApiError", "isBgmApiRelayScopeActive",
        "createBgmApiRelayScope", "finishBgmApiRelayScope", "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent", "applyBgmApiRequestScope"]);
      scope.state.accountId = 77;
      const receive = scope.api.bindEpisodeProgressChanges();
      scope.state.apiRelayAutoFallbackEnabled = automatic;
      if (verify) scope.api.getCollectionWriteState(101).progressStale = {};
      for (const id of remote) scope.api.applySingleEpisodeProgress(id, 2);
      const batch = single ? scope.api.toggleEpisode(1002, false) : scope.api.saveProgressFromInput();
      if (direct || automatic) {
        const rebound = mode.includes("rebind");
        if (rebound) await assert.rejects(batch, /已变化/, mode);
        else await batch;
        await new Promise(setImmediate);
        assert.equal(calls.filter(([method]) => method === "GET").length, automatic ? 2 : 1, mode);
        assert.equal(calls.filter(([method]) => method === "PATCH").length, rebound || reset ? 0 : 1, mode);
        assert.equal(cleanups, reset && !rebound ? 1 : 0, mode);
        assert.equal(Boolean(signal), !rebound, mode);
        assert.equal(locks.held.size, 0, mode);
        assert.equal(scope.state.manualProgressWrites.size, 0, mode);
        continue;
      }
      await asked.promise;
      await new Promise(setImmediate);
      assert.equal(locks.held.size, 0, mode);
      if (verify) assert.match(signal, /^0\|[^|]+\|\d+\|77\|\|\|\|\[/);
      else assert.match(signal, /^101\|[^|]+\|\d+\|77\|1002\|\|\|\[/, mode);
      const first = calls.length;
      await locks.request("biligumi-connector-progress-v1:101", async () => {
        if (mode === "newer" || mode === "read changed") receive("101|tab|1|77|1002|0");
        if (mode === "different account") receive("101|tab|1|99|1002|0");
        if (mode === "signal") signal = "101|other|2|77|1001,1002";
        if (mode === "rebound" || mode === "single rebound") binding = 202;
        if (mode === "single removed") binding = null;
        if (mode === "read reset overwritten") {
          const second = progressSandbox(source, extension, {
            readValueFresh: async () => signal, writeValueAsync: async (_, value) => { signal = value; },
            window: { addEventListener: noop, setTimeout: noop },
          }, ["bindEpisodeProgressChanges"]);
          second.api.bindEpisodeProgressChanges();
          second.state.accountId = 77;
          await second.state.notifyEpisodeChange(second.api.captureCollectionOperationContext(), [1001, 1002]);
          second.state.accountId = 88;
          await second.state.notifyEpisodeChange(second.api.captureCollectionOperationContext(), [1001], 2);
          remote.clear();
        }
        if (mode === "stored token") token = "TOKEN_B";
        if (mode === "token") changeContext(scope, "token");
        if (mode === "chapters") scope.state.episodes[0].id = 1003;
        if (mode === "missed change") remote.delete(1001);
        focus();
      });
      const gate = deferred();
      const held = cancel && locks.request("biligumi-connector-progress-v1:101", () => gate.promise);
      if (mode === "lock failure") locks.request = async () => { throw new Error("lock unavailable"); };
      if (mode === "storage failure") scope.readValueFresh = async () => { throw new Error("storage unavailable"); };
      choice.resolve(cancel || mode === "read cancel" ? "cancel" : "api.bgmapi.com");
      const blocked = ["signal", "newer", "read changed", "rebound", "stored token", "chapters", "missed change",
        "read reset overwritten", "read cancel", "single rebound", "single removed", "single rebind during GET",
        "single remove during GET", "batch rebind during GET", "batch reorder during GET"].includes(mode);
      if (blocked) await assert.rejects(batch, /已变化|已更改|无法确认/, mode);
      else if (mode.endsWith("failure")) {
        await assert.rejects(batch, /unavailable/);
        assert.ok(scope.api.getCollectionWriteState(101).progressStale);
      } else if (cancel) {
        let message = "blocked";
        const failure = batch.catch(error => { message = error.message; });
        await new Promise(setImmediate);
        const early = message;
        gate.resolve();
        await held;
        await failure;
        assert.match(early, /取消.*核对/, mode);
        assert.ok(scope.api.getCollectionWriteState(101).unverifiedEpisodes.has(1002));
        assert.equal(calls.length, first);
        if (undo) {
          assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
          await scope.api.saveProgressFromInput();
          assert.deepEqual(calls.slice(first).map(([method, , type]) => [method, type]), [["GET", undefined], ["PATCH", 0]]);
          assert.deepEqual([...remote], [1001]);
        }
        assert.equal(locks.held.size, 0);
        assert.equal(scope.state.manualProgressWrites.size, 0);
        continue;
      } else await batch;
      const after = calls.slice(first);
      if (blocked || mode.endsWith("failure") || mode === "token") {
        assert.equal(after.some(([method]) => method === "PATCH"), false, mode);
        if (mode !== "missed change" && !mode.endsWith("during GET")) assert.equal(after.some(([, host]) => host === "api.bgmapi.com"), false, mode);
        if (mode === "read cancel") {
          await scope.state.notifyEpisodeChange(scope.api.captureCollectionOperationContext(), [1002], 0);
          assert.equal(scope.api.readEpisodeRetryReceipts(signal).length, 0, "the next publication retires a cancelled check");
        }
      } else {
        assert.deepEqual(after.map(([method]) => method), mode === "lost success" ? ["GET"] : ["GET", "PATCH"], mode);
        assert.equal(after[0][1], "api.bgmapi.com", mode);
        assert.deepEqual([...remote].sort(), mode === "undo" ? [1001] : [1001, 1002], mode);
        assert.equal(scope.api.readEpisodeRetryReceipts(signal).length, 0, "a completed retry retires its own receipt");
      }
      assert.equal(locks.held.size, 0, mode);
      assert.equal(scope.state.manualProgressWrites.size, 0, mode);
    }
  });

  test(label + ": a batch queued behind another tab rechecks its owner, list and target before writing", async () => {
    for (const mode of ["complete", "account", "page", "chapters", "newer", "failed read", "lock failure"]) {
      const gate = deferred(), waiting = deferred(), locks = [], patches = [];
      let reads = 0, input = "2", occupied = true;
      const scope = progressSandbox(source, extension, {
        navigator: { locks: {
          async request(name, options, run) {
            locks.push(name);
            if (run) {
              assert.equal(options.ifAvailable, true);
              return run(occupied ? null : {});
            }
            waiting.resolve();
            await gate.promise;
            if (mode === "lock failure") throw new Error("lock unavailable");
            occupied = false;
            return options({});
          },
        } },
        document: { querySelector: () => ({ value: input }) },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        bgmRequestPagedData: async () => {
          reads++;
          if (mode === "failed read") throw new Error("offline");
          return { data: [] };
        },
        bgmRequest: async (_path, { body }) => { patches.push([Array.from(body.episode_id), body.type]); },
      });
      scope.state.episodeCollections = [{ episode: scope.state.episodes[1], type: 2 }];
      const first = scope.api.saveProgressFromInput();
      await waiting.promise;
      assert.deepEqual(patches, []);
      assert.equal(reads, 0);
      assert.match(scope.state.message, /等待其他标签页/);
      if (mode === "account") changeContext(scope, "token");
      if (mode === "page") changeContext(scope, "route");
      if (mode === "chapters") scope.state.episodes[1].id = 1003;
      input = "1";
      const next = mode === "newer" ? scope.api.saveProgressFromInput() : null;
      gate.resolve();
      if (mode === "failed read") await assert.rejects(first, /无法确认/);
      else if (mode === "chapters") await assert.rejects(first, /章节列表已变化/);
      else if (mode === "lock failure") await assert.rejects(first, /lock unavailable/);
      else await first;
      if (next) await next;
      assert.equal(new Set(locks).size, 1);
      assert.equal(scope.state.busy, false, mode);
      assert.equal(scope.state.manualProgressWrites.size, 0);
      assert.equal(reads, ["page", "account", "lock failure"].includes(mode) ? 0 : 1, mode);
      assert.deepEqual(patches, mode === "complete" ? [[[1001, 1002], 2]] : mode === "newer" ? [[[1001], 2]] : [], mode);
    }
  });

  test(label + ": a queued count sees only the IDs confirmed after a lost batch response", async () => {
    for (const mode of ["mark", "reset", "mixed", "partial", "unconfirmed"]) {
      const reset = mode === "reset", mixed = mode === "mixed";
      const initial = reset ? [1001, 1002] : mixed ? [1002] : [];
      const remote = new Set(initial), locks = progressLocks(), checking = deferred(), resume = deferred();
      const secondWrites = [];
      let stored = "", secondReads = 0;
      function tab(first) {
        const count = first ? reset ? 0 : mixed ? 1 : 2 : reset ? 2 : 0;
        const scope = progressSandbox(source, extension, {
          navigator: { locks }, BINDINGS_LOCK_NAME: "storage",
          window: { addEventListener: noop, setTimeout: noop },
          document: { addEventListener: noop, querySelector: () => ({ value: String(count) }) },
          readValue: () => stored,
          readValueFresh: async key => key === scope.STORAGE.episodeChange ? stored : scope.state.token,
          writeValueAsync: async (_key, value) => { stored = value; },
          createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
          bgmRequestPagedData: async () => {
            if (first) {
              checking.resolve();
              await resume.promise;
            } else secondReads++;
            const ids = first ? [...remote] : reset ? initial : [];
            return { data: ids.map(id => ({ episode: { id }, type: 2 })) };
          },
          bgmRequest: async (_path, { body }) => {
            if (!first) secondWrites.push([Array.from(body.episode_id), body.type]);
            for (const id of body.episode_id) {
              if (first && (mode === "unconfirmed" || (mode === "partial" && id === 1002))) continue;
              body.type === 2 ? remote.add(id) : remote.delete(id);
            }
            if (first && (!mixed || body.type === 0)) throw Object.assign(new Error("lost"), { status: 503 });
          },
        }, ["bindPlaybackReturn", "bindEpisodeProgressChanges", "withBindingsLock"]);
        scope.state.accountVersion = 1;
        scope.api.bindPlaybackReturn(noop); // No live notifications while the waiting page is asleep.
        for (const id of initial) scope.api.applySingleEpisodeProgress(id, 2);
        return scope;
      }
      const a = tab(true), b = tab(false);
      if (mixed) await a.state.notifyEpisodeChange(a.api.captureCollectionOperationContext(), [1002], 2);
      const saving = a.api.saveProgressFromInput();
      await checking.promise;
      const next = b.api.saveProgressFromInput();
      await new Promise(setImmediate);
      assert.equal(secondReads, 0, mode);
      resume.resolve();
      if (mode === "partial" || mode === "unconfirmed") await assert.rejects(saving, /lost/);
      else await saving;
      await next;
      const changed = mixed || mode === "partial" ? [1001] : [1001, 1002];
      assert.deepEqual(secondWrites, mode === "unconfirmed" ? [] : [[changed, reset ? 2 : 0]], mode);
      assert.deepEqual([...remote], reset ? initial : [], mode);
      await new Promise(setImmediate);
      assert.equal(locks.held.size, 0);
    }
  });

  test(label + ": a same-page queued count publishes recovered IDs it did not need to patch again", async () => {
    for (const first of [0, 2]) for (const next of [first, 1, 2 - first]) {
      const initial = first ? [] : [1001, 1002], remote = new Set(initial);
      const entered = deferred(), resume = deferred(), locks = progressLocks(), patches = [];
      let stored = "", value = String(first);
      function tab(cold) {
        const scope = progressSandbox(source, extension, {
          navigator: { locks }, BINDINGS_LOCK_NAME: "storage",
          window: { addEventListener: noop, setTimeout: noop },
          document: { addEventListener: noop, querySelector: () => ({ value }) },
          readValue: () => stored,
          readValueFresh: async key => key === scope.STORAGE.episodeChange ? stored : scope.state.token,
          writeValueAsync: async (_key, data) => { stored = data; },
          createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
          bgmRequestPagedData: async () => ({ data: (cold ? initial : [...remote]).map(id => ({ episode: { id }, type: 2 })) }),
          bgmRequest: async (_path, { body }) => {
            patches.push([Array.from(body.episode_id), body.type]);
            for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
            if (!cold && patches.length === 1) {
              entered.resolve();
              await resume.promise;
              throw Object.assign(new Error("lost"), { writeUncertain: true });
            }
          },
        }, ["bindPlaybackReturn", "bindEpisodeProgressChanges", "withBindingsLock"]);
        scope.state.accountVersion = 1;
        scope.api.bindPlaybackReturn(noop);
        for (const id of initial) scope.api.applySingleEpisodeProgress(id, 2);
        return scope.api.saveProgressFromInput;
      }
      const save = tab(false), saving = save();
      await entered.promise;
      value = String(next);
      const queued = save();
      resume.resolve();
      await Promise.all([saving, queued]);
      assert.deepEqual([...remote], [1001, 1002].slice(0, next));
      assert.equal(patches.length, next === first ? 1 : 2);
      patches.length = 0;
      // A cold tab's first GET can still predate both queued operations.
      value = String(initial.length);
      await tab(true)();
      const changed = first ? [1001, 1002].slice(0, next) : [1001, 1002].slice(next);
      assert.deepEqual(patches, changed.length ? [[changed, 2 - first]] : [], first + " then " + next);
      assert.deepEqual([...remote].sort(), initial);
    }
  });

  test(label + ": alternating targets in two tabs do not reuse an earlier count before the delayed refresh", async () => {
    const remote = new Set(), writes = [], listeners = [];
    let histories = 0;
    function tab() {
      let value;
      const scope = progressSandbox(source, extension, {
        window: { addEventListener: noop, setTimeout: noop },
        document: { querySelector: () => ({ value }) },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        writeJsonValueAsync: async () => { histories++; },
        writeValueAsync: async (key, signal) => {
          assert.equal(key, scope.STORAGE.episodeChange);
          for (const listener of listeners) listener(signal);
        },
        bgmRequestPagedData: async () => ({ data: [...remote].map(id => ({ episode: { id }, type: 2 })) }),
        bgmRequest: async (_path, { body }) => {
          writes.push([Array.from(body.episode_id), body.type]);
          for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
        },
      }, ["bindEpisodeProgressChanges"]);
      listeners.push(scope.api.bindEpisodeProgressChanges());
      return count => {
        value = String(count);
        return scope.api.saveProgressFromInput();
      };
    }
    const a = tab(), b = tab();
    // The fifth and seventh targets already match the newer tab and the GET.
    for (const [save, count] of [[a, 2], [b, 0], [a, 2], [b, 0], [a, 0], [a, 2], [b, 2], [b, 0]]) {
      await save(count);
      assert.deepEqual([...remote], count ? [1001, 1002] : []);
    }
    assert.deepEqual(writes, [2, 0, 2, 0, 2, 0].map(type => [[1001, 1002], type]));
    assert.equal(histories, 3);
  });

  test(label + ": a repeated count during a delayed GET keeps only matching completed changes", async () => {
    for (const mode of ["mark", "undo", "carried", "late read", "other account", "other series", "expired", "waiting"]) {
      const undo = mode === "undo", desired = undo ? 0 : 2;
      const input = { value: undo ? "1" : "0" }, entered = deferred(), resume = deferred();
      const now = 1000000, patches = [];
      let histories = 0;
      const scope = progressSandbox(source, extension, {
        Date: { now: () => now }, document: { querySelector: () => input },
        window: { addEventListener: noop, setTimeout: cb => scope.timers.push(cb) },
        writeValueAsync: async () => {}, writeJsonValueAsync: async () => { histories++; },
        bgmRequest: async (path, options) => {
          if (options.method === "PATCH") patches.push(options.body.type);
          else return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
        },
        bgmRequestPagedData: async path => {
          if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
          entered.resolve();
          await resume.promise;
          return { data: undo || mode === "late read" ? [] : [{ episode: { id: 1001 }, type: 2 }] };
        },
      }, ["bindEpisodeProgressChanges"], true);
      const receive = scope.api.bindEpisodeProgressChanges();
      if (!undo) scope.api.applySingleEpisodeProgress(1001, 2);
      await scope.api.saveProgressFromInput();
      await scope.timers.shift()();
      await entered.promise;
      const receipt = ["peer:1", 77, 101, now, desired, [1001]];
      const send = (header, cancel) => receive([...header, "", "", cancel ? JSON.stringify([["peer:2", 77, 101, 0, now]]) : "",
        "", JSON.stringify([receipt])].join("|"));
      send([101, "peer", 1, 77, 1001, desired], false);
      if (mode === "other account") receipt[1] = 88;
      if (mode === "other series") receipt[2] = 202;
      if (mode === "expired") receipt[3] -= 300001;
      // The second click sends no PATCH. Its cancellation can also arrive
      // in a later header for an entirely different series.
      send(mode === "carried" ? [202, "third", 1, 77, 2001, 2] : [101, "peer", 2, 77, 1001, ""], mode !== "waiting");
      resume.resolve();
      await new Promise(setImmediate);
      input.value = undo ? "0" : "1";
      await scope.api.saveProgressFromInput();
      const verified = ["mark", "undo", "carried"].includes(mode);
      assert.deepEqual(patches, verified ? [2 - desired] : [2 - desired, desired], mode);
      assert.equal(histories, Number(undo || !verified), mode);
    }
  });

  test(label + ": another tab can retire a rate-limited observation only for its own account and episodes", async () => {
    for (const mode of ["reset", "already zero", "one", "single", "unrelated", "account", "failed"]) {
      let clock = 100000, attempts = 0;
      const video = { duration: 100, currentTime: 79 };
      const player = progressSandbox(source, extension, {
        ...extractConstants(source, ["AUTO_WATCH_RATE_LIMIT_MAX_SECONDS"]),
        AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: 300, Date: { now: () => clock },
        writeValueAsync: async () => {},
        getActiveVideoElement: () => video, getCurrentNormalEpisode: () => player.state.episodes[1],
        bgmRequest: async () => {
          if (++attempts === 1) throw Object.assign(new Error("limited"), { status: 429, retryAfterSeconds: 1 });
        },
      }, ["bindEpisodeProgressChanges", "updateAutoWatchJumpState", "isNaturalAutoWatchTimeAdvance",
        "handleAutoWatchSyncFailure", "showAutoWatchSyncNotice"]);
      player.window.addEventListener = noop;
      player.state.accountId = 77;
      const receive = player.api.bindEpisodeProgressChanges();
      const sample = async time => {
        video.currentTime = time;
        await player.api.checkAutoWatchProgress();
      };
      await sample(79);
      await sample(81);
      assert.equal(attempts, 1);
      assert.equal(player.state.autoWatchRateLimitRetryAt, clock + 1000);
      const signals = [];
      const other = progressSandbox(source, extension, {
        document: { querySelector: () => ({ value: mode === "one" ? "1" : "0" }) },
        clearCollectionSegmentProgressForSubject: async () => {},
        writeValueAsync: async (_key, value) => { signals.push(value); receive(value); },
        bgmRequest: async () => {
          if (mode === "failed") throw Object.assign(new Error("denied"), { status: 403 });
        },
      }, ["bindEpisodeProgressChanges"]);
      other.state.accountId = mode === "account" ? 88 : 77;
      other.window.addEventListener = noop;
      other.api.bindEpisodeProgressChanges();
      if (mode === "reset") other.state.episodeCollections = [{ episode: other.state.episodes[0], type: 2 }];
      if (mode === "unrelated") await other.api.toggleEpisode(1001, false);
      else if (mode === "single") await other.api.toggleEpisode(1002, true);
      else if (mode === "failed") await assert.rejects(other.api.toggleEpisode(1002, false), /denied/);
      else await other.api.saveProgressFromInput();
      assert.equal(signals.length, mode === "failed" ? 0 : 1, mode);
      assert.doesNotMatch(signals.join(""), /TOKEN_A|account_A/);
      clock += 2000;
      await sample(81);
      const cancelled = ["reset", "already zero", "one", "single"].includes(mode);
      assert.equal(attempts, cancelled ? 1 : 2, mode);
      if (cancelled) {
        await sample(70);
        await sample(81);
        assert.equal(attempts, 2, "a new crossing may still mark the episode");
      }
    }
  });

  test(label + ": a delayed read yields only the acknowledgements touched in another tab", async () => {
    for (const mode of ["same account", "other account", "other subject", "focus", "unknown result"]) {
      let focus;
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => ({ value: "2" }) },
        writeValueAsync: async () => {},
        bgmRequest: async path => path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 },
        bgmRequestPagedData: async path => ({ data: path.startsWith("/v0/episodes?") ? scope.state.episodes : [] }),
      }, ["bindEpisodeProgressChanges"], true);
      scope.state.accountId = 77;
      scope.window.addEventListener = (event, listener) => { if (event === "focus") focus = listener; };
      const notify = scope.api.bindEpisodeProgressChanges();
      await scope.api.saveProgressFromInput();
      if (mode === "focus") focus();
      else if (mode === "unknown result") notify("101|other|1");
      else notify((mode === "other subject" ? "202" : "101") + "|other|1|" + (mode === "other account" ? 88 : 77) + "|1002");
      assert.equal(scope.api.getEpisodeCollectionType(1002), 2, "never copy watched states from the notification");
      for (const timer of scope.timers.splice(0)) await timer();
      await new Promise(setImmediate);
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2, mode);
      assert.equal(scope.api.getEpisodeCollectionType(1002), mode === "same account" ? 0 : 2, mode);
      const writes = scope.api.getCollectionWriteState(101);
      assert.equal(writes.unverifiedEpisodes?.get(1002), mode === "same account" ? 2 : undefined);
    }
  });

  test(label + ": a missed notice reconciles the current series while live events stay scoped to their own IDs", async () => {
    for (const mode of ["live", "missed", "other subject", "other account", "preflight", "own", "outdated"]) {
      let reads = 0, stored = "";
      const scope = progressSandbox(source, extension, {
        document: { hasFocus: () => true, addEventListener: noop },
        readValue: () => "", readValueFresh: async key => key === scope.STORAGE.token ? scope.state.token : stored,
        writeValueAsync: async (_key, value) => { stored = value; },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        bgmRequestPagedData: async () => { reads++; return { data: [] }; },
      }, ["bindEpisodeProgressChanges", "bindPlaybackReturn"]);
      scope.window.addEventListener = noop;
      const receive = scope.api.bindPlaybackReturn(noop);
      for (const id of [1001, 1002]) scope.api.applySingleEpisodeProgress(id, 2);
      stored = mode === "preflight" ? "0|other|2|77" : mode === "other account" ? "101|other|2|88|1002|0"
        : mode === "other subject" ? "202|other|2|77|2002|0" : "101|other|2|77|1002|0";
      if (mode === "live") receive(stored);
      if (mode === "own") await scope.state.notifyEpisodeChange(scope.api.captureCollectionOperationContext(), [1002], 2);
      const checking = scope.state.catchUpEpisodeChange();
      if (mode === "outdated") scope.state.accountVersion++;
      await checking;
      if (mode !== "outdated") receive(stored); // delayed duplicate
      await Promise.all(scope.timers.splice(0).map(timer => timer()));
      const full = mode === "missed" || mode === "other subject";
      assert.equal(reads, Number(full || mode === "live"), mode);
      assert.equal(scope.api.getEpisodeCollectionType(1001), full ? 0 : 2, mode);
      assert.equal(scope.api.getEpisodeCollectionType(1002), full || mode === "live" ? 0 : 2, mode);
    }
  });

  test(label + ": a batch and an earned watch catch a reset that committed just before their lock", async () => {
    for (const mode of ["batch", "batch unavailable", "auto", "auto unavailable", "auto other episode", "auto other account", "auto other subject", "auto known"]) {
      const batch = mode.startsWith("batch"), sent = [], locks = progressLocks();
      let reads = 0;
      const stored = mode === "auto other account" ? "101|peer|1|88|1001|0" : mode === "auto other subject"
        ? "202|peer|1|77|1001|0" : mode === "auto other episode" ? "101|peer|1|77|1002|0" : "101|peer|1|77|1001,1002";
      const scope = progressSandbox(source, extension, {
        navigator: { locks }, readValue: () => mode === "auto known" ? stored : "",
        document: { addEventListener: noop, querySelector: () => ({ value: "2" }) },
        readValueFresh: async key => {
          if (key === scope.STORAGE.token) return scope.state.token;
          if (key === scope.STORAGE.episodeChange && mode.endsWith("unavailable")) throw new Error("storage offline");
          return stored;
        },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        getCurrentNormalEpisode: () => scope.state.episodes[0],
        bgmRequestPagedData: async () => { reads++; return { data: [] }; },
        bgmRequest: async (_path, { body }) => { sent.push([Array.from(body.episode_id), body.type]); },
        writeValueAsync: async () => {},
      }, ["bindEpisodeProgressChanges", "bindPlaybackReturn"]);
      scope.window.addEventListener = noop;
      scope.api.bindPlaybackReturn(noop);
      if (batch) {
        for (const id of [1001, 1002]) scope.api.applySingleEpisodeProgress(id, 2);
        await scope.api.saveProgressFromInput();
      } else await scope.api.checkAutoWatchProgress();
      await new Promise(setImmediate);
      const paused = mode === "auto" || mode === "auto unavailable";
      assert.deepEqual(sent, batch ? [[[1001, 1002], 2]] : paused ? [] : [[[1001], 2]], mode);
      if (mode === "auto unavailable") {
        scope.readValueFresh = async () => "";
        await scope.api.checkAutoWatchProgress();
        assert.deepEqual(sent, [[[1001], 2]], "a transient read error is not a permanent manual cancellation");
      }
      assert.equal(reads, Number(batch), mode);
      assert.equal(locks.held.size, 0, mode);
    }
  });

  test(label + ": an unrelated notification cannot hide a reset from an automatic mark queued in another tab", async () => {
    for (const mode of ["other episode header", "other subject header", "other account header", "own header", "live header",
      "single", "several", "unchanged", "clock rollback", "late events", "known", "other episode", "other account", "other subject", "relay"]) {
      const locks = progressLocks(), video = { duration: 100, currentTime: 79 }, sent = [];
      let stored = "", now = 900000;
      const tab = (accountId = 77, subjectId = 101) => {
        const scope = progressSandbox(source, extension, {
          navigator: { locks }, Date: { now: () => now }, AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: 300,
          window: { setTimeout: noop, addEventListener: noop }, document: { addEventListener: noop },
          readValue: () => stored,
          readValueFresh: async key => key === scope.STORAGE.token ? scope.state.token : stored,
          writeValueAsync: async (_key, signal) => { stored = signal; },
          getActiveVideoElement: () => video, getCurrentNormalEpisode: () => scope.state.episodes[0],
          bgmRequest: async (_path, { body }) => sent.push([Array.from(body.episode_id), body.type]),
        }, ["bindEpisodeProgressChanges", "bindPlaybackReturn", "updateAutoWatchJumpState", "isNaturalAutoWatchTimeAdvance"]);
        Object.assign(scope.state, { accountId, subjectId });
        const receive = scope.api.bindPlaybackReturn(noop);
        const notify = (ids, type, batch, relay) => {
          const context = scope.api.captureCollectionOperationContext();
          if (type == null && !relay) context.progressRetry = {};
          return scope.state.notifyEpisodeChange(context, ids, type, batch, relay);
        };
        return { receive, notify, sample: time => { video.currentTime = time; return scope.api.checkAutoWatchProgress(); } };
      };
      const first = tab(mode === "other account" ? 88 : 77, mode === "other subject" ? 202 : 101);
      const undo = () => mode === "single" ? first.notify([1001], 0)
        : mode === "several" ? first.notify([1002, 1001], 0)
        : mode === "other episode" ? first.notify([1002], 0)
        : mode === "unchanged" ? first.notify([1001, 1002])
        : mode === "relay" ? first.notify([1001], undefined, undefined, true)
        : first.notify([1002], 0, [1001, 1002]);
      if (mode === "known") await undo();
      const player = tab();
      const last = mode === "own header" ? player : tab(mode === "other account header" ? 88 : 77,
        mode === "other subject header" ? 202 : 101);
      const gate = deferred();
      const lock = locks.request("biligumi-connector-progress-v1:101", () => gate.promise);
      await player.sample(79);
      const queued = player.sample(81);
      await new Promise(setImmediate);
      assert.equal(locks.held.size, 2, mode);
      if (mode !== "known") await undo();
      const earlier = stored;
      if (mode === "clock rollback") now -= 500000;
      await last.notify([1002], 2);
      if (mode === "live header") player.receive(stored);
      gate.resolve();
      await Promise.all([queued, lock]);
      const cancelled = !["known", "other episode", "other account", "other subject", "relay"].includes(mode);
      assert.deepEqual(sent, cancelled ? [] : [[[1001], 2]], mode);
      if (cancelled) {
        await player.sample(82);
        assert.equal(sent.length, 0, mode);
        await player.sample(70);
        const crossing = player.sample(81);
        if (mode === "late events") {
          player.receive("202|stale|1|77|2002|2");
          player.receive(earlier);
        }
        if (mode === "live header") player.receive(earlier);
        await crossing;
        assert.deepEqual(sent, [[[1001], 2]], "the next real crossing still counts: " + mode);
      }
      await new Promise(setImmediate);
      assert.equal(locks.held.size, 0, mode);
    }
  });

  test(label + ": an older save queued behind a verified deletion cannot edit its replacement", async () => {
    for (const mode of ["single", "batch", "automatic", "rating", "reset", "renewed", "delivered", "other subject", "other account"]) {
      const locks = progressLocks(), entered = deferred(), publish = deferred(), gate = deferred();
      const sent = [], fragments = [];
      const original = { "BV1|season:1:1-12|101|1|77": { completed: [1], updatedAt: Date.now() } };
      let stored = "";
      const tab = (deleting = false) => {
        const scope = progressSandbox(source, extension, {
          ...extractConstants(source, ["COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS", "COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES", "MAX_COLLECTION_SEGMENTS"]),
          navigator: { locks }, BINDINGS_LOCK_NAME: "storage", URL,
          API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: {}, bgmApiRetryRequests: new Map(), REQUEST_MAX_RETRIES: 0,
          window: { setTimeout: noop, addEventListener: noop },
          document: { addEventListener: noop, querySelector: () => ({ value: mode === "reset" ? "0" : "1" }) },
          getCurrentRouteSelectionKey: () => "page-A", getCurrentUsername: async () => "account_A",
          requestBangumiFirstPartyDelete: async () => {},
          getCurrentNormalEpisode: () => scope.state.episodes[0],
          recordCurrentCollectionSegmentProgressIfNeeded: async (_ready, context) => {
            context.revalidateBinding = authorize => scope.api.withBindingsLock(async () => { await authorize(); return true; });
            return true;
          },
          readJsonValueFresh: async key => key === scope.STORAGE.collectionSegmentProgress
            ? structuredClone(fragments.at(-1)?.[1] ?? original) : {},
          writeJsonValueAsync: async (key, value) => {
            if (key === scope.STORAGE.collectionSegmentProgress) fragments.push([deleting, structuredClone(value)]);
          },
          readValue: () => stored,
          readValueFresh: async key => {
            if (key === scope.STORAGE.token) {
              if (!deleting && mode === "rating") await gate.promise;
              return scope.state.token;
            }
            return key === scope.STORAGE.episodeChange ? stored : "";
          },
          writeValueAsync: async (_key, value) => {
            if (deleting) { entered.resolve(); await publish.promise; }
            stored = value;
          },
          bgmRequestOnce: async (method, _url, data) => { sent.push([method, JSON.parse(data)]); return null; },
        }, ["bindEpisodeProgressChanges", "bindPlaybackReturn", "withBindingsLock", "deleteCollection",
          "normalizeCollectionSegmentProgress", "updateStoredCollectionSegmentProgress", "clearCollectionSegmentProgressForSubject",
          "bgmRequest", "bgmRequestWithRetry", "beginCollectionWrite", "assertBgmReplayAllowed",
          "buildBgmApiUrl", "isRelayEligibleTransportError", "isBgmApiRelayScopeActive",
          "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent", "applyBgmApiRequestScope", "isRetryableApiError"]);
        scope.state.accountVersion = 1;
        if (deleting && mode === "renewed") scope.state.token = "TOKEN_B";
        if (deleting && mode === "other account") scope.state.accountId = 88;
        if (deleting && mode === "other subject") scope.state.subjectId = 202;
        const receive = scope.api.bindPlaybackReturn(noop);
        return { ...scope, receive };
      };
      const player = tab(), peer = tab(true);
      const deleting = peer.api.deleteCollection(peer.state.subjectId);
      await entered.promise;
      const busy = locks.request("storage", () => gate.promise);
      const { api } = player;
      const saving = mode === "batch" || mode === "reset" ? api.saveProgressFromInput()
        : mode === "rating" ? api.writeCollectionEdit(api.captureCollectionOperationContext(), { rate: 5 }, "saving")
        : mode === "automatic" ? api.checkAutoWatchProgress() : api.toggleEpisode(1001, false);
      await new Promise(setImmediate);
      publish.resolve();
      await deleting;
      if (mode === "delivered") player.receive(stored);
      const creating = peer.api.writeCollectionEdit(peer.api.captureCollectionOperationContext(), { type: 3, rate: 9 }, "creating");
      await new Promise(setImmediate);
      gate.resolve();
      await Promise.all([busy, saving, creating]);
      await new Promise(setImmediate);
      const unrelated = mode.startsWith("other");
      assert.deepEqual(sent.filter(([method]) => method === "PATCH"), unrelated
        ? [["PATCH", { episode_id: [1001], type: 2 }]] : [], mode);
      assert.deepEqual(sent.filter(([method]) => method === "POST"), [["POST", { type: 3, rate: 9 }]], mode);
      const { subjectId, accountId } = peer.state;
      const marker = "created|" + subjectId + "|" + accountId;
      const updatedAt = peer.api.getCollectionWriteState(subjectId).collectionCreatedAt;
      assert.ok(Number.isSafeInteger(updatedAt));
      const created = { [marker]: { completed: [], updatedAt } };
      assert.deepEqual(fragments, unrelated ? [[true, { ...original, ...created }]] : [[true, {}], [true, created]], mode);
      assert.equal(player.state.collection?.type, unrelated ? 3 : undefined, mode);
      assert.equal(peer.state.collection?.rate, 9, mode);
      assert.equal(locks.held.size, 0, mode);
    }
  });

  test(label + ": a carried undo can refresh the episode grid after sleep without overriding a rewatch", async () => {
    for (const mode of ["single", "batch", "timer", "reset", "direct", "live", "other series", "unrelated", "known",
      "rewatch", "lag", "retry", "changed", "other episode"]) {
      const timers = [];
      let stored = "", focused = false, focus, beforeResume = true, reads = 0;
      const shared = {
        readValueFresh: async key => key === scope.STORAGE.episodeChange ? stored : scope.state.token,
        writeValueAsync: async (_key, value) => { stored = value; },
      };
      const scope = progressSandbox(source, extension, {
        ...shared, document: { hasFocus: () => focused, querySelector: () => ({ value: "1" }) },
        window: {
          addEventListener: (event, callback) => { if (event === "focus") focus = callback; },
          setTimeout: (callback, ms) => timers.push({ ms, callback }),
        },
        bgmRequest: async (path, options) => path.startsWith("/v0/subjects/") ? { id: 101 }
          : options?.method === "PATCH" ? null : { type: 3 },
        bgmRequestPagedData: async path => {
          if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
          // The first read after the local save hasn't caught up yet.
          if (beforeResume) return { data: [] };
          reads++;
          if (mode === "retry" && reads === 2) throw new Error("offline");
          const both = mode === "rewatch" || (mode === "lag" && reads > 1) || (mode === "changed" && reads === 1);
          const ids = mode === "direct" || mode === "other series" ? [] : both ? [1001, 1002] : [1002];
          return { data: ids.map(id => ({ episode: { id }, type: 2 })) };
        },
        getCurrentNormalEpisode: () => null, getEpisodeDisplayNo: ep => ep.sort, getEpisodeAirState: () => "aired",
        renderLongVideoEpisodeHint: () => "", renderAutoProgressModeToggle: () => "", escapeHtml: String,
      }, ["bindEpisodeProgressChanges", "renderEpisodeGrid", "getEpisodeCollectionTypes", "getWatchedCount", "getProgressInfo"], true);
      const receive = scope.api.bindEpisodeProgressChanges();
      const peer = progressSandbox(source, extension, { ...shared, window: { addEventListener: noop } }, ["bindEpisodeProgressChanges"]);
      scope.state.accountVersion = peer.state.accountVersion = 1;
      peer.api.bindEpisodeProgressChanges();
      const send = (id, type, all) => peer.state.notifyEpisodeChange(peer.api.captureCollectionOperationContext(), [id], type, all);
      const check = (...ids) => {
        const grid = scope.api.renderEpisodeGrid();
        assert.deepEqual([...grid.matchAll(/data-episode-id="(\d+)" data-done="1"/g)].map(match => Number(match[1])), ids, mode);
        assert.ok(grid.includes(ids.length + "/2 已看"), mode);
        assert.match(grid, new RegExp('data-role="progress"[^>]*value="' + ids.length + '"'), mode);
      };
      const run = async delays => {
        for (const timer of timers.filter(item => delays.includes(item.ms))) {
          timers.splice(timers.indexOf(timer), 1);
          await timer.callback();
        }
        await new Promise(setImmediate);
      };
      if (mode === "known") {
        await send(1001, 0);
        receive(stored);
      }
      if (mode === "batch" || mode === "timer") {
        await scope.api.saveProgressFromInput();
        if (mode === "batch") await run([900]);
      } else await scope.api.toggleEpisode(1001, false);
      check(1001);
      const prior = stored;
      if (mode === "unrelated") peer.state.subjectId = 202;
      if (mode !== "known") await send(mode === "other episode" ? 1002 : 1001, 0, mode === "reset" ? [1001, 1002] : undefined);
      if (mode === "live") receive(stored);
      if (mode === "rewatch" || mode === "lag") await send(1001, 2);
      peer.state.subjectId = mode === "other series" ? 202 : 101;
      if (mode !== "direct") await send(mode === "other series" ? 2001 : 1002, 2);
      beforeResume = false;
      focused = true;
      focus();
      receive(stored, true, prior);
      await run([250]);
      if (mode === "lag") check(1001, 1002);
      await run([600]);
      if (mode === "retry" || mode === "changed") {
        check(1001, 1002);
        focus();
        await run([250]);
        await run([600]);
      }
      if (mode === "direct" || mode === "other series") check();
      else if (["known", "unrelated", "rewatch", "lag", "other episode"].includes(mode)) check(1001, 1002);
      else check(1002);
      if (mode === "timer") {
        await run([900]);
        check(1002);
      }
      if (["known", "unrelated", "direct", "live", "other episode"].includes(mode)) assert.equal(reads, 1, mode);
    }
  });

  test(label + ": a verified collection removal retires old progress across tabs without blocking a new collection", async () => {
    for (const mode of ["auto", "single", "batch", "late", "recreated", "other account", "other subject", "error", "storage"]) {
      const calls = [], locks = progressLocks(), gate = deferred();
      let stored = "", now = 1000000;
      const tab = (accountId = 77, subjectId = 101) => {
        const scope = progressSandbox(source, extension, {
          navigator: { locks }, Date: { now: () => now }, window: { setTimeout: noop, addEventListener: noop },
          document: { addEventListener: noop, querySelector: () => ({ value: "1" }) },
          readValue: () => stored, readValueFresh: async key => key === scope.STORAGE.token ? scope.state.token : stored,
          writeValueAsync: async (_key, signal) => {
            if (mode === "storage") throw new Error("offline");
            stored = signal;
          },
          getCurrentNormalEpisode: () => scope.state.episodes[0],
          getCurrentUsername: async () => "account_A",
          requestBangumiFirstPartyDelete: async () => {
            if (mode === "error") throw new Error("not verified");
          },
          bgmRequest: async (_path, { body }) => { if (body.episode_id) calls.push([...body.episode_id]); },
        }, ["bindEpisodeProgressChanges", "bindPlaybackReturn", "deleteCollection", "mergePendingCollection"]);
        Object.assign(scope.state, { accountId, subjectId, accountVersion: 1 });
        const receive = scope.api.bindPlaybackReturn(noop);
        return { ...scope, receive };
      };
      const player = tab(), peer = tab(mode === "other account" ? 88 : 77, mode === "other subject" ? 202 : 101);
      await player.api.writeCollectionEdit(player.api.captureCollectionOperationContext(), { rate: 5 }, "saving");
      assert.equal(player.api.mergePendingCollection(null).rate, 5, "a transient 404 is not a deletion");
      player.state.busy = false;
      player.state.busyOwner = null;
      const lock = locks.request("biligumi-connector-progress-v1:101", () => gate.promise);
      const queued = mode === "single" ? player.api.toggleEpisode(1001, false)
        : mode === "batch" ? player.api.saveProgressFromInput() : player.api.checkAutoWatchProgress();
      await new Promise(setImmediate);
      if (mode === "error") await assert.rejects(peer.api.deleteCollection(101), /not verified/);
      else {
        await peer.api.deleteCollection(peer.state.subjectId);
        assert.equal(peer.state.collection, null, "an unavailable notification cannot undo a successful deletion");
      }
      const removed = stored;
      if (mode === "late") {
        now += 5 * 60 * 1000 + 1;
        const other = tab(88, 202);
        await other.state.notifyEpisodeChange(other.api.captureCollectionOperationContext(), [2002], 2);
      }
      if (mode === "recreated") {
        await peer.api.writeCollectionEdit(peer.api.captureCollectionOperationContext(), { type: 3 }, "creating");
        peer.receive(removed);
        assert.equal(peer.state.collection.type, 3);
        player.receive(removed);
      }
      gate.resolve();
      await Promise.all([queued, lock]);
      await new Promise(setImmediate);
      const retired = !["other account", "other subject", "error", "storage"].includes(mode);
      assert.deepEqual(calls, retired ? [] : [[1001]], mode);
      if (retired) {
        assert.equal(player.state.pendingCollection, null);
        assert.equal(player.state.collection, null);
        assert.equal(player.state.collectionStatusKnown, false, "require a private read before recreating");
        assert.equal(player.state.busy, false);
        player.state.collection = { type: 3, rate: 0 };
        player.state.collectionStatusKnown = true;
        player.receive("202|later|1|88|2002|2");
        player.receive(removed);
        assert.equal(player.state.collection.rate, 0, "a delayed duplicate cannot remove a replacement");
      }
      assert.equal(locks.held.size, 0, mode);
      assert.doesNotMatch(removed, /TOKEN_A|account_A/);
    }
  });

  for (const mode of ["lost reply", "blocked save", "failed recreation", "blocked save and failed recreation"]) {
    test(label + ": a verified deletion retires progress older than a waiting POST (" + mode + ")", async () => {
      const queued = mode.startsWith("blocked"), rejected = mode.endsWith("failed recreation");
      const locks = progressLocks(), waiting = deferred(), publish = deferred(), sent = [];
      let stored = "", now = 90_000_000, removed = false;
      const page = progressSandbox(source, extension, {
        Date: { now: () => now }, navigator: { locks }, BINDINGS_LOCK_NAME: "storage", URL,
        API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: {}, REQUEST_MAX_RETRIES: 0, REQUEST_DEDUP_TTL: 1,
        window: { setTimeout: noop, addEventListener: noop },
        document: { addEventListener: noop, querySelector: () => ({ value: queued ? "1" : "0" }) },
        getCurrentRouteSelectionKey: () => "page-A", readValue: () => stored,
        readValueFresh: async key => key === page.STORAGE.token ? page.state.token : key === page.STORAGE.episodeChange ? stored : "",
        writeValueAsync: async (_key, value) => { stored = value; },
        bgmRequestOnce: async (method, url, data) => {
          if (method === "GET") return url.includes("/v0/subjects/") ? { id: 101 } : removed ? null : { type: 3 };
          const body = JSON.parse(data);
          sent.push([method, body.type, ...(body.episode_id || [])]);
          if (method === "POST") {
            if (rejected) throw Object.assign(new Error("rejected creation"), { status: 400 });
            removed = false;
          } else if (sent.length === 1) throw Object.assign(new Error("lost watch reply"), { status: 503 });
          return null;
        },
        bgmRequestPagedData: async path => path.startsWith("/v0/episodes?") ? { data: page.state.episodes } : { data: [], notFound: removed },
      }, ["bindEpisodeProgressChanges", "bindPlaybackReturn", "withBindingsLock", "updateCollection",
        "bgmRequest", "bgmRequestWithRetry", "beginCollectionWrite", "assertBgmReplayAllowed", "buildBgmApiUrl",
        "isRelayEligibleTransportError", "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent",
        "applyBgmApiRequestScope", "isRetryableApiError"], true);
      const { api, state } = page;
      state.accountVersion = 1;
      api.bindPlaybackReturn(noop);
      const release = deferred();
      let saving, holding;
      if (queued) {
        holding = locks.request("biligumi-connector-progress-v1:101", { mode: "exclusive" }, () => release.promise);
        saving = api.saveProgressFromInput();
        await new Promise(setImmediate);
        assert.match(state.message, /正在等待其他标签页/);
      } else {
        await api.toggleEpisode(1001, false).catch(api.showError);
        assert.match(state.error, /lost watch reply/);
      }
      removed = true;
      await api.loadSubjectBundle(null, undefined, "", true);
      assert.equal(state.collection, null);
      // Another tab verified the deletion. Its receipt is still under the
      // storage lock when the user creates a replacement on this page.
      const verifiedAt = ++now;
      const notice = api.withBindingsLock(async () => {
        waiting.resolve();
        await publish.promise;
        stored = "101|peer|1|77||deleted||||" + JSON.stringify([["peer:1", 77, 101, verifiedAt]]);
      });
      await waiting.promise;
      now++;
      const creating = api.updateCollection({ type: 3 });
      await new Promise(setImmediate);
      const expected = queued ? [] : [["PATCH", 2, 1001]];
      assert.deepEqual(sent, expected);
      publish.resolve();
      await Promise.all([notice, creating.catch(api.showError)]);
      if (rejected) {
        assert.match(state.error, /rejected creation/);
        removed = false; // Another page successfully re-created the collection.
        await api.loadSubjectBundle(null, undefined, "", true);
      }
      assert.equal(state.collection?.type, 3);
      release.resolve();
      await Promise.all([holding, saving]);
      if (!queued) await api.saveProgressFromInput();
      expected.push(["POST", 3]);
      assert.deepEqual(sent, expected, "the old save and lost reply cannot modify the replacement");
      assert.equal(api.getEpisodeCollectionType(1001), 0);
      if (queued) {
        await api.saveProgressFromInput();
        assert.deepEqual(sent, [...expected, ["PATCH", 2, 1001]], "a new explicit save can still run");
      }
      await new Promise(setImmediate);
      assert.equal(locks.held.size, 0);
    });
  }

  test(label + ": a verified removal retires a queued count even if the panel already saw the 404", async () => {
    const locks = progressLocks(), release = deferred(), sent = [];
    let removed = false;
    const page = progressSandbox(source, extension, {
      navigator: { locks }, window: { setTimeout: noop, addEventListener: noop },
      document: { querySelector: () => ({ value: "1" }) },
      readValueFresh: async key => key === page.STORAGE.token ? page.state.token : "",
      bgmRequest: async (path, { body }) => {
        if (!body) return path.startsWith("/v0/subjects/") ? { id: 101 } : removed ? null : { type: 3 };
        sent.push([body.type, ...body.episode_id]);
      },
      bgmRequestPagedData: async path => path.startsWith("/v0/episodes?") ? { data: page.state.episodes } : { data: [], notFound: removed },
    }, ["bindEpisodeProgressChanges"], true);
    const { api, state } = page;
    state.accountVersion = 1;
    const receive = api.bindEpisodeProgressChanges();
    const held = locks.request("biligumi-connector-progress-v1:101", { mode: "exclusive" }, () => release.promise);
    const saving = api.saveProgressFromInput();
    await new Promise(setImmediate);
    assert.match(state.message, /正在等待其他标签页/);
    const refresh = () => api.loadSubjectBundle(null, undefined, "", true);
    removed = true;
    await refresh();
    assert.equal(state.collection, null);
    receive("101|peer|1|77||deleted||||" + JSON.stringify([["peer:1", 77, 101, Date.now()]]));
    removed = false; // Another page creates a replacement.
    await refresh();
    assert.equal(state.collection?.type, 3);
    release.resolve();
    await Promise.all([held, saving]);
    assert.deepEqual(sent, [], "the old count cannot modify a peer's replacement");
    assert.equal(api.getEpisodeCollectionType(1001), 0);
    await api.saveProgressFromInput();
    assert.deepEqual(sent, [[2, 1001]], "a new count can still modify the replacement");
  });

  test(label + ": only a successful creation starts a new set of fragments for the verified account", async () => {
    for (const mode of ["create", "failed", "storage", "switched", "edit"]) {
      const writes = [], scopes = [], started = deferred(), resume = deferred();
      const page = progressSandbox(source, extension, {
        Date: { now: () => 90_000_000 }, window: { setTimeout: noop },
        clearCollectionSegmentProgressForSubject: async (id, owner, current, canCommit, _lock, _snapshot, options) => {
          started.resolve();
          await resume.promise;
          if (!current() || !await canCommit()) return false;
          scopes.push([id, owner, options.createdAt]);
          if (mode === "storage") throw new Error("local storage unavailable");
          return true;
        },
        bgmRequest: async (path, { method = "GET" }) => {
          if (method === "GET") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3, rate: 9 };
          writes.push(method);
          if (mode === "failed") throw new Error("creation rejected");
          return page.api.trackCollectionWrite(Promise.resolve(), 101, page.state.accountVersion);
        },
        bgmRequestPagedData: async path => ({ data: path.startsWith("/v0/episodes?") ? page.state.episodes : [] }),
      }, ["updateCollection"], true);
      const { api, state } = page;
      state.accountVersion = 1;
      if (mode !== "edit") state.collection = null;
      const request = api.updateCollection(mode === "edit" ? { rate: 9 } : { type: 3 });
      if (mode === "failed") await assert.rejects(request, /creation rejected/);
      else {
        if (mode !== "edit") {
          await started.promise;
          assert.equal(state.collection, null, "playback waits for the local fragment boundary");
          if (mode === "switched") changeContext(page, "token");
        }
        resume.resolve();
        await request;
      }
      assert.deepEqual(writes, [mode === "edit" ? "PATCH" : "POST"]);
      assert.deepEqual(scopes, ["create", "storage"].includes(mode) ? [[101, 77, 90_000_000]] : []);
      if (mode === "switched") assert.equal(state.collection.comment, "B");
      if (mode === "storage") {
        assert.equal(state.collection?.type, 3, "storage trouble cannot undo a successful POST");
        assert.match(state.error, /分段/);
      }
    }
  });

  test(label + ": switching subjects cannot pin split playback to a creation cached at startup", async () => {
    const now = 180_000_000;
    const marker = "created|101|77", key = "BVTEST|split|101|1|77";
    const receipt = (seq, time) => "101|peer|" + seq + "|77||deleted||||" + JSON.stringify([["peer:" + seq, 77, 101, time]]);
    for (const mode of ["other subject", "renewed", "late receipt", "missing", "offline"]) {
      const rule = { id: "split", subjectId: 101, autoProgress: true, sourceEnd: 1, segmentCount: 2 };
      const part = { bvid: "BVTEST", partNo: 1, episodeNo: 1, fragmentIndex: 1, fragmentCount: 2, segmentCount: 2 };
      let signal = "", offline = mode === "offline";
      let progress = mode === "missing" ? {} : { [marker]: { completed: [], updatedAt: now - 100 } };
      const scope = bundleSandbox(source, extension, {
        Date: { now: () => now }, window: { addEventListener: noop, setTimeout: noop },
        document: { addEventListener: noop, getElementById: () => null, hasFocus: () => false },
        readValue: () => signal, readValueFresh: async key => key === scope.STORAGE.token ? scope.state.token : signal,
        readJsonValueFresh: async key => {
          if (key !== scope.STORAGE.collectionSegmentProgress) return {};
          if (offline) throw new Error("storage unavailable");
          return structuredClone(progress);
        },
        writeJsonValueAsync: async (_key, value) => { progress = structuredClone(value); },
        getCurrentCollectionPartContext: () => part, getCollectionMappingRule: () => rule,
        getCollectionMappingResolution: () => ({ rule }), getCollectionMappedEpisodeNo: () => 1,
        normalizeCollectionMappings: value => value, sameCollectionMappingRule: () => true, isAutoWatchPageAllowed: async () => true,
      }, ["bindPlaybackReturn", "bindEpisodeProgressChanges", "updateStoredCollectionSegmentProgress",
        "getCollectionSegmentProgressKey", "getCollectionSegmentCount", "recordCurrentCollectionSegmentProgressIfNeeded"]);
      const { api, state } = scope;
      Object.assign(state, { subjectId: 202, accountVersion: 1, collection: null, collectionStatusKnown: false,
        collectionSegmentProgress: mode === "late receipt" ? {} : { [marker]: { completed: [], updatedAt: now - 300 } } });
      const receive = api.bindPlaybackReturn(noop);
      // Another tab deletes and recreates 101 while this player is elsewhere.
      if (mode !== "late receipt") receive(signal = receipt(1, now - 200));
      if (mode === "renewed") {
        api.setAccessTokenState("TOKEN_A_RENEWED");
        Object.assign(state, { accountId: 77, username: "account_A" });
      }
      state.subjectId = 101;
      await api.loadSubjectBundle();
      assert.equal(state.collection?.type, 3, mode);
      assert.equal(api.getCollectionWriteState(101).collectionCreatedAt, offline || mode === "missing" ? undefined : now - 100, mode);
      if (mode === "late receipt") receive(signal = receipt(1, now - 200));
      assert.equal(state.collection?.type, 3, mode);
      offline = false;
      await api.loadSubjectBundle(null, undefined, "", true);
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
      assert.deepEqual(progress[key]?.completed, [1], mode);
      Object.assign(part, { partNo: 2, fragmentIndex: 2 });
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true, mode);
      receive(signal = receipt(2, now - 10));
      assert.equal(state.collection, null, "a genuinely later removal still takes effect");
      assert.equal(api.getCollectionWriteState(101).collectionCreatedAt, undefined);
    }
  });

  test(label + ": a delayed creation marker cannot revive an old load or overtake a new queue", async () => {
    for (const mode of ["account", "route", "queue", "deletion"]) {
      const started = deferred(), release = deferred(), now = 180_000_000;
      const scope = bundleSandbox(source, extension, {
        Date: { now: () => now },
        readJsonValueFresh: async name => {
          assert.equal(name, scope.STORAGE.collectionSegmentProgress);
          started.resolve();
          await release.promise;
          return { "created|101|77": { completed: [], updatedAt: now - 1 } };
        },
      });
      const { state, api } = scope;
      Object.assign(state, {
        accountVersion: 1, collection: null, collectionStatusKnown: false, catchUpEpisodeChange: async () => true,
      });
      const writes = api.getCollectionWriteState(101);
      const loading = api.loadSubjectBundle();
      await started.promise;
      if (mode === "account") changeContext(scope, "token");
      if (mode === "route") changeContext(scope, "route");
      if (mode === "queue") state.manualProgressWrites.set("1:101", {});
      if (mode === "deletion") api.retireCollectionProgress(writes, 101);
      release.resolve();
      await loading;
      assert.equal(writes.collectionCreatedAt, undefined, mode);
      if (mode === "account" || mode === "route") assert.equal(state.collection.comment, "B", mode);
    }
  });

  test(label + ": a private refresh after a 404 can date a replacement without shielding an old queue or editor", async () => {
    for (const mode of ["queued count", "open editor", "initial 404", "refresh 404"]) {
      const now = 180_000_000, locks = progressLocks(), release = deferred(), sent = [];
      let present = mode !== "initial 404", created = now - 300, signal = "";
      const page = progressSandbox(source, extension, {
        Date: { now: () => now }, navigator: { locks }, window: { setTimeout: noop, addEventListener: noop },
        document: { querySelector: () => ({ value: "1" }), addEventListener: noop, hasFocus: () => false },
        readValue: () => signal, readValueFresh: async key => key === page.STORAGE.token ? page.state.token : signal,
        readJsonValueFresh: async key => key === page.STORAGE.collectionSegmentProgress
          ? { "created|101|77": { completed: [], updatedAt: created } } : {},
        bgmRequest: async (path, { body }) => {
          if (!body) return path.startsWith("/v0/subjects/") ? { id: 101 } : present ? { type: 3 } : null;
          sent.push([body.type, ...body.episode_id]);
        },
        bgmRequestPagedData: async path => path.startsWith("/v0/episodes?") ? { data: page.state.episodes } : { data: [], notFound: !present },
      }, ["bindPlaybackReturn", "bindEpisodeProgressChanges"], true);
      const { state, api } = page;
      Object.assign(state, { accountVersion: 1, collection: null, collectionStatusKnown: false });
      const receive = api.bindPlaybackReturn(noop);
      const refresh = () => api.loadSubjectBundle(null, undefined, "", true);
      await api.loadSubjectBundle();
      let held, saving, editor;
      if (mode === "queued count") {
        held = locks.request("biligumi-connector-progress-v1:101", { mode: "exclusive" }, () => release.promise);
        saving = api.saveProgressFromInput();
        await new Promise(setImmediate);
        assert.match(state.message, /正在等待其他标签页/);
      }
      if (mode === "open editor") {
        editor = { ...api.captureCollectionOperationContext().pageContext, subjectId: 101, initialCollection: state.collection };
        state.collectionEditorContext = editor;
        state.collectionEditorOpen = true;
      }
      // Another tab's verified removal notice is late. This player reads
      // the 404 and then a peer's successful POST before the notice arrives.
      if (present) {
        present = false;
        await refresh();
      }
      assert.equal(state.collection, null, mode);
      assert.equal(state.collectionStatusKnown, true);
      created = now - 100;
      present = true;
      await refresh();
      assert.equal(state.collection?.type, 3, mode);
      receive(signal = "101|peer|1|77||deleted||||" + JSON.stringify([["peer:1", 77, 101, now - 200]]));
      if (editor) assert.equal(editor.removed, true, mode);
      else if (!saving) {
        assert.equal(state.collection?.type, 3, mode);
        assert.equal(api.getCollectionWriteState(101).collectionCreatedAt, created, mode);
      }
      if (!state.collection) await refresh();
      release.resolve();
      await Promise.all([held, saving]);
      assert.deepEqual(sent, [], mode);
      assert.equal(locks.held.size, 0, mode);
      receive(signal = "101|peer|2|77||deleted||||" + JSON.stringify([["peer:2", 77, 101, now - 10]]));
      assert.equal(state.collection, null, mode);
    }
  });

  test(label + ": a fresh player uses only its own creation marker to date a delayed removal", async () => {
    for (const mode of ["fresh", "refresh", "other subject", "other account", "future", "expired", "later", "existing"]) {
      const now = 180_000_000;
      const scope = progressSandbox(source, extension, {
        Date: { now: () => now }, window: { setTimeout: noop, addEventListener: noop },
        document: { addEventListener: noop, querySelector: () => null },
        readValue: () => "", readValueFresh: async () => "",
        readJsonValueFresh: async name => name === scope.STORAGE.collectionSegmentProgress ? { [key]: { completed: [], updatedAt } } : {},
      }, ["bindEpisodeProgressChanges", "bindPlaybackReturn"], true);
      const { state, api } = scope;
      const key = mode === "other subject" ? "created|202|77" : mode === "other account" ? "created|101|88" : "created|101|77";
      const updatedAt = mode === "future" ? now + 1 : mode === "expired" ? now - 86_400_001 : now - 2;
      state.collectionSegmentProgress = {};
      if (mode !== "existing") Object.assign(state, { collection: null, collectionStatusKnown: false });
      const receive = api.bindPlaybackReturn(noop);
      await api.loadSubjectBundle();
      if (mode === "refresh") await api.loadSubjectBundle(null, undefined, "", true);
      assert.equal(state.collection?.type, 3, mode);
      const removed = mode === "later" ? now - 1 : now - 3;
      receive("101|peer|1|77||deleted||||" + JSON.stringify([["peer:1", 77, 101, removed]]));
      const replacement = mode === "fresh" || mode === "refresh";
      assert.equal(state.collectionStatusKnown, replacement, mode);
      assert.equal(state.collection?.type, replacement ? 3 : undefined, mode);
    }
  });

  test(label + ": a recent metadata PATCH is not a replacement for a removed collection", async () => {
    const scope = progressSandbox(source, extension, {
      Date: { now: () => 90_000_000 }, bgmRequest: async () => null,
      window: { setTimeout: noop, addEventListener: noop }, document: { addEventListener: noop },
    }, ["bindEpisodeProgressChanges"]);
    const { state, api } = scope;
    const receive = api.bindEpisodeProgressChanges();
    await api.writeCollectionEdit(api.captureCollectionOperationContext(), { rate: 8 }, "saving");
    assert.equal(state.pendingCollection.rate, 8);
    receive("101|peer|1|77||deleted||||" + JSON.stringify([["peer:1", 77, 101, 89_999_999]]));
    assert.equal(state.pendingCollection, null);
    assert.equal(state.collection, null);
    assert.equal(state.collectionStatusKnown, false);
  });

  for (const mode of ["late mark", "late undo", "early mark", "early undo", "old reply", "mixed"]) {
    test(label + ": a delayed deletion preserves only the replacement's progress receipts (" + mode + ")", async () => {
      const locks = progressLocks(), store = new Map(), watched = new Set(), submitted = [];
      const sent = deferred(), reply = deferred(), verifying = deferred(), verified = deferred();
      const undo = mode.endsWith("undo"), old = mode === "old reply" || mode === "mixed";
      let now = 90_000_000, stored = "", exists = true;
      const tab = role => {
        const page = progressSandbox(source, extension, {
          Date: { now: () => now }, navigator: { locks }, BINDINGS_LOCK_NAME: "storage",
          window: { addEventListener: noop, setTimeout: noop },
          document: { addEventListener: noop, querySelector: () => ({ value: undo ? "1" : "0" }) },
          getCurrentUsername: async () => "account_A", readValue: () => stored,
          readValueFresh: async key => key === page.STORAGE.token ? page.state.token : key === page.STORAGE.episodeChange ? stored : "",
          writeValueAsync: async (_key, value) => { stored = value; },
          readJsonValueFresh: async (key, fallback) => store.get(key) ?? fallback,
          writeJsonValueAsync: async (key, value) => store.set(key, value),
          requestBangumiFirstPartyDelete: async (_id, _user, _token, context) => {
            exists = false;
            watched.clear();
            context.deletionCompletedAt = ++now;
            verifying.resolve();
            await verified.promise; // The original account's 404 arrives late.
            await context.onVerifiedDeletion();
          },
          bgmRequest: async (path, { method = "GET", body }) => {
            if (method === "GET") return path.startsWith("/v0/subjects/") ? { id: 101 } : exists ? { type: 3 } : null;
            if (method === "POST") exists = true;
            else {
              if (role === "reader") submitted.push([body.type, ...body.episode_id]);
              for (const id of body.episode_id) body.type === 2 ? watched.add(id) : watched.delete(id);
              if (role === "old") sent.resolve();
            }
            return page.api.trackCollectionWrite(role === "old" ? reply.promise : Promise.resolve(), 101, page.state.accountVersion);
          },
          bgmRequestPagedData: async path => {
            if (path.startsWith("/v0/episodes?")) return { data: page.state.episodes };
            // A stale replica already appears to match the explicit target.
            const ids = role === "reader" ? undo ? [1001] : [] : [...watched];
            return { data: ids.map(id => ({ episode: { id }, type: 2 })), notFound: !exists };
          },
        }, ["bindEpisodeProgressChanges", "bindPlaybackReturn", "withBindingsLock", "deleteCollection", "updateCollection",
          "updateStoredCollectionSegmentProgress", "clearCollectionSegmentProgressForSubject"], true);
        page.state.accountVersion = 1;
        page.api.bindPlaybackReturn(noop);
        return page;
      };
      const creator = tab("creator"), deleting = tab("deleting");
      const pending = old && tab("old").api.toggleEpisode(1002, false);
      if (old) await sent.promise;
      const removal = deleting.api.deleteCollection(101);
      await verifying.promise;
      if (mode.startsWith("early")) { verified.resolve(); await removal; }
      await creator.api.loadSubjectBundle(null, undefined, "", true);
      assert.equal(creator.state.collection, null);
      now += 100;
      await creator.api.updateCollection({ type: 3 });
      now += 100;
      if (mode !== "old reply") await creator.api.toggleEpisode(1001, false);
      if (undo) { now += 100; await creator.api.toggleEpisode(1001, true); }
      now += 100;
      reply.resolve();
      await pending;
      now += 100;
      verified.resolve();
      await removal;
      const rows = JSON.parse(stored.split("|")[10] || "[]");
      assert.equal(rows.length, mode === "old reply" ? 0 : 1);
      if (rows.length) {
        assert.equal(rows[0].length, 6, "other tabs still receive the original progress row");
        assert.deepEqual(JSON.parse(stored.split("|")[12]), [[rows[0][0], 77, 101, creator.api.getCollectionWriteState(101).collectionCreatedAt]]);
      }
      const reader = tab("reader");
      Object.assign(reader.state, { collection: null, collectionStatusKnown: false });
      await reader.api.loadSubjectBundle();
      assert.equal(reader.api.getEpisodeCollectionType(1001), undo ? 2 : 0);
      await reader.api.saveProgressFromInput();
      assert.deepEqual(submitted, mode === "old reply" ? [] : [[undo ? 2 : 0, 1001]]);
      assert.deepEqual([...watched], undo ? [1001] : []);
    });
  }

  for (const mode of ["single", "batch"]) {
    for (const event of ["older deletion", "newer deletion", "user cancelled", "new mark", "other account", "missing receipt"]) {
      test(label + ": an older removal cannot cancel a new collection's relay choice (" + mode + ", " + event + ")", async () => {
        const locks = progressLocks(), asked = deferred(), choice = deferred(), sent = [], store = new Map();
        let stored = "", now = 90_000_000;
        const tab = () => {
          const page = progressSandbox(source, extension, {
            Date: { now: () => now }, navigator: { locks }, BINDINGS_LOCK_NAME: "storage",
            window: { addEventListener: noop, setTimeout: noop },
            document: { addEventListener: noop, querySelector: () => ({ value: "1" }) },
            readValue: () => stored, readValueFresh: async key => key === page.STORAGE.token ? page.state.token : key === page.STORAGE.episodeChange ? stored : "",
            writeValueAsync: async (_key, value) => { stored = value; },
            readJsonValueFresh: async (key, fallback) => store.get(key) ?? fallback,
            writeJsonValueAsync: async (key, value) => store.set(key, value),
            bgmRequest: async (path, { method = "GET", body, withoutProgressLock }) => {
              if (method === "GET") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
              if (method === "POST") return;
              const decision = await withoutProgressLock(() => { asked.resolve(); return choice.promise; });
              if (decision === "cancel") throw new Error("cancelled");
              sent.push([decision, body.type, ...body.episode_id]);
            },
            bgmRequestPagedData: async path => ({ data: path.startsWith("/v0/episodes?") ? page.state.episodes : [] }),
          }, ["bindEpisodeProgressChanges", "bindPlaybackReturn", "withBindingsLock", "updateCollection",
            "updateStoredCollectionSegmentProgress", "clearCollectionSegmentProgressForSubject"], true);
          page.state.accountVersion = 1;
          page.api.bindPlaybackReturn(noop);
          return page;
        };
        const peer = tab(), player = tab(), removal = peer.api.captureCollectionOperationContext();
        removal.deletionCompletedAt = now++;
        player.state.collection = null;
        await player.api.updateCollection({ type: 3 });
        now++;
        const writing = (mode === "batch" ? player.api.saveProgressFromInput() : player.api.toggleEpisode(1001, false)).catch(player.api.showError);
        await asked.promise;
        // A tab that only knows the original five fields must still carry
        // this live retry when it updates an unrelated collection.
        const retryRows = JSON.parse(stored.split("|")[7]);
        assert.equal(retryRows.length, 1);
        assert.equal(retryRows[0].length, 5);
        assert.equal(JSON.parse(stored.split("|")[12])[0][0], retryRows[0][0]);
        if (event === "newer deletion") removal.deletionCompletedAt = ++now;
        if (event === "new mark" || event === "other account") {
          // A newer mark can lose its header when the late deletion takes
          // the lock. Its invalidation of an overlapping retry must survive.
          const other = tab();
          if (event === "other account") other.state.accountId = 88;
          const mark = other.api.captureCollectionOperationContext();
          other.api.getCollectionWriteState(101).collectionCreatedAt = now - 1;
          other.state.captureEpisodeWriter(mark);
          await other.state.notifyEpisodeChange(mark, [1001], 2);
        }
        await peer.state.notifyEpisodeChange(removal, undefined, "deleted");
        if (event === "missing receipt") {
          const fields = stored.split("|");
          fields[7] = "";
          stored = fields.join("|");
        }
        await player.state.catchUpEpisodeChange();
        choice.resolve(event === "user cancelled" ? "cancel" : "official");
        await writing;
        // Let the released Web Lock's callback settle before checking its registry.
        await new Promise(setImmediate);
        assert.deepEqual([...locks.held].map(lock => lock.name), []);
        assert.deepEqual(sent, event === "older deletion" || event === "other account" ? [["official", 2, 1001]] : [], player.state.error);
      });
    }
  }

  test(label + ": a late verification dates the removal to the matching website result and preserves newer receipts", async () => {
    for (const mode of ["success", "missing time", "invalid time", "mismatch", "not removed", "newer deletion", "other subject"]) {
      const start = 90_000_000, store = new Map();
      let now = start, stored = "", replacement = "";
      const page = progressSandbox(source, extension, {
        ...extractConstants(source, ["DELETE_BRIDGE_TTL_MS", "DELETE_BRIDGE_GRACE_MS", "DELETE_BRIDGE_PARAM", "BGM_WEB_BASE"]),
        DELETE_VERIFY_ATTEMPTS: 1, Date: { now: () => now }, window: { addEventListener: noop, setTimeout: noop },
        document: { addEventListener: noop, querySelector: () => null },
        readValue: () => stored, readValueFresh: async key => key === page.STORAGE.token ? page.state.token : stored,
        writeValueAsync: async (_key, value) => { stored = value; },
        readJsonValue: key => store.get(key), readJsonValueFresh: async (key, fallback) => store.get(key) ?? fallback,
        writeJsonValueAsync: async (key, value) => store.set(key, value), clearDeleteBridgeTask: async () => true,
        getCurrentUsername: async () => "account_A", createDeleteBridgeNonce: () => "a".repeat(32),
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop, isBgmApiRelayScopeActive: () => true,
        GM_openInTab() {
          const task = store.get(page.STORAGE.deleteBridge);
          Object.assign(task, { status: "success", processingAt: start + 1, completedAt: start + 2 });
          if (mode === "missing time") delete task.processingAt;
          if (mode === "invalid time") task.processingAt = start + 3;
          if (mode === "mismatch") task.subjectId = 202;
          now += 10;
          return {};
        },
        bgmRequest: async () => {
          assert.equal(stored, "", "website success alone must not publish a removal");
          if (mode === "newer deletion" || mode === "other subject") {
            const target = mode === "newer deletion" ? 101 : 202;
            const receipt = ["peer:2", 77, target, now + 5];
            stored = replacement = target + "|peer|2|77||deleted||||" + JSON.stringify([receipt]);
          }
          now += 30;
          return mode === "not removed" ? { type: 3 } : null;
        },
      }, ["bindEpisodeProgressChanges", "bindPlaybackReturn", "deleteCollection", "requestBangumiFirstPartyDelete",
        "confirmCollectionDeletedViaApi", "tryConfirmCollectionDeletedViaApi", "isActiveDeleteBridgeTask"]);
      page.state.accountVersion = 1;
      page.api.bindPlaybackReturn(noop);
      const removal = page.api.deleteCollection(101);
      if (mode === "not removed") {
        await assert.rejects(removal, /无法确认/);
        assert.equal(stored, "");
        continue;
      }
      await removal;
      if (mode === "newer deletion") assert.equal(stored, replacement);
      else {
        const rows = JSON.parse(stored.split("|")[9]);
        const match = mode === "success" || mode === "other subject";
        assert.equal(rows.find(row => row[2] === 101)?.[3], match ? start + 2 : now, mode);
        if (mode === "other subject") assert.equal(rows.find(row => row[2] === 202)[3], start + 15);
      }
    }
  });

  test(label + ": a peer removal retires the old player's clock without cancelling a new collection's playback", async () => {
    for (const mode of ["marked", "before receipt", "after receipt", "creating", "failed creation", "new playback", "confirmed playback", "reconnected"]) {
      const video = { currentTime: 79, duration: 100, paused: false, isConnected: true };
      const calls = [];
      let now = 1_000_000, stored = "", watched = false, collection = { type: 3, rate: 4 };
      const page = progressSandbox(source, extension, {
        Date: { now: () => now }, window: { setTimeout: noop, addEventListener: noop },
        document: { addEventListener: noop, getElementById: () => null, hasFocus: () => false },
        readValue: () => stored, readValueFresh: async key => key === page.STORAGE.token ? page.state.token : stored,
        writeValueAsync: async (_key, signal) => { stored = signal; },
        AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: 300, getRateLevel: () => "",
        getCurrentNormalEpisode: () => page.state.episodes[0], getActiveVideoElement: () => video,
        bgmRequest: async (path, { method = "GET", body } = {}) => {
          if (method === "GET") return path.startsWith("/v0/subjects/") ? { id: 101, name: "A" } : collection;
          if (method === "POST" && mode === "failed creation") throw new Error("rejected creation");
          if (body.episode_id) {
            calls.push([body.type, ...body.episode_id]);
            watched = body.type === 2;
          } else if (method !== "POST" || mode !== "new playback") collection = { ...collection, ...body };
          return page.api.trackCollectionWrite(Promise.resolve(), 101, page.state.accountVersion);
        },
        bgmRequestPagedData: async path => path.startsWith("/v0/episodes?") ? { data: page.state.episodes }
          : { data: watched ? [{ episode: page.state.episodes[0], type: 2 }] : [], notFound: !collection },
      }, ["bindEpisodeProgressChanges", "bindPlaybackReturn", "updateAutoWatchJumpState", "isNaturalAutoWatchTimeAdvance", "rateSubject", "updateCollection"], true);
      const { state, api } = page;
      state.accountVersion = 1;
      const receive = api.bindPlaybackReturn(noop);
      const refresh = () => api.loadSubjectBundle(null, undefined, "", true);
      const sample = async time => {
        now += 1000;
        video.currentTime = time;
        await api.checkAutoWatchProgress();
      };
      const marked = !["before receipt", "after receipt"].includes(mode);
      await sample(79);
      if (marked) {
        await sample(81);
        assert.deepEqual(calls, [[2, 1001]], mode);
        await refresh();
        await api.rateSubject(8);
      }
      calls.length = 0;
      collection = null;
      watched = false;
      const removed = "101|peer|1|77||deleted||||" + JSON.stringify([["peer:1", 77, 101, ++now]]);
      // The server can already return 404 while the deleting tab is verifying it.
      if (mode !== "after receipt") {
        await refresh();
        assert.equal(state.collection, null, mode);
      }
      if (mode === "before receipt") await sample(81);
      if (mode === "reconnected") {
        api.setAccessTokenState("TOKEN_B");
        Object.assign(state, { accountId: 88, username: "account_B" });
      }
      const playing = mode.endsWith("playback");
      const newer = mode === "creating" || playing;
      let creating;
      if (newer || mode === "failed creation") {
        now++;
        creating = api.updateCollection({ type: 3 });
        if (playing) {
          await creating;
          if (mode === "new playback") assert.equal(state.pendingCollection?.type, 3, "the replica has not caught up with the new POST");
          else assert.equal(state.pendingCollection, null, "the replica has confirmed the new POST");
          collection = { type: 3, rate: 0 };
          await sample(79);
        } else assert.equal(state.ratingWrite.exists, false);
      }
      receive(stored = removed);
      if (mode === "reconnected") {
        api.setAccessTokenState("TOKEN_A");
        Object.assign(state, { accountId: 77, username: "account_A" });
      }
      if (mode === "after receipt") await sample(81);
      video.paused = !playing;
      if (newer) await creating;
      else {
        if (mode === "failed creation") {
          await assert.rejects(creating, /rejected creation/);
          assert.equal(api.getCollectionWriteState(101).collectionCreatedAt, undefined);
        }
        collection = { type: 3, rate: 0 };
        await refresh();
      }
      assert.equal(state.collection?.type, 3, mode);
      await sample(81);
      if (video.paused) {
        assert.deepEqual(calls, [], mode);
        video.paused = false;
        await sample(79);
        await sample(81);
      }
      assert.deepEqual(calls, [[2, 1001]], mode);
      if (playing) {
        receive(stored = "101|peer|2|77||deleted||||" + JSON.stringify([["peer:2", 77, 101, ++now]]));
        assert.equal(state.collection, null, "a later removal still applies");
      }
    }
  });

  test(label + ": deletion receipts guard outstanding reads, creations and confirmation under the existing storage lock", async () => {
    for (const mode of ["read", "create", "newer", "confirmed", "stale delete", "editor", "expired", "wrong owner", "malformed", "already seen"]) {
      const started = deferred(), resume = deferred();
      const now = 90_000_000;
      const receipt = ["peer:1", mode === "wrong owner" ? 66 : 77, 101,
        mode === "expired" ? now - 24 * 60 * 60 * 1000 : ["newer", "confirmed"].includes(mode) ? now - 1 : now];
      const signal = '101|peer|1|77||deleted||||' + (mode === "malformed" ? "{" : JSON.stringify([receipt]));
      let held = false, entered = 0, installed = 0;
      const scope = progressSandbox(source, extension, {
        Date: { now: () => now }, window: { setTimeout: noop, addEventListener: noop },
        document: { addEventListener: noop, querySelector: () => null },
        readValue: () => mode === "already seen" ? signal : "",
        readValueFresh: async key => {
          if (key === scope.STORAGE.token) return scope.state.token;
          if (mode === "stale delete") assert.equal(held, true);
          return signal;
        },
        withBindingsLock: async task => {
          assert.equal(held, false, "never request the storage lock recursively");
          entered++;
          held = true;
          try { return await task(); } finally { held = false; }
        },
        getCurrentUsername: async () => "account_A", createDeleteBridgeNonce: () => "nonce",
        writeJsonValueAsync: async () => { installed++; },
        bgmRequest: async (path, { method }) => {
          if (path.startsWith("/v0/subjects/")) return { id: 101 };
          started.resolve();
          await resume.promise;
          return method === "POST" ? null : { type: 3, rate: 4 };
        },
        parseTags: () => [],
      }, ["bindEpisodeProgressChanges", "bindPlaybackReturn", "deleteCollection", "requestBangumiFirstPartyDelete", "saveCollectionEditor"], true);
      const { state, api } = scope;
      state.accountVersion = 1;
      api.bindPlaybackReturn(noop);
      if (mode === "editor") {
        state.collectionEditorContext = { ...api.captureCollectionOperationContext().pageContext, subjectId: 101, initialCollection: state.collection };
        await state.catchUpEpisodeChange();
        state.collection = { type: 3, rate: 0 };
        state.collectionEditorContext = { ...state.collectionEditorContext };
        await assert.rejects(api.saveCollectionEditor(), /收藏记录已变化/);
        continue;
      }
      if (mode === "stale delete") {
        await api.deleteCollection(101);
        assert.equal(entered, 1);
        assert.equal(held, false);
        assert.equal(installed, 0, "an old confirmation may not issue a second bridge task");
        assert.equal(state.collection, null);
        continue;
      }
      if (["read", "create", "newer", "confirmed"].includes(mode)) {
        state.collection = null;
        const request = mode === "read" ? api.loadSubjectBundle()
          : api.writeCollectionEdit(api.captureCollectionOperationContext(), { type: 3 }, "creating");
        await started.promise;
        if (mode === "confirmed") {
          resume.resolve();
          await request;
        }
        await state.catchUpEpisodeChange();
        resume.resolve();
        await request;
        const active = ["newer", "confirmed"].includes(mode);
        assert.equal(Boolean(state.collection?.type), active, mode);
        assert.equal(state.collectionStatusKnown, active, mode);
        if (!active) assert.equal(state.busy, false);
      } else {
        await state.catchUpEpisodeChange();
        assert.equal(state.collection.rate, 4, mode);
      }
    }
  });

  test(label + ": a deletion during an episode read or PATCH cannot publish a stale mark or resume a two-part batch", async () => {
    for (const mode of ["preflight", "batch", "single", "older receipt"]) {
      const calls = [], locks = progressLocks();
      const removal = '101|peer|1|77||deleted||||' + JSON.stringify([["peer:1", 77, 101, Date.now()]]);
      let stored = mode === "older receipt" ? removal : "";
      const scope = progressSandbox(source, extension, {
        navigator: { locks }, window: { setTimeout: noop, addEventListener: noop },
        document: { addEventListener: noop, querySelector: () => ({ value: "1" }) },
        readValue: () => stored, readValueFresh: async key => key === scope.STORAGE.token ? scope.state.token : stored,
        writeValueAsync: async (_key, signal) => { stored = signal; },
        bgmRequestPagedData: async () => {
          if (mode === "preflight") stored = removal;
          return { data: [{ episode: { id: 1002 }, type: 2 }] };
        },
        bgmRequest: async (_path, { body }) => {
          calls.push([...body.episode_id]);
          if (mode !== "older receipt") stored = removal;
        },
      }, ["bindEpisodeProgressChanges", "bindPlaybackReturn"], true);
      const { state, api } = scope;
      state.accountVersion = 1;
      state.episodeCollections = [{ episode: { id: 1002 }, type: 2 }];
      api.bindPlaybackReturn(noop);
      if (mode === "preflight") api.getCollectionWriteState(101).progressStale = {};
      if (mode === "single") await api.toggleEpisode(1001, false);
      else await api.saveProgressFromInput();
      assert.deepEqual(calls, mode === "preflight" ? [] : mode === "older receipt" ? [[1001], [1002]] : [[1001]], mode);
      if (mode !== "older receipt") {
        assert.equal(stored, removal, mode);
        assert.equal(state.collection, null, mode);
        assert.equal(state.episodeCollections.length, 0);
        assert.equal(state.busy, false);
      }
      assert.equal(locks.held.size, 0);
    }
  });

  test(label + ": a late reply from a previous route cannot cancel playback earned on a recreated collection", async () => {
    for (const mode of ["away", "returned", "tracking", "during receipt", "older removal", "unrelated", "no removal"]) {
      const locks = progressLocks(), sent = deferred(), release = deferred(), calls = [];
      const video = { duration: 100, currentTime: 79 };
      const removed = !["older removal", "unrelated", "no removal"].includes(mode);
      const owner = mode === "unrelated" ? 88 : 77;
      const receipt = "101|peer|1|" + owner + "||deleted||||" + JSON.stringify([["peer:1", owner, 101, Date.now()]]);
      let stored = mode === "older removal" ? receipt : "", reading = false;
      const tab = old => {
        const scope = progressSandbox(source, extension, {
          navigator: { locks }, BINDINGS_LOCK_NAME: "storage", AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: 300,
          window: { setTimeout: noop, addEventListener: noop }, document: { addEventListener: noop },
          getActiveVideoElement: () => video, getCurrentNormalEpisode: () => scope.state.episodes[0],
          readValue: () => stored,
          readValueFresh: async key => {
            if (key === scope.STORAGE.token) return scope.state.token;
            if (old && reading && mode === "during receipt") scope.location.href += "?spm_id_from=1";
            return stored;
          },
          writeValueAsync: async (_key, value) => { stored = value; },
          bgmRequest: async () => {
            calls.push(old ? "original" : "replacement");
            if (old) {
              sent.resolve();
              await release.promise;
              reading = true;
            }
          },
        }, ["bindEpisodeProgressChanges", "bindPlaybackReturn", "withBindingsLock", "updateAutoWatchJumpState", "isNaturalAutoWatchTimeAdvance"]);
        scope.state.accountVersion = 1;
        scope.receive = scope.api.bindPlaybackReturn(noop);
        return scope;
      };
      const first = tab(true);
      const mark = first.api.toggleEpisode(1001, false);
      await sent.promise;
      if (mode === "tracking") first.location.href += "?spm_id_from=1";
      else if (mode !== "during receipt") {
        const { subjectId, subject, pageKey, episodes } = first.state;
        const { href } = first.location;
        changeContext(first, "route");
        if (mode !== "no removal") first.receive(stored = receipt);
        if (mode === "returned") {
          Object.assign(first.state, { subjectId, subject, pageKey, episodes });
          first.location.href = href;
          first.routeRefreshSeq++;
        }
      }
      // The new page already knows about the removal. Its earned mark
      // waits for the original page's episode lock before checking storage.
      if (mode !== "no removal") stored = receipt;
      const second = tab(false);
      await second.api.checkAutoWatchProgress();
      video.currentTime = 81;
      const crossing = second.api.checkAutoWatchProgress();
      await new Promise(setImmediate);
      assert.equal(second.state.autoEpisodeSyncLastKey, "101:1001:scope");
      assert.deepEqual(calls, ["original"]);
      release.resolve();
      await Promise.all([mark, crossing]);
      await second.api.checkAutoWatchProgress();
      assert.deepEqual(calls, removed ? ["original", "replacement"] : ["original"], mode);
      assert.equal(locks.held.size, 0);
    }
  });

  test(label + ": an off-page deletion retires lost replies before a replacement's first private read", async () => {
    for (const mode of ["before reply", "after reply", "missed", "unbound", "other account", "older removal"]) {
      for (const watched of [false, true]) {
        const sent = deferred(), release = deferred(), calls = [];
        const owner = mode === "other account" ? 88 : 77;
        const removed = owner === 77 && mode !== "older removal";
        const receipt = "101|peer|1|" + owner + "||deleted||||" + JSON.stringify([["peer:1", owner, 101, Date.now()]]);
        let stored = mode === "older removal" ? receipt : "";
        const scope = progressSandbox(source, extension, {
          window: { addEventListener: noop, setTimeout: noop },
          document: { addEventListener: noop, querySelector: () => ({ value: "0" }) },
          readValue: () => stored, readValueFresh: async key => key === scope.STORAGE.token ? scope.state.token : stored,
          writeValueAsync: async (_key, value) => { stored = value; },
          bgmRequestPagedData: async path => ({ data: path.startsWith("/v0/episodes?") ? [{ id: 1001, type: 0, sort: 1 }]
            : watched ? [{ episode: { id: 1001 }, type: 2 }] : [] }),
          bgmRequest: async (path, { body }) => {
            if (!body) return path.startsWith("/v0/subjects/") ? { id: 101, name: "A" } : { type: 3 };
            calls.push(body.type);
            if (calls.length > 1) return;
            sent.resolve();
            await release.promise;
            throw Object.assign(new Error("lost"), { writeUncertain: true });
          },
        }, ["bindEpisodeProgressChanges", "bindPlaybackReturn"], true);
        const { state, api } = scope;
        state.accountVersion = 1;
        const receive = api.bindPlaybackReturn(noop);
        const mark = api.toggleEpisode(1001, false);
        await sent.promise;
        changeContext(scope, "route");
        if (mode === "unbound") state.subjectId = null;
        const other = api.getCollectionWriteState(202);
        other.unverifiedEpisodes = new Map([[2001, 2]]);
        if (mode !== "after reply") {
          stored = receipt;
          if (mode !== "missed") receive(stored);
        }
        release.resolve();
        await mark;
        if (mode === "after reply") receive(stored = receipt);
        assert.equal(state.collection.comment, "B");
        assert.equal(other.unverifiedEpisodes.get(2001), 2);
        // Reopen subject 101. Its fresh GET must not turn a different
        // collection's watched row into this tab's local sync history.
        scope.routeRefreshSeq++;
        scope.location.href = "https://www.bilibili.com/video/A";
        Object.assign(state, { pageKey: "page-A", subjectId: 101, collection: null, collectionStatusKnown: false,
          collectionRefreshContext: null, subject: null, episodes: [], busy: false, busyOwner: null });
        await api.loadSubjectBundle();
        assert.equal(api.getEpisodeCollectionType(1001), watched ? 2 : 0);
        assert.deepEqual(Object.values(state.syncHistory).map(row => row.episodeId), watched && !removed ? [1001] : [], mode);
        if (!watched) await api.saveProgressFromInput();
        assert.deepEqual(calls, removed || watched ? [2] : [2, 0], mode);
      }
    }
  });

  test(label + ": returning to a fresh collection after a missed deletion never retires the new record or another account", async () => {
    for (const mode of ["other subject", "delivered elsewhere", "other account", "new owner creates"]) {
      let stored = "";
      const scope = progressSandbox(source, extension, {
        window: { setTimeout: noop, addEventListener: noop }, document: { addEventListener: noop, querySelector: () => null },
        readValue: () => stored, readValueFresh: async key => key === scope.STORAGE.token ? scope.state.token : stored,
      }, ["bindEpisodeProgressChanges", "bindPlaybackReturn"], true);
      const { state, api } = scope;
      Object.assign(state, { subjectId: 202, accountVersion: 1 });
      const receive = api.bindPlaybackReturn(noop);
      stored = '101|peer|1|77||deleted||||' + JSON.stringify([["peer:1", 77, 101, Date.now()]]);
      if (mode === "delivered elsewhere") receive(stored);
      if (mode === "other account" || mode === "new owner creates") {
        Object.assign(state, { accountId: 88, accountVersion: 2, token: "TOKEN_B", username: "account_B" });
      }
      Object.assign(state, { subjectId: 101, collection: null, collectionStatusKnown: mode === "new owner creates" });
      if (mode === "new owner creates") {
        const creating = api.writeCollectionEdit(api.captureCollectionOperationContext(), { type: 3, rate: 9 }, "creating");
        await state.catchUpEpisodeChange();
        assert.equal(await creating, true);
      } else await api.loadSubjectBundle();
      assert.equal(state.collection.rate, 9, mode);
      await state.catchUpEpisodeChange();
      assert.equal(state.collection?.rate, 9, mode);
      receive("202|other|2|88|2002|2");
      receive(stored);
      assert.equal(state.collection?.rate, 9, mode);
    }
  });

  test(label + ": a token renewal scopes deletion receipts around the identity lookup and the first private read", async () => {
    for (const mode of ["unknown", "other account", "other subject", "lookup retired", "during read", "known", "late", "silent", "carried"]) {
      let stored = "", reads = 0, checks = 0;
      const lookup = deferred(), identity = deferred(), privateRead = deferred(), answer = deferred();
      const owner = mode === "other account" ? 88 : 77;
      const target = mode === "other subject" ? 202 : 101;
      const scope = bundleSandbox(source, extension, {
        window: { setTimeout: noop, addEventListener: noop }, document: { addEventListener: noop, querySelector: () => null },
        readValue: () => stored, readValueFresh: async key => {
          if (key === scope.STORAGE.token) return scope.state.token;
          checks++;
          return stored;
        },
        bgmRequest: async (path, options) => {
          if (path === "/v0/me") {
            assert.equal(options.authToken, "TOKEN_B");
            lookup.resolve();
            return identity.promise;
          }
          if (path.startsWith("/v0/subjects/")) return { id: 101, name: "A" };
          assert.equal(path, "/v0/users/user" + owner + "/collections/101");
          reads++;
          privateRead.resolve();
          return answer.promise;
        },
      }, ["getCurrentUsername", "getCollectionReadPath", "bindEpisodeProgressChanges", "bindPlaybackReturn"]);
      const { api, state } = scope;
      state.accountVersion = 1;
      const receive = api.bindPlaybackReturn(noop);
      api.setAccessTokenState("TOKEN_B");
      if (mode === "known") {
        state.accountId = 77;
        state.username = "user77";
        state.confirmCurrentSession = async () => { lookup.resolve(); await identity.promise; return true; };
      }
      const loading = api.loadSubjectBundle();
      await lookup.promise;
      assert.equal(state.accountId, mode === "known" ? 77 : null);
      const tail = JSON.stringify([["peer:1", 77, target, Date.now()]]);
      const removal = target + "|peer|1|77||deleted||||" + tail;
      if (mode !== "during read") stored = mode === "carried" ? '202|peer|2|88|2001|2||||' + tail : removal;
      if (mode === "unknown") receive(removal);
      if (mode === "lookup retired") api.setAccessTokenState("TOKEN_C");
      identity.resolve({ id: owner, username: "user" + owner });
      if (mode === "lookup retired") {
        await loading;
        assert.equal(reads, 0);
        assert.equal(state.accountId, null);
        continue;
      }
      await privateRead.promise;
      assert.equal(checks, 1, "one local read before loading the private collection");
      if (mode === "during read") receive(removal);
      answer.resolve({ type: 3, rate: 9 });
      await loading;
      if (mode === "silent") await state.catchUpEpisodeChange();
      else receive(stored);
      receive("202|older|1|88|2002|2");
      receive(removal);
      assert.equal(state.collection?.rate, mode === "during read" ? undefined : 9, mode);
      assert.equal(reads, 1);
      assert.equal(state.accountId, owner);
    }
  });

  test(label + ": a delayed event arriving during a progress read cannot hide a newer cancellation or deletion", async () => {
    for (const mode of ["other account", "other subject", "other episode", "known", "delivered", "deletion", "stale mirror", "undo",
      "auto offline", "manual offline", "manual conflict", "manual deletion", "batch offline", "batch conflict"]) {
      const started = deferred(), reply = deferred(), calls = [], locks = progressLocks();
      const earlier = "202|old|1|88|2001|2";
      const target = mode === "other subject" ? 202 : 101;
      const account = mode === "other account" ? 88 : 77;
      const id = mode === "other episode" ? 1002 : 1001;
      const deleted = target + "|peer|2|" + account + "||deleted||||" + JSON.stringify([["peer:2", account, target, Date.now()]]);
      const undo = "101|peer|2|77|" + id + "|0|||" + JSON.stringify([["peer:2", 77, 101, id, Date.now()]]);
      let stored = mode.endsWith("offline") ? "" : mode === "undo" || mode === "other episode" ? undo : deleted;
      let reads = 0;
      const scope = progressSandbox(source, extension, {
        navigator: { locks }, document: { addEventListener: noop, querySelector: () => ({ value: "1" }) },
        window: { setTimeout: noop, addEventListener: noop },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop, bgmRequestPagedData: async () => ({ data: [] }),
        readValue: () => mode === "known" ? stored : "",
        readValueFresh: async key => {
          if (key === scope.STORAGE.token) return scope.state.token;
          if (key !== scope.STORAGE.episodeChange) return "";
          if (++reads === 2 && mode.endsWith("offline")) throw new Error("temporary storage error");
          if (reads > 1) return stored;
          started.resolve();
          return reply.promise;
        },
        writeValueAsync: async (_key, value) => { stored = value; },
        getCurrentNormalEpisode: () => scope.state.episodes[0],
        bgmRequest: async (_path, { body }) => calls.push([...body.episode_id]),
      }, ["bindEpisodeProgressChanges", "bindPlaybackReturn"]);
      const receive = scope.api.bindPlaybackReturn(noop);
      const sending = mode.startsWith("manual") ? scope.api.toggleEpisode(1001, false)
        : mode.startsWith("batch") ? scope.api.saveProgressFromInput() : scope.api.checkAutoWatchProgress();
      await started.promise;
      receive(mode === "delivered" ? stored : mode.endsWith("conflict") ? "101|other|1|77|1002|2" : earlier);
      reply.resolve(mode === "delivered" || mode === "stale mirror" ? earlier : stored);
      if (mode === "manual conflict") await assert.rejects(sending, /核对后重试/);
      else await sending;
      const allowed = ["other account", "other subject", "other episode", "known", "manual offline", "batch offline"].includes(mode);
      assert.deepEqual(calls, allowed ? [[1001]] : [], mode);
      if (mode === "auto offline") {
        await scope.api.checkAutoWatchProgress();
        assert.deepEqual(calls, [[1001]], "a later sample can recover");
      }
      assert.equal(locks.held.size, 0, mode);
    }
  });

  test(label + ": a missing first progress page leaves the count blank until a complete read", async () => {
    const input = { value: "" };
    let missing = true;
    const pages = [], episodes = Array.from({ length: 240 }, (_, i) => ({ id: 1001 + i, type: 0, sort: i + 1 }));
    let rows = [];
    const scope = progressSandbox(source, extension, {
      document: { querySelector: () => input },
      getCollectionReadPath: async id => "/v0/users/user/collections/" + id,
      bgmRequest: async (path, options) => {
        if (options?.method === "PATCH") return null;
        if (path.startsWith("/v0/subjects/")) return { id: scope.state.subjectId };
        if (!path.includes("/episodes?")) return { type: 3 };
        const params = new URL(path, "https://example.invalid").searchParams;
        const limit = Number(params.get("limit")), offset = Number(params.get("offset"));
        const progress = path.startsWith("/v0/users/");
        if (progress) {
          pages.push(offset);
          if (missing) return null;
        }
        const list = progress ? rows : episodes;
        return { data: list.slice(offset, offset + limit), total: list.length, limit, offset };
      },
      getCurrentNormalEpisode: () => null, getEpisodeDisplayNo: ep => ep.sort, getEpisodeAirState: () => "aired",
      renderLongVideoEpisodeHint: () => "", renderAutoProgressModeToggle: () => "", escapeHtml: String,
    }, ["renderEpisodeGrid", "getEpisodeCollectionTypes", "getWatchedCount", "getProgressInfo",
      "bgmRequestPagedData", "readEpisodePages", "appendQuery", "isEpisodePage", "refreshCollectionAfterSave"], true);
    const { state, api } = scope;
    const open = subjectId => Object.assign(state, {
      subjectId, subject: null, collection: null, collectionStatusKnown: false,
      collectionRefreshContext: null, subjectBundleContext: null, episodes: [], episodeCollections: [],
    });
    const refresh = () => api.loadSubjectBundle(null, undefined, "", true);
    const refreshEdit = async () => {
      const context = api.captureCollectionOperationContext();
      state.collectionRefreshContext = state.collectionEditContext = context;
      await api.refreshCollectionAfterSave(context);
      state.collectionEditContext = null;
    };
    const check = (value, summary, ids) => {
      const grid = api.renderEpisodeGrid();
      assert.equal(grid.match(/data-role="progress"[^>]*value="([^"]*)"/)?.[1], value);
      assert.deepEqual([...grid.matchAll(/data-episode-id="(\d+)" data-done="1"/g)].map(row => Number(row[1])), ids);
      assert.equal(api.getProgressInfo().summary, summary);
      assert.ok(grid.includes(summary));
    };
    open(101);
    await refresh();
    check("", "进度待刷新", []);
    assert.equal(pages.length, 1);
    await api.saveProgressFromInput();
    assert.equal(pages.length, 1, "blank is not a reset");
    await refresh();
    check("", "进度待刷新", []);
    await api.toggleEpisode(1001, false);
    check("", "已确认 1 集，进度待刷新", [1001]);
    await refreshEdit();
    check("", "已确认 1 集，进度待刷新", [1001]);
    missing = false;
    rows = episodes.map(episode => ({ episode, type: [1001, 1202].includes(episode.id) ? 2 : 0 }));
    await refresh();
    assert.deepEqual(pages.slice(-2), [0, 200]);
    check("2", "2/240 已看", [1001, 1202]);
    missing = true;
    await refreshEdit();
    check("2", "2/240 已看", [1001, 1202]);
    await refresh();
    check("2", "2/240 已看", [1001, 1202]);
    open(202);
    await refresh();
    check("", "进度待刷新", []);
    missing = false;
    rows = [];
    await refresh();
    check("0", "0/240 已看", []);
    missing = true;
    await refresh();
    check("0", "0/240 已看", []);
    open(101);
    await refresh();
    check("", "进度待刷新", []);
    missing = false;
    input.value = "0";
    const before = pages.length;
    await api.saveProgressFromInput();
    assert.equal(pages.length, before + 1, "an explicit zero still verifies the progress");
    check("0", "0/240 已看", []);
    missing = true;
    await refresh();
    check("0", "0/240 已看", []);
  });

  test(label + ": a visible player coalesces remote progress checks without overwriting unrelated or newer state", async () => {
    for (const mode of ["complete", "offline", "missing", "newer", "focus lost", "account", "route", "writing", "reading"]) {
      let focused = false, focus, reads = 0, renders = 0;
      const gate = deferred();
      const scope = progressSandbox(source, extension, {
        document: { hasFocus: () => focused },
        createBgmApiRelayScope: choice => {
          assert.equal(choice, "official");
          return {};
        },
        finishBgmApiRelayScope: noop,
        render: () => { renders++; },
        bgmRequestPagedData: async (_path, options) => {
          reads++;
          assert.equal(options.authToken, "TOKEN_A");
          assert.equal(options.dedup, false);
          assert.equal(options.maxRetries, 0);
          return gate.promise;
        },
      }, ["bindEpisodeProgressChanges"]);
      scope.state.accountId = 77;
      scope.state.episodeCollections = [{ episode: scope.state.episodes[0], type: 2 }];
      scope.window.addEventListener = (event, fn) => { if (event === "focus") focus = fn; };
      const notify = scope.api.bindEpisodeProgressChanges();
      const writes = scope.api.getCollectionWriteState(101);
      notify("101|other|1|77|1002");
      assert.equal(scope.timers.length, 0, "a background page should not fetch");
      focused = true;
      focus();
      notify("101|other|2|77|1002");
      const checking = Promise.all(scope.timers.splice(0).map(timer => timer()));
      await new Promise(setImmediate);
      assert.equal(reads, 1);
      if (mode === "focus lost") focused = false;
      if (mode === "account") changeContext(scope, "token");
      if (mode === "route") changeContext(scope, "route");
      if (mode === "newer") notify("101|other|3|77|1002");
      if (mode === "writing") await scope.api.trackCollectionWrite(Promise.resolve(), 101, scope.state.accountVersion);
      if (mode === "reading") writes.readSeq++;
      if (mode === "offline") gate.reject(new Error("offline"));
      else gate.resolve({ data: [{ episode: { id: 1002 }, type: 2 }], notFound: mode === "missing" });
      await checking;
      assert.equal(scope.api.getEpisodeCollectionType(1002), mode === "complete" ? 2 : 0, mode);
      if (["account", "route"].includes(mode)) continue;
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2, mode);
      assert.equal(renders, mode === "complete" ? 1 : 0, mode);
      assert.ok(writes.progressStale, "a passive display check does not authorize the next batch");
      if (mode === "complete") {
        focus();
        assert.equal(scope.timers.length, 0, "ordinary focus alone does not poll");
      }
    }
  });

  test(label + ": a remote reset outliving a busy panel is checked once when the panel or its last writer settles", async () => {
    for (const mode of ["editor", "failed rating", "automatic cancelled", "manual release", "newer",
      "different page", "same subject new part", "account", "blurred"]) {
      const locks = progressLocks(), gate = deferred();
      let reads = 0, focused = true, focus;
      const scope = progressSandbox(source, extension, {
        navigator: { locks }, hideEpisodeTooltip: noop,
        document: { hasFocus: () => focused, getElementById: () => null },
        getCurrentNormalEpisode: () => scope.state.episodes[0],
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        getCollectionReadPath: async () => "/v0/users/A/collections/101", getRateLevel: String,
        bgmRequest: async () => mode === "failed rating" ? gate.promise : { type: 3 },
        bgmRequestPagedData: async (_path, options) => {
          if (options.maxRetries !== 0) return gate.promise;
          reads++;
          return { data: mode === "newer" ? [{ episode: { id: 1001 }, type: 2 }] : [] };
        },
      }, ["bindEpisodeProgressChanges", "render", "refreshCollectionAfterSave", "mergePendingCollection",
        "parseCollectionResponse", "rateSubject", "showError"]);
      scope.state.episodeCollections = [{ episode: scope.state.episodes[1], type: 2 }];
      scope.window.addEventListener = (event, listener) => { if (event === "focus") focus = listener; };
      const notify = scope.api.bindEpisodeProgressChanges();
      const runTimers = async () => { for (const timer of scope.timers.splice(0)) await timer(); };
      const automatic = mode === "automatic cancelled";
      const key = scope.state.accountVersion + ":101", queue = {};
      const prior = automatic && locks.request("biligumi-connector-progress-v1:101", () => gate.promise);
      let pending;
      if (automatic) pending = scope.api.checkAutoWatchProgress();
      else if (mode === "failed rating") pending = scope.api.rateSubject(8).catch(scope.api.showError);
      else {
        scope.state.busy = true;
        if (mode === "editor") {
          const edit = scope.api.captureCollectionOperationContext();
          scope.state.busyOwner = scope.state.collectionEditContext = scope.state.collectionRefreshContext = edit;
          pending = scope.api.refreshCollectionAfterSave(edit);
        }
      }
      await new Promise(setImmediate);
      assert.ok(automatic ? scope.state.autoEpisodeSyncing : scope.state.busy);
      notify("101|other|1|77|1001,1002|0");
      for (let i = 0; i < 5; i++) await runTimers();
      assert.equal(reads, 0, mode);
      assert.equal(scope.timers.length, 0, "do not poll an open prompt forever");
      if (pending) {
        if (mode === "failed rating") gate.reject(Object.assign(new Error("denied"), { status: 403 }));
        else gate.resolve({ data: scope.state.episodeCollections });
        await Promise.all([pending, prior]);
      } else {
        scope.api.render();
        assert.equal(scope.timers.length, 0, "still busy");
        if (mode === "account") changeContext(scope, "token");
        if (mode === "different page") changeContext(scope, "route");
        if (mode === "same subject new part") {
          scope.routeRefreshSeq++;
          scope.location.href += "?p=2";
        }
        if (mode === "blurred") focused = false;
        if (mode === "newer") notify("101|other|2|77|1001|2");
        if (mode === "manual release") scope.state.manualProgressWrites.set(key, queue);
        scope.state.busy = false;
        scope.api.render();
        scope.api.render();
        if (mode === "manual release") {
          await runTimers();
          assert.equal(reads, 0);
          scope.api.finishManualProgressQueue(key, queue);
        }
      }
      await runTimers();
      if (mode === "blurred") {
        assert.equal(reads, 0);
        focused = true;
        focus();
        await runTimers();
      }
      const changed = ["different page", "same subject new part", "account"].includes(mode);
      assert.equal(reads, changed ? 0 : 1, mode);
      if (!changed) assert.equal(scope.api.getEpisodeCollectionType(1002), 0, mode);
      if (mode === "newer") assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      assert.equal(scope.timers.length, 0);
      assert.equal(scope.state.resumeEpisodeCheck, undefined, mode);
      assert.equal(locks.held.size, 0);
    }
  });

  test(label + ": a part switch restarts an interrupted progress check only for the same account and subject", async () => {
    for (const mode of ["part", "route", "token", "clean"]) {
      let reads = 0;
      const scope = progressSandbox(source, extension, {
        document: { hasFocus: () => true },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        bgmRequestPagedData: async (_path, options) => {
          assert.equal(options.authToken, "TOKEN_A");
          reads++;
          return { data: [{ episode: { id: 1002 }, type: 2 }] };
        },
      }, ["bindEpisodeProgressChanges"]);
      scope.state.accountId = 77;
      scope.window.addEventListener = noop;
      const notify = scope.api.bindEpisodeProgressChanges();
      if (mode !== "clean") notify("101|tab|1|77|1002|2");
      if (mode === "token" || mode === "route") changeContext(scope, mode);
      else {
        scope.routeRefreshSeq++;
        scope.location.href += "?p=2";
      }
      for (const timer of scope.timers.splice(0)) await timer();
      assert.equal(reads, 0, "the previous route cannot finish its check");
      scope.state.resumeRouteEpisodeCheck();
      for (const timer of scope.timers.splice(0)) await timer();
      assert.equal(reads, Number(mode === "part"), mode);
      assert.equal(scope.api.getEpisodeCollectionType(1002), mode === "part" ? 2 : 0, mode);
      scope.state.resumeRouteEpisodeCheck();
      assert.equal(scope.timers.length, 0, "no more reads after verification");
    }
  });

  test(label + ": route rewrites cannot replay a completed or failed passive progress check", async () => {
    for (const offline of [false, true]) {
      let reads = 0;
      const scope = progressSandbox(source, extension, {
        document: { hasFocus: () => true },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        bgmRequestPagedData: async () => {
          reads++;
          if (offline) throw new Error("offline");
          return { data: [] };
        },
      }, ["bindEpisodeProgressChanges"]);
      scope.state.accountId = 77;
      scope.window.addEventListener = noop;
      const notify = scope.api.bindEpisodeProgressChanges();
      notify("101|tab|1|77|1002|2");
      for (let n = 0; n < 2; n++) for (const timer of scope.timers.splice(0)) await timer();
      assert.equal(reads, offline ? 1 : 2);
      assert.ok(scope.api.getCollectionWriteState(101).progressStale.affected.has(1002));
      scope.state.resumeRouteEpisodeCheck();
      assert.equal(scope.timers.length, 0, "manual verification remains required, the passive check has ended");
    }
  });

  test(label + ": a remote reset arriving during a refresh survives a slow or failed GET", async () => {
    for (const mode of ["slow", "failed", "changed account", "changed route", "blurred"]) {
      let reads = 0, focused = true, focus;
      const gate = deferred();
      const scope = progressSandbox(source, extension, {
        document: { hasFocus: () => focused },
        bgmRequestPagedData: async path => {
          if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
          if (++reads === 1) return gate.promise;
          return { data: [] };
        },
      }, ["bindEpisodeProgressChanges"], true);
      scope.state.accountId = 77;
      const initial = scope.state.episodes.map(episode => ({ episode, type: 2 }));
      scope.state.episodeCollections = initial;
      scope.window.addEventListener = (event, listener) => { if (event === "focus") focus = listener; };
      const notify = scope.api.bindEpisodeProgressChanges();
      const loading = scope.api.loadSubjectBundle().catch(scope.api.showError);
      await new Promise(setImmediate);
      assert.equal(reads, 1);
      notify("101|other|1|77|1002|0");
      for (const timer of scope.timers.splice(0)) await timer();
      assert.equal(reads, 1, "do not overlap the foreground GET");
      if (mode === "changed account") changeContext(scope, "token");
      if (mode === "changed route") changeContext(scope, "route");
      if (mode === "blurred") focused = false;
      if (mode === "failed") gate.reject(new Error("offline"));
      else gate.resolve({ data: initial });
      await loading;
      for (const timer of scope.timers.splice(0)) await timer();
      if (mode.startsWith("changed")) {
        assert.equal(reads, 1, mode);
        continue;
      }
      if (mode === "blurred") {
        assert.equal(reads, 1);
        focused = true;
        focus();
        for (const timer of scope.timers.splice(0)) await timer();
      }
      assert.equal(reads, 2, mode);
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2, mode);
      assert.equal(scope.api.getEpisodeCollectionType(1002), 0, mode);
    }
  });

  test(label + ": an earlier rating does not strand a remote episode update on a lagging replica", async () => {
    for (const mode of ["caught up", "still stale", "local reset", "deleting"]) {
      let reads = 0, focus;
      const scope = progressSandbox(source, extension, {
        document: { hasFocus: () => true },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop, writeValueAsync: async () => {},
        bgmRequestPagedData: async () => {
          reads++;
          const count = reads === 1 || (reads === 2 && mode === "still stale") ? 1 : 2;
          return { data: scope.state.episodes.slice(0, count).map(episode => ({ episode, type: 2 })) };
        },
      }, ["bindEpisodeProgressChanges"]);
      scope.state.accountId = 77;
      const owner = scope.api.captureCollectionOperationContext();
      scope.state.collectionEditContext = scope.state.collectionRefreshContext = owner;
      scope.window.addEventListener = (event, listener) => { if (event === "focus") focus = listener; };
      const notify = scope.api.bindEpisodeProgressChanges();
      notify("101|other|1|77|1001,1002|2");
      for (const timer of scope.timers.splice(0)) await timer();
      assert.equal(reads, 1);
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      assert.equal(scope.api.getEpisodeCollectionType(1002), 0, "a signal alone is not an episode read");
      if (mode === "local reset") scope.state.notifyEpisodeChange(owner, [1002], 0);
      if (mode === "deleting") owner.deleting = true;
      for (const timer of scope.timers.splice(0)) await timer();
      assert.equal(reads, ["caught up", "still stale"].includes(mode) ? 2 : 1, mode);
      assert.equal(scope.timers.length, 0, "do not poll");
      assert.equal(scope.api.getEpisodeCollectionType(1002), mode === "caught up" ? 2 : 0);
      if (mode === "still stale") {
        focus();
        for (const timer of scope.timers.splice(0)) await timer();
        assert.equal(scope.api.getEpisodeCollectionType(1002), 2);
      }
    }
  });

  test(label + ": an out-of-order signal cannot hide two agreeing server reads indefinitely", async () => {
    let reads = 0;
    const scope = progressSandbox(source, extension, {
      document: { hasFocus: () => true },
      createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
      bgmRequestPagedData: async () => {
        reads++;
        return { data: [{ episode: scope.state.episodes[1], type: 2 }] };
      },
    }, ["bindEpisodeProgressChanges"]);
    scope.state.accountId = 77;
    scope.window.addEventListener = noop;
    const notify = scope.api.bindEpisodeProgressChanges();
    notify("101|other|2|77|1002|2");
    notify("101|other|1|77|1002|0");
    for (const timer of scope.timers.splice(0)) await timer();
    assert.equal(scope.api.getEpisodeCollectionType(1002), 0, "wait for confirmation of the conflict");
    for (const timer of scope.timers.splice(0)) await timer();
    assert.equal(reads, 2);
    assert.equal(scope.api.getEpisodeCollectionType(1002), 2);
    assert.equal(scope.timers.length, 0);
    assert.equal(scope.api.getCollectionWriteState(101).progressStale.affected.has(1002), true);
  });

  test(label + ": changing an episode locally supersedes its pending passive check", async () => {
    let focused = false, focus, reads = 0;
    const scope = progressSandbox(source, extension, {
      document: { hasFocus: () => focused },
      createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop, writeValueAsync: async () => {},
      bgmRequest: async path => path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 },
      bgmRequestPagedData: async path => {
        if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
        reads++;
        return { data: [] };
      },
    }, ["bindEpisodeProgressChanges"], true);
    scope.state.accountId = 77;
    scope.window.addEventListener = (event, fn) => { if (event === "focus") focus = fn; };
    const notify = scope.api.bindEpisodeProgressChanges();
    notify("101|other|1|77|1001,1002");
    await scope.api.toggleEpisode(1002, false);
    assert.equal(scope.api.getEpisodeCollectionType(1002), 2);
    focused = true;
    focus();
    for (const timer of scope.timers.splice(0)) await timer();
    assert.equal(reads, 2);
    assert.equal(scope.api.getEpisodeCollectionType(1002), 2);
  });

  test(label + ": rejecting a target after a conflicting tab read keeps the affected IDs for the next save", async () => {
    for (const initial of [0, 2]) {
      let target = initial, remote = initial ? 0 : 2, cleaned = 0;
      const patches = [];
      const scope = progressSandbox(source, extension, {
        window: { addEventListener: noop, setTimeout: noop },
        document: { querySelector: () => ({ value: target ? "1" : "0" }) },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        writeValueAsync: async () => {},
        clearCollectionSegmentProgressForSubject: async () => { cleaned++; },
        // Both rechecks can still see the replica from before the first PATCH.
        bgmRequestPagedData: async () => ({ data: initial ? [] : [{ episode: { id: 1001 }, type: 2 }] }),
        bgmRequest: async (_path, { body }) => {
          patches.push([Array.from(body.episode_id), body.type]);
          if (patches.length === 2) throw Object.assign(new Error("denied"), { status: 403 });
          remote = body.type;
        },
      }, ["bindEpisodeProgressChanges"]);
      scope.state.accountId = 77;
      if (remote) scope.state.episodeCollections = [{ episode: scope.state.episodes[0], type: 2 }];
      const notify = scope.api.bindEpisodeProgressChanges();
      await scope.api.saveProgressFromInput();
      assert.equal(remote, initial);
      notify("101|other|1");
      target = initial ? 0 : 2;
      await assert.rejects(scope.api.saveProgressFromInput(), /denied/);
      assert.equal(cleaned, initial ? 0 : 1);
      await scope.api.saveProgressFromInput();
      assert.deepEqual(patches, [initial, target, target].map(type => [[1001], type]));
      assert.equal(remote, target);
      assert.equal(scope.api.getEpisodeCollectionType(1001), target);
      assert.equal(cleaned, 1);
      assert.equal(scope.api.getCollectionWriteState(101).unverifiedEpisodes?.size || 0, 0);
    }
  });

  test(label + ": a second tab's edit while checking a stale count prevents a false reset", async () => {
    for (const mode of ["success", "missing", "offline", "newer", "account", "route", "focus"]) {
      let focused, cleaned = 0, reads = 0;
      const read = deferred(), patches = [], published = [];
      const scope = progressSandbox(source, extension, {
        window: { addEventListener: (name, fn) => { if (name === "focus") focused = fn; }, setTimeout: noop },
        document: { querySelector: () => ({ value: "0" }) },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        clearCollectionSegmentProgressForSubject: async () => { cleaned++; },
        bgmRequestPagedData: () => { reads++; return read.promise; },
        bgmRequest: async (_path, { body }) => { patches.push([Array.from(body.episode_id), body.type]); },
        writeValueAsync: async (_key, value) => { published.push(value); throw new Error("storage full"); },
      }, ["bindEpisodeProgressChanges"]);
      scope.state.accountId = 77;
      const notify = scope.api.bindEpisodeProgressChanges();
      const writes = scope.api.getCollectionWriteState(101);
      notify("202|other|1");
      notify(null);
      assert.equal(writes.progressStale, undefined);
      if (mode === "focus") focused();
      else notify("101|other|2");
      const save = scope.api.saveProgressFromInput();
      await new Promise(setImmediate);
      assert.equal(reads, 1);
      if (mode === "newer") notify("101|other|3");
      if (mode === "account" || mode === "route") changeContext(scope, mode === "account" ? "token" : mode);
      if (mode === "offline") read.reject(new Error("offline"));
      else if (mode === "missing") read.resolve({ data: [], notFound: true });
      else read.resolve({ data: [{ episode: { id: 1002 }, type: 2 }] });
      if (["offline", "missing", "newer"].includes(mode)) {
        await assert.rejects(save, /无法确认/);
        assert.ok(writes.progressStale);
      } else await save;
      const saved = mode === "success" || mode === "focus";
      assert.deepEqual(patches, saved ? [[[1002], 0]] : [], mode);
      assert.equal(cleaned, Number(saved));
      assert.equal(published.length, Number(saved));
      if (saved) {
        notify(published[0]);
        assert.equal(writes.progressStale, undefined, "ignore own notification");
      } else assert.doesNotMatch(scope.state.message, /已经是|已提交/);
    }
  });

  test(label + ": delayed token notices cannot publish an old progress read or cancel a different session's retry", async () => {
    for (const mode of ["queued", "response", "logout", "next page", "late credential", "unchanged",
      "failed unchanged", "same response", "same pages", "same unchanged"]) {
      const locks = progressLocks(), hold = deferred(), requests = [], published = [];
      const direct = mode.endsWith("unchanged"), pages = mode === "next page" || mode === "same pages";
      const same = mode.startsWith("same");
      let token = "TOKEN_A";
      const scope = progressSandbox(source, extension, {
        navigator: { locks }, window: { addEventListener: noop, setTimeout: noop },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        syncAccessTokenFromStorage: next => scope.api.setAccessTokenState(next),
        readValueFresh: async (key, fallback) => {
          // Another tab may save credentials while the no-op notification
          // waits for the storage lock, after checking the binding.
          if (key === scope.STORAGE.episodeChange && mode === "unchanged") token = "TOKEN_B";
          if (key !== scope.STORAGE.token) return fallback;
          if (mode === "failed unchanged") throw new Error("unavailable");
          if (mode === "late credential" && requests.length) scope.api.setAccessTokenState("TOKEN_C");
          return token;
        },
        writeValueAsync: async (_key, value) => published.push(value),
        bgmRequest: async (_path, options) => {
          requests.push([options.method || "GET", options.authToken]);
          if (!same) token = mode === "logout" ? "" : "TOKEN_B";
          const id = requests.length === 1 ? 1001 : 1002;
          return { data: [{ episode: { id }, type: id === 1001 ? 2 : 0 }], total: pages ? 2 : 1 };
        },
      }, ["bindCurrentBindingChanges", "bindEpisodeProgressChanges", "bgmRequestPagedData", "readEpisodePages",
        "isEpisodePage", "appendQuery"]);
      scope.api.bindCurrentBindingChanges();
      scope.state.checkProgressBinding = id => id === 101;
      scope.api.bindEpisodeProgressChanges();
      if (direct) scope.state.episodeCollections = [{ episode: { id: 1001 }, type: 2 }];
      else if (mode !== "queued") scope.api.getCollectionWriteState(101).progressStale = {};
      const prior = mode === "queued" && locks.request("biligumi-connector-progress-v1:101", () => hold.promise);
      const saving = scope.api.saveProgressFromInput();
      if (prior) {
        await new Promise(setImmediate);
        token = "TOKEN_B";
        hold.resolve();
        await prior;
      }
      if (mode === "failed unchanged") await assert.rejects(saving, /无法确认当前账号/);
      else await saving;
      const reads = direct || prior ? 0 : mode === "same pages" ? 2 : 1;
      assert.deepEqual(requests, Array(reads).fill(["GET", "TOKEN_A"]), mode);
      assert.equal(scope.state.token, mode === "late credential" ? "TOKEN_C" : token, mode);
      assert.equal(scope.api.getEpisodeCollectionType(1001), same || mode === "failed unchanged" ? 2 : 0, mode);
      assert.equal(published.length, same ? 1 : 0, mode);
      assert.equal(/已经是/.test(scope.state.message), same, mode);
      assert.equal(scope.state.manualProgressWrites.size, 0);
      assert.equal(locks.held.size, 0);
    }
  });

  test(label + ": an explicit zero resets only the signed-in user's fragments for this subject", async () => {
    for (const mode of ["empty", "completed", "rejected", "storage failure", "changed page", "missing account", "nonzero", "silent switch", "silent logout"]) {
      const record = { completed: [1], updatedAt: Date.now() };
      const retained = {
        "BV1|season:1:1-12|101|1|88": record,
        "BV1|season:2:1-12|202|1|77": record,
        "BV1|season:1:1-12|101|2": record,
      };
      const before = {
        ...retained,
        "BV1|season:1:1-12|101|1|77": record,
        "BV2|season:3:1-12|101|2|77": record,
      };
      let stored = structuredClone(before);
      const patches = [], notifications = [];
      let token = "TOKEN_A";
      const scope = progressSandbox(source, extension, {
        readValueFresh: async key => key === scope.STORAGE.token ? token : "",
        ...extractConstants(source, ["COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS", "COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES", "MAX_COLLECTION_SEGMENTS"]),
        document: { querySelector: () => ({ value: mode === "nonzero" ? "1" : "0" }) },
        readJsonValueFresh: async key => {
          if (key === scope.STORAGE.collectionSegmentProgress && mode.startsWith("silent")) {
            token = mode === "silent switch" ? "TOKEN_B" : "";
          }
          if (mode === "changed page") changeContext(scope, "route");
          return structuredClone(stored);
        },
        writeJsonValueAsync: async (_key, value) => {
          if (mode === "storage failure") throw new Error("offline");
          stored = structuredClone(value);
        },
        bgmRequest: async (_path, { body }) => {
          patches.push(body.type);
          if (mode === "rejected") throw Object.assign(new Error("denied"), { status: 403 });
        },
      }, ["normalizeCollectionSegmentProgress", "updateStoredCollectionSegmentProgress", "clearCollectionSegmentProgressForSubject"]);
      scope.state.accountId = mode === "missing account" ? null : 77;
      const empty = mode === "empty" || mode.startsWith("silent");
      if (!empty) scope.state.episodeCollections = [{ episode: scope.state.episodes[0], type: 2 }];
      scope.state.notifyEpisodeChange = async () => { notifications.push(true); };
      if (mode.startsWith("silent")) {
        await assert.rejects(scope.api.saveProgressFromInput(), /账号已切换/);
        assert.deepEqual(notifications, [], mode);
      } else if (mode === "rejected") await assert.rejects(scope.api.saveProgressFromInput(), /denied/);
      else await scope.api.saveProgressFromInput();
      assert.deepEqual(stored, mode === "empty" || mode === "completed" ? retained : before, mode);
      assert.deepEqual(patches, empty || mode === "nonzero" ? [] : [0], mode);
      if (mode === "storage failure") {
        assert.match(scope.state.error, /本地分段/);
        assert.equal(scope.api.getEpisodeCollectionType(1001), 0);
      }
    }
  });

  for (const mode of ["manual reset", "automatic mark"]) {
    test(label + ": a fragment cleanup failure survives the " + mode + " readback without repeating the PATCH", async () => {
      const automatic = mode === "automatic mark";
      for (const result of ["success", "failure", "404", "retry before read", "retry during read"]) {
        const retry = result.startsWith("retry");
        if (automatic && retry) continue;
        const read = deferred();
        const record = { completed: [1], updatedAt: Date.now() };
        const key = "BV2|season:3:1-12|101|1|77";
        let stored = { [key]: record };
        let offline = true, reads = 0;
        const patches = [];
        const scope = progressSandbox(source, extension, {
          ...extractConstants(source, ["COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS", "COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES", "MAX_COLLECTION_SEGMENTS"]),
          document: { querySelector: () => ({ value: "0" }) },
          getCurrentNormalEpisode: () => scope.state.episodes[0],
          recordCurrentCollectionSegmentProgressIfNeeded: async (_check, operation) => {
            operation.segmentProgressKey = key;
            return true;
          },
          readJsonValueFresh: async name => name === scope.STORAGE.collectionSegmentProgress ? structuredClone(stored) : {},
          writeJsonValueAsync: async (name, value) => {
            if (name !== scope.STORAGE.collectionSegmentProgress) return;
            if (offline) throw new Error("offline");
            stored = structuredClone(value);
          },
          bgmRequest: async (path, { method, body }) => {
            if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
            patches.push([Array.from(body.episode_id), body.type]);
          },
          bgmRequestPagedData: async path => {
            if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
            if (++reads === 1) {
              if (result === "404") return { data: [], notFound: true };
              if (result === "failure") throw new Error("read failed");
              if (result === "retry during read") return read.promise;
            }
            return { data: automatic ? [{ episode: { id: 1001 }, type: 2 }] : [] };
          },
        }, ["normalizeCollectionSegmentProgress", "updateStoredCollectionSegmentProgress",
          "clearCollectionSegmentProgressForSubject", "clearCurrentCollectionSegmentProgress"], true);
        scope.state.accountId = 77;
        scope.state.busy = false;
        if (!automatic) scope.state.episodeCollections = [{ episode: scope.state.episodes[0], type: 2 }];
        if (automatic) await scope.api.checkAutoWatchProgress();
        else await scope.api.saveProgressFromInput();
        assert.match(scope.state.error, /本地分段/);
        offline = false;
        if (result === "retry before read") await scope.api.saveProgressFromInput();
        scope.timers.shift()();
        await new Promise(setImmediate);
        assert.equal(reads, 1);
        if (result === "retry during read") {
          await scope.api.saveProgressFromInput();
          read.reject(new Error("late read failure"));
          await new Promise(setImmediate);
        }
        if (retry) assert.equal(scope.state.error, "");
        else assert.match(scope.state.error, /本地分段/);
        if (result === "failure" || result === "404") assert.match(scope.state.message, /暂时无法刷新/);
        if (retry) assert.doesNotMatch(scope.state.message, /暂时无法刷新/);
        assert.equal(scope.api.getEpisodeCollectionType(1001), automatic ? 2 : 0);
        assert.equal(scope.state.busy, false);
        if (automatic) await scope.api.loadSubjectBundle();
        else if (!retry) await scope.api.saveProgressFromInput();
        assert.equal(scope.state.error, "");
        assert.deepEqual(patches, [[[1001], automatic ? 2 : 0]]);
        if (!automatic) assert.deepEqual(stored, {});
      }
    });
  }

  test(label + ": a refresh overlapping IPC recovery cannot overwrite verified progress", async () => {
    const input = { value: "1" };
    const patch = deferred(), verification = deferred(), refresh = deferred();
    const started = deferred(), verifying = deferred(), rereading = deferred();
    const writes = [];
    const scope = bundleSandbox(source, extension, {
      document: { querySelector: () => input },
    }, ["saveProgressFromInput", "patchEpisodes", "recordEpisodeSync", "pruneSyncHistory", "applyLocalEpisodeProgress"]);
    const fetch = scope.bgmRequest;
    scope.bgmRequest = (path, options) => {
      if (options.method !== "PATCH") return fetch(path, options);
      writes.push(options.body.type);
      return writes.length === 1 ? scope.api.trackCollectionWrite(patch.promise, 101, scope.state.accountVersion) : Promise.resolve();
    };
    scope.bgmRequestPagedData = async (path, options) => {
      if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
      if (options.relayScope.choice === "official") {
        verifying.resolve();
        return verification.promise;
      }
      if (scope.api.getCollectionWriteState(101).count) {
        started.resolve();
        return { data: [] };
      }
      rereading.resolve();
      return refresh.promise;
    };
    const first = scope.api.saveProgressFromInput();
    const manual = scope.api.loadSubjectBundle();
    await started.promise;
    patch.reject(Object.assign(new Error("lost"), { transportKind: "ipc" }));
    await Promise.all([verifying.promise, rereading.promise]);
    verification.resolve({ data: [{ episode: { id: 1001 }, type: 2 }] });
    await first;
    assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
    refresh.resolve({ data: [] });
    await manual;
    assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
    assert.equal(scope.state.collection.rate, 9, "the collection still refreshes");
    input.value = "0";
    await scope.api.saveProgressFromInput();
    assert.deepEqual(writes, [2, 0]);
    assert.equal(scope.state.busy, false);
  });

  test(label + ": failed or stale verification cannot authorize a progress diff or erase a later change", async () => {
    for (const outcome of ["failed", "token", "route", "write", "newer read", "superseded", "context"]) {
      const gate = deferred();
      const input = { value: "0" };
      const patches = [];
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => input },
        bgmRequest: async (_path, { body }) => patches.push(body.type),
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        bgmRequestPagedData: () => gate.promise,
      });
      const writes = scope.api.getCollectionWriteState(101);
      writes.unverifiedEpisodes = new Map([[1001, 2]]);
      const save = scope.api.saveProgressFromInput();
      if (outcome === "token" || outcome === "route") changeContext(scope, outcome);
      if (outcome === "write") writes.version++;
      if (outcome === "newer read") writes.publishedRead++;
      if (outcome === "context") scope.state.collectionRefreshContext = {};
      let latest;
      if (outcome === "superseded") {
        input.value = "1";
        latest = scope.api.saveProgressFromInput();
      }
      if (outcome === "failed") gate.reject(new Error("malformed page"));
      else gate.resolve({ data: [{ episode: { id: 1001 }, type: 2 }] });
      if (["failed", "write", "newer read", "context"].includes(outcome)) {
        await assert.rejects(save, /无法确认/);
      } else {
        await Promise.all([save, latest]);
      }
      assert.deepEqual(patches, []);
      assert.equal(scope.api.getEpisodeCollectionType(1001), latest ? 2 : 0);
      assert.equal(writes.unverifiedEpisodes.size, latest ? 0 : 1);
      if (!latest) assert.doesNotMatch(scope.state.message || "", /进度已经是/);
    }
  });

  test(label + ": partial progress save keeps a committed batch when undoing later episodes fails", async () => {
    const scope = progressSandbox(source, extension, {
      bgmRequest: async (_path, { body }) => { if (body.type === 0) throw new Error("undo rejected"); },
    });
    scope.state.episodeCollections = [{ episode: scope.state.episodes[1], type: 2 }];
    await assert.rejects(scope.api.saveProgressFromInput(), /undo rejected/);
    assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
    assert.equal(scope.api.getEpisodeCollectionType(1002), 2);
  });

  test(label + ": a newer progress target cancels an unsent undo and skips superseded queued targets", async () => {
    for (const outcome of ["success", "first failed", "multiple queued"]) {
      const gate = deferred();
      const input = { value: "1" };
      const writes = [];
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => input },
        bgmRequest: async (_path, { body }) => {
          writes.push([Array.from(body.episode_id), body.type]);
          if (writes.length === 1) await gate.promise;
          if (body.episode_id.includes(1002)) throw new Error("episode 2 should stay watched");
          if (outcome === "first failed" && writes.length === 1) throw new Error("batch rejected");
        },
      });
      scope.state.episodeCollections = [{ episode: scope.state.episodes[1], type: 2 }];
      const first = scope.api.saveProgressFromInput();
      input.value = "0";
      const intermediate = outcome === "multiple queued" ? scope.api.saveProgressFromInput() : null;
      input.value = "2";
      const latest = scope.api.saveProgressFromInput();
      input.value = "0";
      assert.deepEqual(writes, [[[1001], 2]], "the second target cannot compute a stale diff");
      gate.resolve();
      await first;
      await Promise.all([intermediate, latest]);
      assert.deepEqual(writes, outcome === "first failed" ? [[[1001], 2], [[1001], 2]] : [[[1001], 2]]);
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      assert.equal(scope.api.getEpisodeCollectionType(1002), 2);
      assert.equal(scope.state.busy, false);
      assert.equal(scope.state.busyOwner, null);
      assert.equal(scope.timers.length, outcome === "first failed" ? 1 : 0);
      assert.equal(scope.state.manualProgressWrites.size, 0);
    }
  });

  test(label + ": a superseded save's 403 cannot reach the panel click error handler or end the next save", async () => {
    for (const latestFails of [false, true]) {
      const input = { value: "1" };
      const panel = { contains: () => true };
      const target = { dataset: { action: "save-progress" }, closest() { return this; } };
      const gates = [deferred(), deferred()];
      const writes = [];
      const errors = [];
      const scope = progressSandbox(source, extension, {
        API_RELAY_ID: "relay", handlePlatformAction: noop, shouldHandleModalAction: () => true,
        document: { getElementById: id => id === "panel" ? panel : null, querySelector: () => input },
        render: () => { if (scope.state.error) errors.push(scope.state.error); },
        bgmRequest: (_path, { body }) => {
          writes.push(Array.from(body.episode_id));
          return gates[writes.length - 1].promise;
        },
      }, ["handlePanelClick", "blockPanelEvent", "showError"]);
      const click = () => scope.api.handlePanelClick({ target, isTrusted: true, preventDefault: noop, stopPropagation: noop });
      click();
      input.value = "2";
      click();
      const queue = [...scope.state.manualProgressWrites.values()][0];
      assert.deepEqual(writes, [[1001]]);
      gates[0].reject(Object.assign(new Error("first rejected"), { status: 403 }));
      await new Promise(setImmediate);
      assert.deepEqual(writes, [[1001], [1001, 1002]]);
      assert.equal(scope.state.busy, true);
      assert.equal(scope.state.busyOwner, queue.latest);
      assert.equal(scope.state.error, "");
      if (latestFails) gates[1].reject(new Error("latest rejected"));
      else {
        scope.state.error = "stale notice";
        gates[1].resolve();
      }
      await new Promise(setImmediate);
      assert.equal(scope.state.busy, false);
      assert.equal(scope.state.busyOwner, null);
      assert.equal(scope.state.manualProgressWrites.size, 0);
      assert.deepEqual(errors, latestFails ? ["latest rejected"] : []);
      assert.equal(scope.state.error, latestFails ? "latest rejected" : "");
      if (!latestFails) {
        assert.match(scope.state.message, /2\/2/);
        assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
        assert.equal(scope.api.getEpisodeCollectionType(1002), 2);
      }
    }
  });

  test(label + ": a later manual target includes an automatic PATCH already in flight", async () => {
    for (const mode of ["reset", "same", "failed", "route", "token"]) {
      const gate = deferred(), sent = deferred(), cleanup = deferred();
      const patches = [];
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => ({ value: mode === "same" ? "1" : "0" }) },
        getCurrentNormalEpisode: () => scope.state.episodes[0],
        clearCurrentCollectionSegmentProgress: () => cleanup.promise,
        handleAutoWatchSyncFailure: noop,
        bgmRequest: async (_path, { body }) => {
          patches.push(body.type);
          sent.resolve();
          await gate.promise;
          if (mode === "failed") throw new Error("rejected");
        },
      });
      const auto = scope.api.checkAutoWatchProgress();
      await sent.promise;
      const manual = scope.api.saveProgressFromInput();
      assert.doesNotMatch(scope.state.message || "", /已经是/);
      assert.deepEqual(patches, [2], mode);
      if (mode === "route" || mode === "token") changeContext(scope, mode);
      gate.resolve();
      await new Promise(setImmediate);
      assert.deepEqual(patches, mode === "reset" ? [2, 0] : [2], mode);
      cleanup.resolve();
      await Promise.all([auto, manual]);
      if (mode === "reset") assert.equal(scope.api.getEpisodeCollectionType(1001), 0);
      if (mode === "same") assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      assert.equal(scope.state.manualProgressWrites.size, 0);
    }
  });

  test(label + ": a queued target includes an automatic mark sent while waiting for an earlier click", async () => {
    for (const mode of ["reset", "same", "rejected", "lost", "route", "token"]) {
      const click = deferred(), binding = deferred(), automatic = deferred(), cleanup = deferred();
      const video = { duration: 100, currentTime: 79 };
      const patches = [], remote = new Set();
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => ({ value: mode === "same" ? "1" : "0" }) },
        getCurrentNormalEpisode: () => scope.state.episodes[0],
        getActiveVideoElement: () => video, AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: 300,
        recordCurrentCollectionSegmentProgressIfNeeded: () => binding.promise,
        clearCurrentCollectionSegmentProgress: () => cleanup.promise,
        handleAutoWatchSyncFailure: noop,
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        bgmRequestPagedData: async () => ({ data: [...remote].map(id => ({ episode: { id }, type: 2 })) }),
        bgmRequest: async (_path, { body }) => {
          patches.push([Array.from(body.episode_id), body.type]);
          if (patches.length === 1) await click.promise;
          else if (patches.length === 2) {
            await automatic.promise;
            if (mode === "rejected") throw Object.assign(new Error("rejected"), { status: 403 });
          }
          for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
          if (patches.length === 2 && mode === "lost" && body.episode_id[0] === 1001) {
            throw Object.assign(new Error("lost"), { transportKind: "ipc" });
          }
        },
      }, ["updateAutoWatchJumpState", "isNaturalAutoWatchTimeAdvance"]);
      await scope.api.checkAutoWatchProgress();
      const single = scope.api.toggleEpisode(1002, false);
      video.currentTime = 81;
      const playback = scope.api.checkAutoWatchProgress();
      const batch = scope.api.saveProgressFromInput();
      binding.resolve(true);
      await new Promise(setImmediate);
      assert.deepEqual(patches, [[[1002], 2], [[1001], 2]]);
      click.resolve();
      await single;
      await new Promise(setImmediate);
      assert.equal(patches.length, 2, "do not compute a stale reset while the automatic PATCH is pending");
      const changed = mode === "token" || mode === "route";
      if (changed) changeContext(scope, mode);
      automatic.resolve();
      await batch;
      cleanup.resolve();
      await playback;
      if (changed) assert.equal(patches.length, 2);
      else {
        const keepFirst = mode === "same";
        assert.deepEqual(patches[2], [keepFirst || mode === "rejected" ? [1002] : [1001, 1002], 0], mode);
        assert.deepEqual([...remote], keepFirst ? [1001] : [], mode);
        assert.equal(scope.api.getEpisodeCollectionType(1001), keepFirst ? 2 : 0, mode);
        assert.equal(scope.api.getEpisodeCollectionType(1002), 0, mode);
      }
      assert.equal(scope.state.manualProgressWrites.size, 0);
    }
  });

  test(label + ": a batch target waits for earlier single toggles, including failed and unconfirmed ones", async () => {
    for (const mode of ["mark", "undo", "rejected", "lost", "token", "route"]) {
      const gate = deferred(), patches = [];
      let remote = mode === "undo" ? 2 : 0;
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => ({ value: mode === "undo" ? "1" : "0" }) },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        bgmRequestPagedData: async () => ({ data: [{ episode: { id: 1001 }, type: remote }] }),
        bgmRequest: async (_path, { body }) => {
          patches.push(body.type);
          if (patches.length === 1) {
            await gate.promise;
            if (mode === "rejected") throw new Error("rejected");
          }
          remote = body.type;
          if (mode === "lost" && patches.length === 1) throw Object.assign(new Error("lost"), { transportKind: "ipc" });
        },
      });
      scope.state.episodeCollections = [{ episode: { id: 1001 }, type: remote }];
      const toggle = scope.api.toggleEpisode(1001, remote === 2).catch(scope.showError);
      const batch = scope.api.saveProgressFromInput();
      await new Promise(setImmediate);
      assert.doesNotMatch(scope.state.message, /已经是/, mode);
      assert.equal(patches.length, 1);
      if (mode === "route" || mode === "token") changeContext(scope, mode);
      gate.resolve();
      await Promise.all([toggle, batch]);
      assert.deepEqual(patches, mode === "undo" ? [0, 2] : ["rejected", "route", "token"].includes(mode) ? [2] : [2, 0], mode);
      if (!["route", "token"].includes(mode)) {
        assert.equal(remote, mode === "undo" ? 2 : 0, mode);
        assert.equal(scope.api.getEpisodeCollectionType(1001), remote, mode);
        assert.equal(scope.state.busy, false);
      }
      assert.equal(scope.state.manualProgressWrites.size, 0);
    }
  });

  test(label + ": verifying one lost toggle preserves another confirmed toggle for the queued batch", async () => {
    for (const initial of [0, 2]) {
      const gate = deferred(), patches = [];
      const remote = new Map([[1001, initial], [1002, initial]]);
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => ({ value: String(initial) }) },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        bgmRequestPagedData: async () => ({ data: scope.state.episodes.map(episode => ({ episode, type: initial })) }),
        bgmRequest: async (_path, { body }) => {
          const ids = Array.from(body.episode_id);
          patches.push([ids, body.type]);
          await gate.promise;
          for (const id of ids) remote.set(id, body.type);
          if (ids[0] === 1002 && body.type !== initial) throw Object.assign(new Error("lost"), { transportKind: "ipc" });
        },
      });
      scope.state.episodeCollections = scope.state.episodes.map(episode => ({ episode, type: initial }));
      const first = scope.api.toggleEpisode(1001, initial === 2);
      const second = scope.api.toggleEpisode(1002, initial === 2).catch(scope.showError);
      const batch = scope.api.saveProgressFromInput();
      gate.resolve();
      await Promise.all([first, second, batch]);
      assert.deepEqual(patches, [[[1001], 2 - initial], [[1002], 2 - initial], [[1001, 1002], initial]]);
      assert.deepEqual([...remote.values()], [initial, initial]);
      assert.equal(scope.api.getEpisodeCollectionType(1001), initial);
      assert.equal(scope.api.getCollectionWriteState(101).unverifiedEpisodes.size, 0);
      assert.equal(scope.state.manualProgressWrites.size, 0);
    }
  });

  test(label + ": verification of a lost undo preserves a confirmed first batch, including before a queued reset", async () => {
    for (const queued of [false, true]) {
      const undo = deferred(), sent = deferred(), patches = [];
      const input = { value: "1" };
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => input },
        createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
        bgmRequestPagedData: async () => ({ data: [{ episode: scope.state.episodes[1], type: 2 }] }),
        bgmRequest: async (_path, { body }) => {
          patches.push([Array.from(body.episode_id), body.type]);
          if (patches.length === 2) {
            sent.resolve();
            await undo.promise;
            throw Object.assign(new Error("lost"), { transportKind: "ipc" });
          }
        },
      });
      scope.state.episodeCollections = [{ episode: scope.state.episodes[1], type: 2 }];
      const first = scope.api.saveProgressFromInput();
      await sent.promise;
      input.value = "0";
      const reset = queued && scope.api.saveProgressFromInput();
      undo.resolve();
      if (queued) {
        await Promise.all([first, reset]);
        assert.deepEqual(patches, [[[1001], 2], [[1002], 0], [[1001, 1002], 0]]);
      } else {
        await assert.rejects(first, /lost/);
        assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
        assert.equal(scope.api.getCollectionWriteState(101).unverifiedEpisodes.get(1002), 0);
      }
      assert.equal(scope.state.manualProgressWrites.size, 0);
    }
  });

  test(label + ": a lost reset of the same episode must be verified without its earlier confirmed mark", async () => {
    const gate = deferred(), patches = [];
    const scope = progressSandbox(source, extension, {
      document: { querySelector: () => ({ value: "0" }) },
      createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
      bgmRequestPagedData: async () => ({ data: [] }),
      bgmRequest: async (_path, { body }) => {
        patches.push(body.type);
        await gate.promise;
        if (!body.type) throw Object.assign(new Error("lost"), { transportKind: "ipc" });
      },
    });
    const toggle = scope.api.toggleEpisode(1001, false);
    const reset = scope.api.saveProgressFromInput();
    gate.resolve();
    await Promise.all([toggle, reset]);
    assert.deepEqual(patches, [2, 0]);
    assert.equal(scope.api.getEpisodeCollectionType(1001), 0);
    assert.equal(scope.api.getCollectionWriteState(101).unverifiedEpisodes.size, 0);
    assert.equal(scope.state.manualProgressWrites.size, 0);
  });

  test(label + ": a batch queued during the toggle refresh uses confirmed progress even when the GET lags", async () => {
    for (const watched of [false, true]) {
      for (const queued of [false, true]) {
        const entered = deferred(), gate = deferred(), patches = [];
        const initial = watched ? 2 : 0;
        let remote = initial;
        const scope = bundleSandbox(source, extension, {
          document: { querySelector: () => ({ value: watched ? "1" : "0" }) },
          bgmRequest: async (path, { method, body }) => {
            if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
            patches.push(body.type);
            assert.deepEqual(Array.from(body.episode_id), [1001]);
            remote = body.type;
          },
          bgmRequestPagedData: async path => {
            if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
            entered.resolve();
            await gate.promise;
            return { data: [{ episode: { id: 1001 }, type: initial }, { episode: { id: 1002 }, type: 1 }] };
          },
        }, ["toggleEpisode", "patchEpisodes", "recordEpisodeSync", "pruneSyncHistory", "saveProgressFromInput", "applyLocalEpisodeProgress"]);
        scope.state.episodeCollections = [{ episode: { id: 1001 }, type: initial }];
        const toggle = scope.api.toggleEpisode(1001, watched);
        await entered.promise;
        const batch = queued && scope.api.saveProgressFromInput();
        gate.resolve();
        await Promise.all([toggle, batch]);
        assert.deepEqual(patches, queued ? [2 - initial, initial] : [2 - initial]);
        assert.equal(scope.api.getEpisodeCollectionType(1001), remote);
        assert.equal(scope.api.getEpisodeCollectionType(1002), 1, "unrelated progress from the read is retained");
        assert.equal(scope.state.manualProgressWrites.size, 0);
        await scope.api.loadSubjectBundle();
        assert.equal(scope.api.getEpisodeCollectionType(1001), initial, "subsequent refreshes are independent");
      }
    }
  });

  test(label + ": a single episode acknowledgement is available during its GET, never before its PATCH resolves", async () => {
    for (const undo of [false, true]) {
      const patch = deferred(), read = deferred(), entered = deferred();
      const scope = progressSandbox(source, extension, {
        bgmRequest: async (path, { method }) => method === "PATCH"
          ? scope.api.trackCollectionWrite(patch.promise, 101, scope.state.accountVersion)
          : path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 },
        bgmRequestPagedData: async path => {
          if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
          entered.resolve();
          await read.promise;
          return { data: undo ? [] : [{ episode: { id: 1001 }, type: 2 }] };
        },
      }, [], true);
      if (undo) scope.state.episodeCollections = [{ episode: { id: 1001 }, type: 2 }];
      const writes = scope.api.getCollectionWriteState(101);
      const toggle = scope.api.toggleEpisode(1001, undo);
      assert.equal(scope.api.getPendingEpisodeProgress(writes), undefined);
      patch.resolve();
      await entered.promise;
      const acknowledged = scope.api.getPendingEpisodeProgress(writes)?.get(1001);
      read.resolve();
      await toggle;
      assert.equal(acknowledged, undo ? 0 : 2);
      assert.equal(scope.api.getPendingEpisodeProgress(writes), undefined, "a matching GET retires the acknowledgement");
    }
  });

  test(label + ": a manual refresh started during the episode PATCH cannot replace the post-save GET", async () => {
    const patch = deferred(), stale = deferred(), started = deferred();
    let reads = 0;
    const scope = progressSandbox(source, extension, {
      bgmRequest: async (path, { method }) => method === "PATCH"
        ? scope.api.trackCollectionWrite(patch.promise, 101, scope.state.accountVersion)
        : path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 },
      bgmRequestPagedData: async path => {
        if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
        if (++reads === 1) { started.resolve(); await stale.promise; }
        return { data: [] };
      },
    }, [], true);
    const toggle = scope.api.toggleEpisode(1001, false);
    const manual = scope.api.loadSubjectBundle();
    await started.promise;
    patch.resolve();
    await new Promise(setImmediate);
    stale.resolve();
    await Promise.all([manual, toggle]);
    assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
    assert.equal(reads, 2);
  });

  for (const edit of ["rating", "status", "editor"]) {
    test(label + ": " + edit + " readback cannot undo a confirmed episode change", async () => {
      for (const mode of ["auto", "batch", "toggle", "undo", "matched", "expired", "manual read", "pending auto", "missing progress", "missing collection"]) {
        const gate = deferred(), started = deferred(), patches = [];
        const input = { value: "1" };
        const undo = mode === "undo";
        const missing = mode.startsWith("missing");
        let unavailable = missing;
        let playing = mode === "auto" || mode === "pending auto";
        let reflect = false;
        const scope = progressSandbox(source, extension, {
          getRateLevel: () => "", document: { querySelector: () => input },
          getCurrentNormalEpisode: () => playing ? scope.state.episodes[0] : null,
          bgmRequest: async (path, { method, body }) => {
            if (method !== "PATCH") {
              if (path.startsWith("/v0/subjects/")) return { id: 101 };
              if (mode === "missing collection" && unavailable) return null;
              return { type: 4, rate: 8, comment: "new" };
            }
            if (body.episode_id) {
              patches.push([Array.from(body.episode_id), body.type]);
              started.resolve();
            }
            const pending = mode === "pending auto" && body.episode_id && body.type === 2;
            return scope.api.trackCollectionWrite(pending ? gate.promise : Promise.resolve(), 101, scope.state.accountVersion);
          },
          bgmRequestPagedData: async path => {
            if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
            if (unavailable) {
              unavailable = false;
              return { data: [], notFound: true };
            }
            const data = [{ episode: { id: 1002 }, type: 1 }];
            if (reflect || undo) data.push({ episode: { id: 1001 }, type: 2 });
            return { data };
          },
          sleep: async () => {},
        }, ["rateSubject", "updateCollection", "refreshCollectionAfterSave"], true);
        if (undo) scope.state.episodeCollections = [{ episode: { id: 1001 }, type: 2 }];
        const mark = playing ? scope.api.checkAutoWatchProgress()
          : mode === "toggle" || undo ? scope.api.toggleEpisode(1001, undo) : scope.api.saveProgressFromInput();
        if (mode === "pending auto") await started.promise;
        else await mark;
        playing = false;
        if (mode === "expired") scope.state.collectionRefreshContext.progressRefresh.createdAt -= 300001;
        if (mode === "manual read") await scope.api.loadSubjectBundle();
        reflect = mode === "matched";
        const save = async () => {
          if (edit === "rating") return scope.api.rateSubject(8);
          if (edit === "status") return scope.api.updateCollection({ type: 4 });
          const context = scope.api.captureCollectionOperationContext();
          await scope.api.writeCollectionEdit(context, { comment: "new" }, "saving");
          await scope.api.refreshCollectionAfterSave(context);
        };
        const saved = save();
        await new Promise(setImmediate);
        gate.resolve();
        await Promise.all([mark, saved]);
        assert.equal(scope.state.busy, false, mode);
        if (!missing) assert.equal(scope.api.getEpisodeCollectionType(1002), 1, "read unrelated remote changes");
        const keep = !["expired", "manual read"].includes(mode);
        assert.equal(scope.api.getEpisodeCollectionType(1001), keep && !undo ? 2 : 0, mode);
        reflect = false;
        for (const timer of scope.timers.splice(0)) timer();
        await new Promise(setImmediate);
        if ((mode === "matched" || missing) && edit !== "rating") await save();
        assert.equal(scope.api.getEpisodeCollectionType(1002), 1, "read unrelated remote changes");
        const retained = keep && mode !== "matched";
        assert.equal(scope.api.getEpisodeCollectionType(1001), retained && !undo ? 2 : 0, mode);
        input.value = undo ? "1" : "0";
        await scope.api.saveProgressFromInput();
        assert.deepEqual(patches.slice(1), retained ? [[[1001], undo ? 2 : 0]] : [], mode);
      }
    });
  }

  test(label + ": a failed manual refresh during editor or rating readback cannot retire episode changes", async () => {
    for (const action of ["rating", "editor"]) {
      for (const mode of ["404", "lagging", "matched", "manual 404", "manual success"]) {
        const first = deferred(), second = deferred(), input = { value: "1" }, patches = [];
        let reads = 0;
        const scope = progressSandbox(source, extension, {
          document: { querySelector: () => input }, getRateLevel: () => "", getCurrentNormalEpisode: () => null,
          bgmRequest: (path, { method, body }) => {
            if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3, rate: 8 };
            if (body.episode_id) patches.push([Array.from(body.episode_id), body.type]);
            return scope.api.trackCollectionWrite(Promise.resolve(), 101, scope.state.accountVersion);
          },
          bgmRequestPagedData: async path => {
            if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
            const n = ++reads;
            if (n === 1) {
              await first.promise;
              if (mode === "404") return { data: [], notFound: true };
              if (mode === "matched") return { data: [{ episode: { id: 1001 }, type: 2 }] };
            }
            if (n === 2) {
              await second.promise;
              if (mode === "manual 404") return { data: [], notFound: true };
              if (mode !== "manual success") throw new Error("offline");
            }
            return { data: [] };
          },
        }, ["rateSubject", "refreshCollectionAfterSave"], true);
        const edit = async () => {
          if (action === "rating") return scope.api.rateSubject(8);
          const context = scope.api.captureCollectionOperationContext();
          await scope.api.writeCollectionEdit(context, { rate: 8 }, "saving");
          await scope.api.refreshCollectionAfterSave(context);
        };
        await scope.api.saveProgressFromInput();
        const save = edit();
        await new Promise(setImmediate);
        assert.equal(reads, 1);
        const manual = scope.api.loadSubjectBundle().catch(scope.api.showError);
        await new Promise(setImmediate);
        assert.equal(reads, 2);
        if (mode === "404" || mode === "manual success") {
          second.resolve();
          await manual;
        }
        first.resolve();
        await save;
        second.resolve();
        await manual;
        if (action === "editor") await edit();
        else {
          for (const timer of scope.timers.splice(0)) timer();
          await new Promise(setImmediate);
        }
        // A matching read retires the acknowledgement. An independent
        // successful read is authoritative even if the edit returns last.
        const keep = mode !== "matched" && mode !== "manual success";
        assert.equal(scope.api.getEpisodeCollectionType(1001), keep ? 2 : 0, action + " " + mode);
        input.value = "0";
        await scope.api.saveProgressFromInput();
        assert.deepEqual(patches, keep ? [[[1001], 2], [[1001], 0]] : [[[1001], 2]], action + " " + mode);
        assert.equal(scope.state.busy, false);
      }
    }
  });

  test(label + ": an automatic refresh retains each acknowledged episode until an independent read", async () => {
    for (const action of ["one", "two", "manual", "between"]) {
      const patches = [];
      let reads = 0;
      const scope = progressSandbox(source, extension, {
        bgmRequest: async (path, { method, body }) => {
          if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
          patches.push([Array.from(body.episode_id), body.type]);
          return scope.api.trackCollectionWrite(Promise.resolve(), 101, scope.state.accountVersion);
        },
        bgmRequestPagedData: async path => {
          if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
          reads++;
          return { data: [{ episode: { id: 1003 }, type: 1 }] };
        },
      }, [], true);
      scope.state.episodes.push({ id: 1003, type: 0, sort: 3 });
      scope.getCurrentNormalEpisode = () => scope.state.episodes[0];
      await scope.api.checkAutoWatchProgress();
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      if (action === "manual" || action === "between") await scope.api.loadSubjectBundle();
      const second = action === "two" || action === "between";
      if (second) {
        scope.getCurrentNormalEpisode = () => scope.state.episodes[1];
        await scope.api.checkAutoWatchProgress();
      }
      for (const callback of scope.timers.splice(0)) callback();
      await new Promise(setImmediate);
      assert.equal(reads, action === "between" ? 2 : 1, action);
      assert.equal(scope.api.getEpisodeCollectionType(1001), ["one", "two"].includes(action) ? 2 : 0, action);
      assert.equal(scope.api.getEpisodeCollectionType(1002), second ? 2 : 0, action);
      assert.equal(scope.api.getEpisodeCollectionType(1003), 1, action);
      if (action === "one") {
        scope.document.querySelector = () => ({ value: "0" });
        await scope.api.saveProgressFromInput();
        assert.deepEqual(patches, [[[1001], 2], [[1001], 0]]);
      } else {
        await scope.api.loadSubjectBundle();
        assert.equal(scope.api.getEpisodeCollectionType(1002), 0);
      }
    }
  });

  test(label + ": consecutive automatic marks, batches and clicks retain every acknowledged change", async () => {
    for (const first of ["automatic", "batch"]) {
      for (const second of ["batch", "automatic", "click", "lost response"]) {
        const patches = [], input = { value: "1" };
        const scope = progressSandbox(source, extension, {
          document: { querySelector: () => input },
          bgmRequest: async (path, { method, body }) => {
            if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
            patches.push([Array.from(body.episode_id), body.type]);
            const lost = patches.length === 2 && second === "lost response";
            const result = lost ? Promise.reject(Object.assign(new Error("lost"), { transportKind: "ipc" })) : Promise.resolve();
            return scope.api.trackCollectionWrite(result, 101, scope.state.accountVersion);
          },
          bgmRequestPagedData: async (path, options) => {
            if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
            // Only the dedicated verification sees episode 2. Neither GET
            // has caught up with the previous acknowledged episode 1.
            return { data: options.maxRetries === 0 ? [{ episode: { id: 1002 }, type: 2 }] : [] };
          },
        }, [], true);
        scope.getCurrentNormalEpisode = () => scope.state.episodes[0];
        if (first === "automatic") await scope.api.checkAutoWatchProgress();
        else await scope.api.saveProgressFromInput();
        assert.equal(scope.state.manualProgressWrites.size, 0);
        scope.getCurrentNormalEpisode = () => scope.state.episodes[1];
        input.value = "2";
        if (second === "automatic") await scope.api.checkAutoWatchProgress();
        else if (second === "click") await scope.api.toggleEpisode(1002, false);
        else await scope.api.saveProgressFromInput();
        for (const callback of scope.timers.splice(0)) callback();
        await new Promise(setImmediate);
        assert.equal(scope.api.getEpisodeCollectionType(1001), 2, first + " then " + second);
        assert.equal(scope.api.getEpisodeCollectionType(1002), 2);
        input.value = "0";
        await scope.api.saveProgressFromInput();
        assert.deepEqual(patches, [[[1001], 2], [[1002], 2], [[1001, 1002], 0]]);
      }
    }
  });

  for (const undo of [false, true]) {
    test(label + ": verification retires only reflected older " + (undo ? "resets" : "marks") + " before a delayed GET", async () => {
      for (const scenario of ["partial", "another tab", "late replica", "newer edit", "offline", "manual refresh", "token", "route"]) {
        const matched = scenario !== "partial";
        const recheck = deferred();
        let retryOptions;
        const input = { value: "1" }, patches = [], reads = [];
        const oldId = undo ? 1002 : 1001, newId = undo ? 1001 : 1002;
        const initial = undo ? [1001, 1002] : [];
        const remote = new Set(initial);
        const rows = ids => ids.map(id => ({ episode: { id }, type: 2 }));
        const scope = progressSandbox(source, extension, {
          document: { querySelector: () => input },
          bgmRequest: async (path, { method, body }) => {
            if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
            patches.push([Array.from(body.episode_id), body.type]);
            for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
            const result = patches.length === 2
              ? Promise.reject(Object.assign(new Error("lost reply"), { transportKind: "ipc" })) : Promise.resolve();
            return scope.api.trackCollectionWrite(result, 101, scope.state.accountVersion);
          },
          bgmRequestPagedData: async (path, options) => {
            if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
            const verify = options.maxRetries === 0;
            reads.push(verify ? "verify" : "delayed");
            // A delayed replica can contradict both a prior verified change
            // and the new one, even without an edit from another tab.
            if (!verify) return { data: rows(scenario === "newer edit" || reads.length > 3 ? [...remote] : initial) };
            if (reads.length > 1) {
              retryOptions = options;
              if (scenario === "offline") throw new Error("unavailable");
              if (["manual refresh", "token", "route"].includes(scenario)) return recheck.promise;
            }
            return { data: rows(matched ? [...remote] : [undo ? oldId : newId]) };
          },
        }, [], true);
        scope.state.episodeCollections = rows(initial);
        await scope.api.saveProgressFromInput();
        input.value = undo ? "0" : "2";
        await scope.api.saveProgressFromInput();
        if (scenario === "another tab" || scenario === "newer edit") {
          if (undo) remote.add(oldId);
          else remote.delete(oldId);
        }
        for (const timer of scope.timers.splice(0)) timer();
        await new Promise(setImmediate);
        const expectedReads = ["verify", "delayed"];
        if (matched && scenario !== "newer edit") {
          expectedReads.push("verify");
          assert.equal(retryOptions?.dedup, false);
          assert.equal(retryOptions.authToken, "TOKEN_A");
          assert.equal(retryOptions.relayScope.choice, "official");
        }
        assert.deepEqual(reads, expectedReads, scenario);
        if (["manual refresh", "token", "route"].includes(scenario)) {
          assert.equal(retryOptions.relayScope.canContinue(), true);
          if (scenario === "manual refresh") {
            if (undo) remote.add(oldId);
            else remote.delete(oldId);
            await scope.api.loadSubjectBundle();
            assert.deepEqual(reads, [...expectedReads, "delayed"]);
          } else changeContext(scope, scenario);
          assert.equal(retryOptions.relayScope.canContinue(), false);
          recheck.resolve({ data: rows([1001, 1002]) });
          await new Promise(setImmediate);
          if (scenario !== "manual refresh") {
            assert.equal(scope.state.episodeCollections.length, 0);
            assert.equal(scope.state.collection.comment, "B");
            assert.equal(patches.length, 2);
            continue;
          }
        }
        if (scenario === "offline") assert.match(scope.state.message, /暂时无法读取观看进度/);
        const type = undo ? 0 : 2;
        assert.equal(scope.api.getEpisodeCollectionType(newId), type);
        assert.equal(scope.api.getEpisodeCollectionType(oldId), remote.has(oldId) ? 2 : 0);
        await scope.api.saveProgressFromInput();
        const expected = [[[oldId], type], [[newId], type]];
        if (["another tab", "newer edit", "manual refresh"].includes(scenario)) expected.push([[oldId], type]);
        assert.deepEqual(patches, expected);
        assert.deepEqual([...remote].sort(), undo ? [] : [1001, 1002]);
      }
    });
  }

  test(label + ": intervening edits and episode writes keep the batch verification through a lagging read", async () => {
    for (const action of ["auto", "during auto click", "during auto rating", "during auto status",
      "click then auto", "click then remote edit", "click then refresh",
      "editor", "status", "rating", "click", "batch", "other tab", "manual", "offline", "refresh during edit"]) {
      const input = { value: "1" }, remote = new Set(), patches = [];
      const automatic = deferred();
      let checks = 0, reads = 0;
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => input }, getRateLevel: () => "", sleep: async () => {},
        bgmRequest: async (path, { method, body }) => {
          if (action === "offline" && method !== "PATCH" && !reads) return { type: 3, comment: "old" };
          if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 4, rate: 6, comment: "new" };
          if (body.episode_id) {
            patches.push([Array.from(body.episode_id), body.type]);
            for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
          }
          const lost = body.episode_id && patches.length === 2;
          const result = lost ? Promise.reject(Object.assign(new Error("lost"), { transportKind: "ipc" }))
            : body.episode_id && patches.length === 3 && action.startsWith("during auto") ? automatic.promise : Promise.resolve();
          return scope.api.trackCollectionWrite(result, 101, scope.state.accountVersion);
        },
        bgmRequestPagedData: async (path, options) => {
          if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
          if (options.maxRetries !== 0) {
            reads++;
            return { data: [] };
          }
          checks++;
          if (checks === 2 && action === "offline") throw new Error("offline");
          if (checks === 2 && action === "refresh during edit") {
            remote.clear();
            await scope.api.loadSubjectBundle();
            return { data: [{ episode: { id: 1001 }, type: 2 }] };
          }
          return { data: Array.from(remote, id => ({ episode: { id }, type: 2 })) };
        },
      }, ["updateCollection", "rateSubject", "refreshCollectionAfterSave"], true);
      scope.state.episodes.push({ id: 1003, type: 0, sort: 3 });
      await scope.api.saveProgressFromInput();
      input.value = "2";
      await scope.api.saveProgressFromInput();
      assert.equal(checks, 1);
      if (action === "other tab") remote.delete(1001);
      if (action === "manual") {
        remote.clear();
        await scope.api.loadSubjectBundle();
      } else if (["editor", "other tab", "offline", "refresh during edit"].includes(action)) {
        const edit = scope.api.captureCollectionOperationContext();
        await scope.api.writeCollectionEdit(edit, { comment: "new" }, "saving");
        await scope.api.refreshCollectionAfterSave(edit);
      } else if (action.startsWith("during auto")) {
        scope.state.episodes.push({ id: 1004, type: 0, sort: 4 });
        scope.getCurrentNormalEpisode = () => scope.state.episodes[2];
        const mark = scope.api.checkAutoWatchProgress();
        await new Promise(setImmediate);
        assert.deepEqual(patches[2], [[1003], 2]);
        const next = action.endsWith("click") ? scope.api.toggleEpisode(1004, false)
          : action.endsWith("rating") ? scope.api.rateSubject(6) : scope.api.updateCollection({ type: 4 });
        await new Promise(setImmediate);
        automatic.resolve();
        await Promise.all([mark, next]);
      } else if (action.startsWith("click then")) {
        scope.state.episodes.push({ id: 1004, type: 0, sort: 4 });
        await scope.api.toggleEpisode(1004, false);
        assert.equal(checks, 2);
        if (action === "click then refresh") {
          remote.clear();
          await scope.api.loadSubjectBundle();
        } else {
          if (action === "click then remote edit") remote.delete(1001);
          scope.getCurrentNormalEpisode = () => scope.state.episodes[2];
          await scope.api.checkAutoWatchProgress();
        }
      } else if (action === "auto") {
        scope.getCurrentNormalEpisode = () => scope.state.episodes[2];
        await scope.api.checkAutoWatchProgress();
        assert.equal(remote.has(1003), true);
      } else if (action === "rating") await scope.api.rateSubject(6);
      else if (action === "status") await scope.api.updateCollection({ type: 4 });
      else if (action === "click") await scope.api.toggleEpisode(1003, false);
      else {
        input.value = "3";
        await scope.api.saveProgressFromInput();
      }
      for (const timer of scope.timers.splice(0)) timer();
      await new Promise(setImmediate);
      const repeated = action.startsWith("click then");
      assert.equal(checks, action === "manual" ? 1 : repeated && action !== "click then refresh" ? 3 : 2, action);
      assert.equal(reads, action === "refresh during edit" || repeated ? 2 : 1, action);
      if (action === "offline") assert.match(scope.state.message, /暂时无法读取观看进度/);
      for (const { id } of scope.state.episodes) assert.equal(scope.api.getEpisodeCollectionType(id), remote.has(id) ? 2 : 0, action);
      input.value = "0";
      await scope.api.saveProgressFromInput();
      assert.equal(remote.size, 0, action + ": the reset must include the previously verified first episode");
    }
  });

  test(label + ": a lagging progress read cannot erase a prior change during or just after readback", async () => {
    for (const mode of ["during", "after", "click", "matched", "expired"]) {
      const gate = deferred(), entered = deferred(), input = { value: "1" };
      const patches = [];
      let reads = 0;
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => input },
        bgmRequest: async (path, { method, body }) => {
          if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
          patches.push([Array.from(body.episode_id), body.type]);
          return scope.api.trackCollectionWrite(Promise.resolve(), 101, scope.state.accountVersion);
        },
        bgmRequestPagedData: async path => {
          if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
          if (++reads === 1) {
            entered.resolve();
            await gate.promise;
            if (mode === "matched") return { data: [{ episode: { id: 1001 }, type: 2 }] };
          }
          return { data: [] };
        },
      }, [], true);
      const first = mode === "click" ? scope.api.toggleEpisode(1001, false) : scope.api.saveProgressFromInput();
      if (mode !== "click") {
        await first;
        scope.timers.shift()();
      }
      await entered.promise;
      if (mode !== "during") {
        gate.resolve();
        await first;
        await new Promise(setImmediate);
      }
      if (mode === "expired") scope.state.collectionRefreshContext.progressRefresh.createdAt -= 300001;
      input.value = "2";
      await scope.api.saveProgressFromInput();
      gate.resolve();
      await new Promise(setImmediate);
      for (const timer of scope.timers.splice(0)) timer();
      await new Promise(setImmediate);
      // A matching read or elapsed protection period lets a later remote
      // change win. Otherwise the first acknowledgement is still pending.
      const protect = mode !== "matched" && mode !== "expired";
      assert.equal(scope.api.getEpisodeCollectionType(1001), protect ? 2 : 0, mode);
      input.value = "0";
      await scope.api.saveProgressFromInput();
      assert.deepEqual(patches[2], [protect ? [1001, 1002] : [1002], 0], mode);
    }
  });

  for (const mode of ["repeat", "limited batch", "limited toggle", "limited automatic", "matched toggle"]) {
    test(label + ": consecutive progress targets respect earlier confirmations after a " + mode, async () => {
      const gate = deferred(), entered = deferred(), input = { value: "1" };
      const remote = new Set(), patches = [];
      const matched = mode === "matched toggle";
      let reads = 0;
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => input },
        bgmRequest: async (path, { method, body }) => {
          if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
          patches.push([Array.from(body.episode_id), body.type]);
          const write = async () => {
            if (mode === "repeat" && patches.length === 1) { entered.resolve(); await gate.promise; }
            if (mode.startsWith("limited") && patches.length === 2) throw Object.assign(new Error("rate limit"), { status: 429 });
            for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
          };
          return scope.api.trackCollectionWrite(write(), 101, scope.state.accountVersion);
        },
        bgmRequestPagedData: async path => {
          if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
          if (matched && ++reads === 1) { entered.resolve(); await gate.promise; }
          return { data: matched ? Array.from(remote, id => ({ episode: { id }, type: 2 })) : [] };
        },
      }, [], true);
      const target = n => {
        input.value = String(n);
        return scope.api.saveProgressFromInput();
      };
      if (matched || mode === "repeat") {
        const first = matched ? scope.api.toggleEpisode(1001, false) : target(1);
        await entered.promise;
        const next = target(matched ? 2 : 1);
        gate.resolve();
        await Promise.all([first, next]);
        // Another tab can undo an episode after a GET has confirmed it.
        if (matched) remote.delete(1001);
      } else {
        await target(1);
        scope.getCurrentNormalEpisode = () => scope.state.episodes[1];
        const limited = mode === "limited toggle" ? scope.api.toggleEpisode(1002, false)
          : mode === "limited automatic" ? scope.api.checkAutoWatchProgress() : target(2);
        await assert.rejects(limited, { status: 429 });
      }
      if (!matched) await target(2);
      for (const timer of scope.timers.splice(0)) timer();
      await new Promise(setImmediate);
      assert.equal(scope.api.getEpisodeCollectionType(1001), matched ? 0 : 2);
      assert.equal(scope.api.getEpisodeCollectionType(1002), 2);
      await target(matched ? 2 : 0);
      assert.deepEqual(patches.at(-1), matched ? [[1001], 2] : [[1001, 1002], 0]);
      assert.deepEqual([...remote].sort(), matched ? [1001, 1002] : []);
    });
  }

  for (const [first, second] of [["batch", "automatic"], ["toggle", "automatic"], ["automatic", "toggle"]]) {
    test(label + ": overlapping " + first + " and " + second + " keep both episodes across lagging reads", async () => {
      for (const reverse of [false, true]) {
        for (const third of [false, true]) {
          const gates = [deferred(), deferred()], input = { value: "1" };
          const patches = [], remote = new Set();
          const scope = progressSandbox(source, extension, {
            document: { querySelector: () => input },
            bgmRequest: async (path, { method, body }) => {
              if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
              const gate = gates[patches.length];
              patches.push([Array.from(body.episode_id), body.type]);
              const write = async () => {
                if (gate) await gate.promise;
                for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
              };
              return scope.api.trackCollectionWrite(write(), 101, scope.state.accountVersion);
            },
            bgmRequestPagedData: async path => ({ data: path.startsWith("/v0/episodes?") ? scope.state.episodes : [] }),
          }, [], true);
          if (third) scope.state.episodes.push({ id: 1003, type: 0, sort: 3 });
          scope.getCurrentNormalEpisode = () => scope.state.episodes[first === "automatic" ? 0 : 1];
          const start = (kind, id) => kind === "automatic" ? scope.api.checkAutoWatchProgress()
            : kind === "toggle" ? scope.api.toggleEpisode(id, false) : scope.api.saveProgressFromInput();
          const a = start(first, 1001);
          await new Promise(setImmediate);
          const b = start(second, 1002);
          await new Promise(setImmediate);
          assert.deepEqual(patches, [[[1001], 2], [[1002], 2]]);
          gates[reverse ? 1 : 0].resolve();
          await new Promise(setImmediate);
          gates[reverse ? 0 : 1].resolve();
          await Promise.all([a, b]);
          if (third) {
            input.value = "3";
            await scope.api.saveProgressFromInput();
          }
          for (const timer of scope.timers.splice(0)) timer();
          await new Promise(setImmediate);
          assert.equal(scope.state.busy, false);
          input.value = "0";
          await scope.api.saveProgressFromInput();
          assert.deepEqual(patches.at(-1), [third ? [1001, 1002, 1003] : [1001, 1002], 0]);
          assert.equal(remote.size, 0);
        }
      }
    });
  }

  for (const order of ["auto-rating-click", "rating-auto-click", "click-rating-auto"]) {
    test(label + ": " + order + " keeps both episode changes through a lagging refresh", async () => {
      for (const mode of ["mark", "undo", "fresh", "route", "token"]) {
        const input = { value: "0" }, first = deferred(), last = deferred(), patches = [];
        const initial = mode === "undo" ? [1002] : [];
        const remote = new Set(initial);
        let progress = initial;
        const scope = progressSandbox(source, extension, {
          document: { querySelector: () => input }, getRateLevel: () => "",
          getCurrentNormalEpisode: () => scope.state.episodes[0],
          bgmRequest: async (path, { method, body }) => {
            if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3, rate: 6 };
            const stage = !body.episode_id ? "rating" : body.episode_id[0] === 1001 ? "auto" : "click";
            const write = async () => {
              if (order.startsWith(stage)) await first.promise;
              if (order.endsWith(stage)) await last.promise;
              if (!body.episode_id) return;
              patches.push([Array.from(body.episode_id), body.type]);
              for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
            };
            return scope.api.trackCollectionWrite(write(), 101, scope.state.accountVersion);
          },
          bgmRequestPagedData: async path => ({ data: path.startsWith("/v0/episodes?") ? scope.state.episodes
            : progress.map(id => ({ episode: { id }, type: 2 })) }),
        }, ["rateSubject"], true);
        if (initial.length) scope.state.episodeCollections = [{ episode: scope.state.episodes[1], type: 2 }];
        const actions = [];
        for (const stage of order.split("-")) {
          actions.push(stage === "auto" ? scope.api.checkAutoWatchProgress()
            : stage === "rating" ? scope.api.rateSubject(6) : scope.api.toggleEpisode(1002, mode === "undo"));
          await new Promise(setImmediate);
        }
        const changed = mode === "route" || mode === "token";
        if (changed) changeContext(scope, mode);
        first.resolve();
        await new Promise(setImmediate);
        last.resolve();
        await Promise.all(actions);
        for (const timer of scope.timers.splice(0)) timer();
        await new Promise(setImmediate);
        assert.equal(patches.length, 2);
        if (changed) {
          assert.equal(scope.state.collection.comment, "B");
          assert.equal(scope.state.episodeCollections.length, 0);
          continue;
        }
        assert.equal(scope.api.getEpisodeCollectionType(1001), 2, mode);
        assert.equal(scope.api.getEpisodeCollectionType(1002), mode === "undo" ? 0 : 2, mode);
        if (mode === "fresh") {
          remote.delete(1001);
          progress = Array.from(remote);
          await scope.api.loadSubjectBundle();
          assert.equal(scope.api.getEpisodeCollectionType(1001), 0);
        }
        const expected = Array.from(remote).sort();
        await scope.api.saveProgressFromInput();
        assert.deepEqual(patches.slice(2), [[expected, 0]]);
        assert.equal(remote.size, 0);
      }
    });
  }

  for (const action of ["batch", "rejected auto", "rejected click"]) {
    test(label + ": " + action + " during a rating preserves only live episode acknowledgements", async () => {
      for (const mode of ["mark", "undo", "refresh", "expired", "token", "route"]) {
        const undo = mode === "undo", input = { value: undo ? "0" : "1" };
        const rating = deferred(), patches = [];
        const scope = progressSandbox(source, extension, {
          document: { querySelector: () => input }, getRateLevel: () => "", sleep: async () => {},
          getCurrentNormalEpisode: () => action === "rejected auto" ? scope.state.episodes[1] : null,
          AUTO_WATCH_RATE_LIMIT_DEFAULT_SECONDS: 60,
          bgmRequest: async (path, { method, body }) => {
            if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3, rate: 7, comment: "new" };
            const write = async () => {
              if (body.rate === 6) await rating.promise;
              if (!body.episode_id) return;
              if (body.episode_id[0] === 1002) throw Object.assign(new Error("rate limited"), { status: 429 });
              patches.push([Array.from(body.episode_id), body.type]);
            };
            return scope.api.trackCollectionWrite(write(), 101, scope.state.accountVersion);
          },
          bgmRequestPagedData: async path => ({ data: path.startsWith("/v0/episodes?") ? scope.state.episodes
            : undo ? [{ episode: { id: 1001 }, type: 2 }] : [] }),
        }, ["rateSubject", "refreshCollectionAfterSave", "handleAutoWatchSyncFailure", "showAutoWatchSyncNotice"], true);
        if (undo) scope.api.applySingleEpisodeProgress(1001, 2);
        const createdAt = Date.now() - 10000;
        if (action !== "batch") {
          await scope.api.saveProgressFromInput();
          scope.state.collectionRefreshContext.progressRefresh.createdAt = createdAt;
        }
        const pending = scope.api.rateSubject(6);
        await new Promise(setImmediate);
        if (action === "batch") await scope.api.saveProgressFromInput();
        else if (action === "rejected click") await assert.rejects(scope.api.toggleEpisode(1002, false), /rate limited/);
        else {
          await scope.api.checkAutoWatchProgress();
          assert.ok(scope.state.autoWatchRateLimitRetryAt > Date.now());
        }
        const changed = mode === "token" || mode === "route";
        if (changed) changeContext(scope, mode);
        rating.resolve();
        await pending;
        if (changed) {
          for (const timer of scope.timers.splice(0)) timer();
          await new Promise(setImmediate);
          assert.equal(scope.state.episodeCollections.length, 0);
          assert.equal(scope.state.collection.comment, "B");
          continue;
        }
        if (action !== "batch") assert.equal(scope.state.collectionRefreshContext.progressRefresh?.createdAt, createdAt);
        if (mode === "expired") scope.state.collectionRefreshContext.progressRefresh.createdAt -= 300001;
        if (mode === "refresh") await scope.api.loadSubjectBundle();
        if (undo) {
          const edit = scope.api.captureCollectionOperationContext();
          await scope.api.writeCollectionEdit(edit, { comment: "new" }, "saving");
          await scope.api.refreshCollectionAfterSave(edit);
        } else await scope.api.rateSubject(7);
        for (const timer of scope.timers.splice(0)) timer();
        await new Promise(setImmediate);
        assert.equal(scope.api.getEpisodeCollectionType(1001), mode === "mark" ? 2 : 0, mode);
        input.value = "0";
        await scope.api.saveProgressFromInput();
        const expected = [[[1001], undo ? 0 : 2]];
        if (mode === "mark") expected.push([[1001], 0]);
        assert.deepEqual(patches, expected, mode);
      }
    });
  }

  for (const action of ["single", "batch", "automatic"]) {
    test(label + ": a rating taking over a pending " + action + " inherits the last accepted progress time", async () => {
      for (const mode of ["rejected", "accepted", "expired", "refresh", "crossed", "late"]) {
        const start = 1000000, gate = deferred(), patches = [], remote = new Set([1001]);
        let now = start, playing = false;
        const input = { value: "2" };
        const scope = progressSandbox(source, extension, {
          Date: { now: () => now }, document: { querySelector: () => input }, getRateLevel: () => "",
          getCurrentNormalEpisode: () => playing ? scope.state.episodes[1] : null,
          AUTO_WATCH_RATE_LIMIT_DEFAULT_SECONDS: 60,
          bgmRequest: async (path, { method, body }) => {
            if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3, rate: 7 };
            const write = async () => {
              if (!body.episode_id) return;
              patches.push([Array.from(body.episode_id), body.type]);
              if (body.type === 2) {
                await gate.promise;
                if (mode === "rejected") throw Object.assign(new Error("rate limited"), { status: 429 });
              }
              for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
            };
            return scope.api.trackCollectionWrite(write(), 101, scope.state.accountVersion);
          },
          bgmRequestPagedData: async path => ({ data: path.startsWith("/v0/episodes?") ? scope.state.episodes
            : [{ episode: { id: 1001 }, type: 2 }] }),
        }, ["rateSubject", "handleAutoWatchSyncFailure", "showAutoWatchSyncNotice"], true);
        scope.api.applySingleEpisodeProgress(1001, 2);
        await scope.api.toggleEpisode(1001, true);
        now = start + 299000;
        playing = action === "automatic";
        const marking = playing ? scope.api.checkAutoWatchProgress()
          : action === "single" ? scope.api.toggleEpisode(1002, false) : scope.api.saveProgressFromInput();
        await new Promise(setImmediate);
        playing = false;
        assert.equal(patches.length, 2);
        // Another client restored EP1. Our earlier undo expires before
        // either the rating starts or EP2 is acknowledged during it.
        const crosses = mode === "crossed" || mode === "late";
        if (crosses) remote.add(1001);
        if (mode === "crossed") now = start + 301000;
        const rating = scope.api.rateSubject(7);
        await new Promise(setImmediate);
        now = start + (crosses ? 301500 : 299500);
        gate.resolve();
        await Promise.all([rating, marking]);
        const accepted = mode !== "rejected";
        assert.equal(scope.state.collectionRefreshContext.progressRefresh.createdAt, accepted ? now : start, mode);
        // An unchanged replica can lag a successful write. After expiry or
        // an explicit refresh the same response can be a later edit elsewhere.
        now += !accepted ? 1500 : mode === "expired" ? 300001 : 299501;
        if (mode !== "accepted" && !crosses) {
          remote.clear();
          remote.add(1001);
        }
        if (mode === "refresh") await scope.api.loadSubjectBundle();
        else await scope.api.rateSubject(7);
        const watched = scope.state.episodes.filter(ep => scope.api.getEpisodeCollectionType(ep.id) === 2).map(ep => ep.id);
        assert.deepEqual(watched, [...remote], mode);
        input.value = "0";
        await scope.api.saveProgressFromInput();
        assert.deepEqual(patches.at(-1), [watched, 0], mode);
        assert.equal(remote.size, 0, mode);
      }
    });
  }

  test(label + ": a slow rating read respects the last progress acknowledgement at publication", async () => {
    for (const anotherMark of [false, true]) {
      const start = 1000000, remote = new Set([1001]);
      let now = start;
      const scope = progressSandbox(source, extension, {
        Date: { now: () => now }, document: { querySelector: () => ({ value: "0" }) }, getRateLevel: () => "",
        bgmRequest: async (path, { method, body }) => {
          if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3, rate: 7 };
          for (const id of body.episode_id || []) body.type === 2 ? remote.add(id) : remote.delete(id);
          return scope.api.trackCollectionWrite(Promise.resolve(), 101, scope.state.accountVersion);
        },
        bgmRequestPagedData: async path => {
          if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
          if (scope.state.collectionEditContext) now = start + 301500;
          return { data: [{ episode: { id: 1001 }, type: 2 }] };
        },
      }, ["rateSubject"], true);
      scope.api.applySingleEpisodeProgress(1001, 2);
      await scope.api.toggleEpisode(1001, true);
      now = start + 299000;
      if (anotherMark) await scope.api.toggleEpisode(1002, false);
      else remote.add(1001);
      await scope.api.rateSubject(7);
      assert.equal(now, start + 301500);
      assert.equal(scope.api.getEpisodeCollectionType(1001), anotherMark ? 0 : 2);
      assert.equal(scope.api.getEpisodeCollectionType(1002), anotherMark ? 2 : 0);
      await scope.api.saveProgressFromInput();
      assert.equal(remote.size, 0);
    }
  });

  test(label + ": a fresh episode starts its own expiry even when the manual queue finishes late", async () => {
    for (const mode of ["rating", "failed rating", "failed third click", "rejected only"]) {
      const start = 1000000, gate = deferred(), remote = new Set();
      let now = start;
      const scope = progressSandbox(source, extension, {
        Date: { now: () => now }, document: { querySelector: () => ({ value: "0" }) }, getRateLevel: () => "",
        bgmRequest: async (path, { method, body }) => {
          if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3, rate: 7 };
          const write = async () => {
            if (body.rate === 6) {
              await gate.promise;
              if (mode === "failed rating") throw new Error("rating rejected");
            }
            if (!body.episode_id) return;
            if (body.episode_id[0] === 1003) throw new Error("episode rejected");
            for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
          };
          return scope.api.trackCollectionWrite(write(), 101, scope.state.accountVersion);
        },
        bgmRequestPagedData: async path => {
          if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
          if (now === start) return { data: [] };
          await gate.promise;
          return { data: [{ episode: { id: 1001 }, type: 2 }] };
        },
      }, ["rateSubject"], true);
      scope.state.episodes.push({ id: 1003, type: 0, sort: 3 });
      await scope.api.toggleEpisode(1001, false);
      now = start + 299000;
      const rating = mode.endsWith("rating") ? scope.api.rateSubject(6) : null;
      const second = mode === "rejected only" ? null : scope.api.toggleEpisode(1002, false);
      await new Promise(setImmediate);
      now = start + 299500;
      if (!rating) await assert.rejects(scope.api.toggleEpisode(1003, false), /episode rejected/);
      now = start + 301000;
      gate.resolve();
      await Promise.all([rating, second]);
      const savedAt = scope.state.collectionRefreshContext.progressRefresh.createdAt;
      await scope.api.rateSubject(7);
      assert.equal(scope.api.getEpisodeCollectionType(1002), second ? 2 : 0, mode);
      assert.equal(savedAt, second ? start + 299000 : start, mode);
      await scope.api.saveProgressFromInput();
      assert.equal(remote.size, 0, mode);
    }
  });

  test(label + ": a slow rating cannot invalidate the delayed batch or automatic progress read", async () => {
    for (const action of ["batch", "auto"]) {
      const rating = deferred(), patches = [], input = { value: "2" };
      let reads = 0;
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => input }, getRateLevel: () => "",
        getCurrentNormalEpisode: () => action === "auto" ? scope.state.episodes[1] : null,
        bgmRequest: async (path, { method, body }) => {
          if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3, rate: 6 };
          if (body.episode_id) patches.push([Array.from(body.episode_id), body.type]);
          const write = body.rate ? rating.promise : body.episode_id[0] === 1002 ? new Promise(setImmediate) : Promise.resolve();
          return scope.api.trackCollectionWrite(write, 101, scope.state.accountVersion);
        },
        bgmRequestPagedData: async path => {
          if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
          reads++;
          return { data: [] };
        },
      }, ["rateSubject"], true);
      const pending = scope.api.rateSubject(6);
      if (action === "auto") await Promise.all([scope.api.toggleEpisode(1001, false), scope.api.checkAutoWatchProgress()]);
      else await scope.api.saveProgressFromInput();
      assert.equal(scope.timers.length, 1);
      scope.timers.shift()();
      await new Promise(setImmediate);
      rating.resolve();
      await pending;
      await new Promise(setImmediate);
      input.value = "0";
      await scope.api.saveProgressFromInput();
      assert.deepEqual(patches.at(-1), [[1001, 1002], 0], action);
      assert.equal(reads, 1, action);
    }
  });

  test(label + ": the delayed batch refresh keeps confirmed changes without hiding unrelated progress", async () => {
    for (const initial of [0, 2]) {
      for (const lost of [false, true]) {
        const patches = [], input = { value: initial ? "0" : "1" };
        let remote = initial;
        const scope = bundleSandbox(source, extension, {
          document: { querySelector: () => input },
          bgmRequest: async (path, { method, body }) => {
            if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
            patches.push([Array.from(body.episode_id), body.type]);
            remote = body.type;
            if (lost && patches.length === 1) throw Object.assign(new Error("lost"), { transportKind: "ipc" });
          },
          bgmRequestPagedData: async (path, options) => {
            if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
            if (options.maxRetries === 0) return { data: [{ episode: { id: 1001 }, type: remote }] };
            return { data: [{ episode: { id: 1001 }, type: initial }, { episode: { id: 1002 }, type: 1 }] };
          },
        }, ["patchEpisodes", "recordEpisodeSync", "pruneSyncHistory", "saveProgressFromInput"]);
        scope.state.episodeCollections = [{ episode: scope.state.episodes[0], type: initial }];
        await scope.api.saveProgressFromInput();
        assert.equal(scope.api.getEpisodeCollectionType(1001), 2 - initial);
        assert.equal(scope.state.manualProgressWrites.size, 0);
        scope.timers.shift()();
        await new Promise(setImmediate);
        assert.equal(scope.api.getEpisodeCollectionType(1001), 2 - initial);
        assert.equal(scope.api.getEpisodeCollectionType(1002), 1);
        input.value = initial ? "1" : "0";
        await scope.api.saveProgressFromInput();
        assert.deepEqual(patches, [[[1001], 2 - initial], [[1001], initial]]);
        assert.equal(remote, initial);
      }
    }
  });

  test(label + ": a manual refresh or newer write supersedes the delayed batch snapshot", async () => {
    for (const action of ["manual", "during", "same", "other", "recreated", "token", "route"]) {
      const gate = deferred(), entered = deferred();
      const remote = new Set();
      let reads = 0;
      const scope = bundleSandbox(source, extension, {
        getCurrentUsername: async () => "account_A", requestBangumiFirstPartyDelete: async () => remote.clear(),
        bgmRequest: async (path, { method, body }) => {
          if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
          for (const id of body.episode_id) body.type ? remote.add(id) : remote.delete(id);
          return scope.api.trackCollectionWrite(Promise.resolve(), 101, scope.state.accountVersion);
        },
        bgmRequestPagedData: async path => {
          if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
          reads++;
          const data = Array.from(remote, id => ({ episode: { id }, type: 2 }));
          if (action === "during" && reads === 1) {
            entered.resolve();
            await gate.promise;
          }
          return { data };
        },
      }, ["toggleEpisode", "patchEpisodes", "recordEpisodeSync", "pruneSyncHistory", "saveProgressFromInput", "deleteCollection"]);
      await scope.api.saveProgressFromInput();
      const timer = scope.timers.shift();
      if (action === "during") {
        timer();
        await entered.promise;
      }
      if (action === "manual" || action === "during") {
        remote.clear();
        remote.add(1002);
        const manual = scope.api.loadSubjectBundle();
        gate.resolve();
        await manual;
      } else if (action === "same") await scope.api.toggleEpisode(1001, true);
      else if (action === "other") await scope.api.toggleEpisode(1002, false);
      else if (action === "recreated") {
        await scope.api.deleteCollection(101);
        scope.state.collection = { type: 3 };
      } else changeContext(scope, action);
      if (action !== "during") timer();
      await new Promise(setImmediate);
      const expectedReads = { manual: 1, during: 2, same: 1, other: 1, recreated: 0, token: 0, route: 0 };
      assert.equal(reads, expectedReads[action], action);
      assert.equal(scope.api.getEpisodeCollectionType(1001), action === "other" ? 2 : 0, action);
      assert.equal(scope.api.getEpisodeCollectionType(1002), ["manual", "during", "other"].includes(action) ? 2 : 0, action);
      assert.equal(scope.state.busy, false);
    }
  });

  test(label + ": a queued count cannot target different episode IDs after a toggle refresh", async () => {
    for (const change of ["inserted", "reordered", "replaced", "appended", "renamed"]) {
      const entered = deferred(), gate = deferred(), patches = [];
      const scope = bundleSandbox(source, extension, {
        document: { querySelector: () => ({ value: "1" }) },
        bgmRequest: async (path, { method, body }) => {
          if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
          patches.push([Array.from(body.episode_id), body.type]);
        },
        bgmRequestPagedData: async path => {
          if (path.startsWith("/v0/episodes?")) {
            const data = scope.state.episodes.map(ep => ({ ...ep, name: "updated" }));
            if (change === "inserted") data.unshift({ id: 1000, type: 0, sort: 0 });
            if (change === "reordered") data[1].sort = 0;
            if (change === "replaced") data[0].id = 1003;
            if (change === "appended") data.push({ id: 1003, type: 0, sort: 3 });
            return { data };
          }
          entered.resolve();
          await gate.promise;
          const data = [{ episode: { id: 1001 }, type: 2 }];
          if (change === "appended") data.push({ episode: { id: 1003 }, type: 2 });
          return { data };
        },
      }, ["toggleEpisode", "patchEpisodes", "recordEpisodeSync", "pruneSyncHistory", "saveProgressFromInput"]);
      const toggle = scope.api.toggleEpisode(1001, false);
      await entered.promise;
      const batch = scope.api.saveProgressFromInput();
      gate.resolve();
      const result = await Promise.allSettled([toggle, batch]);
      assert.deepEqual(patches, [[[1001], 2]], change);
      assert.equal(result[0].status, "fulfilled");
      if (change === "renamed") assert.equal(result[1].status, "fulfilled");
      else {
        assert.equal(result[1].status, "rejected");
        assert.match(result[1].reason.message, /章节列表已变化/);
      }
      if (change !== "replaced") assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      if (change === "appended") assert.equal(scope.api.getEpisodeCollectionType(1003), 2);
      assert.equal(scope.state.manualProgressWrites.size, 0);
    }
  });

  test(label + ": a toggle queued behind a batch must still refer to a visible normal episode", async () => {
    for (const removed of [true, false]) {
      const gate = deferred(), entered = deferred(), patches = [];
      const panel = { contains: () => true };
      const scope = bundleSandbox(source, extension, {
        API_RELAY_ID: "relay", handlePlatformAction: noop, shouldHandleModalAction: () => true,
        document: { getElementById: id => id === "panel" ? panel : null, querySelector: () => ({ value: "1" }) },
        bgmRequest: async (path, { method, body }) => {
          if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
          patches.push(Array.from(body.episode_id));
          return scope.api.trackCollectionWrite(Promise.resolve(), 101, scope.state.accountVersion);
        },
        bgmRequestPagedData: async path => {
          if (path.startsWith("/v0/episodes?")) {
            const data = [{ id: 1001, type: 0, sort: 1 }];
            if (!removed) data.push({ id: 1002, type: 0, sort: 0 });
            return { data };
          }
          entered.resolve();
          await gate.promise;
          return { data: [{ episode: { id: 1001 }, type: 2 }] };
        },
      }, ["handlePanelClick", "blockPanelEvent", "toggleEpisode", "patchEpisodes", "recordEpisodeSync", "pruneSyncHistory", "saveProgressFromInput"]);
      const click = (action, episodeId) => scope.api.handlePanelClick({
        target: { dataset: { action, episodeId: String(episodeId), done: "0" }, closest() { return this; } },
        isTrusted: true, preventDefault: noop, stopPropagation: noop,
      });
      click("toggle-episode", 1001);
      await entered.promise;
      click("save-progress");
      click("toggle-episode", 1002);
      gate.resolve();
      await new Promise(setImmediate);
      assert.deepEqual(patches, removed ? [[1001]] : [[1001], [1002]]);
      if (removed) assert.match(scope.state.error, /章节列表已变化/);
      else assert.equal(scope.api.getEpisodeCollectionType(1002), 2);
      assert.equal(scope.state.manualProgressWrites.size, 0);
      assert.equal(scope.state.busy, false);
    }
  });

  test(label + ": a late verification or retry cannot replace a newer click on the same episode", async () => {
    for (const mode of ["automatic", "mark", "undo", "missing", "backoff", "other", "rejected", "lost", "token", "route"]) {
      const entered = deferred(), gate = deferred(), patches = [], errors = [];
      const undo = mode === "undo";
      const remote = new Set(undo ? [1001] : []);
      const rows = () => [...remote].map(id => ({ episode: { id }, type: 2 }));
      let prompts = 0, verifications = 0;
      const scope = progressSandbox(source, extension, {
        ...extractConstants(source, ["REQUEST_MAX_RETRIES", "REQUEST_RETRY_BASE_MS", "REQUEST_DEDUP_TTL"]),
        URL, API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: {},
        getCurrentRouteSelectionKey: () => "page-A", readValueFresh: async () => "TOKEN_A",
        getCurrentNormalEpisode: () => scope.state.episodes[0],
        requestBgmApiFallbackChoice: async () => { prompts++; return "cancel"; },
        sleep: () => { entered.resolve(); return gate.promise; },
        bgmRequestPagedData: async path => ({ data: path.startsWith("/v0/episodes?") ? scope.state.episodes : rows() }),
        bgmRequestOnce: async (method, url, data) => {
          if (method === "GET" && url.includes("/episodes?")) {
            const snapshot = rows();
            verifications++;
            entered.resolve();
            await gate.promise;
            return { data: snapshot };
          }
          if (method !== "PATCH") return url.includes("/v0/subjects/") ? { id: 101 } : { type: 3 };
          const { episode_id: [id], type } = JSON.parse(data);
          const n = patches.push([id, type]);
          if (n === 1 && mode === "backoff") {
            throw Object.assign(new Error("timeout"), { status: 0, isTransportFailure: true, transportKind: "timeout" });
          }
          if (n === 2 && mode === "rejected") throw Object.assign(new Error("rejected"), { status: 403 });
          if (n === 2 && mode === "lost") throw Object.assign(new Error("lost"), { transportKind: "ipc" });
          if (n !== 1 || mode !== "missing") type === 2 ? remote.add(id) : remote.delete(id);
          if (n === 1) throw Object.assign(new Error("uncertain"), { writeUncertain: true });
        },
      }, ["bgmRequest", "bgmRequestWithRetry", "assertBgmReplayAllowed", "beginCollectionWrite", "buildBgmApiUrl",
        "isRelayEligibleTransportError", "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent", "applyBgmApiRequestScope",
        "isRetryableApiError", "verifyTimedOutCollectionWrite", "readEpisodePages", "isEpisodePage"], true);
      if (undo) scope.api.applySingleEpisodeProgress(1001, 2);
      const click = id => scope.api.toggleEpisode(id, scope.api.getEpisodeCollectionType(id) === 2);
      const first = mode === "mark" || undo ? click(1001) : scope.api.checkAutoWatchProgress();
      await entered.promise;
      const id = mode === "other" ? 1002 : 1001;
      const second = click(id).catch(error => errors.push(error.message));
      await new Promise(setImmediate);
      assert.equal(patches.length, 2, "a verification GET must not block a new click");
      const failed = mode === "rejected" || mode === "lost";
      const reverse = mode !== "other" && !failed;
      if (reverse) assert.equal(scope.api.getEpisodeCollectionType(id), undo ? 0 : 2, mode);
      const third = reverse ? click(id) : null;
      await new Promise(setImmediate);
      const changed = mode === "token" || mode === "route";
      if (changed) changeContext(scope, mode);
      gate.resolve();
      await Promise.all([first, second, third]);
      const writes = scope.api.getCollectionWriteState(101);
      if (mode === "lost") {
        assert.equal(writes.unverifiedEpisodes.get(1001), 2, "an earlier GET cannot confirm the new click");
        await scope.api.loadSubjectBundle();
      }
      const expected = mode === "other" ? [1001, 1002] : undo || failed ? [1001] : [];
      assert.deepEqual([...remote].sort(), expected, mode);
      assert.equal(scope.api.getEpisodeCollectionType(1001), !changed && expected.includes(1001) ? 2 : 0, mode);
      assert.equal(scope.api.getEpisodeCollectionType(1002), mode === "other" ? 2 : 0, mode);
      assert.equal(writes.unverifiedEpisodes?.size ?? 0, 0, mode);
      assert.equal(writes.pendingEpisodeReplies?.size ?? 0, 0, mode);
      assert.equal(patches.length, reverse ? 3 : 2, mode);
      assert.equal(verifications, mode === "backoff" ? 0 : 1, mode);
      assert.equal(prompts, 0, mode);
      assert.deepEqual(errors, failed ? [mode] : [], mode);
      assert.equal(scope.state.manualProgressWrites.size, 0);
      assert.equal(scope.state.collectionWriteScopes.size, 0);
    }
  });

  test(label + ": single toggles around a batch remain independent and respect the final target", async () => {
    const gates = [deferred(), deferred(), deferred()];
    const patches = [];
    const scope = progressSandbox(source, extension, {
      document: { querySelector: () => ({ value: "0" }) },
      bgmRequest: async (_path, { body }) => {
        patches.push([Array.from(body.episode_id), body.type]);
        await gates[patches.length - 1]?.promise;
      },
    });
    const a = scope.api.toggleEpisode(1001, false);
    const b = scope.api.toggleEpisode(1002, false);
    const batch = scope.api.saveProgressFromInput();
    const last = scope.api.toggleEpisode(1001, false);
    assert.deepEqual(patches, [[[1001], 2], [[1002], 2]]);
    gates[1].resolve();
    await b;
    assert.equal(patches.length, 2);
    gates[0].resolve();
    await new Promise(setImmediate);
    assert.deepEqual(patches, [[[1001], 2], [[1002], 2], [[1001, 1002], 0]]);
    gates[2].resolve();
    await Promise.all([a, batch, last]);
    assert.equal(patches.length, 4);
    assert.deepEqual(patches[3], [[1001], 2]);
    assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
    assert.equal(scope.api.getEpisodeCollectionType(1002), 0);
    assert.equal(scope.state.manualProgressWrites.size, 0);
  });

  test(label + ": an undo already sent must settle before the next progress target computes its diff", async () => {
    for (const failed of [false, true]) {
      const undoStarted = deferred();
      const undo = deferred();
      const input = { value: "1" };
      const writes = [];
      const scope = progressSandbox(source, extension, {
        document: { querySelector: () => input },
        bgmRequest: async (_path, { body }) => {
          writes.push([Array.from(body.episode_id), body.type]);
          if (body.type === 0) {
            undoStarted.resolve();
            await undo.promise;
          }
        },
      });
      scope.state.episodeCollections = [{ episode: scope.state.episodes[1], type: 2 }];
      const first = scope.api.saveProgressFromInput();
      await undoStarted.promise;
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      input.value = "2";
      const latest = scope.api.saveProgressFromInput();
      assert.deepEqual(writes, [[[1001], 2], [[1002], 0]]);
      if (failed) undo.reject(new Error("undo failed"));
      else undo.resolve();
      await first;
      await latest;
      assert.deepEqual(writes, failed ? [[[1001], 2], [[1002], 0]] : [[[1001], 2], [[1002], 0], [[1002], 2]]);
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      assert.equal(scope.api.getEpisodeCollectionType(1002), 2);
      assert.equal(scope.state.busy, false);
      assert.equal(scope.state.busyOwner, null);
      assert.equal(scope.state.manualProgressWrites.size, 0);
    }
  });

  test(label + ": switching account or subject cancels queued progress without blocking the new target", async () => {
    for (const kind of ["token", "route"]) {
      const gate = deferred();
      const writes = [];
      const scope = progressSandbox(source, extension, {
        bgmRequest: async (path, { authToken }) => {
          writes.push([path, authToken]);
          if (writes.length === 1) await gate.promise;
        },
      });
      const first = scope.api.saveProgressFromInput();
      const queued = scope.api.saveProgressFromInput();
      changeContext(scope, kind);
      await scope.api.saveProgressFromInput();
      assert.equal(writes.length, 2);
      assert.match(writes[1][0], kind === "route" ? /202\/episodes/ : /101\/episodes/);
      assert.equal(writes[1][1], kind === "token" ? "TOKEN_B" : "TOKEN_A");
      gate.resolve();
      await Promise.all([first, queued]);
      assert.equal(writes.length, 2);
      assert.equal(scope.state.manualProgressWrites.size, 0);
    }
  });

  test(label + ": a progress notice never owns the busy flag", async () => {
    for (const outcome of ["success", "failure"]) {
      const gate = deferred();
      const scope = progressSandbox(source, extension, { bgmRequest: () => gate.promise });
      const task = scope.api.saveProgressFromInput();
      assert.equal(scope.state.busy, true);
      scope.state.message = "已跳过 85 秒。";
      if (outcome === "success") {
        gate.resolve();
        await task;
      } else {
        gate.reject(new Error("save failed"));
        await assert.rejects(task, /save failed/);
      }
      assert.equal(scope.state.busy, false);
      assert.equal(scope.state.message, "已跳过 85 秒。");
    }
  });

  test(label + ": a stale progress GET cannot erase either concurrent episode PATCH", async () => {
    for (const order of ["read first", "write first"]) {
      const gates = [deferred(), deferred()];
      const entered = deferred();
      const stale = deferred();
      const episodes = [{ id: 1001, type: 0, sort: 1 }, { id: 1002, type: 0, sort: 2 }];
      const progress = (items) => ({ data: items.map((episode) => ({ episode, type: 2 })) });
      let reads = 0;
      const scope = bundleSandbox(source, extension, {
        bgmRequest: (path, options) => {
          if (options.method === "PATCH") return scope.api.trackCollectionWrite(gates[options.body.episode_id[0] - 1001].promise, 101, scope.state.accountVersion);
          return Promise.resolve(path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3, comment: reads ? "fresh" : "stale" });
        },
        bgmRequestPagedData: async (path, options) => {
          if (path.startsWith("/v0/episodes?")) return { data: episodes };
          assert.equal(options.dedup, false);
          if (++reads === 1) {
            entered.resolve();
            return stale.promise;
          }
          assert.equal(scope.api.getCollectionWriteState(101).count, 0);
          assert.equal(scope.state.collection.comment, "A", "the first read was never published");
          assert.doesNotMatch(scope.state.message, /已同步/);
          return progress(episodes);
        },
      }, ["toggleEpisode", "patchEpisodes", "recordEpisodeSync", "pruneSyncHistory"]);
      const first = scope.api.toggleEpisode(1001, false);
      const second = scope.api.toggleEpisode(1002, false);
      gates[1].resolve();
      await entered.promise;
      if (order === "read first") {
        stale.resolve(progress(episodes.slice(1)));
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(reads, 1);
        assert.equal(scope.state.busy, true);
        assert.doesNotMatch(scope.state.message, /已同步/);
      }
      gates[0].resolve();
      await first;
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      assert.equal(scope.api.getEpisodeCollectionType(1002), 2);
      if (order === "write first") stale.resolve(progress(episodes.slice(1)));
      await second;
      assert.equal(reads, 2);
      assert.equal(scope.state.collection.comment, "fresh");
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      assert.equal(scope.api.getEpisodeCollectionType(1002), 2);
      assert.equal(scope.state.busy, false);
      assert.match(scope.state.message, /已同步/);
    }
  });

  test(label + ": a background bundle cannot replace or finish the active manual progress bar", async () => {
    const entered = deferred();
    const gate = deferred();
    const scope = bundleSandbox(source, extension, {
      rememberBindingSubject: async () => { entered.resolve(); await gate.promise; },
      checkAutoWatchProgress: async () => { throw new Error("background check failed"); },
    });
    const manual = scope.api.loadSubjectBundle();
    await entered.promise;
    const progress = { ...scope.panelLoadProgress };
    assert.ok(progress.total > 0 && progress.done > 0);
    scope.rememberBindingSubject = async () => {};
    await scope.api.loadSubjectBundlePreservingLocal(null);
    assert.deepEqual(scope.panelLoadProgress, progress);
    assert.equal(scope.state.busy, true);
    assert.equal(scope.state.error, "");
    gate.resolve();
    await manual;
    assert.equal(scope.panelLoadProgress.total, 0);
    assert.equal(scope.state.busy, false);
  });

  test(label + ": bundle reuse requires a stable write version and no in-flight write at read start", async () => {
    for (const timing of ["before", "during", "both during", "stable"]) {
      const gate = deferred();
      const write = deferred();
      let reads = 0;
      const scope = bundleSandbox(source, extension, {
        getCollectionReadPath: () => { reads++; return gate.promise; },
      });
      let pending;
      if (timing.includes("during")) pending = scope.api.trackCollectionWrite(write.promise, 101, scope.state.accountVersion);
      const first = scope.api.loadSubjectBundle();
      if (timing === "before") pending = scope.api.trackCollectionWrite(write.promise, 101, scope.state.accountVersion);
      if (timing !== "both during") {
        write.resolve();
        await pending;
      }
      const second = scope.api.loadSubjectBundle();
      assert.equal(reads, timing === "stable" ? 1 : 2, timing);
      write.resolve();
      gate.resolve("/v0/users/account_A/collections/101");
      await Promise.all([pending, first, second]);
      assert.equal(scope.subjectBundleRequests.size, 0);
      assert.equal(scope.state.busy, false);
    }
  });

  function listenForRemoteSetting(b, key) {
    let update;
    if (extension) {
      b.storageCache = {};
      b.storageCacheRevisions = new Map();
      b.isChromeStorageAvailable = () => true;
      b.GM_getValueFresh = async name => {
        const value = b.GM_getValue(name);
        b.api.beginStorageCacheUpdate(name)(value);
        return value;
      };
      b.chrome = { storage: { onChanged: { addListener: (listener) => { update = (next) => listener({ [key]: { oldValue: b.storageCache[key], newValue: next } }, "local"); } } } };
      b.api.bindAccessTokenChanges();
      b.api.bindStorageMirrorUpdates();
    } else {
      b.GM_addValueChangeListener = (name, listener) => {
        if (name === key) update = (next) => listener(key, undefined, next, true);
      };
      b.api.bindAccessTokenChanges();
    }
    return (next, stored = next) => {
      b.GM_setValue(key, stored);
      update(next);
      return b.storageCacheRevisions?.get(key)?.refresh?.task;
    };
  }

  test(label + ": remote OP/ED changes reach open players without overwriting a dialog draft", async () => {
    const b = settingsSandbox(source, extension, {}, { value: "" });
    vm.runInContext(["getOpedSkipConfig", "getGlobalOpedSkipSeconds", "normalizeOpedSkipSeconds", "hasOpedSkipSecondsOverride",
      "shouldShowOpedSkipButton", "skipOpedForActiveVideo", ...(extension ? ["executeExtensionOpedSkipCommand"] : [])]
      .map(name => extractFunction(source, name)).join("\n"), b);
    const video = { currentTime: 10, duration: 600 };
    Object.assign(b, {
      getActiveVideoElement: () => video, notifyExtensionPageState: noop, DEFAULT_OPED_SKIP_SECONDS: 85,
      AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: 300,
    });
    Object.assign(b.state, { subjectId: 101, opedSkipSeconds: 85, opedSkips: {} });
    const seconds = { value: "85" }, enabled = { checked: true }, mode = {};
    const dialog = b.document.getElementById("settings");
    const original = dialog.querySelector;
    dialog.querySelector = query => query.includes("oped-skip-seconds") ? seconds
      : query.includes("oped-skip-enabled") ? enabled : query.includes("oped-skip-mode") ? mode : original(query);
    const snapshot = b.api.getSettingsDialogSnapshot(dialog);
    const duration = listenForRemoteSetting(b, b.STORAGE.opedSkipSeconds);
    const settings = listenForRemoteSetting(b, b.STORAGE.opedSkips);
    const skip = () => extension ? b.executeExtensionOpedSkipCommand() : b.skipOpedForActiveVideo();
    assert.equal(typeof duration, "function");
    assert.equal(typeof settings, "function");
    await duration("42");
    skip();
    assert.equal(video.currentTime, 52);
    assert.equal(seconds.value, "42");
    assert.equal(snapshot.opedSkipSeconds, 42);
    await settings('{"101":{"enabled":false},"202":{"seconds":60}}');
    const reply = skip();
    if (extension) assert.deepEqual(structuredClone(reply), { ok: false, handled: true, reason: "disabled" });
    assert.equal(video.currentTime, 52);
    assert.equal(enabled.checked, false);
    assert.equal(snapshot.opedSkips, false);
    b.state.subjectId = 202;
    seconds.value = "56";
    enabled.checked = true;
    await duration("73");
    await settings('{"default":{"enabled":false},"101":{"seconds":65},"202":{"enabled":true,"seconds":60}}');
    skip();
    assert.equal(video.currentTime, 112, "the current subject keeps its own override");
    assert.equal(seconds.value, "56");
    assert.equal(enabled.checked, true);
    assert.equal(snapshot.opedSkipSeconds, 42);
    assert.equal(snapshot.opedSkips, false);
    assert.match(mode.textContent, /65/, "the dialog still belongs to the original subject");
    await duration("25", "73");
    await settings('{"202":{"enabled":false}}', b.GM_getValue(b.STORAGE.opedSkips));
    assert.equal(b.state.opedSkipSeconds, 73, "a late global change cannot restore the previous duration");
    assert.equal(b.getOpedSkipConfig().enabled, true, "a late per-subject change cannot disable a newer selection");
    for (const invalid of ["", "{", "[]", false]) {
      await settings(invalid);
      await duration(invalid);
    }
    assert.equal(b.state.opedSkipSeconds, 73);
    assert.equal(b.getOpedSkipConfig().seconds, 60);
    await settings(undefined);
    await duration(undefined);
    assert.equal(b.getOpedSkipConfig().seconds, 85);
    assert.match(mode.textContent, /跟随全局默认时长/);
  });

  if (extension) test("extension: a local settings notification cannot undo the next edit back to the original value", async () => {
    const store = {};
    const b = settingsSandbox(source, true, store, { value: "" });
    const dialog = b.document.getElementById("settings");
    const slider = { value: "80" }, seconds = { value: "85" }, enabled = { checked: true };
    const original = dialog.querySelector;
    dialog.querySelector = query => query.includes("auto-watch-threshold") ? slider
      : query.includes("oped-skip-seconds") ? seconds : query.includes("oped-skip-enabled") ? enabled : original(query);
    Object.assign(b.state, { autoWatchThresholds: { scope: 80 }, opedSkipSeconds: 85, opedSkips: {} });
    vm.runInContext(["getOpedSkipConfig", "getGlobalOpedSkipSeconds", "normalizeOpedSkipSeconds",
      "setAutoWatchThreshold", "normalizeAutoWatchThreshold", "hasOpedSkipSecondsOverride"]
      .map(name => extractFunction(source, name)).join("\n"), b);
    b.api.getSettingsDialogSnapshot(dialog);
    const keys = [b.STORAGE.autoWatchThresholds, b.STORAGE.opedSkipSeconds, b.STORAGE.opedSkips];
    const notify = keys.map(key => listenForRemoteSetting(b, key));
    const committed = deferred(), pending = deferred();
    b.GM_setValuesAsync = async values => {
      Object.assign(store, values);
      pending.resolve();
      await committed.promise;
    };
    slider.value = "90";
    seconds.value = "42";
    enabled.checked = false;
    const first = b.api.queueApplySettingsFromDialog();
    await pending.promise;
    slider.value = "80";
    seconds.value = "85";
    enabled.checked = true;
    const second = b.api.queueApplySettingsFromDialog();
    keys.forEach((key, index) => notify[index](store[key]));
    committed.resolve();
    assert.deepEqual(await Promise.all([first, second]), [true, true]);
    assert.equal(store[b.STORAGE.autoWatchThresholds], '{"scope":80}');
    assert.equal(store[b.STORAGE.opedSkipSeconds], "85");
    assert.equal(store[b.STORAGE.opedSkips], '{"default":{"enabled":true}}');
  });

  test(label + ": remote watch thresholds update playback and untouched sliders without clobbering a draft", async () => {
    const b = settingsSandbox(source, extension, {}, { value: "" });
    const slider = { value: "80" };
    const dialog = b.document.getElementById("settings");
    const original = dialog.querySelector;
    dialog.querySelector = (query) => query.includes("auto-watch-threshold") ? slider : original(query);
    b.normalizeAutoWatchThreshold = (number) => number ?? 50;
    const snapshot = b.api.getSettingsDialogSnapshot(dialog);
    const update = listenForRemoteSetting(b, "biligumi.autoWatchThresholds");
    await update('{"scope":"100","other":60}');
    assert.deepEqual({ ...b.state.autoWatchThresholds }, { scope: 100, other: 60 });
    assert.equal(slider.value, "100");
    assert.equal(snapshot.autoWatchThresholds, 100);
    slider.value = "90";
    await update('{"scope":70}');
    assert.equal(b.state.autoWatchThresholds.scope, 70);
    assert.equal(slider.value, "90");
    assert.equal(snapshot.autoWatchThresholds, 100);
    for (const invalid of ["{", "[]", 5]) {
      await update(invalid);
      assert.equal(b.state.autoWatchThresholds.scope, 70);
    }
    slider.value = "100";
    await update(undefined);
    assert.deepEqual({ ...b.state.autoWatchThresholds }, {});
    assert.equal(slider.value, "50");
    assert.equal(snapshot.autoWatchThresholds, 50);
  });

  test(label + ": a revoked relay setting survives unrelated saves and reaches a second open tab", async () => {
    const key = "biligumi.apiRelayAutoFallback";
    const store = { [key]: "0" };
    const b = settingsSandbox(source, extension, store, { value: "" });
    const checkbox = { checked: true };
    const dialog = b.document.getElementById("settings");
    const original = dialog.querySelector;
    dialog.querySelector = (query) => query.includes("api-relay-auto-fallback") ? checkbox : original(query);
    b.state.apiRelayAutoFallbackEnabled = true;
    await b.api.applySettingsFromDialog();
    assert.equal(store[key], "0", "a stale settings page must not reauthorize the relay");
    const update = listenForRemoteSetting(b, key);
    for (const next of ["0", "1", undefined]) {
      await update(next);
      assert.equal(b.state.apiRelayAutoFallbackEnabled, next === "1");
      assert.equal(checkbox.checked, next === "1");
    }
    await update("1", "0");
    assert.equal(b.state.apiRelayAutoFallbackEnabled, false, "a late enable must not reapply a revoked setting");
    assert.equal(checkbox.checked, false);
  });

  test(label + ": dialog state publishes only the settings actually accepted by platform storage", async () => {
    const store = {};
    const scope = settingsSandbox(source, extension, store, { value: "" });
    const changes = { characterStripEnabled: false, subjectInfoPanelEnabled: true };
    const keys = { [scope.STORAGE.characterStrip]: "0", [scope.STORAGE.subjectInfoPanel]: "1" };
    if (extension) {
      const batch = deferred();
      const save = scope.GM_setValuesAsync;
      scope.GM_setValuesAsync = (values) => {
        assert.deepEqual({ ...values }, keys);
        return batch.promise;
      };
      const task = scope.api.persistDialogSettings(changes);
      assert.equal(scope.state.characterStripEnabled, true, "the cache has no optimistic update before the callback");
      batch.reject(new Error("quota exhausted"));
      await assert.rejects(task, /quota exhausted/);
      assert.deepEqual(store, {});
      assert.equal(scope.state.characterStripEnabled, true, "a rejected batch cannot publish any key");
      scope.GM_setValuesAsync = save;
    } else {
      const save = scope.GM_setValue;
      scope.GM_setValue = (key, value) => {
        if (key === scope.STORAGE.subjectInfoPanel) throw new Error("quota exhausted");
        save(key, value);
      };
      await assert.rejects(scope.api.persistDialogSettings(changes), /油猴存储不可用/);
      assert.deepEqual(store, { [scope.STORAGE.characterStrip]: "0" });
      assert.equal(scope.state.characterStripEnabled, false, "the successful key is published despite a later failure");
      scope.GM_setValue = save;
    }
    assert.equal(scope.state.subjectInfoPanelEnabled, false);
    await scope.api.persistDialogSettings(changes);
    assert.deepEqual(store, keys);
    assert.equal(scope.state.characterStripEnabled, false);
    assert.equal(scope.state.subjectInfoPanelEnabled, true);
  });

  test(label + ": deletion confirmation belongs to the active account, subject and page", async () => {
    for (const kind of ["token", "route", "subject", "token-failure"]) {
      const gate = deferred();
      let calls = 0;
      const scope = sandbox(source, extension, ["showCollectionDeleteConfirmation", "confirmDeleteCollection"], {
        document: { querySelector: () => null },
        deleteCollection: async () => { calls += 1; if (calls === 1 && kind === "token-failure") await gate.promise; },
      });
      scope.api.showCollectionDeleteConfirmation();
      const first = kind === "token-failure" ? scope.api.confirmDeleteCollection() : null;
      if (kind === "subject") scope.state.subjectId = 202;
      else if (kind === "route") {
        changeContext(scope, "route");
        scope.state.subjectId = 101;
      } else changeContext(scope, "token");
      if (first) {
        gate.reject(new Error("stale failure"));
        await first.catch(() => {});
      }
      await scope.api.confirmDeleteCollection();
      assert.equal(calls, first ? 1 : 0, kind + ": old confirmation cannot issue a delete");
      scope.api.showCollectionDeleteConfirmation();
      await scope.api.confirmDeleteCollection();
      assert.equal(calls, first ? 2 : 1, kind + ": the new account can confirm independently");
    }
  });

  test(label + ": late bundles cannot roll back public details or their binding evidence", async () => {
    for (const delay of ["collection", "cache", "progress retry", "foreground", "anonymous", "late cache error", "late request error"]) {
      const entered = deferred(), release = deferred(), remembered = [];
      const block = async () => { entered.resolve(); await release.promise; };
      let revision = 0, collectionReads = 0, supplementReads = 0;
      const scope = bundleSandbox(source, extension, {
        bgmRequest: async path => {
          if (path.startsWith("/v0/subjects/")) return { id: 101, name: "version " + ++revision, eps: revision };
          const read = ++collectionReads;
          if (read === 1 && !delay.includes("cache")) {
            await block();
            if (delay === "late request error") throw new Error("stale request");
          }
          return { type: 3, rate: read + 3 };
        },
        bgmRequestPagedData: async path => {
          if (!path.startsWith("/v0/episodes?")) return { data: [] };
          const data = Array.from({ length: revision }, (_, i) => ({ id: 1001 + i, type: 0, sort: i + 1 }));
          if (revision === 1 && delay === "anonymous") await block();
          return { data };
        },
        loadSubjectCharacters: async () => ({ characters: [{ id: revision }], error: "" }),
        rememberBindingSubject: async (subject, canRemember = () => true) => {
          if (subject.eps === 1 && delay.includes("cache")) {
            await block();
            if (delay === "late cache error") throw new Error("stale cache");
          }
          if (canRemember()) remembered.push(subject.eps);
        },
        refreshSubjectInfoLinksInBackground: () => { supplementReads++; },
      });
      if (delay === "anonymous") scope.state.token = "";
      const foreground = delay === "foreground" || delay.includes("error");
      const first = foreground ? scope.api.loadSubjectBundle() : scope.api.loadSubjectBundlePreservingLocal(null);
      await entered.promise;
      if (delay === "progress retry") scope.api.getCollectionWriteState(101).version++;
      if (foreground) await scope.api.loadSubjectBundlePreservingLocal(null);
      else await scope.api.loadSubjectBundle();
      assert.equal(scope.state.episodes.length, 2, delay);
      scope.state.subjectInfoLinks = { site: "latest" };
      scope.state.longVideoDetectionCache = { ready: true };
      const context = scope.state.subjectBundleContext;
      release.resolve();
      await first;
      assert.deepEqual(remembered, [2], delay);
      assert.equal(scope.state.subject.name, "version 2", delay);
      assert.equal(scope.state.episodes.length, 2, delay);
      assert.equal(scope.state.characters[0].id, 2, delay);
      assert.equal(scope.state.subjectInfoLinks.site, "latest", delay);
      assert.equal(scope.state.longVideoDetectionCache?.ready, true, delay);
      assert.equal(supplementReads, 1, delay);
      assert.equal(scope.state.subjectBundleContext, context, delay);
      if (delay === "progress retry") assert.equal(scope.state.collection.rate, 6, "a fresh private reread still applies");
      assert.equal(scope.state.busy, false, delay);
      assert.equal(scope.state.busyOwner, null, delay);
      assert.doesNotMatch(scope.state.message, /正在读取/, delay);
    }
  });

  test(label + ": an older read cannot undo a newer rating acknowledgement or episode progress", async () => {
    for (const first of ["rating timer", "editor", "manual"]) {
      const entered = deferred();
      const release = deferred();
      const reads = [];
      const scope = bundleSandbox(source, extension, {
        getRateLevel: () => "",
        bgmRequest: async (path, options) => {
          if (options.method === "PATCH") return;
          if (path.startsWith("/v0/subjects/")) return { id: 101 };
          const index = reads.push(path);
          if (index === 2) { entered.resolve(); await release.promise; }
          return { type: 3, rate: index < 3 ? 4 : 9, comment: index < 3 ? "old" : "current" };
        },
        bgmRequestPagedData: async (path) => ({ data: path.startsWith("/v0/episodes?")
          ? scope.state.episodes : [{ episode: { id: 1001 }, type: reads.length < 3 ? 1 : 2 }] }),
      }, ["rateSubject", "refreshCollectionAfterSave"]);
      await scope.api.rateSubject(9);
      assert.equal(scope.state.pendingCollection.rate, 9);
      const editor = () => scope.api.refreshCollectionAfterSave(scope.state.collectionEditContext);
      let old;
      if (first === "rating timer") {
        const background = scope.api.loadSubjectBundlePreservingLocal;
        scope.loadSubjectBundlePreservingLocal = (...args) => (old = background(...args));
        scope.timers.shift()();
      } else {
        old = first === "editor" ? editor() : scope.api.loadSubjectBundle();
      }
      await entered.promise;
      if (first === "manual") await editor();
      else await scope.api.loadSubjectBundle();
      assert.equal(scope.state.pendingCollection, null, first);
      const bundle = scope.state.subjectBundleContext;
      release.resolve();
      await old;
      assert.equal(reads.length, 3, first);
      assert.equal(scope.state.collection.rate, 9, first);
      assert.equal(scope.state.collection.comment, "current", first);
      assert.equal(scope.api.getEpisodeCollectionType(1001), 2, first);
      assert.equal(scope.state.subjectBundleContext, bundle, first);
      assert.equal(scope.state.busy, false, first);
    }
  });

  test(label + ": a failed refresh followed by a failed delete leaves the confirmed rating visible", async () => {
    for (const saved of [true, false]) {
      const rating = deferred();
      const scope = bundleSandbox(source, extension, {
        getRateLevel: () => "", getCurrentUsername: async () => "account_A",
        requestBangumiFirstPartyDelete: async () => { throw new Error("login closed"); },
        bgmRequest: async (_path, options) => {
          if (options.method === "PATCH") return rating.promise;
          throw new Error("refresh failed");
        },
      }, ["rateSubject", "showCollectionDeleteConfirmation", "confirmDeleteCollection", "deleteCollection"]);
      scope.document.querySelector = () => null;
      const edit = scope.api.rateSubject(9);
      assert.equal(scope.state.collection.rate, 9);
      await scope.api.loadSubjectBundle().catch(scope.api.showError);
      assert.equal(scope.state.busy, false);
      scope.api.showCollectionDeleteConfirmation();
      const deleting = scope.api.confirmDeleteCollection().catch(scope.api.showError);
      if (saved) rating.resolve();
      else rating.reject(new Error("rating failed"));
      await Promise.all([edit, deleting]);
      assert.match(scope.state.error, /login closed/);
      assert.equal(scope.state.collection.rate, saved ? 9 : 4);
      assert.equal(scope.state.pendingCollection?.rate ?? null, saved ? 9 : null);
      assert.equal(scope.state.ratingWrite, null);
    }
  });

  for (const mode of ["pending", "awaiting-login", "undo", "automatic", "expired", "refresh", "read", "write", "route", "token",
    "lookup", "blocked", "other-login", "same-login", "account-mismatch", "remove-token-missing", "claimed", "uncertain", "success"]) {
    test(label + ": deletion keeps only uninterrupted progress after a confirmed cancellation (" + mode + ")", async () => {
      const start = 1000000, entered = deferred(), resume = deferred(), store = new Map(), patches = [];
      const undo = mode === "undo", remote = new Set(undo ? [1001] : []);
      let now = start, reads = 0, playing = mode === "automatic";
      const input = { value: "1", focus: noop };
      const scope = progressSandbox(source, extension, {
        ...extractConstants(source, ["DELETE_BRIDGE_TTL_MS", "DELETE_BRIDGE_GRACE_MS", "DELETE_BRIDGE_PARAM", "BGM_WEB_BASE"]),
        Date: { now: () => now }, document: { querySelector: () => input }, getRateLevel: () => "",
        getCurrentNormalEpisode: () => playing ? scope.state.episodes[0] : null,
        createDeleteBridgeNonce: () => "a".repeat(32),
        readValueFresh: async () => scope.state.token, readJsonValue: key => store.get(key),
        readJsonValueFresh: async (key, fallback) => store.get(key) ?? fallback,
        writeJsonValueAsync: async (key, value) => store.set(key, value), deleteValueAsync: async key => store.delete(key),
        GM_openInTab() {
          const task = store.get(scope.STORAGE.deleteBridge);
          entered.resolve();
          if (mode === "blocked" || mode === "claimed") {
            if (mode === "claimed") task.status = "processing";
            return { ready: resume.promise.then(() => { throw new Error("open failed"); }) };
          }
          if (mode === "account-mismatch" || mode === "remove-token-missing") {
            Object.assign(task, { status: "error", errorCode: mode, completedAt: now });
          } else if (mode === "success" || mode === "uncertain") task.status = "success";
          else if (mode !== "pending") task.status = "awaiting-login";
          return { closed: true, ready: resume.promise };
        },
        confirmCollectionDeletedViaApi: async () => {
          if (mode === "uncertain") throw new Error("unconfirmed deletion");
          remote.clear();
        },
        bgmRequest: async (path, { method, body }) => {
          if (path === "/v0/me") {
            entered.resolve();
            await resume.promise;
            throw new Error("account lookup failed");
          }
          if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3, rate: 7 };
          if (body.episode_id) {
            patches.push([Array.from(body.episode_id), body.type]);
            for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
          }
          return scope.api.trackCollectionWrite(Promise.resolve(), 101, scope.state.accountVersion);
        },
        bgmRequestPagedData: async path => {
          if (path.startsWith("/v0/episodes?")) return { data: scope.state.episodes };
          reads++;
          return { data: undo ? [{ episode: { id: 1001 }, type: 2 }] : [] };
        },
      }, ["rateSubject", "showCollectionDeleteConfirmation", "confirmDeleteCollection", "cancelCollectionDeleteConfirmation",
        "deleteCollection", "getCurrentUsername", "requestBangumiFirstPartyDelete", "getDeleteBridgeErrorMessage",
        "clearDeleteBridgeTask", "withDeleteBridgeIntent", "isActiveDeleteBridgeTask", "isValidDeleteBridgeTask"], true);
      const { api, state } = scope;
      if (undo) api.applySingleEpisodeProgress(1001, 2);
      if (playing) await api.checkAutoWatchProgress();
      else if (mode === "pending" || undo) await api.toggleEpisode(1001, undo);
      else await api.saveProgressFromInput();
      playing = false;
      assert.equal(state.collectionRefreshContext.progressRefresh.createdAt, start);
      const old = state.collectionRefreshContext;
      if (mode === "lookup") state.username = "";
      now += 1000;
      const existing = (mode === "other-login" || mode === "same-login") && {
        version: 1, nonce: "b".repeat(32), subjectId: mode === "other-login" ? 202 : 101,
        expectedUsername: state.username, createdAt: now, status: "awaiting-login", loginRequestedAt: now,
      };
      if (existing) store.set(scope.STORAGE.deleteBridge, existing);
      api.showCollectionDeleteConfirmation();
      const deleting = api.confirmDeleteCollection().catch(api.showError);
      if (!existing) await entered.promise;
      // The panel disables refresh during deletion. Exercise the read
      // sequence barrier separately with a private read during the wait.
      const refresh = mode === "read" && api.loadSubjectBundleFresh(101, state.token);
      if (mode === "write") await api.trackCollectionWrite(Promise.resolve(), 101, state.accountVersion);
      if (mode === "route" || mode === "token") changeContext(scope, mode);
      await new Promise(setImmediate);
      if (mode === "expired") now = start + 300001;
      resume.resolve();
      await Promise.all([deleting, refresh]);
      assert.notEqual(state.collectionRefreshContext, old, "old timers must stay retired");
      if (existing) {
        assert.equal(store.get(scope.STORAGE.deleteBridge), existing);
        assert.match(state.error, /删除操作正在/);
      }
      if (["route", "token", "success", "uncertain", "claimed", "same-login"].includes(mode)) {
        assert.equal(state.collectionRefreshContext?.progressRefresh, undefined, mode);
        if (mode === "success") assert.equal(state.collection, null);
        if (mode === "uncertain") assert.match(state.error, /unconfirmed deletion/);
        if (mode === "claimed") assert.equal(store.get(scope.STORAGE.deleteBridge).status, "processing");
        return;
      }
      const errors = { lookup: /account lookup failed/, blocked: /无法打开/, "account-mismatch": /账号.*不一致/, "remove-token-missing": /删除令牌/ };
      if (!existing) {
        assert.match(state.error, errors[mode] || /已关闭 Bangumi/);
        assert.equal(store.has(scope.STORAGE.deleteBridge), false);
      }
      api.cancelCollectionDeleteConfirmation();
      const before = reads;
      for (const timer of scope.timers.splice(0)) await timer();
      await new Promise(setImmediate);
      assert.equal(reads, before, "no delayed read from the old mark");
      if (mode === "refresh") await api.loadSubjectBundle();
      await api.rateSubject(7);
      if (["expired", "refresh", "read", "write"].includes(mode)) {
        assert.equal(api.getEpisodeCollectionType(1001), 0, mode);
        return;
      }
      assert.equal(api.getEpisodeCollectionType(1001), undo ? 0 : 2, mode);
      assert.equal(state.collectionRefreshContext.progressRefresh.createdAt, start);
      input.value = undo ? "1" : "0";
      await api.saveProgressFromInput();
      assert.deepEqual(patches.at(-1), [[1001], undo ? 2 : 0], mode);
      assert.deepEqual([...remote], undo ? [1001] : [], mode);
    });
  }

  test(label + ": a delete cancelled before opening its tab leaves prior progress to verify", async () => {
    for (const stage of ["read", "write"]) {
      const scope = sandbox(source, extension, ["deleteCollection", "requestBangumiFirstPartyDelete"], {
        getCurrentUsername: async () => "account_A", createDeleteBridgeNonce: () => "nonce",
        withBindingsLock: async callback => callback(), isActiveDeleteBridgeTask: () => false,
        readValueFresh: async () => "TOKEN_A",
        readJsonValueFresh: async () => { if (stage === "read") changeContext(scope, "route"); return null; },
        writeJsonValueAsync: async () => { if (stage === "write") changeContext(scope, "route"); },
        clearDeleteBridgeTask: async () => true,
      });
      const writes = scope.api.getCollectionWriteState(101);
      writes.unverifiedEpisodes = new Map([[1001, 2]]);
      await scope.api.deleteCollection(101);
      assert.equal(scope.state.subjectId, 202);
      assert.deepEqual([...writes.unverifiedEpisodes], [[1001, 2]]);
    }
  });

  test(label + ": deleting a collection retires both overlapping episode writes during account verification", async () => {
    for (const phase of ["deleting", "recreated"]) {
      const token = deferred(), deleting = deferred(), finish = deferred();
      const requests = [];
      let checks = 0;
      const scope = progressSandbox(source, extension, {
        ...extractConstants(source, ["REQUEST_MAX_RETRIES", "REQUEST_RETRY_BASE_MS"]),
        API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: {},
        getCurrentUsername: async () => "account_A",
        requestBangumiFirstPartyDelete: async () => { deleting.resolve(); await finish.promise; },
        getCurrentRouteSelectionKey: () => "page-A", bgmApiRetryRequests: new Map(),
        readValueFresh: async key => {
          if (key !== scope.STORAGE.token) return "{}";
          checks++;
          return token.promise;
        },
        bgmRequestOnce: async method => { requests.push(method); },
      }, ["deleteCollection", "bgmRequest", "bgmRequestWithRetry", "beginCollectionWrite", "assertBgmReplayAllowed",
        "buildBgmApiUrl", "isRelayEligibleTransportError", "isBgmApiRelayScopeActive",
        "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent", "applyBgmApiRequestScope", "isRetryableApiError"]);
      const saves = Promise.all([scope.api.toggleEpisode(1001, false), scope.api.toggleEpisode(1001, false)]);
      await new Promise(setImmediate); // Allow the fresh binding check to finish before inspecting the token gate.
      assert.equal(checks, 1, "the second write is queued behind the first account check");
      const removal = scope.api.deleteCollection(101);
      await deleting.promise;
      if (phase === "recreated") {
        finish.resolve();
        await removal;
        scope.state.collection = { type: 3 };
      }
      token.resolve("TOKEN_A");
      await saves;
      finish.resolve();
      await removal;
      assert.deepEqual(requests, [], phase);
      assert.equal(scope.state.collectionWriteScopes.size, 0);
    }
  });

  test(label + ": a progress retry already waiting on backoff cannot write through a deletion", async () => {
    const gate = deferred();
    const entered = deferred();
    const sent = [];
    const scope = progressSandbox(source, extension, {
      ...extractConstants(source, ["REQUEST_MAX_RETRIES", "REQUEST_RETRY_BASE_MS"]),
      API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: {}, URL,
      getCurrentUsername: async () => "account_A", requestBangumiFirstPartyDelete: async () => {},
      getCurrentRouteSelectionKey: () => "page-A", bgmApiRetryRequests: new Map(),
      readValueFresh: async () => "TOKEN_A", sleep: async () => { entered.resolve(); await gate.promise; },
      bgmRequestOnce: async method => {
        sent.push(method);
        if (sent.length === 1) throw Object.assign(new Error("gateway"), { status: 503 });
        return method === "GET" ? { data: [] } : null;
      },
    }, ["deleteCollection", "bgmRequest", "bgmRequestWithRetry", "beginCollectionWrite", "assertBgmReplayAllowed",
      "verifyTimedOutCollectionWrite", "readEpisodePages", "isEpisodePage", "buildBgmApiUrl", "isRelayEligibleTransportError",
      "isBgmApiRelayScopeActive", "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent", "applyBgmApiRequestScope",
      "isRetryableApiError"]);
    const save = scope.api.saveProgressFromInput();
    await entered.promise;
    await scope.api.deleteCollection(101);
    gate.resolve();
    await save;
    assert.deepEqual(sent, ["PATCH"]);
    assert.equal(scope.state.collection, null);
    assert.match(scope.state.message, /已删除/);
  });

  test(label + ": an automatic PATCH acknowledged during cancelled deletion stays visible without replay", async () => {
    for (const mode of ["cancel", "lookup", "late", "refresh", "token", "relogin", "route", "deleted", "undo", "undo-focused"]) {
      const sent = deferred(), reply = deferred(), waiting = deferred(), finish = deferred(), patches = [];
      const scope = progressSandbox(source, extension, {
        getRateLevel: () => "",
        document: { querySelector: () => ({ value: "0", focus: noop }) },
        getCurrentNormalEpisode: () => scope.state.episodes[0],
        getCurrentUsername: async () => {
          if (mode !== "lookup") return "account_A";
          waiting.resolve();
          await finish.promise;
          throw new Error("lookup failed");
        },
        requestBangumiFirstPartyDelete: async () => {
          waiting.resolve();
          await finish.promise;
          if (mode !== "deleted") throw vm.runInContext('Object.assign(new Error("login cancelled"), { deleteNotSent: true })', scope);
        },
        bgmRequest: async (path, { method, body }) => {
          if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3, rate: 7 };
          if (body.episode_id) {
            patches.push([body.type, ...body.episode_id]);
            sent.resolve();
            return scope.api.trackCollectionWrite(reply.promise, 101, scope.state.accountVersion);
          }
          return scope.api.trackCollectionWrite(Promise.resolve(), 101, scope.state.accountVersion);
        },
        bgmRequestPagedData: async path => ({ data: path.startsWith("/v0/episodes?") ? scope.state.episodes : [] }),
      }, ["rateSubject", "showCollectionDeleteConfirmation", "confirmDeleteCollection", "cancelCollectionDeleteConfirmation",
        "deleteCollection", "bindEpisodeProgressChanges"], true);
      const { api, state } = scope;
      scope.window.addEventListener = noop;
      const focused = mode === "undo-focused";
      scope.document.hasFocus = () => focused;
      const receive = (mode === "undo" || focused) && api.bindEpisodeProgressChanges();
      const marking = api.checkAutoWatchProgress();
      await sent.promise;
      api.showCollectionDeleteConfirmation();
      const removing = api.confirmDeleteCollection().catch(api.showError);
      await waiting.promise;
      if (mode === "token" || mode === "route") changeContext(scope, mode);
      if (mode === "relogin") {
        changeContext(scope, "token");
        api.setAccessTokenState("TOKEN_A");
        state.collection = { type: 3, rate: 3 };
      }
      if (mode !== "late") {
        reply.resolve();
        await marking;
      }
      if (receive) receive("101|other|1|77|1001|0");
      if (focused) {
        for (const timer of scope.timers.splice(0)) await timer();
        assert.equal(api.getEpisodeCollectionType(1001), 2, "no passive check during deletion");
      }
      finish.resolve();
      await removing;
      reply.resolve();
      await marking;
      if (["token", "relogin", "route", "deleted"].includes(mode)) {
        assert.equal(state.episodeCollections.length, 0, mode);
        assert.equal(state.collectionRefreshContext?.progressRefresh, undefined, mode);
        if (mode === "deleted") assert.equal(state.collection, null);
        continue;
      }
      assert.match(state.error, /lookup failed|login cancelled/);
      assert.equal(api.getEpisodeCollectionType(1001), 2, mode);
      api.cancelCollectionDeleteConfirmation();
      if (receive) {
        if (focused) {
          for (const timer of scope.timers.splice(0)) await timer();
          assert.equal(api.getEpisodeCollectionType(1001), 0, "the foreground tab catches up without refocusing");
        }
        // A different page undid the watch before login was cancelled.
        // A matching GET and explicit target must not repeat its PATCH.
        await api.saveProgressFromInput();
        assert.equal(api.getEpisodeCollectionType(1001), 0);
        assert.deepEqual(patches, [[2, 1001]], mode);
        continue;
      }
      await api.checkAutoWatchProgress();
      assert.deepEqual(patches, [[2, 1001]], mode);
      if (mode === "refresh") await api.loadSubjectBundle();
      await api.rateSubject(7);
      assert.equal(api.getEpisodeCollectionType(1001), mode === "refresh" ? 0 : 2, mode);
    }
  });

  for (const settled of [true, false]) {
    test(label + ": re-collecting on the same player requires a fresh threshold crossing (" + (settled ? "settled" : "in flight") + ")", async () => {
      for (const position of [81, 99.7, 100]) {
        const video = { duration: 100, currentTime: 79, paused: false, ended: false };
        const sent = deferred(), reply = deferred(), verified = deferred(), cleanup = deferred(), patches = [];
        let poll;
        const scope = progressSandbox(source, extension, {
          AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: 300,
          window: { setTimeout: noop, setInterval: callback => { poll = callback; } },
          document: { addEventListener: noop }, getActiveVideoElement: () => video,
          getCurrentNormalEpisode: () => scope.state.episodes[0], getCurrentUsername: async () => "account_A",
          requestBangumiFirstPartyDelete: async (_id, _name, _token, context) => {
            await context.onVerifiedDeletion();
            verified.resolve();
            await cleanup.promise;
          },
          bgmRequest: async (path, { method, body }) => {
            if (method === "POST") return scope.api.trackCollectionWrite(Promise.resolve(), 101, scope.state.accountVersion);
            if (method !== "PATCH") return path.startsWith("/v0/subjects/") ? { id: 101 } : { type: 3 };
            patches.push([body.type, ...body.episode_id]);
            sent.resolve();
            return scope.api.trackCollectionWrite(reply.promise, 101, scope.state.accountVersion);
          },
          bgmRequestPagedData: async path => ({ data: path.startsWith("/v0/episodes?") ? scope.state.episodes : [] }),
        }, ["bindAutoWatchProgressEvents", "updateAutoWatchJumpState", "isNaturalAutoWatchTimeAdvance",
          "deleteCollection", "updateCollection"], true);
        const { api, state } = scope;
        api.bindAutoWatchProgressEvents();
        await api.checkAutoWatchProgress();
        video.currentTime = 81;
        const marking = api.checkAutoWatchProgress();
        await sent.promise;
        Object.assign(video, { currentTime: position, paused: true, ended: position === 100 });
        if (settled) {
          reply.resolve();
          await marking;
        }
        const removal = api.deleteCollection(101);
        await verified.promise;
        reply.resolve();
        await marking;
        cleanup.resolve();
        await removal;
        assert.equal(state.collection, null);
        await api.updateCollection({ type: 3 });
        poll();
        await new Promise(setImmediate);
        assert.deepEqual(patches, [[2, 1001]], "a paused or ended sample cannot mark the new collection");
        assert.equal(api.getEpisodeCollectionType(1001), 0);
        Object.assign(video, { currentTime: 1, paused: false, ended: false });
        await api.checkAutoWatchProgress();
        video.currentTime = 79;
        await api.checkAutoWatchProgress();
        video.currentTime = 81;
        await api.checkAutoWatchProgress();
        assert.deepEqual(patches, [[2, 1001], [2, 1001]], "a real replay earns its own mark");
        assert.equal(api.getEpisodeCollectionType(1001), 2);
      }
    });
  }

  test(label + ": a verified deletion retires this page's automatic PATCH before bridge cleanup", async () => {
    for (const mode of ["publishing", "cleanup", "cancelled"]) {
      const locks = progressLocks(), started = deferred(), reply = deferred(), waiting = deferred(), release = deferred();
      const calls = [];
      let stored = "", now = 90_000_000;
      const tab = sender => {
        const scope = progressSandbox(source, extension, {
          Date: { now: () => now }, navigator: { locks }, BINDINGS_LOCK_NAME: "storage",
          window: { addEventListener: noop, setTimeout: noop },
          document: { addEventListener: noop, querySelector: () => ({ value: "0", focus: noop }) },
          getCurrentNormalEpisode: () => scope.state.episodes[0],
          readValue: () => stored, readValueFresh: async key => key === scope.STORAGE.token ? scope.state.token : stored,
          writeValueAsync: async (_key, value) => {
            stored = value;
            if (mode === "publishing" && value.split("|")[5] === "deleted") {
              waiting.resolve();
              await release.promise;
            }
          },
          getCurrentUsername: async () => "account_A",
          requestBangumiFirstPartyDelete: async (_id, _name, _token, context) => {
            if (mode === "cancelled") throw Object.assign(new Error("cancelled"), { deleteNotSent: true });
            const publishing = context.onVerifiedDeletion();
            now += 1000;
            await publishing;
            if (mode === "cleanup") {
              waiting.resolve();
              await release.promise;
            }
          },
          createBgmApiRelayScope: () => ({}), finishBgmApiRelayScope: noop,
          bgmRequestPagedData: async () => ({ data: [] }),
          bgmRequest: async (_url, { body }) => {
            calls.push([body.type, ...body.episode_id]);
            if (sender) { started.resolve(); await reply.promise; }
          },
        }, ["bindEpisodeProgressChanges", "bindPlaybackReturn", "withBindingsLock", "deleteCollection",
          "showCollectionDeleteConfirmation", "confirmDeleteCollection"]);
        scope.state.accountVersion = 1;
        scope.api.bindPlaybackReturn(noop);
        return scope;
      };
      const page = tab(true);
      const mark = page.api.checkAutoWatchProgress();
      await started.promise;
      page.api.showCollectionDeleteConfirmation();
      const removal = page.api.confirmDeleteCollection();
      if (mode === "cancelled") await assert.rejects(removal, /cancelled/);
      else await waiting.promise;
      reply.resolve();
      await new Promise(setImmediate);
      release.resolve();
      await mark;
      if (mode === "cancelled") {
        assert.equal(page.api.getEpisodeCollectionType(1001), 2);
        assert.equal(stored.split("|")[5], "2");
      } else {
        await removal;
        assert.equal(page.state.collection, null);
        assert.equal(JSON.parse(stored.split("|")[9])[0][3], 90_000_000, "use verification time, even when storage waits");
        // A new page with an empty replacement must not repeat the undo.
        await tab(false).api.saveProgressFromInput();
        assert.deepEqual(calls, [[2, 1001]], mode);
        assert.deepEqual(Object.keys(page.state.syncHistory), [], mode);
      }
      assert.equal(locks.held.size, 0);
    }
  });

  test(label + ": deleted collections reject late progress and queued saves even after recreation", async () => {
    for (const mode of ["manual", "recreated", "toggle", "automatic", "lost"]) {
      const patch = deferred();
      const entered = deferred();
      const input = { value: "1" };
      let sent = 0;
      const scope = progressSandbox(source, extension, {
        getCurrentUsername: async () => "account_A", requestBangumiFirstPartyDelete: async () => {},
        getCurrentNormalEpisode: () => scope.state.episodes[0],
        document: { querySelector: () => input },
        bgmRequest: () => { sent++; entered.resolve(); return patch.promise; },
      }, ["deleteCollection", "showError"]);
      const action = mode === "automatic" ? scope.api.checkAutoWatchProgress()
        : mode === "toggle" ? scope.api.toggleEpisode(1001, false) : scope.api.saveProgressFromInput();
      await entered.promise;
      input.value = "2";
      const queued = mode === "recreated" ? scope.api.saveProgressFromInput() : null;
      scope.api.showError(new Error("foreground refresh failed"));
      await scope.api.deleteCollection(101);
      if (queued) scope.state.collection = { type: 3, rate: 5 };
      if (mode === "lost") patch.reject(Object.assign(new Error("lost reply"), { transportKind: "ipc" }));
      else patch.resolve();
      await Promise.all([action, queued]);
      assert.equal(sent, 1, mode);
      assert.equal(scope.state.episodeCollections.length, 0, mode);
      assert.deepEqual(Object.keys(scope.state.syncHistory), [], mode);
      assert.equal(scope.api.getCollectionWriteState(101).unverifiedEpisodes?.size ?? 0, 0, mode);
      assert.match(scope.state.message, /已删除/, mode);
    }
  });

  test(label + ": deletion blocks conflicting controls and writes until verification succeeds or fails", async () => {
    for (const success of [true, false]) {
      const entered = deferred();
      const verify = deferred();
      const writes = [];
      const scope = bundleSandbox(source, extension, {
        getRateLevel: () => "", SUBJECT_TYPES: { 3: "在看" }, escapeHtml: String,
        getCollectionSentence: () => "在看", getCollectionUpdatedText: () => "", formatRatePreview: String,
        renderEpisodeGrid: () => "", getCurrentUsername: async () => "account_A",
        requestBangumiFirstPartyDelete: async () => { entered.resolve(); await verify.promise; },
        bgmRequest: async (path, options) => {
          if (options.method === "PATCH") writes.push({ ...options.body });
          if (path.startsWith("/v0/subjects/")) return { id: 101 };
          return success ? null : { type: 3, rate: 4 };
        },
      }, ["rateSubject", "deleteCollection", "confirmDeleteCollection", "openCollectionEditor",
        "renderCollectionSection", "getRate", "updateCollection", "unbindSubject", "handlePanelClick"]);
      scope.state.collectionDeleteConfirmContext = scope.api.captureCollectionOperationContext();
      const removal = scope.api.confirmDeleteCollection().catch(scope.api.showError);
      await entered.promise;
      scope.state.message = "等待登录";
      const owner = scope.state.busyOwner;
      Object.assign(scope, { API_RELAY_ID: "relay", blockPanelEvent: noop, shouldHandleModalAction: () => true });
      scope.document.getElementById = id => id === "panel" ? { contains: () => true } : null;
      for (const action of ["refresh", "unbind"]) {
        scope.api.handlePanelClick({ isTrusted: true, target: { closest: () => ({ dataset: { action } }) } });
      }
      await scope.api.unbindSubject();
      await scope.api.loadSubjectBundle();
      assert.equal(scope.state.busyOwner, owner);
      assert.equal(scope.state.message, "等待登录");
      const section = scope.api.renderCollectionSection();
      for (const action of ["rate-star", "rate-clear", "edit-collection", "delete-collection"]) {
        assert.match(section, new RegExp('data-action="' + action + '"[^>]*disabled'));
      }
      await scope.api.rateSubject(9);
      await scope.api.updateCollection({ type: 2 });
      scope.api.openCollectionEditor();
      assert.deepEqual(writes, []);
      assert.equal(scope.state.collection.rate, 4);
      if (success) verify.resolve();
      else verify.reject(new Error("verification failed"));
      await removal;
      assert.equal(scope.state.collectionEditContext, null);
      if (success) {
        assert.match(scope.state.message, /收藏记录已删除/);
        assert.equal(scope.state.collection, null);
        assert.match(scope.api.renderCollectionSection(), /set-collection-type/);
        assert.doesNotMatch(scope.api.renderCollectionSection(), /rate-star/);
        scope.timers.shift()();
        await new Promise(setImmediate);
        assert.equal(scope.state.collection, null);
        assert.doesNotMatch(scope.api.renderCollectionSection(), /rate-star/);
      } else {
        assert.match(scope.state.error, /verification failed/);
        assert.doesNotMatch(scope.api.renderCollectionSection(), /rate-star[^>]*disabled/);
        await scope.api.rateSubject(9);
        assert.deepEqual(writes, [{ rate: 9 }]);
      }
    }
  });

  test(label + ": a rating preserves only recent pending fields from this subject", async () => {
    for (const kind of ["same", "expired", "different"]) {
      const scope = sandbox(source, extension, ["rateSubject", "mergePendingCollection"], {
        getRateLevel: () => "", bgmRequest: async () => {},
      });
      scope.state.pendingCollection = {
        subjectId: kind === "different" ? 202 : 101, createdAt: Date.now() - (kind === "expired" ? 360000 : 0),
        comment: "previous", tags: ["old"], private: true, rate: 5, type: 3,
      };
      const remote = { type: 3, rate: 4, comment: "current", tags: ["new"], private: false };
      scope.state.collection = remote;
      await scope.api.rateSubject(9);
      const merged = scope.api.mergePendingCollection(remote);
      assert.equal(merged.rate, 9);
      assert.equal(merged.comment, kind === "same" ? "previous" : "current");
      assert.equal(merged.tags[0], kind === "same" ? "old" : "new");
      assert.equal(merged.private, kind === "same");
    }
  });

  test(label + ": an explicit refresh can reveal a newer rating without trusting a lagging or incomplete read", async () => {
    for (const [mode, reply, expected] of [
      ["new rating", { type: 3, rate: 9 }, 9],
      ["clear", { type: 3, rate: 0 }, 0],
      ["lagging", { type: 3, rate: 4 }, 5],
      ["missing", { type: 3 }, 5],
      ["invalid", { type: 3, rate: "bad" }, 5],
      ["temporary 404", null, 5],
    ]) {
      const panel = { contains: () => true };
      const target = { dataset: { action: "refresh" }, closest() { return this; } };
      let remote = { type: 3, rate: 4 }, writes = 0;
      const scope = bundleSandbox(source, extension, {
        API_RELAY_ID: "relay", handlePlatformAction: noop, shouldHandleModalAction: () => true, collapsedPanelDrafts: new WeakMap(),
        document: { getElementById: id => id === "panel" ? panel : null }, getRateLevel: () => "",
        refreshBangumiStatus: noop, pruneBgmApiRelayPrompt: noop, getCurrentBgmApiRelayRetryNotice: noop, captureFailedSubjectImageRetry: noop,
        bgmRequest: async (path, { method }) => {
          if (method === "PATCH") { writes++; return; }
          return path.startsWith("/v0/subjects/") ? { id: 101 } : remote;
        },
      }, ["rateSubject", "handlePanelClick", "blockPanelEvent"]);
      await scope.api.rateSubject(5);
      assert.equal(scope.state.collection.rate, 5);
      remote = reply;
      await scope.api.loadSubjectBundlePreservingLocal(scope.state.collection);
      assert.equal(scope.state.collection.rate, 5, "a passive read still protects an accepted edit");
      scope.api.handlePanelClick({ target, isTrusted: true, preventDefault: noop, stopPropagation: noop });
      await [...scope.subjectBundleRequests.values()][0].promise;
      assert.equal(scope.state.collection.rate, expected, mode);
      assert.equal(Boolean(scope.state.pendingCollection), expected === 5, mode);
      assert.equal(writes, 1, mode);
    }
  });

  test(label + ": explicit collection reconciliation is per field and cannot retire a newer local edit", async () => {
    const scope = sandbox(source, extension, ["mergePendingCollection"], { bgmRequest: async () => {} });
    const save = patch => scope.api.writeCollectionEdit(scope.api.captureCollectionOperationContext(), patch, "saving");
    await save({ comment: "mine" });
    const first = scope.state.pendingCollection;
    await save({ rate: 5 });
    const pending = scope.state.pendingCollection;
    const remote = { type: 3, rate: 9, comment: "A" };
    const merged = previous => ({ ...scope.api.mergePendingCollection(remote, previous) });
    assert.deepEqual(merged(first), { type: 3, rate: 5, comment: "mine" });
    assert.deepEqual(merged(pending), { type: 3, rate: 9, comment: "mine" });
    assert.equal(scope.state.pendingCollection.rate, undefined);
    assert.deepEqual({ ...scope.api.mergePendingCollection(null) }, { type: 3, rate: 9, comment: "mine" });
    assert.deepEqual({ ...scope.api.mergePendingCollection({ ...remote, comment: "other" }, pending) }, { ...remote, comment: "other" });
    assert.equal(scope.state.pendingCollection, null);
  });

  test(label + ": a refresh can see a new edit without reviving an earlier step of consecutive ratings", async () => {
    const scope = sandbox(source, extension, ["mergePendingCollection"], { bgmRequest: async () => {} });
    for (const rate of [5, 6, 7]) await scope.api.writeCollectionEdit(scope.api.captureCollectionOperationContext(), { rate }, "saving");
    const pending = scope.state.pendingCollection;
    const seen = rate => scope.api.mergePendingCollection({ type: 3, rate }, pending).rate;
    assert.deepEqual([4, 5, 6, 9].map(seen), [7, 7, 7, 9]);
    assert.equal(scope.state.pendingCollection, null);
  });

  test(label + ": a manual refresh with an outstanding rating cannot reuse an older passive GET", async () => {
    const delayed = deferred();
    let reads = 0;
    const scope = bundleSandbox(source, extension, {
      getRateLevel: () => "",
      bgmRequest: async (path, { method }) => {
        if (method === "PATCH") return;
        if (path.startsWith("/v0/subjects/")) return { id: 101 };
        const order = ++reads;
        if (order === 2) await delayed.promise;
        return { type: 3, rate: order === 3 ? 9 : 4 };
      },
    }, ["rateSubject"]);
    await scope.api.rateSubject(5);
    const stale = scope.api.loadSubjectBundle();
    await new Promise(setImmediate);
    const manual = () => scope.api.loadSubjectBundle(null, undefined, "", true);
    const current = [manual(), manual()];
    await new Promise(setImmediate);
    delayed.resolve();
    await Promise.all([stale, ...current]);
    assert.equal(reads, 3, "the two refresh clicks still share one fresh read");
    assert.equal(scope.state.collection.rate, 9);
    assert.equal(scope.state.pendingCollection, null);
  });

  test(label + ": a rating followed by a temporary 404 retains the full confirmed collection only for its account", async () => {
    const previous = { type: 2, rate: 4, tags: ["kept"], comment: "old comment", private: true };
    const scope = bundleSandbox(source, extension, {
      getRateLevel: () => "",
      bgmRequest: async (path, options) => {
        if (options.method === "PATCH") {
          assert.deepEqual({ ...options.body }, { rate: 8 });
          return;
        }
        return path.startsWith("/v0/subjects/") ? { id: 101 } : null;
      },
      bgmRequestPagedData: async (path) => ({ data: path.startsWith("/v0/episodes?") ? scope.state.episodes : [] }),
    }, ["rateSubject"]);
    scope.state.accountVersion = 1;
    scope.state.collection = previous;
    scope.state.episodeCollections = [{ episode: scope.state.episodes[0], type: 2 }];
    await scope.api.rateSubject(8);
    assert.equal(scope.api.hasCollection(), true);
    assert.deepEqual({ ...scope.state.collection }, { ...previous, rate: 8 });
    assert.equal(scope.api.getEpisodeCollectionType(1001), 2, "a missing progress response also preserves the local record");
    assert.equal(scope.state.pendingCollection.type, undefined, "untouched status is not a field to verify");
    const pending = scope.state.pendingCollection;
    scope.state.accountVersion++;
    assert.equal(scope.api.mergePendingCollection(null), null);
    scope.state.accountVersion--;
    scope.state.subjectId = 202;
    assert.equal(scope.api.mergePendingCollection(null), null);
    scope.state.subjectId = 101;
    const current = { type: 4, rate: 8, comment: "newer remote comment" };
    assert.equal(scope.api.mergePendingCollection(current), current);
    assert.equal(scope.state.pendingCollection, null);
    scope.state.pendingCollection = { ...pending, createdAt: Date.now() - 301000 };
    assert.equal(scope.api.mergePendingCollection(null), null);
    assert.equal(scope.state.pendingCollection, null);
  });

  test(label + ": OP/ED skip during a rating preserves the notice and releases only the rating's own busy state", async () => {
    for (const outcome of ["success", "write failed", "read failed", "new foreground"]) {
      const gate = deferred();
      let refreshes = 0;
      const video = { currentTime: 120, duration: 1440 };
      const scope = sandbox(source, extension, ["rateSubject", "skipOpedForActiveVideo", "showCollectionDeleteConfirmation"], {
        AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS: 300,
        getRateLevel: () => "", getOpedSkipConfig: () => ({ enabled: true, seconds: 85 }),
        getActiveVideoElement: () => video, document: { querySelector: () => null },
        bgmRequest: () => gate.promise,
        loadSubjectBundlePreservingLocal: async () => {
          refreshes++;
          if (outcome === "read failed") throw new Error(outcome);
        },
      });
      const rating = scope.api.rateSubject(8);
      scope.api.skipOpedForActiveVideo();
      assert.equal(video.currentTime, 205);
      assert.equal(scope.state.busy, true);
      if (outcome === "new foreground") scope.api.setBusy("another refresh");
      if (outcome === "write failed") gate.reject(new Error(outcome));
      else gate.resolve();
      if (outcome.endsWith("failed")) await assert.rejects(rating, new RegExp(outcome));
      else await rating;
      assert.equal(scope.state.busy, outcome === "new foreground");
      assert.equal(scope.state.message, outcome === "new foreground" ? "another refresh" : "已跳过 85 秒。");
      if (outcome === "success") {
        assert.equal(scope.timers.length, 1);
        scope.timers[0]();
        assert.equal(refreshes, 2);
        scope.api.showCollectionDeleteConfirmation();
        assert.equal(scope.state.collectionDeleteConfirmContext.subjectId, 101);
      }
    }
  });

  test(label + ": overlapping ratings roll back to the last accepted write, even after a refresh", async () => {
    for (const [firstOk, lastOk, expected] of [[false, false, 4], [true, false, 8], [false, true, 9]]) {
      const first = deferred();
      const calls = [];
      const scope = sandbox(source, extension, [
        "rateSubject", "mergePendingCollection", "bgmRequest", "beginCollectionWrite", "applyBgmApiRequestScope",
        "buildBgmApiUrl", "isRelayEligibleTransportError", "isBgmApiRelayScopeActive", "captureBgmApiRetryContext",
        "isBgmApiRetryContextCurrent", "bgmRequestWithRetry", "isRetryableApiError", "assertBgmReplayAllowed",
      ], {
        API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: {}, REQUEST_MAX_RETRIES: 3,
        bgmApiRetryRequests: new Map(), getCurrentRouteSelectionKey: () => "page-A", getRateLevel: () => "",
        readValueFresh: () => "TOKEN_A",
        bgmRequestOnce: async (_method, _url, data) => {
          const { rate } = JSON.parse(data);
          calls.push(rate);
          if (rate === 8) await first.promise;
          if (!(rate === 8 ? firstOk : lastOk)) throw Object.assign(new Error("denied " + rate), { status: 403 });
        },
      });
      const old = scope.api.rateSubject(8);
      const latest = scope.api.rateSubject(9);
      assert.equal(scope.state.collection.rate, 9);
      await new Promise(setImmediate);
      assert.deepEqual(calls, [8], "the second transport waits for the first");
      first.resolve();
      await old;
      if (lastOk) await latest;
      else await assert.rejects(latest, /denied 9/);
      assert.deepEqual(calls, [8, 9]);
      assert.equal(scope.state.collection.rate, expected);
      assert.equal(scope.state.pendingCollection?.rate ?? null, expected === 4 ? null : expected);
      assert.equal(scope.api.mergePendingCollection({ type: 3, rate: 4 }).rate, expected);
      assert.equal(scope.state.ratingWrite, null);
    }
  });

  test(label + ": a late successful clear survives two newer failed ratings and keeps accepted editor fields", async () => {
    const clear = deferred();
    const scope = sandbox(source, extension, ["rateSubject", "mergePendingCollection"], {
      getRateLevel: () => "",
      bgmRequest: (_path, { body }) => body.rate === 0 ? clear.promise : Promise.reject(new Error("denied " + body.rate)),
    });
    scope.state.pendingCollection = { subjectId: 101, tags: ["saved"], private: true, createdAt: Date.now() };
    const oldest = scope.api.rateSubject(0);
    const middle = scope.api.rateSubject(6);
    const latest = scope.api.rateSubject(9);
    await middle;
    clear.resolve();
    await oldest;
    await assert.rejects(latest, /denied 9/);
    assert.equal(scope.state.collection.rate, 0);
    const merged = scope.api.mergePendingCollection({ type: 3, rate: 4, private: false });
    assert.equal(merged.rate, 0);
    assert.equal(merged.private, true);
    assert.equal(merged.tags[0], "saved");
  });

  test(label + ": a failed rating on a new account or subject never inherits an earlier rating", async () => {
    for (const kind of ["token", "route"]) {
      const gate = deferred();
      const scope = sandbox(source, extension, ["rateSubject", "mergePendingCollection"], {
        getRateLevel: () => "",
        bgmRequest: (_path, { body }) => body.rate === 8 ? gate.promise : Promise.reject(new Error("denied 9")),
      });
      const old = scope.api.rateSubject(8);
      changeContext(scope, kind);
      await assert.rejects(scope.api.rateSubject(9), /denied 9/);
      gate.resolve();
      await old;
      assert.equal(scope.state.collection.rate, 2);
      assert.equal(scope.state.collection.comment, "B");
      assert.equal(scope.state.pendingCollection, null);
    }
  });

  test(label + ": invalid progress never clears episodes and an explicit zero still resets", async () => {
    for (const value of [undefined, "", "   ", "-1", "1.5", "3", "NaN", "0", "1", "2"]) {
      const writes = [];
      const scope = sandbox(source, extension, ["saveProgressFromInput", "patchEpisodes", "applyLocalEpisodeProgress"], {
        document: { querySelector: () => value === undefined ? null : { value } },
        bgmRequest: async (_path, options) => { writes.push(options.body); },
      });
      scope.state.episodeCollections = scope.state.episodes.map((episode) => ({ episode, type: 2 }));
      await scope.api.saveProgressFromInput();
      assert.deepEqual(writes.flatMap((body) => Array.from(body.episode_id)), value === "0" ? [1001, 1002] : value === "1" ? [1002] : [], String(value));
      if (!["0", "1", "2"].includes(value)) {
        assert.match(scope.state.error, /整数/);
        assert.equal(scope.timers.length, 0);
      }
    }
  });

  test(label + ": a late account lookup cannot replace the current user ID", async () => {
    const gate = deferred();
    const scope = sandbox(source, extension, ["getCurrentUsername"], {
      bgmRequest: async (_path, options) => options.authToken === "TOKEN_A" ? gate.promise : { username: "B", id: 202 },
    });
    scope.state.username = "";
    scope.state.autoWatchBoundary = { currentTime: 200 };
    const oldLookup = scope.api.getCurrentUsername();
    scope.api.setAccessTokenState("TOKEN_B");
    assert.equal(scope.state.accountId, null);
    assert.equal(scope.state.autoWatchBoundary, null);
    assert.equal(await scope.api.getCurrentUsername(), "B");
    gate.resolve({ username: "A", id: 101 });
    assert.equal(await oldLookup, "");
    assert.equal(scope.state.accountId, 202);
    assert.equal(scope.state.username, "B");
  });

  test(label + ": a stale status write cannot refresh or report over a newer editor or rating", async () => {
    for (const fail of [true, false]) {
      const gate = deferred();
      let refreshes = 0;
      const scope = sandbox(source, extension, ["updateCollection", "rateSubject"], {
        getRateLevel: () => "", bgmRequest: (_path, options) => options.body.rate === 9 ? Promise.resolve() : gate.promise,
        loadSubjectBundle: async () => { refreshes += 1; },
      });
      const stale = scope.api.updateCollection({ type: 4 });
      await scope.api.rateSubject(9);
      if (fail) gate.reject(new Error("superseded"));
      else gate.resolve();
      await stale;
      assert.equal(refreshes, 0);
      assert.equal(scope.state.collection.rate, 9);
    }
  });

  test(label + ": after switching subjects, the actual editor and its PATCH body use only current fields", async () => {
    const inputs = { type: { value: "3" }, rate: { value: "8" }, tags: { value: "old" }, comment: { value: "A" }, private: { checked: true } };
    const writes = [];
    const scope = sandbox(source, extension, [
      "saveCollectionEditor", "setCollectionEditorSaving", "mergePendingCollection", "rateSubject", "renderCollectionEditorDialog", "getRate",
    ], {
      getRateLevel: () => "", formatRatePreview: String, getCommonTags: () => [], escapeHtml: String,
      SUBJECT_TYPES: { 3: "在看" }, COLLECTION_COMMENT_MAX_LENGTH: 380, parseTags: (value) => value.split(" "),
      document: { querySelector: (query) => inputs[/edit-(type|rate|tags|comment|private)/.exec(query)?.[1]] || null },
      bgmRequest: async (path, options) => writes.push({ path, body: options.body }),
      removeModal: noop,
    });
    const open = () => {
      scope.state.collectionEditorOpen = true;
      scope.state.collectionEditorContext = { ...scope.api.captureCollectionOperationContext().pageContext, subjectId: scope.state.subjectId };
    };
    open();
    await scope.api.saveCollectionEditor();
    assert.equal(scope.state.pendingCollection.comment, "A");
    changeContext(scope, "route");
    const remote = { type: 3, rate: 4, tags: ["new"], comment: "B", private: false };
    scope.state.collection = scope.api.mergePendingCollection(remote);
    scope.loadSubjectBundlePreservingLocal = async () => { scope.state.collection = scope.api.mergePendingCollection(remote); };
    await scope.api.rateSubject(9);
    open();
    const dialog = scope.api.renderCollectionEditorDialog();
    inputs.tags.value = /data-role="edit-tags" value="([^"]*)"/.exec(dialog)[1];
    inputs.comment.value = /data-role="edit-comment"[^>]*>([^<]*)</.exec(dialog)[1];
    inputs.private.checked = /data-role="edit-private" checked/.test(dialog);
    inputs.rate.value = /data-role="edit-rate" value="(\d+)"/.exec(dialog)[1];
    await scope.api.saveCollectionEditor();
    assert.equal(writes.length, 3);
    assert.equal(writes[2].path, "/v0/users/-/collections/202");
    assert.deepEqual(JSON.parse(JSON.stringify(writes[2].body)), { ...remote, rate: 9 });
  });

  test(label + ": a failed rating rolls back independently of a completed episode", async () => {
    const gate = deferred();
    const scope = sandbox(source, extension, ["rateSubject", "patchEpisodes", "applySingleEpisodeProgress", "mergePendingCollection", "showError"], {
      getRateLevel: () => "", recordEpisodeSync: noop,
      bgmRequest: async (_path, options) => { if (options.body.rate) await gate.promise; },
    });
    const rating = scope.api.rateSubject(8).catch(scope.api.showError);
    assert.equal(await scope.api.patchEpisodes([1001], 2, "", false), true);
    scope.api.applySingleEpisodeProgress(1001, 2);
    gate.reject(Object.assign(new Error("rating denied"), { status: 403 }));
    await rating;
    assert.match(scope.state.error, /rating denied/);
    assert.equal(scope.state.collection.rate, 4);
    assert.equal(scope.api.mergePendingCollection({ type: 3, rate: 4 }).rate, 4);
    assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
  });

  test(label + ": a first collection stays unavailable to rating and episode sync until its POST succeeds", async () => {
    for (const fail of [false, true]) {
      const gate = deferred();
      const requests = [];
      const scope = progressSandbox(source, extension, {
        getCurrentNormalEpisode: () => scope.state.episodes[0],
        getRateLevel: () => "", SUBJECT_TYPES: { 2: "看过" }, escapeHtml: String,
        getCollectionSentence: () => "看过", getCollectionUpdatedText: () => "", formatRatePreview: String,
        renderEpisodeGrid: () => "<div>episode-grid</div>",
        bgmRequest: (_path, { method, body }) => {
          requests.push({ method, body: { ...body } });
          return requests.length === 1 ? gate.promise : Promise.resolve();
        },
      }, ["updateCollection", "rateSubject", "showError", "renderCollectionSection", "getRate"]);
      scope.state.collection = null;
      const first = scope.api.updateCollection({ type: 2 }).catch(scope.api.showError);
      const second = scope.api.rateSubject(9);
      assert.equal(scope.api.hasCollection(), false);
      assert.equal(scope.state.pendingCollection, null);
      assert.match(scope.api.renderCollectionSection(), /set-collection-type[^>]*disabled/);
      assert.doesNotMatch(scope.api.renderCollectionSection(), /rate-star|episode-grid/);
      await scope.api.checkAutoWatchProgress();
      await assert.rejects(scope.api.toggleEpisode(1001, false), /请先/);
      assert.deepEqual(requests, [{ method: "POST", body: { type: 2 } }]);
      if (fail) gate.reject(Object.assign(new Error("creation denied 429"), { status: 429 }));
      else gate.resolve();
      await Promise.all([first, second]);
      assert.equal(scope.state.busy, false);
      if (fail) {
        assert.match(scope.state.error, /creation denied 429/);
        assert.doesNotMatch(scope.state.message, /评分已更新/);
        assert.equal(scope.state.collection, null);
        assert.doesNotMatch(scope.api.renderCollectionSection(), /disabled/);
        await scope.api.rateSubject(9);
        assert.equal(requests.length, 1, "a stale star cannot create a default collection");
      } else {
        assert.deepEqual(requests[1], { method: "PATCH", body: { rate: 9 } });
        assert.equal(scope.state.collection.type, 2);
        assert.equal(scope.state.collection.rate, 9);
        assert.match(scope.api.renderCollectionSection(), /rate-star/);
        assert.match(scope.api.renderCollectionSection(), /episode-grid/);
        await scope.api.checkAutoWatchProgress();
        assert.deepEqual(Array.from(requests[2].body.episode_id), [1001]);
        assert.equal(scope.api.getEpisodeCollectionType(1001), 2);
      }
    }
  });

  function editorWhileRating() {
    const request = deferred();
    const editor = deferred();
    const comment = { value: "new" };
    const scope = sandbox(source, extension, ["rateSubject", "saveCollectionEditor", "setCollectionEditorSaving"], {
      getRateLevel: () => "", COLLECTION_COMMENT_MAX_LENGTH: 380, parseTags: () => [],
      document: { querySelector: (query) => query.includes("edit-rate") ? { value: "9" }
        : query.includes("edit-type") ? { value: "3" } : query.includes("edit-comment") ? comment : null },
      bgmRequest: (_path, { body }) => body.rate === 8 ? request.promise : editor.promise,
      removeModal() { scope.closed = true; },
    });
    scope.state.collectionEditorOpen = true;
    scope.state.collectionEditorContext = { ...scope.api.captureRouteContext(), subjectId: 101 };
    return { scope, comment, request, editor };
  }

  test(label + ": editor rollback follows the confirmed rating, never the optimistic draft", async () => {
    for (const fail of [false, true]) {
      const { scope, request, editor } = editorWhileRating();
      const first = scope.api.rateSubject(8);
      const save = assert.rejects(scope.api.saveCollectionEditor(), /editor denied/);
      editor.reject(new Error("editor denied"));
      if (fail) request.reject(new Error("rating denied"));
      else request.resolve();
      await Promise.all([first, save]);
      assert.equal(scope.state.collection.rate, fail ? 4 : 8);
      assert.equal(scope.state.collection.comment, "A");
      assert.equal(scope.state.pendingCollection?.rate ?? null, fail ? null : 8);
      assert.equal(scope.state.collectionEditorOpen, true);
      assert.equal(scope.state.collectionEditorContext.saving, false);
      assert.equal(scope.state.busy, false);
    }
  });

  test(label + ": invalid comments keep active writes intact and URL changes close the stale editor immediately", async () => {
    const { scope, comment, request } = editorWhileRating();
    const rating = scope.api.rateSubject(8);
    const original = scope.state.collectionEditContext;
    comment.value = "x".repeat(381);
    await assert.rejects(scope.api.saveCollectionEditor(), /380/);
    assert.equal(scope.state.collectionEditContext, original);
    assert.equal(scope.state.collectionRefreshContext, original);
    assert.equal(scope.state.collectionEditorOpen, true);
    scope.location.href += "?p=2";
    await assert.rejects(scope.api.saveCollectionEditor(), /切换/);
    assert.equal(scope.state.collectionEditorOpen, false);
    assert.equal(scope.closed, true);
    request.resolve();
    await rating;
  });

  test(label + ": a status update supersedes a recent pending type and excludes a failed rating", async () => {
    const gate = deferred();
    const scope = sandbox(source, extension, ["updateCollection", "rateSubject", "mergePendingCollection"], {
      getRateLevel: () => "", bgmRequest: (_path, { body }) => body.rate ? gate.promise : Promise.resolve(),
    });
    scope.state.pendingCollection = { subjectId: 101, type: 3, rate: 4, createdAt: Date.now() };
    const rating = scope.api.rateSubject(8);
    const status = scope.api.updateCollection({ type: 2 });
    gate.reject(new Error("rating denied"));
    await Promise.all([rating, status]);
    const displayed = scope.api.mergePendingCollection({ type: 3, rate: 4 });
    assert.equal(displayed.type, 2);
    assert.equal(displayed.rate, 4);
    assert.equal(scope.state.collection.rate, 4);
  });

  test(label + ": a silent episode write cannot strand the rating spinner", async () => {
    const gate = deferred();
    const scope = sandbox(source, extension, ["rateSubject", "patchEpisodes"], {
      getRateLevel: () => "", recordEpisodeSync: noop,
      bgmRequest: (_path, { body }) => body.rate ? gate.promise : Promise.resolve(),
    });
    const rating = scope.api.rateSubject(9);
    assert.equal(await scope.api.patchEpisodes([1001], 2, "", false), true);
    gate.resolve();
    await rating;
    assert.equal(scope.state.collection.rate, 9);
    assert.equal(scope.state.busy, false);
    assert.doesNotMatch(scope.state.message, /正在/);
    assert.equal(scope.timers.length, 0);
  });

  test(label + ": consecutive episode writes only start the reload after the latest write", async () => {
    const gates = [deferred(), deferred()];
    let reloads = 0;
    const scope = sandbox(source, extension, ["patchEpisodes"], {
      recordEpisodeSync: noop, loadSubjectBundle: async () => { reloads++; },
      bgmRequest: (_path, { body }) => gates[body.episode_id[0] - 1001].promise,
    });
    const first = scope.api.patchEpisodes([1001], 2, "first");
    const second = scope.api.patchEpisodes([1002], 2, "second");
    gates[0].resolve();
    await first;
    assert.equal(reloads, 0);
    gates[1].resolve();
    await second;
    assert.equal(reloads, 1);
  });

  test(label + ": expired background lookup cannot start or finish another load's progress", async () => {
    const gate = deferred();
    const progress = [];
    const scope = sandbox(source, extension, ["loadSubjectBundleFresh", "loadSubjectBundlePreservingLocal",
      "createBgmApiRelayScope", "finishBgmApiRelayScope"], {
      bgmApiRetryRequests: new Map(), getCollectionReadPath: () => gate.promise,
      beginPanelLoad: () => progress.push("begin"), finishPanelLoad: () => progress.push("finish"),
    });
    const lookup = scope.api.loadSubjectBundlePreservingLocal(null);
    scope.state.collectionRefreshContext = scope.api.captureCollectionOperationContext();
    gate.resolve("/old");
    await lookup;
    assert.deepEqual(progress, []);
  });

  test(label + ": settings keep the draft after failed persistence and allow retrying close", async () => {
    const draft = { value: "B".repeat(40) };
    const scope = settingsSandbox(source, extension, { "biligumi.token": "A".repeat(40) }, draft);
    const persist = scope.writeSettingsValues;
    const errors = [];
    let removed = 0;
    scope.state.settingsOpen = true;
    scope.settleInlineConfirm = noop;
    scope.showError = (error) => errors.push(error.message);
    scope.removeModal = () => removed++;
    scope.writeSettingsValues = async () => { throw new Error("quota exhausted"); };
    await scope.api.closeSettings();
    assert.equal(removed, 0);
    assert.equal(scope.state.settingsOpen, true);
    assert.equal(scope.state.token, "A".repeat(40));
    assert.equal(draft.value, "B".repeat(40));
    assert.deepEqual(errors, ["quota exhausted"]);
    scope.writeSettingsValues = persist;
    await scope.api.closeSettings();
    assert.equal(removed, 1);
    assert.equal(scope.state.settingsOpen, false);
    assert.equal(scope.state.token, "B".repeat(40));
    assert.equal(draft.value, "");
  });
}
