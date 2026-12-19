"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const ts = require("typescript");
const { repoRoot, readSource, extractFunction, extractConstants, extractObjectConstant } = require("./_source");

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
  for (const file of ["src", "extension/manifest.json"]) {
    fs.cpSync(path.join(repoRoot, file), path.join(root, file), { recursive: true });
  }
  // The fixture's cwd deliberately has no node_modules or ambient Chrome types.
  const build = (...args) => spawnSync(process.execPath, [path.join(repoRoot, "scripts/build.mjs"), "--root", root, ...args],
    { cwd: root, encoding: "utf8" });
  return { root, build };
}

test("build and --check work outside the repo and detect stale scripts without rewriting them", (t) => {
  const { root, build } = fixture(t);
  fs.mkdirSync(path.join(root, "src", "empty-directory.ts"));
  const first = build();
  assert.equal(first.status, 0, first.stderr);
  assert.doesNotMatch(first.stderr, /ExperimentalWarning/);
  for (const file of outputs) assert.equal(read(root, file), read(repoRoot, file), file);
  // Git can check out CRLF, then a platform-only edit rebuilds one script with LF.
  const broken = "extension/content.js";
  const installed = path.join(root, broken);
  const lf = read(root, broken);
  fs.writeFileSync(installed, lf.replace(/\n/g, "\r\n"));
  assert.ok(readSource(installed) === lf, "test fixtures should see the same source as the builder");
  const clean = build("--check");
  assert.equal(clean.status, 0, clean.stderr);
  fs.appendFileSync(installed, "\n// manual change\n");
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
    '  function fixtureLocal() { return (() => { function getRate() { return 1; } return getRate(); })(); }\n');
  fs.appendFileSync(path.join(root, "src/extension/storage.ts"), "\n  function fixtureChromeOnly() {}\n");
  fs.appendFileSync(path.join(root, "src/worker/background.ts"), '\nfunction fixtureWorker(s: "剧场版") { return s; }\n');
  const result = build();
  assert.equal(result.status, 0, result.stderr);
  const [user, extension] = outputs.slice(0, 2).map(file => read(root, file));
  for (const code of [user, extension]) {
    assert.equal(code.split("function fixtureLabel(").length, 2);
    assert.ok(code.includes('function fixtureLabel(value) { return "$&  $1" + value; }'));
    const helpers = ["fixtureHas", "fixtureLocal"].map(name => extractFunction(code, name)).join("\n");
    assert.equal(vm.runInNewContext(helpers + '\nfixtureHas("x", { x: 0 }) && fixtureLocal() === 1'), true);
  }
  assert.doesNotMatch(user, /fixtureChromeOnly/);
  assert.match(extension, /fixtureChromeOnly/);
  for (const file of outputs) {
    assert.equal(read(root, file).includes("function fixtureWorker(s)"), file === "extension/background.js", file);
  }
});

test("type erasure preserves Unicode, literal spacing, indentation and token boundaries", async () => {
  const { eraseTypes } = await import("../scripts/erase-types.mjs");
  const code = eraseTypes("fixture.ts", [
    '  const p:\t"剧场版" | "é" | "🔥" = "剧场版";',
    "",
    "  type Alias = '文字';",
    "",
    "  interface RecordData { value: string; }",
    "",
    "  class Sample {",
    "    private readonly label: string = p;",
    "    getLabel(this: Sample, fallback?: string) { return this.label || fallback; }",
    "  }",
    "  const f = <T>(x: T) => x;",
    "  function higher() { return <T>(x: T) => x; }",
    "  const v2: {",
    "    prop: string;",
    "  } = { prop: new Sample().getLabel() };",
    "  const value = f(v2!.prop);",
    "  const check = 2!.toString();",
    '  const spaces = "a  \u2002\tb";',
    '  const key = "value";',
    "  const result = higher()(key!in({ value }));",
  ].join("\n"));
  assert.ok(code.startsWith('  const p = "剧场版";\n\n  class Sample {\n    label = p;'), code);
  assert.match(code, /const f = \(x\) => x;/);
  assert.match(code, /return \(x\) => x;/);
  assert.match(code, /const value = f\(v2\.prop\);/);
  assert.doesNotMatch(code.split("const spaces")[0], /[\u00a0\u2002\ufeff\t]/u);
  assert.equal(vm.runInNewContext(code + "\nresult && value + check + spaces"), "剧场版2a  \u2002\tb");
});

test("type erasure keeps code after line comments, overloads and nested non-null assertions", async () => {
  const { eraseTypes } = await import("../scripts/erase-types.mjs");
  for (const newline of ["\n", "\r\n"]) {
    const code = eraseTypes("fixture.ts", [
      'import type { Thing } from "./types";',
      "export type { Thing };",
      'export type { Other } from "./types";',
      "namespace Types { export namespace Inner { export type Data = Thing; } }",
      "// keep the next statement executable",
      "type Alias = string; const one: string = 1!!.toString();",
      "abstract class Sample {",
      "  [key: string]: unknown; // preserve this comment too",
      "  abstract get label(): string; abstract set label(value: string);",
      "  constructor(value: string); constructor(value: unknown) { this.value = value; }",
      "}",
    ].join(newline));
    assert.ok(code.startsWith("// keep the next statement executable" + newline + "const one = 1 .toString();"), code);
    assert.match(code, /\/\/ preserve this comment too/);
    assert.doesNotMatch(code, /abstract|namespace|import|export|key:|label/);
    assert.equal(vm.runInNewContext(code + "\nnew Sample(one).value"), "1");
  }
});

test("type-only statements keep ASI boundaries before expressions and labels", async () => {
  const { eraseTypes } = await import("../scripts/erase-types.mjs");
  const examples = [
    "function f() { return\ntype T = 1; foo(); } f()",
    "const arr = []; const x = arr // keep\ntype T = 1; [0].map(foo); x === arr",
    "const x = foo\ntype T = 1; (foo)(); x === foo",
    "const x = foo as unknown\n(foo)(); x === foo",
    "const x = foo satisfies unknown\n[0].map(foo); x === foo",
    "outer: while (true) { break\ntype T = 1; outer(); }",
    "let x = 1\ntype T = 1; +x; x",
    "function* g() { yield\ntype T = 1; 42; } g().next().value",
    "let x = 1\ninterface T {}\n+foo(); x",
    "function f(ok) { if (ok) return\ntype T = number; 7; } f(true)",
    "if (true) debugger\ntype T = number; foo()",
    "if (true) foo()\ntype T = 1; [0].map(foo).join();",
    "function f() { loop: while (true) if (false) foo(); else break\ntype T = 1; foo(); } f()",
    "const x = foo\nfunction f(n: number): number; function f(n: number) {return n;} f(x())",
  ];
  for (const input of examples) {
    const code = eraseTypes("fixture.ts", input);
    const baseline = ts.transpileModule(input, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const run = output => vm.runInNewContext(output, { foo: () => 7 });
    assert.equal(run(code), run(baseline), code);
  }
});

test("erasing multiline arrow signatures keeps return, yield, throw and async attached", async () => {
  const { eraseTypes } = await import("../scripts/erase-types.mjs");
  const examples = [
    "function f() { return <T>\n(x: T) => x; } typeof f()",
    "function* f() { yield <T>\n(x: T) => x; } typeof f().next().value",
    "try { throw <T>\n(x: T) => x; } catch (e) { typeof e; }",
    "const f = async <T>\n(x: T): Promise<T> => x; typeof f",
    "const f = (x: number)\n: number => x; f(42)",
    "function f() { return <T> // input\n() // output\n: number => 42; } f()()",
  ];
  for (const newline of ["\n", "\r\n", "\u2028", "\u2029"]) {
    for (const example of examples) {
      const input = example.replaceAll("\n", newline);
      const code = eraseTypes("fixture.ts", input);
      const expected = ts.transpileModule(input, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
      assert.equal(vm.runInNewContext(code), vm.runInNewContext(expected), code);
      if (input.includes("// input")) {
        assert.ok(code.includes("// input" + newline) && code.includes("// output" + newline), code);
      }
    }
  }
});

test("assertions keep token boundaries after regexes and preserve adjacent comments", async () => {
  const { eraseTypes } = await import("../scripts/erase-types.mjs");
  const code = eraseTypes("fixture.ts", [
    "function f(this: object, /* input */ x: number) {",
    "  return x /* one */ ! /* two */ as /* three */ number /* four */ satisfies number;",
    "}",
    "f(1) + (/a/!in {'/a/': 1}) + (/b/!instanceof RegExp)",
  ].join("\n"));
  for (const comment of ["input", "one", "two", "three", "four"]) assert.ok(code.includes("/* " + comment + " */"), code);
  assert.equal(vm.runInNewContext(code), 3);
  const escaped = String.raw`const \u{61} = "x"; function ain(value: object) { return false; } \u{61}!in({ x: 1 })`;
  assert.equal(vm.runInNewContext(eraseTypes("fixture.ts", escaped)), true);
});

test("erasing as and satisfies preserves binary operand precedence", async () => {
  const { eraseTypes } = await import("../scripts/erase-types.mjs");
  for (const expression of [
    "1 + 2 as number * 3",
    "1 << 2 satisfies number + 1",
    "2 ** 3 as number ** 2",
    "1 + 2 as number * 3 as number ** 2",
    "1 + n! as number satisfies number * 3",
    "1 + 2 /* sum */ as // unit\nnumber * 3",
  ]) {
    const input = "const n: number | undefined = 2; const result = " + expression + "; result";
    const code = eraseTypes("fixture.ts", input);
    const expected = ts.transpileModule(input, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    assert.equal(vm.runInNewContext(code), vm.runInNewContext(expected), code);
  }
});

test("erasing an assertion keeps a unary base legal on the left of exponentiation", async () => {
  const { eraseTypes } = await import("../scripts/erase-types.mjs");
  for (const [input, expected] of [
    ["-2 as number ** 2", 4],
    ["+3 satisfies number ** 2", 9],
    ["~1 as unknown as number /* base */ ** 2", 4],
    ["(async () => await Promise.resolve(3) as number ** 2)()", 9],
    ["-2 as number ** 2 as number ** 3", 64],
    ["2 ** -3 as number", 0.125],
  ]) {
    const code = eraseTypes("fixture.ts", input);
    assert.equal(await vm.runInNewContext(code), expected, code);
  }
});

test("type erasure rejects runtime namespaces, inline type specifiers and angle-bracket assertions", async () => {
  const { eraseTypes } = await import("../scripts/erase-types.mjs");
  for (const input of [
    "namespace N { export const n = 1; }",
    'import { type T } from "./registry";',
    'export { type T } from "./registry";',
    "export { type T };",
    'import { type T, value } from "./module";',
    "export { type T, value };",
  ]) assert.throws(() => eraseTypes("fixture.ts", input), /type-only.*fixture\.ts/);
  assert.throws(() => eraseTypes("fixture.ts", "const n = a + <number>+b;"), /Angle-bracket.*fixture\.ts/);
});

test("every emitted module has the same JS syntax tree as TypeScript's own output", async () => {
  const { eraseTypes } = await import("../scripts/erase-types.mjs");
  const compilerOptions = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.Preserve, verbatimModuleSyntax: true };
  function shape(code) {
    const file = ts.createSourceFile("output.js", code, ts.ScriptTarget.ESNext, false, ts.ScriptKind.JS);
    const nodes = [];
    function visit(node) {
      // TS can drop extra parentheses when erasing assertions. Compare the
      // resulting operation tree and optional-chain boundaries, not spelling.
      if (ts.isParenthesizedExpression(node)) return visit(node.expression);
      nodes.push(node.kind, node.flags & ts.NodeFlags.OptionalChain, node === file ? null : node.text);
      ts.forEachChild(node, visit);
      nodes.push(-1);
    }
    visit(file);
    return nodes;
  }
  const dir = path.join(repoRoot, "src");
  for (const name of fs.readdirSync(dir, { recursive: true })) {
    if (!name.endsWith(".ts") || name.endsWith(".d.ts") || !fs.statSync(path.join(dir, name)).isFile()) continue;
    const input = read(dir, name).trimEnd();
    const expected = ts.transpileModule(input, { compilerOptions }).outputText;
    assert.deepEqual(shape(eraseTypes(name, input)), shape(expected), name);
  }
});

test("AST extraction stops at the closing brace and handles a final declaration", () => {
  const code = [
    "(() => {",
    "  function first() { function inner() {} return 1; }",
    "  let queue = Promise.resolve();",
    "  const base = 4;",
    "  const value = base +",
    "    1;",
    "  const object = { nested: { value: 8 } };",
    "  async function last() { return queue; }",
    "})();",
  ].join("\r\n");
  assert.equal(extractFunction(code, "first"), "  function first() { function inner() {} return 1; }");
  assert.equal(extractFunction(code, "last", { async: true }), "  async function last() { return queue; }");
  assert.throws(() => extractFunction(code, "last"), /async/);
  assert.throws(() => extractFunction(code, "inner"), /Missing function/);
  assert.equal(extractConstants(code, ["base", "value"]).value, 5);
  assert.equal(extractObjectConstant(code, "object").nested.value, 8);
  for (const file of outputs.slice(0, 2)) {
    assert.throws(() => extractConstants(read(repoRoot, file), ["isMovie"]), /Missing or ambiguous constant isMovie/);
  }
});

for (const file of ["options", "background"]) {
  test("checks the proposed " + file + " script even with no generated file", t => {
    const { root, build } = fixture(t);
    fs.appendFileSync(path.join(root, "src/worker/" + file + ".ts"), "\nvoid STORAGE;\n");
    const result = build("--check");
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, new RegExp(file + "\\.js.*Cannot find name 'STORAGE'"));
    for (const output of outputs) assert.equal(fs.existsSync(path.join(root, output)), false);
  });
}

test("check resolves JS names against the assembled platform and granted APIs", t => {
  const { root, build } = fixture(t);
  fs.appendFileSync(path.join(root, "src/shared/routing.js"),
    "\n  function fixtureUnknown() { chrome.runtime.sendMessage(); GM_withoutGrant(); missingHelper(); }\n");
  const result = build();
  assert.equal(result.status, 1);
  for (const output of outputs) assert.equal(fs.existsSync(path.join(root, output)), false);
  for (const name of ["chrome", "GM_withoutGrant", "missingHelper"]) {
    assert.ok(result.stderr.includes("Cannot find name '" + name + "'"), result.stderr);
  }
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

test("connector declarations cannot shadow names in an enclosing script scope", t => {
  const { root, build } = fixture(t);
  const startup = "src/extension/startup.js";
  const host = "src/extension/host.js";
  const body = read(root, startup);
  const wrapper = read(root, host);
  for (const [addition, expected] of [
    ["const GM_setValuesAsync = async (values) => {};", "variable GM_setValuesAsync"],
    ["let other, storageCache;", "variable storageCache"],
    ["const { slot: [, ...GM_setValuesAsync] } = { slot: [] };", "variable GM_setValuesAsync"],
    ["class GM_setValuesAsync {}", "class GM_setValuesAsync"],
    ["function storageCache() {}", "function storageCache"],
  ]) {
    fs.writeFileSync(path.join(root, startup), "  " + addition + "\n" + body);
    const result = build();
    assert.equal(result.status, 1, addition);
    assert.ok(result.stderr.includes("Duplicate " + expected + " in extension/content.js at lines "), result.stderr);
  }
  fs.writeFileSync(path.join(root, startup), body);
  fs.writeFileSync(path.join(root, host), wrapper.replace("function runUserscriptConnector()",
    "function runUserscriptConnector({ inner: GM_setValuesAsync })"));
  const audit = build("--check");
  assert.equal(audit.status, 1);
  assert.match(audit.stderr, /Duplicate parameter GM_setValuesAsync in extension\/content\.js at lines \d+ and \d+/);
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

test("the userscript has exactly one complete version tag in metadata", (t) => {
  const { root, build } = fixture(t);
  const file = "src/userscript/host.js";
  const original = read(root, file);
  for (const replacement of ["", "// @version 1.2.3 extra", "// @version 1.2.3\n// @version 1.2.4"]) {
    const broken = original.replace(/^\/\/ @version.*$/m, replacement) + "\n// @version 1.2.3\n";
    fs.writeFileSync(path.join(root, file), broken);
    const result = build();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Invalid version for userscript/);
  }
});

test("guard script initialization through parentheses, void, initializers and immediate calls", t => {
  const { root, build } = fixture(t);
  const startup = path.join(root, "src/userscript/startup.js");
  const body = read(root, "src/userscript/startup.js");
  for (const replacement of [
    "void (init)(); let late = 1;",
    "const start = init(), late = 1;",
    "(() => init())(); let late = 1;",
  ]) {
    fs.writeFileSync(startup, body.replace("  init();", "  " + replacement));
    assert.match(build().stderr, /before init\(\)/, replacement);
  }
});

for (const [description, addition, error] of [
  ["duplicate switch bindings", "switch (1) { case 0: function dup() {} case 1: function dup() {} }", /Duplicate function dup|already been declared/],
  ["duplicate adapter", "// @platform storage.ts", /Duplicate source slot userscript\/storage\.ts/],
  ["unresolved line slot", "// @platform not-a-valid-file", /Unresolved source slot/],
  ["unresolved block slot", "/* @platform forgotten.css */", /Unresolved source slot/],
  ["var overwriting a function", "var getRate;", /instead of var/],
  ["parameter shadowed by function", "function shadow({ arg }) { function arg() {} }", /Duplicate function arg/],
  ["shadowing the outer runtime", "function isExtensionRuntimeAvailable() {}", /Duplicate function isExtensionRuntimeAvailable/],
  ["initializer after init", "let tooLate = 123;", /before init\(\)/],
]) {
  test("rejects " + description + " before writing output", t => {
    const { root, build } = fixture(t);
    fs.appendFileSync(path.join(root, "src/shared/input.ts"), "\n  " + addition + "\n");
    const result = build();
    assert.equal(result.status, 1);
    assert.match(result.stderr, error);
    for (const file of outputs) assert.equal(fs.existsSync(path.join(root, file)), false);
  });
}
