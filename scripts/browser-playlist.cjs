"use strict";

const { mockAi } = require("./browser-ai.cjs");

module.exports = async function playlist({ page, io, isExt, log, panel, action, requests, readStorage, setStorage, url, video, other, html, loadMedia }) {
  const key = "biligumi.collectionMappings";
  const config = { enabled: true, endpoint: "https://fixture.invalid/v1/chat/completions", key: "fixture-only",
    model: "gpt-6-luna", effort: "low", format: "json_schema" };
  const saved = { "biligumi.ai": isExt ? config : JSON.stringify(config), "biligumi.bindings": "{}",
    "biligumi.whitelist": JSON.stringify([video]), [key]: "{}" };
  const subject = (id, season, count, from) => ({
    id, type: 2, name: "Example S" + season, name_cn: "测试动画 第" + season + "季",
    date: (2020 + season) + "-01-01", platform: "TV", eps: count, total_episodes: count,
    relations: [], episodes: Array.from({ length: count }, (_, i) => ({
      type: 0, id: id * 100 + i + 1, subject_id: id, sort: from + i, ep: i + 1, duration: "00:24:00", name_cn: "章节 " + (i + 1),
    })),
  });
  const subjects = [subject(301, 3, 3, 38), subject(302, 4, 2, 41), subject(303, 5, 2, 43)];
  for (let i = 1; i < subjects.length; i++) {
    subjects[i - 1].relations.push({ id: subjects[i].id, type: 2, relation: "续集" });
    subjects[i].relations.push({ id: subjects[i - 1].id, type: 2, relation: "前传" });
  }
  const parts = ["第三季 第38话 上", "第三季 第38话 下", "39", "幕后花絮", "40（补档）", "S4E1", "S4E2", "第五话预告", "S5E1", "S5E2"];
  const ranges = [
    { first: 1, last: 2, choice: 3, episode: 1, segments: 2 },
    { first: 3, last: 3, choice: 3, episode: 2, segments: 1 },
    { first: 5, last: 5, choice: 3, episode: 3, segments: 1 },
    { first: 6, last: 7, choice: 2, episode: 1, segments: 1 },
    { first: 9, last: 10, choice: 1, episode: 1, segments: 1 },
  ];
  const initial = {
    splitSeason: { subjects }, searches: [], ai: [], requests: [],
    titleReply: { title: "测试动画", seriesTitle: null, season: null, episode: null, episodeTitle: null, kind: "compilation" },
    playlistReply: { choice: 3, videoKind: "single", ranges },
  };
  const open = async (title, labels, values, storage, seconds = 1440, current = 1) => {
    const target = url + "?p=" + current;
    const pages = labels.map((part, i) => ({ page: i + 1, part, duration: seconds }));
    const menu = pages.map(({ page, part }) => '<div class="page-item' + (page === current ? " active" : "") + '">' + part + '</div>').join("");
    let body = html(isExt, video).replaceAll("测试动画 第1集", title)
      .replace('"videos":1,"duration":1440', '"videos":' + (pages.length || 1) + ',"duration":' + seconds
        + (pages.length ? ',"pages":' + JSON.stringify(pages) : ""))
      .replace("<aside", '<div class="multi-p"><div class="page-list">' + menu + '</div></div><aside');
    if (isExt) {
      await page.goto("about:blank");
      await io.evaluate(async ({ storage, values }) => {
        Object.assign(fixture, values);
        await chrome.storage.local.set(storage);
      }, { storage, values });
    } else {
      body = body.replace("<script>", "<script>Object.assign(fixture.store," + JSON.stringify(storage) +
        ");Object.assign(fixture," + JSON.stringify(values) + ");(" + mockAi + ")([]);");
    }
    await page.route(target, route => route.fulfill({ contentType: "text/html; charset=utf-8", body }), { times: 1 });
    await page.goto(target);
    await page.locator("video").evaluate(loadMedia, { seconds, start: 10 });
  };
  if (isExt) await io.evaluate(mockAi, []);
  const title = "测试动画 第三季到第五季 合集";
  await open(title, parts, { ...initial, aiWait: true }, saved);
  const buttons = panel.locator(".biligumi-lite-results [data-action=bind]");
  const enabled = panel.locator(".biligumi-lite-results [data-action=bind]:enabled").first();
  const search = action("search");
  const input = panel.locator('[data-role="search-keyword"]');
  const release = (holdNext = false, status = 0) => io.evaluate(async ({ holdNext, status }) => {
    for (let i = 0; !fixture.aiRelease && i < 250; i++) await new Promise(resolve => setTimeout(resolve, 20));
    if (!fixture.aiRelease) throw new Error("missing held AI request");
    const finish = fixture.aiRelease;
    fixture.aiRelease = null;
    fixture.aiWait = holdNext;
    fixture.aiFail = status;
    finish();
  }, { holdNext, status });
  const mappings = async () => JSON.parse(await readStorage(key))[video.toUpperCase()] || [];
  const count = () => io.evaluate(() => fixture.ai.length);
  const change = async p => page.evaluate(p => {
    document.querySelectorAll(".multi-p .page-item").forEach((row, i) => row.classList.toggle("active", p === i + 1));
    history.pushState({}, "", "?p=" + p);
  }, p);
  const selected = id => panel.locator('[data-episode-id="' + id + '"].current').waitFor();
  const crossThreshold = async () => {
    for (const time of [55, 62]) {
      await page.locator("video").evaluate(async (el, time) => {
        const seeked = new Promise(resolve => el.addEventListener("seeked", resolve, { once: true }));
        el.currentTime = time;
        await seeked;
      }, time);
      await page.waitForTimeout(250);
    }
  };
  await panel.locator('[data-action="search"]:disabled').waitFor();
  log("识别番名时保留输入、设置和刷新", [true, true, true, true], [
    await input.isEditable(), await search.isDisabled(), await action("settings").first().isEnabled(), await action("refresh").isEnabled(),
  ]);
  await input.fill("bgm.tv/subject/301");
  await input.press("Enter");
  log("识别中用条目链接回车不直接绑定，站外打开仍可用", [true, true, "{}"], [
    await search.isDisabled(), await action("open-bangumi-search").isEnabled(), await readStorage("biligumi.bindings"),
  ]);
  await input.fill("手动番名");
  await search.click();
  const manual = panel.locator(".biligumi-search-results [data-action=bind]");
  await manual.first().waitFor();
  log("普通番名可以手动搜索，仅停用结果中的绑定", [true, [true, true, true], true], [
    await search.isEnabled(), await manual.evaluateAll(els => els.map(el => el.disabled)), await action("clear-search").isEnabled(),
  ]);
  await action("clear-search").click();
  await input.fill("");
  await io.evaluate(() => { fixture.searches = []; });
  await release(true);
  await panel.locator(".biligumi-lite-results [data-action=bind]:disabled").first().waitFor();
  const appearance = () => buttons.first().evaluate(el => {
    const style = getComputedStyle(el);
    return [el.disabled, style.backgroundColor, style.cursor, el.title.includes("识别")];
  });
  const openLinks = panel.locator(".biligumi-lite-results .biligumi-lite-open");
  log("等待列表分析时保留候选、打开链接和普通搜索，绑定显示为灰色", [
    [true, "rgb(236, 239, 242)", "wait", true], [true, true], 2, true,
  ], [await appearance(), await buttons.evaluateAll(els => els.map(el => el.disabled)), await openLinks.count(), await search.isEnabled()]);
  await release();
  await enabled.waitFor();
  log("排序完成恢复正常绑定样式", [false, "rgb(255, 255, 255)", "pointer", false], await appearance());
  log("只用主关键词搜索一次，第三名可提到首位，发送整份列表但不绑定", [
    [["测试动画", 8]], parts, ["301", "303"], [], "{}",
  ], [
    await io.evaluate(() => fixture.searches), await io.evaluate(() => fixture.ai[1]?.fields.playlistMatch.parts),
    await buttons.evaluateAll(els => els.map(el => el.dataset.subjectId)), await mappings(), await readStorage("biligumi.bindings"),
  ]);
  await change(6);
  await panel.getByText(/当前 · P6–P7/).waitFor();
  log("未绑定切到下一季，复用已分析列表", [2, "302"], [await count(), await buttons.first().getAttribute("data-subject-id")]);
  await buttons.first().click();
  const confirm = panel.getByRole("button", { name: "绑定播放列表" });
  await confirm.waitFor();
  const message = await panel.locator(".biligumi-inline-confirm-text").innerText();
  log("同一份确认列出切片、跳过的分 P 和跨季范围", [true, true, true, true, []], [
    /P1–P2.*每集 2 段/.test(message), /P6–P7.*第4季/.test(message), /P9–P10.*第5季/.test(message),
    /其余 2 个分 P/.test(message), await mappings(),
  ]);
  await action("inline-confirm-cancel").click();
  log("取消后本地未绑定", [[], "{}"], [await mappings(), await readStorage("biligumi.bindings")]);
  await buttons.first().click();
  await confirm.click();
  await selected(30201);
  log("确认后同时保存五段范围，38 话映射到第三季第一集", [
    [301, 1, 1, 2], [301, 3, 2, 1], [301, 5, 3, 1], [302, 6, 1, 1], [303, 9, 1, 1],
  ], (await mappings()).map(rule => [rule.subjectId, rule.sourceStart, rule.targetStart, rule.segmentCount]));
  for (const [p, ep] of [[2, 30101], [3, 30102], [5, 30103], [10, 30302]]) {
    await change(p);
    await selected(ep);
  }
  await page.waitForTimeout(970);
  log("上下集、补档和跨季切换直接定位，无额外请求或进度写入", [2, []],
    [await count(), (await requests()).filter(row => row.method === "PATCH")]);
  await open(title, parts, initial, { ...saved, [key]: await readStorage(key),
    "biligumi.ai": isExt ? { ...config, enabled: false } : JSON.stringify({ ...config, enabled: false }) });
  await selected(30101);
  await change(4);
  await buttons.first().waitFor();
  log("禁用 AI 后保留已确认映射，花絮没有继承前一集", [0, 0],
    [await count(), await panel.locator(".biligumi-episode.current").count()]);

  // Another tab confirms a playlist after the short menu's last bootstrap
  // refresh. Keep this tab's dialog until the user cancels it.
  const partial = ["EP1", "EP2", "EP1", "EP2"];
  const seasons = { ...initial, splitSeason: { subjects: [subject(301, 1, 2, 1), subject(302, 2, 2, 1)] } };
  await open("测试动画 两季合集", partial, seasons, { ...saved, "biligumi.bindings": JSON.stringify({ [video]: 301 }) }, 120, 3);
  await selected(30101);
  await page.waitForTimeout(5300);
  const beforeRebind = await count();
  await action("unbind").click();
  await action("inline-confirm-cancel").waitFor();
  await setStorage(key, JSON.stringify({ [video.toUpperCase()]: [{
    seasonKey: "playlist", sourceStart: 3, sourceEnd: 4, targetStart: 1, segmentCount: 1,
    subjectId: 302, partTitles: partial.slice(2), targetEpisodeIds: [30201, 30202], autoProgress: true,
  }] }));
  await crossThreshold();
  await action("inline-confirm-cancel").click();
  await selected(30201);
  await page.waitForTimeout(1100);
  log("远端确认播放列表后，取消旧页解绑自动定位新条目，不沿用旧阈值或重复请求", [0, []],
    [(await count()) - beforeRebind, (await requests()).filter(row => row.method === "PATCH")]);
  await crossThreshold();
  await panel.locator('[data-episode-id="30201"][data-done="1"]').waitFor();
  log("重新越过阈值仅标记新条目首集", [30201],
    (await requests()).filter(row => row.method === "PATCH").flatMap(row => row.body.episode_id));

  const mixedParts = ["第一季 第1话", "第一季 第2话", "【OVA】", "剧场版", "【OVA：测试动画S】01", "【OVA：测试动画S】02",
    "第二季 第1话", "第二季 第2话"];
  const edition = (id, label, platform, count) => ({
    ...subject(id, 1, count, 1), name: "", name_cn: "测试动画" + label, platform,
  });
  const mixed = [subject(411, 1, 2, 1), edition(412, " 番外", "OVA", 1), edition(413, " 剧场版", "剧场版", 1),
    edition(414, "S", "OVA", 2), subject(415, 2, 2, 1)];
  for (const [from, to, forward, back] of [[0, 2, "总集篇", "全集"], [0, 3, "续集", "前传"], [3, 4, "续集", "前传"]]) {
    mixed[from].relations.push({ id: mixed[to].id, type: 2, relation: forward });
    mixed[to].relations.push({ id: mixed[from].id, type: 2, relation: back });
  }
  await open("测试动画 两季全集 含 OVA 和剧场版", mixedParts, {
    ...initial, splitSeason: { subjects: mixed.reverse() },
    playlistReply: { choice: 1, videoKind: "single", ranges: [[1, 2], [3, 3], [4, 4], [5, 6], [7, 8]]
      .map(([first, last], i) => ({ first, last, choice: i + 1, episode: 1, segments: 1 })) },
  }, saved);
  await enabled.waitFor();
  await change(4);
  await panel.getByText(/当前 · P4 · 1 话/).waitFor();
  log("未绑的剧场版显示待确认，不写映射或进度", ["413", true, false, [], []], [
    await buttons.first().getAttribute("data-subject-id"),
    (await panel.innerText()).includes("AI 已匹配 P4「剧场版」，映射待确认"),
    (await panel.innerText()).includes("无法识别为正片"), await mappings(),
    (await requests()).filter(row => row.method === "PATCH"),
  ]);
  await buttons.first().click();
  await confirm.waitFor();
  const mixedMessage = await panel.locator(".biligumi-inline-confirm-text").innerText();
  log("泛称 OVA 不影响剧场版、具名 OVA 和两季正片的确认", [true, true, true, []],
    [/P4.*剧场版.*当前第 1 集/.test(mixedMessage), /P5–P6.*测试动画S/.test(mixedMessage), /其余 1 个分 P/.test(mixedMessage), await mappings()]);
  await confirm.click();
  await selected(41301);
  await change(3);
  await panel.getByText(/「【OVA】」尚未映射/).waitFor();
  log("跳过的 OVA 没有沿用剧场版的匹配或进度", [false, 0],
    [(await panel.innerText()).includes("映射待确认"), await panel.locator(".biligumi-episode.current").count()]);
  for (const [p, ep] of [[1, 41101], [4, 41301], [6, 41402], [7, 41501]]) {
    await change(p);
    await selected(ep);
  }
  log("独立作品从各自第一集起算，保留原始 P 号", [[411, 1], [413, 4], [414, 5], [415, 7]],
    (await mappings()).map(rule => [rule.subjectId, rule.sourceStart]));

  // An AV page can receive the entire menu after the first title result.
  // The old upload's unowned promo card must not identify the playing P.
  const avUrl = url.replace(video, "av123") + "?p=2";
  const avData = { ...saved, "biligumi.whitelist": JSON.stringify(["123456"]) };
  const avFixture = { ...initial, splitSeason: { subjects: [subject(733, 1, 3, 1)] },
    titleReply: { ...initial.titleReply, kind: "preview", season: 1 } };
  const avBody = html(isExt, video).replaceAll("测试动画 第1集", "测试动画（预告+正片）")
    .replace('"videos":1', '"videos":2,"aid":123')
    .replace("<aside", '<div class="video-episode-card__info-playing">上一个投稿 PV</div><aside');
  const openAv = async (target, body) => {
    if (isExt) {
      await page.goto("about:blank");
      await io.evaluate(async ({ data, settings }) => {
        Object.assign(fixture, data);
        await chrome.storage.local.set(settings);
      }, { data: avFixture, settings: avData });
    } else {
      body = body.replace("<script>", "<script>Object.assign(fixture.store," + JSON.stringify(avData)
        + ");Object.assign(fixture," + JSON.stringify(avFixture) + ");(" + mockAi + ")([]);");
    }
    await page.route(target, route => route.fulfill({ contentType: "text/html; charset=utf-8", body }), { times: 1 });
    await page.goto(target);
    await page.locator("video").evaluate(loadMedia, { seconds: 120, start: 3 });
    await enabled.waitFor();
  };
  await openAv(avUrl, avBody);
  await io.evaluate(() => {
    fixture.titleReply = { ...fixture.titleReply, kind: "main" };
    fixture.aiWait = true;
  });
  await page.evaluate(() => {
    document.querySelector(".video-episode-card__info-playing").remove();
    const menu = document.createElement("div");
    menu.className = "multi-p";
    menu.innerHTML = '<div class="page-list"><div class="page-item">预告片</div><div class="page-item active">夏日来信</div></div>';
    document.querySelector(".left-container").appendChild(menu);
  });
  await release();
  await enabled.click();
  await panel.locator(".biligumi-episode").first().waitFor();
  log("AV 的 P2 晚到时只核对新标题，不把旧预告保存为正片的排除项", [[[2, "", ""], [2, "夏日来信", ""]], []], [
    await io.evaluate(() => fixture.ai.filter(row => !row.schema).map(({ fields }) =>
      [fields.partNumber, fields.partTitle, fields.selectedVideo])),
    Object.keys(JSON.parse(await readStorage("biligumi.bindings"))).filter(name => name.startsWith("ai-extra:")),
  ]);

  // A flat list can give every P the same markup as an upload. Its first
  // row is the P1 neighbor even if it is the first match for this BV.
  const podUrl = avUrl + "&menu=linked";
  const podLinks = ["预告片", "夏日来信"].map((text, i) =>
    '<div class="video-pod__item simple" href="/video/' + video + '/?p=' + (i + 1)
      + '"><div class="simple-base-item normal' + (i ? ' active' : '') + '"><span class="title">'
      + text + '</span></div></div>').join("");
  const podBody = avBody.replace('<div class="video-episode-card__info-playing">上一个投稿 PV</div>',
    '<div class="video-pod"><div class="video-pod__list">' + podLinks + '</div></div>');
  await openAv(podUrl, podBody);
  log("同一 BV 的第一行只作为 P1 邻项，不充当当前 P2 的投稿标题", [[2, "夏日来信", "", [[1, "预告片"]]]],
    await io.evaluate(() => fixture.ai.filter(row => !row.schema).map(({ fields }) =>
      [fields.partNumber, fields.partTitle, fields.collectionUploads?.currentTitle || "",
        fields.nearbyParts?.map(part => [part.partNumber, part.partTitle])])));

  const long = { ...initial, splitSeason: { subjects: [subject(305, 1, 6, 1)] },
    playlistReply: { choice: 1, videoKind: "multi", ranges: [] } };
  await open("测试动画 第一季 01–06话 一口气看完", [], long, { ...saved,
    "biligumi.longVideoEpisodeOffsets": JSON.stringify({ "mid:123456": 0 }) }, 8800);
  await buttons.first().click();
  await panel.locator(".biligumi-episode").first().waitFor();
  await page.waitForTimeout(1100);
  log("明确的长视频范围免去多集询问，保留用户选择绑定，不新增模型请求", [0, 2],
    [await panel.locator(".biligumi-long-video-bind-prompt").count(), await count()]);
  const extended = { ...initial, splitSeason: { subjects: [subject(731, 1, 6, 1)] },
    titleReply: { ...initial.titleReply, kind: "main", season: 1, episode: 2 },
    playlistReply: { choice: 1, videoKind: "single", ranges: [], episodeSpan: null } };
  await open("测试动画 第一季 第2集 加长放送", [], extended, { ...saved,
    "biligumi.longVideoEpisodeGuess": "1", "biligumi.longVideoEpisodeModes": "{}" }, 7200.25);
  await enabled.click();
  await selected(73102);
  log("略超两小时的单集使用播放器时长核对，自动模式不覆盖单集判断", [7200.25, "{}", 2], [
    await io.evaluate(() => fixture.ai[1]?.fields.playlistMatch?.videoDurationSeconds),
    await readStorage("biligumi.longVideoEpisodeModes"), await count(),
  ]);
  const tail = { ...initial, splitSeason: { subjects: [subject(306, 3, 12, 1)] },
    playlistReply: { choice: 1, videoKind: "multi", ranges: [],
      episodeSpan: { start: 7, end: 12, evidence: "第七回一路看到季终" } } };
  await open("测试动画 第三季 下半场 · 第七回一路看到季终 reaction", [], tail, { ...saved,
    "biligumi.longVideoEpisodeOffsets": JSON.stringify({ "mid:123456": 0 }),
    "biligumi.longVideoEpisodeGuess": "1", "biligumi.longVideoEpisodeModes": "{}" }, 8640);
  await enabled.click();
  await selected(30607);
  const hint = await panel.locator(".biligumi-long-video-hint-text").innerText();
  log("单 P 内的语义范围从第七集开始，仅预览且不保存播放列表或模式", [true, true, [], "{}", 2], [
    hint.includes("7–12"), hint.includes("不会自动标记"), await mappings(),
    await readStorage("biligumi.longVideoEpisodeModes"), await count(),
  ]);
  const third = tail.splitSeason.subjects[0];
  await open("测试动画 第三季 从开篇连播到终幕", [], tail, { ...saved,
    "biligumi.bindings": JSON.stringify({ [video]: third.id }),
    "biligumi.bindingSubjects": JSON.stringify({ [third.id]: { names: [third.name, third.name_cn], totalEpisodes: 12 } }),
    "biligumi.longVideoEpisodeGuess": "1", "biligumi.longVideoEpisodeModes": "{}" }, 17280);
  await panel.getByText(/AI 判断未能通过本地校验/).waitFor();
  log("模型引用其他标题时保留多集询问，自动识别不保存模式", ["{}", 1], [
    await readStorage("biligumi.longVideoEpisodeModes"), await count(),
  ]);
  const existing = subject(304, 1, 3, 1);
  const switching = { ...initial, splitSeason: { subjects: [existing] },
    titleReply: { ...initial.titleReply, title: "第一部作品", kind: "main", season: 1, episode: 1 },
    playlistReply: { choice: 1, videoKind: "single", ranges: [] } };
  await open("第一部 动画", ["序幕", "回归", "终章"], switching, saved, 120);
  await enabled.waitFor();
  await change(2);
  await page.waitForFunction(() => {
    const box = document.querySelector("#biligumi-connector-panel");
    return box && !box.inert && box.querySelector('[data-role="search-keyword"]')?.value === "";
  });
  await change(1);
  await page.evaluate(() => { document.title = "(99+) " + document.title; });
  await enabled.waitFor();
  log("快速返回相同分 P 时未读数变化，恢复原候选且不重复请求番名和章节", ["第一部作品", [1, 1]], [
    await input.inputValue(), await io.evaluate(() => fixture.ai.map(row => row.fields.partNumber)),
  ]);
  await open("第一部 动画", ["序幕", "回归", "终章"], { ...switching, aiWait: true }, saved, 120);
  await io.evaluate(async () => {
    for (let i = 0; !fixture.aiRelease && i < 250; i++) await new Promise(resolve => setTimeout(resolve, 20));
    if (!fixture.aiRelease) throw new Error("missing initial title request");
    fixture.titleReply = { ...fixture.titleReply, title: "第二部新片名" };
  });
  await page.evaluate(() => {
    document.querySelector("h1").textContent = "第二部 动画";
    document.title = "第二部 动画_哔哩哔哩_bilibili";
    window.__INITIAL_STATE__.videoData.title = "第二部 动画";
    document.querySelector(".video-pod").textContent = "第二部 动画";
    document.querySelector(".multi-p .page-item").textContent = "第一话 重生";
  });
  await release();
  await enabled.waitFor();
  await input.fill("手动搜索草稿");
  await page.evaluate(() => { document.title = "(1) " + document.title; });
  await page.waitForTimeout(1100);
  log("同一网址晚到的标题只使用新番名核对列表，未读提示不重发请求或覆盖草稿", [
    [["第一部 动画", "序幕", false], ["第二部 动画", "第一话 重生", false], ["第二部 动画", "第一话 重生", true]],
    ["第二部新片名"], "手动搜索草稿",
  ], [
    await io.evaluate(() => fixture.ai.map(({ fields: f }) => [f.videoTitle, f.partTitle, !!f.playlistMatch])),
    await io.evaluate(() => fixture.searches.map(([term]) => term)), await input.inputValue(),
  ]);
  const extras = { ...initial, splitSeason: { subjects: [existing, subjects[0]] },
    titleReply: { ...initial.titleReply, kind: "preview" }, playlistReply: { choice: 2 } };
  await open("测试动画 新作公开", ["新作公开", "第1集", "第2集 CM"], extras, saved, 60);
  await enabled.waitFor();
  const promoCalls = await io.evaluate(() => fixture.ai);
  log("模型判断为预告后只推荐所属作品，不请求集数或播放列表", [2, "anime_subject", [], "304", 0], [
    promoCalls.length, promoCalls[1]?.schema, promoCalls[1]?.fields.playlistMatch.parts,
    await buttons.first().getAttribute("data-subject-id"), await action("ai-recognize").count(),
  ]);
  await buttons.first().click();
  const nonMain = panel.getByText("非正片", { exact: true });
  await nonMain.waitFor();
  await page.waitForTimeout(1100);
  log("预告绑定后保留手动操作，不高亮、不另发章节请求或写入映射", [2, 0, 0, true, []], [
    await count(), await panel.locator(".biligumi-episode.current").count(), await action("ai-recognize").count(),
    await action("toggle-episode").first().isEnabled(), await mappings(),
  ]);
  const teaser = { ...initial, splitSeason: { subjects: [existing] },
    titleReply: { ...initial.titleReply, kind: "preview", episode: 2 },
    playlistReply: { choice: 1, videoKind: "single", ranges: [] } };
  const teaserParts = ["第1集", "第2集 先行公开"];
  const teaserTitle = "测试动画 第一季";
  await open(teaserTitle, teaserParts, teaser, saved, 120, 2);
  await enabled.waitFor();
  await enabled.click();
  await nonMain.waitFor();
  const callsAtBind = await count();
  await setStorage("biligumi.whitelist", JSON.stringify([video, other]));
  await page.waitForTimeout(1200);
  await crossThreshold();
  const teaserProgress = async () => [await nonMain.count(), await panel.locator(".biligumi-episode.current").count(),
    await count(), (await requests()).filter(row => row.method === "PATCH")];
  log("白名单新增其他视频不丢失模型的预告判断或重复识别", [1, 0, callsAtBind, []], await teaserProgress());
  const teaserStorage = { ...saved, "biligumi.bindings": await readStorage("biligumi.bindings"),
    "biligumi.bindingSubjects": await readStorage("biligumi.bindingSubjects") };
  await open(teaserTitle, teaserParts, teaser, teaserStorage, 120, 2);
  await nonMain.waitFor();
  await crossThreshold();
  log("重开仅由模型识别的预告，跨过阈值不误写正片", [1, 0, 0, []], await teaserProgress());
  await panel.locator('[data-episode-id="30402"]').click();
  await panel.locator('[data-episode-id="30402"][data-done="1"]').waitFor();
  log("预告仍允许用户手动标记指定章节", [30402],
    (await requests()).filter(row => row.method === "PATCH").flatMap(row => row.body.episode_id));
  await change(1);
  await selected(30401);
  await action("unbind").first().click();
  await action("inline-confirm-accept").click();
  await input.waitFor();
  const unbound = JSON.parse(await readStorage("biligumi.bindings"));
  log("从正片解除整条 BV 的绑定时同步移除 P2 的非正片判断", [false, []],
    [Boolean(unbound[video]), Object.keys(unbound).filter(key => key.startsWith("ai-extra:"))]);
  await open("测试动画 第1–2集 + PV", ["第1话", "第2集 Official Trailer", "第2话"], {
    ...initial, splitSeason: { subjects: [existing] },
  }, { ...saved, "biligumi.bindings": JSON.stringify({ [video]: 304 }) });
  await selected(30401);
  await change(2);
  await nonMain.waitFor();
  await page.waitForTimeout(1050);
  log("混合合集切至英文预告时清除高亮，不尝试匹配数字", [0, 0, 0], [
    await count(), await panel.locator(".biligumi-episode.current").count(), await action("ai-recognize").count(),
  ]);
  await change(3);
  await selected(30402);
  log("切回正片恢复集数，预告未写进度或占用集号", [0, 0, []], [
    await nonMain.count(), await count(), (await requests()).filter(row => row.method === "PATCH"),
  ]);
  const labels = ["第一夜", "第二夜", "第三夜"];
  const bound = { ...initial, splitSeason: { subjects: [existing] },
    playlistReply: { choice: 1, videoKind: "single", ranges: [
      { first: 1, last: 3, choice: 1, episode: 1, segments: 1 },
    ] } };
  await open("测试动画 第一季", labels, bound, { ...saved, "biligumi.bindings": JSON.stringify({ [video]: 304 }),
    "biligumi.bindingSubjects": JSON.stringify({ 304: { names: [existing.name, existing.name_cn], totalEpisodes: 3 } }) });
  await selected(30401);
  await change(3);
  await selected(30403);
  const analyzed = await io.evaluate(() => fixture.ai);
  log("已绑定的模糊标题只发送一次分 P 和正片章节，切换后沿用且不保存映射",
    [1, labels, [1, 2, 3], false, [], []],
    [analyzed.length, analyzed[0]?.fields.playlistMatch?.parts,
      analyzed[0]?.fields.playlistMatch?.chapters?.map(row => row.sort), JSON.stringify(analyzed).includes("30401"),
      await mappings(), await io.evaluate(() => fixture.searches)]);
  const reordered = { ...initial, playlistReply: { choice: null, videoKind: null, ranges: [] } };
  await open("测试动画 第一季", [], { ...reordered, aiWait: true }, saved);
  await release(true);
  await panel.locator(".biligumi-lite-results [data-action=bind]:disabled").first().waitFor();
  await input.fill("301");
  await release(false, 504);
  await enabled.waitFor();
  log("AI 超时后恢复候选和条目 ID 绑定，保留草稿", [true, "301", true], [
    await search.isEnabled(), await input.inputValue(), (await panel.innerText()).includes("AI 超时"),
  ]);
  await io.evaluate(() => { fixture.aiFail = 0; fixture.aiWait = true; });
  await action("ai-recognize").click();
  await panel.locator(".biligumi-lite-results [data-action=bind]:disabled").first().waitFor();
  log("重试期间条目 ID 和绑定同步置灰", [true, true], [await search.isDisabled(), await buttons.last().isDisabled()]);
  await release();
  await enabled.waitFor();
  log("模型拿不准时保留搜索原顺序", ["303", "302"], await buttons.evaluateAll(els => els.map(el => el.dataset.subjectId)));

  const empty = { ...initial, splitSeason: { subjects: [] } };
  await open(title, parts, empty, saved);
  await panel.getByText(/没有找到自动候选/).waitFor();
  log("主关键词无搜索结果时停止，不更换别名重搜", [[["测试动画", 8]], 1],
    [await io.evaluate(() => fixture.searches), await count()]);

  const incomplete = structuredClone(initial);
  incomplete.splitSeason.subjects[1].relations = [{ id: 303, type: 2, relation: "续集" }];
  await open(title, parts, incomplete, saved);
  await buttons.first().click();
  await panel.getByText(/无法核对所有条目/).waitFor();
  log("缺少反向前传关系时不能整表保存", [0, [], "{}"], [
    await confirm.count(), await mappings(), await readStorage("biligumi.bindings"),
  ]);
  await action("inline-confirm-cancel").click();
  await buttons.first().waitFor();
  log("取消常规绑定不写入任何条目", [[], "{}"], [await mappings(), await readStorage("biligumi.bindings")]);

  const season = { ...initial, splitSeason: { subjects: [subject(306, 3, 4, 1)] },
    playlistReply: { choice: 1, videoKind: "single", ranges: [
      { first: 1, last: 4, choice: 1, episode: 1, segments: 1 },
    ] } };
  await open("测试动画 第三季", ["S3E1", "S3E2", "S3E3", "S3E4"], season, saved);
  await buttons.first().click();
  await confirm.waitFor();
  log("显式季号从第一集开始也可直接核对整段", [true, 0, []], [
    /P1–P4.*第3季.*第 1–4 集/.test(await panel.locator(".biligumi-inline-confirm-text").innerText()),
    await panel.locator("[data-role=collection-binding-start]").count(), await mappings(),
  ]);
  await confirm.click();
  await selected(30601);
  await change(4);
  await selected(30604);
  log("显式季号保存后切到末尾不重复分析", [1, 2], [(await mappings()).length, await count()]);
  const episodeIds = [30601, 30602, 30603, 30604];
  log("播放列表保存核对过的章节 ID", episodeIds, (await mappings())[0].targetEpisodeIds);
  const snapshot = { ...saved, [key]: await readStorage(key) };
  const shifted = structuredClone(season);
  const updated = shifted.splitSeason.subjects[0];
  updated.total_episodes = updated.eps = 5;
  updated.episodes.unshift({ ...updated.episodes[0], id: 30600, sort: 0, ep: 0, name_cn: "序章" });
  for (const [data, expected] of [[season, [30602]], [shifted, []]]) {
    await open("测试动画 第三季", ["S3E1", "S3E2", "S3E3", "S3E4"], data, snapshot, 120, 2);
    if (expected.length) await selected(30602);
    else await panel.getByText(/章节与绑定时不一致/).waitFor();
    await crossThreshold();
    if (expected.length) await panel.locator('[data-episode-id="30602"][data-done="1"]').waitFor();
    else await page.waitForTimeout(600);
    log(expected.length ? "重开 P2 只标记确认的章节" : "补入 EP0 后暂停映射，保留手动操作",
      [expected, expected, true, episodeIds], [
        await panel.locator(".biligumi-episode.current").evaluateAll(rows => rows.map(row => Number(row.dataset.episodeId))),
        (await requests()).filter(row => row.method === "PATCH").flatMap(row => row.body.episode_id),
        await action("toggle-episode").first().isEnabled(), (await mappings())[0].targetEpisodeIds,
      ]);
  }

  const shortTitle = "测试动画 第三季 合集";
  const shortParts = ["第三季 第1集", "第三季第2集初遇", "第3集预告片"];
  const shortList = { ...initial, splitSeason: { subjects: [subject(313, 3, 3, 1)] },
    titleReply: { ...initial.titleReply, title: "测试动画 第3季", kind: "main", season: 3, episode: 2 },
    playlistReply: { choice: 1, videoKind: "single", ranges: [
      { first: 1, last: 2, choice: 1, episode: 1, segments: 1 },
    ] } };
  await open(shortTitle, shortParts, shortList, saved, 120, 2);
  await enabled.click();
  await panel.getByRole("button", { name: "常规绑定", exact: true }).click();
  await selected(31302);
  const partKey = "bili:" + video.toUpperCase() + ":p2";
  const partStorage = { ...saved, "biligumi.bindings": await readStorage("biligumi.bindings"),
    "biligumi.bindingSubjects": await readStorage("biligumi.bindingSubjects") };
  const marked = async () => (await requests()).filter(row => row.method === "PATCH").flatMap(row => row.body.episode_id);
  await crossThreshold();
  await panel.locator('[data-episode-id="31302"][data-done="1"]').waitFor();
  log("短列表 P2 常规绑定可独立记进度", [313, [31302]], [
    JSON.parse(partStorage["biligumi.bindings"])[partKey], await marked(),
  ]);
  await open(shortTitle, shortParts, { ...shortList, titleReply: { ...shortList.titleReply, episode: 1 } }, partStorage, 120);
  await enabled.click();
  await confirm.click();
  await selected(31301);
  const combined = { ...partStorage, [key]: await readStorage(key), "biligumi.bindings": await readStorage("biligumi.bindings") };
  await open(shortTitle, shortParts, shortList, combined, 120, 2);
  await selected(31302);
  await crossThreshold();
  await panel.locator('[data-episode-id="31302"][data-done="1"]').waitFor();
  log("只给 P1 绑定播放列表后 P2 保持原来的独立进度", [[shortParts[0]], 313, [31302]], [
    (await mappings()).flatMap(row => row.partTitles), JSON.parse(combined["biligumi.bindings"])[partKey], await marked(),
  ]);
  await action("unbind").first().click();
  await action("inline-confirm-accept").click();
  await input.waitFor();
  const removed = { ...combined, [key]: await readStorage(key), "biligumi.bindings": await readStorage("biligumi.bindings") };
  await open(shortTitle, shortParts, shortList, removed, 120, 2);
  await enabled.waitFor();
  await crossThreshold();
  log("解除 P2 手绑后不再自动记录，P1 映射仍在", [false, [1], []], [
    Boolean(JSON.parse(removed["biligumi.bindings"])[partKey]), (await mappings()).map(row => row.sourceStart), await marked(),
  ]);

  for (const first of [1, 0]) {
    const entry = subject(314, 1, 4, first);
    for (const episode of entry.episodes) episode.ep = episode.sort;
    const complete = { ...initial, splitSeason: { subjects: [entry] },
      titleReply: { ...initial.titleReply, title: entry.name_cn, kind: "main", season: 1, episode: 2 },
      playlistReply: { choice: 1, videoKind: "single", ranges: [
        { first: 1, last: 4, choice: 1, episode: 1, segments: 1 },
      ] } };
    await open("测试动画 第一季", ["第1集", "第2集", "第3集", "第4集"], complete, saved, 120, 2);
    await enabled.click();
    if (first === 0) {
      await confirm.waitFor();
      log("从 1 编号的整季遇到 EP0，保存前提示 P2 实际是第 1 集", [true, [], "{}"], [
        /当前第 1 集/.test(await panel.locator(".biligumi-inline-confirm-text").innerText()), await mappings(),
        await readStorage("biligumi.bindings"),
      ]);
      await confirm.click();
    }
    await selected(31402);
    await crossThreshold();
    await panel.locator('[data-episode-id="31402"][data-done="1"]').waitFor();
    log(first ? "普通整季保留直接绑定" : "确认整季 EP0 映射后 P2 不多记一集", [first ? 0 : 1, 2, [31402]], [
      (await mappings()).length, await count(), (await requests()).filter(row => row.method === "PATCH").flatMap(row => row.body.episode_id),
    ]);
  }

  const numbered = async (current, total, season, ranges) => {
    const labels = Array.from({ length: total }, (_, i) => season === 1 ? "(" + (i + 1) + ")" : "0" + (i + 1));
    const hits = [subject(310 + season, season, total, 1)];
    if (season === 2) hits.unshift(subject(311, 1, 13, 1));
    await open(season === 1 ? "测试动画 周更 全12话" : "【测试动画 第二季】01-09话", labels, {
      ...initial, splitSeason: { subjects: hits },
      titleReply: { ...initial.titleReply, title: season === 1 ? "测试动画" : hits.at(-1).name_cn,
        kind: season === 1 ? "main" : "compilation", season: season === 1 ? null : season, episode: current },
      playlistReply: { choice: 1, videoKind: season === 1 ? "single" : null, ranges },
    }, saved, 1759, current);
    await enabled.waitFor();
    const calls = await io.evaluate(() => fixture.ai);
    log("数字标题 P" + current + " 仍提交完整列表，不自动绑定", [
      2, labels[current - 1], "anime_playlist", labels, current, [], "{}",
    ], [
      calls.length, calls[0]?.fields.partTitle, calls[1]?.schema, calls[1]?.fields.playlistMatch?.parts,
      calls[1]?.fields.partNumber, await mappings(), await readStorage("biligumi.bindings"),
    ]);
  };
  // A shifted or empty response must not be replaced with a synthetic whole season.
  await numbered(3, 12, 1, [{ first: 3, last: 3, choice: 1, episode: 1, segments: 1 }]);
  log("模型只返回 P3 时不扩展为整季", [true, false], [
    (await panel.innerText()).includes("当前 · P3"), (await panel.innerText()).includes("当前 · P1–P12"),
  ]);
  await buttons.first().click();
  await panel.getByRole("button", { name: "常规绑定", exact: true }).waitFor();
  log("P3 对第 1 集与章节编号冲突，保留常规绑定选择", [true, 0, []], [
    (await panel.locator(".biligumi-inline-confirm-text").innerText()).includes("未保存播放列表映射"),
    await confirm.count(), await mappings(),
  ]);
  await action("inline-confirm-cancel").click();
  await numbered(5, 9, 2, []);
  log("第二季唯一同名但 AI 返回空范围时提示重试", [true, false, "312"], [
    (await panel.innerText()).includes("未识别集数"), (await panel.innerText()).includes("当前 · P1–P9"),
    await buttons.first().getAttribute("data-subject-id"),
  ]);
  await numbered(5, 9, 2, [{ first: 1, last: 9, choice: 1, episode: 1, segments: 1 }]);
  log("完整的第二轮回复正常显示整季", true, (await panel.innerText()).includes("当前 · P1–P9"));

  const { title: censored, keyword, hits, links, related } = require("../tests/fixtures/ai-recovery.json");
  const censoredParts = Array.from({ length: 25 }, (_, i) => "学习资料第二季-" + (i + 1));
  const recovery = {
    ...initial, splitSeason: { hits, subjects: [{ ...hits[0], relations: links }, ...related] },
    titleReply: { ...initial.titleReply, title: "", kind: "unknown" },
    playlistReply: { choice: 7, videoKind: "single", ranges: [
      { first: 1, last: 13, choice: 7, episode: 1, segments: 1 },
      { first: 14, last: 25, choice: 8, episode: 1, segments: 1 },
    ] },
  };
  const ids = () => buttons.evaluateAll(els => els.map(el => Number(el.dataset.subjectId)));
  await open(censored, censoredParts, recovery, saved, 2370);
  await enabled.waitFor();
  const match = await io.evaluate(() => fixture.ai[1]?.fields.playlistMatch);
  log("首次无番名时复用本地搜索，补入两篇续集再核对一次", [
    [[keyword, 8]], 2, { keyword, season: 2 }, [13, 12], censoredParts, false,
  ], [
    await io.evaluate(() => fixture.searches), await count(), match?.recovery, match?.candidates.slice(-2).map(c => c.episodes),
    match?.parts, /373247|444557|https?:/.test(JSON.stringify(match)),
  ]);
  log("纠正后推荐第二季两篇，保留手动确认", [[373247, 444557], related[0].name_cn, [], "{}"],
    [await ids(), await input.inputValue(), await mappings(), await readStorage("biligumi.bindings")]);
  await change(14);
  await panel.getByText(/当前 · P14–P25/).waitFor();
  log("确认前切至 P14 复用原分析，后篇置顶", [2, [444557, 373247], related[1].name_cn, []],
    [await count(), await ids(), await input.inputValue(), await mappings()]);
  await change(1);
  await panel.getByText(/当前 · P1–P13/).waitFor();
  await buttons.first().click();
  await confirm.waitFor();
  const prompt = await panel.locator(".biligumi-inline-confirm-text").innerText();
  log("零话计入正片，后篇特别篇不占分 P", [true, true, []], [
    /P1–P13.*第 0–12 集/.test(prompt), /P14–P25.*第 1–12 集/.test(prompt), await mappings(),
  ]);
  await confirm.click();
  await selected(1212094);
  for (const [p, ep] of [[13, 1233193], [14, 1233194], [25, 1233205]]) {
    await change(p);
    await selected(ep);
  }
  log("跨越 EP0 和分篇边界，按已确认范围定位，未重复调用或写入进度", [2, 2, []],
    [(await mappings()).length, await count(), (await requests()).filter(row => row.method === "PATCH")]);

  const wrong = { ...recovery, titleReply: { ...recovery.titleReply, title: "无转 第二季", season: 2 },
    playlistReply: { choice: 1, videoKind: "single", ranges: [] } };
  await open(censored, censoredParts, wrong, saved, 2370);
  await enabled.waitFor();
  await action("ai-recognize").waitFor();
  log("模型照抄缩写再错选第一季第 2 部分时保留本地结果，不循环识别", [
    [325585, 8249], keyword, true, 2, [], "{}",
  ], [await ids(), await input.inputValue(), (await panel.innerText()).includes("未识别番名"),
    await count(), await mappings(), await readStorage("biligumi.bindings")]);

  await open(censored, censoredParts, { ...recovery, splitSeason: { hits: [], subjects: [] } }, saved);
  await panel.getByText(/没有找到自动候选/).waitFor();
  log("首次失败且本地搜索无结果时不重搜也不再次调用模型", [[[keyword, 8]], 1], [
    await io.evaluate(() => fixture.searches), await count(),
  ]);

  const single = { ...recovery, splitSeason: { hits: [hits[7]], subjects: [hits[7]] },
    playlistReply: { choice: 1, videoKind: "single", ranges: [] } };
  await open("【无-转】 4K超清修复无删减完整版", [], single, saved);
  await enabled.waitFor();
  log("没有季号且只有一个候选也能复核番名", [2, hits[7].name_cn, "{}"],
    [await count(), await input.inputValue(), await readStorage("biligumi.bindings")]);

  await open(censored, censoredParts, { ...recovery, aiFail: 504 }, saved, 2370);
  await enabled.waitFor();
  log("接口超时直接回退到本地规则", [1, [[keyword, 2]], true], [
    await count(), await io.evaluate(() => fixture.searches), (await panel.innerText()).includes("AI 超时"),
  ]);
  await io.evaluate(() => {
    fixture.aiFail = 0;
    fixture.playlistReply.choice = 3;
    for (const row of fixture.playlistReply.ranges) row.choice -= 4;
  });
  await action("ai-recognize").click();
  await panel.getByText(/当前 · P1–P13/).waitFor();
  log("手动重试复用现有候选，确认前不写入", [2, [[keyword, 2]], [373247, 444557], 0, []], [
    await count(), await io.evaluate(() => fixture.searches), await ids(), await action("ai-recognize").count(), await mappings(),
  ]);
};
