  // @platform render-settings-dialog.js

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
    const currentTags = state.collection && Array.isArray(state.collection.tags) ? state.collection.tags : [];
    const tags = currentTags.join(" ");
    const commonTags = getCommonTags();
    const comment = state.collection && state.collection.comment ? state.collection.comment : "";
    const isPrivate = Boolean(state.collection && state.collection.private);
    return `
      <div class="biligumi-settings-dialog biligumi-collection-dialog" data-action="noop">
        <div class="biligumi-settings-title">修改收藏</div>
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
            <textarea id="biligumi-edit-comment" data-role="edit-comment" maxlength="${COLLECTION_COMMENT_MAX_LENGTH}">${escapeHtml(comment)}</textarea>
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
    return `
      <div class="biligumi-row biligumi-search-results">
        <div class="biligumi-search-results-head">
          <span>搜索结果</span>
        </div>
        ${state.searchResults.map(renderSearchResult).join("")}
        <div class="biligumi-search-results-actions">
          <button class="biligumi-button" data-action="clear-search">取消</button>
        </div>
      </div>
    `;
  }

  function renderSearchResult(subject) {
    return renderNonMainCandidate(subject, { canBind: true, canOpen: true });
  }

  function renderLongVideoBindingPrompt() {
    const pending = state.longVideoBindingPrompt;
    if (!pending) return "";
    const subjectText = pending.subjectName ? `准备绑定「${pending.subjectName}」。` : "";
    const partText = pending.partTitle ? `当前分P为「${pending.partTitle}」。` : "";
    const phase = pending.phase || "prompt";
    const settingsHint = "勾选设置中的「遇到长视频时自动识别」后，将不再询问并直接按多集处理。";
    const isIdentify = pending.mode === "identify";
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
    let sourceEnd = proposal.extendToExpectedEnd ? expectedEnd : Math.min(Number(proposal.context.groupEnd), expectedEnd);
    const next = siblings.filter((rule) => rule.sourceStart > start).sort((a, b) => a.sourceStart - b.sourceStart)[0];
    if (next) sourceEnd = Math.min(sourceEnd, next.sourceStart - 1);
    const current = Number(proposal.context.episodeNo);
    if (sourceEnd < start || current < start || current > sourceEnd) {
      throw new Error('所选起点不能覆盖当前播放集，请核对起点或选择正确的 Bangumi 条目');
    }
    return {
      ...proposal,
      startConfirmed: true,
      editError: '',
      rule: {
        ...original,
        id: original.seasonKey + ':' + start + '-' + sourceEnd,
        sourceStart: start,
        sourceEnd,
        targetStart,
        targetEpisodeZero: proposal.hasEpisodeZero === true,
      },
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
      + '<button type="button" class="biligumi-button ' + (pending.danger ? 'danger' : 'primary')
      + '" data-action="inline-confirm-accept"' + (disabled ? ' disabled' : '') + '>' + escapeHtml(pending.confirmLabel) + '</button>'
      + '</div></div>';
  }
