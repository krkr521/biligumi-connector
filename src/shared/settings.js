  function getOpedSkipModeLabel(subjectId) {
    return hasOpedSkipSecondsOverride(subjectId)
      ? `沿用已保存的专属时长 ${getOpedSkipConfig(subjectId).seconds} 秒，恢复默认可清除此专属时长`
      : "跟随全局默认时长";
  }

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
        <div class="biligumi-settings-save-error" data-role="settings-save-error" ${state.apiRelayRevocationPending ? "" : "hidden"}>
          <span data-role="settings-save-message" role="alert">${state.apiRelayRevocationPending ? "本页已暂停自动回退，请重试保存关闭设置。" : ""}</span>
          <button type="button" class="biligumi-button" data-action="settings-cancel">重试保存并关闭</button>
          <button type="button" class="biligumi-button" ${state.apiRelayRevocationPending ? "disabled" : ""} data-action="settings-discard">放弃修改并关闭</button>
        </div>
        <div class="biligumi-settings-body">
          <div class="biligumi-settings-section">
            <h3 class="biligumi-settings-section-title">账号与授权</h3>
            <div class="biligumi-settings-field">
              <label for="biligumi-token-input">Bangumi Access Token</label>
              <input id="biligumi-token-input" class="biligumi-secret-input" data-role="settings-token" type="text" value="" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="${state.token ? "粘贴新 Token 以替换现有 Token" : "粘贴 Bangumi Access Token"}">
              <div class="biligumi-settings-help" data-role="settings-token-help">${state.token ? `已保存 Token；出于安全考虑不会回填到网页。粘贴完整 ${BANGUMI_ACCESS_TOKEN_LENGTH} 位新值会自动替换；清除时需要点击按钮并确认。` : `尚未保存 Token；粘贴完整 ${BANGUMI_ACCESS_TOKEN_LENGTH} 位后自动保存。可在 next.bgm.tv/demo/access-token 生成。`}</div>
              <button type="button" class="biligumi-button biligumi-token-clear-button" data-action="clear-settings-token" data-role="settings-token-clear-button" ${state.token ? "" : "disabled"}>清除已保存的 Access Token</button>
            </div>
            <div class="biligumi-settings-field">
              <label class="biligumi-settings-check">
                <input type="checkbox" data-role="settings-api-relay-auto-fallback" ${state.apiRelayAutoFallbackEnabled ? "checked" : ""} ${state.apiRelayRevocationPending ? "disabled" : ""}>
                <span>官方 API 连接失败后自动使用 api.bgmapi.com，不再逐次弹窗。</span>
              </label>
              <div class="biligumi-settings-help">始终先快速尝试官方 api.bgm.tv；启用后官方探测约 2 秒且不额外重试，仅在连接失败或超时后自动回退。该选择保存在当前浏览器中，可随时关闭。</div>
              <div class="biligumi-settings-help warning"><strong>危险：</strong>启用后，Bangumi Access Token、Authorization 请求头、收藏、评分和进度等 API 内容可能自动发送给第三方 api.bgmapi.com。它不是 Bangumi 官方服务，可能读取或记录这些信息。</div>
            </div>
          </div>
          <div class="biligumi-settings-section">
            <h3 class="biligumi-settings-section-title">AI 番名与集数识别</h3>
            <div data-role="ai-options" data-action="noop"></div>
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
                <input id="biligumi-long-video-offset" type="text" inputmode="numeric" data-role="settings-long-video-offset" value="${escapeHtml(formatTimecode(longVideoContext.offsetSeconds))}" placeholder="02:00:00" ${longVideoContext.ownerKey && !state.waitingForOwnerCard ? "" : "disabled"}>
                <span class="biligumi-threshold-value">首集开始</span>
              </div>
              <div class="biligumi-settings-help" data-role="settings-offset-owner">${escapeHtml(formatLongVideoOwnerHelp(longVideoContext))}</div>
              <div class="biligumi-settings-help" data-role="settings-video-offset-help">${escapeHtml(formatVideoOffsetHelp(longVideoContext.videoOffsetSeconds))}</div>
              <div class="biligumi-settings-help">普通 B站视频超过 2 小时，默认询问是否包含多集正片。勾选后，默认按多集处理。已开启 AI 识别的白名单视频会先核对标题和章节，能确定类型时跳过询问。此开关关闭时，AI 识别的多集视频只显示分集推测。<span data-role="settings-long-video-status">${escapeHtml(longVideoContext.statusText)}</span></div>
              <div class="biligumi-settings-help warning">这是基于 Bangumi 分集时长和人工偏移的估算；视频中插入额外片段时可能发生偏移。</div>
            </div>
            <div class="biligumi-settings-field">
              <label for="biligumi-auto-watch-threshold">自动标记本集已看</label>
              <div class="biligumi-threshold-line">
                <input id="biligumi-auto-watch-threshold" type="range" min="10" max="100" step="10" data-role="settings-auto-watch-threshold" value="${autoWatchThreshold}" ${state.waitingForOwnerCard ? "disabled" : ""}>
                <span class="biligumi-threshold-value" data-role="settings-auto-watch-threshold-value">${autoWatchThreshold}%</span>
              </div>
              <div class="biligumi-settings-help"><span data-role="settings-threshold-owner">${state.waitingForOwnerCard ? "当前 UP 主信息尚未确认，暂时停用自动标记和阈值设置，仍可手动更新进度。" : `当前来源：${escapeHtml(autoWatchScopeLabel)}。`}</span>普通视频按本视频进度，自动分集按推测到的当前集局部进度；达到此比例后自动标记。单次向前跳转达到 5 分钟或打开页面时已在标准线之后，不会触发。</div>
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
              ${renderSettingsHotkey()}
              <div class="biligumi-settings-help">按钮默认常驻，无需绑定番剧即可使用。跳过秒数在这里设置为全局默认，播放器按钮不显示悬停滑条。</div>
              <div class="biligumi-settings-help">${state.subjectId ? `当前绑定：${escapeHtml(opedSkipSubjectLabel)}。按钮显示按 Bangumi 条目保存；当前<span data-role="settings-oped-skip-mode">${getOpedSkipModeLabel(state.subjectId)}</span>。` : "当前未绑定：按钮显示开关保存为全局默认；已绑定番剧的专属设置仍优先。"}</div>
            </div>
          </div>
        </div>
        ${renderSettingsUpdateActions()}
      </div>
    `;
  }

  // @platform render-settings-dialog.js

  function formatLongVideoOwnerHelp(context) {
    return context.ownerKey && !state.waitingForOwnerCard
      ? `当前 UP：${context.ownerLabel}。首集开始时间按 UP 单独保存，可填 02:00:00、120:00 或 120 分钟。`
      : "暂未识别当前 UP，无法保存专属首集开始时间。";
  }

  function syncPendingOwnerSettings(settings) {
    const snapshot = settingsDialogSnapshots.get(settings);
    // Only fields that were disabled from the start can acquire a scope.
    // An existing draft or queued save belongs to the owner it displayed.
    if (!snapshot?.ownerPending || state.routeRefreshPending || state.routeSelectionKey !== getCurrentRouteSelectionKey()) return;
    const context = getLongVideoSettingsContext();
    const scopeKey = getAutoWatchScopeKey();
    if (state.waitingForOwnerCard) return;
    const threshold = settings.querySelector("[data-role='settings-auto-watch-threshold']");
    const offset = settings.querySelector("[data-role='settings-long-video-offset']");
    if (!threshold?.disabled || !offset?.disabled) return;
    Object.assign(snapshot, { ownerPending: false, scopeKey, ownerKey: context.ownerKey,
      longVideoEpisodeOffsets: context.offsetSeconds, autoWatchThresholds: getAutoWatchThreshold() });
    threshold.value = String(snapshot.autoWatchThresholds);
    threshold.disabled = false;
    offset.value = formatTimecode(context.offsetSeconds);
    offset.disabled = !context.ownerKey;
    settings.querySelector("[data-role='settings-threshold-owner']").textContent = `当前来源：${getAutoWatchScopeLabel()}。`;
    settings.querySelector("[data-role='settings-offset-owner']").textContent = formatLongVideoOwnerHelp(context);
    updateAutoWatchThresholdPreview(settings);
    refreshLongVideoSettingsHelp(settings);
  }

  function formatVideoOffsetHelp(seconds) {
    return seconds != null
      ? `本视频已设专属首集起点 ${formatTimecode(seconds)}（优先于 UP 默认）；可在长视频推测提示条里重新取进度或清除。`
      : "本视频专属首集起点：未设置。启用分集推测后，可在提示条里一键取当前播放进度。";
  }

  // A panel action can finish after settings opened. Keep the form and any
  // writes queued on it, and update just the read-only playback details.
  function refreshLongVideoSettingsHelp(settings) {
    const context = getLongVideoSettingsContext();
    const offset = settings.querySelector("[data-role='settings-video-offset-help']");
    const status = settings.querySelector("[data-role='settings-long-video-status']");
    if (offset) offset.textContent = formatVideoOffsetHelp(context.videoOffsetSeconds);
    if (status) status.textContent = context.statusText;
  }

  function formatWhitelistHintCandidates() {
    const candidates = getWhitelistCandidates()
      .map((value) => String(value || "").trim())
      .filter(Boolean)
      .map((value) => value.length > 42 ? `${value.slice(0, 39)}...` : value)
      .filter((value, index, list) => list.indexOf(value) === index);
    return candidates.slice(0, 5).join(", ");
  }

  function formatWhitelistForSettings() {
    return state.whitelist
      .map((item) => {
        const label = getWhitelistLabel(item);
        return label ? `${item} # ${label}` : item;
      })
      .join("\n");
  }

  function renderWhitelistSettingsList() {
    if (!state.whitelist.length) {
      return '<div class="biligumi-whitelist-empty" data-role="settings-whitelist-empty">白名单为空。</div>';
    }
    const rows = state.whitelist
      .map((item) => {
        const label = getWhitelistLabel(item);
        const value = label ? `${item} # ${label}` : item;
        const spaceUrl = getBilibiliSpaceUrlForWhitelistItem(item);
        return `
          <div class="biligumi-whitelist-row" data-role="settings-whitelist-row" data-value="${escapeHtml(value)}">
            <div class="biligumi-whitelist-main" title="${escapeHtml(value)}">
              <div class="biligumi-whitelist-name">${escapeHtml(label || item)}</div>
              ${label ? `<div class="biligumi-whitelist-token">${escapeHtml(item)}</div>` : ""}
            </div>
            <button class="biligumi-whitelist-open" data-action="open-whitelist-space" data-url="${escapeHtml(spaceUrl)}" ${spaceUrl ? "" : "disabled"} title="${spaceUrl ? "打开 Bilibili 空间" : "此项不是可识别的空间 UID"}">打开</button>
            <button class="biligumi-whitelist-delete" data-action="delete-whitelist-item" title="从白名单删除">删除</button>
          </div>
        `;
      })
      .join("");
    return `<div class="biligumi-whitelist-list" data-role="settings-whitelist-list">${rows}</div>`;
  }

  function renderCollectionEditorDialog() {
    const type = getCollectionType();
    const rate = getRate();
    const subjectId = state.collectionEditorContext?.subjectId || state.subjectId;
    const title = state.subject?.name_cn || state.subject?.name;
    const currentTags = state.collection && Array.isArray(state.collection.tags) ? state.collection.tags : [];
    const tags = currentTags.join(" ");
    const commonTags = getCommonTags();
    const comment = state.collection && state.collection.comment ? state.collection.comment : "";
    // HTML drops the first newline immediately after a textarea start tag.
    // Preserve the original so a rating-only edit cannot overwrite the comment.
    const textareaComment = /^[\r\n]/.test(comment) ? "\n" + comment : comment;
    const isPrivate = Boolean(state.collection && state.collection.private);
    return `
      <div class="biligumi-settings-dialog biligumi-collection-dialog" data-action="noop">
        <div class="biligumi-settings-title">
          修改收藏
          <div class="biligumi-settings-help" data-role="collection-target">将保存到${title ? `《${escapeHtml(title)}》` : "Bangumi 条目"}（#${Number(subjectId)}）</div>
        </div>
        <div class="biligumi-edit-row">
          <div class="biligumi-edit-types">
            ${Object.entries(SUBJECT_TYPES).map(([value, label]) => `
              <label><input type="radio" name="biligumi-edit-type" data-role="edit-type" value="${value}" ${Number(value) === type ? "checked" : ""}> ${escapeHtml(label)}</label>
            `).join("")}
          </div>
          <div class="biligumi-edit-rate-heading">我的评价 <span class="biligumi-edit-rate-label" data-role="edit-rate-label">${escapeHtml(formatRatePreview(rate))}</span></div>
          <div class="biligumi-edit-stars" data-role="edit-rate-stars">
            <button class="biligumi-rate-clear" data-action="edit-rate" data-rate="0" title="清除评分">−</button>
            ${Array.from({ length: 10 }, (_, i) => {
              const value = i + 1;
              return `<button data-action="edit-rate" data-rate="${value}" class="${value <= rate ? "active" : ""}" title="${value} 分">★</button>`;
            }).join("")}
          </div>
          <input type="hidden" data-role="edit-rate" value="${rate}">
        </div>
        <div class="biligumi-edit-row">
          <div class="biligumi-settings-field">
            <label for="biligumi-edit-tags">标签（使用半角空格或逗号隔开，至多10个）</label>
            <input id="biligumi-edit-tags" data-role="edit-tags" value="${escapeHtml(tags)}">
            ${commonTags.length ? `
              <div class="biligumi-settings-help">常用标签</div>
              <div class="biligumi-tag-pills">
                ${commonTags.map((tag) => `<button class="biligumi-tag-pill ${currentTags.includes(tag) ? "selected" : ""}" data-action="add-edit-tag" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`).join("")}
              </div>
            ` : ""}
            ${currentTags.length ? `
              <div class="biligumi-settings-help">我的标签</div>
              <div class="biligumi-tag-pills">
                ${currentTags.map((tag) => `<button class="biligumi-tag-pill selected" data-action="add-edit-tag" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`).join("")}
              </div>
            ` : ""}
          </div>
        </div>
        <div class="biligumi-edit-row">
          <div class="biligumi-settings-field">
            <label class="biligumi-comment-label" for="biligumi-edit-comment">
              <span>吐槽</span>
              <span class="biligumi-comment-count" data-role="edit-comment-count"></span>
            </label>
            <textarea id="biligumi-edit-comment" data-role="edit-comment" maxlength="${COLLECTION_COMMENT_MAX_LENGTH}">${escapeHtml(textareaComment)}</textarea>
            <div class="biligumi-settings-help">最多 ${COLLECTION_COMMENT_MAX_LENGTH} 字。</div>
          </div>
        </div>
        <div data-role="collection-recovery" aria-live="polite"></div>
        <div class="biligumi-settings-actions">
          <button class="biligumi-button primary" data-action="collection-save">保存</button>
          <label class="biligumi-edit-private"><input type="checkbox" data-role="edit-private" ${isPrivate ? "checked" : ""}> 仅自己可见</label>
          <button class="biligumi-button" data-action="collection-cancel">取消</button>
        </div>
      </div>
    `;
  }

  function renderSearchResults() {
    if (!state.searchResults.length) return "";
    const bindingPending = state.aiTitles?.bindingPending?.();
    return `
      <div class="biligumi-row biligumi-search-results">
        <div class="biligumi-search-results-head">
          <span>搜索结果</span>
        </div>
        ${state.searchResults.map(subject => renderSearchResult(subject, bindingPending)).join("")}
        <div class="biligumi-search-results-actions">
          <button class="biligumi-button" data-action="clear-search">取消</button>
        </div>
      </div>
    `;
  }

  function renderSearchResult(subject, bindingPending = false) {
    return renderNonMainCandidate(subject, { canBind: true, canOpen: true, bindingPending });
  }

  function renderLongVideoBindingPrompt() {
    const pending = state.longVideoBindingPrompt;
    if (!pending) {
      if (!state.longVideoIdentifyDismissedKey || state.longVideoIdentifyDismissedKey !== getLongVideoIdentifyDismissKey()) return "";
      return `
        <div class="biligumi-row biligumi-long-video-bind-prompt">
          <div class="biligumi-long-video-bind-prompt-text">确认视频时长前，自动标记已暂停。</div>
          <div class="biligumi-long-video-bind-prompt-actions">
            <button class="biligumi-button" data-action="retry-long-video-bind-wait">重新识别</button>
          </div>
        </div>
      `;
    }
    if (pending.saving) {
      if (pending.phase === "binding" && state.inlineConfirm?.context === "panel") return "";
      const status = pending.phase === "binding" ? "正在绑定 Bangumi 条目…" : "正在保存视频处理方式…";
      return `
        <div class="biligumi-row biligumi-long-video-bind-prompt" role="status">
          <div class="biligumi-long-video-bind-prompt-text"><span class="biligumi-long-video-wait-indicator" aria-hidden="true"></span>${status}</div>
        </div>
      `;
    }
    const isIdentify = pending.mode === "identify";
    const subjectText = pending.subjectName ? `${isIdentify ? "已绑定" : "准备绑定"}「${pending.subjectName}」。` : "";
    const partText = pending.partTitle ? `当前分P为「${pending.partTitle}」。` : "";
    const phase = pending.phase || "prompt";
    const kind = phase === "prompt" && state.aiTitles?.longVideoKind?.(pending.subjectId);
    let settingsHint = "勾选设置中的「遇到长视频时自动识别」后，将默认按多集处理。";
    if (!isIdentify && phase === "prompt" && state.aiTitles?.bindingPending?.()) {
      settingsHint = "AI 正在识别，仍可手动选择处理方式。";
    } else if (kind === "unavailable") {
      settingsHint = state.aiTitles?.accessUnavailable?.()
        ? "暂时无法确认 AI 设置或白名单。可点击底栏的 ↻ 重新核对，或手动选择处理方式。"
        : "AI 识别失败，可点击底栏的 ↻ 重试，或手动选择处理方式。";
    } else if (kind === "commentary") {
      settingsHint = "AI 识别为解说类视频，本次播放不会自动标记看过。";
    } else if (kind) {
      // Retry can finish while a manual binding prompt is still open.
      // A recommendation is not proof of the actual episode range.
      const ready = getLongVideoBindReadiness(getActiveVideoElement(), pending.subjectId);
      settingsHint = ready.reason !== "recognized_video" ? "AI 判断未能通过本地校验，请核对当前分 P 和绑定的季度。"
        : kind === "multi" ? "AI 建议按多集处理，请核对当前分 P 和实际集数。"
        : "AI 建议按普通视频处理，请核对当前分 P。";
    }
    if (phase === "waiting") {
      return `
      <div class="biligumi-row biligumi-long-video-bind-prompt">
        <div class="biligumi-label">${isIdentify ? "识别长视频" : "准备绑定"}</div>
        <div class="biligumi-long-video-bind-prompt-text"><span class="biligumi-long-video-wait-indicator" aria-hidden="true"></span>${escapeHtml(pending.statusText || "正在读取视频时长…")}${subjectText ? ` ${escapeHtml(subjectText)}` : ""}</div>
        <div class="biligumi-long-video-bind-prompt-help">当前页面可能是超长合集视频。正在确认视频时长后，再询问是否为多集合一。${escapeHtml(partText)}</div>
        <div class="biligumi-long-video-bind-prompt-help">${escapeHtml(settingsHint)}</div>
        <div class="biligumi-long-video-bind-prompt-actions">
          <button class="biligumi-button" data-action="cancel-long-video-bind">取消</button>
        </div>
      </div>
    `;
    }
    if (phase === "timeout") {
      return `
      <div class="biligumi-row biligumi-long-video-bind-prompt">
        <div class="biligumi-label">暂时无法确认视频时长</div>
        <div class="biligumi-long-video-bind-prompt-text">${escapeHtml(pending.statusText || "暂时读取不到视频时长。")}${subjectText ? ` ${escapeHtml(subjectText)}` : ""}${partText ? ` ${escapeHtml(partText)}` : ""}</div>
        <div class="biligumi-long-video-bind-prompt-help">可以再等一会，或手动选择处理方式。选择“仍按多集长视频”后，若后续读到时长会再尝试推测。</div>
        <div class="biligumi-long-video-bind-prompt-help">${escapeHtml(settingsHint)}</div>
        <div class="biligumi-long-video-bind-prompt-actions">
          <button class="biligumi-button" data-action="cancel-long-video-bind">取消</button>
          <button class="biligumi-button" data-action="retry-long-video-bind-wait">再等一会</button>
          <button class="biligumi-button" data-action="decline-long-video-bind">${isIdentify ? "按普通视频处理" : "按普通视频绑定"}</button>
          <button class="biligumi-button primary" data-action="confirm-long-video-bind">${isIdentify ? "仍按多集长视频处理" : "仍按多集长视频绑定"}</button>
        </div>
      </div>
    `;
    }
    const durationText = formatTimecode(pending.durationSeconds || 0);
    return `
      <div class="biligumi-row biligumi-long-video-bind-prompt">
        <div class="biligumi-label">检测到超长视频</div>
        <div class="biligumi-long-video-bind-prompt-text">当前视频时长为 ${escapeHtml(durationText)}。${escapeHtml(partText)}${escapeHtml(subjectText)}这个视频是否在一个视频内连续包含多集正片？</div>
        <div class="biligumi-long-video-bind-prompt-help">选择“是”后，会根据首集开始时间和 Bangumi 分集时长推测当前集；选择“否”则继续按普通视频处理。</div>
        <div class="biligumi-long-video-bind-prompt-help">${escapeHtml(settingsHint)}</div>
        <div class="biligumi-long-video-bind-prompt-actions">
          <button class="biligumi-button" data-action="decline-long-video-bind">否，按普通视频</button>
          <button class="biligumi-button primary" data-action="confirm-long-video-bind">是，启用分集推测</button>
        </div>
      </div>
    `;
  }

  function getCollectionBindingStartOptions(context) {
    if (!context) return [];
    const rows = Array.isArray(context.sourceEpisodes) ? context.sourceEpisodes : [];
    const seen = new Set();
    const options = [];
    for (const row of rows) {
      const sourceStart = Number(row.episodeNo);
      if (!Number.isInteger(sourceStart) || sourceStart < 0 || seen.has(sourceStart)) continue;
      if (Number(row.fragmentIndex || 1) !== 1) continue;
      seen.add(sourceStart);
      options.push({ sourceStart, partNo: Number(row.partNo), title: String(row.title || '') });
    }
    if (!rows.length) {
      const start = Number(context.groupStart);
      const end = Number(context.groupEnd);
      if (Number.isInteger(start) && Number.isInteger(end) && end >= start && end - start < 2000) {
        for (let sourceStart = start; sourceStart <= end; sourceStart += 1) {
          options.push({ sourceStart, partNo: 0, title: '来源第' + sourceStart + '集' });
        }
      }
    }
    return options;
  }

  function reviseCollectionRangeBindingProposal(proposal, sourceStart) {
    const start = Number(sourceStart);
    if (!proposal || sourceStart == null || sourceStart === ''
      || !Number.isInteger(start)
      || !getCollectionBindingStartOptions(proposal.context).some((option) => option.sourceStart === start)) {
      throw new Error('请选择本条目第一集对应的分P');
    }
    const original = proposal.rule;
    const siblings = Array.isArray(proposal.siblingRules) ? proposal.siblingRules : [];
    if (siblings.some((rule) => start >= rule.sourceStart && start <= rule.sourceEnd)) {
      throw new Error('所选起点与已有范围映射重叠，请先调整已有映射');
    }
    const targetStart = start === Number(proposal.initialSourceStart)
      ? Number(proposal.initialTargetStart || 1) : 1;
    const remaining = Number(proposal.episodeCount) - targetStart + 1;
    if (!Number.isInteger(remaining) || remaining <= 0) throw new Error('该 Bangumi 条目的正片范围已经映射完成');
    const expectedEnd = start + remaining - 1;
    // A shorter P list must not erase a previously confirmed tail when
    // saving the same offset. Changing the subject or start needs fresh evidence.
    const saved = proposal.replacesRule;
    const savedEnd = saved && saved.subjectId === original.subjectId
      && saved.sourceStart === start && saved.targetStart === targetStart ? saved.sourceEnd : 0;
    const knownEnd = Math.max(Number(proposal.context.groupEnd), savedEnd);
    let sourceEnd = proposal.extendToExpectedEnd ? expectedEnd : Math.min(knownEnd, expectedEnd);
    const next = siblings.filter((rule) => rule.sourceStart > start).sort((a, b) => a.sourceStart - b.sourceStart)[0];
    if (next) sourceEnd = Math.min(sourceEnd, next.sourceStart - 1);
    const current = Number(proposal.context.episodeNo);
    if (sourceEnd < start || current < start || current > sourceEnd) {
      throw new Error('所选起点不能覆盖当前播放集，请核对起点或选择正确的 Bangumi 条目');
    }
    const rule = {
      ...original,
      id: saved?.id,
      sourceStart: start,
      sourceEnd,
      targetStart,
      targetEpisodeZero: proposal.hasEpisodeZero === true,
    };
    // Fragment history belongs to the saved rule. Appending episodes leaves
    // the existing source and target positions intact, even on later edits.
    if (!saved?.id || sourceEnd < saved.sourceEnd || !sameCollectionMappingRule({ ...saved, sourceEnd }, rule)) {
      rule.id = original.seasonKey + ':' + start + '-' + sourceEnd;
    }
    return {
      ...proposal,
      startConfirmed: true,
      editError: '',
      rule,
    };
  }

  function renderCollectionBindingEditor(proposal) {
    if (!proposal) return '';
    const rule = proposal.rule;
    const context = proposal.context;
    const selected = proposal.startConfirmed ? Number(rule.sourceStart) : null;
    const options = getCollectionBindingStartOptions(context);
    const optionHtml = options.map((option) => '<option value="' + option.sourceStart + '"'
      + (selected === option.sourceStart ? ' selected' : '') + '>'
      + escapeHtml((option.partNo ? 'P' + option.partNo + ' · ' : '') + option.title) + '</option>').join('');
    const label = proposal.startConfirmed && Number(rule.targetStart) > 1
      ? '映射起点（对应本条目第' + rule.targetStart + '集）'
      : '本条目第一集对应的分P';
    let preview = '请选择起点；无需切换播放位置或重新搜索。';
    if (proposal.startConfirmed) {
      const current = rule.targetStart + context.episodeNo - rule.sourceStart;
      const uploadedEnd = Math.min(context.groupEnd, rule.sourceEnd);
      const uploadedRule = { ...rule, sourceEnd: uploadedEnd };
      preview = '当前播放：' + context.title + ' → ' + formatCollectionTargetEpisodeLabel(current, rule)
        + '\n已上传范围：' + formatCollectionSourceRange(uploadedRule) + ' → ' + formatCollectionTargetRange(uploadedRule);
      if (rule.sourceEnd > uploadedEnd) {
        preview += '\n完整映射：' + formatCollectionSourceRange(rule) + ' → ' + formatCollectionTargetRange(rule)
          + '；同季后续新增分P将沿用此映射。';
      }
    }
    return '<div class="biligumi-collection-binding-editor">'
      + '<label>' + escapeHtml(label)
      + '<span class="biligumi-collection-start-control"><select class="biligumi-input" data-role="collection-binding-start">'
      + '<option value=""' + (selected == null ? ' selected' : '') + '>请选择分P</option>'
      + optionHtml + '</select></span></label>'
      + '<div class="biligumi-inline-confirm-text biligumi-collection-binding-preview" aria-live="polite">' + escapeHtml(preview) + '</div>'
      + (proposal.editError ? '<div class="biligumi-error" role="alert">' + escapeHtml(proposal.editError) + '</div>' : '')
      + '</div>';
  }

  function handleCollectionBindingStartChange(event) {
    if (!event || !event.isTrusted) return;
    const pending = state.inlineConfirm;
    if (!pending || !pending.collectionProposal) return;
    if (pending.isCurrent && !pending.isCurrent()) {
      settleInlineConfirm(false);
      return;
    }
    event.stopPropagation();
    const proposal = pending.collectionProposal;
    const value = event.target.value;
    try {
      if (value === '') {
        proposal.startConfirmed = false;
        proposal.editError = '';
      } else {
        Object.assign(proposal, reviseCollectionRangeBindingProposal(proposal, Number(value)));
      }
    } catch (error) {
      proposal.startConfirmed = false;
      proposal.editError = error.message;
    }
    render();
    const select = document.getElementById(PANEL_ID)?.querySelector('[data-role="collection-binding-start"]');
    if (select) select.focus();
  }

  function renderInlineConfirm() {
    const pending = state.inlineConfirm;
    if (!pending || pending.context !== "panel") return "";
    const proposal = pending.collectionProposal;
    const disabled = proposal && (!proposal.startConfirmed || proposal.editError);
    return '<div class="biligumi-row biligumi-inline-confirm">'
      + '<div class="biligumi-inline-confirm-text">' + escapeHtml(pending.message) + '</div>'
      + (proposal ? renderCollectionBindingEditor(proposal) : '')
      + '<div class="biligumi-inline-confirm-actions">'
      + '<button type="button" class="biligumi-button" data-action="inline-confirm-cancel">' + escapeHtml(pending.cancelLabel) + '</button>'
      + (pending.secondaryLabel ? '<button type="button" class="biligumi-button" data-action="inline-confirm-secondary">' + escapeHtml(pending.secondaryLabel) + '</button>' : '')
      + '<button type="button" class="biligumi-button ' + (pending.danger ? 'danger' : 'primary')
      + '" data-action="inline-confirm-accept"' + (disabled ? ' disabled' : '') + '>' + escapeHtml(pending.confirmLabel) + '</button>'
      + '</div></div>';
  }
