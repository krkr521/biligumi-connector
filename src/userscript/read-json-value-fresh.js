  function readJsonValueFresh(key, fallback) {
    // A failed read must not turn into a successful overwrite of another tab's data.
    const value = GM_getValue(key, "");
    return value ? tryParseJson(value) || fallback : fallback;
  }
