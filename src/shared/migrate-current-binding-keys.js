  function migrateCurrentBindingKeys(subjectId, sourceKey, titleToken = "") {
    const keys = getBindingKeysForCurrentPage();
    if (!keys.some(key => !state.bindings[key])) return;
    if (!sourceKey && titleToken) {
      sourceKey = Object.keys(state.bindings).find(key => key.startsWith("title:")
        && key.endsWith("|" + titleToken) && Number(state.bindings[key]) === subjectId);
    }
    if (!sourceKey) return;
    mergeBindingKeys(keys, subjectId, sourceKey, captureRouteContext(), titleToken).catch((error) => {
      console.warn("[Biligumi Connector] Failed to migrate binding keys:", error);
    });
  }
