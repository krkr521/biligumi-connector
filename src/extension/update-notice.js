  function isExtensionUpdateNoticeVisible() {
    if (extensionUpdateState.status !== "available" || !extensionUpdateState.remoteVersion) return false;
    return String(readValue(STORAGE.extensionUpdateDismissedVersion, "")) !== String(extensionUpdateState.remoteVersion);
  }

  function renderExtensionUpdateBanner() {
    if (!isExtensionUpdateNoticeVisible()) return "";
    const sourceSuffix = extensionUpdateState.source && extensionUpdateState.source.id === "gitcode" ? " · GitCode 备用源" : "";
    return `
      <div class="biligumi-update-banner" role="status" aria-label="Biligumi Connector 插件有可用更新">
        <div class="biligumi-update-banner-title">发现插件新版本 v${escapeHtml(extensionUpdateState.remoteVersion)}</div>
        <div class="biligumi-update-banner-copy">当前 v${SCRIPT_VERSION}${sourceSuffix}。下载后覆盖原扩展目录，并在扩展管理页重新加载；返回视频页时会自动刷新。</div>
        <div class="biligumi-update-banner-actions">
          <button type="button" class="biligumi-button primary" data-action="open-extension-update">打开下载页</button>
          <button type="button" class="biligumi-button dismiss" data-action="dismiss-extension-update">本次更新不再提醒</button>
        </div>
      </div>
    `;
  }

  async function dismissExtensionUpdateNotice() {
    if (!extensionUpdateState.remoteVersion) return;
    await writeValueAsync(STORAGE.extensionUpdateDismissedVersion, extensionUpdateState.remoteVersion);
    render();
  }
