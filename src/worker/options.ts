(() => {
  "use strict";

  type UpdateReply = {
    ok: boolean;
    update?: {
      status: "available" | "current" | "error";
      currentVersion: string;
      remoteVersion: string;
      source: { id: "github" | "gitcode" } | null;
    };
  };

  const shortcutNode = document.getElementById("shortcut")!;
  const updateStatusNode = document.getElementById("update-status")!;
  const checkUpdateButton = document.getElementById("check-update") as HTMLButtonElement;
  const openUpdateButton = document.getElementById("open-update") as HTMLButtonElement;
  let updateSourceId = "";
  let updateCheckSeq = 0;
  let isCheckingUpdate = false;
  let isOpeningUpdatePage = false;

  document.addEventListener("DOMContentLoaded", () => {
    loadShortcut();
    checkExtensionUpdate(false);
  });
  checkUpdateButton.addEventListener("click", () => checkExtensionUpdate(true));
  openUpdateButton.addEventListener("click", openExtensionUpdatePage);

  function loadShortcut() {
    if (!chrome.commands || !chrome.commands.getAll) {
      shortcutNode.textContent = "Alt+Shift+Right";
      return;
    }

    chrome.commands.getAll((commands) => {
      const command = !chrome.runtime.lastError && Array.isArray(commands)
        ? commands.find((item) => item.name === "skip-oped")
        : null;
      shortcutNode.textContent = command && command.shortcut ? command.shortcut : "未分配";
    });
  }

  function syncUpdateButtons() {
    checkUpdateButton.disabled = isCheckingUpdate;
    openUpdateButton.disabled = isCheckingUpdate || isOpeningUpdatePage;
  }

  function sendUpdateMessage(message: { type: string; force?: boolean; sourceId?: string }, callback: (reply?: UpdateReply) => void) {
    try {
      chrome.runtime.sendMessage(message, callback);
    } catch (_error) {
      callback();
    }
  }

  function checkExtensionUpdate(force: boolean) {
    const checkSeq = ++updateCheckSeq;
    updateStatusNode.classList.remove("available", "error");
    updateStatusNode.textContent = "正在检查插件更新...";
    isCheckingUpdate = true;
    syncUpdateButtons();
    sendUpdateMessage({ type: "biligumi-check-extension-update", force }, (result) => {
      const lastError = chrome.runtime?.lastError;
      if (checkSeq !== updateCheckSeq) return;
      isCheckingUpdate = false;
      syncUpdateButtons();
      const update = result?.ok && !lastError ? result.update : null;
      if (!update || (update.status !== "available" && update.status !== "current")) {
        updateStatusNode.classList.add("error");
        updateStatusNode.textContent = "暂时无法检查插件更新。";
        openUpdateButton.textContent = "打开项目页";
        updateSourceId = "";
        return;
      }
      const sourceSuffix = update.source && update.source.id === "gitcode" ? "（来自 GitCode）" : "";
      updateSourceId = update.source && update.source.id || "github";
      if (update.status === "available") {
        updateStatusNode.classList.add("available");
        updateStatusNode.textContent = `发现新版本 v${update.remoteVersion}，当前为 v${update.currentVersion}${sourceSuffix}。`;
        openUpdateButton.textContent = "下载新版";
        return;
      }
      updateStatusNode.textContent = `当前 v${update.currentVersion}，已是最新版本${sourceSuffix}。`;
      openUpdateButton.textContent = "打开项目页";
    });
  }

  function openExtensionUpdatePage() {
    if (isCheckingUpdate || isOpeningUpdatePage) return;
    const checkSeq = updateCheckSeq;
    isOpeningUpdatePage = true;
    syncUpdateButtons();
    sendUpdateMessage({ type: "biligumi-open-extension-update", sourceId: updateSourceId }, (result) => {
      const lastError = chrome.runtime?.lastError;
      isOpeningUpdatePage = false;
      syncUpdateButtons();
      if (checkSeq !== updateCheckSeq || (!lastError && result?.ok)) return;
      updateStatusNode.classList.remove("available");
      updateStatusNode.classList.add("error");
      updateStatusNode.textContent = "无法打开项目页，请稍后重试。";
    });
  }
})();
