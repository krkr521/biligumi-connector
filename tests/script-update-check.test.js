"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  USERSCRIPT_PATH,
  readSource,
  extractFunction,
  extractConstants,
  runInSandbox,
} = require("./_source");

const source = readSource(USERSCRIPT_PATH);
const constants = extractConstants(source, ["SCRIPT_VERSION", "SCRIPT_UPDATE_TIMEOUT_MS", "SCRIPT_UPDATE_CACHE_TTL_MS"]);
const sourcesStart = source.indexOf("  const SCRIPT_UPDATE_SOURCES = [");
const sourcesEnd = source.indexOf("\n  ];", sourcesStart);
assert.notEqual(sourcesStart, -1, "missing SCRIPT_UPDATE_SOURCES");
assert.notEqual(sourcesEnd, -1, "missing end of SCRIPT_UPDATE_SOURCES");
const sourcesLiteral = source.slice(source.indexOf("[", sourcesStart), sourcesEnd + 4);
const sourceSandbox = {};
runInSandbox("globalThis.sources = " + sourcesLiteral, sourceSandbox);
constants.SCRIPT_UPDATE_SOURCES = sourceSandbox.sources;

const pureFunctions = [
  extractFunction(source, "getScriptUpdateStatus"),
  extractFunction(source, "isValidUserscriptVersion"),
  extractFunction(source, "parseUserscriptVersion"),
  extractFunction(source, "compareScriptVersions"),
].join("\n");
const pureSandbox = {};
runInSandbox(pureFunctions + "\n;globalThis.updatePure = { parseUserscriptVersion, compareScriptVersions };", pureSandbox);

assert.match(source, /^\/\/ @connect\s+raw\.githubusercontent\.com$/m);
assert.match(source, /^\/\/ @connect\s+api\.gitcode\.com$/m);
assert.match(source, /^\/\/ @connect\s+raw\.gitcode\.com$/m);
assert.equal(constants.SCRIPT_VERSION, pureSandbox.updatePure.parseUserscriptVersion(source));
assert.equal(constants.SCRIPT_UPDATE_TIMEOUT_MS, 4000);
assert.equal(constants.SCRIPT_UPDATE_CACHE_TTL_MS, 21600000);
assert.equal(constants.SCRIPT_UPDATE_SOURCES.length, 2);
assert.equal(constants.SCRIPT_UPDATE_SOURCES[0].id, "github");
assert.equal(constants.SCRIPT_UPDATE_SOURCES[1].id, "gitcode");
assert.ok(new URL(constants.SCRIPT_UPDATE_SOURCES[0].url).pathname.endsWith(".user.js"));
assert.match(constants.SCRIPT_UPDATE_SOURCES[1].branchUrl, /^https:\/\/api\.gitcode\.com\//);
assert.match(constants.SCRIPT_UPDATE_SOURCES[1].rawUrlPrefix, /^https:\/\/raw\.gitcode\.com\//);
assert.ok(constants.SCRIPT_UPDATE_SOURCES[1].rawUrlSuffix.endsWith(".user.js"));
assert.ok(!constants.SCRIPT_UPDATE_SOURCES[0].url.includes("_biligumi_update="));

assert.equal(pureSandbox.updatePure.parseUserscriptVersion("// ==UserScript==\n// @name Test\n// @version 1.2.3\n// ==/UserScript==\n// @version 9.9.9"), "1.2.3");
assert.equal(pureSandbox.updatePure.parseUserscriptVersion("// @version 1.2.3"), "");
for (const invalid of ["99.invalid", "1.2", "9007199254740992.0.0", "1.2.3\n// @version 4.5.6", "1.2.3\n// @version"]) {
  assert.equal(pureSandbox.updatePure.parseUserscriptVersion("// ==UserScript==\n// @version " + invalid + "\n// ==/UserScript=="), "");
}
assert.equal(pureSandbox.updatePure.parseUserscriptVersion("// ==UserScript==\r\n// @version 1.2.3.4\r\n// ==/UserScript=="), "1.2.3.4");
assert.equal(pureSandbox.updatePure.compareScriptVersions("0.7.9", "0.7.10"), -1);
assert.equal(pureSandbox.updatePure.compareScriptVersions("0.7.10", "0.7.10"), 0);
assert.equal(pureSandbox.updatePure.compareScriptVersions("0.8.0", "0.7.15"), 1);
assert.equal(pureSandbox.updatePure.compareScriptVersions("1.0.0-beta.1", "1.0.0"), -1);
assert.equal(pureSandbox.updatePure.compareScriptVersions("1.0.0-beta.2", "1.0.0-beta.10"), -1);

const sourceValidationFunctions = [
  extractFunction(source, "getScriptUpdateStatus"),
  extractFunction(source, "isValidUserscriptVersion"),
  extractFunction(source, "normalizeScriptUpdateSource"),
  extractFunction(source, "readCachedScriptUpdateState"),
].join("\n");
const githubSource = constants.SCRIPT_UPDATE_SOURCES[0];
const gitcodeSource = constants.SCRIPT_UPDATE_SOURCES[1];
const validCommit = "a".repeat(40);
const validGitcodeUrl = gitcodeSource.rawUrlPrefix + validCommit + gitcodeSource.rawUrlSuffix;
const cacheNow = 2000000000000;
const cacheSandbox = {
  SCRIPT_UPDATE_SOURCES: constants.SCRIPT_UPDATE_SOURCES,
  SCRIPT_UPDATE_CACHE_TTL_MS: constants.SCRIPT_UPDATE_CACHE_TTL_MS,
  SCRIPT_VERSION: "0.7.20", // Keep the cache fixture's current/future versions independent of releases.
  STORAGE: { scriptUpdateCache: "update-cache" },
  Date: { now: () => cacheNow },
  compareScriptVersions: pureSandbox.updatePure.compareScriptVersions,
  cached: null,
  readJsonValue() { return cacheSandbox.cached; },
};
runInSandbox(sourceValidationFunctions + "\n;globalThis.updateCache = { normalizeScriptUpdateSource, readCachedScriptUpdateState };", cacheSandbox);
assert.equal(cacheSandbox.updateCache.normalizeScriptUpdateSource({ id: "github", url: githubSource.url }).url, githubSource.url);
assert.equal(cacheSandbox.updateCache.normalizeScriptUpdateSource({ id: "github", url: "https://evil.example/update.user.js" }), null);
assert.equal(cacheSandbox.updateCache.normalizeScriptUpdateSource({ id: "gitcode", url: validGitcodeUrl, checkUrl: validGitcodeUrl }).url, validGitcodeUrl);
assert.equal(cacheSandbox.updateCache.normalizeScriptUpdateSource({ id: "gitcode", url: gitcodeSource.rawUrlPrefix + "main" + gitcodeSource.rawUrlSuffix }), null);
cacheSandbox.cached = { remoteVersion: "0.7.21", sourceId: "github", url: githubSource.url, checkedAt: cacheNow - 1000 };
assert.equal(cacheSandbox.updateCache.readCachedScriptUpdateState().status, "available");
cacheSandbox.cached.remoteVersion = "0.7.19";
assert.equal(cacheSandbox.updateCache.readCachedScriptUpdateState().status, "older");
for (const version of ["99.invalid", ["9.8.7"], "1.2.3.4.5", "1.2.3-beta"]) {
  cacheSandbox.cached.remoteVersion = version;
  assert.equal(cacheSandbox.updateCache.readCachedScriptUpdateState().status, "idle");
}
cacheSandbox.cached = { remoteVersion: "0.7.21", sourceId: "github", url: "https://evil.example/update.user.js", checkedAt: cacheNow - 1000 };
assert.equal(cacheSandbox.updateCache.readCachedScriptUpdateState().status, "idle");
cacheSandbox.cached = { remoteVersion: "0.7.21", sourceId: "github", url: githubSource.url, checkedAt: cacheNow + 1000 };
assert.equal(cacheSandbox.updateCache.readCachedScriptUpdateState().status, "idle");
cacheSandbox.cached = { remoteVersion: "0.7.21", sourceId: "github", url: githubSource.url, checkedAt: cacheNow - constants.SCRIPT_UPDATE_CACHE_TTL_MS - 1 };
assert.equal(cacheSandbox.updateCache.readCachedScriptUpdateState().status, "idle");

const renderSettingsDialog = extractFunction(source, "renderSettingsUpdateActions");
assert.match(renderSettingsDialog, /data-action="open-script-update"/);
assert.match(renderSettingsDialog, /data-action="open-script-update-gitcode"/);
assert.match(renderSettingsDialog, /data-role="settings-update-gitcode"/);
assert.match(renderSettingsDialog, /data-role="settings-update-status"/);
assert.match(renderSettingsDialog, /aria-live="polite"/);

const renderPanel = extractFunction(source, "render");
assert.equal(renderPanel.includes("renderScriptUpdateBanner()"), false, "the update banner must not be rendered as a top-level panel layer");
assert.ok(renderPanel.includes('updatePanelHtml(panel, `${headerHtml}${renderInlineConfirm()}`, preserveContent);'), "collapsed bound panel must render only its header and pending inline confirmation");

const renderPanelNoticeSlot = extractFunction(source, "renderPanelNoticeSlot");
assert.match(renderPanelNoticeSlot, /renderScriptUpdateBanner\(\)/, "userscript panel notice slot must render the update warning");
const renderSearchOrSubject = extractFunction(source, "renderSearchOrSubject");
assert.match(renderSearchOrSubject, /biligumi-search-pane[\s\S]*?renderPanelNoticeSlot\(\)/, "unbound full panels must place the update warning inside their content pane");
assert.match(renderSearchOrSubject, /biligumi-card-body[\s\S]*?renderPanelNoticeSlot\(\)/, "bound full panels must place the update warning inside their card body");
const renderStandaloneSearchPanel = extractFunction(source, "renderStandaloneSearchPanel");
assert.match(renderStandaloneSearchPanel, /biligumi-search-pane[\s\S]*?renderPanelNoticeSlot\(\)/, "standalone panels must place the update warning inside their expandable content pane");

const renderScriptUpdateBanner = extractFunction(source, "renderScriptUpdateBanner");
assert.match(source, /#\$\{PANEL_ID\} \.biligumi-update-banner \.biligumi-update-banner-actions \.biligumi-button \{[\s\S]*?border-radius: 6px;/);
assert.match(renderScriptUpdateBanner, /data-action="open-script-update"/);
assert.match(renderScriptUpdateBanner, /data-action="open-script-update-gitcode"/);
assert.match(renderScriptUpdateBanner, /使用 GitCode 更新/);
assert.match(renderScriptUpdateBanner, /data-action="dismiss-script-update"/);
assert.match(renderScriptUpdateBanner, /本次更新不再提醒/);
assert.match(renderScriptUpdateBanner, /isScriptUpdateNoticeVisible\(\)/);

assert.match(renderPanel, /if \(state\.panelCollapsed\) \{[\s\S]*\$\{headerHtml\}\$\{renderInlineConfirm\(\)\}/);
assert.ok(!renderPanel.includes("${headerHtml}${renderScriptUpdateBanner()}${renderInlineConfirm()}"), "collapsed primary panel must not render update actions");

const isPanelSleeping = extractFunction(source, "isPanelSleeping");
assert.match(isPanelSleeping, /state\.panelCollapsed/);
assert.match(isPanelSleeping, /standaloneSearchExpanded/);
const isScriptUpdateCheckActive = extractFunction(source, "isScriptUpdateCheckActive");
assert.match(isScriptUpdateCheckActive, /state\.settingsOpen \|\| !isPanelSleeping\(\)/);
const isScriptUpdateNoticeVisible = extractFunction(source, "isScriptUpdateNoticeVisible");
assert.match(isScriptUpdateNoticeVisible, /scriptUpdateState\.status !== "available"/);
assert.match(isScriptUpdateNoticeVisible, /STORAGE\.scriptUpdateDismissedVersion/);

const dismissScriptUpdateNotice = extractFunction(source, "dismissScriptUpdateNotice");
assert.match(dismissScriptUpdateNotice, /STORAGE\.scriptUpdateDismissedVersion/);
assert.match(dismissScriptUpdateNotice, /scriptUpdateState\.remoteVersion/);

const handlePanelClick = extractFunction(source, "handlePlatformAction");
assert.match(handlePanelClick, /action === "check-script-update"/);
assert.match(handlePanelClick, /action === "open-script-update"/);
assert.match(handlePanelClick, /action === "open-script-update-gitcode"/);
assert.match(handlePanelClick, /openLatestUserscript\("gitcode"\)/);
assert.match(handlePanelClick, /action === "dismiss-script-update"/);

const resolveScriptUpdateSource = extractFunction(source, "resolveScriptUpdateSource", { async: true });
assert.match(resolveScriptUpdateSource, /branchUrl/);
assert.match(resolveScriptUpdateSource, /commit\.id/);
assert.match(resolveScriptUpdateSource, /rawUrlPrefix/);
assert.match(resolveScriptUpdateSource, /\^\[a-f0-9\]\{40\}\$/);

const checkScriptUpdate = extractFunction(source, "checkScriptUpdate", { async: true });
assert.match(checkScriptUpdate, /if \(!isScriptUpdateCheckActive\(\)\) return scriptUpdateState/);
assert.match(checkScriptUpdate, /for \(const configuredSource of SCRIPT_UPDATE_SOURCES\)/);
assert.match(checkScriptUpdate, /if \(!isScriptUpdateCheckActive\(\)\)/);
assert.match(checkScriptUpdate, /resolveScriptUpdateSource\(configuredSource\)/);
assert.match(checkScriptUpdate, /cacheScriptUpdateState\(scriptUpdateState\)/);
assert.match(checkScriptUpdate, /render\(\)/);
assert.ok(!checkScriptUpdate.includes("remountSettingsDialog"));

const resolvePreferredScriptUpdateSource = extractFunction(source, "resolvePreferredScriptUpdateSource", { async: true });
assert.match(resolvePreferredScriptUpdateSource, /preferredSourceId === "gitcode"/);
assert.match(resolvePreferredScriptUpdateSource, /resolveScriptUpdateSource\(configuredSource\)/);
assert.match(resolvePreferredScriptUpdateSource, /fetchScriptSource\(source\)/);
assert.match(resolvePreferredScriptUpdateSource, /GitCode 尚未同步/);

const openLatestUserscript = extractFunction(source, "openLatestUserscript", { async: true });
assert.match(openLatestUserscript, /if \(scriptUpdateOpening\) return/);
assert.match(openLatestUserscript, /resolvePreferredScriptUpdateSource\(preferredSourceId\)/);
assert.match(openLatestUserscript, /GM_openInTab\(source\.url/);
assert.ok(!openLatestUserscript.includes("window.open"));

const init = extractFunction(source, "init");
assert.match(init, /if \(isScriptUpdateCheckActive\(\)\) checkScriptUpdate\(\)/);
const togglePanelCollapsed = extractFunction(source, "togglePanelCollapsed");
assert.match(togglePanelCollapsed, /if \(isScriptUpdateCheckActive\(\)\) checkScriptUpdate\(\)/);

const closeSettings = extractFunction(source, "closeSettings", { async: true });
assert.ok(!closeSettings.includes("scriptUpdateCheckSeq"), "closing settings must not cancel the page-level update check");
assert.ok(!closeSettings.includes("scriptUpdateCheckPromise"), "closing settings must not orphan the in-flight update promise");

const remountSettingsDialog = extractFunction(source, "remountSettingsDialog");
assert.match(remountSettingsDialog, /syncSettingsUpdateUi\(\)/);

console.log("script update check tests passed");

test("userscript: GitCode branch commit.id and commit.sha both select an exact revision", async () => {
  const gitcode = constants.SCRIPT_UPDATE_SOURCES[1];
  for (const name of ["id", "sha"]) {
    const commit = "a".repeat(40);
    const api = runInSandbox(resolveScriptUpdateSource, {
      requestScriptUpdateText: async () => JSON.stringify({ commit: { [name]: commit } }),
    });
    const selected = await api.resolveScriptUpdateSource(gitcode);
    assert.equal(selected.url, gitcode.rawUrlPrefix + commit + gitcode.rawUrlSuffix);
    api.requestScriptUpdateText = async () => JSON.stringify({ commit: { [name]: "broken" } });
    await assert.rejects(api.resolveScriptUpdateSource(gitcode), /有效提交/);
  }
});

test("userscript: a malformed primary version falls back without being cached", async () => {
  const cached = [];
  const api = runInSandbox([pureFunctions, checkScriptUpdate].join("\n"), {
    ...constants, SCRIPT_VERSION: "1.2.3",
    scriptUpdateState: { status: "idle" }, scriptUpdateCheckPromise: null, scriptUpdateCheckSeq: 0, scriptUpdateCheckFailed: false,
    isScriptUpdateCheckActive: () => true, syncSettingsUpdateUi() {}, render() {},
    resolveScriptUpdateSource: async source => source,
    cacheScriptUpdateState: result => cached.push(result.remoteVersion),
    fetchScriptSource: async source => "// ==UserScript==\n// @version " +
      (source.id === "github" ? "99.invalid" : "1.2.4") + "\n// ==/UserScript==",
  });
  const result = await api.checkScriptUpdate();
  assert.equal(result.status, "available");
  assert.equal(result.source.id, "gitcode");
  assert.deepEqual(cached, ["1.2.4"]);
});

function createUpdateUi(fetchScriptSource) {
  const controls = {};
  for (const key of ["settings-update-status", "settings-update-now", "settings-update-gitcode"]) {
    const classes = new Set();
    controls[key] = {
      classes,
      classList: { add: name => classes.add(name), remove: (...names) => names.forEach(name => classes.delete(name)), toggle() {} },
      setAttribute(key, value) { this[key] = value; },
      replaceChildren() { this.retry = null; }, append(value) { this.message = value; }, appendChild(button) { this.retry = button; },
    };
  }
  const api = runInSandbox([pureFunctions, checkScriptUpdate, resolvePreferredScriptUpdateSource,
    extractFunction(source, "normalizeScriptUpdateSource"), extractFunction(source, "syncSettingsUpdateUi")].join("\n"), {
    ...constants, SCRIPT_VERSION: "1.2.3", SETTINGS_ID: "settings",
    scriptUpdateCheckFailed: false,
    scriptUpdateState: { status: "idle" }, scriptUpdateCheckPromise: null, scriptUpdateCheckSeq: 0, scriptUpdateOpening: false,
    isScriptUpdateCheckActive: () => true, isSettingsDialogOpen: () => true, render() {}, cacheScriptUpdateState() {},
    document: {
      getElementById: () => ({ querySelector: selector => controls[selector.split("'")[1]] }),
      createTextNode: text => text, createElement: () => ({ dataset: {}, setAttribute() {} }),
    },
    resolveScriptUpdateSource: async source => source,
    fetchScriptSource,
  });
  return { api, button: controls["settings-update-now"], status: controls["settings-update-status"] };
}

test("userscript: neither source offers a downgrade as a reinstall, but an equal release is usable", async () => {
  let version = "1.2.2";
  const { api, button } = createUpdateUi(async () => "// ==UserScript==\n// @version " + version + "\n// ==/UserScript==");
  assert.equal((await api.checkScriptUpdate()).status, "older");
  assert.equal(button.disabled, true);
  assert.match(button["aria-label"], /1\.2\.2.*低于.*1\.2\.3/);
  for (const preferred of ["", "gitcode"]) await assert.rejects(api.resolvePreferredScriptUpdateSource(preferred), /低于/);
  version = "1.2.3";
  assert.equal((await api.checkScriptUpdate({ force: true })).status, "current");
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, "重新安装");
  assert.equal((await api.resolvePreferredScriptUpdateSource()).id, "github");
  assert.equal((await api.resolvePreferredScriptUpdateSource("gitcode")).id, "gitcode");
  version = "1.2.4";
  assert.equal((await api.checkScriptUpdate({ force: true })).status, "available");
  assert.equal(button.textContent, "立即更新");
  version = "1.2.3";
  await assert.rejects(api.resolvePreferredScriptUpdateSource("gitcode"), /尚未同步/);
});

test("userscript: failed rechecks show retry and retain the verified script without allowing downgrades", async () => {
  for (const remoteVersion of ["1.2.3", "1.2.4", "1.2.2"]) {
    const attempts = [];
    const { api, status, button } = createUpdateUi(async source => {
      attempts.push(source.id);
      throw new Error("offline");
    });
    const previous = api.scriptUpdateState = {
      status: api.getScriptUpdateStatus(remoteVersion), remoteVersion, checkedAt: cacheNow,
      source: { id: "gitcode", url: validGitcodeUrl },
    };
    api.Date = { now: () => cacheNow };
    await api.checkScriptUpdate();
    assert.deepEqual(attempts, []);
    // Settings checks again after six hours. Older versions expose a manual retry immediately.
    const older = previous.status === "older";
    if (!older) api.Date.now = () => cacheNow + constants.SCRIPT_UPDATE_CACHE_TTL_MS + 1;
    assert.equal(await api.checkScriptUpdate({ force: older }), previous);
    assert.deepEqual(attempts, ["github", "gitcode"]);
    assert.match(status.message, /无法检查|检查失败/);
    assert.doesNotMatch(status.message, /已是最新版本/);
    assert.equal(status.classes.has("warning"), true);
    assert.equal(status.classes.has("available"), false);
    assert.equal(status.retry?.dataset.action, "check-script-update");
    assert.equal(button.disabled, older);
    if (older) {
      assert.match(status.message, /上次.*1\.2\.2.*低于/);
      await assert.rejects(api.resolvePreferredScriptUpdateSource(), /低于/);
    } else {
      if (previous.status === "available") assert.match(status.message, /上次.*1\.2\.4.*GitCode/);
      assert.equal((await api.resolvePreferredScriptUpdateSource()).url, validGitcodeUrl);
    }
    api.fetchScriptSource = async () => "// ==UserScript==\n// @version 1.2.3\n// ==/UserScript==";
    await api.checkScriptUpdate({ force: true });
    assert.match(status.message, /已是最新版本/);
    assert.equal(status.classes.has("warning"), false);
    assert.equal(status.retry, null);
    assert.equal(button.disabled, false);
  }
});

test("userscript: overlapping forced checks never discard a previous valid result or restore a checking state", async () => {
  for (const status of ["current", "available"]) {
    const previous = { status, remoteVersion: status === "current" ? "1.0" : "2.0", source: { id: "github" } };
    const reads = [];
    const api = runInSandbox([extractFunction(source, "getScriptUpdateStatus"), checkScriptUpdate].join("\n"), {
      scriptUpdateState: previous, scriptUpdateCheckPromise: null, scriptUpdateCheckSeq: 0, scriptUpdateCheckFailed: false,
      SCRIPT_UPDATE_SOURCES: [{ id: "github" }], SCRIPT_VERSION: "1.0",
      isScriptUpdateCheckActive: () => true, syncSettingsUpdateUi() {}, render() {},
      resolveScriptUpdateSource: async source => source, parseUserscriptVersion: value => value,
      compareScriptVersions: pureSandbox.updatePure.compareScriptVersions,
      cacheScriptUpdateState() { throw new Error("unavailable"); },
      fetchScriptSource() { const pending = Promise.withResolvers(); reads.push(pending); return pending.promise; },
    });
    const first = api.checkScriptUpdate({ force: true });
    await new Promise(setImmediate);
    const second = api.checkScriptUpdate({ force: true });
    await new Promise(setImmediate);
    reads[1].reject(new Error("offline"));
    await second;
    reads[0].resolve("3.0");
    await first;
    assert.equal(api.scriptUpdateState, previous);
    assert.equal(api.scriptUpdateCheckFailed, true, "a stale success cannot hide a newer failure");
    assert.equal(api.scriptUpdateCheckPromise, null);
    const next = api.checkScriptUpdate({ force: true });
    await new Promise(setImmediate);
    reads[2].resolve("4.0");
    assert.equal((await next).remoteVersion, "4.0", "cache failure cannot invalidate a fresh response");
    assert.equal(api.scriptUpdateCheckFailed, false);
  }
});
