"use strict";

const measured = require("../tests/fixtures/ai-titles.json");
// Replay the reported language mismatch even if the new prompt would prevent it.
const workTitle = "弱气MAX的大小姐 极致软弱 居然不小心接受了精明铁腕未婚夫的赌约";
const videoTitle = `『第12话 ${workTitle}』`;
const languageCase = {
  fields: { ...measured[0].fields, videoTitle, pageTitle: videoTitle + "_哔哩哔哩_bilibili", partTitle: videoTitle },
  expected: { title: workTitle, seriesTitle: null, season: null, episode: 12, episodeTitle: null, kind: "main" },
  modelTitle: "弱気MAX令嬢なのに、辣腕婚約者様の賭けに乗ってしまった",
};
// Replay the reported P3 selection with a missing episode in the model reply.
const numberCase = {
  bvid: "BV1wnUizLE8M",
  fields: { ...measured[0].fields, videoTitle: "(3)", pageTitle: "(3)_哔哩哔哩_bilibili", partTitle: "(3)", partNumber: 3,
    nearbyParts: [1, 2, 4, 5].map(n => ({ partNumber: n, partTitle: "(" + n + ")" })) },
  expected: { title: "测试番名", seriesTitle: null, season: null, episode: null, episodeTitle: null, kind: "main" },
};
const fixtures = [...measured, languageCase, numberCase];

// Expose only the test form to Playwright, without a test hook in the installed scripts.
function inspectForm() {
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (options) {
    const root = attach.call(this, options);
    if (this.matches("[data-role=ai-options]")) window.testForm = root;
    return root;
  };
}

function mockAi(results) {
  const send = globalThis.fetch;
  fixture.ai = [];
  const target = "https://fixture.invalid/v1/chat/completions";
  if (globalThis.chrome?.permissions) {
    chrome.permissions.contains = async ({ origins }) => origins.join() === "https://fixture.invalid/*";
  }
  globalThis.fetch = async (url, init) => {
    if (url !== target) return send(url, init);
    const body = JSON.parse(init.body);
    const fields = JSON.parse(body.messages[1].content);
    const authorized = new Headers(init.headers).get("authorization") === "Bearer fixture-only";
    fixture.ai.push({ fields, authorized, effort: body.reasoning_effort, model: body.model });
    const held = fixture.aiWait;
    if (held) await new Promise(resolve => { fixture.aiRelease = resolve; });
    if (fixture.aiFail) return Response.json({ error: "fixture" }, { status: 503 });
    const match = results.find(row => row.fields.videoTitle === fields.videoTitle);
    const result = (match?.modelTitle ? { ...match.expected, title: match.modelTitle } : match?.expected)
      || { title: held ? "过期识别" : "86", seriesTitle: null, season: 1, episode: 2, episodeTitle: "重逢", kind: "main" };
    return Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] });
  };
}

module.exports = async function ai({ ctx, page, io, isExt, log, panel, action, requests, setStorage, readStorage,
  url, video, other, html, switchBV }) {
  const key = "biligumi.ai";
  const listKey = "biligumi.whitelist";
  const config = { enabled: false, endpoint: "https://fixture.invalid/v1/chat/completions", key: "fixture-only",
    model: "gpt-6-luna", effort: "low", format: "json_schema" };
  const stored = isExt ? config : JSON.stringify(config);
  const on = { ...config, enabled: true };
  const enabled = isExt ? on : JSON.stringify(on);
  const readConfig = async () => isExt ? readStorage(key) : JSON.parse(await readStorage(key));
  const calls = () => io.evaluate(() => fixture.ai);
  const recognize = action("ai-recognize");
  const result = panel.locator(".biligumi-ai strong");
  const progress = panel.locator("[data-role=progress]");
  const bindings = () => readStorage("biligumi.bindings");
  const holdRequest = async () => {
    await io.evaluate(() => { fixture.aiWait = true; fixture.aiRelease = null; });
    await recognize.click();
    await io.evaluate(async () => {
      for (let i = 0; !fixture.aiRelease && i < 80; i++) await new Promise(resolve => setTimeout(resolve, 20));
      if (!fixture.aiRelease) throw new Error("missing AI request");
    });
  };
  const releaseRequest = () => io.evaluate(() => { fixture.aiWait = false; fixture.aiRelease(); });

  if (isExt) await io.evaluate(mockAi, fixtures);
  else await page.addInitScript(inspectForm);
  await page.goto(url);
  if (!isExt) await io.evaluate(mockAi, fixtures);
  await progress.waitFor();
  log("未启用时没有 AI 操作按钮和请求", [0, 0], [await recognize.count(), (await calls()).length]);

  await action("settings").first().click();
  const host = page.locator("[data-role=ai-options]");
  await host.waitFor();
  let options = page;
  if (isExt) {
    const opened = ctx.waitForEvent("page", { timeout: 6000 });
    await host.locator("button").click();
    options = await opened;
    await options.waitForURL(/chrome-extension:.*options\.html/);
    options.setDefaultTimeout(5500);
    await options.waitForLoadState();
    await options.evaluate(() => {
      chrome.permissions.request = async ({ origins }) => origins.join() === "https://fixture.invalid/*";
      window.testForm = chrome.dom.openOrClosedShadowRoot(document.getElementById("ai-settings"));
      if (!window.testForm) throw new Error("AI form did not mount on the options page");
      window.fixture = {};
      window.fetch = async () => { throw new Error("unmocked request"); };
    });
    await options.evaluate(mockAi, fixtures);
  }
  await options.waitForFunction(() => window.testForm && !testForm.querySelector("fieldset").disabled);
  const field = name => options.evaluateHandle(name => testForm.querySelector("#" + name), name);
  const status = text => options.waitForFunction(text => testForm.querySelector("#status").textContent.includes(text), text);
  log("AI 开关默认关闭", false, await (await field("enabled")).isChecked());
  await (await field("endpoint")).fill("https://fixture.invalid");
  await (await field("key")).fill(config.key);
  await (await field("effort")).selectOption("low");
  await (await field("save")).click();
  await status("设置已保存，AI 识别已关闭");
  await page.waitForTimeout(1050);
  log("独立保存模型和强度，密钥不回填", ["closed", "", config, 0],
    [await options.evaluate(() => testForm.mode), await (await field("key")).inputValue(), await readConfig(), (await calls()).length]);
  await (await field("endpoint")).fill("https://another.invalid/");
  await (await field("test")).click();
  await status("重新输入对应的 API Key");
  log("更换地址不能沿用旧密钥", [config, 0], [await readConfig(), (await calls()).length]);
  await (await field("endpoint")).fill("https://fixture.invalid");
  await (await field("model")).selectOption("");
  await (await field("model-id")).fill("vendor/custom");
  await (await field("effort")).selectOption("high");
  await (await field("test")).click();
  await status("已连通");
  const testCall = await options.evaluate(() => fixture.ai.at(-1));
  log("自定义模型测试仅提交内置示例且不保存", ["vendor/custom", "high", true, config],
    [testCall.model, testCall.effort, testCall.fields.videoTitle.includes("示例动画"), await readConfig()]);
  await (await field("clear")).click();
  await (await field("cancel")).click();
  log("取消清除时保留配置", config, await readConfig());
  await (await field("clear")).click();
  await (await field("confirm-clear")).click();
  await status("已清除 AI 配置");
  log("清除配置会删除本地密钥", true, (await readStorage(key)) == null);
  await (await field("enabled")).check();
  await (await field("endpoint")).fill("https://fixture.invalid");
  await (await field("key")).fill(config.key);
  await (await field("effort")).selectOption("low");
  await (await field("save")).click();
  await status("已保存并开启");
  log("主动开启并保存才生效", on, await readConfig());
  await setStorage(key, stored);
  await (await field("endpoint")).fill("https://fixture.invalid");
  await (await field("save")).click();
  await status("另一页已修改");
  log("旧设置页不能覆盖新的密钥和模型", config, await readConfig());
  if (isExt) await options.close();
  await page.locator("#biligumi-connector-settings").click({ position: { x: 8, y: 8 } });
  await host.waitFor({ state: "detached" });

  const before = await bindings();
  const current = () => panel.locator(".biligumi-episode.current").allTextContents();
  const old = [await progress.inputValue(), before];
  await io.evaluate(() => { fixture.ai = []; });
  await setStorage(key, enabled);
  await result.waitFor();
  await recognize.evaluate(el => el.click());
  await action("toggle-panel").click();
  await action("toggle-panel").click();
  await page.evaluate(() => history.replaceState({}, "", "?spm_id_from=changed"));
  await page.waitForTimeout(1050);
  log("当前选集只识别一次，跟踪参数、重绘和合成点击不重发", 1, (await calls()).length);
  await action("ai-locate").click();
  log("AI 优先高亮第二集，不直接写进度和绑定", [["02"], ...old, "1002", []],
    [await current(), await progress.inputValue(), await bindings(),
      await page.evaluate(() => document.activeElement.dataset.episodeId),
      (await requests()).filter(row => row.method === "PATCH")]);
  await holdRequest();
  await page.evaluate(() => {
    window.staleAI = false;
    new MutationObserver(() => {
      if (document.querySelector(".biligumi-ai strong")?.textContent === "过期识别") window.staleAI = true;
    }).observe(document.body, { subtree: true, childList: true });
  });
  await switchBV(other, "另一部动画 第1集");
  await releaseRequest();
  await panel.locator('[data-episode-id="2001"]').waitFor();
  await result.waitFor();
  log("旧视频迟到的结果被丢弃", [false, "86"], [await page.evaluate(() => window.staleAI), await result.textContent()]);
  log("切换 BV 自动发出新请求", [3, "另一部动画 第1集"], [(await calls()).length, (await calls()).at(-1).fields.videoTitle]);
  await holdRequest();
  await setStorage(listKey, "[]");
  await action("add-whitelist").waitFor();
  await releaseRequest();
  await action("toggle-standalone-search").click();
  await page.waitForTimeout(1000);
  log("撤销白名单后丢弃在途结果并隐藏重试", [false, 0, 4],
    [await page.evaluate(() => window.staleAI), await recognize.count(), (await calls()).length]);
  await setStorage(listKey, JSON.stringify([other]));
  await result.waitFor();
  log("重新加入白名单后识别当前播放页", 5, (await calls()).length);
  await switchBV(video, "测试动画 第1集");
  await action("add-whitelist").waitFor();
  await page.waitForTimeout(1100);
  log("切到已绑定但不在白名单的视频不发请求", [0, 5], [await recognize.count(), (await calls()).length]);
  await setStorage(listKey, JSON.stringify(["123456"]));
  await result.waitFor();
  log("UP 主 UID 白名单也可触发识别", [6, "测试动画 第1集"], [(await calls()).length, (await calls()).at(-1).fields.videoTitle]);
  await setStorage(key, stored);
  await recognize.waitFor({ state: "detached" });

  for (const item of [...fixtures, null]) {
    const bvid = item?.bvid || video;
    const title = item?.fields.videoTitle || "合集";
    const data = { [key]: enabled, "biligumi.bindings": "{}", "biligumi.whitelist": JSON.stringify([bvid]) };
    let body = html(isExt, bvid).replaceAll("测试动画 第1集", title);
    if (item?.fields.selectedVideo) {
      body = body.replace('<div class="video-pod">' + title + '</div>',
        '<div class="video-pod"><div class="video-pod__header"><a href="/channel/collectiondetail">' +
        item.fields.collectionTitle + '</a></div><div class="video-pod__list">' +
        '<div class="video-pod__item simple" data-key="' + other + '"><div class="simple-base-item normal"><div class="title">预告片</div></div></div>' +
        '<div class="video-pod__item simple" data-key="' + bvid + '"><div class="simple-base-item normal active"><div class="title">' +
        title + '</div></div></div></div></div>');
    }
    if (item === numberCase) {
      const pages = Array.from({ length: 13 }, (_, i) => ({ page: i + 1, part: i === 12 ? "(周更)" : "(" + (i + 1) + ")" }));
      body = body.replace('"videos":1', '"videos":13,"pages":' + JSON.stringify(pages));
    }
    if (!item) {
      body = body.replace('"videos":1', '"videos":2,"pages":[{"part":"第01话"},{"part":"第02话 重逢"}],"ugc_season":{"title":"选集"}');
    }
    if (isExt) {
      await io.evaluate(async data => {
        fixture.ai = [];
        fixture.requests = [];
        await chrome.storage.local.set(data);
      }, data);
    } else {
      body = body.replace("<script>", "<script>Object.assign(fixture.store," + JSON.stringify(data) + ");(" +
        mockAi + ")(" + JSON.stringify(fixtures) + ");");
    }
    const target = url.replace(video, bvid) + (item === numberCase ? "?p=3" : item ? "?spm_id_from=private" : "?p=2");
    await page.route(target, route => route.fulfill({ contentType: "text/html; charset=utf-8", body }), { times: 1 });
    await page.goto(target);
    const input = panel.locator('[data-role="search-keyword"]');
    const edited = item === fixtures[1] || !item;
    if (edited) await input.fill("保留草稿");
    await result.waitFor();
    const expectedFields = item?.fields || { ...fixtures[0].fields, pageTitle: "合集_哔哩哔哩_bilibili", videoTitle: "合集",
      collectionTitle: "选集", partTitle: "第02话 重逢", partNumber: 2, nearbyParts: [{ partNumber: 1, partTitle: "第01话" }] };
    log("单次请求只发送当前标题、选集与相邻分 P " + bvid,
      [{ fields: expectedFields, authorized: true, model: config.model, effort: config.effort }], await calls());
    const term = item === fixtures[0] ? "猫猫的自言自语" : item?.expected.seriesTitle || item?.expected.title || "86";
    const displayedEpisode = item === numberCase ? 3 : item?.expected.episode ?? 2;
    log("返回集数、更新默认词并保留已有草稿 " + bvid, [item?.expected.title || "86", edited ? "保留草稿" : term, true, false],
      [await result.textContent(), await input.inputValue(),
        (await panel.locator(".biligumi-ai").textContent()).includes("第 " + displayedEpisode + " 集"),
        (await panel.innerText()).includes("MCE汉化组")]);
    await panel.locator(".biligumi-lite-results").waitFor();
    const auto = (await requests()).filter(row => row.p === "/v0/search/subjects");
    log("AI 成功前不搜索本地清洗词 " + bvid, [item === fixtures[0] ? term : item?.expected.title || "86"],
      auto.map(row => row.body.keyword));
    if (item === languageCase) {
      log("模型擅自改为日文时，保留中文番名和第 12 集，不追加请求", [false, [workTitle], 1], [
        (await panel.innerText()).includes(item.modelTitle), await action("ai-search").allTextContents(), (await calls()).length,
      ]);
    }
    if (item === numberCase) {
      log("模型漏报集号时根据连续分 P 标题提示第 3 集，不追加请求", [true, 1], [
        (await panel.locator(".biligumi-ai").textContent()).includes("第 3 集（根据分 P 标题）"), (await calls()).length,
      ]);
    }
    if (item === fixtures[0]) {
      await action("ai-dismiss").click();
      await action("ai-expand").click();
      log("收起和展开保留 AI 建议且不重发", [term, 1, 1], [await input.inputValue(), (await calls()).length,
        (await requests()).filter(row => row.p === "/v0/search/subjects").length]);
    }
    await panel.locator(".biligumi-ai").getByRole("button", { name: term, exact: true }).click();
    await panel.locator(".biligumi-search-results").getByText("新番名", { exact: true }).first().waitFor();
    const searches = (await requests()).filter(row => row.p === "/v0/search/subjects");
    log("手动搜索词不会触发直接绑定 " + term, [term, "{}"], [searches.at(-1)?.body.keyword, await bindings()]);
    if (!item) {
      await io.evaluate(() => { fixture.aiFail = true; });
      await page.evaluate(() => history.pushState({}, "", "?p=1"));
      await panel.locator(".biligumi-ai-error").waitFor();
      await panel.locator(".biligumi-lite-results").waitFor();
      const local = (await requests()).filter(row => row.p === "/v0/search/subjects").at(-1).body.keyword;
      log("切 P 自动调用，失败后使用本地规则", [2, 1, "第01话", "合集"],
        [(await calls()).length, (await calls()).at(-1).fields.partNumber, (await calls()).at(-1).fields.partTitle, local]);
      await io.evaluate(() => { fixture.aiFail = false; });
      await recognize.click();
      await result.waitFor();
      const retried = await calls();
      const neighbors = [{ partNumber: 2, partTitle: "第02话 重逢" }];
      log("切 P 与手动重试均使用更新后的邻集", [3, neighbors, neighbors],
        [retried.length, retried[1].fields.nearbyParts, retried[2].fields.nearbyParts]);
    }
    await setStorage(key, stored);
    await result.waitFor({ state: "detached" });
    await recognize.waitFor({ state: "detached" });
  }
};
