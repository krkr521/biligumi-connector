"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const { repoRoot, USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");

// Only public Bilibili fields and structured output from two gpt-6-luna
// Chat Completions. All test transports are offline.
const examples = require("./fixtures/ai-titles.json");
const worker = readSource(path.join(repoRoot, "extension/background.js"));
const user = readSource(USERSCRIPT_PATH);
const content = readSource(EXTENSION_PATH);
const config = { endpoint: "https://fixture.invalid/v1/chat/completions", key: "fixture-value",
  model: "gpt-6-luna", effort: "low", format: "json_schema" };
const clone = value => JSON.parse(JSON.stringify(value));
const reply = result => JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(result) } }] });
function from(source, names, globals = {}) {
  return runInSandbox(names.map(name => extractFunction(source, name, {
    async: source.includes("async function " + name + "("),
  })).join("\n"), { URL, ...globals });
}
const client = ["aiSettings", "aiEfforts", "aiEndpoint", "aiTitleKinds", "aiTitleFields",
  "aiChatBody", "parseAiResponse", "runAiRecognition"];

for (const [platform, source] of [["userscript", user], ["worker", worker]]) {
  const api = from(source, client);

  test(platform + ": Chat Completions schema and both measured short / collaboration results", async () => {
    for (const { fields, expected } of examples) {
      let calls = 0;
      const data = await api.runAiRecognition(config, fields, async ({ url, body, key }) => {
        calls++;
        assert.equal(url, config.endpoint);
        assert.equal(key, config.key);
        const request = JSON.parse(body);
        assert.deepEqual(request.messages.map(m => m.role), ["system", "user"]);
        assert.deepEqual(JSON.parse(request.messages[1].content), fields);
        assert.equal(request.model, config.model);
        assert.equal(request.reasoning_effort, "low");
        assert.equal(request.response_format.type, "json_schema");
        const { schema, strict } = request.response_format.json_schema;
        assert.equal(strict, true);
        assert.equal(schema.additionalProperties, false);
        assert.deepEqual(schema.required.sort(), Object.keys(expected).sort());
        return { status: 200, text: reply(expected) };
      });
      assert.equal(calls, 1);
      assert.deepEqual(clone(data), expected);
    }
  });

  test(platform + ": normalize URLs and bind saved credentials to their exact endpoint", () => {
    assert.equal(api.aiEndpoint("https://fixture.invalid"), config.endpoint);
    assert.equal(api.aiEndpoint("http://localhost:8100/proxy/v1/"), "http://localhost:8100/proxy/v1/chat/completions");
    assert.equal(api.aiEndpoint("http://[::1]:3000/chat/completions"), "http://[::1]:3000/chat/completions");
    assert.equal(api.aiSettings({ ...config, endpoint: "https://fixture.invalid/v1/", key: "" }, config).key, config.key);
    assert.throws(() => api.aiEndpoint("https://*.invalid/v1"));
    for (const endpoint of ["http://example.org", "file:///local", "https://a@b.invalid", "https://host/?q=value",
      "https://host/#test", "https://fixture.invalid/other", "https://other.invalid"]) {
      assert.throws(() => api.aiSettings({ ...config, endpoint, key: "" }, config));
    }
    assert.throws(() => api.aiSettings({ ...config, endpoint: "https://api.openai.com", key: "" }));
    assert.throws(() => api.aiSettings({ ...config, key: "a\nb" }));
    assert.throws(() => api.aiSettings({ ...config, effort: "bad" }));
    assert.throws(() => api.aiSettings({ ...config, model: "  " }));
    assert.throws(() => api.aiSettings({ ...config, format: "bad" }));
  });

  test(platform + ": private fields are dropped, compatibility options omit unsupported parameters", () => {
    const settings = { ...config, model: "vendor/test-model", effort: "", format: "prompt" };
    const fields = { pageTitle: "x BV1XqUFzoEVb https://example.org/p?tracking=1", videoTitle: "x".repeat(400),
      partNumber: 0, selectedVideo: {}, token: config.key, cookies: "fake", home: "private" };
    const request = JSON.parse(api.aiChatBody(settings, fields));
    assert.equal(request.model, settings.model);
    assert.ok(!("reasoning_effort" in request || "response_format" in request));
    assert.deepEqual(JSON.parse(request.messages[1].content), { pageTitle: "x", videoTitle: "x".repeat(240),
      selectedVideo: "", collectionTitle: "", seriesTitle: "", partTitle: "", partNumber: null, episodeLabel: "" });
    const json = JSON.parse(api.aiChatBody({ ...settings, format: "json_object", effort: "none" }, fields));
    assert.equal(json.reasoning_effort, "none");
    assert.deepEqual(json.response_format, { type: "json_object" });
    assert.throws(() => api.aiChatBody(settings, { partNumber: 5 }));
  });

  test(platform + ": validate nullable fields, decimals and malformed or incomplete replies", () => {
    const item = examples[0].expected;
    for (const episode of [null, 0, 1.5]) assert.equal(api.parseAiResponse(reply({ ...item, episode })).episode, episode);
    for (const bad of [{ episode: "59" }, { episode: -1 }, { kind: "wrong" }, { season: 1.5 },
      { title: " " }, { title: "https://example.org" }, { episodeTitle: undefined }]) {
      assert.throws(() => api.parseAiResponse(reply({ ...item, ...bad })));
    }
    for (const invalid of ["", "null", "{}", "<html>", reply(item).replace('"stop"', '"length"')]) {
      assert.throws(() => api.parseAiResponse(invalid), /格式/);
    }
  });

  test(platform + ": service errors and reflected credentials never reach the panel or trigger retries", async () => {
    for (const status of [200, 400, 401, 403, 404, 429, 503]) {
      let attempts = 0;
      await assert.rejects(api.runAiRecognition(config, examples[0].fields, async () => {
        attempts++;
        return { status, text: reply({ ...examples[0].expected, title: config.key }) };
      }), error => !error.message.includes(config.key));
      assert.equal(attempts, 1);
    }
  });
}

test("userscript transport is anonymous, disallows redirects and does not pass error bodies to the panel", async () => {
  const api = from(user, ["sendAiRequest"], {
    GM_xmlhttpRequest(request) {
      assert.equal(request.anonymous, true);
      assert.equal(request.redirect, "error");
      assert.equal(request.method, "POST");
      assert.equal(request.headers.Authorization, "Bearer " + config.key);
      request.onload({ status: 403, responseText: "private" });
    },
  });
  const response = await api.sendAiRequest({ url: config.endpoint, key: config.key, body: "{}" });
  assert.deepEqual(clone(response), { status: 403, text: "" });
});

test("extension workers ignore tab-supplied endpoints and messages, require permission and never send cookies", async () => {
  const event = { addListener() {} };
  const requests = [];
  let listener, allowed = false;
  const chrome = {
    runtime: { id: "fixture", onMessage: { addListener(fn) { listener = fn; } }, onInstalled: event, onStartup: event },
    commands: { onCommand: event }, windows: { onFocusChanged: event },
    tabs: { onActivated: event, onUpdated: event, onRemoved: event },
    storage: { local: { get: async key => ({ [key]: config }) } },
    permissions: { contains: async ({ origins }) => allowed && origins.join() === "https://fixture.invalid/*" },
  };
  runInSandbox(worker, { chrome, URL, setTimeout, clearTimeout, AbortController, TextDecoder,
    fetch: async (url, init) => {
      requests.push({ url, init });
      return new Response(reply(examples[0].expected));
    },
  });
  const url = "https://www.bilibili.com/video/" + examples[0].bvid;
  const send = (sender = {}) => new Promise(resolve => listener({
    type: "biligumi-ai-title", url: "https://other.invalid", messages: ["private"], model: "different",
    fields: { ...examples[0].fields, cookie: "private" },
  }, { id: "fixture", tab: { id: 1, url }, url, frameId: 0, ...sender }, resolve));
  assert.equal((await send()).ok, false);
  allowed = true;
  for (const sender of [{ frameId: 1 }, { id: "foreign" }, { url: "https://bgm.tv/subject/101" }, { tab: null }]) {
    assert.equal((await send(sender)).ok, false);
  }
  assert.deepEqual(requests, []);
  const response = await send();
  assert.deepEqual(clone(response), { ok: true, recognition: examples[0].expected });
  assert.equal(requests.length, 1);
  const { init } = requests[0];
  assert.equal(requests[0].url, config.endpoint);
  assert.equal(init.credentials, "omit");
  assert.equal(init.redirect, "error");
  assert.equal(init.referrerPolicy, "no-referrer");
  assert.equal(init.headers.Authorization, "Bearer " + config.key);
  assert.equal(JSON.parse(init.body).model, config.model);
  assert.ok(!init.body.includes("private"));
});

test("extension preload and storage mirror keep the AI key out of the page cache", () => {
  const storageCache = {};
  let listener;
  const api = from(content, ["preloadChromeStorage", "bindStorageMirrorUpdates"], {
    storageCache, STORAGE: { token: "biligumi.token" }, isChromeStorageAvailable: () => true,
    chrome: { runtime: {}, storage: {
      local: { get(keys, done) { assert.deepEqual([...keys], ["biligumi.token"]); done({ "biligumi.token": "ok" }); } },
      onChanged: { addListener(fn) { listener = fn; }, removeListener() {} },
    } },
  });
  api.preloadChromeStorage(null, ok => assert.equal(ok, true));
  api.bindStorageMirrorUpdates();
  listener({ "biligumi.ai": { newValue: config } }, "local");
  assert.deepEqual(storageCache, { "biligumi.token": "ok" });
});

for (const [platform, source] of [["userscript", user], ["extension", content]]) {
  test(platform + ": only the current official episode may render a response, even with an identical title", async () => {
    const request = Promise.withResolvers();
    const state = { pageKey: "series", accountVersion: 1, routeSelectionKey: "/bangumi/play/ss42",
      officialBangumiPlayingSection: { episodeText: "特别篇", episodeId: "31" } };
    let calls = 0;
    const api = from(source, ["collectAiTitleFields", "aiSearchTerms", "createAiTitles", "escapeHtml", "parseBangumiSubjectId"], {
      state, routeRefreshSeq: 1, watchAiSettings() {}, render() {},
      getCurrentRouteSelectionKey: () => state.routeSelectionKey, isOfficialBangumiPage: () => true,
      getOfficialBangumiPlayingSectionTitle: () => "番外", getSeriesTitle: () => "动画",
      getActiveEpisodeText: () => "第1话", getPageTitle: () => "特别篇", getPageInitialState: () => ({}),
      document: { title: "动画_哔哩哔哩" },
      requestAiTitle(fields) {
        calls++;
        assert.equal(fields.selectedVideo, "特别篇");
        assert.equal(fields.collectionTitle, "番外");
        assert.equal(fields.episodeLabel, "第1话");
        assert.equal(fields.partNumber, null);
        assert.equal(JSON.stringify(fields).includes("episodeId"), false);
        return request.promise;
      },
    });
    const panel = api.createAiTitles();
    panel.handle("ai-recognize");
    panel.handle("ai-recognize");
    assert.equal(calls, 1);
    assert.match(panel.view().html, /识别中/);
    state.officialBangumiPlayingSection.episodeId = "32";
    request.resolve({ ...examples[0].expected, title: "<img>", episode: 0 });
    await new Promise(setImmediate);
    assert.doesNotMatch(panel.view().html, /识别中|ai-search/);
    panel.handle("ai-recognize");
    await new Promise(setImmediate);
    assert.equal(calls, 2);
    assert.doesNotMatch(panel.view().html, /<img>/);
    assert.match(panel.view().html, /&lt;img&gt;/);
    assert.match(panel.view().html, /第 0 集/);
    state.accountVersion++;
    assert.doesNotMatch(panel.view().html, /ai-search/);
  });
}
