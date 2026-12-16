export type { readJsonValueFresh };

declare function GM_getValue(key: string, fallback: string): string;
declare const tryParseJson: typeof import("../shared/episodes").tryParseJson;

  function readJsonValueFresh(key: string, fallback: unknown): unknown {
    // A failed read must not turn into a successful overwrite of another tab's data.
    const value = GM_getValue(key, "");
    return value ? tryParseJson(value) || fallback : fallback;
  }
