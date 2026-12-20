  function sendAiMessage(message) {
    return new Promise((resolve, reject) => {
      const fail = () => reject(new Error("无法连接扩展后台，请刷新页面。"));
      try {
        chrome.runtime.sendMessage(message, reply => {
          if (chrome.runtime.lastError || !reply) return fail();
          if (!reply.ok) return reject(new Error(reply.error || "AI 识别失败，请检查扩展设置。"));
          resolve(reply.enabled ?? reply.recognition);
        });
      } catch {
        fail();
      }
    });
  }

  function bindAiOptions(host) {
    host.innerHTML = `
      <div class="biligumi-settings-help">默认关闭。在扩展选项中勾选「启用 AI 识别」并保存后，仅在白名单内生效。未绑定时用 AI 识别番名，整季合集可能额外发送两篇候选的名称、话数和首播日期判断篇序。已绑定时先在本地匹配章节，有歧义时会将标题、相邻分 P、时长及 Bangumi 候选章节发给 AI。调用 AI 可能产生费用。</div>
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
