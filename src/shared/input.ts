import type { Platform } from "../types/platform";
export type {
  parseList,
  parseTags,
  readListValue,
};

  type Labels = Record<string, string>;
  declare const state: { whitelist: string[]; whitelistLabels: Labels };
  declare const readValue: Platform["readValue"];
  declare const readValueFresh: Platform["readValueFresh"];
  declare const readJsonValueFresh: Platform["readJsonValueFresh"];
  declare const writeJsonValueAsync: Platform["writeJsonValueAsync"];
  declare const withBindingsLock: typeof import("./binding-store").withBindingsLock;
  declare const tryParseJson: typeof import("./episodes").tryParseJson;

  function readListValue(key: string, fallback: string[]): string[] {
    const value = readValue(key, "");
    if (!value) return fallback;
    try {
      return parseList(storedWhitelistText(value));
    } catch (_) {
      return fallback;
    }
  }

  function storedWhitelistText(raw: string): string {
    // Older installations stored plain names or newline-separated UIDs.
    const parsed = tryParseJson(raw);
    if (Array.isArray(parsed) && parsed.every(item => typeof item === "string")) return parsed.join("\n");
    if (/^\d+$/.test(raw.trim())) return raw;
    if (parsed === null && raw.trim() !== "null" && !/^\s*[\[{"\]}]/.test(raw)) {
      // Legacy plain lists allowed a new entry after a commented UID on
      // the same line. The dialog and JSON arrays use one row per entry.
      return raw.replace(/[,，;；]/g, "\n");
    }
    throw new Error("白名单数据格式异常，已取消操作以保留原有数据。");
  }

  async function readWhitelistForUpdate() {
    const text = storedWhitelistText(await readValueFresh(STORAGE.whitelist, "[]"));
    const labels = await readJsonValueFresh(STORAGE.whitelistLabels, {}) as Labels;
    if (Object.values(labels).some(label => typeof label !== "string")) {
      throw new Error("白名单标签格式异常，已取消操作以保留原有数据。");
    }
    return { text, labels };
  }

  // Called under the settings lock. Apply only the displayed rows' changes to
  // a fresh list. A labels-only retry must also preserve newly added rows.
  async function prepareWhitelistUpdate(displayed: string, draft: string): Promise<{ items: string[]; labels: Labels }> {
    const { text, labels } = await readWhitelistForUpdate();
    const latest = parseWhitelistInput(text);
    const before = new Set(parseWhitelistInput(displayed).items);
    const next = parseWhitelistInput(draft);
    const kept = new Set(next.items);
    const items = latest.items.filter(item => !before.has(item) || kept.has(item));
    for (const item of next.items) {
      if (!before.has(item) && !items.includes(item)) items.push(item);
    }
    return { items, labels: pruneWhitelistLabels({ ...latest.labels, ...next.labels, ...labels }, items) };
  }

  function parseList(value: unknown): string[] {
    return String(value || "")
      .split(/\r?\n/).flatMap(line => stripWhitelistComment(line).split(/[,，;；]+/))
      .map(sanitizeWhitelistToken)
      .filter(Boolean)
      .filter((item, index, list) => list.indexOf(item) === index);
  }

  function parseWhitelistInput(value: unknown): { items: string[]; labels: Labels } {
    const labels: Labels = {};
    const items = String(value || "")
      .split(/\r?\n/).flatMap(line => {
        const comment = line.indexOf("#");
        if (comment < 0) return line.split(/[,，;；]+/);
        const tokens = line.slice(0, comment).split(/[,，;；]+/);
        tokens[tokens.length - 1] += line.slice(comment);
        return tokens;
      })
      .map((rawItem) => {
        const raw = String(rawItem || "").trim();
        const item = sanitizeWhitelistToken(stripWhitelistComment(raw));
        const label = getWhitelistComment(raw);
        if (item && label) labels[item] = label;
        return item;
      })
      .filter(Boolean)
      .filter((item, index, list) => list.indexOf(item) === index);
    return { items, labels };
  }

  function stripWhitelistComment(value: unknown): string {
    return String(value || "").replace(/\s*#.*$/, "").trim();
  }

  function sanitizeWhitelistToken(value: unknown): string {
    const token = String(value || "").trim();
    if (!token || isSuspiciousWhitelistToken(token)) return "";
    return token;
  }

  function isSuspiciousWhitelistToken(value: unknown): boolean {
    const token = String(value || "").trim();
    return token.length > 120
      || /[{},，;；#\r\n]/.test(token)
      || /\b(?:window|document|function|var|let|const|performance|playerInfo|embedPlayer)\b/i.test(token);
  }

  async function normalizeStoredWhitelist(): Promise<void> {
    const previous = state.whitelistLabels;
    if (!readValue(STORAGE.whitelist, "").includes("#")
      && Object.keys(previous).every(key => state.whitelist.includes(key))) return;
    try {
      await withBindingsLock(async () => {
        const { text, labels } = await readWhitelistForUpdate();
        const migrated = parseWhitelistInput(text);
        const merged = { ...labels };
        for (const [key, name] of Object.entries(migrated.labels)) {
          if (labels[key] === previous[key]) merged[key] = name;
        }
        const cleaned = pruneWhitelistLabels(merged, migrated.items);
        // Save labels before removing the only legacy copy of a comment.
        if (JSON.stringify(cleaned) !== JSON.stringify(labels)) await writeJsonValueAsync(STORAGE.whitelistLabels, cleaned);
        if (Object.keys(migrated.labels).length) await writeJsonValueAsync(STORAGE.whitelist, migrated.items);
        state.whitelist = migrated.items;
        state.whitelistLabels = cleaned;
      });
    } catch (_) {
      // Optional startup cleanup must never replace unreadable storage.
    }
  }

  function getWhitelistComment(value: unknown): string {
    const match = String(value || "").match(/#\s*(.+)$/);
    return match ? cleanOwnerName(match[1]) : "";
  }

  function parseTags(value: unknown, savedTags?: readonly string[], selectedTags?: readonly string[]): string[] {
    const text = String(value || "");
    const knownTags = selectedTags || savedTags;
    // The single-line input strips newlines. Initial HTML also replaces NUL.
    // Keep the exact saved or clicked labels while their display is unchanged.
    if (Array.isArray(knownTags) && knownTags.every(tag => typeof tag === "string")) {
      const displayed = knownTags.join(" ").replace(/[\r\n]/g, "");
      if (text === displayed || text === displayed.replace(/\0/g, "\uFFFD")) {
        return Array.from(new Set(knownTags.filter(Boolean)));
      }
    }
    const separator = /[\s,，;；]/;
    // A shortcut can temporarily remove a saved label. Keep its boundaries
    // if the user types it back in a different position or with extra spacing.
    const labels: string[] = [
      ...(Array.isArray(savedTags) ? savedTags : []),
      ...(Array.isArray(selectedTags) ? selectedTags : []),
    ]
      .filter(tag => typeof tag === "string" && separator.test(tag))
      .sort((a, b) => b.length - a.length);
    const tags = new Set<string>();
    const words = /[^\s,，;；]+|./gs;
    let word;
    // Keep overflow visible to the editor instead of removing a saved tag
    // from the end when the user inserts another one at the beginning.
    while ((word = words.exec(text))) {
      // A saved or clicked label can contain the same separators used to
      // enter new tags. Prefer the longest exact label at a boundary.
      const offset = word.index;
      const known = labels.find(tag => text.startsWith(tag, offset)
        && (offset + tag.length === text.length || separator.test(text[offset + tag.length])));
      if (!known && separator.test(word[0])) continue;
      const tag = known || word[0];
      words.lastIndex = offset + tag.length;
      tags.add(tag);
    }
    return Array.from(tags);
  }
