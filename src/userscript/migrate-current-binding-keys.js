  function migrateCurrentBindingKeys(subjectId) {
    const keys = getBindingKeysForCurrentPage();
    updateStoredBindings((bindings) => {
      let changed = false;
      for (const key of keys) {
        if (!bindings[key]) {
          bindings[key] = subjectId;
          changed = true;
        }
      }
      return changed;
    }).catch((error) => console.warn("[Biligumi Connector] Failed to migrate binding keys:", error));
  }
