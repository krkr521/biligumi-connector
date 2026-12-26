"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const { extractFunction, runInSandbox, EXTENSION_PATH, USERSCRIPT_PATH, readSource } = require("./_source");

const repoRoot = path.resolve(__dirname, "..");
const backgroundPath = path.join(repoRoot, "extension", "background.js");
const manifestPath = path.join(repoRoot, "extension", "manifest.json");
const backgroundSource = fs.readFileSync(backgroundPath, "utf8");
const contentSource = fs.readFileSync(EXTENSION_PATH, "utf8");

function loadBackgroundApi(overrides = {}) {
  const sandbox = {
    URL,
    chrome: {
      scripting: {
        executeScript: async () => [],
      },
    },
    ...overrides,
  };
  const names = [
    "readBilibiliPublicPageState",
    "collectBilibiliPublicPageState",
    "normalizeBilibiliPublicPageState",
    "normalizeBilibiliStateHref",
    "normalizeNumericId",
    "normalizePublicText",
    "isBilibiliVideoUrl",
  ];
  runInSandbox(
    `${names.map((name) => extractFunction(backgroundSource, name, { async: name === "readBilibiliPublicPageState" })).join("\n")}
globalThis.api = { ${names.join(", ")} };`,
    sandbox,
  );
  return sandbox;
}

test("MAIN-world collector returns only the public page-state allowlist", () => {
  const sandbox = {
    URL,
    location: { href: "https://www.bilibili.com/video/BV1PUBLIC" },
    __INITIAL_STATE__: {
      token: "must-not-leak",
      season_id: 123,
      media_id: 456,
      bvid: "BV1PUBLIC",
      duration: 1440,
      mediaInfo: { title: "番名", season_title: "番名 第二季" },
      epInfo: { id: 789, title: "2", long_title: "第二话", share_copy: "番名 第二话" },
      videoData: {
        bvid: "BV1PUBLIC",
        duration: 1440,
        pages: [{ page: 1, part: "第11话" }],
        owner: { mid: 42, name: "UP 主", secret: "must-not-leak" },
      },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(`${extractFunction(backgroundSource, "collectBilibiliPublicPageState")}
globalThis.collect = collectBilibiliPublicPageState;`, sandbox);
  const result = JSON.parse(JSON.stringify(sandbox.collect()));
  assert.equal(result.href, sandbox.location.href);
  assert.equal(result.identity.seasonId, 123);
  assert.equal(result.titles.seasonTitle, "番名 第二季");
  assert.equal(result.owner.mid, 42);
  assert.equal(result.durationSeconds, 1440);
  assert.equal(result.pageCount, 1);
  assert.equal(result.pageCountInferred, true);
  assert.ok(!JSON.stringify(result).includes("must-not-leak"));
  assert.deepEqual(
    Object.keys(result).sort(),
    ["durationSeconds", "href", "identity", "owner", "pageCount", "pageCountInferred", "schemaVersion", "titles"],
  );
});

test("only the current P and up to two adjacent titles per side cross the extension bridge", () => {
  const bvid = "BV1wnUizLE8M";
  const href = "https://www.bilibili.com/video/" + bvid + "/?from=?p=8&p=4#?p=8";
  const pages = Array.from({ length: 9 }, (_, i) => ({ page: i + 1, part: "(" + (i + 1) + ")", cid: "private" }));
  const location = { href };
  const { api } = loadBackgroundApi({ location, __INITIAL_STATE__: { videoData: { bvid, pages } } });
  const content = runInSandbox(extractFunction(contentSource, "toInitialStateCompat"), { URL });
  const read = () => JSON.parse(JSON.stringify(api.collectBilibiliPublicPageState()));
  const raw = read();
  const expected = { 2: "(2)", 3: "(3)", 4: "(4)", 5: "(5)", 6: "(6)" };
  assert.deepEqual(raw.titles.partTitles, expected);
  assert.ok(!JSON.stringify(raw).includes("private"));
  Object.assign(raw.titles.partTitles, { 1: "extra", 7: "extra", foo: "extra" });
  const snapshot = api.normalizeBilibiliPublicPageState(raw);
  const video = content.toInitialStateCompat(snapshot, href).videoData;
  assert.deepEqual({ ...video.partTitles }, expected);
  assert.equal(video.pages, undefined);
  assert.equal(content.toInitialStateCompat(snapshot, href.replace("p=4", "p=5")).videoData, undefined);
  assert.equal(content.toInitialStateCompat({ ...snapshot, identity: { bvid: "BV1OTHER" } }, href).videoData, undefined);
  for (const partTitles of ["bad shape", ["wrong index"], null]) {
    assert.equal(api.normalizeBilibiliPublicPageState({ ...raw, titles: { partTitles } }).titles.partTitles, undefined);
  }
  pages[1].part = " ";
  pages[2].page = 4;
  pages[4].part = "x".repeat(550);
  assert.deepEqual({ ...api.normalizeBilibiliPublicPageState(read()).titles.partTitles },
    { 4: "(4)", 5: "x".repeat(500), 6: "(6)" });
  for (const invalid of ["10", "4.0", "4e0", "0", "-1"]) {
    location.href = href.replace("p=4", "p=" + invalid);
    assert.equal(read().titles.partTitles, undefined);
    assert.equal(api.normalizeBilibiliPublicPageState({ ...raw, href: location.href }).titles.partTitles, undefined);
  }
  location.href = "https://www.bilibili.com/bangumi/play/ep42";
  assert.equal(read().titles.partTitles, undefined);
});

test("only the matching P can provide its duration before the new player loads", () => {
  const bvid = "BV1wnUizLE8M";
  const location = new URL("https://www.bilibili.com/video/" + bvid + "/?p=2");
  const pages = [{ page: 1, duration: 14400 }, { page: 2, duration: 1440, cid: "private" }];
  const initial = { bvid, videoData: { bvid, videos: 2, duration: 15840, pages } };
  const { api } = loadBackgroundApi({ location, __INITIAL_STATE__: initial });
  const read = () => api.collectBilibiliPublicPageState();
  const raw = read();
  assert.deepEqual({ ...raw.partDuration }, { page: 2, duration: 1440 });
  assert.ok(!JSON.stringify(raw).includes("private"));
  const snapshot = api.normalizeBilibiliPublicPageState(raw);
  const scope = { URL, location, getCurrentPartNoFromUrl: () => 2, getCurrentVideoPartContext: () => null };
  runInSandbox(["toInitialStateCompat", "getLongVideoDurationSeconds"].map(name => extractFunction(contentSource, name)).join("\n"), scope);
  scope.getPageInitialState = () => scope.toInitialStateCompat(snapshot, location.href);
  assert.equal(scope.getPageInitialState().videoData.pages, undefined);
  assert.equal(scope.getLongVideoDurationSeconds(null), 1440);
  assert.equal(scope.getLongVideoDurationSeconds({ duration: 1520 }), 1520);
  scope.getCurrentVideoPartContext = () => ({ partNo: 1, partCount: 2 });
  assert.equal(scope.getLongVideoDurationSeconds(null), 0, "neither the previous P nor the aggregate is a substitute");
  for (const partDuration of [{ page: 1, duration: 14400 }, { page: 2, duration: -1 },
    { page: 2, duration: "1440" }, { page: 2, duration: Infinity }, { page: 2, duration: 700000 }]) {
    assert.equal(api.normalizeBilibiliPublicPageState({ ...raw, partDuration }).partDuration, undefined);
  }
  pages[1].page = 3;
  assert.equal(read().partDuration, undefined);
  pages[1].page = 2;
  pages[1].duration = true;
  assert.equal(read().partDuration, undefined);
  pages[1].duration = 1440;
  initial.bvid = "BV1D4bV6AE8p";
  assert.equal(read().partDuration, undefined);
  location.search = "?p=3";
  assert.equal(api.normalizeBilibiliPublicPageState({ ...raw, href: location.href }).partDuration, undefined);
});

test("the bridge separates the current upload and sibling uploads from internal P titles", () => {
  const bvid = "BV1HXTf64EtJ";
  const location = new URL("https://www.bilibili.com/video/" + bvid + "/?p=3");
  const current = { bvid, title: "神威 第1话", arc: { title: "神威 周更 全12话" }, pages: [{ part: "private" }] };
  const season = { title: "神威", sections: [{ episodes: [
    current, { bvid: "BV1BkNs6EEp8", title: "  神威\n第2话  ", owner: "private" },
    { bvid: "BV1bZNo6tErd", title: "", arc: { title: "神威 第3话" } },
  ] }, { episodes: [
    { bvid: "BV1mtGK6hEYL", title: "神威 第5话 https://example.org/private" },
    { bvid: "BV1iPuK6TEeT", title: "神威 第6话 BV1mtGK6hEYL" },
    { bvid: "BV1mtGK6hEYL", title: "duplicate upload" },
    { bvid: "BV1234567890", title: "神威 第2话" },
    { bvid: bvid.toUpperCase(), title: "duplicate current" },
    { title: "unidentified" }, { bvid: "bad", title: "invalid" }, null,
  ] }] };
  const videoData = { bvid, ugc_season: season, videos: 12, pages: [{}, {}, { page: 3, part: "(3)" }] };
  const initial = { bvid, videoData };
  const { api } = loadBackgroundApi({ location, __INITIAL_STATE__: initial });
  const content = runInSandbox(extractFunction(contentSource, "toInitialStateCompat"), { URL });
  const read = () => JSON.parse(JSON.stringify(api.collectBilibiliPublicPageState()));
  const raw = read();
  const expected = { currentTitle: "神威 第1话", otherTitles: ["神威 第2话", "神威 第3话", "神威 第5话", "神威 第6话"] };
  assert.deepEqual(raw.titles.collectionUploads, expected);
  assert.doesNotMatch(JSON.stringify(raw), /private|BV1BkNs6EEp8|BV1mtGK6hEYL|example\.org/);
  const snapshot = api.normalizeBilibiliPublicPageState(raw);
  const video = content.toInitialStateCompat(snapshot, location.href).videoData;
  assert.deepEqual(JSON.parse(JSON.stringify(video.collectionUploads)), expected);
  assert.deepEqual({ ...video.partTitles }, { 3: "(3)" });
  assert.equal(video.ugc_season.sections, undefined);
  assert.equal(content.toInitialStateCompat(snapshot, location.href.replace(bvid, "BV1BkNs6EEp8")).videoData, undefined);

  initial.bvid = "BV1BkNs6EEp8";
  assert.equal(read().archiveConflict, true);
  assert.equal(read().titles, undefined);
  initial.bvid = bvid;
  location.pathname = "/video/BV1BkNs6EEp8";
  assert.equal(read().titles.collectionUploads, undefined);
  assert.equal(api.normalizeBilibiliPublicPageState({ ...raw, href: location.href }).titles.collectionUploads, undefined);
  location.pathname = "/bangumi/play/ep123";
  assert.equal(read().titles.collectionUploads, undefined);
  location.pathname = "/video/av123";
  assert.equal(read().titles.collectionUploads, undefined);
  videoData.aid = 123;
  assert.deepEqual(read().titles.collectionUploads, expected);
  season.sections = [{ episodes: [{ bvid: "BV1BkNs6EEp8", title: "another upload" }] }];
  assert.equal(read().titles.collectionUploads, undefined, "membership in the outer collection is required");
});

test("both sides of the MAIN bridge bound and whitelist public collection titles", () => {
  const bvid = "BV1HXTf64EtJ";
  const href = "https://www.bilibili.com/video/" + bvid;
  const current = { bvid, title: "x".repeat(300) };
  const others = Array.from({ length: 24 }, (_, i) => ({ bvid: "BV" + String(i).padStart(10, "0"), title: "话" + i }));
  const season = { sections: [{ episodes: [...others, current] }] };
  const { api } = loadBackgroundApi({ location: new URL(href), __INITIAL_STATE__: { videoData: { bvid, ugc_season: season } } });
  const raw = api.collectBilibiliPublicPageState();
  assert.equal(raw.titles.collectionUploads.currentTitle, "x".repeat(240));
  assert.deepEqual(Array.from(raw.titles.collectionUploads.otherTitles), others.slice(0, 12).map(e => e.title));
  const normalize = collectionUploads =>
    api.normalizeBilibiliPublicPageState({ ...raw, titles: { collectionUploads } }).titles.collectionUploads;
  const clean = normalize({ currentTitle: current.title, otherTitles: others.map(e => e.title), private: true });
  assert.deepEqual(JSON.parse(JSON.stringify(clean)), JSON.parse(JSON.stringify(raw.titles.collectionUploads)));
  const extra = normalize({ currentTitle: "正片", otherTitles: [
    { private: true }, null, "正片", "预告", " 预告 ", "BV1BkNs6EEp8", "//example.org/private", "y".repeat(300),
  ] });
  assert.deepEqual(Array.from(extra.otherTitles), ["预告", "y".repeat(240)]);
  for (const invalid of [null, {}, { otherTitles: ["private"] }, { currentTitle: "正片", otherTitles: "bad" }]) {
    assert.equal(normalize(invalid), undefined);
  }
  season.sections = [{ episodes: Array(500).fill(null) }, { episodes: [current] }];
  assert.equal(api.collectBilibiliPublicPageState().titles.collectionUploads, undefined);
});

test("background normalizes IDs, text, duration, and rejects foreign URLs", () => {
  const sandbox = loadBackgroundApi();
  const normalized = sandbox.api.normalizeBilibiliPublicPageState({
    schemaVersion: 99,
    href: "https://www.bilibili.com/bangumi/play/ep123",
    identity: {
      bvid: "BV1VALID",
      seasonId: "123",
      mediaId: "bad",
      episodeId: "456",
    },
    titles: {
      mediaTitle: `  ${"x".repeat(600)}  `,
    },
    owner: {
      mid: "42",
      name: ` ${"u".repeat(150)} `,
    },
    durationSeconds: Infinity,
    token: "must-not-leak",
  });
  assert.equal(normalized.schemaVersion, 1);
  assert.equal(normalized.identity.seasonId, "123");
  assert.equal(normalized.identity.mediaId, "");
  assert.equal(normalized.titles.mediaTitle.length, 500);
  assert.equal(normalized.owner.name.length, 100);
  assert.equal(normalized.durationSeconds, 0);
  assert.ok(!JSON.stringify(normalized).includes("must-not-leak"));
  assert.throws(
    () => sandbox.api.normalizeBilibiliPublicPageState({ href: "https://evil.example/video/BV1BAD" }),
    /Invalid page-state URL/,
  );
});

test("the EP bridge accepts complete prefixed episode IDs without relaxing other IDs", () => {
  const href = "https://www.bilibili.com/bangumi/play/ep222";
  const episode = { epId: "ep222", title: "2", longTitle: "第2集 预告片" };
  const { api } = loadBackgroundApi({
    location: new URL(href), __INITIAL_STATE__: { epInfoV2: episode, season_id: "ep222", media_id: "ep222" },
  });
  const content = runInSandbox(extractFunction(contentSource, "toInitialStateCompat"), { URL });
  for (const id of ["ep222", "EP222", 222, "222", "ep223", "xep222", "ep0222", "ep222x", "ep 222", "ep222 ", "ep", "ep0", "ep123456789012345678901"]) {
    episode.epId = id;
    const snapshot = api.normalizeBilibiliPublicPageState(api.collectBilibiliPublicPageState());
    assert.equal(snapshot.identity.seasonId, "");
    assert.equal(snapshot.identity.mediaId, "");
    const compatible = content.toInitialStateCompat(snapshot, href);
    if (["ep222", "EP222", 222, "222"].includes(id)) {
      assert.equal(compatible.epInfo?.id, "222", id);
      assert.equal(compatible.epInfo.long_title, "第2集 预告片");
    } else {
      assert.equal(compatible.epInfo, undefined, id);
      assert.equal(snapshot.identity.episodeId, id === "ep223" ? "223" : "", id);
    }
  }
});

test("a bounded archive title can confirm an unchanged H1 after a video switch", () => {
  const href = "https://www.bilibili.com/video/BV1PUBLIC";
  const api = loadBackgroundApi({
    location: { href }, __INITIAL_STATE__: { videoData: { bvid: "BV1PUBLIC", title: "x".repeat(600) } },
  }).api;
  const content = { URL };
  runInSandbox(extractFunction(contentSource, "toInitialStateCompat"), content);
  const snapshot = api.normalizeBilibiliPublicPageState(api.collectBilibiliPublicPageState());
  assert.equal(content.toInitialStateCompat(snapshot, href).videoData.title, "x".repeat(500));
});

test("page counts cross the bridge as bounded numbers without exposing the page array", () => {
  const href = "https://www.bilibili.com/video/BV1PUBLIC";
  const api = loadBackgroundApi({
    location: { href },
    __INITIAL_STATE__: { videoData: { bvid: "BV1PUBLIC", videos: 8, pages: [{ page: 1 }] } },
  }).api;
  const content = { URL };
  runInSandbox(extractFunction(contentSource, "toInitialStateCompat"), content);
  const collected = api.collectBilibiliPublicPageState();
  assert.equal(collected.pageCount, 8, "a partial page array does not reduce the declared number of P");
  assert.equal(collected.pageCountInferred, undefined, "the declared count takes precedence");
  assert.equal(Object.hasOwn(collected, "pages"), false);
  const normalized = api.normalizeBilibiliPublicPageState(collected);
  assert.equal(api.normalizeBilibiliPublicPageState({ ...collected, pageCountInferred: "true" }).pageCountInferred, undefined);
  assert.equal(content.toInitialStateCompat(normalized, href).videoData.videos, 8);
  assert.equal(content.toInitialStateCompat(normalized, href).videoData.pageCountInferred, undefined);
  assert.equal(content.toInitialStateCompat({ ...normalized, pageCountInferred: true }, href).videoData.pageCountInferred, true);
  for (const invalid of [501, 2.5, Infinity, "invalid"]) {
    const state = loadBackgroundApi({
      location: { href }, __INITIAL_STATE__: { videoData: { videos: invalid, pages: [{}, {}] } },
    }).api;
    assert.equal(state.collectBilibiliPublicPageState().pageCount, 2, "keep a usable page count");
  }
  for (const count of [0, -1, 1.5, 501, Infinity, "invalid", undefined]) {
    const snapshot = { ...collected, pageCount: count };
    assert.equal(api.normalizeBilibiliPublicPageState(snapshot).pageCount, 0, `background rejects ${count}`);
    assert.equal(content.toInitialStateCompat(snapshot, href).videoData.videos, 0, `content rejects ${count}`);
  }
  assert.equal(content.toInitialStateCompat({ ...normalized, identity: { bvid: "BV1STALE" } }, href).videoData, undefined,
    "a stale BV's page count must not suppress the current video's multi-P list");
});

test("userscript ignores a conflicting page identity while preserving matching or unlabelled metadata", () => {
  const location = new URL("https://www.bilibili.com/video/BV1CURRENT");
  const initial = { bvid: "BV1CURRENT", media_info: { seasonId: 123, mediaId: 456 }, ep_info: { ep_id: 789 } };
  const scope = { location, window: { __INITIAL_STATE__: initial } };
  runInSandbox(extractFunction(readSource(USERSCRIPT_PATH), "getPageInitialState"), scope);
  for (const [current, next] of [
    ["/video/BV1CURRENT", "/video/BV1NEW"],
    ["/bangumi/play/ep789", "/bangumi/play/ep790"],
    ["/bangumi/play/ss123", "/bangumi/play/ss124"],
    ["/bangumi/play/md456", "/bangumi/play/md457"],
  ]) {
    location.pathname = current;
    assert.equal(scope.getPageInitialState(), initial, current);
    location.pathname = next;
    assert.equal(Object.keys(scope.getPageInitialState()).length, 0, next);
  }
  location.pathname = "/bangumi/play/ep790";
  delete initial.ep_info;
  assert.equal(scope.getPageInitialState(), initial);
});

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  test(label + ": mixed BV metadata cannot supply titles, owner, duration or a part count", () => {
    const source = readSource(file);
    const bvid = "BV1wnUizLE8M";
    const location = new URL("https://www.bilibili.com/video/" + bvid + "/?p=1");
    const videoData = { bvid, aid: 123, videos: 1, duration: 12600, owner: { mid: 420 },
      pages: [{ page: 1, part: "第1话", duration: 12200 }], ugc_season: { title: "前一季" } };
    const initial = { bvid: "BV1D4bV6AE8p", videoData };
    const scope = { URL, location, window: { __INITIAL_STATE__: initial },
      getCurrentPartNoFromUrl: () => 1, getCurrentVideoPartContext: () => null };
    if (file === EXTENSION_PATH) {
      const background = loadBackgroundApi({ location, __INITIAL_STATE__: initial }).api;
      runInSandbox(extractFunction(source, "toInitialStateCompat"), scope);
      scope.getBridgedInitialState = () => scope.toInitialStateCompat(
        background.normalizeBilibiliPublicPageState(background.collectBilibiliPublicPageState()));
    }
    runInSandbox(["getPageInitialState", "getLongVideoDurationSeconds", "getArchivePartCount", "getAiPagePartTitle"]
      .map(name => extractFunction(source, name)).join("\n"), scope);
    for (const path of ["/video/" + bvid, "/video/av123"]) {
      location.pathname = path;
      for (const count of [1, 6]) {
        videoData.videos = count;
        assert.equal(scope.getPageInitialState().archiveConflict, true);
        assert.equal(scope.getPageInitialState().videoData, undefined);
        assert.equal(scope.getArchivePartCount(bvid.toUpperCase()), 0);
        assert.equal(scope.getAiPagePartTitle(bvid.toUpperCase(), 1), "");
        assert.equal(scope.getLongVideoDurationSeconds(null), 0);
        assert.equal(scope.getLongVideoDurationSeconds({ duration: 1440 }), 1440);
      }
    }
    location.pathname = "/video/" + bvid;
    for (const root of [undefined, bvid.toLowerCase(), bvid]) {
      initial.bvid = root;
      assert.equal(scope.getArchivePartCount(bvid.toUpperCase()), 6);
      assert.equal(scope.getAiPagePartTitle(bvid.toUpperCase(), 1), "第1话");
      assert.equal(scope.getLongVideoDurationSeconds(null), 12200);
    }
  });

  test(label + ": a legacy AV navigation rejects the old owner and duration without requiring an aid", () => {
    const source = readSource(file);
    const location = new URL("https://www.bilibili.com/video/av0001001/?p=1");
    const initial = { videoData: { aid: 1001, bvid: "BV1VALID", owner: { mid: 42 }, duration: 7200 } };
    const scope = {
      URL, location, window: { __INITIAL_STATE__: initial },
      getCurrentPartNoFromUrl: () => 1, getCurrentVideoPartContext: () => null,
    };
    const background = loadBackgroundApi({ location, __INITIAL_STATE__: initial }).api;
    if (file === EXTENSION_PATH) {
      runInSandbox(extractFunction(source, "toInitialStateCompat"), scope);
      scope.getBridgedInitialState = () => {
        const snapshot = background.collectBilibiliPublicPageState();
        assert.equal(snapshot.identity?.aid, undefined, "keep the MAIN-world allowlist unchanged");
        return scope.toInitialStateCompat(background.normalizeBilibiliPublicPageState(snapshot));
      };
    }
    runInSandbox(["getPageInitialState", "getLongVideoDurationSeconds"]
      .map(name => extractFunction(source, name)).join("\n"), scope);
    assert.equal(scope.getLongVideoDurationSeconds(null), 7200);
    location.pathname = "/video/av0001002";
    assert.equal(scope.getLongVideoDurationSeconds(null), 0);
    assert.equal(scope.getPageInitialState().videoData?.owner?.mid, undefined);
    initial.videoData.aid = "0001002";
    assert.equal(scope.getLongVideoDurationSeconds(null), 7200);
    delete initial.videoData.aid;
    assert.equal(scope.getLongVideoDurationSeconds(null), 7200);
    initial.aid = 1001;
    assert.equal(scope.getLongVideoDurationSeconds(null), 0);
  });
}

test("the MAIN-world bridge cannot certify an AV part using conflicting archive metadata", () => {
  const location = new URL("https://www.bilibili.com/video/av123?p=2");
  const initial = { aid: "av000123", bvid: "BV1VALID", videoData: { aid: 123, bvid: "BV1Valid", videos: 2, pages: [{}] } };
  const { api } = loadBackgroundApi({ location, __INITIAL_STATE__: initial });
  const verified = () => api.collectBilibiliPublicPageState().identity?.avMatched === true;
  assert.equal(verified(), true, "partial page arrays are allowed");
  initial.aid = 124;
  assert.equal(verified(), false, "different root aid");
  initial.aid = 123;
  initial.bvid = "BV1PREVIOUS";
  assert.equal(verified(), false, "different root BV");
  initial.bvid = "BV1VALID";
  initial.videoData.pages = [{}, {}, {}];
  assert.equal(verified(), false, "more pages than declared");
});

test("page-state read is fixed to the validated top-level sender tab and MAIN world", async () => {
  let execution = null;
  const sandbox = loadBackgroundApi({
    chrome: {
      scripting: {
        executeScript: async (options) => {
          execution = options;
          return [{
            result: {
              schemaVersion: 1,
              href: "https://www.bilibili.com/video/BV1VALID",
              identity: { bvid: "BV1VALID" },
            },
          }];
        },
      },
    },
  });
  const sender = {
    frameId: 0,
    url: "https://www.bilibili.com/video/BV1VALID",
    tab: { id: 17, url: "https://www.bilibili.com/video/BV1VALID" },
  };
  const result = await sandbox.api.readBilibiliPublicPageState(sender);
  assert.equal(result.identity.bvid, "BV1VALID");
  assert.deepEqual(JSON.parse(JSON.stringify(execution.target)), { tabId: 17, frameIds: [0] });
  assert.equal(execution.world, "MAIN");
  assert.equal(execution.func.name, "collectBilibiliPublicPageState");

  await assert.rejects(
    sandbox.api.readBilibiliPublicPageState({ ...sender, frameId: 1 }),
    /Blocked page-state sender/,
  );
  await assert.rejects(
    sandbox.api.readBilibiliPublicPageState({ ...sender, url: "http://www.bilibili.com/video/BV1VALID" }),
    /Blocked page-state sender/,
  );
  await assert.rejects(
    sandbox.api.readBilibiliPublicPageState({ ...sender, url: "https://bgm.tv/subject/1" }),
    /Blocked page-state sender/,
  );
});

test("isolated content consumes the bridge snapshot instead of page globals", () => {
  assert.doesNotMatch(contentSource, /(?:window|globalThis)\.__INITIAL_STATE__/);
  const sandbox = { URL, location: { href: "https://www.bilibili.com/video/BV1VALID" } };
  runInSandbox(
    `${extractFunction(contentSource, "toInitialStateCompat")}
globalThis.convert = toInitialStateCompat;`,
    sandbox,
  );
  const compat = sandbox.convert({
    schemaVersion: 1,
    href: sandbox.location.href,
    identity: { bvid: "BV1VALID", seasonId: "12", mediaId: "34", episodeId: "56" },
    titles: { mediaTitle: "番名", seasonTitle: "番名 第二季", episodeLongTitle: "第二话" },
    owner: { mid: "42", name: "UP 主" },
    durationSeconds: 1440,
    pageCount: 1,
  });
  assert.equal(compat.mediaInfo.season_id, "12");
  assert.equal(compat.videoData.bvid, "BV1VALID");
  assert.equal(compat.videoData.owner.mid, "42");
  assert.equal(compat.epInfo.long_title, "第二话");
  assert.equal(compat.videoData.duration, 1440);
  assert.equal(compat.videoData.videos, 1, "single-P evidence reaches the isolated content script");
  assert.deepEqual(
    JSON.parse(JSON.stringify(sandbox.convert({ schemaVersion: 1, href: "https://www.bilibili.com/video/BV1STALE" }))),
    {},
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(sandbox.convert({
      schemaVersion: 1,
      href: sandbox.location.href,
      identity: { bvid: "BV1OLD" },
    }))),
    {},
    "a current href carrying an old SPA identity must fail closed",
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(sandbox.convert({
      schemaVersion: 1,
      href: "https://www.bilibili.com/bangumi/play/ep123",
      identity: { episodeId: "122" },
    }, "https://www.bilibili.com/bangumi/play/ep123"))),
    {},
    "an EP route carrying the previous episode identity must fail closed",
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(sandbox.convert({
      schemaVersion: 1,
      href: "https://www.bilibili.com/bangumi/play/ss456",
      identity: { seasonId: "455" },
    }, "https://www.bilibili.com/bangumi/play/ss456"))),
    {},
    "a season route carrying the previous season identity must fail closed",
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(sandbox.convert({
      schemaVersion: 1,
      href: "https://www.bilibili.com/bangumi/play/md789",
      identity: { mediaId: "788" },
    }, "https://www.bilibili.com/bangumi/play/md789"))),
    {},
    "a media route carrying the previous media identity must fail closed",
  );
});

function createBridge() {
  const timers = new Map(), callbacks = [], listeners = new Set();
  const sandbox = {
    URL, location: { hostname: "www.bilibili.com", href: "https://www.bilibili.com/video/BV1FIRST" },
    document: {
      querySelectorAll: () => [],
      addEventListener(type, fn) { if (type === "visibilitychange") listeners.add(fn); },
      removeEventListener(type, fn) { if (type === "visibilitychange") listeners.delete(fn); },
    },
    window: {
      setTimeout(callback, ms) { timers.set(ms, callback); return ms; },
      clearTimeout(ms) { timers.delete(ms); },
    },
    chrome: { runtime: {
      id: "test-extension",
      sendMessage(_message, callback) { callbacks.push(callback); },
    } },
    PAGE_STATE_MESSAGE: "biligumi-read-page-state-v1",
    bridgedInitialState: {}, bridgedInitialStateHref: "", bridgedInitialStateRequestSeq: 0,
    cancelBridgedInitialState: null,
  };
  const api = runInSandbox([
    "refreshBridgedInitialStateWithRetry", "invalidateBridgedInitialState",
    "getBridgedInitialState", "toInitialStateCompat", "isExtensionRuntimeAvailable",
  ].map(name => extractFunction(contentSource, name)).join("\n"), sandbox);
  const reply = (bvid, title = "current") => ({
    ok: true, state: { schemaVersion: 1, href: api.location.href, identity: { bvid }, titles: { mediaTitle: title }, pageCount: 1 },
  });
  return { api, timers, callbacks, reply, listeners };
}

test("an explicit archive conflict evicts the same URL's cache and leaves later retries active", async () => {
  for (const end of ["complete", "unavailable", "timeout"]) {
    const { api, timers, callbacks, reply } = createBridge();
    const first = api.refreshBridgedInitialStateWithRetry([0]);
    callbacks.shift()(reply("BV1FIRST", "过期标题"));
    assert.equal((await first).mediaInfo.title, "过期标题");
    const next = api.refreshBridgedInitialStateWithRetry();
    const old = callbacks.shift();
    timers.get(350)();
    callbacks.shift()({ ok: true, state: { schemaVersion: 1, href: api.location.href, archiveConflict: true } });
    assert.equal(api.getBridgedInitialState().archiveConflict, true);
    old(reply("BV1FIRST", "迟到的旧数据"));
    timers.get(900)();
    if (end === "timeout") timers.get(2500)();
    else callbacks.shift()(end === "complete" ? reply("BV1FIRST", "恢复") : undefined);
    const latest = await next;
    assert.equal(latest, api.getBridgedInitialState());
    assert.equal(latest.mediaInfo?.title, end === "complete" ? "恢复" : undefined);
    if (end !== "complete") {
      assert.equal(latest.archiveConflict, true);
      // A page-world update alone need not dispatch playing or change the DOM.
      callbacks.length = 0;
      timers.get(3000)();
      assert.equal(callbacks.length, 1);
      callbacks.shift()(reply("BV1FIRST", "继续播放"));
      assert.equal(api.getBridgedInitialState().mediaInfo.title, "继续播放");
    }
    assert.equal(timers.size, 0);
  }
});

test("an earlier complete reply cannot shrink newer evidence of multiple parts on the same page", async () => {
  const { api, timers, callbacks, reply } = createBridge();
  const loading = api.refreshBridgedInitialStateWithRetry();
  const earlier = callbacks.shift();
  timers.get(350)();
  const later = reply("BV1FIRST", "新目录");
  Object.assign(later.state, { pageCount: 4, pageCountInferred: true });
  later.state.titles.partTitles = { 1: "第1话", 2: "第2话", 3: "第3话", 4: "第4话" };
  callbacks.shift()(later);
  earlier(reply("BV1FIRST", "旧的单集资料"));
  timers.get(900)?.();
  callbacks.shift()?.({ ok: false });
  const snapshot = await loading;
  assert.equal(snapshot.videoData.videos, 4);
  assert.equal(snapshot.mediaInfo.title, "新目录");
  assert.equal(snapshot.videoData.partTitles[1], "第1话");
  assert.equal(timers.size, 0);
});

test("a slow archive reply remains usable after newer empty or mismatched reads", async () => {
  const { api, timers, callbacks, reply } = createBridge();
  const loading = api.refreshBridgedInitialStateWithRetry();
  const earlier = callbacks.shift();
  timers.get(350)();
  callbacks.shift()({ ok: false });
  timers.get(900)();
  callbacks.shift()(reply("BV1OTHER"));
  earlier(reply("BV1FIRST", "本页唯一可用资料"));
  assert.equal((await loading).mediaInfo.title, "本页唯一可用资料");
  assert.equal(timers.size, 0);
});

test("a delayed archive read retires with its original navigation", async () => {
  const { api, timers, callbacks, reply } = createBridge();
  const read = api.refreshBridgedInitialStateWithRetry([0]);
  callbacks.shift()({ ok: true, state: { schemaVersion: 1, href: api.location.href, archiveConflict: true } });
  assert.equal((await read).archiveConflict, true);
  const stale = timers.get(3000);
  api.invalidateBridgedInitialState();
  assert.equal(timers.size, 0);
  const fresh = api.refreshBridgedInitialStateWithRetry([0]);
  callbacks.shift()(reply("BV1FIRST", "重返同页"));
  await fresh;
  stale();
  assert.equal(callbacks.length, 0);
  assert.equal(api.getBridgedInitialState().mediaInfo.title, "重返同页");
});

test("persistent archive conflicts back off, pause while hidden and stop on recovery", async () => {
  const { api, timers, callbacks, listeners, reply } = createBridge();
  const mixed = () => callbacks.shift()({ ok: true, state: { schemaVersion: 1, href: api.location.href, archiveConflict: true } });
  const initial = api.refreshBridgedInitialStateWithRetry([0]);
  mixed();
  await initial;
  for (const delay of [3000, 6000, 12000, 24000, 30000, 30000]) {
    assert.deepEqual([...timers.keys()], [delay]);
    assert.equal(listeners.size, 1);
    timers.get(delay)();
    assert.equal(listeners.size, 0);
    assert.equal(callbacks.length, 1);
    mixed();
  }
  const [visibility] = listeners;
  const stale = timers.get(30000);
  api.document.hidden = true;
  visibility();
  stale();
  assert.equal(timers.size, 0);
  assert.equal(callbacks.length, 0);
  api.document.hidden = false;
  visibility();
  stale();
  assert.equal(callbacks.length, 1);
  callbacks.shift()(reply("BV1FIRST", "恢复"));
  assert.equal(api.getBridgedInitialState().mediaInfo.title, "恢复");
  assert.equal(listeners.size, 0);
  assert.equal(timers.size, 0);
});

test("a hidden archive conflict cannot restart after navigation or runtime shutdown", async () => {
  for (const end of ["navigate", "shutdown", "normal"]) {
    const { api, timers, callbacks, listeners, reply } = createBridge();
    api.document.hidden = true;
    const read = api.refreshBridgedInitialStateWithRetry([0]);
    callbacks.shift()(end === "normal" ? reply("BV1FIRST") :
      { ok: true, state: { schemaVersion: 1, href: api.location.href, archiveConflict: true } });
    await read;
    assert.equal(timers.size, 0);
    assert.equal(listeners.size, end === "normal" ? 0 : 1);
    const [resume] = listeners;
    if (end === "navigate") api.invalidateBridgedInitialState();
    if (end === "shutdown") api.chrome.runtime.id = "";
    api.document.hidden = false;
    resume?.();
    assert.equal(callbacks.length, 0);
    assert.equal(listeners.size, 0);
    assert.equal(timers.size, 0);
  }
});

test("a fresh EP read sees late preview labels without replacing the route snapshot", async () => {
  const { api, timers, callbacks } = createBridge();
  api.location.href = "https://www.bilibili.com/bangumi/play/ep222";
  runInSandbox(extractFunction(contentSource, "getPageInitialState"), api);
  const reply = (title) => ({ ok: true, state: {
    schemaVersion: 1, href: api.location.href, identity: { episodeId: "222" },
    titles: { episodeTitle: "2", episodeLongTitle: title },
  } });
  const loading = api.refreshBridgedInitialStateWithRetry();
  callbacks.shift()(reply(""));
  await loading;
  const previous = api.getPageInitialState();
  const reading = api.getPageInitialState({ fresh: true });
  assert.equal(callbacks.length, 1);
  assert.deepEqual([...timers.keys()], [2500]);
  callbacks.shift()(reply("第2集 预告片"));
  assert.equal((await reading).epInfo.long_title, "第2集 预告片");
  assert.equal(api.getPageInitialState(), previous);
  assert.equal(previous.epInfo.long_title, "");
  assert.equal(timers.size, 0);
});

test("an EP check cannot cancel a navigation, publish after timeout, or bless an unavailable read", async () => {
  for (const action of ["route", "timeout", "failure"]) {
    const { api, timers, callbacks } = createBridge();
    api.location.href = "https://www.bilibili.com/bangumi/play/ep222";
    runInSandbox(extractFunction(contentSource, "getPageInitialState"), api);
    const reply = { ok: true, state: {
      schemaVersion: 1, href: api.location.href, identity: { episodeId: "222" },
      titles: { episodeTitle: "2" },
    } };
    const loading = api.refreshBridgedInitialStateWithRetry([0], 2100);
    const pending = api.getPageInitialState({ fresh: true });
    assert.equal(callbacks.length, 2);
    callbacks[0](reply);
    assert.equal((await loading).epInfo.title, "2");
    if (action === "route") api.invalidateBridgedInitialState();
    if (action === "timeout") timers.get(2500)();
    callbacks[1](action === "failure" ? { ok: false } : reply);
    assert.equal(await pending, null, action);
    assert.equal(api.getPageInitialState().epInfo?.title, action === "route" ? undefined : "2");
    assert.equal(timers.size, 0);
  }
});

test("bootstrap re-reads an EP after URL cleanup or navigation before installing route observers", async () => {
  for (const current of ["123", "124"]) {
    const { api, timers, callbacks } = createBridge();
    const starts = [];
    let now = 0;
    Object.assign(api, {
      performance: { now: () => now },
      preloadChromeStorage: (_keys, done) => done(true),
      bindStorageMirrorUpdates() {},
      runUserscriptConnector() { starts.push(api.getStableBiliSubjectKey()); },
      document: { querySelector: () => null, querySelectorAll: () => [] },
      getPathToken: () => "", stripBiliPrefix: value => value,
    });
    runInSandbox([
      "bootstrapConnector", "preloadBridgedInitialState", "getPageInitialState", "getInitialBangumiIds", "getStableBiliSubjectKey",
      "getOfficialBangumiMediaIdFromDom", "isOfficialBangumiPage",
    ].map(name => extractFunction(contentSource, name, { async: name === "preloadBridgedInitialState" })).join("\n"), api);
    const reply = (episodeId, seasonId) => ({
      ok: true, state: { schemaVersion: 1, href: api.location.href, identity: { episodeId, seasonId } },
    });
    api.location.href = "https://www.bilibili.com/bangumi/play/ep123?spm_id_from=333";
    api.location.pathname = "/bangumi/play/ep123";
    api.bootstrapConnector();
    const old = reply("123", "1111");
    api.location.pathname = "/bangumi/play/ep" + current;
    api.location.href = "https://www.bilibili.com" + api.location.pathname;
    now = 200;
    callbacks[0](old);
    await new Promise(setImmediate);
    assert.deepEqual(starts, []);
    assert.equal(callbacks.length, 2);
    assert.ok(timers.has(2300), "navigation must not extend the original startup deadline");
    if (current === "124") {
      callbacks[1](reply("123", "1111"));
      timers.get(350)();
    }
    callbacks.at(-1)(reply(current, "6789"));
    await new Promise(setImmediate);
    assert.deepEqual(starts, ["bili:ss6789"]);
    assert.equal(timers.size, 0);
  }
});

test("continuous bootstrap navigation stops at the shared deadline", async () => {
  const { api, timers, callbacks } = createBridge();
  let now = 0;
  api.performance = { now: () => now };
  runInSandbox(extractFunction(contentSource, "preloadBridgedInitialState", { async: true }), api);
  const loaded = api.preloadBridgedInitialState();
  api.location.href += "?changed";
  now = 2500;
  timers.get(2500)();
  await loaded;
  assert.equal(callbacks.length, 1);
  assert.equal(timers.size, 0);
});

test("route invalidation settles the old bridge, cancels its timers and ignores late replies", async () => {
  const { api, timers, callbacks, reply } = createBridge();
  const first = api.refreshBridgedInitialStateWithRetry();
  const old = reply("BV1FIRST");
  assert.equal(timers.size, 3);
  api.location.href = "https://www.bilibili.com/video/BV1SECOND";
  api.invalidateBridgedInitialState();
  assert.equal(timers.size, 0);
  assert.deepEqual(Object.keys(await first), []);
  const second = api.refreshBridgedInitialStateWithRetry();
  callbacks[0](old);
  assert.equal(timers.size, 3, "a late callback cannot cancel the new route's requests");
  assert.deepEqual(Object.keys(api.getBridgedInitialState()), []);
  callbacks[1](reply("BV1SECOND"));
  await second;
  assert.equal(api.getBridgedInitialState().videoData.bvid, "BV1SECOND");
  assert.equal(timers.size, 0);
});

test("legacy AV pages keep retrying empty bridge responses until useful data arrives", async () => {
  const { api, timers, callbacks } = createBridge();
  const href = api.location.href = "https://www.bilibili.com/video/av123";
  const request = api.refreshBridgedInitialStateWithRetry();
  const empty = loadBackgroundApi().api.normalizeBilibiliPublicPageState({ href });
  callbacks[0]({ ok: true, state: empty });
  timers.get(350)();
  callbacks[1]({ ok: true, state: empty });
  timers.get(900)();
  callbacks[2]({ ok: true, state: { ...empty, owner: { mid: "42" } } });
  assert.equal((await request).owner.mid, "42");
  assert.equal(timers.size, 0);
});

test("an incomplete video bridge keeps its scheduled reads until the selected archive is ready", async () => {
  for (const [route, missing, link, child, count = 2] of [
    ["av000123?p=2", "aid"], ["av123?p=2", "bvid"], ["av123", "aid"],
    ["av123?p=2", "videos"], ["av123", "videos"], ["BV1FIRST", "videos"],
    ["av123?p=02", "partial pages"], ["BV1FIRST?p=2", "partial pages"],
    ["av123", "partial pages"], ["BV1FIRST?p=1", "partial pages"],
    ["av123?p=2", "partial pages", undefined, false, 3], ["BV1FIRST", "partial pages", undefined, false, 3],
    ["av123", "stale count", "/video/BV1First/?p=2"],
    ["BV1FIRST", "stale count", "/video/BV1FIRST?from=link&p=2", true],
    ["av123", "partial pages", "/video/BV1First/?p=3", true, 3],
    ["BV1FIRST", "partial pages", "/video/BV1FIRST?p=3", false, 3],
  ]) {
    const { api, callbacks, timers } = createBridge();
    const location = api.location = new URL("https://www.bilibili.com/video/" + route);
    api.document.querySelectorAll = selector =>
      link && selector.includes("href") && (!child || selector.includes("a:only-child")) ? [{ getAttribute: () => link }] : [];
    const videoData = { aid: 123, bvid: "BV1FIRST", videos: count, title: "测试动画 第1集" };
    const initial = { videoData: { ...videoData } };
    const background = loadBackgroundApi({ location, __INITIAL_STATE__: initial }).api;
    const respond = index => callbacks[index]({
      ok: true, state: background.normalizeBilibiliPublicPageState(background.collectBilibiliPublicPageState()),
    });
    const request = api.refreshBridgedInitialStateWithRetry();
    if (missing === "partial pages") initial.videoData = { ...videoData, videos: undefined, pages: Array(count - 1).fill({}) };
    else if (missing === "stale count") initial.videoData.videos = count - 1;
    else delete initial.videoData[missing];
    respond(0);
    assert.ok(timers.has(350), route + " " + missing);
    timers.get(350)();
    respond(1);
    assert.ok(timers.has(900));
    initial.videoData = videoData;
    timers.get(900)();
    respond(2);
    const result = (await request).videoData;
    assert.equal(result.videos, count);
    assert.equal(result.bvid, "BV1FIRST");
    if (route.startsWith("av")) assert.equal(result.aid, "123");
    assert.equal(timers.size, 0);
  }
});

test("a pages-only archive keeps its bounded count if the declared total never arrives", async () => {
  const { api, callbacks, timers } = createBridge();
  const location = api.location = new URL("https://www.bilibili.com/video/BV1FIRST");
  const initial = { videoData: { bvid: "BV1FIRST", pages: [{ page: 1 }, { page: 2 }] } };
  const worker = loadBackgroundApi({ location, __INITIAL_STATE__: initial }).api;
  const state = worker.normalizeBilibiliPublicPageState(worker.collectBilibiliPublicPageState());
  const request = api.refreshBridgedInitialStateWithRetry();
  callbacks[0]({ ok: true, state });
  for (const delay of [350, 900]) {
    assert.ok(timers.has(delay));
    timers.get(delay)();
    callbacks.at(-1)({ ok: true, state });
  }
  assert.equal((await request).videoData.videos, 2);
  assert.equal(callbacks.length, 3);
  assert.equal(timers.size, 0);
});

test("only same-route partial video data can survive failed reads and the deadline", async () => {
  for (const end of ["failed", "timeout", "navigation"]) {
    const { api, callbacks, timers, reply } = createBridge();
    api.location.href = "https://www.bilibili.com/video/av123?p=2";
    const partial = reply("BV1FIRST");
    Object.assign(partial.state, { pageCount: 2, owner: { mid: "42" } });
    const request = api.refreshBridgedInitialStateWithRetry();
    callbacks[0](partial);
    assert.ok(timers.has(350));
    timers.get(350)();
    if (end === "navigation") {
      api.location.href = "https://www.bilibili.com/video/av124?p=2";
      api.invalidateBridgedInitialState();
    } else if (end === "timeout") timers.get(2500)();
    else {
      callbacks[1]({ ok: false });
      timers.get(900)();
      callbacks[2]({ ok: false });
    }
    const value = await request;
    if (end !== "failed") callbacks[1](reply("BV1LATE"));
    assert.equal(value.owner?.mid, end === "navigation" ? undefined : "42");
    assert.equal(api.getBridgedInitialState().owner?.mid, value.owner?.mid);
    assert.equal(timers.size, 0);
  }
});

function partNode(attrs, parentElement = null, className = "page-item") {
  return {
    parentElement, children: [], classList: { contains: name => name === className },
    getAttribute: name => attrs[name] || null,
    querySelectorAll(selector) {
      assert.equal(selector, ".page-item");
      return this.children.flatMap(child => child.classList.contains("page-item") ? [child] : child.querySelectorAll(selector));
    },
    closest(selector) {
      assert.equal(selector, ".page-list");
      return this.classList.contains("page-list") ? this : this.parentElement?.closest(selector);
    },
  };
}

test("only this archive's dedicated part rows or relative P link contradict a declared count", async () => {
  for (const route of ["BV1FIRST", "av123"]) {
    for (const kind of ["rows", "relative", "child"]) {
      for (const owner of ["BV1First", "BV1OTHER", ""]) {
        const { api, callbacks, timers, reply } = createBridge();
        api.location.href = "https://www.bilibili.com/video/" + route;
        const list = partNode({}, partNode({ "data-key": owner }));
        list.children = [partNode({}, list), partNode({}, list)];
        const relative = kind === "child"
          ? partNode({ href: "?p=2" }, partNode({ "data-key": owner }))
          : partNode({ "data-bvid": owner, href: "?from=sidebar&p=02" });
        api.document.querySelectorAll = selector => selector === ".multi-p .page-list"
          ? (kind === "rows" ? [list] : [])
          : (kind !== "rows" && (kind !== "child" || selector.includes("a:only-child")) ? [relative] : []);
        const request = api.refreshBridgedInitialStateWithRetry();
        const current = reply("BV1FIRST");
        if (route.startsWith("av")) current.state.identity.avMatched = true;
        callbacks[0](current);
        if (owner === "BV1First") {
          assert.ok(timers.has(350), route + " " + kind);
          timers.get(350)();
          callbacks[1]({ ok: true, state: { ...current.state, pageCount: 2 } });
        }
        assert.equal(timers.size, 0, "foreign and unowned menus cannot delay a complete snapshot");
        assert.equal((await request).videoData.videos, owner === "BV1First" ? 2 : 1);
      }
    }
  }
});

test("a loading element or a recycled row cannot hide extra parts for the current archive", async () => {
  for (const route of ["BV1FIRST", "av123"]) {
    for (const count of [1, 2]) {
      for (const kind of ["loading", "recycled", "exact", "foreign"]) {
        const { api, callbacks, timers, reply } = createBridge();
        api.location.href = "https://www.bilibili.com/video/" + route;
        const list = partNode({}, partNode({ "data-key": kind === "foreign" ? "BV1OTHER" : "BV1FIRST" }));
        const total = kind === "loading" || kind === "recycled" ? count + 1 : count;
        list.children = Array.from({ length: total }, () => partNode({}, list));
        if (kind === "loading") list.children.unshift(partNode({}, list, "loading"));
        else list.children.push(partNode({ "data-bvid": "BV1OTHER" }, list));
        api.document.querySelectorAll = selector => selector === ".multi-p .page-list" ? [list] : [];
        const request = api.refreshBridgedInitialStateWithRetry();
        const current = reply("BV1FIRST");
        current.state.pageCount = count;
        if (route.startsWith("av")) current.state.identity.avMatched = true;
        callbacks[0](current);
        if (total > count) {
          assert.ok(timers.has(350), route + " " + kind);
          if (kind === "recycled") list.children.pop();
          timers.get(350)();
          callbacks[1]({ ok: true, state: { ...current.state, pageCount: total } });
        }
        assert.equal(timers.size, 0, "only this archive's own P rows count toward the total");
        assert.equal((await request).videoData.videos, total);
      }
    }
  }
});

test("a sidebar wrapper cannot hide a larger part count or merge separate menus", async () => {
  for (const route of ["BV1FIRST", "av123"]) {
    for (const nested of [false, true]) {
      const { api, callbacks, timers, reply } = createBridge();
      api.location.href = "https://www.bilibili.com/video/" + route;
      const list = partNode({ "data-bvid": "BV1FIRST" }, null, "page-list");
      const wrapper = partNode({}, list, nested ? "page-list" : "list-items");
      list.children = [wrapper];
      wrapper.children = [partNode({}, wrapper)];
      if (nested) list.children.push(partNode({}, list));
      else wrapper.children.push(partNode({}, wrapper));
      api.document.querySelectorAll = selector => selector === ".multi-p .page-list" ? (nested ? [list, wrapper] : [list]) : [];
      const request = api.refreshBridgedInitialStateWithRetry();
      const current = reply("BV1FIRST");
      if (route.startsWith("av")) current.state.identity.avMatched = true;
      callbacks[0](current);
      assert.equal(timers.has(350), !nested);
      if (!nested) {
        timers.get(350)();
        callbacks[1]({ ok: true, state: { ...current.state, pageCount: 2 } });
      }
      assert.equal((await request).videoData.videos, nested ? 1 : 2);
      assert.equal(timers.size, 0);
    }
  }
});

test("a large unowned part list checks shared ancestors once", async () => {
  const { api, callbacks, timers, reply } = createBridge();
  const parent = partNode({});
  const list = partNode({}, parent);
  list.children = Array.from({ length: 500 }, () => partNode({}, list));
  let reads = 0;
  parent.getAttribute = list.getAttribute = () => { reads++; return null; };
  api.document.querySelectorAll = selector => selector === ".multi-p .page-list" ? [list] : [];
  const request = api.refreshBridgedInitialStateWithRetry();
  callbacks[0](reply("BV1FIRST"));
  assert.equal(timers.size, 0);
  assert.equal((await request).videoData.videos, 1);
  assert.ok(reads <= 6, "only three attributes on each of two ancestors, got " + reads);
});

test("complete video snapshots do not wait for in-range or foreign part links", async () => {
  for (const [route, count] of [["av123", 1], ["BV1FIRST?p=1", 1], ["av123?p=2", 2], ["BV1FIRST", 2]]) {
    const { api, callbacks, timers, reply } = createBridge();
    api.location.href = "https://www.bilibili.com/video/" + route;
    api.document.querySelectorAll = selector => selector.includes("href") ? [
      { getAttribute: () => "/video/BV1OTHER?p=3" },
      { getAttribute: () => "/video/BV1FIRST?p=" + count },
    ] : [];
    const request = api.refreshBridgedInitialStateWithRetry();
    const current = reply("BV1FIRST");
    current.state.pageCount = count;
    if (route.startsWith("av")) current.state.identity.avMatched = true;
    callbacks[0](current);
    assert.equal(timers.size, 0);
    assert.equal((await request).videoData.videos, count);
  }
});

test("a slow first bridge snapshot can win after another attempt starts", async () => {
  const { api, timers, callbacks, reply } = createBridge();
  const request = api.refreshBridgedInitialStateWithRetry();
  timers.get(350)();
  assert.equal(callbacks.length, 2);
  callbacks[0](reply("BV1FIRST"));
  assert.equal((await request).videoData.bvid, "BV1FIRST");
  callbacks[1](reply("BV1FIRST", "late"));
  assert.equal(api.getBridgedInitialState().mediaInfo.title, "current");
  assert.equal(timers.size, 0);
});

test("bridge retries a stale snapshot and ignores responses after its deadline", async () => {
  const { api, timers, callbacks, reply } = createBridge();
  const request = api.refreshBridgedInitialStateWithRetry();
  callbacks[0](reply("BV1OLD"));
  timers.get(350)();
  callbacks[1](reply("BV1FIRST"));
  assert.equal((await request).videoData.bvid, "BV1FIRST");
  const stalled = api.refreshBridgedInitialStateWithRetry();
  timers.get(2500)();
  await stalled;
  callbacks[2](reply("BV1FIRST", "late"));
  assert.equal(api.getBridgedInitialState().mediaInfo.title, "current");
  assert.equal(timers.size, 0);
});

test("route refresh waits for the page-state bridge before consuming the new route", async () => {
  const timers = [];
  let resolvePageState;
  const sandbox = {
    Promise,
    state: { pageKey: "old-key", routeSelectionKey: "/video/BV1OLD:p1" },
    getCurrentRouteSelectionKey: () => "/video/BV1NEW:p1",
    window: {
      setTimeout(callback, delay) {
        timers.push({ callback, delay });
      },
    },
    invalidatePageInitialState() {},
    refreshPageInitialState() {
      return new Promise((resolve) => {
        resolvePageState = resolve;
      });
    },
    removeModal() {},
    inlineConfirmSettles: 0,
    settleInlineConfirm() {
      sandbox.inlineConfirmSettles += 1;
    },
    render() {},
    routeRefreshCalls: [],
    refreshAfterRouteChange(...args) {
      sandbox.routeRefreshCalls.push(args);
    },
  };
  runInSandbox(
    `let routeRefreshSeq = 0;
${extractFunction(contentSource, "scheduleRouteRefresh")}
globalThis.schedule = scheduleRouteRefresh;`,
    sandbox,
  );

  sandbox.schedule("old title", "old-key");
  assert.equal(sandbox.inlineConfirmSettles, 1, "route refresh cancels any confirmation tied to the old route");
  assert.equal(timers.length, 4);
  timers[0].callback();
  await Promise.resolve();
  assert.equal(sandbox.routeRefreshCalls.length, 0, "the 350ms pass must wait while the bridge is pending");

  resolvePageState({});
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(sandbox.routeRefreshCalls.length, 1);
  assert.deepEqual(
    JSON.parse(JSON.stringify(sandbox.routeRefreshCalls[0])),
    [1, "old title", "old-key", false],
  );
});

test("manifest keeps content isolated and grants only the scripting bridge permission", () => {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.ok(manifest.permissions.includes("scripting"));
  assert.equal(manifest.minimum_chrome_version, "95");
  assert.ok(!manifest.content_scripts[0].world || manifest.content_scripts[0].world === "ISOLATED");
  assert.ok(!manifest.web_accessible_resources);
});
