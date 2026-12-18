import type { Platform } from "../types/platform";
export type {
  parseList,
  parseTags,
  readListValue,
};

  type Labels = Record<string, string>;
  declare const state: { whitelist: string[]; whitelistLabels: Labels };
  declare const readValue: Platform["readValue"];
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
