  function migrateCurrentBindingKeys(subjectId) {
    const bindingKeys = getBindingKeysForCurrentPage();
    let changed = false;
    for (const key of bindingKeys) {
      if (!state.bindings[key]) {
        state.bindings[key] = subjectId;
        changed = true;
      }
    }
    if (changed) {
      mergeBindingKeys(bindingKeys, subjectId).catch((error) => {
        console.warn("[Biligumi Connector] Failed to migrate binding keys:", error);
      });
    }
  }
