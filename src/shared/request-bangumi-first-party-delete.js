  async function requestBangumiFirstPartyDelete(subjectId, expectedUsername, tokenSnapshot = state.token || "", operationContext = null) {
    const nonce = createDeleteBridgeNonce();
    const createdAt = Date.now();
    const task = {
      version: 1,
      nonce,
      subjectId: Number(subjectId),
      expectedUsername: String(expectedUsername || ""),
      createdAt,
      status: "pending",
    };
    let installed = false;
    await withBindingsLock(async () => {
      // Token changes share this lock, but their notifications can arrive later.
      if (!tokenSnapshot || await readValueFresh(STORAGE.token, "") !== tokenSnapshot) {
        throw new Error("当前账号已切换，已停止删除。请刷新后重试。");
      }
      // A confirmation can outlive the collection it was opened for.
      // Deletion receipts use this same lock and catch-up only reads storage.
      if (operationContext?.deleting && state.catchUpEpisodeChange
        && (!await state.catchUpEpisodeChange() || state.collectionEditContext !== operationContext)) {
        throw Object.assign(new Error("无法确认原收藏记录，请刷新后重新操作。"), { deleteNotSent: true });
      }
      const existing = await readJsonValueFresh(STORAGE.deleteBridge, null);
      // Only the extension worker can prove the original tab was closed
      // after an opener reload. A missing opener alone proves nothing.
      const closed = (existing?.status === "pending" || existing?.status === "awaiting-login")
        && existing.nonce && await readValueFresh(STORAGE.deleteBridge + ".closed", "") === existing.nonce;
      if ((!closed && isActiveDeleteBridgeTask(existing)) || (existing?.status === "processing"
        && Number.isSafeInteger(existing.createdAt) && createdAt >= existing.createdAt
        && createdAt - existing.createdAt <= DELETE_BRIDGE_TTL_MS + DELETE_BRIDGE_GRACE_MS)) {
        // A login for another subject occupies the shared slot without
        // touching this collection. A competing deletion here may still run.
        const deleteNotSent = Number.isSafeInteger(task.subjectId) && task.subjectId > 0
          && existing.subjectId !== task.subjectId && existing.expectedUsername === task.expectedUsername
          && typeof existing.nonce === "string" && /^[a-f0-9]{32}$/.test(existing.nonce)
          && existing.nonce !== nonce && !("processingAt" in existing) && !("completedAt" in existing)
          && isValidDeleteBridgeTask(existing, existing.nonce, existing.subjectId);
        throw Object.assign(new Error("已有一项 Bangumi 删除操作正在等待处理，请先完成或关闭已打开的 Bangumi 页面。"), { deleteNotSent });
      }
      const install = async () => {
        if (operationContext && !isCollectionOperationContextCurrent(operationContext)) {
          throw new Error("当前番剧或账号已切换，已停止删除。");
        }
        await writeJsonValueAsync(STORAGE.deleteBridge, task);
        installed = true;
        return true;
      };
      if (existing?.nonce && existing.status !== "success" && existing.status !== "error") {
        // A closed or expired task can still have a claim being flushed.
        const replaced = await withDeleteBridgeIntent(existing.nonce, "replace", async valid => {
          const current = await readJsonValueFresh(STORAGE.deleteBridge, null);
          if (!valid() || current?.nonce !== existing.nonce || current.createdAt !== existing.createdAt
            || current.status !== existing.status || (!closed && isActiveDeleteBridgeTask(current))) return false;
          return install();
        });
        if (!replaced) throw new Error("上一项 Bangumi 删除操作正在更新，请稍后重试。");
      } else {
        await install();
      }
    }).catch(async error => {
      // A replacement intent may expire after writing our pending task.
      // No tab will open for it. Release it after leaving the storage lock.
      if (installed) await clearDeleteBridgeTask(nonce, "pending");
      throw error;
    });
    if (operationContext && !isCollectionOperationContextCurrent(operationContext)) {
      await clearDeleteBridgeTask(nonce);
      // A skipped bridge must not settle as a verified deletion and discard
      // the previous subject's outstanding progress checks.
      throw new Error("当前番剧或账号已切换，已停止删除。");
    }

    const bridgeUrl = `${BGM_WEB_BASE}/subject/${task.subjectId}?${DELETE_BRIDGE_PARAM}=${encodeURIComponent(nonce)}`;
    let bridgeTab;
    let closedTab = null;
    const watchClose = (tab) => {
      if (!tab) return;
      try {
        tab.onclose = () => { closedTab = tab; };
      } catch (_) {
        // Some script managers only expose a read-only closed property.
      }
    };
    try {
      bridgeTab = GM_openInTab(bridgeUrl, { active: false, insert: true, setParent: true });
      watchClose(bridgeTab);
      if (bridgeTab && bridgeTab.ready && typeof bridgeTab.ready.then === "function") await bridgeTab.ready;
    } catch (_) {
      // The open acknowledgement can fail after the page has claimed the
      // task. Only a still-pending task proves there was no deletion.
      const deleteNotSent = await clearDeleteBridgeTask(nonce, "pending");
      if (!deleteNotSent) await clearDeleteBridgeTask(nonce);
      throw Object.assign(new Error("无法打开 Bangumi 登录页面，请允许打开新标签页后重试。"), { deleteNotSent });
    }

    let loginNoticeShown = false;
    let cancelled = false;
    const verification = [subjectId, tokenSnapshot, expectedUsername];
    if (operationContext) verification.push(operationContext);
    const confirmSuccess = async result => {
      // A second tab can recreate the collection while the confirming GET
      // is in flight. Use the finished website request only for ordering.
      // No receipt is published until the account API actually returns 404.
      if (operationContext?.deleting && result.version === 1 && result.nonce === nonce && result.createdAt === createdAt
        && result.subjectId === subjectId && result.expectedUsername === expectedUsername
        && Number.isSafeInteger(result.processingAt) && Number.isSafeInteger(result.completedAt)
        && result.processingAt >= createdAt && result.completedAt >= result.processingAt && result.completedAt <= Date.now()) {
        operationContext.deletionCompletedAt = result.completedAt;
      }
      await confirmCollectionDeletedViaApi(...verification);
    };
    const bridgeError = (result) => {
      // A failed claim or an expired task can also have reached processing.
      // The bridge retains processingAt on every result after that point.
      const deleteNotSent = result.version === 1 && result.nonce === nonce && result.createdAt === createdAt
        && result.subjectId === subjectId && result.expectedUsername === expectedUsername
        && Number.isSafeInteger(result.completedAt) && !("processingAt" in result)
        && ["account-mismatch", "remove-token-missing", "task-expired", "task-invalid", "bridge-failed"].includes(result.errorCode);
      return Object.assign(new Error(getDeleteBridgeErrorMessage(result, expectedUsername)), { deleteNotSent });
    };
    try {
      while (Date.now() - createdAt <= DELETE_BRIDGE_TTL_MS) {
        const current = readJsonValue(STORAGE.deleteBridge, null);
        if (!current || current.nonce !== nonce) {
          // Another opener may have reused the slot after success but before
          // this poll. Verify the original collection just as on timeout.
          if (await tryConfirmCollectionDeletedViaApi(...verification)) return;
          throw new Error("Bangumi 删除任务已被替换或取消，请重试。");
        }
        if (current.status === "success") {
          await confirmSuccess(current);
          return;
        }
        if (current.status === "error") throw bridgeError(current);
        if ((current.status === "pending" || current.status === "awaiting-login")
          && bridgeTab && (closedTab === bridgeTab || bridgeTab.closed === true)) {
          // The tab may close before login starts, or after the page claims
          // the task. Recheck the exact state before cancelling either wait.
          cancelled = await clearDeleteBridgeTask(nonce, current.status);
          if (cancelled) {
            // Only clearing this still-unclaimed task proves that the
            // deletion never ran. A closed tab alone is not sufficient.
            throw Object.assign(new Error("已关闭 Bangumi 登录页，已取消等待登录。可重新点击删除。"), { deleteNotSent: true });
          }
        } else if (current.status === "awaiting-login" && !loginNoticeShown) {
          loginNoticeShown = true;
          bridgeTab = bringDeleteBridgeToForeground(bridgeTab, bridgeUrl);
          watchClose(bridgeTab);
          if (!operationContext || isCollectionOperationContextCurrent(operationContext)) {
            state.message = "请在已打开的 Bangumi 页面完成登录；登录成功后会自动删除并关闭该页面。";
            state.error = "";
            render();
          }
        }
        await sleep(DELETE_BRIDGE_POLL_MS);
      }
      // TTL reached: re-read once so a late pending→processing/success edge is
      // not missed just because the last in-loop snapshot was stale.
      const afterTtl = readJsonValue(STORAGE.deleteBridge, null);
      if (afterTtl && afterTtl.nonce === nonce) {
        if (afterTtl.status === "success") {
          await confirmSuccess(afterTtl);
          return;
        }
        if (afterTtl.status === "error") throw bridgeError(afterTtl);
        if (afterTtl.status === "processing" || afterTtl.status === "pending") {
          const graceDeadline = Date.now() + DELETE_BRIDGE_GRACE_MS;
          while (Date.now() <= graceDeadline) {
            const current = readJsonValue(STORAGE.deleteBridge, null);
            if (!current || current.nonce !== nonce) break;
            if (current.status === "success") {
              await confirmSuccess(current);
              return;
            }
            if (current.status === "error") throw bridgeError(current);
            await sleep(DELETE_BRIDGE_POLL_MS);
          }
        }
      }
      // Status channel may have been lost after a real delete — last chance via API.
      if (await tryConfirmCollectionDeletedViaApi(...verification)) return;
      throw new Error("等待 Bangumi 登录或删除结果超时，请重新点击删除后再试。");
    } finally {
      try {
        if (!cancelled) await clearDeleteBridgeTask(nonce);
      } catch (_) {
        // Preserve the API result or original failure and still close the tab.
        // A later request can replace a leftover terminal record.
        console.warn("[Biligumi Connector] Failed to clear delete bridge task");
      }
      if (bridgeTab && typeof bridgeTab.close === "function") {
        try {
          bridgeTab.close();
        } catch (_) {
          // The first-party bridge normally closes itself after success.
        }
      }
    }
  }
