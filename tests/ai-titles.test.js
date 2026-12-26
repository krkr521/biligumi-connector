"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const { repoRoot, USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");

// Only public Bilibili fields and structured output from two gpt-6-luna
// Chat Completions. All test transports are offline.
const examples = require("./fixtures/ai-titles.json");
const worker = readSource(path.join(repoRoot, "extension/background.js"));
const user = readSource(USERSCRIPT_PATH);
const content = readSource(EXTENSION_PATH);
const config = { enabled: true, endpoint: "https://fixture.invalid/v1/chat/completions", key: "fixture-value",
  model: "gpt-6-luna", effort: "low", format: "json_schema" };
const clone = value => JSON.parse(JSON.stringify(value));
const reply = result => JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(result) } }] });
function from(source, names, globals = {}) {
  return runInSandbox(names.map(name => extractFunction(source, name, {
    async: source.includes("async function " + name + "("),
  })).join("\n"), { URL, ...globals });
}
const client = ["aiSettings", "aiConnection", "isAiEffort", "aiEndpoint", "aiTitleKinds", "aiPlaylistKinds", "aiTitleFields",
  "aiChatBody", "parseAiPlaylistResult", "parseAiResponse", "runAiRecognition"];

for (const [platform, source] of [["userscript", user], ["worker", worker]]) {
  const api = from(source, client);

  test(platform + ": all Chat Completions formats ask for the supplied Chinese title, without translation", () => {
    const videoTitle = "『第12话 弱气MAX的大小姐 极致软弱 居然不小心接受了精明铁腕未婚夫的赌约』";
    for (const format of ["json_schema", "json_object", "prompt"]) {
      const { messages } = JSON.parse(api.aiChatBody({ ...config, format }, { videoTitle }));
      assert.match(messages[0].content, /优先保留中文.*禁止.*日文原名/);
      assert.match(messages[0].content, /只有外文名时保留原文/);
      assert.match(messages[0].content, /多季正片.*共同作品名.*单季合集仍保留季名/);
      assert.match(messages[0].content, /典型台词.*谐音或缩写.*高置信.*正式番名.*title 填空字符串/);
      assert.match(messages[0].content, /season 只填当前分 P.*横跨多季或不明填 null/);
      assert.doesNotMatch(messages[0].content, /nearbyParts/);
      assert.equal(JSON.parse(messages[1].content).videoTitle, videoTitle);
    }
  });

  test(platform + ": distinguish an archive heading from P1 before any neighboring titles arrive", () => {
    const base = { videoTitle: "测试动画 第3集", partTitle: "序章", partNumber: 1 };
    for (const format of ["json_schema", "json_object", "prompt"]) {
      const request = currentPartCount => JSON.parse(api.aiChatBody({ ...config, format }, { ...base, currentPartCount }));
      const { messages } = request(3);
      assert.match(messages[0].content, /videoTitle.*整份投稿.*partTitle.*当前分 P/);
      assert.deepEqual(JSON.parse(messages[1].content), JSON.parse(request(1).messages[1].content));
      for (const value of [1, null, "3", 10001]) assert.doesNotMatch(request(value).messages[0].content, /当前投稿有多个分 P/);
    }
  });

  test(platform + ": send only adjacent P numbers and sanitized labels in the current request", () => {
    const row = partNumber => ({ partNumber, partTitle: "(" + partNumber + ")" });
    const fields = { videoTitle: "测试番剧", ...row(3), nearbyParts: [5, 1, 4, 2].map(n => ({
      ...row(n), partTitle: "  (" + n + ")\nBV1wnUizLE8M https://example.org/private", cid: 123, extra: "private",
    })) };
    for (const format of ["json_schema", "json_object", "prompt"]) {
      const { messages } = JSON.parse(api.aiChatBody({ ...config, format }, fields));
      assert.match(messages[0].content, /nearbyParts.*仅用于判断编号规律/);
      assert.match(messages[0].content, /采用当前标题中的数字作为集号/);
      const sent = JSON.parse(messages[1].content);
      assert.equal(sent.partTitle, "(3)");
      assert.deepEqual(sent.nearbyParts, [1, 2, 4, 5].map(row));
    }
    const sanitize = (nearbyParts, partNumber = 3) => clone(api.aiTitleFields({ ...fields, partNumber, nearbyParts }));
    assert.deepEqual(sanitize([row(1), row(1), row(3), row(6)]).nearbyParts, [row(1)]);
    assert.deepEqual(sanitize([{ ...row(2), partTitle: "x".repeat(300) }]).nearbyParts,
      [{ partNumber: 2, partTitle: "x".repeat(240) }]);
    for (const rows of [[row(0), row("1"), null, row(2.1)], [row(3), row(9), { ...row(1), partTitle: " " }], {}]) {
      assert.ok(!("nearbyParts" in sanitize(rows)));
    }
    assert.ok(!("nearbyParts" in sanitize([row(2)], null)));
    assert.throws(() => api.aiTitleFields({ partNumber: 3, nearbyParts: [row(2)] }), /还未加载/);
  });

  test(platform + ": an incomplete directory keeps its local bounds without telling the model a false total", () => {
    const playlistMatch = { candidates: [{ titleCn: "碧蓝之海 第三季", episodes: 12 }], firstPart: 1, partCount: 3, parts: [] };
    for (const collectionUploads of [undefined, { currentTitle: "第11话", otherTitles: ["第9话"] }]) {
      const base = { videoTitle: "整季", partNumber: 3, partTitle: "(3)", currentPartCount: 3,
        currentPartCountInferred: true, collectionUploads };
      for (const fields of [base, { ...base, playlistMatch }]) {
        const { messages } = JSON.parse(api.aiChatBody(config, fields));
        const data = JSON.parse(messages[1].content);
        assert.equal(data.partNumber, 3);
        assert.equal(data.partTitle, "(3)");
        assert.doesNotMatch(messages[1].content, /partCount|currentPartCount/);
        assert.doesNotMatch(messages[0].content, /currentPartCount 是/);
        if (collectionUploads || fields.playlistMatch) assert.match(messages[0].content, /分 P 总数未知/);
      }
      assert.equal(api.aiTitleFields({ ...base, playlistMatch }).playlistMatch.partCount, 3);
      const known = JSON.parse(api.aiChatBody(config, { ...base, currentPartCountInferred: false, playlistMatch }));
      assert.equal(JSON.parse(known.messages[1].content).playlistMatch.partCount, 3);
    }
  });

  test(platform + ": AI separates the collection directory from the playing P in every recognition pass", () => {
    const fields = {
      videoTitle: "『正后方的神威』周更 全12话", selectedVideo: "『正后方的神威』第1话", partTitle: "(3)", partNumber: 3,
      collectionUploads: { currentTitle: "『正后方的神威』第1话", currentPartCount: 12, otherTitles: [
        "第2话 https://example.org/path", "  第3话\nBV1bZNo6tErd", "第5话 //example.org/link", "第6话", "第2话",
        "『正后方的神威』第1话", { title: "private" }, "", null,
      ], bvid: "BV1HXTf64EtJ", owner: "private" },
      nearbyParts: [1, 2, 4, 5].map(n => ({ partNumber: n, partTitle: "(" + n + ")" })),
    };
    const playlistMatch = { candidates: [{ titleCn: "从后面来的神威先生", episodes: 12 }], firstPart: 1,
      partCount: 12, parts: Array.from({ length: 12 }, (_, i) => "(" + (i + 1) + ")") };
    const chapterMatch = { subjectTitle: "从后面来的神威先生", chapterCount: 12, candidates: [{ title: "第三集" }] };
    for (const extra of [{}, { playlistMatch }, { chapterMatch }]) {
      const { messages } = JSON.parse(api.aiChatBody(config, { ...fields, ...extra }));
      const data = JSON.parse(messages[1].content);
      assert.deepEqual(data.collectionUploads, {
        currentTitle: fields.selectedVideo, otherTitles: ["第2话", "第3话", "第5话", "第6话"], currentPartCount: 12,
      });
      assert.equal(data.selectedVideo, undefined);
      assert.equal(data.partTitle, "(3)");
      assert.equal(data.partNumber, 3);
      assert.doesNotMatch(messages[1].content, /example|private|BV1/);
      assert.match(messages[0].content, /collectionUploads.*otherTitles.*独立投稿/);
      if (extra.playlistMatch) {
        assert.deepEqual(data.playlistMatch.parts, playlistMatch.parts);
        assert.match(messages[0].content, /playlistMatch.parts.*nearbyParts.*截断/);
      }
    }
    const many = Array.from({ length: 20 }, (_, i) => i + "X".repeat(300));
    const safe = api.aiTitleFields({ ...fields, collectionUploads: { currentTitle: "当前投稿", otherTitles: many, currentPartCount: 2 } });
    assert.equal(safe.collectionUploads.otherTitles.length, 12);
    assert.ok(safe.collectionUploads.otherTitles.every(s => s.length <= 240));
    assert.equal(safe.collectionUploads.currentPartCount, undefined);
    const official = api.aiTitleFields({ ...fields, partNumber: null, selectedVideo: "特别篇" });
    assert.equal(official.selectedVideo, "特别篇");
    assert.equal(official.collectionUploads, undefined);
  });

  test(platform + ": distinguish the official playback position from real EP0-based labels in every request", () => {
    const fields = { videoTitle: "测试动画 第1集", pageTitle: "测试动画 第1集_哔哩哔哩", selectedVideo: "第2集 重逢",
      partNumber: null, episodeLabel: "2 重逢", officialEpisodePosition: 3 };
    const candidate = { episode: 2, sort: 2, ep: 2, titleCn: "重逢" };
    const chapterMatch = { subjectTitle: "测试动画", chapterCount: 6, candidates: [candidate] };
    for (const extra of [{}, { chapterMatch }]) {
      const { messages } = JSON.parse(api.aiChatBody(config, { ...fields, ...extra }));
      const data = JSON.parse(messages[1].content);
      assert.equal(data.officialEpisodePosition, 3);
      assert.equal(data.episodeLabel, "2 重逢");
      assert.equal(data.selectedVideo, "第2集 重逢");
      assert.equal(data.videoTitle, "测试动画 第1集");
      assert.match(messages[0].content, /selectedVideo.*当前播放行.*封面.*上一集/);
      assert.match(messages[0].content, /officialEpisodePosition.*第 0 集.*第 3 个位置.*第 2 集/);
    }
    for (const officialEpisodePosition of [0, -1, 1.5, "3", 10001, null, { id: 3 }]) {
      assert.equal(api.aiTitleFields({ ...fields, officialEpisodePosition }).officialEpisodePosition, undefined);
    }
    assert.equal(api.aiTitleFields({ ...fields, partNumber: 1 }).officialEpisodePosition, undefined);
  });

  test(platform + ": Chat Completions schema and both measured short / collaboration results", async () => {
    for (const { fields, expected } of examples) {
      let calls = 0;
      const data = await api.runAiRecognition(config, fields, async ({ url, body, key }) => {
        calls++;
        assert.equal(url, config.endpoint);
        assert.equal(key, config.key);
        const request = JSON.parse(body);
        assert.deepEqual(request.messages.map(m => m.role), ["system", "user"]);
        assert.deepEqual(JSON.parse(request.messages[1].content), fields);
        assert.equal(request.model, config.model);
        assert.equal(request.reasoning_effort, "low");
        assert.equal(request.response_format.type, "json_schema");
        const { schema, strict } = request.response_format.json_schema;
        assert.equal(strict, true);
        assert.equal(schema.additionalProperties, false);
        assert.deepEqual(schema.required.sort(), Object.keys(expected).sort());
        return { status: 200, text: reply(expected) };
      });
      assert.equal(calls, 1);
      assert.deepEqual(clone(data), expected);
    }
  });

  test(platform + ": chapter requests use a separate bounded schema and only accept positions from this shortlist", async () => {
    const candidate = { episode: 1, sort: 13, ep: 13, title: "再会", titleCn: "重逢", durationSeconds: 1420 };
    const fields = { videoTitle: "某番 重逢", chapterMatch: {
      subjectTitle: "某番 BV1wnUizLE8M", chapterCount: 12, videoDurationSeconds: 1419, username: "private",
      candidates: [{ ...candidate, id: 123, progress: "private", titleCn: "重逢 https://example.org/private" },
        { ...candidate, episode: 2, sort: 14, ep: 14, titleCn: "开端" }],
    } };
    for (const format of ["json_schema", "json_object", "prompt"]) {
      for (const choice of [1, 2, null]) {
        const result = await api.runAiRecognition({ ...config, format }, fields, async ({ body }) => {
          const request = JSON.parse(body);
          const data = JSON.parse(request.messages[1].content);
          assert.match(request.messages[0].content, /只负责.*匹配/);
          assert.doesNotMatch(body, /private|BV1wnUizLE8M|提取的具体作品名/);
          assert.equal(data.chapterMatch.subjectTitle, "某番");
          assert.equal(data.chapterMatch.videoDurationSeconds, 1419);
          assert.deepEqual(data.chapterMatch.candidates[0], candidate);
          if (format === "json_schema") {
            const schema = request.response_format.json_schema;
            assert.equal(schema.name, "anime_chapter");
            assert.deepEqual(schema.schema.required, ["choice"]);
            assert.deepEqual(schema.schema.properties.choice.enum, [1, 2, null]);
          }
          return { status: 200, text: reply({ choice }) };
        });
        assert.deepEqual(clone(result), { choice });
      }
    }
    for (const bad of [{ choice: 0 }, { choice: 3 }, { choice: "2" }, { choice: 1.5 },
      { choice: 123 }, { choice: 1, title: "旧番名" }, examples[0].expected, {}]) {
      await assert.rejects(api.runAiRecognition(config, fields, async () => ({ status: 200, text: reply(bad) })));
    }
    for (const candidates of [[], [null], Array(25).fill(candidate)]) {
      assert.throws(() => api.aiChatBody(config, { ...fields, chapterMatch: { ...fields.chapterMatch, chapterCount: 25, candidates } }));
    }
  });

  test(platform + ": a promo can only select a subject, never an episode or range", async () => {
    const candidate = { title: "Example", titleCn: "测试动画", episodes: 12, date: "", platform: "TV" };
    const playlistMatch = { subjectOnly: true, parts: [], firstPart: 1, partCount: 3, candidates: [candidate] };
    const fields = { videoTitle: "测试动画", partTitle: "Official Trailer", partNumber: 2, playlistMatch,
      collectionUploads: { currentTitle: "测试动画 第一话", currentPartCount: 3, otherTitles: ["第二话"] } };
    const body = JSON.parse(api.aiChatBody(config, fields));
    assert.match(body.messages[0].content, /collectionUploads.*otherTitles.*独立投稿/);
    assert.equal(body.response_format.json_schema.name, "anime_subject");
    assert.deepEqual(body.response_format.json_schema.schema.required, ["choice"]);
    assert.match(body.messages[0].content, /只推荐.*不推测集号/);
    const run = result => api.runAiRecognition(config, fields, async () => ({ status: 200, text: reply(result) }));
    assert.deepEqual(clone(await run({ choice: 1 })), { choice: 1 });
    assert.deepEqual(clone(await run({ choice: null })), { choice: null });
    await assert.rejects(run({ choice: 2 }));
    await assert.rejects(run({ choice: 1, videoKind: "single", ranges: [] }));
    for (const extra of [{ includeEpisodeSpan: true }, { parts: ["01", "PV", "02"] }]) {
      assert.throws(() => api.aiChatBody(config, { ...fields, playlistMatch: { ...playlistMatch, ...extra } }));
    }
  });

  test(platform + ": playlist sends only public labels and candidate summaries, with one schema for ranking and ranges", async () => {
    const { title, subjects, pages } = require("./fixtures/ai-split-season.json");
    const candidates = subjects.map(row => ({
      title: row.name, titleCn: row.name_cn, episodes: row.eps, date: row.date, platform: "TV",
    }));
    const playlistMatch = { firstPart: 1, partCount: 19, parts: pages.map(page => page.part), candidates, videoDurationSeconds: 1878 };
    const input = { videoTitle: title, partNumber: 12, partTitle: "12", playlistMatch: {
      ...playlistMatch, token: "private", candidates: candidates.map((row, i) => ({
        ...row, id: subjects[i].id, progress: "private", title: row.title + " https://example.org/private",
      })), parts: playlistMatch.parts.map(t => "\n" + t + " BV1wnUizLE8M"),
    } };
    const expected = { choice: 2, videoKind: "single", ranges: [
      { first: 1, last: 11, choice: 1, episode: 1, segments: 1 },
      { first: 12, last: 19, choice: 2, episode: 1, segments: 1 },
    ] };
    for (const format of ["json_schema", "json_object", "prompt"]) {
      const result = await api.runAiRecognition({ ...config, format }, input, async ({ body }) => {
        const request = JSON.parse(body);
        assert.deepEqual(JSON.parse(request.messages[1].content).playlistMatch, playlistMatch);
        assert.doesNotMatch(body, /private|BV1wnUizLE8M|547888|633836/);
        assert.match(request.messages[0].content, /高置信.*唯一匹配/);
        assert.match(request.messages[0].content, /不得仅凭时长判断/);
        assert.match(request.messages[0].content, /中日文篇名.*首播日期.*跳季和倒序.*按各篇话数/);
        assert.match(request.messages[0].content, /EP0 对应 ranges\.episode=1.*EP1 对应 2/);
        assert.match(request.messages[0].content, /横跨多个独立条目.*choice 填 null/);
        if (format === "json_schema") {
          const { name, strict, schema } = request.response_format.json_schema;
          assert.equal(name, "anime_playlist");
          assert.equal(strict, true);
          assert.equal(schema.additionalProperties, false);
          assert.deepEqual(schema.required, ["choice", "videoKind", "ranges"]);
          assert.deepEqual(schema.properties.choice.enum, [1, 2, null]);
          const row = schema.properties.ranges.items;
          assert.equal(row.additionalProperties, false);
          assert.deepEqual(row.required, ["first", "last", "choice", "episode", "segments"]);
          assert.deepEqual(row.properties.choice.enum, [1, 2]);
        }
        return { status: 200, text: reply(expected) };
      });
      assert.deepEqual(clone(result), expected);
    }
  });

  test(platform + ": no playlist means rank and classify only, never fabricate ranges from a part count", async () => {
    const candidates = Array(8).fill({ titleCn: "某番", episodes: null });
    const playlistMatch = { candidates, firstPart: 1, partCount: 205, parts: [], videoDurationSeconds: -1 };
    const input = { videoTitle: "某番", partNumber: 202, playlistMatch };
    for (const videoKind of ["single", "multi", "movie", "commentary", null]) {
      const expected = { choice: videoKind ? 8 : null, videoKind, ranges: [] };
      const result = await api.runAiRecognition(config, input, async ({ body }) => {
        const request = JSON.parse(body);
        assert.equal(JSON.parse(request.messages[1].content).playlistMatch.videoDurationSeconds, null);
        assert.match(request.messages[0].content, /ranges 必须为 \[\]/);
        return { status: 200, text: reply(expected) };
      });
      assert.deepEqual(clone(result), expected);
    }
    const ranges = [{ first: 1, last: 3, choice: 1, episode: 1, segments: 1 }];
    await assert.rejects(api.runAiRecognition(config, input, async () => ({
      status: 200, text: reply({ choice: 1, videoKind: null, ranges }),
    })));
  });

  test(platform + ": long videos describe episodes within the current P separately from playlist mappings", async () => {
    const videoTitle = "【租借女友 第1-5季】4K超清未删减完整版 reaction";
    const candidates = [{ titleCn: "租借女友 第三季", episodes: 12 }];
    const fields = { videoTitle, collectionTitle: videoTitle, partTitle: "第三季1-12", partNumber: 3,
      playlistMatch: { candidates, parts: [], firstPart: 1, partCount: 5, videoDurationSeconds: 21232, includeEpisodeSpan: true } };
    // Measured replies. The normal test suite never sends a paid request.
    const multi = { choice: 1, videoKind: "multi", episodeSpan: { start: 1, end: 12, evidence: "第三季1-12" }, ranges: [] };
    for (const format of ["json_schema", "json_object", "prompt"]) {
      const result = await api.runAiRecognition({ ...config, format }, fields, async ({ body }) => {
        const request = JSON.parse(body);
        const [instructions, user] = request.messages;
        const sent = JSON.parse(user.content);
        assert.equal(sent.videoTitle, videoTitle, "keep unfamiliar tags for the model");
        assert.equal(sent.collectionTitle, "", "the same heading is not independent evidence");
        assert.equal(sent.partTitle, fields.partTitle);
        assert.match(instructions.content, /观看方式.*按普通视频判断/);
        assert.match(instructions.content, /取代了正片时才填 commentary/);
        assert.match(instructions.content, /episodeSpan.*当前 P/);
        if (format === "json_schema") {
          const schema = request.response_format.json_schema.schema;
          assert.ok(schema.required.includes("episodeSpan"));
          const [span, empty] = schema.properties.episodeSpan.anyOf;
          assert.equal(span.additionalProperties, false);
          assert.deepEqual(span.required, ["start", "end", "evidence"]);
          assert.equal(empty.type, "null");
        }
        return { status: 200, text: reply(multi) };
      });
      assert.deepEqual(clone(result), multi);
    }
    const run = (sample, expected) => api.runAiRecognition(config, sample, async () => ({ status: 200, text: reply(expected) }));
    const seasons = { ...fields, playlistMatch: { ...fields.playlistMatch, partCount: 3,
      parts: ["第一季1-12", "第二季1-12", fields.partTitle] } };
    const mistaken = { first: 3, last: 3, choice: 1, episode: 1, segments: 1 };
    assert.deepEqual(clone(await run(seasons, { ...multi, ranges: [mistaken] })), multi);
    await assert.rejects(run(seasons, { ...multi, ranges: [{ ...mistaken, episode: 13 }] }));
    await assert.rejects(run(seasons, { ...multi, ranges: [mistaken], episodeSpan: null }));
    const tail = { ...multi, episodeSpan: { start: 7, end: 12, evidence: "第七回一路看到季终" } };
    const last = { ...fields, partTitle: "下半场 · 第七回一路看到季终" };
    assert.deepEqual(clone(await run(last, tail)), tail);
    const single = { ...multi, videoKind: "single", episodeSpan: null };
    assert.deepEqual(clone(await run({ ...fields, partTitle: "第7话 reaction" }, single)), single);
    const legacy = { choice: 1, videoKind: "multi", ranges: [] };
    assert.deepEqual(clone(await run(fields, legacy)), legacy);
    for (const change of [{ start: 0 }, { start: 1.5 }, { start: 12 }, { end: 13 }, { end: "12" },
      { evidence: "" }, { evidence: "第1-5季" }, { evidence: "1~12" }, { id: 42 }]) {
      await assert.rejects(run(fields, { ...multi, episodeSpan: { ...multi.episodeSpan, ...change } }), { errorKind: "invalid-video" });
    }
    for (const change of [{ choice: null }, { videoKind: "commentary" }, { videoKind: "single" }, { extra: true }]) {
      await assert.rejects(run(fields, { ...multi, ...change }));
    }
    await assert.rejects(run({ ...fields, playlistMatch: { ...fields.playlistMatch, includeEpisodeSpan: false } }, multi));
    const one = { ...fields, videoTitle: "第三季1-12", partTitle: "", partNumber: 1,
      playlistMatch: { ...fields.playlistMatch, partCount: 1 } };
    assert.deepEqual(clone(await run(one, multi)), multi);
  });

  test(platform + ": title recovery sends only the cleaned query and season with the ordinary candidate schema", () => {
    const { title, keyword, related } = require("./fixtures/ai-recovery.json");
    const candidates = related.map(row => ({ title: row.name, titleCn: row.name_cn, episodes: row.eps }));
    const body = recovery => api.aiChatBody(config, { videoTitle: title, partNumber: 1,
      playlistMatch: { firstPart: 1, partCount: 25, parts: [], candidates, recovery } });
    const request = JSON.parse(body({ keyword: keyword + " BV1wnUizLE8M https://example.org/private", season: 2,
      id: 325585, progress: "private" }));
    assert.deepEqual(JSON.parse(request.messages[1].content).playlistMatch.recovery, { keyword, season: 2 });
    assert.doesNotMatch(request.messages[1].content, /325585|private|BV1wnUizLE8M/);
    assert.match(request.messages[0].content, /第2部分.*不表示第二季/);
    assert.match(request.messages[0].content, /学习资料.*连续集号.*同季各篇/);
    assert.doesNotMatch(JSON.parse(body(undefined)).messages[0].content, /番名纠正/);
    assert.deepEqual(request.response_format.json_schema.schema.properties.choice.enum, [1, 2, null]);
    for (const bad of [null, { keyword, season: 0 }, { keyword, season: "2" }, { keyword, season: 100 },
      { keyword: "https://example.org", season: 2 }]) assert.throws(() => body(bad), /无效/);
  });

  test(platform + ": only a completed but unusable title answer permits fallback candidate review", () => {
    const recover = err => err.errorKind === "unrecognized-title";
    for (const title of ["", null, "未知", "unknown"]) {
      assert.throws(() => api.parseAiResponse(reply({ ...examples[0].expected, kind: "unknown", title })), recover);
    }
    assert.throws(() => api.parseAiResponse(reply({})), recover);
    assert.throws(() => api.parseAiResponse(reply({}), 2), err => !recover(err));
    assert.throws(() => api.parseAiResponse(reply({}), 0, { episodes: [12] }), err => !recover(err));
    for (const failure of ["", "{}", reply({}).replace('"stop"', '"length"'),
      JSON.stringify({ choices: [{ message: { refusal: "refused", content: "{}" } }] })]) {
      assert.throws(() => api.parseAiResponse(failure), err => !recover(err));
    }
    assert.equal(api.parseAiResponse(reply({ ...examples[0].expected, kind: "main", title: "Unknown" })).title, "Unknown");
  });

  test(platform + ": playlist cannot silently renumber missing parts or accept excess input", () => {
    const row = { title: "某番", episodes: 12 };
    const playlistMatch = { candidates: [row], firstPart: 1, partCount: 2, parts: ["01", "02"] };
    const input = { videoTitle: "某番", partNumber: 2, playlistMatch };
    for (const bad of [{ partCount: 3 }, { partCount: 0 }, { partCount: 10001, parts: [] },
      { firstPart: 0 }, { firstPart: 2, parts: [] }, { parts: ["01", " "] }, { parts: ["01", { cid: 101 }] },
      { parts: ["01", "https://example.org/private"] }, { parts: Array(201).fill("01"), partCount: 201 },
      { candidates: [] }, { candidates: [null] }, { candidates: Array(9).fill(row) }, { candidates: [{ episodes: 1 }] },
      ...[0, "1", 1.5, 10000].map(episodes => ({ candidates: [{ ...row, episodes }] }))]) {
      assert.throws(() => api.aiChatBody(config, { ...input, playlistMatch: { ...playlistMatch, ...bad } }));
    }
    assert.throws(() => api.aiChatBody(config, { ...input, partNumber: 3 }));
    assert.throws(() => api.aiChatBody(config, { ...input, chapterMatch: {} }));
  });

  test(platform + ": playlist validates absolute tail positions, split counts, skipped parts and per-subject totals", async () => {
    const parts = ["第37话预告", "花絮", "38上", "38下", "39上", "39下", "40（补档）"];
    const candidates = [{ titleCn: "某番 第二季", episodes: 12 }, { titleCn: "某番 第三季", episodes: 3 }];
    const input = { videoTitle: "某番", partNumber: 45, playlistMatch: { candidates, firstPart: 39, partCount: 45, parts } };
    const row = { first: 41, last: 44, choice: 2, episode: 1, segments: 2 };
    const last = { first: 45, last: 45, choice: 2, episode: 3, segments: 1 };
    const expected = { choice: 2, videoKind: "single", ranges: [row, last] };
    const run = result => api.runAiRecognition(config, input, async () => ({ status: 200, text: reply(result) }));
    assert.deepEqual(clone(await run(expected)), expected);
    for (const bad of [{ choice: 1 }, { choice: 0 }, { choice: 3 }, { choice: "2" }, { choice: 547888 },
      { videoKind: "unknown" }, { videoKind: "multi" }, { videoKind: "commentary" }, { ranges: null }, { extra: "private" },
      { ranges: [null] }, { ranges: [row, row] }, { ranges: [last, row] }, { ranges: [row, { ...last, episode: 2 }] }]) {
      await assert.rejects(run({ ...expected, ...bad }));
    }
    for (const bad of [{ first: 38 }, { first: 45 }, { last: 46 }, { last: 43 }, { last: 42.5 }, { choice: "2" },
      { choice: 3 }, { choice: null }, { episode: 3 }, { episode: 0 }, { episode: 1.5 }, { segments: 0 }, { segments: 9 },
      { segments: "2" }, { episodeId: 123 }]) {
      await assert.rejects(run({ ...expected, ranges: [{ ...row, ...bad }] }));
    }
    await assert.rejects(api.runAiRecognition(config, input, async () => {
      candidates[1].episodes = 99;
      parts.push("41");
      return { status: 200, text: reply({ ...expected, ranges: [{ ...last, last: 46 }] }) };
    }));
  });

  test(platform + ": normalize URLs and bind saved credentials to their exact endpoint", () => {
    for (const enabled of [undefined, false, 1, "true"]) assert.equal(api.aiSettings({ ...config, enabled }).enabled, false);
    assert.equal(api.aiSettings(config).enabled, true);
    assert.equal(api.aiEndpoint("https://fixture.invalid"), config.endpoint);
    assert.equal(api.aiEndpoint("http://localhost:8100/proxy/v1/"), "http://localhost:8100/proxy/v1/chat/completions");
    assert.equal(api.aiEndpoint("http://[::1]:3000/chat/completions"), "http://[::1]:3000/chat/completions");
    assert.equal(api.aiSettings({ ...config, endpoint: "https://fixture.invalid/v1/", key: "" }, config).key, config.key);
    assert.throws(() => api.aiEndpoint("https://*.invalid/v1"));
    for (const endpoint of ["http://example.org", "file:///local", "https://a@b.invalid", "https://host/?q=value",
      "https://host/#test", "https://fixture.invalid/other", "https://other.invalid"]) {
      assert.throws(() => api.aiSettings({ ...config, endpoint, key: "" }, config));
    }
    assert.throws(() => api.aiSettings({ ...config, endpoint: "https://api.openai.com", key: "" }));
    assert.throws(() => api.aiSettings({ ...config, key: "a\nb" }));
    assert.equal(api.aiSettings({ ...config, effort: "adaptive" }).effort, "adaptive");
    for (const effort of ["bad value", "high\n", "x".repeat(33), null, 1]) {
      assert.throws(() => api.aiSettings({ ...config, effort }));
    }
    assert.throws(() => api.aiSettings({ ...config, model: "  " }));
    assert.throws(() => api.aiSettings({ ...config, format: "bad" }));
  });

  test(platform + ": private fields are dropped, compatibility options omit unsupported parameters", () => {
    const settings = { ...config, model: "vendor/test-model", effort: "", format: "prompt" };
    const fields = { pageTitle: "x BV1XqUFzoEVb https://example.org/p?tracking=1", videoTitle: "x".repeat(400),
      partNumber: 0, selectedVideo: {}, token: config.key, cookies: "fake", home: "private" };
    const request = JSON.parse(api.aiChatBody(settings, fields));
    assert.equal(request.model, settings.model);
    assert.ok(!("reasoning_effort" in request || "response_format" in request));
    assert.deepEqual(JSON.parse(request.messages[1].content), { pageTitle: "x", videoTitle: "x".repeat(240),
      selectedVideo: "", collectionTitle: "", seriesTitle: "", partTitle: "", partNumber: null, episodeLabel: "" });
    const json = JSON.parse(api.aiChatBody({ ...settings, format: "json_object", effort: "none" }, fields));
    assert.equal(json.reasoning_effort, "none");
    assert.deepEqual(json.response_format, { type: "json_object" });
    assert.throws(() => api.aiChatBody(settings, { partNumber: 5 }));
  });

  test(platform + ": validate nullable fields, decimals and malformed or incomplete replies", () => {
    const item = examples[0].expected;
    for (const episode of [null, 0, 1.5]) assert.equal(api.parseAiResponse(reply({ ...item, episode })).episode, episode);
    for (const bad of [{ episode: "59" }, { episode: -1 }, { kind: "wrong" }, { season: 1.5 },
      { title: " " }, { title: "https://example.org" }, { episodeTitle: undefined }]) {
      assert.throws(() => api.parseAiResponse(reply({ ...item, ...bad })));
    }
    for (const invalid of ["", "null", "{}", "<html>", reply(item).replace('"stop"', '"length"')]) {
      assert.throws(() => api.parseAiResponse(invalid), /格式/);
    }
  });

  test(platform + ": service errors and reflected credentials never reach the panel or trigger retries", async () => {
    for (const status of [408, 504]) {
      await assert.rejects(api.runAiRecognition(config, examples[0].fields, async () => ({ status, text: "" })), /超时/);
    }
    assert.throws(() => api.parseAiResponse(reply({ ...examples[0].expected, title: "" })), /未识别番名/);
    for (const status of [200, 400, 401, 403, 404, 429, 503]) {
      let attempts = 0;
      await assert.rejects(api.runAiRecognition(config, examples[0].fields, async () => {
        attempts++;
        return { status, text: reply({ ...examples[0].expected, title: config.key }) };
      }), error => !error.errorKind && !error.message.includes(config.key));
      assert.equal(attempts, 1);
    }
  });
}

test("userscript transport is anonymous, disallows redirects and does not pass error bodies to the panel", async () => {
  const api = from(user, ["sendAiRequest"], {
    GM_xmlhttpRequest(request) {
      assert.equal(request.anonymous, true);
      assert.equal(request.redirect, "error");
      assert.equal(request.method, "POST");
      assert.equal(request.headers.Authorization, "Bearer " + config.key);
      request.onload({ status: 403, responseText: "private" });
    },
  });
  const response = await api.sendAiRequest({ url: config.endpoint, key: config.key, body: "{}" });
  assert.deepEqual(clone(response), { status: 403, text: "" });
});

test("extension workers ignore tab-supplied endpoints and messages, require permission and never send cookies", async () => {
  const event = { addListener() {} };
  const requests = [];
  const whitelist = JSON.stringify([examples[0].bvid]);
  let listener, allowed = false, enabled = false, savedList = whitelist, model = config.model, replacement;
  const chrome = {
    runtime: { id: "fixture", onMessage: { addListener(fn) { listener = fn; } }, onInstalled: event, onStartup: event },
    commands: { onCommand: event }, windows: { onFocusChanged: event },
    tabs: { onActivated: event, onUpdated: event, onRemoved: event },
    storage: { local: { get: async () => ({ "biligumi.ai": { ...config, enabled, model }, "biligumi.whitelist": savedList }) } },
    permissions: { contains: async ({ origins }) => allowed && origins.join() === "https://fixture.invalid/*" },
  };
  runInSandbox(worker, { chrome, URL, setTimeout, clearTimeout, AbortController, TextDecoder,
    fetch: async (url, init) => {
      requests.push({ url, init });
      if (replacement) model = replacement;
      return new Response(reply(examples[0].expected));
    },
  });
  const url = "https://www.bilibili.com/video/" + examples[0].bvid;
  const status = () => new Promise(resolve => listener({ type: "biligumi-ai-status" },
    { id: "fixture", tab: { id: 1, url }, url, frameId: 0 }, resolve));
  const get = chrome.storage.local.get;
  chrome.storage.local.get = async () => { throw new Error("fixture unavailable"); };
  assert.deepEqual(clone(await status()), { ok: false, error: "暂时无法读取 AI 设置。" });
  chrome.storage.local.get = get;
  assert.deepEqual(clone(await status()), { ok: true, enabled: false });
  const send = (sender = {}) => new Promise(resolve => listener({
    type: "biligumi-ai-title", url: "https://other.invalid", messages: ["private"], model: "different",
    fields: { ...examples[0].fields, cookie: "private" }, whitelist,
  }, { id: "fixture", tab: { id: 1, url }, url, frameId: 0, ...sender }, resolve));
  assert.equal((await send()).ok, false);
  allowed = true;
  assert.equal((await send()).ok, false);
  enabled = true;
  assert.deepEqual(clone(await status()), { ok: true, enabled: true });
  savedList = "[]";
  assert.equal((await send()).ok, false);
  savedList = whitelist;
  for (const sender of [{ frameId: 1 }, { id: "foreign" }, { url: "https://bgm.tv/subject/101" }, { tab: null }]) {
    assert.equal((await send(sender)).ok, false);
  }
  assert.deepEqual(requests, []);
  const response = await send();
  assert.deepEqual(clone(response), { ok: true, recognition: examples[0].expected });
  assert.equal(requests.length, 1);
  const { init } = requests[0];
  assert.equal(requests[0].url, config.endpoint);
  assert.equal(init.credentials, "omit");
  assert.equal(init.redirect, "error");
  assert.equal(init.referrerPolicy, "no-referrer");
  assert.equal(init.headers.Authorization, "Bearer " + config.key);
  assert.equal(JSON.parse(init.body).model, config.model);
  assert.ok(!init.body.includes("private"));
  assert.ok(!init.body.includes(examples[0].bvid));
  replacement = "another-model";
  const obsolete = await send();
  assert.deepEqual(clone(obsolete), { ok: false, error: "AI 配置已改变，请重新识别。" });
  assert.equal(requests.length, 2, "a stale reply does not replay the request against a different model");
  assert.equal((await send()).ok, true);
  assert.equal(JSON.parse(requests.at(-1).init.body).model, replacement);
});

test("extension preload and storage mirror keep the AI key out of the page cache", () => {
  const storageCache = {};
  let listener;
  const api = from(content, ["preloadChromeStorage", "bindStorageMirrorUpdates"], {
    storageCache, STORAGE: { token: "biligumi.token" }, isChromeStorageAvailable: () => true,
    chrome: { runtime: {}, storage: {
      local: { get(keys, done) { assert.deepEqual([...keys], ["biligumi.token"]); done({ "biligumi.token": "ok" }); } },
      onChanged: { addListener(fn) { listener = fn; }, removeListener() {} },
    } },
  });
  api.preloadChromeStorage(null, ok => assert.equal(ok, true));
  api.bindStorageMirrorUpdates();
  listener({ "biligumi.ai": { newValue: config } }, "local");
  assert.deepEqual(storageCache, { "biligumi.token": "ok" });
});

for (const [platform, source] of [["userscript", user], ["extension", content]]) {
  test(platform + ": a censored title can use at most two unambiguous sequels and never supplies a model-generated ID", async () => {
    const { keyword, hits, links, related } = require("./fixtures/ai-recovery.json");
    const calls = [];
    const responses = new Map([
      ["/v0/subjects/325585/subjects", links], ["/v0/subjects/373247", related[0]],
      ["/v0/subjects/373247/subjects", related[0].relations], ["/v0/subjects/444557", related[1]],
    ]);
    const api = from(source, ["getAiTitleRecovery", "getAiEchoRecovery", "aiRecoveryStem", "aiRecoveryChoiceAllowed",
      "expandAiTitleCandidates", "getTitleSeasonNumber", "getTitleSeasonEvidence", "parseChineseTitleNumber",
      "parseChineseNumber", "parseBangumiSubjectId"], {
      getInlineAutoPreviewKeyword: () => keyword,
      bgmRequest: async path => { calls.push(path); return responses.get(path); },
    });
    const recovery = api.getAiTitleRecovery();
    assert.deepEqual(clone(recovery), { keyword, season: 2 });
    for (const title of ["无-转第二季", "无转", "学习资料第二季", "无转 S2"]) {
      assert.deepEqual(clone(api.getAiEchoRecovery({ title })), clone(recovery));
    }
    assert.equal(api.getAiEchoRecovery({ title: "无职转生 第二季" }), null);
    assert.equal(api.getAiEchoRecovery({ title: "无转 第三季" }), null);
    assert.equal(api.aiRecoveryChoiceAllowed(hits[0], recovery), false);
    assert.equal(api.aiRecoveryChoiceAllowed({ ...related[0], name: "Example S3" }, recovery), false);
    const expand = (list, live = () => true) => api.expandAiTitleCandidates(list, recovery, 25, live);
    const pool = await expand(hits);
    assert.deepEqual(calls, [...responses.keys()]);
    assert.deepEqual(clone(pool).map(row => row.id), [...hits.slice(0, 6), ...related].map(row => row.id));
    calls.length = 0;
    assert.equal(await expand(pool), pool);
    const unrelated = [hits[1]];
    assert.equal(await expand(unrelated), unrelated);
    assert.equal(await expand(hits, () => false), hits);
    assert.equal(calls.length, 0);
    assert.equal(await expand(hits, () => !calls.length), hits);
    assert.equal(calls.length, 1);
    for (const ambiguous of [[], [...links, links[1]], [{ ...links[1], id: "373247" }],
      [{ ...links[1], name: "", name_cn: "其他 第二季" }], [{ ...links[1], id: hits[0].id }]]) {
      responses.set("/v0/subjects/325585/subjects", ambiguous);
      assert.equal(await expand(hits), hits);
    }
  });

  test(platform + ": fill a missing season without leaking part titles or displacing either half of a covered season", async () => {
    const calls = [];
    const series = "示例动画";
    const row = (id, name) => ({ id, type: 2, name_cn: name });
    const results = [row(1, series), row(2, series + " 第二季"), row(3, series + " 第二季 后篇"),
      row(4, series + " 第三季 前篇"), row(5, series + " 第三季 后篇"),
      row(6, series + " 剧场版"), row(7, "另一部动画 第四季"), row(8, "剪辑版")];
    const first = row(9, series + " 第四季 上篇"), second = row(10, series + " 第四季 下篇");
    const menu = { partNo: 1, parts: ["第三季1", "第四季1", "第四季12 私有备注", "第二季1"] };
    const api = from(source, ["supplementAiPlaylistSeasons", "aiRecoveryStem", "getTitleSeasonNumber", "getTitleSeasonEvidence",
      "parseChineseTitleNumber", "parseChineseNumber", "parseSubjectSearchResults"], {
      bgmRequest: async (path, options) => {
        calls.push([path, options.body.keyword]);
        return { data: [row(11, "其他作品 第四季"), first, first, second, results[0]] };
      },
    });
    const expand = (list, live = () => true) => api.supplementAiPlaylistSeasons(list, series, menu, live);
    const pool = await expand(results);
    assert.deepEqual(clone(pool).map(item => item.id), [1, 2, 3, 4, 5, 6, 9, 10]);
    assert.deepEqual(calls, [["/v0/search/subjects?limit=8", series + " 第四季"]]);
    assert.equal(await expand(pool), pool);
    assert.equal(await expand(results, () => false), results);
    assert.equal(calls.length, 1);
    assert.equal(await expand(results, () => calls.length === 1), results);
    assert.equal(calls.length, 2);
  });

  test(platform + ": split season retries only the candidate order and rejects stale lists, permissions and dates", async () => {
    const { bvid, title, pages, subjects } = require("./fixtures/ai-split-season.json");
    const keyword = "从零开始的异世界生活 第四季";
    const state = { whitelist: [bvid], routeSelectionKey: "/video/" + bvid, accountVersion: 1,
      nonMainResults: structuredClone(subjects), nonMainKeyword: keyword };
    const context = { bvid, collectionTitle: title, seasonKey: "default", seasonNo: null,
      groupStart: 1, groupEnd: 19, partCount: 19, partNo: 12, episodeNo: 12, title: "12",
      sourceEpisodes: pages.map(({ page, part }) => ({ partNo: page, episodeNo: page, title: part })) };
    const tasks = new Set(), calls = [], submitted = [];
    let panel, failure = true, choice = 2, raw = JSON.stringify([bvid]);
    const scope = from(source, ["createAiTitles", "isPromotionOrClipTitle", "aiSearchTerms", "preserveAiTitleLanguage", "escapeHtml", "getAiEchoRecovery", "aiRecoveryStem",
      "getAiPlaylistSource", "aiPlaylistRangeAt", "aiPlaylistCandidates", "mergeAiPlaylistTail", "validateAiPlaylistLabels", "aiPlaylistNumber", "aiPlaylistMedia",
      "getCollectionInferenceSeasonInfo", "getCollectionInferenceAirDay", "parseChineseNumber"], {
      getVideoPartListNodes: () => context.sourceEpisodes, getVideoPartNodeTitle: row => row.title,
      getActiveVideoElement: () => null, getLongVideoDurationSeconds: () => 1440, LONG_VIDEO_MIN_DURATION_SECONDS: 7200,
      parseCollectionPartTitle: () => null, aiPlaylistExtra: title => title.includes("预告"),
      state, document: { hidden: false, addEventListener() {} },
      window: { setTimeout(fn) { tasks.add(fn); return fn; }, clearTimeout(fn) { tasks.delete(fn); } },
      render() { panel?.sync(); }, readAiEnabled: () => true, watchAiSettings() {},
      isSupportedWatchPage: () => true, isWhitelistedPage: list => list.includes(bvid),
      STORAGE: { whitelist: "list" }, readValueFresh: async () => raw, getPageTitle: () => title,
      parseList: JSON.parse, storedWhitelistText: value => value, getCurrentRouteSelectionKey: () => state.routeSelectionKey,
      isOfficialBangumiPage: () => false, isVideoCollectionSelectionAheadOfRoute: () => false,
      getCurrentVideoPartContext: () => context, getCurrentCollectionPartContext: () => context, getCollectionMappingRules: () => [],
      collectAiTitleFields: () => ({ videoTitle: title, partTitle: "12", partNumber: 12 }),
      async requestAiTitle(fields) {
        calls.push(fields.playlistMatch ? "season" : "title");
        if (!fields.playlistMatch) return { kind: "compilation", title: keyword, season: 4, episode: null };
        submitted.push(clone(fields.playlistMatch));
        if (failure) throw new Error("AI 请求超时");
        if (fields.playlistMatch.firstPart === 18) return { choice: 2, videoKind: "single", ranges: [] };
        const first = await choice;
        const split = first === 1 ? 11 : 8;
        return { choice: 3 - first, videoKind: "single", ranges: [
          { choice: first, first: 1, last: split, episode: 1, segments: 1 },
          { choice: 3 - first, first: split + 1, last: 19, episode: 1, segments: 1 },
        ] };
      },
    });
    const flush = async () => {
      await new Promise(setImmediate);
      for (let i = 0; i < 10 && tasks.size; i++) {
        const fn = tasks.values().next().value;
        tasks.delete(fn);
        fn();
        await new Promise(setImmediate);
      }
      assert.equal(tasks.size, 0);
    };
    panel = scope.createAiTitles();
    await flush();
    assert.match(panel.footer(), /AI 超时/);
    assert.equal(panel.keyword(), keyword);
    assert.deepEqual(calls, ["title", "season"]);
    failure = false;
    panel.retry();
    await flush();
    assert.match(panel.footer(), /未识别分篇/, "a model reversing the release dates cannot set the order");
    assert.equal(panel.preview().ranges, undefined);
    choice = 1;
    panel.retry();
    await flush();
    assert.equal(panel.footer(), "");
    assert.equal(panel.preview().preferred.id, subjects[1].id);
    assert.deepEqual(clone(panel.preview().ranges[1]), { choice: 2, first: 12, last: 19, episode: 1, segments: 1 });
    assert.deepEqual(calls, ["title", "season", "season", "season"]);
    context.sourceEpisodes.push({ partNo: 20, episodeNo: 20, title: "花絮" });
    context.partCount = 20;
    panel.sync();
    await flush();
    assert.equal(submitted.length, 4);
    assert.deepEqual(submitted.at(-1).parts, ["18", "19", "花絮"]);
    assert.equal(panel.preview().preferred.id, subjects[1].id);
    assert.equal(panel.preview().ranges[1].last, 19);
    context.sourceEpisodes.pop();
    context.partCount = 19;
    const stale = Promise.withResolvers();
    choice = stale.promise;
    await panel.refreshSettings();
    await flush();
    const seasonCalls = submitted.length;
    assert.equal(panel.bindingPending(), true);
    context.sourceEpisodes[18].title = "预告";
    assert.equal(panel.bindingPending(), false, "a changed menu invalidates the pending recommendation");
    stale.resolve(1);
    await flush();
    assert.equal(panel.preview(), null);
    assert.equal(submitted.length, seasonCalls, "replaced rows must not trigger an automatic retry");
    context.sourceEpisodes[18].title = "19";
    assert.equal(panel.preview(), null, "restoring a row cannot revive the discarded request");
    raw = "[]";
    await panel.preparePreview(true);
    await flush();
    assert.equal(submitted.length, seasonCalls);
    assert.equal(panel.preview(), null);
  });

  test(platform + ": only explicit video, uploader or series matches can authorize AI", () => {
    const location = new URL("https://www.bilibili.com/video/" + examples[0].bvid + "/?from=channel");
    const state = { pageKey: location.pathname };
    const api = from(source, ["matchesWhitelistEntry", "isWhitelistedPage", "getWhitelistCandidates",
      "normalizeWhitelistToken", "getBvIdFromUrl", "sanitizeWhitelistToken", "isSuspiciousWhitelistToken"], {
      location, state, getPageOwnerInfo: () => ({ mid: "123456", name: "测试频道" }),
    });
    const permitted = value => api.isWhitelistedPage([value], true);
    assert.equal(api.isWhitelistedPage(["channel"]), true);
    assert.equal(permitted("channel"), false);
    assert.equal(permitted("123"), false);
    assert.equal(permitted("123456"), true);
    assert.equal(permitted("测试频道"), true);
    assert.equal(permitted(examples[0].bvid), true);
    assert.equal(permitted(examples[1].bvid), false);
    location.href = "https://www.bilibili.com/bangumi/play/ss421";
    state.pageKey = "bili:ss421|section:SP";
    assert.equal(permitted("bili:ss42"), false);
    assert.equal(permitted("bili:ss421"), true);
    assert.equal(permitted("/bangumi/play/ss421"), true);
  });

  test(platform + ": auto recognition respects whitelist removal, tab visibility, SS episode changes and disabling", async () => {
    const state = { whitelist: [], routeSelectionKey: "/bangumi/play/ss42", accountVersion: 1 };
    const document = { hidden: false, addEventListener(event, fn) { this[event] = fn; } };
    const timers = new Map();
    let id = 0, enabled = true, raw = "[]", episode = "ep31", panel, changed, recheck, readFailed = false;
    const calls = [];
    const response = Promise.withResolvers();
    const api = from(source, ["isPromotionOrClipTitle", "aiSearchTerms", "preserveAiTitleLanguage", "getAiPartEpisodeHint", "createAiTitles", "escapeHtml", "parseBangumiSubjectId", "getAiEchoRecovery", "aiRecoveryStem"], {
      state, document, STORAGE: { whitelist: "list" },
      window: { setTimeout(callback) { timers.set(++id, callback); return id; }, clearTimeout(key) { timers.delete(key); } },
      watchAiSettings(reset, refresh) { changed = reset; recheck = refresh; },
      readAiEnabled: () => enabled, render() { panel?.sync(); },
      isWhitelistedPage: (list, explicit) => explicit && list.includes("bili:ss42"),
      isSupportedWatchPage: () => true, isOfficialBangumiPage: () => true,
      getCurrentRouteSelectionKey: () => state.routeSelectionKey,
      getOfficialBangumiPlayingSectionTitle() {}, getCurrentVideoProgressKey: () => episode,
      readValueFresh: async () => { if (readFailed) throw new Error("read failed"); return raw; },
      parseList: JSON.parse, storedWhitelistText: value => value,
      collectAiTitleFields: () => ({ videoTitle: "动画", selectedVideo: episode }),
      async requestAiTitle(fields, confirmed) {
        assert.equal(confirmed, JSON.stringify(["bili:ss42"]));
        calls.push(fields.selectedVideo);
        if (episode === "ep32") return response.promise;
        return examples[0].expected;
      },
    });
    const flush = async () => {
      await new Promise(setImmediate);
      for (let i = 0; i < 8 && timers.size; i++) {
        const [key, fn] = timers.entries().next().value;
        timers.delete(key);
        fn();
        await new Promise(setImmediate);
      }
      assert.equal(timers.size, 0);
    };
    panel = api.createAiTitles();
    await flush();
    panel.retry();
    assert.equal(panel.footer(), "");
    assert.equal(panel.keyword(), undefined);
    assert.deepEqual(calls, []);
    document.hidden = true;
    raw = JSON.stringify(["bili:ss42"]);
    await recheck();
    await flush();
    assert.deepEqual(calls, []);
    document.hidden = false;
    document.visibilitychange();
    assert.equal(panel.keyword(), "");
    await flush();
    assert.deepEqual(calls, ["ep31"]);
    assert.equal(panel.keyword(), "猫猫的自言自语");
    assert.equal(panel.episodeId(), undefined, "an unbound result cannot select a chapter");
    panel.sync();
    await flush();
    assert.deepEqual(calls, ["ep31"]);
    episode = "ep32";
    panel.sync();
    await flush();
    assert.deepEqual(calls, ["ep31", "ep32"]);
    assert.equal(panel.bindingPending(), true);
    episode = "ep33";
    assert.equal(panel.bindingPending(), false, "the old episode must not hold controls on the new episode");
    episode = "ep32";
    enabled = false;
    await changed();
    assert.equal(panel.bindingPending(), false, "disabling recognition releases controls before the old response arrives");
    response.resolve(examples[0].expected);
    await flush();
    assert.equal(panel.footer(), "");
    assert.equal(panel.keyword(), undefined);
    enabled = true;
    await changed();
    // The cached whitelist still matches. Storage changed before its event.
    raw = "[]";
    await flush();
    panel.retry();
    assert.equal(panel.footer(), "");
    assert.deepEqual(calls, ["ep31", "ep32"]);
    raw = JSON.stringify(["bili:ss42"]);
    await recheck();
    readFailed = true;
    await flush();
    assert.equal(panel.keyword(), undefined);
    assert.deepEqual(calls, ["ep31", "ep32"]);

    readFailed = false;
    await changed();
    await flush();
    assert.equal(calls.length, 3, "re-enabling cannot reuse a response from before revocation");
    episode = "ep33";
    assert.equal(panel.footer(), "");
    episode = "ep32";
    panel.sync();
    await flush();
    assert.equal(panel.keyword(), "猫猫的自言自语");
    assert.equal(calls.length, 3, "an immediate return can reattach to the same request");
    await panel.retry();
    await flush();
    assert.equal(calls.length, 4, "a deliberate retry always gets a new response");
    state.accountVersion++;
    panel.sync();
    await flush();
    assert.equal(calls.length, 5, "even an identical title request belongs to its original account");
  });

  test(platform + ": a missed whitelist or settings change retires only obsolete AI requests", async () => {
    for (const change of ["list", "disabled", "unrelated", "focus", "read error"]) {
      const state = { whitelist: ["bili:ss42"], routeSelectionKey: "/bangumi/play/ss42", accountVersion: 1 };
      const timers = new Set(), reply = Promise.withResolvers();
      let raw = JSON.stringify(state.whitelist), enabled = true, readsFail = false, count = 0, panel;
      const api = from(source, ["isPromotionOrClipTitle", "aiSearchTerms", "preserveAiTitleLanguage", "getAiPartEpisodeHint",
        "createAiTitles", "getAiEchoRecovery", "aiRecoveryStem"], {
        state, STORAGE: { whitelist: "list" }, document: { hidden: false, addEventListener() {} },
        window: { setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout(fn) { timers.delete(fn); } },
        watchAiSettings() {}, readAiEnabled: () => enabled, render() { panel?.sync(); }, escapeHtml: String,
        isWhitelistedPage: list => list.includes("bili:ss42"),
        isSupportedWatchPage: () => true, isOfficialBangumiPage: () => true,
        getCurrentRouteSelectionKey: () => state.routeSelectionKey,
        getOfficialBangumiPlayingSectionTitle() {}, getCurrentVideoProgressKey: () => "ep31",
        readValueFresh: async () => { if (readsFail) throw new Error("unavailable"); return raw; },
        parseList: JSON.parse, storedWhitelistText: value => value,
        collectAiTitleFields: () => ({ videoTitle: "动画", selectedVideo: "ep31" }),
        requestAiTitle() { count++; return reply.promise; },
      });
      const settle = async () => {
        await new Promise(setImmediate);
        for (let i = 0; i < 10 && timers.size; i++) {
          const [fn] = timers;
          timers.delete(fn);
          fn();
          await new Promise(setImmediate);
        }
        assert.equal(timers.size, 0, change);
      };
      panel = api.createAiTitles();
      await settle();
      assert.equal(count, 1, change);
      if (change === "list") raw = "[]";
      if (change === "disabled") enabled = false;
      if (change === "read error") readsFail = true;
      if (change === "unrelated") raw = JSON.stringify([...state.whitelist, "other"]);
      if (change === "focus") await panel.reconcileAccess();
      reply.resolve(examples[0].expected);
      await settle();
      const keep = change === "unrelated" || change === "focus";
      assert.equal(panel.keyword(), keep ? "猫猫的自言自语" : undefined, change);
      assert.equal(panel.footer(), "", change);
      assert.equal(count, 1, change);
      raw = '["bili:ss42"]';
      readsFail = false;
      enabled = true;
      await panel.reconcileAccess();
      await settle();
      await panel.reconcileAccess();
      await settle();
      if (change === "read error") {
        assert.equal(count, 1, "rechecking storage does not repeat a paid request");
        assert.equal(panel.keyword(), undefined);
        assert.match(panel.footer(), /ai-recognize/);
        await panel.retry();
        await settle();
      }
      assert.equal(panel.keyword(), "猫猫的自言自语");
      assert.equal(count, keep ? 1 : 2, change);
    }
  });

  test(platform + ": AI can highlight an episode but cannot switch the progress write to it", () => {
    let suggested = 32;
    const state = { currentEpisodeNo: 1, currentEpisodeNumberSource: "label", aiTitles: { episodeId: () => suggested } };
    const episodes = [{ id: 31, sort: 1 }, { id: 32, sort: 2 }];
    const api = from(source, ["getCurrentNormalEpisode", "getEpisodeDisplayNo", "getEpisodeSortValue"], {
      state, isCurrentVideoAutoProgressDisabled: () => false, getEpisodeLabelLocalNo: n => n,
    });
    assert.equal(api.getCurrentNormalEpisode(episodes, true).id, 32);
    assert.equal(api.getCurrentNormalEpisode(episodes), null);
    assert.equal(api.getCurrentNormalEpisode([...episodes, { id: 33, sort: 2 }], true).id, 32);
    assert.equal(api.getCurrentNormalEpisode(episodes.slice(0, 1), true), null);
    suggested = 31;
    assert.equal(api.getCurrentNormalEpisode(episodes).id, 31);
    suggested = null;
    assert.equal(api.getCurrentNormalEpisode(episodes, true), null);
    assert.equal(api.getCurrentNormalEpisode(episodes), null);
    suggested = undefined;
    assert.equal(api.getCurrentNormalEpisode(episodes, true).id, 31);
    assert.equal(api.getCurrentNormalEpisode(episodes).id, 31);
    suggested = 32;
    state.currentEpisodeNumberSource = "ordinal";
    assert.equal(api.getCurrentNormalEpisode(episodes, true).id, 31);
    assert.equal(api.getCurrentNormalEpisode(episodes).id, 31);
  });

  test(platform + ": the official AI input has a real label, never a fabricated label from the list position", () => {
    const state = { officialBangumiPlayingSection: null };
    const api = from(source, ["getActiveEpisodeText", "collectAiTitleFields"], {
      state, getBvIdFromUrl: () => "", getCurrentPartNoFromUrl: () => null, getActiveEpisodeNodeText: () => "",
      isOfficialBangumiPage: () => true, getOfficialBangumiPlayingSectionTitle: () => "正片", getSeriesTitle: () => "动画",
      getPageTitle: () => "动画 第2集 幕后的黑手", getOfficialBangumiProgressEpisodeNo: () => 3,
      getOfficialBangumiInitialEpisode: () => null,
      location: new URL("https://www.bilibili.com/bangumi/play/ep222"),
      document: { title: "动画 第2集_哔哩哔哩", querySelectorAll: () => [] },
    });
    assert.equal(api.getActiveEpisodeText(), "第3话", "the original local ordinal fallback is preserved");
    const fields = api.collectAiTitleFields();
    assert.equal(fields.officialEpisodePosition, 3);
    assert.equal(fields.videoTitle, "动画 第2集 幕后的黑手");
    assert.equal(fields.episodeLabel, "");
    api.getOfficialBangumiInitialEpisode = () => ({ id: "123", title: "2", longTitle: "幕后的黑手" });
    assert.equal(api.collectAiTitleFields().episodeLabel, "2 幕后的黑手");
    state.officialBangumiPlayingSection = { episodeText: "第3集 重逢", episodeId: "124" };
    const live = api.collectAiTitleFields();
    assert.equal(live.selectedVideo, "第3集 重逢");
    assert.equal(live.episodeLabel, "", "a resumed episode cannot inherit the preload's label");
  });

  test(platform + ": only the current official episode may render a response, even with an identical title", async () => {
    const request = Promise.withResolvers();
    const state = { pageKey: "series", accountVersion: 1, whitelist: ["bili:ss42"], routeSelectionKey: "/bangumi/play/ss42",
      officialBangumiPlayingSection: { episodeText: "特别篇", episodeId: "31" } };
    let calls = 0;
    const api = from(source, ["isPromotionOrClipTitle", "collectAiTitleFields", "getStaleVideoCaption", "aiSearchTerms", "preserveAiTitleLanguage", "getAiPartEpisodeHint", "createAiTitles", "escapeHtml", "parseBangumiSubjectId", "getAiEchoRecovery", "aiRecoveryStem"], {
      state, routeRefreshSeq: 1, watchAiSettings() {}, render() {},
      isSupportedWatchPage: () => true, isWhitelistedPage: list => list.includes("bili:ss42"),
      STORAGE: { whitelist: "list" }, readValueFresh: async () => JSON.stringify(state.whitelist),
      parseList: JSON.parse, storedWhitelistText: raw => raw,
      getCurrentRouteSelectionKey: () => state.routeSelectionKey, isOfficialBangumiPage: () => true,
      getOfficialBangumiPlayingSectionTitle: () => "番外", getSeriesTitle: () => "动画",
      getOfficialBangumiInitialEpisode: () => ({ id: state.officialBangumiPlayingSection.episodeId, title: "第1话" }),
      getOfficialBangumiProgressEpisodeNo: () => null,
      getActiveEpisodeText: () => "第1话", getPageTitle: () => "特别篇", getPageInitialState: () => ({}),
      document: { title: "动画_哔哩哔哩", addEventListener() {} },
      window: { setTimeout: () => 1, clearTimeout() {} }, readAiEnabled: () => true,
      getCurrentVideoProgressKey: () => state.officialBangumiPlayingSection.episodeId,
      requestAiTitle(fields) {
        calls++;
        assert.equal(fields.selectedVideo, "特别篇");
        assert.equal(fields.collectionTitle, "番外");
        assert.equal(fields.episodeLabel, "第1话");
        assert.equal(fields.partNumber, null);
        assert.ok(!("nearbyParts" in fields));
        assert.equal(JSON.stringify(fields).includes("episodeId"), false);
        return request.promise;
      },
    });
    const panel = api.createAiTitles();
    await new Promise(setImmediate);
    panel.retry();
    panel.retry();
    await new Promise(setImmediate);
    assert.equal(calls, 1);
    assert.equal(panel.footer(), "", "pending requests stay silent");
    state.officialBangumiPlayingSection.episodeId = "32";
    request.resolve({ ...examples[0].expected, title: "<img>", episode: 0 });
    await new Promise(setImmediate);
    assert.equal(panel.footer(), "");
    assert.equal(panel.keyword(), "");
    panel.retry();
    await new Promise(setImmediate);
    assert.equal(calls, 2);
    assert.equal(panel.footer(), "", "episode zero is a successful result");
    assert.equal(panel.inputKeyword(), "<img>");
    const ui = from(source, ["renderSearchForm", "escapeHtml"]);
    assert.match(ui.renderSearchForm({ value: panel.inputKeyword() }), /value="&lt;img&gt;"/);
    state.accountVersion++;
    assert.equal(panel.footer(), "");
    assert.equal(panel.keyword(), "");
  });
}
