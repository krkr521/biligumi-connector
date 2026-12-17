import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Script } from "node:vm";
import { stripTypeScriptTypes } from "node:module";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const check = process.argv.includes("--check");
const used = new Map();
const read = path => readFileSync(resolve(root, path), "utf8").replace(/\r\n?/g, "\n");

// Node pads erased types with spaces. Only drop a gap before unambiguous
// punctuation. A gap between tokens can be essential, e.g. key!in(record).
function compile(text) {
  const lines = text.split("\n");
  return stripTypeScriptTypes(text).split("\n").map((line, i) => {
    const original = lines[i];
    if (line === original) return line;
    if (!line.trim()) return null;
    if (original.length !== line.length) return line;
    return line.replace(/ +/g, (spaces, start) => {
      const before = original.slice(start, start + spaces.length);
      if (before === spaces) return spaces;
      const end = start + spaces.length;
      if (!start || end === line.length) return "";
      if (before.endsWith(" ")) return " ";
      const memberAccess = line[end] === "." && !/[\d.?]/.test(line[start - 1]) && !/[\d.]/.test(line[end + 1]);
      return /[(),;\]]/.test(line[end]) || memberAccess ? "" : " ";
    });
  }).filter(line => line !== null).join("\n").replace(/^(?: *\n)+/, "").trimEnd();
}

function source(path) {
  if (!used.has(path)) {
    const text = read("src/" + path).trimEnd();
    used.set(path, path.endsWith(".ts") ? compile(text) : text);
  }
  return used.get(path);
}

// The installed scripts are classic scripts. Keep the connector in one private
// scope and preserve initialization order, including the early bgm.tv return.
const sections = [
  "routing.js", "subject-info.js", "panel.js", "settings.js",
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

function connector(target) {
  let host = source(target + "/host.js");
  const version = target === "extension"
    ? JSON.parse(read("extension/manifest.json")).version
    : host.match(/^\/\/ @version\s+(\S+)/m)?.[1];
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
    insert(source("shared/styles.js"), "    /* @platform settings.css */", source(target + "/settings.css")),
    source(target + "/startup.js"),
    ...sections.map(name => source("shared/" + name)),
  ].join("\n\n");
  const body = shared.replace(/^  \/\/ @(platform|userscript|extension) ([\w-]+\.[jt]s)(\n\n?|$)/gm,
    (_, scope, file, gap) => scope === "platform" || scope === target ? source(target + "/" + file) + gap : "");
  return insert(host, "  // @connector", body.trimEnd()) + "\n";
}

const outputs = {
  "userscript/biligumi-connector.user.js": connector("userscript"),
  "extension/content.js": connector("extension"),
  "extension/options.js": source("worker/options.ts") + "\n",
  "extension/background.js": source("worker/background.ts") + "\n",
};
for (const file of readdirSync(resolve(root, "src"), { recursive: true })) {
  const path = file.replaceAll("\\", "/");
  if (/\.(?:js|ts|css)$/.test(path) && !path.endsWith(".d.ts") && !used.has(path)) {
    throw new Error("Unused source " + path);
  }
}

// TS checks modules separately, but classic scripts allow a later function
// declaration to replace an earlier one in the same function body.
function checkFunctionNames(path, code) {
  const file = ts.createSourceFile(path, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  function visit(node) {
    if (ts.isSourceFile(node) || ts.isBlock(node)) {
      const names = new Map();
      for (const statement of node.statements) {
        if (!ts.isFunctionDeclaration(statement) || !statement.name) continue;
        const name = statement.name.text;
        const line = file.getLineAndCharacterOfPosition(statement.name.getStart(file)).line + 1;
        if (names.has(name)) {
          throw new Error('Duplicate function ' + name + ' in ' + path + ' at lines ' + names.get(name) + ' and ' + line);
        }
        names.set(name, line);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
}

// Validate every output before writing any file.
for (const [path, code] of Object.entries(outputs)) {
  if (/^\s*\/\/ @(connector|platform|runtime|extension|userscript)\b/m.test(code)) {
    throw new Error("Unresolved source slot in " + path);
  }
  new Script(code, { filename: path });
  checkFunctionNames(path, code);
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
