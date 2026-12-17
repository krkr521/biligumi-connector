export type {
  readValue, writeValue, readValueFresh, readJsonValueFresh,
  writeValueAsync, writeJsonValueAsync, writeListValueAsync,
};

declare const GM_getValue: typeof import("./runtime").GM_getValue;
declare const GM_setValue: typeof import("./runtime").GM_setValue;
declare const GM_getValueFresh: typeof import("./runtime").GM_getValueFresh;
declare const GM_setValueAsync: typeof import("./runtime").GM_setValueAsync;
declare const parseStoredJsonForUpdate: typeof import("../shared/episodes").parseStoredJsonForUpdate;
declare const parseList: typeof import("../shared/input").parseList;

  function readValue<T extends string | number>(key: string, fallback: T): string | T {
    try {
      const value = GM_getValue(key, fallback);
      if (typeof value === "string") return value;
      return typeof fallback === "number" && typeof value === "number" ? String(value) : fallback;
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

  async function readValueFresh(key: string, fallback: string): Promise<string> {
    const value = await GM_getValueFresh(key, fallback);
    if (typeof value !== "string") throw new Error("扩展存储数据格式异常，已取消操作以保留原有数据。");
    return value;
  }

  async function readJsonValueFresh(key: string, fallback: unknown): Promise<unknown> {
    const value = await readValueFresh(key, JSON.stringify(fallback));
    return parseStoredJsonForUpdate(value, fallback);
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
