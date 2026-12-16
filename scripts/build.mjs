import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { Script } from "node:vm";
import { stripTypeScriptTypes } from "node:module";

const root = fileURLToPath(new URL("../", import.meta.url));
const check = process.argv.includes("--check");
const used = new Map();
const read = path => readFileSync(resolve(root, path), "utf8").replace(/\r\n?/g, "\n");

// Node erases type-only syntax by padding it with spaces. Collapse just that
// padding, leaving quotes, comments and indentation in the real JS untouched.
function compile(text) {
  const lines = text.split("\n");
  return stripTypeScriptTypes(text).split("\n").map((line, i) => {
    const original = lines[i];
    if (line === original) return line;
    if (!line.trim()) return null;
    if (original.length !== line.length) return line.trimEnd();
    return line.replace(/ +/g, (spaces, start) => {
      const before = original.slice(start, start + spaces.length);
      if (before === spaces) return spaces;
      return start && start + spaces.length < line.length && before.endsWith(" ") ? " " : "";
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
  "routing", "subject-info", "panel", "settings", "score-and-grid", "panel-events",
  "bindings", "subject-data", "collection", "deletion", "auto-watch", "player",
  "danmaku", "skip-controls", "preferences", "editor", "relay", "api", "video-page",
  "owners", "titles", "episode-recognition", "collection-layout", "inference",
  "mapping", "parts", "long-video", "timeline", "episodes", "input",
];

const typed = new Set(["input", "collection", "subject-data", "api", "relay", "episodes", "parts", "timeline", "auto-watch", "skip-controls", "titles", "video-page", "deletion", "episode-recognition", "collection-layout", "inference", "long-video", "mapping"]);

function connector(target) {
  const host = source(target + "/host.js");
  const slot = "  // @connector";
  if (host.split(slot).length !== 2) throw new Error("Expected one connector slot in " + target);
  const shared = [
    source("shared/state.js"),
    source("shared/styles.js").replace("    /* @platform settings.css */", () => source(target + "/settings.css")),
    source(target + "/startup.js"),
    ...sections.map(name => source("shared/" + name + (typed.has(name) ? ".ts" : ".js"))),
  ].join("\n\n");
  const body = shared.replace(/^  \/\/ @(platform|userscript|extension) ([\w-]+\.js)(\n\n?|$)/gm,
    (_, scope, file, gap) => scope === "platform" || scope === target ? source(target + "/" + file) + gap : "");
  return host.replace(slot, () => body.trimEnd()) + "\n";
}

const outputs = {
  "userscript/biligumi-connector.user.js": connector("userscript"),
  "extension/content.js": connector("extension"),
  "extension/options.js": source("worker/options.ts") + "\n",
  "extension/background.js": source("worker/background.ts") + "\n",
};
for (const dir of ["shared", "userscript", "extension", "worker"]) {
  for (const file of readdirSync(resolve(root, "src", dir))) {
    if (!used.has(dir + "/" + file)) throw new Error("Unused source " + dir + "/" + file);
  }
}
for (const [path, code] of Object.entries(outputs)) {
  new Script(code, { filename: path });
  if (code === read(path)) continue;
  if (check) {
    console.error("Out of date: " + path + ". Run npm run build.");
    process.exitCode = 1;
  } else {
    writeFileSync(resolve(root, path), code);
    console.log("Built " + path);
  }
}
