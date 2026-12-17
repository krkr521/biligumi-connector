  function migrateCurrentBindingKeys(subjectId) {
    const bindingKeys = getBindingKeysForCurrentPage();
    if (bindingKeys.some((key) => !state.bindings[key])) {
      mergeBindingKeys(bindingKeys, subjectId).catch((error) => {
        console.warn("[Biligumi Connector] Failed to migrate binding keys:", error);
      });
    }
  }
