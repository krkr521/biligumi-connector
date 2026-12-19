"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction } = require("./_source");

function createSupplementLoader(sourcePath, parse = (html) => ({
  links: { official: html }, rows: [{ key: "website", value: html }], actorRelations: {},
})) {
  const requests = [];
  const sandbox = {
    state: { subjectInfoPanelEnabled: true },
    subjectInfoLinkCache: new Map(),
    subjectInfoLinkRequests: new Map(),
    parseSubjectInfoSupplement: parse,
    bgmWebRequest(url) {
      return new Promise((resolve, reject) => requests.push({ url, resolve, reject }));
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(extractFunction(readSource(sourcePath), "loadSubjectInfoSupplement", { async: true })
    + "\n;globalThis.load = loadSubjectInfoSupplement;", sandbox);
  return { ...sandbox, requests };
}

for (const [label, sourcePath] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  test(`${label}: login redirects, sign-in forms and empty responses cannot poison the subject cache`, async () => {
    const source = readSource(sourcePath);
    const url = "https://bgm.tv/subject/1";
    const responses = [
      { status: 200, finalUrl: "https://bgm.tv/login?referer=/subject/1", responseText: "login" },
      { status: 200, responseText: '<form action="/login"></form>' },
      { status: 204, finalUrl: url, responseText: "" },
      { status: 302, responseText: "redirect" },
      { status: 200, finalUrl: url, responseText: "subject" },
    ];
    const api = {
      URL, SCRIPT_VERSION: "test", BGM_WEB_BASE: "https://bgm.tv",
      state: { subjectInfoPanelEnabled: true }, subjectInfoLinkCache: new Map(), subjectInfoLinkRequests: new Map(),
      GM_xmlhttpRequest: request => request.onload(responses.shift()),
      DOMParser: class {
        parseFromString(html) {
          return { html, querySelectorAll: selector => selector.includes("form") && html.startsWith("<form") ? [{}] : [] };
        }
      },
      parseSubjectInfoWebRows: doc => [doc.html], parseCharacterActorRelations: () => ({}),
    };
    vm.runInNewContext(["bgmWebRequest", "parseSubjectInfoSupplement", "loadSubjectInfoSupplement"]
      .map(name => extractFunction(source, name, { async: name === "loadSubjectInfoSupplement" })).join("\n"), api);
    for (let i = 0; i < 4; i++) {
      const invalid = await api.loadSubjectInfoSupplement(1);
      assert.equal(invalid.rows.length, 0);
      assert.equal(api.subjectInfoLinkCache.size, 0);
    }
    const restored = await api.loadSubjectInfoSupplement(1);
    assert.equal(restored.rows[0], "subject");
    assert.equal(await api.loadSubjectInfoSupplement(1), restored);
    assert.equal(responses.length, 0);
  });

  test(`${label}: disabling the info panel while the supplement loads leaves the page untouched`, async () => {
    const gate = Promise.withResolvers();
    const scope = {
      state: { subjectInfoPanelEnabled: true, subjectId: 1, subjectInfoLinks: {}, subjectInfoWebRows: [] },
      loadSubjectInfoSupplement: () => gate.promise, renders: 0,
      syncSubjectInfoPanel: () => { scope.renders++; },
    };
    vm.runInNewContext(extractFunction(readSource(sourcePath), "refreshSubjectInfoLinksInBackground"), scope);
    scope.refreshSubjectInfoLinksInBackground(1);
    scope.state.subjectInfoPanelEnabled = false;
    gate.resolve({ links: { official: "https://example.org" }, rows: [{ key: "example", value: "value" }] });
    await gate.promise;
    assert.deepEqual(scope.state.subjectInfoLinks, {});
    assert.deepEqual(scope.state.subjectInfoWebRows, []);
    assert.equal(scope.renders, 0);
  });

  test(`${label}: failed concurrent loads can retry and successful data remains cached`, async () => {
    const loader = createSupplementLoader(sourcePath);
    const failedLoads = [loader.load(1), loader.load(1)];
    assert.equal(loader.requests.length, 1, "concurrent loads should share the network request");
    loader.requests[0].reject(new Error("temporary network timeout"));
    for (const result of await Promise.all(failedLoads)) {
      assert.deepEqual(JSON.parse(JSON.stringify(result)), { links: {}, rows: [], actorRelations: {} });
    }
    assert.equal(loader.subjectInfoLinkRequests.size, 0);
    assert.equal(loader.subjectInfoLinkCache.has("1"), false, "a failed request must not become a permanent empty cache entry");

    const recoveredLoads = [loader.load(1), loader.load(1)];
    assert.equal(loader.requests.length, 2, "network recovery must permit a new shared request");
    loader.requests[1].resolve("https://example.org/recovered");
    const [recovered, sibling] = await Promise.all(recoveredLoads);
    assert.equal(recovered.links.official, "https://example.org/recovered");
    assert.equal(sibling, recovered);
    assert.equal(loader.subjectInfoLinkRequests.size, 0);
    assert.equal(await loader.load(1), recovered);
    assert.equal(loader.requests.length, 2, "successful data should still be cached");
  });

  test(`${label}: parser failures are retryable but valid empty data can be cached`, async () => {
    const loader = createSupplementLoader(sourcePath, (html) => {
      if (html === "invalid") throw new Error("parse failed");
      return { links: {}, rows: [], actorRelations: {} };
    });
    const failed = loader.load(1);
    loader.requests[0].resolve("invalid");
    await failed;
    assert.equal(loader.subjectInfoLinkCache.has("1"), false);

    const valid = loader.load(1);
    loader.requests[1].resolve("valid empty subject");
    const empty = await valid;
    assert.equal(loader.subjectInfoLinkCache.get("1"), empty);
    assert.equal(await loader.load(1), empty);
    assert.equal(loader.requests.length, 2);
  });
}
