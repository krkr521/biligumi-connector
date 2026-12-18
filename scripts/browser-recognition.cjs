"use strict";

const assert = require("node:assert/strict");

// Keep the normal transport and request log, but start with six unwatched,
// accurately timed episodes so a real media seek can cross the 100% boundary.
function mockEpisodes() {
  const send = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const response = await send(url, init);
    const path = new URL(url).pathname;
    if (init?.method && init.method !== "GET") return response;
    if (path !== "/v0/episodes" && path !== "/v0/users/-/collections/101/episodes") return response;
    const data = path === "/v0/episodes" ? Array.from({ length: 6 }, (_, index) => ({
      id: 1001 + index, type: 0, sort: index + 1, duration_seconds: 1440, airdate: "2026-01-01",
    })) : [];
    const result = Response.json({ data, total: data.length, offset: 0, limit: 200 });
    Object.defineProperty(result, "url", { value: response.url });
    return result;
  };
}

module.exports = async function recognition({ page, io, isExt, log, panel, requests, readStorage, url, video, other, html, wait, loadMedia }) {
  if (isExt) await io.evaluate(mockEpisodes);
  const player = page.locator("video");
  const current = (id) => panel.locator('.biligumi-episode.current[data-episode-id="' + id + '"]');
  const progress = panel.locator('[data-role="progress"]');
  const writes = async () => (await requests()).filter(row => row.method === "PATCH").map(row => row.body.episode_id);
  const readBindings = async () => JSON.parse(await readStorage("biligumi.bindings"));
  const open = async ({ title = "测试动画 第1集", bindings = { [video]: 101 }, names = ["测试动画"],
    bvid = video, seconds = 360, long = false, official = false, auto = false, parts, corrupt = false } = {}) => {
    await page.goto("about:blank");
    const key = "bvid:" + bvid.toUpperCase();
    const values = {
      "biligumi.bindings": JSON.stringify(bindings),
      "biligumi.bindingSubjects": corrupt ? "{" : JSON.stringify({ 101: { names } }),
      "biligumi.opedSkips": JSON.stringify({ 101: { enabled: true, seconds } }),
      "biligumi.autoWatchThresholds": JSON.stringify({ 123456: auto || parts ? 80 : 100 }),
      "biligumi.longVideoEpisodeGuess": auto ? "1" : "0",
      "biligumi.longVideoEpisodeModes": JSON.stringify(auto ? {} : { [key]: long }),
      "biligumi.longVideoEpisodeVideoOffsets": JSON.stringify({ [key]: 0 }),
      "biligumi.collectionSegmentProgress": "{}",
      "biligumi.collectionMappings": JSON.stringify(parts ? { [bvid.toUpperCase()]: [{
        id: "paired", seasonKey: "season:1", sourceStart: 1, sourceEnd: 3, targetStart: 1,
        subjectId: 101, segmentCount: 2, autoProgress: true,
      }] } : {}),
    };
    let body = html(isExt, bvid).replaceAll("测试动画 第1集", title);
    if (!auto && !parts) body = body.replace("</video>",
      '</video><div class="bpx-player-control-wrap"><span class="bpx-player-ctrl-time">00:00 / 02:24:00</span></div>');
    if (parts) {
      const rows = parts.map((text, i) => '<div class="page-item' + (i === parts.length - 1 ? ' active' : '') +
        '">' + text + '</div>').join("");
      body = body.replace('"videos":1', '"videos":' + parts.length).replace("<aside",
        '<div class="multi-p"><div class="page-list">' + rows + '</div></div><aside');
    }
    if (official) body = body.replace("<aside", '<a class="mediainfo_mediaTitle" href="/bangumi/media/md100">测试动画</a>' +
      '<div id="eplist_module"><div class="eplist_ep_list_progress">正片 (3/6)</div></div><aside');
    if (isExt) {
      await io.evaluate(async values => {
        fixture.requests.length = 0;
        await chrome.storage.local.set(values);
      }, values);
    } else {
      body = body.replace("<script>", "<script>Object.assign(fixture.store," + JSON.stringify(values) + ");(" + mockEpisodes + ")();");
    }
    const target = official ? new URL("/bangumi/play/ep123", url).href : url.replace(video, bvid) + (parts ? "?p=" + parts.length : "");
    await page.route(target, route => route.fulfill({ contentType: "text/html; charset=utf-8", body }), { times: 1 });
    await page.goto(target);
    await panel.waitFor();
  };
  const load = async (seconds, start) => {
    await player.evaluate(loadMedia, { seconds, start });
    await page.waitForFunction(() => {
      const el = document.querySelector("video");
      return !el.seeking && el.readyState >= 2;
    });
  };
  const seek = (...times) => player.evaluate(async (el, times) => {
    for (const time of times) {
      const settled = new Promise(resolve => el.addEventListener("seeked", resolve, { once: true }));
      el.currentTime = time;
      await settled;
    }
  }, times);
  const skip = async target => {
    await page.locator(".biligumi-oped-skip-btn-label").click();
    await page.waitForFunction(target => {
      const el = document.querySelector("video");
      return !el.seeking && Math.abs(el.currentTime - target) < 0.05;
    }, target);
  };

  const binding = { "title:123456|exampleanimepart2": 101 };
  await open({ title: "【第二季】Example Anime Part-2 第1集", bindings: binding,
    names: ["Example Anime Season 1 Part 2", "Example Anime Part-2"] });
  await panel.getByText(/季度或篇章/).first().waitFor();
  await load(2, 0);
  await player.evaluate(async el => {
    const ended = new Promise(resolve => el.addEventListener("ended", resolve, { once: true }));
    await el.play();
    await ended;
  });
  log("第二季不会继承第一季的 Part-2 别名、迁移 BV 或写进度", [binding, [], false],
    [await readBindings(), await writes(), (await requests()).some(row => row.p === "/v0/subjects/101")]);

  for (const marker of ["Part-2", "Season 2"]) {
    const name = "Example Anime " + marker;
    await open({ title: name + " 01", names: [name] });
    await progress.waitFor();
    const bindings = await readBindings();
    assert.equal(Object.keys(bindings).filter(key => key.startsWith("title:")).length, 1);
    await open({ title: name + " 02", names: [name], bvid: other, bindings });
    await progress.waitFor();
    log(marker + " 的 01 和 02 复用同一个标题绑定", 101, (await readBindings())[other]);
  }

  for (const seconds of [80, 360]) {
    await open({ long: true, seconds });
    await progress.waitFor();
    await load(6 * 1440, 0);
    await seek(200, 400, 600, 800, 1000);
    await current(1001).waitFor();
    await skip(1000 + seconds);
    await seek(...(seconds === 80 ? [1260, 1439.5] : [1439.5]));
    // Play across the boundary. A seek directly into episode 2 never counts.
    await player.evaluate(el => el.play());
    await page.waitForFunction(() => document.querySelector("video").currentTime >= 1440.1);
    await player.evaluate(el => {
      el.pause();
      el.dispatchEvent(new Event("playing"));
    });
    await current(1002).waitFor();
    if (seconds === 80) await panel.locator('[data-episode-id="1001"][data-done="1"]').waitFor();
    log("长视频 100% 阈值跳过 " + seconds + " 秒后自然跨集", seconds === 80 ? [[1001]] : [], await writes());
  }
  await open();
  await progress.waitFor();
  await load(120, 40);
  await skip(120);
  await panel.locator('[data-episode-id="1001"][data-done="1"]').waitFor();
  log("360 秒跳过在片尾实际只前进 80 秒", [[1001]], await writes());

  await open({ official: true, title: "再会", bindings: { "bili:md100": 101 } });
  await current(1003).waitFor();
  await page.locator("#eplist_module").evaluate(el => el.remove());
  await wait(550); // Exercise the 160 ms observer and 250 ms scheduled refresh.
  log("官方正片列表短暂消失时保留第 3 集", 1, await current(1003).count());
  await page.locator("h1").evaluate(el => { el.textContent = "再会 预告"; });
  await current(1003).waitFor({ state: "detached" });
  log("切换至预告后取消当前集", 0, await panel.locator(".biligumi-episode.current").count());

  await open({ corrupt: true });
  await progress.waitFor();
  log("直接绑定可读取进度且不会覆盖损坏的条目缓存", ["{", []],
    [await readStorage("biligumi.bindingSubjects"), await writes()]);

  await open({ title: "测试动画 第一季合集", bindings: {},
    parts: ["S1E1 A 相遇", "S1E1 B 相遇", "S1E2 A 归来", "S1E2 B 归来", "S1E3 A 重生"] });
  await current(1003).waitFor();
  await load(3, 0.1);
  await player.evaluate(async el => {
    const ended = new Promise(resolve => el.addEventListener("ended", resolve, { once: true }));
    await el.play();
    await ended;
  });
  const fragments = async () => Object.values(JSON.parse(await readStorage("biligumi.collectionSegmentProgress")));
  const deadline = Date.now() + 2500;
  while (!(await fragments()).length && Date.now() < deadline) await wait(25);
  log("第三集只上传 A 段，播完后仅保存分段", [[], [[1]]],
    [await writes(), (await fragments()).map(item => item.completed)]);

  await open({ title: "测试动画 第1集 开始连播", auto: true });
  await progress.waitFor();
  // Block the mode write and cross 80% of the entire video while watching EP5.
  await page.evaluate(() => new Promise(ready => {
    navigator.locks.request("biligumi-connector-bindings-v1", () => new Promise(release => {
      window.releaseDecision = release;
      ready();
    }));
  }));
  try {
    const next = await page.evaluateHandle(() => document.createElement("video"));
    await next.evaluate(loadMedia, { seconds: 8640, start: 6910.5 });
    await page.waitForFunction(el => el.readyState >= 2 && !el.seeking, next);
    await next.evaluate(async el => {
      document.querySelector("video").replaceWith(el);
      await el.play();
    });
    await page.waitForFunction(() => document.querySelector("video").currentTime > 6913.25);
    await player.evaluate(el => el.pause());
    log("长视频模式未保存前不按整片比例提交", [], await writes());
  } finally {
    await page.evaluate(() => window.releaseDecision());
  }
  await current(1005).waitFor();
  log("释放存储锁后按时间轴定位，不误写标题里的第 1 集", [],
    (await writes()).flat().filter(id => id !== 1005));
};
