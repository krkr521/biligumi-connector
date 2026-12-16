import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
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
  "routing.js", "subject-info.js", "panel.js", "settings.js",
  "score-and-grid.js", "panel-events.js", "bindings.js", "subject-data.ts",
  "collection.ts", "deletion.ts", "auto-watch.ts", "player.js",
  "danmaku.js", "skip-controls.ts", "preferences.js", "editor.js",
  "relay.ts", "api.ts", "video-page.ts", "owners.js",
  "titles.ts", "episode-recognition.ts", "collection-layout.ts", "inference.ts",
  "mapping.ts", "parts.ts", "long-video.ts", "timeline.ts",
  "episodes.ts", "input.ts",
];

function connector(target) {
  let host = source(target + "/host.js");
  if (target === "extension") {
    host = host.replace("  // @runtime", () => source("extension/runtime.ts"));
  }
  const slot = "  // @connector";
  if (host.split(slot).length !== 2) throw new Error("Expected one connector slot in " + target);
  const shared = [
    source("shared/constants.js"),
    source("shared/initial-state.ts"),
    source("shared/styles.js").replace("    /* @platform settings.css */", () => source(target + "/settings.css")),
    source(target + "/startup.js"),
    ...sections.map(name => source("shared/" + name)),
  ].join("\n\n");
  const body = shared.replace(/^  \/\/ @(platform|userscript|extension) ([\w-]+\.[jt]s)(\n\n?|$)/gm,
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
