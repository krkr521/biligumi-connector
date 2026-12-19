"use strict";

const assert = require("node:assert/strict");

module.exports = async function progress({ page, io, isExt, panel, action, log, url }) {
  await page.goto(url);
  const input = panel.locator('[data-role="progress"]');
  await input.waitFor();
  // A tracking rewrite goes through the real SPA bridge, including a possible
  // panel replacement. Wait for its inert phase instead of assuming a delay.
  const rewrite = async (tag) => {
    await panel.evaluate((root, tag) => {
      window.panelRefreshing = false;
      const observer = new MutationObserver(() => {
        window.panelRefreshing = true;
        observer.disconnect();
      });
      observer.observe(root, { attributes: true, attributeFilter: ["inert"] });
      history.replaceState({}, "", location.pathname + "?spm_id_from=" + tag);
      document.body.appendChild(document.createElement("i")).remove();
    }, tag);
    await page.waitForFunction(() => window.panelRefreshing && document.querySelector("#biligumi-connector-panel")?.inert === false);
  };
  await input.fill("1");
  await rewrite("first");
  log("同一分 P 的跟踪参数变化保留进度草稿", ["1", "2"], await input.evaluate(field => [field.value, field.defaultValue]));
  await input.fill("1");
  await action("toggle-panel").click();
  await input.waitFor({ state: "detached" });
  await rewrite("second");
  await action("toggle-panel").click();
  log("折叠期间改写跟踪参数仍保留进度", "1", await input.inputValue());
  await input.fill("2");
  await io.evaluate(() => {
    const original = globalThis.fetch;
    const supplement = Promise.withResolvers();
    const patches = [Promise.withResolvers(), Promise.withResolvers()];
    fixture.infoReads = 0;
    fixture.releaseInfo = supplement.resolve;
    fixture.writes = [];
    fixture.finishPatch = i => patches[i].resolve();
    globalThis.fetch = async (url, init = {}) => {
      const path = new URL(url).pathname;
      if (path === "/subject/101") {
        fixture.infoReads++;
        await supplement.promise;
        const response = new Response('<ul id="infobox"><li><span class="tip">导演：</span>测试导演</li></ul>');
        Object.defineProperty(response, "url", { value: String(url) });
        return response;
      }
      if (path === "/v0/users/-/collections/101/episodes") {
        if (init.method === "PATCH") {
          const index = fixture.writes.push(JSON.parse(init.body)) - 1;
          await patches[index].promise;
          if (!index) return Response.json({ description: "旧进度请求被拒绝" }, { status: 403 });
        } else if (fixture.writes.length < 2) {
          return Response.json({ total: 0, offset: 0, limit: 200, data: [] });
        }
      }
      return original(url, init);
    };
  });

  const info = page.locator("#biligumi-connector-subject-info");
  const toggleInfo = async enabled => {
    await action("settings").first().click();
    const dialog = page.locator("#biligumi-connector-settings");
    const checkbox = dialog.locator("[data-role=settings-subject-info-panel]");
    await checkbox.setChecked(enabled);
    await checkbox.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await info.waitFor({ state: enabled ? "attached" : "detached" });
  };
  await toggleInfo(true);
  await action("refresh").click();
  const footer = panel.locator(".biligumi-foot");
  await footer.filter({ hasText: "0/2 已看" }).waitFor();
  assert.equal(await io.evaluate(() => fixture.infoReads), 1);
  await toggleInfo(false);
  await io.evaluate(() => fixture.releaseInfo());

  for (const count of ["1", "2"]) {
    await input.fill(count);
    await action("save-progress").click();
  }
  const writes = await io.evaluate(async () => {
    fixture.finishPatch(0);
    const deadline = Date.now() + 4000;
    while (fixture.writes.length < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    return fixture.writes;
  });
  assert.deepEqual(writes, [{ episode_id: [1001], type: 2 }, { episode_id: [1001, 1002], type: 2 }]);
  const errors = panel.locator(".biligumi-notice.error");
  log("旧进度请求被拒绝后，新进度仍在保存", [true, 0], [(await footer.innerText()).includes("处理中"), await errors.count()]);
  // The user changes their mind before the second PATCH returns. The new
  // draft happens to equal the old server count, but was explicitly entered.
  await input.fill("0");
  await io.evaluate(() => fixture.finishPatch(1));
  await footer.filter({ hasText: "2/2 已看" }).waitFor();
  log("新进度成功后无旧请求报错", [2, 0], [await panel.locator(".biligumi-episode.done").count(), await errors.count()]);

  log("进度提交期间手动重新输入原数值，不被旧回复替换", ["0", "2"],
    await input.evaluate(field => [field.value, field.defaultValue]));

  // Let the post-save refresh complete with the supplement still hidden.
  await panel.getByText("已同步 Bangumi 数据。").waitFor();
  await toggleInfo(true);
  await info.getByText("测试导演").waitFor();
  log("重新开启条目信息时直接使用隐藏期间加载的补充信息", 1, await io.evaluate(() => fixture.infoReads));

  // A gateway failure after a committed PATCH must lead to a read, not a
  // second mutation. Use the same current episode list on both platforms.
  await io.evaluate(() => {
    const send = globalThis.fetch;
    fixture.gatewayCalls = [];
    fixture.restoreEpisodeApi = () => { globalThis.fetch = send; };
    globalThis.fetch = async (url, init = {}) => {
      if (new URL(url).pathname !== "/v0/users/-/collections/101/episodes") return send(url, init);
      const patch = init.method === "PATCH";
      fixture.gatewayCalls.push(patch ? JSON.parse(init.body) : "GET");
      const response = patch
        ? Response.json({ description: "gateway failure" }, { status: 503 })
        : Response.json({ total: 1, offset: 0, limit: 200, data: [{ episode: { id: 1001 }, type: 2 }] });
      Object.defineProperty(response, "url", { value: String(url) });
      return response;
    };
  });
  await input.fill("1");
  await action("save-progress").click();
  await panel.getByText(/章节进度已提交为 1\/2/).first().waitFor();
  log("网关返回 503 后先核对已生效的进度，不重发写入",
    [[{ episode_id: [1002], type: 0 }, "GET"], 1, 0],
    [await io.evaluate(() => fixture.gatewayCalls), await panel.locator(".biligumi-episode.done").count(), await errors.count()]);
  await panel.getByText("已同步 Bangumi 数据。").waitFor();
  await io.evaluate(() => fixture.restoreEpisodeApi());

  // Both writes reach the server. Drop their worker replies in MV3, or
  // throw after the first 204 when GM tries to persist optional sync history.
  await io.evaluate(async ({ isExt, href }) => {
    const send = globalThis.fetch;
    const pending = Promise.withResolvers();
    const remote = new Set();
    fixture.commit = pending.resolve;
    fixture.commits = [];
    fixture.remote = remote;
    globalThis.fetch = async (url, init = {}) => {
      if (new URL(url).pathname !== "/v0/users/-/collections/101/episodes") return send(url, init);
      let response;
      if (init.method === "PATCH") {
        const body = JSON.parse(init.body);
        fixture.commits.push(body);
        if (fixture.commits.length === 1) await pending.promise;
        for (const id of body.episode_id) body.type === 2 ? remote.add(id) : remote.delete(id);
        response = new Response(null, { status: 204 });
      } else {
        const data = Array.from(remote, id => ({ episode: { id }, type: 2 }));
        response = Response.json({ data, total: data.length, offset: 0, limit: 200 });
      }
      Object.defineProperty(response, "url", { value: String(url) });
      return response;
    };
    if (isExt) {
      const tab = (await chrome.tabs.query({})).find(t => t.url === href);
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          const send = chrome.runtime.sendMessage.bind(chrome.runtime);
          chrome.runtime.sendMessage = (req, callback) =>
            send(req, result => callback(req.request?.method === "PATCH" ? undefined : result));
        },
      });
    } else {
      const write = GM_setValue;
      window.GM_setValue = (key, value) => {
        if (key === "biligumi.syncHistory") throw new Error("storage full");
        write(key, value);
      };
    }
  }, { isExt, href: page.url() });
  await action("refresh").click();
  await footer.filter({ hasText: "0/2 已看" }).waitFor();
  for (const count of ["1", "0"]) {
    await input.fill(count);
    await action("save-progress").click();
  }
  await io.evaluate(() => fixture.commit());
  await panel.getByText(/章节进度已提交为 0\/2/).first().waitFor();
  log("已生效的进度写入即使回包或历史保存失败，也能撤销",
    [[{ episode_id: [1001], type: 2 }, { episode_id: [1001], type: 0 }], [], 0, 0],
    [await io.evaluate(() => fixture.commits), await io.evaluate(() => [...fixture.remote]),
      await panel.locator(".biligumi-episode.done").count(), await errors.count()]);

  if (isExt) await io.evaluate(() => { fixture.scenario = "denied"; });
  await page.goto(url + "?case=search");
  const search = panel.locator("[data-role=search-keyword]");
  await search.fill("另一部作品");
  await rewrite("search");
  log("同一条目重新加载时保留替代搜索词", "另一部作品", await search.inputValue());
};
