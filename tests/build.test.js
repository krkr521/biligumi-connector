"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { repoRoot } = require("./_source");

const outputs = [
  "userscript/biligumi-connector.user.js",
  "extension/content.js",
  "extension/background.js",
  "extension/options.js",
];
const read = (root, file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "biligumi-build-"));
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
    '\n  function fixtureLabel(value: string): string { return "$&  $1" + value; }\n');
  fs.appendFileSync(path.join(root, "src/extension/storage.ts"), "\n  function fixtureChromeOnly() {}\n");
  const result = build();
  assert.equal(result.status, 0, result.stderr);
  const [user, extension] = outputs.slice(0, 2).map(file => read(root, file));
  for (const code of [user, extension]) {
    assert.equal(code.split("function fixtureLabel(").length, 2);
    assert.ok(code.includes('function fixtureLabel(value) { return "$&  $1" + value; }'));
  }
  assert.doesNotMatch(user, /fixtureChromeOnly/);
  assert.match(extension, /fixtureChromeOnly/);
});

test("a misplaced source cannot silently disappear from both packages", (t) => {
  const { root, build } = fixture(t);
  fs.writeFileSync(path.join(root, "src/shared/unused.ts"), "function missing() {}\n");
  const result = build();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unused source shared\/unused\.ts/);
  for (const file of outputs) assert.equal(fs.existsSync(path.join(root, file)), false);
});
