"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const {
  USERSCRIPT_PATH,
  EXTENSION_PATH,
  readSource,
  extractFunction,
} = require("./_source");

const repoRoot = path.resolve(__dirname, "..");
const userscriptSource = readSource(USERSCRIPT_PATH);
const extensionSource = readSource(EXTENSION_PATH);
const backgroundSource = fs.readFileSync(path.join(repoRoot, "extension", "background.js"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, "extension", "manifest.json"), "utf8"));

for (const name of [
  "createBgmApiRelayScope",
  "replaceBgmApiRelayScope",
  "isBgmApiRelayScopeActive",
  "isBgmApiRelayConsumerCurrent",
  "pruneBgmApiRelayPrompt",
  "getCurrentBgmApiRelayRetryNotice",
  "finishBgmApiRelayScope",
  "getApiRelayAutoFallbackSetting",
  "requestBgmApiFallbackChoice",
  "renderBgmApiRelayPrompt",
  "renderBgmApiRelayRetryNotice",
  "dismissBgmApiRelayRetryNotice",
  "isBehindDialog",
  "mountBgmApiRelayPrompt",
  "handleBgmApiRelayKeydown",
  "settleBgmApiRelayPrompt",
  "removeBgmApiRelayPrompt",
  "bgmRequest",
  "applyBgmApiRequestScope",
  "renderBgmApiRetryNotice",
  "isBgmApiRetryContextCurrent",
  "captureBgmApiRetryContext",
  "buildBgmApiUrl",
  "makeNetworkError",
  "isRelayEligibleTransportError",
  "isExpectedBgmApiFinalUrl",
]) {
  assert.equal(
    extractFunction(extensionSource, name),
    extractFunction(userscriptSource, name),
    name + " must stay identical between userscript and extension",
  );
}
assert.equal(
  extractFunction(extensionSource, "retryBgmApiRelayNotice", { async: true }),
  extractFunction(userscriptSource, "retryBgmApiRelayNotice", { async: true }),
  "retryBgmApiRelayNotice must stay identical between userscript and extension",
);

assert.ok(userscriptSource.includes("// @connect      api.bgmapi.com"));
assert.ok(manifest.host_permissions.includes("https://api.bgmapi.com/*"));
assert.ok(userscriptSource.includes("const BGM_API_REQUEST_TIMEOUT_MS = 4000;"));
assert.ok(userscriptSource.includes("const BGM_API_AUTO_FALLBACK_PROBE_TIMEOUT_MS = 2000;"));
assert.ok(userscriptSource.includes("const REQUEST_MAX_RETRIES = 3;"));
assert.ok(userscriptSource.includes("const REQUEST_RETRY_BASE_MS = 500;"));
assert.ok(userscriptSource.includes("timeout: Number(options.requestTimeoutMs) > 0 ? Number(options.requestTimeoutMs) : BGM_API_REQUEST_TIMEOUT_MS,"));
assert.ok(userscriptSource.includes("不会自动选择或记住中继"));
assert.ok(userscriptSource.includes("官方 API 连接失败后自动使用 api.bgmapi.com"));
assert.ok(userscriptSource.includes('confirmLabel: "启用自动回退"'), "enabling persistent relay fallback must require explicit danger confirmation");
assert.ok(userscriptSource.includes("该站点不是 Bangumi 官方服务，可能读取或记录这些信息"));
assert.ok(userscriptSource.includes("apiRelayAutoFallback: \"biligumi.apiRelayAutoFallback\""));
assert.ok(userscriptSource.includes("readValue(STORAGE.apiRelayAutoFallback, \"0\") === \"1\""), "automatic relay fallback must be opt-in by default");
for (const source of [userscriptSource, extensionSource]) {
  const apply = extractFunction(source, "applySettingsFromDialog", { async: true });
  const save = extractFunction(source, "persistDialogSettings", { async: true });
  assert.ok(apply.includes("await persistDialogSettings({ apiRelayAutoFallbackEnabled: enabled });"));
  assert.ok(save.includes('apiRelayAutoFallbackEnabled: "apiRelayAutoFallback"'));
}
assert.ok(userscriptSource.includes("Bangumi Access Token"));
assert.ok(userscriptSource.includes("color: #bd2441;"));
assert.ok(userscriptSource.includes("class=\"biligumi-button danger\""));
assert.match(userscriptSource, /#\$\{PANEL_ID\} #\$\{API_RELAY_ID\} \.biligumi-button \{[\s\S]*?min-height: 30px;[\s\S]*?padding: 4px 10px;[\s\S]*?border-radius: 6px;/, "relay actions must use the standard panel button shape");
assert.equal(userscriptSource.includes("#${PANEL_ID} #${API_RELAY_ID} .biligumi-button {\n      min-height: 32px;"), false, "relay buttons must not retain the pill-button dimensions");
assert.ok(userscriptSource.includes("return `${renderBgmApiRetryNotice()}${renderBgmApiRelayPrompt()}${renderBgmApiRelayRetryNotice()}${renderScriptUpdateBanner()}`;"), "userscript retry and relay warnings must render inside the panel notice slot");
assert.ok(extensionSource.includes("return `${renderBgmApiRetryNotice()}${renderBgmApiRelayPrompt()}${renderBgmApiRelayRetryNotice()}${renderExtensionUpdateBanner()}`;"), "extension retry and relay warnings must render inside the panel notice slot");
for (const [label, source] of [["userscript", userscriptSource], ["extension", extensionSource]]) {
  const relayRootStyle = source.match(/#\$\{API_RELAY_ID\}\s*\{[\s\S]*?\}/);
  assert.ok(relayRootStyle, label + " relay root style must exist");
  assert.match(relayRootStyle[0], /position:\s*relative;/, label + " relay warning must stay in panel flow");
  assert.doesNotMatch(relayRootStyle[0], /position:\s*fixed;/, label + " relay warning must not use a page-level fixed overlay");
  assert.doesNotMatch(relayRootStyle[0], /inset:\s*0;/, label + " relay warning must not cover the page");
}
const renderRelayPrompt = extractFunction(userscriptSource, "renderBgmApiRelayPrompt");
assert.match(renderRelayPrompt, /class=\"biligumi-api-relay-inline\"/, "relay warning must use the inline panel wrapper");
assert.equal(renderRelayPrompt.includes("aria-modal=\"true\""), false, "inline relay warning must not claim modal semantics");
assert.match(renderRelayPrompt, /role=\"alert\"/, "inline relay warning must announce itself accessibly");
const mountRelayPrompt = extractFunction(userscriptSource, "mountBgmApiRelayPrompt");
assert.equal(mountRelayPrompt.includes("document.body.appendChild"), false, "relay warning must not mount outside the plugin panel");
assert.match(mountRelayPrompt, /render\(\)/, "mounting the relay warning must rerender the plugin panel");
const requestRelayChoice = extractFunction(userscriptSource, "requestBgmApiFallbackChoice");
assert.equal(requestRelayChoice.includes("state.panelCollapsed = false"), false, "inline relay warnings must not force a collapsed full panel open");
assert.equal(requestRelayChoice.includes("state.standaloneSearchExpanded = true"), false, "inline relay warnings must not force a collapsed standalone panel open");
assert.ok(requestRelayChoice.includes('settleBgmApiRelayPrompt("cancel", { preserveNotice: true })'), "a relay prompt created while the full panel is collapsed must settle as cancel immediately");
const togglePanelCollapsed = extractFunction(userscriptSource, "togglePanelCollapsed");
assert.ok(togglePanelCollapsed.includes('settleBgmApiRelayPrompt("cancel", { preserveNotice: true })'), "collapsing an active relay prompt must settle it as cancel");
const settleRelayPrompt = extractFunction(userscriptSource, "settleBgmApiRelayPrompt");
assert.ok(settleRelayPrompt.includes("state.apiRelayRetryNotice = {"), "collapse cancellation must retain a retry notice for the next expansion");
test("only a trusted Escape event dismisses the API fallback prompt", () => {
  const events = [];
  const scope = {
    API_RELAY_ID: "relay", SETTINGS_ID: "settings", DANMAKU_FAVORITES_OVERLAY_ID: "favorites",
    document: { getElementById: id => id === "relay" ? {} : null },
    settleBgmApiRelayPrompt: (choice) => events.push(choice),
  };
  vm.runInNewContext(["isBehindDialog", "handleBgmApiRelayKeydown"].map(name => extractFunction(userscriptSource, name)).join("\n"), scope);
  const event = { key: "Escape", preventDefault: () => events.push("prevent"), stopPropagation: () => events.push("stop") };
  scope.handleBgmApiRelayKeydown({ ...event, isTrusted: false });
  assert.deepEqual(events, []);
  scope.handleBgmApiRelayKeydown({ ...event, isTrusted: true });
  assert.deepEqual(events, ["prevent", "stop", "cancel"]);
});

test("a collapsed relay prompt still settles when its last consumer expires during cancellation", () => {
  const decisions = [];
  const request = { consumers: [{}] };
  const waiters = new Map([[request, (choice) => decisions.push(choice)]]);
  const scope = {
    state: {}, BGM_API_RELAYS: {}, pruneBgmApiRelayPrompt: () => ({ waiters }),
    isBgmApiRelayConsumerCurrent: () => false, removeBgmApiRelayPrompt() {}, render() {},
  };
  vm.runInNewContext(settleRelayPrompt, scope);
  scope.settleBgmApiRelayPrompt("cancel", { preserveNotice: true });
  assert.equal(scope.state.apiRelayRetryNotice, null);
  assert.deepEqual(decisions, ["cancel"]);
  assert.equal(waiters.size, 0);
});
const renderRelayRetryNotice = extractFunction(userscriptSource, "renderBgmApiRelayRetryNotice");
assert.match(renderRelayRetryNotice, /retry-official-api-notice/);
assert.match(renderRelayRetryNotice, /use-api-relay-notice/);
assert.ok(userscriptSource.includes("const relayScope = createBgmApiRelayScope();"), "subject loads must share one temporary relay choice");
assert.ok(userscriptSource.includes("relayScope: retryScope"), "request fallback must receive the temporary load scope");
assert.ok(userscriptSource.includes("const maxRetries = Number.isInteger(options.maxRetries)"), "request retry policy must support the short automatic-fallback probe");
assert.ok(userscriptSource.includes("Number(options.requestTimeoutMs) > 0"), "single requests must support a scoped timeout override");
const userscriptRelayAutoSave = extractFunction(userscriptSource, "bindSettingsAutoSave");
const extensionRelayAutoSave = extractFunction(extensionSource, "bindSettingsAutoSave");
for (const [label, relayAutoSave] of [["userscript", userscriptRelayAutoSave], ["extension", extensionRelayAutoSave]]) {
  assert.ok(relayAutoSave.includes("state.apiRelayAutoFallbackConfirmationPending = true"), label + " must enter a protected relay-confirmation state before awaiting consent");
  assert.ok(relayAutoSave.includes("state.apiRelayAutoFallbackConfirmationPending = false"), label + " must leave the protected relay-confirmation state after consent settles");
}
assert.ok(extensionRelayAutoSave.includes("await queueApplySettingsFromDialog({ saveRelay: true })"), "extension must serialize the post-confirmation setting write");

const relaySettingSandbox = {
  state: {
    apiRelayAutoFallbackEnabled: false,
    apiRelayAutoFallbackConfirmationPending: true,
  },
  Boolean,
};
vm.createContext(relaySettingSandbox);
vm.runInContext(
  extractFunction(userscriptSource, "getApiRelayAutoFallbackSetting") + "\n;globalThis.readRelaySetting = getApiRelayAutoFallbackSetting;",
  relaySettingSandbox,
);
const checkedRelayInput = { checked: true };
assert.equal(relaySettingSandbox.readRelaySetting(checkedRelayInput), false, "an unconfirmed checked box must not authorize automatic relay fallback during a concurrent save");
relaySettingSandbox.state.apiRelayAutoFallbackConfirmationPending = false;
assert.equal(relaySettingSandbox.readRelaySetting(checkedRelayInput), true, "the checked box may be persisted only after confirmation finishes");
relaySettingSandbox.state.apiRelayAutoFallbackEnabled = true;
relaySettingSandbox.state.apiRelayAutoFallbackConfirmationPending = true;
checkedRelayInput.checked = false;
assert.equal(relaySettingSandbox.readRelaySetting(checkedRelayInput), true, "a concurrent save must preserve the last confirmed value while confirmation is pending");

const requestSandbox = {
  API_BASE: "https://api.bgm.tv",
  BGM_API_RELAYS: Object.freeze({
    "api.bgmapi.com": "https://api.bgmapi.com",
  }),
  state: { pageKey: "video:A", subjectId: 1, token: "secret-token", nonMainSearchSeq: 0, apiRelayAutoFallbackEnabled: false },
  pendingRequests: new Map(), routeRefreshSeq: 1, subjectSearchSeq: 0,
  STORAGE: { apiRelayAutoFallback: "relay" },
  readValueFresh: () => requestSandbox.state.apiRelayAutoFallbackEnabled ? "1" : "0",
  REQUEST_DEDUP_TTL: 500,
  BGM_API_AUTO_FALLBACK_PROBE_TIMEOUT_MS: 2000,
  URL,
  window: { setTimeout(callback) { callback(); } },
  calls: [],
  choice: "cancel",
  getCurrentRouteSelectionKey() { return `${requestSandbox.state.pageKey}:p1`; },
  bgmRequestWithRetry(method, url, data, options) {
    requestSandbox.calls.push({ phase: "with-retry", method, url, data, options });
    if (new URL(url).origin !== requestSandbox.API_BASE || requestSandbox.calls.length > 1) {
      return Promise.resolve({ ok: true, url });
    }
    const error = new Error("offline");
    error.status = 0;
    error.transportKind = "timeout";
    error.isTransportFailure = true;
    return Promise.reject(error);
  },
  bgmRequestOnce(method, url, data, options) {
    assert.fail("normal official and relay requests must both use the retry wrapper");
  },
  requestBgmApiFallbackChoice() { return Promise.resolve(requestSandbox.choice); },
};
vm.createContext(requestSandbox);
vm.runInContext([
  extractFunction(userscriptSource, "bgmRequest"),
  extractFunction(userscriptSource, "hasAutomaticRelayConsent", { async: true }),
  extractFunction(userscriptSource, "captureBgmApiRetryContext"),
  extractFunction(userscriptSource, "isBgmApiRetryContextCurrent"),
  extractFunction(userscriptSource, "isBgmApiRelayConsumerCurrent"),
  extractFunction(userscriptSource, "isBgmApiRelayScopeActive"),
  extractFunction(userscriptSource, "applyBgmApiRequestScope"),
  extractFunction(userscriptSource, "buildBgmApiUrl"),
  extractFunction(userscriptSource, "isRelayEligibleTransportError"),
  extractFunction(userscriptSource, "isExpectedBgmApiFinalUrl"),
  "globalThis.api = { bgmRequest, buildBgmApiUrl, isRelayEligibleTransportError, isExpectedBgmApiFinalUrl };",
].join("\n"), requestSandbox);

test("Bangumi API fallback, shared consent, and scoped retries", async () => {
  requestSandbox.choice = "api.bgmapi.com";
  const result = await requestSandbox.api.bgmRequest("/v0/me", { auth: true, dedup: false });
  assert.equal(requestSandbox.calls[0].url, "https://api.bgm.tv/v0/me", "official API is always attempted first");
  assert.equal(requestSandbox.calls[1].url, "https://api.bgmapi.com/v0/me", "relay is used only after explicit choice");
  assert.equal(requestSandbox.calls[1].options.authToken, "secret-token");
  assert.equal(result.url, "https://api.bgmapi.com/v0/me");

  requestSandbox.calls.length = 0;
  requestSandbox.state.apiRelayAutoFallbackEnabled = true;
  requestSandbox.choice = "cancel";
  const automaticResult = await requestSandbox.api.bgmRequest("/v0/me", { auth: true, dedup: false });
  assert.deepEqual(requestSandbox.calls.map((call) => call.url), [
    "https://api.bgm.tv/v0/me",
    "https://api.bgmapi.com/v0/me",
  ], "opt-in automatic fallback must still try the official API first");
  assert.equal(automaticResult.url, "https://api.bgmapi.com/v0/me");
  assert.equal(requestSandbox.calls[0].options.maxRetries, 0, "automatic fallback must not retry the official probe");
  assert.equal(requestSandbox.calls[0].options.requestTimeoutMs, 2000, "automatic fallback must use the short official probe timeout");
  assert.equal(requestSandbox.calls[1].options.maxRetries, undefined, "relay request must use the normal request policy");
  assert.equal(requestSandbox.calls[1].options.requestTimeoutMs, undefined, "relay request must keep the normal timeout");
  requestSandbox.state.apiRelayAutoFallbackEnabled = false;

  requestSandbox.calls.length = 0;
  const forcedRelayScope = { choice: "api.bgmapi.com", promise: null };
  const forcedRelayResult = await requestSandbox.api.bgmRequest("/v0/subjects/1", { auth: true, dedup: false, relayScope: forcedRelayScope });
  assert.deepEqual(requestSandbox.calls.map((call) => call.url), [
    "https://api.bgmapi.com/v0/subjects/1",
  ], "an expanded retry notice relay choice must apply directly to the whole retry scope");
  assert.equal(forcedRelayResult.url, "https://api.bgmapi.com/v0/subjects/1");

  requestSandbox.calls.length = 0;
  requestSandbox.choice = "official";
  await requestSandbox.api.bgmRequest("/v0/subjects/1", { dedup: false });
  assert.deepEqual(requestSandbox.calls.map((call) => call.url), [
    "https://api.bgm.tv/v0/subjects/1",
    "https://api.bgm.tv/v0/subjects/1",
  ]);

  assert.throws(
    () => requestSandbox.api.buildBgmApiUrl("https://evil.example/v0/me", "https://api.bgmapi.com"),
    /Blocked Bangumi API target/,
  );

  const transportError = vm.runInContext(
    "(() => { const e = new Error('x'); e.status = 0; e.transportKind = 'timeout'; e.isTransportFailure = true; return e; })()",
    requestSandbox,
  );
  assert.equal(requestSandbox.api.isRelayEligibleTransportError(transportError), true);
  assert.equal(requestSandbox.api.isRelayEligibleTransportError({ status: 503 }), false, "HTTP 5xx must not expose relay choice");
  assert.equal(requestSandbox.api.isRelayEligibleTransportError({ status: 401 }), false, "auth errors must not expose relay choice");
  assert.equal(requestSandbox.api.isExpectedBgmApiFinalUrl("https://api.bgmapi.com/v0/me", "https://api.bgmapi.com/v0/me"), true);
  assert.equal(requestSandbox.api.isExpectedBgmApiFinalUrl("https://evil.example/v0/me", "https://api.bgmapi.com/v0/me"), false);
  assert.equal(requestSandbox.api.isExpectedBgmApiFinalUrl("", "https://api.bgm.tv/v0/me"), true, "official responses may omit finalUrl");
  assert.equal(requestSandbox.api.isExpectedBgmApiFinalUrl("", "https://api.bgmapi.com/v0/me"), false, "relay responses must fail closed when finalUrl is unavailable");

  const backgroundStart = backgroundSource.indexOf("  function normalizeHttpRequest(");
  const backgroundEnd = backgroundSource.indexOf("  function tryParseJson(", backgroundStart);
  assert.notEqual(backgroundStart, -1);
  assert.notEqual(backgroundEnd, -1);
  const backgroundBlock = backgroundSource.slice(backgroundStart, backgroundEnd);
  const bgSandbox = {
    URL, Set, Object, String, Number, Math, Error,
    isBilibiliVideoUrl: (url) => /^https:\/\/www\.bilibili\.com\/(?:video|bangumi\/play)\//.test(String(url || "")),
    isDeleteBridgeTabUrl: (url) => /^https:\/\/bgm\.tv\/subject\/\d+/.test(String(url || "")),
  };
  vm.createContext(bgSandbox);
  vm.runInContext(backgroundBlock + "\n;globalThis.api = { normalizeHttpRequest, classifyHttpTarget, filterRequestHeaders, isAllowedHttpSender };", bgSandbox);

  const normalized = bgSandbox.api.normalizeHttpRequest({
    url: "https://api.bgmapi.com/v0/me",
    method: "GET",
    headers: { Authorization: "Bearer secret", Cookie: "forbidden", Origin: "forbidden" },
  });
  assert.equal(normalized.redirect, "manual");
  assert.equal(normalized.credentials, "omit");
  assert.equal(normalized.headers.Authorization, "Bearer secret");
  assert.equal(Object.prototype.hasOwnProperty.call(normalized.headers, "Cookie"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(normalized.headers, "Origin"), false);
  assert.equal(bgSandbox.api.classifyHttpTarget("https://evil.example/v0/me"), "");
  assert.equal(bgSandbox.api.classifyHttpTarget("https://api.bgmapi.com/not-v0/me"), "");
  assert.equal(bgSandbox.api.isAllowedHttpSender({ frameId: 0, tab: { id: 1, url: "https://www.bilibili.com/video/BV1xx" } }), true);
  assert.equal(bgSandbox.api.isAllowedHttpSender({ frameId: 1, tab: { id: 1, url: "https://www.bilibili.com/video/BV1xx" } }), false);

  // Drive failures through actual requests so the consent test also covers
  // how a public and an authenticated request attach to a shared prompt.
  let renderedWarning = "";
  const render = () => { renderedWarning = requestSandbox.renderBgmApiRelayPrompt(); };
  Object.assign(requestSandbox, {
    API_RELAY_ID: "relay", document: { addEventListener() {}, removeEventListener() {}, getElementById: () => null },
    render, mountBgmApiRelayPrompt: render, handleBgmApiRelayKeydown() {}, escapeHtml: String,
  });
  vm.runInContext([
    "createBgmApiRelayScope", "requestBgmApiFallbackChoice", "settleBgmApiRelayPrompt",
    "renderBgmApiRelayPrompt", "removeBgmApiRelayPrompt", "pruneBgmApiRelayPrompt", "getCurrentBgmApiRelayRetryNotice",
  ].map((name) => extractFunction(userscriptSource, name)).join("\n"), requestSandbox);
  const offline = Object.assign(new Error("offline"), { status: 0, transportKind: "timeout", isTransportFailure: true });
  for (const [choice, host] of [["official", "api.bgm.tv"], ["api.bgmapi.com", "api.bgmapi.com"]]) {
    const attempts = [];
    let officialOnline = false;
    requestSandbox.bgmRequestWithRetry = async (method, url) => {
      attempts.push(new URL(url).hostname);
      if (!officialOnline && url.startsWith(requestSandbox.API_BASE)) throw offline;
      return new URL(url).hostname;
    };
    const relayScope = requestSandbox.createBgmApiRelayScope();
    const first = requestSandbox.api.bgmRequest("/v0/subjects/1", { relayScope });
    await new Promise(setImmediate);
    assert.match(renderedWarning, /本次请求可能不需要认证/);
    const sibling = requestSandbox.api.bgmRequest("/v0/me", { auth: true, relayScope });
    await new Promise(setImmediate);
    assert.match(renderedWarning, /本次失败的请求需要认证/, "the shared warning must visibly upgrade before consent");
    officialOnline = true;
    requestSandbox.settleBgmApiRelayPrompt(choice);
    assert.deepEqual(await Promise.all([first, sibling]), [host, host], "both failed requests honor the user's choice");
    attempts.length = 0;
    officialOnline = false;
    const later = requestSandbox.api.bgmRequest("/v0/subjects/2", { relayScope }).catch((error) => error);
    await new Promise(setImmediate);
    assert.equal(renderedWarning, "", "later failures in the same batch must not reopen the choice");
    assert.deepEqual(attempts, [host]);
    assert.equal(await later, choice === "official" ? offline : host);
  }

});
