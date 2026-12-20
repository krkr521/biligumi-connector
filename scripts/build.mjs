import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Script } from "node:vm";
import { eraseTypes } from "./erase-types.mjs";
import { isScriptScope } from "./script-scope.cjs";
import ts from "typescript";

const { values } = parseArgs({ options: { root: { type: "string" }, check: { type: "boolean" } } });
const root = values.root ? resolve(values.root) : fileURLToPath(new URL("../", import.meta.url));
const check = values.check;
const used = new Map();
const read = path => readFileSync(resolve(root, path), "utf8").replace(/\r\n?/g, "\n");

function source(path) {
  if (!used.has(path)) {
    const text = read("src/" + path).trimEnd();
    used.set(path, path.endsWith(".ts") ? eraseTypes(path, text) : text);
  }
  return used.get(path);
}

// The installed scripts are classic scripts. Keep the connector in one private
// scope and preserve initialization order, including the early bgm.tv return.
const sections = [
  "routing.js", "subject-info.js", "panel.js", "settings.js", "ai-titles.js",
  "score-and-grid.js", "panel-events.js", "bindings.js", "subject-data.ts",
  "collection.ts", "deletion.ts", "auto-watch.ts", "player.js",
  "danmaku.js", "skip-controls.ts", "preferences.js", "editor.js",
  "relay.ts", "api.ts", "video-page.ts", "owners.js",
  "titles.ts", "episode-recognition.ts", "collection-layout.ts", "inference.ts",
  "mapping.ts", "parts.ts", "long-video.ts", "timeline.ts",
  "episodes.ts", "input.ts",
];

function insert(text, slot, body) {
  if (text.split(slot).length !== 2) throw new Error("Expected a single " + slot);
  // Script bodies may contain replacement patterns such as $& or $1.
  return text.replace(slot, () => body);
}

function userscriptVersion(host) {
  const metadata = host.match(/^\/\/ ==UserScript==[ \t]*$([\s\S]*?)^\/\/ ==\/UserScript==[ \t]*$/m);
  const lines = metadata?.[1].match(/^\/\/[ \t]*@version\b.*$/gm);
  return lines?.length === 1 ? lines[0].match(/^\/\/[ \t]*@version[ \t]+(\S+)[ \t]*$/)?.[1] : undefined;
}

// tsc checks each TS module strictly. This additional link check resolves
// names and calls across the actual JS + TS fragments in each classic script.
// Only the userscript may refer to the GM globals granted by its header.
function checkConnectorGlobals(path, code, extension) {
  const options = {
    target: ts.ScriptTarget.ES2022, allowJs: true, checkJs: true, noEmit: true,
    types: extension ? ["chrome"] : [], skipLibCheck: true,
    typeRoots: extension ? [fileURLToPath(new URL("../node_modules/@types", import.meta.url))] : undefined,
  };
  // Check the proposed script, including on a first build or a stale --check.
  // Each output runs in its own environment and cannot supply another's names.
  const host = ts.createCompilerHost(options);
  const readFile = host.readFile;
  host.readFile = name => resolve(name) === path ? code : readFile(name);
  const program = ts.createProgram([path], options, host);
  const file = program.getSourceFile(path);
  const header = extension ? "" : file.text.split("// ==/UserScript==")[0];
  const grants = new Set(Array.from(header.matchAll(/^\/\/\s*@grant\s+(GM_\w+)\s*$/gm), match => match[1]));
  // Missing names (including shorthand properties), use before declaration,
  // const writes, non-callable expressions, and incompatible argument counts.
  const codes = new Set([2304, 2552, 18004, 2448, 2454, 2588, 2349, 2554, 2555, 2556]);
  const errors = program.getSemanticDiagnostics(file).filter(diagnostic => {
    if (!codes.has(diagnostic.code)) return false;
    const token = file.text.slice(diagnostic.start, diagnostic.start + diagnostic.length);
    return !grants.has(token);
  });
  if (errors.length) {
    throw new Error(ts.formatDiagnostics(errors, {
      getCurrentDirectory: () => root, getCanonicalFileName: file => file, getNewLine: () => "\n",
    }));
  }
}

function connector(target) {
  let host = source(target + "/host.js");
  const version = target === "extension"
    ? JSON.parse(read("extension/manifest.json")).version
    : userscriptVersion(host);
  if (typeof version !== "string" || !/^\d+(?:\.\d+){2,3}$/.test(version)
    || (target === "extension" && version.split(".").some(part => /^0\d/.test(part) || Number(part) > 65535))) {
    throw new Error("Invalid version for " + target);
  }
  host = insert(host, "__BUILD_VERSION__", version);
  if (target === "extension") {
    host = insert(host, "  // @runtime", source("extension/runtime.ts"));
  }
  const shared = [
    source("shared/constants.js"),
    source("shared/initial-state.ts"),
    insert(source("shared/styles.js"), "    /* @shared settings.css */", source("shared/settings.css")),
    source(target + "/startup.js"),
    ...sections.map(name => source("shared/" + name)),
  ].join("\n\n");
  const slots = new Set();
  const body = shared.replace(/^  \/\/ @(platform|shared|userscript|extension) ([\w-]+\.[jt]s)(\n\n?|$)/gm,
    (_, scope, file, gap) => {
      if (scope !== "platform" && scope !== "shared" && scope !== target) return "";
      const path = (scope === "shared" ? "shared" : target) + "/" + file;
      if (slots.has(path)) throw new Error("Duplicate source slot " + path);
      slots.add(path);
      return source(path) + gap;
    });
  return insert(host, "  // @connector", body.trimEnd()) + "\n";
}

function workerScript(name) {
  return source("worker/" + name + ".ts").replace(/^  \/\/ @(shared|worker) ([\w-]+\.ts)$/gm,
    (_, folder, file) => source(folder + "/" + file)) + "\n";
}

const outputs = {
  "userscript/biligumi-connector.user.js": connector("userscript"),
  "extension/content.js": connector("extension"),
  "extension/options.js": workerScript("options"),
  "extension/background.js": workerScript("background"),
};
for (const file of readdirSync(resolve(root, "src"), { recursive: true, withFileTypes: true })) {
  if (!file.isFile()) continue;
  const path = relative(resolve(root, "src"), resolve(file.parentPath, file.name)).replaceAll("\\", "/");
  if (/\.(?:js|ts|css)$/.test(path) && !path.endsWith(".d.ts") && !used.has(path)) {
    throw new Error("Unused source " + path);
  }
}

// Classic scripts allow a later function declaration to override an earlier
// one or a parameter. The nested connector IIFE must also not shadow the
// runtime it is assembled with. Local function scopes stay independent.
function checkDeclarations(path, code) {
  const file = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const scriptNames = new Map();
  const lineAt = node => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
  function startupCall(node) {
    if (ts.isFunctionLike(node)) return;
    if (ts.isCallExpression(node)) {
      const target = ts.skipParentheses(node.expression);
      if (ts.isIdentifier(target) && ["init", "bootstrapConnector"].includes(target.text)) return target.text;
      // A directly invoked function runs now, unlike a callback passed to a call.
      if (ts.isFunctionExpression(target) || ts.isArrowFunction(target)) {
        const nested = ts.forEachChild(target, startupCall);
        if (nested) return nested;
      }
    }
    return ts.forEachChild(node, startupCall);
  }
  function addBinding(names, binding, kind) {
    if (!ts.isIdentifier(binding)) {
      for (const item of binding.elements) {
        if (ts.isBindingElement(item)) addBinding(names, item.name, kind);
      }
      return;
    }
    const name = binding.text;
    const line = lineAt(binding);
    if (names.has(name)) {
      throw new Error("Duplicate " + kind + " " + name + " in " + path + " at lines " + names.get(name) + " and " + line);
    }
    names.set(name, line);
  }
  function visit(node) {
    if (ts.isVariableDeclarationList(node) && !(node.flags & ts.NodeFlags.BlockScoped)) {
      throw new Error("Use let or const instead of var in " + path + " at line " + lineAt(node));
    }
    if (ts.isSourceFile(node) || ts.isBlock(node) || ts.isCaseBlock(node)) {
      const scriptScope = isScriptScope(node);
      const names = scriptScope ? scriptNames : new Map();
      for (const parameter of node.parent?.parameters || []) addBinding(names, parameter.name, "parameter");
      let startup = "";
      const statements = ts.isCaseBlock(node) ? node.clauses.flatMap(clause => clause.statements) : node.statements;
      for (const statement of statements) {
        const lexical = ts.isVariableStatement(statement) && (statement.declarationList.flags & ts.NodeFlags.BlockScoped);
        if (lexical) {
          for (const declaration of statement.declarationList.declarations) {
            if (startup) throw new Error("Initialize script variables before " + startup + "() in " + path + " at line " + lineAt(declaration));
            addBinding(names, declaration.name, "variable");
            if (scriptScope) startup ||= startupCall(declaration);
          }
          continue;
        }
        if (ts.isFunctionDeclaration(statement) && statement.name) {
          addBinding(names, statement.name, "function");
        } else if (ts.isClassDeclaration(statement) && statement.name) {
          if (startup) throw new Error("Initialize script variables before " + startup + "() in " + path + " at line " + lineAt(statement));
          addBinding(names, statement.name, "class");
        }
        if (scriptScope) startup ||= startupCall(statement);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
}

// Validate every output before writing any file.
for (const [path, code] of Object.entries(outputs)) {
  if (/(?:^\s*\/\/|\/\*)\s*@(connector|platform|runtime|shared|extension|userscript)\b/m.test(code)) {
    throw new Error("Unresolved source slot in " + path);
  }
  new Script(code, { filename: path });
  checkDeclarations(path, code);
}
for (const [path, code] of Object.entries(outputs)) {
  checkConnectorGlobals(resolve(root, path), code, path.startsWith("extension/"));
}
for (const [path, code] of Object.entries(outputs)) {
  if (existsSync(resolve(root, path)) && code === read(path)) continue;
  if (check) {
    console.error("Out of date: " + path + ". Run npm run build.");
    process.exitCode = 1;
  } else {
    mkdirSync(dirname(resolve(root, path)), { recursive: true });
    writeFileSync(resolve(root, path), code);
    console.log("Built " + path);
  }
}
