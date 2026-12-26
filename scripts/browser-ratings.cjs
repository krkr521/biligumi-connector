"use strict";

const assert = require("node:assert/strict");

module.exports = async function ratings({ page, io, isExt, panel, url, video, html, action, requests, setStorage, wait, log }) {
  const progress = panel.locator("[data-role=progress]");
  const displayed = () => panel.locator("[data-action=rate-star].active").count();
  const rate = value => panel.locator('[data-action="rate-star"][data-rate="' + value + '"]').click();
  const synced = () => panel.getByText("已同步 Bangumi 数据。").first().waitFor();
  for (const scenario of ["navigation", "queued", "overlap"]) {
    const href = url + "?case=" + scenario;
    const body = html(isExt, video).replace('"videos":1', '"videos":2');
    await page.route(href, route => route.fulfill({ contentType: "text/html; charset=utf-8", body }), { times: 1 });
    await page.goto(href);
    await progress.waitFor();
    await io.evaluate(scenario => {
      const send = fixture.baseRatingFetch ??= globalThis.fetch;
      const gate = Promise.withResolvers();
      Object.assign(fixture, { rate: 4, requests: [], reads: 0, ratingWaiting: false, release: gate.resolve });
      globalThis.fetch = async (url, init = {}) => {
        if (!new URL(url).pathname.endsWith("/collections/101")) return send(url, init);
        if (init.method === "PATCH") {
          if (scenario === "navigation" && JSON.parse(init.body).rate === 7) {
            fixture.ratingWaiting = true;
            await gate.promise;
          }
          return send(url, init);
        }
        const response = await send(url, init);
        const read = ++fixture.reads;
        if (read === 2 && scenario === "overlap") await gate.promise;
        if (read === 1 || (read === 2 && scenario === "overlap")) {
          const stale = Response.json({ ...(await response.json()), rate: 4 });
          Object.defineProperty(stale, "url", { value: String(url) });
          return stale;
        }
        return response;
      };
    }, scenario);
    await rate(9);
    await panel.getByText(/评分已更新为 9/).first().waitFor();
    if (scenario !== "overlap") {
      // Navigation cancels a queued request, but must wait for a dispatched
      // one. A click alone cannot tell us which side of that boundary won.
      if (scenario === "queued") await page.evaluate(() => new Promise(ready => {
        navigator.locks.request("biligumi-connector-bindings-v1", () => new Promise(release => {
          window.releaseRatingLock = release;
          ready();
        }));
      }));
      await rate(7);
      if (scenario === "navigation") {
        const deadline = Date.now() + 5000;
        while (!await io.evaluate(() => fixture.ratingWaiting) && Date.now() < deadline) await wait(25);
        assert.equal(await io.evaluate(() => fixture.ratingWaiting), true);
      }
      const blocked = await page.evaluate(() => {
        history.pushState({}, "", "?p=2");
        document.querySelector("h1").firstChild.nodeValue = "测试动画 第2集";
        window.releaseRatingLock?.();
        return document.querySelector("#biligumi-connector-panel").inert;
      });
      log(scenario === "navigation" ? "切 P 时立即禁用上一集的面板" : "等待写锁时切 P 也立即禁用旧面板", true, blocked);
      if (scenario === "navigation") {
        await progress.waitFor({ state: "detached" });
        await io.evaluate(() => fixture.release());
      }
      await synced();
      await progress.waitFor();
      const rates = (await requests()).filter(req => req.method === "PATCH").map(req => req.body.rate);
      assert.deepEqual(rates, scenario === "navigation" ? [9, 7] : [9]);
    } else {
      // The scheduled read has observed the old score. Finish a newer refresh first.
      const deadline = Date.now() + 5000;
      while (await io.evaluate(() => fixture.reads) < 2 && Date.now() < deadline) await wait(25);
      assert.equal(await io.evaluate(() => fixture.reads), 2);
      await action("refresh").click();
      await synced();
      await io.evaluate(() => fixture.release());
      await wait(350);
    }
    await page.mouse.move(4, 4);
    const visible = await displayed();
    await action("edit-collection").click();
    await page.locator("[data-role=edit-comment]").fill("只改评论");
    const save = page.locator("[data-action=collection-save]");
    await save.click();
    await save.waitFor({ state: "detached" });
    const patches = (await requests()).filter(req => req.method === "PATCH").map(req => req.body);
    assert.deepEqual(patches.at(-1), { comment: "只改评论" });
    const expected = scenario === "navigation" ? 7 : 9;
    log(scenario === "navigation" ? "切 P 后等第二次评分结算再改评论"
      : scenario === "queued" ? "切 P 取消尚未发出的旧评分并保留上次确认值" : "迟到的旧响应不能让评论覆盖新评分",
      [expected, expected, "只改评论"], [visible, await io.evaluate(() => fixture.rate), patches.at(-1).comment]);
    await io.evaluate(() => { globalThis.fetch = fixture.baseRatingFetch; fixture.rate = 4; });
  }

  // The fixture always reads both episodes as watched, even after a reset.
  // Neither of the rating's automatic reads should undo that successful PATCH.
  await page.goto(url + "?case=rating-after-reset");
  await progress.waitFor();
  await io.evaluate(() => { fixture.requests.length = 0; });
  const setCount = async value => {
    await progress.fill(String(value));
    await action("save-progress").click();
    await panel.getByText(new RegExp("章节进度已(?:提交为|经是) " + value + "/2")).first().waitFor();
  };
  await setCount(0);
  await rate(8);
  await panel.getByText(/评分已更新为 8/).first().waitFor();
  const episodeRequests = async method => (await requests()).filter(req => req.method === method && req.p.endsWith("/collections/101/episodes"));
  const deadline = Date.now() + 7000;
  while ((await episodeRequests("GET")).length < 2 && Date.now() < deadline) await wait(25);
  assert.ok((await episodeRequests("GET")).length >= 2);
  const count = await panel.locator('.biligumi-episode[data-done="1"]').count();
  await setCount(2);
  log("清空进度后评分，滞后回读不影响重新标记", [0, [0, 2]],
    [count, (await episodeRequests("PATCH")).map(req => req.body.type)]);

  // The episode GET still says watched after a successful single undo.
  // A tracking URL change must not let the rating readback revive episode 1.
  await page.goto(url + "?case=tracking-undo");
  await progress.waitFor();
  await io.evaluate(() => { fixture.requests.length = 0; });
  const first = panel.locator('[data-action="toggle-episode"][data-episode-id="1001"]');
  await first.click();
  await panel.locator('[data-episode-id="1001"][data-done="0"]').waitFor();
  await synced();
  await panel.evaluate(root => {
    const observer = new MutationObserver(() => {
      window.sawTrackingRefresh = true;
      observer.disconnect();
    });
    observer.observe(root, { attributes: true, attributeFilter: ["inert"] });
    history.replaceState({}, "", location.href + "&spm_id_from=test");
    document.body.appendChild(document.createElement("i")).remove();
  });
  await page.waitForFunction(() => window.sawTrackingRefresh && document.querySelector("#biligumi-connector-panel")?.inert === false);
  await rate(7);
  await panel.getByText(/评分已更新为 7/).first().waitFor();
  const afterRating = await first.getAttribute("data-done");
  await setCount(2);
  log("改写跟踪参数后评分不覆盖已确认的单集撤销", ["0", [[1001, 0], [1001, 2]]],
    [afterRating, (await episodeRequests("PATCH")).map(({ body }) => [...body.episode_id, body.type])]);

  if (!isExt) {
    await page.goto(url + "?case=restore");
    await progress.waitFor();
    await action("delete-collection").click();
    await action("confirm-delete-collection").waitFor();
    // Restore from the page cache without delivering a GM change event.
    await page.evaluate(() => {
      fixture.requests.length = 0;
      GM_setValue("biligumi.token", "fake-account-b");
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await panel.locator("[data-role=rate-preview]").filter({ hasText: "7" }).first().waitFor();
    log("恢复休眠页时补读账号，关闭旧确认且不写入", [0, ["B"], []],
      [await action("confirm-delete-collection").count(), (await requests()).filter(r => r.p === "/v0/me").map(r => r.user),
        (await requests()).filter(r => r.method !== "GET")]);
  }

  await page.goto(url + "?case=editor-rebind");
  await progress.waitFor();
  await action("edit-collection").click();
  const comment = page.locator("[data-role=edit-comment]");
  await comment.fill("原条目的吐槽");
  await io.evaluate(() => { fixture.requests.length = 0; });
  await setStorage("biligumi.bindings", JSON.stringify({ [video]: 202 }));
  await wait(900); // Let the 250/800 ms title checks observe the remote change.
  assert.ok(await comment.isVisible(), "跨页改绑不应关闭编辑窗口");
  const target = await page.locator("[data-role=collection-target]").innerText();
  await page.locator("[data-action=collection-save]").click();
  await panel.getByText("另一部动画", { exact: true }).first().waitFor();
  const edits = (await requests()).filter(req => req.method === "PATCH").map(req => [req.p, req.body.comment]);
  log("改绑后保留草稿，保存到原条目后再切换", ["将保存到《测试动画》（#101）", [["/v0/users/-/collections/101", "原条目的吐槽"]]], [target, edits]);
};
