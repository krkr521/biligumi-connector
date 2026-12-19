"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");

const noop = () => {};
const flush = () => new Promise(setImmediate);
function fixture(src, onWait = noop) {
  const events = {};
  const notices = [], sent = [];
  const draft = "  输入  草稿  ";
  const input = {
    value: draft,
    addEventListener: (name, cb) => { input[name] = cb; },
    removeEventListener: name => { delete input[name]; },
    dispatchEvent: noop,
  };
  const tip = {
    querySelector: () => ({ click() { events.copy({ clipboardData: { getData: () => "弹幕" } }); } }),
  };
  const target = {
    dataset: { action: "danmaku-repeat", danmakuText: "弹幕" }, classList: { contains: () => true },
    closest: selector => selector === ".bpx-player-dm-tip" ? tip : target,
  };
  const event = (props = {}) => ({
    target, button: 0, detail: 1, isTrusted: true, isPrimary: true, preventDefault: noop,
    stopPropagation: noop, ...props,
  });
  const button = { getAttribute: () => null, click() { sent.push(input.value); input.value = ""; } };
  const sandbox = {
    document: { addEventListener: (name, cb) => { events[name] = cb; }, removeEventListener: noop },
    window: { addEventListener: noop, clearTimeout: noop, setTimeout: noop, setInterval: noop },
    routeRefreshSeq: 1, state: { danmakuFavorites: [{ id: "a", text: "收藏内容" }] },
    location: { href: "https://www.bilibili.com/video/BV1TEST" },
    DANMAKU_OFFICIAL_ACTION_CLASS: "biligumi-danmaku-official-action", DANMAKU_REPEAT_COOLDOWN_MS: 1800,
    currentDanmakuHoverText: "弹幕", danmakuRepeatBusy: false, danmakuRepeatUnlockTimer: 0, lastDanmakuRepeatActionAt: 0,
    MutationObserver: class { observe() {} }, Event,
    refreshDanmakuFavoriteButtons: noop, handleDanmakuPointerOver: noop, handleDanmakuPointerMove: noop,
    handleDanmakuPointerOut: noop, handleDanmakuEnhancementKeydown: noop, suppressOfficialDanmakuCopyTooltip: noop,
    hideOfficialDanmakuCopyTooltip: noop, showDanmakuToast: msg => notices.push(msg),
    wait: async ms => onWait({ ms, input, sandbox }), findBilibiliDanmakuInput: () => input,
    findVisibleElement: () => button,
    setNativeInputValue: (el, text) => { el.value = text; },
  };
  const functions = [
    "bindDanmakuEnhancementEvents", "handleDanmakuEnhancementPointerDown", "handleDanmakuEnhancementClick",
    "runDanmakuEnhancementAction", "getDanmakuActionText", "getDanmakuActionRowText", "getOfficialCopiedDanmakuText",
    "cleanOfficialDanmakuActionText", "beginDanmakuRepeatAction", "finishDanmakuRepeatAction",
    "sendBilibiliDanmaku", "normalizeDanmakuText", "getBilibiliDanmakuInputText", "isBilibiliDanmakuSendDisabled",
    "setBilibiliDanmakuInputText",
  ];
  runInSandbox(functions.map(name => extractFunction(src, name, { async: src.includes("  async function " + name + "(") })).join("\n"), sandbox);
  sandbox.bindDanmakuEnhancementEvents();
  return { events, event, sent, notices, input, draft, sandbox, tip, target, button };
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const src = readSource(file);
  test(label + ": filling a favorite hands focus to the visible player and never carries text to a new video", async () => {
    for (const change of ["same", "different", "pending"]) {
      const f = fixture(src);
      const actions = [];
      f.target.dataset = { action: "danmaku-fill-favorite", favoriteId: "a" };
      f.target.classList.contains = () => false;
      f.sandbox.closeDanmakuFavoritesDialog = () => actions.push("close");
      f.input.focus = () => actions.push("focus");
      f.events.click(f.event());
      if (change === "different") f.sandbox.routeRefreshSeq++;
      if (change === "pending") f.sandbox.state.routeRefreshPending = true;
      await flush();
      assert.deepEqual(actions, change === "same" ? ["close", "focus"] : []);
      assert.equal(f.input.value, change === "same" ? "收藏内容" : f.draft);
      assert.deepEqual(f.sent, []);
    }
  });
  test(label + ": a double click on a favorite or a repeat in flight triggers only one send", async () => {
    for (const first of ["danmaku-send-favorite", "danmaku-repeat"]) {
      const f = fixture(src);
      const favorite = () => {
        f.target.dataset = { action: "danmaku-send-favorite", favoriteId: "a" };
        f.target.classList.contains = () => false;
        f.events.click(f.event());
      };
      if (first === "danmaku-repeat") f.events.click(f.event());
      else favorite();
      favorite();
      await flush();
      assert.deepEqual(f.sent, [first === "danmaku-repeat" ? "弹幕" : "收藏内容"]);
      assert.equal(f.input.value, f.draft);
    }
  });

  test(label + ": switching videos cannot send a favorite or repeat to the new player", async () => {
    for (const action of ["danmaku-send-favorite", "danmaku-repeat"]) {
      for (const started of [false, true]) {
        const f = fixture(src);
        if (action === "danmaku-send-favorite") {
          f.target.dataset = { action, favoriteId: "a" };
          f.target.classList.contains = () => false;
        }
        f.sandbox.state.routeRefreshPending = started;
        f.events.click(f.event());
        if (!started) f.sandbox.routeRefreshSeq++;
        await flush();
        assert.deepEqual(f.sent, [], action);
        assert.equal(f.input.value, f.draft);
      }
    }
  });

  test(label + ": repeat only consumes the first copy that matches the clicked comment", async () => {
    for (const copy of ["弹幕", "+1 ★ 弹幕", "", "其他弹幕"]) {
      let intercepted = false;
      const f = fixture(src, ({ ms, sandbox }) => {
        if (ms !== 60) return;
        sandbox.currentDanmakuHoverText = "无关选区";
        f.target.dataset.danmakuText = "无关选区";
        sandbox.document.getSelection = () => "无关选区";
        f.events.copy({ clipboardData: { getData: () => "" }, preventDefault: () => { intercepted = true; } });
      });
      f.tip.querySelector = () => ({ click() {
        f.events.copy({ clipboardData: { getData: () => copy } });
      } });
      f.events.click(f.event());
      await flush();
      assert.equal(intercepted, false);
      const matches = copy === "弹幕" || copy === "+1 ★ 弹幕";
      assert.deepEqual(f.sent, matches ? ["弹幕"] : [], copy);
      assert.equal(f.input.value, f.draft);
      if (!matches) assert.match(f.notices[0], /无法确认/);
    }
  });
  test(label + ": genuine comment prefixes survive copying, and navigation cancels a pending favorite", async () => {
    for (const text of ["收藏 这个视频", "★ 弹幕", "+1 弹幕"]) {
      const f = fixture(src);
      f.target.dataset.danmakuText = text;
      f.tip.querySelector = () => ({ click() { f.events.copy({ clipboardData: { getData: () => text } }); } });
      f.events.click(f.event());
      await flush();
      assert.deepEqual(f.sent, [text]);
    }
    const f = fixture(src, ({ sandbox }) => { sandbox.routeRefreshSeq++; });
    f.target.dataset.action = "danmaku-favorite";
    const saved = [];
    f.sandbox.addDanmakuFavorite = text => saved.push(text);
    f.events.click(f.event());
    await flush();
    assert.deepEqual(saved, []);
    assert.deepEqual(f.notices, []);
  });
  test(label + ": a pointer press, cancellation or non-primary click must not repeat a danmaku", async () => {
    for (const button of [2, 1, 0]) {
      const f = fixture(src);
      f.events.pointerdown(f.event({ button }));
      if (button !== 0) f.events.click(f.event({ button }));
      else f.events.pointercancel?.(f.event());
      await flush();
      assert.deepEqual(f.sent, []);
      assert.equal(f.input.value, f.draft);
    }
    const f = fixture(src);
    f.events.click(f.event({ isTrusted: false }));
    await flush();
    assert.deepEqual(f.sent, []);
  });
  test(label + ": complete primary and keyboard clicks send once and preserve the exact draft", async () => {
    for (const detail of [1, 0]) {
      const f = fixture(src);
      if (detail) f.events.pointerdown(f.event());
      await flush();
      assert.deepEqual(f.sent, []);
      f.events.click(f.event({ detail }));
      await flush();
      assert.deepEqual(f.notices, []);
      assert.deepEqual(f.sent, ["弹幕"]);
      assert.equal(f.input.value, f.draft);
    }
  });
  test(label + ": a send button from a different editor cannot submit that editor's draft", async () => {
    const f = fixture(src);
    f.input.closest = () => ({});
    f.button.closest = () => ({ contains: () => false });
    f.events.click(f.event());
    await flush();
    assert.deepEqual(f.sent, []);
    assert.equal(f.input.value, f.draft);
  });
  test(label + ": do not send a different draft if the player changes its controls during input", async () => {
    for (const change of ["rejected", "truncated", "button", "input", "disabled", "route"]) {
      const f = fixture(src);
      f.input.dispatchEvent = event => {
        if (event.type !== "input" || f.input.value !== "弹幕") return;
        if (change === "rejected") f.input.value = f.draft;
        if (change === "truncated") f.input.value = "弹";
        if (change === "button") f.sandbox.findVisibleElement = () => null;
        if (change === "input") f.sandbox.findBilibiliDanmakuInput = () => ({ value: "新输入框" });
        if (change === "disabled") f.button.disabled = true;
        if (change === "route") f.sandbox.routeRefreshSeq++;
      };
      f.events.click(f.event());
      await flush();
      assert.deepEqual(f.sent, [], change);
      if (change !== "input" && change !== "route") assert.equal(f.input.value, f.draft, change);
    }
  });
  test(label + ": a tracking-only rewrite after sending still restores the draft without a second send", async () => {
    const f = fixture(src, ({ ms, sandbox }) => {
      if (ms !== 320) return;
      sandbox.state.danmakuDraftRoute = ++sandbox.routeRefreshSeq;
    });
    f.events.click(f.event());
    await flush();
    assert.deepEqual(f.sent, ["弹幕"]);
    assert.equal(f.input.value, f.draft);
    assert.equal(f.sandbox.state.danmakuDraftRoute, null);
  });
  test(label + ": never restore over a later edit, a cleared draft or a new page", async () => {
    for (const change of ["edited", "cleared", "route", "route-before-copy"]) {
      const f = fixture(src, ({ms, input, sandbox}) => {
        if (ms === 60 && change === "route-before-copy") sandbox.routeRefreshSeq++;
        if (ms !== 320) return;
        if (change === "route") sandbox.routeRefreshSeq++;
        else {
          input.value = change === "edited" ? "new" : "";
          input.input?.({ isTrusted: true });
        }
      });
      f.events.click(f.event());
      await flush();
      assert.deepEqual(f.sent, change === "route-before-copy" ? [] : ["弹幕"]);
      assert.equal(f.input.value, change === "route-before-copy" ? f.draft : change === "edited" ? "new" : "");
    }
  });
}
