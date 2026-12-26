"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const { repoRoot, USERSCRIPT_PATH, readSource, extractFunction, runInSandbox } = require("./_source");

const connection = { endpoint: "https://fixture.invalid/tenant/v2/chat/completions", key: "fixture-key" };
const json = value => async () => ({ status: 200, text: JSON.stringify(value) });
const clone = value => JSON.parse(JSON.stringify(value));

async function openAiForm(source, adapter) {
  class Control {
    value = "";
    classList = { toggle() {} };
    listeners = {};
    addEventListener(type, listener) { this.listeners[type] = listener; }
    setAttribute(name, value) { this[name] = value; }
    replaceChildren(first) { this.value = first.value; }
    add() {}
    focus() {}
  }
  const controls = new Map();
  const field = id => {
    if (!controls.has(id)) controls.set(id, Object.assign(new Control(), { id }));
    return controls.get(id);
  };
  const root = field("root");
  root.querySelector = selector => field(selector.replace(/^#/, ""));
  const host = { attachShadow: () => root, isConnected: true };
  const names = ["aiEndpoint", "aiConnection", "aiSettings", "isAiEffort", "aiModelEfforts", "readAiModels", "mountAiForm"];
  const form = runInSandbox(names.map(name => extractFunction(source, name, {
    async: name === "readAiModels" || name === "mountAiForm",
  })).join("\n"), {
    URL, HTMLButtonElement: Control, Option: class { constructor(_, value) { this.value = value; } },
    window: { clearTimeout, setTimeout }, document: { body: {} },
  });
  await form.mountAiForm(host, adapter);
  return {
    field,
    click: id => field("fieldset").listeners.click({ isTrusted: true, target: field(id) }),
    edit(id, value) {
      const target = field(id);
      target.value = value;
      root.listeners.input({ isTrusted: true, target });
      target.listeners.change?.({ isTrusted: true, target });
    },
  };
}

for (const [platform, file] of [["userscript", USERSCRIPT_PATH], ["extension", path.join(repoRoot, "extension/options.js")]]) {
  const source = readSource(file);
  const functions = ["aiEndpoint", "aiConnection", "isAiEffort", "aiModelEfforts", "readAiModels"];
  const api = runInSandbox(functions.map(name => extractFunction(source, name, { async: name === "readAiModels" })).join("\n"), { URL });

  test(platform + ": model reads reuse only the exact API prefix, with no completion body or pagination", async () => {
    const calls = [];
    const send = async request => {
      calls.push(clone(request));
      const id = "vendor/model:fast";
      return json(calls.length === 1
        ? { data: [id, { id }, "plain"], next: "https://other.invalid/page2" }
        : { data: { id, reasoning_effort: { enum: ["adaptive", "deep"] } } })();
    };
    const config = api.aiConnection({ endpoint: "https://fixture.invalid/tenant/v2/", key: "" }, connection);
    assert.deepEqual(clone(config), connection);
    assert.throws(() => api.aiConnection({ endpoint: "https://fixture.invalid/other/v2" }, connection), /重新输入/);
    const list = await api.readAiModels(config, send);
    assert.deepEqual(clone([...list]), [["vendor/model:fast", null], ["plain", null]]);
    const detail = await api.readAiModels(config, send, "vendor/model:fast");
    assert.deepEqual(clone([...detail]), [["vendor/model:fast", ["adaptive", "deep"]]]);
    assert.deepEqual(calls, ["", "/vendor%2Fmodel%3Afast"].map(suffix =>
      ({ url: "https://fixture.invalid/tenant/v2/models" + suffix, key: connection.key, method: "GET" })));
  });

  test(platform + ": a late catalog cannot finish a partial manual model ID or clear an effort draft", async () => {
    for (const model of [true, false]) {
      let saved = { ...connection, enabled: false, model: "fixture", effort: "low", format: "json_schema" };
      const entered = Promise.withResolvers(), catalog = Promise.withResolvers();
      const calls = [];
      const ui = await openAiForm(source, {
        load: async () => saved, save: async config => { saved = config; }, allow: async () => true,
        transport: async request => {
          calls.push(request.method);
          entered.resolve();
          return catalog.promise;
        },
      });
      if (model) ui.edit("model", " ");
      const refresh = ui.click("refresh");
      await entered.promise;
      if (!model) ui.edit("effort", " ");
      const input = model ? "model-id" : "effort-id";
      ui.edit(input, model ? "vendor" : "h");
      catalog.resolve(await json([{ id: "vendor", reasoning_efforts: [] }, { id: "fixture", reasoning_efforts: ["low", "high"] }])());
      await refresh;
      assert.equal(ui.field(model ? "custom" : "custom-effort").hidden, false);
      assert.equal(ui.field(input).value, model ? "vendor" : "h");
      assert.equal(ui.field("refresh").disabled, false);
      ui.edit(input, model ? "vendor/custom" : "high");
      await ui.click("save");
      assert.equal(saved.model, model ? "vendor/custom" : "fixture");
      assert.equal(saved.effort, model ? "" : "high");
      assert.deepEqual(calls, ["GET"]);
    }
  });

  test(platform + ": manual edits preserve permission prompts and a remote clear wins during authorization", async () => {
    let saved = { ...connection, enabled: false, model: "fixture", effort: "low", format: "json_schema" };
    const grant = Promise.withResolvers();
    let asked = 0, calls = 0;
    const ui = await openAiForm(source, {
      load: async () => saved,
      allow: async () => ++asked === 1 ? false : grant.promise,
      transport: async () => { calls++; return json(["fixture"])(); },
    });
    await ui.click("refresh");
    assert.equal(ui.field("refresh").textContent, "授权并获取");
    ui.edit("model", " ");
    ui.edit("model-id", "vendor/custom");
    ui.edit("effort", " ");
    ui.edit("effort-id", "high");
    assert.equal(ui.field("refresh").textContent, "授权并获取");
    const refresh = ui.click("refresh");
    saved = null;
    grant.resolve(true);
    await refresh;
    assert.equal(calls, 0);
    assert.match(ui.field("models-status").textContent, /另一页已修改/);
    assert.equal(ui.field("effort-id").value, "high");
  });

  test(platform + ": only explicit effort enumerations are offered for the matching model", async () => {
    const models = await api.readAiModels(connection, json({ models: [
      { id: "empty", reasoning_efforts: [] },
      { id: "disabled", capabilities: { reasoning: false }, reasoning_efforts: ["ignore"] },
      { id: "default-only", reasoning_effort: "low", supports_reasoning: true },
      { id: "flag-only", supported_parameters: ["reasoning_effort"] },
      { id: "nested", capabilities: { reasoning: { efforts: ["slow", "slow", "deep_2", "invalid level", false] } } },
      { id: "descriptor", supported_parameters: [{ name: "reasoning_effort", options: [{ value: "standard" }, { value: "max" }] }] },
      { id: "levels", supported_reasoning_levels: [{ effort: "extra-high" }] },
      { id: "repeated" }, { id: "repeated", metadata: { reasoning_effort: { values: ["adaptive"] } } },
    ] }));
    assert.deepEqual(clone([...models]), [
      ["empty", []], ["disabled", []], ["default-only", null], ["flag-only", null],
      ["nested", ["slow", "deep_2"]], ["descriptor", ["standard", "max"]],
      ["levels", ["extra-high"]], ["repeated", ["adaptive"]],
    ]);
  });

  test(platform + ": malformed entries, different model details and reflected keys never become options", async () => {
    const models = await api.readAiModels(connection, json([
      null, {}, { id: 1 }, " ", "bad id", "a".repeat(161), ".", "..", "\ud800", connection.key, "echo/" + connection.key,
      { id: "ok", supported_reasoning_efforts: ["fast", "echo-" + connection.key, connection.key, "bad\nvalue", "a".repeat(33)] },
    ]));
    assert.deepEqual(clone([...models]), [["ok", ["fast"]]]);
    await assert.rejects(api.readAiModels(connection, json({ id: "other", reasoning_efforts: ["deep"] }), "ok"), /模型信息/);
    await assert.rejects(api.readAiModels(connection, () => assert.fail("invalid model path"), ".."), /模型信息/);
    for (const status of [200, 401, 403, 404, 405, 429, 503]) {
      await assert.rejects(api.readAiModels(connection, async () => ({ status, text: connection.key })),
        error => !error.message.includes(connection.key));
    }
    await assert.rejects(api.readAiModels(connection, json(["a".repeat(4 * 1024 * 1024), "valid"])), /模型信息/);
    const many = await api.readAiModels(connection, json(Array.from({ length: 2100 }, (_, i) => "test-" + i)));
    assert.equal(many.size, 2000);
  });
}
