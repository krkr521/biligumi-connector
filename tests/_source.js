"use strict";

// Shared source-extraction helpers for connector tests.
// Every extraction is strict: a missing anchor must fail the test instead of
// silently falling back to a hand-copied constant or mock.

const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ts = require("typescript");
const { isScriptScope } = require("../scripts/script-scope.cjs");

const repoRoot = path.resolve(__dirname, "..");
const USERSCRIPT_PATH = path.join(repoRoot, "userscript", "biligumi-connector.user.js");
const EXTENSION_PATH = path.join(repoRoot, "extension", "content.js");

// These two generated scripts stay fixed within a test process. Reuse their
// strings as index keys when hundreds of isolated VM fixtures load them.
const installedSources = new Map();

function readSource(filePath) {
  if (installedSources.has(filePath)) return installedSources.get(filePath);
  // Match the builder before slicing or replacing multiline script fragments.
  const source = fs.readFileSync(filePath, "utf8").replace(/\r\n?/g, "\n");
  if (filePath === USERSCRIPT_PATH || filePath === EXTENSION_PATH) installedSources.set(filePath, source);
  return source;
}

// Parse each installed script once per test process. Only index declarations
// at script scope or in the connector and runtime IIFEs, excluding local helpers.
const scriptIndexes = new Map();

function indexScript(source) {
  if (scriptIndexes.has(source)) return scriptIndexes.get(source);
  const file = ts.createSourceFile("installed.js", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const functions = new Map();
  const constants = new Map();
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name && isScriptScope(node.parent)) {
      const name = node.name.text;
      const start = node.getStart(file);
      const line = source.lastIndexOf("\n", start - 1) + 1;
      const entry = {
        start: /^\s*$/.test(source.slice(line, start)) ? line : start,
        end: node.end,
        async: !!node.modifiers?.some(token => token.kind === ts.SyntaxKind.AsyncKeyword),
      };
      functions.set(name, functions.has(name) ? null : entry);
    }
    if (ts.isVariableStatement(node) && node.declarationList.flags & ts.NodeFlags.Const && isScriptScope(node.parent)) {
      for (const declaration of node.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
        const name = declaration.name.text;
        const entry = {
          expression: declaration.initializer.getText(file),
          object: ts.isObjectLiteralExpression(declaration.initializer),
        };
        constants.set(name, constants.has(name) ? null : entry);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  const index = { functions, constants };
  scriptIndexes.set(source, index);
  return index;
}

function extractFunction(source, name, options = {}) {
  const entry = indexScript(source).functions.get(name);
  assert.notEqual(entry, null, "Ambiguous function " + name + " in source");
  assert.ok(entry, "Missing function " + name + " in source");
  assert.equal(entry.async, !!options.async, "Unexpected async modifier for " + name);
  return source.slice(entry.start, entry.end).replace(/\r\n/g, "\n");
}

// Evaluate only the requested initializers, in dependency order.
function extractConstants(source, names) {
  const sandbox = vm.createContext({});
  const { constants } = indexScript(source);
  for (const name of names) {
    const entry = constants.get(name);
    assert.ok(entry, "Missing or ambiguous constant " + name + " in source");
    sandbox[name] = vm.runInContext("(" + entry.expression + ")", sandbox);
  }
  return sandbox;
}

function extractObjectConstant(source, name, sandbox = {}) {
  const entry = indexScript(source).constants.get(name);
  assert.ok(entry?.object, "Missing or ambiguous object literal " + name + " in source");
  return vm.runInNewContext("(" + entry.expression + ")", sandbox);
}

function runInSandbox(code, sandbox) {
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  return sandbox;
}

module.exports = {
  repoRoot,
  USERSCRIPT_PATH,
  EXTENSION_PATH,
  readSource,
  extractFunction,
  extractConstants,
  extractObjectConstant,
  runInSandbox,
};
