  function sendAiMessage(message) {
    return new Promise((resolve, reject) => {
      const fail = () => reject(new Error("无法连接扩展后台，请刷新页面。"));
      try {
        chrome.runtime.sendMessage(message, reply => {
          if (chrome.runtime.lastError || !reply) return fail();
          if (!reply.ok) return reject(Object.assign(new Error(reply.error || "AI 识别失败，请检查扩展设置。"),
            { errorKind: reply.errorKind }));
          resolve(reply.enabled ?? reply.recognition);
        });
      } catch {
        fail();
      }
    });
  }

  function bindAiOptions(host) {
    host.innerHTML = `
      <div class="biligumi-settings-help">默认关闭。在扩展选项中启用并保存，仅对白名单内的播放页生效。AI 可推荐候选、分析播放列表和长视频，绑定由你确认。番名不明时，可结合本地清洗词和季号再核对一次。已绑定时跳过番名识别。可能发送标题、当前选集、同一视频最多 200 个分 P 标题、时长、最多 8 个条目或 24 条正片的公开信息。模型调用可能计费。</div>
      <button type="button" class="biligumi-button" data-action="noop">配置 AI 识别 ↗</button>
      <div class="biligumi-settings-help warning" role="status"></div>`;
    host.querySelector("button").addEventListener("click", event => {
      if (event.isTrusted) sendAiMessage({ type: "biligumi-ai-settings" })
        .catch(error => { host.querySelector("[role=status]").textContent = error.message; });
    });
  }

  function watchAiSettings(reset, refreshWhitelist) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes[STORAGE.whitelist]) refreshWhitelist();
      if (changes["biligumi.ai"]) reset();
    });
  }

  function readAiEnabled() {
    return sendAiMessage({ type: "biligumi-ai-status" });
  }

  function requestAiTitle(fields, whitelist) {
    return sendAiMessage({ type: "biligumi-ai-title", fields, whitelist });
  }
