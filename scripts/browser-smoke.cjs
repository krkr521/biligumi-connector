"use strict";
// Run at the repository root with playwright-core and Chromium installed.
// node scripts/browser-smoke.cjs [all|tabs|login|bench|recognition|requests|progress|settings|ratings|ai|playlist]
// No real services. Uses an ephemeral profile in headless Chromium.
// All service-worker requests use a mock fetch. The userscript receives mock GM* APIs.
// Every browser page request is fulfilled locally, including the two video page fixtures.
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path");
const { chromium } = require(process.env.BILIGUMI_PLAYWRIGHT || "playwright-core");
const phase = process.argv[2] || "all";
const regressions = ["recognition", "requests", "progress", "settings", "ratings", "ai", "playlist"];
assert.ok(["all", "tabs", "login", "bench", ...regressions].includes(phase));
const script = fs.readFileSync("userscript/biligumi-connector.user.js", "utf8");
let ext = path.resolve("extension");
const manifest = JSON.parse(fs.readFileSync(path.join(ext, "manifest.json"), "utf8"));
const video = "BV1D4bV6AE8p",
  url = "https://www.bilibili.com/video/" + video + "/";
const other = "BV1GfeJ6PEWC";
const version = script.match(/@version\s+(\S+)/)[1];
const updateVersion = "99.0.0";
function benchmark() {
  const read = getNormalEpisodes;
  let count = 0;
  getNormalEpisodes = (...args) => {
    count++;
    return read(...args);
  };
  const results = [];
  for (const size of [12, 100, 500, 1000]) {
    state.currentEpisodeNo = size;
    state.currentEpisodeNumberSource = "label";
    state.episodes = Array.from({ length: size }, (_, i) => ({
      id: 1000 + i,
      sort: i + 1,
      type: 0,
      duration_seconds: 1440,
    }));
    state.episodeCollections = state.episodes.map((episode) => ({ type: 0, episode }));
    const times = [];
    for (let i = 0; i < 7; i++) {
      count = 0;
      const start = performance.now();
      const html = renderEpisodeGrid();
      const duration = performance.now() - start;
      if (i > 1) times.push(duration);
      if (html.split('data-action="toggle-episode"').length - 1 !== size || !html.includes("current"))
        throw new Error("incomplete grid");
    }
    results.push({ size, calls: count, medianMs: +times.sort((a, b) => a - b)[2].toFixed(2) });
  }
  return results;
}
function storage(updates) {
  const { SCRIPT_UPDATE_SOURCES } = require("../tests/_source").extractConstants(script, ["SCRIPT_UPDATE_SOURCES"]);
  const gitcode = SCRIPT_UPDATE_SOURCES.find(source => source.id === "gitcode");
  return {
    "biligumi.whitelist": JSON.stringify([video, other]),
    "biligumi.bindings": JSON.stringify({
      [other]: 202,
      ["/video/" + other]: 202,
      ["/video/" + other + "/"]: 202,
      [video]: 101,
      ["/video/" + video]: 101,
      ["/video/" + video + "/"]: 101,
    }),
    "biligumi.bindingSubjects": JSON.stringify({
      101: { id: 101, name: "测试动画", name_cn: "测试动画" },
      202: { id: 202, name: "另一部动画", name_cn: "另一部动画" },
    }),
    "biligumi.characterStrip": "0",
    "biligumi.subjectInfoPanel": "0",
    "biligumi.panelCollapsed": "0",
    "biligumi.autoWatchThresholds": "{}",
    "biligumi.opedSkips": JSON.stringify({ 101: { enabled: false }, 202: { enabled: true, seconds: 60 } }),
    "biligumi.token": "fake-account-a",
    "biligumi.apiRelayAutoFallback": "1",
    "biligumi.scriptUpdateCache": JSON.stringify({
      checkedAt: Date.now(),
      sourceId: gitcode.id,
      url: gitcode.rawUrlPrefix + "a".repeat(40) + gitcode.rawUrlSuffix,
      remoteVersion: updates ? updateVersion : version,
    }),
    "biligumi.extensionUpdateCache": {
      checkedAt: Date.now(),
      sourceId: "github",
      remoteVersion: updates ? updateVersion : manifest.version,
    },
  };
}
function html(isExt, video) {
  const data = {
    bvid: video,
    videoData: {
      bvid: video,
      title: "测试动画 第1集",
      videos: 1,
      duration: 1440,
      owner: { mid: 123456, name: "测试UP" },
    },
  };
  return (
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>测试动画 第1集_哔哩哔哩_bilibili</title>' +
    "<style>body{display:flex;gap:30px;font:14px sans-serif;margin:24px}.left-container{width:790px} .right-container{width:350px}#playerWrap{background:#eeeeef;height:310px;padding:30px;} .bpx-player-dm-tip{display:flex;height:40px;align-items:center;gap:6px} .bili-danmaku-x-dm{display:inline-block;margin-top:20px}video{display:block;width:110px;height:70px}</style>" +
    "<script>window.__INITIAL_STATE__=" +
    JSON.stringify(data) +
    "</script>" +
    (isExt ? "" : '<script defer src="/fixture.user.js"></script>') +
    '<body><div class="left-container"><h1 class="video-title">测试动画 第1集</h1><div id="playerWrap"><video></video>' +
    '<span class="bili-danmaku-x-dm" role="comment">模拟弹幕</span>' +
    '<div class="bpx-player-dm-tip bpx-player-showB"><button class="bpx-player-dm-tip-copy">复制</button></div>' +
    '<div class="bpx-player-dm-root"><span class="bpx-player-dm-hint">发送弹幕</span><input class="bpx-player-dm-input" value="输入草稿"><button class="bpx-player-dm-btn-send">模拟发送</button></div></div>' +
    '<div class="video-info-container">简介</div><div id="comment">评论区</div></div>' +
    '<aside class="right-container"><div class="up-info-container"><a href="https://space.bilibili.com/123456">测试UP</a></div><div class="video-pod">测试动画 第1集</div></aside>' +
    '<script>window.sent=[];document.querySelector(".bpx-player-dm-tip-copy").onclick=()=>{const dt=new DataTransfer();dt.setData("text/plain",document.querySelector(".bili-danmaku-x-dm").textContent);document.dispatchEvent(new ClipboardEvent("copy",{clipboardData:dt}));};' +
    'document.querySelector(".bpx-player-dm-btn-send").onclick=function(){const el=this.closest(".bpx-player-dm-root").querySelector("input");window.sent.push(el.value);el.value="";};</script></body></html>'
  );
}
function mock({ isExt, store, scenario }) {
  if (!isExt && location.search.includes("case=")) {
    store["biligumi.apiRelayAutoFallback"] = "0";
    if (location.search.includes("search")) scenario = "denied";
    if (location.search.includes("case=creation")) scenario = "creation";
  }
  const listeners = {};
  const log = (globalThis.fixture = { store, scenario, requests: [], rate: 4, rejectedOnce: false });
  const episodes = [1, 2].map((sort) => ({
    id: 1000 + sort,
    sort,
    type: 0,
    name: "第" + sort + "集",
    airdate: "2026-01-01",
  }));
  const list = (data) => ({ data, total: data.length, limit: 200, offset: 0 });
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url),
      p = u.pathname,
      host = u.hostname,
      method = init.method || "GET";
    const answer = (value, status = 200) => {
      const response = new Response(status === 204 ? null : JSON.stringify(value), {
        status,
        headers: { "content-type": "application/json" },
      });
      Object.defineProperty(response, "url", { value: String(url) });
      return response;
    };
    const body = init.body ? JSON.parse(init.body) : null;
    const token = new Headers(init.headers).get("authorization");
    const user = token === "Bearer fake-account-b" ? "B" : token === "Bearer fake-account-a" ? "A" : "none";
    if (host === "api.bgm.tv" || host === "api.bgmapi.com") {
      log.requests.push({ method, host, p, body, user });
      if (p === "/v0/me") {
        if (log.scenario === "switch" && user === "B" && host === "api.bgm.tv") throw new TypeError("offline");
        return answer({ username: user, id: user === "B" ? 22 : 11 });
      }
      if (p === "/v0/subjects/101") {
        if (log.scenario === "denied") return answer({ description: "fixture failure" }, 403);
        return answer({
          id: 101,
          type: 2,
          name: "测试动画",
          name_cn: "测试动画",
          total_episodes: 2,
          eps: 2,
          rating: { score: 8.2, total: 120, rank: 100, count: { 8: 90, 9: 30 } },
          collection: { doing: 20, collect: 100 },
          infobox: [],
          tags: [],
        });
      }
      if (p === "/v0/subjects/202")
        return answer({
          id: 202,
          type: 2,
          name: "另一部动画",
          name_cn: "另一部动画",
          eps: 4,
          total_episodes: 4,
          rating: { score: 7.1, total: 40, count: { 7: 36, 8: 4 } },
          collection: {},
          infobox: [],
          tags: [],
        });
      if (p === "/v0/episodes" && u.searchParams.get("subject_id") === "202")
        return answer(
          list([1, 1.5, 2, 3].map((sort, i) => ({ id: 2001 + i, type: 0, sort, name: "第" + sort + "集" }))),
        );
      if (p === "/v0/episodes") return answer(list(episodes));
      if (log.scenario === "creation" && p.endsWith("/collections/101")) {
        if (method === "POST" && log.firstCreate) {
          await log.firstCreate;
          log.firstCreate = null;
          return answer({ description: "首次收藏失败（429）" }, 429);
        }
        if (method === "POST") {
          log.collection = { ...body, comment: "保留原评论" };
          return answer(null, 204);
        }
        if (method === "PATCH") {
          // Simulate the collection endpoint returning a temporary 404 after saving a rating.
          log.collection = null;
          return answer(null, 204);
        }
        return log.collection ? answer(log.collection) : answer({}, 404);
      }
      if (log.scenario === "failure-after-save" && method === "GET" && p.endsWith("/collections/101"))
        return answer({ description: "read failed" }, 403);
      if (p.endsWith("/collections/202") && method === "GET")
        return answer({ type: 3, rate: log.rate, tags: ["tag-B"], comment: "B 的原评论", private: false });
      if (method === "GET" && p === "/v0/users/-/collections/202/episodes") return answer(list([]));
      if (scenario === "tabs" && p === "/v0/users/-/collections/101/episodes") {
        // Both players see the same simulated API. In GM each page has
        // its own fetch stub, whereas the extension shares a single worker.
        if (method === "PATCH" && log.holdBatch) {
          log.holdBatch = false;
          await new Promise(resolve => { log.releaseBatch = resolve; });
          delete log.releaseBatch;
        }
        log.progress = (isExt ? log.progress : JSON.parse(localStorage.getItem("mockProgress"))) ?? [1001, 1002];
        if (method === "PATCH") {
          const done = new Set(log.progress);
          for (const id of body.episode_id) body.type === 2 ? done.add(id) : done.delete(id);
          log.progress = [...done].sort();
          if (!isExt) localStorage.setItem("mockProgress", JSON.stringify(log.progress));
          if (log.holdReply) {
          log.holdReply = false;
          await new Promise(resolve => { log.releaseReply = resolve; });
          delete log.releaseReply;
        }
        if (log.loseClick) {
            log.loseClick = false;
            log.verificationOffline = true;
            return answer({ description: "lost click reply" }, 503);
          }
          log.lagged = false;
          if (!isExt) localStorage.removeItem("laggedProgress");
          return answer(null, 204);
        }
        if (log.verificationOffline) return answer({ description: "verification offline" }, 403);
        const lagged = isExt ? log.lagged : localStorage.getItem("laggedProgress");
        const snapshot = episodes.filter(ep => lagged || log.progress.includes(ep.id)).map(episode => ({ episode, type: 2 }));
        if (log.holdProgressRead) {
          log.holdProgressRead = false;
          await new Promise(resolve => { log.releaseProgressRead = resolve; });
          delete log.releaseProgressRead;
        }
        return answer(list(snapshot));
      }
      if (method === "PATCH") {
        if (log.scenario === "edit-offline") throw new TypeError("fixture offline");
        if (body.rate === 6 && !log.rejectedOnce) {
          log.rejectedOnce = true;
          return answer({ description: "fixture retry" }, 500);
        }
        if (body.rate) log.rate = body.rate;
        return answer(null, 204);
      }
      if (p === "/v0/users/-/collections/101/episodes")
        return answer(list(episodes.map((episode) => ({ episode, type: 2 }))));
      if (p.endsWith("/collections/101"))
        return answer({
          type: 3,
          rate: user === "B" ? 7 : log.rate,
          tags: [],
          private: false,
          comment: "comment" + user,
        });
      if (p === "/v0/search/subjects") return answer(list([{ id: 202, type: 2, name: "新番名", name_cn: "新番名" }]));
      return answer([]);
    }
    return answer({});
  };
  if (isExt) return;
  if (location.search.includes("case=tabs")) {
    // Stand in for shared GM storage. Chromium delivers storage events only to the *other* tab.
    for (const [key, value] of Object.entries(store)) {
      if (localStorage.getItem(key) == null) localStorage.setItem(key, JSON.stringify(value));
    }
    store = new Proxy(
      {},
      {
        get(_, key) {
          return JSON.parse(localStorage.getItem(key) ?? "null");
        },
        set(_, key, v) {
          localStorage.setItem(key, JSON.stringify(v));
          return true;
        },
        deleteProperty(_, key) {
          localStorage.removeItem(key);
          return true;
        },
        getOwnPropertyDescriptor(_, key) {
          if (localStorage.getItem(key) != null) return { configurable: true, enumerable: true };
        },
      },
    );
    log.store = store;
    window.addEventListener("storage", (event) =>
      listeners[event.key]?.(event.key, JSON.parse(event.oldValue), JSON.parse(event.newValue), true),
    );
  }
  window.GM_getValue = (k, f) => (Object.hasOwn(store, k) ? store[k] : f);
  window.GM_setValue = (k, v) => {
    if (k === "biligumi.apiRelayAutoFallback" && log.failNextRevocation && v === "0") {
      log.failNextRevocation = false;
      throw new Error("simulated storage failure");
    }
    store[k] = v;
  };
  window.GM_deleteValue = (k) => {
    delete store[k];
  };
  window.GM_addValueChangeListener = (k, fn) => {
    listeners[k] = fn;
    return 1;
  };
  log.remote = (k, v) => {
    const old = store[k];
    store[k] = v;
    listeners[k]?.(k, old, v, true);
  };
  window.GM_openInTab = () => ({ close() {}, focus() {} });
  window.GM_closeTab = () => {};
  window.GM_addStyle = (css) => {
    const tag = document.createElement("style");
    tag.textContent = css;
    document.head.append(tag);
  };
  window.GM_xmlhttpRequest = (req) => {
    fetch(req.url, { method: req.method, headers: req.headers, body: req.data }).then(
      async (res) => {
        const text = await res.text();
        req.onload?.({
          status: res.status,
          response: req.responseType === "json" ? (text ? JSON.parse(text) : null) : text,
          responseText: text,
          finalUrl: req.url,
        });
      },
      (error) => req.onerror?.({ error: String(error) }),
    );
    return { abort() {} };
  };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
async function run(isExt, regression) {
  const args = ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND"];
  if (isExt) args.push("--disable-extensions-except=" + ext, "--load-extension=" + ext);
  const ctx = await chromium.launchPersistentContext("", {
    headless: true,
    channel: "chromium",
    executablePath: chromium.executablePath(),
    args,
    viewport: { width: 1280, height: 940 },
  });
  const opts = { isExt, store: storage(!regression && phase === "all"), scenario: phase === "tabs" ? "tabs" : "initial" };
  let io, page;
  const label = isExt ? "extension" : "userscript",
    errors = [];
  const log = (name, expected, actual) => {
    const outcome = require("node:util").isDeepStrictEqual(expected, actual) ? "OK" : "DIFF";
    const row = { label, suite: regression || phase, name, outcome, expected, actual };
    console.log(JSON.stringify(row));
    results.push(row);
  };
  try {
    if (isExt) {
      io =
        ctx.serviceWorkers().find((w) => w.url().startsWith("chrome-extension://")) ||
        (await ctx.waitForEvent("serviceworker", { timeout: 10000 }));
      await io.evaluate(mock, opts);
      await io.evaluate((data) => chrome.storage.local.set(data), opts.store);
    } else await ctx.addInitScript(mock, opts);
    await ctx.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.protocol === "chrome-extension:") return route.continue();
      if (u.host === "bgm.tv" && (phase === "login" || regression === "requests")) {
        assert.equal(route.request().method(), "GET");
        assert.ok(["/subject/101", "/login", "/favicon.ico"].includes(u.pathname));
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: "<!doctype html><html><body>登录测试</body></html>",
        });
      }
      if (u.host === "www.bilibili.com" && u.pathname === "/fixture.user.js")
        return route.fulfill({
          contentType: "text/javascript; charset=utf-8",
          body:
            phase === "bench"
              ? script.replace("  init();", () => "  window.gridBenchmark = " + benchmark.toString() + ";")
              : script,
        });
      if (u.host === "www.bilibili.com" && u.pathname.startsWith("/video/"))
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: html(isExt, u.pathname.split("/")[2]),
        });
      return route.fulfill({ status: 204, body: "" });
    });
    page = await ctx.newPage();
    if (!isExt) io = page;
    page.setDefaultTimeout(5500);
    page.on("pageerror", (err) => errors.push(String(err)));
    const panel = page.locator("#biligumi-connector-panel");
    const action = (name) => panel.locator('[data-action="' + name + '"]');
    const requests = () => io.evaluate(() => fixture.requests);
    const readStorage = (key) => io.evaluate(
      async ({ isExt, key }) => isExt ? (await chrome.storage.local.get(key))[key] : fixture.store[key],
      { isExt, key },
    );
    const setStorage = (key, value) =>
      io.evaluate(
        ({ isExt, key, value }) => (isExt ? chrome.storage.local.set({ [key]: value }) : fixture.remote(key, value)),
        { isExt, key, value },
      );
    const openDeleteLogin = async () => {
      if (!(await action("confirm-delete-collection").count())) await action("delete-collection").click();
      const opened = ctx.waitForEvent("page", { timeout: 5000 });
      await action("confirm-delete-collection").click();
      const login = await opened;
      // The initial about:blank document may already be loaded while the
      // worker's first navigation is still racing Playwright's route handler.
      // Wait for either outcome before checking the offline DNS fallback.
      await login.waitForURL(/^(?:chrome-error:|https:\/\/bgm\.tv\/login\?)/, { waitUntil: "commit", timeout: 6000 });
      if (login.url().startsWith("chrome-error:")) {
        const target = await io.evaluate(
          async () => (await chrome.tabs.query({ url: "https://bgm.tv/subject/*" }))[0]?.url,
        );
        assert.match(target, /^https:\/\/bgm\.tv\/subject\/101\?biligumi_delete_bridge=[a-f0-9]{32}$/);
        await login.goto(target, { waitUntil: "commit" });
      }
      await login.waitForURL(/https:\/\/bgm\.tv\/login\?/, { timeout: 6000 });
      await panel
        .getByText(/请在已打开的 Bangumi 页面完成登录/)
        .first()
        .waitFor();
      const bridge = await io.evaluate(async () =>
        JSON.parse((await chrome.storage.local.get("biligumi.deleteBridge"))["biligumi.deleteBridge"]),
      );
      assert.equal(bridge.status, "awaiting-login");
      return { login, bridge };
    };
    const switchBV = (bv, title) => page.evaluate(({ bv, title }) => {
      history.pushState({}, "", "/video/" + bv + "/" + location.search);
      document.querySelector("h1").textContent = title;
      document.querySelector(".video-pod").textContent = title;
      window.__INITIAL_STATE__ = {
        bvid: bv,
        videoData: { bvid: bv, title, videos: 1, duration: 1440, owner: { mid: 123456, name: "测试UP" } },
      };
      document.title = title + "_哔哩哔哩_bilibili";
    }, { bv, title });
    if (regression) {
      const before = results.length;
      await require("./browser-" + regression + ".cjs")({
        ctx, io, page, isExt, log, panel, action, requests, setStorage, readStorage,
        url, video, other, wait, html, loadMedia, openDeleteLogin, switchBV,
      });
      assert.ok(results.length > before, regression + " did not run checks for " + label);
      assert.deepEqual(errors, []);
      return;
    }
    if (phase === "bench") {
      await page.goto(url);
      console.log(JSON.stringify(await page.evaluate(() => window.gridBenchmark())));
      assert.deepEqual(errors, []);
      return;
    }
    if (phase === "tabs") {
      await tabs({ ctx, io, page, isExt, log, switchBV });
      assert.deepEqual(errors, []);
      return;
    }
    await page.goto(url);
    const input = panel.locator('[data-role="progress"]');
    await input.waitFor();
    assert.equal(await input.inputValue(), "2");
    if (phase === "login") {
      const ids = new Set();
      for (let i = 0; i < 2; i++) {
        const { login, bridge } = await openDeleteLogin();
        ids.add(bridge.nonce);
        await login.close();
        await panel
          .getByText(/已取消等待登录/)
          .first()
          .waitFor();
      }
      log(
        "连续关掉登录页可再次发起，未提交删除",
        [2, 0],
        [ids.size, (await requests()).filter((req) => req.method !== "GET").length],
      );
      const waiting = await openDeleteLogin();
      await page.bringToFront();
      await page.reload();
      await input.waitFor();
      await action("delete-collection").click();
      await action("confirm-delete-collection").click();
      await panel.getByText(/已有一项 Bangumi 删除操作正在等待处理/).first().waitFor();
      assert.equal(waiting.login.isClosed(), false);
      await waiting.login.close();
      const deadline = Date.now() + 4000;
      while (await readStorage("biligumi.deleteBridge.closed") !== waiting.bridge.nonce && Date.now() < deadline) await wait(25);
      const retry = await openDeleteLogin();
      log("刷新原播放页后，只有关闭旧登录页才能再次发起删除", true, retry.bridge.nonce !== waiting.bridge.nonce);
      await retry.login.close();
      await panel.getByText(/已取消等待登录/).first().waitFor();
      assert.deepEqual(errors, []);
      return;
    }
    const dialog = page.locator("#biligumi-connector-settings");
    const banner = panel.locator(".biligumi-update-banner-actions");
    await banner.waitFor();
    const viewport = page.viewportSize();
    await page.setViewportSize({ ...viewport, width: 620 });
    log("窄屏单个更新按钮占满整行", true, await banner.evaluate((row) =>
      row.children.length === 2 && row.querySelector(".primary").offsetWidth === row.clientWidth));
    await page.setViewportSize(viewport);
    await banner.locator(".dismiss").click();
    await banner.waitFor({ state: "detached" });
    log("关闭更新横幅后保存本次版本", updateVersion,
      await readStorage(isExt ? "biligumi.extensionUpdateDismissedVersion" : "biligumi.scriptUpdateDismissedVersion"));
    const saveWithEscape = async (role, value, key) => {
      await action("settings").first().click();
      const input = dialog.locator('[data-role="' + role + '"]');
      await input.fill(value);
      await input.press("Escape");
      await dialog.waitFor({ state: "detached" });
      return readStorage(key);
    };
    log("未失焦按 Esc 保存跳过秒数", "47",
      await saveWithEscape("settings-oped-skip-seconds", "47", "biligumi.opedSkipSeconds"));
    log("清空跳过秒数后退出保留原时长", "47",
      await saveWithEscape("settings-oped-skip-seconds", "", "biligumi.opedSkipSeconds"));
    const offsets = await saveWithEscape("settings-long-video-offset", "01:23:45", "biligumi.longVideoEpisodeOffsets");
    log("未失焦按 Esc 保存首集时间", 5025, JSON.parse(offsets)["mid:123456"]);
    const thresholdKey = "biligumi.autoWatchThresholds";
    const thresholds = await readStorage(thresholdKey);
    await setStorage(thresholdKey, "{");
    const seconds = dialog.locator("[data-role=settings-oped-skip-seconds]");
    await action("settings").first().click();
    await seconds.press("Escape");
    await dialog.waitFor({ state: "detached" });
    log("阈值存储损坏时可单独修改跳过秒数", "59",
      await saveWithEscape("settings-oped-skip-seconds", "59", "biligumi.opedSkipSeconds"));
    const notice = dialog.locator("[data-role=settings-save-error]");
    const consent = dialog.locator("[data-role=settings-api-relay-auto-fallback]");
    const consentKey = "biligumi.apiRelayAutoFallback";
    await action("settings").first().click();
    assert.equal(await consent.isChecked(), true);
    if (!isExt) await io.evaluate(() => { fixture.failNextRevocation = true; });
    await consent.uncheck();
    if (!isExt) {
      await notice.waitFor();
      log("撤销失败保留未勾选状态", [false, "1"], [await consent.isChecked(), await readStorage(consentKey)]);
      await notice.locator("[data-action=settings-cancel]").click();
    } else await seconds.press("Escape");
    await dialog.waitFor({ state: "detached" });
    log("阈值存储损坏时可独立撤销自动中继", ["0", "{"],
      [await readStorage(consentKey), await readStorage(thresholdKey)]);
    await action("settings").first().click();
    const threshold = dialog.locator("[data-role=settings-auto-watch-threshold]");
    await threshold.press("End");
    await notice.waitFor();
    assert.match(await notice.innerText(), /存储数据格式异常/);
    log("设置保存失败时保留草稿", "100", await threshold.inputValue());
    await notice.locator("[data-action=settings-discard]").click();
    await dialog.waitFor({ state: "detached" });
    log("损坏存储下可直接关闭或放弃草稿，原值不变", ["{", "59"],
      [await readStorage(thresholdKey), await readStorage("biligumi.opedSkipSeconds")]);
    await setStorage(thresholdKey, thresholds);
    await page.locator('[data-action="open-danmaku-favorites"]').click();
    const favoritesSearch = page.locator('[data-role="danmaku-favorites-search"]');
    await favoritesSearch.press("Tab");
    const firstAction = await page.evaluate(() => document.activeElement.dataset.action);
    await page.keyboard.press("Shift+Tab");
    log("弹幕收藏焦点双向循环，不进入背后的播放器或评分按钮",
      ["danmaku-add-current", true], [firstAction, await favoritesSearch.evaluate(input => input === document.activeElement)]);
    await favoritesSearch.press("Escape");
    await favoritesSearch.waitFor({ state: "detached" });
    await page.locator(".bili-danmaku-x-dm").hover();
    await page.locator('[data-action="danmaku-repeat"]').click({ button: "right" });
    await wait(460);
    log(
      "右键点击 +1",
      { sent: [], draft: "输入草稿" },
      await page.evaluate(() => ({ sent: window.sent, draft: document.querySelector(".bpx-player-dm-input").value })),
    );
    const repeat = page.locator('[data-action="danmaku-repeat"]');
    const hoverAgain = async () => {
      await page.mouse.move(4, 4);
      await page.locator(".bili-danmaku-x-dm").hover();
    };
    await hoverAgain();
    await repeat.click({ button: "middle" });
    await hoverAgain();
    await repeat.hover();
    await page.mouse.down();
    await page.mouse.move(4, 4);
    await page.mouse.up();
    await wait(480);
    log("中键或拖离不发送", [], await page.evaluate(() => window.sent));
    // The live button sends its own editor's draft, even if a previous
    // player left a hidden input that still has layout.
    await page.evaluate(() => {
      const old = document.createElement("div");
      old.className = "bpx-player-dm-root";
      old.style.cssText = "position:absolute;opacity:0;pointer-events:none";
      old.innerHTML = '<input class="bpx-player-dm-input" value="旧输入">';
      document.querySelector(".bpx-player-dm-root").before(old);
    });
    await page.locator(".bili-danmaku-x-dm").hover();
    await repeat.click();
    await wait(580);
    log(
      "隐藏输入框仍在时左键只发弹幕并保留两个草稿",
      { sent: ["模拟弹幕"], drafts: ["旧输入", "输入草稿"] },
      await page.evaluate(() => ({ sent: window.sent, drafts: Array.from(document.querySelectorAll(".bpx-player-dm-input"), el => el.value) })),
    );
    await input.fill("");
    await action("save-progress").click();
    await wait(190);
    log(
      "空进度更新",
      [],
      (await requests()).filter((x) => x.method === "PATCH").map((x) => x.body),
    );
    await wait(1000);
    await action("delete-collection").click();
    await action("confirm-delete-collection").waitFor();
    await io.evaluate(() => {
      fixture.scenario = "switch";
    });
    assert.equal(await readStorage(consentKey), "0");
    await setStorage("biligumi.token", "fake-account-b");
    const prompt = action("retry-official-api");
    await prompt.waitFor({ timeout: 8500 });
    const newAccount = (await requests()).filter((x) => x.user === "B");
    assert.ok(newAccount.some((x) => x.host === "api.bgm.tv" && x.p === "/v0/me"));
    log(
      "关闭自动中继后，旧标签切换账号",
      [],
      newAccount.filter((x) => x.host === "api.bgmapi.com").map((x) => x.p),
    );
    await io.evaluate(() => {
      fixture.scenario = "online";
    });
    await prompt.click();
    await panel.locator('[data-role="rate-preview"]').filter({ hasText: "7" }).first().waitFor();
    log("B 账号加载后清除 A 的确认", 0, await action("confirm-delete-collection").count());
    // No deletion endpoint is available in the fixture.
    if (isExt)
      await io.evaluate(async (s) => {
        fixture.scenario = "rating";
        await chrome.storage.local.set({ ...s, "biligumi.apiRelayAutoFallback": "0" });
      }, opts.store);

    await page.goto(url + "?case=rating");
    await input.waitFor();
    const star = (n) => panel.locator('[data-action="rate-star"][data-rate="' + n + '"]');
    await star(6).click();
    await panel.locator(".biligumi-notice.error").filter({ hasText: "正在自动重试" }).first().waitFor();
    await star(9).click();
    await wait(800);
    const rates = (await requests()).filter((x) => x.method === "PATCH" && x.body.rate).map((x) => x.body.rate);
    log(
      "新评分生效后不再重发旧评分",
      { sequence: [6, 9], lastSaved: 9 },
      { sequence: rates, lastSaved: await io.evaluate(() => fixture.rate) },
    );
    await wait(600);
    await io.evaluate(() => {
      fixture.scenario = "edit-offline";
    });
    await action("edit-collection").click();
    const save = page.locator('[data-action="collection-save"]');
    await page.locator('[data-role="edit-comment"]').fill("未提交的测试稿");
    await save.click();
    const recovery = page.locator("#biligumi-connector-settings [data-role=collection-recovery]");
    const retry = recovery.locator('[data-action="retry-official-api"]');
    await retry.waitFor({ timeout: 8500 });
    await retry.scrollIntoViewIfNeeded();
    const hit = await retry.evaluate((button) => {
      const box = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    });
    log("收藏编辑器内可直接重试", true, hit);
    assert.equal(await page.locator("#biligumi-connector-api-relay").count(), 1);
    await recovery.locator('[data-action="dismiss-api-relay"]').click();
    await retry.waitFor({ state: "detached" });
    const draft = page.locator('[data-role="edit-comment"]');
    await page.waitForFunction(() => document.querySelector('[data-role="edit-comment"]')?.disabled === false);
    log("取消重试后仍保留草稿", "未提交的测试稿", await draft.inputValue());
    await save.click();
    await retry.waitFor({ timeout: 8500 });
    const countBefore = (await requests()).filter((item) => item.method === "PATCH").length;
    await io.evaluate(() => {
      fixture.scenario = "online";
    });
    await retry.click();
    await save.waitFor({ state: "detached" });
    log("点击重试仅提交一次", 1, (await requests()).filter((item) => item.method === "PATCH").length - countBefore);

    if (isExt) await io.evaluate(() => { fixture.scenario = "creation"; });
    await page.goto(url + "?case=creation");
    const watched = panel.locator('[data-action="set-collection-type"][data-type="2"]');
    await watched.waitFor();
    await io.evaluate(() => {
      fixture.firstCreate = new Promise((resolve) => { fixture.finishCreate = resolve; });
    });
    const start = (await requests()).length;
    await watched.click();
    log("首次收藏未确认时隐藏评分和进度", [true, 0, 0],
      [await watched.isDisabled(), await action("rate-star").count(), await input.count()]);
    await io.evaluate(() => fixture.finishCreate());
    await panel.getByText(/首次收藏失败（429）/).first().waitFor();
    assert.equal(await watched.isEnabled(), true);
    await watched.click();
    await star(8).click();
    await panel.getByText(/评分已更新为 8/).first().waitFor();
    log("失败后重试保留看过，评分后短暂 404 仍显示进度", [true, 10, 1],
      [(await panel.locator(".biligumi-current").first().innerText()).includes("看过"),
        await action("rate-star").count(), await input.count()]);
    log("首次收藏仅按明确操作重试", [["POST", { type: 2 }], ["POST", { type: 2 }], ["PATCH", { rate: 8 }]],
      (await requests()).slice(start).filter((request) => request.method !== "GET").map(({ method, body }) => [method, body]));
    if (isExt)
      await io.evaluate(() => {
        fixture.scenario = "denied";
      });

    await page.goto(url + "?case=search");
    const query = panel.locator('[data-role="search-keyword"]').first();
    await query.waitFor();
    await query.fill("新番名");
    await action("search").first().click();
    await panel.getByText("请选择正确的 Bangumi 条目绑定。").first().waitFor();
    log(
      "已绑定条目加载失败后手动搜索",
      { shows202: true, skeleton: false },
      {
        shows202: (await panel.locator('[data-subject-id="202"]').count()) > 0,
        skeleton: (await panel.locator(".biligumi-loading-skeleton").count()) > 0,
      },
    );
    // Require a clickable result without altering the binding used by the next case.
    await panel.locator('[data-action="bind"][data-subject-id="202"]').first().click({ trial: true });
    // One SPA switch, with the first subject committed but its readback unavailable.
    if (isExt)
      await io.evaluate(() => {
        fixture.scenario = "online";
      });
    await page.goto(url + "?case=pending");
    await input.waitFor();
    await action("edit-collection").click();
    const comment = page.locator('[data-role="edit-comment"]');
    await comment.fill("A 的评论");
    await page.locator('[data-role="edit-tags"]').fill("tag-A");
    await page.locator('[data-role="edit-private"]').check();
    await io.evaluate(() => {
      fixture.scenario = "failure-after-save";
    });
    await save.click();
    await panel
      .getByText(/记录已保存，暂时无法刷新/)
      .first()
      .waitFor();
    await switchBV(other, "另一部动画 第2集");
    await panel.locator(".biligumi-title").filter({ hasText: "另一部动画" }).waitFor({ timeout: 8500 });
    await action("edit-collection").click();
    assert.equal(await comment.inputValue(), "B 的原评论");
    await page.locator('button[data-action="collection-cancel"]').click();
    log("含第 1.5 集的按钮序列", ["01", "01.5", "02", "03"], await action("toggle-episode").allTextContents());
    await star(8).click();
    await panel
      .getByText(/评分已更新为/)
      .first()
      .waitFor();
    await action("edit-collection").click();
    const form = async () => ({
      comment: await comment.inputValue(),
      tags: await page.locator('[data-role="edit-tags"]').inputValue(),
      private: await page.locator('[data-role="edit-private"]').isChecked(),
    });
    log("切换条目后保留当前作品的收藏字段", { comment: "B 的原评论", tags: "tag-B", private: false }, await form());
    const edits = async () => (await requests()).filter(x => x.p.endsWith("/collections/202") && x.method === "PATCH");
    const count = (await edits()).length;
    await save.click();
    await save.waitFor({ state: "detached" });
    log("切换条目后未修改表单，保存不会重写收藏", count, (await edits()).length);
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(
      label,
      errors,
      await page
        ?.locator("body")
        .innerText({ timeout: 800 })
        .catch(() => ""),
      await io?.evaluate(() => fixture.requests.slice(-10)).catch(() => []),
    );
    throw e;
  } finally {
    await ctx.close();
  }
}
async function loadMedia(el, { seconds = 120, start = 10 } = {}) {
  el.style.width = "200px";
  el.style.height = "110px";
  el.muted = true;
  const length = 8000 * seconds,
    wave = new Uint8Array(length + 44);
  const view = new DataView(wave.buffer);
  const word = (i, s) => wave.set(new TextEncoder().encode(s), i);
  const field = (i, value) => view.setUint32(i, value, true);
  word(0, "RIFF");
  field(4, length + 36);
  word(8, "WAVEfmt ");
  field(16, 16);
  field(20, 65537);
  field(24, 8000);
  field(28, 8000);
  field(32, 524289);
  word(36, "data");
  field(40, length);
  wave.fill(128, 44);
  el.src = URL.createObjectURL(new Blob([wave], { type: "audio/wav" }));
  await new Promise((resolve, reject) => {
    el.onloadedmetadata = resolve;
    el.onerror = () => reject(new Error("media fixture"));
  });
  el.currentTime = start;
}
async function tabs({ ctx, io, page, isExt, log, switchBV }) {
  const second = await ctx.newPage();
  second.setDefaultTimeout(6000);
  await page.goto(url + "?case=tabs");
  const pause = '[data-action="set-auto-progress-mode"][data-mode="paused"]';
  const auto = '[data-action="set-auto-progress-mode"][data-mode="auto"]';
  await second.goto(url + "?case=tabs");
  await second.locator(auto + ".active").waitFor();
  const submit = async (tab, value) => {
    await tab.bringToFront();
    const panel = tab.locator("#biligumi-connector-panel");
    await panel.locator("[data-role=progress]").fill(String(value));
    await panel.locator("[data-action=save-progress]").click();
    return panel;
  };
  const readProgress = () => io.evaluate(ext => ext ? fixture.progress : JSON.parse(localStorage.getItem("mockProgress")), isExt);
  const save = async (tab, value) => {
    const panel = await submit(tab, value);
    await panel.getByText(/章节进度(?:已提交为|已经是)/).first().waitFor();
    const remote = await readProgress();
    if (await panel.getByText(/章节进度已提交为/).count()) await panel.getByText("已同步 Bangumi 数据。").waitFor();
    return [remote, await panel.locator(".biligumi-episode.done").count()];
  };
  for (const tab of [page, second]) await tab.locator(".biligumi-foot").filter({ hasText: "2/2 已看" }).waitFor();
  const draft = second.locator("#biligumi-connector-panel [data-role=progress]");
  const waitForGate = async (owner, key) => {
    const deadline = Date.now() + 5000;
    while (!(await owner.evaluate(key => !!fixture[key], key)) && Date.now() < deadline) await wait(30);
    assert.ok(await owner.evaluate(key => !!fixture[key], key), key);
  };
  // Start a refresh while the other tab is resetting both episodes, then
  // let the obsolete 2/2 snapshot arrive after the notification timer fires.
  await io.evaluate(() => { fixture.holdBatch = true; });
  const clearing = await submit(page, 0);
  await waitForGate(io, "releaseBatch");
  await second.bringToFront();
  await draft.fill("1");
  const reader = isExt ? io : second;
  await reader.evaluate(() => { fixture.holdProgressRead = true; });
  await second.locator('#biligumi-connector-panel [data-action="refresh"]').click();
  await waitForGate(reader, "releaseProgressRead");
  await io.evaluate(() => fixture.releaseBatch());
  await clearing.getByText(/章节进度已提交为/).first().waitFor();
  await wait(450);
  await reader.evaluate(() => fixture.releaseProgressRead());
  await clearing.getByText("已同步 Bangumi 数据。").waitFor();
  log("首页清空两集", [[], 0], [await readProgress(), await clearing.locator(".biligumi-episode.done").count()]);
  await second.locator(".biligumi-foot").filter({ hasText: "0/2 已看" }).waitFor();
  log("另一页晚到的旧回读未覆盖清零，保留输入的集数", ["1", "0"], await draft.evaluate(field => [field.value, field.defaultValue]));
  log("另一页提交两集，补回已撤销的集数", [[1001, 1002], 2], await save(second, 2));
  // The click reaches the server, the response and its verification fail,
  // then a newly opened page reads the pre-click 2/2 from a lagging replica.
  const sender = isExt ? io : second;
  await sender.evaluate(() => { fixture.loseClick = true; });
  await second.locator('[data-action="toggle-episode"][data-episode-id="1001"]').click();
  await second.locator(".biligumi-notice.error").first().waitFor();
  assert.deepEqual(await readProgress(), [1002]);
  await sender.evaluate(ext => {
    fixture.verificationOffline = false;
    if (ext) fixture.lagged = true;
    else localStorage.setItem("laggedProgress", "1");
  }, isExt);
  const cold = await ctx.newPage();
  cold.setDefaultTimeout(6000);
  try {
    await cold.goto(url + "?case=tabs");
    await cold.locator(".biligumi-foot").filter({ hasText: "2/2 已看" }).waitFor();
    log("单集撤销回包丢失后，新页读到旧进度仍能恢复两集", [[1001, 1002], 2], await save(cold, 2));
  } finally {
    await cold.close();
  }
  log("首页再次清零，撤销另一页刚标记的两集", [[], 0], await save(page, 0));
  // Starting with only EP2 watched, two independent diffs would cancel
  // EP2 and mark only EP1. The queued save must see the completed reset.
  await io.evaluate(ext => {
    fixture.progress = [1002];
    fixture.holdBatch = true;
    if (!ext) localStorage.setItem("mockProgress", JSON.stringify(fixture.progress));
  }, isExt);
  for (const tab of [page, second]) {
    await tab.locator('#biligumi-connector-panel [data-action="refresh"]').click();
    await tab.locator(".biligumi-foot").filter({ hasText: "1/2 已看" }).waitFor();
  }
  const waitForPatch = () => waitForGate(io, "releaseBatch");
  const resetting = await submit(page, 0);
  await waitForPatch();
  const marking = await submit(second, 2);
  await marking.getByText(/正在等待其他标签页/).first().waitFor();
  await io.evaluate(() => fixture.releaseBatch());
  for (const panel of [resetting, marking]) await panel.getByText("已同步 Bangumi 数据。").waitFor();
  log("两个页面同时提交清零和两集后，双方回读最后的目标", [[1001, 1002], 2, 2],
    [await readProgress(), await resetting.locator(".biligumi-episode.done").count(), await marking.locator(".biligumi-episode.done").count()]);
  // Make the prior save advance between pointerdown and pointerup.
  // Replacing the pressed button would cause Chromium to drop the click.
  await second.evaluate(() => new Promise(ready => {
    navigator.locks.request("biligumi-connector-progress-v1:101", () => new Promise(release => {
      globalThis.releaseOtherTab = release;
      ready();
    }));
  }));
  await io.evaluate(() => { fixture.holdBatch = true; });
  await submit(page, 0);
  await resetting.getByText(/正在等待其他标签页/).first().waitFor();
  await resetting.locator("[data-role=progress]").fill("1");
  await resetting.locator("[data-action=save-progress]").hover();
  await page.mouse.down();
  await second.evaluate(() => releaseOtherTab());
  await waitForPatch();
  await page.mouse.up();
  await io.evaluate(() => fixture.releaseBatch());
  await resetting.getByText("已同步 Bangumi 数据。").waitFor();
  log("按下更新时上次保存取得锁，松开后仍提交新进度", [1001], await readProgress());
  await page.bringToFront();
  // Re-entering the displayed count is an explicit target. Deliver a
  // different tab's confirmed mark while typing or holding Update down.
  const progressInput = resetting.locator("[data-role=progress]");
  const updateProgress = resetting.locator("[data-action=save-progress]");
  for (const pressed of [false, true]) {
    await io.evaluate(() => { fixture.holdProgressRead = true; });
    await (isExt ? io : second).evaluate(({ isExt, pressed }) => {
      const value = "101|draft|" + (pressed ? 2 : 1) + "|11|1002|2";
      fixture.progress = [1001, 1002];
      if (isExt) return chrome.storage.local.set({ "biligumi.episodeChange": value });
      localStorage.setItem("mockProgress", JSON.stringify(fixture.progress));
      GM_setValue("biligumi.episodeChange", value);
    }, { isExt, pressed });
    await waitForGate(io, "releaseProgressRead");
    await progressInput.fill("0");
    await progressInput.press("Control+a");
    await progressInput.press("1");
    if (pressed) {
      await updateProgress.hover();
      await page.mouse.down();
    }
    await io.evaluate(() => fixture.releaseProgressRead());
    await page.waitForFunction(() => document.querySelector("#biligumi-connector-panel [data-role=progress]")?.defaultValue === "2");
    const entered = await progressInput.inputValue();
    assert.equal(entered, "1", "a passive read must not replace a re-entered count");
    if (pressed) await page.mouse.up();
    else await updateProgress.click();
    await resetting.getByText(/章节进度已提交为 1\/2/).first().waitFor();
    await resetting.getByText("已同步 Bangumi 数据。").waitFor();
    log((pressed ? "按住更新时" : "输入中") + "收到另一页进度，仍提交重新输入的原集数", ["1", [1001]], [entered, await readProgress()]);
  }
  await page.locator(pause).click();
  await second.locator(pause + ".active").waitFor();
  await second.bringToFront();
  await second.locator(auto).click();
  await page.locator(auto + ".active").waitFor();
  log("同一视频跨标签页暂停后恢复", 1, await page.locator(auto + ".active").count());

  // Another series can replace the notification header before a suspended
  // editor sees that its original collection was deleted and recreated.
  await page.bringToFront();
  const editor = page.locator("[data-role=edit-comment]");
  const edits = () => io.evaluate(() => fixture.requests
    .filter(row => row.method === "PATCH" && row.p.endsWith("/collections/101")).length);
  const baseline = await edits();
  await resetting.locator('[data-action="edit-collection"]').click();
  await editor.fill("旧收藏的草稿");
  await (isExt ? io : second).evaluate(ext => {
    const value = ["202", "peer", 2, 11, "2001", 2, "", "", "", JSON.stringify([["peer:1", 11, 101, Date.now()]])].join("|");
    if (ext) return chrome.storage.local.set({ "biligumi.episodeChange": value });
    GM_setValue("biligumi.episodeChange", value);
  }, isExt);
  await page.locator("[data-role=collection-recovery]").filter({ hasText: "收藏记录已变化" }).waitFor();
  await page.locator('[data-action="collection-save"]').click();
  log("上一条删除回执保留旧评论草稿，不能覆盖重建的收藏", ["旧收藏的草稿", 0],
    [await editor.inputValue(), (await edits()) - baseline]);
  await page.locator('button[data-action="collection-cancel"]').click();
  await resetting.locator('[data-action="refresh"]').click();
  await resetting.locator('[data-action="edit-collection"]').click();
  await editor.fill("新收藏的评论");
  await page.locator('[data-action="collection-save"]').click();
  await editor.waitFor({ state: "detached" });
  log("重新读取收藏并打开编辑器后可正常提交", 1, (await edits()) - baseline);
  await second.goto(url.replace(video, other) + "?case=tabs");
  const favorite = '[data-action="danmaku-favorite"]';
  for (const tab of [page, second]) await tab.locator(pause).waitFor();
  for (const [index, tab] of [page, second].entries()) {
    await tab.bringToFront();
    await tab.locator(pause).click();
    await tab.locator(pause + ".active").waitFor();
    const sticker = tab.locator(".bili-danmaku-x-dm");
    await sticker.evaluate((node, n) => (node.textContent = "弹幕" + n), index);
    await sticker.hover();
    await tab.locator(favorite).click();
    await wait(380);
  }
  const stored = (key) =>
    io.evaluate(
      async ({ isExt, key }) => JSON.parse(isExt ? (await chrome.storage.local.get(key))[key] : fixture.store[key]),
      { isExt, key },
    );
  log("两个页面各暂停一部", 2, Object.keys(await stored("biligumi.disabledAutoProgressVideos")).length);
  log(
    "两个页面分别收藏",
    ["弹幕0", "弹幕1"],
    (await stored("biligumi.danmakuFavorites")).map((row) => row.text).sort(),
  );
  const settings = "#biligumi-connector-settings";
  for (const tab of [page, second]) {
    await tab.bringToFront();
    await tab.locator('[data-action="settings"]').first().click();
    await tab.locator(settings).waitFor();
  }
  const seconds = second.locator("[data-role=settings-oped-skip-seconds]");
  await seconds.fill("73");
  await seconds.press("Escape");
  await second.locator(settings).waitFor({ state: "detached" });
  await second.locator('[data-action="settings"]').first().click();
  const remoteThreshold = second.locator("[data-role=settings-auto-watch-threshold]");
  await remoteThreshold.waitFor();
  await page.bringToFront();
  await page.waitForFunction(() => document.querySelector("[data-role=settings-oped-skip-seconds]")?.value === "73");
  log("另一视频同步已打开的全局跳过秒数", "73", await page.locator("[data-role=settings-oped-skip-seconds]").inputValue());
  const offsetSelector = "[data-role=settings-long-video-offset]";
  const localOffset = page.locator(offsetSelector);
  const waitOffset = (tab, value) => tab.waitForFunction(([selector, expected]) =>
    document.querySelector(selector)?.value === expected, [offsetSelector, value]);
  await localOffset.fill("12");
  await localOffset.press("Tab");
  await waitOffset(second, "00:12:00");
  await localOffset.focus();
  const peerOffset = second.locator(offsetSelector);
  await peerOffset.fill("14:00");
  await peerOffset.press("Tab");
  await localOffset.press("Tab");
  await waitOffset(page, "00:14:00");
  log("已保存的分钟简写跟随同一 UP 的跨页修改", 840, (await stored("biligumi.longVideoEpisodeOffsets"))["mid:123456"]);

  // Keep the form editable while an Escape save waits behind a peer.
  const settingsLock = "biligumi-connector-bindings-v1";
  await second.evaluate(name => new Promise(ready => navigator.locks.request(name, () =>
    new Promise(release => { window.releaseSettingsLock = release; ready(); }))), settingsLock);
  try {
    await localOffset.fill("15");
    await localOffset.press("Escape");
    await page.waitForFunction(async name => (await navigator.locks.query()).pending.some(lock => lock.name === name), settingsLock);
    await localOffset.fill("1");
  } finally {
    await second.evaluate(() => window.releaseSettingsLock());
  }
  await waitOffset(second, "00:15:00");
  log("关闭排队时继续输入保留草稿，另一页只收到已确认的时长", ["1", 900],
    [await localOffset.inputValue(), (await stored("biligumi.longVideoEpisodeOffsets"))["mid:123456"]]);
  await localOffset.fill("16:00");
  await localOffset.press("Tab");
  await waitOffset(second, "00:16:00");

  const threshold = page.locator("[data-role=settings-auto-watch-threshold]");
  await threshold.press("End");
  await threshold.press("Escape");
  await page.locator(settings).waitFor({ state: "detached" });
  log("旧标签修改阈值保留另一页的跳过秒数", [100, 73],
    [Object.values(await stored("biligumi.autoWatchThresholds"))[0], await stored("biligumi.opedSkipSeconds")]);
  await second.bringToFront();
  await second.waitForFunction(() => document.querySelector("[data-role=settings-auto-watch-threshold]")?.value === "100");
  log("同一 UP 的另一视频同步已打开的阈值滑块", "100", await remoteThreshold.inputValue());
  await remoteThreshold.press("Escape");
  await second.locator(settings).waitFor({ state: "detached" });
  for (const tab of [second, page]) {
    await tab.bringToFront();
    await tab.reload();
    await tab.locator(pause).waitFor();
    log("刷新后保持暂停 " + new URL(tab.url()).pathname, 1, await tab.locator(pause + ".active").count());
  }
  if (isExt) {
    const time = (tab) => tab.locator("video").evaluate((el) => el.currentTime);
    // An actual muted media element shares readyState across isolated worlds.
    for (const tab of [second, page])
      await tab.locator("video").evaluate(loadMedia);
    await wait(200);
    const refused = await io.evaluate(() => globalThis.testSkip());
    log(
      "当前页禁用快捷键，另一页不跳转",
      ["disabled", 10, 10],
      [refused.reason, await time(page), await time(second)],
    );
    await second.bringToFront();
    await wait(200);
    const accepted = await io.evaluate(() => globalThis.testSkip());
    log("启用快捷键只跳过当前视频", [true, 10, 70], [accepted.ok, await time(page), await time(second)]);
  }
  // The first player has no duration yet. A later, completed choice in
  // the other tab must survive when the first player finally loads.
  const pendingVideo = "BV1Dx4V6AE8z";
  const pendingUrl = url.replace(video, pendingVideo) + "?case=tabs";
  const choose = async (tab, id) => {
    await tab.bringToFront();
    const body = html(isExt, pendingVideo).replaceAll("测试动画 第1集", "待确认的合集 第1集");
    await tab.route(pendingUrl, route => route.fulfill({
      contentType: "text/html; charset=utf-8", body: tab === page ? body.replace('"duration":1440', '"duration":0') : body,
    }), { times: 1 });
    await tab.goto(pendingUrl);
    const panel = tab.locator("#biligumi-connector-panel");
    if (tab === page) await panel.locator("[data-action=add-whitelist]").click();
    await panel.locator("[data-role=search-keyword]").fill("https://bgm.tv/subject/" + id);
    await panel.locator("[data-action=search]").click();
  };
  await choose(page, 101);
  await page.locator("[data-action=cancel-long-video-bind]").waitFor();
  await choose(second, 202);
  await second.locator("#biligumi-connector-panel [data-action=unbind]").waitFor();
  assert.equal((await stored("biligumi.bindings"))[pendingVideo], 202);
  await page.bringToFront();
  await page.locator("video").evaluate(loadMedia);
  await page.locator("#biligumi-connector-panel").getByText("另一部动画", { exact: true }).first().waitFor();
  log("等待时长的旧绑定保留另一页已确认的新条目", 202, (await stored("biligumi.bindings"))[pendingVideo]);

  // A reset starts after episode 2's first half. The second player adds
  // its other half before the reset acknowledgement and URL rewrite settle.
  const splitKey = "biligumi.collectionSegmentProgress";
  const fragment = video.toUpperCase() + "|paired|101|2|11";
  const pieces = async () => (await stored(splitKey))[fragment]?.completed || [];
  await io.evaluate(async ({ ext, data }) => {
    fixture.progress = [1001];
    if (ext) await chrome.storage.local.set(data);
    else {
      localStorage.setItem("mockProgress", "[1001]");
      Object.assign(fixture.store, data);
    }
  }, { ext: isExt, data: {
    "biligumi.bindings": "{}", "biligumi.episodeChange": "", "biligumi.disabledAutoProgressVideos": "{}",
    "biligumi.autoWatchThresholds": JSON.stringify({ 123456: 80 }),
    "biligumi.collectionMappings": JSON.stringify({ [video.toUpperCase()]: [{
      id: "paired", seasonKey: "season:1", sourceStart: 1, sourceEnd: 3, targetStart: 1,
      subjectId: 101, segmentCount: 2, autoProgress: true,
    }] }),
    [splitKey]: JSON.stringify({ [fragment]: { completed: [1], updatedAt: Date.now() } }),
  } });
  const openPart = async (tab, part) => {
    const rows = ["S1E1 A 相遇", "S1E1 B 相遇", "S1E2 A 归来", "S1E2 B 归来", "S1E3 A 重生"];
    const target = url + "?case=tabs&p=" + part;
    const list = rows.map((text, i) => '<div class="page-item' + (i + 1 === part ? " active" : "") + '">' + text + '</div>').join("");
    const body = html(isExt, video).replaceAll("测试动画 第1集", "测试动画 第一季合集").replace('"videos":1', '"videos":5')
      .replace("<aside", '<div class="multi-p"><div class="page-list">' + list + '</div></div><aside');
    await tab.route(target, route => route.fulfill({ contentType: "text/html; charset=utf-8", body }), { times: 1 });
    await tab.goto(target);
    await tab.locator('.biligumi-episode.current[data-episode-id="' + (part === 1 ? 1001 : 1002) + '"]').waitFor();
  };
  await openPart(page, 1);
  await openPart(second, 4);
  await io.evaluate(() => { fixture.holdBatch = true; });
  await submit(page, 0);
  await waitForPatch();
  await page.evaluate(() => {
    history.replaceState({}, "", location.href + "&spm_id_from=reset");
    document.body.appendChild(document.createElement("i")).remove();
  });
  await second.bringToFront();
  const partPlayer = second.locator("video");
  await partPlayer.evaluate(loadMedia, { seconds: 3, start: 0.1 });
  await second.waitForFunction(() => !document.querySelector("video").seeking);
  await partPlayer.evaluate(async el => {
    const ended = new Promise(resolve => el.addEventListener("ended", resolve, { once: true }));
    await el.play();
    await ended;
  });
  const until = Date.now() + 5000;
  while ((await pieces()).length < 2 && Date.now() < until) await wait(25);
  assert.deepEqual(await pieces(), [1, 2]);
  await io.evaluate(() => fixture.releaseBatch());
  const cleared = Date.now() + 5000;
  while ((await pieces()).length > 1 && Date.now() < cleared) await wait(25);
  log("清零与换网址重叠时，仅保留另一页刚看完的下半集", [[2], []], [await pieces(), await readProgress()]);

  // Hold a manual click and a playback mark separately. A URL rewrite
  // neither cancels a dispatched write nor outranks a later undo.
  await second.goto("about:blank");
  await io.evaluate(async ({ ext, data }) => {
    fixture.progress = [];
    if (ext) await chrome.storage.local.set(data);
    else {
      localStorage.setItem("mockProgress", "[]");
      Object.assign(fixture.store, data);
    }
  }, { ext: isExt, data: {
    "biligumi.bindings": JSON.stringify({ [video]: 101, [other]: 202 }), "biligumi.episodeChange": "",
    "biligumi.collectionMappings": "{}", "biligumi.syncHistory": "{}",
    "biligumi.autoWatchThresholds": JSON.stringify({ 123456: 50 }),
  } });
  const target = url + "?case=tabs";
  const body = html(isExt, video).replaceAll("测试动画 第1集", "测试动画 第2集");
  await page.route(target, route => route.fulfill({ contentType: "text/html; charset=utf-8", body }), { times: 1 });
  await page.goto(target);
  await page.bringToFront();
  await page.locator('.biligumi-episode.current[data-episode-id="1002"]').waitFor();
  const player = page.locator("video");
  await player.evaluate(loadMedia, { seconds: 3, start: 0.1 });
  await page.waitForFunction(() => !document.querySelector("video").seeking);
  await io.evaluate(() => { fixture.holdBatch = true; });
  const firstEpisode = '[data-action="toggle-episode"][data-episode-id="1001"]';
  await page.locator(firstEpisode).click();
  await waitForPatch();
  await io.evaluate(() => {
    fixture.releaseClick = fixture.releaseBatch;
    delete fixture.releaseBatch;
    fixture.holdBatch = true;
  });
  await player.evaluate(el => el.play());
  await waitForPatch();
  await player.evaluate(el => el.pause());
  await page.evaluate(() => {
    history.replaceState({}, "", location.href + "&spm_id_from=concurrent");
    document.body.appendChild(document.createElement("i")).remove();
  });
  await wait(200);
  await io.evaluate(() => {
    fixture.releasePlayback = fixture.releaseBatch;
    fixture.releaseClick();
  });
  const accepted = Date.now() + 5000;
  while (!(await readProgress()).includes(1001) && Date.now() < accepted) await wait(25);
  await second.goto(target);
  await second.bringToFront();
  await second.locator(firstEpisode + ".done").waitFor();
  await second.locator(firstEpisode).click();
  await second.locator(firstEpisode + ":not(.done)").waitFor();
  assert.deepEqual(await readProgress(), []);
  await io.evaluate(() => fixture.releasePlayback());
  await page.bringToFront();
  const latest = '.biligumi-episode.done[data-episode-id="1002"]';
  for (const tab of [page, second]) await tab.locator(latest).waitFor();
  const historyIds = async () => Object.values(await stored("biligumi.syncHistory")).map(row => row.episodeId).sort();
  const saved = Date.now() + 5000;
  while ((await historyIds()).length < 2 && Date.now() < saved) await wait(25);
  log("两笔进度都保留成功历史，两页同时显示中途撤销后的结果", [[1002], [1001, 1002], 0, 0], [
    await readProgress(), await historyIds(), await page.locator(firstEpisode + ".done").count(),
    await second.locator(firstEpisode + ".done").count(),
  ]);

  // The old mark has reached the server. Delete and recreate the collection
  // before its response returns, then queue a genuine rewatch on another tab.
  await io.evaluate(() => { fixture.holdReply = true; });
  await page.locator(firstEpisode).click();
  await waitForGate(io, "releaseReply");
  assert.deepEqual(await readProgress(), [1001, 1002]);
  await switchBV(other, "另一部动画 第1集");
  await page.locator('.biligumi-episode[data-episode-id="2001"]').waitFor();
  await (isExt ? io : second).evaluate(ext => {
    const value = ["101", "peer", 3, 11, "", "deleted", "", "", "", JSON.stringify([["peer:3", 11, 101, Date.now()]])].join("|");
    if (ext) {
      fixture.progress = [];
      return chrome.storage.local.set({ "biligumi.episodeChange": value });
    }
    localStorage.setItem("mockProgress", "[]");
    GM_setValue("biligumi.episodeChange", value);
  }, isExt);
  await second.reload();
  await second.bringToFront();
  await second.locator(firstEpisode + ".current:not(.done)").waitFor();
  const rewatch = second.locator("video");
  await rewatch.evaluate(loadMedia, { seconds: 3, start: 0.1 });
  await second.waitForFunction(() => !document.querySelector("video").seeking);
  await rewatch.evaluate(el => el.play());
  await second.waitForFunction(async () => (await navigator.locks.query()).pending
    .some(lock => lock.name === "biligumi-connector-progress-v1:101:1001"));
  await io.evaluate(() => fixture.releaseReply());
  await second.locator(firstEpisode + ".done").waitFor();
  log("另页重新收藏后观看首集，切走的旧页面不能取消新标记", [1001], await readProgress());

  // Delete and recreate on the actual player tab. The first mark has
  // already settled. Hold the second reply across the next deletion.
  const session = isExt ? io : second;
  const recreate = async pending => {
    await rewatch.evaluate(el => el.pause());
    await second.locator('[data-action="delete-collection"]').click();
    await second.locator('[data-action="confirm-delete-collection"]').click();
    const key = "biligumi.deleteBridge";
    const deadline = Date.now() + 5000;
    let task;
    while (!task && Date.now() < deadline) {
      const raw = await session.evaluate(async ({ ext, key }) =>
        ext ? (await chrome.storage.local.get(key))[key] : GM_getValue(key, ""), { ext: isExt, key });
      if (raw) task = JSON.parse(raw);
      else await wait(30);
    }
    assert.equal(task?.subjectId, 101);
    // Complete the simulated website action. The authenticated GET must
    // now see a 404, and only a real POST can create a new collection.
    await session.evaluate(async ({ ext, key, task }) => {
      fixture.scenario = "creation";
      fixture.collection = null;
      fixture.progress = [];
      const result = JSON.stringify({ ...task, status: "success", processingAt: Date.now(), completedAt: Date.now() });
      if (ext) await chrome.storage.local.set({ [key]: result });
      else {
        localStorage.setItem("mockProgress", "[]");
        GM_setValue(key, result);
      }
    }, { ext: isExt, key, task });
    const collect = second.locator('[data-action="set-collection-type"][data-type="3"]');
    await collect.waitFor();
    if (pending) await session.evaluate(() => fixture.releaseReply());
    await second.bringToFront();
    await collect.click();
    await second.locator(firstEpisode + ":not(.done)").waitFor();
  };
  await recreate(false);
  await session.evaluate(() => { fixture.holdReply = true; });
  await rewatch.evaluate(el => { el.currentTime = 0.1; });
  await second.waitForFunction(() => !document.querySelector("video").seeking);
  await rewatch.evaluate(el => el.play());
  await waitForGate(session, "releaseReply");
  log("同页删除并重新收藏后，从头重播仍可重新标记", [1001], await readProgress());
  await recreate(true);
  // A periodic sample should not inherit the previous watch, even when
  // the delayed PATCH above released its duplicate suppression key.
  await wait(5500);
  log("删除后旧回包不能让暂停的播放器给新收藏标记进度", [[], 0],
    [await readProgress(), await second.locator(firstEpisode + ".done").count()]);
}
(async () => {
  if (phase === "bench") return run(false);
  if (phase === "login") {
    await run(true);
  } else if (phase === "tabs") {
    await run(false);
    // Expose the existing command handler in an isolated copy. No keyboard input on the host.
    const tmp = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "biligumi-qa-"));
    try {
      fs.cpSync(ext, tmp, { recursive: true });
      ext = tmp;
      const bg = path.join(ext, "background.js");
      const src = fs.readFileSync(bg, "utf8");
      assert.match(src, /\}\)\(\);\s*$/);
      fs.writeFileSync(bg, src.replace(/\}\)\(\);\s*$/, "globalThis.testSkip=executeSkipCommand;\n})();"));
      await run(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  } else {
    // npm run test:browser enters here with "all". Each suite gets a fresh
    // profile on both platforms, and can also run by name for diagnosis.
    if (phase === "all") {
      await run(false);
      await run(true);
    }
    for (const regression of phase === "all" ? regressions : [phase]) {
      await run(false, regression);
      await run(true, regression);
    }
  }
  assert.deepEqual(
    results.filter((x) => x.outcome !== "OK"),
    [],
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
