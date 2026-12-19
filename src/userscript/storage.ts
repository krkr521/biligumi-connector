export type {
  readValue, writeValue, readValueFresh, readAutomaticRelayAccess,
  writeValueAsync, deleteValueAsync, writeSettingsValues,
};

declare function GM_getValue(key: string, fallback: string | number): unknown;
declare function GM_setValue(key: string, value: string): void;

declare function GM_deleteValue(key: string): void;

  async function readAutomaticRelayAccess(): Promise<{ enabled: boolean; token: unknown }> {
    return {
      enabled: GM_getValue(STORAGE.apiRelayAutoFallback, "0") === "1",
      token: GM_getValue(STORAGE.token, ""),
    };
  }

  async function readValueFresh(key: string, fallback: string): Promise<string> {
    const value = GM_getValue(key, fallback);
    if (typeof value !== "string") throw new Error("油猴存储数据格式异常，已取消操作以保留原有数据。");
    return value;
  }

  async function writeValueAsync(key: string, value: string): Promise<void> {
    writeValue(key, value);
  }

  async function deleteValueAsync(key: string): Promise<void> {
    GM_deleteValue(key);
  }

  function readValue<T extends string | number>(key: string, fallback: T, invalid?: string): string | T {
    try {
      const value = GM_getValue(key, fallback);
      if (typeof value === "string") return value;
      return typeof fallback === "number" && typeof value === "number" ? String(value) : invalid ?? fallback;
    } catch (_error) {
      // Never fall back to page localStorage: it is readable by any script on
      // the host page and could leak the Access Token. Fail closed instead.
      return invalid ?? fallback;
    }
  }

  function writeValue(key: string, value: string): void {
    try {
      GM_setValue(key, value);
    } catch (_error) {
      // Never fall back to page localStorage (token/binding leakage). Fail
      // closed so the caller surfaces broken storage instead of silently
      // persisting secrets to origin-readable storage.
      throw new Error("油猴存储不可用，无法保存设置。请确认脚本管理器（Tampermonkey/Violentmonkey）已启用。");
    }
  }

  async function writeSettingsValues(values: Record<string, string>, committed: (key: string, value: string) => void): Promise<void> {
    // GM_setValue is synchronous. Publish each successful key even if a
    // later write fails, and leave the dialog open for the unsaved fields.
    for (const [key, value] of Object.entries(values)) {
      writeValue(key, value);
      committed(key, value);
    }
  }
