export type {
  readValue, writeValue, readValueFresh, readJsonValueFresh,
  writeValueAsync, writeJsonValueAsync, writeListValueAsync,
};

declare function GM_getValue<T extends string | number>(key: string, fallback: T): string | T;
declare function GM_setValue(key: string, value: string): void;
declare function GM_getValueFresh(key: string, fallback: string): Promise<string>;
declare function GM_setValueAsync(key: string, value: string): Promise<void>;
declare const tryParseJson: typeof import("../shared/episodes").tryParseJson;
declare const parseList: typeof import("../shared/input").parseList;

  function readValue<T extends string | number>(key: string, fallback: T): string | T {
    try {
      return GM_getValue(key, fallback);
    } catch (error) {
      throw new Error(`扩展存储不可用，请刷新页面后重试：${error && typeof error === "object" && "message" in error && error.message ? error.message : error}`);
    }
  }

  function writeValue(key: string, value: string): void {
    try {
      GM_setValue(key, value);
    } catch (error) {
      throw new Error(`扩展存储不可用，请刷新页面后重试：${error && typeof error === "object" && "message" in error && error.message ? error.message : error}`);
    }
  }

  function readValueFresh(key: string, fallback: string): Promise<string> {
    return GM_getValueFresh(key, fallback);
  }

  async function readJsonValueFresh(key: string, fallback: unknown): Promise<unknown> {
    const value = await readValueFresh(key, "");
    if (!value) return fallback;
    return tryParseJson(value) || fallback;
  }

  function writeValueAsync(key: string, value: string): Promise<void> {
    return GM_setValueAsync(key, value);
  }

  function writeJsonValueAsync(key: string, value: unknown): Promise<void> {
    return writeValueAsync(key, JSON.stringify(value));
  }

  function writeListValueAsync(key: string, value: readonly string[]): Promise<void> {
    return writeValueAsync(key, JSON.stringify(parseList(value.join("\n"))));
  }
