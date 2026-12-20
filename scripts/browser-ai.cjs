"use strict";

const fixtures = require("../tests/fixtures/ai-titles.json");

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
    if (fixture.aiWait) await new Promise(resolve => { fixture.aiRelease = resolve; });
    const result = results.find(row => row.fields.videoTitle === fields.videoTitle)?.expected
      || { title: "86", seriesTitle: null, season: 1, episode: 2, episodeTitle: "重逢", kind: "main" };
    return Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] });
  };
}

module.exports = async function ai({ ctx, page, io, isExt, log, panel, action, requests, setStorage, readStorage,
  url, video, other, html, switchBV }) {
  const key = "biligumi.ai";
  const config = { endpoint: "https://fixture.invalid/v1/chat/completions", key: "fixture-only",
    model: "gpt-6-luna", effort: "low", format: "json_schema" };
  const stored = isExt ? config : JSON.stringify(config);
  const readConfig = async () => isExt ? readStorage(key) : JSON.parse(await readStorage(key));
  const calls = () => io.evaluate(() => fixture.ai);
  const recognize = action("ai-recognize");
  const result = panel.locator(".biligumi-ai strong");
  const progress = panel.locator("[data-role=progress]");
  const bindings = () => readStorage("biligumi.bindings");

  if (isExt) await io.evaluate(mockAi, fixtures);
  else await page.addInitScript(inspectForm);
  await page.goto(url);
  if (!isExt) await io.evaluate(mockAi, fixtures);
  await progress.waitFor();
  await recognize.evaluate(el => el.click());
  log("没有自动调用，合成点击无效", [0, 0], [(await calls()).length, await panel.locator(".biligumi-ai.expanded").count()]);
  await recognize.click();
  await panel.getByText(/请先.*配置 AI/).waitFor();
  log("未设置时只提示配置", [], await calls());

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
  await (await field("endpoint")).fill("https://fixture.invalid");
  await (await field("key")).fill(config.key);
  await (await field("effort")).selectOption("low");
  await (await field("save")).click();
  await status("已保存。回到播放页");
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
  const old = [await current(), await progress.inputValue(), before];
  await recognize.click();
  await result.waitFor();
  await action("ai-locate").click();
  log("定位第二集不会切换自动进度目标或改写绑定", [...old, "1002", []],
    [await current(), await progress.inputValue(), await bindings(),
      await page.evaluate(() => document.activeElement.dataset.episodeId),
      (await requests()).filter(row => row.method === "PATCH")]);
  await io.evaluate(() => { fixture.aiWait = true; });
  await recognize.click();
  await io.evaluate(async () => {
    for (let i = 0; !fixture.aiRelease && i < 80; i++) await new Promise(resolve => setTimeout(resolve, 20));
    if (!fixture.aiRelease) throw new Error("missing AI request");
  });
  await switchBV(other, "另一部动画 第1集");
  await io.evaluate(() => { fixture.aiWait = false; fixture.aiRelease(); });
  await panel.locator('[data-episode-id="2001"]').waitFor();
  log("旧视频迟到的结果被丢弃", 0, await result.count());

  for (const item of [...fixtures, null]) {
    const bvid = item?.bvid || video;
    const title = item?.fields.videoTitle || "合集";
    const data = { [key]: stored, "biligumi.bindings": "{}", "biligumi.whitelist": JSON.stringify([bvid]) };
    let body = html(isExt, bvid).replaceAll("测试动画 第1集", title);
    if (item?.fields.selectedVideo) {
      body = body.replace('<div class="video-pod">' + title + '</div>',
        '<div class="video-pod"><div class="video-pod__header"><a href="/channel/collectiondetail">' +
        item.fields.collectionTitle + '</a></div><div class="video-pod__list">' +
        '<div class="video-pod__item simple" data-key="' + other + '"><div class="simple-base-item normal"><div class="title">预告片</div></div></div>' +
        '<div class="video-pod__item simple" data-key="' + bvid + '"><div class="simple-base-item normal active"><div class="title">' +
        title + '</div></div></div></div></div>');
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
    const target = url.replace(video, bvid) + (item ? "?spm_id_from=private" : "?p=2");
    await page.route(target, route => route.fulfill({ contentType: "text/html; charset=utf-8", body }), { times: 1 });
    await page.goto(target);
    const input = panel.locator('[data-role="search-keyword"]');
    const edited = item !== fixtures[0];
    if (edited) await input.fill("保留草稿");
    await recognize.click();
    await result.waitFor();
    const expectedFields = item?.fields || { ...fixtures[0].fields, pageTitle: "合集_哔哩哔哩_bilibili", videoTitle: "合集",
      collectionTitle: "选集", partTitle: "第02话 重逢", partNumber: 2 };
    log("只发送当前标题与选集 " + bvid,
      [{ fields: expectedFields, authorized: true, model: config.model, effort: config.effort }], await calls());
    log("返回集数、更新默认词并保留已有草稿 " + bvid, [item?.expected.title || "86", edited ? "保留草稿" : "猫猫的自言自语", true, false],
      [await result.textContent(), await input.inputValue(),
        (await panel.locator(".biligumi-ai").textContent()).includes("第 " + (item?.expected.episode || 2) + " 集"),
        (await panel.innerText()).includes("MCE汉化组")]);
    const term = item === fixtures[0] ? "猫猫的自言自语" : item?.expected.seriesTitle || "86";
    await panel.locator(".biligumi-ai").getByRole("button", { name: term, exact: true }).click();
    await panel.getByText("新番名", { exact: true }).first().waitFor();
    const searches = (await requests()).filter(row => row.p === "/v0/search/subjects");
    log("手动搜索词不会触发直接绑定 " + term, [term, "{}"], [searches.at(-1)?.body.keyword, await bindings()]);
    await setStorage(key, isExt ? { ...config, model: "different" } : JSON.stringify({ ...config, model: "different" }));
    await result.waitFor({ state: "detached" });
  }
};
