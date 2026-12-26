"use strict";

// Compare the installed implementations directly, including all route and
// persistence guards. Adapter normalization used to mask real divergences.

const assert = require("node:assert/strict");

const {
  USERSCRIPT_PATH,
  EXTENSION_PATH,
  readSource,
  extractFunction,
  runInSandbox,
} = require("./_source");

const userscriptSource = readSource(USERSCRIPT_PATH);
const extensionSource = readSource(EXTENSION_PATH);

// No route/storage adapter usage: must be byte-identical across both builds.
const IDENTICAL_FUNCTIONS = [
  "updatePanelHtml",
  "reconcilePanelChildren",
  "bindPanelEvents",
  "bindPanelInputDrafts",
  "refreshEpisodeContextIfChanged",
  "isVideoCollectionSelectionAheadOfRoute",
  "getCurrentRouteSelectionKey",
  "rememberVideoLabels",
  "refreshPageContext",
  "getCollectionWriteState", "retireCollectionProgress",
  "trackCollectionWrite",
  "getCollectionBindingSourceSignature",
  "ensureCollectionBindingSourceCurrent",
  "getCollectionBindingStartOptions",
  "reviseCollectionRangeBindingProposal",
  "renderCollectionBindingEditor",
  "handleCollectionBindingStartChange",
  "sameCollectionMappingRule",
  "validateCollectionRangeBindingWrite",
  "normalizeBindingSubjects",
  "normalizeBindings",
  "isUsableBindingEvidence",
  "storedWhitelistText",
  "updateCurrentWhitelistLabel",
  "finishSettingsReset",
  "normalizeBindingEpisodeTotal",
  "normalizeCollectionMappings",
  "normalizeCollectionMappingRule",
  "normalizeCollectionSegmentProgress",
  "parseCollectionPartTitle",
  "parseBareCollectionEpisodeTitle",
  "parseChineseNumber",
  "parseCollectionFragment",
  "getCollectionPartRows",
  "getQualifiedCollectionPartRows",
  "getCurrentCollectionLayoutContext",
  "getCurrentCollectionPartContext",
  "getCollectionLogicalEpisodeCount",
  "isCollectionRangeMappingEligible",
  "isOrdinaryEpisodeCollectionForTotal",
  "getDeclaredTotalEpisodeCount",
  "getStoredSubjectDeclaredTotalEpisodeCount",
  "getCollectionPartBindingKey",
  "getCollectionPartDirectBindingSubjectId",
  "getCurrentDirectBindingSubjectId",
  "isCurrentOrdinaryEpisodeCollection",
  "refreshCurrentBindingIfChanged",
  "getCollectionMappingRules",
  "getCollectionMappingResolution",
  "getCollectionMappingRule",
  "getCollectionMappedEpisodeNo",
  "putCollectionMappingRule",
  "removeCollectionMappingRule",
  "formatCollectionRangeBindingPrompt",
  "formatLongVideoRangeGroupBindingPrompt",
  "formatCollectionSourceRange",
  "formatCollectionTargetEpisodeLabel",
  "formatCollectionTargetRange",
  "isCurrentCollectionPartAutoMarkEligible",
  "getCollectionSegmentCount",
  "getCollectionSegmentProgressKey",
  "isAutoWatchDirectBindingCurrent",
  "isNaturalAutoWatchTimeAdvance",
  "renderCollectionMappingHint",
  "detectCurrentEpisodeNo",
  "getEpisodeLabelLocalNo",
  "getStandaloneEpisodeInferenceContext",
  "isStandaloneEpisodeInferenceContextCurrent",
  "getStandaloneEpisodeInferenceResult",
  "isCurrentEpisodeNumber",
  "getCurrentNormalEpisode",
  "getEpisodeCollectionTypes",
  "getWatchedCount",
  "getProgressInfo",
  "refreshCurrentEpisodeRecognitionState",
  "getCurrentVideoPartEpisodeNo",
  "getCurrentVideoPartContext",
  "getCurrentAvEpisodePart",
  "getArchivePartCount",
  "getVideoPartListNodes",
  "getVideoPartNodeHref",
  "getVideoPartNodeBvid",
  "isCurrentVideoLabel",
  "getActiveEpisodeText",
  "isActiveVideoPartNode",
  "getCurrentLongVideoRangeGroupContext",
  "getCurrentLongVideoRangeGroupKey",
  "getCurrentLongVideoBindingSource",
  "applyLongVideoRangeGroupBinding",
  "getCurrentSeasonSearchKeyword",
  "isExplicitLongVideoPartRange",
  "getBilibiliCollectionTitle",
  "isBilibiliCollectionArchiveTitle",
  "resolveCurrentPageTitle",
  "suggestSearchKeyword",
  "getCurrentPageSearchKeyword",
  "isStandaloneBilibiliPartTitle",
  "renderInlineAutoPreview",
  "renderNonMainPreviewStatus",
  "getBindingKeysForCurrentPage",
  "getCurrentBinding",
  "renderLongVideoBindingPrompt",
  "requestInlineConfirm",
  "settleInlineConfirm",
  "renderInlineConfirm",
  "renderSettingsInlineConfirm",
  "mountSettingsInlineConfirm",
  "removeSettingsInlineConfirm",
  "trapSettingsInlineConfirmFocus",
  "focusInlineConfirmButton",
  "scheduleRouteRefresh",
  "resolveLongVideoBindingSubject",
  "buildLongVideoBindingPromptState",
  "captureVideoPartBindingGuard",
  "showLongVideoBindingPrompt",
  "clearLongVideoBindingPrompt",
  "cancelLongVideoBindingPrompt",
  "stopLongVideoBindingWaitLoop",
  "getLongVideoIdentifyDismissKey",
  "isModalBackdropTarget",
  "handleModalPointerDown",
  "handleModalPointerUp",
  "shouldHandleModalAction",
  "handlePanelKeydown",
];
for (const name of IDENTICAL_FUNCTIONS) {
  const userscriptBlock = extractFunction(userscriptSource, name);
  const extensionBlock = extractFunction(extensionSource, name);
  assert.equal(extensionBlock, userscriptBlock, `${name} must stay identical between userscript and extension`);
}

for (const name of [
  "loadCollectionInferenceChain",
  "inferCollectionRangeBindingStart",
  "inferStandaloneEpisodeFromPrequels",
  "refreshStandaloneEpisodeInference",
  "buildCollectionRangeBindingProposal",
  "buildLongVideoRangeGroupBindingProposal",
  "getSubjectMainEpisodeCountForMapping",
  "getSubjectDeclaredTotalEpisodeCountForMapping",
  "getSubjectMainEpisodeInfoForMapping",
  "recordCurrentCollectionSegmentProgressIfNeeded",
  "isAutoWatchLongVideoContextCurrent",
  "clearCurrentCollectionSegmentProgress",
  "clearCollectionSegmentProgressForRule",
  "clearCollectionSegmentProgressForSubject",
]) {
  const userscriptBlock = extractFunction(userscriptSource, name, { async: true });
  const extensionBlock = extractFunction(extensionSource, name, { async: true });
  assert.equal(extensionBlock, userscriptBlock, `${name} must stay identical between userscript and extension`);
}

for (const name of [
  "requestBindSubject", "applyLongVideoAutoAccept", "beginLongVideoBindingWait", "retryLongVideoBindingWait",
  "resolveLongVideoBindingPrompt", "bindSubject", "unbindSubject", "maybeOfferLongVideoAutoIdentify",
  "captureRouteContext", "isRouteContextCurrent", "ensureRouteContext", "resetSubjectSessionState",
  "updateBindings", "mergeBindingKeys", "migrateCurrentBindingKeys", "updateStoredBindingSubjects",
  "updateStoredCollectionMappings", "updateStoredCollectionSegmentProgress", "writeCollectionEdit", "handleCollectionOperationFailure", "applyProgressTarget",
  "loadSubjectBundle", "loadSubjectBundleFresh", "loadSubjectBundlePreservingLocal", "isEpisodeWriteUncertain",
  "openCollectionEditor", "saveCollectionEditor", "refreshAfterRouteChange", "clearDeleteBridgeTask",
  "readEpisodePages", "verifyTimedOutCollectionWrite", "queueApiRelayRevocation", "resetSettingsToDefaults",
  "persistSettingsReset", "applyOpedSkipDefaults", "prepareWhitelistUpdate", "readWhitelistForUpdate", "normalizeStoredWhitelist",
  "addCurrentPageToWhitelist", "deleteWhitelistSettingItem",
  "queueClearSavedAccessToken", "clearSavedAccessToken", "queueApplySettingsFromDialog",
  "requestBangumiFirstPartyDelete", "applySettingsFromDialog", "closeSettings", "bindModalEvents", "bindSettingsAutoSave",
]) {
  const options = { async: userscriptSource.includes("  async function " + name + "(") };
  assert.equal(extractFunction(extensionSource, name, options), extractFunction(userscriptSource, name, options),
    name + " must stay identical between installed scripts");
}

const routeAdapterSource = [
  extractFunction(extensionSource, "captureRouteContext"),
  extractFunction(extensionSource, "isRouteContextCurrent"),
  extractFunction(extensionSource, "ensureRouteContext"),
].join("\n");
const routeSandbox = {
  state: { pageKey: "page-1" },
  location: { href: "https://www.bilibili.com/video/BV1TEST" },
  routeRefreshSeq: 7,
};
runInSandbox(`${routeAdapterSource}\n;globalThis.adapter = { captureRouteContext, isRouteContextCurrent, ensureRouteContext };`, routeSandbox);

const captured = routeSandbox.adapter.captureRouteContext();
assert.equal(captured.href, "https://www.bilibili.com/video/BV1TEST");
assert.equal(captured.pageKey, "page-1");
assert.equal(captured.routeSeq, 7);
assert.equal(routeSandbox.adapter.isRouteContextCurrent(captured), true);
assert.equal(routeSandbox.adapter.isRouteContextCurrent({ ...captured, href: "https://www.bilibili.com/video/BV2OTHER" }), false, "href change invalidates the context");
assert.equal(routeSandbox.adapter.isRouteContextCurrent({ ...captured, pageKey: "page-2" }), false, "pageKey change invalidates the context");
assert.equal(routeSandbox.adapter.isRouteContextCurrent({ ...captured, routeSeq: 8 }), false, "routeSeq change invalidates the context");
assert.equal(routeSandbox.adapter.isRouteContextCurrent(null), false);
routeSandbox.adapter.ensureRouteContext(captured, "unused");
assert.throws(
  () => routeSandbox.adapter.ensureRouteContext({ ...captured, routeSeq: 9 }, "页面已切换，已取消绑定"),
  /页面已切换，已取消绑定/,
  "stale contexts must abort the pending write",
);

const updateBindings = extractFunction(extensionSource, "updateBindings", { async: true });
require("node:test")("ordinary binding edits keep the fresh read, mutation and write inside a single lock", async () => {
  const trace = [];
  let held = false;
  const step = name => {
    assert.equal(held, true, name + " escaped the bindings lock");
    trace.push(name);
  };
  const sandbox = {
    state: { routeSelectionKey: "/bangumi/play/ss1" },
    STORAGE: { bindings: "bindings" },
    async withBindingsLock(task) {
      assert.equal(held, false, "recursive lock");
      held = true;
      trace.push("lock");
      try { return await task(); }
      finally { held = false; trace.push("release"); }
    },
    async readJsonValueFresh(key) { step("read " + key); return { saved: 1 }; },
    normalizeBindings: value => value,
    async writeJsonValueAsync(key, value) { step("write " + key); assert.equal(value.current, 2); },
  };
  runInSandbox(updateBindings, sandbox);
  const result = await sandbox.updateBindings(bindings => {
    step("edit");
    assert.equal(bindings.saved, 1);
    bindings.current = 2;
  });
  assert.equal(result.current, 2);
  assert.deepEqual(trace, ["lock", "read bindings", "edit", "write bindings", "release"]);
});
assert.ok(extractFunction(extensionSource, "bindSubject", { async: true }).includes("updateBindings("));

console.log("extension drift guard tests passed");
