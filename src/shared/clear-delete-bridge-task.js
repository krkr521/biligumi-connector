  async function clearDeleteBridgeTask(nonce, requiredStatus = "") {
    const matches = (task) => task?.nonce === nonce && task.status !== "processing"
      && (!requiredStatus || task.status === requiredStatus);
    const clear = async (valid = () => true) => {
      const current = await readJsonValueFresh(STORAGE.deleteBridge, null);
      if (!valid() || !matches(current)) return false;
      try {
        await deleteValueAsync(STORAGE.deleteBridge);
      } catch (_) {
        const latest = await readJsonValueFresh(STORAGE.deleteBridge, null);
        if (!valid() || !matches(latest)) return false;
        await writeJsonValueAsync(STORAGE.deleteBridge, null);
      }
      return true;
    };
    return withBindingsLock(async () => {
      const observed = await readJsonValueFresh(STORAGE.deleteBridge, null);
      if (!matches(observed)) return false;
      if (observed.status === "success" || observed.status === "error") return clear();
      return withDeleteBridgeIntent(nonce, "cancel", clear);
    });
  }
