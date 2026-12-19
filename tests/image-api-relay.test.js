"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");

const RELAY = "https://api.bgmapi.com";
const CHARACTER_IMAGE = "https://lain.bgm.tv/r/400/pic/crt/l/1a/e3/77_crt_r11wF.jpg?r=1489157445";
const COVER_IMAGE = "https://lain.bgm.tv/r/400/pic/cover/l/c2/4c/253_jJJj9.jpg?r=1";
const sources = [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]
  .map(([label, path]) => [label, readSource(path)]);

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function transportError() {
  return Object.assign(new Error("offline"), { isTransportFailure: true, transportKind: "connection", status: 0 });
}

function setup(source) {
  const api = {
    API_BASE: "https://api.bgm.tv", BGM_API_RELAYS: { "api.bgmapi.com": RELAY },
    BGM_WEB_BASE: "https://bgm.tv", BGM_API_AUTO_FALLBACK_PROBE_TIMEOUT_MS: 2000, REQUEST_DEDUP_TTL: 500,
    URL, pendingRequests: new Map(), bgmApiRetryRequests: new Map(), calls: [], routeRefreshSeq: 1, subjectSearchSeq: 1,
    subject: { id: 253, name: "Series", images: { large: COVER_IMAGE } },
    character: { id: 77, name: "Character", images: { large: CHARACTER_IMAGE }, actors: [] },
    state: {
      pageKey: "video:A", subjectId: 253, subject: null, token: "", nonMainSearchSeq: 0, collectionRefreshContext: {},
      collectionWrites: new Map(), accountVersion: 0, apiRelayAutoFallbackEnabled: false,
      subjectImageRelayBase: "", previewImageRelayBase: "",
      characterStripEnabled: true, previewCharacterKey: "", previewCharacterBusy: false,
    },
    window: { setTimeout() {} },
    getCurrentRouteSelectionKey() { return `${api.state.pageKey}:p1`; },
    captureRouteContext() { return { pageKey: api.state.pageKey, routeSeq: api.routeRefreshSeq }; },
    isRouteContextCurrent(context) { return context.pageKey === api.state.pageKey && context.routeSeq === api.routeRefreshSeq; },
    requestBgmApiFallbackChoice() { return Promise.resolve("api.bgmapi.com"); },
    STORAGE: { apiRelayAutoFallback: "relay" }, SETTINGS_ID: "settings",
    document: { getElementById: () => null }, subjectBundleRequests: new Map(),
    readValueFresh: () => api.state.apiRelayAutoFallbackEnabled ? "1" : "0",
    bgmRequestWithRetry(method, url, data, options) {
      const call = { method, url, data, options };
      api.calls.push(call);
      return Promise.resolve().then(() => api.respond(call));
    },
    respond({ url }) {
      if (url.includes("/characters")) return [api.character];
      if (url.includes("/search/")) return { data: [api.subject] };
      if (/\/v0\/subjects\/\d+$/.test(url)) return api.subject;
      return { data: [] };
    },
    bgmRequestPagedData(path, options) { return api.bgmRequest(path, options); },
    sortCharactersLikeBangumi(characters) { return characters; },
    getCollectionReadPath: async () => "",
    setBusy(_message, owner = null) { api.state.busy = true; api.state.busyOwner = owner; },
    beginPanelLoad: () => 1, advancePanelLoad() {}, finishPanelLoad() {},
    rememberBindingSubject: async () => {}, mergePendingCollection: (value) => value,
    render() {}, showError(error) { throw error; },
    refreshSubjectInfoLinksInBackground() {}, refreshStandaloneEpisodeInference: async () => {},
    checkAutoWatchProgress: async () => {}, trackCollectionWrite: (promise) => promise,
    isOfficialBangumiPage: () => true, getOfficialBangumiCharacterKeyword: () => "Series",
    normalizeBindingToken: (value) => String(value).toLowerCase(), syncCharacterStrip() {},
    getDisplayCharacterActorGroups: () => [], escapeHtml: (value) => String(value),
  };
  const names = [
    "bgmRequest", "hasAutomaticRelayConsent", "applyBgmApiRequestScope", "buildBgmApiUrl", "isRelayEligibleTransportError",
    "captureBgmApiRetryContext", "isBgmApiRetryContextCurrent",
    "createBgmApiRelayScope", "isBgmApiRelayScopeActive", "finishBgmApiRelayScope",
    "loadSubjectBundle", "replaceBgmApiRelayScope", "syncApiRelayAutoFallbackFromStorage",
    "getBgmImageUrl", "getBestCharacterImage", "getBgmCharacterCoverUrl",
    "normalizeBgmImageUrl", "getBestSubjectCover", "renderCharacterCard", "loadSubjectCharacters",
    "getCollectionWriteState", "loadSubjectBundleFresh", "loadSubjectBundlePreservingLocal", "ensureOfficialCharacterStripPreview",
  ];
  runInSandbox(names.map((name) => extractFunction(source, name, {
    async: source.includes(`  async function ${name}(`),
  })).join("\n"), api);
  return api;
}

function setupOfficialPreview(source) {
  const api = setup(source);
  const panel = { contains: () => true };
  const host = { insertAdjacentElement(_where, el) { api.strip = el; } };
  Object.assign(api, {
    PANEL_ID: "panel", SUBJECT_INFO_ID: "info", CHARACTER_STRIP_ID: "strip", API_RELAY_ID: "relay",
    characterStripSyncTimer: 0, collapsedPanelDrafts: new WeakMap(), strip: null,
    document: {
      getElementById(id) { return id === "panel" ? panel : id === "strip" ? api.strip : null; },
      createElement() { return { remove() { api.strip = null; } }; },
    },
    findCharacterStripInsertHost: () => ({ mode: "after", node: host }),
    shouldRenderFullPanel: () => true, displaySubjectName: item => item.name,
    updatePanelHtml(el, html) { el.innerHTML = html; },
    render() { api.syncCharacterStrip(); },
    shouldHandleModalAction: () => true, handlePlatformAction() {}, refreshBangumiStatus() {},
    pruneBgmApiRelayPrompt: () => null, getCurrentBgmApiRelayRetryNotice: () => null,
    refresh() {
      const target = { dataset: { action: "refresh" }, closest() { return this; } };
      api.handlePanelClick({ target, isTrusted: true, preventDefault() {}, stopPropagation() {} });
    },
  });
  Object.assign(api.state, { subjectId: null, previewCharacterFailedKey: "" });
  const names = ["syncCharacterStrip", "removeCharacterStrip", "cancelCharacterStripSyncRetry", "renderCharacterStrip",
    "getCharacterStripSubject", "getCharacterStripSubjectId", "getCharacterStripError", "getDisplayCharacters",
    "handlePanelClick", "blockPanelEvent", "captureFailedSubjectImageRetry"];
  return runInSandbox(names.map(name => extractFunction(source, name)).join("\n"), api);
}

for (const [label, source] of sources) {
  test(label + ": explicit refresh retries only failed images that still belong to the same subject", async () => {
    for (const change of ["none", "subject", "route", "relay", "removed", "recovered"]) {
      const api = setupOfficialPreview(source);
      api.state.subjectId = api.subject.id;
      api.state.subjectInfoPanelEnabled = true;
      const gate = deferred();
      api.loadSubjectBundle = () => gate.promise;
      const retried = [];
      function picture(src, complete = true, naturalWidth = 0) {
        return { isConnected: true, complete, naturalWidth, url: src,
          get src() { return this.url; }, set src(value) { retried.push(value); } };
      }
      const cover = picture(COVER_IMAGE), character = picture(CHARACTER_IMAGE);
      const pending = picture("pending", false), loaded = picture("loaded", true, 120);
      const images = [cover, character, pending, loaded];
      api.document.querySelectorAll = () => images;
      api.refresh();
      assert.deepEqual(retried, [], "wait for the new image source before retrying");
      pending.complete = true;
      loaded.naturalWidth = 0;
      if (change === "subject") api.state.subjectId = 999;
      if (change === "route") api.routeRefreshSeq++;
      if (change === "relay") character.url = RELAY + "/pic/crt/m/other.jpg";
      if (change === "removed") cover.isConnected = false;
      if (change === "recovered") character.naturalWidth = 120;
      gate.resolve();
      await new Promise(setImmediate);
      const expected = ["subject", "route"].includes(change) ? []
        : change === "removed" ? [CHARACTER_IMAGE]
          : change === "none" ? [COVER_IMAGE, CHARACTER_IMAGE] : [COVER_IMAGE];
      assert.deepEqual(retried, expected, change);
    }
  });

  for (const initial of ["search failure", "character failure", "relay"]) {
    test(`${label}: refresh restores an unbound official character preview after ${initial}`, async () => {
      const api = setupOfficialPreview(source);
      const respond = api.respond;
      api.respond = call => {
        if (initial === "search failure" && call.url.includes("/search/")) throw new Error("offline");
        if (initial === "character failure" && call.url.endsWith("/characters")) throw new Error("offline");
        if (initial === "relay" && call.url.startsWith(api.API_BASE)) throw transportError();
        return respond(call);
      };
      api.render();
      await new Promise(setImmediate);
      if (initial === "relay") assert.match(api.strip.innerHTML, /api\.bgmapi\.com\/pic\/crt\//);
      else assert.ok(api.state.previewCharacterFailedKey);
      const attempts = api.calls.length;
      api.render();
      await new Promise(setImmediate);
      assert.equal(api.calls.length, attempts, "ordinary rerenders never poll a failed or cached preview");
      api.pendingRequests.clear();
      api.respond = respond;
      api.refresh();
      api.refresh();
      await new Promise(setImmediate);
      assert.equal(api.state.previewCharacterFailedKey, "");
      assert.equal(api.state.previewImageRelayBase, "");
      assert.match(api.strip?.innerHTML || "", /lain\.bgm\.tv\/pic\/crt\//);
      assert.equal(api.calls.length, attempts + 2);
    });
  }

  for (const change of ["relay revocation", "token replacement"]) {
    test(label + ": a refreshed official preview ignores an in-flight result after " + change, async () => {
      for (const stage of ["/search/", "/characters"]) {
        const api = setupOfficialPreview(source);
        const automatic = change === "relay revocation";
        if (automatic) api.syncApiRelayAutoFallbackFromStorage("1");
        else {
          api.state.token = "A".repeat(40);
          api.state.collectionWriteScopes = new Map();
          api.resetAutoWatchObservationState = () => {};
          runInSandbox(extractFunction(source, "setAccessTokenState"), api);
        }
        const gate = deferred(), respond = api.respond;
        let delay = true;
        api.respond = call => {
          if (delay && call.url.includes(stage)) {
            if (automatic && call.url.startsWith(api.API_BASE)) throw transportError();
            delay = false;
            return gate.promise;
          }
          return respond(call);
        };
        api.render();
        await new Promise(setImmediate);
        assert.equal(delay, false, stage);
        if (automatic) api.syncApiRelayAutoFallbackFromStorage("0");
        else api.setAccessTokenState("B".repeat(40));
        api.refresh();
        await new Promise(setImmediate);
        assert.equal(api.state.previewSubject, api.subject, "a new request can finish before the old one");
        gate.resolve(stage === "/search/" ? { data: [{ ...api.subject, id: 999 }] } : []);
        await new Promise(setImmediate);
        assert.equal(api.state.previewSubject, api.subject);
        assert.equal(api.state.previewImageRelayBase, "");
        assert.equal(api.state.previewCharacterError, "");
        assert.match(api.strip.innerHTML, /lain\.bgm\.tv\/pic\/crt\//);
      }
    });
  }

  test(`${label}: a pending preview has one relay choice and cannot restart on an unsettled route`, async () => {
    const api = setupOfficialPreview(source);
    const gate = deferred();
    let prompts = 0;
    api.requestBgmApiFallbackChoice = async () => { prompts++; return "api.bgmapi.com"; };
    api.respond = call => {
      if (call.url.startsWith(api.API_BASE)) throw transportError();
      return gate.promise;
    };
    api.state.previewCharacterFailedKey = "series";
    api.refresh();
    await new Promise(setImmediate);
    const scope = api.state.previewCharacterBusy;
    assert.ok(scope);
    api.refresh();
    api.render();
    await new Promise(setImmediate);
    assert.equal(api.state.previewCharacterBusy, scope);
    assert.equal(prompts, 1);
    api.routeRefreshSeq++;
    api.state.routeRefreshPending = true;
    gate.resolve({ data: [api.subject] });
    await new Promise(setImmediate);
    assert.equal(api.state.previewCharacterBusy, false);
    assert.equal(api.calls.length, 2, "no character lookup, new search or relay after navigation");
    assert.equal(prompts, 1);
    assert.equal(api.state.previewSubject, null);
    assert.equal(api.state.previewImageRelayBase, "");
    assert.equal(api.strip, null);
  });

  test(`${label}: an unbound official page cannot retain a previous character strip when the next search fails`, async () => {
    const api = setupOfficialPreview(source);
    api.render();
    await new Promise(setImmediate);
    assert.match(api.strip.innerHTML, /subject\/253\/characters/);
    api.routeRefreshSeq++;
    Object.assign(api.state, {
      pageKey: "season:B", previewSubject: null, previewCharacterKey: "", previewImageRelayBase: "",
      previewCharacters: [], previewCharacterError: "", previewCharacterBusy: false, previewCharacterFailedKey: "",
    });
    api.getOfficialBangumiCharacterKeyword = () => "Other series";
    api.respond = () => { throw new Error("offline"); };
    api.render();
    await new Promise(setImmediate);
    assert.equal(api.state.previewCharacterFailedKey, "other series");
    assert.equal(api.strip, null);
  });

  for (const trigger of ["episode refresh", "panel render", "failed search"]) {
    test(`${label}: a late official media title replaces a settled character preview on ${trigger}`, async () => {
      const api = setupOfficialPreview(source);
      Object.assign(api, {
        episodeContextRefreshSeq: 1, isVideoCollectionSelectionAheadOfRoute: () => false,
        getPageTitle: () => "Episode 2", refreshCurrentBindingIfChanged: () => false,
        isCurrentVideoAutoProgressDisabled: () => false, getLongVideoEpisodeModeDecision: () => false,
        detectCurrentEpisodeNo: () => 2,
      });
      Object.assign(api.state, { routeSelectionKey: "/bangumi/play/ss22", currentEpisodeNo: 2 });
      runInSandbox(extractFunction(source, "refreshEpisodeContextIfChanged"), api);
      api.render();
      await new Promise(setImmediate);
      assert.match(api.strip.innerHTML, /subject\/253\/characters/);
      api.state.previewImageRelayBase = RELAY;
      const calls = api.calls.length;
      const check = () => trigger === "panel render" ? api.render() : api.refreshEpisodeContextIfChanged(1);
      api.getOfficialBangumiCharacterKeyword = () => "SERIES";
      check();
      assert.equal(api.calls.length, calls, "a normalized match keeps the completed request");

      const gate = deferred();
      api.getOfficialBangumiCharacterKeyword = () => "New series";
      api.respond = async ({ url }) => {
        if (url.includes("/search/")) {
          await gate.promise;
          if (trigger === "failed search") throw new Error("offline");
          return { data: [{ id: 202, name: "New series" }] };
        }
        return [{ id: 88, name: "New character" }];
      };
      check();
      assert.equal(api.strip, null, "the old preview must retire before the new lookup resolves");
      assert.equal(api.state.previewImageRelayBase, "");
      check();
      gate.resolve();
      await new Promise(setImmediate);
      api.pendingRequests.clear();
      check();
      await new Promise(setImmediate);
      if (trigger === "failed search") {
        assert.equal(api.strip, null);
        assert.equal(api.calls.length, calls + 1, "do not poll the same failed search");
      } else {
        assert.match(api.strip.innerHTML, /subject\/202\/characters/);
        assert.match(api.strip.innerHTML, /New character/);
        assert.equal(api.calls.length, calls + 2, "only one new search and one character request");
      }
    });
  }

  test(`${label}: actual relay selection routes role images and covers without changing API data`, () => {
    const api = setup(source);
    api.state.apiRelayAutoFallbackEnabled = true;
    assert.equal(api.getBestCharacterImage(api.character), CHARACTER_IMAGE.replace("/r/400", "").replace("/crt/l/", "/crt/m/"));
    api.state.subjectImageRelayBase = RELAY;
    assert.equal(api.getBestCharacterImage(api.character), `${RELAY}/pic/crt/m/1a/e3/77_crt_r11wF.jpg?r=1489157445`);
    assert.match(api.renderCharacterCard(api.character), /src="https:\/\/api\.bgmapi\.com\/pic\/crt\/m\//);
    assert.equal(api.getBestSubjectCover(api.subject, api.state.subjectImageRelayBase), `${RELAY}/pic/cover/l/c2/4c/253_jJJj9.jpg?r=1`);
    assert.equal(api.getBestSubjectCover(api.subject), COVER_IMAGE, "other consumers keep their own route");
    assert.equal(api.character.images.large, CHARACTER_IMAGE);
    assert.equal(api.subject.images.large, COVER_IMAGE);
    api.state.subjectId = null;
    assert.equal(api.getBestCharacterImage(api.character).startsWith(RELAY), false, "preview must not inherit a bound panel's old relay");
    api.state.previewImageRelayBase = RELAY;
    assert.equal(api.getBestCharacterImage(api.character).startsWith(RELAY), true);
  });

  test(`${label}: image rewriting accepts only the supported relay and Bangumi picture paths`, () => {
    const api = setup(source);
    for (const url of ["", "bad url", "data:image/jpeg;base64,AA", "https://evil.example/pic/crt/l/x.jpg",
      "https://lain.bgm.tv.evil.example/pic/crt/l/x.jpg", "https://user:pass@lain.bgm.tv/pic/crt/l/x.jpg",
      "https://lain.bgm.tv:444/pic/crt/l/x.jpg", "https://lain.bgm.tv/v0/me", "https://lain.bgm.tv/img/icon.png"]) {
      assert.equal(api.getBgmImageUrl(url, RELAY), url);
    }
    assert.equal(api.getBgmImageUrl(CHARACTER_IMAGE, "https://evil.example"), CHARACTER_IMAGE);
    for (const size of [100, 200, 400]) {
      assert.equal(api.getBgmImageUrl(`https://lain.bgm.tv/r/${size}/pic/crt/l/x.jpg?x=1&y=2`, RELAY), `${RELAY}/pic/crt/l/x.jpg?x=1&y=2`);
    }
  });

  for (const mode of ["manual", "automatic", "forced"]) {
    test(`${label}: ${mode} relay success records the source in the load scope`, async () => {
      const api = setup(source);
      api.state.apiRelayAutoFallbackEnabled = mode === "automatic";
      const scope = mode === "forced" ? { choice: "api.bgmapi.com" } : {};
      const respond = api.respond;
      api.respond = (call) => call.url.startsWith(api.API_BASE) ? Promise.reject(transportError()) : respond(call);
      assert.equal(await api.bgmRequest("/v0/subjects/253", { relayScope: scope }), api.subject);
      assert.equal(scope.imageRelayBase, RELAY);
      assert.equal(api.calls.length, mode === "forced" ? 1 : 2);
    });
  }

  test(`${label}: official success, cancellation, and failed relay do not select an image relay`, async () => {
    const api = setup(source);
    api.state.apiRelayAutoFallbackEnabled = true;
    const official = {};
    await api.bgmRequest("/v0/subjects/253", { relayScope: official, dedup: false });
    assert.equal(official.imageRelayBase, undefined);
    api.state.apiRelayAutoFallbackEnabled = false;
    api.requestBgmApiFallbackChoice = () => Promise.resolve("cancel");
    api.respond = () => Promise.reject(transportError());
    const cancelled = {};
    await assert.rejects(api.bgmRequest("/v0/subjects/253", { relayScope: cancelled, dedup: false }));
    assert.equal(cancelled.imageRelayBase, undefined);
    const failed = { choice: "api.bgmapi.com" };
    await assert.rejects(api.bgmRequest("/v0/subjects/253", { relayScope: failed, dedup: false }));
    assert.equal(failed.imageRelayBase, undefined);
  });

  test(`${label}: concurrent and cached consumers inherit a shared request's source`, async () => {
    const api = setup(source);
    api.state.apiRelayAutoFallbackEnabled = true;
    const gate = deferred();
    api.respond = (call) => call.url.startsWith(api.API_BASE) ? Promise.reject(transportError()) : gate.promise;
    const firstScope = {}, secondScope = {}, cachedScope = {};
    const first = api.bgmRequest("/v0/subjects/253", { relayScope: firstScope });
    const second = api.bgmRequest("/v0/subjects/253", { relayScope: secondScope });
    gate.resolve(api.subject);
    await Promise.all([first, second]);
    await api.bgmRequest("/v0/subjects/253", { relayScope: cachedScope });
    assert.equal(api.calls.length, 2, "one official attempt and one shared relay attempt");
    for (const scope of [firstScope, secondScope, cachedScope]) assert.equal(scope.imageRelayBase, RELAY);
    assert.equal(api.state.subjectImageRelayBase, "", "transport completion alone must not change the active panel");
  });

  for (const timing of ["in flight", "cached", "automatic revoked"]) {
    test(`${label}: an independent load cannot inherit relay consent (${timing})`, async () => {
      const api = setup(source);
      const gate = deferred(), contacted = deferred();
      const first = {}, fresh = {};
      api.state.apiRelayAutoFallbackEnabled = timing === "automatic revoked";
      api.respond = call => {
        if (call.url.startsWith(RELAY)) { contacted.resolve(); return gate.promise; }
        return api.calls.length === 1 ? Promise.reject(transportError()) : "official";
      };
      const load = api.bgmRequest("/v0/subjects/253", { relayScope: first });
      await contacted.promise;
      if (timing !== "in flight") { gate.resolve("relay"); await load; }
      api.state.apiRelayAutoFallbackEnabled = false;
      const next = api.bgmRequest("/v0/subjects/253", { relayScope: fresh });
      gate.resolve("relay");
      assert.deepEqual(await Promise.all([load, next]), ["relay", "official"]);
      assert.deepEqual(api.calls.map(call => new URL(call.url).origin), [api.API_BASE, RELAY, api.API_BASE]);
      assert.equal(first.imageRelayBase, RELAY);
      assert.equal(fresh.imageRelayBase, undefined);
    });
  }

  test(`${label}: refreshing after automatic relay revocation detaches the in-flight subject bundle`, async () => {
    const api = setup(source);
    const gate = deferred(), contacted = deferred();
    const respond = api.respond;
    const destinations = [];
    api.syncApiRelayAutoFallbackFromStorage("1");
    api.respond = call => {
      if (!call.url.endsWith("/v0/subjects/253")) return respond(call);
      destinations.push(new URL(call.url).origin);
      if (call.url.startsWith(RELAY)) { contacted.resolve(); return gate.promise; }
      if (destinations.length === 1) throw transportError();
      return api.subject;
    };
    const first = api.loadSubjectBundle();
    await contacted.promise;
    api.syncApiRelayAutoFallbackFromStorage("0");
    const refreshed = api.loadSubjectBundle();
    gate.resolve({ ...api.subject, name: "stale" });
    await Promise.all([first, refreshed]);
    assert.deepEqual(destinations, [api.API_BASE, RELAY, api.API_BASE]);
    assert.equal(api.state.subject.name, api.subject.name);
    assert.equal(api.state.subjectImageRelayBase, "");
  });

  test(`${label}: explicit official and relay choices cannot reuse each other's cached result`, async () => {
    const api = setup(source);
    const relay = { choice: "api.bgmapi.com" }, official = { choice: "official" };
    await api.bgmRequest("/v0/subjects/253", { relayScope: relay });
    await api.bgmRequest("/v0/subjects/253", { relayScope: official });
    assert.deepEqual(api.calls.map((call) => new URL(call.url).origin), [RELAY, api.API_BASE]);
    assert.equal(relay.imageRelayBase, RELAY);
    assert.equal(official.imageRelayBase, undefined);
  });

  for (const loader of ["loadSubjectBundleFresh", "loadSubjectBundlePreservingLocal"]) {
    const load = (api) => loader === "loadSubjectBundleFresh"
      ? api[loader](253, "", { pageKey: api.state.pageKey, routeSeq: api.routeRefreshSeq }) : api[loader](null);

    test(`${label}: ${loader} uses any successful relay in the batch and later recovers to official images`, async () => {
      const api = setup(source);
      api.state.apiRelayAutoFallbackEnabled = true;
      const respond = api.respond;
      api.respond = (call) => call.url.startsWith(`${api.API_BASE}/v0/episodes?`) ? Promise.reject(transportError()) : respond(call);
      await load(api);
      assert.equal(api.state.subjectImageRelayBase, RELAY, "role API may succeed officially while another panel request needs relay");
      assert.equal(api.state.characters[0], api.character);
      assert.equal(api.getBestCharacterImage(api.character).startsWith(RELAY), true);
      api.pendingRequests.clear();
      api.respond = respond;
      await load(api);
      assert.equal(api.state.subjectImageRelayBase, "", "a new all-official load must clear the old relay");
      assert.equal(api.getBestCharacterImage(api.character).startsWith(RELAY), false);
    });

    test(`${label}: ${loader} ignores an old relay response after changing page or subject`, async () => {
      const api = setup(source);
      api.state.apiRelayAutoFallbackEnabled = true;
      const gate = deferred();
      const respond = api.respond;
      api.respond = (call) => {
        if (call.url === `${api.API_BASE}/v0/subjects/253`) throw transportError();
        return call.url === `${RELAY}/v0/subjects/253` ? gate.promise : respond(call);
      };
      const pending = load(api);
      await new Promise(setImmediate);
      assert.deepEqual(api.calls.filter(({ url }) => url.endsWith("/v0/subjects/253")).map(({ url }) => new URL(url).origin),
        [api.API_BASE, RELAY], "the old page must have a relay request in flight before navigation");
      api.state.subjectId = 999;
      api.state.pageKey = "video:B";
      api.state.subject = { id: 999 };
      gate.resolve(api.subject);
      await pending;
      assert.equal(api.state.subject.id, 999);
      assert.equal(api.state.subjectImageRelayBase, "");
    });
  }

  test(`${label}: same-title navigation retires an older preview including its catch and finally handlers`, async () => {
    for (const outcome of ["late-success", "late-error", "error-during-next"]) {
      const api = setup(source);
      api.state.subjectId = null;
      const first = Promise.withResolvers(), next = Promise.withResolvers();
      let calls = 0;
      api.bgmRequest = async () => ({ data: [{ id: ++calls === 1 ? 101 : 202 }] });
      api.loadSubjectCharacters = id => id === 101 ? first.promise : next.promise;
      api.ensureOfficialCharacterStripPreview();
      await new Promise(setImmediate);
      const oldScope = api.state.previewCharacterBusy;
      api.routeRefreshSeq++;
      Object.assign(api.state, { previewCharacterBusy: false, previewCharacterKey: "", previewCharacterFailedKey: "" });
      api.ensureOfficialCharacterStripPreview();
      await new Promise(setImmediate);
      assert.equal(oldScope.canContinue(), false);
      if (outcome === "error-during-next") {
        first.reject(new Error("old"));
        await new Promise(setImmediate);
        assert.ok(api.state.previewCharacterBusy);
        api.ensureOfficialCharacterStripPreview();
        assert.equal(calls, 2);
      }
      next.resolve({ characters: [{ name: "current" }], error: "" });
      await new Promise(setImmediate);
      if (outcome === "late-success") first.resolve({ characters: [{ name: "old" }], error: "" });
      if (outcome === "late-error") first.reject(new Error("old"));
      await new Promise(setImmediate);
      assert.equal(api.state.previewSubject.id, 202);
      assert.equal(api.state.previewCharacters[0].name, "current");
      assert.equal(api.state.previewCharacterBusy, false);
      assert.equal(api.state.previewCharacterFailedKey, "");
    }
  });

  test(`${label}: unbound official preview shares the search and role image relay scope`, async () => {
    const api = setup(source);
    api.state.subjectId = null;
    api.state.apiRelayAutoFallbackEnabled = true;
    const respond = api.respond;
    api.respond = (call) => call.url.startsWith(`${api.API_BASE}/v0/search/`) ? Promise.reject(transportError()) : respond(call);
    api.ensureOfficialCharacterStripPreview();
    for (let i = 0; i < 10 && api.state.previewCharacterBusy; i += 1) await new Promise(setImmediate);
    assert.equal(api.state.previewCharacterBusy, false);
    assert.equal(api.state.previewSubject, api.subject);
    assert.equal(api.state.previewImageRelayBase, RELAY);
    const scopes = api.calls.map((call) => call.options.relayScope);
    assert.ok(scopes.every((scope) => scope === scopes[0]));
    assert.equal(api.getBestCharacterImage(api.character).startsWith(RELAY), true);
  });
}

test("image relay helpers and request-source tracking stay identical in both builds", () => {
  for (const name of ["bgmRequest", "applyBgmApiRequestScope", "getBgmImageUrl", "getBestCharacterImage", "getBestSubjectCover", "ensureOfficialCharacterStripPreview"]) {
    assert.equal(extractFunction(sources[0][1], name), extractFunction(sources[1][1], name), name);
  }
});
