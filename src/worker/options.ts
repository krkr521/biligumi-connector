import type { AiConfig } from "../shared/ai-client";
declare const mountAiForm: typeof import("../shared/ai-form").mountAiForm;
declare const aiSettings: typeof import("../shared/ai-client").aiSettings;
declare const aiHostPermission: typeof import("./ai-fetch").aiHostPermission;
declare const fetchAiRequest: typeof import("./ai-fetch").fetchAiRequest;

(() => {
  "use strict";

  // @shared ai-client.ts

  // @worker ai-fetch.ts

  // @shared ai-models.ts

  // @shared ai-form.ts

  async function loadAiOptions(): Promise<AiConfig | null> {
    const data = await chrome.storage.local.get("biligumi.ai");
    return data["biligumi.ai"] ? aiSettings(data["biligumi.ai"]) : null;
  }

  function initAiOptions(host: HTMLElement) {
    return mountAiForm(host, {
      load: loadAiOptions,
      hasPermission: endpoint => chrome.permissions.contains({ origins: [aiHostPermission(endpoint)] }).catch(() => false),
      allow: endpoint => chrome.permissions.request({ origins: [aiHostPermission(endpoint)] }).catch(() => false),
      transport: fetchAiRequest,
      async save(config, previous) {
        await navigator.locks.request("biligumi-ai-config", async () => {
          if (JSON.stringify(await loadAiOptions()) !== JSON.stringify(previous)) {
            throw new Error("另一页已修改 AI 配置，请刷新后再编辑。");
          }
          if (config) await chrome.storage.local.set({ "biligumi.ai": config });
          else await chrome.storage.local.remove("biligumi.ai");
        });
      },
    });
  }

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
  let checkedUpdate: UpdateReply["update"];
  let updateCheckSeq = 0;
  let isCheckingUpdate = false;
  let isOpeningUpdatePage = false;

  document.addEventListener("DOMContentLoaded", () => {
    loadShortcut();
    checkExtensionUpdate(false);
    const ai = document.getElementById("ai-settings");
    if (ai) void initAiOptions(ai);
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
      const update = result?.ok && !lastError ? result.update : undefined;
      checkedUpdate = update?.status === "available" || update?.status === "current" ? update : undefined;
      showCheckedUpdate();
    });
  }

  function showCheckedUpdate() {
    updateStatusNode.classList.remove("available", "error");
    const update = checkedUpdate;
    openUpdateButton.textContent = update?.status === "available" ? "下载新版" : "打开项目页";
    if (!update) {
      updateStatusNode.classList.add("error");
      updateStatusNode.textContent = "暂时无法检查插件更新。";
      return;
    }
    const sourceSuffix = update.source?.id === "gitcode" ? "（来自 GitCode）" : "";
    if (update.status === "available") {
      updateStatusNode.classList.add("available");
      updateStatusNode.textContent = `发现新版本 v${update.remoteVersion}，当前为 v${update.currentVersion}${sourceSuffix}。`;
      return;
    }
    updateStatusNode.textContent = `当前 v${update.currentVersion}，已是最新版本${sourceSuffix}。`;
  }

  function openExtensionUpdatePage() {
    if (isCheckingUpdate || isOpeningUpdatePage) return;
    const checkSeq = updateCheckSeq;
    isOpeningUpdatePage = true;
    syncUpdateButtons();
    const sourceId = checkedUpdate ? checkedUpdate.source?.id || "github" : "";
    sendUpdateMessage({ type: "biligumi-open-extension-update", sourceId }, (result) => {
      const lastError = chrome.runtime?.lastError;
      isOpeningUpdatePage = false;
      syncUpdateButtons();
      if (checkSeq !== updateCheckSeq) return;
      if (!lastError && result?.ok) return showCheckedUpdate();
      updateStatusNode.classList.remove("available");
      updateStatusNode.classList.add("error");
      updateStatusNode.textContent = "无法打开项目页，请稍后重试。";
    });
  }
})();
