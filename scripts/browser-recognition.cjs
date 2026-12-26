"use strict";

const assert = require("node:assert/strict");

// Keep the normal transport and request log, but start with six unwatched,
// accurately timed episodes so a real media seek can cross the 100% boundary.
function mockEpisodes() {
  const send = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const response = await send(url, init);
    const path = new URL(url).pathname;
    if (init?.method === "PATCH" && fixture.holdEpisode && path.endsWith("/episodes")) {
      fixture.holdEpisode = false;
      await new Promise(resolve => { fixture.releaseEpisode = resolve; });
      delete fixture.releaseEpisode;
    }
    if (init?.method === "PATCH" && fixture.failNextEpisode && path.endsWith("/episodes")) {
      fixture.holdVerification = fixture.failNextEpisode === "verify";
      fixture.failNextEpisode = false;
      const rejected = Response.json({ description: "temporary failure" }, { status: 503 });
      Object.defineProperty(rejected, "url", { value: response.url });
      return rejected;
    }
    if (init?.method && init.method !== "GET") return response;
    if (path === "/v0/episodes" && new URL(url).searchParams.get("subject_id") !== "101") return response;
    if (path !== "/v0/episodes" && path !== "/v0/users/-/collections/101/episodes") return response;
    if (fixture.holdVerification && path === "/v0/users/-/collections/101/episodes") {
      fixture.holdVerification = false;
      await new Promise(resolve => { fixture.releaseVerification = resolve; });
      delete fixture.releaseVerification;
    }
    const data = path === "/v0/episodes" ? Array.from({ length: 6 }, (_, index) => ({
      id: 1001 + index, type: 0, sort: index + 1, duration_seconds: 1440, airdate: "2026-01-01",
    })) : [];
    const result = Response.json({ data, total: data.length, offset: 0, limit: 200 });
    Object.defineProperty(result, "url", { value: response.url });
    return result;
  };
}

module.exports = async function recognition({ page, io, isExt, log, panel, action, requests, readStorage, setStorage, url, video, other, html, wait, loadMedia }) {
  if (isExt) await io.evaluate(mockEpisodes);
  const player = page.locator("video");
  const current = (id) => panel.locator('.biligumi-episode.current[data-episode-id="' + id + '"]');
  const progress = panel.locator('[data-role="progress"]');
  const writes = async () => (await requests()).filter(row => row.method === "PATCH").map(row => row.body.episode_id);
  const readBindings = async () => JSON.parse(await readStorage("biligumi.bindings"));
  const open = async ({ title = "测试动画 第1集", bindings = { [video]: 101 }, names = ["测试动画"],
    bvid = video, seconds = 360, long = false, official = false, initialEpisode, auto = false, parts, partNo = parts?.length, paired = Boolean(parts),
    initialDuration = 1440, corrupt = false, pendingSeason = false, implicitPart = false, savedFragments, paused = {}, counter } = {}) => {
    await page.goto("about:blank");
    const key = "bvid:" + bvid.toUpperCase();
    const values = {
      "biligumi.bindings": JSON.stringify(bindings),
      "biligumi.bindingSubjects": corrupt ? "{" : JSON.stringify({ 101: { names } }),
      "biligumi.opedSkips": JSON.stringify({ 101: { enabled: true, seconds } }),
      "biligumi.autoWatchThresholds": JSON.stringify({ 123456: auto || parts ? 80 : 100 }),
      "biligumi.longVideoEpisodeGuess": auto ? "1" : "0",
      "biligumi.longVideoEpisodeModes": JSON.stringify(auto || long === null ? {} : { [key]: long }),
      "biligumi.longVideoEpisodeVideoOffsets": JSON.stringify({ [key]: 0 }),
      "biligumi.disabledAutoProgressVideos": JSON.stringify(pendingSeason ? { [key + ":p1"]: true } : paused),
      "biligumi.collectionSegmentProgress": "{}",
      "biligumi.collectionMappings": JSON.stringify(paired ? { [bvid.toUpperCase()]: [{
        id: "paired", seasonKey: "season:1", sourceStart: 1, sourceEnd: 3, targetStart: 1,
        subjectId: 101, segmentCount: 2, autoProgress: true,
      }] } : {}),
    };
    if (savedFragments) values["biligumi.collectionSegmentProgress"] = JSON.stringify(savedFragments);
    let body = html(isExt, bvid).replaceAll("测试动画 第1集", title).replace('"duration":1440', '"duration":' + initialDuration);
    if (pendingSeason) body = body.replace('"videoData":', '"videoInfo":').replace('"videos":1', '"videos":2');
    if (!auto && !parts && long !== null) body = body.replace("</video>",
      '</video><div class="bpx-player-control-wrap"><span class="bpx-player-ctrl-time">00:00 / 02:24:00</span></div>');
    if (parts) {
      const rows = parts.map((text, i) => '<div class="page-item' + (i === partNo - 1 ? ' active' : '') +
        '">' + text + '</div>').join("");
      body = body.replace('"videos":1', '"videos":' + parts.length).replace("<aside",
        '<div class="multi-p"><div class="page-list">' + rows + '</div></div><aside');
    }
    const season = official === "season";
    if (season) {
      const initial = { mediaInfo: { media_id: 100, season_id: 42, title: "测试动画" }, epInfo: { id: 102, title: "2" } };
      body = body.replace(/window\.__INITIAL_STATE__=.*?<\/script>/, "window.__INITIAL_STATE__=" + JSON.stringify(initial) + "</script>")
        .replace("<aside", '<a class="mediainfo_mediaTitle" href="/bangumi/media/md100">测试动画</a><aside');
    } else if (official) {
      if (initialEpisode) {
        const initial = { mediaInfo: { media_id: 100, season_id: 42, title: "测试动画" }, epInfo: initialEpisode };
        body = body.replace(/window\.__INITIAL_STATE__=.*?<\/script>/, "window.__INITIAL_STATE__=" + JSON.stringify(initial) + "</script>");
      }
      body = body.replace("<aside", '<a class="mediainfo_mediaTitle" href="/bangumi/media/md100">测试动画</a><aside');
    }
    if (counter || (official && !season)) {
      body = body.replace("<aside", '<div id="eplist_module"><div class="eplist_ep_list_progress">' +
        (counter || "正片 (3/6)") + "</div></div><aside");
    }
    if (isExt) {
      await io.evaluate(async values => {
        fixture.requests.length = 0;
        await chrome.storage.local.set(values);
      }, values);
    } else {
      body = body.replace("<script>", "<script>Object.assign(fixture.store," + JSON.stringify(values) + ");(" + mockEpisodes + ")();");
    }
    const target = official ? new URL(season ? "/bangumi/play/ss42" : "/bangumi/play/ep123", url).href
      : url.replace(video, bvid) + (parts && !implicitPart ? "?p=" + partNo : "");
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
  const finishShortVideo = async () => {
    await load(3, 0.1);
    await playToEnd();
  };
  const playToEnd = async () => {
    await player.evaluate(async el => {
      const ended = new Promise(resolve => el.addEventListener("ended", resolve, { once: true }));
      await el.play();
      await ended;
    });
  };

  // The new BV already has a direct binding, but its H1 and player are
  // still those of the previous BV when the forced refresh fires.
  await open({ bindings: { [video]: 101, [other]: 202 }, auto: true, initialDuration: 5 });
  await current(1001).waitFor();
  await load(5, 3.5);
  await page.evaluate(bvid => history.pushState({}, "", "/video/" + bvid + "/"), other);
  await panel.locator('[data-episode-id="2001"]').waitFor({ timeout: 12000 });
  await playToEnd();
  log("切换视频时旧播放器跨过阈值不高亮或标记新条目", [0, []],
    [await panel.locator(".biligumi-episode.current").count(), await writes()]);
  await page.evaluate(bvid => {
    const title = "另一部动画 第2集";
    document.querySelector("h1").firstChild.nodeValue = title;
    document.title = title + "_哔哩哔哩_bilibili";
    document.querySelector(".video-pod").firstChild.nodeValue = title;
    Object.assign(window.__INITIAL_STATE__.videoData, { bvid, title, duration: 3 });
    window.__INITIAL_STATE__.bvid = bvid;
  }, other);
  await current(2003).waitFor();
  await finishShortVideo();
  await panel.locator('[data-episode-id="2003"][data-done="1"]').waitFor();
  log("新标题到达后只标记新视频的第 2 集", [[2003]], await writes());

  // The next archive's metadata can arrive while the old player is still
  // running and the H1 has been removed. Its unread badge isn't a title.
  await open({ bindings: { [video]: 101, [other]: 202 }, auto: true, initialDuration: 5 });
  await current(1001).waitFor();
  await load(5, 3.5);
  await page.evaluate(bvid => {
    history.pushState({}, "", "/video/" + bvid + "/");
    document.querySelector("h1").remove();
    document.title = "(99+) " + document.title;
    Object.assign(window.__INITIAL_STATE__.videoData, { bvid, title: "另一部动画 第2集", duration: 3 });
    window.__INITIAL_STATE__.bvid = bvid;
  }, other);
  await panel.locator('[data-episode-id="2001"]').waitFor({ timeout: 12000 });
  await playToEnd();
  log("缺少主标题时不把未读数或提前到达的新资料当作切集完成", [0, []],
    [await panel.locator(".biligumi-episode.current").count(), await writes()]);
  await page.evaluate(() => {
    const heading = document.createElement("h1");
    heading.className = "video-title";
    heading.textContent = "另一部动画 第2集";
    document.body.prepend(heading);
    document.title = heading.textContent + "_哔哩哔哩_bilibili";
    document.querySelector(".video-pod").textContent = heading.textContent;
  });
  await current(2003).waitFor();
  await finishShortVideo();
  await panel.locator('[data-episode-id="2003"][data-done="1"]').waitFor();
  log("主标题恢复后新播放器可以正常标记", [[2003]], await writes());

  // A temporary gap between the list and heading replacements must
  // not revive the old collection as a search term for a bare episode.
  await open({ auto: true });
  await current(1001).waitFor();
  await page.evaluate(({ video, other }) => {
    const title = "第2集";
    history.pushState({}, "", "/video/" + other + "/");
    document.querySelector("h1").textContent = title;
    document.title = title + "_哔哩哔哩_bilibili";
    window.__INITIAL_STATE__.bvid = other;
    Object.assign(window.__INITIAL_STATE__.videoData, { bvid: other, title });
    document.querySelector(".video-pod").innerHTML =
      '<div class="video-pod__header"><a href="/channel/collectiondetail?sid=1">旧作 第三季</a></div>' +
      '<div class="video-pod__list"><div class="video-pod__item" data-key="' + video + '"></div></div>';
  }, { video, other });
  const draft = panel.locator("[data-role=search-keyword]").first();
  await draft.fill("我输入的番名");
  await page.locator(".video-pod__list").evaluate(node => node.remove());
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await page.locator(".video-pod__header a").evaluate(node => { node.textContent = "新作 第二季"; });
  await panel.locator('[data-action=bind][data-subject-id="202"]').first().waitFor();
  const automaticSearches = (await requests()).filter(row => row.body?.keyword).map(row => row.body.keyword);
  log("侧栏分步更新只搜索新合集，保留输入的番名", [["新作 第二季"], "我输入的番名"],
    [automaticSearches, await draft.inputValue()]);

  // All text and routing hints may switch ahead of the actual media.
  for (const sameArchive of [false, true]) {
    await open({ bindings: { [video]: 101, [other]: 202 }, auto: true, initialDuration: 5,
      parts: sameArchive ? ["测试动画 第1集", "测试动画 第2集"] : undefined, partNo: 1, paired: false });
    await current(1001).waitFor();
    await load(5, 3.5);
    await page.evaluate(({ sameArchive, other }) => {
      if (sameArchive) {
        document.querySelectorAll(".multi-p .page-item").forEach((item, i) => item.classList.toggle("active", i === 1));
        history.pushState({}, "", "?p=2");
        return;
      }
      const title = "另一部动画 第2集";
      history.pushState({}, "", "/video/" + other + "/");
      document.querySelector("h1").textContent = document.querySelector(".video-pod").textContent = title;
      document.title = title + "_哔哩哔哩_bilibili";
      window.__INITIAL_STATE__.bvid = other;
      Object.assign(window.__INITIAL_STATE__.videoData, { bvid: other, title, duration: 3 });
    }, { sameArchive, other });
    const target = sameArchive ? 1002 : 2003;
    await current(target).waitFor();
    await playToEnd();
    log(sameArchive ? "已切 P2 时旧 P1 播完不计入 P2" : "新 BV 的标题和数据先到时旧媒体播完不计入新 BV", [], await writes());
    if (sameArchive) {
      await player.evaluate(el => new Promise(resolve => {
        el.addEventListener("loadedmetadata", () => resolve(), { once: true });
        el.load();
      }));
      await playToEnd();
    } else {
      await finishShortVideo();
    }
    await current(target).and(panel.locator('[data-done="1"]')).waitFor();
    log(sameArchive ? "同地址重新加载后只记 P2" : "替换媒体源后只记新 BV", [[target]], await writes());
  }

  // A replacement can also start before the SPA changes the URL.
  await open({ bindings: { [video]: 101, [other]: 202 }, auto: true, initialDuration: 5 });
  await current(1001).waitFor();
  await load(5, 2.5);
  await load(3, 0.1);
  await page.evaluate(async other => {
    await document.querySelector("video").play();
    const title = "另一部动画 第2集";
    history.pushState({}, "", "/video/" + other + "/");
    document.querySelector("h1").textContent = document.querySelector(".video-pod").textContent = title;
    document.title = title + "_哔哩哔哩_bilibili";
    window.__INITIAL_STATE__.bvid = other;
    Object.assign(window.__INITIAL_STATE__.videoData, { bvid: other, title, duration: 3 });
  }, other);
  await current(2003).and(panel.locator('[data-done="1"]')).waitFor();
  log("新媒体先开始播放再切换网址时不会漏记或写入旧条目", [[2003]], await writes());

  for (const season of [false, true]) {
    const episode = season ? 3 : 4;
    await open({ official: season ? "season" : true, title: "测试动画 第" + (episode - 1) + "集",
      bindings: { "bili:md100": 101, "bili:ss42": 101 }, initialEpisode: { id: 123, title: "3" }, auto: true });
    await current(1000 + episode - 1).waitFor();
    await load(5, 3.5);
    await page.evaluate(({ season, episode }) => {
      window.__INITIAL_STATE__.epInfo = { id: season ? 103 : 124, title: String(episode) };
      document.querySelector("h1").textContent = document.title = "测试动画 第" + episode + "集";
      if (!season) document.querySelector(".eplist_ep_list_progress").textContent = "正片 (4/6)";
      history.pushState({}, "", season ? location.pathname + "?spm_id_from=next" : "/bangumi/play/ep124");
    }, { season, episode });
    await current(1000 + episode).waitFor();
    await playToEnd();
    log(season ? "季页面原地换集时不继承上集的播放位置" : "EP 直链切集后旧媒体播完不标记新集", [], await writes());
    await finishShortVideo();
    await current(1000 + episode).and(panel.locator('[data-done="1"]')).waitFor();
    log(season ? "季页面只记录切换后的新媒体" : "EP 直链换源后正常记录", [[1000 + episode]], await writes());
  }

  // The numbered heading means that even an active card mounted alongside
  // the first player need not have been used for episode recognition yet.
  for (const changed of [false, true]) {
    await open({ bindings: { [video]: 101, [other]: 202 }, auto: true, title: "测试动画 第2集", initialDuration: 5 });
    await current(1002).waitFor();
    await load(5, 0.1);
    await page.locator(".video-pod").evaluate(el => {
      el.innerHTML = '<div class="video-episode-card__info-playing">旧作 第2集</div>';
    });
    await page.evaluate(({ other, changed }) => {
      const title = "另一部动画 待确认";
      history.pushState({}, "", "/video/" + other + "/");
      document.querySelector("h1").textContent = title;
      document.title = title + "_哔哩哔哩_bilibili";
      window.__INITIAL_STATE__.bvid = other;
      Object.assign(window.__INITIAL_STATE__.videoData, { bvid: other, title, duration: 3 });
      if (changed) document.querySelector(".video-episode-card__info-playing").textContent = "另一部动画 第1集";
    }, { other, changed });
    await panel.locator('[data-episode-id="2001"]').waitFor();
    await finishShortVideo();
    if (changed) {
      await current(2001).and(panel.locator('[data-done="1"]')).waitFor();
      log("独立选集卡片更新后仍可补充新视频集号", [[2001]], await writes());
    } else {
      log("切换视频后不沿用旧选集卡片的集号", [0, []],
        [await panel.locator(".biligumi-episode.current").count(), await writes()]);
    }
  }

  // This time the new player is already ready while the route is settling.
  // Only the page snapshot changes after the heading, not the uploader DOM.
  await open({ bindings: { [video]: 101, [other]: 202 }, auto: true, initialDuration: 3 });
  await current(1001).waitFor();
  await page.evaluate(bvid => history.pushState({}, "", "/video/" + bvid + "/"), other);
  await load(3, 0.1);
  await page.evaluate(() => {
    const title = "另一部动画 第2集";
    document.querySelector("h1").firstChild.nodeValue = title;
    document.title = title + "_哔哩哔哩_bilibili";
    document.querySelector(".video-pod").firstChild.nodeValue = title;
  });
  const waitingForOwner = panel.getByText(/UP 主信息待确认/);
  await waitingForOwner.waitFor();
  await page.evaluate(bvid => {
    Object.assign(window.__INITIAL_STATE__.videoData, { bvid, title: "另一部动画 第2集", duration: 3 });
    window.__INITIAL_STATE__.bvid = bvid;
  }, other);
  await waitingForOwner.waitFor({ state: "detached" });
  await current(2003).waitFor();
  await playToEnd();
  await panel.locator('[data-episode-id="2003"][data-done="1"]').waitFor();
  log("播放器先就绪时，页面快照确认同一 UP 后恢复自动进度", [[2003]], await writes());

  const binding = { "title:123456|exampleanimepart2": 101 };
  await open({ title: "【第二季】Example Anime Part-2 第1集", bindings: binding,
    names: ["Example Anime Season 1 Part 2", "Example Anime Part-2"] });
  await panel.getByText(/季度.*已有标题绑定.*已暂停自动绑定/).first().waitFor();
  await load(2, 0);
  await playToEnd();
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

  // The direct BV is readable before its first part identifies a different
  // season. Even a saved compilation mode must not credit that provisional ID.
  const partKey = "bili:" + video.toUpperCase() + ":p1";
  await open({ pendingSeason: true, long: true, bindings: { [video]: 101, [partKey]: 202 } });
  await progress.waitFor();
  await load(8640, 0);
  await seek(200, 400, 600, 800, 1000, 1200, 1439.5);
  await player.evaluate(el => el.play());
  await page.waitForFunction(() => document.querySelector("video").currentTime >= 1440.1);
  await player.evaluate(el => el.pause());
  await wait(5200); // Let the last scheduled episode refresh pass before mounting the menu.
  log("分 P 列表未就绪时不使用整条 BV 的旧时间线", [0, []],
    [await panel.locator(".biligumi-episode.current").count(), await writes()]);
  const trackingButtons = panel.locator('[data-action="set-auto-progress-mode"]');
  log("分 P 标题未到达前不能改写整条 BV 的追踪开关", [true, true],
    await trackingButtons.evaluateAll(buttons => buttons.map(button => button.disabled)));
  await page.evaluate(() => document.querySelector("aside").insertAdjacentHTML("beforeend",
    '<div class="multi-p"><div class="page-list"><div class="page-item active">S1E1</div><div class="page-item">S2E1</div></div></div>'));
  await player.evaluate(el => el.play());
  await panel.locator('[data-episode-id="2001"]').waitFor();
  await player.evaluate(el => el.pause());
  log("分 P 列表迟到后载入独立绑定并保留该 P 的暂停", [1, [], 202],
    [await panel.locator('[data-mode="paused"].active').count(), await writes(), (await readBindings())[partKey]]);
  log("分 P 标题到达后可以更改追踪开关", [false, false],
    await trackingButtons.evaluateAll(buttons => buttons.map(button => button.disabled)));

  // A linked list can replace the ordinary menu in reverse order while
  // the current media and ?p=2 stay the same. P1 has no query parameter.
  await open({ parts: ["第1集", "第2集"], partNo: 2 });
  await current(1002).waitFor();
  await page.locator(".multi-p").evaluate((row, bvid) => {
    row.outerHTML = '<div class="video-pod"><div class="video-pod__list">'
      + '<a class="video-pod__item" href="/video/' + bvid + '/?p=2">第2集</a>'
      + '<a class="video-pod__item" href="/video/' + bvid + '/">第1集</a></div></div>';
  }, video);
  await finishShortVideo();
  await panel.locator(".biligumi-episode.done").first().waitFor();
  log("倒序链接列表仍按地址中的 P2 标记第二集", [[1002]], await writes());

  await open({ parts: ["第2集", "第3集"], partNo: 1 });
  await current(1002).waitFor();
  await page.locator(".multi-p").evaluate((row, bvid) => {
    const item = n => '<div class="video-pod__item" data-key="' + bvid + '"><a href="?p=' + n + '">第' + (n + 1) + '集</a></div>';
    row.outerHTML = '<div class="video-pod__list">' + item(2) + item(1) + '</div>';
  }, video);
  await finishShortVideo();
  await panel.locator(".biligumi-episode.done").first().waitFor();
  log("倒序分 P 的子链接只有查询参数时按 P1 标记第二集", [[1002]], await writes());

  // A player can highlight another row before removing the old marker.
  // With no P in the URL, the first matching row cannot break that tie.
  await open({ parts: ["第1集", "第2集", "第3集"], implicitPart: true });
  await current(1003).waitFor();
  const earlierPart = page.locator(".multi-p .page-item").nth(1);
  await earlierPart.evaluate(row => row.classList.add("active"));
  await finishShortVideo();
  log("两个分 P 同时选中时暂缓标记", [0, []],
    [await panel.locator(".biligumi-episode.current").count(), await writes()]);
  await earlierPart.evaluate(row => row.classList.remove("active"));
  await finishShortVideo();
  await panel.locator('[data-episode-id="1003"][data-done="1"]').waitFor();
  log("选中项恢复后只标记第三集", [[1003]], await writes());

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
  // During a player transition the old wrapper may be transparent while
  // its larger video still has a layout box and a computed opacity of 1.
  await page.evaluate(() => {
    const wrapper = document.createElement("div");
    wrapper.id = "previous-player";
    wrapper.style.opacity = "0";
    wrapper.append(document.createElement("video"));
    document.body.append(wrapper);
  });
  const previous = page.locator("#previous-player video");
  await previous.evaluate(loadMedia, { seconds: 3, start: 2 });
  await previous.evaluate(async el => {
    el.style.width = "640px";
    el.style.height = "360px";
    const ended = new Promise(resolve => el.addEventListener("ended", resolve, { once: true }));
    await el.play();
    await ended;
  });
  await wait(550); // Allow an erroneous ended event to finish the async binding check before inspecting requests.
  log("透明容器中的旧播放器播完不会标记可见视频", [], await writes());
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

  await open({ official: true, title: "测试动画 第2集", bindings: { "bili:md100": 101 } });
  await current(1003).waitFor();
  await page.locator("#eplist_module").evaluate(el => el.remove());
  await wait(550);
  await current(1003).waitFor();
  const tracking = mode => panel.locator('[data-action="set-auto-progress-mode"][data-mode="' + mode + '"]');
  await tracking("paused").click();
  await current(1003).waitFor({ state: "detached" });
  await tracking("auto").click();
  await current(1003).waitFor();
  await finishShortVideo();
  await panel.locator('[data-episode-id="1003"][data-done="1"]').waitFor();
  log("官方 3/6 消失后仍标记第 3 集，忽略标题的第 2 集", [[1003]], await writes());

  // Until the playing row mounts, the only visible counter belongs to
  // another section. Let the original mark reach the storage queue first.
  for (const season of [false, true]) {
    const id = season ? 102 : 123;
    await open({ official: season ? "season" : true, title: "测试动画 第2集", counter: "元祖迷你动画 (3/6)",
      initialEpisode: { id, title: "2" }, bindings: { "bili:md100": 101, "bili:ss42": 101 } });
    await current(1003).waitFor();
    await load(3, 0.1);
    await page.evaluate(() => new Promise(resolve => {
      navigator.locks.request("biligumi-connector-bindings-v1", () => new Promise(release => {
        window.releaseCounter = release;
        resolve();
      }));
    }));
    try {
      await playToEnd();
      await page.evaluate(id => {
        document.querySelector("aside").insertAdjacentHTML("beforebegin",
          '<section class="SectionPanel_panel"><h3>正片</h3><a class="EpisodeVirtualList_activeItem" ' +
          'href="/bangumi/play/ep' + id + '">第2集</a></section>');
      }, id);
    } finally {
      await page.evaluate(() => window.releaseCounter());
    }
    await current(1002).waitFor();
    await panel.locator('[data-episode-id="1002"][data-done="1"]').waitFor({ timeout: 9000 });
    log((season ? "季页面" : "EP 直链") + "播放结束才挂载正片列表时只记录更正后的集数", [[1002]], await writes());
  }

  // The public episode data can fill in after every startup read. Neither
  // the URL, the series heading nor the visible ordinal changes.
  for (const [name, initialEpisode, subtitle, expected] of [
    ["数字标题后补出预告", { id: 123, title: "3" }, "第3集 预告片", []],
    ["仅有 EP 编号后补出预告", { id: 123 }, "第3集 预告片", []],
    ["预载重试结束后从旧集切为预告", { id: 122, title: "2" }, "第3集 预告片", []],
    ["迟到的正片副标题", { id: 123, title: "3" }, "情报战", [[1003]]],
  ]) {
    await open({ official: true, title: "测试动画", bindings: { "bili:md100": 101 }, initialEpisode });
    await current(1003).waitFor();
    await load(3, 0.1);
    await page.evaluate(long_title => {
      window.__INITIAL_STATE__.epInfo = { id: 123, title: "3", long_title };
    }, subtitle);
    await playToEnd();
    if (expected.length) await panel.locator('[data-episode-id="1003"][data-done="1"]').waitFor();
    else await wait(600);
    log("EP 直链在标记前核对" + name, expected, await writes());
  }

  // A season can switch EPs in place without mounting an episode list.
  await open({ official: "season", title: "测试动画 第2集", bindings: { "bili:md100": 101, "bili:ss42": 101 } });
  await current(1002).waitFor();
  await tracking("paused").click();
  await current(1002).waitFor({ state: "detached" });
  await page.evaluate(() => {
    window.__INITIAL_STATE__.epInfo = { id: 103, title: "3" };
    history.replaceState({}, "", location.pathname + "?spm_id_from=next");
    document.body.appendChild(document.createElement("i")).remove();
  });
  await panel.locator('[data-action="set-auto-progress-mode"][data-mode="auto"]:disabled').waitFor();
  await finishShortVideo();
  log("番剧换集后标题未更新时不使用新一集的开关标记旧集", [0, []],
    [await panel.locator(".biligumi-episode.current").count(), await writes()]);
  await page.locator("h1").evaluate(el => { el.textContent = document.title = "测试动画 第3集"; });
  await load(3, 0.1);
  await current(1003).waitFor();
  await playToEnd();
  await panel.locator('[data-episode-id="1003"][data-done="1"]').waitFor();
  log("番剧标题和集数一致后只标记第三集", [[1003]], await writes());

  // The paused EP and an unresolved EP both have no highlight. The
  // resume button must become usable when the heading catches up.
  await open({ official: "season", title: "测试动画 第1集", bindings: { "bili:md100": 101, "bili:ss42": 101 },
    paused: { "bangumi:ep101": true, "bangumi:ep102": true } });
  await panel.locator('[data-action="set-auto-progress-mode"][data-mode="auto"]:disabled').waitFor();
  await page.locator("h1").evaluate(el => { el.textContent = document.title = "测试动画 第2集"; });
  await tracking("auto").click();
  await current(1002).waitFor();
  await finishShortVideo();
  await panel.locator('[data-episode-id="1002"][data-done="1"]').waitFor();
  log("冲突解除后恢复第二集，不改动第一集的暂停设置", [[[1002]], { "bangumi:ep101": true }],
    [await writes(), JSON.parse(await readStorage("biligumi.disabledAutoProgressVideos"))]);

  await open({ corrupt: true });
  await progress.waitFor();
  log("直接绑定可读取进度且不会覆盖损坏的条目缓存", ["{", []],
    [await readStorage("biligumi.bindingSubjects"), await writes()]);
  await panel.locator('[data-action="toggle-episode"][data-episode-id="1001"]').click();
  await panel.locator('[data-episode-id="1001"][data-done="1"]').waitFor();
  log("直接绑定的手动标记保留损坏的可选缓存", ["{", [[1001]]],
    [await readStorage("biligumi.bindingSubjects"), await writes()]);

  await open({ title: "测试动画 第一季合集", bindings: {},
    parts: ["S1E1 A 相遇", "S1E1 B 相遇", "S1E2 A 归来", "S1E2 B 归来", "S1E3 A 重生"] });
  await current(1003).waitFor();
  await finishShortVideo();
  const fragments = async () => Object.values(JSON.parse(await readStorage("biligumi.collectionSegmentProgress")));
  const deadline = Date.now() + 2500;
  while (!(await fragments()).length && Date.now() < deadline) await wait(25);
  log("第三集只上传 A 段，播完后仅保存分段", [[], [[1]]],
    [await writes(), (await fragments()).map(item => item.completed)]);

  // The next row can be mounted before it tells us whether another segment follows.
  await open({ title: "测试动画 第一季合集", bindings: {}, partNo: 4,
    parts: ["S1E1 A 相遇", "S1E1 B 相遇", "S1E2 A 归来", "S1E2 B 归来",
      '<span class="title">加载中…</span><span>11:52</span>', "S1E3 A 重生"],
    savedFragments: { [video.toUpperCase() + "|paired|101|2|11"]: { completed: [1], updatedAt: Date.now() } } });
  await current(1002).waitFor();
  await finishShortVideo();
  const pending = Date.now() + 2500;
  while ((await fragments())[0]?.completed.length === 1 && Date.now() < pending) await wait(25);
  log("下一行只有加载提示和时长时保留两段，不提前标记整集", [[], [[1, 2]]],
    [await writes(), (await fragments()).map(item => item.completed)]);
  await page.locator(".multi-p .page-item").nth(4).evaluate(row => { row.textContent = "ED"; });
  await player.dispatchEvent("ended");
  await panel.locator('[data-episode-id="1002"][data-done="1"]').waitFor();
  log("片尾曲和下一集确认分段结束后只标记一次", [[[1002]], []], [await writes(), await fragments()]);

  // Hold the reply after the server has received the request. Another
  // tab resets progress and watches the first part again in the meantime.
  const fragmentKey = video.toUpperCase() + "|paired|101|2|11";
  await open({ title: "测试动画 第一季合集", bindings: {}, partNo: 4,
    parts: ["S1E1 A 相遇", "S1E1 B 相遇", "S1E2 A 归来", "S1E2 B 归来", "S1E3 A 重生"],
    savedFragments: { [fragmentKey]: { completed: [1], updatedAt: Date.now() } } });
  await current(1002).waitFor();
  await io.evaluate(() => { fixture.holdEpisode = true; });
  await finishShortVideo();
  const replyDeadline = Date.now() + 3000;
  while (!(await io.evaluate(() => !!fixture.releaseEpisode)) && Date.now() < replyDeadline) await wait(25);
  assert.deepEqual(await writes(), [[1002]]);
  await setStorage("biligumi.collectionSegmentProgress", "{}");
  const replayed = { completed: [1], updatedAt: Date.now() };
  await setStorage("biligumi.collectionSegmentProgress", JSON.stringify({ [fragmentKey]: replayed }));
  await io.evaluate(() => fixture.releaseEpisode());
  await panel.locator('[data-episode-id="1002"][data-done="1"]').waitFor();
  log("迟到的提交响应保留清零后重新看过的分段", [[[1002]], [replayed]], [await writes(), await fragments()]);

  await open({ title: "测试动画 第一季合集", bindings: {}, partNo: 3,
    parts: ["S1E1【A】Find a way", "S1E1【B】Make a wish", "S1E2 A New World", "S1E3 Next"] });
  await current(1002).waitFor();
  await finishShortVideo();
  await panel.locator('[data-episode-id="1002"][data-done="1"]').waitFor();
  log("副标题中的英文冠词不将完整的第 2 集改为分段", [[[1002]], []], [await writes(), await fragments()]);

  await open({ long: null, initialDuration: 0 });
  await progress.waitFor();
  // The empty player emits no events on its own. Trigger the unknown-duration
  // check now so the click does not race the five-second fallback poll.
  await player.dispatchEvent("durationchange");
  await action("cancel-long-video-bind").click();
  await action("retry-long-video-bind-wait").click();
  await action("cancel-long-video-bind").click();
  await load(8640, 6913);
  await action("confirm-long-video-bind").waitFor();
  log("已绑定页面取消等待后时长就绪，可重新选择且不自动提交", [1, 1, []],
    [await action("confirm-long-video-bind").count(), await action("decline-long-video-bind").count(), await writes()]);
  await action("confirm-long-video-bind").click();
  await current(1005).waitFor();
  log("确认按多集处理后定位到第 5 集", [], await writes());

  await open({ bindings: {}, long: null, initialDuration: 8640 });
  const keyword = panel.locator('[data-role="search-keyword"]').first();
  await keyword.fill("https://bgm.tv/subject/202");
  await action("search").first().click();
  await action("confirm-long-video-bind").waitFor();
  await action("settings").first().click();
  const dialog = page.locator("#biligumi-connector-settings");
  const autoIdentify = dialog.locator('[data-role="settings-long-video-episode-guess"]');
  await autoIdentify.check();
  await autoIdentify.press("Escape");
  await dialog.waitFor({ state: "detached" });
  await action("confirm-long-video-bind").click();
  await progress.waitFor();
  log("开启自动识别后仍可确认刚选中的 202", 202, (await readBindings())[video]);

  // The owner's start is masked by an explicit per-video start. Removing
  // that override in another tab must use the latest owner value.
  await open({ long: true });
  await progress.waitFor();
  await load(9240, 0);
  await seek(300, 600, 900, 1200, 1500, 1650);
  await current(1002).waitFor();
  await action("settings").first().click();
  const ownerStart = dialog.locator("[data-role=settings-long-video-offset]");
  await ownerStart.waitFor();
  await setStorage("biligumi.longVideoEpisodeOffsets", JSON.stringify({ "mid:123456": 600 }));
  await page.waitForFunction(() => document.querySelector("[data-role=settings-long-video-offset]")?.value === "00:10:00");
  log("另一页修改 UP 起点不影响本视频专属起点", 1, await current(1002).count());
  await ownerStart.fill("00:03:00");
  await setStorage("biligumi.longVideoEpisodeVideoOffsets", "{}");
  await current(1001).waitFor();
  log("清除专属起点后采用新 UP 起点并保留编辑草稿", "00:03:00", await ownerStart.inputValue());
  await ownerStart.press("Escape");
  await dialog.waitFor({ state: "detached" });
  const longKey = "bvid:" + video.toUpperCase();
  await setStorage("biligumi.longVideoEpisodeVideoOffsets", JSON.stringify({ [longKey]: 600 }));
  await seek(1800, 2000, 2039.5);
  await player.evaluate(el => el.play());
  await page.waitForFunction(() => document.querySelector("video").currentTime >= 2040.2);
  await player.evaluate(el => el.pause());
  await current(1002).waitFor();
  await panel.locator('[data-episode-id="1001"][data-done="1"]').waitFor();
  await setStorage("biligumi.longVideoEpisodeModes", JSON.stringify({ [longKey]: false }));
  await current(1001).waitFor();
  log("跨页改起点后只在新边界标记首集，关闭分集后恢复标题识别", [[1001]], await writes());

  await open({ long: true });
  await progress.waitFor();
  await load(8640, 0);
  await seek(200, 400, 600, 800, 1000, 1200, 1439.5);
  await current(1001).waitFor();
  await io.evaluate(() => { fixture.failNextEpisode = true; });
  await player.evaluate(el => el.play());
  await panel.getByText(/自动标记失败.*自动重试/).first().waitFor();
  await current(1002).waitFor();
  await panel.locator('[data-episode-id="1001"][data-done="1"]').waitFor({ timeout: 12500 });
  await player.evaluate(el => el.pause());
  log("100% 自然跨集首写 503 后仍重试上一集", [[1001], [1001]], await writes());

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

  // Delay verification of the failed PATCH until the original playback
  // metadata, player or route has changed. Only the control may retry.
  for (const mode of ["正片补齐副标题", "预告补齐副标题", "替换播放器", "切到另一集"]) {
    await open({ official: true, title: "测试动画", bindings: { "bili:md100": 101 }, initialEpisode: { id: 123, title: "3" } });
    await current(1003).waitFor();
    await setStorage("biligumi.apiRelayAutoFallback", "0");
    await load(2, 0.1);
    await io.evaluate(() => { fixture.failNextEpisode = "verify"; });
    await playToEnd();
    const deadline = Date.now() + 6000;
    while (!(await io.evaluate(() => !!fixture.releaseVerification)) && Date.now() < deadline) await wait(30);
    assert.ok(await io.evaluate(() => !!fixture.releaseVerification), "missing episode verification request");
    await page.evaluate(mode => {
      if (mode === "替换播放器") document.querySelector("video").replaceWith(document.createElement("video"));
      else if (mode === "切到另一集") history.pushState({}, "", "/bangumi/play/ep124");
      else window.__INITIAL_STATE__.epInfo.long_title = mode === "正片补齐副标题" ? "情报战" : "第3集 预告片";
    }, mode);
    await io.evaluate(() => fixture.releaseVerification());
    const retry = mode === "正片补齐副标题";
    if (retry) await panel.locator('[data-episode-id="1003"][data-done="1"]').waitFor();
    else await wait(1200);
    log("EP 直链核对写入期间" + mode, retry ? [[1003], [1003]] : [[1003]], await writes());
  }
};
