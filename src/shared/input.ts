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
  declare const writeValue: Platform["writeValue"];
  declare const writeJsonValue: typeof import("./episodes").writeJsonValue;
  declare const tryParseJson: typeof import("./episodes").tryParseJson;

  function readListValue(key: string, fallback: string[]): string[] {
    const value = readValue(key, "");
    if (!value) return fallback;
    const parsed = tryParseJson(value);
    if (Array.isArray(parsed)) return parseList(parsed.join("\n"));
    return parseList(value);
  }

  function writeListValue(key: string, value: readonly string[]): void {
    writeValue(key, JSON.stringify(parseList(value.join("\n"))));
  }

  // Called under the settings lock. Apply only the displayed rows' changes to
  // a fresh list. A labels-only retry must also preserve newly added rows.
  async function prepareWhitelistUpdate(displayed: string, draft: string): Promise<{ items: string[]; labels: Labels }> {
    const raw = await readValueFresh(STORAGE.whitelist, "[]");
    const parsed = tryParseJson(raw);
    // Older versions also stored newline-separated IDs without JSON encoding.
    if (/^\s*[\[{]/.test(raw) && !Array.isArray(parsed)) {
      throw new Error("白名单数据格式异常，已取消操作以保留原有数据。");
    }
    const latest = parseList(Array.isArray(parsed) ? parsed.join("\n") : raw);
    const labels = await readJsonValueFresh(STORAGE.whitelistLabels, {}) as Labels;
    const before = new Set(parseWhitelistInput(displayed).items);
    const next = parseWhitelistInput(draft);
    const kept = new Set(next.items);
    const items = latest.filter(item => !before.has(item) || kept.has(item));
    for (const item of next.items) {
      if (!before.has(item) && !items.includes(item)) items.push(item);
    }
    return { items, labels: pruneWhitelistLabels({ ...next.labels, ...labels }, items) };
  }

  function parseList(value: unknown): string[] {
    return String(value || "")
      .split(/[\n,，;；]+/)
      .map(stripWhitelistComment)
      .map(sanitizeWhitelistToken)
      .filter(Boolean)
      .filter((item, index, list) => list.indexOf(item) === index);
  }

  function parseWhitelistInput(value: unknown): { items: string[]; labels: Labels } {
    const labels: Labels = {};
    const items = String(value || "")
      .split(/[\n,，;；]+/)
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
      || /[{};]/.test(token)
      || /\b(?:window|document|function|var|let|const|performance|playerInfo|embedPlayer)\b/i.test(token);
  }

  function normalizeStoredWhitelist(): void {
    const rawWhitelist = readValue(STORAGE.whitelist, "");
    const parsedRaw = tryParseJson(rawWhitelist);
    const rawWhitelistText = Array.isArray(parsedRaw) ? parsedRaw.join("\n") : rawWhitelist;
    const migrated = parseWhitelistInput(rawWhitelistText);
    const cleanedWhitelist = parseList([...state.whitelist, ...migrated.items].join("\n"));
    const changedWhitelist = cleanedWhitelist.join("\n") !== state.whitelist.join("\n");
    state.whitelist = cleanedWhitelist;
    const previousLabels = state.whitelistLabels;
    state.whitelistLabels = pruneWhitelistLabels({ ...previousLabels, ...migrated.labels }, state.whitelist);
    if (changedWhitelist || Object.keys(migrated.labels).length) writeListValue(STORAGE.whitelist, state.whitelist);
    if (Object.keys(previousLabels).length !== Object.keys(state.whitelistLabels).length
      || Object.entries(state.whitelistLabels).some(([key, label]) => previousLabels[key] !== label)) {
      writeJsonValue(STORAGE.whitelistLabels, state.whitelistLabels);
    }
  }

  function getWhitelistComment(value: unknown): string {
    const match = String(value || "").match(/#\s*(.+)$/);
    return match ? cleanOwnerName(match[1]) : "";
  }

  function parseTags(value: unknown): string[] {
    return String(value || "")
      .split(/[\s,，;；]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .filter((item, index, list) => list.indexOf(item) === index)
      .slice(0, 10);
  }
