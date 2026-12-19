"use strict";

const assert = require("node:assert/strict");

module.exports = async function settings({ ctx, page, io, isExt, log, panel, action, requests, setStorage, readStorage, switchBV, url, video, other }) {
  const relayKey = "biligumi.apiRelayAutoFallback", tokenKey = "biligumi.token";
  const dialog = page.locator("#biligumi-connector-settings");
  const notice = dialog.locator("[data-role=settings-save-error]");
  const retry = notice.locator("[data-action=settings-cancel]");
  const discard = notice.locator("[data-action=settings-discard]");
  const consent = "[data-role=settings-api-relay-auto-fallback]";
  const accept = dialog.locator("[data-action=inline-confirm-accept]");
  const open = async () => {
    await action("settings").first().click();
    await dialog.waitFor();
  };
  const closed = () => dialog.waitFor({ state: "detached" });
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 620, height: 500 });
  await page.goto(url + "?case=tabs&main=1");
  await panel.locator("[data-role=progress]").waitFor();
  await open();
  log("窄窗口首次进入播放页也能打开设置", "fixed", await panel.evaluate(node => node.style.position));
  await dialog.click({ position: { x: 8, y: 8 } });
  await closed();
  await page.setViewportSize(viewport);

  const listKey = "biligumi.whitelist", labelsKey = "biligumi.whitelistLabels";
  const initial = await readStorage(listKey);
  const flushLabels = () => page.evaluate(() => navigator.locks.request("biligumi-connector-bindings-v1", () => {}));
  await setStorage(listKey, '["123456","456789"]');
  await setStorage(labelsKey, "{");
  await page.reload();
  await panel.locator("[data-role=progress]").waitFor();
  await flushLabels();
  log("加载已知 UP 不覆盖损坏的白名单标签", "{", await readStorage(labelsKey));
  await setStorage(labelsKey, '{"123456":"测试UP","456789":"旧标签"}');
  await page.reload();
  await panel.locator("[data-role=progress]").waitFor();
  await setStorage(labelsKey, '{"123456":"测试UP","456789":"其他页面刚更新"}');
  await page.locator(".up-info-container a").evaluate(el => { el.textContent = "改名后的UP"; });
  await action("toggle-panel").click();
  await flushLabels();
  log("自动刷新 UP 名时合并其他页面新标签", { 123456: "改名后的UP", 456789: "其他页面刚更新" },
    JSON.parse(await readStorage(labelsKey)));
  await action("toggle-panel").click();
  await setStorage(listKey, initial);
  await setStorage(labelsKey, "{}");
  await page.reload();
  await panel.locator("[data-role=progress]").waitFor();

  await open();
  const tokenInput = dialog.locator("[data-role=settings-token]");
  await tokenInput.fill("abc");
  await setStorage(tokenKey, "");
  await dialog.locator("[data-action=clear-settings-token]:disabled").waitFor();
  log("另一页清除账号时本页的 Token 草稿仍提示长度", ["abc", true],
    [await tokenInput.inputValue(), /当前 3 位/.test(await dialog.locator("[data-role=settings-token-help]").textContent())]);
  await tokenInput.press("Escape");
  await closed();
  await setStorage(tokenKey, "fake-account-a");
  await panel.locator("[data-role=progress]").waitFor();

  // Fail only the storage boundary in the tab under test. For MV3, run the
  // hook in this extension's isolated world, leaving real onChanged events intact.
  const failStorage = async key => {
    if (!isExt) {
      await page.evaluate(key => {
        const write = fixture.originalWrite ??= window.GM_setValue;
        window.GM_setValue = (k, value) => {
          if (k === key || key === "*") throw new Error("storage unavailable");
          write(k, value);
        };
      }, key);
      return;
    }
    await io.evaluate(async ({ href, key }) => {
      const tab = (await chrome.tabs.query({})).find(tab => tab.url === href);
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [key],
        func: key => {
          const area = chrome.storage.local;
          const write = globalThis.originalWrite ??= area.set.bind(area);
          area.set = (values, done) => {
            if (key === "*" || key in values) throw new Error("storage unavailable");
            return write(values, done);
          };
        },
      });
    }, { href: page.url(), key });
  };
  const failClear = async () => {
    await open();
    await failStorage(tokenKey);
    await dialog.locator("[data-action=clear-settings-token]").click();
    await accept.click();
    await notice.waitFor();
    assert.equal(await readStorage(tokenKey), "fake-account-a");
    await failStorage("");
  };

  await failClear();
  await retry.click();
  await closed();
  await open();
  log("清除 Token 失败后重试，关闭并重开设置", ["", true],
    [await readStorage(tokenKey), await dialog.locator("[data-action=clear-settings-token]").isDisabled()]);
  await dialog.locator("[data-role=settings-token]").press("Escape");
  await closed();

  await setStorage(tokenKey, "fake-account-a");
  await panel.locator("[data-role=progress]").waitFor();
  await failClear();
  const replacement = "B".repeat(40);
  await dialog.locator("[data-role=settings-token]").fill(replacement);
  await dialog.locator("[data-role=settings-token]").press("Escape");
  await closed();
  log("清除失败后粘贴的新 Token 不被旧操作删除", true, await readStorage(tokenKey) === replacement);

  await setStorage(tokenKey, "fake-account-a");
  await setStorage(relayKey, "0");
  await open();
  await dialog.locator(consent + ":not(:checked)").waitFor();
  await failStorage("*");
  await dialog.locator("[data-action=settings-reset]").click();
  await accept.click();
  await notice.waitFor();
  assert.equal(await discard.isEnabled(), true);
  await discard.click();
  await closed();
  await failStorage("");
  log("中继已关闭且恢复默认写入持续失败时可以放弃修改", "0", await readStorage(relayKey));

  await setStorage(relayKey, "1");
  const peer = await ctx.newPage();
  peer.setDefaultTimeout(5500);
  await peer.goto(url + "?case=tabs&peer=1");
  await peer.locator('[data-action="settings"]').first().click();
  await peer.locator(consent + ":checked").waitFor();
  await page.bringToFront();
  await failClear();
  const remote = "C".repeat(40);
  await peer.locator("[data-role=settings-token]").fill(remote);
  await peer.waitForFunction(() => document.querySelector("[data-role=settings-token]").value === "");
  await retry.click();
  await closed();
  log("清除失败后重试保留另一标签刚保存的 Token", true, await readStorage(tokenKey) === remote);
  await setStorage(tokenKey, "fake-account-a");

  const revokeDuringSwitch = async (bv, title) => {
    await open();
    await dialog.locator(consent + ":checked").waitFor();
    // Hold the same Web Lock as an ordinary save, then navigate before the
    // queued revocation can execute. The page and its JS context survive.
    await page.evaluate(() => new Promise(resolve => {
      navigator.locks.request("biligumi-connector-bindings-v1", () => new Promise(release => {
        window.releaseSettingsLock = release;
        resolve();
      }));
    }));
    await dialog.locator("[data-role=settings-character-strip]").click();
    await page.waitForFunction(async () => (await navigator.locks.query()).pending
      .some(lock => lock.name === "biligumi-connector-bindings-v1"));
    await dialog.locator(consent).uncheck();
    await switchBV(bv, title);
    await closed();
    assert.equal(await readStorage(relayKey), "1");
    await page.evaluate(() => window.releaseSettingsLock());
    await panel.locator(".biligumi-title").filter({ hasText: title.split(" ")[0] }).waitFor({ timeout: 8500 });
  };

  await failStorage(relayKey);
  await revokeDuringSwitch(other, "另一部动画 第2集");
  await open();
  await notice.waitFor();
  log("换 BV 后撤销写入失败仍保持暂停并要求重试", [true, false, true, "1"],
    [await discard.isDisabled(), await dialog.locator(consent).isChecked(), await dialog.locator(consent).isDisabled(),
      await readStorage(relayKey)]);
  await failStorage("");
  await retry.click();
  await closed();
  await peer.locator(consent + ":not(:checked)").waitFor();

  await setStorage(relayKey, "1");
  await peer.locator(consent + ":checked").waitFor();
  await revokeDuringSwitch(video, "测试动画 第1集");
  await peer.locator(consent + ":not(:checked)").waitFor();
  assert.equal(await readStorage(relayKey), "0");
  await page.reload();
  await open();
  log("排队撤销中继后换 BV，另一标签及重新加载均保持关闭", ["0", false, false],
    [await readStorage(relayKey), await peer.locator(consent).isChecked(), await dialog.locator(consent).isChecked()]);

  await dialog.locator(consent).press("Escape");
  await closed();
  await peer.close();
  if (!isExt) {
    await open();
    await failStorage("biligumi.opedSkipHotkey");
    await dialog.locator("[data-action=settings-reset]").click();
    await accept.click();
    await notice.waitFor();
    await failStorage("");
    await dialog.locator("[data-role=settings-oped-skip-hotkey]").press("Control+Shift+L");
    await notice.waitFor({ state: "hidden" });
    log("手动保存最后一项失败的快捷键后移除重试提示", ["Ctrl+Shift+L", false],
      [await readStorage("biligumi.opedSkipHotkey"), await notice.isVisible()]);
    await tokenInput.press("Escape");
    await closed();
  }
  await io.evaluate(() => {
    fixture.requests.length = 0;
    fixture.scenario = "switch";
  });
  await setStorage(tokenKey, "fake-account-b");
  await action("retry-official-api").waitFor({ timeout: 8500 });
  const lookups = (await requests()).filter(row => row.user === "B");
  assert.ok(lookups.some(row => row.host === "api.bgm.tv" && row.p === "/v0/me"));
  log("撤销后重新加载，官方接口离线也不自动转发账号请求", [],
    lookups.filter(row => row.host === "api.bgmapi.com").map(row => row.p));

  // The fixture's short sidebar has no anchor. The relay prompt can push
  // the footer below the viewport even when the page itself is scrolled.
  await page.setViewportSize({ width: 1280, height: 500 });
  const statusLink = panel.locator(".biligumi-status-link");
  await statusLink.hover();
  const reachedFooter = await statusLink.evaluate(link => {
    const rect = link.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= window.innerHeight;
  });
  await action("retry-official-api").hover();
  log("固定面板展开中继提示后仍能滚动查看站点状态并返回重试按钮", true, reachedFooter);
};
