  function renderSettingsDialog() {
    const currentHints = formatWhitelistHintCandidates();
    const autoWatchThreshold = getAutoWatchThreshold();
    const autoWatchScopeLabel = getAutoWatchScopeLabel();
    const opedSkipConfig = getOpedSkipConfig();
    const longVideoContext = getLongVideoSettingsContext();
    const opedSkipSubjectLabel = state.subjectId
      ? (state.subject ? displaySubjectName(state.subject) : `subject ${state.subjectId}`)
      : "";
    return `
      <div class="biligumi-settings-dialog biligumi-settings-main" data-action="noop">
        <div class="biligumi-settings-title">设置</div>
        <div class="biligumi-settings-body">
          <div class="biligumi-settings-section">
            <h3 class="biligumi-settings-section-title">账号与授权</h3>
            <div class="biligumi-settings-field">
              <label for="biligumi-token-input">Bangumi Access Token</label>
              <input id="biligumi-token-input" class="biligumi-secret-input" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" data-role="settings-token" value="" placeholder="${state.token ? "粘贴新 Token 以替换现有 Token" : "粘贴 Bangumi Access Token"}">
              <div class="biligumi-settings-help" data-role="settings-token-help">${state.token ? `已保存 Token；粘贴完整 ${BANGUMI_ACCESS_TOKEN_LENGTH} 位新值会自动替换。清除时需要点击按钮并确认。` : `尚未保存 Token；粘贴完整 ${BANGUMI_ACCESS_TOKEN_LENGTH} 位后自动保存。可在 next.bgm.tv/demo/access-token 生成。`}</div>
              <button type="button" class="biligumi-button biligumi-token-clear-button" data-action="clear-settings-token" data-role="settings-token-clear-button" ${state.token ? "" : "disabled"}>清除已保存的 Access Token</button>
            </div>
            <div class="biligumi-settings-field">
              <label class="biligumi-settings-check">
                <input type="checkbox" data-role="settings-api-relay-auto-fallback" ${state.apiRelayAutoFallbackEnabled ? "checked" : ""}>
                <span>官方 API 连接失败后自动使用 api.bgmapi.com，不再逐次弹窗。</span>
              </label>
              <div class="biligumi-settings-help">始终先快速尝试官方 api.bgm.tv；启用后官方探测约 2 秒且不额外重试，仅在连接失败或超时后自动回退。该选择保存在当前浏览器中，可随时关闭。</div>
              <div class="biligumi-settings-help warning"><strong>危险：</strong>启用后，Bangumi Access Token、Authorization 请求头、收藏、评分和进度等 API 内容可能自动发送给第三方 api.bgmapi.com。它不是 Bangumi 官方服务，可能读取或记录这些信息。</div>
            </div>
          </div>
          <div class="biligumi-settings-section">
            <h3 class="biligumi-settings-section-title">名单</h3>
            <div class="biligumi-settings-field">
              <label for="biligumi-whitelist-input">Bilibili 白名单</label>
              <textarea class="biligumi-whitelist-store" id="biligumi-whitelist-input" data-role="settings-whitelist">${escapeHtml(formatWhitelistForSettings())}</textarea>
              ${renderWhitelistSettingsList()}
              <div class="biligumi-settings-help compact">当前页面候选：${escapeHtml(currentHints || "无")}</div>
            </div>
          </div>
          <div class="biligumi-settings-section">
            <h3 class="biligumi-settings-section-title">界面增强</h3>
            <div class="biligumi-settings-field">
              <label class="biligumi-settings-check">
                <input type="checkbox" data-role="settings-character-strip" ${state.characterStripEnabled ? "checked" : ""}>
                <span>在 Bilibili 正文评论区上方显示 Bangumi 角色 / CV 横栏。</span>
              </label>
              <div class="biligumi-settings-help">关闭后只隐藏正文横栏，右侧 Bangumi 面板不受影响。</div>
            </div>
            <div class="biligumi-settings-field">
              <label class="biligumi-settings-check">
                <input type="checkbox" data-role="settings-subject-info-panel" ${state.subjectInfoPanelEnabled ? "checked" : ""}>
                <span>在 Bilibili 正文显示 Bangumi 风格条目信息栏。</span>
              </label>
              <div class="biligumi-settings-help">默认关闭；会显示封面和公开 infobox 字段，并尽量解析 Bangumi 页面补全制作人员链接。</div>
              <div class="biligumi-settings-help warning">注意：此功能会对界面排版进行大量更改，并且带来一定性能开销。</div>
            </div>
          </div>
          <div class="biligumi-settings-section">
            <h3 class="biligumi-settings-section-title">播放</h3>
            <div class="biligumi-settings-field">
              <label class="biligumi-settings-check">
                <input type="checkbox" data-role="settings-long-video-episode-guess" ${state.longVideoEpisodeGuessEnabled ? "checked" : ""}>
                <span>遇到长视频时自动识别</span>
              </label>
              <div class="biligumi-threshold-line biligumi-long-video-offset-line">
                <input id="biligumi-long-video-offset" type="text" inputmode="numeric" data-role="settings-long-video-offset" value="${escapeHtml(formatTimecode(longVideoContext.offsetSeconds))}" placeholder="02:00:00" ${longVideoContext.ownerKey ? "" : "disabled"}>
                <span class="biligumi-threshold-value">首集开始</span>
              </div>
              <div class="biligumi-settings-help">${longVideoContext.ownerKey ? `当前 UP：${escapeHtml(longVideoContext.ownerLabel)}。首集开始时间按 UP 单独保存，可填 02:00:00、120:00 或 120 分钟。` : "暂未识别当前 UP，无法保存专属首集开始时间。"}</div>
              <div class="biligumi-settings-help">${longVideoContext.videoOffsetSeconds != null
                ? `本视频已设专属首集起点 ${escapeHtml(formatTimecode(longVideoContext.videoOffsetSeconds))}（优先于 UP 默认）；可在长视频推测提示条里重新取进度或清除。`
                : "本视频专属首集起点：未设置。启用分集推测后，可在提示条里一键取当前播放进度。"}</div>
              <div class="biligumi-settings-help">默认关闭。关闭时，普通 B站视频超过 2 小时会弹出确认，询问是否为“一个视频内包含多集正片”。勾选后遇到超长视频将不再询问，直接按多集长视频处理并启用分集推测。${escapeHtml(longVideoContext.statusText)}</div>
              <div class="biligumi-settings-help warning">这是基于 Bangumi 分集时长和人工偏移的估算；视频中插入额外片段时可能发生偏移。</div>
            </div>
            <div class="biligumi-settings-field">
              <label for="biligumi-auto-watch-threshold">自动标记本集已看</label>
              <div class="biligumi-threshold-line">
                <input id="biligumi-auto-watch-threshold" type="range" min="10" max="100" step="10" data-role="settings-auto-watch-threshold" value="${autoWatchThreshold}">
                <span class="biligumi-threshold-value" data-role="settings-auto-watch-threshold-value">${autoWatchThreshold}%</span>
              </div>
              <div class="biligumi-settings-help">当前来源：${escapeHtml(autoWatchScopeLabel)}。普通视频按本视频进度，自动分集按推测到的当前集局部进度；达到此比例后自动标记。单次向前跳转超过 5 分钟或打开页面时已在标准线之后，不会触发。</div>
            </div>
            <div class="biligumi-settings-field">
              <label class="biligumi-settings-check">
                <input type="checkbox" data-role="settings-oped-skip-enabled" ${opedSkipConfig.enabled ? "checked" : ""}>
                <span>在播放器下边栏显示一键跳过 OP/ED 按钮。</span>
              </label>
              <div class="biligumi-threshold-line biligumi-oped-seconds-line">
                <input id="biligumi-oped-skip-seconds" type="number" min="1" max="600" step="1" data-role="settings-oped-skip-seconds" value="${getGlobalOpedSkipSeconds()}">
                <span class="biligumi-threshold-value">秒</span>
              </div>
              <div class="biligumi-field biligumi-oped-hotkey-line">
                <input id="biligumi-oped-skip-hotkey" data-role="settings-oped-skip-hotkey" value="${escapeHtml(formatHotkey(state.opedSkipHotkey))}" readonly placeholder="点击后按下快捷键">
                <button type="button" class="biligumi-button" data-action="reset-oped-skip-hotkey">设为默认</button>
                <button type="button" class="biligumi-button" data-action="clear-oped-skip-hotkey">清空</button>
              </div>
              <div class="biligumi-settings-help">按钮默认常驻，无需绑定番剧即可使用。跳过秒数在这里设置为全局默认，播放器按钮不显示悬停滑条。</div>
              <div class="biligumi-settings-help">${state.subjectId ? `当前绑定：${escapeHtml(opedSkipSubjectLabel)}。按钮显示按 Bangumi 条目保存；当前${hasOpedSkipSecondsOverride() ? `沿用已保存的专属时长 ${getOpedSkipConfig().seconds} 秒，恢复默认可清除此专属时长` : "跟随全局默认时长"}。` : "当前未绑定：按钮显示开关保存为全局默认；已绑定番剧的专属设置仍优先。"}</div>
              <div class="biligumi-settings-help">快捷键为全局设置，默认 Ctrl+Alt+→；点击输入框后直接按组合键录入。若组合键被浏览器或系统拦截，可点“设为默认”。</div>
            </div>
          </div>
        </div>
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
      </div>
    `;
  }
