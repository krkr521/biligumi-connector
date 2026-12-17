export type { readJsonValueFresh };

declare function GM_getValue(key: string, fallback: string): unknown;
declare const parseStoredJsonForUpdate: typeof import("../shared/episodes").parseStoredJsonForUpdate;

  function readJsonValueFresh(key: string, fallback: unknown): unknown {
    // A failed read must not turn into a successful overwrite of another tab's data.
    const value = GM_getValue(key, JSON.stringify(fallback));
    return parseStoredJsonForUpdate(value, fallback);
  }
