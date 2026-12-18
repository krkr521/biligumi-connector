export type {
  readValue, writeValue, readValueFresh,
  writeValueAsync, deleteValueAsync, writeSettingsValues,
};

declare const GM_setValuesAsync: typeof import("./runtime").GM_setValuesAsync;
declare const GM_deleteValueAsync: typeof import("./runtime").GM_deleteValueAsync;
declare const GM_getValue: typeof import("./runtime").GM_getValue;
declare const GM_setValue: typeof import("./runtime").GM_setValue;
declare const GM_getValueFresh: typeof import("./runtime").GM_getValueFresh;
declare const GM_setValueAsync: typeof import("./runtime").GM_setValueAsync;

  function readValue<T extends string | number>(key: string, fallback: T, invalid?: string): string | T {
    try {
      const value = GM_getValue(key, fallback);
      if (typeof value === "string") return value;
      return typeof fallback === "number" && typeof value === "number" ? String(value) : invalid ?? fallback;
    } catch (error) {
      if (invalid !== undefined) return invalid;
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

  async function deleteValueAsync(key: string): Promise<void> {
    await GM_deleteValueAsync(key);
  }

  async function writeValueAsync(key: string, value: string): Promise<void> {
    return GM_setValueAsync(key, value);
  }

  async function writeSettingsValues(values: Record<string, string>, committed: (key: string) => void): Promise<void> {
    await GM_setValuesAsync(values);
    for (const key of Object.keys(values)) committed(key);
  }
