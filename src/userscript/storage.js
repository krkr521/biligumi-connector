  function readValueFresh(key, fallback) {
    return readValue(key, fallback);
  }

  function readValue(key, fallback) {
    try {
      return GM_getValue(key, fallback);
    } catch (_error) {
      // Never fall back to page localStorage: it is readable by any script on
      // the host page and could leak the Access Token. Fail closed instead.
      return fallback;
    }
  }

  function writeValue(key, value) {
    try {
      GM_setValue(key, value);
    } catch (_error) {
      // Never fall back to page localStorage (token/binding leakage). Fail
      // closed so the caller surfaces broken storage instead of silently
      // persisting secrets to origin-readable storage.
      throw new Error("油猴存储不可用，无法保存设置。请确认脚本管理器（Tampermonkey/Violentmonkey）已启用。");
    }
  }
