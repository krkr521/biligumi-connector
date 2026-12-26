export type {
  readValue, writeValue, readValueFresh, readAutomaticRelayAccess,
  writeValueAsync, deleteValueAsync, writeSettingsValues,
};

declare const GM_setValuesAsync: typeof import("./runtime").GM_setValuesAsync;
declare const GM_deleteValueAsync: typeof import("./runtime").GM_deleteValueAsync;
declare const GM_getValue: typeof import("./runtime").GM_getValue;
declare const GM_setValue: typeof import("./runtime").GM_setValue;
declare const refreshChromeStorage: typeof import("./runtime").refreshChromeStorage;
declare const GM_getValueFresh: typeof import("./runtime").GM_getValueFresh;
declare const GM_setValueAsync: typeof import("./runtime").GM_setValueAsync;
declare const state: Pick<import("../types/collection").CollectionState, "checkTokenRevision">;

  function readValue<T extends string | number>(key: string, fallback: T, invalid?: string): string | T {
    try {
      const value = GM_getValue(key, fallback);
      if (typeof value === "string") return value;
      return typeof fallback === "number" && typeof value === "number" ? String(value) : invalid ?? fallback;
    } catch (_error) {
      // Match the userscript's display-only fallback. Read-modify-write
      // operations use readValueFresh and must still propagate read failures.
      return invalid ?? fallback;
    }
  }

  function writeValue(key: string, value: string): void {
    try {
      GM_setValue(key, value);
    } catch (error) {
      throw new Error(`扩展存储不可用，请刷新页面后重试：${error && typeof error === "object" && "message" in error && error.message ? error.message : error}`);
    }
  }

  async function readAutomaticRelayAccess(): Promise<{ enabled: boolean; token: unknown }> {
    await refreshChromeStorage([STORAGE.apiRelayAutoFallback, STORAGE.token]);
    const enabled = GM_getValue(STORAGE.apiRelayAutoFallback, "0") === "1";
    const token = GM_getValue(STORAGE.token, "");
    state.checkTokenRevision?.(token, GM_getValue(STORAGE.tokenRevision, ""));
    return { enabled, token };
  }

  async function readValueFresh(key: string, fallback: string): Promise<string> {
    const value = await GM_getValueFresh(key, fallback);
    if (typeof value !== "string") throw new Error("扩展存储数据格式异常，已取消操作以保留原有数据。");
    if (key === STORAGE.token) state.checkTokenRevision?.(value, GM_getValue(STORAGE.tokenRevision, ""));
    return value;
  }

  async function deleteValueAsync(key: string): Promise<void> {
    await GM_deleteValueAsync(key);
  }

  async function writeValueAsync(key: string, value: string): Promise<void> {
    return GM_setValueAsync(key, value);
  }

  async function writeSettingsValues(values: Record<string, string>, committed: (key: string, value: string) => void): Promise<void> {
    await GM_setValuesAsync(values);
    // A conflicting onChanged event can trigger a newer, confirmed read
    // while the write is pending. Report the value that won that race.
    for (const key of Object.keys(values)) {
      const stored = GM_getValue(key, "");
      committed(key, typeof stored === "string" ? stored : "");
    }
  }
