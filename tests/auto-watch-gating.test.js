"use strict";

// Auto-watch gating state machine tests.
// All production code under test is extracted from the installed scripts; the
// extraction helpers fail loudly when an anchor disappears, so these tests can
// never silently degrade into testing stale hand-copied logic.

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  USERSCRIPT_PATH,
  EXTENSION_PATH,
  readSource,
  extractFunction,
  extractConstants,
  runInSandbox,
} = require("./_source");

const userscriptSource = readSource(USERSCRIPT_PATH);
const extensionSource = readSource(EXTENSION_PATH);

const GATING_CONSTANTS = extractConstants(userscriptSource, [
  "AUTO_WATCH_TIMEUPDATE_MIN_INTERVAL_MS",
  "AUTO_WATCH_FAILURE_COOLDOWN_BASE_MS",
  "AUTO_WATCH_MAX_FAILURE_ROUNDS",
  "AUTO_WATCH_FAILURE_RECORD_MAX_KEYS",
  "AUTO_WATCH_RATE_LIMIT_DEFAULT_SECONDS",
  "AUTO_WATCH_RATE_LIMIT_MAX_SECONDS",
  "AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS",
]);

// ---------------------------------------------------------------------------
// Anti-drift: the gating code must stay byte-identical between the two builds.
// ---------------------------------------------------------------------------

const GATING_FUNCTIONS = [
  ["captureCollectionOperationContext"],
  ["isCollectionOperationContextCurrent"],
  ["captureRouteContext"],
  ["isRouteContextCurrent"],
  ["skipOpedForActiveVideo"],
  ["extractApiError"],
  ["tryParseJson"],
  ["isOfficialBangumiPage"],
  ["bindAutoWatchProgressEvents"],
  ["getActiveVideoElement"],
  ["inferLongVideoEpisode"],
  ["cancelPendingAutoWatch"],
  ["isSameAutoWatchTimeline"],
  ["observeLongVideoAutoWatch"],
  ["getCollectionWriteState"],
  ["getPendingEpisodeProgress"],
  ["expireEpisodeAcknowledgements"],
  ["confirmEpisodeProgress"],
  ["checkAutoWatchProgress", { async: true }],
  ["getAutoWatchProgressSample"],
  ["getAutoWatchFailureRecord"],
  ["writeAutoWatchFailureRecord"],
  ["clearAutoWatchFailureRecord"],
  ["handleAutoWatchSyncFailure"],
  ["showAutoWatchSyncNotice"],
  ["isRetryableApiError"],
  ["makeApiError"],
  ["parseRetryAfterSeconds"],
  ["handleAutoWatchSeekEnd"],
  ["isNaturalAutoWatchTimeAdvance"],
  ["updateAutoWatchJumpState"],
  ["resetAutoWatchObservationState"],
  ["isSupportedWatchPage"],
];
for (const [name, options] of GATING_FUNCTIONS) {
  const userscriptBlock = extractFunction(userscriptSource, name, options);
  const extensionBlock = extractFunction(extensionSource, name, options);
  assert.equal(extensionBlock, userscriptBlock, `${name} must stay identical between userscript and extension`);
}

// handleAutoWatchSeekEnd must carry its own long-video guard; it must not rely
// on checkAutoWatchProgress happening to match a shared regex.
const seekFunctionSource = extractFunction(userscriptSource, "handleAutoWatchSeekEnd");
assert.match(
  seekFunctionSource,
  /getLongVideoEpisodeModeDecision\(\) === true && \(!longVideoGuess \|\| !longVideoGuess\.active \|\| !longVideoGuess\.episode \|\| !longVideoGuess\.autoMarkSafe\)\) return;/,
  "handleAutoWatchSeekEnd needs its own confirmed-long-video guard",
);
const checkFunctionSource = extractFunction(userscriptSource, "checkAutoWatchProgress", { async: true });
assert.ok(!checkFunctionSource.includes("autoWatchSeekStartTime = null"), "check and seek concerns must stay separated");

// Token changes must release the auth gate in both builds (source-level guard).
assert.ok(
  extractFunction(userscriptSource, "clearSavedAccessToken", { async: true }).includes('setAccessTokenState("")'),
  "userscript token clear must release the auth gate",
);
assert.ok(
  extractFunction(extensionSource, "clearSavedAccessToken", { async: true }).includes('setAccessTokenState("")'),
  "extension token clear must release the auth gate",
);

// ---------------------------------------------------------------------------
// Functional tests against the extracted production code.
// ---------------------------------------------------------------------------

function createSandbox(source = userscriptSource) {
  // Tests control the active player independently of document layout.
  const code = GATING_FUNCTIONS.filter(([name]) => name !== "getActiveVideoElement")
    .map(([name, options]) => extractFunction(source, name, options)).join("\n");
  const sandbox = {
    ...GATING_CONSTANTS,
    URL,
    Date,
    routeRefreshSeq: 1,
    document: { visibilityState: "visible" },
    state: {
      pageKey: "video-A",
      token: "token",
      subjectId: 7,
      collectionWrites: new Map(),
      autoEpisodeSyncing: false,
      autoEpisodeSyncLastKey: "",
      autoWatchLastVideoKey: "",
      autoWatchLastVideoTime: 0,
      autoWatchLastObservedAt: 0,
      autoWatchSawHiddenSinceLastObservation: false,
      autoWatchSeekVideo: null,
      autoWatchSeekStartTime: null,
      autoWatchBlockedKey: "",
      autoWatchAuthBlocked: false,
      autoWatchRateLimitRetryAt: 0,
      autoWatchFailures: {},
      busy: false,
      message: "",
      error: "",
    },
    location: new URL("https://www.bilibili.com/video/BV1TEST"),
    window: { setTimeout: () => 1 },
    video: { currentTime: 0, duration: 14400 },
    currentEpisode: { id: 11, sort: 1 },
    seekGuess: null,
    longVideoMode: null,
    autoProgressDisabled: false,
    autoWatchThreshold: 50,
    patchCalls: 0,
    segmentRecordCalls: 0,
    patchImpl: async () => {},
    renderCount: 0,
  };
  Object.assign(sandbox, {
    isCurrentVideoAutoProgressDisabled: () => sandbox.autoProgressDisabled,
    isVideoCollectionSelectionAheadOfRoute: () => false,
    getActiveVideoElement: () => sandbox.video,
    maybeOfferLongVideoAutoIdentify: () => false,
    refreshLongVideoEpisodeGuess: () => sandbox.seekGuess,
    getLongVideoEpisodeModeDecision: () => sandbox.longVideoMode,
    isCurrentCollectionPartAutoMarkEligible: () => true,
    getLongVideoPartCacheKey: () => "single",
    recordCurrentCollectionSegmentProgressIfNeeded: async () => {
      sandbox.segmentRecordCalls += 1;
      return true;
    },
    clearCurrentCollectionSegmentProgress: async () => {},
    hasCollection: () => true,
    getCurrentNormalEpisode: () => sandbox.currentEpisode,
    getEpisodeCollectionType: () => 0,
    getAutoWatchScopeKey: () => "scope",
    getAutoWatchThreshold: () => sandbox.autoWatchThreshold,
    patchEpisodes: (...args) => {
      sandbox.state.collectionRefreshContext = args[4];
      sandbox.patchCalls += 1;
      return Promise.resolve(sandbox.patchImpl(...args)).then((result) => result !== false);
    },
    applySingleEpisodeProgress: () => {},
    formatEpisodeSort: (value) => String(value),
    getEpisodeLocalNo: () => 1,
    getEpisodeDisplayNo: () => 1,
    render: () => { sandbox.renderCount += 1; },
    loadSubjectBundle: async () => {},
    showError: () => { throw new Error("showError must not be reached from the gating paths"); },
  });
  runInSandbox(`${code}\n;globalThis.api = {
    checkAutoWatchProgress,
    handleAutoWatchSeekEnd,
    updateAutoWatchJumpState,
    resetAutoWatchObservationState,
    makeApiError,
    parseRetryAfterSeconds,
  };`, sandbox);
  return sandbox;
}

function createLongPlayback(threshold, source, durations = Array(6).fill(1440)) {
  const sandbox = createSandbox(source);
  sandbox.longVideoMode = true;
  sandbox.autoWatchThreshold = threshold;
  sandbox.video.duration = durations.reduce((sum, duration) => sum + duration, 0);
  sandbox.video.tagName = "VIDEO";
  sandbox.video.isConnected = true;
  let endTime = 0;
  const timeline = {
    startTime: 0, endTime: sandbox.video.duration,
    items: durations.map((duration, index) => {
      const startTime = endTime;
      endTime += duration;
      return { episode: { id: 11 + index, sort: index + 1 }, localNo: index + 1, startTime, endTime, duration };
    }),
  };
  const detection = { active: true, autoMarkSafe: true, timeline };
  sandbox.refreshLongVideoEpisodeGuess = (video) => {
    const guess = sandbox.inferLongVideoEpisode(video, detection);
    sandbox.currentEpisode = guess.episode;
    sandbox.state.longVideoEpisodeGuess = guess;
    return guess;
  };
  const writes = [];
  sandbox.patchImpl = async ([id]) => { writes.push(id); };
  const listeners = {};
  sandbox.window.setInterval = () => {};
  sandbox.document.addEventListener = (type, callback) => { listeners[type] = callback; };
  sandbox.bindAutoWatchProgressEvents();
  return { sandbox, writes, detection, listeners };
}

async function playTo(sandbox, times) {
  for (const time of times) {
    sandbox.video.currentTime = time;
    await sandbox.api.checkAutoWatchProgress();
  }
}

// Drives playback across the 50% threshold with realistic (< 5 min) deltas so
// the seek/jump guard stays quiet, exactly like natural playback.
async function crossThresholdNaturally(sandbox) {
  await playTo(sandbox, [6900, 7000, 7100, 7200]);
}

function rejectWith(status, extra = {}) {
  return async () => {
    const error = new Error(`status ${status}`);
    error.status = status;
    Object.assign(error, extra);
    throw error;
  };
}

async function crossTwoRateLimitedEpisodes(source) {
  const playback = createLongPlayback(90, source, [60, 60, 1440, 1440, 1440, 1440, 1440]);
  const { sandbox } = playback;
  sandbox.Date = { now: () => 100000 + sandbox.video.currentTime * 1000 };
  const success = sandbox.patchImpl;
  sandbox.patchImpl = rejectWith(429, { retryAfterSeconds: 75 });
  await playTo(sandbox, [53, 54, 60, 61, 90, 114, 120, 121]);
  assert.equal(sandbox.patchCalls, 1, "do not retry either episode during the global cooldown");
  sandbox.patchImpl = success;
  return playback;
}

function addManualControls(source, { sandbox, detection }) {
  // Keep the progress read stale so retry decisions depend on the manual action.
  Object.assign(sandbox.state, {
    episodes: detection ? detection.timeline.items.map(item => item.episode) : [sandbox.currentEpisode, { id: 12, sort: 2 }],
    manualProgressWrites: new Map(), collectionWrites: new Map(),
    checkProgressBinding: id => id === sandbox.state.subjectId,
  });
  sandbox.document.querySelector = () => ({ value: "0" });
  Object.assign(sandbox, {
    PANEL_ID: "panel", ensureToken() {}, ensureCollectionForEpisodeSync() {}, setBusy() {},
    STORAGE: { bindings: "bindings", collectionMappings: "mappings", bindingSubjects: "subjects" },
    withBindingsLock: action => action(), readJsonValueFresh: async () => ({}), readValueFresh: async () => "{}",
    getNormalEpisodes: () => sandbox.state.episodes,
  });
  runInSandbox(["saveProgressFromInput", "applyProgressTarget", "isManualProgressBindingCurrent", "toggleEpisode", "finishManualProgressQueue", "inheritPendingEpisodeProgress",
    "isEpisodeWriteUncertain", "handleCollectionOperationFailure"]
    .map(name => extractFunction(source, name, { async: source.includes("  async function " + name + "(") })).join("\n"), sandbox);
}

function ordinaryPlaybackWithControls(source) {
  const sandbox = createSandbox(source);
  sandbox.video.duration = 100;
  sandbox.autoWatchThreshold = 80;
  // Seeking back through the threshold cannot restart an expired cooldown.
  let now = 100000;
  sandbox.Date = { now: () => (now = Math.max(now, 100000 + sandbox.video.currentTime * 1000)) };
  addManualControls(source, { sandbox });
  return sandbox;
}

function addTrackingNavigation(source, sandbox) {
  const { state } = sandbox;
  const noop = () => {};
  Object.assign(sandbox, {
    MutationObserver: class { observe() {} },
    history: { replaceState(_data, _title, href) { sandbox.location.href = new URL(href, sandbox.location.href).href; } },
    PANEL_ID: "panel", panelLoadProgress: { loadId: 1 }, subjectBundleRequests: new Map(),
    capturePanelRouteDraft: () => null,
    getPageKey: () => "BV1TEST", getPageTitle: () => "Series episode 1", getCurrentBinding: () => 7,
    normalizeBindingToken: String, shouldRenderFullPanel: () => true, refreshPageInitialState: async () => {},
    invalidatePageInitialState: noop, removeModal: noop, settleInlineConfirm: noop, hideEpisodeTooltip: noop,
    clearLongVideoBindingPrompt: noop, finishPanelLoad: noop, refreshOpedSkipButton: noop, refreshDanmakuFavoriteButtons: noop,
    scheduleEpisodeContextRefresh: noop, refreshStandaloneEpisodeInference: async () => {}, detectCurrentEpisodeNo: () => 1,
    refreshPageContext: noop, injectWhenReady: noop, repositionPanel: noop, schedulePanelReposition: noop,
    Date: { now: () => 100000 + sandbox.video.currentTime * 1000 },
  });
  sandbox.window.addEventListener = noop;
  sandbox.document.addEventListener ??= noop;
  sandbox.document.getElementById = () => ({});
  runInSandbox(["getCurrentRouteSelectionKey", "getCurrentRouteKey", "getCurrentPartNoFromUrl", "observeRouteChanges",
    "hookHistoryNavigation", "getRouteHrefWithoutTracking", "scheduleRouteRefresh", "refreshAfterRouteChange", "refreshCurrentEpisodeRecognitionState"]
    .map(name => extractFunction(source, name)).join("\n"), sandbox);
  Object.assign(state, {
    pageKey: sandbox.getPageKey(), routeSelectionKey: sandbox.getCurrentRouteSelectionKey(), rawTitle: sandbox.getPageTitle(),
    subject: { id: 7 }, collection: { type: 3 }, episodeCollections: [], searchResults: [], accountVersion: 1, currentEpisodeNo: 1,
    subjectBundleContext: { subjectId: 7, token: "token", collectionRefreshContext: null }, collectionRefreshContext: null,
  });
  sandbox.observeRouteChanges();
  return async (href = "?spm_id_from=333.788&vd_source=tracking") => {
    sandbox.history.replaceState({}, "", href);
    await new Promise(setImmediate);
  };
}

for (const [label, source] of [["userscript", userscriptSource], ["extension", extensionSource]]) {
  test(label + ": replacing a collection clears only that subject's failed episode attempts", async () => {
    for (const status of [404, 0, 403, 429]) {
      const sandbox = createSandbox(source);
      const { state, api } = sandbox;
      const sibling = state.autoWatchFailures["71:11:scope"] = { count: 1, retryAt: 0, circuitOpen: true };
      sandbox.patchImpl = rejectWith(status);
      await crossThresholdNaturally(sandbox);
      assert.equal(sandbox.patchCalls, 1, status);
      const key = "7:11:scope";
      const previous = state.autoWatchFailures[key];
      if (status === 404) assert.equal(previous.circuitOpen, true);
      if (!status) assert.ok(previous.retryAt > Date.now());
      api.resetAutoWatchObservationState();
      assert.equal(state.autoWatchFailures[key], previous, "a normal playback reset retains the failure");
      api.resetAutoWatchObservationState({ collectionChanged: true });
      assert.equal(state.autoWatchFailures[key], undefined, status);
      assert.equal(state.autoWatchFailures["71:11:scope"], sibling);
      sandbox.patchImpl = async () => {};
      await playTo(sandbox, [7200]);
      assert.equal(sandbox.patchCalls, 1, "the old frame cannot trigger a new mark");
      await crossThresholdNaturally(sandbox);
      assert.equal(sandbox.patchCalls, status === 403 || status === 429 ? 1 : 2, status);
    }
  });

  test(label + ": a non-episode verdict blocks a natural threshold crossing without persisting a pause", async () => {
    for (const extra of [true, false]) {
      const sandbox = createSandbox(source);
      sandbox.state.disabledAutoProgressVideos = {};
      sandbox.state.aiTitles = { isNonMain: () => extra };
      sandbox.getCurrentVideoProgressKey = () => "video-A:p1";
      sandbox.getLongVideoLegacyDecisionKey = () => "";
      runInSandbox(extractFunction(source, "isCurrentVideoAutoProgressDisabled"), sandbox);
      await crossThresholdNaturally(sandbox);
      assert.equal(sandbox.patchCalls, extra ? 0 : 1);
      if (extra) assert.equal(sandbox.segmentRecordCalls, 0);
      assert.deepEqual(sandbox.state.disabledAutoProgressVideos, {});
    }
  });

  for (const long of [false, true]) {
    test(label + ": a replacement player must earn its own " + (long ? "long-video" : "ordinary") + " threshold", async () => {
      for (const action of ["cross", "resume", "hidden", "unload", "skip"]) {
        const { sandbox, listeners } = createLongPlayback(80, source, [100, 1440, 1440, 1440, 1440, 1440]);
        if (!long) {
          sandbox.longVideoMode = false;
          sandbox.refreshLongVideoEpisodeGuess = () => null;
          sandbox.video.duration = 100;
        }
        await playTo(sandbox, [10]);
        const first = sandbox.video;
        if (action === "hidden") {
          sandbox.video = null;
          await sandbox.api.checkAutoWatchProgress();
          sandbox.video = first;
        } else if (action === "unload") {
          listeners.emptied({ target: first });
        } else {
          sandbox.video = { ...first };
        }
        if (action === "cross") await playTo(sandbox, [79]);
        if (action === "skip") {
          sandbox.video.currentTime = 76;
          sandbox.getOpedSkipConfig = () => ({ enabled: true, seconds: 5 });
          sandbox.skipOpedForActiveVideo();
          assert.equal(sandbox.video.currentTime, 81);
        }
        await playTo(sandbox, [81, 82]);
        const earned = action === "cross" || action === "hidden";
        assert.equal(sandbox.patchCalls, earned ? 1 : 0, action);
        if (!earned) {
          await playTo(sandbox, [79, 81]);
          assert.equal(sandbox.patchCalls, 1, "a later crossing on the replacement remains eligible");
        }
      }
    });
  }

  test(label + ": replacing the player preserves an earned PATCH awaiting its response", async () => {
    const { sandbox } = createLongPlayback(80, source, [100, 100, 1440, 1440, 1440, 1440, 1440]);
    const gate = Promise.withResolvers(), requests = [], confirmed = [];
    runInSandbox(extractFunction(source, "patchEpisodes", { async: true }), sandbox);
    sandbox.ensureCollectionForEpisodeSync = () => {};
    sandbox.recordEpisodeSync = ids => confirmed.push(...ids);
    sandbox.getEpisodeCollectionType = id => confirmed.includes(id) ? 2 : 0;
    sandbox.bgmRequest = async (_path, { body }) => {
      requests.push(...body.episode_id);
      await gate.promise;
    };
    const saving = playTo(sandbox, [79, 81]);
    await new Promise(setImmediate);
    assert.deepEqual(requests, [11]);
    sandbox.video = { ...sandbox.video };
    await playTo(sandbox, [181, 182]);
    gate.resolve();
    await saving;
    await playTo(sandbox, [183]);
    assert.deepEqual(confirmed, [11], "the previous episode was already sent");
    await playTo(sandbox, [179, 181]);
    assert.deepEqual(requests, [11, 12]);
    assert.deepEqual(confirmed, [11, 12]);
  });

  test(label + ": a throttled sample can cross the watch threshold and episode end together", async () => {
    for (const threshold of [50, 80, 90, 100]) {
      const durations = [60, 1440, 1440, 1440, 1440, 1440, 60];
      for (const end of [60, 7320]) {
        for (const reason of ["play", "fast jump", "seek", "replacement", "blocked", "already watched"]) {
          const { sandbox, writes, listeners } = createLongPlayback(threshold, source, durations);
          const id = end === 60 ? 11 : 17;
          let now = 100000;
          sandbox.Date = { now: () => now };
          const offset = 60 * (100 - threshold) / 100 + 4;
          await playTo(sandbox, [end - offset]);
          if (reason === "seek") listeners.seeking({ target: sandbox.video });
          if (reason === "replacement") sandbox.video = { ...sandbox.video };
          if (reason === "blocked") sandbox.state.autoWatchBlockedKey = "7:" + id + ":scope";
          if (reason === "already watched") sandbox.getEpisodeCollectionType = n => n === id ? 2 : 0;
          if (reason !== "fast jump") now += (offset + 1) * 1000;
          const time = Math.min(end + 1, sandbox.video.duration);
          await playTo(sandbox, [time, time]);
          assert.deepEqual(writes, reason === "play" ? [id] : [], [threshold, end, reason].join(" "));
        }
      }
    }
  });

  for (const mode of ["ordinary", "long video", "boundary", "cooldown"]) {
    test(label + ": tracking URL cleanup preserves the " + mode + " threshold", async () => {
      const { sandbox } = mode === "ordinary" ? { sandbox: createSandbox(source) }
        : createLongPlayback(mode === "boundary" ? 100 : 50, source, [120, 1440, 1440, 1440, 1440, 1440]);
      if (mode === "ordinary") sandbox.video.duration = 120;
      const rewrite = addTrackingNavigation(source, sandbox);
      const writes = [];
      sandbox.patchImpl = async ([id]) => {
        writes.push([id, sandbox.video.currentTime]);
        if (mode === "cooldown" && writes.length === 1) throw Object.assign(new Error("limited"), { status: 429, retryAfterSeconds: 70 });
      };
      await playTo(sandbox, mode === "cooldown" ? [59, 60, 90, 119, 121] : mode === "boundary" ? [118, 119] : [58, 59]);
      const old = sandbox.captureCollectionOperationContext();
      await rewrite();
      assert.equal(sandbox.isCollectionOperationContextCurrent(old), false, "unrelated requests still expire");
      await playTo(sandbox, mode === "cooldown" ? [122, 129, 130, 131] : mode === "boundary" ? [120, 121] : [60, 61, 119]);
      assert.deepEqual(writes, mode === "cooldown" ? [[11, 60], [11, 130]] : [[11, mode === "boundary" ? 120 : 60]]);
    });
  }

  test(label + ": an automatic PATCH may finish on either side of the tracking metadata refresh", async () => {
    for (const mode of ["late", "early", "repeated", "account", "binding"]) {
      const sandbox = ordinaryPlaybackWithControls(source);
      const rewrite = addTrackingNavigation(source, sandbox);
      const write = Promise.withResolvers(), bridge = Promise.withResolvers();
      const history = [];
      sandbox.refreshPageInitialState = () => bridge.promise;
      runInSandbox(extractFunction(source, "patchEpisodes", { async: true }), sandbox);
      sandbox.recordEpisodeSync = ids => history.push(...ids);
      sandbox.bgmRequest = async () => {
        sandbox.patchCalls++;
        await write.promise;
      };
      sandbox.applySingleEpisodeProgress = (id, type) => { sandbox.getEpisodeCollectionType = other => other === id ? type : 0; };
      const attempt = playTo(sandbox, [79, 81]);
      await new Promise(setImmediate);
      assert.equal(sandbox.patchCalls, 1);
      await rewrite();
      if (mode === "late") bridge.resolve();
      else write.resolve();
      await new Promise(setImmediate);
      await playTo(sandbox, [82]);
      if (mode === "repeated") {
        const next = Promise.withResolvers();
        sandbox.refreshPageInitialState = () => next.promise;
        await rewrite("?vd_source=next");
        bridge.resolve();
        await new Promise(setImmediate);
        assert.deepEqual(history, [], "the latest page snapshot must still be checked");
        next.resolve();
      }
      if (mode === "account") sandbox.state.accountVersion++;
      if (mode === "binding") sandbox.getCurrentBinding = () => 8;
      bridge.resolve();
      write.resolve();
      await attempt;
      await playTo(sandbox, [85, 89]);
      const changed = mode === "account" || mode === "binding";
      assert.deepEqual(history, changed ? [] : [11], mode);
      assert.equal(sandbox.getEpisodeCollectionType(11), changed ? 0 : 2, mode);
      assert.equal(sandbox.patchCalls, 1);
    }
  });

  test(label + ": only tracking changes can carry a pending danmaku draft to the next route", async () => {
    for (const change of ["tracking", "cid", "part", "archive", "title", "back"]) {
      const sandbox = ordinaryPlaybackWithControls(source);
      const rewrite = addTrackingNavigation(source, sandbox);
      const original = sandbox.routeRefreshSeq;
      sandbox.state.danmakuDraftRoute = original;
      if (change === "title") sandbox.getPageTitle = () => "Different series";
      await rewrite(({ cid: "?cid=999", part: "?p=2", archive: "/video/BV23", back: "?p=2" })[change]);
      if (change === "back") await rewrite("/video/BV1TEST");
      if (change === "tracking") await rewrite("?vd_source=next");
      assert.notEqual(sandbox.routeRefreshSeq, original, change);
      assert.equal(sandbox.state.danmakuDraftRoute, change === "tracking" ? sandbox.routeRefreshSeq : original, change);
    }
  });

  test(label + ": tracking updates cannot transfer a threshold to a changed playback context", async () => {
    for (const change of ["account", "subject", "episode", "video", "part title", "cid"]) {
      const sandbox = ordinaryPlaybackWithControls(source);
      const rewrite = addTrackingNavigation(source, sandbox);
      const bridge = Promise.withResolvers();
      sandbox.refreshPageInitialState = () => bridge.promise;
      await playTo(sandbox, [79]);
      await rewrite(change === "cid" ? "?cid=999" : undefined);
      if (change === "account") sandbox.state.accountVersion++;
      if (change === "subject") sandbox.getCurrentBinding = () => 8;
      if (change === "episode") sandbox.refreshPageContext = () => { sandbox.state.currentEpisodeNo = 2; };
      if (change === "video") sandbox.video = { ...sandbox.video };
      const refreshes = [];
      if (change === "part title") {
        sandbox.getLongVideoPartCacheKey = () => "corrected";
        sandbox.episodeContextRefreshSeq = 2;
        sandbox.refreshEpisodeContextIfChanged = seq => refreshes.push(seq);
      }
      bridge.resolve();
      await new Promise(setImmediate);
      await playTo(sandbox, [81, 82]);
      assert.equal(sandbox.patchCalls, 0, change);
      if (change === "part title") assert.deepEqual(refreshes, [2]);
    }
  });

  for (const threshold of [90, 100]) {
    test(label + ": recover each earned episode after a 429 spanning a boundary at " + threshold + "%", async () => {
      const { sandbox, writes } = createLongPlayback(threshold, source, [1440, 120, 2760, 1440, 1440, 1440]);
      const start = 1440 * threshold / 100;
      const retryAt = threshold === 100 ? 1565 : 1446;
      let now = 100000;
      sandbox.Date = { now: () => now };
      const attempts = [];
      sandbox.patchImpl = async ([id]) => {
        attempts.push([sandbox.video.currentTime, id]);
        if (attempts.length === 1) throw Object.assign(new Error("slow down"), { status: 429, retryAfterSeconds: retryAt - start });
        writes.push(id);
      };
      sandbox.getEpisodeCollectionType = id => writes.includes(id) ? 2 : 0;
      for (let time = start - 1; time <= 1568; time++) {
        await playTo(sandbox, [time]);
        now += 1000;
      }
      assert.deepEqual(attempts.slice(0, 2), [[start, 11], [retryAt, 11]], "retry the original episode when the cooldown ends");
      assert.deepEqual(writes, [11, 12], "the next episode was watched continuously while the earlier retry waited");
      assert.equal(sandbox.currentEpisode.id, 13);
    });
  }
  test(label + ": delayed retries stop after a playback, eligibility or account change", async () => {
    for (const reason of ["seek", "jump", "rewind", "pause", "route", "account", "scope", "threshold", "deleted",
      "player", "detached", "emptied", "abort", "timeline", "unsafe", "ineligible", "reset", "seek during storage"]) {
      const { sandbox, listeners, writes, detection } = await crossTwoRateLimitedEpisodes(source);
      if (reason === "seek") {
        listeners.seeking({ target: sandbox.video });
        listeners.seeked({ target: sandbox.video });
      }
      if (reason === "jump") await playTo(sandbox, [430]);
      if (reason === "rewind") await playTo(sandbox, [120.5]);
      if (reason === "pause") sandbox.autoProgressDisabled = true;
      if (reason === "route") sandbox.routeRefreshSeq++;
      if (reason === "account") sandbox.state.accountVersion = 2;
      if (reason === "scope") sandbox.getAutoWatchScopeKey = () => "new-scope";
      if (reason === "threshold") sandbox.autoWatchThreshold = 100;
      if (reason === "deleted") sandbox.hasCollection = () => false;
      if (reason === "player") sandbox.video = { ...sandbox.video };
      if (reason === "detached") {
        const original = sandbox.video;
        original.isConnected = false;
        sandbox.video = null;
        await sandbox.api.checkAutoWatchProgress();
        sandbox.video = original;
        original.isConnected = true;
      }
      if (reason === "ineligible") sandbox.isCurrentCollectionPartAutoMarkEligible = () => false;
      if (reason === "emptied" || reason === "abort") listeners[reason]({ target: sandbox.video });
      if (reason === "timeline") detection.timeline = { ...detection.timeline };
      if (reason === "unsafe") detection.autoMarkSafe = false;
      if (reason === "reset") sandbox.api.resetAutoWatchObservationState();
      if (reason === "seek during storage") {
        sandbox.recordCurrentCollectionSegmentProgressIfNeeded = async () => {
          listeners.seeking({ target: sandbox.video });
          return true;
        };
      }
      await playTo(sandbox, [129]);
      sandbox.hasCollection = () => true;
      sandbox.isCurrentCollectionPartAutoMarkEligible = () => true;
      sandbox.autoProgressDisabled = false;
      detection.autoMarkSafe = true;
      await playTo(sandbox, [130, 131]);
      assert.deepEqual(writes, [], reason);
    }
  });

  test(label + ": overlapping samples and follow-up reads cannot duplicate or erase a queued chapter", async () => {
    const { sandbox, writes } = await crossTwoRateLimitedEpisodes(source);
    const refresh = [];
    sandbox.window.setTimeout = callback => refresh.push(callback);
    let reloads = 0;
    sandbox.loadSubjectBundle = async () => { reloads++; };
    await Promise.all([playTo(sandbox, [129]), playTo(sandbox, [129])]);
    refresh.splice(0).forEach(callback => callback());
    assert.equal(reloads, 0, "a reload would rebuild the timeline before the other episode is saved");
    await Promise.all([playTo(sandbox, [130]), playTo(sandbox, [130])]);
    await playTo(sandbox, [131, 132]);
    refresh.splice(0).forEach(callback => callback());
    assert.equal(reloads, 1);
    assert.deepEqual(writes, [11, 12]);
    assert.equal(sandbox.currentEpisode.id, 13);
  });

  test(label + ": manual progress supersedes older 429 retries, including an unchanged target", async () => {
    for (const action of ["batch", "undo"]) {
      const playback = await crossTwoRateLimitedEpisodes(source);
      const { sandbox, writes } = playback;
      addManualControls(source, playback);
      if (action === "batch") {
        await sandbox.saveProgressFromInput();
        assert.match(sandbox.state.message, /已经是 0/);
      } else {
        sandbox.patchImpl = async ([id], type) => { if (type === 2) writes.push(id); };
        await sandbox.toggleEpisode(11, true);
      }
      await playTo(sandbox, [129, 130, 131]);
      assert.deepEqual(writes, action === "batch" ? [] : [12], action);
    }
  });

  for (const longVideo of [false, true]) {
    for (const action of ["batch", "click"]) {
      test(label + ": a " + action + " only supersedes the earned " + (longVideo ? "long-video" : "ordinary") + " mark on success", async () => {
        for (const success of [false, true]) {
          const playback = longVideo ? await crossTwoRateLimitedEpisodes(source) : { sandbox: ordinaryPlaybackWithControls(source) };
          const { sandbox } = playback;
          if (longVideo) addManualControls(source, playback);
          else {
            sandbox.patchImpl = rejectWith(429, { retryAfterSeconds: 3 });
            await playTo(sandbox, [75, 81]);
          }
          assert.equal(sandbox.patchCalls, 1);
          sandbox.document.querySelector = () => ({ value: "1" });
          const gate = Promise.withResolvers();
          const marks = [];
          // Exercise the real success and failure paths, keeping the GET stale.
          runInSandbox(extractFunction(source, "patchEpisodes", { async: true }), sandbox);
          sandbox.recordEpisodeSync = sandbox.applyLocalEpisodeProgress = () => {};
          sandbox.bgmRequest = async (_path, { body }) => {
            assert.equal(body.type, 2);
            if (++sandbox.patchCalls === 2) return gate.promise;
            marks.push(...body.episode_id);
          };
          const manual = action === "batch" ? sandbox.saveProgressFromInput() : sandbox.toggleEpisode(11, false);
          assert.equal(sandbox.patchCalls, 2);
          await playTo(sandbox, [longVideo ? 129 : 87]);
          assert.deepEqual(marks, [], "do not duplicate an outstanding manual mark after cooldown");
          if (success) {
            gate.resolve();
            await manual;
          } else {
            gate.reject(Object.assign(new Error("rate limited"), { status: 429 }));
            await assert.rejects(manual, /rate limited/);
          }
          await playTo(sandbox, longVideo ? [130, 131, 132] : [90, 97, 100]);
          const expected = success ? [] : [11];
          if (longVideo && action === "click") expected.push(12);
          assert.deepEqual(marks, expected, success
            ? "a confirmed mark must not be submitted twice"
            : "preserve the rejected mark but respect any resets beyond the cutoff");
        }
      });
    }
  }

  test(label + ": undoing a successful mark permits only a fresh threshold crossing", async () => {
    for (const long of [false, true]) {
      for (const action of ["toggle", "manually marked early", "reset during PATCH", "replacement", "unrelated"]) {
        const playback = long ? createLongPlayback(80, source, [100, 100, 1440, 1440, 1440, 1440, 1440])
          : { sandbox: ordinaryPlaybackWithControls(source) };
        if (long) addManualControls(source, playback);
        const { sandbox } = playback;
        sandbox.state.episodeCollections = [];
        sandbox.recordEpisodeSync = () => {};
        runInSandbox(["patchEpisodes", "getEpisodeCollectionType", "applySingleEpisodeProgress", "applyLocalEpisodeProgress"]
          .map(name => extractFunction(source, name, { async: name === "patchEpisodes" })).join("\n"), sandbox);
        const gate = Promise.withResolvers();
        const writes = [];
        sandbox.bgmRequest = async (_url, { body }) => {
          writes.push([body.episode_id[0], body.type]);
          if (writes.length === 1 && action === "reset during PATCH") await gate.promise;
        };
        await playTo(sandbox, [15]);
        const mark = action === "manually marked early" ? sandbox.toggleEpisode(11, false) : playTo(sandbox, [79, 81]);
        await new Promise(setImmediate);
        assert.deepEqual(writes, [[11, 2]]);
        if (action === "reset during PATCH") {
          const reset = sandbox.saveProgressFromInput();
          await playTo(sandbox, [82]);
          gate.resolve();
          await reset;
        } else {
          await playTo(sandbox, [82]);
          await sandbox.toggleEpisode(action === "unrelated" ? 12 : 11, true);
        }
        await mark;
        if (action === "replacement") sandbox.video = { ...sandbox.video };
        if (action === "unrelated") sandbox.state.episodeCollections = []; // A lagging GET.
        const expected = [[11, 2], [action === "unrelated" ? 12 : 11, 0]];
        await playTo(sandbox, [83, 83, 95]);
        assert.deepEqual(writes, expected, "holding above threshold after " + action);
        await playTo(sandbox, [5, 79, 81, 90]);
        if (action !== "unrelated") expected.push([11, 2]);
        assert.deepEqual(writes, expected, (long ? "long " : "ordinary ") + action);
      }
    }
  });

  test(label + ": a reset between timeupdates cancels only a crossing that has already happened", async () => {
    for (const mode of ["ordinary", "chapter", "chapter end"]) {
      const threshold = mode === "chapter end" ? 100 : 80;
      for (const action of ["reset", "before threshold", "another episode", "rewind immediately"]) {
        const sandbox = mode === "ordinary" ? ordinaryPlaybackWithControls(source)
          : createLongPlayback(threshold, source, [100, 100, 1440, 1440, 1440, 1440, 1440]).sandbox;
        const marks = [];
        sandbox.patchImpl = async ([id]) => { marks.push(id); };
        await playTo(sandbox, [threshold - 0.35]);
        sandbox.video.currentTime = threshold + (action === "before threshold" ? -0.05 : 0.05);
        sandbox.cancelPendingAutoWatch([action === "another episode" ? 12 : 11]);
        if (action !== "rewind immediately") {
          await playTo(sandbox, [threshold + 0.4, threshold + 0.8]);
          assert.deepEqual(marks, action === "reset" ? [] : [11], mode + " " + action);
          if (action !== "reset") continue;
        }
        // The new position is below the threshold but still *after* the
        // last timeupdate. This is a new crossing, not the cancelled one.
        await playTo(sandbox, [threshold - 0.1, threshold + 0.7]);
        assert.deepEqual(marks, [11], mode + " " + action);
      }
    }
  });

  test(label + ": a reset during a seek or OP/ED skip retires the previous sample", async () => {
    for (const long of [false, true]) for (const skip of [false, true]) for (const target of [79, 81]) {
      const { sandbox, listeners, writes } = createLongPlayback(80, source, [100, 100, 1440, 1440, 1440, 1440]);
      if (!long) {
        sandbox.longVideoMode = false;
        sandbox.refreshLongVideoEpisodeGuess = () => null;
        sandbox.video.duration = 100;
      }
      await playTo(sandbox, [67, 70]);
      sandbox.video.seeking = true;
      if (skip) {
        sandbox.getOpedSkipConfig = () => ({ enabled: true, seconds: target - 70 });
        sandbox.skipOpedForActiveVideo();
      } else sandbox.video.currentTime = target;
      listeners.seeking({ target: sandbox.video });
      sandbox.cancelPendingAutoWatch([11]);
      sandbox.video.seeking = false;
      listeners.seeked({ target: sandbox.video });
      await new Promise(setImmediate);
      assert.deepEqual(writes, []);
      await playTo(sandbox, [82]);
      assert.deepEqual(writes, target < 80 ? [11] : []);
    }
  });

  test(label + ": a manual reset supersedes a retry for the ordinary episode already at threshold", async () => {
    for (const status of [429, 503]) {
      for (const action of ["batch", "undo", "other"]) {
        const sandbox = ordinaryPlaybackWithControls(source);
        sandbox.patchImpl = rejectWith(status, { retryAfterSeconds: 3 });
        await playTo(sandbox, [75, 81]);
        assert.equal(sandbox.patchCalls, 1);
        const marks = [];
        sandbox.patchImpl = async ([id], type) => { if (type === 2) marks.push(id); };
        if (action === "batch") {
          await sandbox.saveProgressFromInput();
          assert.match(sandbox.state.message, /已经是 0/);
        } else {
          await sandbox.toggleEpisode(action === "undo" ? 11 : 12, true);
        }
        await playTo(sandbox, [82, 87, 92]);
        assert.deepEqual(marks, action === "other" ? [11] : [], status + " " + action);
        if (action === "other") continue;
        if (action === "undo") sandbox.currentEpisode = sandbox.state.episodes[1];
        await playTo(sandbox, [75, 81]);
        assert.deepEqual(marks, [sandbox.currentEpisode.id], "a new crossing or another episode remains eligible");
      }
    }
  });

  for (const long of [false, true]) {
    test(label + ": a sent " + (long ? "long-video" : "ordinary") + " PATCH keeps account limits across playback changes", async () => {
      for (const change of ["threshold", "player", "account", "token", "owner", "pause", "resume", "cancel"]) {
        for (const status of [429, 401, 403, 503]) {
          const sandbox = long ? createLongPlayback(80, source, [100, 100, 1440, 1440, 1440, 1440, 1440]).sandbox
            : ordinaryPlaybackWithControls(source);
          const { state } = sandbox;
          const gate = Promise.withResolvers();
          let now = 100000;
          sandbox.Date = { now: () => now };
          sandbox.patchImpl = () => gate.promise;
          const saving = playTo(sandbox, [79, 81]);
          await new Promise(setImmediate);
          assert.equal(sandbox.patchCalls, 1);
          if (change === "threshold") sandbox.autoWatchThreshold = 90;
          if (change === "account") state.accountVersion = 2;
          if (change === "token") state.token = "new-token";
          if (change === "owner") state.autoEpisodeSyncing = {};
          if (change === "pause") sandbox.autoProgressDisabled = true;
          if (change === "resume") {
            state.autoEpisodeSyncLastKey = "";
            sandbox.api.resetAutoWatchObservationState();
          }
          if (change === "cancel") sandbox.cancelPendingAutoWatch([11]);
          const next = long && change === "player" ? 100 : 0;
          if (change === "player" || change === "cancel") {
            sandbox.video = { ...sandbox.video };
            await playTo(sandbox, [next + 79]);
          }
          gate.reject(Object.assign(new Error("rejected"), { status, retryAfterSeconds: 75 }));
          await saving;
          const paused = change === "pause" || change === "resume";
          const active = change === "threshold" || change === "player" || paused;
          assert.equal(state.autoWatchRateLimitRetryAt, active && status === 429 ? now + 75000 : 0, change);
          assert.equal(state.autoWatchAuthBlocked, active && (status === 401 || status === 403), change);
          assert.deepEqual(Object.keys(state.autoWatchFailures), [], "do not retry a stale episode");
          if (!active || paused || status === 503) assert.equal(state.error, "", change);
          if (!active || status === 503) continue;
          if (paused) {
            sandbox.autoProgressDisabled = false;
            sandbox.api.resetAutoWatchObservationState();
            await playTo(sandbox, [79]);
          }
          const writes = [];
          sandbox.patchImpl = async ([id]) => { writes.push(id); };
          now += 9000;
          await playTo(sandbox, [next + 82, next + 89, next + 90, next + 91]);
          assert.deepEqual(writes, [], "a new crossing cannot bypass account limits");
          now += 66000;
          await playTo(sandbox, [next + 92, next + 93]);
          assert.deepEqual(writes, status === 429 ? [next ? 12 : 11] : [], "only the new crossing can recover");
        }
      }
    });
  }

  test(label + ": a pending ordinary mark respects a changed threshold or source", async () => {
    for (const change of ["threshold", "source", "same"]) {
      const sandbox = ordinaryPlaybackWithControls(source);
      await playTo(sandbox, [75]);
      const gate = Promise.withResolvers();
      sandbox.recordCurrentCollectionSegmentProgressIfNeeded = () => gate.promise;
      const attempt = playTo(sandbox, [81]);
      if (change === "threshold") sandbox.autoWatchThreshold = 100;
      if (change === "source") sandbox.getAutoWatchScopeKey = () => "other";
      gate.resolve(true);
      await attempt;
      assert.equal(sandbox.patchCalls, change === "same" ? 1 : 0, change);
      if (change === "threshold") {
        await playTo(sandbox, [95, 100]);
        assert.equal(sandbox.patchCalls, 1, "the new threshold can still be reached");
      }
    }
  });

  test(label + ": an ordinary manual target cancels a pending sample without blocking a future crossing", async () => {
    for (const pending of [false, true]) {
      const sandbox = ordinaryPlaybackWithControls(source);
      await playTo(sandbox, [75]);
      const gate = Promise.withResolvers();
      sandbox.recordCurrentCollectionSegmentProgressIfNeeded = () => gate.promise;
      const attempt = pending && playTo(sandbox, [81]);
      await sandbox.saveProgressFromInput();
      gate.resolve(true);
      await attempt;
      await playTo(sandbox, [83]);
      assert.equal(sandbox.patchCalls, pending ? 0 : 1, "only a previously earned mark is cancelled");
    }
  });

  test(label + ": repeated samples cannot restore a manually reset episode or block the next one", async () => {
    const playback = createLongPlayback(90, source, [60, 60, 1440, 1440, 1440, 1440, 1440]);
    const { sandbox, writes } = playback;
    addManualControls(source, playback);
    sandbox.Date = { now: () => 100000 + sandbox.video.currentTime * 1000 };
    const success = sandbox.patchImpl;
    sandbox.patchImpl = rejectWith(429, { retryAfterSeconds: 3 });
    await playTo(sandbox, [53, 54]);
    await sandbox.saveProgressFromInput();
    sandbox.patchImpl = success;
    await playTo(sandbox, [55, 57, 59, 60, 61, 90, 114]);
    assert.deepEqual(writes, [12]);
  });

  test(label + ": a queued target cannot discard retries if its episode order changes", async () => {
    const playback = await crossTwoRateLimitedEpisodes(source);
    const { sandbox, writes } = playback;
    addManualControls(source, playback);
    const { state } = sandbox;
    const earlier = Promise.withResolvers();
    state.manualProgressWrites.set(`${state.accountVersion}:${state.subjectId}`, { singles: new Set([earlier.promise]), tail: null });
    const batch = sandbox.saveProgressFromInput();
    await playTo(sandbox, [129]);
    assert.deepEqual(writes, [], "wait for the newer manual target to resolve");
    state.episodes.reverse();
    earlier.resolve();
    await assert.rejects(batch, /章节列表已变化/);
    state.episodes.reverse();
    await playTo(sandbox, [130, 131]);
    assert.deepEqual(writes, [11, 12]);
  });

  test(label + ": a direct binding cannot inherit the previous video's threshold while waiting for the title", async () => {
    const sandbox = createSandbox(source);
    sandbox.video.duration = 100;
    sandbox.state.unconfirmedVideoTitle = "previous";
    await playTo(sandbox, [49, 51]);
    assert.equal(sandbox.patchCalls, 0);
    assert.equal(sandbox.segmentRecordCalls, 0);
    assert.equal(sandbox.state.autoWatchLastVideoKey, "");
    sandbox.state.unconfirmedVideoTitle = "";
    sandbox.currentEpisode = { id: 12, sort: 2 };
    await playTo(sandbox, [51]);
    assert.equal(sandbox.patchCalls, 0, "no threshold earned before the new player was observed");
    await playTo(sandbox, [47, 51]);
    assert.equal(sandbox.patchCalls, 1);
  });

  test(label + ": direct EP retries recheck the player and metadata after a delayed verification GET", async () => {
    for (const previous of [false, true]) {
      for (const change of ["trailer", "normal", "undo", "route", "player", "src", "unavailable", "binding"]) {
        const sandbox = ordinaryPlaybackWithControls(source);
        const { state } = sandbox;
        const calls = [], marked = [];
        const route = "/bangumi/play/ep222";
        let verified = false, metadata = {}, reads = 0;
        Object.assign(state, { routeSelectionKey: route, accountVersion: 1, collectionWriteScopes: new Map() });
        const verify = () => {
          calls.push("GET");
          if (verified) return [{ episode: { id: 11 }, type: 0 }];
          verified = true;
          if (change === "undo") sandbox.cancelPendingAutoWatch([11]);
          if (change === "route") sandbox.location.pathname = "/bangumi/play/ep223";
          if (change === "player") sandbox.video = { ...sandbox.video };
          if (change === "src") sandbox.video.currentSrc = "blob:next";
          if (change === "trailer") metadata = { epInfo: { id: 222, long_title: "第1集 预告片" } };
          if (change === "unavailable") metadata = null;
          return [{ episode: { id: 11 }, type: 0 }];
        };
        Object.assign(sandbox, {
          location: new URL(route, sandbox.location), getCurrentRouteSelectionKey: () => sandbox.location.pathname,
          getPageTitle: () => "第1集", isOfficialBangumiExtraTitle: () => false,
          isOfficialBangumiEpisodeExtra: (id, snapshot) => id === "222" && !!snapshot?.epInfo?.long_title,
          getPageInitialState: options => { if (!options?.fresh) return {}; reads++; return metadata; },
          recordCurrentCollectionSegmentProgressIfNeeded: async (_, context) => {
            context.revalidateBinding = async () => !verified || change !== "binding";
            return true;
          },
          API_BASE: "https://example.invalid", BGM_API_RELAYS: {}, REQUEST_MAX_RETRIES: 1, REQUEST_RETRY_BASE_MS: 1,
          STORAGE: { token: "token" }, readValueFresh: async () => state.token, subjectSearchSeq: 1,
          bgmApiRetryRequests: new Map(), sleep: async () => {}, recordEpisodeSync: ids => marked.push(...ids),
          readEpisodeWriteResult: async () => verify(),
          bgmRequestOnce: async method => {
            if (method === "GET") return { data: verify(), total: 1 };
            calls.push(method);
            if (!verified) throw Object.assign(new Error("retry"), { status: 503 });
          },
        });
        runInSandbox(["patchEpisodes", "bgmRequest", "beginCollectionWrite", "captureBgmApiRetryContext",
          "isBgmApiRetryContextCurrent", "isBgmApiRelayScopeActive", "applyBgmApiRequestScope", "trackCollectionWrite",
          "bgmRequestWithRetry", "assertBgmReplayAllowed", "verifyTimedOutCollectionWrite", "isEpisodePage",
          "readEpisodePages", "buildBgmApiUrl", "isRelayEligibleTransportError"]
          .map(name => extractFunction(source, name, { async: source.includes("  async function " + name + "(") })).join("\n"), sandbox);
        // A timed-out mark can be checked in the original request or the next round.
        if (previous) sandbox.getCollectionWriteState(7).unverifiedEpisodes = new Map([[11, 2]]);
        await playTo(sandbox, [79, 81]);
        const expected = previous ? ["GET"] : ["PATCH", "GET"];
        if (change === "normal") expected.push("PATCH");
        assert.deepEqual(calls, expected, change);
        assert.deepEqual(marked, change === "normal" ? [11] : [], change);
        if (change === "normal") assert.ok(reads >= 2);
        if (["player", "src", "undo"].includes(change)) {
          await playTo(sandbox, [82]);
          assert.deepEqual(calls, expected, "do not move an old crossing to the next observation: " + change);
          await playTo(sandbox, [79, 81]);
          assert.deepEqual(marked, [11], "a new crossing can earn a mark: " + change);
        }
        if (change === "unavailable") {
          metadata = {};
          await playTo(sandbox, [82]);
          assert.deepEqual(marked, [11], "a bridge failure does not trip the episode circuit breaker");
        }
      }
    }
  });

  test(label + ": a new URL cannot earn a watch before the panel observes the selection", async () => {
    for (const [from, to] of [
      ["/video/BV1TEST", "/video/BV1NEXT"], ["/video/BV1TEST", "/video/BV1TEST?p=2"],
      ["/video/av000123", "/video/av123?p=2"], ["/bangumi/play/ep12", "/bangumi/play/ep13"],
    ]) {
      const sandbox = createSandbox(source);
      sandbox.location = new URL(from, sandbox.location);
      sandbox.getPageTitle = () => "第1集";
      sandbox.isOfficialBangumiExtraTitle = () => false;
      sandbox.isOfficialBangumiEpisodeExtra = () => false;
      sandbox.getPageInitialState = () => ({});
      runInSandbox(["getCurrentPartNoFromUrl", "getCurrentRouteKey", "getCurrentRouteSelectionKey"]
        .map(name => extractFunction(source, name)).join("\n"), sandbox);
      sandbox.state.routeSelectionKey = sandbox.getCurrentRouteSelectionKey();
      sandbox.video.duration = 100;
      await playTo(sandbox, [48, 49]);
      sandbox.location = new URL(to, sandbox.location);
      await playTo(sandbox, [50, 51]);
      assert.equal(sandbox.patchCalls, 0, to);
      assert.equal(sandbox.segmentRecordCalls, 0, to);
      sandbox.state.routeSelectionKey = sandbox.getCurrentRouteSelectionKey();
      await playTo(sandbox, [48, 50]);
      assert.equal(sandbox.patchCalls, 1, to);
    }
  });

  test(label + ": the active player keeps its part across a reload, preload or delayed title", async () => {
    for (const mode of ["preload", "no duration", "reload", "quality", "heading", "uploader",
      "reuse", "early reuse", "ambiguous", "close", "variable", "ad"]) {
      const sandbox = createSandbox(source);
      const { video, state } = sandbox;
      const listeners = {}, writes = [];
      let played = 0;
      Object.assign(video, { readyState: 4, duration: 120, currentSrc: "blob:A", tagName: "VIDEO", isConnected: true,
        clientWidth: 900, clientHeight: 600, getBoundingClientRect: () => ({ width: 900, height: 600 }),
        played: { get length() { return played ? 1 : 0; }, start: () => 0, end: () => played } });
      sandbox.document.querySelectorAll = () => [video];
      sandbox.getCurrentRouteSelectionKey = () => state.routeSelectionKey;
      sandbox.getCurrentVideoPartContext = () => ({ partNo: sandbox.currentEpisode.sort, partCount: 2 });
      sandbox.getPageInitialState = () => {
        if (mode === "no duration") return {};
        const pages = [{ page: 1, duration: 117 }, { page: 2, duration: mode === "close" || mode === "ambiguous" ? 118 : 6 }];
        const data = label === "extension" ? { partDuration: pages[sandbox.currentEpisode.sort - 1] } : { pages };
        return { videoData: { videos: 2, bvid: "BV1TEST", ...data } };
      };
      sandbox.patchImpl = async ([id]) => writes.push(id);
      sandbox.autoWatchThreshold = 90;
      sandbox.document.addEventListener = (name, callback) => { listeners[name] = callback; };
      sandbox.window.setInterval = () => {};
      runInSandbox(["getActiveVideoElement", "getLongVideoDurationSeconds"].map(name => extractFunction(source, name)).join("\n"), sandbox);
      sandbox.bindAutoWatchProgressEvents();
      state.routeSelectionKey = "/VIDEO/BV1TEST:p1";
      if (mode === "heading") state.unconfirmedVideoTitle = "stale";
      if (mode === "uploader") state.waitingForOwnerCard = {};
      await playTo(sandbox, [105]);
      state.unconfirmedVideoTitle = "";
      state.waitingForOwnerCard = null;
      if (mode === "variable") {
        video.duration = 130;
        await playTo(sandbox, [112, 119]);
        assert.deepEqual(writes, [11], mode);
        continue;
      }
      if (["preload", "no duration", "reload", "quality", "close", "ad"].includes(mode)) {
        listeners.emptied({ target: video });
        if (mode !== "reload") video.currentSrc = "blob:B";
        if (mode === "preload" || mode === "no duration") video.duration = 6;
        if (mode === "close") video.duration = 118;
        await playTo(sandbox, [0.2]);
        played = mode === "preload" || mode === "no duration" || mode === "ad" ? 2 : 0.25;
        if (mode === "ad") {
          video.duration = 15;
          await playTo(sandbox, [9, 14]);
          assert.deepEqual(writes, [], mode);
          video.duration = 120;
          await playTo(sandbox, [105, 109]);
          assert.deepEqual(writes, [11], mode);
          continue;
        }
        await playTo(sandbox, [played]);
      }
      if (mode === "early reuse") {
        video.duration = 6;
        await playTo(sandbox, [0.2]);
      }
      state.routeSelectionKey = "/VIDEO/BV1TEST:p2";
      sandbox.currentEpisode = { id: 12, sort: 2 };
      sandbox.routeRefreshSeq++;
      sandbox.api.resetAutoWatchObservationState();
      if (mode === "reuse") video.duration = 6;
      if (mode === "ambiguous") video.duration = 116;
      await playTo(sandbox, [video.duration * 0.8, video.duration * 0.95]);
      assert.deepEqual(writes, ["preload", "reuse", "early reuse", "close"].includes(mode) ? [12] : [], mode);
    }
  });

  test(label + ": an old paused player cannot mask the new part even in a larger box", async () => {
    const sandbox = createSandbox(source);
    const original = "/VIDEO/BV1TEST:p1";
    const { state, video } = sandbox;
    Object.assign(video, { readyState: 4, isConnected: true, currentSrc: "blob:old", tagName: "VIDEO",
      clientWidth: 900, clientHeight: 600, getBoundingClientRect: () => ({ width: 900, height: 600 }) });
    const players = [video];
    sandbox.document.querySelectorAll = () => players;
    sandbox.getCurrentRouteSelectionKey = () => state.routeSelectionKey;
    runInSandbox(extractFunction(source, "getActiveVideoElement"), sandbox);
    state.routeSelectionKey = original;
    sandbox.autoProgressDisabled = true;
    await sandbox.api.checkAutoWatchProgress();
    sandbox.autoProgressDisabled = false;
    state.routeSelectionKey = "/VIDEO/BV1TEST:p2";
    assert.equal(sandbox.getActiveVideoElement(), null);
    const next = { ...video, clientWidth: 400, currentSrc: "blob:next" };
    players.push(next);
    await sandbox.api.checkAutoWatchProgress();
    assert.equal(sandbox.getActiveVideoElement(), next);
    sandbox.document.pictureInPictureElement = video;
    assert.equal(sandbox.getActiveVideoElement(true), video, "manual PiP controls still target their own player");
    state.routeSelectionKey = original;
    assert.equal(sandbox.getActiveVideoElement(), video, "back navigation may reuse the first player");
    state.routeSelectionKey = "/VIDEO/BV1NEXT:p1";
    assert.equal(sandbox.getActiveVideoElement(), null);
    video.currentSrc = "blob:replacement";
    assert.equal(sandbox.getActiveVideoElement(), video);
  });

  test(label + ": skip only the manually watched episode during cooldown", async () => {
    for (const watched of [11, 12]) {
      const { sandbox, writes } = await crossTwoRateLimitedEpisodes(source);
      sandbox.getEpisodeCollectionType = id => id === watched ? 2 : 0;
      await playTo(sandbox, [129, 130, 131]);
      assert.deepEqual(writes, watched === 11 ? [12] : [11]);
    }
  });
}

test("auto-watch gating and recovery", async () => {
  for (const source of [userscriptSource, extensionSource]) {
    const state = {
      token: "old", accountVersion: 1, autoWatchAuthBlocked: true,
      collectionWriteScopes: new Map(), collectionWrites: new Map(),
    };
    const api = runInSandbox([
      extractFunction(source, "persistDialogSettings", { async: true }),
      extractFunction(source, "setAccessTokenState"),
    ].join("\n"), {
      state, STORAGE: { token: "token" }, subjectBundleRequests: new Map(), pendingRequests: new Map(),
      resetAutoWatchObservationState() {},
      writeSettingsValues: async (_, commit) => commit("token", "confirmed"),
    });
    await api.persistDialogSettings({ token: "draft" });
    assert.equal(state.token, "confirmed");
    assert.equal(state.autoWatchAuthBlocked, false, "committing the replacement releases the auth gate");
  }

  // 1) Natural threshold crossing writes exactly once.
  {
    const sandbox = createSandbox();
    await crossThresholdNaturally(sandbox);
    assert.equal(sandbox.patchCalls, 1, "crossing the threshold must trigger one write");
    assert.match(sandbox.state.message, /自动标记/);
    assert.equal(sandbox.state.error, "");
    assert.equal(sandbox.state.autoEpisodeSyncLastKey, "7:11:scope");
    await playTo(sandbox, [7300, 7400, 7500]);
    assert.equal(sandbox.patchCalls, 1, "the same episode must never be marked twice");
  }

  {
    const { sandbox, listeners } = createLongPlayback(90);
    sandbox.video.currentTime = 700;
    sandbox.api.handleAutoWatchSeekEnd(sandbox.video);
    assert.equal(sandbox.state.autoWatchBlockedKey, "", "seeked without seeking has no starting time");
    await playTo(sandbox, [10, 15]);
    const preview = { ...sandbox.video, currentTime: 1350 };
    listeners.seeking({ target: preview });
    assert.equal(sandbox.state.autoWatchSeekStartTime, null);
    sandbox.video.currentTime = 700;
    listeners.seeking({ target: sandbox.video });
    sandbox.video.currentTime = 800;
    listeners.seeking({ target: sandbox.video });
    listeners.seeked({ target: preview });
    assert.equal(sandbox.state.autoWatchSeekStartTime, 15, "track the last played position, ignoring preview events");
    listeners.seeked({ target: sandbox.video });
    assert.equal(sandbox.state.autoWatchBlockedKey, "7:11:scope");
  }
  for (const seconds of [80, 299, 300, 360]) {
    const { sandbox, listeners, writes } = createLongPlayback(100);
    const { video, state } = sandbox;
    sandbox.getOpedSkipConfig = () => ({ enabled: true, seconds });
    await playTo(sandbox, [990]);
    video.currentTime = 1000;
    sandbox.skipOpedForActiveVideo();
    assert.equal(video.currentTime, 1000 + seconds);
    assert.equal(state.autoWatchLastVideoTime, seconds < 300 ? video.currentTime : 990);
    video.seeking = true;
    listeners.seeking({ target: video });
    assert.equal(state.autoWatchSeekStartTime, 1000, "the skip starts at the precise pre-click position");
    // Hidden tabs relax the wall-clock jump guard, but never explicit seeks.
    state.autoWatchSawHiddenSinceLastObservation = true;
    video.seeking = false;
    listeners.seeked({ target: video });
    await playTo(sandbox, [1300, 1439, 1440.1].filter(time => time > video.currentTime));
    assert.deepEqual(writes, seconds < 300 ? [11] : [], "100% long-video boundary after skip " + seconds);
  }
  for (const remaining of [80, 300, 330]) {
    const { sandbox, listeners, writes } = createLongPlayback(100);
    const { video, state } = sandbox;
    // Use a normal episode so that the clamped end is still a valid progress sample.
    sandbox.longVideoMode = false;
    sandbox.refreshLongVideoEpisodeGuess = () => null;
    sandbox.getOpedSkipConfig = () => ({ enabled: true, seconds: 360 });
    await playTo(sandbox, [video.duration - remaining]);
    sandbox.skipOpedForActiveVideo();
    assert.equal(video.currentTime, video.duration);
    assert.equal(state.autoWatchLastVideoTime, remaining < 300 ? video.duration : video.duration - remaining);
    listeners.seeking({ target: video });
    listeners.seeked({ target: video });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(writes, remaining < 300 ? [11] : [], "the actual clamped jump determines gating");
  }
  for (const reason of ["hidden", "detached", "replaced", "replaced-seeked", "missing-seeked", "emptied", "abort", "reset"]) {
    const { sandbox, writes, listeners } = createLongPlayback(90);
    const video = sandbox.video;
    await playTo(sandbox, [1100, 1150]);
    video.seeking = true;
    listeners.seeking({ target: video });
    listeners.emptied({ target: { ...video } });
    await playTo(sandbox, [1200]);
    assert.equal(sandbox.state.autoWatchSeekVideo, video);
    assert.equal(sandbox.state.autoWatchSeekStartTime, 1150, "keep the active seek until it ends");
    video.seeking = false;
    if (reason === "hidden") {
      sandbox.video = null;
      listeners.seeked({ target: video });
      sandbox.video = video;
    } else if (reason === "detached") {
      video.seeking = true;
      video.isConnected = false;
      sandbox.video = null;
      await sandbox.api.checkAutoWatchProgress();
      sandbox.video = { ...video, isConnected: true, seeking: false };
    } else if (reason.startsWith("replaced")) {
      sandbox.video = { ...video };
      video.currentTime = 2000;
      if (reason === "replaced-seeked") listeners.seeked({ target: video });
      else await sandbox.api.checkAutoWatchProgress();
    } else if (reason === "missing-seeked") {
      await sandbox.api.checkAutoWatchProgress();
    } else if (reason === "reset") {
      sandbox.api.resetAutoWatchObservationState();
    } else {
      listeners[reason]({ target: video });
    }
    assert.equal(sandbox.state.autoWatchSeekStartTime, null, reason);
    assert.equal(sandbox.state.autoWatchSeekVideo, null, reason);
    await playTo(sandbox, [1210, 1300]);
    assert.deepEqual(writes, [11], "resume observation after " + reason);
  }
  for (const startHidden of [false, true]) {
    const { sandbox, writes, listeners } = createLongPlayback(90);
    const video = sandbox.video;
    let size = 640;
    video.readyState = 4;
    video.getBoundingClientRect = () => ({ width: size, height: size });
    sandbox.document.querySelectorAll = () => [video];
    runInSandbox(extractFunction(userscriptSource, "getActiveVideoElement"), sandbox);
    await playTo(sandbox, [10, 20]);
    sandbox.document.visibilityState = "hidden";
    listeners.visibilitychange();
    video.seeking = true;
    video.currentTime = 1350;
    if (startHidden) size = 0;
    listeners.seeking({ target: video });
    size = 0;
    await sandbox.api.checkAutoWatchProgress();
    assert.equal(sandbox.state.autoWatchSeekVideo, video);
    assert.equal(sandbox.state.autoWatchSeekStartTime, 20, "a connected 0×0 player retains the original position");
    size = 640;
    video.seeking = false;
    sandbox.document.visibilityState = "visible";
    listeners.seeked({ target: video });
    await playTo(sandbox, [1351]);
    assert.equal(sandbox.state.autoWatchBlockedKey, "7:11:scope");
    assert.deepEqual(writes, [], "a hidden interval cannot turn an explicit seek into natural playback");
  }
  for (const jump of [5, 320]) {
    const { sandbox, writes, listeners } = createLongPlayback(50);
    const video = sandbox.video;
    sandbox.getEpisodeCollectionType = (id) => writes.includes(id) ? 2 : 0;
    await playTo(sandbox, [715, 720, 960, 1200, 1438]);
    assert.deepEqual(writes, [11]);
    video.seeking = true;
    video.currentTime = 1438 + jump;
    listeners.seeking({ target: video });
    assert.equal(sandbox.state.autoWatchSeekStartTime, 1438, "seek sampling continues after episode 1 is marked");
    video.seeking = false;
    listeners.seeked({ target: video });
    await playTo(sandbox, [1600, 1800, 2000, 2160].filter((time) => time > video.currentTime));
    assert.deepEqual(writes, jump === 5 ? [11, 12] : [11], "only a genuine large jump blocks the next episode");
  }
  {
    const { sandbox, writes, listeners } = createLongPlayback(90);
    await playTo(sandbox, [20]);
    listeners.seeking({ target: sandbox.video });
    sandbox.video.seeking = false;
    sandbox.state.autoWatchSawHiddenSinceLastObservation = true;
    await playTo(sandbox, [1250, 1300]);
    assert.equal(sandbox.state.autoWatchBlockedKey, "7:11:scope", "a missed seeked still settles a large forward jump");
    assert.deepEqual(writes, []);
  }
  {
    const { sandbox, writes } = createLongPlayback(100);
    await playTo(sandbox, [1438, 1439]);
    sandbox.getEpisodeCollectionType = (id) => id === 11 ? 2 : 0;
    await playTo(sandbox, [1440.25]);
    assert.equal(sandbox.state.autoWatchBoundary.guess.episode.id, 12, "a manually completed episode yields to the live guess immediately");
    await playTo(sandbox, [1680, 1920, 2160, 2400, 2640, 2879, 2880]);
    assert.deepEqual(writes, [12]);
  }
  {
    const sandbox = createSandbox();
    sandbox.autoWatchThreshold = 100;
    sandbox.video.duration = 1440;
    await playTo(sandbox, [1438, 1439.98]);
    assert.equal(sandbox.patchCalls, 0);
    sandbox.video.ended = true;
    await sandbox.api.checkAutoWatchProgress();
    assert.equal(sandbox.patchCalls, 1, "a short audio/video tail counts as complete on ended");
    const inferred = { active: true, episodeDuration: 1440, episodeElapsed: 1439.98 };
    assert.equal(sandbox.getAutoWatchProgressSample(sandbox.video, inferred).watchedPercent, 99);
  }
  {
    const { sandbox, writes } = createLongPlayback(100);
    await playTo(sandbox, [1438, 1439]);
    sandbox.state.autoEpisodeSyncing = true;
    await playTo(sandbox, [1440]);
    sandbox.state.autoEpisodeSyncing = false;
    await playTo(sandbox, [1440.25]);
    assert.deepEqual(writes, [11], "temporary sync activity must not erase the only 100% boundary");
  }

  // Sample actual inferred episode boundaries, including the outro with no active episode.
  for (const end of [1440, 8640]) {
    for (const reason of ["503", "429", "auth", "segment", "declined", "manual", "manual during segment"]) {
      const { sandbox, writes } = createLongPlayback(100);
      const { state } = sandbox;
      let now = 100000;
      sandbox.Date = { now: () => now };
      const original = sandbox.patchImpl;
      const manual = () => state.manualProgressWrites.set("1:7", { verifying: true });
      state.accountVersion = 1;
      state.manualProgressWrites = new Map();
      await playTo(sandbox, [end - 1]);
      if (reason === "503") sandbox.patchImpl = rejectWith(503);
      if (reason === "429") sandbox.patchImpl = rejectWith(429, { retryAfterSeconds: 5 });
      if (reason === "auth") state.autoWatchAuthBlocked = true;
      if (reason === "segment") sandbox.recordCurrentCollectionSegmentProgressIfNeeded = async () => false;
      if (reason === "declined") sandbox.patchImpl = async () => false;
      if (reason === "manual") manual();
      if (reason === "manual during segment") sandbox.recordCurrentCollectionSegmentProgressIfNeeded = async () => {
        manual();
        return true;
      };
      await playTo(sandbox, [end]);
      assert.equal(state.autoEpisodeSyncLastKey, "", reason);
      assert.equal(sandbox.patchCalls, ["503", "429", "declined"].includes(reason) ? 1 : 0, reason);
      if (reason === "manual") assert.equal(sandbox.segmentRecordCalls, 0);
      if (reason !== "declined") await playTo(sandbox, [end]);
      assert.deepEqual(writes, []);
      now += 6500;
      state.autoWatchAuthBlocked = false;
      state.manualProgressWrites.clear();
      sandbox.recordCurrentCollectionSegmentProgressIfNeeded = async () => true;
      sandbox.patchImpl = original;
      const resumed = Math.min(end + 6.5, sandbox.video.duration);
      await playTo(sandbox, [resumed, resumed]);
      assert.deepEqual(writes, [end === 1440 ? 11 : 16], "retry exactly the completed episode after " + reason);
      assert.equal(state.autoWatchBoundary?.pending.size ?? 0, 0);
    }
  }
  for (const reason of ["seek", "route", "route pending", "subject", "account", "video", "timeline", "watched", "deleted", "jump"]) {
    const { sandbox, writes, listeners, detection } = createLongPlayback(100);
    const { state } = sandbox;
    let now = 100000;
    sandbox.Date = { now: () => now };
    const original = sandbox.patchImpl;
    sandbox.patchImpl = rejectWith(503);
    await playTo(sandbox, [1439, 1440]);
    assert.equal(state.autoWatchBoundary.pending.size, 1);
    sandbox.patchImpl = original;
    if (reason === "route") sandbox.routeRefreshSeq++;
    if (reason === "route pending") state.routeRefreshPending = true;
    if (reason === "subject") state.subjectId = 99;
    if (reason === "account") state.accountVersion = 9;
    if (reason === "video") sandbox.video = { ...sandbox.video };
    if (reason === "timeline") detection.timeline = { ...detection.timeline };
    if (reason === "seek") {
      listeners.seeking({ target: sandbox.video });
      listeners.seeked({ target: sandbox.video });
    }
    if (reason === "watched") sandbox.getEpisodeCollectionType = id => id === 11 ? 2 : 0;
    if (reason === "deleted") sandbox.hasCollection = () => false;
    now += 6500;
    const resumed = reason === "jump" ? 1800 : 1446.5;
    await playTo(sandbox, [resumed]);
    state.routeRefreshPending = false;
    sandbox.hasCollection = () => true;
    await playTo(sandbox, [resumed]);
    assert.deepEqual(writes, [], "discard stale retry on " + reason);
  }
  {
    const { sandbox, listeners, writes } = createLongPlayback(100);
    await playTo(sandbox, [1439]);
    sandbox.recordCurrentCollectionSegmentProgressIfNeeded = async () => {
      listeners.seeking({ target: sandbox.video });
      return true;
    };
    await playTo(sandbox, [1440]);
    assert.deepEqual(writes, [], "seeking during a segment check invalidates the pending write");
  }

  for (const threshold of [90, 100]) {
    const { sandbox, writes } = createLongPlayback(threshold);
    for (let second = 0; second <= sandbox.video.duration; second += 1) {
      await playTo(sandbox, [second]);
    }
    await playTo(sandbox, [8640, 8640]);
    assert.deepEqual(writes, [11, 12, 13, 14, 15, 16], "every episode must be written once at " + threshold + "%");
    assert.equal(sandbox.currentEpisode, null);
  }
  {
    const { sandbox, writes, listeners } = createLongPlayback(100);
    await playTo(sandbox, [1438, 1439, 1440.25]);
    assert.deepEqual(writes, [11]);
    assert.equal(sandbox.currentEpisode.id, 12, "the UI stays on the newly playing episode");
    await playTo(sandbox, [8638, 8639]);
    sandbox.video.currentTime = sandbox.video.duration;
    listeners.ended({ target: sandbox.video });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(writes, [11, 16], "ended samples the last boundary even if timeupdate was throttled");
  }
  for (const reason of ["jump", "seek", "reset", "unsafe", "blocked", "video", "subject", "timeline"]) {
    const { sandbox, writes, listeners, detection } = createLongPlayback(100);
    await playTo(sandbox, reason === "jump" ? [1, 2] : [8638, 8639]);
    if (reason === "seek") {
      listeners.seeking({ target: sandbox.video });
      sandbox.video.currentTime = 8640;
      listeners.seeked({ target: sandbox.video });
    }
    if (reason === "reset") sandbox.api.resetAutoWatchObservationState();
    if (reason === "unsafe") detection.autoMarkSafe = false;
    if (reason === "blocked") sandbox.state.autoWatchBlockedKey = "7:16:scope";
    if (reason === "video") sandbox.video = { ...sandbox.video };
    if (reason === "subject") sandbox.state.subjectId = 99;
    if (reason === "timeline") detection.timeline = { ...detection.timeline };
    await playTo(sandbox, [8640, 8640]);
    assert.deepEqual(writes, [], "do not complete across " + reason);
  }

  // 1b) Long-video inference uses the current setting against the inferred
  // episode's local progress, never the whole video's multi-hour progress.
  {
    const sandbox = createSandbox();
    sandbox.autoWatchThreshold = 80;
    sandbox.longVideoMode = true;
    sandbox.video.duration = 8 * 60 * 60;
    sandbox.video.currentTime = 5 * 60 * 60;
    sandbox.seekGuess = {
      active: true,
      episode: { id: 11 },
      episodeNo: 1,
      autoMarkSafe: true,
      episodeDuration: 1000,
      episodeElapsed: 790,
    };
    await sandbox.api.checkAutoWatchProgress();
    assert.equal(sandbox.patchCalls, 0, "79% of the inferred episode must stay below an 80% setting");
    sandbox.video.currentTime += 10;
    sandbox.seekGuess = { ...sandbox.seekGuess, episodeElapsed: 800 };
    await sandbox.api.checkAutoWatchProgress();
    assert.equal(sandbox.patchCalls, 1, "80% of the inferred episode must use the shared 80% setting");
  }

  // 1c) A multi-hour whole-video position cannot mark a newly inferred episode.
  {
    const sandbox = createSandbox();
    sandbox.longVideoMode = true;
    sandbox.video.duration = 8 * 60 * 60;
    sandbox.video.currentTime = 5 * 60 * 60;
    sandbox.seekGuess = {
      active: true,
      episode: { id: 11 },
      episodeNo: 6,
      autoMarkSafe: true,
      episodeDuration: 1000,
      episodeElapsed: 10,
    };
    await sandbox.api.checkAutoWatchProgress();
    assert.equal(sandbox.patchCalls, 0, "1% local progress must not inherit the whole video's percentage");
  }

  // 1d) A blocked jump must not even record a split-collection segment.
  {
    const sandbox = createSandbox();
    sandbox.video.currentTime = 7200;
    await sandbox.api.checkAutoWatchProgress();
    assert.equal(sandbox.state.autoWatchBlockedKey, "7:11:scope");
    assert.equal(sandbox.segmentRecordCalls, 0, "jump-blocked playback must be checked before segment progress is stored");
    assert.equal(sandbox.patchCalls, 0);
  }

  // 1e) Pause and long-video safety switches remain hard gates.
  {
    const paused = createSandbox();
    paused.autoProgressDisabled = true;
    paused.video.currentTime = 7200;
    await paused.api.checkAutoWatchProgress();
    assert.equal(paused.patchCalls, 0, "the per-video pause switch must disable automatic marking");

    const unsafe = createSandbox();
    unsafe.longVideoMode = true;
    unsafe.video.currentTime = 1000;
    unsafe.seekGuess = {
      active: true,
      episode: { id: 11 },
      autoMarkSafe: false,
      episodeDuration: 1000,
      episodeElapsed: 1000,
    };
    await unsafe.api.checkAutoWatchProgress();
    assert.equal(unsafe.patchCalls, 0, "an unsafe inferred timeline must never mark even at 100%");
  }

  // 2a) 401 blocks auto-marking and repeated timeupdate checks do not retry.
  const authSandbox = createSandbox();
  {
    authSandbox.patchImpl = rejectWith(401);
    await crossThresholdNaturally(authSandbox);
    assert.equal(authSandbox.patchCalls, 1);
    assert.equal(authSandbox.state.autoWatchAuthBlocked, true);
    assert.match(authSandbox.state.error, /401/);
    const rendersAfterBlock = authSandbox.renderCount;
    await playTo(authSandbox, [7300, 7400, 7500, 7600]);
    assert.equal(authSandbox.patchCalls, 1, "auth-blocked checks must not retry");
    assert.equal(authSandbox.renderCount, rendersAfterBlock, "blocked gates must not re-render at timeupdate frequency");
  }

  // 2b) 403 follows the same gate.
  {
    const sandbox = createSandbox();
    sandbox.patchImpl = rejectWith(403);
    sandbox.state.busy = true;
    sandbox.state.message = "正在标记已看章节...";
    await crossThresholdNaturally(sandbox);
    assert.equal(sandbox.state.autoWatchAuthBlocked, true);
    assert.match(sandbox.state.error, /403/);
    assert.equal(sandbox.state.busy, true, "an automatic failure cannot finish the foreground operation");
    assert.equal(sandbox.state.message, "正在标记已看章节...");
    await playTo(sandbox, [7300, 7400]);
    assert.equal(sandbox.patchCalls, 1);
  }

  // 3) Releasing the gate after a token change allows exactly one recovery write.
  {
    authSandbox.state.autoWatchAuthBlocked = false; // what the token-change paths set
    authSandbox.state.error = "";
    authSandbox.patchImpl = async () => {};
    await playTo(authSandbox, [7200]);
    assert.equal(authSandbox.patchCalls, 2, "auto-marking must resume once the token is fixed");
    assert.equal(authSandbox.state.autoEpisodeSyncLastKey, "7:11:scope");
    await playTo(authSandbox, [7300]);
    assert.equal(authSandbox.patchCalls, 2, "recovery must not double-mark");
  }

  // 4a) 429 with Retry-After gates until retryAt, then recovers at most once.
  {
    const sandbox = createSandbox();
    sandbox.patchImpl = rejectWith(429, { retryAfterSeconds: 45 });
    await crossThresholdNaturally(sandbox);
    assert.equal(sandbox.patchCalls, 1);
    const retryAt = sandbox.state.autoWatchRateLimitRetryAt;
    assert.ok(retryAt > Date.now() + 40000 && retryAt <= Date.now() + 46000, `retryAt must honor Retry-After, got ${retryAt - Date.now()}ms`);
    assert.match(sandbox.state.error, /429/);
    await playTo(sandbox, [7300, 7400]);
    assert.equal(sandbox.patchCalls, 1, "rate-limit gate must block retries before retryAt");
    sandbox.state.autoWatchRateLimitRetryAt = Date.now() - 1;
    sandbox.patchImpl = async () => {};
    await playTo(sandbox, [7200]);
    assert.equal(sandbox.patchCalls, 2, "after retryAt exactly one recovery write may happen");
    await playTo(sandbox, [7300, 7400]);
    assert.equal(sandbox.patchCalls, 2, "recovery after 429 must not double-mark");
  }

  // 4b) 429 without a usable Retry-After falls back to the default cooldown.
  {
    const sandbox = createSandbox();
    sandbox.patchImpl = rejectWith(429);
    await crossThresholdNaturally(sandbox);
    const expectedMs = GATING_CONSTANTS.AUTO_WATCH_RATE_LIMIT_DEFAULT_SECONDS * 1000;
    const remaining = sandbox.state.autoWatchRateLimitRetryAt - Date.now();
    assert.ok(remaining > expectedMs - 5000 && remaining <= expectedMs, `missing Retry-After must use the default cooldown, got ${remaining}ms`);
  }

  // 4c) makeApiError attaches retryAfterSeconds parsed from response headers.
  {
    const sandbox = createSandbox();
    const error = sandbox.api.makeApiError({ status: 429, responseHeaders: "content-type: application/json\r\nretry-after: 30\r\n", response: { description: "rate" } });
    assert.equal(error.status, 429);
    assert.equal(error.retryAfterSeconds, 30);
    const future = new Date(Date.now() + 45000).toUTCString();
    const dateSeconds = sandbox.api.parseRetryAfterSeconds({ responseHeaders: `Retry-After: ${future}\n` });
    assert.ok(dateSeconds > 40 && dateSeconds <= 45, `HTTP-date Retry-After must parse, got ${dateSeconds}`);
    assert.equal(sandbox.api.parseRetryAfterSeconds({ responseHeaders: "retry-after: soon\n" }), null);
    assert.equal(sandbox.api.parseRetryAfterSeconds({ responseHeaders: "" }), null);
    assert.equal(sandbox.api.parseRetryAfterSeconds({}), null);
  }

  // 5) Network errors cool down between rounds and circuit-break at the limit.
  const networkSandbox = createSandbox();
  {
    networkSandbox.patchImpl = rejectWith(0);
    await crossThresholdNaturally(networkSandbox);
    assert.equal(networkSandbox.patchCalls, 1);
    const syncKey = "7:11:scope";
    let record = networkSandbox.state.autoWatchFailures[syncKey];
    assert.equal(record.count, 1);
    assert.ok(record.retryAt > Date.now(), "a failed round must schedule a cooldown");
    assert.equal(record.circuitOpen, false);
    await playTo(networkSandbox, [7300, 7400]);
    assert.equal(networkSandbox.patchCalls, 1, "cooldown must prevent an immediate next round");

    record.retryAt = Date.now() - 1;
    await playTo(networkSandbox, [7200]);
    assert.equal(networkSandbox.patchCalls, 2, "retry is allowed once the cooldown expires");
    record = networkSandbox.state.autoWatchFailures[syncKey];
    assert.equal(record.count, 2);
    const expectedSecondCooldown = GATING_CONSTANTS.AUTO_WATCH_FAILURE_COOLDOWN_BASE_MS * 2;
    assert.ok(record.retryAt - Date.now() > expectedSecondCooldown - 5000, "backoff must grow exponentially");

    record.retryAt = Date.now() - 1;
    await playTo(networkSandbox, [7200]);
    assert.equal(networkSandbox.patchCalls, 3);
    record = networkSandbox.state.autoWatchFailures[syncKey];
    assert.equal(record.count, GATING_CONSTANTS.AUTO_WATCH_MAX_FAILURE_ROUNDS);
    assert.equal(record.circuitOpen, true, "reaching the failure limit must open the circuit");
    assert.match(networkSandbox.state.error, /熔断/);
    record.retryAt = 0;
    await playTo(networkSandbox, [7200, 7300]);
    assert.equal(networkSandbox.patchCalls, 3, "an open circuit must not retry");
  }

  // 5b) 5xx errors share the same bounded retry path.
  {
    const sandbox = createSandbox();
    sandbox.patchImpl = rejectWith(500);
    await crossThresholdNaturally(sandbox);
    assert.equal(sandbox.patchCalls, 1);
    const record = sandbox.state.autoWatchFailures["7:11:scope"];
    assert.equal(record.count, 1);
    await playTo(sandbox, [7300]);
    assert.equal(sandbox.patchCalls, 1, "5xx must cool down instead of storming");
  }

  // 6) A later success clears the failure state.
  {
    const sandbox = createSandbox();
    sandbox.patchImpl = rejectWith(0);
    await crossThresholdNaturally(sandbox);
    assert.equal(sandbox.state.autoWatchFailures["7:11:scope"].count, 1);
    sandbox.state.autoWatchFailures["7:11:scope"].retryAt = Date.now() - 1;
    sandbox.patchImpl = async () => {};
    await playTo(sandbox, [7200]);
    assert.equal(sandbox.patchCalls, 2);
    assert.equal(sandbox.state.autoWatchFailures["7:11:scope"], undefined, "success must clear the failure record");
    assert.equal(sandbox.state.autoWatchAuthBlocked, false);
    assert.equal(sandbox.state.error, "");
  }

  // 7) A new syncKey is not blocked by the previous episode's circuit.
  {
    networkSandbox.currentEpisode = { id: 12, sort: 2 };
    networkSandbox.patchImpl = async () => {};
    networkSandbox.api.resetAutoWatchObservationState();
    await crossThresholdNaturally(networkSandbox);
    assert.equal(networkSandbox.patchCalls, 4, "a new episode must not inherit the old episode's circuit");
    assert.equal(networkSandbox.state.autoWatchFailures["7:11:scope"].circuitOpen, true, "the old episode stays circuit-open");
    assert.equal(networkSandbox.state.autoEpisodeSyncLastKey, "7:12:scope");
  }

  // 8) Leaving the watch routes stops checks; returning resumes them.
  {
    const sandbox = createSandbox();
    await playTo(sandbox, [100]);
    sandbox.location = new URL("https://www.bilibili.com/");
    await playTo(sandbox, [7000, 7100, 7200]);
    assert.equal(sandbox.patchCalls, 0, "checks must stop outside /video/* and /bangumi/play/*");
    sandbox.location = new URL("https://www.bilibili.com/video/BV1TEST");
    sandbox.api.resetAutoWatchObservationState();
    await crossThresholdNaturally(sandbox);
    assert.equal(sandbox.patchCalls, 1, "checks must resume on a supported page");
  }

  // -------------------------------------------------------------------------
  // Seek safety (handleAutoWatchSeekEnd executed directly).
  // -------------------------------------------------------------------------

  function primeSeek(sandbox, start = 1000, end = 1300) {
    sandbox.video.duration = 1440;
    sandbox.state.autoWatchSeekStartTime = start;
    sandbox.state.autoWatchBlockedKey = "";
    sandbox.video.currentTime = end;
  }

  // Auto-progress disabled: seek bookkeeping is dropped and nothing is blocked.
  {
    const sandbox = createSandbox();
    sandbox.autoProgressDisabled = true;
    primeSeek(sandbox);
    sandbox.api.handleAutoWatchSeekEnd(sandbox.video);
    assert.equal(sandbox.state.autoWatchSeekStartTime, null);
    assert.equal(sandbox.state.autoWatchBlockedKey, "");
  }

  // Confirmed long-video mode: missing guess must return without blocking.
  {
    const sandbox = createSandbox();
    sandbox.longVideoMode = true;
    sandbox.seekGuess = null;
    primeSeek(sandbox);
    sandbox.api.handleAutoWatchSeekEnd(sandbox.video);
    assert.equal(sandbox.state.autoWatchBlockedKey, "", "missing guess must not block or mark");
  }

  // Confirmed long-video mode: a guess without an episode (prelude/outro) returns.
  {
    const sandbox = createSandbox();
    sandbox.longVideoMode = true;
    sandbox.seekGuess = { active: true, episode: null, autoMarkSafe: false };
    primeSeek(sandbox);
    sandbox.api.handleAutoWatchSeekEnd(sandbox.video);
    assert.equal(sandbox.state.autoWatchBlockedKey, "");
  }

  // Confirmed long-video mode: an unsafe guess must return.
  {
    const sandbox = createSandbox();
    sandbox.longVideoMode = true;
    sandbox.seekGuess = { active: true, episode: { id: 5 }, autoMarkSafe: false, episodeDuration: 1440, episodeElapsed: 1300 };
    primeSeek(sandbox);
    sandbox.api.handleAutoWatchSeekEnd(sandbox.video);
    assert.equal(sandbox.state.autoWatchBlockedKey, "", "unsafe guesses must never gate or trigger marks");
  }

  // Confirmed long-video mode with a safe guess: a large forward jump past the
  // threshold blocks the current syncKey.
  {
    const sandbox = createSandbox();
    sandbox.longVideoMode = true;
    sandbox.seekGuess = { active: true, episode: { id: 11 }, autoMarkSafe: true, episodeDuration: 1440, episodeElapsed: 1300 };
    primeSeek(sandbox);
    sandbox.api.handleAutoWatchSeekEnd(sandbox.video);
    assert.equal(sandbox.state.autoWatchBlockedKey, "7:11:scope", "large forward jumps past the threshold stay blocked");
  }

  // A large forward jump landing below the threshold remains blocked later;
  // seeking backward below the threshold explicitly releases it.
  {
    const sandbox = createSandbox();
    sandbox.autoWatchThreshold = 80;
    sandbox.longVideoMode = true;
    sandbox.seekGuess = { active: true, episode: { id: 11 }, autoMarkSafe: true, episodeDuration: 1000, episodeElapsed: 400 };
    primeSeek(sandbox, 1000, 1300);
    sandbox.api.handleAutoWatchSeekEnd(sandbox.video);
    assert.equal(sandbox.state.autoWatchBlockedKey, "7:11:scope", "a five-minute jump is blocked even when it lands at only 40%");
    await sandbox.api.checkAutoWatchProgress();
    assert.equal(sandbox.state.autoWatchBlockedKey, "7:11:scope", "playing onward below 80% must not silently clear the jump block");

    sandbox.state.autoWatchSeekStartTime = 1300;
    sandbox.video.currentTime = 1100;
    sandbox.seekGuess = { ...sandbox.seekGuess, episodeElapsed: 200 };
    sandbox.api.handleAutoWatchSeekEnd(sandbox.video);
    await sandbox.api.checkAutoWatchProgress();
    assert.equal(sandbox.state.autoWatchBlockedKey, "", "seeking backward below the threshold allows a fresh natural watch");
  }

  // Normal video mode: the same jump blocks; a small jump does not.
  {
    const sandbox = createSandbox();
    primeSeek(sandbox);
    sandbox.api.handleAutoWatchSeekEnd(sandbox.video);
    assert.equal(sandbox.state.autoWatchBlockedKey, "7:11:scope");

    const smallJump = createSandbox();
    primeSeek(smallJump, 1200, 1300);
    smallJump.api.handleAutoWatchSeekEnd(smallJump.video);
    assert.equal(smallJump.state.autoWatchBlockedKey, "", "small seeks must not block");
  }

  // -------------------------------------------------------------------------
  // Timeupdate jump discrimination (updateAutoWatchJumpState).
  // Explicit seeks stay blocked via seeked; natural gaps must not.
  // -------------------------------------------------------------------------

  {
    const sandbox = createSandbox();
    const now = Date.now();
    sandbox.state.autoWatchLastVideoKey = "7:11:scope";
    sandbox.state.autoWatchLastVideoTime = 100;
    sandbox.state.autoWatchLastObservedAt = now - 360_000; // 6 minutes of wall clock
    sandbox.video.currentTime = 100 + 360; // ~1x natural playback
    sandbox.api.updateAutoWatchJumpState(sandbox.video, "7:11:scope", 10);
    assert.equal(sandbox.state.autoWatchBlockedKey, "", "timer-throttled natural advance must not block");
  }

  {
    const sandbox = createSandbox();
    const now = Date.now();
    sandbox.state.autoWatchLastVideoKey = "7:11:scope";
    sandbox.state.autoWatchLastVideoTime = 100;
    sandbox.state.autoWatchLastObservedAt = now - 1000; // 1s wall clock
    sandbox.state.autoWatchSawHiddenSinceLastObservation = true;
    sandbox.video.currentTime = 100 + 400; // large video gap after background
    sandbox.api.updateAutoWatchJumpState(sandbox.video, "7:11:scope", 15);
    assert.equal(sandbox.state.autoWatchBlockedKey, "", "background/tab-restore gaps must not block");
  }

  {
    const sandbox = createSandbox();
    const now = Date.now();
    sandbox.state.autoWatchLastVideoKey = "7:11:scope";
    sandbox.state.autoWatchLastVideoTime = 100;
    sandbox.state.autoWatchLastObservedAt = now - 200; // tiny wall clock
    sandbox.video.currentTime = 100 + 400; // 400s silent jump
    sandbox.api.updateAutoWatchJumpState(sandbox.video, "7:11:scope", 15);
    assert.equal(
      sandbox.state.autoWatchBlockedKey,
      "7:11:scope",
      "a silent large jump with short wall time must block even below the auto-watch threshold",
    );
  }

  {
    const sandbox = createSandbox();
    sandbox.api.updateAutoWatchJumpState({ currentTime: 7200 }, "7:11:scope", 50);
    assert.equal(sandbox.state.autoWatchBlockedKey, "7:11:scope", "first observation at/above threshold stays blocked");
  }
});
