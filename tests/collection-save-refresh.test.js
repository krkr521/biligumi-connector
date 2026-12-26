"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction } = require("./_source");

const plain = (value) => JSON.parse(JSON.stringify(value));
const savedFields = { type: 2, rate: 8, tags: ["动画", "已看"], comment: "保存后的吐槽", private: true };
const oldFields = { type: 3, rate: 8, tags: ["旧标签"], comment: "原吐槽", private: false };
const apiError = (status) => Object.assign(new Error(`Bangumi API 返回 ${status}`), { status });

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function createHarness(sourcePath, behavior = {}) {
  const source = readSource(sourcePath);
  const extension = sourcePath === EXTENSION_PATH;
  const calls = [];
  const delays = [];
  const controls = {
    type: { value: String(savedFields.type) }, rate: { value: String(savedFields.rate) },
    tags: { value: savedFields.tags.join(" ") }, comment: { value: savedFields.comment },
    private: { checked: savedFields.private }, button: {},
  };
  const state = {
    subjectId: 101, token: "TOKEN_A", collectionWrites: new Map(), accountVersion: 0, username: "account_A", pageKey: "page-A",
    collection: { ...plain(oldFields), ep_status: 4 }, collectionStatusKnown: true, pendingCollection: null,
    episodeCollections: [{ episode: { id: 1001 }, type: 1 }],
    collectionEditorOpen: true,
    collectionEditorContext: { subjectId: 101, pageKey: "page-A", routeSeq: 1, href: "https://www.bilibili.com/video/A" },
    message: "", error: "", busy: false,
  };
  const counts = { collection: 0, episodes: 0, write: 0, modalRemovals: 0, renders: 0 };
  const scope = {
    state, routeRefreshSeq: 1, subjectSearchSeq: 0, SETTINGS_ID: "settings", COLLECTION_COMMENT_MAX_LENGTH: 380,
    location: { href: "https://www.bilibili.com/video/A", hostname: "www.bilibili.com" },
    pendingRequests: new Map(), bgmApiRetryRequests: new Map(),
    parseTags: (value) => value.split(" "),
    removeModal: () => { counts.modalRemovals += 1; },
    render: () => { counts.renders += 1; },
    sleep: async (ms) => { delays.push(ms); if (behavior.sleep) await behavior.sleep(ms, scope); },
    document: {
      querySelector: (query) => query.includes(".biligumi-collection-dialog")
        ? { querySelectorAll: () => Object.values(controls) }
        : controls[/edit-(type|rate|tags|comment|private)/.exec(query)?.[1]] || null,
    },
    bgmRequest: async (path, options) => {
      calls.push({ path, options });
      if (options.method === "POST" || options.method === "PATCH") {
        counts.write += 1;
        if (behavior.write) return behavior.write(counts.write, path, options, scope);
        return undefined;
      }
      assert.equal(path, "/v0/users/account_A/collections/101", "refresh only reads the saved user's collection");
      counts.collection += 1;
      return behavior.collection ? behavior.collection(counts.collection, scope) : plain(savedFields);
    },
    bgmRequestPagedData: async (path, options) => {
      calls.push({ path, options });
      assert.equal(path, "/v0/users/-/collections/101/episodes?episode_type=0");
      counts.episodes += 1;
      return behavior.episodes ? behavior.episodes(counts.episodes, scope)
        : { data: [{ episode: { id: 1001 }, type: 2 }] };
    },
  };
  const names = [
    "getPendingEpisodeProgress", "reconcileEpisodeProgress", "markEpisodeProgressConflict",
    "expireEpisodeAcknowledgements",
    "resetAutoWatchObservationState", "getCollectionWriteState", "retireCollectionProgress", "trackCollectionWrite", "writeCollectionEdit", "handleCollectionOperationFailure", "setBusy", "openCollectionEditor", "closeCollectionEditor", "saveCollectionEditor", "setCollectionEditorSaving", "refreshCollectionAfterSave", "collectionMatchesPatch", "mergePendingCollection",
    "captureCollectionOperationContext", "isCollectionOperationContextCurrent", "getCollectionReadPath", "getCurrentUsername",
    "ensureToken", "hasCollection", "getCollectionType", "isRetryableApiError", "parseCollectionResponse",
    "createBgmApiRelayScope", "replaceBgmApiRelayScope", "isBgmApiRelayScopeActive", "finishBgmApiRelayScope",
    "captureRouteContext", "isRouteContextCurrent", "ensureRouteContext",
  ];
  vm.createContext(scope);
  vm.runInContext(names.map((name) => extractFunction(source, name, {
    async: source.includes(`  async function ${name}(`),
  })).join("\n") + `\n;globalThis.api = { ${names.join(",")} };`, scope);
  return { scope, state, calls, delays, counts, controls };
}

function assertSaved(harness) {
  for (const [key, value] of Object.entries(savedFields)) {
    assert.deepEqual(plain(harness.state.collection[key]), value, `the saved ${key} remains visible`);
  }
  assert.equal(harness.state.error, "", "a read failure must not become a save error");
  assert.equal(harness.state.busy, false);
  assert.equal(harness.state.busyOwner, null);
  assert.equal(harness.state.collectionEditorOpen, false);
  assert.equal(harness.state.collectionEditorContext, null);
  assert.equal(harness.counts.modalRemovals, 1);
}

function openRenderedEditor(sourcePath, { scope, state, controls }) {
  const source = readSource(sourcePath);
  const names = ["renderCollectionEditorDialog", "getRate", "formatRatePreview", "getRateLevel",
    "getCommonTags", "escapeHtml", "parseTags", "addEditorTag"];
  vm.runInContext(names.map(name => extractFunction(source, name)).join("\n"), scope);
  scope.SUBJECT_TYPES = { 3: "在看" };
  scope.mountModal = (_action, html) => {
    controls.type.value = String(state.collection.type);
    controls.private.checked = Boolean(state.collection.private);
    controls.rate.value = /data-role="edit-rate" value="(\d+)"/.exec(html)[1];
    const decode = text => text.replace(/\r\n?/g, "\n").replace(/\0/g, "\uFFFD")
      .replaceAll("&quot;", '"').replaceAll("&#039;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
    // A text input retains newlines in its default attribute but strips them
    // from the live value. A textarea consumes one LF after its start tag.
    controls.tags.defaultValue = decode(/data-role="edit-tags" value="([^"]*)"/.exec(html)[1]);
    let liveTags;
    Object.defineProperty(controls.tags, "value", {
      configurable: true, get: () => liveTags, set: text => { liveTags = text.replace(/[\r\n]/g, ""); },
    });
    controls.tags.value = controls.tags.defaultValue;
    const comment = /data-role="edit-comment"[^>]*>([^<]*)</.exec(html)[1];
    controls.comment.value = controls.comment.defaultValue = decode(comment).replace(/^\n/, "");
  };
  scope.api.openCollectionEditor();
}

function assertReadOptions(harness) {
  const reads = harness.calls.filter(({ options }) => !options.method);
  const relayScope = reads[0]?.options.relayScope;
  assert.ok(relayScope, "the post-save reads have a relay scope");
  for (const { path, options } of reads) {
    assert.equal(options.auth, true);
    assert.equal(options.authToken, "TOKEN_A");
    assert.equal(options.allow404, true);
    assert.equal(options.dedup, false, "a post-save refresh cannot reuse a read started before saving");
    assert.equal(options.relayScope, relayScope, "the post-save reads share the same relay choice");
    if (path.includes("/episodes?")) assert.equal(options.pageSize, 200);
  }
}

function replaceContext(harness, kind) {
  const { scope, state } = harness;
  if (kind === "route") {
    scope.routeRefreshSeq += 1;
    state.pageKey = "page-B";
  }
  if (kind === "subject") state.subjectId = 202;
  if (kind === "token") state.token = "TOKEN_B";
  if (kind === "newer edit" || kind === "completed newer edit") {
    state.collectionRefreshContext = scope.api.captureCollectionOperationContext();
    state.busyOwner = state.collectionRefreshContext;
  }
  state.pendingCollection = kind === "newer edit" ? { subjectId: 101, comment: "新一轮修改", createdAt: Date.now() } : null;
  state.collection = { type: 3, comment: "新页面或新一轮修改" };
  state.episodeCollections = [{ episode: { id: 2001 }, type: 1 }];
  state.message = "新操作进行中";
  state.error = "新操作的提示";
  state.busy = true;
}

for (const [label, sourcePath] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  test(label + ": only a current, confirmed click opens the collection or deletion dialog", async () => {
    for (const change of ["same", "refreshed", "missing", "recreated", "recreated before delete", "later delete", "token", "settings", "failed", "late failure"]) {
      const { scope, state } = createHarness(sourcePath);
      const gate = deferred();
      const seen = [];
      state.collectionEditorOpen = false;
      state.collectionEditorContext = null;
      state.confirmCurrentSession = () => gate.promise;
      scope.document.getElementById = id => id === "panel" ? { contains: () => true } : null;
      Object.assign(scope, {
        PANEL_ID: "panel", API_RELAY_ID: "relay",
        blockPanelEvent() {}, handlePlatformAction() {}, shouldHandleModalAction: () => true,
        openCollectionEditor: () => seen.push("edit"), showCollectionDeleteConfirmation: () => seen.push("delete"),
        showError: error => seen.push(error.message),
      });
      vm.runInContext(extractFunction(readSource(sourcePath), "handlePanelClick"), scope);
      const click = action => scope.handlePanelClick({ isTrusted: true, target: { dataset: { action }, closest() { return this; } } });
      const pending = click(change === "recreated before delete" ? "delete-collection" : "edit-collection");
      assert.deepEqual(seen, []);
      // A private read can finish, or a peer can delete and recreate the
      // record, while this click is still checking its original account.
      if (change === "missing") state.collection = null;
      if (change.startsWith("recreated")) scope.api.getCollectionWriteState(state.subjectId).deletionVersion = 1;
      if (change === "refreshed" || change.startsWith("recreated")) state.collection = { ...savedFields };
      if (change === "later delete" || change === "late failure") {
        state.confirmCurrentSession = async () => true;
        await click("delete-collection");
      }
      if (change === "token") state.accountVersion++;
      if (change === "settings") state.settingsOpen = true;
      if (change === "failed" || change === "late failure") gate.reject(new Error("storage failure"));
      else gate.resolve(true);
      await pending;
      assert.deepEqual(seen, change === "same" || change === "refreshed" ? ["edit"] : change === "failed" ? ["storage failure"]
        : change === "later delete" || change === "late failure" ? ["delete"] : [], change);
    }
  });

  test(label + ": confirming the editor session locks one save and leaves a failed draft retryable", async () => {
    for (const change of ["same", "closed", "token", "missing", "failed", "late failure"]) {
      const { scope, state, counts, controls } = createHarness(sourcePath);
      const gate = deferred();
      state.collectionEditorContext.initialCollection = { ...state.collection };
      let checks = 0;
      state.confirmCurrentSession = () => ++checks === 1 ? gate.promise : Promise.resolve(true);
      const pending = scope.api.saveCollectionEditor();
      await scope.api.saveCollectionEditor();
      assert.equal(controls.button.disabled, true);
      assert.equal(checks, 1);
      assert.equal(counts.write, 0);
      if (change === "token" || change === "late failure") state.accountVersion++;
      if (change === "closed") state.collectionEditorContext = null;
      if (change === "missing") state.collection = null;
      if (change === "failed" || change === "late failure") gate.reject(new Error("storage failure"));
      else gate.resolve(true);
      if (change === "failed") await assert.rejects(pending, /storage failure/);
      else if (change === "missing") await assert.rejects(pending, /收藏记录已变化/);
      else await pending;
      assert.equal(counts.write, change === "same" ? 1 : 0, change);
      if (change === "failed") {
        assert.equal(controls.button.disabled, false);
        assert.equal(controls.comment.value, savedFields.comment);
        await scope.api.saveCollectionEditor();
        assert.equal(counts.write, 1);
      }
    }
  });

  test(label + ": a late account change discards the post-save GET without repeating the PATCH", async () => {
    const entered = deferred();
    const gate = deferred();
    const harness = createHarness(sourcePath, { collection: () => { entered.resolve(); return gate.promise; } });
    const { scope, state, counts } = harness;
    state.confirmCurrentSession = async () => true;
    const pending = scope.api.saveCollectionEditor();
    await entered.promise;
    state.confirmCurrentSession = async () => { replaceContext(harness, "token"); return false; };
    gate.resolve(plain(savedFields));
    await pending;
    assert.equal(state.collection.comment, "新页面或新一轮修改");
    assert.equal(state.episodeCollections[0].episode.id, 2001);
    assert.equal(counts.write, 1);
    assert.equal(counts.collection, 1);
  });

  test(label + ": a draft shows its escaped subject name and writes to the displayed ID", async () => {
    const harness = createHarness(sourcePath);
    const { scope, state, controls, calls } = harness;
    state.subject = { name_cn: "甲 <乙> & 丙" };
    openRenderedEditor(sourcePath, harness);
    assert.match(scope.renderCollectionEditorDialog(), /将保存到《甲 &lt;乙&gt; &amp; 丙》（#101）/);
    controls.comment.value = "原条目的吐槽";
    await scope.api.saveCollectionEditor();
    const writes = calls.filter(({ options }) => options.method === "PATCH");
    assert.equal(writes.length, 1);
    assert.equal(writes[0].path, "/v0/users/-/collections/101");
    assert.equal(writes[0].options.body.comment, "原条目的吐槽");
  });

  test(label + ": rendering a leading blank line never turns an untouched comment into a PATCH", async () => {
    for (const prefix of ["\n", "\r\n", "\r", "\n\n"]) {
      const fresh = { ...oldFields, comment: "后台已更新", rate: 9 };
      const harness = createHarness(sourcePath, { collection: () => fresh });
      const { scope, state, controls, calls } = harness;
      state.collection = { ...oldFields, comment: prefix + "保留第一行" };
      openRenderedEditor(sourcePath, harness);
      state.collection = fresh;
      controls.rate.value = "9";
      await scope.api.saveCollectionEditor();
      assert.deepEqual(plain(calls[0].options.body), { rate: 9 });
      assert.equal(controls.comment.value, prefix.replace(/\r\n?/g, "\n") + "保留第一行");
      assert.equal(state.collection.comment, fresh.comment);
    }
  });

  test(label + ": restoring the original tag text after a shortcut preserves the saved compound label", async () => {
    const original = ["A,B", "旧标签"];
    for (const [text, shortcut, edited] of [
      ["A,B 旧标签", false],
      ["A,B 旧标签 ", false],
      ["旧标签 A,B", false],
      ["A,B 旧标签", true, [...original, "配乐"]],
      ["A,B 旧标签 ", true, [...original, "配乐"]],
      ["A，B 旧标签", false, ["A", "B", "旧标签"]],
    ]) {
      const expected = edited || ["后台更新"];
      const harness = createHarness(sourcePath, { collection: () => ({ ...oldFields, tags: expected, rate: 9 }) });
      const { state, scope, controls, calls } = harness;
      state.collection = { type: 3, rate: 8, tags: original };
      openRenderedEditor(sourcePath, harness);
      controls.tags.value = "";
      scope.addEditorTag("动画");
      controls.tags.value = text;
      if (shortcut) scope.addEditorTag("配乐");
      if (!edited) state.collection = { ...oldFields, tags: expected };
      controls.rate.value = "9";
      await Promise.all([scope.api.saveCollectionEditor(), scope.api.saveCollectionEditor()]);
      const writes = calls.filter(call => call.options.method).map(call => call.options.body);
      assert.deepEqual(plain(writes), [edited ? { rate: 9, tags: edited } : { rate: 9 }], text);
      assert.deepEqual(plain(state.collection.tags), expected);
    }
  });

  test(label + ": browser-normalized labels and comments stay out of unrelated rating edits", async () => {
    for (const original of [
      { tags: ["动画\r\n配乐", "旧标签"], comment: "\r\n<&>\"' &amp;" },
      { tags: ["A\nB", "C\rD", "City，Pop"], comment: "普通评论" },
      { tags: ["A\0B", "AT&T"], comment: "原稿\0正文" },
    ]) {
      const harness = createHarness(sourcePath, { collection: () => ({ ...oldFields, ...original, rate: 9 }) });
      const { state, scope, controls, calls } = harness;
      state.collection = { ...oldFields, ...original };
      openRenderedEditor(sourcePath, harness);
      controls.rate.value = "9";
      await scope.api.saveCollectionEditor();
      assert.deepEqual(plain(calls[0].options.body), { rate: 9 });
      assert.equal(state.pendingCollection, null);
    }
  });

  test(label + ": adding a tag keeps existing and selected compound labels intact", async () => {
    for (const [before, added] of [
      [["A,B", "已看"], "Other"],
      [["动画\r\n配乐", "旧标签"], "Other"],
      [["旧标签"], "A,B"],
      [["A,B", "City；Pop"], "Love,Live!"],
      [["，前缀", "结尾;"], "A,B"],
      [["New", "York"], "New;York"],
      [["New,York", "二", "三", "四", "五", "六", "七", "八", "九"], "最后一个"],
    ]) {
      const expected = [...before, added];
      const harness = createHarness(sourcePath, { collection: () => ({ ...oldFields, tags: expected }) });
      const { scope, state, calls } = harness;
      state.collection = { ...oldFields, tags: before };
      state.subject = { tags: [{ name: added, count: 10 }] };
      openRenderedEditor(sourcePath, harness);
      scope.addEditorTag(added);
      await scope.api.saveCollectionEditor();
      assert.deepEqual(plain(calls[0]?.options.body ?? {}), { tags: expected });
      assert.equal(state.pendingCollection, null);
    }
  });

  test(label + ": manually entered tags still split on separators and deduplicate after a failed save", async () => {
    const expected = ["New,York", "City，Pop", "新番", "动画", "配乐"];
    const harness = createHarness(sourcePath, {
      write: (count) => { if (count === 1) throw apiError(400); },
      collection: () => ({ ...oldFields, tags: expected }),
    });
    const { scope, state, calls, controls } = harness;
    state.collection = { ...oldFields, tags: ["New,York"] };
    openRenderedEditor(sourcePath, harness);
    scope.addEditorTag("City，Pop");
    controls.tags.value += " 新番，动画;配乐,新番";
    await assert.rejects(scope.api.saveCollectionEditor(), /400/);
    assert.equal(state.collectionEditorOpen, true);
    await scope.api.saveCollectionEditor();
    for (const call of calls.slice(0, 2)) assert.deepEqual(plain(call.options.body), { tags: expected });
    assert.equal(state.pendingCollection, null);
  });

  test(label + ": saved tags with spaces stay untouched and cannot be resubmitted as one API tag", async () => {
    for (const before of [["New York"], []]) {
      const expected = ["New", "York", "动画"];
      const harness = createHarness(sourcePath, { collection: () => ({ ...oldFields, tags: expected }) });
      const { scope, state, calls, controls } = harness;
      state.collection = { ...oldFields, tags: before };
      openRenderedEditor(sourcePath, harness);
      if (!before.length) scope.addEditorTag("New York");
      scope.addEditorTag("动画");
      await assert.rejects(scope.api.saveCollectionEditor(), /标签.*空格/);
      assert.equal(calls.length, 0);
      assert.equal(state.collectionEditorOpen, true);
      assert.equal(controls.tags.value, "New York 动画");
      controls.tags.value = "New,York 动画";
      await scope.api.saveCollectionEditor();
      assert.deepEqual(plain(calls[0].options.body), { tags: expected });
    }
  });

  test(label + ": removing a shorter tag does not split a longer tag with the same prefix", async () => {
    const expected = ["A,B", "C,D,E"];
    const harness = createHarness(sourcePath, { collection: () => ({ ...oldFields, tags: expected }) });
    const { scope, state, calls, controls } = harness;
    state.collection = { ...oldFields, tags: ["A", "A,B", "C,D", "C,D,E"] };
    openRenderedEditor(sourcePath, harness);
    controls.tags.value = expected.join(" ");
    await scope.api.saveCollectionEditor();
    assert.deepEqual(plain(calls[0].options.body), { tags: expected });
  });

  test(label + ": an eleventh tag cannot silently evict a saved tag", async () => {
    const harness = createHarness(sourcePath);
    const { scope, state, calls, controls } = harness;
    const tags = Array.from({ length: 10 }, (_, i) => "tag" + i);
    state.collection = { ...oldFields, tags };
    openRenderedEditor(sourcePath, harness);
    controls.tags.value = "extra " + tags.join(" ");
    await assert.rejects(scope.api.saveCollectionEditor(), /标签.*10/);
    assert.equal(calls.length, 0);
    assert.equal(controls.tags.value, "extra " + tags.join(" "));
    assert.equal(state.collectionEditorOpen, true);
  });

  test(`${label}: a comment edit never sends stale untouched fields from an open dialog`, async () => {
    for (const mode of ["stable", "refreshed", "explicit rating"]) {
      const before = { ...plain(oldFields), rate: 9 };
      const after = mode === "stable" ? before : { ...plain(savedFields), rate: 4 };
      const { scope, state, controls, calls } = createHarness(sourcePath, {
        collection: () => ({ ...after, rate: mode === "explicit rating" ? 7 : after.rate, comment: "edited" }),
      });
      scope.mountModal = () => {};
      scope.renderCollectionEditorDialog = () => "";
      state.collection = before;
      scope.api.openCollectionEditor();
      controls.type.value = String(before.type);
      controls.tags.value = before.tags.join(" ");
      controls.private.checked = before.private;
      controls.rate.value = mode === "explicit rating" ? "7" : String(before.rate);
      controls.comment.value = "edited";
      state.collection = after;
      await scope.api.saveCollectionEditor();
      const expected = mode === "explicit rating" ? { rate: 7 } : {};
      assert.deepEqual(plain(calls[0].options.body), { ...expected, comment: "edited" }, mode);
      assert.equal(state.collection.rate, mode === "explicit rating" ? 7 : after.rate, mode);
    }
  });

  test(label + ": a partial collection never supplies destructive defaults for a rating edit", async () => {
    for (const before of [{ type: 3 }, { type: 3, private: true, tags: ["New York"], comment: "a\r\nb" }]) {
      const { scope, state, controls, calls } = createHarness(sourcePath, {
        collection: () => ({ ...before, rate: 9 }),
      });
      scope.mountModal = () => {};
      scope.renderCollectionEditorDialog = () => "";
      state.collection = before;
      scope.api.openCollectionEditor();
      controls.type.value = "3";
      controls.tags.value = before.tags?.join(" ") || "";
      controls.private.checked = Boolean(before.private);
      controls.comment.value = before.comment ? "a\nb" : "";
      controls.rate.value = "9";
      await scope.api.saveCollectionEditor();
      assert.deepEqual(plain(calls[0].options.body), { rate: 9 });
      assert.equal(state.pendingCollection, null);
    }
  });

  test(label + ": unchanged edits skip the request but intentional clearing sends empty values", async () => {
    const { scope, state, controls, calls, counts } = createHarness(sourcePath, {
      collection: () => ({ type: 2, rate: 0, tags: [], comment: "", private: false }),
    });
    scope.mountModal = () => {};
    scope.renderCollectionEditorDialog = () => "";
    scope.parseTags = value => value.split(" ").filter(Boolean);
    state.collection = plain(savedFields);
    scope.api.openCollectionEditor();
    await scope.api.saveCollectionEditor();
    assert.equal(counts.write, 0);
    assert.equal(state.collectionEditorOpen, false);
    scope.api.openCollectionEditor();
    controls.rate.value = "0";
    controls.tags.value = controls.comment.value = "";
    controls.private.checked = false;
    await scope.api.saveCollectionEditor();
    assert.deepEqual(plain(calls[0].options.body), { rate: 0, tags: [], comment: "", private: false });
    assert.equal(state.pendingCollection, null);
  });

  test(label + ": progress 404 after an edit preserves existing progress while confirming the collection", async () => {
    const { scope, state, counts } = createHarness(sourcePath, { episodes: async () => ({ data: [], notFound: true }) });
    const previous = state.episodeCollections = [{ episode: { id: 1001 }, type: 2 }];
    await scope.api.saveCollectionEditor();
    assert.equal(counts.write, 1);
    assert.equal(state.pendingCollection, null);
    assert.equal(state.episodeCollections, previous);
    assert.match(state.message, /已保存.*进度/);
  });

  test(label + ": malformed readback cannot acknowledge a save or replace progress", async () => {
    for (const collection of [{}, { ...savedFields, subject_id: 202 }, { ...savedFields, type: 8 }]) {
      const { scope, state, counts } = createHarness(sourcePath, { collection: async () => collection });
      const oldProgress = state.episodeCollections;
      await scope.api.saveCollectionEditor();
      assert.equal(counts.write, 1);
      assert.equal(state.collection.type, savedFields.type);
      assert.ok(state.pendingCollection);
      assert.equal(state.episodeCollections, oldProgress);
      assert.match(state.message, /已保存.*收藏.*异常/);
    }
  });

  test(`${label}: invalid subjects are rejected before looking up the authenticated account`, async () => {
    const { scope, state, calls } = createHarness(sourcePath);
    state.username = "";
    for (const id of [null, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN]) {
      assert.equal(await scope.api.getCollectionReadPath(id), "");
    }
    assert.equal(calls.length, 0);
    assert.equal(scope.api.collectionMatchesPatch(null, { rate: 5 }), false);
  });

  test(`${label}: editor readback can finish after a manual refresh without taking over an active one`, async () => {
    for (const phase of ["during save", "during read", "still active"]) {
      const entered = deferred();
      const release = deferred();
      const wait = () => { entered.resolve(); return release.promise; };
      const { scope, state, counts } = createHarness(sourcePath, {
        write: () => phase === "during save" ? wait() : undefined,
        collection: async () => {
          if (phase !== "during save") await wait();
          if (phase === "still active") throw apiError(403);
          return plain(savedFields);
        },
      });
      const save = scope.api.saveCollectionEditor();
      await entered.promise;
      const owner = {};
      scope.api.setBusy("manual refresh", owner);
      if (phase !== "still active") {
        state.busy = false;
        state.busyOwner = null;
        state.message = "已同步 Bangumi 数据。";
      }
      release.resolve();
      await save;
      assert.equal(counts.write, 1);
      assert.equal(counts.collection, 1);
      assert.equal(state.collection.comment, savedFields.comment);
      if (phase === "still active") {
        assert.equal(state.busy, true);
        assert.equal(state.busyOwner, owner);
        assert.equal(state.message, "manual refresh");
        assert.match(state.error, /记录已保存.*403/);
      } else {
        assert.equal(state.busy, false);
        assert.equal(state.busyOwner, null);
        assert.equal(state.message, "记录已保存。");
      }
    }
  });

  test(`${label}: a delayed rating refresh cannot release a concurrent manual refresh on failure`, async () => {
    const { scope, state } = createHarness(sourcePath);
    const timers = [];
    const failure = deferred();
    let reads = 0;
    scope.getRateLevel = () => "";
    scope.window = { setTimeout: (callback) => timers.push(callback) };
    scope.loadSubjectBundlePreservingLocal = async () => {
      if (++reads === 2) await failure.promise;
    };
    const source = readSource(sourcePath);
    vm.runInContext(extractFunction(source, "rateSubject", { async: true }) + "\n" + extractFunction(source, "showError"), scope);
    await scope.rateSubject(7);
    assert.equal(state.busy, false);
    assert.equal(timers.length, 1);
    timers[0]();
    assert.equal(reads, 2);
    scope.setBusy("正在读取 Bangumi 数据...");
    failure.reject(new Error("background read failed"));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(state.busy, true);
    assert.equal(state.message, "正在读取 Bangumi 数据...");
    assert.equal(state.error, "");
  });

  test(`${label}: collection mutations replace in-flight bundle reads without losing the new shared request`, async () => {
    const harness = createHarness(sourcePath);
    const freshCalls = [];
    const requests = new Map();
    harness.scope.subjectBundleRequests = requests;
    harness.scope.loadSubjectBundleFresh = (subjectId, token, pageContext, uiContext) => {
      const gate = deferred();
      freshCalls.push({ subjectId, token, pageContext, uiContext, gate });
      return gate.promise;
    };
    vm.runInContext(extractFunction(readSource(sourcePath), "loadSubjectBundle", { async: true })
      + "\n;globalThis.api.loadSubjectBundle = loadSubjectBundle;", harness.scope);

    const oldContext = harness.scope.api.captureCollectionOperationContext();
    harness.state.collectionRefreshContext = oldContext;
    const oldLoad = harness.scope.api.loadSubjectBundle();
    const oldSibling = harness.scope.api.loadSubjectBundle();
    assert.equal(freshCalls.length, 1, "same-mutation callers share the original network work");
    const oldEntry = [...requests.values()][0];
    assert.equal(oldEntry.collectionRefreshContext, oldContext);

    const newContext = harness.scope.api.captureCollectionOperationContext();
    harness.state.collectionRefreshContext = newContext;
    const newLoad = harness.scope.api.loadSubjectBundle();
    assert.equal(freshCalls.length, 2, "a changed mutation marker invalidates an otherwise identical bundle key");
    assert.equal(requests.size, 1);
    const newEntry = [...requests.values()][0];
    assert.notEqual(newEntry.promise, oldEntry.promise);
    assert.equal(newEntry.collectionRefreshContext, newContext);
    harness.scope.subjectSearchSeq += 1;
    const newSibling = harness.scope.api.loadSubjectBundle();
    assert.equal(freshCalls.length, 2);
    assert.equal([...requests.values()][0], newEntry);
    assert.equal(freshCalls[1].uiContext.searchSeq, harness.scope.subjectSearchSeq);
    assert.equal(freshCalls[1].subjectId, 101);
    assert.equal(freshCalls[1].token, "TOKEN_A");

    const oldResult = { source: "before save" };
    freshCalls[0].gate.resolve(oldResult);
    assert.equal(await oldLoad, oldResult);
    assert.equal(await oldSibling, oldResult);
    assert.equal(requests.size, 1, "the old promise's finally must not delete its replacement");
    assert.equal([...requests.values()][0], newEntry);
    const lateSibling = harness.scope.api.loadSubjectBundle();
    assert.equal(freshCalls.length, 2, "the replacement remains reusable after the old request settles");

    const newResult = { source: "after save" };
    freshCalls[1].gate.resolve(newResult);
    for (const result of await Promise.all([newLoad, newSibling, lateSibling])) assert.equal(result, newResult);
    assert.equal(requests.size, 0, "only the current request removes itself when finished");
  });

  test(`${label}: a completed rating mutation cancels an older editor refresh after pending data is cleared`, async () => {
    const entered = deferred();
    const release = deferred();
    const harness = createHarness(sourcePath, {
      collection: async () => { entered.resolve(); await release.promise; return plain(savedFields); },
    });
    harness.scope.getRateLevel = () => "";
    harness.scope.window = { setTimeout: () => 0 };
    harness.scope.loadSubjectBundlePreservingLocal = async () => {
      harness.state.pendingCollection = null;
      harness.state.busy = false;
    };
    vm.runInContext(extractFunction(readSource(sourcePath), "rateSubject", { async: true })
      + "\n;globalThis.api.rateSubject = rateSubject;", harness.scope);
    const editorTask = harness.scope.api.saveCollectionEditor();
    await entered.promise;
    const editorContext = harness.state.collectionRefreshContext;
    const ratingTask = harness.scope.api.rateSubject(9);
    assert.notEqual(harness.state.collectionRefreshContext, editorContext, "rateSubject must invalidate old reads before its first await");
    assert.equal(harness.state.collectionRefreshContext.subjectId, 101);
    assert.equal(harness.state.collectionRefreshContext.token, "TOKEN_A");
    await ratingTask;
    assert.equal(harness.state.pendingCollection, null);
    assert.equal(harness.state.collection.rate, 9);
    const afterRating = plain(harness.state);
    const renders = harness.counts.renders;
    release.resolve();
    await editorTask;
    assert.deepEqual(plain(harness.state), afterRating, "an older response cannot revive merely because the newer mutation cleared its pending fields");
    assert.equal(harness.counts.renders, renders);
    assert.equal(harness.counts.write, 2, "one editor write and one explicitly requested rating write");
    assert.deepEqual(harness.delays, []);
  });

  test(label + ": missing fields do not confirm clearing score, tags, comment or privacy", () => {
    const { scope, state } = createHarness(sourcePath);
    const cleared = { rate: 0, tags: [], comment: "", private: false };
    for (const key of Object.keys(cleared)) {
      const pending = { subjectId: 101, accountVersion: 0, ...cleared, createdAt: Date.now() };
      state.pendingCollection = pending;
      const incomplete = { type: 3, ...cleared };
      delete incomplete[key];
      assert.deepEqual(plain(scope.api.mergePendingCollection(incomplete)), { type: 3, ...cleared });
      assert.equal(state.pendingCollection, pending);
      scope.api.mergePendingCollection({ type: 3, ...cleared });
      assert.equal(state.pendingCollection, null);
    }
  });

  test(`${label}: matching rate alone cannot discard pending status, tags, comment or privacy`, () => {
    const harness = createHarness(sourcePath);
    for (const key of ["type", "tags", "comment", "private"]) {
      const pending = { subjectId: 101, accountVersion: 0, ...plain(savedFields), createdAt: Date.now() };
      harness.state.pendingCollection = pending;
      const stale = { ...plain(savedFields), [key]: plain(oldFields[key]) };
      const merged = harness.scope.api.mergePendingCollection(stale);
      assert.equal(harness.state.pendingCollection, pending, `${key} is not acknowledged by an unchanged rate`);
      assert.deepEqual(plain(merged[key]), savedFields[key]);
    }
    harness.state.pendingCollection = { subjectId: 101, accountVersion: 0, ...plain(savedFields), createdAt: Date.now() };
    const normalized = { ...plain(savedFields), type: "2", rate: "8", private: 1, tags: ["已看", "动画"] };
    assert.equal(harness.scope.api.mergePendingCollection(normalized), normalized);
    assert.equal(harness.state.pendingCollection, null, "equivalent API values acknowledge every written field");

    harness.state.pendingCollection = { subjectId: 101, accountVersion: 0, rate: 8, createdAt: Date.now() };
    assert.equal(harness.scope.api.mergePendingCollection(oldFields), oldFields, "rating-only mutations compare only their written fields");
    assert.equal(harness.state.pendingCollection, null);
  });

  for (const existing of [false, true]) {
    test(`${label}: successful ${existing ? "PATCH" : "POST"} retries a 500 read without repeating the write`, async () => {
      const harness = createHarness(sourcePath, {
        collection: (attempt) => { if (attempt === 1) throw apiError(500); return plain(savedFields); },
      });
      if (!existing) harness.state.collection = null;
      await harness.scope.api.saveCollectionEditor();
      assertSaved(harness);
      assert.equal(harness.counts.write, 1);
      assert.equal(harness.calls[0].options.method, existing ? "PATCH" : "POST");
      assert.deepEqual(plain(harness.calls[0].options.body), savedFields);
      assert.equal(harness.calls[0].options.authToken, "TOKEN_A");
      assert.equal(harness.counts.collection, 2);
      assert.deepEqual(harness.delays, [800]);
      assert.equal(harness.state.pendingCollection, null);
      assert.equal(harness.state.episodeCollections[0].type, 2);
      assert.equal(harness.state.message, "记录已保存。");
      assertReadOptions(harness);
    });
  }

  test(`${label}: a transient episode-collection failure also reconciles after saving`, async () => {
    const harness = createHarness(sourcePath, {
      episodes: (attempt) => { if (attempt === 1) throw apiError(500); return { data: [{ episode: { id: 1001 }, type: 2 }] }; },
    });
    await harness.scope.api.saveCollectionEditor();
    assertSaved(harness);
    assert.equal(harness.counts.write, 1);
    assert.equal(harness.counts.episodes, 2);
    assert.equal(harness.state.pendingCollection, null);
    assert.equal(harness.state.episodeCollections[0].type, 2);
  });

  for (const status of [500, 0, 401]) {
    test(`${label}: read ${status} preserves committed edits and uses bounded eligible retries`, async () => {
      const harness = createHarness(sourcePath, { collection: () => { throw apiError(status); } });
      await harness.scope.api.saveCollectionEditor();
      assertSaved(harness);
      assert.equal(harness.counts.write, 1);
      assert.equal(harness.counts.collection, status === 401 ? 1 : 3);
      assert.deepEqual(harness.delays, status === 401 ? [] : [800, 1600]);
      assert.equal(harness.state.pendingCollection.comment, savedFields.comment);
      assert.match(harness.state.message, /记录已保存.*暂时无法刷新/);
      assertReadOptions(harness);
    });
  }

  test(label + ": a partial rating confirmation still preserves the last valid editor fields", async () => {
    for (const partial of [
      { type: 2, rate: 9 },
      { type: 2, rate: 9, tags: [1], comment: null, private: "0" },
      { type: 2, rate: 9, tags: [], comment: "", private: false },
    ]) {
      const previous = { type: 2, rate: oldFields.rate, tags: ["上一页"], comment: "正文", private: true };
      const harness = createHarness(sourcePath, { collection: attempt => attempt === 1 ? previous : partial });
      const { state, scope, calls, controls, counts } = harness;
      state.collection = { ...oldFields };
      openRenderedEditor(sourcePath, harness);
      controls.rate.value = "9";
      await scope.api.saveCollectionEditor();
      assert.equal(counts.write, 1);
      assert.deepEqual(plain(calls[0].options.body), { rate: 9 });
      assert.equal(state.pendingCollection, null);
      assert.deepEqual(plain(state.collection), partial.private === false ? partial : { ...previous, rate: 9 });
    }
  });

  test(label + ": a temporary 404 during rating sync preserves the last displayed unrelated fields", async () => {
    for (const remote of [
      { type: 2, rate: oldFields.rate, tags: ["其他标签页"], comment: "改过的吐槽", private: true },
      { type: 2, rate: oldFields.rate, tags: [], comment: "", private: false },
    ]) {
      const expected = { ...remote, rate: 9 };
      const displayed = state => assert.deepEqual(plain(state.collection), expected);
      for (const partial of [null, { type: 2, rate: oldFields.rate }, { type: 2, tags: [1], comment: null, private: "0" }]) {
        const harness = createHarness(sourcePath, {
          collection: attempt => attempt === 1 ? remote : attempt === 2 ? partial : null,
          sleep: (_ms, scope) => displayed(scope.state),
        });
        const { scope, state, controls, calls, counts } = harness;
        state.collection = { ...oldFields, private: !remote.private };
        openRenderedEditor(sourcePath, harness);
        controls.rate.value = "9";
        await scope.api.saveCollectionEditor();
        assert.equal(counts.write, 1);
        assert.deepEqual(plain(calls[0].options.body), { rate: 9 });
        assert.equal(counts.collection, 3);
        displayed(state);
        assert.equal(state.pendingCollection.rate, 9);
        const recovered = { ...oldFields, rate: 9, comment: "再次修改" };
        assert.equal(scope.api.mergePendingCollection(recovered), recovered);
        assert.equal(state.pendingCollection, null, "only the submitted rating needs acknowledgement");
      }
    }
  });

  test(`${label}: stale equal-rate data and a temporary 404 cannot roll back saved fields`, async () => {
    const harness = createHarness(sourcePath, {
      collection: (attempt) => attempt === 1 ? plain(oldFields) : attempt === 2 ? null : plain(savedFields),
      sleep: (_ms, scope) => {
        assert.deepEqual(plain(scope.state.collection.tags), savedFields.tags);
        assert.equal(scope.state.collection.comment, savedFields.comment);
        assert.ok(scope.state.pendingCollection);
      },
    });
    await harness.scope.api.saveCollectionEditor();
    assertSaved(harness);
    assert.equal(harness.counts.write, 1);
    assert.equal(harness.counts.collection, 3);
    assert.deepEqual(harness.delays, [800, 1600]);
    assert.equal(harness.state.pendingCollection, null);
  });

  test(`${label}: an API that remains stale leaves the confirmed local edit visible`, async () => {
    const harness = createHarness(sourcePath, { collection: () => plain(oldFields) });
    await harness.scope.api.saveCollectionEditor();
    assertSaved(harness);
    assert.equal(harness.counts.collection, 3);
    assert.ok(harness.state.pendingCollection);
    assert.match(harness.state.message, /记录已保存.*仍在同步/);
  });

  for (const kind of ["route", "token", "subject", "newer edit", "completed newer edit"]) {
    test(`${label}: ${kind} during retry sleep cancels old requests and status updates`, async () => {
      const entered = deferred();
      const release = deferred();
      const harness = createHarness(sourcePath, {
        collection: () => { throw apiError(500); },
        sleep: async () => { entered.resolve(); await release.promise; },
      });
      const task = harness.scope.api.saveCollectionEditor();
      await entered.promise;
      replaceContext(harness, kind);
      const nextState = plain(harness.state);
      const renders = harness.counts.renders;
      const calls = harness.calls.length;
      release.resolve();
      await task;
      assert.deepEqual(plain(harness.state), nextState);
      assert.equal(harness.counts.renders, renders);
      assert.equal(harness.calls.length, calls);
      assert.equal(harness.counts.write, 1);
    });
  }

  for (const phase of ["path resolution", "collection response"]) {
    test(`${label}: newer edit during ${phase} prevents stale results from taking ownership`, async () => {
      const entered = deferred();
      const release = deferred();
      const harness = createHarness(sourcePath, phase === "collection response" ? {
        collection: async () => { entered.resolve(); await release.promise; return plain(savedFields); },
      } : {});
      if (phase === "path resolution") harness.scope.getCurrentUsername = async () => {
        entered.resolve(); await release.promise; return "account_A";
      };
      const task = harness.scope.api.saveCollectionEditor();
      await entered.promise;
      replaceContext(harness, "newer edit");
      const nextState = plain(harness.state);
      const calls = harness.calls.length;
      const renders = harness.counts.renders;
      release.resolve();
      await task;
      assert.deepEqual(plain(harness.state), nextState);
      assert.equal(harness.calls.length, calls);
      assert.equal(harness.counts.renders, renders);
      assert.equal(harness.delays.length, 0);
    });
  }

  test(label + ": silent episode updates during editor readback release the old spinner", async () => {
    const entered = deferred();
    const gate = deferred();
    const harness = createHarness(sourcePath, {
      collection: async () => { entered.resolve(); await gate.promise; return plain(oldFields); },
    });
    const save = harness.scope.api.saveCollectionEditor();
    await entered.promise;
    harness.state.collectionRefreshContext = harness.scope.api.captureCollectionOperationContext();
    gate.resolve();
    await save;
    assert.equal(harness.state.busy, false);
    assert.equal(harness.state.message, "记录已保存。");
    assert.equal(harness.state.collection.comment, savedFields.comment);
  });

  test(label + ": an editor read racing an episode write retries without erasing a newer notice", async () => {
    const entered = deferred();
    const gate = deferred();
    const harness = createHarness(sourcePath, {
      collection: async (attempt) => {
        if (attempt === 1) { entered.resolve(); await gate.promise; }
        return plain(savedFields);
      },
      episodes: (attempt) => ({ data: [{ episode: { id: 1001 }, type: attempt === 1 ? 0 : 2 }] }),
      sleep: (_ms, scope) => assert.equal(scope.state.episodeCollections[0].type, 2),
    });
    const save = harness.scope.api.saveCollectionEditor();
    await entered.promise;
    harness.state.episodeCollections[0].type = 2;
    await harness.scope.api.trackCollectionWrite(Promise.resolve(), 101, harness.state.accountVersion);
    harness.state.message = "已跳过 85 秒。";
    gate.resolve();
    await save;
    assert.equal(harness.counts.collection, 2);
    assert.equal(harness.state.busy, false);
    assert.equal(harness.state.message, "已跳过 85 秒。");
    assert.equal(harness.state.episodeCollections[0].type, 2);
  });

  test(`${label}: a newer search keeps its status while a saved collection finishes refreshing`, async () => {
    const entered = deferred();
    const release = deferred();
    const harness = createHarness(sourcePath, {
      collection: async () => { entered.resolve(); await release.promise; return plain(savedFields); },
    });
    const task = harness.scope.api.saveCollectionEditor();
    await entered.promise;
    harness.scope.subjectSearchSeq += 1;
    Object.assign(harness.state, { message: "新搜索进行中", error: "新搜索提示", busy: true });
    release.resolve();
    await task;
    assert.equal(harness.state.message, "新搜索进行中");
    assert.equal(harness.state.error, "新搜索提示");
    assert.equal(harness.state.busy, true);
    assert.equal(harness.state.pendingCollection, null);
    assert.equal(harness.state.collection.comment, savedFields.comment);
  });

  test(`${label}: a search started during the write keeps its status throughout readback`, async () => {
    const entered = deferred();
    const release = deferred();
    const harness = createHarness(sourcePath, {
      write: async () => { entered.resolve(); await release.promise; },
      collection: (_attempt, scope) => {
        assert.equal(scope.state.message, "新搜索进行中", "readback must not replace a newer search's progress");
        assert.equal(scope.state.error, "新搜索提示");
        return plain(savedFields);
      },
    });
    const task = harness.scope.api.saveCollectionEditor();
    await entered.promise;
    harness.scope.subjectSearchSeq += 1;
    Object.assign(harness.state, { message: "新搜索进行中", error: "新搜索提示", busy: true });
    release.resolve();
    await task;
    assert.equal(harness.state.message, "新搜索进行中");
    assert.equal(harness.state.error, "新搜索提示");
    assert.equal(harness.state.busy, true);
    assert.equal(harness.state.pendingCollection, null);
    assert.equal(harness.state.collection.comment, savedFields.comment);
    assert.equal(harness.counts.write, 1);
  });

  for (const existing of [false, true]) {
    test(`${label}: failed ${existing ? "PATCH" : "POST"} preserves the editor and makes no refresh request`, async () => {
      const writeGate = deferred();
      const harness = createHarness(sourcePath, { write: () => writeGate.promise });
      if (!existing) harness.state.collection = null;
      const previousCollection = harness.state.collection;
      const previousPending = existing ? { subjectId: 101, accountVersion: 0, rate: 8, createdAt: Date.now() } : null;
      harness.state.pendingCollection = previousPending;
      const task = harness.scope.api.saveCollectionEditor();
      assert.ok(Object.values(harness.controls).every((control) => control.disabled));
      await harness.scope.api.saveCollectionEditor();
      assert.equal(harness.counts.write, 1, "a repeated click cannot duplicate the save");
      writeGate.reject(apiError(500));
      await assert.rejects(task, /Bangumi API 返回 500/);
      assert.equal(harness.state.collection, previousCollection);
      assert.equal(harness.state.pendingCollection, previousPending);
      assert.equal(harness.state.collectionEditorOpen, true);
      assert.ok(harness.state.collectionEditorContext);
      assert.equal(harness.counts.modalRemovals, 0);
      assert.equal(harness.controls.comment.value, savedFields.comment);
      assert.ok(Object.values(harness.controls).every((control) => control.disabled === false));
      assert.equal(harness.state.busy, false);
      assert.equal(harness.calls.length, 1);
      assert.deepEqual(harness.delays, []);
    });
  }
}
