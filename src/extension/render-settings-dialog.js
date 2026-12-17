  function renderSettingsHotkey() {
    return `
              <div class="biligumi-field biligumi-oped-hotkey-line browser-command">
                <input id="biligumi-oped-skip-hotkey" data-role="settings-oped-skip-hotkey" value="在扩展快捷键页查看 / 修改" readonly>
              </div>
              <div class="biligumi-settings-help">插件版这里显示的是浏览器级全局快捷键；请在 chrome://extensions/shortcuts 或 edge://extensions/shortcuts 修改。</div>
    `;
  }

  function renderSettingsUpdateActions() {
    return `
        <div class="biligumi-settings-actions biligumi-update-actions">
          <div class="biligumi-update-meta">
            <div class="biligumi-update-version">插件版本 v${SCRIPT_VERSION}</div>
            <div class="biligumi-update-status" data-role="settings-extension-update-status" role="status" aria-live="polite">打开设置后自动检查更新。</div>
          </div>
          <div class="biligumi-update-buttons">
            <button type="button" class="biligumi-button" data-action="check-extension-update" data-role="settings-extension-update-check">重新检查</button>
            <button type="button" class="biligumi-button" data-action="open-extension-update" data-role="settings-extension-update-open" disabled>打开下载页</button>
            <button class="biligumi-button" data-action="settings-reset">恢复默认</button>
          </div>
        </div>
    `;
  }
