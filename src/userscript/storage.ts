export type { readValueFresh, readValue, writeValue };

declare function GM_getValue(key: string, fallback: string | number): unknown;
declare function GM_setValue(key: string, value: string): void;

  function readValueFresh<T extends string | number>(key: string, fallback: T): string | T {
    return readValue(key, fallback);
  }

  function readValue<T extends string | number>(key: string, fallback: T): string | T {
    try {
      const value = GM_getValue(key, fallback);
      if (typeof value === "string") return value;
      return typeof fallback === "number" && typeof value === "number" ? String(value) : fallback;
    } catch (_error) {
      // Never fall back to page localStorage: it is readable by any script on
      // the host page and could leak the Access Token. Fail closed instead.
      return fallback;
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
