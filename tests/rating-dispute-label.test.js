"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource, extractFunction, runInSandbox } = require("./_source");

for (const [name, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  test(name + " shows the full dispute label for the 447-vote rating", () => {
    const count = { 1: 42, 2: 24, 3: 33, 4: 88, 5: 119, 6: 75, 7: 29, 8: 11, 9: 3, 10: 23 };
    const source = readSource(file);
    const functions = ["getRatingCounts", "getRatingTotal", "getRatingStdDev", "getDisputeLabel"];
    const scope = { state: { subject: { rating: { count } } } };
    runInSandbox(functions.map(fn => extractFunction(source, fn)).join("\n"), scope);
    assert.equal(scope.getRatingTotal(), 447);
    assert.equal(scope.getRatingStdDev(), "2.1143");
    assert.equal(scope.getDisputeLabel(), "厨黑大战");
  });
}
