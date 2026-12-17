  function renderSettingsHotkey() {
    return `
              <div class="biligumi-field biligumi-oped-hotkey-line">
                <input id="biligumi-oped-skip-hotkey" data-role="settings-oped-skip-hotkey" value="${escapeHtml(formatHotkey(state.opedSkipHotkey))}" readonly placeholder="点击后按下快捷键">
                <button type="button" class="biligumi-button" data-action="reset-oped-skip-hotkey">设为默认</button>
                <button type="button" class="biligumi-button" data-action="clear-oped-skip-hotkey">清空</button>
              </div>
              <div class="biligumi-settings-help">快捷键为全局设置，默认 Ctrl+Alt+→；点击输入框后直接按组合键录入。若组合键被浏览器或系统拦截，可点“设为默认”。</div>
    `;
  }

  function renderSettingsUpdateActions() {
    return `
        <div class="biligumi-settings-actions biligumi-update-actions">
          <div class="biligumi-update-meta">
            <div class="biligumi-update-version">当前版本 v${SCRIPT_VERSION}</div>
            <div class="biligumi-update-status" data-role="settings-update-status" role="status" aria-live="polite">打开设置后自动检查更新。</div>
          </div>
          <div class="biligumi-update-buttons">
            <button type="button" class="biligumi-button" data-action="open-script-update" data-role="settings-update-now" title="打开最新版用户脚本，由 Tampermonkey 确认安装或更新" disabled>立即更新</button>
            <button type="button" class="biligumi-button" data-action="open-script-update-gitcode" data-role="settings-update-gitcode" title="跳过 GitHub，使用 GitCode 备用源更新">GitCode 备用</button>
            <button type="button" class="biligumi-button" data-action="settings-reset">恢复默认</button>
          </div>
        </div>
    `;
  }
