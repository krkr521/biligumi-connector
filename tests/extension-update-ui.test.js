"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { EXTENSION_PATH, USERSCRIPT_PATH, repoRoot, readSource, extractFunction, runInSandbox } = require("./_source");

const optionsSource = readSource(path.join(repoRoot, "extension/options.js"));
const available = { ok: true, update: { status: "available", currentVersion: "1", remoteVersion: "2", source: { id: "gitcode" } } };

function optionsFixture() {
  const node = () => ({
    classList: Object.assign(new Set(), { remove(...names) { for (const name of names) this.delete(name); } }),
    addEventListener(name, handler) { this[name] = handler; },
  });
  const check = node(), open = node(), status = node();
  const nodes = { "check-update": check, "open-update": open, "update-status": status, shortcut: node() };
  const document = { ...node(), getElementById: id => nodes[id] };
  const requests = [];
  const runtime = { sendMessage(message, reply) { requests.push({ message, reply }); } };
  const chrome = { runtime };
  runInSandbox(optionsSource, { chrome, document });
  document.DOMContentLoaded();
  assert.equal(open.disabled, true);
  requests[0].reply(available);
  assert.equal(open.disabled, false);
  assert.equal(open.textContent, "下载新版");
  return { check, open, status, requests, runtime, chrome };
}

test("options: an open callback cannot enable the button or replace the status of a newer check", () => {
  for (const checkFirst of [false, true]) {
    const { check, open, requests, status } = optionsFixture();
    open.click();
    assert.equal(requests[1].message.sourceId, "gitcode");
    check.click();
    assert.equal(check.disabled, true);
    const finishCheck = () => requests[2].reply(available);
    const finishOpen = () => requests[1].reply({ ok: false });
    if (checkFirst) finishCheck();
    else finishOpen();
    assert.equal(open.disabled, true);
    assert.match(status.textContent, checkFirst ? /发现新版本/ : /正在检查/);
    if (checkFirst) finishOpen();
    else finishCheck();
    assert.equal(check.disabled, false);
    assert.equal(open.disabled, false);
    assert.match(status.textContent, /发现新版本/);
  }
});

test("options: failed checks clear the previous download label and source", () => {
  for (const failure of ["reply", "status", "lastError", "throw"]) {
    const { check, open, requests, status, runtime } = optionsFixture();
    const send = runtime.sendMessage;
    if (failure === "throw") runtime.sendMessage = () => { throw new Error("invalidated"); };
    check.click();
    runtime.sendMessage = send;
    if (failure === "lastError") runtime.lastError = { message: "unavailable" };
    if (failure === "status") requests[1].reply({ ok: true, update: { status: "error" } });
    if (failure === "reply" || failure === "lastError") requests[1].reply(failure === "reply" ? { ok: false } : available);
    delete runtime.lastError;
    assert.match(status.textContent, /无法检查/);
    assert.equal(open.textContent, "打开项目页");
    assert.equal(open.disabled, false);
    open.click();
    assert.equal(requests.at(-1).message.sourceId, "");
  }
});

test("options: losing the runtime cannot leave either button disabled", () => {
  const { check, open, status, chrome } = optionsFixture();
  delete chrome.runtime;
  check.click();
  assert.equal(check.disabled, false);
  assert.equal(open.disabled, false);
  assert.equal(open.textContent, "打开项目页");
  open.click();
  assert.equal(open.disabled, false);
  assert.match(status.textContent, /无法打开项目页/);
});

test("options: project-page failure clears the available color while leaving the checked source retryable", () => {
  const { open, status, requests } = optionsFixture();
  const checked = status.textContent;
  assert.equal(status.classList.has("available"), true);
  open.click();
  requests[1].reply({ ok: false });
  assert.equal(status.classList.has("available"), false);
  assert.equal(status.classList.has("error"), true);
  open.click();
  assert.equal(requests[2].message.sourceId, "gitcode");
  requests[2].reply({ ok: true });
  assert.equal(status.textContent, checked);
  assert.equal(status.classList.has("available"), true);
  assert.equal(status.classList.has("error"), false);
});

test("options: opening the project on retry does not turn a failed version check into success", () => {
  const { open, check, status, requests } = optionsFixture();
  check.click();
  requests[1].reply({ ok: false });
  open.click();
  requests[2].reply({ ok: false });
  assert.match(status.textContent, /无法打开项目页/);
  open.click();
  requests[3].reply({ ok: true });
  assert.match(status.textContent, /无法检查/);
  assert.equal(status.classList.has("error"), true);
});

for (const [file, action] of [[EXTENSION_PATH, "open-extension-update"], [USERSCRIPT_PATH, "open-script-update-gitcode"]]) {
  test(action + ": failures stay beside the update controls and clear on retry", async () => {
    const source = readSource(file);
    let pending = Promise.withResolvers(), notice;
    const panelErrors = [];
    const meta = { querySelector: () => notice, appendChild: node => { notice = node; } };
    const settings = { querySelector: () => meta };
    const api = runInSandbox(["handleUpdateRequest", "handlePlatformAction"]
      .map(name => extractFunction(source, name)).join("\n"), {
      SETTINGS_ID: "settings", PANEL_ID: "panel", extensionUpdateOpening: false, scriptUpdateOpening: false,
      document: {
        getElementById: () => settings,
        createElement: () => ({ dataset: {}, setAttribute() {}, remove() { if (notice === this) notice = null; } }),
      },
      openLatestUserscript: () => pending.promise, openExtensionUpdatePage: () => pending.promise,
      showError: error => panelErrors.push(error.message),
    });
    api.handlePlatformAction(action);
    pending.reject(new Error("更新源连接失败"));
    await new Promise(setImmediate);
    assert.deepEqual(panelErrors, [], "an update must not interrupt the panel's foreground operation");
    assert.equal(notice.textContent, "更新源连接失败");
    assert.equal(notice.hidden, false);
    pending = Promise.withResolvers();
    api.handlePlatformAction(action);
    pending.resolve();
    await new Promise(setImmediate);
    assert.equal(notice, null);

    pending = Promise.withResolvers();
    api.handlePlatformAction(action);
    // Closing settings removes the original notification with the dialog.
    notice.remove();
    pending.reject(new Error("上次打开失败"));
    await new Promise(setImmediate);
    assert.equal(notice, null, "a late failure must not reappear in a reopened dialog");
    assert.deepEqual(panelErrors, []);

    api.document.getElementById = id => id === "panel" ? settings : null;
    pending = Promise.withResolvers();
    api.handlePlatformAction(action);
    const original = notice;
    api.extensionUpdateOpening = api.scriptUpdateOpening = true;
    api.handlePlatformAction(action);
    assert.equal(notice, original, "a double-click on the banner must not supersede the pending attempt");
    pending.reject(new Error("项目页打开失败"));
    await new Promise(setImmediate);
    assert.equal(notice.textContent, "项目页打开失败");
  });
}

test("content: rechecks preserve a verified update on worker or runtime failure", async () => {
  const source = readSource(EXTENSION_PATH);
  for (const failure of ["result", "runtime"]) {
    let reply;
    const api = runInSandbox(["requestExtensionUpdateCheck", "checkExtensionUpdate", "normalizeExtensionUpdateResult",
      "isExtensionRuntimeAvailable", "isValidExtensionVersion"]
      .map(name => extractFunction(source, name, { async: name === "checkExtensionUpdate" })).join("\n"), {
      EXTENSION_UPDATE_CHECK_MESSAGE: "check", SCRIPT_VERSION: "1",
      extensionUpdateCheckSeq: 0, extensionUpdateState: available.update,
      extensionUpdateChecking: false, extensionUpdateCheckFailed: false, extensionUpdateCheckPromise: null,
      syncSettingsExtensionUpdateUi() {}, render() {}, isExtensionUpdateCheckActive: () => true,
      chrome: { runtime: { id: "extension", sendMessage(_message, callback) { reply = callback; } } },
    });
    const pending = api.checkExtensionUpdate({ force: true });
    assert.equal(api.extensionUpdateChecking, true);
    if (failure === "runtime") delete api.chrome.runtime;
    reply({ ok: true, update: { status: "error" } });
    assert.equal(await pending, available.update);
    assert.equal(api.extensionUpdateChecking, false);
  }
});

test("content: failed manual checks cannot claim success or hide a verified download", async () => {
  const source = readSource(EXTENSION_PATH);
  const names = ["requestExtensionUpdateCheck", "checkExtensionUpdate", "normalizeExtensionUpdateResult",
    "isExtensionRuntimeAvailable", "isValidExtensionVersion", "syncSettingsExtensionUpdateUi", "openExtensionUpdatePage"];
  const script = names.map(name => extractFunction(source, name, { async: name === "checkExtensionUpdate" })).join("\n");
  for (const previous of ["current", "available"]) {
    const classes = new Set();
    const status = {
      classList: { add: name => classes.add(name), remove: (...names) => names.forEach(name => classes.delete(name)) },
      replaceChildren() { this.text = ""; }, append(text) { this.text += text; }, appendChild() {}, setAttribute() {},
    };
    const check = {}, open = { classList: { toggle() {} } };
    const root = { querySelector: selector => selector.includes("status") ? status : selector.includes("check") ? check : open };
    const calls = [];
    const runtime = { id: "extension", sendMessage(message, reply) { calls.push({ message, reply }); } };
    const api = runInSandbox(script, {
      chrome: { runtime }, SETTINGS_ID: "settings", SCRIPT_VERSION: "1",
      document: {
        getElementById: () => root, createTextNode: text => text,
        createElement: () => ({ dataset: {}, setAttribute() {} }),
      },
      EXTENSION_UPDATE_CHECK_MESSAGE: "check", EXTENSION_UPDATE_OPEN_MESSAGE: "open",
      extensionUpdateCheckSeq: 0, extensionUpdateState: { status: "idle" }, extensionUpdateCheckPromise: null,
      extensionUpdateChecking: false, extensionUpdateCheckFailed: false, extensionUpdateOpening: false,
      isExtensionUpdateCheckActive: () => true, isSettingsDialogOpen: () => true, render() {},
    });
    const current = { ok: true, update: { ...available.update, status: "current", remoteVersion: "1" } };
    const automatic = api.checkExtensionUpdate();
    calls.at(-1).reply(previous === "current" ? current : available);
    await automatic;
    for (const failure of [{ ok: true, update: { status: "error" } }, { ok: false }]) {
      const manual = api.checkExtensionUpdate({ force: true });
      assert.equal(calls.at(-1).message.force, true);
      calls.at(-1).reply(failure);
      await manual;
      assert.match(status.text, /无法检查|检查失败/);
      assert.doesNotMatch(status.text, /已是最新版本/);
      assert.equal(classes.has("warning"), true);
      assert.equal(check.disabled, false);
      if (previous === "available") {
        assert.match(status.text, /上次.*v2.*GitCode/);
        assert.equal(open.textContent, "下载新版");
        const opening = api.openExtensionUpdatePage();
        assert.equal(calls.at(-1).message.sourceId, "gitcode");
        calls.at(-1).reply({ ok: true });
        await opening;
        assert.equal(classes.has("warning"), true);
      }
    }
    const retry = api.checkExtensionUpdate({ force: true });
    calls.at(-1).reply(current);
    await retry;
    assert.match(status.text, /已是最新版本/);
    assert.equal(classes.has("warning"), false);
    assert.equal(open.textContent, "打开项目页");
  }
});

test("content: a synchronous open failure releases the settings button for another attempt", async () => {
  const states = [];
  const api = runInSandbox(extractFunction(readSource(EXTENSION_PATH), "openExtensionUpdatePage"), {
    EXTENSION_UPDATE_OPEN_MESSAGE: "open", extensionUpdateState: {}, extensionUpdateOpening: false,
    isExtensionRuntimeAvailable: () => true, syncSettingsExtensionUpdateUi: () => states.push(api.extensionUpdateOpening),
    chrome: { runtime: { sendMessage() { throw new Error("invalidated"); } } },
  });
  await assert.rejects(api.openExtensionUpdatePage(), /invalidated/);
  api.chrome.runtime.sendMessage = (_message, reply) => reply({ ok: true });
  await api.openExtensionUpdatePage();
  assert.deepEqual(states, [true, false, true, false]);
  let reply;
  api.chrome.runtime.sendMessage = (_message, callback) => { reply = callback; };
  const pending = api.openExtensionUpdatePage();
  api.isExtensionRuntimeAvailable = () => false;
  delete api.chrome.runtime;
  reply();
  await assert.rejects(pending, /扩展上下文已失效/);
  assert.equal(api.extensionUpdateOpening, false);
});
