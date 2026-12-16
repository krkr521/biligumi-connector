  function readValue(key, fallback) {
    try {
      return GM_getValue(key, fallback);
    } catch (error) {
      throw new Error(`扩展存储不可用，请刷新页面后重试：${error && error.message ? error.message : error}`);
    }
  }

  function writeValue(key, value) {
    try {
      GM_setValue(key, value);
    } catch (error) {
      throw new Error(`扩展存储不可用，请刷新页面后重试：${error && error.message ? error.message : error}`);
    }
  }

  function readValueFresh(key, fallback) {
    return GM_getValueFresh(key, fallback);
  }

  async function readJsonValueFresh(key, fallback) {
    const value = await readValueFresh(key, "");
    if (!value) return fallback;
    return tryParseJson(value) || fallback;
  }

  function writeValueAsync(key, value) {
    return GM_setValueAsync(key, value);
  }

  function writeJsonValueAsync(key, value) {
    return writeValueAsync(key, JSON.stringify(value));
  }

  function writeListValueAsync(key, value) {
    return writeValueAsync(key, JSON.stringify(parseList(value.join("\n"))));
  }
