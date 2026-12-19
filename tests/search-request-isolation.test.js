"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");

function deferred() {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

function load(file) {
  const requests = [];
  const sandbox = {
    subjectSearchSeq: 0, subjectBindRequestSeq: 0, routeRefreshSeq: 1, keyword: "A", renders: 0,
    location: { href: "https://www.bilibili.com/video/BV1A" },
    state: { pageKey: "A", subjectId: 101, token: "token-a", accountVersion: 1, searchResults: [], busy: false, error: "" },
    getCurrentVideoPartContext: () => null,
    clearLongVideoBindingPrompt() {},
    getSearchKeywordFromInput: () => sandbox.keyword,
    parseBangumiSubjectId: (value) => value === "123" ? 123 : null,
    bindSubjectFromDirectInput: async (id) => { sandbox.bound = id; },
    setBusy: (message, owner = null) => { sandbox.state.busy = true; sandbox.state.busyOwner = owner; sandbox.state.message = message; },
    bgmRequest: () => { const d = deferred(); requests.push(d); return d.promise; },
    render: () => { sandbox.renders += 1; },
    checkAutoWatchProgress: async () => {},
    showError: (error) => { sandbox.state.error = error.message; },
  };
  const source = readSource(file);
  runInSandbox([extractFunction(source, "parseSubjectSearchResults"), extractFunction(source, "supersedeSubjectSearch"),
    extractFunction(source, "searchSubjects", { async: true }),
    extractFunction(source, "clearSearchResults"), extractFunction(source, "captureVideoPartBindingGuard")].join("\n"), sandbox);
  return { api: sandbox, requests };
}

function loadDirectSearch(file) {
  const harness = load(file);
  const { api } = harness;
  api.rememberedSubjects = [];
  api.displaySubjectName = (subject) => subject.name;
  api.rememberBindingSubject = async (subject) => { api.rememberedSubjects.push(subject.id); };
  api.requestBindSubject = async (id) => { api.bound = id; api.state.subjectId = id; };
  api.captureRouteContext = () => ({ pageKey: api.state.pageKey, routeSeq: api.routeRefreshSeq });
  api.isRouteContextCurrent = (context) => (
    context.pageKey === api.state.pageKey && context.routeSeq === api.routeRefreshSeq
  );
  api.ensureRouteContext = (context) => {
    if (!api.isRouteContextCurrent(context)) throw new Error("route changed");
  };
  runInSandbox(extractFunction(readSource(file), "bindSubjectFromDirectInput", { async: true }), api);
  return harness;
}

function loadReadinessSearch(file) {
  const harness = loadDirectSearch(file);
  const { api } = harness;
  api.state.subject = { id: 101, name: "bound subject" };
  const readiness = deferred();
  api.LONG_VIDEO_BIND_WAIT_TIMEOUT_MS = 8000;
  api.getActiveVideoElement = () => ({});
  api.readinessStarted = false;
  api.getLongVideoBindReadinessForSubject = () => {
    api.readinessStarted = true;
    return readiness.promise;
  };
  api.bindingActions = [];
  api.showLongVideoBindingPrompt = () => { api.bindingActions.push("prompt"); };
  api.beginLongVideoBindingWait = () => { api.bindingActions.push("wait"); };
  api.setLongVideoEpisodeModeDecision = async () => { api.bindingActions.push("save-auto"); };
  api.bindSubject = async (id) => {
    api.bindingActions.push("bind");
    api.bound = id;
    api.state.subjectId = id;
  };
  runInSandbox(extractFunction(readSource(file), "requestBindSubject", { async: true }), api);
  return { ...harness, readiness };
}

function loadBindingSearch(file, pauseStage) {
  const harness = loadReadinessSearch(file);
  const { api } = harness;
  const source = readSource(file);
  const extension = file === EXTENSION_PATH;
  const gate = deferred();
  const entered = deferred();
  const bindingKey = "bili:md28224078|section:元祖迷你";
  const storage = { bindings: { [bindingKey]: 101 } };
  const writes = [];
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const pause = async (stage) => { if (pauseStage === stage) { entered.resolve(); await gate.promise; } };
  Object.assign(api, {
    BINDINGS_LOCK_NAME: "binding-test", STORAGE: { bindings: "bindings" }, bindingsUpdateQueue: Promise.resolve(),
    navigator: { locks: { request: async (_name, _options, callback) => { await pause("lock"); return callback(); } } },
    getBindingKeysForCurrentPage: () => [bindingKey],
    buildCollectionRangeBindingProposal: async () => { await pause("collection-proposal"); return null; },
    buildLongVideoRangeGroupBindingProposal: async () => { await pause("range-proposal"); return null; },
    getCurrentCollectionPartContext: () => null,
    getStoredSubjectDeclaredTotalEpisodeCount: () => null,
    readJsonValue: (key, fallback) => clone(storage[key] || fallback),
    readJsonValueFresh: async (key, fallback) => { await pause("storage-read"); return clone(storage[key] || fallback); },
    writeJsonValue: (key, value) => { writes.push(clone(value)); storage[key] = clone(value); },
    writeJsonValueAsync: async (key, value) => { writes.push(clone(value)); storage[key] = clone(value); },
    resetSubjectSessionState(id) { api.state.subjectId = id; }, refreshCurrentEpisodeRecognitionState() {}, loadSubjectBundle: async () => {},
  });
  api.state.bindings = {};
  const names = ["bindSubject", "resolveLongVideoBindingSubject", "withBindingsLock", "updateBindings", "normalizeBindings", "captureRouteContext", "isRouteContextCurrent", "ensureRouteContext"];
  runInSandbox(names.map((name) => extractFunction(source, name, { async: source.includes(`  async function ${name}(`) })).join("\n"), api);
  harness.readiness.resolve({ action: "bind" });
  return { ...harness, entered, gate, storage, writes, bindingKey };
}

function loadInteractiveBindingSearch(file, pauseStage = "none") {
  const harness = loadBindingSearch(file, pauseStage);
  const { api } = harness;
  const source = readSource(file);
  const modeGate = deferred();
  const modeEntered = deferred();
  const readinessRequests = [];
  let nextTimer = 1;
  Object.assign(api, {
    longVideoBindWaitSeq: 0, longVideoBindWaitTimer: 0, LONG_VIDEO_BIND_WAIT_POLL_MS: 100,
    clock: 0, Date: { now: () => api.clock },
    window: { setInterval: () => nextTimer++, clearInterval() {} },
    getActiveVideoElement: () => ({ addEventListener() {} }),
    getCurrentVideoPartContext: () => null,
    getLongVideoBindReadinessForSubject: () => { const request = deferred(); readinessRequests.push(request); return request.promise; },
    setLongVideoEpisodeModeDecision: () => { modeEntered.resolve(); return modeGate.promise; },
    refreshLongVideoEpisodeGuess() {},
  });
  const names = ["buildLongVideoBindingPromptState", "showLongVideoBindingPrompt", "clearLongVideoBindingPrompt",
    "stopLongVideoBindingWaitLoop", "beginLongVideoBindingWait", "retryLongVideoBindingWait",
    "resolveLongVideoBindingPrompt", "applyLongVideoAutoAccept"];
  runInSandbox(names.map((name) => extractFunction(source, name, { async: source.includes(`  async function ${name}(`) })).join("\n"), api);
  return { ...harness, modeGate, modeEntered, readinessRequests };
}

async function startInteractiveSearch(harness, action) {
  const { api, requests, readinessRequests } = harness;
  api.keyword = "123";
  const task = api.searchSubjects().catch(api.showError);
  requests[0].resolve({ id: 123, name: "direct candidate" });
  await new Promise(setImmediate);
  assert.equal(readinessRequests.length, 1);
  readinessRequests[0].resolve({ action, durationSeconds: 7200 });
  await task;
  assert.equal(api.state.longVideoBindingPrompt.phase, action === "wait" ? "waiting" : "prompt");
  assert.equal(api.state.subject.id, 101, "showing a candidate prompt does not replace the bound subject");
}

function loadSharedBundleSearch(file) {
  const harness = loadBindingSearch(file, "none");
  const { api } = harness;
  const source = readSource(file);
  const bundleGate = deferred();
  const bundleEntered = deferred();
  let subjectReads = 0;
  api.state.collectionWrites = new Map();
  Object.assign(api, {
    subjectBundleRequests: new Map(),
    pendingRequests: new Map(), bgmApiRetryRequests: new Map(), getCollectionReadPath: async () => "",
    beginPanelLoad: () => 1, advancePanelLoad() {}, finishPanelLoad() {}, refreshSubjectInfoLinksInBackground() {},
    refreshStandaloneEpisodeInference: async () => null,
    loadSubjectCharacters: async () => ({ characters: [], error: "" }),
    bgmRequestPagedData: async () => ({ data: [] }),
    bgmRequest: async (path) => {
      if (path.includes("/search/subjects")) return { data: [{ id: 202 }] };
      assert.equal(path, "/v0/subjects/123");
      subjectReads += 1;
      if (subjectReads === 2) { bundleEntered.resolve(); await bundleGate.promise; }
      return { id: 123, name: "loaded subject" };
    },
  });
  const names = [
    "getCollectionWriteState", "loadSubjectBundle", "loadSubjectBundleFresh", "createBgmApiRelayScope", "replaceBgmApiRelayScope",
    "isBgmApiRelayScopeActive", "finishBgmApiRelayScope", "collectionMatchesPatch", "mergePendingCollection", "showError",
  ];
  runInSandbox(names.map((name) => extractFunction(source, name, { async: source.includes(`  async function ${name}(`) })).join("\n"), api);
  return { ...harness, bundleGate, bundleEntered, subjectReads: () => subjectReads };
}

async function supersedeDirectSearch(api, requests, cancellation) {
  if (cancellation === "search") {
    api.keyword = "new title";
    const latest = api.searchSubjects().catch(api.showError);
    requests[1].resolve({ data: [{ id: 202 }] });
    await latest;
  } else {
    api.state.token = "token-b";
    api.state.message = "current account";
    api.state.error = "";
    api.state.busy = false;
  }
}

function installPanelClick(file, api) {
  Object.assign(api, {
    PANEL_ID: "panel", SETTINGS_ID: "settings", API_RELAY_ID: "relay",
    document: { getElementById: (id) => id === "panel" ? { contains: () => true } : null },
    shouldHandleModalAction: () => true, blockPanelEvent() {}, handlePlatformAction() {},
  });
  runInSandbox(extractFunction(readSource(file), "handlePanelClick"), api);
  return (action, subjectId) => {
    const target = { dataset: { action, subjectId }, closest() { return this; } };
    api.handlePanelClick({ target, isTrusted: true });
  };
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  for (const action of ["Escape", "outside-escape", "dismiss", "close", "reset", "part", "group"]) {
    test(label + ": only a deliberate long-video range choice may bind after " + action, async () => {
      const { api, storage, writes, requests } = loadBindingSearch(file);
      const click = installPanelClick(file, api);
      const source = readSource(file);
      const part = { bvid: "BV1A", partNo: 1, partCount: 2, seasonNo: 1, title: "第1季 1-6" };
      const group = { key: "group", sourceSignature: "parts", seasonNo: 1, partCount: 2, groupStart: 1, groupEnd: 12 };
      const listeners = {};
      const wrapper = {
        contains: node => node === wrapper,
        addEventListener(type, handler) { listeners[type] = handler; },
        querySelector: selector => selector === ".biligumi-settings-dialog" ? {} : null,
      };
      const panel = { contains: node => node !== wrapper };
      api.document.getElementById = id => id === "panel" ? panel : id === "settings" && api.state.settingsOpen ? wrapper : null;
      storage.bindings = {};
      Object.assign(api.state, { subjectId: null, subject: null, searchResults: [{ id: 123, name: "series" }] });
      Object.assign(api, {
        getCurrentVideoPartContext: () => part, isVideoCollectionSelectionAheadOfRoute: () => false,
        getCurrentLongVideoRangeGroupContext: () => group,
        getSubjectDeclaredTotalEpisodeCountForMapping: async () => 12, getSubjectMainEpisodeCountForMapping: async () => 12,
        focusInlineConfirmButton() {}, escapeHtml: String, canUsePlaybackSettings: () => true, renderSettingsDialog: () => "",
        mountModal() { api.bindModalEvents(wrapper); }, removeModal() {}, mountSettingsInlineConfirm() {}, removeSettingsInlineConfirm() {},
        syncSettingsUpdateUi() {}, syncSettingsExtensionUpdateUi() {}, checkScriptUpdate: async () => {}, checkExtensionUpdate: async () => {},
        bindPlatformHotkeyInput() {}, bindSettingsAutoSave() {}, trapSettingsInlineConfirmFocus: () => false,
        settingsDialogSnapshots: new WeakMap(),
        queueApplySettingsFromDialog() { return api.settingsPersistQueue = Promise.resolve(true); },
      });
      const names = ["getBindingKeysForCurrentPage", "getCurrentLongVideoPartBindingKey", "buildLongVideoRangeGroupBindingProposal",
        "formatLongVideoRangeGroupBindingPrompt", "applyLongVideoRangeGroupBinding", "requestInlineConfirm", "settleInlineConfirm", "renderInlineConfirm",
        "openSettings", "closeSettings", "isSettingsDialogOpen", "resetSettingsToDefaults", "handlePanelKeydown",
        "bindModalEvents", "handleModalPointerDown", "handleModalPointerUp"];
      runInSandbox(names.map(name => extractFunction(source, name, { async: source.includes("  async function " + name + "(") })).join("\n"), api);
      if (action === "reset") {
        api.keyword = "123";
        click("search");
        requests[0].resolve({ id: 123, name: "series" });
      } else click("bind", "123");
      await new Promise(setImmediate);
      const prompt = api.state.inlineConfirm;
      const html = api.renderInlineConfirm();
      assert.match(html, /data-action="inline-confirm-cancel">取消</);
      assert.match(html, /data-action="inline-confirm-secondary">只绑当前分 P</);
      assert.match(html, /data-action="inline-confirm-accept">绑定整组</);
      if (action === "part" || action === "group") {
        click(action === "part" ? "inline-confirm-secondary" : "inline-confirm-accept");
        await new Promise(setImmediate);
        assert.deepEqual(storage.bindings, { [action === "part" ? "bili:BV1A:p1" : group.key]: 123 });
        return;
      }
      if (action === "outside-escape" || action === "dismiss") {
        if (action === "dismiss") click("inline-confirm-cancel");
        else api.handlePanelKeydown({ key: "Escape", target: {}, isTrusted: true, preventDefault() {}, stopPropagation() {} });
        await new Promise(setImmediate);
        assert.equal(api.state.inlineConfirm, null);
        assert.deepEqual(writes, []);
        assert.equal(api.state.subjectId, null);
        assert.equal(api.state.busy, false);
        return;
      }
      click("settings");
      assert.equal(api.state.inlineConfirm, prompt);
      if (action === "Escape") {
        const event = { key: "Escape", target: wrapper, isTrusted: true, preventDefault() {}, stopPropagation() { this.stopped = true; } };
        api.handlePanelKeydown(event);
        if (!event.stopped) listeners.keydown(event);
      } else if (action === "reset") {
        const reset = api.resetSettingsToDefaults();
        assert.equal(api.state.inlineConfirm.context, "settings");
        api.settleInlineConfirm(false);
        await reset;
      } else await api.closeSettings();
      await new Promise(setImmediate);
      assert.deepEqual(writes, []);
      assert.equal(api.state.subjectId, null);
      assert.equal(api.state.busy, false);
      if (action !== "reset") {
        assert.equal(api.state.settingsOpen, false);
        assert.equal(api.state.inlineConfirm, prompt);
      }
    });
  }

  test(label + ": a late binding must not replace an active settings confirmation or select only the current P", async () => {
    for (const mode of ["group", "collection", "direct"]) {
      const { api, requests, writes, bindingKey } = loadBindingSearch(file);
      const group = { key: "group", sourceSignature: "parts" };
      const trigger = { isConnected: true, focus() { api.restored = true; } };
      Object.assign(api, {
        SETTINGS_ID: "settings", document: { getElementById: () => ({}), activeElement: trigger },
        mountSettingsInlineConfirm() {}, removeSettingsInlineConfirm() {}, focusInlineConfirmButton() {},
        resetAutoWatchObservationState() {}, finishPanelLoad() {},
        buildCollectionRangeBindingProposal: async () => mode === "collection" ? { startConfirmed: true } : null,
        buildLongVideoRangeGroupBindingProposal: async () => mode === "group" ? group : null,
        getCurrentLongVideoRangeGroupContext: () => group, ensureCollectionBindingSourceCurrent() {},
        formatCollectionRangeBindingPrompt: () => "collection", formatLongVideoRangeGroupBindingPrompt: () => "group",
      });
      runInSandbox(["requestInlineConfirm", "settleInlineConfirm", "resetSubjectSessionState"]
        .map(name => extractFunction(readSource(file), name)).join("\n"), api);
      const search = api.searchSubjects({ keyword: "123" });
      api.state.settingsOpen = true;
      const settings = api.requestInlineConfirm({ context: "settings", message: "clear token" });
      const active = api.state.inlineConfirm;
      requests[0].resolve({ id: 123, name: "series" });
      await new Promise(setImmediate);
      assert.equal(api.state.inlineConfirm, active, mode);
      assert.ok(!api.restored, "the modal still owns focus");
      assert.equal(api.state.busy, false);
      const expected = mode === "direct" ? [{ [bindingKey]: 123 }] : [];
      assert.deepEqual(writes, expected);
      api.settleInlineConfirm(false);
      assert.equal(await settings, false);
      assert.equal(api.restored, true);
      await search;
      assert.deepEqual(writes, expected);
    }
  });

  test(label + ": choosing another candidate retires the old duration prompt while checking the new one", async () => {
    const harness = loadInteractiveBindingSearch(file);
    const { api, readinessRequests, writes } = harness;
    const click = installPanelClick(file, api);
    await startInteractiveSearch(harness, "prompt");
    click("bind", "202");
    assert.equal(api.state.longVideoBindingPrompt, null);
    readinessRequests[1].resolve({ action: "prompt", durationSeconds: 8100 });
    await new Promise(setImmediate);
    assert.equal(api.state.longVideoBindingPrompt.subjectId, 202);
    assert.equal(writes.length, 0);
  });

  test(label + ": replacing a search closes the obsolete binding confirmation before the next result", async () => {
    for (const proposal of ["collection", "group"]) {
      for (const action of ["search", "clear", "candidate"]) {
        const { api, requests, writes } = loadBindingSearch(file);
        const click = installPanelClick(file, api);
        const group = { key: "group", sourceSignature: "parts" };
        Object.assign(api, {
          buildCollectionRangeBindingProposal: async () => proposal === "collection" ? { startConfirmed: true } : null,
          buildLongVideoRangeGroupBindingProposal: async () => group,
          getCurrentLongVideoRangeGroupContext: () => group,
          ensureCollectionBindingSourceCurrent() {}, focusInlineConfirmButton() {},
          formatCollectionRangeBindingPrompt: () => "collection", formatLongVideoRangeGroupBindingPrompt: () => "group",
        });
        runInSandbox(["requestInlineConfirm", "settleInlineConfirm"].map(name => extractFunction(readSource(file), name)).join("\n"), api);
        api.state.subject = null;
        api.keyword = "123";
        const first = api.searchSubjects();
        requests[0].resolve({ id: 123, name: "old title" });
        await new Promise(setImmediate);
        assert.equal(api.state.inlineConfirm?.message, proposal);
        let next;
        if (action === "search") next = api.searchSubjects({ keyword: "new title" }).catch(api.showError);
        if (action === "clear") api.clearSearchResults();
        if (action === "candidate") {
          api.requestBindSubject = async id => { api.bound = id; };
          click("bind", "202");
          assert.equal(api.bound, 202);
        }
        assert.equal(api.state.inlineConfirm, null, proposal + "/" + action);
        await first;
        if (next) {
          requests[1].reject(new Error("new search failed"));
          await next;
          assert.equal(api.state.error, "new search failed");
          assert.equal(api.state.searchResults[0].id, 123, "the previous result is still selectable");
        }
        assert.equal(writes.length, 0, "dismissing a range prompt must not bind even the current part");
      }
    }
  });

  test(label + ": choosing a visible candidate supersedes an unfinished lookup", { timeout: 5000 }, async () => {
    for (const stage of ["lookup", "lookup-error", "cache", "title", "mapping"]) {
      const { api, requests, gate, entered, bindingKey, storage, writes } = loadBindingSearch(file, "collection-proposal");
      const click = installPanelClick(file, api);
      const bind = api.requestBindSubject;
      const selections = [];
      api.requestBindSubject = (...args) => {
        const pending = bind(...args);
        selections.push(pending);
        return pending;
      };
      api.state.searchResults = [{ id: 202, name: "visible candidate" }];
      api.keyword = stage === "title" ? "older search" : "123";
      const old = api.searchSubjects().catch(api.showError);
      const cached = deferred();
      if (stage === "cache") {
        const caching = deferred();
        api.rememberBindingSubject = async (subject, current) => {
          caching.resolve();
          await cached.promise;
          if (!current || current()) api.rememberedSubjects.push(subject.id);
        };
        requests[0].resolve({ id: 123, name: "old lookup" });
        await caching.promise;
      }
      const action = stage === "mapping" ? "edit-collection-mapping" : "bind";
      click(action, "202");
      await entered.promise;
      if (stage === "cache") cached.resolve();
      else if (stage === "lookup-error") requests[0].reject(new Error("old lookup failed"));
      else if (stage === "title") requests[0].resolve({ data: [{ id: 123 }] });
      else requests[0].resolve({ id: 123, name: "old lookup" });
      await new Promise(setImmediate);
      const candidate = api.state.searchResults[0]?.id;
      gate.resolve();
      await Promise.all([old, ...selections]);
      assert.equal(storage.bindings[bindingKey], stage === "mapping" ? 101 : 202, stage);
      assert.equal(candidate, 202, stage);
      assert.equal(writes.length, 1, stage);
      assert.deepEqual(api.rememberedSubjects, [], stage);
      assert.equal(api.state.error, "", stage);
    }
  });
}

test("search request isolation through lookup, prompts and real binding storage", { timeout: 15000 }, async () => {
  for (const file of [USERSCRIPT_PATH, EXTENSION_PATH]) {
    for (const rejectOld of [false, true]) {
      const { api, requests } = load(file);
      const old = api.searchSubjects();
      api.keyword = "B";
      const latest = api.searchSubjects();
      requests[1].resolve({ data: [{ id: 202 }] });
      await latest;
      const renders = api.renders;
      if (rejectOld) requests[0].reject(new Error("old request failed"));
      else requests[0].resolve({ data: [{ id: 101 }] });
      await old;
      assert.equal(api.state.searchResults[0].id, 202);
      assert.equal(api.renders, renders, "stale success/error must not render over the current result");
      assert.equal(api.state.error, "");
    }

    for (const change of [
      (a) => { a.state.pageKey = "B"; },
      (a) => { a.routeRefreshSeq += 1; },
      (a) => { a.location.href += "?p=2"; },
      (a) => { a.state.subjectId = 202; },
      (a) => { a.state.token = "token-b"; },
      (a) => { a.state.accountVersion += 2; }, // A → B → A, same token again
      (a) => a.clearSearchResults(),
    ]) {
      const { api, requests } = load(file);
      const old = api.searchSubjects();
      change(api);
      api.state.message = "current operation";
      api.state.busy = true;
      requests[0].resolve({ data: [{ id: 101 }] });
      await old;
      assert.equal(api.state.searchResults.length, 0);
      assert.equal(api.state.message, "current operation");
      assert.equal(api.state.busy, true);
    }

    const { api, requests } = load(file);
    const failed = api.searchSubjects();
    requests[0].reject(new Error("current request failed"));
    await assert.rejects(failed, /current request failed/);
    api.keyword = "123";
    await api.searchSubjects();
    assert.equal(api.bound, 123, "direct subject input retains binding behavior");
    api.bindSubjectFromDirectInput = async () => { api.state.subjectId = 123; throw new Error("binding load failed"); };
    await assert.rejects(api.searchSubjects(), /binding load failed/);

    for (const wrongSubject of [null, {}, { id: 202 }, { id: [123] }]) {
      const { api: direct, requests: directRequests } = loadDirectSearch(file);
      direct.keyword = "123";
      const task = direct.searchSubjects();
      directRequests[0].resolve(wrongSubject);
      await assert.rejects(task, /条目.*异常/);
      assert.deepEqual(direct.rememberedSubjects, []);
      assert.equal(direct.state.subjectId, 101);
      assert.equal(direct.bound, undefined);
    }

    // Use the real direct-ID reader with the real search wrapper. A newer text
    // search supersedes both successful and failed responses from an older ID.
    for (const rejectOld of [false, true]) {
      const { api: direct, requests: directRequests } = loadDirectSearch(file);
      direct.keyword = "123";
      const oldDirect = direct.searchSubjects().catch(direct.showError);
      direct.keyword = "new title";
      const latestText = direct.searchSubjects().catch(direct.showError);
      directRequests[1].resolve({ data: [{ id: 202 }] });
      await latestText;
      const latestMessage = direct.state.message;
      if (rejectOld) directRequests[0].reject(new Error("old direct lookup failed"));
      else directRequests[0].resolve({ id: 123, name: "old direct subject" });
      await oldDirect;
      assert.equal(direct.state.searchResults[0].id, 202, "a superseded direct lookup must not clear newer text results");
      assert.equal(direct.state.subjectId, 101);
      assert.equal(direct.state.subject, undefined);
      assert.equal(direct.bound, undefined);
      assert.equal(direct.state.message, latestMessage);
      assert.equal(direct.state.error, "", "a superseded direct lookup failure must not reach showError");
      assert.equal(direct.rememberedSubjects.length, 0);
    }

    // The direct lookup can also be superseded while its metadata write awaits
    // storage. Finishing that write must not resume binding or replace the view.
    for (const rejectStorage of [false, true]) {
      const { api: direct, requests: directRequests } = loadDirectSearch(file);
      const storageWrite = deferred();
      let remembering = false;
      direct.rememberBindingSubject = () => { remembering = true; return storageWrite.promise; };
      direct.keyword = "123";
      const oldDirect = direct.searchSubjects().catch(direct.showError);
      directRequests[0].resolve({ id: 123, name: "old direct subject" });
      await new Promise(setImmediate);
      assert.equal(remembering, true);
      direct.keyword = "new title";
      const latestText = direct.searchSubjects().catch(direct.showError);
      directRequests[1].resolve({ data: [{ id: 202 }] });
      await latestText;
      const latestMessage = direct.state.message;
      if (rejectStorage) storageWrite.reject(new Error("old metadata write failed"));
      else storageWrite.resolve();
      await oldDirect;
      assert.equal(direct.state.searchResults[0].id, 202);
      assert.equal(direct.state.subjectId, 101);
      assert.equal(direct.state.subject, undefined, "metadata storage must finish and context remain current before changing the subject");
      assert.equal(direct.bound, undefined);
      assert.equal(direct.state.message, latestMessage);
      assert.equal(direct.state.error, "");
    }

    // Direct-ID cancellation remains active inside the real requestBindSubject,
    // while video readiness is pending. No late branch may start a prompt,
    // duration-wait loop, auto-mode save or binding for the obsolete request.
    for (const cancellation of ["search", "token"]) {
      for (const action of ["prompt", "wait", "auto", "bind", "error"]) {
        const { api: direct, requests: directRequests, readiness } = loadReadinessSearch(file);
        direct.keyword = "123";
        const oldDirect = direct.searchSubjects().catch(direct.showError);
        directRequests[0].resolve({ id: 123, name: "old direct subject" });
        await new Promise(setImmediate);
        assert.equal(direct.readinessStarted, true);
        await supersedeDirectSearch(direct, directRequests, cancellation);
        const message = direct.state.message;
        if (action === "error") readiness.reject(new Error("old readiness failed"));
        else readiness.resolve({ action, durationSeconds: 7200 });
        await oldDirect;
        assert.deepEqual(direct.bindingActions, []);
        assert.equal(direct.bound, undefined);
        assert.equal(direct.state.subjectId, 101);
        assert.equal(direct.state.subject.id, 101, "a cancelled direct lookup cannot replace the still-bound subject metadata");
        assert.equal(direct.state.message, message);
        assert.equal(direct.state.error, "");
        if (cancellation === "search") assert.equal(direct.state.searchResults[0].id, 202);
      }

      // If cancellation happens after automatic mode persistence starts, its
      // completion (or failure) must not resume binding or report a stale error.
      for (const rejectModeSave of [false, true]) {
        const { api: direct, requests: directRequests, readiness } = loadReadinessSearch(file);
        const modeSave = deferred();
        direct.setLongVideoEpisodeModeDecision = () => {
          direct.bindingActions.push("save-auto");
          return modeSave.promise;
        };
        direct.keyword = "123";
        const oldDirect = direct.searchSubjects().catch(direct.showError);
        directRequests[0].resolve({ id: 123, name: "old direct subject" });
        readiness.resolve({ action: "auto" });
        await new Promise(setImmediate);
        assert.deepEqual(direct.bindingActions, ["save-auto"]);
        await supersedeDirectSearch(direct, directRequests, cancellation);
        const message = direct.state.message;
        if (rejectModeSave) modeSave.reject(new Error("old auto-mode save failed"));
        else modeSave.resolve();
        await oldDirect;
        assert.deepEqual(direct.bindingActions, ["save-auto"]);
        assert.equal(direct.bound, undefined);
        assert.equal(direct.state.subjectId, 101);
        assert.equal(direct.state.message, message);
        assert.equal(direct.state.error, "");
      }
    }

    for (const failureStage of ["readiness", "auto-save", "bind"]) {
      const { api: direct, requests: directRequests, readiness } = loadReadinessSearch(file);
      if (failureStage === "auto-save") {
        direct.setLongVideoEpisodeModeDecision = async () => { throw new Error("current auto-save failed"); };
      }
      if (failureStage === "bind") {
        direct.bindSubject = async (id) => { direct.state.subjectId = id; throw new Error("current bind failed"); };
      }
      direct.keyword = "123";
      const failure = assert.rejects(direct.searchSubjects(), new RegExp(`current ${failureStage} failed`));
      directRequests[0].resolve({ id: 123, name: "current direct subject" });
      if (failureStage === "readiness") readiness.reject(new Error("current readiness failed"));
      else readiness.resolve({ action: failureStage === "auto-save" ? "auto" : "bind" });
      await failure;
    }

    // Continue through the real bindSubject and the real storage transaction.
    // A cancellation guard only in requestBindSubject cannot protect its nested
    // proposal awaits or a lock held by another tab.
    for (const stage of ["collection-proposal", "range-proposal", "lock", ...(file === EXTENSION_PATH ? ["storage-read"] : [])]) {
      for (const cancellation of ["success", "search", "clear", "token", "account-restored", "route"]) {
        const { api: direct, requests: directRequests, entered, gate, storage, writes, bindingKey } = loadBindingSearch(file, stage);
        direct.keyword = "123";
        const oldDirect = direct.searchSubjects().catch(direct.showError);
        directRequests[0].resolve({ id: 123, name: "old direct subject" });
        await entered.promise;
        if (cancellation === "search") await supersedeDirectSearch(direct, directRequests, "search");
        if (cancellation === "clear") direct.clearSearchResults();
        if (cancellation === "token") direct.state.token = "token-b";
        if (cancellation === "account-restored") direct.state.accountVersion += 2;
        if (cancellation === "route") {
          direct.routeRefreshSeq += 1;
          direct.location.href += "?p=2";
          direct.state.pageKey = "B";
          direct.state.subjectId = 202;
        }
        if (cancellation !== "success") direct.state.message = "latest operation";
        const message = direct.state.message;
        gate.resolve();
        await oldDirect;
        if (cancellation === "success") {
          assert.equal(storage.bindings[bindingKey], 123, `${stage}: current direct input must still persist its binding`);
          assert.equal(direct.state.subjectId, 123);
          assert.equal(direct.state.subject.id, 123);
          assert.equal(writes.length, 1);
        } else {
          assert.equal(storage.bindings[bindingKey], 101, `${stage}/${cancellation}: expired direct input cannot persist a binding`);
          assert.equal(writes.length, 0);
          assert.equal(direct.state.subjectId, cancellation === "route" ? 202 : 101);
          if (cancellation !== "route") assert.equal(direct.state.subject.id, 101);
          assert.equal(direct.state.message, message);
          assert.equal(direct.state.error, "");
          if (cancellation === "search") assert.equal(direct.state.searchResults[0].id, 202);
          if (cancellation === "clear") assert.equal(direct.state.searchResults.length, 0);
        }
      }
    }

    for (const cancellation of ["success", "search", "token"]) {
      for (const rejectModeSave of [false, true]) {
        const harness = loadInteractiveBindingSearch(file);
        const { api: direct, modeGate, modeEntered, storage, bindingKey } = harness;
        await startInteractiveSearch(harness, "prompt");
        const confirm = direct.resolveLongVideoBindingPrompt(true).catch(direct.showError);
        await modeEntered.promise;
        if (cancellation !== "success") await supersedeDirectSearch(direct, harness.requests, cancellation);
        const message = direct.state.message;
        if (rejectModeSave) modeGate.reject(new Error("mode save failed"));
        else modeGate.resolve();
        await confirm;
        const committed = cancellation === "success" && !rejectModeSave;
        assert.equal(storage.bindings[bindingKey], committed ? 123 : 101);
        assert.equal(direct.state.subjectId, committed ? 123 : 101);
        assert.equal(direct.state.subject.id, committed ? 123 : 101);
        if (cancellation !== "success") {
          assert.equal(direct.state.message, message);
          assert.equal(direct.state.error, "", "an expired prompt's mode-save failure cannot overwrite the newer UI");
        } else if (rejectModeSave) assert.match(direct.state.error, /mode save failed/);
      }
    }

    for (const action of ["bind", "auto"]) {
      const harness = loadInteractiveBindingSearch(file, action === "bind" ? "lock" : "none");
      const { api: direct, readinessRequests, modeEntered, modeGate, entered, gate, storage, bindingKey } = harness;
      await startInteractiveSearch(harness, "wait");
      assert.equal(readinessRequests.length, 2);
      readinessRequests[1].resolve({ action });
      await (action === "auto" ? modeEntered.promise : entered.promise);
      await supersedeDirectSearch(direct, harness.requests, "search");
      if (action === "auto") modeGate.resolve();
      else gate.resolve();
      await new Promise(setImmediate);
      assert.equal(storage.bindings[bindingKey], 101, `wait→${action} keeps the original request predicate through persistence`);
      assert.equal(direct.state.subject.id, 101);
      assert.equal(direct.state.searchResults[0].id, 202);
      assert.equal(direct.state.error, "");
    }

    const waiting = loadInteractiveBindingSearch(file);
    await startInteractiveSearch(waiting, "wait");
    waiting.api.clock = 9000;
    waiting.readinessRequests[1].resolve({ action: "wait" });
    await new Promise(setImmediate);
    assert.equal(waiting.api.state.longVideoBindingPrompt.phase, "timeout");
    const originalPredicate = waiting.api.state.longVideoBindingPrompt.isCurrentRequest;
    waiting.api.retryLongVideoBindingWait();
    assert.equal(waiting.api.state.longVideoBindingPrompt.isCurrentRequest, originalPredicate, "timeout and retry retain the original search identity");
    assert.equal(waiting.readinessRequests.length, 3);
    await supersedeDirectSearch(waiting.api, waiting.requests, "search");
    waiting.readinessRequests[2].reject(new Error("old retry failed"));
    await new Promise(setImmediate);
    assert.equal(waiting.storage.bindings[waiting.bindingKey], 101);
    assert.equal(waiting.api.state.subject.id, 101);
    assert.equal(waiting.api.state.searchResults[0].id, 202);
    assert.equal(waiting.api.state.error, "", "a cancelled wait poll cannot surface its late failure");

    for (const cancellation of ["token", "account-restored", "clear"]) {
      const harness = loadBindingSearch(file, "collection-proposal");
      const { api: direct, entered, gate, storage, bindingKey } = harness;
      direct.state.searchResults = [{ id: 123, name: "clicked candidate" }];
      const click = direct.requestBindSubject(123).catch(direct.showError);
      await entered.promise;
      if (cancellation === "token") direct.state.token = "token-b";
      else if (cancellation === "account-restored") direct.state.accountVersion += 2;
      else direct.clearSearchResults();
      gate.resolve();
      await click;
      assert.equal(storage.bindings[bindingKey], 101, "candidate-button calls without an explicit predicate also capture their request/account context");
      assert.equal(direct.state.subject.id, 101);
      assert.equal(direct.state.error, "");
    }

    for (const mode of ["auto-identify", "prompt-identify"]) {
      const harness = loadInteractiveBindingSearch(file);
      const { api: direct, modeEntered, modeGate, writes } = harness;
      const context = direct.captureRouteContext();
      if (mode === "prompt-identify") direct.showLongVideoBindingPrompt(101, context, { mode: "identify" });
      const identify = mode === "auto-identify"
        ? direct.applyLongVideoAutoAccept(101, context, "identify")
        : direct.resolveLongVideoBindingPrompt(true);
      await modeEntered.promise;
      direct.state.subjectId = 202;
      direct.state.subject = { id: 202, name: "new binding" };
      direct.state.message = "new binding";
      modeGate.resolve();
      await identify;
      assert.equal(writes.length, 0, "expired identify mode cannot fall through into binding its old subject");
      assert.equal(direct.state.subject.id, 202);
      assert.equal(direct.state.subjectId, 202);
      assert.equal(direct.state.message, "new binding");
    }

    const sameSubject = loadBindingSearch(file, "none");
    sameSubject.api.keyword = "101";
    sameSubject.api.parseBangumiSubjectId = () => 101;
    const sameBinding = sameSubject.api.searchSubjects();
    sameSubject.requests[0].resolve({ id: 101, name: "same subject refreshed" });
    await sameBinding;
    assert.equal(sameSubject.storage.bindings[sameSubject.bindingKey], 101);
    assert.equal(sameSubject.api.state.subject.id, 101);
    assert.equal(sameSubject.api.state.subject.name, "same subject refreshed");

    for (const restoredAccount of [false, true]) {
      const { api: direct, bundleGate, bundleEntered } = loadSharedBundleSearch(file);
      direct.keyword = "123";
      const binding = direct.searchSubjects().catch(direct.showError);
      await bundleEntered.promise;
      if (restoredAccount) {
        direct.state.accountVersion += 2;
        direct.state.busy = false;
      }
      bundleGate.reject(new Error("new subject failed"));
      await binding;
      assert.equal(direct.state.subjectId, 123);
      assert.equal(direct.state.error, restoredAccount ? "" : "new subject failed",
        "rebinding can only surface errors from the current account session");
      assert.equal(direct.state.busy, false);
    }

    // Keep the actual shared bundle loader in the direct-ID flow: a new
    // same-ID consumer owns completion/error UI, whereas a newer text search
    // does not subscribe to (or get overwritten by) the old subject's load.
    for (const latestKind of ["same-id", "text"]) {
      for (const rejectBundle of [false, true]) {
        const harness = loadSharedBundleSearch(file);
        const { api: direct, bundleGate, bundleEntered } = harness;
        direct.keyword = "123";
        const old = direct.searchSubjects().catch(direct.showError);
        await bundleEntered.promise;
        direct.keyword = latestKind === "same-id" ? "123" : "new title";
        const latest = direct.searchSubjects().catch(direct.showError);
        await new Promise(setImmediate);
        assert.equal(direct.subjectBundleRequests.size, 1);
        assert.equal(harness.subjectReads(), latestKind === "same-id" ? 3 : 2, "a same-ID consumer must reuse the pending bundle, not start a fourth subject GET");
        const message = direct.state.message;
        if (rejectBundle) bundleGate.reject(new Error("shared bundle failed"));
        else bundleGate.resolve();
        await Promise.all([old, latest]);
        assert.equal(direct.subjectBundleRequests.size, 0);
        assert.equal(direct.state.busy, false, "a completed shared load cannot leave the latest same-ID binding busy forever");
        assert.equal(direct.state.busyOwner, null);
        assert.equal(direct.state.subjectId, 123);
        assert.equal(direct.state.subject.id, 123);
        if (latestKind === "same-id") {
          assert.equal(direct.state.error, rejectBundle ? "shared bundle failed" : "");
          if (!rejectBundle) assert.equal(direct.state.message, "已同步 Bangumi 数据。");
        } else {
          assert.equal(direct.state.searchResults[0].id, 202);
          assert.equal(direct.state.message, message);
          assert.equal(direct.state.error, "", "an unsubscribed text search cannot receive an old bundle's error");
        }
      }
    }
  }
  for (const name of ["searchSubjects", "clearSearchResults"]) {
    assert.equal(extractFunction(readSource(USERSCRIPT_PATH), name, { async: name === "searchSubjects" }),
      extractFunction(readSource(EXTENSION_PATH), name, { async: name === "searchSubjects" }));
  }
  console.log("search request isolation tests passed");
});

function partBindingHarness(file) {
  const harness = loadInteractiveBindingSearch(file);
  const { api } = harness;
  const source = readSource(file);
  const part = { bvid: "BV1A", partNo: 1, partCount: 2, title: "S1", seasonNo: 1 };
  const move = () => Object.assign(part, { partNo: 2, title: "S2", seasonNo: 2 });
  api.location.pathname = "/video/BV1A";
  api.STORAGE.longVideoEpisodeModes = "modes";
  Object.assign(api, {
    getCurrentVideoPartContext: () => part,
    isVideoCollectionSelectionAheadOfRoute: () => false,
    resetAutoWatchObservationState() {},
    getBindingKeysForCurrentPage: () => ["bili:BV1A:p" + part.partNo],
  });
  const names = ["getLongVideoDecisionKey", "getCurrentLongVideoPartBindingKey", "getLongVideoLegacyDecisionKey", "setLongVideoEpisodeModeDecision",
    "updateLongVideoMap", "normalizeStoredMap", "initialBoolean", "isInitialRecord", "showError"];
  runInSandbox(names.map(name => extractFunction(source, name, {
    async: source.includes("  async function " + name + "("),
  })).join("\n"), api);
  return { ...harness, part, move };
}

for (const [platform, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  test(platform + ": same-URL part changes invalidate long-video choices before or inside storage", async () => {
    for (const stage of ["confirm", "title", "route-ahead", "lock", "auto-lock", "replaced", "known-late", "known-at-lock"]) {
      const harness = partBindingHarness(file);
      const { api, part, move, writes, storage } = harness;
      if (stage.startsWith("known-")) Object.assign(part, { title: "", seasonNo: null });
      if (["lock", "auto-lock", "replaced", "known-at-lock"].includes(stage)) {
        const read = api.readJsonValueFresh;
        api.readJsonValueFresh = async (key, fallback) => {
          if (key === "modes") {
            if (stage === "replaced") api.clearLongVideoBindingPrompt();
            else if (stage === "known-at-lock") Object.assign(part, { title: "S1", seasonNo: 1 });
            else move();
          }
          return read(key, fallback);
        };
      }
      if (stage === "auto-lock") {
        const task = api.requestBindSubject(123);
        harness.readinessRequests[0].resolve({ action: "auto" });
        await task;
      } else {
        await startInteractiveSearch(harness, "prompt");
        if (stage === "confirm") move();
        if (stage === "title") part.title = "S1 13-24";
        if (stage === "route-ahead") api.isVideoCollectionSelectionAheadOfRoute = () => true;
        if (stage === "known-late") Object.assign(part, { title: "S1", seasonNo: 1 });
        await api.resolveLongVideoBindingPrompt(true);
      }
      if (stage.startsWith("known-")) {
        assert.equal(storage.modes["bvid:BV1A:p1"], true, "missing metadata may arrive for the same part");
        assert.equal(storage.bindings["bili:BV1A:p1"], 123);
      } else {
        assert.deepEqual(writes, [], stage);
        assert.equal(api.state.subjectId, 101, stage);
      }
      assert.ok(!api.state.longVideoBindingPrompt, stage);
    }
  });

  test(platform + ": a same-URL part switch expires direct lookup, classification, waiting and retry", async () => {
    for (const stage of ["lookup", "classify", "poll", "retry"]) {
      const harness = partBindingHarness(file);
      const { api, requests, readinessRequests, move, writes } = harness;
      if (stage === "lookup" || stage === "classify") {
        api.keyword = "123";
        const task = api.searchSubjects().catch(api.showError);
        if (stage === "lookup") move();
        requests[0].resolve({ id: 123, name: "direct candidate" });
        await new Promise(setImmediate);
        if (stage === "classify") move();
        readinessRequests[0]?.resolve({ action: "auto" });
        await task;
        assert.equal(api.state.busy, false, "the expired lookup must release its busy state");
      } else {
        await startInteractiveSearch(harness, "wait");
        if (stage === "poll") move();
        else api.clock = 9000;
        readinessRequests[1].resolve({ action: stage === "poll" ? "prompt" : "wait" });
        await new Promise(setImmediate);
        if (stage === "retry") {
          assert.equal(api.state.longVideoBindingPrompt.phase, "timeout");
          move();
          api.retryLongVideoBindingWait();
          assert.equal(readinessRequests.length, 2);
        }
      }
      assert.deepEqual(writes, [], stage);
      assert.equal(api.state.subjectId, 101, stage);
      assert.ok(!api.state.longVideoBindingPrompt, stage);
    }
  });
}
