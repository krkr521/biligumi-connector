"use strict";

const assert = require("node:assert/strict");

module.exports = async function progress({ page, io, panel, action, log, url }) {
  await page.goto(url);
  const input = panel.locator('[data-role="progress"]');
  await input.waitFor();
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
        return new Response('<ul id="infobox"><li><span class="tip">导演：</span>测试导演</li></ul>');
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
  await io.evaluate(() => fixture.finishPatch(1));
  await footer.filter({ hasText: "2/2 已看" }).waitFor();
  log("新进度成功后无旧请求报错", [2, 0], [await panel.locator(".biligumi-episode.done").count(), await errors.count()]);

  // Let the post-save refresh complete with the supplement still hidden.
  await panel.getByText("已同步 Bangumi 数据。").waitFor();
  await toggleInfo(true);
  await info.getByText("测试导演").waitFor();
  log("重新开启条目信息时直接使用隐藏期间加载的补充信息", 1, await io.evaluate(() => fixture.infoReads));
};
