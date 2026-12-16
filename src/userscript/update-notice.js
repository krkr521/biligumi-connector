  function isScriptUpdateNoticeVisible() {
    if (scriptUpdateState.status !== "available" || !scriptUpdateState.remoteVersion) return false;
    return String(readValue(STORAGE.scriptUpdateDismissedVersion, "")) !== String(scriptUpdateState.remoteVersion);
  }

  function renderScriptUpdateBanner() {
    if (!isScriptUpdateNoticeVisible()) return "";
    const sourceSuffix = scriptUpdateState.source && scriptUpdateState.source.id === "gitcode" ? " · GitCode 备用源" : "";
    return `
      <div class="biligumi-update-banner" role="status" aria-label="Biligumi Connector 有可用更新">
        <div class="biligumi-update-banner-title">发现新版本 v${escapeHtml(scriptUpdateState.remoteVersion)}</div>
        <div class="biligumi-update-banner-copy">当前 v${SCRIPT_VERSION}${sourceSuffix}。打开用户脚本后，由 Tampermonkey 确认更新；返回此页时会自动刷新。</div>
        <div class="biligumi-update-banner-actions">
          <button type="button" class="biligumi-button primary" data-action="open-script-update">立即更新</button>
          ${scriptUpdateState.source && scriptUpdateState.source.id === "gitcode" ? "" : `<button type="button" class="biligumi-button" data-action="open-script-update-gitcode">使用 GitCode 更新</button>`}
          <button type="button" class="biligumi-button dismiss" data-action="dismiss-script-update">本次更新不再提醒</button>
        </div>
      </div>
    `;
  }

  function dismissScriptUpdateNotice() {
    if (!scriptUpdateState.remoteVersion) return;
    writeValue(STORAGE.scriptUpdateDismissedVersion, scriptUpdateState.remoteVersion);
    render();
  }
