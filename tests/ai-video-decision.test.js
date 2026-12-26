"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");
const { loadParsingFixture } = require("./_parsing-fixture");

const span = { start: 1, end: 12, evidence: "从开篇连播到终幕" };
const multi = choice => ({ choice, videoKind: "multi", ranges: [], episodeSpan: { ...span } });

function fixture(source, bound = false, partTitle = "第二季 " + span.evidence) {
  const title = "测试动画 reaction";
  const subjects = [101, 202].map((id, i) => ({ id, type: 2, name_cn: "测试动画 第" + (i + 1) + "季", eps: 12 }));
  const parts = ["第一季", partTitle, "第二季重播 " + span.evidence, "第二季速看"];
  const part = { bvid: "BVTEST", partCount: parts.length, partNo: 2, title: parts[1] };
  const state = { whitelist: [part.bvid], accountVersion: 1, routeSelectionKey: "/video/BVTEST:p2",
    ...(bound ? { subjectId: 202, subject: subjects[1], episodes: Array.from({ length: 12 }, (_, i) => ({ sort: i + 1 })) }
      : { nonMainKeyword: "测试动画", nonMainResults: subjects }) };
  const calls = [];
  const model = { reply: multi(bound ? 1 : 2), duration: 22936 };
  const api = loadParsingFixture(source, ["createAiTitles", "isPromotionOrClipTitle", "aiSearchTerms", "preserveAiTitleLanguage",
    "isCurrentVideoAutoProgressDisabled", "getCurrentNormalEpisode", "getLongVideoBindReadiness", "renderAutoProgressModeToggle",
    "getAiPlaylistSource", "aiPlaylistCandidates", "mergeAiPlaylistTail", "validateAiPlaylistLabels", "aiPlaylistRangeAt", "aiPlaylistMedia"], {
    state, document: { hidden: false, addEventListener() {} },
    window: { setTimeout(fn) { queueMicrotask(fn); return 1; }, clearTimeout() {} },
    render() {}, escapeHtml: String, watchAiSettings(_, refreshWhitelist) { model.refreshWhitelist = refreshWhitelist; },
    readAiEnabled: () => true,
    isSupportedWatchPage: () => true, isWhitelistedPage: list => list.includes(part.bvid),
    STORAGE: { whitelist: "list" }, readValueFresh: () => JSON.stringify(state.whitelist),
    storedWhitelistText: raw => raw, parseList: JSON.parse, getCurrentRouteSelectionKey: () => state.routeSelectionKey,
    isOfficialBangumiPage: () => false, isVideoCollectionSelectionAheadOfRoute: () => false,
    getPageTitle: () => title, getVideoPartListNodes: () => parts, getVideoPartNodeTitle: value => value,
    getCurrentVideoPartContext: () => part, getLongVideoEpisodeModeDecision: () => null,
    location: { pathname: "/video/BVTEST" }, getCurrentVideoProgressKey: () => state.routeSelectionKey,
    getLongVideoLegacyDecisionKey: () => "",
    getActiveVideoElement: () => null, getLongVideoDurationSeconds: () => model.duration,
    getNormalEpisodes: () => state.episodes, indexAiChapters: (_, rows) => ({ rows }),
    getAiEchoRecovery: () => model.recovery || null, aiPlaylistExtra: () => false,
    expandAiTitleCandidates: results => results, aiRecoveryChoiceAllowed: subject => subject?.id === 202,
    getCollectionInferenceSeasonInfo: () => null, parseCollectionPartTitle: () => null, aiPlaylistNumber: () => null,
    getCurrentCollectionPartContext: () => model.context, getCollectionMappingRule: () => model.rule,
    getCollectionMappedEpisodeNo: () => model.position,
    collectAiTitleFields: () => ({ videoTitle: title, partNumber: part.partNo, partTitle: part.title }),
    requestAiTitle(fields) {
      calls.push(fields);
      if (fields.playlistMatch && model.reply instanceof Error) throw model.reply;
      return fields.playlistMatch ? model.reply : { title: "测试动画", kind: model.kind || "compilation", episode: null };
    },
  }, ["LONG_VIDEO_MIN_DURATION_SECONDS"]);
  const panel = api.createAiTitles();
  state.aiTitles = panel;
  state.disabledAutoProgressVideos = {};
  const flush = () => new Promise(setImmediate);
  const select = n => {
    part.partNo = n;
    part.title = parts[n - 1];
    state.routeSelectionKey = "/video/BVTEST:p" + n;
    panel.sync();
    return flush();
  };
  return { panel, state, calls, model, flush, select, api };
}

// Keep the real readiness, prompt and save checks. Only delay the shared
// storage lock so another tab can change accounts or settings first.
function automaticFixture(source, bound = true) {
  const testCase = fixture(source, bound);
  const { state, api } = testCase;
  const saves = [];
  Object.assign(state, { longVideoEpisodeGuessEnabled: true, longVideoEpisodeModes: {} });
  Object.assign(api, {
    longVideoAutoAcceptInFlight: false, getLongVideoIdentifyDismissKey: () => "video",
    classifyAnimeMovieSubject: async () => false,
    resolveLongVideoBindingSubject: id => state.subject || state.nonMainResults?.find(subject => subject.id === id),
    getAnimeMoviePlatformDecision: () => false, getLoadedAnimeMovieClassification: () => false,
    getLongVideoDecisionKey: () => "video", hasLongVideoSeasonConflict: () => false,
    getStoredLongVideoEpisodeModeDecision: modes => modes.video ?? null,
    getLongVideoEpisodeModeDecision: () => state.longVideoEpisodeModes.video ?? null,
    getAiLongVideoAdvice: kind => kind === "commentary",
    captureRouteContext: () => ({}), isRouteContextCurrent: () => true, captureVideoPartBindingGuard: () => () => true,
    displaySubjectName: subject => subject.name_cn, formatTimecode: String, stopLongVideoBindingWaitLoop() {},
    normalizeStoredMap: map => map, initialBoolean: Boolean, resetAutoWatchObservationState() {},
    refreshLongVideoEpisodeGuess() {}, checkAutoWatchProgress: async () => {}, showError: assert.fail,
    matchAiChapter: () => ({}), getAiPartEpisodeHint: () => null,
    async updateLongVideoMap(name, mutate) {
      const lock = Promise.withResolvers();
      saves.push(lock);
      await lock.promise;
      const next = mutate({ ...state[name] });
      if (next) state[name] = next;
      return Boolean(next);
    },
  });
  runInSandbox([
    ...["buildLongVideoBindingPromptState", "showLongVideoBindingPrompt", "clearLongVideoBindingPrompt",
      "renderLongVideoBindingPrompt"].map(name => extractFunction(source, name)),
    extractFunction(source, "resolveLongVideoBindingPrompt", { async: true }),
    extractFunction(source, "maybeOfferLongVideoAutoIdentify"),
    extractFunction(source, "applyLongVideoAutoAccept", { async: true }),
    extractFunction(source, "setLongVideoEpisodeModeDecision", { async: true }),
  ].join("\n"), api);
  return { ...testCase, saves };
}

for (const [label, path] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(path);

  test(label + ": hidden players wait for their own commentary verdict before saving a long-video mode", async () => {
    for (const phase of ["startup", "inflight", "switch", "old-timeline", "late-duration"]) {
      const { api, panel, state, calls, model, flush, saves } = automaticFixture(source);
      const reply = { choice: 1, videoKind: "commentary", ranges: [], episodeSpan: null };
      const held = Promise.withResolvers();
      model.reply = phase === "inflight" ? held.promise : reply;
      if (phase === "startup") api.document.hidden = true;
      if (phase === "late-duration") model.duration = 1200;
      if (phase === "old-timeline") model.reply = multi(1);
      await flush();
      api.document.hidden = true;
      if (phase === "switch" || phase === "old-timeline") {
        assert.equal(panel.longVideoKind(202), phase === "switch" ? "commentary" : "multi");
        state.accountVersion++;
        if (phase === "old-timeline") Object.assign(state, {
          longVideoEpisodeGuess: { active: true }, currentEpisodeNumberSource: "ordinal", currentEpisodeNo: 2,
        });
      }
      model.duration = 22936;
      panel.sync();
      await flush();
      assert.equal(calls.length, ["switch", "old-timeline", "inflight"].includes(phase) ? 1 : 0, phase);
      assert.equal(api.maybeOfferLongVideoAutoIdentify(), true, phase);
      assert.equal(saves.length, 0, phase);
      api.document.hidden = false;
      model.reply = reply;
      held.resolve(reply);
      panel.sync();
      await flush();
      assert.equal(panel.longVideoKind(202), "commentary", phase);
      assert.equal(api.maybeOfferLongVideoAutoIdentify(), false, phase);
      assert.equal(saves.length, 0, phase);
    }
  });

  test(label + ": a tracking rewrite cannot discard a paid long-video answer or reuse it on a new selection", async () => {
    for (const change of ["tracking", "during check", "failure", "part", "account", "model", "off", "revoked", "manual"]) {
      const { api, state, panel, model, calls, saves, flush, select } = automaticFixture(source);
      const held = Promise.withResolvers(), check = Promise.withResolvers();
      model.reply = held.promise;
      await flush();
      assert.equal(calls.length, 1);
      const raw = api.readValueFresh();
      if (change === "during check") api.readValueFresh = () => check.promise;
      else state.routeRefreshPending = true;
      if (change === "failure") held.reject(new Error("AI 请求超时"));
      else held.resolve({ choice: 1, videoKind: "commentary", ranges: [], episodeSpan: null });
      await flush();
      state.routeRefreshPending = true;
      check.resolve(raw);
      await flush();
      api.readValueFresh = () => change === "revoked" ? "[]" : raw;
      model.reply = multi(1);
      if (change === "part") await select(3);
      if (change === "account") state.accountVersion++;
      if (change === "manual") state.longVideoEpisodeModes.video = false;
      if (change === "off" || change === "model") {
        api.readAiEnabled = () => change !== "off";
        await panel.refreshSettings();
      }
      panel.sync();
      await flush();
      assert.equal(calls.length, 1);
      state.routeRefreshPending = false;
      panel.sync();
      if (change === "tracking") {
        assert.equal(api.maybeOfferLongVideoAutoIdentify(), true);
        assert.equal(saves.length, 0, "the ordinary default cannot run before the delayed decision");
      }
      await flush();
      const changed = ["part", "account", "model"].includes(change);
      const expected = changed ? "multi" : ["tracking", "during check"].includes(change) ? "commentary"
        : change === "failure" ? "unavailable" : null;
      assert.equal(panel.longVideoKind(202), expected, change);
      if (change === "failure") assert.match(panel.footer(), /ai-recognize/);
      assert.equal(calls.length, changed ? 2 : 1, change);
      assert.equal(saves.length, 0, change);
    }
  });

  test(label + ": a failed access recheck cannot turn commentary into an automatic watch", async () => {
    for (const setting of ["settings", "whitelist"]) {
      for (const phase of ["commentary", "error", "in flight"]) {
        const { api, state, panel, calls, model, flush, saves } = automaticFixture(source);
        const reply = { choice: 1, videoKind: "commentary", ranges: [], episodeSpan: null };
        const held = Promise.withResolvers();
        model.reply = phase === "in flight" ? held.promise : phase === "error" ? new Error("AI 请求超时") : reply;
        await flush();
        assert.equal(calls.length, 1);
        const before = panel.footer();
        const field = setting === "settings" ? "readAiEnabled" : "readValueFresh";
        const original = api[field];
        api[field] = () => { throw new Error("storage failure"); };
        await panel.reconcileAccess();
        held.resolve(reply);
        await flush();
        assert.equal(panel.longVideoKind(202), phase === "commentary" ? "commentary" : "unavailable");
        assert.equal(panel.footer(), "");
        api.maybeOfferLongVideoAutoIdentify();
        await panel.retry();
        assert.equal(calls.length, 1);
        assert.equal(saves.length, 0);
        if (phase !== "commentary") {
          assert.equal(state.longVideoBindingPrompt?.mode, "identify");
          assert.match(api.renderLongVideoBindingPrompt(), /暂时无法确认 AI 设置或白名单/);
        }
        api[field] = original;
        model.reply = reply;
        await panel.reconcileAccess();
        panel.sync();
        await flush();
        assert.equal(calls.length, 1, "focus must not automatically repeat an unverified request");
        if (phase === "in flight") {
          assert.match(panel.footer(), /ai-recognize/);
          assert.equal(panel.longVideoKind(202), "unavailable");
          await panel.retry();
          await flush();
          assert.equal(calls.length, 2);
          assert.equal(panel.longVideoKind(202), "commentary");
        }
        assert.equal(panel.footer(), before);
        if (phase === "error") {
          assert.match(before, /ai-recognize/);
          assert.match(api.renderLongVideoBindingPrompt(), /可点击底栏/);
        }
        api.maybeOfferLongVideoAutoIdentify();
        assert.equal(saves.length, 0);
        api.readAiEnabled = () => false;
        await panel.reconcileAccess();
        assert.equal(panel.longVideoKind(202), null);
        assert.equal(panel.footer(), "");
      }
    }
  });

  test(label + ": a paid answer waits for the latest access checks, never a superseded read", async () => {
    for (const settings of [true, false]) {
      for (const result of ["revoke", "error", "allow", "hung"]) {
        const { api, panel, state, flush, model } = automaticFixture(source, false);
        state.nonMainResults = [];
        const reply = Promise.withResolvers(), old = Promise.withResolvers(), latest = Promise.withResolvers();
        let calls = 0, reads = 0;
        api.requestAiTitle = () => { calls++; return reply.promise; };
        await flush();
        api[settings ? "readAiEnabled" : "readValueFresh"] = () => ++reads === 1 ? old.promise : latest.promise;
        reply.resolve({ title: "测试动画", kind: "main", episode: 2 });
        await flush();
        const focus = settings ? panel.reconcileAccess() : model.refreshWhitelist();
        assert.equal(reads, 2);
        if (result !== "hung") old.resolve(settings ? false : "[]");
        await flush();
        assert.equal(panel.keyword(), "", "a superseded read cannot release the pending title");
        if (result === "error") latest.reject(new Error("temporary storage failure"));
        else if (result === "revoke") latest.resolve(settings ? false : "[]");
        else latest.resolve(settings ? true : JSON.stringify([...state.whitelist, "BVOTHER"]));
        await focus;
        await flush();
        const expected = ["allow", "hung"].includes(result) ? "测试动画" : undefined;
        assert.equal(panel.keyword(), expected, result);
        assert.equal(panel.bindingPending(), false);
        old.resolve(settings ? false : "[]");
        await flush();
        assert.equal(panel.keyword(), expected);
        assert.equal(calls, 1);
        assert.equal(reads, 2);
      }
    }
  });

  test(label + ": an unreadable initial or changed AI setting cannot select an automatic default", async () => {
    for (const change of ["initial", "remote", "disabled", "revoke", "manual"]) {
      const { api, panel, state, model, calls, saves, flush } = automaticFixture(source);
      model.reply = { choice: 1, videoKind: "commentary", ranges: [], episodeSpan: null };
      const count = change === "remote" ? 1 : 0;
      if (count) await flush();
      api.readAiEnabled = () => { throw new Error("storage unavailable"); };
      await panel.refreshSettings();
      await flush();
      assert.equal(panel.longVideoKind(202), "unavailable");
      assert.equal(api.maybeOfferLongVideoAutoIdentify(), true);
      assert.match(panel.footer(), /AI 状态未确认/);
      assert.equal(panel.bindingPending(), false);
      await panel.retry();
      assert.equal(calls.length, count);
      assert.equal(saves.length, 0);
      if (change === "manual") {
        const save = api.resolveLongVideoBindingPrompt(false);
        saves[0].resolve();
        await save;
      }
      api.readAiEnabled = () => change !== "disabled";
      if (change === "revoke") api.readValueFresh = () => "[]";
      if (change === "initial") await panel.retry();
      else await panel.reconcileAccess();
      panel.sync();
      await flush();
      const allowed = change === "initial" || change === "remote";
      assert.equal(calls.length, count + Number(allowed), change);
      assert.equal(panel.longVideoKind(202), allowed ? "commentary" : null, change);
      assert.equal(saves.length, Number(change === "manual"));
      if (change === "manual") assert.equal(state.longVideoEpisodeModes.video, false);
      assert.equal(panel.footer(), "");
    }
  });

  test(label + ": a failed post-preview check leaves one manual retry after the same candidates reload", async () => {
    const { api, panel, state, model, calls, flush } = automaticFixture(source, false);
    const held = Promise.withResolvers();
    model.reply = held.promise;
    await flush();
    assert.equal(calls.length, 2);
    const read = api.readValueFresh;
    api.readValueFresh = () => { throw new Error("storage unavailable"); };
    held.resolve(multi(2));
    await flush();
    assert.equal(panel.bindingPending(), false);
    assert.equal(panel.longVideoKind(202), "unavailable");
    api.readValueFresh = read;
    await panel.reconcileAccess();
    panel.sync();
    await flush();
    assert.equal(calls.length, 2);
    assert.equal(panel.longVideoKind(202), "unavailable");
    assert.match(panel.footer(), /ai-recognize/);
    state.nonMainResults = state.nonMainResults.map(row => ({ ...row }));
    await panel.preparePreview();
    assert.equal(calls.length, 2);
    assert.match(panel.footer(), /ai-recognize/);
    state.nonMainResults = [...state.nonMainResults].reverse();
    await panel.preparePreview();
    assert.equal(calls.length, 2);
    assert.match(panel.footer(), /ai-recognize/);
    assert.equal(panel.preview(), null, "an old ranking cannot cross a candidate reorder");
    model.reply = multi(2);
    await panel.retry();
    await flush();
    assert.equal(calls.length, 3);
    assert.equal(panel.preview().preferred.id, 101);
    assert.equal(panel.longVideoKind(101), "multi");
    assert.equal(panel.longVideoKind(202), "unverified");
  });

  test(label + ": a stale preview retry still needs a live ranking or video decision", async () => {
    for (const scope of ["short", "long", "recovery", "duplicate", "menu"]) {
      const { api, panel, state, model, calls, flush } = automaticFixture(source, false);
      if (scope !== "menu") api.getAiPlaylistSource = () => null;
      model.duration = scope === "long" ? 10000 : 1200;
      if (scope === "recovery") model.recovery = { keyword: "测试动画", season: 2 };
      const held = Promise.withResolvers();
      model.reply = held.promise;
      await flush();
      assert.equal(calls.length, 2);
      const read = api.readValueFresh;
      api.readValueFresh = () => { throw new Error("storage unavailable"); };
      held.resolve(multi(2));
      await flush();
      const row = state.nonMainResults[1];
      state.nonMainResults = scope === "duplicate" ? [row, row] : [row];
      api.readValueFresh = read;
      await panel.reconcileAccess();
      panel.sync();
      await flush();
      const eligible = !["short", "duplicate"].includes(scope);
      assert.equal(Boolean(panel.footer()), eligible, scope);
      assert.equal(calls.length, 2);
      if (eligible) {
        model.reply = { choice: 1, videoKind: "commentary", ranges: [], episodeSpan: null };
        await panel.retry();
        await flush();
        assert.equal(calls.length, 3);
        assert.equal(panel.preview().preferred.id, 202);
      }
    }
  });

  test(label + ": an unreadable switch preserves a saved extra exclusion until AI is explicitly disabled", async () => {
    const { api, panel, state, flush, calls } = automaticFixture(source);
    state.bindings = { "bvid:BVTEST": 202, "ai-extra:BVTEST:p2|bvid:BVTEST": 202 };
    api.readAiEnabled = () => { throw new Error("storage unavailable"); };
    await panel.refreshSettings();
    await flush();
    assert.equal(panel.isNonMain(), true);
    assert.equal(api.isCurrentVideoAutoProgressDisabled(), true);
    api.readAiEnabled = () => false;
    await panel.reconcileAccess();
    assert.equal(panel.isNonMain(), false);
    assert.equal(calls.length, 0);
  });

  test(label + ": a neighboring P changing during preview cannot silently save a compilation or lose retry", async () => {
    for (const stage of ["pending", "late", "timeout", "earlier failure", "incomplete", "append"]) {
      const { api, panel, state, model, flush, calls, saves } = automaticFixture(source, false);
      const held = Promise.withResolvers();
      const reply = { choice: 2, videoKind: "commentary", ranges: [], episodeSpan: null };
      model.reply = held.promise;
      await flush();
      assert.equal(panel.bindingPending(), true);
      model.reply = reply;
      if (stage === "earlier failure") {
        held.reject(new Error("AI 请求超时"));
        await flush();
      } else if (stage === "incomplete") {
        held.resolve({ choice: 2, videoKind: "single", ranges: [] });
        await flush();
        assert.match(panel.footer(), /未识别集数/);
      }
      const parts = api.getVideoPartListNodes();
      if (stage === "append") {
        parts.push("新增篇章");
        api.getCurrentVideoPartContext().partCount = parts.length;
      } else parts[0] = "第一季 标题已更新";
      panel.sync();
      await flush();
      if (stage === "timeout") held.reject(new Error("AI 请求超时"));
      else if (stage !== "pending") held.resolve(reply);
      await flush();
      panel.sync();
      await flush();
      if (stage !== "append") {
        assert.equal(panel.bindingPending(), false);
        assert.equal(panel.preview(), null);
        assert.equal(calls.length, 2);
        assert.equal(api.getLongVideoBindReadiness(null, 202).action, "prompt");
        const queued = api.setLongVideoEpisodeModeDecision(true, () => true,
          { subjectId: 202, mode: "bind", automatic: true });
        saves[0].resolve();
        assert.equal(await queued, false);
        held.resolve(reply);
        await flush();
        assert.match(panel.footer(), stage.includes("failure") || stage === "timeout" ? /AI 超时/ : /候选或分 P 已更新/);
        await panel.retry();
        await flush();
      }
      assert.equal(calls.length, 3);
      assert.deepEqual(Array.from(calls[2].playlistMatch.parts), parts);
      assert.equal(panel.longVideoKind(202), "commentary");
      assert.deepEqual(state.longVideoEpisodeModes, {});
    }
  });

  test(label + ": a late menu can complete a ranking but cannot replay a failed model call", async () => {
    for (const phase of ["timeout", "late error", "append", "success", "different P"]) {
      const { api, panel, calls, model, flush, select } = automaticFixture(source, false);
      const menu = api.getAiPlaylistSource;
      if (phase !== "append") api.getAiPlaylistSource = () => null;
      const held = Promise.withResolvers();
      const timeout = new Error("AI 请求超时");
      const reply = { choice: 2, videoKind: "commentary", ranges: [], episodeSpan: null };
      model.reply = phase === "success" ? reply : phase === "late error" ? held.promise : timeout;
      await flush();
      assert.equal(calls.length, 2);
      const parts = api.getVideoPartListNodes();
      if (phase === "append") {
        parts.push("新增篇章");
        api.getCurrentVideoPartContext().partCount = parts.length;
      }
      api.getAiPlaylistSource = menu;
      model.reply = reply;
      if (phase === "different P") await select(3);
      panel.sync();
      await flush();
      if (phase === "late error") held.reject(timeout);
      await flush();
      panel.sync();
      await flush();
      if (phase !== "success" && phase !== "different P") {
        assert.equal(calls.length, 2, phase);
        assert.match(panel.footer(), /AI 超时/);
        await panel.retry();
        await flush();
      }
      assert.equal(calls.length, phase === "different P" ? 4 : 3, phase);
      assert.deepEqual(Array.from(calls.at(-1).playlistMatch.parts), parts);
      assert.equal(panel.longVideoKind(202), "commentary");
    }
  });

  test(label + ": a manual mode retires only the interrupted classification retry, not a chapter retry", async () => {
    for (const step of ["classification", "chapter"]) {
      for (const mode of step === "chapter" ? [false] : [true, false]) {
        const { api, panel, state, flush, saves } = automaticFixture(source);
        const held = Promise.withResolvers();
        const read = api.readValueFresh;
        if (step === "chapter") {
          state.longVideoEpisodeModes.video = mode;
          api.matchAiChapter = () => ({ candidates: [{ id: 1 }, { id: 2 }] });
        }
        const calls = [];
        api.requestAiTitle = fields => { calls.push(Boolean(fields.chapterMatch)); return held.promise; };
        await flush();
        assert.deepEqual(calls, [step === "chapter"]);
        api.readValueFresh = () => { throw new Error("storage unavailable"); };
        held.resolve(step === "chapter" ? { choice: 1 } : multi(1));
        await flush();
        if (step === "classification") {
          api.maybeOfferLongVideoAutoIdentify();
          assert.match(panel.footer(), /ai-recognize/);
          const save = api.resolveLongVideoBindingPrompt(mode);
          saves[0].resolve();
          await save;
        }
        api.readValueFresh = read;
        await panel.reconcileAccess();
        panel.sync();
        await flush();
        assert.equal(state.longVideoEpisodeModes.video, mode);
        assert.equal(calls.length, 1);
        if (step === "chapter") assert.match(panel.footer(), /ai-recognize/);
        else assert.equal(panel.footer(), "");
      }
    }
  });

  test(label + ": an unreadable whitelist before classification requires a verified retry or a manual choice", async () => {
    for (const change of ["retry", "later duration", "disabled", "revoked", "manual", "unreadable"]) {
      const { api, panel, state, model, flush, calls, saves } = automaticFixture(source);
      model.reply = { choice: 1, videoKind: "commentary", ranges: [], episodeSpan: null };
      if (change === "later duration") model.duration = 0;
      const read = api.readValueFresh;
      api.readValueFresh = () => { throw new Error("storage failure"); };
      await flush();
      model.duration = 22936;
      assert.equal(panel.longVideoKind(202), "unavailable");
      assert.equal(api.maybeOfferLongVideoAutoIdentify(), true);
      assert.equal(saves.length, 0);
      assert.match(panel.footer(), /ai-recognize/);
      assert.doesNotMatch(panel.footer(), /已使用本地识别规则/);
      const held = Promise.withResolvers();
      let checks = 0;
      api.readAiEnabled = () => ++checks === 1 ? held.promise : true;
      if (change !== "unreadable") api.readValueFresh = change === "revoked" ? () => "[]" : read;
      const retry = panel.retry();
      await panel.retry();
      assert.equal(checks, 1);
      assert.equal(calls.length, 0);
      if (change === "manual") {
        const save = api.resolveLongVideoBindingPrompt(false);
        saves[0].resolve();
        await save;
      }
      held.resolve(change !== "disabled");
      await retry;
      await flush();
      assert.equal(calls.length, change === "retry" || change === "later duration" ? 1 : 0, change);
      if (change === "manual") {
        assert.deepEqual(state.longVideoEpisodeModes, { video: false });
        assert.equal(panel.footer(), "");
      }
      if (change === "unreadable") assert.match(panel.footer(), /AI 状态未确认/);
      if (calls.length) assert.equal(panel.longVideoKind(202), "commentary");
    }
  });

  test(label + ": stale standalone evidence cannot release a hidden player's long-video decision", async () => {
    for (const changed of [false, true]) {
      const { api, state, model, panel, flush, calls, saves } = automaticFixture(source);
      const title = "测试动画 第二季 第19话";
      const context = { key: title, subject: state.subject, episodes: state.episodes, tokenSnapshot: "first" };
      Object.assign(state, { routeSelectionKey: "/video/BVTEST:p1", token: "first",
        currentEpisodeNumberSource: "label", currentEpisodeNo: 19,
        standaloneEpisodeInference: { context, result: { sourceEpisodeNo: 19, episodeId: 2007 } } });
      Object.assign(api, {
        getCurrentVideoPartContext: () => ({ bvid: "BVTEST", partCount: 1, partNo: 1, title: "" }),
        getPageTitle: () => title, collectAiTitleFields: () => ({ videoTitle: title, partNumber: 1 }),
        getStandaloneEpisodeInferenceContext: () => ({ ...context, tokenSnapshot: state.token }),
      });
      runInSandbox(["isStandaloneEpisodeInferenceContextCurrent", "getStandaloneEpisodeInferenceResult"]
        .map(name => extractFunction(source, name)).join("\n"), api);
      model.reply = { choice: 1, videoKind: "commentary", ranges: [], episodeSpan: null };
      await flush();
      assert.equal(calls.length, 0);
      api.document.hidden = true;
      if (changed) {
        state.accountVersion++;
        state.token = "second";
      }
      assert.equal(panel.longVideoPending(202), changed);
      api.maybeOfferLongVideoAutoIdentify();
      assert.equal(saves.length, changed ? 0 : 1);
      saves[0]?.resolve();
      api.document.hidden = false;
      panel.sync();
      await flush();
      assert.equal(calls.length, changed ? 1 : 0);
      assert.equal(panel.longVideoKind(202), changed ? "commentary" : null);
    }
  });

  test(label + ": hidden players preserve explicit choices and resume automatic defaults with AI disabled", async () => {
    for (const mode of [true, false]) {
      const { api, state, flush, saves } = automaticFixture(source);
      state.longVideoEpisodeModes.video = mode;
      api.document.hidden = true;
      await flush();
      assert.equal(api.maybeOfferLongVideoAutoIdentify(), false);
      assert.equal(saves.length, 0);
    }
    for (const change of ["none", "account", "enable"]) {
      const { api, state, panel, flush, saves } = automaticFixture(source);
      api.document.hidden = true;
      const loading = Promise.withResolvers();
      api.readAiEnabled = () => loading.promise;
      const refresh = panel.refreshSettings();
      assert.equal(api.maybeOfferLongVideoAutoIdentify(), true);
      assert.equal(saves.length, 0, "a pending settings read is not an opt-out");
      loading.resolve(false);
      await refresh;
      assert.equal(api.maybeOfferLongVideoAutoIdentify(), true);
      assert.equal(saves.length, 1);
      if (change === "account") state.accountVersion++;
      if (change === "enable") {
        api.readAiEnabled = () => true;
        await panel.refreshSettings();
      }
      saves[0].resolve();
      await flush();
      assert.deepEqual(state.longVideoEpisodeModes, change === "none" ? { video: true } : {}, change);
    }
  });

  test(label + ": failed long-video classification waits for a choice or a single manual retry", async () => {
    for (const auto of [true, false]) {
      for (const message of ["AI 服务限流或额度不足，请稍后重试。", "AI 请求超时，请稍后重试。"]) {
        const { api, panel, state, calls, model, flush, saves } = automaticFixture(source);
        state.longVideoEpisodeGuessEnabled = auto;
        model.reply = new Error(message);
        await flush();
        assert.equal(panel.longVideoKind(202), "unavailable");
        assert.equal(panel.longVideoPending(202), false);
        assert.equal(api.maybeOfferLongVideoAutoIdentify(), true);
        assert.equal(saves.length, 0);
        const prompt = api.renderLongVideoBindingPrompt();
        assert.match(prompt, /decline-long-video-bind/);
        assert.match(prompt, /confirm-long-video-bind/);
        assert.doesNotMatch(prompt, /未能通过本地校验/);
        // A late sidebar update changes the match input, not the current P.
        const collect = api.collectAiTitleFields;
        api.collectAiTitleFields = () => ({ ...collect(), seriesTitle: "测试动画" });
        panel.sync();
        await flush();
        assert.equal(calls.length, 1);
        assert.match(panel.footer(), /ai-recognize/);
        assert.ok(panel.footer().includes(message));
        model.reply = { choice: 1, videoKind: "commentary", episodeSpan: null, ranges: [] };
        await Promise.all([panel.retry(), panel.retry()]);
        await flush();
        assert.equal(calls.length, 2);
        assert.ok(calls.every(call => call.playlistMatch?.includeEpisodeSpan));
        assert.equal(panel.longVideoKind(202), "commentary");
        assert.equal(panel.footer(), "");
        assert.equal(api.maybeOfferLongVideoAutoIdentify(), false);
        assert.equal(state.longVideoBindingPrompt, null);
        assert.equal(saves.length, 0);
      }
    }
  });

  test(label + ": a late retry cannot replace an explicit ordinary or multi-episode decision", async () => {
    for (const choice of ["ordinary", "multi", "disable", "retry-ordinary", "retry-multi", "saving-ordinary", "saving-multi"]) {
      const { api, panel, state, model, flush, calls, saves } = automaticFixture(source);
      model.reply = new Error("AI 请求超时。");
      await flush();
      assert.equal(api.maybeOfferLongVideoAutoIdentify(), true);
      assert.equal(state.longVideoBindingPrompt?.mode, "identify");
      assert.equal(calls.length, 1);
      const mode = !choice.endsWith("ordinary");
      const pending = Promise.withResolvers();
      const retry = choice.includes("-");
      if (retry) {
        model.reply = pending.promise;
        panel.retry();
        await flush();
      }
      if (choice === "disable") {
        api.readAiEnabled = () => false;
        await panel.refreshSettings();
        api.maybeOfferLongVideoAutoIdentify();
        api.maybeOfferLongVideoAutoIdentify();
      } else {
        api.resolveLongVideoBindingPrompt(mode);
      }
      assert.equal(saves.length, 1, choice);
      const reply = { choice: 1, videoKind: "commentary", episodeSpan: null, ranges: [] };
      if (choice.startsWith("saving-")) {
        pending.resolve(reply);
        await flush();
      }
      saves[0].resolve();
      await flush();
      pending.resolve(reply);
      await flush();
      panel.sync();
      await flush();
      assert.equal(panel.footer(), "", choice);
      assert.notEqual(panel.longVideoKind(202), "commentary");
      assert.equal(state.longVideoBindingPrompt, null);
      assert.equal(api.getLongVideoBindReadiness(null).reason, "decision_known");
      assert.equal(api.maybeOfferLongVideoAutoIdentify(), false);
      assert.equal(api.getLongVideoEpisodeModeDecision(), mode);
      assert.equal(saves.length, 1);
      assert.equal(calls.length, retry ? 2 : 1);
    }
  });

  test(label + ": ordinary mode keeps the local episode when an earlier classification finishes", async () => {
    for (const phase of ["other tab", "other tab error", "retry", "retry error", "chapter"]) {
      const { api, panel, state, model, flush, calls, saves } = automaticFixture(source);
      runInSandbox(extractFunction(source, "getEpisodeLabelLocalNo"), api);
      Object.assign(state, { currentEpisodeNumberSource: "label", currentEpisodeNo: 2 });
      api.getCurrentVideoPartContext().title = api.getVideoPartListNodes()[1] = "第2话";
      state.episodes.forEach((episode, i) => { episode.id = 1001 + i; });
      const held = Promise.withResolvers();
      const retry = phase.startsWith("retry");
      model.reply = retry ? new Error("AI 请求超时") : held.promise;
      if (phase === "chapter") {
        state.longVideoEpisodeModes.video = false;
        api.matchAiChapter = () => ({ candidates: state.episodes });
        api.requestAiTitle = fields => { calls.push(fields); return held.promise; };
      }
      await flush();
      if (retry) {
        assert.equal(api.getCurrentNormalEpisode()?.id, 1002);
        api.maybeOfferLongVideoAutoIdentify();
        model.reply = held.promise;
        panel.retry();
        await flush();
      }
      assert.equal(api.getCurrentNormalEpisode(), null);
      if (retry) {
        const save = api.resolveLongVideoBindingPrompt(false);
        saves[0].resolve();
        await save;
      } else state.longVideoEpisodeModes.video = false;
      panel.sync();
      await flush();
      if (phase === "chapter") {
        assert.ok(calls[0].chapterMatch);
        assert.equal(api.getCurrentNormalEpisode(), null);
        held.resolve({ choice: 2 });
      } else {
        assert.equal(api.getCurrentNormalEpisode()?.id, 1002);
        if (phase.endsWith("error")) held.reject(new Error("AI 请求超时"));
        else held.resolve({ choice: 1, videoKind: "commentary", ranges: [] });
      }
      await flush();
      panel.sync();
      await flush();
      assert.equal(calls.length, retry ? 2 : 1);
      assert.notEqual(panel.longVideoKind(202), "commentary");
      assert.equal(api.getCurrentNormalEpisode()?.id, 1002);
      state.currentEpisodeNo = null;
      assert.equal(api.getCurrentNormalEpisode(), null, "the local label remains mandatory");
    }
  });

  test(label + ": invalid settings and whitelist changes keep explicit choices after a failed request", async () => {
    for (const mode of [true, false]) {
      for (const change of ["invalid", "revoked", "unrelated"]) {
        const { api, panel, state, model, flush, calls, saves } = automaticFixture(source);
        model.reply = new Error("AI 请求未获授权。");
        await flush();
        api.maybeOfferLongVideoAutoIdentify();
        assert.equal(state.longVideoBindingPrompt?.mode, "identify");
        const save = api.resolveLongVideoBindingPrompt(mode);
        assert.equal(saves.length, 1);
        saves[0].resolve();
        await save;
        if (change === "invalid") {
          api.readAiEnabled = () => { throw new Error("无法读取 AI 配置。"); };
          await panel.refreshSettings();
        } else {
          api.readValueFresh = () => JSON.stringify(change === "revoked" ? [] : [...state.whitelist, "BVOTHER"]);
          await model.refreshWhitelist();
        }
        panel.sync();
        await flush();
        assert.equal(api.maybeOfferLongVideoAutoIdentify(), false);
        assert.deepEqual(state.longVideoEpisodeModes, { video: mode }, change);
        assert.equal(panel.footer(), "");
        assert.equal(calls.length, 1);
        assert.equal(saves.length, 1);
      }
    }
  });

  test(label + ": failed title or long-video preview cannot preselect a compilation before binding", async () => {
    for (const step of ["title", "preview"]) {
      const { api, panel, state, model, flush, calls } = fixture(source);
      api.getAiTitleRecovery = () => null;
      const send = api.requestAiTitle;
      const failure = new Error("AI 请求超时。");
      if (step === "preview") model.reply = failure;
      else api.requestAiTitle = () => { throw failure; };
      await flush();
      assert.equal(panel.longVideoKind(202), "unavailable");
      assert.equal(panel.longVideoKind(101), "unavailable");
      assert.equal(panel.bindingPending(), false);
      assert.match(panel.footer(), /ai-recognize/);
      api.requestAiTitle = send;
      model.reply = multi(2);
      const initialCalls = calls.length;
      await panel.retry();
      await flush();
      assert.equal(calls.length - initialCalls, step === "preview" ? 1 : 2);
      assert.equal(panel.longVideoKind(202), "multi");
      assert.equal(panel.longVideoKind(101), "unverified");
      state.accountVersion++;
      assert.equal(panel.longVideoKind(202), null);
    }
  });

  test(label + ": saving a manual binding retires title and preview retries without losing retry after save failure", async () => {
    for (const step of ["title", "preview"]) {
      for (const phase of ["saving", "in-flight", "failed-save"]) {
        const { api, panel, state, model, flush, saves } = automaticFixture(source, false);
        const send = api.requestAiTitle;
        const held = Promise.withResolvers();
        let requests = 0;
        api.getAiTitleRecovery = () => null;
        api.bindSubject = async id => { state.boundTo = id; };
        api.requestAiTitle = async fields => {
          requests++;
          if (requests === (step === "title" ? 1 : 2)) throw new Error("AI 请求超时。");
          if (requests === (step === "title" ? 2 : 3)) await held.promise;
          return send(fields);
        };
        model.reply = { choice: 2, videoKind: "commentary", ranges: [] };
        await flush();
        api.showLongVideoBindingPrompt(202, {}, { mode: "bind", phase: "prompt", durationSeconds: model.duration });
        assert.match(panel.footer(), /ai-recognize/);
        if (phase !== "saving") {
          panel.retry();
          await flush();
          assert.equal(panel.bindingPending(), true);
        }
        const before = requests;
        const save = api.resolveLongVideoBindingPrompt(true);
        assert.equal(panel.footer(), "");
        panel.retry();
        held.resolve();
        await flush();
        assert.equal(requests, before, step + " " + phase);
        assert.equal(panel.longVideoKind(202), "unavailable");
        if (phase === "failed-save") {
          saves[0].reject(new Error("保存失败"));
          await assert.rejects(save, /保存失败/);
          assert.match(panel.footer(), /ai-recognize/);
          await panel.retry();
          await flush();
          assert.equal(panel.longVideoKind(202), "commentary");
          assert.equal(state.boundTo, undefined);
        } else {
          saves[0].resolve();
          await save;
          assert.equal(state.boundTo, 202);
          assert.deepEqual(state.longVideoEpisodeModes, { video: true });
        }
      }
    }
  });

  test(label + ": a saved mode does not reopen AI retries during the separate subject write", async () => {
    for (const outcome of ["success", "cancel", "error", "new-prompt"]) {
      const { api, panel, model, state, saves, calls, flush } = automaticFixture(source, false);
      const write = Promise.withResolvers();
      model.reply = new Error("AI 请求超时。");
      api.bindSubject = () => write.promise;
      await flush();
      api.showLongVideoBindingPrompt(202, {}, { mode: "bind", phase: "prompt", durationSeconds: model.duration });
      const save = api.resolveLongVideoBindingPrompt(true);
      saves[0].resolve();
      await flush();
      assert.deepEqual(state.longVideoEpisodeModes, { video: true });
      assert.match(api.renderLongVideoBindingPrompt(), /正在绑定/);
      state.inlineConfirm = { context: "panel" };
      assert.equal(api.renderLongVideoBindingPrompt(), "", "leave the follow-up confirmation visible");
      state.inlineConfirm = null;
      assert.equal(panel.footer(), "");
      panel.retry();
      await flush();
      assert.equal(calls.length, 2);
      if (outcome === "new-prompt") api.showLongVideoBindingPrompt(101, {}, { mode: "bind", phase: "prompt" });
      if (outcome === "error") {
        write.reject(new Error("绑定失败"));
        await assert.rejects(save, /绑定失败/);
      } else {
        if (outcome === "success") state.subjectId = 202;
        write.resolve();
        await save;
      }
      if (outcome === "new-prompt") assert.equal(state.longVideoBindingPrompt.subjectId, 101);
      else assert.equal(state.longVideoBindingPrompt, null);
      if (outcome === "error" || outcome === "cancel") assert.match(panel.footer(), /ai-recognize/);
    }
  });

  test(label + ": a retry updates the open binding hint without treating inferred ranges as verified", async () => {
    for (const [kind, accepted, hint] of [
      ["commentary", true, /解说/], ["multi", true, /建议按多集/],
      ["single", true, /建议按普通视频/], ["multi", false, /未能通过本地校验/],
    ]) {
      const { api, panel, model, state, flush, saves } = automaticFixture(source, false);
      model.reply = new Error("AI 请求超时。");
      await flush();
      api.showLongVideoBindingPrompt(202, {}, { mode: "bind", phase: "prompt", durationSeconds: model.duration });
      assert.match(api.renderLongVideoBindingPrompt(), /识别失败/);
      api.getAiLongVideoAdvice = () => accepted;
      model.reply = kind === "multi" ? multi(2) : { choice: 2, videoKind: kind, ranges: [] };
      panel.retry();
      assert.match(api.renderLongVideoBindingPrompt(), /正在识别/);
      await flush();
      const rendered = api.renderLongVideoBindingPrompt();
      assert.match(rendered, hint);
      if (accepted) assert.doesNotMatch(rendered, /未能通过|已验证/);
      assert.equal(state.longVideoBindingPrompt.mode, "bind");
      assert.equal(saves.length, 0);
    }
  });

  test(label + ": a preloaded P1 episode takes precedence over an archive promo title before the sidebar loads", async () => {
    const { api, panel, state, model, flush } = automaticFixture(source);
    Object.assign(api.getCurrentVideoPartContext(), { partNo: 1, title: "", partCount: 3 });
    state.routeSelectionKey = "/video/BVTEST:p1";
    const fields = { videoTitle: "测试动画 PV", partNumber: 1, currentPartCount: 3, partTitle: "第1话" };
    api.collectAiTitleFields = () => fields;
    api.getAiPagePartTitle = () => fields.partTitle;
    model.duration = 1200;
    await flush();
    assert.equal(panel.isNonMain(), false);
    assert.equal(panel.canUsePartTitle(fields.videoTitle), true);
    fields.partTitle = "正式 PV";
    assert.equal(panel.isNonMain(), true);
  });

  test(label + ": a corrected official EP retires stale promo results without recharging for its layout", async () => {
    for (const route of ["ep31", "ss42", "md99"]) {
      for (const mode of ["pending", "heading", "label", "name", "series", "prefix", "duplicate", "grid", "late", "repeat", "badge", "failure", "same"]) {
        const { api, panel, state, flush, calls } = fixture(source, false);
        state.routeSelectionKey = "/bangumi/play/" + route;
        state.nonMainResults = [];
        const promo = ["pending", "heading", "label", "same"].includes(mode);
        const title = mode === "prefix" ? "测试动画 迷你篇" : "测试动画";
        const heading = title + (mode === "duplicate" ? " 第2集 幕后的黑手" : " 第2集");
        const fields = {
          videoTitle: mode === "heading" ? "测试动画 预告片" : mode === "name" ? "其他作品" : heading,
          selectedVideo: mode === "pending" || mode === "same" ? "预告片" : mode === "late" ? "" : "第2集",
          episodeLabel: mode === "label" ? "正式 PV" : "", seriesTitle: "测试动画",
        };
        if (mode === "badge") fields.videoTitle = "（2）测试动画 第2集_哔哩哔哩_bilibili";
        if (mode === "series") Object.assign(fields, { videoTitle: "第2集", seriesTitle: "其他作品" });
        if (mode === "duplicate") fields.seriesTitle = "";
        const first = Promise.withResolvers();
        let scans = 0;
        Object.assign(api, {
          isOfficialBangumiPage: () => true, getCurrentVideoProgressKey: () => "bangumi:ep31",
          getPageTitle: () => fields.videoTitle, getSeriesTitle: () => fields.seriesTitle,
          getOfficialBangumiPlayingSectionTitle() {
            state.officialBangumiPlayingSection = { episodeId: "31", episodeText: fields.selectedVideo };
            return "正片";
          },
          getOfficialBangumiInitialEpisode: () => ({ id: "31", title: fields.episodeLabel }),
          getOfficialBangumiProgressEpisodeNo() { scans++; return null; },
          getActiveEpisodeText: () => "",
          requestAiTitle(input) {
            calls.push(input);
            return calls.length === 1 ? first.promise : { title, kind: "main", episode: 2 };
          },
        });
        runInSandbox(extractFunction(source, "collectAiTitleFields"), api);
        await flush();
        const result = { title: ["name", "series"].includes(mode) ? "其他作品" : "测试动画", kind: promo ? "preview" : "main", episode: 2 };
        if (mode === "failure") first.reject(new Error("offline"));
        else if (mode !== "pending") first.resolve(result);
        await flush();
        if (mode !== "same") Object.assign(fields, {
          videoTitle: mode === "repeat" ? "测试动画" : mode === "series" ? "第2集" : heading, seriesTitle: title,
          selectedVideo: mode === "grid" || mode === "failure" ? "2" : "第2集", episodeLabel: "",
        });
        if (mode === "pending") first.resolve(result);
        await flush();
        panel.sync();
        await flush();
        assert.equal(calls.length, ["pending", "heading", "label", "name", "series", "prefix"].includes(mode) ? 2 : 1, mode);
        const before = scans;
        assert.equal(panel.modelNonMainKey(), mode === "same" ? "ai-extra:bangumi:ep31" : "", mode);
        assert.equal(panel.isNonMain(), mode === "same", mode);
        if (mode === "same") assert.equal(scans, before, "checking a known preview does not rescan the list counter");
        if (mode === "failure") {
          await panel.retry();
          await flush();
          assert.equal(calls.length, 2);
        }
        assert.equal(panel.keyword(), title, mode);
      }
    }
  });

  test(label + ": an empty current P does not inherit a trailer verdict from the archive or directory", async () => {
    for (const bound of [true, false]) {
      for (const evidence of ["heading", "directory", "preloaded", "model", "single"]) {
        const { api, panel, state, model, calls, saves, flush } = automaticFixture(source, bound);
        const single = evidence === "single";
        const part = api.getCurrentVideoPartContext();
        Object.assign(part, { partNo: 1, partCount: single ? 1 : 12, title: "" });
        state.routeSelectionKey = "/video/BVTEST:p1";
        const fields = {
          videoTitle: single || evidence === "heading" ? "测试动画 正片+预告片" : "测试动画",
          selectedVideo: evidence === "directory" ? "正式 PV1" : "第1话",
          partNumber: 1, currentPartCount: part.partCount,
          partTitle: evidence === "preloaded" ? "预告片" : "",
        };
        api.getVideoPartListNodes = () => [];
        api.collectAiTitleFields = () => fields;
        api.getAiPagePartTitle = () => fields.partTitle;
        model.kind = evidence === "model" ? "preview" : "main";
        model.reply = { choice: 1, videoKind: "single", ranges: [], episodeSpan: null };
        await flush();
        const extra = single || evidence === "preloaded" || (!bound && evidence === "model");
        assert.equal(panel.isNonMain(), extra, evidence);
        if (bound) {
          assert.equal(calls.length, extra ? 0 : 1);
          assert.equal(panel.episodeId(), null);
          api.maybeOfferLongVideoAutoIdentify();
          assert.equal(saves.length, 0);
        } else {
          assert.equal(calls.length, 2);
          assert.equal(Boolean(calls[1].playlistMatch.subjectOnly), extra, evidence);
        }
      }
    }
  });

  test(label + ": locally recognized extras skip all chapter work even on a bound long video", async () => {
    for (const title of ["正式 PV1", "第2集CM", "Official Trailer", "预告片", "OP", "ED", "花絮"]) {
      const { api, panel, state, calls, flush, select } = fixture(source, true, title);
      Object.assign(state, { currentEpisodeNumberSource: "ordinal", currentEpisodeNo: 2 });
      await flush();
      assert.equal(panel.isNonMain(), true, title);
      assert.equal(panel.episodeId(), null);
      assert.equal(api.getCurrentNormalEpisode(state.episodes, true), null);
      assert.equal(api.isCurrentVideoAutoProgressDisabled(), true);
      assert.equal(api.getLongVideoBindReadiness(null).action, "bind");
      assert.match(api.renderAutoProgressModeToggle(), /非正片/);
      assert.equal(panel.footer(), "");
      assert.equal(calls.length, 0);
      await select(3);
      assert.equal(panel.isNonMain(), false);
      assert.equal(api.isCurrentVideoAutoProgressDisabled(), false);
      assert.deepEqual(state.disabledAutoProgressVideos, {});
    }
  });

  test(label + ": a preview or clip verdict survives binding on that P only, with subject recommendations intact", async () => {
    for (const kind of ["preview", "clip"]) {
      const { api, panel, state, calls, model, flush, select } = fixture(source, false, "作品初公开");
      Object.assign(model, { kind, reply: { choice: 2 } });
      await flush();
      assert.equal(calls.length, 2);
      const match = calls[1].playlistMatch;
      assert.equal(match.subjectOnly, true);
      assert.equal(match.parts.length, 0);
      assert.equal(match.includeEpisodeSpan, undefined);
      assert.equal(panel.keyword(), "测试动画");
      assert.equal(panel.preview().preferred.id, 202);
      assert.equal(panel.preview().ranges, undefined);
      assert.equal(panel.longVideoKind(202), null);
      assert.equal(panel.footer(), "");
      Object.assign(state, { subjectId: 202, subject: state.nonMainResults[1], episodes: [{ sort: 1 }] });
      panel.sync();
      await flush();
      assert.equal(calls.length, 2);
      assert.equal(api.isCurrentVideoAutoProgressDisabled(), true);
      assert.equal(panel.episodeId(), null);
      assert.equal(panel.footer(), "");
      model.reply = multi(1);
      await select(3);
      assert.equal(api.isCurrentVideoAutoProgressDisabled(), false);
      assert.equal(panel.longVideoKind(202), "multi");
      assert.equal(calls.length, 3);
    }
  });

  test(label + ": a single candidate for an English trailer needs no second call or episode failure notice", async () => {
    const { panel, state, calls, model, flush } = fixture(source, false, "棱镜恋曲 | Official Trailer #2");
    state.nonMainResults.length = 1;
    model.kind = "unknown";
    await flush();
    assert.equal(panel.isNonMain(), true);
    assert.equal(calls.length, 1);
    assert.equal(panel.keyword(), "测试动画");
    assert.equal(panel.footer(), "");
    assert.equal(panel.bindingPending(), false);
  });

  test(label + ": a long-video preview scopes the span to the recommended subject and account", async () => {
    const { panel, state, calls, flush } = fixture(source);
    await flush();
    assert.equal(calls.length, 2);
    assert.equal(calls[1].playlistMatch.includeEpisodeSpan, true);
    assert.equal(panel.preview().preferred.id, 202);
    assert.equal(panel.longVideoKind(202), "multi");
    assert.deepEqual(structuredClone(panel.longVideoSpan(202)), span);
    assert.equal(panel.longVideoSpan(101), null, "binding another candidate must not reuse this span");
    state.accountVersion++;
    assert.equal(panel.longVideoSpan(202), null);
  });

  test(label + ": bound long videos request a span without playlist rows and discard a late part", async () => {
    const { panel, calls, model, flush, select } = fixture(source, true);
    await flush();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].playlistMatch.includeEpisodeSpan, true);
    assert.equal(calls[0].playlistMatch.parts.length, 0);
    assert.deepEqual(structuredClone(panel.longVideoSpan(202)), span);
    const old = Promise.withResolvers();
    model.reply = old.promise;
    await select(3);
    assert.equal(calls[1].partNumber, 3);
    assert.equal(panel.longVideoSpan(202), null);
    model.reply = { choice: 1, videoKind: "commentary", ranges: [], episodeSpan: null };
    await select(4);
    old.resolve(multi(1));
    await flush();
    assert.equal(panel.longVideoKind(202), "commentary");
    assert.equal(panel.longVideoSpan(202), null);
  });

  test(label + ": inserting a complete part menu outside the old subtree refreshes the current label only once", async () => {
    for (const nested of [false, true]) {
      const { api, state, panel, calls, flush, model } = fixture(source, false, "");
      state.nonMainResults = [];
      model.kind = "preview";
      api.getAiPagePartTitle = () => "";
      await flush();
      assert.equal(calls.length, 1);
      assert.equal(panel.isNonMain(), true);
      const outer = { nodeType: 1, closest: () => null };
      const inserted = node => panel.observe([{ type: "childList", target: outer, addedNodes: [node] }]);
      const menu = { nodeType: 1, matches: selector => selector.includes(".multi-p") };
      const wrapper = { nodeType: 1, firstElementChild: menu, querySelector: selector => menu.matches(selector) ? menu : null };
      const row = api.getCurrentVideoPartContext();
      row.title = "夏日来信";
      model.kind = "main";
      inserted({ nodeType: 1, matches: () => false });
      await flush();
      assert.equal(calls.length, 1, "unrelated additions cannot trigger a paid call");
      const update = () => inserted(nested ? wrapper : menu);
      update();
      await flush();
      assert.deepEqual(calls.map(fields => fields.partTitle), ["", row.title]);
      assert.equal(panel.isNonMain(), false);
      update();
      await flush();
      assert.equal(calls.length, 2, "remounting the same row does not trigger another call");
    }
  });

  test(label + ": a late AV menu corrects a promo without treating an old card as an official row", async () => {
    for (const step of ["pending", "completed", "preloaded", "preview", "no aid", "wrong active"]) {
      const { api, panel, state, calls, flush } = fixture(source);
      const videoData = { bvid: "BVTEST", aid: 123, videos: 2 };
      const rows = ["预告片", step === "preview" ? "宣传片" : "第2集"]
        .map((textContent, i) => ({ textContent, className: i ? "active" : "" }));
      if (["preloaded", "no aid", "wrong active"].includes(step)) {
        if (label === "userscript") videoData.pages = rows.map((row, i) => ({ page: i + 1, part: row.textContent }));
        else videoData.partTitles = { 1: rows[0].textContent, 2: rows[1].textContent };
      }
      if (step === "no aid") delete videoData.aid;
      if (step === "wrong active") {
        rows[0].className = "active";
        rows[1].className = "";
      }
      let loaded = step === "wrong active";
      const stale = { textContent: "上一个投稿 PV", getAttribute: () => null, querySelector: () => null, closest: () => null };
      const held = Promise.withResolvers();
      state.routeSelectionKey = "/VIDEO/AV123:p2";
      state.nonMainResults = [];
      Object.assign(api, {
        location: new URL("https://www.bilibili.com/video/av123?p=2"), getPageTitle: () => "测试动画（预告+正片）",
        getBvIdFromUrl: () => "", getCurrentPartNoFromUrl: () => 2, getVideoPartListNodes: () => loaded ? rows : [],
        getPageInitialState: () => ({ videoData }), getSeriesTitle: () => "", getBilibiliCollectionTitle: () => "",
        getAiCollectionUploads: () => null, getStaleVideoCaption: () => "", stripTrailingDurationText: text => text,
        parseLongVideoPartTitle: () => null, getCurrentVideoProgressKey: () => "aid:123:p2",
        async requestAiTitle(fields) {
          calls.push(fields);
          if (step === "pending" && calls.length === 1) await held.promise;
          return { title: "测试动画", kind: fields.partTitle === "第2集" ? "main" : "preview", episode: null };
        },
      });
      api.document.querySelectorAll = selector => !loaded && selector.includes("video-episode-card") ? [stale] : [];
      runInSandbox(["getCurrentVideoPartContext", "getCurrentAvEpisodePart", "getArchivePartCount", "getAiPagePartTitle",
        "getAiSelectedVideo", "getVideoPartNodeHref", "getVideoPartNodeBvid", "getVideoPartNodeTitle",
        "isCurrentVideoLabel", "isActiveVideoPartNode", "collectAiTitleFields"]
        .map(name => extractFunction(source, name)).join("\n"), api);
      await flush();
      const preloaded = step === "preloaded" || step === "wrong active";
      assert.equal(api.getCurrentAvEpisodePart(), null, "progress still needs the selected player row");
      assert.equal(calls[0].partNumber, 2);
      assert.equal(calls[0].selectedVideo, "");
      assert.equal(calls[0].partTitle, preloaded ? "第2集" : "", step);
      assert.equal(panel.modelNonMainKey(), "", "a missing row cannot persist a guessed exclusion");
      videoData.aid = 123;
      loaded = true;
      rows[0].className = "";
      rows[1].className = "active";
      held.resolve();
      await flush();
      panel.sync();
      await flush();
      assert.equal(api.getCurrentAvEpisodePart().title, rows[1].textContent);
      assert.equal(calls.length, preloaded ? 1 : 2, step);
      assert.equal(calls.at(-1).partTitle, rows[1].textContent);
      assert.equal(panel.isNonMain(), step === "preview", step);
      assert.equal(panel.modelNonMainKey(), step === "preview" ? "ai-extra:aid:123:p2" : "", step);
    }
  });

  test(label + ": a P number is not the archive size while the sidebar is loading", async () => {
    for (const bound of [true, false]) {
      for (const scope of ["collection", "standalone", "unknown", "other archive"]) {
        const { api, calls, flush } = automaticFixture(source, bound);
        const part = api.getCurrentVideoPartContext();
        Object.assign(part, { partCount: 2, title: "" });
        const videoData = {
          bvid: scope === "other archive" ? "BVOLD" : part.bvid, videos: 12,
          partTitles: { 1: "第1话", 2: "第2话", 3: "第3话", 4: "第4话" },
        };
        Object.assign(api, {
          getVideoPartListNodes: () => [], getBvIdFromUrl: () => part.bvid,
          getPageInitialState: () => scope === "unknown" ? {} : { videoData },
          getAiCollectionUploads: () => scope === "collection" ? { currentTitle: "第一话", otherTitles: [] } : null,
          getAiSelectedVideo: () => "", getStaleVideoCaption: () => "",
          getSeriesTitle: () => "", getBilibiliCollectionTitle: () => "",
        });
        runInSandbox(["getArchivePartCount", "getAiPagePartTitle", "collectAiTitleFields"]
          .map(name => extractFunction(source, name)).join("\n"), api);
        await flush();
        const fields = calls.find(row => row.playlistMatch);
        const known = scope === "collection" || scope === "standalone";
        assert.equal(fields.playlistMatch.partCount, known ? 12 : 2, scope);
        assert.equal(fields.playlistMatch.parts.length, 0);
        assert.equal(fields.collectionUploads?.currentPartCount, scope === "collection" ? 12 : undefined);
        assert.equal(fields.nearbyParts?.at(-1).partNumber, known ? 4 : undefined);
        assert.equal(calls.length, bound ? 1 : 2);
      }
    }
  });

  test(label + ": mounting a preloaded P menu preserves a bound verdict or retry without saving the default", async () => {
    for (const phase of ["completed", "pending", "timeout", "late error", "neighbor", "changed"]) {
      const { api, panel, state, model, calls, saves, flush } = automaticFixture(source);
      const parts = api.getVideoPartListNodes();
      const part = api.getCurrentVideoPartContext();
      Object.assign(part, { partNo: 3, partCount: 3, title: "" });
      state.routeSelectionKey = "/video/BVTEST:p3";
      const videoData = { bvid: part.bvid, videos: parts.length, pages: parts.map((part, i) => ({ page: i + 1, part })) };
      Object.assign(api, {
        getVideoPartListNodes: () => [], getBvIdFromUrl: () => part.bvid,
        getPageInitialState: () => ({ videoData }), getAiCollectionUploads: () => null,
        getAiSelectedVideo: () => "", getStaleVideoCaption: () => "",
        getSeriesTitle: () => "", getBilibiliCollectionTitle: () => "",
      });
      runInSandbox(["getArchivePartCount", "getAiPagePartTitle", "collectAiTitleFields"]
        .map(name => extractFunction(source, name)).join("\n"), api);
      const held = Promise.withResolvers();
      const reply = { choice: 1, videoKind: "commentary", ranges: [], episodeSpan: null };
      const timeout = new Error("AI 请求超时");
      model.reply = phase === "timeout" ? timeout : ["pending", "late error"].includes(phase) ? held.promise : reply;
      await flush();
      assert.equal(calls[0].partTitle, parts[2]);
      if (phase === "changed") parts[2] += " 新标题";
      if (phase === "neighbor") parts[1] += " 新标题";
      api.getVideoPartListNodes = () => parts;
      Object.assign(part, { title: parts[2], partCount: parts.length });
      model.reply = reply;
      panel.sync();
      await flush();
      if (phase === "late error") held.reject(timeout);
      else held.resolve(reply);
      await flush();
      panel.sync();
      await flush();
      assert.equal(calls.length, phase === "changed" ? 2 : 1, phase);
      const retry = phase === "timeout" || phase === "late error";
      assert.equal(panel.longVideoKind(202), retry ? "unavailable" : "commentary", phase);
      api.maybeOfferLongVideoAutoIdentify();
      assert.equal(saves.length, 0);
      if (retry) {
        assert.match(panel.footer(), /AI 超时/);
        await panel.retry();
        await flush();
        assert.equal(calls.length, 2);
        assert.equal(panel.longVideoKind(202), "commentary");
      }
    }
  });

  test(label + ": binding and AI share the two-hour boundary, including late duration corrections", async () => {
    for (const [first, last] of [[7200.25, 7200.25], [7200, 7200.25], [7100, 8100], [0, 8100], [8100, 7100]]) {
      for (const videoKind of ["single", "multi", null]) {
        const { api, panel, state, calls, saves, model, flush } = automaticFixture(source, false);
        model.duration = first;
        model.reply = { choice: 2, videoKind, ranges: [] };
        await flush();
        const request = calls[1].playlistMatch;
        assert.equal(request.videoDurationSeconds, first || null);
        assert.equal(!!request.includeEpisodeSpan, !first || first > 7200);
        model.duration = last;
        api.document.title = "(1) 测试动画";
        panel.sync();
        await flush();
        assert.equal(calls.length, 2, "keep the classification supplied with the ranking");
        if (last > 7200) {
          assert.equal(panel.longVideoKind(202), videoKind ?? "unverified");
          assert.equal(api.getLongVideoBindReadiness(null, 202).action, "prompt");
        } else assert.equal(api.getLongVideoBindReadiness(null, 202).reason, "short_duration");
        const automatic = api.setLongVideoEpisodeModeDecision(true, () => true,
          { subjectId: 202, mode: "bind", automatic: true });
        saves[0].resolve();
        assert.equal(await automatic, false);
        assert.deepEqual(state.longVideoEpisodeModes, {});
      }
    }
    const { model, calls, flush } = automaticFixture(source);
    model.duration = 7200.25;
    await flush();
    assert.equal(calls[0].playlistMatch.videoDurationSeconds, model.duration);
    assert.equal(calls[0].playlistMatch.includeEpisodeSpan, true);
  });

  test(label + ": a single candidate waiting for duration cannot save a default ahead of the AI reply", async () => {
    for (const step of ["before", "pending", "manual single", "manual multi", "done", "disabled"]) {
      const { api, panel, state, calls, saves, model, flush } = automaticFixture(source, false);
      const answer = Promise.withResolvers();
      const response = { choice: 1, videoKind: "commentary", ranges: [], episodeSpan: null };
      let poll;
      Object.assign(api, {
        getAiPlaylistSource: () => null, bindSubject: async id => { state.boundTo = id; },
        getLongVideoBindReadinessForSubject: async id => api.getLongVideoBindReadiness(null, id),
        LONG_VIDEO_BIND_WAIT_TIMEOUT_MS: 5000, LONG_VIDEO_BIND_WAIT_POLL_MS: 100, longVideoBindWaitSeq: 0,
      });
      api.window.setInterval = callback => { poll = callback; return 1; };
      runInSandbox(extractFunction(source, "beginLongVideoBindingWait"), api);
      state.nonMainResults = state.nonMainResults.slice(1);
      model.duration = 0;
      model.reply = answer.promise;
      await flush();
      assert.equal(calls.length, 1);
      api.beginLongVideoBindingWait(202, {});
      await flush();
      assert.equal(state.longVideoBindingPrompt.phase, "waiting");
      model.duration = 8100;
      if (step === "disabled") {
        api.readAiEnabled = () => false;
        await panel.refreshSettings();
      } else if (step !== "before") {
        panel.sync();
        await flush();
        assert.equal(panel.bindingPending(), true);
      }
      if (step === "done") {
        answer.resolve(response);
        await flush();
      }
      await poll();
      await flush();
      if (step === "disabled" || step === "done") {
        assert.equal(saves.length, step === "disabled" ? 1 : 0);
        saves[0]?.resolve();
        await flush();
        assert.equal(state.boundTo, 202);
        continue;
      }
      assert.equal(saves.length, 0, step);
      assert.equal(state.longVideoBindingPrompt.phase, "prompt");
      if (step === "before") {
        panel.sync();
        await flush();
      }
      const manual = step.startsWith("manual") && api.resolveLongVideoBindingPrompt(step === "manual multi");
      answer.resolve(response);
      await flush();
      if (manual) {
        assert.notEqual(panel.longVideoKind(202), "commentary");
        saves[0].resolve();
        await manual;
        assert.equal(state.boundTo, 202);
        assert.deepEqual(state.longVideoEpisodeModes, { video: step === "manual multi" });
      } else {
        assert.equal(panel.longVideoKind(202), "commentary");
        assert.deepEqual(state.longVideoEpisodeModes, {});
      }
      assert.equal(calls.length, 2);
    }
  });

  test(label + ": ordinary playlists do not request a long-video span at the two-hour threshold", async () => {
    const { calls, model, panel, flush } = fixture(source);
    model.duration = 7200;
    model.reply = { choice: 2, videoKind: "single", ranges: [] };
    await flush();
    assert.notEqual(calls[1].playlistMatch.includeEpisodeSpan, true);
    assert.equal(panel.preview().issue, "未识别集数");
  });

  test(label + ": only a validated one-part-per-episode row supports a long single episode", async () => {
    for (const segments of [1, 2]) {
      const { panel, model, flush, state } = fixture(source);
      model.reply = { choice: 2, videoKind: "single", ranges: [{ first: 1, last: 2, choice: 2, episode: 3, segments }] };
      await flush();
      assert.equal(panel.longVideoKind(202), "single");
      assert.equal(panel.longVideoSingle(202), segments === 1 ? 4 : null);
      assert.equal(panel.longVideoSingle(101), null);
      assert.equal(panel.longVideoKind(101), "unverified");
      state.accountVersion++;
      assert.equal(panel.longVideoSingle(202), null);
    }
  });

  test(label + ": a movie can be the active range, an ambiguous OVA must not displace a valid TV range", async () => {
    for (const [title, kind, platform] of [["【剧场版】", "movie", "剧场版"], ["【OVA】", "single", "OVA"]]) {
      const { panel, state, model, flush } = fixture(source, false, title);
      Object.assign(state.nonMainResults[1], { platform, eps: 1 });
      state.nonMainResults.push({ id: 303, type: 2, name_cn: "其他篇", platform: "OVA", eps: 4 });
      model.reply = { choice: 2, videoKind: kind, ranges: [
        { first: 1, last: 1, episode: 1, segments: 1, choice: 1 },
        { first: 2, last: 2, episode: 1, segments: 1, choice: 2 },
      ] };
      await flush();
      const preview = panel.preview();
      assert.equal(preview.ranges[0].first, 1);
      assert.equal(preview.ranges.length, kind === "movie" ? 2 : 1);
      assert.equal(preview.preferred?.id, kind === "movie" ? 202 : undefined);
      assert.equal(panel.longVideoKind(202), kind === "movie" ? "movie" : "unverified");
    }
  });

  test(label + ": a confirmed playlist can restore a single episode after reload without calling the model", async () => {
    const { panel, state, model, calls, flush } = fixture(source, true);
    Object.assign(state, { collectionMappings: {}, currentEpisodeNumberSource: "ordinal", currentEpisodeNo: 3 });
    Object.assign(model, { context: { seasonKey: "playlist", segmentCount: 1 }, rule: { subjectId: 202 }, position: 3 });
    await flush();
    assert.equal(panel.longVideoSingle(202), 3);
    assert.equal(calls.length, 0);
    model.context.segmentCount = 2;
    assert.equal(panel.longVideoSingle(202), null);
    model.context.segmentCount = 1;
    model.rule = null;
    assert.equal(panel.longVideoSingle(202), null);
  });

  test(label + ": a rejected alias or inconsistent row cannot silently select the automatic long-video default", async () => {
    for (const recovery of [null, { keyword: "测试动画", season: 2 }]) {
      const { panel, model, flush } = fixture(source);
      model.recovery = recovery;
      model.reply = recovery ? multi(1) : { ...multi(2), ranges: [{ first: 1, last: 4, choice: 2, episode: 1, segments: 1 }] };
      await flush();
      assert.equal(panel.longVideoKind(101), "unverified");
      assert.equal(panel.longVideoKind(202), "unverified");
      assert.equal(panel.longVideoSpan(202), null);
      assert.equal(panel.preview().preferred, undefined);
    }
  });

  test(label + ": invalid video evidence and missing choices require confirmation for this selection only", async () => {
    for (const bound of [false, true]) {
      for (const reply of [
        { choice: null, videoKind: "multi", episodeSpan: null, ranges: [] },
        Object.assign(new Error("bad span"), { errorKind: "invalid-video" }),
      ]) {
        const { panel, model, flush, state } = fixture(source, bound);
        model.reply = reply;
        await flush();
        assert.equal(panel.longVideoKind(202), "unverified");
        assert.equal(panel.longVideoSpan(202), null);
        state.accountVersion++;
        assert.equal(panel.longVideoKind(202), null);
      }
    }
  });
}
