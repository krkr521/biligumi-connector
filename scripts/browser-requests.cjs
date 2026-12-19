"use strict";

const assert = require("node:assert/strict");

module.exports = async function requestsRegression({
  page, io, isExt, log, panel, action, requests, setStorage, readStorage, url, other, wait, openDeleteLogin, switchBV,
}) {
  await page.goto(url);
  const progress = panel.locator('[data-role="progress"]');
  const loading = panel.locator(".biligumi-progress-slot.active");
  await progress.waitFor();
  assert.equal(await progress.inputValue(), "2");

  // Start from a signed-out panel so the first A lookup is fresh. Keep the
  // first two /me responses in flight while the third one finishes.
  const token = "biligumi.token";
  await setStorage(token, "");
  await panel.getByText(/未设置 Access Token/).first().waitFor();
  await io.evaluate(() => {
    const original = globalThis.fetch;
    fixture.accounts = [];
    fixture.pendingAccounts = [];
    globalThis.fetch = async (url, init) => {
      const result = await original(url, init);
      if (new URL(url).pathname === "/v0/me") {
        fixture.accounts.push((await result.clone().json()).username);
        if (fixture.accounts.length < 3) await new Promise((resolve) => fixture.pendingAccounts.push(resolve));
      }
      return result;
    };
  });
  const expected = ["A", "B", "A"];
  for (const [index, user] of expected.entries()) {
    await setStorage(token, "fake-account-" + user.toLowerCase());
    const deadline = Date.now() + 3500;
    while (await io.evaluate(() => fixture.accounts.length) <= index && Date.now() < deadline) await wait(25);
    assert.deepEqual(await io.evaluate(() => fixture.accounts), expected.slice(0, index + 1));
  }
  await panel.getByText(/已同步 Bangumi 数据/).first().waitFor();
  await io.evaluate(() => fixture.pendingAccounts.splice(0).forEach((release) => release()));
  await loading.waitFor({ state: "detached" });
  log("快速切换 A → B → A，最后一次账号读取独立完成", ["2", 0], [
    await progress.inputValue(), await panel.locator(".biligumi-notice.error").count(),
  ]);

  // Commit the rating but lose its response in the platform transport.
  // Automatic fallback must verify the result before sending another write.
  await io.evaluate(() => {
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const result = await original(url, init);
      if (init.method === "PATCH" && new URL(url).pathname === "/v0/users/-/collections/101") {
        globalThis.fetch = original;
        throw new TypeError("connection reset after commit");
      }
      return result;
    };
  });
  const start = (await requests()).length;
  await panel.locator('[data-action="rate-star"][data-rate="8"]').click();
  await panel.getByText(/评分已更新为 8/).first().waitFor();
  const rating = (await requests()).slice(start).filter(req => req.p.endsWith("/collections/101"));
  log("评分提交后断连，中继先核对且不重复写入", [1, "GET", "api.bgmapi.com", 8], [
    rating.filter(req => req.method === "PATCH").length, rating[1]?.method, rating[1]?.host,
    await io.evaluate(() => fixture.rate),
  ]);

  // Return the same episode at offsets 0 and 1 after a lost PATCH response.
  // Exercise the native timeout signal for each adapter and the actual click
  // path, including verification via the already-consented relay.
  await io.evaluate((extension) => {
    const original = globalThis.fetch;
    const path = "/v0/users/-/collections/101/episodes";
    fixture.progressCalls = [];
    const loseReply = (body) => {
      fixture.progressCalls.push(JSON.parse(body));
      fixture.verifying = true;
    };
    if (!extension) {
      const send = globalThis.GM_xmlhttpRequest;
      globalThis.GM_xmlhttpRequest = (req) => {
        if (req.method !== "PATCH" || new URL(req.url).pathname !== path) return send(req);
        loseReply(req.data);
        req.ontimeout();
      };
    }
    globalThis.fetch = async (url, init) => {
      const target = new URL(url);
      if (target.pathname !== path) return original(url, init);
      if (init.method === "PATCH") {
        loseReply(init.body);
        throw new DOMException("simulated timeout", "AbortError");
      }
      const offset = Number(target.searchParams.get("offset"));
      if (fixture.verifying) fixture.progressCalls.push(offset);
      const response = new Response(JSON.stringify({
        data: [{ episode: { id: 1001 }, type: 2 }], offset, limit: 1, total: fixture.verifying ? 2 : 1,
      }));
      Object.defineProperty(response, "url", { value: String(url) });
      return response;
    };
  }, isExt);
  for (const type of [0, 2]) {
    if (type === 2) {
      await io.evaluate(() => { fixture.verifying = false; fixture.progressCalls = []; });
      await action("refresh").first().click();
      await panel.locator('[data-episode-id="1002"][data-done="0"]').waitFor();
    }
    const episode = panel.locator('[data-episode-id="1002"]');
    await episode.click();
    await panel.getByText(/写入超时.*章节 ID 重复.*刷新/).first().waitFor();
    log("超时核对页重叠，保留原进度且不重发 PATCH，type=" + type,
      [[{ episode_id: [1002], type }, 0, 1], type ? "0" : "1"],
      [await io.evaluate(() => fixture.progressCalls), await episode.getAttribute("data-done")]);
  }

  // Leave the old subject's bridge open. The new subject must be able to
  // finish both the initial load and an editor read-back before login ends.
  const bridge = "biligumi.deleteBridge";
  let login;
  if (isExt) {
    ({ login } = await openDeleteLogin());
  } else {
    await page.evaluate((key) => {
      globalThis.GM_openInTab = () => {
        const task = JSON.parse(fixture.store[key]);
        fixture.store[key] = JSON.stringify({ ...task, status: "awaiting-login" });
        return { close() {}, focus() {} };
      };
    }, bridge);
    await action("delete-collection").click();
    await action("confirm-delete-collection").click();
    await panel.getByText(/请在已打开的 Bangumi 页面完成登录/).first().waitFor();
  }
  await page.bringToFront();
  log("等待登录删除时禁用刷新和解绑", [true, true],
    [await action("refresh").isDisabled(), await action("unbind").isDisabled()]);
  await switchBV(other, "另一部动画 第2集");
  await panel.locator(".biligumi-title").filter({ hasText: "另一部动画" }).waitFor({ timeout: 8500 });
  await action("edit-collection").click();
  assert.equal(await page.locator('[data-role="edit-comment"]').inputValue(), "B 的原评论");
  const nextRate = await page.locator('[data-role="edit-rate"]').inputValue() === "8" ? 9 : 8;
  await page.locator('[data-action="edit-rate"][data-rate="' + nextRate + '"]').click();
  await page.locator('[data-action="collection-save"]').click();
  await panel.getByText("记录已保存。", { exact: true }).waitFor();
  await loading.waitFor({ state: "detached" });
  const task = JSON.parse(await readStorage(bridge));
  const reads = (await requests()).filter((req) => req.method === "GET" && req.p.endsWith("/collections/202"));
  const edit = (await requests()).filter(req => req.method === "PATCH" && req.p.endsWith("/collections/202")).at(-1);
  assert.deepEqual(edit?.body, { rate: nextRate });
  log("旧条目仍等待登录，新条目已加载并完成编辑回读", [101, "awaiting-login", true],
    [task.subjectId, task.status, reads.length >= 2]);
  if (login) await login.close();
};
