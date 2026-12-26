"use strict";

const measured = require("../tests/fixtures/ai-titles.json");
const archive = require("../tests/fixtures/ai-numbered-parts.json");
const split = require("../tests/fixtures/ai-split-season.json");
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
  bvid: archive.bvid,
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
  fixture.modelReads = [];
  const target = "https://fixture.invalid/v1/chat/completions";
  if (globalThis.chrome?.permissions) {
    chrome.permissions.contains = async ({ origins }) => !fixture.noPermission && origins.join() === "https://fixture.invalid/*";
  }
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://fixture.invalid/v1/models")) {
      const path = new URL(url).pathname;
      fixture.modelReads.push([path, init.method, init.body == null,
        new Headers(init.headers).get("authorization") === "Bearer fixture-only"]);
      if (fixture.holdCatalog) await new Promise(resolve => { fixture.releaseCatalog = resolve; });
      if (fixture.badCatalog) return Response.json({ error: "fixture-only" }, { status: 401 });
      if (fixture.holdDetails) {
        if (path === "/v1/models") return Response.json({ data: [{ id: "fixture/reasoner" }] });
        await new Promise(resolve => { fixture.releaseDetails = resolve; });
        return Response.json({ id: "fixture/reasoner", reasoning_efforts: ["other"] });
      }
      if (path === "/v1/models/other%2Fmodel") {
        return Response.json({ id: "other/model", reasoning_effort: { enum: ["adaptive", "deep"] } });
      }
      if (path !== "/v1/models") return Response.json({}, { status: 404 });
      return Response.json({ data: [
        { id: "fixture/reasoner", supported_reasoning_efforts: ["low", "high"] },
        { id: "other/model" }, { id: "plain" }, { id: "fixture/reasoner" },
      ] });
    }
    if (fixture.splitSeason && String(url).startsWith("https://api.bgm.tv/")) {
      const { pathname, searchParams } = new URL(url);
      const subjects = fixture.splitSeason.subjects;
      // Deliberately put the second part first in the search response.
      if (pathname === "/v0/search/subjects") {
        (fixture.searches ||= []).push([JSON.parse(init.body).keyword, Number(searchParams.get("limit"))]);
        const data = fixture.splitSeason.hits || subjects.map(({ episodes, relations, ...subject }) => subject).reverse();
        return Response.json({ data: data.slice(0, Number(searchParams.get("limit")) || data.length), total: data.length });
      }
      if (!init?.method || init.method === "GET") {
        for (const { episodes, relations, ...subject } of subjects) {
          const id = String(subject.id);
          if (pathname === "/v0/subjects/" + id) return Response.json(subject);
          if (pathname === "/v0/subjects/" + id + "/subjects") return Response.json(relations);
          if (pathname === "/v0/episodes" && searchParams.get("subject_id") === id) {
            const limit = Number(searchParams.get("limit")) || 200;
            const rows = searchParams.get("type") === "0" ? episodes.filter(ep => ep.type === 0) : episodes;
            return Response.json({ data: rows.slice(0, limit), total: rows.length, limit, offset: 0 });
          }
          if (pathname.endsWith("/collections/" + id)) return Response.json({ type: 1, tags: [], private: false });
          if (pathname.endsWith("/collections/" + id + "/episodes")) return Response.json({ data: [], total: 0 });
        }
      }
    }
    if (fixture.numberedParts && String(url).startsWith("https://api.bgm.tv/") && (!init?.method || init.method === "GET")) {
      const { pathname, searchParams } = new URL(url);
      const { subject, episodes } = fixture.numberedParts;
      const list = data => Response.json({ data, total: data.length, limit: 200, offset: 0 });
      if (pathname === "/v0/subjects/" + subject.id) return Response.json(subject);
      if (pathname === "/v0/episodes" && searchParams.get("subject_id") === String(subject.id)) return list(episodes);
      if (pathname.endsWith("/collections/" + subject.id)) return Response.json({ type: 1, tags: [], private: false });
      if (pathname.endsWith("/collections/" + subject.id + "/episodes")) return list([]);
    }
    if (url !== target) return send(url, init);
    const body = JSON.parse(init.body);
    const fields = JSON.parse(body.messages[1].content);
    const authorized = new Headers(init.headers).get("authorization") === "Bearer fixture-only";
    fixture.ai.push({ fields, authorized, effort: body.reasoning_effort, model: body.model,
      ...(fields.chapterMatch || fields.playlistMatch ? { schema: body.response_format?.json_schema?.name } : {}) });
    const held = fixture.aiWait;
    const titleReply = fixture.titleReply;
    if (held) await new Promise(resolve => { fixture.aiRelease = resolve; });
    if (fixture.aiFail) return Response.json({ error: "fixture" }, { status: fixture.aiFail });
    const match = results.find(row => row.fields.videoTitle === fields.videoTitle);
    const result = fields.playlistMatch ? fixture.playlistReply || { choice: 2, videoKind: "single", ranges: [
      { first: 1, last: 11, choice: 2, episode: 1, segments: 1 },
      { first: 12, last: 19, choice: 1, episode: 1, segments: 1 },
    ] }
      : fields.chapterMatch ? { choice: held ? 1 : fixture.noMatch ? null : 2 }
      : fields.videoTitle === "【新番】葬送的芙莉莲 第03话" ? {
        title: fixture.emptySampleTitle ? "" : "葬送的芙莉莲", seriesTitle: null, kind: "main", season: 1, episode: 3, episodeTitle: null,
      }
      : fixture.splitSeason ? titleReply || { title: "从零开始的异世界生活 第四季", seriesTitle: null, kind: "compilation",
        episode: null, season: 4, episodeTitle: null }
      : (match?.modelTitle ? { ...match.expected, title: match.modelTitle } : match?.expected)
      || { title: held ? "过期识别" : "86", seriesTitle: null, season: 1, episode: 2, episodeTitle: "重逢", kind: "main" };
    if (fixture.noMatch && !fields.chapterMatch && !fields.playlistMatch) result.episode = null;
    return Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] });
  };
}

module.exports = async function ai({ ctx, page, io, isExt, log, panel, action, requests, setStorage, readStorage,
  url, video, other, html, switchBV, loadMedia }) {
  const key = "biligumi.ai";
  const listKey = "biligumi.whitelist";
  const config = { enabled: false, endpoint: "https://fixture.invalid/v1/chat/completions", key: "fixture-only",
    model: "fixture/reasoner", effort: "low", format: "json_schema" };
  const stored = isExt ? config : JSON.stringify(config);
  const on = { ...config, enabled: true };
  const enabled = isExt ? on : JSON.stringify(on);
  const readConfig = async () => isExt ? readStorage(key) : JSON.parse(await readStorage(key));
  const calls = () => io.evaluate(() => fixture.ai);
  const issue = panel.locator(".biligumi-foot .biligumi-foot-issue");
  const recognize = issue.locator('[data-action="ai-recognize"]');
  const aiUi = () => panel.locator('.biligumi-ai, .biligumi-foot-issue, [data-action^="ai-"]').count();
  const currentId = () => panel.locator(".biligumi-episode.current").getAttribute("data-episode-id");
  const progress = panel.locator("[data-role=progress]");
  const bindings = () => readStorage("biligumi.bindings");
  const holdRequest = async trigger => {
    await io.evaluate(() => { fixture.aiWait = true; fixture.aiRelease = null; });
    await trigger();
    await io.evaluate(async () => {
      for (let i = 0; !fixture.aiRelease && i < 250; i++) await new Promise(resolve => setTimeout(resolve, 20));
      if (!fixture.aiRelease) throw new Error("missing AI request");
    });
  };
  const releaseRequest = () => io.evaluate(() => { fixture.aiWait = false; fixture.aiRelease(); });

  if (isExt) await io.evaluate(mockAi, fixtures);
  else await page.addInitScript(inspectForm);
  await page.goto(url);
  if (!isExt) await io.evaluate(mockAi, fixtures);
  await progress.waitFor();
  log("未启用时没有 AI 操作按钮和请求", [0, 0], [await aiUi(), (await calls()).length]);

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
  const choices = name => options.evaluate(name => [...testForm.querySelector("#" + name).options].map(el => el.value.trim()).filter(Boolean), name);
  const reads = () => options.evaluate(() => fixture.modelReads);
  const modelStatus = text => options.waitForFunction(text => testForm.querySelector("#models-status").textContent.includes(text), text);
  const modelReady = () => options.waitForFunction(() => testForm.querySelector("#model").options.length === 5);
  log("新配置没有预填地址、模型或推理强度", ["", "", [], [], []],
    [await (await field("endpoint")).inputValue(), await (await field("key")).inputValue(), await choices("model"), await choices("effort"), await reads()]);
  await (await field("endpoint")).fill("https://fixture.invalid");
  await options.waitForTimeout(730);
  log("只输入地址不发请求", [], await reads());
  if (isExt) await options.evaluate(() => { fixture.noPermission = true; });
  await (await field("key")).fill(config.key);
  if (isExt) {
    await modelStatus("授权并获取");
    log("未授权时不自动发送密钥", [], await reads());
    await options.evaluate(() => { fixture.noPermission = false; });
    await (await field("refresh")).click();
  }
  await modelReady();
  log("从服务读取并去重，不替用户选择模型或发送识别请求",
    [[["/v1/models", "GET", true, true]], ["fixture/reasoner", "other/model", "plain"], "", []],
    [await reads(), await choices("model"), await (await field("model")).inputValue(), await options.evaluate(() => fixture.ai)]);
  await (await field("model")).selectOption(config.model);
  log("只显示当前模型声明的推理强度", ["low", "high"], await choices("effort"));
  await (await field("effort")).selectOption("low");
  await (await field("model")).press("ArrowDown");
  await options.waitForFunction(() => testForm.querySelector("#effort").textContent.includes("adaptive"));
  log("未声明强度时读取选中模型的详情，切换模型时重置强度",
    [["/v1/models/other%2Fmodel", "GET", true, true], ["adaptive", "deep"], ""],
    [(await reads()).at(-1), await choices("effort"), await (await field("effort")).inputValue()]);
  await (await field("model")).press("ArrowDown");
  await options.waitForFunction(() => testForm.querySelector("#effort-note").textContent.includes("未获取到")
    && !testForm.querySelector("#refresh").disabled);
  log("接口不返回推理档位时使用模型默认", [[], ""], [await choices("effort"), await (await field("effort")).inputValue()]);
  await (await field("model")).selectOption(config.model);
  await (await field("effort")).selectOption("low");
  await (await field("save")).click();
  await status("设置已保存，AI 识别已关闭");
  await page.waitForTimeout(1050);
  log("独立保存模型和强度，密钥不回填", ["closed", "", config, 0],
    [await options.evaluate(() => testForm.mode), await (await field("key")).inputValue(), await readConfig(), (await calls()).length]);
  await options.evaluate(() => { fixture.holdDetails = true; });
  await (await field("refresh")).click();
  await options.waitForFunction(() => fixture.releaseDetails != null);
  await (await field("save")).click();
  await options.waitForFunction(() => !testForm.querySelector("fieldset").disabled);
  await options.evaluate(() => { fixture.holdDetails = false; fixture.releaseDetails(); });
  await options.waitForTimeout(100);
  log("读取模型详情时保存保留当前强度，迟到的详情不会覆盖选择", [config, "low", false],
    [await readConfig(), await (await field("effort")).inputValue(), await (await field("effort")).isDisabled()]);
  await (await field("endpoint")).fill("https://another.invalid/");
  await (await field("test")).click();
  await status("重新输入对应的 API Key");
  log("更换地址不能沿用旧密钥", [config, 0], [await readConfig(), (await calls()).length]);
  await (await field("endpoint")).fill("https://fixture.invalid");
  await options.evaluate(() => { fixture.badCatalog = true; });
  await (await field("refresh")).click();
  await modelStatus("请检查 API Key");
  log("刷新失败不暴露服务端错误或密钥", false, await options.evaluate(() => testForm.textContent.includes("fixture-only")));
  await options.evaluate(() => { fixture.badCatalog = false; });
  // A partial model ID can also be the exact name of a different model.
  // A refresh already in flight must not turn it into a selection, or
  // throw away a half-entered custom reasoning level.
  const typeDuringRefresh = async (name, text) => {
    await options.evaluate(() => { fixture.holdCatalog = true; });
    await (await field("refresh")).click();
    await options.waitForFunction(() => fixture.releaseCatalog != null);
    const input = await field(name);
    await input.fill(text);
    await options.evaluate(() => {
      fixture.holdCatalog = false;
      fixture.releaseCatalog();
      delete fixture.releaseCatalog;
    });
    await options.waitForFunction(() => !testForm.querySelector("#refresh").disabled);
    return [await input.isVisible(), await input.inputValue()];
  };
  await (await field("model")).selectOption(" ");
  log("刷新列表时保留输入中的模型 ID", [true, "plain"], await typeDuringRefresh("model-id", "plain"));
  await (await field("model-id")).fill("vendor/custom");
  await (await field("effort")).selectOption(" ");
  log("刷新列表时保留手填的推理强度", [true, "h"], await typeDuringRefresh("effort-id", "h"));
  await (await field("effort-id")).fill("high");
  await (await field("test")).click();
  await status("已连通 · 葬送的芙莉莲 · 第 3 集");
  const testCall = await options.evaluate(() => fixture.ai.at(-1));
  log("自定义模型测试仅提交内置示例且不保存", ["vendor/custom", "high", "【新番】葬送的芙莉莲 第03话", config],
    [testCall.model, testCall.effort, testCall.fields.videoTitle, await readConfig()]);
  await options.evaluate(() => { fixture.emptySampleTitle = true; });
  await (await field("test")).click();
  await status("接口已响应，但未能识别内置示例");
  log("示例无匹配时说明接口已响应，设置保持原样", config, await readConfig());
  await options.evaluate(() => { fixture.emptySampleTitle = false; });
  await (await field("clear")).click();
  await (await field("cancel")).click();
  log("取消清除时保留配置", config, await readConfig());
  await (await field("clear")).click();
  await (await field("confirm-clear")).click();
  await status("已清除 AI 配置");
  log("清除配置会删除本地密钥", true, (await readStorage(key)) == null);
  log("清除后恢复空表单", ["", [], []], [await (await field("endpoint")).inputValue(), await choices("model"), await choices("effort")]);
  await (await field("enabled")).check();
  await options.evaluate(() => { fixture.holdCatalog = true; });
  await (await field("key")).fill(config.key);
  const beforeUrl = (await reads()).length;
  await (await field("endpoint")).focus();
  await options.keyboard.type("https://fixture.invalid");
  await options.waitForTimeout(750);
  log("先填密钥时等待网址输入完成", [config.key.length, beforeUrl],
    [(await (await field("key")).inputValue()).length, (await reads()).length]);
  await (await field("endpoint")).press("Tab");
  await options.waitForFunction(() => fixture.releaseCatalog != null);
  const readCount = (await reads()).length;
  await (await field("endpoint")).fill("https://fixture.invalid/another/v1");
  await options.evaluate(() => { fixture.holdCatalog = false; fixture.releaseCatalog(); });
  await options.waitForTimeout(750);
  log("更换同域路径会清空未保存密钥，丢弃旧列表且不向新地址转发",
    ["", [], readCount], [await (await field("key")).inputValue(), await choices("model"), (await reads()).length]);
  await (await field("endpoint")).fill("https://fixture.invalid");
  await (await field("key")).fill(config.key);
  await modelReady();
  await (await field("model")).selectOption(config.model);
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
  await action("toggle-panel").click();
  await action("toggle-panel").click();
  await page.evaluate(() => history.replaceState({}, "", "?spm_id_from=changed"));
  await page.waitForTimeout(1050);
  log("已绑定且有明确集号，重绘不增加提示或模型请求", [0, 0], [await aiUi(), (await calls()).length]);
  log("已绑定直接高亮第一集，不写进度和绑定", [["01"], ...old, "1001", []],
    [await current(), await progress.inputValue(), await bindings(), await currentId(),
      (await requests()).filter(row => row.method === "PATCH")]);
  await holdRequest(() => page.evaluate(() => {
    document.querySelector("h1").textContent = document.querySelector(".video-pod").textContent =
      window.__INITIAL_STATE__.videoData.title = "测试动画 未知副标题";
    document.title = "测试动画 未知副标题_哔哩哔哩_bilibili";
    window.staleAI = false;
    new MutationObserver(() => {
      if (document.querySelector('[data-episode-id="2001"].current')) window.staleAI = true;
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  }));
  log("等待模型时不显示提示或重试按钮", 0, await aiUi());
  log("已绑定时识别章节不影响手动进度、选集或解绑", [true, true, true, true], [
    await progress.isEditable(), await action("save-progress").isEnabled(), await action("toggle-episode").first().isEnabled(),
    await action("unbind").first().isEnabled(),
  ]);
  await switchBV(other, "另一部动画 待确认");
  await releaseRequest();
  await panel.locator('[data-episode-id="2002"].current').waitFor();
  log("旧视频迟到的结果被丢弃", [false, 0], [await page.evaluate(() => window.staleAI), await aiUi()]);
  const matched = await calls();
  log("切换已绑定 BV 仅请求章节选择，候选来自对应的 Bangumi 条目",
    [["anime_chapter", "测试动画", [1, 2]], ["anime_chapter", "另一部动画", [1, 1.5, 2, 3]]],
    matched.map(({ schema, fields }) => [schema, fields.chapterMatch?.subjectTitle,
      fields.chapterMatch?.candidates.map(row => row.episode)]));
  log("模型选择第二个候选时按 ID 高亮第 1.5 集，不写进度", ["2002", []], [
    await currentId(), (await requests()).filter(row => row.method === "PATCH")]);

  await page.evaluate(() => { document.title = "(1) " + document.title; });
  await page.waitForTimeout(1250);
  log("标签页未读数变化保留已选章节，不重发计费请求", [["01.5"], 0, 2],
    [await current(), await aiUi(), (await calls()).length]);

  await io.evaluate(() => { fixture.noMatch = true; });
  await setStorage(key, stored);
  await setStorage(key, enabled);
  await recognize.waitFor();
  log("无唯一章节时仅在底栏显示未识别集数，保留进度和状态链接", [true, 0, 2, true, []], [
    (await issue.textContent()).includes("未识别集数"), await panel.locator(".biligumi-ai").count(),
    await panel.locator(".biligumi-foot a").count(), (await panel.locator(".biligumi-foot").innerText()).includes("已看"), await current()]);
  await recognize.evaluate(el => el.click());
  log("合成点击不能触发计费重试", 3, (await calls()).length);
  await io.evaluate(() => { fixture.noMatch = false; });
  await holdRequest(() => recognize.click());
  log("开始重试即清除底栏提示", 0, await aiUi());
  await setStorage(listKey, "[]");
  await action("add-whitelist").waitFor();
  await releaseRequest();
  await action("toggle-standalone-search").click();
  await page.waitForTimeout(1000);
  log("撤销白名单后丢弃在途结果并隐藏重试", [false, 0, 4],
    [await page.evaluate(() => window.staleAI), await aiUi(), (await calls()).length]);
  await setStorage(listKey, JSON.stringify([other]));
  await panel.locator('[data-episode-id="2002"].current').waitFor();
  log("重新加入白名单后识别当前播放页", 5, (await calls()).length);
  await switchBV(video, "测试动画 第1集");
  await action("add-whitelist").waitFor();
  await page.waitForTimeout(1100);
  log("切到已绑定但不在白名单的视频不发请求", [0, 5], [await aiUi(), (await calls()).length]);
  await setStorage(listKey, JSON.stringify(["123456"]));
  await panel.locator('[data-episode-id="1001"].current').waitFor();
  log("UP 主 UID 白名单也可触发本地匹配", [5, 0], [(await calls()).length, await aiUi()]);
  await page.evaluate(bv => {
    history.pushState({}, "", "/video/" + bv + "/");
    document.querySelector("h1").textContent = document.querySelector(".video-pod").textContent = "待确认的新作品";
    // The tab still names the previous video, now with an unread count.
    document.title = "(1) " + document.title;
  }, other);
  await action("add-whitelist").waitFor();
  await page.waitForTimeout(1050);
  log("切换 BV 后旧 UP 卡片和上一页资料不授权发送新标题", [5, 0], [(await calls()).length, await aiUi()]);
  await action("settings").first().click();
  const ownerSlider = page.locator("[data-role=settings-auto-watch-threshold]");
  const ownerOffset = page.locator("[data-role=settings-long-video-offset]");
  await ownerSlider.waitFor();
  log("等待新 UP 时仅暂停来源相关输入", [true, true, true],
    [await ownerSlider.isDisabled(), await ownerOffset.isDisabled(), await page.locator("[data-role=settings-oped-skip-seconds]").isEditable()]);
  const previousThresholds = await readStorage("biligumi.autoWatchThresholds");
  await setStorage("biligumi.autoWatchThresholds", '{"123456":90}');
  await page.evaluate(() => {
    const anchor = document.querySelector(".up-info-container a");
    anchor.replaceWith(anchor.cloneNode(true));
  });
  await panel.locator('[data-episode-id="2002"].current').waitFor();
  await page.waitForFunction(() => document.querySelector("[data-role=settings-auto-watch-threshold]")?.value === "90");
  log("卡片确认后原地恢复阈值与 UP 起点", [true, true], [await ownerSlider.isEnabled(), await ownerOffset.isEnabled()]);
  await ownerSlider.press("Escape");
  await ownerSlider.waitFor({ state: "detached" });
  await setStorage("biligumi.autoWatchThresholds", previousThresholds);
  log("主标题已换但标签滞后时，旧作品不会混入新章节请求", ["", false],
    [(await calls()).at(-1).fields.pageTitle, JSON.stringify((await calls()).at(-1).fields).includes("测试动画 第1集")]);
  await page.evaluate(() => { document.title = "待确认的新作品_哔哩哔哩_bilibili"; });
  await page.waitForTimeout(1100);
  log("新卡片确认同一 UP 后继续识别，未提交进度", [6, "待确认的新作品", []],
    [(await calls()).length, (await calls()).at(-1).fields.videoTitle, (await requests()).filter(row => row.method === "PATCH")]);
  await setStorage(key, stored);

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
    const edited = item === fixtures[1];
    if (edited) await input.fill("保留草稿");
    await panel.locator(".biligumi-lite-results").waitFor();
    const expectedFields = item ? { ...item.fields } : { ...fixtures[0].fields, pageTitle: "合集_哔哩哔哩_bilibili", videoTitle: "合集",
      collectionTitle: "选集", partTitle: "第02话 重逢", partNumber: 2, nearbyParts: [{ partNumber: 1, partTitle: "第01话" }] };
    if (expectedFields.selectedVideo) {
      expectedFields.collectionUploads = { currentTitle: expectedFields.selectedVideo, otherTitles: ["预告片"], currentPartCount: 1 };
      delete expectedFields.selectedVideo;
    }
    log("单次请求区分同合集投稿和内部分 P " + bvid,
      [{ fields: expectedFields, authorized: true, model: config.model, effort: config.effort }], await calls());
    const term = item === fixtures[0] ? "猫猫的自言自语" : item?.expected.title || "86";
    log("静默更新默认词并保留已有草稿 " + bvid, [edited ? "保留草稿" : item ? term : "", 0, false],
      [await input.inputValue(), await aiUi(), /AI 识别|MCE汉化组/.test(await panel.innerText())]);
    const auto = (await requests()).filter(row => row.p === "/v0/search/subjects");
    log("AI 成功前不搜索本地清洗词 " + bvid, [term], auto.map(row => row.body.keyword));
    if (item === languageCase) {
      log("模型擅自改为日文时保留中文搜索词，不追加请求", [false, workTitle, 1], [
        (await panel.innerText()).includes(item.modelTitle), await input.inputValue(), (await calls()).length,
      ]);
    }
    if (item === numberCase) {
      log("连续分 P 标题可确定集号时不提示缺失，不追加请求", [0, 1], [await issue.count(), (await calls()).length]);
    }
    if (item === fixtures[0]) {
      await action("toggle-panel").click();
      await action("toggle-panel").click();
      log("折叠面板再展开保留搜索词且不重发", [term, 1, 1], [await input.inputValue(), (await calls()).length,
        (await requests()).filter(row => row.p === "/v0/search/subjects").length]);
    }
    if (item) {
      await action("search").click();
      await panel.locator(".biligumi-search-results").getByText("新番名", { exact: true }).first().waitFor();
      const searches = (await requests()).filter(row => row.p === "/v0/search/subjects");
      log("手动搜索使用当前输入 " + term, [edited ? "保留草稿" : term, "{}"], [searches.at(-1)?.body.keyword, await bindings()]);
    } else {
      log("数字番名仅用于候选搜索，不预填绑定命令", ["", "{}"], [await input.inputValue(), await bindings()]);
    }
    if (item === numberCase) {
      await page.locator("video").evaluate(loadMedia, { seconds: 1440, start: 10 });
      await io.evaluate(() => {
        fixture.numberedParts = {
          subject: { id: 202, type: 2, name: "测试番名", name_cn: "测试番名", total_episodes: 12, eps: 12 },
          episodes: [1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((sort, i) =>
            ({ type: 0, id: 2001 + i, sort, duration: "00:24:00", name_cn: "章节 " + sort })),
        };
      });
      await page.evaluate(() => {
        const rows = window.__INITIAL_STATE__.videoData.pages.map(({ page, part }) =>
          '<div class="page-item' + (page === 3 ? ' active' : '') + '">' + part + '</div>').join("");
        document.querySelector("aside").insertAdjacentHTML("beforebegin",
          '<div class="multi-p"><div class="page-list">' + rows + '</div></div>');
      });
      await panel.locator('.biligumi-search-results [data-action="bind"][data-subject-id="202"]').first().click();
      await panel.locator('[data-episode-id="2004"].current').waitFor();
      log("P3 确认绑定后跳过洗标题，按章节编号选中第 3 集而非第三行", [1, "2004", 0],
        [(await calls()).length, await currentId(), await aiUi()]);
      await page.evaluate(() => {
        document.querySelectorAll(".multi-p .page-item").forEach((el, i) => el.classList.toggle("active", i === 3));
        history.pushState({}, "", "?p=4");
      });
      await panel.locator('[data-episode-id="2005"].current').waitFor();
      log("切换到 P4 继续本地匹配第四集，没有第二次模型调用", [1, 0, ["04"]],
        [(await calls()).length, await aiUi(), await current()]);
      await io.evaluate(() => { fixture.numberedParts = false; });
    }
    if (!item) {
      await io.evaluate(() => { fixture.aiFail = 504; });
      await page.evaluate(() => history.pushState({}, "", "?p=1"));
      await recognize.waitFor();
      await panel.locator(".biligumi-lite-results").waitFor();
      const local = (await requests()).filter(row => row.p === "/v0/search/subjects").at(-1).body.keyword;
      log("切 P 自动调用，超时后只在底栏提示并使用本地规则", [2, 1, "第01话", "合集", true, 0],
        [(await calls()).length, (await calls()).at(-1).fields.partNumber, (await calls()).at(-1).fields.partTitle, local,
          (await issue.textContent()).includes("AI 超时"), await panel.locator(".biligumi-ai").count()]);
      await io.evaluate(() => { fixture.aiFail = false; fixture.noMatch = true; });
      await recognize.click();
      await issue.getByText(/未识别集数/).waitFor();
      await io.evaluate(() => { fixture.noMatch = false; });
      await recognize.click();
      await issue.waitFor({ state: "detached" });
      await panel.locator(".biligumi-lite-results").waitFor();
      const retried = await calls();
      const neighbors = [{ partNumber: 2, partTitle: "第02话 重逢" }];
      log("切 P 与手动重试均使用更新后的邻集，成功后底栏恢复", [4, neighbors, neighbors, 0],
        [retried.length, retried[1].fields.nearbyParts, retried[3].fields.nearbyParts, await aiUi()]);
    }
    // Unload the old content script before resetting the worker's request
    // log. Disabling AI on an unbound page starts a local fallback search.
    if (isExt) await page.goto("about:blank");
  }

  // Open an already bound upload using the public H1, P titles, runtimes
  // and Bangumi chapters. The tab title differs from the archive heading.
  const { bvid, title, pages, subject, episodes } = archive;
  const data = {
    [key]: enabled, [listKey]: JSON.stringify([bvid]),
    "biligumi.bindings": JSON.stringify({ [bvid]: subject.id }),
    "biligumi.bindingSubjects": JSON.stringify({
      [subject.id]: { names: [subject.name_cn, subject.name], totalEpisodes: subject.total_episodes },
    }),
  };
  const rows = pages.map(({ page, part, duration }) =>
    '<div data-key="' + page + '" class="simple-base-item video-pod__item normal' + (page === 3 ? " active" : "") + '">' +
    '<div class="title" title="' + part + '"><div class="title-txt">' + part + '</div></div>' +
    '<div class="stats"><div class="stat-item duration">' + Math.floor(duration / 60) + ":" +
    String(duration % 60).padStart(2, "0") + '</div></div></div>').join("");
  let body = html(isExt, bvid).replace("<title>测试动画 第1集", "<title>(3)")
    .replace('<div class="video-pod">测试动画 第1集</div>',
      '<div class="video-pod"><div class="video-pod__list multip list">' + rows + '</div></div>')
    .replaceAll("测试动画 第1集", title)
    .replace('"videos":1,"duration":1440', '"videos":13,"duration":21431,"pages":' + JSON.stringify(pages));
  if (isExt) {
    await io.evaluate(async ({ data, subject, episodes }) => {
      fixture.ai = [];
      fixture.requests = [];
      fixture.numberedParts = { subject, episodes };
      await chrome.storage.local.set(data);
    }, { data, subject, episodes });
  } else {
    body = body.replace("<script>", "<script>Object.assign(fixture.store," + JSON.stringify(data) +
      ");fixture.numberedParts=" + JSON.stringify({ subject, episodes }) + ";(" + mockAi + ")([]);");
  }
  const target = url.replace(video, bvid) + "?spm_id_from=333.788.videopod.episodes&p=3";
  await page.route(target, route => route.fulfill({ contentType: "text/html; charset=utf-8", body }), { times: 1 });
  await page.goto(target);
  await page.locator("video").evaluate(loadMedia, { seconds: pages[2].duration });
  await panel.locator('[data-episode-id="1717776"].current').waitFor();
  log("已绑定 BV1wnUizLE8M，P3 直接高亮第 3 集《艾尔玛》，没有 AI 提示", [subject.name_cn, 0, ["03"], 0],
    [await panel.locator(".biligumi-title").textContent(), await aiUi(), await current(), (await calls()).length]);
  log("P3 匹配章节 1717776，不调用模型或写入进度", ["1717776", 0, []], [
    await currentId(), (await calls()).length,
    (await requests()).filter(row => row.method === "PATCH")]);

  const mappingKey = "biligumi.collectionMappings";
  const mappings = async () => JSON.parse(await readStorage(mappingKey))[split.bvid.toUpperCase()] || [];
  const splitData = { [key]: enabled, [listKey]: JSON.stringify([split.bvid]), [mappingKey]: "{}", "biligumi.bindings": "{}" };
  const menu = split.pages.map(({ page, part }) =>
    `<div data-key="${page}" class="simple-base-item video-pod__item normal${page === 1 ? " active" : ""}"><div class="title">${part}</div></div>`).join("");
  let splitBody = html(isExt, split.bvid).replace('<div class="video-pod">测试动画 第1集</div>',
    '<div class="video-pod"><div class="video-pod__list multip list">' + menu + '</div></div>')
    .replaceAll("测试动画 第1集", split.title)
    .replace('"videos":1,"duration":1440', '"videos":19,"pages":' + JSON.stringify(split.pages));
  if (isExt) {
    await page.goto("about:blank");
    await io.evaluate(async ({ split, splitData }) => {
      fixture.ai = [];
      fixture.requests = [];
      fixture.splitSeason = split;
      await chrome.storage.local.set(splitData);
    }, { split, splitData });
  } else {
    splitBody = splitBody.replace("<script>", "<script>Object.assign(fixture.store," + JSON.stringify(splitData) +
      ");fixture.splitSeason=" + JSON.stringify(split) + ";(" + mockAi + ")([]);");
  }
  const splitTarget = url.replace(video, split.bvid);
  await page.route(splitTarget, route => route.fulfill({ contentType: "text/html; charset=utf-8", body: splitBody }), { times: 1 });
  await page.goto(splitTarget);
  await page.locator("video").evaluate(loadMedia, { seconds: split.pages[0].duration, start: 10 });
  await panel.getByText(/当前 · P1–P11/).waitFor();
  const preview = await calls();
  log("BV1AenG6cEDm 联合核对标题、19 个分 P 和倒序返回的两篇", [2, "anime_playlist", 19, [8, 11], 0, []], [
    preview.length, preview[1].schema, preview[1].fields.playlistMatch.parts.length,
    preview[1].fields.playlistMatch.candidates.map(row => row.episodes), await aiUi(), await mappings()]);
  log("高置信当前篇优先展示，绑定前仍需手动选择", ["547888", "633836"],
    await panel.locator(".biligumi-lite-results [data-action=bind]").evaluateAll(nodes => nodes.map(el => el.dataset.subjectId)));
  const bindFirst = panel.locator('[data-action=bind][data-subject-id="547888"]').first();
  const whole = panel.getByRole("button", { name: "绑定整季" });
  await bindFirst.click();
  await whole.waitFor();
  const confirmation = await panel.locator(".biligumi-inline-confirm-text").innerText();
  log("绑定整季显示两篇的起止分 P，确认前没有写入", [true, true, 0, []], [
    /P1–P11.*丧失篇/.test(confirmation), /P12–P19.*夺还篇/.test(confirmation),
    await panel.locator("[data-role=collection-binding-start]").count(), await mappings()]);
  await action("inline-confirm-secondary").click();
  log("单篇设置仍可编辑，首集已选中 P1", "1", await panel.locator("[data-role=collection-binding-start]").inputValue());
  await action("inline-confirm-cancel").click();
  // Confirm from the other candidate too. The active subject must still
  // cover P1, regardless of which search result opened the season plan.
  await panel.locator('[data-action=bind][data-subject-id="633836"]').first().click();
  await whole.click();
  await panel.locator('[data-episode-id="1656866"].current').waitFor();
  log("整季一次保存两条本地映射", [[547888, 1, 11, 1], [633836, 12, 19, 1]],
    (await mappings()).map(row => [row.subjectId, row.sourceStart, row.sourceEnd, row.targetStart]));
  for (const [p, ep] of [[11, 1656876], [12, 1656858], [19, 1656865]]) {
    await page.evaluate(p => {
      document.querySelectorAll(".video-pod__item").forEach((row, i) => row.classList.toggle("active", i + 1 === p));
      history.pushState({}, "", "?p=" + p);
    }, p);
    await page.locator("video").evaluate(loadMedia, { seconds: split.pages[p - 1].duration, start: 10 });
    await panel.locator(`[data-episode-id="${ep}"].current`).waitFor();
    log("切至 P" + p + " 使用对应篇章，不重发 AI 或写进度", [String(ep), 2, 0, []],
      [await currentId(), (await calls()).length, await aiUi(), (await requests()).filter(row => row.method === "PATCH")]);
  }
};

module.exports.mockAi = mockAi;
