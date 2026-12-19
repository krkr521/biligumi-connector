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

  // Both settings writers already hold the Bilibili storage lock. Cancel
  // before changing the credential, even if the opener has been reloaded.
  // A failed token write must not reactivate a previously revoked login.
  async function cancelDeleteLoginForTokenChange(isCurrent) {
    const task = tryParseJson(await readValueFresh(STORAGE.deleteBridge, ""));
    if (!isCurrent() || !task?.nonce || task.status === "processing" || !isActiveDeleteBridgeTask(task)) return;
    const cancelled = await withDeleteBridgeIntent(task.nonce, "cancel", async valid => {
      const current = await readJsonValueFresh(STORAGE.deleteBridge, null);
      if (!valid()) return false;
      if (!isCurrent() || !current || current.status === "processing" || !isActiveDeleteBridgeTask(current)) return true;
      if (current.nonce !== task.nonce || current.createdAt !== task.createdAt
        || current.subjectId !== task.subjectId || current.expectedUsername !== task.expectedUsername) return false;
      await writeJsonValueAsync(STORAGE.deleteBridge, {
        ...current, status: "error", errorCode: "account-change", completedAt: Date.now(),
      });
      return true;
    });
    if (!cancelled) throw new Error("正在处理 Bangumi 删除任务，请稍后重试更改 Access Token。");
  }
