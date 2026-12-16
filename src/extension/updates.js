  function isExtensionUpdateCheckActive() {
    return state.settingsOpen || !isPanelSleeping();
  }

  function normalizeExtensionUpdateResult(value) {
    const input = value && typeof value === "object" ? value : {};
    const status = ["current", "available", "error"].includes(input.status) ? input.status : "error";
    const remoteVersion = String(input.remoteVersion || "");
    const sourceId = String(input.source && input.source.id || "");
    const source = ["github", "gitcode"].includes(sourceId)
      ? { id: sourceId, label: sourceId === "gitcode" ? "GitCode" : "GitHub" }
      : null;
    if ((status === "current" || status === "available") && (!isValidExtensionVersion(remoteVersion) || !source)) {
      return { status: "error", currentVersion: SCRIPT_VERSION, remoteVersion: "", source: null, checkedAt: Date.now() };
    }
    return {
      status,
      currentVersion: SCRIPT_VERSION,
      remoteVersion,
      source,
      checkedAt: Number(input.checkedAt) || Date.now(),
    };
  }

  function isValidExtensionVersion(value) {
    const parts = String(value || "").split(".");
    return parts.length >= 1
      && parts.length <= 4
      && parts.every((part) => /^(?:0|[1-9]\d*)$/.test(part) && Number(part) <= 65535);
  }

  function requestExtensionUpdateCheck(force = false) {
    return new Promise((resolve, reject) => {
      if (!isExtensionRuntimeAvailable()) {
        reject(new Error("扩展上下文已失效，请刷新页面后重试。"));
        return;
      }
      chrome.runtime.sendMessage({ type: EXTENSION_UPDATE_CHECK_MESSAGE, force: Boolean(force) }, (result) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!result || !result.ok) {
          reject(new Error(String(result && result.error || "检查插件更新失败")));
          return;
        }
        resolve(normalizeExtensionUpdateResult(result.update));
      });
    });
  }

  async function checkExtensionUpdate(options = {}) {
    if (!isExtensionUpdateCheckActive()) return extensionUpdateState;
    if (extensionUpdateCheckPromise && !options.force) return extensionUpdateCheckPromise;
    const checkSeq = ++extensionUpdateCheckSeq;
    const previousState = extensionUpdateState;
    const canPreservePrevious = ["current", "available"].includes(previousState.status);
    extensionUpdateChecking = true;
    if (!canPreservePrevious) {
      extensionUpdateState = {
        status: "checking",
        currentVersion: SCRIPT_VERSION,
        remoteVersion: "",
        source: null,
        checkedAt: 0,
      };
    }
    syncSettingsExtensionUpdateUi();

    const task = (async () => {
      try {
        const result = await requestExtensionUpdateCheck(Boolean(options.force));
        if (checkSeq !== extensionUpdateCheckSeq) return extensionUpdateState;
        extensionUpdateState = result;
      } catch (_error) {
        if (checkSeq === extensionUpdateCheckSeq) {
          extensionUpdateState = canPreservePrevious
            ? previousState
            : {
              status: "error",
              currentVersion: SCRIPT_VERSION,
              remoteVersion: "",
              source: null,
              checkedAt: Date.now(),
            };
        }
      } finally {
        if (checkSeq === extensionUpdateCheckSeq) {
          extensionUpdateChecking = false;
          syncSettingsExtensionUpdateUi();
          render();
        }
      }
      return extensionUpdateState;
    })();

    extensionUpdateCheckPromise = task;
    try {
      return await task;
    } finally {
      if (extensionUpdateCheckPromise === task) extensionUpdateCheckPromise = null;
    }
  }

  function syncSettingsExtensionUpdateUi(root = document.getElementById(SETTINGS_ID)) {
    if (!isSettingsDialogOpen(root)) return;
    const status = root.querySelector("[data-role='settings-extension-update-status']");
    const checkButton = root.querySelector("[data-role='settings-extension-update-check']");
    const openButton = root.querySelector("[data-role='settings-extension-update-open']");
    if (!status || !checkButton || !openButton) return;

    status.classList.remove("available", "warning");
    status.replaceChildren();
    status.setAttribute("aria-busy", extensionUpdateChecking ? "true" : "false");
    const sourceSuffix = extensionUpdateState.source && extensionUpdateState.source.id === "gitcode" ? "（来自 GitCode）" : "";
    let message = "打开设置后自动检查更新。";
    if (extensionUpdateState.status === "checking") message = "正在检查插件更新…";
    if (extensionUpdateState.status === "current") message = `已是最新版本${sourceSuffix}`;
    if (extensionUpdateState.status === "available") {
      message = `发现新版本 v${extensionUpdateState.remoteVersion}${sourceSuffix}`;
      status.classList.add("available");
    }
    if (extensionUpdateState.status === "error") {
      message = "暂时无法检查插件更新。";
      status.classList.add("warning");
    }
    if (extensionUpdateChecking && extensionUpdateState.status !== "checking") {
      message = `正在重新检查…${message}`;
    }
    status.append(document.createTextNode(message));
    if (extensionUpdateState.status === "error") {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.dataset.action = "check-extension-update";
      retry.textContent = "重试";
      retry.setAttribute("aria-label", "重新检查插件更新");
      status.appendChild(retry);
    }

    const hasUpdate = extensionUpdateState.status === "available";
    checkButton.disabled = extensionUpdateChecking;
    checkButton.textContent = extensionUpdateChecking ? "检查中…" : "重新检查";
    openButton.classList.toggle("primary", hasUpdate);
    openButton.disabled = extensionUpdateOpening || extensionUpdateChecking;
    openButton.textContent = hasUpdate ? "下载新版" : "打开项目页";
  }

  function openExtensionUpdatePage() {
    if (extensionUpdateOpening) return Promise.resolve();
    extensionUpdateOpening = true;
    syncSettingsExtensionUpdateUi();
    return new Promise((resolve, reject) => {
      if (!isExtensionRuntimeAvailable()) {
        extensionUpdateOpening = false;
        syncSettingsExtensionUpdateUi();
        reject(new Error("扩展上下文已失效，请刷新页面后重试。"));
        return;
      }
      chrome.runtime.sendMessage({
        type: EXTENSION_UPDATE_OPEN_MESSAGE,
        sourceId: extensionUpdateState.source && extensionUpdateState.source.id || "github",
      }, (result) => {
        extensionUpdateOpening = false;
        syncSettingsExtensionUpdateUi();
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!result || !result.ok) {
          reject(new Error(String(result && result.error || "无法打开插件下载页")));
          return;
        }
        resolve();
      });
    });
  }

  function openSettings() {
    state.settingsOpen = true;
    state.collectionEditorOpen = false;
    state.error = "";
    mountModal("settings-cancel", renderSettingsDialog());
    syncSettingsExtensionUpdateUi();
    checkExtensionUpdate().catch(() => {});
    render();
  }

  async function closeSettings() {
    settleInlineConfirm(false);
    // Keep settingsOpen true while flushing so a concurrent render() /
    // syncSettingsDialog() cannot tear down the modal mid-await (which would
    // make the queued apply see no DOM and drop the last edit). Only flip the
    // flag and remove the DOM after the persist queue has finished.
    try {
      await queueApplySettingsFromDialog();
    } catch (error) {
      showError(error);
    }
    state.settingsOpen = false;
    removeModal();
    render();
  }
