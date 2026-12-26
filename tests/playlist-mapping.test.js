"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, extractConstants, runInSandbox } = require("./_source");

const bvid = "BVPLAYLIST";
const labels = ["38上", "38下", "39上", "39下", "幕后花絮", "40（补档）", "第1话", "第2话", "第3话预告"];
function range(first, last, subjectId, targetStart = 1, segmentCount = 1) {
  return {
    bvid, id: `playlist:${first}-${last}`, seasonKey: "playlist", sourceStart: first,
    sourceEnd: first + (last - first + 1) / segmentCount - 1,
    targetStart, subjectId, segmentCount, autoProgress: true, targetEpisodeZero: false,
    partTitles: labels.slice(first - 1, last),
  };
}

function fixture(source) {
  const titles = [...labels];
  const storage = { mappings: {}, bindings: { [bvid]: 999 }, progress: {} };
  let active = 1;
  const api = {
    ...extractConstants(source, ["MAX_COLLECTION_SEGMENTS", "MIN_COLLECTION_PARSED_PARTS",
      "NON_MAIN_EPISODE_PATTERN", "NON_MAIN_KEYWORD_PATTERN",
      "COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS", "COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES"]),
    COLLECTION_PART_ROWS_CACHE_MS: 0, STORAGE: { token: "token", bindings: "bindings", collectionMappings: "mappings", collectionSegmentProgress: "progress" },
    state: { accountId: 31, accountVersion: 1, token: "first", routeSelectionKey: "/VIDEO/" + bvid, collectionMappings: {} },
    readValueFresh: async () => api.state.token,
    readJsonValue: key => structuredClone(storage[key]), readJsonValueFresh: async key => structuredClone(storage[key]),
    normalizeBindingSubjects: () => ({}), getBvIdFromUrl: () => bvid,
    getPageInitialState: () => ({}), getPageTitle: () => "第三季及第四季合集", getCurrentPartNoFromUrl: () => active,
    getVideoPartListNodes: () => titles.map(textContent => ({ textContent })),
    isActiveVideoPartNode: () => false, getCurrentLongVideoPartBindingKey: () => "",
    isAutoWatchPageAllowed: async () => true, withBindingsLock: callback => callback(),
    isAutoWatchLongVideoContextCurrent: async () => true,
    getNormalEpisodes: () => [1, 2, 3].map(sort => ({ sort, id: 10 + sort, type: 0 })),
    updateStoredCollectionSegmentProgress: async (callback, valid) => {
      if (await valid()) callback(storage.progress);
    },
  };
  const names = [
    "normalizeTitleText", "isNonMainEpisodeTitle", "stripTrailingDurationText", "parseChineseNumber",
    "parseCollectionFragment", "normalizeEpisodeSeparators", "isSeasonMarker", "hasMultipleEpisodeLabels",
    "parseCollectionPartTitle", "parseBareCollectionEpisodeTitle", "parseLongVideoPartTitle", "getCollectionPartRows",
    "getVideoPartNodeTitle", "getCurrentVideoPartContext", "getArchivePartCount", "getLongVideoPartCacheKey",
    "normalizeCollectionMappings", "normalizeCollectionMappingRule", "sameCollectionMappingRule",
    "validateCollectionRangeBindingWrite", "putCollectionMappingRule", "removeCollectionMappingRule",
    "getPlaylistRangeAt", "getPlaylistRangeRows", "getCurrentCollectionLayoutContext", "getCurrentCollectionPartContext",
    "renderCollectionMappingHint", "aiPlaylistRangeAt", "escapeHtml",
    "isPlaylistTargetCurrent", "getEpisodeSortValue", "getCurrentNormalEpisode",
    "getCollectionMappingRules", "getCollectionMappingResolution", "getCollectionMappingRule", "getCollectionMappedEpisodeNo",
    "normalizeBindings", "getDirectBindingKeysForCurrentPage", "getCurrentBinding", "isCurrentOrdinaryEpisodeCollection",
    "detectCurrentEpisodeNo", "formatCollectionSourceRange", "buildCollectionRangeBindingProposal",
    "isCurrentCollectionPartAutoMarkEligible", "getCollectionSegmentProgressKey", "getCollectionSegmentCount",
    "normalizeCollectionSegmentProgress", "recordCurrentCollectionSegmentProgressIfNeeded",
  ];
  runInSandbox(names.map(name => extractFunction(source, name, { async: source.includes(`  async function ${name}(`) })).join("\n"), api);
  const write = rule => {
    api.validateCollectionRangeBindingWrite(storage.mappings, { rule }, storage.bindings);
    return api.putCollectionMappingRule(storage.mappings, rule);
  };
  write(range(1, 4, 101, 1, 2));
  write(range(6, 6, 101, 3));
  write(range(7, 8, 202));
  function select(p) {
    active = p;
    api.state.subjectId = api.getCurrentBinding();
    api.state.currentEpisodeNo = api.detectCurrentEpisodeNo(api.getPageTitle());
    return [api.state.subjectId, api.state.currentEpisodeNo, api.isCurrentCollectionPartAutoMarkEligible()];
  }
  return { api, titles, storage, select, write };
}

for (const [platform, path] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(path);
  test(platform + ": confirmed playlist positions survive a reload, count fragments and skip unconfirmed rows", async () => {
    const { api, select, titles, storage, write } = fixture(source);
    for (const [p, subject, episode, fragment] of [[1, 101, 1, 1], [2, 101, 1, 2], [3, 101, 2, 1],
      [4, 101, 2, 2], [6, 101, 3, 1], [7, 202, 1, 1], [8, 202, 2, 1]]) {
      assert.deepEqual(select(p), [subject, episode, true]);
      assert.equal(api.state.currentEpisodeNumberSource, "ordinal");
      assert.equal(api.getCurrentCollectionPartContext().fragmentIndex, fragment);
    }
    assert.equal(api.formatCollectionSourceRange(storage.mappings[bvid][0]), "P1–P4");
    assert.equal(api.formatCollectionSourceRange(storage.mappings[bvid][1]), "P6");
    await assert.rejects(api.buildCollectionRangeBindingProposal(202), /解除/);
    assert.equal(api.isCurrentCollectionPartAutoMarkEligible({ active: true, episode: { id: 11 } }), false);
    api.state.currentEpisodeNo = null;
    assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), false);
    titles.push("第3话");
    for (const p of [5, 9, 10]) assert.deepEqual(select(p), [null, null, false]);
    write({ ...range(10, 10, 202, 3), partTitles: ["第3话"] });
    assert.deepEqual(select(10), [202, 3, true]);
  });

  test(platform + ": a confirmed playlist only credits the saved chapter IDs after a reload or progress refresh", async () => {
    const { api, storage, select } = fixture(source);
    const rule = storage.mappings[bvid][0];
    rule.targetEpisodeIds = [11, 12];
    const original = api.getNormalEpisodes();
    api.state.subject = { id: 101 };
    api.state.episodes = original;
    api.getNormalEpisodes = () => api.state.episodes;
    assert.deepEqual(select(3), [101, 2, true]);
    assert.equal(api.getCurrentNormalEpisode(original, true).id, 12);
    assert.equal(api.isCurrentCollectionPartAutoMarkEligible({ active: true, episode: { id: 12 } }), true);
    for (const changed of [
      [{ id: 10, type: 0, sort: 0 }, ...original],
      original.with(1, { ...original[1], id: 999 }),
      original.with(0, { ...original[0], subject_id: 202 }),
      original.slice(0, 1),
    ]) {
      api.state.episodes = changed;
      assert.equal(api.getCurrentNormalEpisode(changed, true), null);
      assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), false);
      assert.equal(api.isCurrentCollectionPartAutoMarkEligible({ active: true, episode: changed[1] }), false);
      assert.match(api.renderCollectionMappingHint(), /章节与绑定时不一致/);
    }
    api.state.episodes = [...original, { id: 14, type: 0, sort: 4 }];
    assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), true, "a new tail does not shift the range");
    assert.equal(api.getCurrentNormalEpisode().id, 12);
    const operation = {};
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation), false);
    rule.targetEpisodeIds[1] = 999;
    assert.equal(await operation.revalidateBinding(), false, "a competing edit cannot inherit the earlier threshold");
    assert.equal(api.sameCollectionMappingRule(rule, { ...rule, targetEpisodeIds: undefined }), false);
  });

  test(platform + ": legacy playlists retain compatible ordinals but stop on a changed numbering base or gaps", () => {
    const { api, storage, select } = fixture(source);
    const episodes = api.getNormalEpisodes();
    const zero = [{ type: 0, id: 10, sort: 0 }, ...episodes];
    assert.deepEqual(select(1), [101, 1, true]);
    for (const changed of [zero, [], episodes.with(1, { id: 12, sort: 3 }), episodes.with(0, { id: 11, sort: null }),
      episodes.with(0, { sort: 1 }), episodes.with(0, { sort: 1, id: 0 })]) {
      api.getNormalEpisodes = () => changed;
      assert.deepEqual(select(1), [101, 1, false]);
    }
    storage.mappings[bvid][0].targetEpisodeZero = true;
    api.getNormalEpisodes = () => zero;
    assert.deepEqual(select(1), [101, 1, true]);
    api.getNormalEpisodes = () => episodes;
    assert.deepEqual(select(1), [101, 1, false]);
  });

  test(platform + ": an offset range remains valid across unrelated edits, incomplete metadata and later uploads", () => {
    const { api, storage, select } = fixture(source);
    const rule = storage.mappings[bvid][1];
    const original = api.getNormalEpisodes().map(ep => ({ ...ep, sort: ep.sort + 37 }));
    api.getNormalEpisodes = () => original;
    assert.deepEqual(select(6), [101, 3, true], "legacy P6 maps to the third row (continuous label 40)");
    rule.targetEpisodeIds = [13];
    for (const episodes of [
      original, original.with(0, { ...original[0], sort: null }),
      original.with(1, { id: 902, type: 0, sort: 38.5 }),
      [...original, { id: 14, type: 0, sort: 41 }, { id: 15, type: 0, sort: 41.5 }],
    ]) {
      api.getNormalEpisodes = () => episodes;
      assert.deepEqual(select(6), [101, 3, true]);
      assert.equal(api.getCurrentNormalEpisode().id, 13);
    }
    for (const episodes of [[], original.slice(1), original.with(2, { type: 0, sort: 40 }),
      original.with(2, { ...original[2], id: 888 }), original.with(2, { ...original[2], subject_id: 202 }),
      [{ id: 10, type: 0, sort: 37 }, ...original]]) {
      api.getNormalEpisodes = () => episodes;
      assert.deepEqual(select(6), [101, 3, false]);
      assert.equal(api.getCurrentNormalEpisode(), null);
    }
  });

  test(platform + ": a separate playlist preserves an existing season P and rechecks direct ownership on retries", async () => {
    const { api, titles, storage, select } = fixture(source);
    select(2);
    titles.splice(0, titles.length, "第三季 第1集", "第三季 第2集", "第3集预告片");
    Object.assign(api, { getCurrentLongVideoRangeGroupKey: () => "", canReuseOfficialDirectBinding: () => true });
    Object.assign(api, extractConstants(source, ["EPISODE_PATTERNS", "EPISODE_NUMBER_SOURCE", "EPISODE_MARKER_SOURCE",
      "EPISODE_RANGE_MARKER_SOURCE", "LABELED_EPISODE_RANGE_SOURCE", "COMMON_RESOLUTIONS"]));
    runInSandbox(["getCurrentLongVideoPartBindingKey", "getQualifiedCollectionPartRows", "getCurrentDirectBindingSubjectId",
      "isAutoWatchDirectBindingCurrent", "detectEpisodeNo", "hasEpisodeRangeMarker", "isPromotionOrClipTitle",
      "isTotalEpisodeCountMatch", "isEpisodeRangeMatch", "isCommonResolutionNumber"]
      .map(name => extractFunction(source, name)).join("\n"), api);
    const key = "bili:" + bvid + ":p2";
    const other = { ...range(1, 1, 202), partTitles: [titles[0]] };
    const covered = { ...range(2, 2, 202), partTitles: ["第三季 第2集（旧源）"] };
    storage.bindings = { [key]: 101, [bvid]: 999 };
    storage.mappings = { [bvid]: [other] };
    Object.assign(api.state, { bindings: { ...storage.bindings }, subjectId: 101, collectionMappings: structuredClone(storage.mappings) });
    const layout = () => api.getCurrentCollectionLayoutContext();
    assert.equal(layout(), null);
    assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), true);
    const operation = {};
    assert.equal(await api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation), true);
    storage.mappings[bvid] = [{ ...other, subjectId: 303 }];
    assert.equal(await operation.revalidateBinding(), true, "another P changed");
    storage.mappings[bvid].push(covered);
    assert.equal(await operation.revalidateBinding(), false, "a fresh but changed title still owns the P");
    storage.mappings[bvid].pop();
    delete storage.bindings[key];
    assert.equal(await operation.revalidateBinding(), false, "a fresh unbind wins over a stale direct key");
    for (const bindings of [{}, { [bvid]: 101 }, { [key]: 101, ["unbound:" + key]: 1 }]) {
      api.state.bindings = bindings;
      assert.equal(layout().currentKind, "unmapped");
      assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), false);
    }
    api.state.bindings = { [key]: 101 };
    for (const label of ["第三季第2集初遇", "第三季第2集上海往事", "S3E2重逢", "第三季 EP.2", "第三季 章节 第2集", "第2集 第三季"]) {
      titles[1] = label;
      assert.equal(layout(), null, label);
      assert.equal(api.isCurrentCollectionPartAutoMarkEligible(), true);
    }
    for (const label of ["第三季 第2集上", "第三季 第2集上篇重逢", "第三季第2集上集", "第三季 EP.2【上】", "第2集上 第三季",
      "第三季 共第2集", "第三季第2集初遇 第1集", "第四季 第2集", "第四季第2集初遇", "加载中…", "第三季 待更新",
      "第三季第2集片段", "第三季第2集预告片", "第三季 第2集 Trailer"]) {
      titles[1] = label;
      assert.equal(layout().currentKind, "unmapped", label);
    }
    titles[1] = "第三季 第2集";
    api.state.collectionMappings[bvid].push(covered);
    assert.equal(layout().currentKind, "unmapped");
    api.state.collectionMappings[bvid].push({ ...covered, id: "overlap", partTitles: [titles[1]] });
    assert.equal(layout().currentKind, "unmapped", "conflicting mappings remain paused");
    api.state.collectionMappings[bvid] = [other];
    const nodes = api.getVideoPartListNodes();
    api.getVideoPartListNodes = () => Object.assign(nodes, { pendingCount: 4 });
    assert.equal(layout().currentKind, "unmapped", "an incomplete menu cannot restore automatic progress");
  });

  test(platform + ": a matching preview explains an unnumbered part without enabling progress", () => {
    const { api, select, titles, write } = fixture(source);
    titles[4] = "剧场版";
    const movie = { id: 303 };
    const preview = { source: { bvid, partNo: 5, parts: [...titles] }, preferred: movie,
      results: [movie], ranges: [{ first: 5, last: 5, choice: 1 }] };
    api.state.aiTitles = { preview: () => preview };
    assert.deepEqual(select(5), [null, null, false]);
    assert.match(api.renderCollectionMappingHint(), /AI 已匹配 P5「剧场版」，映射待确认/);
    for (const patch of [{ pending: true }, { preferred: null }, { preferred: { id: 101 } },
      { source: { ...preview.source, bvid: "BVOTHER" } }, { source: { ...preview.source, partNo: 6 } },
      { ranges: [{ first: 6, last: 6, choice: 1 }] }]) {
      api.state.aiTitles.preview = () => ({ ...preview, ...patch });
      assert.match(api.renderCollectionMappingHint(), /尚未映射/);
    }
    api.state.aiTitles.preview = () => preview;
    write({ ...range(5, 5, movie.id), partTitles: ["剧场版"] });
    assert.deepEqual(select(5), [movie.id, 1, true]);
    titles[4] = "剧场版预告";
    assert.deepEqual(select(5), [null, null, false]);
    assert.match(api.renderCollectionMappingHint(), /标题已变更/);
  });

  test(platform + ": playlist snapshots block moved rows, partial menus and competing ranges", () => {
    const { api, select, titles, storage } = fixture(source);
    assert.deepEqual(select(2), [101, 1, true]);
    for (const replacement of ["加载中…", "39下（换源）"]) {
      titles[3] = replacement;
      assert.deepEqual(select(2), [null, null, false]);
      assert.deepEqual(select(8), [202, 2, true]);
    }
    titles[3] = labels[3];
    assert.deepEqual(select(2), [101, 1, true]);
    storage.mappings[bvid].push(range(4, 5, 333));
    assert.deepEqual(select(2), [null, null, false]);
    assert.deepEqual(select(4), [null, null, false]);
    storage.mappings[bvid].pop();
    titles.length = 0;
    assert.deepEqual(select(1), [null, null, false]);
    assert.equal(api.getCurrentCollectionLayoutContext().currentKind, "unmapped");
  });

  test(platform + ": complete split episodes require both P values in one account and the same saved titles", async () => {
    const { api, select, storage } = fixture(source);
    const record = operation => api.recordCurrentCollectionSegmentProgressIfNeeded(undefined, operation);
    select(3);
    assert.equal(await record(), false);
    api.state.accountId = 45;
    select(4);
    assert.equal(await record(), false);
    api.state.accountId = 31;
    const operation = {};
    assert.equal(await record(operation), true);
    assert.equal(await operation.revalidateBinding(), true);
    storage.mappings[bvid][0].partTitles[0] = "其他内容";
    assert.equal(await operation.revalidateBinding(), false);
    assert.equal(await record(), false);
  });

  test(platform + ": playlist writes compare physical P intervals, isolated bindings and exact title snapshots", () => {
    const { api, storage, write } = fixture(source);
    const existing = storage.mappings[bvid][0];
    const other = { ...existing, partTitles: ["变更", ...existing.partTitles.slice(1)] };
    assert.equal(api.sameCollectionMappingRule(existing, other), false);
    assert.equal(api.normalizeCollectionMappingRule({ ...existing, autoProgress: undefined }).autoProgress, false);
    assert.throws(() => api.removeCollectionMappingRule(storage.mappings, bvid, other), /修改/);
    assert.throws(() => write(range(4, 5, 202)), /冲突/);
    assert.throws(() => write({ ...range(9, 9, 202), seasonKey: "season:1" }), /冲突/);
    storage.bindings[`bili:${bvid}:p5`] = 202;
    assert.throws(() => write(range(5, 5, 202)), /P5/);
    for (const patch of [
      { partTitles: null }, { partTitles: [null] }, { partTitles: ["", "", "", ""] }, { sourceStart: 0 },
      { sourceEnd: 4 }, { segmentCount: 9 }, { targetStart: null }, { sourceStart: 9999, sourceEnd: 10000 },
      { partTitles: Array(202).fill("1"), sourceEnd: 101 }, { partTitles: Array(4).fill("1".repeat(513)) },
      ...[null, "11,12", [11], [11, 12, 13], [11, 11], [11, -1], [11, 0], [11, 1.5], [11, "12"],
        [11, Number.MAX_SAFE_INTEGER + 1], Array(2)].map(targetEpisodeIds => ({ targetEpisodeIds })),
    ]) assert.equal(api.normalizeCollectionMappingRule({ ...existing, ...patch }), null);
    api.removeCollectionMappingRule(storage.mappings, bvid, existing);
    assert.equal(storage.mappings[bvid].length, 2);
  });
}
