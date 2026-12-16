  async function clearDeleteBridgeTask(nonce, requiredStatus = "") {
    const matches = (task) => task?.nonce === nonce && (!requiredStatus || task.status === requiredStatus);
    return withBindingsLock(async () => {
      const current = await readJsonValueFresh(STORAGE.deleteBridge, null);
      if (!matches(current)) return false;
      try {
        await GM_deleteValueAsync(STORAGE.deleteBridge);
      } catch (_) {
        const latest = await readJsonValueFresh(STORAGE.deleteBridge, null);
        if (!matches(latest)) return false;
        await writeJsonValueAsync(STORAGE.deleteBridge, null);
      }
      return true;
    });
  }
