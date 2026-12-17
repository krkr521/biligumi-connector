"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const { repoRoot } = require("./_source");

const outputs = [
  "userscript/biligumi-connector.user.js",
  "extension/content.js",
  "extension/background.js",
  "extension/options.js",
];
const read = (root, file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");

function fixture(t) {
  // Resolve the same locked TypeScript parser as the real build, without
  // copying the repository's generated outputs into the fixture.
  const root = fs.mkdtempSync(path.join(repoRoot, "node_modules", "biligumi-build-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const file of ["src", "extension/manifest.json", "scripts/build.mjs"]) {
    fs.cpSync(path.join(repoRoot, file), path.join(root, file), { recursive: true });
  }
  const build = (...args) => spawnSync(process.execPath, ["scripts/build.mjs", ...args], { cwd: root, encoding: "utf8" });
  return { root, build };
}

test("a clean build needs no previous output and detects stale scripts without rewriting them", (t) => {
  const { root, build } = fixture(t);
  const first = build();
  assert.equal(first.status, 0, first.stderr);
  for (const file of outputs) assert.equal(read(root, file), read(repoRoot, file), file);
  const broken = "extension/content.js";
  fs.appendFileSync(path.join(root, broken), "\n// manual change\n");
  const audit = build("--check");
  assert.equal(audit.status, 1);
  assert.match(audit.stderr, /Out of date: extension\/content\.js/);
  assert.match(read(root, broken), /manual change/);
  assert.equal(build().status, 0);
  for (const file of outputs) assert.equal(read(root, file), read(repoRoot, file), file);
});

test("shared TS runs on both platforms and a single-platform edit stays local", (t) => {
  const { root, build } = fixture(t);
  fs.appendFileSync(path.join(root, "src/shared/input.ts"),
    '\n  function fixtureLabel(value: string): string { return "$&  $1" + value; }\n' +
    '  function fixtureHas(key: string | null, record: object): boolean { return key!in(record); }\n' +
    '  function fixtureLocal() { function getRate() { return 1; } return getRate(); }\n');
  fs.appendFileSync(path.join(root, "src/extension/storage.ts"), "\n  function fixtureChromeOnly() {}\n");
  const result = build();
  assert.equal(result.status, 0, result.stderr);
  const [user, extension] = outputs.slice(0, 2).map(file => read(root, file));
  for (const code of [user, extension]) {
    assert.equal(code.split("function fixtureLabel(").length, 2);
    assert.ok(code.includes('function fixtureLabel(value) { return "$&  $1" + value; }'));
    const helpers = code.match(/  function fixture(?:Has|Local)\(.*$/gm).join("\n");
    assert.equal(vm.runInNewContext(helpers + '\nfixtureHas("x", { x: 0 }) && fixtureLocal() === 1'), true);
  }
  assert.doesNotMatch(user, /fixtureChromeOnly/);
  assert.match(extension, /fixtureChromeOnly/);
});

test("a second implementation in the same scope fails before any package is written", (t) => {
  const { root, build } = fixture(t);
  fs.appendFileSync(path.join(root, "src/extension/storage.ts"),
    "\n  function getRate(value: number): number { return Math.trunc(100 * value); }\n");
  const result = build();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Duplicate function getRate in extension\/content\.js at lines \d+ and \d+/);
  for (const file of outputs) assert.equal(fs.existsSync(path.join(root, file)), false);
});

for (const file of ["shared/unused.ts", "shared/search/parse.ts", "new-platform/extra.js"]) {
  test("unused source is rejected at any depth: " + file, (t) => {
    const { root, build } = fixture(t);
    const target = path.join(root, "src", file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, "function missing() {}\n");
    const result = build("--check");
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes("Unused source " + file), result.stderr);
    for (const output of outputs) assert.equal(fs.existsSync(path.join(root, output)), false);
  });
}

test("extension versions must be readable by the update checker", (t) => {
  const { root, build } = fixture(t);
  const file = "extension/manifest.json";
  const manifest = JSON.parse(read(root, file));
  for (const version of ["0.03.36", "0.3.65536"]) {
    fs.writeFileSync(path.join(root, file), JSON.stringify({ ...manifest, version }));
    const result = build();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Invalid version for extension/);
  }
});
