"use strict";

// Persistent OP/ED controls use the settings duration without a hover slider.
// Legacy per-subject seconds and visibility preferences stay compatible.

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  USERSCRIPT_PATH,
  EXTENSION_PATH,
  readSource,
  extractFunction,
  extractConstants,
  extractObjectConstant,
  runInSandbox,
} = require("./_source");

const userscriptSource = readSource(USERSCRIPT_PATH);
const extensionSource = readSource(EXTENSION_PATH);

const CONFIG_FUNCTIONS = [
  "getOpedSkipConfig",
  "getGlobalOpedSkipSeconds",
  "hasOpedSkipSecondsOverride",
  "setOpedSkipEnabled",
  "clearOpedSkipSecondsOverride",
  "normalizeOpedSkipSeconds",
];

// Userscript and extension must keep this logic mirrored byte-for-byte.
for (const name of CONFIG_FUNCTIONS) {
  assert.equal(
    extractFunction(extensionSource, name),
    extractFunction(userscriptSource, name),
    `${name} must stay identical between userscript and extension`,
  );
}

// The button UI layer must stay mirrored too; real DOM interactions
// are additionally exercised by the isolated browser QA fixture.
const BUTTON_UI_FUNCTIONS = [
  "refreshOpedSkipButton",
  "findOpedSkipButtonPlacement",
  "shouldShowOpedSkipButton",
  "skipOpedForActiveVideo",
  "handleOpedSkipButtonClick",
  "handleOpedSkipButtonMouseDown",
  "handleOpedSkipButtonKeydown",
];
for (const name of BUTTON_UI_FUNCTIONS) {
  assert.equal(
    extractFunction(extensionSource, name),
    extractFunction(userscriptSource, name),
    `${name} must stay identical between userscript and extension`,
  );
}

const CONSTANTS = ["DEFAULT_OPED_SKIP_SECONDS", "AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS"];
for (const source of [userscriptSource, extensionSource]) {
  assert.equal(extractConstants(source, CONSTANTS).DEFAULT_OPED_SKIP_SECONDS, 85);
}

function buildApi(source) {
  const constants = extractConstants(source, CONSTANTS);
  const sandbox = {
    ...constants,
    state: { subjectId: 0, opedSkips: {}, opedSkipSeconds: constants.DEFAULT_OPED_SKIP_SECONDS },
    isVideoCollectionSelectionAheadOfRoute: () => false,
  };
  const code = CONFIG_FUNCTIONS.map((name) => extractFunction(source, name)).join("\n");
  runInSandbox(`${code}\n;globalThis.api = { ${CONFIG_FUNCTIONS.join(", ")} };`, sandbox);
  return { api: sandbox.api, state: sandbox.state, sandbox };
}

// vm-realm objects fail deepStrictEqual prototypes; compare plain snapshots.
const snapshot = (value) => JSON.parse(JSON.stringify(value));

for (const [label, source] of [["userscript", userscriptSource], ["extension", extensionSource]]) {
  test(`${label}: the skip control recognizes three-digit time labels`, () => {
    const { isOpedSkipTimeText } = runInSandbox(extractFunction(source, "isOpedSkipTimeText"), {});
    assert.equal(isOpedSkipTimeText("123:01 / 180:42"), true);
    assert.equal(isOpedSkipTimeText("0:02 / 105:01:02 跳OP/ED"), true);
    assert.equal(isOpedSkipTimeText("1234:01 / 180:42"), false);
  });

  const { api, state } = buildApi(source);
  state.subjectId = 123;

  // No entry: falls back to the global default, enabled by default.
  assert.deepEqual(snapshot(api.getOpedSkipConfig()), { enabled: true, seconds: 85 }, label);

  // Legacy per-subject entry keeps acting as an override.
  state.opedSkips = { "123": { enabled: false, seconds: 90 } };
  assert.deepEqual(snapshot(api.getOpedSkipConfig()), { enabled: false, seconds: 90 }, label);
  state.opedSkipSeconds = 40;
  assert.equal(api.getOpedSkipConfig().seconds, 90, `${label}: override ignores global changes`);
  assert.equal(api.hasOpedSkipSecondsOverride(), true, label);

  // Entry without seconds follows the global default.
  state.opedSkips = { "123": { enabled: false } };
  assert.deepEqual(snapshot(api.getOpedSkipConfig()), { enabled: false, seconds: 40 }, label);
  assert.equal(api.hasOpedSkipSecondsOverride(), false, label);

  // Clearing a legacy override preserves the visibility setting.
  state.opedSkips["123"].seconds = 65;
  api.clearOpedSkipSecondsOverride();
  assert.deepEqual(snapshot(state.opedSkips["123"]), { enabled: false }, label);
  assert.equal(api.getOpedSkipConfig().seconds, 40, label);
  assert.equal(api.hasOpedSkipSecondsOverride(), false, label);
  api.clearOpedSkipSecondsOverride();
  assert.deepEqual(snapshot(state.opedSkips["123"]), { enabled: false }, label);

  // Toggling visibility preserves an existing duration override.
  state.opedSkips["123"].seconds = 75;
  api.setOpedSkipEnabled(true);
  assert.deepEqual(snapshot(state.opedSkips["123"]), { enabled: true, seconds: 75 }, label);

  // Global seconds normalization still accepts the wider 1-600 range.
  state.opedSkipSeconds = 150;
  assert.equal(api.getGlobalOpedSkipSeconds(), 150, label);
  assert.equal(api.getOpedSkipConfig().seconds, 75, `${label}: override wins over wide global`);
}

// Buttons keep keyboard activation while no hover slider can change settings.
for (const [label, source] of [["userscript", userscriptSource], ["extension", extensionSource]]) {
  const refreshBlock = extractFunction(source, "refreshOpedSkipButton");
  assert.match(refreshBlock, /label\.setAttribute\("role", "button"\)/, label);
  assert.match(refreshBlock, /label\.addEventListener\("keydown", handleOpedSkipButtonKeydown, true\)/, label);
  assert.ok(!source.includes("oped-hover-slider"), label);
  assert.ok(!source.includes("handleOpedHoverSliderChange"), label);
}

// Settings dialog: the seconds input binds the global value and stays enabled
// even without a bound subject.
for (const [label, source] of [["userscript", userscriptSource], ["extension", extensionSource]]) {
  const renderBlock = extractFunction(source, "renderSettingsDialog");
  assert.match(
    renderBlock,
    /data-role="settings-oped-skip-seconds" value="\$\{getGlobalOpedSkipSeconds\(\)\}">/,
    `${label}: settings seconds input must render the global value`,
  );
  assert.ok(
    !/settings-oped-skip-seconds"[^>]*disabled/.test(renderBlock),
    `${label}: settings seconds input must not be subject-gated anymore`,
  );
  assert.ok(
    !/settings-oped-skip-enabled"[^>]*disabled/.test(renderBlock),
    `${label}: unbound pages can change the default button visibility`,
  );
}

// Unbound video pages have working skip controls, not just a visible label.
for (const [label, source] of [["userscript", userscriptSource], ["extension", extensionSource]]) {
  const { api, state, sandbox } = buildApi(source);
  const writes = [];
  const video = { currentTime: 10, duration: 300 };
  Object.assign(sandbox, {
    STORAGE: extractObjectConstant(source, "STORAGE"),
    OPED_SKIP_BUTTON_CLASS: "biligumi-oped-skip-btn",
    getActiveVideoElement: () => video,
    render: () => {},
    showError: (error) => { throw error; },
    writeValue: (key, value) => writes.push([key, value]),
    writeJsonValue: (key, value) => writes.push([key, snapshot(value)]),
    document: { title: "普通视频", pictureInPictureElement: null },
    location: { href: "https://www.bilibili.com/video/BV1test" },
    notifyExtensionPageState: () => {},
    isCapturingOpedSkipHotkey: () => false,
    isEditableTarget: (target) => target.editable,
    getKeyboardEventHotkey: () => "Ctrl+Alt+ArrowRight",
  });
  const names = ["shouldShowOpedSkipButton", "skipOpedForActiveVideo"];
  if (label === "userscript") names.push("handleOpedSkipHotkey");
  if (label === "extension") names.push("executeExtensionOpedSkipCommand");
  runInSandbox(names.map((name) => extractFunction(source, name)).join("\n"), sandbox);
  state.opedSkipHotkey = "Ctrl+Alt+ArrowRight";
  assert.equal(sandbox.shouldShowOpedSkipButton(), true, `${label}: visible without a subject`);
  sandbox.skipOpedForActiveVideo();
  assert.equal(video.currentTime, 95, `${label}: unbound skip advances by the global duration`);
  assert.equal(state.autoWatchLastVideoTime, 95, `${label}: skip still updates the auto-watch baseline`);

  if (label === "userscript") {
    const event = { target: {}, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} };
    sandbox.handleOpedSkipHotkey(event);
    assert.equal(video.currentTime, 180, `${label}: unbound hotkey works`);
    sandbox.handleOpedSkipHotkey({ ...event, repeat: true });
    sandbox.handleOpedSkipHotkey({ ...event, target: { editable: true } });
    assert.equal(video.currentTime, 180, `${label}: repeated and editable-target keys are ignored`);
  } else {
    assert.doesNotMatch(source, /function (?:handleOpedSkipHotkey|captureOpedSkipHotkeyInput|setOpedSkipHotkeyInputValue)\(/);
    assert.equal(sandbox.executeExtensionOpedSkipCommand().ok, true);
    assert.equal(video.currentTime, 180);
  }

  state.opedSkips = { "123": { enabled: false, seconds: 90 } };
  assert.deepEqual(writes, [], label + ": button and hotkey never write duration settings");
  assert.equal(state.opedSkipSeconds, 85, label);
  video.currentTime = 280;
  sandbox.skipOpedForActiveVideo();
  assert.equal(video.currentTime, 300, `${label}: skip clamps to the video end`);
  assert.equal(state.message, "已跳过 20 秒。");
  video.currentTime = 10;
  for (const pending of ["route", "sidebar"]) {
    state.routeRefreshPending = pending === "route";
    sandbox.isVideoCollectionSelectionAheadOfRoute = () => pending === "sidebar";
    if (label === "extension") {
      const result = sandbox.executeExtensionOpedSkipCommand();
      assert.equal(result.handled, true);
      assert.equal(result.ok, false);
    } else sandbox.skipOpedForActiveVideo();
    assert.equal(video.currentTime, 10, `${label}: a pending ${pending} cannot use the old subject's duration`);
  }
  state.routeRefreshPending = false;
  sandbox.isVideoCollectionSelectionAheadOfRoute = () => false;

  api.setOpedSkipEnabled(false);
  assert.equal(sandbox.shouldShowOpedSkipButton(), false, `${label}: unbound default can be disabled`);
  video.currentTime = 10;
  sandbox.skipOpedForActiveVideo();
  assert.equal(video.currentTime, 10, `${label}: disabled controls cannot seek`);
  state.subjectId = 456;
  assert.equal(api.getOpedSkipConfig().enabled, false, `${label}: a new subject follows the default visibility`);
  api.setOpedSkipEnabled(true);
  assert.equal(sandbox.shouldShowOpedSkipButton(), true, `${label}: explicit subject preference overrides the default`);
  state.subjectId = 0;
  assert.equal(sandbox.shouldShowOpedSkipButton(), false, `${label}: leaving the subject restores the default`);
  api.setOpedSkipEnabled(true);
  state.subjectId = 123;
  assert.deepEqual(snapshot(api.getOpedSkipConfig()), { enabled: false, seconds: 90 }, `${label}: legacy subject preference remains intact`);
  state.subjectId = 0;
  assert.deepEqual(snapshot(api.getOpedSkipConfig()), { enabled: true, seconds: 85 }, `${label}: unbinding restores global controls`);
  assert.ok(!Object.hasOwn(state.opedSkips, "0") && !Object.hasOwn(state.opedSkips, ""), `${label}: no synthetic subject settings`);

  if (label === "extension") {
    assert.equal(sandbox.executeExtensionOpedSkipCommand().ok, true, "extension: actual browser-command entry point works without a binding");
    assert.equal(video.currentTime, 95);
    api.setOpedSkipEnabled(false);
    assert.deepEqual(snapshot(sandbox.executeExtensionOpedSkipCommand()), { ok: false, handled: true, reason: "disabled" });
    api.setOpedSkipEnabled(true);
    sandbox.getActiveVideoElement = () => null;
    assert.equal(sandbox.executeExtensionOpedSkipCommand().reason, "no-video");
  }
}

function makeVideo(currentTime, width) {
  return {
    currentTime, duration: 300, tagName: "VIDEO", readyState: 4, isConnected: true,
    clientWidth: width, clientHeight: width / 2, getBoundingClientRect() { return { width, height: width / 2 }; },
  };
}

for (const [label, source] of [["userscript", userscriptSource], ["extension", extensionSource]]) {
  test(label + ": an updated URL cannot use the previous selection's skip settings before route observers run", () => {
    const { sandbox, state } = buildApi(source);
    const video = makeVideo(10, 720);
    const names = ["getCurrentRouteSelectionKey", "getCurrentRouteKey", "getCurrentPartNoFromUrl",
      "shouldShowOpedSkipButton", "skipOpedForActiveVideo",
      label === "extension" ? "executeExtensionOpedSkipCommand" : "handleOpedSkipHotkey"];
    runInSandbox(names.map(name => extractFunction(source, name)).join("\n"), sandbox);
    Object.assign(sandbox, {
      URL, document: {}, getActiveVideoElement: () => video, notifyExtensionPageState() {}, render() {},
      isCapturingOpedSkipHotkey: () => false, isEditableTarget: () => false, getKeyboardEventHotkey: () => "K",
    });
    state.opedSkipHotkey = "K";
    state.opedSkips = { 101: { enabled: false }, 202: { enabled: true, seconds: 60 } };
    for (const [from, to] of [
      ["/video/BV1OLD", "/video/BV1NEW"],
      ["/video/BV1OLD?p=1", "/video/BV1OLD?p=2"],
      ["/bangumi/play/ep123", "/bangumi/play/ep124"],
    ]) {
      video.currentTime = 10;
      state.subjectId = 202;
      sandbox.location = new URL(from, "https://www.bilibili.com");
      state.routeSelectionKey = sandbox.getCurrentRouteSelectionKey();
      sandbox.location = new URL(to, sandbox.location);
      const selection = { path: sandbox.location.pathname, part: sandbox.getCurrentPartNoFromUrl() ?? 1 };
      const shortcut = () => label === "extension"
        ? sandbox.executeExtensionOpedSkipCommand(selection)
        : sandbox.handleOpedSkipHotkey({ key: "k", preventDefault() {}, stopPropagation() {} });
      const reply = shortcut();
      assert.equal(video.currentTime, 10, "shortcut during navigation to " + to);
      if (label === "extension") assert.deepEqual(snapshot(reply), { ok: false, handled: true, reason: "switching" });
      sandbox.skipOpedForActiveVideo();
      assert.equal(video.currentTime, 10, "button during navigation to " + to);
      state.routeSelectionKey = sandbox.getCurrentRouteSelectionKey();
      state.subjectId = 101;
      shortcut();
      assert.equal(video.currentTime, 10, "disabled after navigation");
      state.subjectId = 202;
      sandbox.location.searchParams.set("vd_source", "tracking");
      shortcut();
      assert.equal(video.currentTime, 70, "tracking changes alone do not block the current selection");
    }
  });
}

for (const [label, source] of [["userscript", userscriptSource], ["extension", extensionSource]]) {
  test(label + ": the skip button and playback tracker ignore a larger hidden player", () => {
    const { sandbox, state } = buildApi(source);
    const names = ["getActiveVideoElement", "skipOpedForActiveVideo", "handleOpedSkipButtonClick", "releaseOpedSkipButtonFocus",
      "canUsePlaybackSettings"];
    sandbox.isExtensionRuntimeAvailable = () => true;
    runInSandbox(names.map(name => extractFunction(source, name)).join("\n"), sandbox);
    const visible = makeVideo(10, 720);
    const hidden = { ...makeVideo(20, 1280), paused: true, style: {} };
    Object.assign(sandbox, {
      document: { visibilityState: "visible", querySelectorAll: () => [hidden, visible] },
      window: { getComputedStyle: node => node === hidden ? { visibility: "hidden" } : { visibility: "visible" } },
      render() {}, showError(error) { throw error; },
    });
    sandbox.handleOpedSkipButtonClick({
      preventDefault() {}, stopPropagation() {}, currentTarget: { getAttribute: () => null },
    });
    assert.deepEqual([visible.currentTime, hidden.currentTime], [95, 20]);
    assert.equal(state.autoWatchLastVideo, visible);
    sandbox.document.visibilityState = "hidden";
    assert.equal(sandbox.getActiveVideoElement(), visible, "a background tab still tracks its CSS-visible player");
    sandbox.window = {};
    for (const style of [{ visibility: "hidden" }, { visibility: "collapse" }, { display: "none" }, { opacity: "0" }]) {
      hidden.style = style;
      assert.equal(sandbox.getActiveVideoElement(), visible, "inline styles remain usable without getComputedStyle");
    }
    hidden.style = {};
    hidden.hidden = true;
    assert.equal(sandbox.getActiveVideoElement(), visible);
    hidden.hidden = false;
    hidden.isConnected = false;
    assert.equal(sandbox.getActiveVideoElement(), visible);
    hidden.isConnected = true;
    assert.equal(sandbox.getActiveVideoElement(), hidden, "a visible paused video can still be skipped");
    hidden.checkVisibility = options => !options.checkOpacity;
    assert.equal(sandbox.getActiveVideoElement(), visible, "a transparent ancestor hides an otherwise visible video");
    delete hidden.checkVisibility;
    const wrapper = { style: { opacity: "0" } };
    hidden.parentElement = { style: {}, parentElement: wrapper };
    sandbox.window.getComputedStyle = node => node.style || {};
    assert.equal(sandbox.getActiveVideoElement(), visible, "older browsers must also check the enclosing player");
    sandbox.skipOpedForActiveVideo();
    assert.deepEqual([visible.currentTime, hidden.currentTime], [180, 20]);
    wrapper.style.opacity = "0.5";
    assert.equal(sandbox.getActiveVideoElement(), hidden, "a partially faded player is still visible");
    wrapper.style.visibility = "hidden";
    hidden.style.visibility = "visible";
    assert.equal(sandbox.getActiveVideoElement(), hidden, "a child can override inherited visibility");
    hidden.style.visibility = "hidden";
    sandbox.document.querySelectorAll = () => [hidden];
    assert.equal(sandbox.getActiveVideoElement(), null);
  });

  test(label + ": skip targets the actual PiP video, even without page layout, while normal detection stays unchanged", () => {
    const { sandbox, state } = buildApi(source);
    const large = makeVideo(26, 720);
    const names = ["getActiveVideoElement", "shouldShowOpedSkipButton", "skipOpedForActiveVideo"];
    if (label === "extension") names.push("executeExtensionOpedSkipCommand");
    runInSandbox(names.map(name => extractFunction(source, name)).join("\n"), sandbox);
    Object.assign(sandbox, { render() {}, notifyExtensionPageState() {}, location: { href: "https://www.bilibili.com/video/BVtest" } });
    for (const width of [320, 0, 1280]) {
      const pip = makeVideo(7, width);
      if (width === 1280) pip.style = { visibility: "hidden" };
      sandbox.document = { pictureInPictureElement: pip, querySelectorAll: () => [pip, large] };
      state.autoWatchLastVideoTime = 26;
      assert.equal(sandbox.getActiveVideoElement(), large);
      if (label === "extension") {
        const reply = sandbox.executeExtensionOpedSkipCommand();
        assert.equal(reply.from, 7);
        assert.equal(reply.to, 92);
      } else sandbox.skipOpedForActiveVideo();
      assert.equal(pip.currentTime, 92);
      assert.equal(large.currentTime, 26);
      assert.equal(state.autoWatchLastVideoTime, 26);
    }
  });
}

test("extension: stale controls cannot use playback settings after extension reload", () => {
  let skips = 0, dialogs = 0, warnings = 0;
  const names = ["isExtensionRuntimeAvailable", "canUsePlaybackSettings", "handleOpedSkipButtonClick",
    "handleOpedSkipButtonKeydown", "openSettings"];
  const page = runInSandbox(names.map(name => extractFunction(extensionSource, name)).join("\n"), {
    chrome: { runtime: { id: "loaded" } }, state: {},
    skipOpedForActiveVideo() { skips++; }, releaseOpedSkipButtonFocus() {},
    mountModal() { dialogs++; }, renderSettingsDialog() {}, syncSettingsExtensionUpdateUi() {},
    checkExtensionUpdate: async () => {}, render() {}, showExtensionReloadRequired() { warnings++; },
  });
  const event = { preventDefault() {}, stopPropagation() {}, currentTarget: { getAttribute: () => null } };
  page.handleOpedSkipButtonClick(event);
  assert.equal(skips, 1);
  assert.equal(warnings, 0);
  delete page.chrome.runtime.id;
  page.handleOpedSkipButtonClick(event);
  page.handleOpedSkipButtonKeydown({ ...event, key: "Enter" });
  page.openSettings();
  assert.equal(skips, 1, "the invalidated tab can no longer trust cached skip preferences");
  assert.equal(dialogs, 0);
  assert.equal(warnings, 3);
});

test("extension: a video at the end, ignoring seeks or rejecting them consumes the command", () => {
  for (const reason of ["ended", "ignored", "rejected"]) {
    const { sandbox, state } = buildApi(extensionSource);
    const video = { duration: 300, get currentTime() { return reason === "ended" ? 300 : 12; },
      set currentTime(_) { if (reason === "rejected") throw new Error("cannot seek"); } };
    Object.assign(sandbox, {
      getActiveVideoElement: () => video, render() {}, notifyExtensionPageState() {}, showError(e) { state.error = e.message; },
      document: { pictureInPictureElement: null }, location: { href: "https://www.bilibili.com/video/BVtest" },
    });
    runInSandbox(["shouldShowOpedSkipButton", "skipOpedForActiveVideo", "executeExtensionOpedSkipCommand"]
      .map(name => extractFunction(extensionSource, name)).join("\n"), sandbox);
    const reply = sandbox.executeExtensionOpedSkipCommand();
    assert.equal(reply.ok, false, reason);
    assert.equal(reply.handled, true, reason);
    assert.doesNotMatch(state.message || "", /已跳过/);
    assert.equal(state.autoWatchLastVideoTime, undefined);
  }
});

// Placement: the button anchors to the rendered time label only. The bare
// bottom-left container fallback made it flash at the video corner on load.
for (const [label, source] of [["userscript", userscriptSource], ["extension", extensionSource]]) {
  const placementBlock = extractFunction(source, "findOpedSkipButtonPlacement");
  assert.ok(
    !/control-bottom-left/.test(placementBlock),
    `${label}: placement must not fall back to the bare bottom-left container`,
  );
}

for (const [label, source] of [["userscript", userscriptSource], ["extension", extensionSource]]) {
  test(`${label}: unbound settings save and reset persist the default controls`, async () => {
    const { api, state, sandbox } = buildApi(source);
    const store = {};
    const noop = () => {};
    const inputs = {
      "settings-oped-skip-enabled": { checked: false },
      "settings-oped-skip-seconds": { value: "45" },
      "settings-oped-skip-hotkey": { value: "", dataset: {} },
    };
    const settings = { querySelector: (selector) => inputs[selector.match(/settings-[\w-]+/)[0]] || null };
    Object.assign(state, {
      token: "", whitelist: [], whitelistLabels: {}, longVideoEpisodeOffsets: {}, autoWatchThresholds: {},
      characterStripEnabled: false, subjectInfoPanelEnabled: false, longVideoEpisodeGuessEnabled: false,
      opedSkips: { "123": { enabled: false, seconds: 90 } },
    });
    const write = (key, value) => { store[key] = snapshot(value); };
    Object.assign(sandbox, {
      STORAGE: extractObjectConstant(source, "STORAGE"), SETTINGS_ID: "settings",
      ...extractConstants(source, ["DEFAULT_CHARACTER_STRIP_ENABLED", "DEFAULT_SUBJECT_INFO_PANEL_ENABLED", "DEFAULT_AUTO_WATCH_THRESHOLD",
        ...(label === "userscript" ? ["DEFAULT_OPED_SKIP_HOTKEY"] : [])]),
      document: { getElementById: () => settings }, isSettingsDialogOpen: () => true,
      normalizeAccessTokenInput: () => "", isValidAccessToken: () => false,
      getApiRelayAutoFallbackSetting: () => false, getLongVideoSettingsContext: () => ({ ownerKey: "" }),
      parseTimecode: () => 0, normalizeLongVideoOffsetSeconds: () => 0,
      normalizeAutoWatchThreshold: () => 80, normalizeHotkey: () => "", formatHotkey: String,
      parseWhitelistInput: () => ({ items: [], labels: {} }), pruneWhitelistLabels: () => ({}),
      setAccessTokenState: (token) => { state.token = token; },
      requestInlineConfirm: async () => true,
      settingsPersistQueue: Promise.resolve(), withBindingsLock: callback => callback(), getAutoWatchScopeKey: () => "scope",
      settingsDialogSnapshots: new WeakMap(), getAutoWatchThreshold: () => 80, formatWhitelistForSettings: () => "",
      readValueFresh: async (key, fallback) => store[key] ?? fallback,
      readJsonValueFresh: async (key, fallback) => snapshot(key === sandbox.STORAGE.opedSkips ? state.opedSkips : fallback),
      writeSettingsValues: async (values, committed) => {
        for (const [key, value] of Object.entries(values)) {
          store[key] = value.startsWith("{") || value.startsWith("[") ? JSON.parse(value) : value;
          committed(key);
        }
      },
      writeValue: write, writeJsonValue: write, writeListValue: write,
      writeValueAsync: async (...args) => write(...args),
      writeJsonValueAsync: async (...args) => write(...args), writeListValueAsync: async (...args) => write(...args),
    });
    for (const name of ["setAutoWatchThreshold", "refreshSettingsTokenHelp", "updateAutoWatchThresholdPreview", "syncSubjectInfoPanel", "syncCharacterStrip", "layoutPanelWithoutOwningBiliDom", "refreshOpedSkipButton", "resetAutoWatchObservationState", "remountSettingsDialog", "render"]) sandbox[name] = noop;
    runInSandbox(
      extractFunction(source, "applySettingsFromDialog", { async: true })
      + ["isInitialRecord", "normalizeStoredMap", "initialNumber", "initialOpedSkip"].map(name => extractFunction(source, name)).join("\n")
      + extractFunction(source, "getSettingsDialogSnapshot")
      + extractFunction(source, "beginApiRelayRevocation")
      + extractFunction(source, "syncApiRelayAutoFallbackFromStorage")
      + extractFunction(source, "persistDialogSettings", { async: true })
      + extractFunction(source, "readSettingsHotkey")
      + extractFunction(source, "stageDefaultSettingsHotkey")
      + extractFunction(source, "applyOpedSkipDefaults")
      + extractFunction(source, "finishSettingsReset")
      + extractFunction(source, "resetSettingsToDefaults", { async: true })
      + extractFunction(source, "persistSettingsReset", { async: true }), sandbox,
    );
    assert.equal(await sandbox.applySettingsFromDialog(), true);
    assert.deepEqual(store[sandbox.STORAGE.opedSkips], {
      "123": { enabled: false, seconds: 90 }, default: { enabled: false },
    });
    assert.equal(store[sandbox.STORAGE.opedSkipSeconds], "45");
    const reloaded = buildApi(source);
    reloaded.state.opedSkips = store[sandbox.STORAGE.opedSkips];
    reloaded.state.opedSkipSeconds = store[sandbox.STORAGE.opedSkipSeconds];
    assert.deepEqual(snapshot(reloaded.api.getOpedSkipConfig()), { enabled: false, seconds: 45 });

    await sandbox.resetSettingsToDefaults();
    assert.deepEqual(snapshot(api.getOpedSkipConfig()), { enabled: true, seconds: 85 });
    assert.deepEqual(store[sandbox.STORAGE.opedSkips], {
      "123": { enabled: false, seconds: 90 }, default: { enabled: true },
    });
    assert.equal(store[sandbox.STORAGE.opedSkipSeconds], "85");

    state.opedSkips.default.enabled = false;
    state.opedSkips["456"] = { enabled: false, seconds: 60 };
    state.subjectId = 123;
    // Opening settings on the bound page captures the new subject.
    sandbox.settingsDialogSnapshots.delete(settings);
    sandbox.getSettingsDialogSnapshot(settings);
    await sandbox.resetSettingsToDefaults();
    assert.deepEqual(store[sandbox.STORAGE.opedSkips], {
      "123": { enabled: true }, "456": { enabled: false, seconds: 60 }, default: { enabled: true },
    }, "reset from a bound page restores the global default and current subject, preserving other subjects");
    state.subjectId = 0;
    assert.equal(api.getOpedSkipConfig().enabled, true);
  });
}

console.log("oped skip config tests passed");
