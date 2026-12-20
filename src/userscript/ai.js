  function loadAiOptions() {
    const value = GM_getValue("biligumi.ai", "");
    if (value === "") return null;
    try {
      return aiSettings(JSON.parse(value));
    } catch {
      throw new Error("无法读取 AI 配置，请在设置中重新配置。");
    }
  }

  function sendAiRequest({ url, key, body, method = "POST" }) {
    const metadata = method === "GET";
    return new Promise((resolve, reject) => {
      const fail = () => reject(new Error("AI 请求失败，请检查接口、网络或脚本管理器的连接权限。"));
      try {
        GM_xmlhttpRequest({
          url, method, data: body, responseType: "text", timeout: metadata ? 12000 : 28000,
          anonymous: true, redirect: "error",
          nocache: metadata,
          headers: { [metadata ? "Accept" : "Content-Type"]: "application/json", ...(key ? { Authorization: "Bearer " + key } : {}) },
          onload: response => {
            if (response.finalUrl && response.finalUrl !== url) return fail();
            resolve({ status: response.status, text: response.status === 200 ? response.responseText || "" : "" });
          },
          onerror: fail, onabort: fail,
          ontimeout: () => reject(new Error(metadata ? "读取模型超时。" : "AI 请求超时，请尝试较低的推理强度。")),
        });
      } catch {
        fail();
      }
    });
  }

  function bindAiOptions(host) {
    return mountAiForm(host, {
      load: async () => loadAiOptions(),
      allow: async () => true,
      transport: sendAiRequest,
      async save(config, previous) {
        await withBindingsLock(async () => {
          if (JSON.stringify(loadAiOptions()) !== JSON.stringify(previous)) {
            throw new Error("另一页已修改 AI 配置，请重新打开设置。");
          }
          if (config) await writeValueAsync("biligumi.ai", JSON.stringify(config));
          else await deleteValueAsync("biligumi.ai");
        });
        if (JSON.stringify(config) !== JSON.stringify(previous)) state.aiTitles.refreshSettings();
      },
    });
  }

  function watchAiSettings(reset, refreshWhitelist) {
    if (typeof GM_addValueChangeListener === "function") {
      GM_addValueChangeListener("biligumi.ai", (_key, _old, _new, remote) => { if (remote) reset(); });
      GM_addValueChangeListener(STORAGE.whitelist, (_key, _old, _new, remote) => { if (remote) refreshWhitelist(); });
    }
  }

  function readAiEnabled() {
    return loadAiOptions()?.enabled === true;
  }

  async function requestAiTitle(fields, whitelist) {
    const config = loadAiOptions();
    if (!config?.enabled) throw new Error("AI 识别已关闭。");
    if (!whitelist || GM_getValue(STORAGE.whitelist, "") !== whitelist) throw new Error("白名单已更改。");
    const result = await runAiRecognition(config, fields, sendAiRequest);
    if (JSON.stringify(loadAiOptions()) !== JSON.stringify(config)) throw new Error("AI 配置已改变，请重新识别。");
    return result;
  }
