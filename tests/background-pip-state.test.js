"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { repoRoot, EXTENSION_PATH, extractFunction, readSource, runInSandbox } = require("./_source");

const backgroundSource = fs.readFileSync(path.join(repoRoot, "extension", "background.js"), "utf8");
const pipTab = { id: 1, url: "https://www.bilibili.com/video/BV1234567890", active: false, lastAccessed: 20 };
const recentTab = { id: 2, url: "https://www.bilibili.com/video/BV2234567890", active: false, lastAccessed: 10 };

function createBackground(initialState = { lastActiveBilibiliTabId: recentTab.id }, respond = () => ({ ok: true })) {
  let storedState = { ...initialState };
  let failNextRead = false;
  const sentTargets = [];
  const tabs = [{ ...pipTab }, { ...recentTab }];
  let onCommand;
  const event = () => ({ addListener() {} });
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const storage = {
    get(key, callback) {
      if (failNextRead) {
        failNextRead = false;
        throw new Error("storage unavailable");
      }
      const snapshot = clone(storedState);
      queueMicrotask(() => callback({ [key]: snapshot }));
    },
    set(items, callback) {
      const nextState = clone(Object.values(items)[0]);
      queueMicrotask(() => {
        storedState = nextState;
        callback();
      });
    },
  };
  const sandbox = {
    URL,
    chrome: {
      runtime: { onMessage: event(), onInstalled: event(), onStartup: event() },
      commands: { onCommand: { addListener(listener) { onCommand = listener; } } },
      storage: { session: storage, local: storage },
      tabs: {
        onActivated: event(),
        onUpdated: event(),
        onRemoved: event(),
        query(query, callback) {
          queueMicrotask(() => callback(query.active
            ? [tabs.find(tab => tab.active) || { id: 3, url: "https://example.org/", active: true }]
            : tabs.slice()));
        },
        get(id, callback) {
          queueMicrotask(() => callback(tabs.find(tab => tab.id === id)));
        },
        sendMessage(id, message, callback) {
          sentTargets.push(id);
          queueMicrotask(() => callback(respond(id, message)));
        },
      },
      windows: { WINDOW_ID_NONE: -1, onFocusChanged: event() },
    },
  };
  assert.match(backgroundSource, /\}\)\(\);\s*$/);
  vm.createContext(sandbox);
  // Evaluate the whole worker so queue initialization and event registration use
  // the production order, including the state restored after a worker restart.
  vm.runInContext(backgroundSource.replace(/\}\)\(\);\s*$/, `
    globalThis.api = { recordBilibiliTab, executeSkipCommand };
  })();`), sandbox);
  return {
    ...sandbox.api,
    sentTargets,
    tabs,
    command(tab) {
      onCommand("skip-oped", { ...tab });
      return new Promise(setImmediate);
    },
    getState: () => storedState,
    failNextRead: () => { failNextRead = true; },
  };
}

test("a shortcut from a video stays on its source tab after focus moves", async () => {
  const worker = createBackground();
  const pending = worker.command({ ...pipTab, active: true, url: pipTab.url + "/?p=1&spm_id_from=a" });
  worker.tabs[0].url += "?vd_source=b";
  worker.tabs[1].active = true;
  await pending;
  assert.deepEqual(worker.sentTargets, [pipTab.id]);

  await worker.command({ id: 3, url: "https://example.org/" });
  assert.deepEqual(worker.sentTargets, [pipTab.id, recentTab.id]);
});

test("a shortcut outside a video keeps a live PiP target if another video gains focus", async () => {
  const command = extractFunction(readSource(EXTENSION_PATH), "executeExtensionOpedSkipCommand");
  for (const mode of ["pip", "disabled", "left", "unready", "pending", "discarded", "none", "video source", "unknown source"]) {
    const pip = { currentTime: 10, duration: 300, paused: true };
    const main = { currentTime: 20, duration: 300 };
    const page = runInSandbox(command, {
      location: new URL(pipTab.url), state: {}, document: { pictureInPictureElement: pip },
      getCurrentPartNoFromUrl: () => 1, shouldShowOpedSkipButton: () => mode !== "disabled",
      getOpedSkipConfig: () => ({ seconds: 85 }), notifyExtensionPageState() {},
      getActiveVideoElement: () => mode === "unready" ? main : page.document.pictureInPictureElement || main,
      skipOpedForActiveVideo(video) { video.currentTime += 85; },
    });
    const worker = createBackground({
      lastActiveBilibiliTabId: recentTab.id,
      lastPiPTabId: mode === "none" ? null : pipTab.id,
    }, (id, message) => id === pipTab.id ? page.executeExtensionOpedSkipCommand(message.selection) : { ok: true });
    if (mode === "pending") worker.tabs[0].pendingUrl = recentTab.url;
    if (mode === "discarded") worker.tabs[0].discarded = true;
    const source = mode === "video source" ? recentTab : { id: 3, url: "https://example.org/" };
    const pending = mode === "unknown source" ? worker.executeSkipCommand() : worker.command(source);
    worker.tabs[1].active = true;
    if (mode === "left" || mode === "none") page.document.pictureInPictureElement = null;
    await pending;
    const targets = ["left", "unready"].includes(mode) ? [1, 2] : ["pip", "disabled"].includes(mode) ? [1] : [2];
    assert.deepEqual(worker.sentTargets, targets, mode);
    assert.equal(pip.currentTime, mode === "pip" ? 95 : 10, mode);
    assert.equal(main.currentTime, 20, "a stale PiP hint cannot select the ordinary player in the same tab");
  }
});

test("a shortcut cannot follow a changed or closed source tab to another video", async () => {
  for (const change of [
    { url: pipTab.url + "?p=2" }, { url: recentTab.url }, { url: "https://example.org/" },
    { pendingUrl: recentTab.url }, { discarded: true }, null,
  ]) {
    const worker = createBackground();
    const pending = worker.command({ ...pipTab, active: true });
    if (change) Object.assign(worker.tabs[0], change);
    else worker.tabs.shift();
    await pending;
    assert.deepEqual(worker.sentTargets, [], JSON.stringify(change));
  }
});

test("the receiving page rechecks the playback selection when a shortcut arrives", async () => {
  const source = readSource(EXTENSION_PATH);
  const functions = ["bindExtensionBridge", "executeExtensionOpedSkipCommand", "getCurrentPartNoFromUrl"]
    .map(name => extractFunction(source, name)).join("\n");
  const episode = "https://www.bilibili.com/bangumi/play/ep123";
  for (const [from, to, shouldSkip] of [
    [pipTab.url, pipTab.url + "?p=2", false],
    [pipTab.url, recentTab.url, false],
    [episode, episode + "4", false],
    [episode, episode + "/?spm_id_from=test", true],
    [pipTab.url + "?p=2", pipTab.url + "/?p=2&vd_source=test", true],
  ]) {
    let receive, reply;
    const video = { currentTime: 10, duration: 300 };
    const page = runInSandbox(functions, {
      URL, location: new URL(to), state: {}, isExtensionRuntimeAvailable: () => true,
      chrome: { runtime: { onMessage: { addListener(listener) { receive = listener; } } } },
      window: { addEventListener() {} }, document: { addEventListener() {}, querySelectorAll: () => [] },
      MutationObserver: class { observe() {} }, notifyExtensionPageState() {},
      shouldShowOpedSkipButton: () => true, getOpedSkipConfig: () => ({ seconds: 85 }),
      getActiveVideoElement: () => video, skipOpedForActiveVideo(target) { target.currentTime += 85; },
    });
    page.bindExtensionBridge();
    const worker = createBackground({}, (_id, message) => {
      receive(message, {}, response => { reply = response; });
      return reply;
    });
    worker.tabs[0].url = from;
    await worker.command(worker.tabs[0]);
    assert.deepEqual(worker.sentTargets, [pipTab.id]);
    assert.equal(reply.reason, shouldSkip ? "skipped" : "switching", to);
    assert.equal(reply.handled, true);
    assert.equal(video.currentTime, shouldSkip ? 95 : 10, to);
  }
});

test("a shortcut during video bootstrap cannot fall through to another player", async () => {
  const source = readSource(EXTENSION_PATH);
  const functions = ["bootstrapConnector", "bindExtensionBridge"].map(name => extractFunction(source, name)).join("\n");
  const receivers = new Set(), bridge = Promise.withResolvers();
  const video = { tagName: "VIDEO", readyState: 1, isConnected: true, addEventListener() {} };
  let loaded, skips = 0;
  const page = runInSandbox(functions, {
    location: new URL(pipTab.url), isExtensionRuntimeAvailable: () => true,
    chrome: { runtime: { onMessage: {
      addListener: fn => receivers.add(fn), removeListener: fn => receivers.delete(fn),
    } } },
    window: { addEventListener() {} }, document: { addEventListener() {}, querySelectorAll: () => [video] },
    MutationObserver: class { observe() {} }, notifyExtensionPageState() {},
    preloadChromeStorage(_keys, done) { loaded = done; }, bindStorageMirrorUpdates() {},
    preloadBridgedInitialState: () => bridge.promise,
    runUserscriptConnector() { page.bindExtensionBridge(); },
    executeExtensionOpedSkipCommand() { skips++; return { ok: false, handled: true, reason: "disabled" }; },
  });
  function dispatch(message) {
    let reply;
    for (const receive of receivers) receive(message, {}, value => { reply = value; });
    return reply;
  }
  const worker = createBackground({ lastActiveBilibiliTabId: pipTab.id }, (id, message) =>
    id === pipTab.id ? dispatch(message) : { ok: true });
  page.bootstrapConnector();
  assert.equal(dispatch({ type: "biligumi-delete-bridge-closed" }), undefined);
  assert.equal((await worker.executeSkipCommand()).reason, "switching");
  assert.deepEqual(worker.sentTargets, [pipTab.id]);
  loaded(true);
  assert.equal((await worker.executeSkipCommand()).reason, "switching");
  assert.equal(skips, 0);
  video.readyState = 0;
  assert.equal((await worker.executeSkipCommand()).ok, true, "no ready player still permits fallback");
  video.readyState = 1;
  await worker.recordBilibiliTab(pipTab, { pip: true });
  worker.tabs[1].active = true;
  const outside = { id: 3, url: "https://example.org/" };
  assert.equal((await worker.executeSkipCommand(outside)).ok, true, "a stale PiP hint cannot block the focused video");
  page.document.pictureInPictureElement = video;
  assert.equal((await worker.executeSkipCommand(outside)).reason, "switching");
  bridge.resolve();
  await new Promise(setImmediate);
  assert.equal(receivers.size, 1);
  assert.equal((await worker.executeSkipCommand(outside)).reason, "disabled");
  assert.equal(skips, 1);
});

test("concurrent tab updates preserve PiP and an immediate command waits for them", async () => {
  const worker = createBackground();
  const entering = worker.recordBilibiliTab(pipTab, { pip: true, reason: "enterpictureinpicture" });
  const updating = worker.recordBilibiliTab(recentTab, { reason: "tab-updated" });
  const command = worker.executeSkipCommand();
  await Promise.all([entering, updating, command]);

  assert.equal(worker.getState().lastPiPTabId, pipTab.id);
  assert.equal(worker.getState().lastBilibiliTabId, recentTab.id);
  assert.deepEqual(worker.sentTargets, [pipTab.id]);
});

test("queued leave-PiP event clears PiP without a later tab update resurrecting it", async () => {
  const worker = createBackground();
  await Promise.all([
    worker.recordBilibiliTab(pipTab, { pip: true, reason: "enterpictureinpicture" }),
    worker.recordBilibiliTab(pipTab, { pip: false, reason: "leavepictureinpicture" }),
    worker.recordBilibiliTab(recentTab, { reason: "tab-updated" }),
  ]);
  await worker.executeSkipCommand();

  assert.equal(worker.getState().lastPiPTabId, null);
  assert.equal(worker.getState().lastPiPAt, undefined);
  assert.deepEqual(worker.sentTargets, [recentTab.id]);
});

test("a failed queued update does not prevent the next update or command", async () => {
  const worker = createBackground();
  worker.failNextRead();
  const failed = assert.rejects(
    worker.recordBilibiliTab(recentTab, { reason: "tab-updated" }),
    /storage unavailable/,
  );
  const next = worker.recordBilibiliTab(pipTab, { pip: true, reason: "enterpictureinpicture" });
  await Promise.all([failed, next, worker.executeSkipCommand()]);

  assert.equal(worker.getState().lastPiPTabId, pipTab.id);
  assert.deepEqual(worker.sentTargets, [pipTab.id]);
});

test("a newly initialized worker selects the persisted PiP tab", async () => {
  const worker = createBackground({ lastPiPTabId: pipTab.id, lastActiveBilibiliTabId: recentTab.id });
  await worker.executeSkipCommand();
  assert.deepEqual(worker.sentTargets, [pipTab.id]);
});

test("a failed command-time storage read still tries live tabs, then resumes using the stored priority", async () => {
  const worker = createBackground({ lastActiveBilibiliTabId: recentTab.id });
  worker.failNextRead();
  assert.equal((await worker.executeSkipCommand()).ok, true);
  assert.equal((await worker.executeSkipCommand()).ok, true);
  assert.deepEqual(worker.sentTargets, [pipTab.id, recentTab.id]);
});

test("an explicit refusal stops skip-command delivery to other videos", async () => {
  for (const reply of [
    { ok: false, handled: true, reason: "disabled" },
    { ok: false, reason: "unchanged" }, { ok: false, reason: "error" },
  ]) {
    const worker = createBackground({ lastActiveBilibiliTabId: recentTab.id }, (id) =>
      id === recentTab.id ? reply : { ok: true });
    const result = await worker.executeSkipCommand();
    assert.equal(result.reason, reply.reason);
    assert.deepEqual(worker.sentTargets, [recentTab.id]);
  }
});

test("only a command without a video source can fall back if a player or receiver is missing", async () => {
  for (const response of [undefined, { ok: false, reason: "no-video" }]) {
    const worker = createBackground({ lastActiveBilibiliTabId: recentTab.id }, (id) =>
      id === recentTab.id ? response : { ok: true });
    assert.equal((await worker.executeSkipCommand()).ok, true);
    assert.deepEqual(worker.sentTargets, [recentTab.id, pipTab.id]);
    await worker.command(recentTab);
    assert.deepEqual(worker.sentTargets, [recentTab.id, pipTab.id, recentTab.id]);
  }
});
