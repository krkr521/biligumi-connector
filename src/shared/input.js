  function readListValue(key, fallback) {
    const value = readValue(key, "");
    if (!value) return fallback;
    const parsed = tryParseJson(value);
    if (Array.isArray(parsed)) return parseList(parsed.join("\n"));
    return parseList(value);
  }

  function writeListValue(key, value) {
    writeValue(key, JSON.stringify(parseList(value.join("\n"))));
  }

  function parseList(value) {
    return String(value || "")
      .split(/[\n,，;；]+/)
      .map(stripWhitelistComment)
      .map(sanitizeWhitelistToken)
      .filter(Boolean)
      .filter((item, index, list) => list.indexOf(item) === index);
  }

  function parseWhitelistInput(value) {
    const labels = {};
    const items = String(value || "")
      .split(/[\n,，;；]+/)
      .map((rawItem) => {
        const raw = String(rawItem || "").trim();
        const item = sanitizeWhitelistToken(stripWhitelistComment(raw));
        const label = getWhitelistComment(raw);
        if (item && label) labels[item] = label;
        return item;
      })
      .filter(Boolean)
      .filter((item, index, list) => list.indexOf(item) === index);
    return { items, labels };
  }

  function stripWhitelistComment(value) {
    return String(value || "").replace(/\s*#.*$/, "").trim();
  }

  function sanitizeWhitelistToken(value) {
    const token = String(value || "").trim();
    if (!token || isSuspiciousWhitelistToken(token)) return "";
    return token;
  }

  function isSuspiciousWhitelistToken(value) {
    const token = String(value || "").trim();
    return token.length > 120
      || /[{};]/.test(token)
      || /\b(?:window|document|function|var|let|const|performance|playerInfo|embedPlayer)\b/i.test(token);
  }

  function normalizeStoredWhitelist() {
    const rawWhitelist = readValue(STORAGE.whitelist, "");
    const parsedRaw = tryParseJson(rawWhitelist);
    const rawWhitelistText = Array.isArray(parsedRaw) ? parsedRaw.join("\n") : rawWhitelist;
    const migrated = parseWhitelistInput(rawWhitelistText);
    const cleanedWhitelist = parseList([...state.whitelist, ...migrated.items].join("\n"));
    const changedWhitelist = cleanedWhitelist.join("\n") !== state.whitelist.join("\n");
    state.whitelist = cleanedWhitelist;
    state.whitelistLabels = pruneWhitelistLabels({ ...state.whitelistLabels, ...migrated.labels }, state.whitelist);
    if (changedWhitelist || Object.keys(migrated.labels).length) writeListValue(STORAGE.whitelist, state.whitelist);
    writeJsonValue(STORAGE.whitelistLabels, state.whitelistLabels);
  }

  function getWhitelistComment(value) {
    const match = String(value || "").match(/#\s*(.+)$/);
    return match ? cleanOwnerName(match[1]) : "";
  }

  function parseTags(value) {
    return String(value || "")
      .split(/[\s,，;；]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .filter((item, index, list) => list.indexOf(item) === index)
      .slice(0, 10);
  }
