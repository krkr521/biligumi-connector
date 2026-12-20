  function sendAiMessage(message) {
    return new Promise((resolve, reject) => {
      const fail = () => reject(new Error("无法连接扩展后台，请刷新页面。"));
      try {
        chrome.runtime.sendMessage(message, reply => {
          if (chrome.runtime.lastError || !reply) return fail();
          if (!reply.ok) return reject(new Error(reply.error || "AI 识别失败，请检查扩展设置。"));
          resolve(reply.recognition);
        });
      } catch {
        fail();
      }
    });
  }

  function bindAiOptions(host) {
    host.innerHTML = `
      <div class="biligumi-settings-help">在扩展选项中填写接口地址和 API Key，选择模型与推理强度。只有点击「AI 识别」才会发送标题和选集信息。</div>
      <button type="button" class="biligumi-button" data-action="noop">配置 AI 识别 ↗</button>
      <div class="biligumi-settings-help warning" role="status"></div>`;
    host.querySelector("button").addEventListener("click", event => {
      if (event.isTrusted) sendAiMessage({ type: "biligumi-ai-settings" })
        .catch(error => { host.querySelector("[role=status]").textContent = error.message; });
    });
  }

  function watchAiSettings(reset) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes["biligumi.ai"]) reset();
    });
  }

  function requestAiTitle(fields) {
    return sendAiMessage({ type: "biligumi-ai-title", fields });
  }
