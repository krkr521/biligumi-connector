"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const { repoRoot, USERSCRIPT_PATH, readSource, extractFunction, runInSandbox } = require("./_source");

const connection = { endpoint: "https://fixture.invalid/tenant/v2/chat/completions", key: "fixture-key" };
const json = value => async () => ({ status: 200, text: JSON.stringify(value) });
const clone = value => JSON.parse(JSON.stringify(value));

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
