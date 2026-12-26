"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, extractConstants, runInSandbox,
} = require("./_source");

const sources = [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]
  .map(([label, path]) => [label, readSource(path)]);

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function timeout() {
  return Object.assign(new Error("Bangumi API 请求超时"), {
    status: 0, transportKind: "timeout", isTransportFailure: true,
  });
}

function setup(source) {
  const api = {
    ...extractConstants(source, ["REQUEST_MAX_RETRIES", "REQUEST_RETRY_BASE_MS", "REQUEST_DEDUP_TTL", "BGM_API_AUTO_FALLBACK_PROBE_TIMEOUT_MS"]),
    API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: { "api.bgmapi.com": "https://api.bgmapi.com" },
    state: {
      pageKey: "video:A", subjectId: 100, token: "test-token", nonMainSearchSeq: 1,
      collectionWriteScopes: new Map(), collectionWrites: new Map(), accountVersion: 0, busy: true, error: "", subject: null, apiRelayAutoFallbackEnabled: false,
    },
    routeRefreshSeq: 1, subjectSearchSeq: 1, routeKey: "/video/BVA:p1",
    STORAGE: { apiRelayAutoFallback: "biligumi.apiRelayAutoFallback", token: "biligumi.token" },
    refreshChromeStorage: async () => {},
    withBindingsLock: task => task(),
    GM_getValue(key, fallback) { return api.readValueFresh(key, fallback); },
    readValueFresh(key) {
      return key === api.STORAGE.token ? api.state.token : api.state.apiRelayAutoFallbackEnabled ? "1" : "0";
    },
    bgmApiRetryRequests: new Map(), pendingRequests: new Map(),
    URL, calls: [], delays: [], notices: [],
    getCurrentRouteSelectionKey() { return api.routeKey; },
    escapeHtml(value) { return String(value); },
    renderBgmApiRelayPrompt() { return "relay-prompt"; },
    renderBgmApiRelayRetryNotice() { return "relay-notice"; },
    renderScriptUpdateBanner() { return "update-banner"; },
    renderExtensionUpdateBanner() { return "update-banner"; },
    render() { api.notices.push(api.renderBgmApiRetryNotice()); },
    sleep(ms) { api.delays.push(ms); return Promise.resolve(); },
    requestBgmApiFallbackChoice() { return Promise.resolve("api.bgmapi.com"); },
    trackCollectionWrite(promise) { return promise; },
    window: { setTimeout() {} },
    bgmRequestOnce(method, url, data, options) {
      api.calls.push({ method, url, data, options });
      return api.respond(api.calls.at(-1));
    },
    respond() { return Promise.resolve({ ok: true }); },
  };
  runInSandbox([
    "bgmRequest", "beginCollectionWrite", "collectionMatchesPatch", "applyBgmApiRequestScope", "buildBgmApiUrl", "isRelayEligibleTransportError", "renderPanelNoticeSlot", "isEpisodePage",
    "renderBgmApiRetryNotice", "isBgmApiRelayConsumerCurrent", "isBgmApiRelayScopeActive", "isBgmApiRetryContextCurrent",
    "captureBgmApiRetryContext", "isRetryableApiError", "isSubjectDataLoading", "getCollectionWriteState", "retireCollectionProgress", "parseCollectionResponse",
  ].map((name) => extractFunction(source, name)).concat(
    extractFunction(source, "bgmRequestWithRetry", { async: true }),
    extractFunction(source, "assertBgmReplayAllowed", { async: true }),
    extractFunction(source, "readAutomaticRelayAccess", { async: true }),
    extractFunction(source, "hasAutomaticRelayConsent", { async: true }),
    extractFunction(source, "readEpisodePages", { async: true }),
    extractFunction(source, "verifyTimedOutCollectionWrite", { async: true }),
  ).join("\n"), api);
  return api;
}

function setupCollectionEdit(source, collection) {
  const api = setup(source);
  Object.assign(api.state, { username: "account", collection, collectionStatusKnown: true });
  api.hasCollection = () => Boolean(api.state.collection?.type);
  api.isCollectionOperationContextCurrent = context => context?.subjectId === api.state.subjectId
    && context.accountVersion === api.state.accountVersion && context.token === api.state.token;
  api.getPendingEpisodeProgress = () => undefined;
  api.save = patch => api.writeCollectionEdit({ subjectId: 100, accountVersion: 0, token: api.state.token }, patch, "saving");
  runInSandbox([extractFunction(source, "resetAutoWatchObservationState"), extractFunction(source, "writeCollectionEdit", { async: true }),
    extractFunction(source, "handleCollectionOperationFailure"), extractFunction(source, "mergePendingCollection")].join("\n"), api);
  return api;
}

// Exercise the same click handler, loader, request map and notice renderers as
// the panel. Subject and search lookups use the controllable transport.
function setupRelayPanel(source) {
  const api = setup(source);
  const noop = () => {};
  const panel = { contains: () => true };
  const expiryTimers = [];
  Object.assign(api, {
    PANEL_ID: "panel", SETTINGS_ID: "settings", API_RELAY_ID: "relay", STORAGE: { panelCollapsed: "biligumi.panelCollapsed" }, inputValue: "",
    location: { href: "https://www.bilibili.com/video/BVA" },
    subjectBundleRequests: new Map(), nonMainPreviewRequests: new Map(), collapsedPanelDrafts: new WeakMap(),
    document: {
      getElementById(id) { return id === "panel" ? panel : null; },
      querySelector(selector) {
        return !api.state.panelCollapsed && selector === "#panel [data-role='search-keyword']"
          ? { value: api.inputValue } : null;
      },
      addEventListener: noop, removeEventListener: noop,
    },
    window: { setTimeout: (callback) => expiryTimers.push(callback) },
    expireRequests() { expiryTimers.splice(0).forEach((callback) => callback()); },
    render() {
      if (api.state.panelCollapsed) api.inputValue = "";
      api.markup = api.state.panelCollapsed ? "" : api.renderPanelNoticeSlot();
    },
    renderScriptUpdateBanner: () => "", renderExtensionUpdateBanner: () => "",
    shouldRenderFullPanel: () => true, isScriptUpdateCheckActive: () => false,
    isExtensionUpdateCheckActive: () => false, writeValueAsync: async () => {}, refreshBangumiStatus: noop,
    navigator: {}, bindingsUpdateQueue: Promise.resolve(),
    beginPanelLoad: () => 1, advancePanelLoad: noop, finishPanelLoad: noop,
    bgmRequestPagedData: async () => ({ data: [] }),
    loadSubjectCharacters: async () => ({ characters: [], error: "" }),
    rememberBindingSubject: async () => {}, mergePendingCollection: (value) => value,
    refreshSubjectInfoLinksInBackground: noop, refreshStandaloneEpisodeInference: async () => {},
    clearLongVideoBindingPrompt: noop, suggestSearchKeyword: () => "example",
    displaySubjectName: (subject) => subject.name, requestBindSubject: async () => {},
    captureVideoPartBindingGuard: () => () => true,
    checkAutoWatchProgress: async () => {},
    getNonMainPreviewKeyword: () => "example",
    respond: () => Promise.reject(timeout()),
  });
  Object.assign(api.state, {
    token: "", panelCollapsed: false, apiRelayPrompt: null, apiRelayRetryNotice: null,
    collectionDeleteConfirmContext: null,
  });
  const names = [
    "handlePanelClick", "handlePlatformAction", "shouldHandleModalAction", "togglePanelCollapsed", "savePanelCollapsed", "withBindingsLock",
    "createBgmApiRelayScope", "replaceBgmApiRelayScope", "requestBgmApiFallbackChoice", "settleBgmApiRelayPrompt",
    "pruneBgmApiRelayPrompt", "getCurrentBgmApiRelayRetryNotice", "finishBgmApiRelayScope",
    "mountBgmApiRelayPrompt", "removeBgmApiRelayPrompt", "handleBgmApiRelayKeydown",
    "renderBgmApiRelayPrompt", "renderBgmApiRelayRetryNotice", "retryBgmApiRelayNotice",
    "loadSubjectBundle", "loadSubjectBundleFresh", "setBusy", "showError", "parseSubjectSearchResults", "supersedeSubjectSearch", "searchSubjects",
    "getSearchKeywordFromInput", "renderSearchForm", "renderNonMainPreviewStatus",
    "parseBangumiSubjectId", "bindSubjectFromDirectInput",
    "retryNonMainPreviewSearch", "ensureNonMainPreviewSearch", "loadNonMainPreviewCandidates",
    "captureRouteContext", "isRouteContextCurrent", "ensureRouteContext", "blockPanelEvent", "captureFailedSubjectImageRetry",
  ];
  runInSandbox(names.map((name) => extractFunction(source, name, {
    async: source.includes(`  async function ${name}(`),
  })).join("\n"), api);
  api.click = (action, relay) => {
    if (action !== "refresh" && action !== "toggle-panel") {
      let actions = api.markup;
      if (action === "search") actions = api.renderSearchForm({ value: api.inputValue });
      if (action === "refresh-non-main") actions = api.renderNonMainPreviewStatus("");
      assert.ok(actions.includes(`data-action="${action}"`), `${action} button is visible`);
    }
    const target = { dataset: { action, relay }, closest() { return this; } };
    api.handlePanelClick({ target, isTrusted: true, preventDefault: noop, stopPropagation: noop });
  };
  return api;
}

const flushPanel = () => new Promise((resolve) => setImmediate(resolve));

test("extension: unavailable runtime and lost IPC replies never send credentials to a relay or page fetch", async () => {
  const source = readSource(EXTENSION_PATH);
  for (const cause of ["unavailable", "throws", "lastError", "empty", "malformed", "validation"]) {
    const api = setup(source);
    api.state.apiRelayAutoFallbackEnabled = true;
    api.BGM_API_REQUEST_TIMEOUT_MS = 4000;
    api.HTTP_REQUEST_MESSAGE = "biligumi-http-request";
    api.SCRIPT_VERSION = "test";
    const destinations = [];
    api.fetch = url => destinations.push("page:" + url);
    api.chrome = { runtime: {
      id: cause === "unavailable" ? undefined : "extension",
      sendMessage({ request }, done) {
        destinations.push(request.url);
        if (cause === "throws") throw new Error("context invalidated");
        queueMicrotask(() => {
          if (cause === "lastError") this.lastError = { message: "message port closed" };
          if (cause === "malformed") done({ ok: true, response: {} });
          else done(cause === "validation" ? { ok: false, errorKind: "validation" } : undefined);
          delete this.lastError;
        });
      },
    } };
    runInSandbox(["bgmRequestOnce", "sendBgmApiRequest", "GM_xmlhttpRequest", "normalizeHttpRequestDetails",
      "isExtensionRuntimeAvailable", "callHandler", "makeNetworkError"]
      .map(name => extractFunction(source, name)).join("\n"), api);
    const path = "/v0/users/-/collections/100";
    const write = api.bgmRequest(path, { method: "PATCH", auth: true, body: { rate: 6 } });
    const scope = api.state.collectionWriteScopes.values().next().value;
    const lostReply = ["lastError", "empty", "malformed"].includes(cause);
    await assert.rejects(write, error => {
      assert.equal(api.isRelayEligibleTransportError(error), false, cause);
      assert.equal(error.transportKind, lostReply ? "ipc" : undefined, cause);
      return true;
    });
    assert.equal(scope.uncertain, lostReply, cause);
    assert.deepEqual(destinations, cause === "unavailable" ? [] : [api.API_BASE + path], cause);
    assert.deepEqual(api.delays, [], cause);
  }
});

async function keepCollapsedWarning(api, start = () => api.loadSubjectBundle()) {
  start().catch(api.showError);
  await flushPanel();
  assert.match(api.markup, /data-action="retry-official-api"/);
  api.click("toggle-panel");
  await flushPanel();
  api.click("toggle-panel");
  assert.match(api.markup, /data-action="retry-official-api-notice"/);
}

test("retry implementation and notice remain identical across both builds", () => {
  for (const name of ["renderBgmApiRetryNotice", "isBgmApiRetryContextCurrent", "captureBgmApiRetryContext", "bgmRequestWithRetry"]) {
    assert.equal(extractFunction(sources[0][1], name, { async: name === "bgmRequestWithRetry" }),
      extractFunction(sources[1][1], name, { async: name === "bgmRequestWithRetry" }));
  }
});

for (const [label, source] of sources) {
  test(label + ": a storage failure cannot block collapse or leave a relay decision pending", async () => {
    const api = setupRelayPanel(source);
    runInSandbox([extractFunction(source, "writeValue"), extractFunction(source, "writeValueAsync", { async: true })].join("\n"), api);
    const saved = new Map();
    api.GM_setValue = () => { throw new Error("storage unavailable"); };
    api.GM_setValueAsync = async (key, value) => api.GM_setValue(key, value);
    api.loadSubjectBundle().catch(api.showError);
    await flushPanel();
    const prompt = api.state.apiRelayPrompt;
    const waiters = [...prompt.waiters.keys()];
    assert.ok(waiters.length);
    api.click("toggle-panel");
    assert.equal(api.state.panelCollapsed, true);
    assert.equal(api.markup, "");
    assert.equal(api.state.apiRelayPrompt, null);
    assert.ok(waiters.every(request => request.cancelled));
    await flushPanel();
    assert.ok(api.state.panelCollapseSave?.failed);
    api.GM_setValue = (key, value) => saved.set(key, value);
    api.click("toggle-panel");
    assert.match(api.markup, /data-action="retry-official-api-notice"/);
    await flushPanel();
    assert.equal(saved.get(api.STORAGE.panelCollapsed), "0");
    assert.ok(!api.state.panelCollapseSave?.failed);
    api.click("toggle-panel");
    await flushPanel();
    assert.equal(saved.get(api.STORAGE.panelCollapsed), "1");
  });

  test(label + ": delayed collapse saves preserve click order and never report an old page's failure", async () => {
    const api = setupRelayPanel(source);
    const first = deferred(), last = deferred();
    const writes = [];
    let stored = "0";
    api.writeValueAsync = async (key, value) => {
      writes.push(value);
      if (writes.length === 1) await first.promise;
      if (writes.length === 3) {
        await last.promise;
        throw new Error("quota");
      }
      stored = value;
    };
    api.click("toggle-panel");
    await flushPanel();
    api.click("toggle-panel");
    assert.equal(api.state.panelCollapsed, false);
    await flushPanel();
    assert.deepEqual(writes, ["1"]);
    first.resolve();
    await flushPanel();
    assert.deepEqual(writes, ["1", "0"]);
    assert.equal(stored, "0");
    api.click("toggle-panel");
    await flushPanel();
    api.routeRefreshSeq++;
    api.state.error = "new page";
    last.resolve();
    await flushPanel();
    assert.equal(api.state.error, "new page");
    assert.ok(!api.state.panelCollapseSave?.failed);
    assert.equal(api.state.panelCollapsed, true);
  });

  test(label + ": only a 204 or confirmed readback acknowledges a collection write", async () => {
    for (const [status, method, target, result] of [
      [204, "PATCH", "collection", "success"],
      [200, "PATCH", "collection", "old"],
      [200, "PATCH", "collection", "success"],
      [202, "POST", "collection", "old"],
      [201, "POST", "collection", "success"],
      [200, "PATCH", "episodes", "failure"],
      [202, "PATCH", "episodes", "old"],
      [200, "PATCH", "episodes", "success"],
    ]) {
      const api = setup(source);
      const requests = [];
      const episodes = target === "episodes";
      const path = "/v0/users/-/collections/100" + (episodes ? "/episodes" : "");
      api.state.username = "tester";
      api.state.apiRelayAutoFallbackEnabled = true;
      api.SCRIPT_VERSION = "test";
      api.BGM_API_REQUEST_TIMEOUT_MS = 4000;
      api.GM_xmlhttpRequest = request => {
        requests.push([request.method, new URL(request.url).hostname]);
        if (request.method !== "GET") {
          request.onload({ status, finalUrl: request.url, responseText: status === 200 ? "<!DOCTYPE html>error" : "" });
        } else if (result === "failure") {
          request.ontimeout();
        } else {
          const response = episodes
            ? { data: [{ episode: { id: 21 }, type: result === "success" ? 2 : 0 }] }
            : { type: result === "success" ? 3 : 1 };
          request.onload({ status: 200, finalUrl: request.url, response });
        }
      };
      runInSandbox(["bgmRequestOnce", "sendBgmApiRequest", "tryParseJson", "isExpectedBgmApiFinalUrl", "makeNetworkError"]
        .map(name => extractFunction(source, name)).join("\n"), api);
      const task = api.bgmRequest(path, {
        method, auth: true, body: episodes ? { episode_id: [21], type: 2 } : { type: 3 }, expectNoContent: true,
      });
      if (result === "success") await task;
      else await assert.rejects(task, error => error.writeUncertain && /无法确认/.test(error.message));
      const expected = [[method, "api.bgm.tv"]];
      if (status !== 204) expected.push(["GET", "api.bgm.tv"]);
      assert.deepEqual(requests, expected, [status, method, target, result].join(" "));
      assert.deepEqual(api.delays, []);
    }
  });

  test(`${label}: a timed-out write without a body cannot be verified or replayed`, async () => {
    const api = setup(source);
    for (const data of [undefined, ""]) {
      await assert.rejects(api.bgmRequestWithRetry("PATCH", "https://api.bgm.tv/v0/users/-/collections/100", data, {
        writeScope: { uncertain: true },
      }), /缺少请求内容.*核对/);
    }
    assert.deepEqual(api.calls, []);
    assert.deepEqual(api.delays, []);
  });

  test(`${label}: web requests distinguish a timeout and safely parse escaped deletion tokens`, async () => {
    const api = runInSandbox(["bgmWebRequest", "makeNetworkError", "decodeJsString", "parseSubjectRemoveHash"]
      .map((name) => extractFunction(source, name)).join("\n"), {
      URL, SCRIPT_VERSION: "test", BGM_WEB_BASE: "https://bgm.tv", GM_xmlhttpRequest: (request) => request.ontimeout(),
    });
    await assert.rejects(api.bgmWebRequest("/subject/1"), { transportKind: "timeout" });
    for (const finalUrl of ["https://bgm.tv/subject/1/", "https://bgm.tv/login?next=1",
      "https://bgm.tv/subject/2", "https://other.example/subject/1", "not an address"]) {
      api.GM_xmlhttpRequest = request => request.onload({ status: 200, finalUrl, responseText: "web" });
      if (finalUrl.endsWith("/1/") || finalUrl.includes("/login")) assert.equal(await api.bgmWebRequest("/subject/1"), "web");
      else await assert.rejects(api.bgmWebRequest("/subject/1"), /意外地址/);
      if (finalUrl.endsWith("/1/")) assert.equal(await api.bgmWebRequest("/subject/1", { requireSamePath: true }), "web");
      else await assert.rejects(api.bgmWebRequest("/subject/1", { requireSamePath: true }), /意外地址/);
    }
    assert.equal(api.decodeJsString("\\u0041\\x42\\'\\\"\\\\"), "AB'\"\\");
    assert.equal(api.decodeJsString("\\u005cx41"), "\\x41", "a decoded backslash must not start a second escape");
    assert.equal(api.decodeJsString("\\\\u0041"), "\\u0041");
    assert.equal(api.parseSubjectRemoveHash('/subject/1/remove?gh=a%2Bb', 1), "a+b");
    assert.equal(api.parseSubjectRemoveHash('/subject/1/remove?gh=%zz', 1), "");
  });

  test(`${label}: falsey exceptions and malformed statuses do not cause retries`, async () => {
    const api = setup(source);
    for (const failure of [null, undefined, false, "", { status: null }, { status: "" }, { status: false }]) {
      assert.equal(api.isRetryableApiError(failure), false);
      api.respond = async () => { throw failure; };
      await assert.rejects(api.bgmRequestWithRetry("PATCH", "https://api.bgm.tv/v0/users/-/collections/100", "{}", {
        writeScope: { uncertain: false },
      }), (error) => error === failure);
    }
    assert.deepEqual(api.delays, []);
  });

  test(`${label}: manual official retry keeps its normal budget when automatic relay is on`, async () => {
    const api = setup(source);
    api.state.apiRelayAutoFallbackEnabled = true;
    api.respond = async () => { throw timeout(); };
    await assert.rejects(api.bgmRequest("/v0/me", {
      auth: true, relayScope: { choice: "official" },
    }), /超时/);
    assert.equal(api.calls.length, 1 + api.REQUEST_MAX_RETRIES);
    for (const call of api.calls) {
      assert.equal(call.url, "https://api.bgm.tv/v0/me");
      assert.equal(call.options.requestTimeoutMs, undefined);
      assert.equal(call.options.maxRetries, undefined);
    }
  });

  test(`${label}: GET deduplication respects 404 and no-content handling`, async () => {
    const api = setup(source);
    const path = "/v0/subjects/100";
    await Promise.all([{}, { allow404: true }, { expectNoContent: true }, { allow404: true }]
      .map(options => api.bgmRequest(path, options)));
    assert.equal(api.calls.length, 3);
  });

  test(`${label}: timeouts retry with backoff and clear the red notice on recovery`, async () => {
    const api = setup(source);
    api.respond = () => api.calls.length < 4 ? Promise.reject(timeout()) : Promise.resolve({ ok: true });
    assert.deepEqual(await api.bgmRequestWithRetry("GET", "https://api.bgm.tv/v0/subjects/100", undefined, {}), { ok: true });
    assert.deepEqual(api.delays, [500, 1000, 2000]);
    assert.equal(api.calls.length, 4);
    assert.match(api.notices[0], /class="biligumi-notice error" role="status"/);
    assert.match(api.notices[0], /Bangumi API 请求超时，正在自动重试/);
    assert.equal(api.notices.at(-1), "");
    assert.equal(api.state.error, "", "temporary failures must not set the terminal error");
    assert.equal(api.state.busy, true);
    assert.equal(api.isSubjectDataLoading(), true, "retrying must preserve the loading skeleton");
  });

  test(`${label}: exhausted retries stop and preserve the actual final error`, async () => {
    const api = setup(source);
    const failure = timeout();
    api.respond = () => Promise.reject(failure);
    await assert.rejects(api.bgmRequestWithRetry("GET", "https://api.bgm.tv/v0/me", undefined, {}), (error) => error === failure);
    assert.equal(api.calls.length, 4);
    assert.equal(api.bgmApiRetryRequests.size, 0);
    assert.equal(api.renderBgmApiRetryNotice(), "");
  });

  test(`${label}: terminal private failures recheck the session without masking the error or replaying a write`, async () => {
    for (const kind of ["read", "write", "storage", "public", "changed", "returned", "recovered"]) {
      const api = setup(source);
      const failure = Object.assign(new Error("original response"), { status: 401 });
      let checks = 0;
      api.state.confirmCurrentSession = async () => {
        checks++;
        if (kind === "storage") throw new Error("storage failure");
        return false;
      };
      api.respond = async () => {
        if (kind === "recovered") {
          if (api.calls.length === 1) throw timeout();
          return "ok";
        }
        if (kind === "changed") api.state.token = "other";
        if (kind === "returned") api.state.accountVersion++;
        throw failure;
      };
      const request = kind === "public" ? api.bgmRequest("/v0/subjects/100")
        : kind === "write" ? api.bgmRequest("/v0/users/-/collections/100", { method: "PATCH", auth: true, body: { rate: 7 } })
          : api.bgmRequest("/v0/me", { auth: true });
      if (kind === "recovered") assert.equal(await request, "ok");
      else await assert.rejects(request, error => error === failure, kind);
      assert.equal(checks, ["read", "write", "storage"].includes(kind) ? 1 : 0, kind);
      assert.equal(api.calls.length, kind === "recovered" ? 2 : 1, kind);
      assert.equal(api.state.collectionWriteScopes.size, 0);
    }
  });

  test(`${label}: the short official probe and client errors do not start retries`, async () => {
    for (const [status, options] of [[0, { maxRetries: 0 }], [401, {}], [403, {}], [404, {}], [429, {}]]) {
      const api = setup(source);
      api.respond = () => Promise.reject(Object.assign(timeout(), { status }));
      await assert.rejects(api.bgmRequestWithRetry("GET", "https://api.bgm.tv/v0/me", undefined, options));
      assert.equal(api.calls.length, 1);
      assert.deepEqual(api.delays, []);
      assert.deepEqual(api.notices, []);
    }
  });

  test(`${label}: overlapping retries each own their notice until their request settles`, async () => {
    const api = setup(source);
    const first = deferred();
    const second = deferred();
    const waiting = deferred();
    const counts = new Map();
    api.respond = ({ url }) => {
      const count = (counts.get(url) || 0) + 1;
      counts.set(url, count);
      return count === 1 ? Promise.reject(timeout()) : Promise.resolve({ ok: true });
    };
    api.sleep = () => {
      const gate = api.bgmApiRetryRequests.size === 1 ? first : second;
      if (gate === second) waiting.resolve();
      return gate.promise;
    };
    const a = api.bgmRequestWithRetry("GET", "https://api.bgm.tv/v0/subjects/100", undefined, {});
    const b = api.bgmRequestWithRetry("GET", "https://api.bgm.tv/v0/episodes", undefined, {});
    await waiting.promise;
    assert.equal(api.bgmApiRetryRequests.size, 2);
    first.resolve();
    await a;
    assert.equal(api.bgmApiRetryRequests.size, 1);
    assert.match(api.renderPanelNoticeSlot(), /正在自动重试/);
    second.resolve();
    await b;
    assert.equal(api.renderBgmApiRetryNotice(), "");
  });

  test(`${label}: obsolete route, account, subject and search notices stay out of the current panel`, async () => {
    const api = setup(source);
    const gate = deferred();
    const waiting = deferred();
    api.respond = () => api.calls.length === 1 ? Promise.reject(timeout()) : Promise.resolve({ ok: true });
    api.sleep = () => { waiting.resolve(); return gate.promise; };
    const request = api.bgmRequestWithRetry("GET", "https://api.bgm.tv/v0/subjects/100", undefined, {});
    await waiting.promise;
    for (const [object, key, value] of [
      [api.state, "pageKey", "video:B"], [api, "routeRefreshSeq", 2], [api, "routeKey", "/video/BVB:p1"],
      [api.state, "subjectId", 200], [api.state, "token", "replacement-token"],
      [api, "subjectSearchSeq", 2], [api.state, "nonMainSearchSeq", 2],
    ]) {
      const old = object[key];
      object[key] = value;
      assert.equal(api.renderBgmApiRetryNotice(), "", `${key} changed`);
      object[key] = old;
      assert.match(api.renderBgmApiRetryNotice(), /正在自动重试/);
    }
    gate.resolve();
    await request;
  });

  for (const mode of ["automatic", "manual", "forced"]) {
    test(`${label}: ${mode} relay requests retry timeouts with the original token and payload`, async () => {
      const api = setup(source);
      api.state.apiRelayAutoFallbackEnabled = mode === "automatic";
      let relayCalls = 0;
      api.respond = ({ url }) => {
        if (new URL(url).origin === api.API_BASE) return Promise.reject(timeout());
        relayCalls += 1;
        return relayCalls === 1 ? Promise.reject(timeout()) : Promise.resolve({ ok: true });
      };
      await api.bgmRequest("/v0/search/subjects?limit=8", {
        method: "POST", body: { keyword: "test" }, auth: true, dedup: false,
        ...(mode === "forced" ? { relayScope: { choice: "api.bgmapi.com" } } : {}),
      });
      assert.equal(relayCalls, 2);
      const official = api.calls.filter(({ url }) => new URL(url).origin === api.API_BASE);
      assert.equal(official.length, mode === "forced" ? 0 : mode === "automatic" ? 1 : 4);
      if (mode === "automatic") assert.equal(official[0].options.requestTimeoutMs, 2000);
      for (const call of api.calls) {
        assert.equal(call.options.authToken, "test-token");
        assert.equal(call.data, '{"keyword":"test"}');
      }
      assert.ok(api.notices.some((notice) => /Bangumi API 请求超时，正在自动重试/.test(notice)));
      assert.equal(api.notices.at(-1), "");
    });
  }

  test(`${label}: connection and server errors use an accurate temporary-failure notice`, async () => {
    for (const status of [0, 503]) {
      const api = setup(source);
      api.respond = () => api.calls.length === 1
        ? Promise.reject(Object.assign(new Error("unavailable"), { status })) : Promise.resolve({ ok: true });
      await api.bgmRequestWithRetry("GET", "https://api.bgm.tv/v0/me", undefined, {});
      assert.match(api.notices[0], /请求暂时失败，正在自动重试/);
      assert.doesNotMatch(api.notices[0], /请求超时/);
    }
  });

  test(`${label}: a late relay fallback retains the original page context`, async () => {
    const api = setup(source);
    api.state.apiRelayAutoFallbackEnabled = true;
    const probe = deferred();
    const gate = deferred();
    const waiting = deferred();
    let relayCalls = 0;
    api.respond = ({ url }) => {
      if (new URL(url).origin === api.API_BASE) return probe.promise.then(() => { throw timeout(); });
      relayCalls += 1;
      return relayCalls === 1 ? Promise.reject(timeout()) : Promise.resolve({ ok: true });
    };
    api.sleep = () => { waiting.resolve(); return gate.promise; };
    const request = api.bgmRequest("/v0/subjects/100", { dedup: false });
    api.state.pageKey = "video:B";
    api.routeRefreshSeq = 2;
    api.routeKey = "/video/BVB:p1";
    probe.resolve();
    await waiting.promise;
    assert.equal(api.bgmApiRetryRequests.size, 1, "old request is still settling");
    assert.equal(api.renderBgmApiRetryNotice(), "", "old relay retries must not claim the new panel");
    assert.equal(api.calls.at(-1).options.retryContext.pageKey, "video:A");
    gate.resolve();
    await request;
  });

  test(`${label}: a short automatic fallback probe is reserved for reads`, async () => {
    const api = setup(source);
    api.state.apiRelayAutoFallbackEnabled = true;
    await api.bgmRequest("/v0/users/-/collections/100", { method: "PATCH", auth: true, body: { rate: 8 } });
    assert.equal(api.calls[0].options.requestTimeoutMs, undefined);
    assert.equal(api.calls[0].options.maxRetries, 0);
    await api.bgmRequest("/v0/users/-/collections/100", { auth: true });
    assert.equal(api.calls[1].options.requestTimeoutMs, 2000);
  });

  test(`${label}: entering search invalidates a collapsed subject retry`, async () => {
    const api = setupRelayPanel(source);
    await keepCollapsedWarning(api);
    api.respond = async () => ({ data: [{ id: 777 }] });
    await api.searchSubjects({ keyword: "new series" });
    assert.equal(api.state.subjectSearchOpen, true);
    assert.equal(api.getCurrentBgmApiRelayRetryNotice(), null);
    await api.retryBgmApiRelayNotice("api.bgmapi.com");
    assert.equal(api.state.subjectSearchOpen, true);
    assert.equal(api.calls.some(call => call.url.includes("bgmapi.com")), false);
  });

  test(`${label}: collapsed search and preview have separate retries, a generic request does not invent a search`, async () => {
    const api = setupRelayPanel(source);
    api.state.subjectId = null;
    api.state.panelCollapsed = true;
    await api.bgmRequest("/v0/me", { maxRetries: 0 }).catch(() => {});
    assert.equal(api.getCurrentBgmApiRelayRetryNotice(), null);
    api.ensureNonMainPreviewSearch("auto title");
    await api.searchSubjects({ keyword: "manual title" }).catch(() => {});
    await flushPanel();
    assert.equal(api.getCurrentBgmApiRelayRetryNotice().keyword, "manual title");
    api.state.panelCollapsed = false;
    api.respond = async () => ({ data: [] });
    await api.retryBgmApiRelayNotice("official");
    assert.equal(api.getCurrentBgmApiRelayRetryNotice().keyword, "auto title");
    await api.retryBgmApiRelayNotice("official");
    await flushPanel();
    assert.equal(api.getCurrentBgmApiRelayRetryNotice(), null);
  });

  test(`${label}: retrying an AI search for 86 stays a literal search across panel collapse`, async () => {
    const api = setupRelayPanel(source);
    api.state.subjectId = null;
    api.state.panelCollapsed = true;
    await api.searchSubjects({ keyword: "86", literal: true }).catch(() => {});
    assert.equal(api.getCurrentBgmApiRelayRetryNotice().keyword, "86");
    api.state.panelCollapsed = false;
    api.respond = async () => ({ data: [] });
    await api.retryBgmApiRelayNotice("official");
    assert.equal(JSON.parse(api.calls.at(-1).data).keyword, "86");
    assert.equal(api.state.subjectId, null);
  });

  test(`${label}: header refresh recovers a subject load waiting for a relay decision`, async () => {
    const api = setupRelayPanel(source);
    api.loadSubjectBundle().catch(api.showError);
    await flushPanel();
    assert.match(api.markup, /data-action="retry-official-api"/);
    api.respond = async () => ({ id: 100 });
    await api.bgmRequest("/v0/subjects/999");
    assert.match(api.markup, /data-action="retry-official-api"/, "an unrelated success cannot resolve the pending load");
    api.click("refresh");
    await flushPanel();
    assert.equal(api.state.subject?.id, 100, "refresh must make progress without a second button click");
    assert.equal(api.markup, "");
    assert.equal(api.state.error, "");
  });

  test(label + ": header refresh retries a replacement search without hiding the recovered bind button", async () => {
    const api = setupRelayPanel(source);
    runInSandbox(["isModalBackdropTarget", "renderSearchOrSubject", "renderSearchResults", "renderSearchResult",
      "renderNonMainCandidate"].map(name => extractFunction(source, name)).join("\n"), api);
    Object.assign(api, {
      BGM_WEB_BASE: "https://bgm.tv", getBestSubjectCover: () => "",
      renderInlineAutoPreview: () => "", renderLongVideoBindingPrompt: () => "", renderInlineConfirm: () => "",
    });
    api.loadSubjectBundle().catch(api.showError);
    await flushPanel();
    api.click("dismiss-api-relay");
    await flushPanel();
    api.inputValue = "replacement";
    api.click("search");
    await flushPanel();
    assert.match(api.markup, /data-action="retry-official-api"/);
    const before = api.calls.length;
    api.respond = async ({ method }) => method === "POST" ? { data: [{ id: 202, name: "replacement" }] } : { id: 100 };
    api.click("refresh");
    await flushPanel();
    assert.equal(api.state.searchResults[0].id, 202);
    assert.equal(api.state.subjectSearchOpen, true);
    assert.match(api.renderSearchOrSubject(), /data-action="bind" data-subject-id="202"/);
    assert.deepEqual(api.calls.slice(before).map(call => call.url), ["https://api.bgm.tv/v0/search/subjects?limit=8"]);
    api.click("refresh");
    await flushPanel();
    assert.equal(api.state.subject?.id, 100, "a later refresh without a pending retry reloads the bound subject");
  });

  test(`${label}: a late transport failure cannot open a relay card over the recovered next page`, async () => {
    const api = setupRelayPanel(source);
    const gate = deferred();
    const failure = timeout();
    api.respond = () => gate.promise.then(() => { throw failure; });
    const previous = api.bgmRequest("/v0/subjects/100", { maxRetries: 0 }).catch((error) => error);
    api.state.pageKey = "video:B";
    api.state.subjectId = 200;
    api.routeRefreshSeq += 1;
    api.routeKey = "/video/BVB:p1";
    api.location.href = "https://www.bilibili.com/video/BVB";
    api.respond = async () => ({ id: 200 });
    api.click("refresh");
    await flushPanel();
    assert.equal(api.state.subject?.id, 200);
    gate.resolve();
    await flushPanel();
    assert.equal(api.markup, "", "the superseded request cannot ask the user to retry on this page");
    assert.equal(await previous, failure);
  });

  test(`${label}: a new page sharing an in-flight GET can choose the relay when it fails`, async () => {
    const api = setupRelayPanel(source);
    const gate = deferred();
    api.respond = () => gate.promise.then(() => { throw timeout(); });
    const previous = api.bgmRequest("/v0/subjects/100", { maxRetries: 0, relayScope: api.createBgmApiRelayScope() })
      .catch((error) => error);
    api.state.pageKey = "video:B";
    api.routeRefreshSeq += 1;
    api.routeKey = "/video/BVB:p1";
    api.location.href = "https://www.bilibili.com/video/BVB";
    api.click("refresh");
    assert.equal(api.calls.length, 1, "the second page adopts the same transport request");
    gate.resolve();
    await flushPanel();
    api.respond = async () => ({ id: 100 });
    api.click("use-api-relay", "api.bgmapi.com");
    await flushPanel();
    assert.equal((await previous).id, 100);
    assert.equal(api.state.subject?.id, 100);
    assert.equal(api.state.subjectImageRelayBase, "https://api.bgmapi.com");
    assert.equal(api.markup, "");
  });

  for (const expirePrevious of [false, true]) {
    test(`${label}: header refresh clears a retained warning with the previous GET ${expirePrevious ? "expired" : "still cached"}`, async () => {
      const api = setupRelayPanel(source);
      await keepCollapsedWarning(api);
      if (expirePrevious) api.expireRequests();
      api.respond = async () => ({ id: 100 });
      api.click("refresh");
      await flushPanel();
      assert.equal(api.state.subject?.id, 100);
      assert.equal(api.markup, "", "the retained red card must leave the notice slot after recovery");
      assert.equal(api.state.error, "");
    });
  }

  for (const [action, host] of [["retry-official-api", "api.bgm.tv"], ["use-api-relay", "api.bgmapi.com"]]) {
    test(`${label}: ${action} succeeds without revealing an older collapsed warning`, async () => {
      const api = setupRelayPanel(source);
      await keepCollapsedWarning(api);
      api.expireRequests();
      api.loadSubjectBundle().catch(api.showError);
      await flushPanel();
      const before = api.calls.length;
      api.respond = async () => ({ id: 100 });
      api.click(action, "api.bgmapi.com");
      await flushPanel();
      assert.deepEqual(api.calls.slice(before).map(({ url }) => new URL(url).hostname), [host]);
      assert.equal(api.state.subject?.id, 100);
      assert.equal(api.markup, "");
    });
  }

  test(`${label}: another failure during recovery reports the new error`, async () => {
    const api = setupRelayPanel(source);
    await keepCollapsedWarning(api);
    api.respond = async () => { throw Object.assign(new Error("current request denied"), { status: 403 }); };
    api.click("refresh");
    await flushPanel();
    assert.equal(api.state.error, "current request denied", "the new failure reaches the panel");
    assert.equal(api.state.subject, null);
  });

  for (const sharedWithRead of [false, true]) {
    test(`${label}: header refresh does not replay a collection write ${sharedWithRead ? "sharing a read prompt" : "waiting alone"}`, async () => {
      const api = setupRelayPanel(source);
      if (sharedWithRead) api.loadSubjectBundle().catch(api.showError);
      api.bgmRequest("/v0/users/-/collections/100", {
        method: "PATCH", auth: true, body: { rate: 8 },
      }).catch(() => {});
      await flushPanel();
      assert.match(api.markup, /data-action="retry-official-api"/);
      const before = api.calls.length;
      api.respond = async () => ({ id: 100 });
      api.click("refresh");
      await flushPanel();
      assert.equal(api.state.subject?.id, 100);
      assert.ok(api.calls.slice(before).every(({ method }) => method === "GET"), "refresh only reloads data");
    });
  }

  for (const mode of ["search", "preview"]) {
    const retryAction = mode === "search" ? "search" : "refresh-non-main";
    for (const [action, host] of [["use-api-relay-notice", "api.bgmapi.com"], [retryAction, "api.bgm.tv"]]) {
      test(`${label}: ${mode} recovery via ${action} reaches ${host} and removes the retained warning`, async () => {
        const api = setupRelayPanel(source);
        api.state.subjectId = null;
        await keepCollapsedWarning(api, mode === "search"
          ? () => api.searchSubjects() : async () => api.ensureNonMainPreviewSearch("example"));
        if (action === retryAction) api.expireRequests();
        const before = api.calls.length;
        api.respond = async () => ({ data: [{ id: 100 }] });
        api.click(action, "api.bgmapi.com");
        await flushPanel();
        assert.deepEqual(api.calls.slice(before).map(({ url }) => new URL(url).hostname), [host]);
        const results = mode === "search" ? api.state.searchResults : api.state.nonMainResults;
        assert.equal(results?.[0]?.id, 100);
        assert.equal(api.markup, "");
      });
    }
  }

  for (const [input, lookup] of [["Manual title", "/v0/search/subjects?limit=8"], ["100", "/v0/subjects/100"]]) {
    test(`${label}: retrying a search for ${input} does not rerun an already successful inline preview`, async () => {
      const api = setupRelayPanel(source);
      api.state.subjectId = null;
      api.respond = async () => ({ data: [{ id: 7 }] });
      api.ensureNonMainPreviewSearch("previous auto match");
      await flushPanel();
      assert.equal(api.state.nonMainResults[0].id, 7);
      api.inputValue = input;
      api.respond = () => Promise.reject(timeout());
      await keepCollapsedWarning(api, () => api.searchSubjects());
      assert.equal(api.getSearchKeywordFromInput(), "example", "after expanding, the field offers the page title again");
      const before = api.calls.length;
      const subject = { id: 100, name: "Manual title" };
      api.respond = async () => input === "100" ? subject : { data: [subject] };
      api.click("use-api-relay-notice", "api.bgmapi.com");
      await flushPanel();
      assert.deepEqual(api.calls.slice(before).map(({ url }) => url), [`https://api.bgmapi.com${lookup}`]);
      if (input !== "100") assert.equal(JSON.parse(api.calls[before].data).keyword, input, "retry the failed search text");
      assert.equal(api.state.searchResults[0].id, 100);
      assert.equal(api.state.nonMainResults[0].id, 7);
      assert.equal(api.markup, "");
    });
  }

  for (const previewWaiting of [false, true]) {
    test(`${label}: replacing a failed search settles it ${previewWaiting ? "while a concurrent preview can still retry" : "and dismisses its card"}`, async () => {
      const api = setupRelayPanel(source);
      api.state.subjectId = null;
      api.inputValue = "A";
      let firstSettled = false;
      api.searchSubjects().catch(api.showError).finally(() => { firstSettled = true; });
      await flushPanel();
      assert.match(api.markup, /data-action="retry-official-api"/);
      if (previewWaiting) {
        api.ensureNonMainPreviewSearch("preview");
        await flushPanel();
        assert.ok(api.state.nonMainBusy);
      }

      api.inputValue = "B";
      const before = api.calls.length;
      api.respond = async ({ data }) => ({ data: [{ id: 101, name: JSON.parse(data).keyword }] });
      api.click("search");
      await flushPanel();
      assert.equal(api.state.searchResults[0].name, "B");
      assert.ok(firstSettled, "A should stop waiting when B replaces it");
      assert.equal(api.state.error, "");
      if (previewWaiting) {
        api.click("use-api-relay", "api.bgmapi.com");
        await flushPanel();
        assert.equal(api.state.nonMainResults[0].name, "preview");
        assert.equal(api.state.nonMainError, "");
      }
      assert.deepEqual(api.calls.slice(before).map(({ data }) => JSON.parse(data).keyword),
        previewWaiting ? ["B", "preview"] : ["B"]);
      assert.equal(api.markup, "");
    });
  }
}

const collectionReadPath = "/v0/users/account/collections/100";
function authenticatedRelayPanel(source) {
  const api = setupRelayPanel(source);
  api.state.token = "test-token";
  api.getCollectionReadPath = async (id) => `/v0/users/account/collections/${id}`;
  return api;
}

function paginatedRelayPanel(source) {
  const api = authenticatedRelayPanel(source);
  runInSandbox([
    extractFunction(source, "appendQuery"),
    extractFunction(source, "bgmRequestPagedData", { async: true }),
  ].join("\n"), api);
  return api;
}

const progressPage = (offset, length) => ({
  data: Array.from({ length }, (_, i) => ({ episode: { id: offset + i + 1 }, type: 2 })),
  total: 201, limit: 200, offset,
});

for (const [label, source] of sources) {
  test(label + ": missing or unrelated subject details cannot be cached or published as this binding", async () => {
    for (const detail of [{}, { id: 202 }, { id: [100] }]) {
      const api = paginatedRelayPanel(source);
      const original = api.state.subject = { id: 100, name: "original" };
      const remembered = [];
      api.rememberBindingSubject = async subject => remembered.push(subject);
      api.respond = async ({ url }) => {
        const { pathname } = new URL(url);
        if (pathname === "/v0/subjects/100") return detail;
        if (pathname.endsWith("/episodes")) return { data: [] };
        return { subject_id: 100, type: 3 };
      };
      await api.loadSubjectBundle().catch(api.showError);
      assert.match(api.state.error, /条目.*异常/);
      assert.deepEqual(remembered, []);
      assert.equal(api.state.subject, original);
      assert.equal(api.state.busy, false);
    }
  });

  test(label + ": malformed private reads check the active session once and preserve the original error", async () => {
    for (const endpoint of ["collection", "progress"]) {
      for (const kind of ["valid", "invalid", "http", "storage", "switch"]) {
        const api = paginatedRelayPanel(source);
        const target = endpoint === "collection" ? collectionReadPath : "/v0/users/-/collections/100/episodes";
        const original = api.state.collection = { type: 3, comment: "original" };
        let checks = 0;
        api.state.confirmCurrentSession = async () => {
          checks++;
          if (kind === "storage") throw new Error("storage failure");
          if (kind !== "switch") return true;
          api.state.token = "other";
          api.state.accountVersion++;
          api.state.collection = { type: 3, comment: "other" };
          api.state.error = "new status";
          return false;
        };
        api.respond = async ({ url }) => {
          const { pathname } = new URL(url);
          if (pathname === target && kind !== "valid") {
            if (kind === "http") throw Object.assign(new Error("denied"), { status: 401 });
            return {};
          }
          if (pathname.endsWith("/episodes")) return { data: [] };
          return { id: 100, type: 3, comment: "accepted" };
        };
        await api.loadSubjectBundle().catch(api.showError);
        assert.equal(checks, 1, endpoint + " " + kind);
        if (kind === "switch") {
          assert.equal(api.state.error, "new status");
          assert.equal(api.state.collection.comment, "other");
        } else if (kind === "valid") assert.equal(api.state.collection.comment, "accepted");
        else {
          assert.equal(api.state.collection, original);
          assert.match(api.state.error, kind === "http" ? /denied/ : /数据格式异常/);
        }
      }
    }
  });

  test(label + ": bad episode or progress rows cannot replace a loaded bundle", async () => {
    for (const [badPath, badRow] of [
      ["/v0/episodes", null], ["/v0/episodes", { id: 0, type: 0, sort: 1 }],
      ["/v0/episodes", { id: 1, type: 0, sort: {} }],
      ["/v0/episodes", { id: 1, type: 1, sort: 1, subject_id: 100 }],
      ["/v0/episodes", { id: 1, type: 0, sort: 1, subject_id: 202 }],
      ["/v0/users/-/collections/100/episodes", { episode: { id: 1, subject_id: 202 }, type: 2 }],
      ["/v0/users/-/collections/100/episodes", { episode: { id: 1, type: 1 }, type: 2 }],
      ["/v0/users/-/collections/100/episodes", { episode: { id: 1, type: 0 }, type: -1 }],
      ["/v0/users/-/collections/100/episodes", { episode: { id: 1, type: 0 }, type: 4 }],
      ["/v0/users/-/collections/100/episodes", { episode: { id: 1 }, subject_id: 202, type: 2 }],
      ["/v0/users/-/collections/100/episodes", null],
      ["/v0/users/-/collections/100/episodes", { episode: null, type: 2 }],
      ["/v0/users/-/collections/100/episodes", { episode: { id: 1 } }],
    ]) {
      const api = paginatedRelayPanel(source);
      const episode = { id: 7, type: 0, sort: 1.5, subject_id: 100 };
      const progress = { episode, type: 2 };
      const oldEpisodes = api.state.episodes = [episode];
      const oldProgress = api.state.episodeCollections = [progress];
      let invalid = true;
      api.respond = async ({ url }) => {
        const { pathname } = new URL(url);
        if (invalid && pathname === badPath) return { data: [badRow], total: 1 };
        if (pathname === "/v0/episodes") return { data: [episode] };
        if (pathname.endsWith("/episodes")) return { data: [progress] };
        return { id: 100, type: 3 };
      };
      await api.loadSubjectBundle().catch(api.showError);
      assert.match(api.state.error, /数据格式异常/);
      assert.equal(api.state.busy, false);
      assert.equal(api.state.message, "");
      assert.equal(api.state.episodes, oldEpisodes);
      assert.equal(api.state.episodeCollections, oldProgress);
      invalid = false;
      api.expireRequests();
      await api.loadSubjectBundle();
      assert.equal(api.state.error, "");
      assert.notEqual(api.state.episodes, oldEpisodes);
      assert.notEqual(api.state.episodeCollections, oldProgress);
      assert.equal(api.state.episodes[0].id, 7);
      assert.equal(api.state.episodeCollections[0].episode.id, 7);
    }
  });

  for (const duplicateProgress of [false, true]) {
    test(label + ": overlapping " + (duplicateProgress ? "progress" : "episode") + " pages preserve the previous bundle", async () => {
      const api = paginatedRelayPanel(source);
      const oldEpisodes = api.state.episodes = [{ id: 7, type: 0, sort: 1 }];
      const oldProgress = api.state.episodeCollections = [{ episode: { id: 7 }, type: 2 }];
      const oldCollection = api.state.collection = { type: 2 };
      let overlap = true;
      api.respond = async ({ url }) => {
        const { pathname, searchParams } = new URL(url);
        if (!pathname.endsWith("/episodes")) return { id: 100, type: 3 };
        const progress = pathname.startsWith("/v0/users/");
        const offset = Number(searchParams.get("offset"));
        const ids = offset === 0 ? [1001, 1002] : [overlap && progress === duplicateProgress ? 1002 : 1003];
        const data = ids.map((id, i) => progress
          ? { episode: { id }, type: 2 }
          : { id, type: 0, sort: offset + i + 1 });
        return { total: 3, offset, limit: 2, data };
      };
      await api.loadSubjectBundle().catch(api.showError);
      assert.match(api.state.error, duplicateProgress ? /观看进度.*章节 ID 重复/ : /章节列表.*章节 ID 重复/);
      assert.equal(api.state.busy, false);
      assert.equal(api.state.episodes, oldEpisodes);
      assert.equal(api.state.episodeCollections, oldProgress);
      assert.equal(api.state.collection, oldCollection);

      overlap = false;
      api.expireRequests();
      await api.loadSubjectBundle();
      assert.equal(api.state.error, "");
      assert.deepEqual(Array.from(api.state.episodes, row => row.id), [1001, 1002, 1003]);
      assert.deepEqual(Array.from(api.state.episodeCollections, row => row.episode.id), [1001, 1002, 1003]);
    });
  }

  test(label + ": short pages use the actual row count and invalid later pages never return a partial list", async () => {
    for (const last of [{ id: 2, type: 0, sort: "1.5" }, null, "empty"]) {
      const api = paginatedRelayPanel(source);
      api.respond = async ({ url }) => {
        const offset = Number(new URL(url).searchParams.get("offset"));
        assert.ok(offset === 0 || offset === 1);
        const data = !offset ? [{ id: 1, type: 0, sort: 0 }] : last === "empty" ? [] : [last];
        return { total: 2, limit: 200, offset, data };
      };
      const request = api.bgmRequestPagedData("/v0/episodes?subject_id=100&type=0");
      if (last && last !== "empty") assert.deepEqual(Array.from((await request).data, item => item.id), [1, 2]);
      else await assert.rejects(request, /数据格式异常|不完整/);
    }
    const api = paginatedRelayPanel(source);
    api.respond = async () => null;
    const empty = await api.bgmRequestPagedData("/v0/users/-/collections/100/episodes?episode_type=0", { allow404: true });
    assert.equal(empty.data.length, 0, "a missing collection has no progress");
    assert.equal(empty.notFound, true);
    api.expireRequests();
    api.respond = async () => ({ total: 0, data: [] });
    const confirmed = await api.bgmRequestPagedData("/v0/users/-/collections/100/episodes?episode_type=0", { allow404: true });
    assert.equal(confirmed.data.length, 0);
    assert.equal(confirmed.notFound, undefined);
  });

  test(label + ": a second progress page must belong to the first page's session", async () => {
    for (const kind of ["single", "same", "switch", "logout", "returned", "storage", "official", "relay", "managed"]) {
      const api = paginatedRelayPanel(source);
      let checks = 0, managed = 0, relayReads = 0;
      api.state.confirmCurrentSession = async () => {
        checks++;
        if (kind === "storage") throw new Error("storage failure");
        if (kind !== "switch" && kind !== "logout") return true;
        api.state.token = kind === "switch" ? "other" : "";
        api.state.accountVersion++;
        return false;
      };
      api.readValueFresh = key => {
        assert.equal(key, api.STORAGE.token);
        relayReads++;
        return api.state.token;
      };
      api.respond = async ({ url }) => {
        const offset = Number(new URL(url).searchParams.get("offset"));
        if (kind === "single") return { data: [], total: 0 };
        if (kind === "returned") api.state.accountVersion += 2;
        return progressPage(offset, offset ? 1 : 200);
      };
      const request = api.bgmRequestPagedData("/v0/users/-/collections/100/episodes?episode_type=0", {
        auth: true, authToken: api.state.token, pageSize: 200,
        relayScope: { choice: kind === "relay" ? "api.bgmapi.com" : kind === "official" ? "official" : "" },
        beforeNextPage: kind === "managed" ? async () => { managed++; } : undefined,
      });
      const blocked = ["switch", "logout", "returned", "storage"].includes(kind);
      if (blocked) await assert.rejects(request, /账号已切换|storage failure/, kind);
      else assert.equal((await request).data.length, kind === "single" ? 0 : 201, kind);
      assert.equal(api.calls.length, blocked || kind === "single" ? 1 : 2, kind);
      assert.equal(checks, ["same", "switch", "logout", "storage", "official"].includes(kind) ? 1 : 0, kind);
      assert.equal(relayReads, kind === "relay" ? 2 : 0);
      assert.equal(managed, kind === "managed" ? 1 : 0);
    }
  });

  test(`${label}: a finished bundle cannot send another authenticated page through its old relay choice`, async () => {
    const api = paginatedRelayPanel(source);
    const firstPage = deferred();
    const progressPath = "/v0/users/-/collections/100/episodes";
    api.respond = async ({ url }) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname === "/v0/subjects/100") throw Object.assign(new Error("subject denied"), { status: 403 });
      if (pathname === progressPath && searchParams.get("offset") === "0") {
        await firstPage.promise;
        return progressPage(0, 200);
      }
      if (pathname === progressPath) return progressPage(200, 1);
      if (pathname === collectionReadPath) return { type: 3, subject_id: 100 };
      return { data: [] };
    };
    await api.loadSubjectBundle(api.createBgmApiRelayScope("api.bgmapi.com")).catch(api.showError);
    assert.equal(api.state.error, "subject denied");
    const progressReads = () => api.calls.filter(call => new URL(call.url).pathname === progressPath);
    assert.equal(progressReads().length, 1);
    assert.equal(progressReads()[0].options.auth, true);
    assert.equal(new URL(progressReads()[0].url).hostname, "api.bgmapi.com");
    firstPage.resolve();
    await flushPanel();
    assert.equal(progressReads().length, 1, "the retired scope cannot start the next page with the account token");
  });

  for (const change of ["account", "route"]) {
    test(`${label}: a pending bundle keeps its original ${change} when requesting another page`, async () => {
      const api = paginatedRelayPanel(source);
      const firstPage = deferred();
      const oldToken = api.state.token;
      const oldProgressPath = "/v0/users/-/collections/100/episodes";
      const oldProgress = (call) => new URL(call.url).pathname === oldProgressPath && call.options.authToken === oldToken;
      api.respond = async (call) => {
        const { pathname, searchParams } = new URL(call.url);
        if (oldProgress(call)) {
          if (searchParams.get("offset") === "0") {
            await firstPage.promise;
            return progressPage(0, 200);
          }
          if (change === "route") throw timeout();
          return progressPage(200, 1);
        }
        if (/^\/v0\/subjects\/\d+$/.test(pathname)) return { id: Number(pathname.split("/").at(-1)) };
        if (/^\/v0\/users\/account\/collections\/\d+$/.test(pathname)) return { type: 3, subject_id: Number(pathname.split("/").at(-1)) };
        return { data: [], total: 0 };
      };
      // The account case starts with an explicit relay choice. The route case
      // would open a new official retry card if an old second page were sent.
      const scope = api.createBgmApiRelayScope(change === "account" ? "api.bgmapi.com" : "");
      const oldBundle = api.loadSubjectBundle(scope).catch(api.showError);
      await flushPanel();
      assert.equal(api.calls.filter(oldProgress).length, 1);
      if (change === "account") {
        api.state.token = "replacement-token";
        api.pendingRequests.clear();
      } else {
        api.state.subjectId = 200;
        api.state.pageKey = "video:B";
        api.routeRefreshSeq += 1;
        api.routeKey = "/video/BVB:p1";
        api.location.href = "https://www.bilibili.com/video/BVB";
      }
      api.click("refresh");
      await flushPanel();
      assert.equal(api.state.subject?.id, api.state.subjectId);
      firstPage.resolve();
      await flushPanel();
      assert.equal(api.calls.filter(oldProgress).length, 1, "the remaining page belongs to the previous panel");
      assert.equal(api.markup, "");
      await oldBundle;
    });
  }

  test(`${label}: a finished bundle's late private read cannot reopen the recovered same-page panel`, async () => {
    const api = authenticatedRelayPanel(source);
    const endFirstBundle = deferred(), oldFinalAttempt = deferred();
    let subjectReads = 0, collectionReads = 0;
    api.respond = async ({ url }) => {
      const path = new URL(url).pathname;
      if (path === collectionReadPath) {
        collectionReads += 1;
        if (collectionReads <= api.REQUEST_MAX_RETRIES) throw timeout();
        if (collectionReads === api.REQUEST_MAX_RETRIES + 1) {
          await oldFinalAttempt.promise;
          throw timeout();
        }
        return { type: 3 };
      }
      if (++subjectReads === 1) {
        await endFirstBundle.promise;
        throw Object.assign(new Error("first bundle failed"), { status: 403 });
      }
      return { id: 100 };
    };
    const first = api.loadSubjectBundle().catch(api.showError);
    await flushPanel();
    assert.equal(collectionReads, api.REQUEST_MAX_RETRIES + 1);
    endFirstBundle.resolve();
    await first;
    assert.equal(api.state.error, "first bundle failed");
    api.click("refresh");
    await flushPanel();
    assert.equal(api.state.subject?.id, 100);
    assert.equal(api.state.collection?.type, 3);
    const retryingAfterRecovery = api.renderBgmApiRetryNotice();
    oldFinalAttempt.resolve();
    await flushPanel();
    assert.equal(api.markup, "", "the old private request must not open a card on the same subject");
    assert.equal(retryingAfterRecovery, "", "the retired batch must not report retry progress after recovery");
    assert.equal(api.state.error, "");
  });

  test(`${label}: a finished bundle releases a private read already waiting for a choice`, async () => {
    const api = authenticatedRelayPanel(source);
    const endBundle = deferred();
    const request = api.bgmRequest;
    let privateReadSettled = false;
    api.bgmRequest = (path, options) => {
      const promise = request(path, options);
      if (path === collectionReadPath) promise.catch(() => { privateReadSettled = true; });
      return promise;
    };
    api.respond = async ({ url }) => {
      if (new URL(url).pathname === collectionReadPath) throw timeout();
      await endBundle.promise;
      throw Object.assign(new Error("subject denied"), { status: 403 });
    };
    const load = api.loadSubjectBundle().catch(api.showError);
    await flushPanel();
    assert.match(api.markup, /data-action="retry-official-api"/);
    assert.equal(privateReadSettled, false);
    endBundle.resolve();
    await load;
    await flushPanel();
    assert.ok(privateReadSettled, "the orphaned private read must finish without another click");
    assert.equal(api.markup, "");
    assert.equal(api.state.error, "subject denied");
  });

  for (const alreadyWaiting of [false, true]) {
    test(`${label}: a replacement bundle retains the shared GET ${alreadyWaiting ? "already waiting for a choice" : "that fails after its first consumer finishes"}`, async () => {
      const api = authenticatedRelayPanel(source);
      const failOfficialSubject = deferred(), endFirstBundle = deferred();
      let officialSubjectReads = 0, collectionReads = 0;
      api.respond = async ({ url }) => {
        const { pathname, hostname } = new URL(url);
        if (pathname === collectionReadPath) {
          if (++collectionReads === 1) {
            await endFirstBundle.promise;
            throw Object.assign(new Error("old private read denied"), { status: 403 });
          }
          return { type: 3 };
        }
        if (hostname === "api.bgm.tv") {
          officialSubjectReads += 1;
          await failOfficialSubject.promise;
          throw timeout();
        }
        return { id: 100 };
      };

      const first = api.loadSubjectBundle().catch(api.showError);
      if (alreadyWaiting) failOfficialSubject.resolve();
      await flushPanel();
      if (alreadyWaiting) assert.match(api.markup, /data-action="retry-official-api"/);
      const beforeAdoption = officialSubjectReads;
      // A collection edit invalidates the bundle, while its public GET remains shareable.
      api.state.collectionRefreshContext = {};
      const replacement = api.loadSubjectBundle().catch(api.showError);
      await flushPanel();
      assert.equal(collectionReads, 2, "both batches read their own collection");
      assert.equal(officialSubjectReads, beforeAdoption, "the replacement shared the public GET");
      endFirstBundle.resolve();
      await first;
      failOfficialSubject.resolve();
      await flushPanel();
      assert.match(api.markup, /data-action="use-api-relay"/, "the live consumer still needs a choice");
      api.click("use-api-relay", "api.bgmapi.com");
      await replacement;
      assert.equal(api.state.subject?.id, 100);
      assert.equal(api.state.subjectImageRelayBase, "https://api.bgmapi.com");
      assert.equal(api.state.error, "");
      assert.equal(api.markup, "");
    });
  }
}

for (const [label, source] of sources) {
  const path = "/v0/users/-/collections/100";
  const rating = (rate) => ({ method: "PATCH", body: { type: 3, rate }, auth: true });
  const episodes = (ids, type) => ({ method: "PATCH", body: { episode_id: ids, type }, auth: true });

  test(label + ": the first collection write requires the stored account even before a change notification", async () => {
    for (const request of [{ method: "POST", auth: true, body: { type: 3 } }, rating(6), episodes([1001], 2)]) {
      for (const stored of ["", "other-token", null]) {
        const api = setup(source);
        api.state.apiRelayAutoFallbackEnabled = true;
        api.readValueFresh = async key => {
          assert.equal(key, api.STORAGE.token);
          if (stored === null) throw new Error("storage offline");
          return stored;
        };
        const target = request.body.episode_id ? path + "/episodes" : path;
        await assert.rejects(api.bgmRequest(target, request), stored === null ? /storage offline/ : /Token 已更改/);
        assert.deepEqual(api.calls, []);
        assert.deepEqual(api.delays, []);
        assert.equal(api.state.collectionWriteScopes.size, 0);
      }
    }
  });

  test(label + ": the first write rechecks the account, route and progress guard after reading storage", async () => {
    for (const change of ["account", "route", "pause"]) {
      const api = setup(source);
      const gate = deferred();
      let active = true;
      api.readValueFresh = () => gate.promise;
      const task = api.bgmRequest(path + "/episodes", { ...episodes([1001], 2), canContinue: () => active });
      if (change === "account") api.state.accountVersion++;
      if (change === "route") api.routeKey = "/video/BVB:p2";
      if (change === "pause") active = false;
      gate.resolve(api.state.token);
      await assert.rejects(task, /请求已结束/);
      assert.deepEqual(api.calls, [], change);
      assert.equal(api.state.collectionWriteScopes.size, 0);
    }
  });

  test(label + ": overlapping writes wait for the first account check and then verify their own credential", async () => {
    const api = setup(source);
    const gate = deferred();
    let reads = 0;
    api.readValueFresh = () => ++reads === 1 ? gate.promise : "";
    const first = api.bgmRequest(path, rating(6));
    const second = api.bgmRequest(path, rating(9));
    assert.equal(reads, 1);
    assert.deepEqual(api.calls, []);
    gate.resolve(api.state.token);
    await first;
    await assert.rejects(second, /Token 已更改/);
    assert.equal(reads, 2);
    assert.deepEqual(api.calls.map(call => JSON.parse(call.data).rate), [6]);
    assert.equal(api.state.collectionWriteScopes.size, 0);
  });

  test(label + ": an expired write cannot dispatch in the microtask after authorization", async () => {
    for (const change of ["account", "route", "pause"]) {
      const api = setup(source);
      let active = true;
      const task = api.bgmRequest(path + "/episodes", { ...episodes([1001], 2), canContinue: () => active });
      await Promise.resolve();
      if (change === "account") api.state.accountVersion++;
      if (change === "route") api.routeKey = "/video/BVB:p2";
      if (change === "pause") active = false;
      await assert.rejects(task, /请求已结束/);
      assert.deepEqual(api.calls, [], change);
      assert.equal(api.state.collectionWriteScopes.size, 0);
    }
  });

  test(label + ": a lost collection response cannot replay over a newer edit to one of the same fields", async () => {
    const old = { type: 3, rate: 4, comment: "old", private: false, tags: ["a", "b"] };
    const changed = /收藏记录.*停止重试.*刷新/;
    for (const [name, before, patch, remote, expected] of [
      ["rating", old, { rate: 8 }, { ...old, rate: 9 }, changed],
      ["clear rating", old, { rate: 0 }, { ...old, rate: 9 }, changed],
      ["comment", old, { comment: "ours" }, { ...old, comment: "theirs" }, changed],
      ["clear tags", old, { tags: [] }, { ...old, tags: ["c"] }, changed],
      ["status", old, { type: 2 }, { ...old, type: 1 }, changed],
      ["form", old, { type: 2, rate: 8, comment: "" }, { ...old, type: 2, rate: 9, comment: "" }, changed],
      ["removed", old, { comment: "" }, null, changed],
      ["created elsewhere", null, { type: 2 }, old, changed],
      ["create retry", null, { type: 2 }, null, "retry"],
      ["already created", null, { type: 3 }, old, "saved"],
      ["own values", old, { rate: 8, comment: "" }, { ...old, rate: 8, comment: "" }, "saved"],
      ["other fields", old, { rate: 8 }, { ...old, type: 1, comment: "new" }, "retry"],
      ["unchanged tags", old, { tags: [] }, { ...old, tags: ["b", "a"] }, "retry"],
      ["mixed", old, { type: 2, rate: 8 }, { ...old, type: 2 }, "retry"],
      ["incomplete read", old, { rate: 8 }, { type: 3 }, /字段不完整/],
      ["incomplete original", { type: 3 }, { rate: 8 }, old, "retry"],
    ]) {
      for (const route of ["official", "relay", "automatic"]) {
        const api = setupCollectionEdit(source, before);
        api.state.apiRelayAutoFallbackEnabled = route === "automatic";
        api.respond = async ({ method }) => {
          if (api.calls.length === 1) throw Object.assign(new Error("lost"), route === "official" ? { status: 503 }
            : { transportKind: "connection", isTransportFailure: true });
          return method === "GET" ? remote : null;
        };
        const saving = api.save(patch);
        if (expected instanceof RegExp) await assert.rejects(saving, expected, name);
        else assert.equal(await saving, true, name);
        const method = before ? "PATCH" : "POST";
        assert.deepEqual(api.calls.map(call => call.method), expected === "retry" ? [method, "GET", method] : [method, "GET"], name);
        assert.equal(new URL(api.calls[1].url).host, route === "official" ? "api.bgm.tv" : "api.bgmapi.com", name);
        assert.ok(api.calls.every(call => !call.data || call.data === JSON.stringify(patch)), name);
        assert.equal(api.state.collectionWriteScopes.size, 0);
      }
    }
  });

  test(label + ": a verified deletion cannot be missed before a stale first edit or a retry with identical defaults", async () => {
    for (const after of [0, 1, 2, 3]) {
      const initial = { type: 3, rate: 0 };
      const api = setupCollectionEdit(source, initial);
      api.state.catchUpEpisodeChange = async () => {
        if (api.calls.length === after) {
          for (const scope of api.state.collectionWriteScopes.values()) scope.closed = true;
        }
        return true;
      };
      api.respond = async ({ method }) => {
        if (api.calls.length === 1) throw Object.assign(new Error("lost"), { status: 503 });
        return method === "GET" ? { ...initial } : null;
      };
      const saving = api.save({ rate: 8 });
      if (after === 3) assert.equal(await saving, true);
      else await assert.rejects(saving, /请求已结束/);
      assert.deepEqual(api.calls.map(call => call.method), ["PATCH", "GET", "PATCH"].slice(0, after));
      assert.equal(api.state.collectionWriteScopes.size, 0);
    }
  });

  test(label + ": a conflicting edit cannot be hidden by an older pending rating after refresh", async () => {
    for (const removed of [false, true]) {
      const old = { type: 3, rate: 4, comment: "accepted" };
      const api = setupCollectionEdit(source, old);
      api.state.pendingCollection = { subjectId: 100, accountVersion: 0, createdAt: Date.now(), snapshot: old,
        rate: old.rate, comment: old.comment };
      const remote = removed ? null : { ...old, rate: 9, comment: "lagging" };
      api.respond = async ({ method }) => {
        if (method === "GET") return remote;
        throw Object.assign(new Error("lost"), { status: 503 });
      };
      await assert.rejects(api.save({ rate: 8 }), /停止重试/);
      assert.deepEqual(api.calls.map(call => call.method), ["PATCH", "GET"]);
      const refreshed = api.mergePendingCollection(remote);
      if (removed) assert.equal(refreshed, null);
      else {
        assert.equal(refreshed.rate, 9);
        assert.equal(refreshed.comment, "accepted");
      }
    }
  });

  test(label + ": replay checks use a previous rating's settled value after overlapping edits", async () => {
    for (const failed of [true, false]) {
      const api = setupCollectionEdit(source, { type: 3, rate: 4 });
      const gate = deferred();
      api.respond = async ({ method }) => {
        if (api.calls.length === 1) {
          await gate.promise;
          if (failed) throw Object.assign(new Error("denied"), { status: 403 });
        } else if (api.calls.length === 2) throw Object.assign(new Error("lost"), { status: 503 });
        else if (method === "GET") return { type: 3, rate: failed ? 4 : 8 };
        return null;
      };
      const first = api.save({ rate: 8 });
      await new Promise(setImmediate);
      const second = api.save({ rate: 9 });
      gate.resolve();
      assert.deepEqual(await Promise.all([first, second]), [false, true]);
      assert.deepEqual(api.calls.map(call => call.method), ["PATCH", "PATCH", "GET", "PATCH"]);
      assert.equal(api.state.collection.rate, 9);
    }
    const api = setupCollectionEdit(source, { type: 3, rate: 4 });
    const gate = deferred();
    api.respond = async ({ method }) => {
      if (api.calls.length === 1) await gate.promise;
      else if (api.calls.length === 2) throw Object.assign(new Error("lost"), { status: 503 });
      else if (method === "GET") return { type: 3, rate: 4 };
      return null;
    };
    const comment = api.save({ comment: "pending" });
    await new Promise(setImmediate);
    const rating = api.save({ rate: 9 });
    await new Promise(setImmediate);
    gate.resolve();
    assert.deepEqual(api.calls.map(call => call.method), ["PATCH", "PATCH", "GET", "PATCH"], "a separate comment does not block a rating");
    assert.deepEqual(await Promise.all([comment, rating]), [false, true]);
  });

  test(label + ": a lost connection or 5xx collection write needs a fresh read before any replay", async () => {
    for (const status of [0, 500, 502, 503, 504, 599]) {
      for (const request of [{ method: "POST", auth: true, body: { type: 3 } }, rating(6), episodes([1001], 2)]) {
        for (const result of ["saved", "not saved", "unavailable"]) {
          const api = setup(source);
          api.state.username = "account";
          const progress = Boolean(request.body.episode_id);
          api.respond = async ({ method }) => {
            if (api.calls.length === 1 || result === "unavailable") {
              throw Object.assign(new Error("gateway"), status ? { status }
                : { status: 0, transportKind: "connection", isTransportFailure: true });
            }
            if (method !== "GET") return null;
            const saved = result === "saved";
            if (progress) return { data: saved ? [{ episode: { id: 1001 }, type: 2 }] : [], total: saved ? 1 : 0 };
            return saved ? { type: 3, rate: 6 } : null;
          };
          api.requestBgmApiFallbackChoice = async () => "cancel";
          const call = api.bgmRequest(progress ? path + "/episodes" : path, request);
          if (result === "unavailable") await assert.rejects(call, /gateway/);
          else await call;
          assert.deepEqual(api.calls.map(entry => entry.method), result === "unavailable"
            ? [request.method, "GET", "GET", "GET"] : result === "saved"
              ? [request.method, "GET"] : [request.method, "GET", request.method], status + " " + result);
          assert.ok(api.calls.every(entry => entry.options.authToken === "test-token"));
        }
      }
    }
  });

  test(label + ": automatic fallback checks whether a disconnected POST succeeded before replaying it", async () => {
    const api = setup(source);
    api.state.apiRelayAutoFallbackEnabled = true;
    api.state.username = "account";
    api.respond = async () => {
      if (api.calls.length === 1) throw Object.assign(new Error("lost response"), {
        status: 0, transportKind: "connection", isTransportFailure: true,
      });
      return { type: 3 };
    };
    await api.bgmRequest(path, { method: "POST", auth: true, body: { type: 3 } });
    assert.deepEqual(api.calls.map(({ method, url }) => [method, url]), [
      ["POST", api.API_BASE + path],
      ["GET", "https://api.bgmapi.com/v0/users/account/collections/100"],
    ]);
  });

  test(label + ": returning to the same token cannot replay or display an older account's retry", async () => {
    for (const scoped of [true, false]) {
      const api = setup(source);
      const old = api.captureBgmApiRetryContext();
      api.respond = async () => { throw timeout(); };
      api.sleep = async () => {
        api.state.accountVersion += 2;
        assert.equal(api.isBgmApiRetryContextCurrent(old), false);
        assert.equal(api.renderBgmApiRetryNotice(), "");
      };
      await assert.rejects(api.bgmRequest("/v0/me", { auth: true, relayScope: scoped ? { closed: false } : null }));
      assert.equal(api.calls.length, 1);
      assert.equal(api.bgmApiRetryRequests.size, 0);
    }
  });

  for (const type of [0, 2]) {
    test(label + ": a timed-out episode PATCH type " + type + " stays uncertain on overlapping or overfull pages", async () => {
      for (const kind of ["duplicate", "overflow", "conflicting duplicate"]) {
        const api = setup(source);
        api.respond = async ({ method, url }) => {
          if (api.calls.length === 1) throw timeout();
          if (method !== "GET") return null;
          const offset = Number(new URL(url).searchParams.get("offset"));
          const row = (id) => ({ episode: { id }, type: offset ? type : 2 - type });
          const data = kind === "overflow" && offset ? [row(1002), row(1003)]
            : [row(kind === "conflicting duplicate" ? 1002 : 1001)];
          return { data, offset, limit: 1, total: 2 };
        };
        await assert.rejects(api.bgmRequest(path + "/episodes", episodes([1002], type)),
          kind === "overflow" ? /写入超时.*数据格式异常.*刷新/ : /写入超时.*章节 ID 重复.*刷新/);
        assert.deepEqual(api.calls.map(({ method }) => method), ["PATCH", "GET", "GET"], kind);
        assert.deepEqual(api.calls.slice(1).map(({ url }) => new URL(url).searchParams.get("offset")), ["0", "1"]);
        assert.equal(api.calls[0].options.writeScope.uncertain, true);
      }
    });
  }

  test(label + ": an unknown watch status cannot authorize a second episode PATCH", async () => {
    for (const status of [-1, 4, 5]) {
      for (const type of [0, 2]) {
        const api = setup(source);
        api.respond = async ({ method }) => {
          if (api.calls.length === 1) throw timeout();
          if (method === "GET") return { data: [{ episode: { id: 1001, type: 0 }, type: status }], total: 1 };
          return null;
        };
        await assert.rejects(api.bgmRequest(path + "/episodes", episodes([1001], type)), /写入超时.*数据格式异常/);
        assert.deepEqual(api.calls.map(call => call.method), ["PATCH", "GET"]);
      }
    }
    const api = setup(source);
    for (const type of [0, 1, 2, 3]) {
      assert.ok(api.isEpisodePage({ data: [{ episode: { id: 1001, type: 0 }, type }] }, true, 100, true));
    }
  });

  test(label + ": a malformed or unrelated collection cannot confirm or replay a lost write", async () => {
    for (const collection of [{ type: 9, rate: 6 }, { type: 3, rate: 6, subject_id: 999 }, { type: 3, rate: 4, subject: { id: 999 } }]) {
      const api = setup(source);
      api.state.username = "account";
      api.respond = async () => {
        if (api.calls.length === 1) throw timeout();
        return collection;
      };
      await assert.rejects(api.bgmRequest(path, rating(6)), /收藏.*异常/);
      assert.deepEqual(api.calls.map(call => call.method), ["PATCH", "GET"]);
    }
  });

  test(label + ": missing or malformed fields cannot settle a lost collection write in either direction", async () => {
    const cleared = { type: 3, comment: "", rate: 0, tags: [], private: false };
    for (const [body, collection] of [
      [cleared, { type: 3 }], [{ comment: "new" }, { type: 3 }], [rating(8).body, { type: 2 }],
      [cleared, { ...cleared, private: "false" }], [cleared, { ...cleared, comment: [] }],
      [cleared, { ...cleared, tags: "bad" }], [cleared, { ...cleared, tags: [null] }],
      [cleared, { ...cleared, rate: false }], [cleared, { ...cleared, rate: 11 }],
      [cleared, cleared],
    ]) {
      const api = setup(source);
      api.state.username = "account";
      api.respond = async () => {
        if (api.calls.length === 1) throw timeout();
        return collection;
      };
      const request = api.bgmRequest(path, { method: "PATCH", body, auth: true });
      if (body === collection) await request;
      else await assert.rejects(request, error => error.writeUncertain && /收藏.*核对/.test(error.message));
      assert.deepEqual(api.calls.map(call => call.method), ["PATCH", "GET"]);
    }
  });

  test(label + ": transient verification failures retry only the GET until a mismatch is known", async () => {
    for (const failure of [timeout(), Object.assign(new Error("unavailable"), { status: 503 })]) {
      for (const applied of [true, false]) {
        const api = setup(source);
        api.state.username = "account";
        api.respond = async () => {
          if (api.calls.length === 1) throw timeout();
          if (api.calls.length === 2) throw failure;
          return { type: 3, rate: applied ? 6 : 4 };
        };
        await api.bgmRequest(path, rating(6));
        assert.deepEqual(api.calls.map(call => call.method),
          applied ? ["PATCH", "GET", "GET"] : ["PATCH", "GET", "GET", "PATCH"]);
      }
    }
  });

  test(label + ": account changes during automatic relay authorization block verification and replay", async () => {
    for (const stage of ["verification", "replay"]) {
      const api = setup(source);
      api.state.username = "account";
      api.state.apiRelayAutoFallbackEnabled = true;
      let storedToken = api.state.token;
      let checks = 0;
      api.readValueFresh = key => {
        if (key === api.STORAGE.token) return storedToken;
        // Another tab has cleared its token by the time consent is read.
        // The local change listener has not yet updated state.token.
        if (++checks === (stage === "verification" ? 2 : 3)) storedToken = "";
        return "1";
      };
      api.respond = async ({ method }) => {
        if (api.calls.length === 1) throw timeout();
        return method === "GET" ? { type: 3, rate: 4 } : null;
      };
      await assert.rejects(api.bgmRequest(path, rating(7)), /Token 已更改/);
      assert.deepEqual(api.calls.map(call => call.method), stage === "verification" ? ["PATCH"] : ["PATCH", "GET"]);
      assert.equal(api.state.collectionWriteScopes.size, 0);
    }
  });

  test(label + ": automatic verification and replay never dispatch after local consent was revoked", async () => {
    for (const uncertain of [true, false]) {
      for (const beforeCheck of [true, false]) {
        const api = setup(source);
        api.state.username = "account";
        api.state.apiRelayAutoFallbackEnabled = true;
        const sent = [];
        const revoke = () => { api.state.apiRelayAutoFallbackEnabled = false; };
        api.readAutomaticRelayAccess = () => {
          // Queue revocation immediately before or after the final in-memory check.
          queueMicrotask(beforeCheck ? revoke : () => queueMicrotask(revoke));
          return { token: api.state.token, enabled: true };
        };
        api.respond = async ({ method }) => {
          sent.push([method, api.state.apiRelayAutoFallbackEnabled]);
          return { type: 3, rate: 7 };
        };
        const request = api.bgmRequestWithRetry("PATCH", "https://api.bgmapi.com" + path, JSON.stringify({ rate: 7 }), {
          auth: true, authToken: api.state.token, automaticRelay: true, replay: true, writeScope: { uncertain },
        });
        if (beforeCheck) await assert.rejects(request, /自动回退已关闭/);
        else await request;
        assert.deepEqual(sent, beforeCheck ? [] : [[uncertain ? "GET" : "PATCH", true]]);
      }
    }
  });

  test(label + ": recheck relay authorization before forwarding a credential and during relay backoff", async () => {
    for (const when of ["before", "during", "unavailable"]) {
      const api = setup(source);
      api.state.apiRelayAutoFallbackEnabled = true;
      api.readValueFresh = (key) => {
        if (key === api.STORAGE.token) return api.state.token;
        if (when === "unavailable") throw new Error("storage unavailable");
        return when === "during" && api.calls.length === 1 ? "1" : "0";
      };
      api.requestBgmApiFallbackChoice = async () => "cancel";
      api.respond = async () => { throw timeout(); };
      await assert.rejects(api.bgmRequest("/v0/me", { auth: true }));
      const destinations = api.calls.map((call) => new URL(call.url).hostname);
      assert.deepEqual(destinations, when === "during" ? ["api.bgm.tv", "api.bgmapi.com"] : ["api.bgm.tv"]);
    }
  });

  test(label + ": a manually selected relay cannot receive a cleared token on the first or next page", async () => {
    for (const clearAfter of [0, 1]) {
      const api = setup(source);
      runInSandbox([extractFunction(source, "appendQuery"),
        extractFunction(source, "bgmRequestPagedData", { async: true })].join("\n"), api);
      api.readValueFresh = key => {
        assert.equal(key, api.STORAGE.token);
        return api.calls.length < clearAfter ? api.state.token : "";
      };
      api.respond = async ({ url }) => {
        const offset = Number(new URL(url).searchParams.get("offset"));
        return { data: [{ episode: { id: 1001 + offset }, type: 2 }], total: 2, offset };
      };
      const request = api.bgmRequestPagedData(path + "/episodes?episode_type=0", {
        auth: true, pageSize: 1, relayScope: { choice: "api.bgmapi.com" },
      });
      await assert.rejects(request, /Token 已更改/);
      assert.equal(api.calls.length, clearAfter);
      assert.ok(api.calls.every(call => new URL(call.url).hostname === "api.bgmapi.com"));
      assert.deepEqual(api.delays, []);
    }
  });

  test(label + ": clearing credentials invalidates retries and fallback, even before the change notification", async () => {
    for (const when of ["backoff", "fallback", "storage"]) {
      const api = setup(source);
      api.state.apiRelayAutoFallbackEnabled = when === "fallback";
      api.respond = async () => {
        if (when === "fallback") api.state.token = "";
        throw timeout();
      };
      api.sleep = async () => {
        if (when === "backoff") api.state.token = "";
        if (when === "storage") api.readValueFresh = () => "";
      };
      const request = api.bgmRequest(path, rating(6));
      await assert.rejects(request);
      assert.deepEqual(api.calls.map((call) => call.method), ["PATCH"], when);
    }
  });

  test(label + ": a newer rating supersedes an old retry, preserving independent episode writes", async () => {
    for (const kind of ["rating", "episode", "independent"]) {
      const api = setup(source);
      const gate = deferred();
      const waiting = deferred();
      const target = kind === "rating" ? path : path + "/episodes";
      api.state.username = "account_A";
      api.sleep = () => { waiting.resolve(); return gate.promise; };
      api.respond = async ({ method }) => {
        if (api.calls.length === 1) throw timeout();
        return method === "GET" ? { data: [], total: 0 } : null;
      };
      const first = api.bgmRequest(target, kind === "rating" ? rating(6) : episodes([1001], 2)).catch(() => {});
      await waiting.promise;
      await api.bgmRequest(target, kind === "rating" ? rating(9) : episodes([kind === "episode" ? 1001 : 1002], 0));
      gate.resolve();
      await first;
      const writes = api.calls.filter((call) => call.method === "PATCH").map((call) => JSON.parse(call.data));
      assert.deepEqual(writes.map((body) => body.rate ?? body.type), kind === "rating" ? [6, 9] : kind === "episode" ? [2, 0] : [2, 0, 2]);
    }
  });

  test(label + ": pausing auto-watch during backoff or verification stops its PATCH without blocking manual progress", async () => {
    for (const phase of ["before", "backoff", "verification"]) {
      const api = setup(source);
      let active = phase !== "before";
      api.sleep = async () => { if (phase === "backoff") active = false; };
      api.respond = async ({ method }) => {
        if (api.calls.length === 1) throw timeout();
        if (method === "GET") {
          active = false;
          return { total: 0, data: [] };
        }
      };
      const target = path + "/episodes";
      await assert.rejects(api.bgmRequest(target, { ...episodes([1001], 2), canContinue: () => active }));
      assert.deepEqual(api.calls.map(call => call.method), phase === "before" ? []
        : phase === "backoff" ? ["PATCH"] : ["PATCH", "GET"]);
      assert.equal(api.state.collectionWriteScopes.size, 0);
      assert.equal(api.bgmApiRetryRequests.size, 0);
      api.respond = async () => null;
      await api.bgmRequest(target, episodes([1001], 0));
      assert.equal(api.calls.at(-1).method, "PATCH");
      assert.equal(JSON.parse(api.calls.at(-1).data).type, 0);
    }
  });

  test(label + ": an automatic mark must still belong to the saved binding when a retry is dispatched", async () => {
    for (const relay of [false, true]) {
      for (const change of ["initial", "backoff", "verification", "none"]) {
        const api = setup(source);
        api.state.apiRelayAutoFallbackEnabled = relay;
        const target = path + "/episodes";
        let current = change !== "initial";
        api.respond = async ({ method }) => {
          if (api.calls.length === 1) {
            if (change === "backoff") current = false;
            if (relay) throw timeout();
            throw Object.assign(new Error("unavailable"), { status: 503 });
          }
          if (method === "GET") {
            if (change === "verification") current = false;
            return { total: 0, data: [] };
          }
          return null;
        };
        const request = api.bgmRequest(target, {
          ...episodes([1001], 2), revalidateBinding: async () => current,
        });
        if (change === "none") await request;
        else await assert.rejects(request, /绑定|映射/);
        const expected = change === "initial" ? [] : change === "backoff" ? ["PATCH"]
          : change === "verification" ? ["PATCH", "GET"] : ["PATCH", "GET", "PATCH"];
        assert.deepEqual(api.calls.map(call => call.method), expected, change);
        assert.equal(api.state.collectionWriteScopes.size, 0);
        assert.equal(api.bgmApiRetryRequests.size, 0);
        api.respond = async () => null;
        await api.bgmRequest(target, episodes([1001], 0));
        assert.equal(JSON.parse(api.calls.at(-1).data).type, 0);
      }
    }
  });

  test(label + ": overlapping fields wait for an in-flight request and disjoint writes run immediately", async () => {
    const api = setup(source);
    const gate = deferred();
    api.respond = async () => { if (api.calls.length === 1) await gate.promise; };
    const first = api.bgmRequest(path, rating(6));
    const second = api.bgmRequest(path, { method: "PATCH", auth: true, body: { rate: 9, comment: "final" } });
    await api.bgmRequest(path + "/episodes", episodes([1001], 2));
    assert.deepEqual(api.calls.map((call) => JSON.parse(call.data).rate ?? "episode"), [6, "episode"]);
    gate.resolve();
    await Promise.all([first, second]);
    assert.equal(JSON.parse(api.calls[2].data).rate, 9);
  });

  test(label + ": remote verification follows short episode pages and refuses malformed responses", async () => {
    for (const kind of ["short-page", "malformed", "bad-row", "wrong subject", "special", "incomplete"]) {
      const api = setup(source);
      api.respond = async ({ method, url }) => {
        if (api.calls.length === 1) throw timeout();
        if (method !== "GET") return null;
        if (kind === "malformed") return {};
        const offset = Number(new URL(url).searchParams.get("offset"));
        if (kind === "bad-row" && offset) return { data: [null], total: 2 };
        if (kind === "wrong subject" && offset) return { data: [{ episode: { id: 1002, subject_id: 999 }, type: 2 }], total: 2 };
        if (kind === "special" && offset) return { data: [{ episode: { id: 1002, type: 1 }, type: 2 }], total: 2 };
        if (kind === "incomplete" && offset) return { data: [], total: 2 };
        return { data: [{ episode: { id: 1001 + offset }, type: 2 }], total: 2 };
      };
      const task = api.bgmRequest(path + "/episodes", episodes([1002], 2));
      if (kind === "short-page") await task;
      else await assert.rejects(task);
      assert.deepEqual(api.calls.map((call) => call.method), kind === "malformed" ? ["PATCH", "GET"] : ["PATCH", "GET", "GET"]);
    }
  });

  test(label + ": a timed-out write is verified remotely before any replay", async () => {
    for (const kind of ["applied", "not-applied", "unavailable", "episode", "relay"]) {
      const api = setup(source);
      api.state.username = "account_A";
      api.state.apiRelayAutoFallbackEnabled = kind === "relay";
      api.respond = async ({ method }) => {
        if (api.calls.length === 1 || kind === "unavailable") throw timeout();
        if (method !== "GET") return null;
        if (kind === "episode") return { total: 1, data: [{ episode: { id: 1001 }, type: 2 }] };
        return { type: 3, rate: kind === "not-applied" ? 4 : 6 };
      };
      api.requestBgmApiFallbackChoice = async () => "cancel";
      const result = kind === "episode" ? api.bgmRequest(path + "/episodes", episodes([1001], 2)) : api.bgmRequest(path, rating(6));
      if (kind === "unavailable") await assert.rejects(result);
      else await result;
      const operations = api.calls.map((call) => call.method);
      assert.equal(operations[1], "GET", kind);
      assert.equal(operations.filter((method) => method === "PATCH").length, kind === "not-applied" ? 2 : 1, kind);
    }
  });
}
