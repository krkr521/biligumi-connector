"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, extractConstants, runInSandbox } = require("./_source");

const names = [
  "normalizeTitleText", "isNonMainEpisodeTitle", "stripTrailingDurationText", "parseChineseNumber",
  "parseCollectionFragment", "normalizeEpisodeSeparators", "isSeasonMarker", "hasMultipleEpisodeLabels", "parseCollectionPartTitle", "parseBareCollectionEpisodeTitle",
  "getCollectionPartRows", "getQualifiedCollectionPartRows", "getCurrentCollectionLayoutContext",
  "getCurrentCollectionPartContext", "getCollectionLogicalEpisodeCount", "isCollectionRangeMappingEligible",
  "getCollectionMappingRules", "getCollectionMappingResolution", "getCollectionMappingRule",
  "getCollectionMappedEpisodeNo", "normalizeCollectionMappingRule", "normalizeCollectionMappings",
  "sameCollectionMappingRule", "putCollectionMappingRule",
  "normalizeBindings", "getCollectionPartBindingKey", "getCollectionPartDirectBindingSubjectId", "getCurrentDirectBindingSubjectId",
  "getCollectionInferenceSeasonInfo", "getCollectionInferenceSubjectTitles", "getCollectionInferenceSubjectIdentity",
  "collectionInferenceTitlesMatch", "collectionInferenceSourceMatches", "getCollectionInferenceSourceCount", "getCompleteSeasonSource",
  "getCollectionInferenceAirDay", "getCollectionInferenceEpisodeEvidence",
  "inferCollectionRangeBindingStartFromEvidence", "loadCollectionInferenceChain", "inferCollectionRangeBindingStart",
  "getCollectionBindingStartOptions", "reviseCollectionRangeBindingProposal", "buildCollectionRangeBindingProposal",
  "getCollectionSegmentCount", "getCollectionSegmentProgressKey", "clearCurrentCollectionSegmentProgress", "clearCollectionSegmentProgressForSubject",
  "normalizeCollectionSegmentProgress",
  "isAutoWatchDirectBindingCurrent", "recordCurrentCollectionSegmentProgressIfNeeded", "isCurrentCollectionPartAutoMarkEligible",
];

function setup(source, format = (episode, fragment) => `4.${episode}.${fragment}`, fragmentCount = 2) {
  const now = new Date("2026-09-09T12:00:00").getTime();
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  let titles = ["S3E1", "S3E2", "S3E3", "S3E4"];
  for (let episode = 1; episode <= 15; episode += 1) {
    for (let fragment = 1; fragment <= fragmentCount; fragment += 1) titles.push(format(episode, fragment));
  }
  let nodes = titles.map((title) => ({ title }));
  let active = 4 + 14 * fragmentCount;
  const first = { id: 100, type: 2, name: "Sample Anime Season 4 Part 1", total_episodes: 11, eps: 11 };
  const last = { id: 200, type: 2, name: "Sample Anime Season 4 Part 2", total_episodes: 8, eps: 8 };
  const episodes = (id, count, start, date) => ({ total: count, data: Array.from({ length: count }, (_, index) => ({
    id: id * 100 + index, type: 0, sort: start + index, ep: index + 1,
    airdate: new Date(Date.parse(date) + index * 7 * 86400000).toISOString().slice(0, 10),
  })) });
  const responses = {
    "/v0/subjects/100": first, "/v0/subjects/200": last,
    "/v0/episodes?subject_id=100&type=0": episodes(100, 11, 67, "2026-04-08"),
    "/v0/episodes?subject_id=200&type=0": episodes(200, 8, 78, "2026-08-12"),
    "/v0/subjects/100/subjects": [{ ...last, relation: "续集" }],
    "/v0/subjects/200/subjects": [{ ...first, relation: "前传" }],
  };
  const progress = {};
  const api = {
    ...extractConstants(source, ["NON_MAIN_EPISODE_PATTERN", "NON_MAIN_KEYWORD_PATTERN", "MAX_COLLECTION_SEGMENTS", "MIN_COLLECTION_PARSED_PARTS"]),
    ...extractConstants(source, ["COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS", "COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES"]),
    COLLECTION_PART_ROWS_CACHE_MS: 0, Date: FixedDate,
    state: { accountId: 100, accountVersion: 1, token: "first", collectionMappings: {} },
    getBvIdFromUrl: () => "BVTEST", getVideoPartListNodes: () => nodes,
    getVideoPartNodeTitle: (node) => node.title, isActiveVideoPartNode: (node) => node === nodes[active - 1],
    getCurrentVideoPartContext: () => ({ bvid: "BVTEST", partCount: nodes.length, partNo: active, title: nodes[active - 1].title }),
    getPageTitle: () => "Sample Anime S1-S4 collection", parseLongVideoPartTitle: () => null,
    getSubjectDeclaredTotalEpisodeCountForMapping: async () => 8,
    getSubjectMainEpisodeInfoForMapping: async () => ({ episodeCount: 8, hasEpisodeZero: false }),
    isCurrentOrdinaryEpisodeCollection: () => false,
    STORAGE: { token: "token", bindings: "bindings", collectionMappings: "mappings", collectionSegmentProgress: "progress" },
    readValueFresh: async () => api.state.token,
    getDirectBindingKeysForCurrentPage: () => ["BVTEST"], canReuseOfficialDirectBinding: () => true,
    isAutoWatchLongVideoContextCurrent: async () => true,
    isAutoWatchPageAllowed: async () => true,
    withBindingsLock: async (work) => work(),
    readJsonValueFresh: async key => structuredClone(key === "progress" ? progress : key === "bindings" ? api.state.bindings : api.state.collectionMappings),
    updateStoredCollectionSegmentProgress: async (update) => update(progress),
    bgmRequest: async (path) => {
      assert.ok(Object.hasOwn(responses, path), path);
      return structuredClone(responses[path]);
    },
  };
  api.bgmRequestPagedData = api.bgmRequest;
  runInSandbox(names.map((name) => extractFunction(source, name, { async: source.includes(`  async function ${name}(`) })).join("\n"), api);
  return { api, progress, move: (partNo) => { active = partNo; }, append: (title) => {
    titles.push(title); nodes = titles.map((value) => ({ title: value })); active = nodes.length;
  } };
}

function shareProgress(source, storage, ...tabs) {
  const functions = ["withBindingsLock", "updateStoredCollectionSegmentProgress"]
    .map(name => extractFunction(source, name, { async: name === "updateStoredCollectionSegmentProgress" })).join("\n");
  for (const api of tabs) {
    Object.assign(api, {
      navigator: {}, bindingsUpdateQueue: Promise.resolve(),
      readJsonValueFresh: async key => structuredClone(storage[key]),
      writeJsonValueAsync: async (key, value) => { storage[key] = structuredClone(value); },
    });
    api.state.collectionMappings = structuredClone(storage.mappings);
    runInSandbox(functions, api);
  }
}

function pendingLonePart(source) {
  const { api } = setup(source);
  const other = setup(source).api;
  const storage = { mappings: {}, progress: {} };
  const nodes = ["1.1", "1.2", "1.3", "2.1", "加载中…", "3.1"].map(textContent => ({ textContent }));
  let partNo = 4;
  api.getVideoPartListNodes = () => nodes;
  api.getCurrentPartNoFromUrl = () => partNo;
  api.getAutoWatchThreshold = () => 80;
  api.AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS = 300;
  runInSandbox(["getCurrentVideoPartContext", "getVideoPartNodeTitle", "updateAutoWatchJumpState"]
    .map(name => extractFunction(source, name)).join("\n"), api);
  api.putCollectionMappingRule(storage.mappings, {
    seasonKey: "default", sourceStart: 1, sourceEnd: 3, targetStart: 1, subjectId: 200, segmentCount: 3,
  });
  shareProgress(source, storage, api, other);
  return {
    api, storage,
    confirm: () => { nodes[4].textContent = "SP"; },
    next: () => { partNo = 6; },
    reset: () => other.clearCollectionSegmentProgressForSubject(200, 100, () => true),
    cross: () => {
      for (const time of [79, 81]) api.updateAutoWatchJumpState({ currentTime: time }, "200:2:owner", time);
    },
  };
}

for (const [label, path] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(path);

  for (const fragments of [1, 2]) {
    test(label + ": another tab remapping an episode blocks a stale watch (" + (fragments === 1 ? "whole" : "split") + ")", async () => {
      const format = fragments === 1 ? episode => "S4E" + episode : undefined;
      const first = setup(source, format, fragments);
      const last = setup(source, format, fragments);
      const storage = { mappings: {}, progress: {} };
      const proposal = await first.api.buildCollectionRangeBindingProposal(200);
      first.api.putCollectionMappingRule(storage.mappings, proposal.rule);
      shareProgress(source, storage, first.api, last.api);
      if (fragments === 2) {
        first.move(31);
        assert.equal(await first.api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
      }
      const before = structuredClone(storage.progress);
      const lock = Promise.withResolvers();
      last.api.bindingsUpdateQueue = lock.promise;
      let rejected = 0;
      const options = { onBindingChange: () => { rejected++; } };
      const pending = last.api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, {}, options);
      const edited = first.api.reviseCollectionRangeBindingProposal(proposal, 13);
      first.api.putCollectionMappingRule(storage.mappings, edited.rule);
      lock.resolve();
      assert.equal(await pending, false, "the old target 3 must not be marked after changing the target to 2");
      assert.equal(rejected, 1);
      const editedMappings = storage.mappings;
      storage.mappings = {};
      assert.equal(await last.api.recordCurrentCollectionSegmentProgressIfNeeded(), false, "unbound");
      first.api.putCollectionMappingRule(storage.mappings, { ...proposal.rule, subjectId: 201 });
      assert.equal(await last.api.recordCurrentCollectionSegmentProgressIfNeeded(), false, "same range rebound");
      assert.deepEqual(storage.progress, before, "the stale tab must not change fragment history");

      storage.mappings = editedMappings;
      last.api.state.collectionMappings = structuredClone(storage.mappings);
      last.api.isAutoWatchPageAllowed = async () => false;
      assert.equal(await last.api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
      assert.deepEqual(storage.progress, before, "removing the page from the whitelist also prevents fragment credit");
      last.api.isAutoWatchPageAllowed = async () => true;
      const operation = {};
      assert.equal(await last.api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation, options), fragments === 1);
      assert.equal(rejected, 1, "incomplete fragments do not invalidate a valid watch");
      if (fragments === 2) {
        first.api.state.collectionMappings = structuredClone(storage.mappings);
        assert.equal(await first.api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation), true,
          "the two tabs can still complete the new mapping together");
      } else {
        assert.deepEqual(storage.progress, {}, "a whole episode has no fragment record");
      }
      const acknowledged = structuredClone(storage.progress);
      assert.equal(await operation.revalidateBinding(), true);
      storage.mappings = {};
      assert.equal(await operation.revalidateBinding(), false, "no replay after an unbind during backoff");
      assert.deepEqual(storage.progress, acknowledged, "rechecking the binding cannot modify completed fragments");
      if (fragments === 2) {
        storage.mappings = editedMappings;
        await first.api.clearCurrentCollectionSegmentProgress(operation.segmentProgressKey);
        assert.equal(await operation.revalidateBinding(), false, "completed fragments were already consumed");
        assert.deepEqual(storage.progress, before, "rechecking cannot recreate the cleared range");
      }
    });
  }

  test(label + ": an API cooldown still saves watched fragments but leaves whole episodes alone", async () => {
    for (const fragments of [1, 2]) {
      const { api, move } = setup(source, fragments === 1 ? episode => "S4E" + episode : undefined, fragments);
      const storage = { mappings: {}, progress: {} };
      const proposal = await api.buildCollectionRangeBindingProposal(200);
      api.putCollectionMappingRule(storage.mappings, proposal.rule);
      shareProgress(source, storage, api);
      if (fragments === 2) move(31);
      const read = api.readJsonValueFresh;
      let reads = 0;
      api.readJsonValueFresh = key => { reads++; return read(key); };
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, {}, { fragmentsOnly: true }), false);
      if (fragments === 1) assert.equal(reads, 0);
      else {
        assert.deepEqual(Array.from(Object.values(storage.progress)[0].completed), [1]);
        move(32);
      }
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true);
    }
  });

  test(label + ": a split awaiting retry cannot undo another tab's progress reset", async () => {
    const first = setup(source), last = setup(source);
    const storage = { mappings: {}, progress: {} };
    const { rule } = await first.api.buildCollectionRangeBindingProposal(200);
    first.api.putCollectionMappingRule(storage.mappings, rule);
    shareProgress(source, storage, first.api, last.api);
    first.move(31);
    assert.equal(await first.api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    const operation = {};
    let cancelled = 0;
    const options = { onBindingChange: () => cancelled++ };
    assert.equal(await last.api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation, options), true);
    const clear = (subject, account) => first.api.clearCollectionSegmentProgressForSubject(subject, account, () => true);
    await clear(201, 100);
    await clear(200, 101);
    assert.equal(await operation.revalidateBinding(), true, "unrelated resets allow the retry");
    assert.equal(cancelled, 0);
    const lock = Promise.withResolvers();
    last.api.bindingsUpdateQueue = lock.promise;
    const replay = operation.revalidateBinding();
    await clear(200, 100);
    assert.deepEqual(storage.progress, {});
    lock.resolve();
    assert.equal(await replay, false, "fresh progress must be checked under the lock");
    assert.equal(cancelled, 1, "retire the old crossing without treating a reset as a network failure");
    assert.equal(await last.api.recordCurrentCollectionSegmentProgressIfNeeded(), false, "still paused above threshold");
    assert.deepEqual(storage.progress, {}, "a timer cannot recreate the cleared fragment");
    first.api.state.autoWatchRecordedFragment = "";
    assert.equal(await first.api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    assert.equal(await operation.revalidateBinding(), false, "one replayed fragment does not restore the full split");
    last.api.state.autoWatchRecordedFragment = "";
    const fresh = {};
    assert.equal(await last.api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, fresh), true);
    assert.equal(await fresh.revalidateBinding(), true, "rewatching both fragments earns a new mark");
  });

  test(label + ": a delayed reply only consumes the fragments used by that request", async () => {
    for (const mode of ["unchanged", "first", "last", "both"]) {
      const watching = setup(source), other = setup(source);
      const storage = { mappings: {}, progress: {} };
      const { rule } = await watching.api.buildCollectionRangeBindingProposal(200);
      watching.api.putCollectionMappingRule(storage.mappings, rule);
      shareProgress(source, storage, watching.api, other.api);
      const record = (tab, part, operation) => {
        tab.move(part);
        return tab.api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation);
      };
      assert.equal(await record(watching, 31), false);
      const request = {};
      assert.equal(await record(watching, 32, request), true);
      assert.equal(await request.revalidateBinding(), true);
      const lock = Promise.withResolvers();
      watching.api.bindingsUpdateQueue = lock.promise;
      const cleanup = watching.api.clearCurrentCollectionSegmentProgress(request.segmentProgressKey, request.segmentProgressSnapshot);
      if (mode !== "unchanged") {
        await other.api.clearCollectionSegmentProgressForSubject(200, 100, () => true);
        // A different partial record can have the same timestamp. A new
        // complete watch can have the same parts but a later timestamp.
        if (mode === "both") other.api.Date.now = () => watching.api.Date.now() + 1000;
        assert.equal(await record(other, mode === "last" ? 32 : 31), false);
        if (mode === "both") assert.equal(await record(other, 32), true);
      }
      const expected = mode === "unchanged" ? {} : structuredClone(storage.progress);
      lock.resolve();
      await cleanup;
      assert.deepEqual(storage.progress, expected, mode);
      assert.equal(await request.revalidateBinding(), false, "the old request cannot use a replacement record");
    }
  });

  test(label + ": a paused .1 cannot bypass a reset when a late row confirms a whole episode", async () => {
    for (const phase of ["before", "under lock", "retry"]) {
      const { api, storage, cross, confirm, reset } = pendingLonePart(source);
      cross();
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
      assert.deepEqual(Object.values(storage.progress)[0].completed, [1]);
      const gate = Promise.withResolvers();
      const operation = {};
      const sample = () => api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation);
      if (phase !== "under lock") confirm();
      if (phase === "retry") assert.equal(await sample(), true);
      api.bindingsUpdateQueue = gate.promise;
      const pending = phase === "retry" ? operation.revalidateBinding() : sample();
      await reset();
      confirm();
      gate.resolve();
      assert.equal(await pending, false, phase);
      assert.equal(await sample(), false, "still paused above threshold");
      assert.deepEqual(storage.progress, {});
      cross();
      const fresh = {};
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, fresh), true);
      assert.equal(await fresh.revalidateBinding(), true, "a new crossing needs no old record");
      assert.equal(fresh.segmentProgressKey, undefined);
    }
  });

  test(label + ": confirming a lone .1 consumes its provisional fragment only on success", async () => {
    for (const phase of ["next sample", "during save"]) {
      const { api, storage, cross, confirm, next } = pendingLonePart(source);
      cross();
      if (phase === "next sample") {
        assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
        confirm();
      } else {
        const save = api.writeJsonValueAsync;
        api.writeJsonValueAsync = async (...args) => { await save(...args); confirm(); };
      }
      const operation = {};
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation), true, phase);
      assert.equal(await operation.revalidateBinding(), true);
      assert.equal(operation.segmentProgressKey, Object.keys(storage.progress)[0]);
      next();
      const other = {};
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, other), true);
      assert.equal(other.segmentProgressKey, undefined, "the next whole episode never owned this fragment");
      assert.equal(await other.revalidateBinding(), true);
      await api.clearCurrentCollectionSegmentProgress(operation.segmentProgressKey);
      assert.deepEqual(storage.progress, {});
    }
  });

  test(label + ": a paused fragment cannot recreate another tab's cleared progress", async () => {
    const first = setup(source);
    const last = setup(source);
    const storage = { mappings: {}, progress: {} };
    const { rule } = await first.api.buildCollectionRangeBindingProposal(200);
    first.api.putCollectionMappingRule(storage.mappings, rule);
    shareProgress(source, storage, first.api, last.api);
    first.move(31);
    const cross = tab => {
      tab.api.getAutoWatchThreshold = () => 80;
      tab.api.AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS = 300;
      runInSandbox(extractFunction(source, "updateAutoWatchJumpState"), tab.api);
      for (const time of [10, 85]) tab.api.updateAutoWatchJumpState({ currentTime: time }, "200:3:owner", time);
    };
    cross(first);
    cross(last);
    const operation = {};
    assert.equal(await first.api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    assert.equal(await last.api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation), true);
    assert.equal(await last.api.recordCurrentCollectionSegmentProgressIfNeeded(), true, "a pending retry can still see all parts");
    await last.api.clearCurrentCollectionSegmentProgress(operation.segmentProgressKey);
    assert.equal(await first.api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    assert.deepEqual(storage.progress, {}, "a timer on the ended first part must not put it back");
    cross(last);
    assert.equal(await last.api.recordCurrentCollectionSegmentProgressIfNeeded(), false, "only the last part was rewatched");
    assert.equal(await first.api.recordCurrentCollectionSegmentProgressIfNeeded(), false, "another timer is still stale");
    assert.deepEqual(storage.progress[operation.segmentProgressKey].completed, [2]);
    cross(first);
    assert.equal(await first.api.recordCurrentCollectionSegmentProgressIfNeeded(), true, "both parts were rewatched");
  });

  test(label + ": a new range supersedes an open tab's ordinary archive only on covered parts", async () => {
    const { api } = setup(source);
    const nodes = Array.from({ length: 15 }, (_, index) => ({ title: String(index + 1) }));
    api.getVideoPartListNodes = () => nodes;
    api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: 15, partNo: 7, title: "7" });
    api.getStoredSubjectDeclaredTotalEpisodeCount = () => 15;
    api.state.subjectId = 300;
    runInSandbox(["isOrdinaryEpisodeCollectionForTotal", "isCurrentOrdinaryEpisodeCollection"]
      .map(name => extractFunction(source, name)).join("\n"), api);
    const storage = { mappings: {}, progress: {}, bindings: { BVTEST: 300 } };
    shareProgress(source, storage, api);
    assert.equal(api.isCurrentOrdinaryEpisodeCollection(), true);
    storage.bindings.BVTEST = 200;
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false, "archive rebound");
    storage.bindings["bili:BVTEST:p7"] = 300;
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true, "the current P still has its own binding");
    storage.bindings = { BVTEST: 300, "bili:BVTEST:p7": 200 };
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false, "a new part override wins");
    storage.bindings = { BVTEST: 300 };
    const rule = { bvid: "BVTEST", seasonKey: "default", subjectId: 200, targetStart: 1 };
    api.putCollectionMappingRule(storage.mappings, { ...rule, sourceStart: 8, sourceEnd: 15 });
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true, "part 7 is still in the original archive");
    api.putCollectionMappingRule(storage.mappings, { ...rule, sourceStart: 6, sourceEnd: 13 });
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false, "part 7 now belongs to another subject");
    assert.deepEqual(storage.progress, {});
  });

  test(label + ": extending a mapping's end keeps earlier fragments in open and reloaded tabs", async () => {
    const format = (episode, part) => "第" + episode + "集" + (part === 1 ? "上" : "下");
    const first = setup(source, format);
    const last = setup(source, format);
    const storage = { mappings: {}, progress: {} };
    const initial = await first.api.buildCollectionRangeBindingProposal(200);
    const original = first.api.reviseCollectionRangeBindingProposal(initial, 12);
    assert.equal(original.rule.sourceEnd, 15);
    first.api.putCollectionMappingRule(storage.mappings, original.rule);
    shareProgress(source, storage, first.api, last.api);
    first.move(31);
    assert.equal(await first.api.recordCurrentCollectionSegmentProgressIfNeeded(), false);

    const operation = {};
    assert.equal(await last.api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation), true);
    first.append(format(16, 1));
    first.append(format(16, 2));
    first.move(31);
    const extended = await first.api.buildCollectionRangeBindingProposal(200);
    assert.equal(extended.rule.sourceEnd, 16);
    first.api.putCollectionMappingRule(storage.mappings, extended.rule);
    const stored = storage.mappings.BVTEST[0];
    for (const change of [{ targetStart: 2 }, { targetEpisodeZero: true }, { segmentCount: 3 }, { autoProgress: false }]) {
      storage.mappings.BVTEST[0] = { ...stored, ...change };
      assert.equal(await operation.revalidateBinding(), false, JSON.stringify(change));
      assert.equal(await last.api.recordCurrentCollectionSegmentProgressIfNeeded(), false, JSON.stringify(change));
    }
    storage.mappings.BVTEST[0] = stored;
    assert.equal(await operation.revalidateBinding(), true, "a pure extension preserves a pending split");
    assert.equal(await last.api.recordCurrentCollectionSegmentProgressIfNeeded(), true, "the open tab still covers episode 14");
    last.api.state.collectionMappings = structuredClone(storage.mappings);
    assert.equal(await last.api.recordCurrentCollectionSegmentProgressIfNeeded(), true, "a reload finds the same fragment record");
    assert.equal(Object.keys(storage.progress).length, 1);
    const savedAgain = await last.api.buildCollectionRangeBindingProposal(200);
    assert.equal(savedAgain.rule.id, original.rule.id, "re-saving the expanded range cannot change its identity");
    const shifted = last.api.reviseCollectionRangeBindingProposal(savedAgain, 13);
    assert.notEqual(shifted.rule.id, original.rule.id, "a different offset needs separate history");
  });

  test(label + ": only actual spaced pairs and an unfinished final A disambiguate English subtitles", async () => {
    for (const [prefix, following] of [
      [["S1E1【A】Find a way", "S1E1【B】Make a wish"], "S1E3 Next"],
      [["S1E1【A】Find a way", "S1E1【B】Make a wish"], "S2E1 Next"],
      [["S1E1-A Find a way", "S1E1-B Make a wish"], "S2E1 Next"],
      [["S1E1.1 Find a way", "S1E1.2 Make a wish"], "S2E1 Next"],
      [["S1E1 A First", "S1E1 B Second"], "S1E3 Next"],
    ]) {
      const { api, progress } = setup(source);
      const nodes = [...prefix, "S1E2 A New World", following].map(title => ({ title }));
      api.getVideoPartListNodes = () => nodes;
      api.isActiveVideoPartNode = node => node === nodes[2];
      api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: 4, partNo: 3, title: nodes[2].title });
      api.putCollectionMappingRule(api.state.collectionMappings, {
        seasonKey: "season:1", sourceStart: 1, sourceEnd: 3, targetStart: 1, subjectId: 200, segmentCount: 2,
      });
      assert.equal(api.getCurrentCollectionPartContext().segmentCount, 1, prefix.join(" "));
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true);
      assert.deepEqual(progress, {});
    }
  });

  test(label + ": middle title and selection mutations invalidate the row cache without waiting for its TTL", () => {
    const { api, move } = setup(source);
    api.COLLECTION_PART_ROWS_CACHE_MS = 1500;
    const records = [];
    let changed;
    api.MutationObserver = class {
      constructor(notify) { changed = () => notify([], this); }
      observe() {}
      disconnect() { records.length = 0; }
      takeRecords() { return records.splice(0); }
    };
    const nodes = api.getVideoPartListNodes();
    const first = api.getCollectionPartRows();
    assert.equal(api.getCollectionPartRows(), first, "unchanged inputs reuse the parsed rows");
    move(2);
    records.push({ attributeName: "class" });
    const selected = api.getCollectionPartRows();
    assert.equal(selected[1].active, true);
    assert.equal(selected[31].active, false);
    nodes[1].title = "S3E2【A】正片";
    changed();
    const renamed = api.getCollectionPartRows();
    assert.equal(renamed[1].parsed.fragmentCount, 2);
    nodes[1] = { title: "S3E2【B】正片" };
    assert.equal(api.getCollectionPartRows()[1].parsed.fragmentIndex, 2);
  });

  test(`${label}: a rejected hierarchical list stays unmapped instead of falling back to ordinary-video progress`, async () => {
    const { api, progress } = setup(source);
    const nodes = ["4.1.1", "4.1.2", "4.2.1", "4.2.2", "4.3.1", "4.3.2", "4.4.1", "4.4.3"]
      .map((title) => ({ title }));
    api.getVideoPartListNodes = () => nodes;
    api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: nodes.length, partNo: 8, title: nodes[7].title });
    api.isActiveVideoPartNode = (node) => node === nodes[7];
    assert.equal(api.getCurrentCollectionPartContext(), null);
    assert.equal(api.getCurrentCollectionLayoutContext().currentKind, "unmapped");
    assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), false);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    assert.deepEqual(progress, {});
    api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: 1, partNo: 1, title: "ordinary video" });
    Object.assign(api.state, { subjectId: 200, bindings: { BVTEST: 200 } });
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true, "ordinary standalone videos retain their existing path");
  });

  test(label + ": the live mapping and the recognized episode must agree before auto-marking", async () => {
    const { api, move } = setup(source);
    const { rule } = await api.buildCollectionRangeBindingProposal(200);
    api.putCollectionMappingRule(api.state.collectionMappings, rule);
    move(31);
    Object.assign(api.state, { subjectId: 201, currentEpisodeNumberSource: "ordinal", currentEpisodeNo: 3 });
    assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), false, "stale subject");
    api.state.subjectId = 200;
    api.state.currentEpisodeNo = 2;
    assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), false, "stale position");
    api.state.currentEpisodeNo = 3;
    api.state.currentEpisodeNumberSource = "label";
    assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), false, "unmapped label");
    api.state.currentEpisodeNumberSource = "ordinal";
    assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), true);
  });

  test(label + ": split completion ignores unowned progress and never combines different accounts", async () => {
    const { api, progress, move } = setup(source);
    const { rule } = await api.buildCollectionRangeBindingProposal(200);
    api.putCollectionMappingRule(api.state.collectionMappings, rule);
    const key = () => api.getCollectionSegmentProgressKey(api.getCurrentCollectionPartContext(), rule);
    const oldKey = ["BVTEST", rule.id, rule.subjectId, 3].join("|");
    progress[oldKey] = { completed: [1], updatedAt: Date.now() };
    api.state.token = "private-test-token";
    api.state.username = "guest";
    api.state.accountId = null;
    move(32); // S4E14.2, mapped to episode 3
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    assert.deepEqual(Object.keys(progress), [oldKey]);

    api.state.accountId = 101;
    move(31);
    const first = key();
    assert.ok(first && !first.includes(api.state.token));
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    api.state.accountId = 202;
    move(32);
    const second = key();
    assert.notEqual(first, second);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    assert.deepEqual(Array.from(progress[second].completed), [2]);

    api.state.accountId = 101;
    api.state.token = "rotated-token";
    assert.equal(key(), first);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true);
    await api.clearCurrentCollectionSegmentProgress(first);
    assert.equal(progress[first], undefined);
    assert.deepEqual(Array.from(progress[second].completed), [2]);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
  });

  test(label + ": stale token reads cannot authorize split writes after logout, renewal or an interrupted session", async () => {
    for (const change of ["switch", "logout", "renew", "return", "coalesced", "read-error"]) {
      const { api, move } = setup(source);
      const storage = { mappings: {}, progress: {}, token: api.state.token };
      const { rule } = await api.buildCollectionRangeBindingProposal(200);
      api.putCollectionMappingRule(storage.mappings, rule);
      shareProgress(source, storage, api);
      move(31);
      Object.assign(api.state, { collectionWriteScopes: new Map(), collectionWrites: new Map() });
      Object.assign(api, { pendingRequests: new Map(), subjectBundleRequests: new Map() });
      runInSandbox(["setAccessTokenState", "resetAutoWatchObservationState"]
        .map(name => extractFunction(source, name)).join("\n"), api);
      const read = Promise.withResolvers();
      let reads = 0;
      api.readValueFresh = key => { assert.equal(key, "token"); reads++; return read.promise; };
      const pending = api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, {});
      await new Promise(setImmediate);
      assert.equal(reads, 1, change);
      if (change === "read-error") {
        read.reject(new Error("token unavailable"));
        await assert.rejects(pending, /token unavailable/);
      } else {
        const old = storage.token;
        if (change === "coalesced") api.setAccessTokenState(old, true);
        else api.setAccessTokenState(change === "logout" ? "" : "replacement");
        if (change === "return") api.setAccessTokenState(old);
        storage.token = api.state.token;
        if (change !== "logout") api.state.accountId = change === "switch" ? 202 : 100;
        read.resolve(old);
        assert.equal(await pending, false, change);
      }
      assert.deepEqual(storage.progress, {}, change);
    }
  });

  test(label + ": renewed tokens resume saved fragments by account ID, but old retries cannot follow them", async () => {
    const { api, move } = setup(source);
    const storage = { mappings: {}, progress: {}, token: api.state.token };
    const { rule } = await api.buildCollectionRangeBindingProposal(200);
    api.putCollectionMappingRule(storage.mappings, rule);
    shareProgress(source, storage, api);
    api.readValueFresh = async key => storage[key];
    move(31);
    await api.recordCurrentCollectionSegmentProgressIfNeeded();
    const [key] = Object.keys(storage.progress);
    assert.ok(key.endsWith("|100"));
    storage.token = api.state.token = "renewed";
    api.state.accountVersion++;
    move(32);
    const operation = {};
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation), true);
    assert.equal(operation.segmentProgressKey, key);
    assert.deepEqual(storage.progress[key].completed, [1, 2]);
    assert.doesNotMatch(JSON.stringify(storage.progress), /first|renewed/);
    assert.equal(await operation.revalidateBinding(), true);
    const before = structuredClone(storage.progress);
    storage.token = "other";
    assert.equal(await operation.revalidateBinding(), false, "missed switch notification");
    storage.token = api.state.token;
    api.state.accountVersion += 2;
    assert.equal(await operation.revalidateBinding(), false, "return to the original account");
    assert.deepEqual(storage.progress, before);
  });

  test(label + ": segment writes recheck the part and account after waiting for storage", async () => {
    for (const change of ["part", "account", "rule", "layout"]) {
      const { api, progress, move } = setup(source);
      const { rule } = await api.buildCollectionRangeBindingProposal(200);
      api.putCollectionMappingRule(api.state.collectionMappings, rule);
      move(31);
      const gate = Promise.withResolvers();
      api.updateStoredCollectionSegmentProgress = async update => { await gate.promise; update(progress); };
      const save = api.recordCurrentCollectionSegmentProgressIfNeeded();
      if (change === "part") move(32);
      if (change === "account") api.state.accountId = 777;
      if (change === "rule") api.state.collectionMappings = {};
      if (change === "layout") api.getVideoPartListNodes()[31].title = "4.14.3";
      gate.resolve();
      assert.equal(await save, false, change);
      assert.deepEqual(progress, {}, change);
    }
  });

  test(label + ": late completion clears only the original episode's fragments", async () => {
    const { api, progress, move } = setup(source);
    const { rule } = await api.buildCollectionRangeBindingProposal(200);
    api.putCollectionMappingRule(api.state.collectionMappings, rule);
    const key = () => api.getCollectionSegmentProgressKey(api.getCurrentCollectionPartContext(), rule);
    const operation = {};
    move(31);
    const first = key();
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    move(32);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation), true);
    assert.equal(operation.segmentProgressKey, first);
    move(33);
    const second = key();
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    await api.clearCurrentCollectionSegmentProgress(operation.segmentProgressKey);
    await api.clearCurrentCollectionSegmentProgress(undefined);
    assert.equal(progress[first], undefined);
    assert.deepEqual(Array.from(progress[second].completed), [1]);
  });

  test(label + ": a multi-episode part cannot fall back to a single collection or archive episode", async () => {
    const { api } = setup(source);
    runInSandbox(extractFunction(source, "parseLongVideoPartTitle"), api);
    api.putCollectionMappingRule(api.state.collectionMappings, {
      seasonKey: "season:1", sourceStart: 1, sourceEnd: 6, targetStart: 1, subjectId: 200, segmentCount: 1,
    });
    for (const title of ["S1E1 + E2", "S1E1 S1E2", "S1E1 to E2", "S1E1-S1E2", "第一季第1集 和 第2集",
      "S1E1 + 2+3", "S1E1、2、3合集", "EP01+02合集", "【第1集】+【第2集】", "【EP01】—【EP02】", "S1E1-E3+4+5"]) {
      for (const count of [2, 4, 5]) {
        const nodes = Array.from({ length: count }, (_, index) => ({ title: index ? "S1E" + (index + 2) : title }));
        api.getVideoPartListNodes = () => nodes;
        api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: count, partNo: 1, title });
        api.getLongVideoEpisodeModeDecision = () => false;
        assert.equal(api.getCurrentCollectionPartContext(), null, title);
        assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), false, title);
      }
    }
  });

  test(label + ": partial range endpoints block automatic marking even with a safe long-video guess", () => {
    const { api } = setup(source);
    runInSandbox(extractFunction(source, "parseLongVideoPartTitle"), api);
    api.getLongVideoEpisodeModeDecision = () => true;
    api.state.longVideoEpisodeGuess = { active: true, episode: { id: 123 }, autoMarkSafe: true };
    for (const title of [
      "S1E1-E3上", "S1E1下-E3", "S1E1 Part 2 - E3", "第一季第1-3集（下）", "第一季1-3上", "第一季1下-3上", "S4 1-3上",
      "S1E1下 / 3上", "S1E1.5 + E3", "S1E1-E3下 / 1080P",
      "S1E1-E3中", "S1E1-E3中篇", "S1E1-E3（中/下）", "S1E1-E3上【中/日双语】",
      "S1E1-E3【中/日双语】（上）", "S1E1-E3【中/日双语】+ E4",
    ]) {
      for (const count of [2, 5]) {
        const nodes = Array.from({ length: count }, (_, index) => ({ title: index ? "S1E" + (index + 3) : title }));
        api.getVideoPartListNodes = () => nodes;
        api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: count, partNo: 1, title });
        assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), false, title);
        assert.equal(api.getCurrentCollectionLayoutContext()?.currentKind, "unmapped", title);
        assert.equal(api.getCurrentCollectionPartContext(), null, title);
      }
    }
  });

  test(label + ": the first upload of a new season cannot inherit or replace an archive binding", () => {
    const { api } = setup(source);
    runInSandbox([
      "getCurrentBinding", "getDirectBindingKeysForCurrentPage", "getBindingKeysForCurrentPage",
      "getCurrentLongVideoPartBindingKey", "parseLongVideoPartTitle", "isExplicitLongVideoPartRange",
      "getCollectionPartBindingKey", "getCollectionPartDirectBindingSubjectId", "normalizeBindings",
    ].map(name => extractFunction(source, name)).join("\n"), api);
    let bindings;
    Object.assign(api, {
      STORAGE: { bindings: "bindings" }, readJsonValue: key => key === "bindings" ? bindings : {},
      normalizeBindingSubjects: data => data, normalizeCollectionMappings: data => data,
      getLongVideoEpisodeModeDecision: () => false, getCurrentLongVideoRangeGroupKey: () => "",
      getOfficialBangumiSectionBindingKeys: () => [], getOfficialBangumiBaseBindingKeys: () => [],
      getStableBiliSubjectKey: () => "BVTEST", getTitleBindingKey: () => "title:123|example",
      location: { pathname: "/video/BVTEST" }, canReuseOfficialDirectBinding: () => true,
      migrateCurrentBindingKeys: () => {}, isOfficialBangumiPage: () => false,
    });
    for (const titles of [
      ["S1", "S2"], ["第一季", "第二季"], ["S1E1", "S2E1"], ["1x1", "2x1"],
      ["S1E1", "S1E2", "S1E3", "S2E1"], ["1x1", "1x2", "1x3", "2x1"],
      ["S3 1-12", "S4E1"], ["S3 1-12", "Season IV EP1"], ["S3", "4th Season EP1"],
      ["S3", "Ｆｏｕｒｔｈ Ｓｅａｓｏｎ ＥＰ１"], ["S3", "シーズン4 第1話"], ["S3", "第4期第1话"],
      ["4x1", "4x2"], ["Season Four EP1", "Season IV EP2"],
    ]) {
      const nodes = titles.map(title => ({ title }));
      const partNo = titles.length, title = titles.at(-1), key = "bili:BVTEST:p" + partNo;
      api.getVideoPartListNodes = () => nodes;
      api.getCurrentVideoPartContext = () => ({
        bvid: "BVTEST", partCount: nodes.length, partNo, title, ...api.parseLongVideoPartTitle(title),
      });
      bindings = { BVTEST: 100, "/video/BVTEST": 100, "title:123|example": 100 };
      assert.equal(api.getCurrentBinding(), null, title);
      assert.deepEqual(Array.from(api.getBindingKeysForCurrentPage()), [key], title);
      bindings[key] = 200;
      assert.equal(api.getCurrentBinding(), 200, title);
      nodes.push({ title: "S2E2" });
      assert.equal(api.getCurrentBinding(), 200, title);
      assert.equal(bindings.BVTEST, 100);
    }
  });

  test(label + ": a single explicit fragment cannot satisfy whole-episode progress in a short list", async () => {
    const { api } = setup(source);
    for (const title of ["第2集上", "EP2-B", "S4E2 上半", "4x2 Part 1", "Season IV EP2 第2段",
      "シーズン4 第2話（下半）", "４ｔｈ Ｓｅａｓｏｎ ＥＰ２ Ｐｔ．１"]) {
      const nodes = [{ title: "第1集" }, { title }];
      api.getVideoPartListNodes = () => nodes;
      api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: 2, partNo: 2, title });
      assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), false, title);
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false, title);
      assert.equal(api.getCurrentCollectionLayoutContext()?.currentKind, "unmapped", title);
      api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: 2, partNo: 1, title: nodes[0].title });
      assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), true, "the preceding whole episode is unaffected");
    }
  });

  test(label + ": short split and EP0 uploads cannot inherit an archive binding or mark the whole episode", async () => {
    const { api } = setup(source);
    Object.assign(api.state, { subjectId: 200, bindings: { BVTEST: 200 } });
    const names = ["getDirectBindingKeysForCurrentPage", "getBindingKeysForCurrentPage"];
    runInSandbox(names.map(name => extractFunction(source, name)).join("\n"), api);
    Object.assign(api, {
      getCurrentLongVideoPartBindingKey: () => "", getOfficialBangumiSectionBindingKeys: () => [],
      getOfficialBangumiBaseBindingKeys: () => [], getStableBiliSubjectKey: () => "BVTEST",
      location: { pathname: "/video/BVTEST" }, getTitleBindingKey: () => "title:sample",
    });
    for (const [titles, split] of [
      [["第1集上", "第1集下"], true],
      [["EP1-A", "EP1-B", "EP2-A"], true],
      [["1.1", "1.2"], true],
      [["S4E1.1", "S4E1.2", "S4E1.3", "S4E1.4"], true],
      [["4.1.1", "4.1.2"], true],
      [["0", "1"], true],
      [["EP00", "EP01", "EP02"], true],
      [["第零集", "第一集"], true],
      [["S1E0", "S1E1", "S1E2"], true],
      [["0", "2", "3"], false],
      [["EP01", "EP02", "EP03", "EP04"], false],
      [["01", "02", "03"], false],
      [["第1集", "第2集"], false],
      [["1.5", "2.5"], false],
      [["上篇", "下篇"], false],
    ]) {
      const nodes = titles.map(title => ({ title }));
      api.getVideoPartListNodes = () => nodes;
      for (let partNo = 1; partNo <= nodes.length; partNo++) {
        api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: nodes.length, partNo, title: titles[partNo - 1] });
        const detail = titles.join(", ") + " P" + partNo;
        assert.equal(api.getCurrentCollectionPartContext(), null, detail);
        assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), !split, detail);
        assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), !split, detail);
        const keys = Array.from(api.getBindingKeysForCurrentPage());
        if (split) assert.deepEqual(keys, ["bili:BVTEST:p" + partNo], detail);
        else assert.ok(keys.includes("BVTEST"), detail);
      }
    }
  });

  test(`${label}: one explicit logical episode split across several P never falls back to whole-video auto progress`, async () => {
    const { api, progress } = setup(source);
    const nodes = ["S4E1.1", "S4E1.2", "S4E1.3", "S4E1.4"].map((title) => ({ title }));
    api.getVideoPartListNodes = () => nodes;
    api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: nodes.length, partNo: 2, title: nodes[1].title });
    api.isActiveVideoPartNode = (node) => node === nodes[1];
    assert.equal(api.getCurrentCollectionPartContext(), null, "a single logical episode cannot establish a mapping");
    assert.equal(api.getCurrentCollectionLayoutContext().currentKind, "episode");
    assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), false);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    assert.deepEqual(progress, {});
  });

  test(`${label}: season.episode.fragment flows from the P list through prequel inference into a reserved mapping`, async () => {
    const { api } = setup(source);
    const context = api.getCurrentCollectionPartContext();
    assert.equal(context.seasonNo, 4);
    assert.equal(context.episodeNo, 14);
    assert.equal(context.fragmentIndex, 2);
    assert.equal(context.segmentCount, 2);
    assert.equal(api.getCollectionInferenceSourceCount(context), 15);
    const proposal = await api.buildCollectionRangeBindingProposal(200);
    assert.equal(proposal.startConfirmed, true);
    assert.equal(proposal.rule.sourceStart, 12);
    assert.equal(proposal.rule.sourceEnd, 19);
    assert.equal(api.getCollectionBindingStartOptions(context).find((option) => option.sourceStart === 12).partNo, 27);
    assert.equal(api.getCollectionMappedEpisodeNo(context, proposal.rule), 3);
    api.putCollectionMappingRule(api.state.collectionMappings, proposal.rule);
    assert.equal(api.getCollectionMappingRule().subjectId, 200);
  });

  test(`${label}: equivalent explicit season notations and mixed labels share one inference and mapping`, async () => {
    const formats = [
      (episode, fragment) => `S4-${episode}.${fragment}`,
      (episode, fragment) => `4x${episode} Part ${fragment}`,
      (episode, fragment) => `第4期第${episode}集${fragment === 1 ? "上半" : "下半"}`,
      (episode, fragment) => `Season IV Episode ${episode} Part ${fragment}`,
      (episode, fragment) => `Fourth Season EP${episode} 第${fragment}段`,
      (episode, fragment) => episode % 2 ? `4.${episode}.${fragment}` : `S4E${episode}.${fragment}`,
    ];
    for (const format of formats) {
      const { api } = setup(source, format);
      const proposal = await api.buildCollectionRangeBindingProposal(200);
      assert.ok(proposal?.startConfirmed, format(14, 2));
      assert.equal(proposal.rule.sourceStart, 12);
      assert.equal(proposal.rule.sourceEnd, 19);
      assert.equal(api.getCollectionMappedEpisodeNo(proposal.context, proposal.rule), 3);
      assert.equal(api.getCollectionBindingStartOptions(proposal.context).length, 15);
    }
  });

  test(`${label}: an unrecognized middle fragment cannot disappear from watched-completion checks`, async () => {
    const { api, append, move } = setup(source);
    const proposal = await api.buildCollectionRangeBindingProposal(200);
    api.putCollectionMappingRule(api.state.collectionMappings, proposal.rule);
    append("S4E16 上篇");
    append("S4E16 中篇");
    append("S4E16 下篇");
    move(35);
    assert.equal(api.getCurrentCollectionPartContext().fragmentSequenceValid, false);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    move(37);
    assert.equal(api.getCurrentCollectionPartContext().fragmentSequenceValid, false);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
  });

  test(`${label}: repairing an invalid middle fragment cannot reuse its former last-fragment watch as the middle`, async () => {
    const { api, append, move } = setup(source);
    const proposal = await api.buildCollectionRangeBindingProposal(200);
    api.putCollectionMappingRule(api.state.collectionMappings, proposal.rule);
    append("S4E16 上篇"); append("S4E16 中篇"); append("S4E16 下篇");
    move(35);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    move(37);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    const nodes = api.getVideoPartListNodes();
    nodes[35].title = "S4E16 第2段";
    nodes[36].title = "S4E16 第3段";
    assert.equal(api.getCurrentCollectionPartContext().fragmentSequenceValid, true);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false, "watching only the repaired last fragment must not complete the unseen middle");
    move(35);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    move(36);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true);
  });

  for (const [format, titles, last] of [
    ["bracketed", ["S1E1【A】相遇", "S1E1【B】重逢", "S1E2[A]启程", "S1E2(B)途中", "S1E3【A】归来"], "S1E3【B】归来"],
    ["spaced", ["S1E1 A 相遇", "S1E1 B 相遇", "S1E2 A 归来", "S1E2 B 归来", "S1E3 A 重生"], "S1E3 B 重生"],
    ["mixed", ["S1E1 A 相遇", "S1E1 B 相遇", "S1E2 A 归来", "S1E2 B 归来", "S1E3 A Reunion"], "S1E3 B 重生"],
    ["translated", ["S1E1 A Start", "S1E1 B 相遇", "S1E2 A 归来", "S1E2 B Return", "S1E3 A 重生"], "S1E3 B Reunion"],
    ["paired English", ["S1E1 A Start", "S1E1 B Journey", "S1E2 A Return", "S1E2 B Return", "S1E3 A Reunion"], "S1E3 B Reunion"],
  ]) test(label + ": " + format + " A/B pairs complete independently and a lone A stays pending", async () => {
    const { api, progress } = setup(source);
    const nodes = titles.map((title) => ({ title }));
    let partNo = 1;
    api.getVideoPartListNodes = () => nodes;
    api.isActiveVideoPartNode = (node) => node === nodes[partNo - 1];
    api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: nodes.length, partNo, title: nodes[partNo - 1].title });
    const rule = api.putCollectionMappingRule(api.state.collectionMappings, {
      seasonKey: "season:1", sourceStart: 1, sourceEnd: 4, targetStart: 1, subjectId: 200, segmentCount: 2,
    });
    for (; partNo <= 5; partNo += 1) {
      const context = api.getCurrentCollectionPartContext();
      assert.equal(context.fragmentSequenceValid, true, context.title);
      assert.equal(context.segmentCount, 2, context.title);
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), partNo % 2 === 0, context.title);
    }
    partNo = 5;
    const third = api.getCurrentCollectionPartContext();
    const key = api.getCollectionSegmentProgressKey(third, rule);
    assert.deepEqual([...progress[key].completed], [1]);
    assert.equal(api.getCollectionSegmentCount({ ...third, segmentCount: 1 }, rule), 2,
      "a partial live count cannot erase the declared split");
    nodes.push({ title: last }, { title: format === "bracketed" ? "S1E4 A New World" : "S1E4 New World" });
    partNo = 6;
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true);
    await api.clearCurrentCollectionSegmentProgress(key);
    assert.equal(progress[key], undefined);
    partNo = 7;
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true, "a whole episode remains whole");
  });

  test(label + ": a seasonless first half stays incomplete until the second half is watched", async () => {
    for (const [first, second] of [["第3集上", "第3集下"], ["第3集上半", "第3集下半"], ["EP03-A", "EP03-B"], ["EP3【A】归来", "EP3【B】归来"], ["EP3 A 归来", "EP3 B 归来"]]) {
      const { api } = setup(source);
      const nodes = ["第1集上", "第1集下", "第2集上", "第2集下", first].map((title) => ({ title }));
      let partNo = 5;
      api.getVideoPartListNodes = () => nodes;
      api.isActiveVideoPartNode = (node) => node === nodes[partNo - 1];
      api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: nodes.length, partNo, title: nodes[partNo - 1].title });
      api.putCollectionMappingRule(api.state.collectionMappings, {
        seasonKey: "default", sourceStart: 1, sourceEnd: 3, targetStart: 1, subjectId: 200, segmentCount: 2,
      });
      assert.equal(api.getCurrentCollectionPartContext().segmentCount, 2, first);
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
      nodes.push({ title: second });
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false, "uploading alone cannot complete an episode");
      partNo = 6;
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true);
    }
  });

  test(label + ": a cancelled auto-watch cannot save a fragment after waiting for the storage lock", async () => {
    const { api, progress } = setup(source);
    const proposal = await api.buildCollectionRangeBindingProposal(200);
    api.putCollectionMappingRule(api.state.collectionMappings, proposal.rule);
    const gate = Promise.withResolvers();
    let active = true;
    api.updateStoredCollectionSegmentProgress = async mutate => { await gate.promise; return mutate(progress); };
    const recording = api.recordCurrentCollectionSegmentProgressIfNeeded(() => active);
    active = false;
    gate.resolve();
    assert.equal(await recording, false);
    assert.deepEqual(progress, {});
  });

  test(label + ": a pending second half cannot turn the first half into a whole episode", async () => {
    for (const placeholder of [false, true]) {
      const { api, progress } = setup(source);
      const nodes = ["1.1", "1.2", "2.1", "2.2", "3.1"].map(title => ({ title }));
      if (placeholder) nodes.push({ title: "" });
      let partNo = 5;
      api.getVideoPartListNodes = () => nodes;
      api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: 6, partNo, title: nodes[partNo - 1].title });
      api.putCollectionMappingRule(api.state.collectionMappings, {
        seasonKey: "default", sourceStart: 1, sourceEnd: 3, targetStart: 1, subjectId: 200, segmentCount: 2,
      });
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
      assert.deepEqual(Array.from(Object.values(progress)[0].completed), [1], "record only the watched fragment");
      nodes[5] = { title: "3.2" };
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
      partNo = 6;
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true);
      nodes[5] = { title: "4.1" };
      partNo = 5;
      assert.equal(api.getCurrentCollectionPartContext().segmentCount, 1, "a following episode closes a lone .1");
      nodes.pop();
      api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: 5, partNo, title: "3.1" });
      assert.equal(api.getCurrentCollectionPartContext().segmentCount, 1, "an actual final .1 keeps its existing meaning");
    }
  });

  test(label + ": a loading label or duration alone cannot close an unfinished split", async () => {
    const { api, progress } = setup(source);
    runInSandbox(extractFunction(source, "getVideoPartNodeTitle"), api);
    const nodes = ["1.1", "1.2", "2.1", "2.2", "", "3.1"].map(textContent => ({ textContent }));
    let partNo = 3;
    api.getVideoPartListNodes = () => nodes;
    api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: 6, partNo, title: nodes[partNo - 1].textContent });
    api.putCollectionMappingRule(api.state.collectionMappings, {
      seasonKey: "default", sourceStart: 1, sourceEnd: 3, targetStart: 1, subjectId: 200, segmentCount: 2,
    });
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    partNo = 4;
    for (const title of ["加载中…", "載入中...", "Loading...", "加载中…11:52", "…", "11:52", "01:02:03", ""]) {
      nodes[4].textContent = title;
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false, title);
      assert.deepEqual(Array.from(Object.values(progress)[0].completed), [1, 2]);
    }
    nodes[4].textContent = "2.3 11:52";
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false, "the third part is still unwatched");
    partNo = 5;
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true);
    assert.deepEqual(Array.from(Object.values(progress)[0].completed), [1, 2, 3]);
  });

  test(label + ": a partial menu cannot confirm the last split even when the saved count is reached", async () => {
    for (const count of [2, 3]) for (const next of ["2.3", "3.1"]) {
      const { api, progress } = setup(source);
      const nodes = ["1.1", "1.2", "2.1", "2.2"].map(title => ({ title }));
      let partNo = 1;
      api.getVideoPartListNodes = () => nodes;
      api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: 6, partNo, title: nodes[partNo - 1].title });
      api.putCollectionMappingRule(api.state.collectionMappings, {
        seasonKey: "default", sourceStart: 1, sourceEnd: 3, targetStart: 1, subjectId: 200, segmentCount: count,
      });
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
      partNo = 2;
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true, "episode 1 has a known end");
      for (partNo of [3, 4]) assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
      const context = api.getCurrentCollectionPartContext();
      const key = api.getCollectionSegmentProgressKey(context, api.getCollectionMappingRule(context));
      assert.deepEqual(Array.from(progress[key].completed), [1, 2]);
      nodes.push({ title: next });
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), next === "3.1");
      if (next === "2.3") {
        partNo = 5;
        assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false, "a fourth fragment is still possible");
        assert.deepEqual(Array.from(progress[key].completed), [1, 2, 3]);
        nodes.push({ title: "3.1" });
        assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true, "all three fragments are confirmed");
        nodes[5].title = "2.4";
        assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
        partNo = 6;
        assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true, "the menu ends at the fourth fragment");
      }
    }
  });

  test(label + ": closing a split must survive a menu change during storage and before a write or retry", async () => {
    const { api, progress } = setup(source);
    const nodes = ["1.1", "1.2", "2.1", "2.2", "3.1"].map(title => ({ title }));
    let partNo = 3;
    api.getVideoPartListNodes = () => nodes;
    api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: 6, partNo, title: nodes[partNo - 1].title });
    api.putCollectionMappingRule(api.state.collectionMappings, {
      seasonKey: "default", sourceStart: 1, sourceEnd: 3, targetStart: 1, subjectId: 200, segmentCount: 2,
    });
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    partNo = 4;
    const update = api.updateStoredCollectionSegmentProgress;
    api.updateStoredCollectionSegmentProgress = async mutate => {
      await update(mutate);
      nodes.pop();
    };
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false, "the following row disappeared during storage");
    assert.deepEqual(Array.from(Object.values(progress)[0].completed), [1, 2]);
    api.updateStoredCollectionSegmentProgress = update;
    nodes.push({ title: "3.1" });
    const operation = {};
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation), true, "resume without replaying either fragment");
    const canDispatch = () => api.isCurrentCollectionPartAutoMarkEligible(null, operation.isSegmentCurrent);
    assert.equal(canDispatch(), true);
    assert.equal(await operation.revalidateBinding(), true);
    nodes.pop();
    assert.equal(canDispatch(), false);
    assert.equal(await operation.revalidateBinding(), false, "unknown end");
    for (const title of ["2.3", "2.4"]) nodes.push({ title });
    assert.equal(canDispatch(), false);
    assert.equal(await operation.revalidateBinding(), false, "more fragments appeared");
    assert.deepEqual(Array.from(progress[operation.segmentProgressKey].completed), [1, 2]);
  });

  test(label + ": a lone .1 loses whole-episode status when another fragment loads during the binding check", async () => {
    const { api, progress } = setup(source);
    const nodes = ["1.1", "1.2", "2.1", "3.1", "3.2"].map(title => ({ title }));
    api.getVideoPartListNodes = () => nodes;
    api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: 6, partNo: 3, title: "2.1" });
    api.putCollectionMappingRule(api.state.collectionMappings, {
      seasonKey: "default", sourceStart: 1, sourceEnd: 3, targetStart: 1, subjectId: 200, segmentCount: 2,
    });
    const operation = {};
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation), true, "the next row belongs to episode 3");
    assert.equal(operation.segmentProgressKey, undefined, "a whole episode owns no fragment history");
    const gate = Promise.withResolvers();
    api.withBindingsLock = work => gate.promise.then(work);
    const pending = api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, {});
    nodes.splice(3, 0, { title: "2.2" });
    gate.resolve();
    assert.equal(await pending, false, "the initial mapping check waited for the lock");
    assert.equal(api.isCurrentCollectionPartAutoMarkEligible(null, operation.isSegmentCurrent), false);
    assert.equal(await operation.revalidateBinding(), false, "the stale whole-episode claim cannot be retried");
    assert.deepEqual(Array.from(Object.values(progress)[0].completed), [1]);
  });

  test(label + ": a longer split found under the lock keeps the watched prefix but cannot mark it complete", async () => {
    const { api, progress } = setup(source);
    const nodes = ["1.1", "1.2", "2.1", "2.2"].map(title => ({ title }));
    let partNo = 3;
    api.getVideoPartListNodes = () => nodes;
    api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: 6, partNo, title: nodes[partNo - 1].title });
    api.putCollectionMappingRule(api.state.collectionMappings, {
      seasonKey: "default", sourceStart: 1, sourceEnd: 3, targetStart: 1, subjectId: 200, segmentCount: 2,
    });
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    partNo = 4;
    const gate = Promise.withResolvers();
    api.updateStoredCollectionSegmentProgress = async mutate => { await gate.promise; return mutate(progress); };
    const pending = api.recordCurrentCollectionSegmentProgressIfNeeded();
    nodes.push({ title: "2.3" }, { title: "3.1" });
    gate.resolve();
    assert.equal(await pending, false);
    assert.deepEqual(Array.from(Object.values(progress)[0].completed), [1, 2], "the second fragment keeps its identity");
    partNo = 5;
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true);
  });

  test(label + ": a newly confirmed shorter split retains the last watch across a storage wait", async () => {
    for (const phase of ["before", "after", "missing-first", "whole", "replaced", "removed", "corrected"]) {
      const { api, progress } = setup(source);
      const lone = phase === "whole" || phase === "corrected";
      const titles = lone ? ["1.1", "1.2", "1.3", "2.1"] : ["1.1", "1.2", "2.1", "2.2"];
      const nodes = titles.map(title => ({ title }));
      if (phase === "removed") nodes.push({ title: "2.3" });
      let partNo = 3;
      api.getVideoPartListNodes = () => nodes;
      api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: 6, partNo, title: nodes[partNo - 1].title });
      api.putCollectionMappingRule(api.state.collectionMappings, {
        seasonKey: "default", sourceStart: 1, sourceEnd: 3, targetStart: 1, subjectId: 200, segmentCount: 3,
      });
      if (!lone && phase !== "missing-first") {
        assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
      }
      partNo = 4;
      assert.equal(api.getCurrentCollectionPartContext().pendingSplit, true);
      const operation = {};
      const gate = Promise.withResolvers();
      api.updateStoredCollectionSegmentProgress = async mutate => {
        if (phase === "after") mutate(progress);
        await gate.promise;
        if (phase !== "after") mutate(progress);
        if (phase === "corrected") nodes[4].title = "2.2";
      };
      const pending = api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation);
      if (phase === "replaced") nodes[3].title = "3.1";
      else nodes.splice(4, 1, { title: "3.1" }, { title: "3.2" });
      gate.resolve();
      assert.equal(await pending, ["before", "after", "whole"].includes(phase), phase);
      if (phase === "corrected") {
        assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
        assert.deepEqual(Array.from(Object.values(progress)[0]?.completed || []), [1], "no phantom first fragment");
      } else if (phase === "replaced" || phase === "removed" || phase === "missing-first") {
        assert.deepEqual(Array.from(Object.values(progress)[0].completed), phase === "missing-first" ? [2] : [1]);
      } else {
        assert.equal(await operation.revalidateBinding(), true);
        if (phase === "whole") assert.deepEqual(progress, {});
        else assert.deepEqual(Array.from(progress[operation.segmentProgressKey].completed), [1, 2]);
        nodes[4].title = phase === "whole" ? "2.2" : "2.3";
        assert.equal(await operation.revalidateBinding(), false, "a later correction invalidates dispatch");
      }
    }
  });

  test(label + ": a late next episode after an extra closes a shorter split during storage", async () => {
    for (const phase of ["before", "after"]) for (const extras of [["SP"], ["番外篇"], ["ED", "SP"]]) {
      const { api, progress } = setup(source);
      const nodes = ["1.1", "1.2", "1.3", "2.1", "2.2"].map(title => ({ title }));
      let partNo = 4;
      api.getVideoPartListNodes = () => nodes;
      api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: 6 + extras.length, partNo, title: nodes[partNo - 1].title });
      api.putCollectionMappingRule(api.state.collectionMappings, {
        seasonKey: "default", sourceStart: 1, sourceEnd: 3, targetStart: 1, subjectId: 200, segmentCount: 3,
      });
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
      partNo = 5;
      const gate = Promise.withResolvers();
      api.updateStoredCollectionSegmentProgress = async mutate => {
        if (phase === "after") mutate(progress);
        await gate.promise;
        if (phase === "before") mutate(progress);
      };
      const operation = {};
      const pending = api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation);
      nodes.push(...extras.concat("3.1").map(title => ({ title })));
      gate.resolve();
      const marked = await pending;
      assert.deepEqual(Array.from(Object.values(progress)[0].completed), [1, 2], phase);
      assert.equal(marked, true, phase);
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), marked, "same result as a fresh sample");
      assert.equal(await operation.revalidateBinding(), true);
      for (const title of ["加载中", "2.3", "2.4", "3.2"]) {
        nodes[5].title = title;
        assert.equal(await operation.revalidateBinding(), false, "unconfirmed boundary: " + title);
      }
    }
  });

  test(label + ": an unfinished seasonless tail respects earlier splits until the next episode arrives", async () => {
    for (const format of [(ep, part) => "第" + ep + "集第" + part + "段", (ep, part) => ep + "." + part]) {
      const { api } = setup(source);
      const nodes = [1, 2, 3].map(part => ({ title: format(1, part) }));
      const append = (ep, part) => nodes.push({ title: format(ep, part) });
      let partNo = 4;
      api.getVideoPartListNodes = () => nodes;
      api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: nodes.length, partNo, title: nodes[partNo - 1].title });
      api.putCollectionMappingRule(api.state.collectionMappings, {
        seasonKey: "default", sourceStart: 1, sourceEnd: 4, targetStart: 1, subjectId: 200, segmentCount: 3,
      });
      append(2, 1);
      append(2, 2);
      for (partNo of [4, 5]) {
        const context = api.getCurrentCollectionPartContext();
        assert.equal(context.segmentCount, 3, context.title);
        assert.equal(api.getCollectionInferenceSourceCount(context), 0);
        assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
      }
      append(3, 1);
      assert.equal(api.getCurrentCollectionPartContext().segmentCount, 2);
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true);
      append(3, 2);
      partNo = 6;
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
      partNo = 7;
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
      append(3, 3);
      partNo = 8;
      assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true);
    }
  });

  test(`${label}: a later episode inherits the mapping and waits for its declared second fragment`, async () => {
    const { api, append } = setup(source);
    const proposal = await api.buildCollectionRangeBindingProposal(200);
    api.putCollectionMappingRule(api.state.collectionMappings, proposal.rule);
    append("4.16.1");
    const firstHalf = api.getCurrentCollectionPartContext();
    assert.equal(firstHalf.segmentCount, 2, "an explicitly split season cannot complete on its first uploaded fragment");
    assert.equal(api.getCollectionMappedEpisodeNo(firstHalf), 5);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    append("4.16.2");
    assert.equal(api.getCollectionMappedEpisodeNo(api.getCurrentCollectionPartContext()), 5);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true);
  });

  test(`${label}: three-fragment history keeps an unfinished future episode pending until its third fragment`, async () => {
    const { api, append } = setup(source, undefined, 3);
    const proposal = await api.buildCollectionRangeBindingProposal(200);
    assert.equal(proposal.rule.segmentCount, 3);
    api.putCollectionMappingRule(api.state.collectionMappings, proposal.rule);

    append("4.16.1");
    let context = api.getCurrentCollectionPartContext();
    assert.equal(context.segmentCount, 3, "an unfinished tail must retain the known three-fragment minimum");
    assert.equal(api.getCollectionInferenceSourceCount(context), 0, "a partial tail must not be counted as a complete uploaded episode");
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);

    append("4.16.2");
    context = api.getCurrentCollectionPartContext();
    assert.equal(context.segmentCount, 3, "seeing two uploaded fragments does not prove the third is absent");
    assert.equal(api.getCollectionInferenceSourceCount(context), 0);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false, "the reserved mapping must not complete before fragment 3");

    append("4.16.3");
    context = api.getCurrentCollectionPartContext();
    assert.equal(context.segmentCount, 3);
    assert.equal(api.getCollectionInferenceSourceCount(context), 16);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true);
  });

  test(`${label}: the next logical episode closes a shorter two-fragment episode without weakening the new tail`, async () => {
    const { api, append, move } = setup(source, undefined, 3);
    const proposal = await api.buildCollectionRangeBindingProposal(200);
    api.putCollectionMappingRule(api.state.collectionMappings, proposal.rule);

    append("4.16.1");
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);
    append("4.16.2");
    const shorterEpisodeLastPart = api.getCurrentCollectionPartContext().partNo;
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false, "the two-fragment tail is still unconfirmed");

    append("4.17.1");
    assert.equal(api.getCurrentCollectionPartContext().segmentCount, 3, "the new tail still waits for its possible later fragments");
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), false);

    move(shorterEpisodeLastPart);
    const closedEpisode = api.getCurrentCollectionPartContext();
    assert.equal(closedEpisode.episodeNo, 16);
    assert.equal(closedEpisode.fragmentIndex, 2);
    assert.equal(closedEpisode.segmentCount, 2, "a following episode establishes the previous episode's actual shorter length");
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true, "variable fragment counts must not permanently block completed shorter episodes");
  });

  test(`${label}: an explicit whole-episode title does not inherit the historical split count`, async () => {
    const { api, append } = setup(source, undefined, 3);
    const proposal = await api.buildCollectionRangeBindingProposal(200);
    api.putCollectionMappingRule(api.state.collectionMappings, proposal.rule);
    append("S4E16");
    const context = api.getCurrentCollectionPartContext();
    assert.equal(context.episodeNo, 16);
    assert.equal(context.segmentCount, 1);
    assert.equal(api.getCollectionInferenceSourceCount(context), 16);
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(), true);
  });


  test(`${label}: a missing first fragment still opens the manual first-P editor`, async () => {
    const { api } = setup(source);
    const nodes = Array.from({ length: 15 }, (_, index) => ({ title: `S4E${index + 1}${index === 13 ? ".2" : ""}` }));
    api.getVideoPartListNodes = () => nodes;
    api.getCurrentVideoPartContext = () => ({ bvid: "BVTEST", partCount: nodes.length, partNo: 14, title: nodes[13].title });
    api.isActiveVideoPartNode = (node) => node === nodes[13];
    const draft = await api.buildCollectionRangeBindingProposal(200);
    assert.equal(draft.startConfirmed, false);
    assert.equal(api.getCollectionBindingStartOptions(draft.context).some((option) => option.sourceStart === 14), false);
    const revised = api.reviseCollectionRangeBindingProposal(draft, 12);
    assert.equal(revised.rule.sourceStart, 12);
    assert.equal(revised.rule.sourceEnd, 19);
    assert.equal(revised.context.partNo, 14);
    assert.equal(revised.startConfirmed, true);
  });

  test(`${label}: a date inside an array cannot confirm the first P automatically`, async () => {
    const { api } = setup(source);
    const request = api.bgmRequestPagedData;
    api.bgmRequestPagedData = async (path) => {
      const page = await request(path);
      if (path === "/v0/episodes?subject_id=200&type=0") page.data[0].airdate = [page.data[0].airdate];
      return page;
    };
    const draft = await api.buildCollectionRangeBindingProposal(200);
    assert.equal(draft.startConfirmed, false);
    assert.equal(draft.rule.sourceStart, 14);
    const revised = api.reviseCollectionRangeBindingProposal(draft, 12);
    assert.equal(revised.startConfirmed, true);
    assert.equal(revised.rule.sourceStart, 12);
  });

  test(`${label}: missing relation evidence keeps the first-P selector and the complete target range`, async () => {
    const { api } = setup(source);
    api.bgmRequest = async () => { throw new Error("offline"); };
    api.bgmRequestPagedData = api.bgmRequest;
    const draft = await api.buildCollectionRangeBindingProposal(200);
    assert.equal(draft.startConfirmed, false);
    const revised = api.reviseCollectionRangeBindingProposal(draft, 12);
    assert.equal(revised.rule.sourceStart, 12);
    assert.equal(revised.rule.sourceEnd, 19);
    assert.equal(revised.context.partNo, 32);
    assert.equal(revised.context.fragmentIndex, 2);
  });
}
