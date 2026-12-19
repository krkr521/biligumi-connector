"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const {
  USERSCRIPT_PATH, EXTENSION_PATH, repoRoot, readSource, extractFunction, extractConstants, runInSandbox,
} = require("./_source");

const api = "api.bgm.tv";
const next = "next.bgm.tv/p1";
const web = "bgm.tv";
const alternateWeb = "bangumi.tv";
const reading = (domain, status, kind = "guest") => ({ domain, kind, status });

for (const [name, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(file);

  test(name + " labels the Atom reporting day in Beijing time", () => {
    const atom = "http://www.w3.org/2005/Atom";
    const title = "Service disruption — api.bgm.tv";
    const updated = "2026-12-02T23:59:59Z";
    const xml = `<feed xmlns="${atom}"><entry><title>${title}</title><updated>${updated}</updated></entry></feed>`;
    const entry = { title: [{ textContent: title }], updated: [{ textContent: updated }] };
    function atomNode(children) {
      return { getElementsByTagNameNS: (ns, tag) => ns === atom ? children[tag] || [] : [] };
    }
    const scope = runInSandbox(extractFunction(source, "getBangumiStatusHistory"), {
      DOMParser: class {
        parseFromString(input, mimeType) {
          assert.equal(input, xml);
          assert.equal(mimeType, "application/xml");
          return atomNode({ entry: [atomNode(entry)] });
        }
      },
    });
    assert.equal(scope.getBangumiStatusHistory(xml), "最近一条订阅记录（北京时间 2026-12-02） " + title);
  });

  test(name + " groups live readings by service and severity", () => {
    const scope = runInSandbox(extractFunction(source, "summarizeBangumiStatus"), {});
    const cases = [
      [[{ ...reading(api, "ok"), days: [{ status: "down" }] }, reading(web, "ok")], ""],
      [[reading(api, "degraded"), reading(api, "ok", "auth")], "api 降级"],
      [[reading(next, "degraded", "auth"), reading(api, "degraded")], "api、next 降级"],
      [[reading(web, "degraded"), reading(alternateWeb, "down"), reading(api, "down", "auth")], "api、网页 中断"],
      [[reading(next, "down", "auth"), reading(next, "degraded"), reading(web, "degraded")], "next 中断，网页 降级"],
      [[null, reading("unmonitored.example", "down"), reading(api, "unknown")], null],
      [[], null],
      [null, null],
    ];
    for (const [components, expected] of cases) {
      assert.equal(scope.summarizeBangumiStatus(components), expected);
    }
  });

  test(name + " keeps live status independent of history, network failures and older reloads", async () => {
    const requests = [];
    const link = { textContent: "查看 status" };
    const layouts = [];
    const scope = {
      ...extractConstants(source, ["PANEL_ID", "BGM_STATUS_URL"]),
      bangumiStatusCheckId: 0,
      bangumiStatus: { issue: "", unavailable: false, history: "" },
      GM_xmlhttpRequest: details => requests.push(details),
      document: { getElementById: () => ({ querySelector: () => link }) },
      layoutPanelWithoutOwningBiliDom: () => layouts.push(link.textContent),
      getBangumiStatusHistory: () => "历史记录 <API 中断>",
    };
    const functions = ["refreshBangumiStatus", "requestBangumiStatusText", "summarizeBangumiStatus",
      "getBangumiStatusTitle", "renderFooterLinks", "escapeHtml"];
    runInSandbox(functions.map(fn => extractFunction(source, fn)).join("\n"), scope);

    function begin() {
      const done = scope.refreshBangumiStatus();
      assert.deepEqual(requests.map(r => r.url).sort(), [
        "https://bgmstat.us/api/feed.atom", "https://bgmstat.us/api/status",
      ]);
      for (const request of requests) {
        assert.equal(request.method, "GET");
        assert.equal(request.anonymous, true);
        assert.deepEqual(Object.keys(request.headers), ["Accept"]);
      }
      const feed = requests.find(r => r.url.endsWith("feed.atom"));
      const current = requests.find(r => r.url.endsWith("/status"));
      requests.length = 0;
      return { feed, current, done };
    }

    const older = begin();
    const fresh = begin();
    fresh.current.onload({ status: 200, responseText: JSON.stringify({ components: [reading(api, "down")] }) });
    await new Promise(setImmediate);
    assert.equal(link.textContent, "api 中断", "a slow feed must not delay the live label");
    fresh.feed.ontimeout();
    await fresh.done;
    older.current.onload({ status: 200, responseText: JSON.stringify({ components: [reading(api, "ok")] }) });
    older.feed.onload({ status: 200, responseText: "old daily incident" });
    await older.done;
    assert.equal(link.textContent, "api 中断");
    assert.doesNotMatch(link.title, /历史记录/);
    assert.deepEqual(layouts, ["api 中断"], "only the visible change should recalculate the sidebar space");

    const recovered = begin();
    recovered.feed.onload({ status: 200, responseText: "daily incident" });
    recovered.current.onload({ status: 200, responseText: JSON.stringify({ components: [reading(api, "ok")] }) });
    await recovered.done;
    assert.equal(link.textContent, "查看 status");
    assert.match(link.title, /历史记录/);
    const html = scope.renderFooterLinks("https://bgm.tv/subject/42", "打开 Bangumi");
    const statusPosition = html.indexOf(">查看 status</a>");
    assert.notEqual(statusPosition, -1);
    assert.ok(html.indexOf(">打开 Bangumi</a>") > statusPosition);
    assert.match(html, /href="https:\/\/bgmstat\.us\/" target="_blank"/);
    assert.match(html, /&lt;API 中断&gt;/);

    const unavailable = begin();
    unavailable.current.onload({ status: 503, responseText: "" });
    unavailable.feed.onload({ status: 200, responseText: "daily incident" });
    await unavailable.done;
    assert.equal(link.textContent, "查看 status");
    assert.match(link.title, /无法读取实时状态/);
    assert.deepEqual(layouts, ["api 中断", "查看 status"], "recovery reclaims space and tooltip-only changes preserve it");
  });
}

test("extension status requests use only the two public GET endpoints", () => {
  const background = readSource(path.join(repoRoot, "extension", "background.js"));
  const manifest = JSON.parse(readSource(path.join(repoRoot, "extension", "manifest.json")));
  assert.ok(manifest.host_permissions.includes("https://bgmstat.us/*"));
  assert.match(readSource(USERSCRIPT_PATH), /^\/\/ @connect\s+bgmstat\.us$/m);
  const functions = ["normalizeHttpRequest", "classifyHttpTarget", "filterRequestHeaders", "makeHttpProxyError"];
  const scope = runInSandbox(functions.map(fn => extractFunction(background, fn)).join("\n"), { URL });
  for (const endpoint of ["status", "feed.atom"]) {
    const url = "https://bgmstat.us/api/" + endpoint;
    const request = scope.normalizeHttpRequest({
      url, method: "GET", withCredentials: true, headers: { Accept: "*/*", Authorization: "test", Cookie: "test" },
    });
    assert.equal(request.credentials, "omit");
    assert.equal(request.redirect, "manual");
    assert.deepEqual(Object.keys(request.headers), ["Accept"]);
    assert.throws(() => scope.normalizeHttpRequest({ url, method: "POST" }), /method/);
  }
  assert.equal(scope.classifyHttpTarget("https://bgmstat.us/api/other"), "");
});
