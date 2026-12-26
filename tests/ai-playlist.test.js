"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");
const { loadParsingFixture } = require("./_parsing-fixture");

const range = (first, last, episode, segments = 1, choice = 1) => ({ first, last, episode, segments, choice });
const clone = value => JSON.parse(JSON.stringify(value));
const show = { id: 100, name: "Example S3", name_cn: "测试动画 第三季", eps: 4, type: 2 };
const chapters = Array.from({ length: 4 }, (_, i) => ({ id: 1001 + i, subject_id: 100, type: 0, sort: 38 + i, ep: i + 1 }));
const parts = ["38上", "38下", "39", "幕后花絮", "40（补档）", "第41话预告", "41"];
const ranges = [range(1, 2, 1, 2), range(3, 3, 2), range(5, 5, 3), range(7, 7, 4)];

function seasons(length) {
  return Array.from({ length }, (_, i) => ({
    id: i + 1, name_cn: "测试动画 第" + (i + 1) + "季", type: 2, eps: 2, date: (2020 + i) + "-01-01",
    episodes: [1, 2].map(ep => ({ id: 100 + i * 2 + ep, subject_id: i + 1, type: 0, ep, sort: i * 2 + ep })),
    relations: [
      ...(i > 0 ? [{ id: i, relation: "前传", type: 2 }] : []),
      ...(i + 1 < length ? [{ id: i + 2, relation: "续集", type: 2 }] : []),
    ],
  }));
}

for (const [platform, path] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(path);
  const api = loadParsingFixture(source, [
    "normalizeTitleText", "isNonMainEpisodeTitle", "isPromotionOrClipTitle", "stripTrailingDurationText", "parseChineseNumber",
    "parseCollectionFragment", "normalizeEpisodeSeparators", "hasMultipleEpisodeLabels", "hasEpisodeRangeMarker",
    "parseCollectionPartTitle", "detectEpisodeNo", "isTotalEpisodeCountMatch", "isEpisodeRangeMatch",
    "isCommonResolutionNumber", "getEpisodeSortValue", "getCollectionInferenceAirDay", "getCollectionInferenceSeasonInfo",
    "parseLongVideoPartTitle", "isExplicitLongVideoPartRange",
    "aiPlaylistMedia", "aiPlaylistExtra", "aiPlaylistNumber", "validateAiPlaylistLabels", "aiPlaylistNumbersAgree", "verifyAiPlaylistChapters",
    "mergeAiPlaylistTail", "getUnboundPlaylistRanges",
  ], {}, [
    "MAX_COLLECTION_SEGMENTS", "NON_MAIN_EPISODE_PATTERN", "NON_MAIN_KEYWORD_PATTERN",
    "EPISODE_PATTERNS", "EPISODE_NUMBER_SOURCE", "EPISODE_MARKER_SOURCE", "EPISODE_RANGE_MARKER_SOURCE",
    "LABELED_EPISODE_RANGE_SOURCE", "COMMON_RESOLUTIONS",
  ]);

  function playlistValidator(related, onRelations = () => {}) {
    const entries = new Map(related.map(row => [row.id, row]));
    return runInSandbox(["verifyAiPlaylistRelations", "verifyPlaylistBinding"]
      .map(name => extractFunction(source, name, { async: true })).join("\n"), {
      ...api, bgmRequest: async path => {
        const subject = entries.get(Number(path.split("/")[3]));
        if (!path.endsWith("/subjects")) return subject;
        onRelations(subject.id);
        return subject.relations;
      },
      bgmRequestPagedData: async path => {
        const params = new URL(path, "https://example.org").searchParams;
        const data = entries.get(Number(params.get("subject_id"))).episodes.filter(ep => !params.has("type") || ep.type === 0);
        return { data, total: data.length };
      },
    });
  }

  test(platform + ": playlist checks real labels, offsets, fragments and partial-season numbering", () => {
    assert.equal(api.validateAiPlaylistLabels(parts, ranges, [show]), true);
    assert.equal(api.aiPlaylistNumbersAgree(parts, ranges, chapters), true);
    for (const [i, bad] of [[0, "38下"], [1, "38上"], [2, "38"], [4, "42（补档）"], [6, "第41话预告"],
      [6, "Official Trailer 41"], [6, "第41集CM"], [6, "Teaser"], [6, "41-42"], [6, "解说"], [6, "S2E41"], [6, "（周更）"]]) {
      assert.equal(api.validateAiPlaylistLabels(parts.with(i, bad), ranges, [show]), false, bad);
    }
    assert.equal(api.validateAiPlaylistLabels(parts, [range(1, 1, 1)], [show]), false);
    assert.equal(api.aiPlaylistNumbersAgree(["39", "40"], [range(1, 2, 1)], chapters), false);
    assert.equal(api.aiPlaylistNumbersAgree(["2", "3"], [range(1, 2, 2)], chapters), true);
    assert.equal(api.aiPlaylistNumbersAgree(["2", "3"], [range(1, 2, 1)], chapters), false);
    const season = Array.from({ length: 12 }, (_, i) => ({ sort: i + 1 }));
    assert.equal(api.aiPlaylistNumbersAgree(["第6话", "第7话"], [range(1, 2, 6)], season), true);
    assert.equal(api.aiPlaylistNumbersAgree(["第6话", "第7话"], [range(1, 2, 1)], season), false);
  });

  test(platform + ": an appended tail cannot change the old mapping or split an already confirmed episode", () => {
    const before = [range(1, 4, 1)];
    assert.deepEqual(clone(api.mergeAiPlaylistTail(before, [range(3, 6, 3)], 4)), [range(1, 6, 1)]);
    assert.deepEqual(before, [range(1, 4, 1)]);
    assert.equal(api.mergeAiPlaylistTail(before, [range(3, 6, 1)], 4), null);
    assert.equal(api.mergeAiPlaylistTail(before, [range(4, 7, 4, 2)], 4), null);
    const source = { bvid: "BV123", parts: ["1", "2", "3", "4", "5", "6"] };
    assert.deepEqual(clone(api.getUnboundPlaylistRanges(source, [range(1, 6, 1)],
      [{ sourceStart: 1, partTitles: ["1", "2", "3"] }], { "bili:BV123:p5": 99 })),
    [range(4, 4, 4), range(6, 6, 6)]);
    assert.deepEqual(clone(api.getUnboundPlaylistRanges(source, [range(1, 6, 1, 2)], [], { "bili:BV123:p2": 99 })),
      [range(3, 6, 2, 2)]);
  });

  test(platform + ": playlist verification captures the actual sorted IDs, one per episode regardless of split count", async () => {
    const subject = { ...show, episodes: [...chapters].reverse() };
    const plan = [range(1, 2, 1, 2), range(3, 3, 2), range(7, 7, 4)];
    assert.ok(await playlistValidator([subject]).verifyPlaylistBinding(parts, [subject], plan, () => true));
    assert.deepEqual(clone(plan.map(row => row.targetEpisodeIds)), [[1001], [1002], [1004]]);
  });

  test(platform + ": refuse incomplete or ambiguous episode evidence and inconsistent candidate metadata", () => {
    const valid = (rows, subject = show) => api.verifyAiPlaylistChapters(show, subject, rows, 4);
    assert.equal(valid([...chapters].reverse()), true);
    assert.equal(valid(chapters.slice(1)), false);
    for (const bad of [{ id: chapters[1].id }, { sort: 1.5 }, { sort: 45 }, { subject_id: 99 }, { type: 1 }, { sort: null }]) {
      assert.equal(valid(chapters.with(0, { ...chapters[0], ...bad })), false);
    }
    assert.equal(valid(chapters, { ...show, total_episodes: 5 }), false);
    assert.equal(valid(chapters, { ...show, id: 999 }), false);
    assert.equal(valid(chapters, { ...show, name: "Other", name_cn: "" }), false);
  });

  test(platform + ": search may count only 24 main episodes when the detail includes a verified special", async () => {
    const main = Array.from({ length: 24 }, (_, i) => ({ id: 100 + i, type: 0, subject_id: 1, sort: i + 1, ep: i + 1 }));
    const special = { id: 124, subject_id: 1, type: 1, sort: 1 };
    const subject = { id: 1, type: 2, name_cn: "测试动画", eps: 24, total_episodes: 25, episodes: [...main, special] };
    const candidate = { ...subject, total_episodes: 24 };
    const labels = main.map(row => "第一季-" + row.ep);
    const verify = (search, detail) => playlistValidator([detail]).verifyPlaylistBinding(labels, [search], [range(1, 24, 1)], () => true);
    assert.ok(await verify(candidate, subject));
    assert.ok(await verify(subject, candidate));
    assert.equal(await verify({ ...candidate, total_episodes: 26 }, subject), false);
    assert.equal(await verify({ ...candidate, eps: 25 }, subject), false);
    assert.equal(await verify(candidate, { ...subject, episodes: main }), false);
    assert.equal(await verify(candidate, { ...subject, episodes: [...main, { ...special, subject_id: 2 }] }), false);
  });

  test(platform + ": verify skipped, branched and out-of-order seasons without assigning whole-season parts", async () => {
    const series = seasons(4);
    series[0].relations.unshift({ id: 99, relation: "续集", type: 2 });
    const requests = [];
    const validator = playlistValidator(series, id => requests.push(id));
    const labels = ["第一季-1", "第一季-2", "第二季1-13", "第三季1", "第三季2", "第四季1", "周更"];
    const plan = [range(1, 2, 1), range(4, 5, 1, 1, 3), range(6, 6, 1, 1, 4)];
    const verify = (parts, rows) => validator.verifyPlaylistBinding(parts, series, rows, () => true);
    assert.ok(await verify(labels, plan));
    assert.deepEqual(requests.splice(0), [1, 3, 4, 2]);
    for (const bad of ["第二季1-13", "第二季全13集", "S2E1-E13", "第二季 全集"]) {
      assert.equal(await verify(labels.with(2, bad), [range(3, 3, 1, 1, 2)]), false, bad);
    }
    assert.equal(await verify(["全四季"], [range(1, 1, 1)]), false);
    assert.equal(await verify(labels.with(3, "第二季1"), plan), false);
    assert.equal(await verify(labels.with(4, "第三季3"), plan), false);
    const order = [3, 4, 2];
    assert.ok(await verify(order.flatMap(s => ["第" + s + "季1", "第" + s + "季2"]),
      order.map((s, i) => range(2 * i + 1, 2 * i + 2, 1, 1, s))));
    assert.deepEqual(requests.splice(0), order, "all links are already available");
    series[0].relations.shift();
    assert.ok(await verify(["第一季1", "第四季1"], [range(1, 1, 1), range(2, 2, 1, 1, 4)]));
    assert.deepEqual(requests, [1, 4, 2, 3]);
  });

  test(platform + ": only a continuous same-season run without an arc boundary needs release order", () => {
    const arcs = seasons(2);
    arcs[0].name_cn = "测试动画 第四季 起始篇";
    arcs[1].name_cn = "测试动画 第四季 终结篇";
    const reversed = [range(1, 2, 1, 1, 2), range(3, 4, 1)];
    const valid = labels => api.validateAiPlaylistLabels(labels, reversed, arcs);
    assert.equal(valid(["1", "2", "3", "4"]), false);
    assert.equal(valid(["第四季1", "第四季2", "第四季3", "第四季4"]), false);
    assert.ok(valid(["第四季1", "第四季2", "第四季1", "第四季2"]));
    assert.ok(valid(["第1集 终结篇", "第2集 终结篇", "第3集 起始篇", "第4集 起始篇"]));
    arcs[1].name_cn = "测试动画 第五季";
    assert.ok(valid(["1", "2", "3", "4"]));
  });

  test(platform + ": a 78-part menu can interleave three seasons, a movie and a separately numbered OVA", async () => {
    const episodes = n => Array.from({ length: n }, (_, i) => String(i + 1).padStart(2, "0"));
    const parts = [...episodes(24), "【OVA】", "【剧场版】", ...episodes(24).map(n => "【S2】" + n),
      ...episodes(4).map(n => "【OVA：测试动画S】" + n), ...episodes(24).map(n => "【S3】" + n)];
    const items = seasons(4);
    const rename = (id, name_cn, platform, eps, relations) => ({
      id, type: 2, name_cn, platform, eps, total_episodes: eps, relations,
      episodes: episodes(eps).map(n => ({ id: id * 100 + Number(n), subject_id: id, type: 0, sort: Number(n), ep: Number(n) })),
    });
    const [s1, s2, ova, s3] = items.map(({ id, relations }, i) => rename(id,
      ["测试动画", "测试动画II", "测试动画S", "测试动画III"][i], i === 2 ? "OVA" : "TV", i === 2 ? 4 : 24, relations));
    const movie = rename(5, "测试动画 剧场版", "剧场版", 1, [{ type: 2, id: 1, relation: "全集" }]);
    s1.relations.push({ type: 2, id: 5, relation: "总集篇" });
    const unnamed = rename(6, "测试动画 温泉篇", "OVA", 1, [{ type: 2, id: 1, relation: "主线故事" }]);
    const entries = [s1, s2, movie, unnamed, ova, s3];
    const plan = [range(1, 24, 1), range(26, 26, 1, 1, 3), range(27, 50, 1, 1, 2),
      range(51, 54, 1, 1, 5), range(55, 78, 1, 1, 6)];
    const verify = (labels, rows = plan) => playlistValidator(entries).verifyPlaylistBinding(labels, entries, rows, () => true);
    assert.equal(api.aiPlaylistNumber(parts[53]), 4);
    assert.ok(await verify(parts));
    assert.ok(await verify(parts, plan.filter(row => row.first !== 26)));
    assert.equal(api.validateAiPlaylistLabels(parts, [range(25, 25, 1, 1, 4)], entries), false);
    assert.equal(api.validateAiPlaylistLabels(parts, [range(51, 54, 1)], entries), false);
    assert.equal(api.validateAiPlaylistLabels(parts, [range(26, 26, 1)], entries), false);
    for (const bad of ["【OVA：测试动画S】03", "【OVA：测试动画S】预告", "【OVA：其他作品】02"]) {
      assert.equal(await verify(parts.with(51, bad)), false, bad);
    }
    movie.relations.length = 0;
    assert.equal(await verify(parts), false, "a one-way recap link does not qualify");
    s1.relations.push({ type: 2, id: 6, relation: "番外篇" });
    const side = [plan[0], range(25, 25, 1, 1, 4)];
    assert.ok(await verify(parts.with(24, "【OAD】测试动画 温泉篇"), side));
    unnamed.relations.length = 0;
    assert.equal(await verify(parts.with(24, "【OAD】测试动画 温泉篇"), side), false);
  });

  test(platform + ": reject unrelated series, one-way or non-anime links and stale or excessive lookups", async () => {
    const check = (series, cancel = false) => {
      const requests = [];
      const validator = playlistValidator(series, id => requests.push(id));
      const choices = [series[0], series.at(-1)];
      const run = validator.verifyPlaylistBinding(["1", "1"], choices, [range(1, 1, 1), range(2, 2, 1, 1, 2)],
        () => !cancel || requests.length < 3);
      return { run, requests };
    };
    for (const patch of [{ type: 1 }, { relation: "番外篇" }, { id: 3 }, { relation: "续集" }]) {
      const series = seasons(3);
      Object.assign(series[1].relations[0], patch);
      assert.equal(await check(series).run, false);
    }
    const disconnected = seasons(3);
    disconnected[2].relations = [];
    assert.equal(await check(disconnected).run, false);
    const stale = check(seasons(3), true);
    assert.equal(await stale.run, false);
    assert.deepEqual(stale.requests, [1, 3, 2]);
    const far = check(seasons(20));
    assert.equal(await far.run, false);
    assert.equal(far.requests.length, 10, "two chosen entries and eight extra lookups");
  });

  test(platform + ": EP0 and one special need a complete normal chapter list and matching numbering", async () => {
    const { related } = require("./fixtures/ai-recovery.json");
    const [front, back] = related;
    const main = back.episodes.filter(ep => ep.type === 0);
    const valid = all => api.verifyAiPlaylistChapters(back, back, main, main.length, all);
    assert.equal(valid(back.episodes), true);
    assert.equal(valid(), false);
    assert.equal(valid(main), false);
    for (const bad of [{ subject_id: 0 }, { type: 0 }, { id: main[0].id }, { id: -1 }, { type: -1 }]) {
      assert.equal(valid(back.episodes.with(-1, { ...back.episodes.at(-1), ...bad })), false);
    }
    for (const bad of [{ id: 999 }, { ep: 0 }, { sort: 0 }]) {
      assert.equal(valid(back.episodes.with(0, { ...main[0], ...bad })), false);
    }
    assert.ok(api.verifyAiPlaylistChapters(front, front, front.episodes, 13));
    // A bound, title-only chapter hint is not a request to save a mapping.
    assert.equal(api.aiPlaylistNumbersAgree(["序章"], [range(1, 1, 1)], front.episodes), true);
    assert.equal(api.aiPlaylistNumbersAgree(["序章"], [range(1, 1, 1)], front.episodes, true), false);
    assert.equal(api.aiPlaylistNumbersAgree(["序章"], [range(1, 1, 1)], [{ sort: null }]), true);
    const validator = playlistValidator(related);
    const labels = Array.from({ length: 25 }, (_, i) => "学习资料第二季-" + (i + 1));
    const plan = [range(1, 13, 1), range(14, 25, 1, 1, 2)];
    const verify = (titles, rows = plan) => validator.verifyPlaylistBinding(titles, related, rows, () => true);
    assert.ok(await verify(labels));
    assert.deepEqual(plan.map(row => row.targetEpisodeZero), [true, false]);
    assert.equal(await verify(labels.with(13, "15")), false);
    assert.equal(await verify(labels.with(0, "前言")), false);
    assert.equal(await verify(labels.slice(0, 12), [range(1, 12, 1)]), false);
    assert.ok(await verify(["0", "1"], [range(1, 2, 1)]));
    assert.ok(await verify(["1", "2"], [range(1, 2, 2)]));
  });

  test(platform + ": a complete 1-N menu checks for EP0 before choosing a direct binding", async () => {
    const subject = { ...show, episodes: [] };
    const item = { results: [subject], preferred: subject, source: { bvid: "BV123", parts: [], partNo: 2 }, ranges: [] };
    const prompts = [], writes = [];
    let choice = true, reads = 0, failure;
    const scope = playlistValidator([subject]);
    const read = scope.bgmRequestPagedData;
    Object.assign(scope, {
      state: { bindings: {}, aiTitles: { preview: () => item, keyword: () => "测试动画" } },
      getCollectionMappingRules: () => [], getCompleteSeasonSource: () => null,
      getCurrentCollectionPartContext: () => item.source.parts.length === 3 ? null : { seasonKey: "default" },
      displaySubjectName: row => row.name_cn, requestInlineConfirm: async options => { prompts.push(options); return choice; },
      bgmRequestPagedData: async (...args) => {
        reads++;
        if (failure) throw Object.assign(new Error(), { transportKind: failure });
        return read(...args);
      },
      updateStoredCollectionMappings: async update => update({}, {}),
      putCollectionMappingRule: (table, rule) => writes.push(rule), validateCollectionRangeBindingWrite() {},
    });
    runInSandbox(["confirmAiPlaylistBinding", "aiPlaylistRangeAt", "formatPlaylistBindingPrompt", "aiPlaylistPartLabel"]
      .map(name => extractFunction(source, name, { async: name === "confirmAiPlaylistBinding" })).join("\n"), scope);
    const save = () => scope.confirmAiPlaylistBinding(item, subject.id, () => true);
    for (const length of [3, 4]) {
      item.source.parts = Array.from({ length }, (_, i) => length === 3 ? String(i + 1) : "第" + (i + 1) + "集");
      item.ranges = [range(1, length, 1)];
      subject.eps = length + 3;
      reads = 0;
      assert.equal(await save(), undefined);
      assert.equal(reads, 0, "a known partial upload keeps the ordinary path");
      subject.eps = length;
      subject.episodes = chapters.slice(0, length).map((ep, i) => ({ ...ep, sort: i + 1 }));
      assert.equal(await save(), undefined);
      assert.equal(reads, 1);
      assert.equal(prompts.length, 0);
      subject.episodes = subject.episodes.map((ep, i) => ({ ...ep, sort: i, ep: i })).reverse();
      for (failure of ["timeout", "network"]) await assert.rejects(save(), /未保存映射/);
      failure = null;
      assert.equal(prompts.length, 0, "a failed read cannot offer an unchecked shortcut");
      const full = subject.episodes;
      subject.episodes = full.slice(0, -1);
      choice = null;
      assert.equal(await save(), false);
      assert.match(prompts.pop().message, /未保存播放列表映射/);
      assert.equal(writes.length, 0);
      subject.episodes = full;
      for (choice of [null, false, true]) {
        assert.equal(await save(), choice === false ? undefined : Boolean(choice));
        assert.equal(writes.length, choice === true ? 1 : 0);
        const prompt = prompts.pop();
        assert.match(prompt.message, /当前第 1 集.*\s+.*常规绑定沿用标题集号/);
        assert.equal(prompt.secondaryLabel, "常规绑定");
      }
      const confirmed = writes.pop();
      assert.equal(confirmed.targetEpisodeZero, true);
      assert.equal(confirmed.targetEpisodeIds[1], 1002);
    }
  });

  test(platform + ": changing a manual binding or source during approval retires the entire playlist draft", async () => {
    const bvid = "BV123";
    const item = { results: [show], preferred: show, source: { bvid, parts, partNo: 1 }, ranges };
    let locked = {}, active = item;
    const writes = [];
    const scope = runInSandbox(["confirmAiPlaylistBinding", "aiPlaylistRangeAt", "getUnboundPlaylistRanges",
      "formatPlaylistBindingPrompt", "aiPlaylistPartLabel"].map(name => extractFunction(source, name, {
      async: name === "confirmAiPlaylistBinding",
    })).join("\n"), {
      state: { bindings: {}, aiTitles: { preview: () => active } },
      getCollectionMappingRules: () => [], getCurrentCollectionPartContext: () => null,
      verifyPlaylistBinding: async () => true, displaySubjectName: row => row.name_cn, requestInlineConfirm: async () => true,
      updateStoredCollectionMappings: async update => update({}, locked),
      putCollectionMappingRule: (table, rule) => writes.push(rule), validateCollectionRangeBindingWrite() {},
    });
    const save = () => scope.confirmAiPlaylistBinding(item, show.id, () => true);
    for (locked of [{ BV123: 99 }, { "bili:BV123:p7": 200 }, { "/video/BV123/": 400 }]) {
      await assert.rejects(save(), /绑定已变化/);
      assert.equal(writes.length, 0);
    }
    locked = {};
    scope.requestInlineConfirm = async () => { active = null; return true; };
    await assert.rejects(save(), /候选已变化/);
    assert.equal(writes.length, 0);
    active = item;
    item.source.parts = ["S3E1", "S3E2", "S3E3", "S3E4"];
    item.ranges = [range(1, 4, 1)];
    scope.requestInlineConfirm = async () => true;
    scope.getCurrentCollectionPartContext = () => ({ seasonKey: "season:3" });
    scope.state.aiTitles.keyword = () => "测试动画 第三季";
    scope.getCompleteSeasonSource = () => null;
    scope.detectEpisodeNo = title => Number(title.at(-1));
    assert.equal(await save(), true, "an explicit season still offers the reviewed range even when numbered 1 to N");
    assert.equal(writes.length, 1);
    let prompts = 0;
    scope.requestInlineConfirm = async () => { prompts++; return true; };
    scope.verifyPlaylistBinding = async () => { throw Object.assign(new Error(), { transportKind: "timeout" }); };
    await assert.rejects(save(), /请求超时.*未保存映射/);
    assert.equal(prompts, 0, "a timeout must not suggest binding the whole BV instead");
    assert.equal(writes.length, 1);
  });
}
