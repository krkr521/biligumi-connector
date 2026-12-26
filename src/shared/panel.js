  // @platform render-panel-notice-slot.js

  async function savePanelCollapsed() {
    // Keep rapid toggles in order without delaying UI changes or cancellation.
    const value = state.panelCollapsed ? "1" : "0";
    const context = captureRouteContext();
    const save = { failed: false };
    state.panelCollapseSave = save;
    try {
      await withBindingsLock(() => writeValueAsync(STORAGE.panelCollapsed, value));
    } catch (_) {
      if (state.panelCollapseSave !== save || !isRouteContextCurrent(context)) return;
      save.failed = true;
      render();
    }
  }

  function renderBgmApiRetryNotice() {
    const retry = Array.from(bgmApiRetryRequests.values()).find((item) => item.consumers
      ? item.consumers.some(isBgmApiRelayConsumerCurrent)
      : isBgmApiRetryContextCurrent(item.context));
    return retry ? `<div class="biligumi-notice error" role="status">${escapeHtml(retry.message)}</div>` : "";
  }

  function isBgmApiRetryContextCurrent(context, mode = "all") {
    if (context.pageKey !== state.pageKey || context.routeSeq !== routeRefreshSeq
      || context.routeKey !== getCurrentRouteSelectionKey() || context.subjectId !== Number(state.subjectId || 0)
      || context.accountVersion !== state.accountVersion || context.token !== String(state.token || "")) return false;
    if ((mode === "search" || mode === "all") && context.searchSeq !== subjectSearchSeq) return false;
    if ((mode === "preview" || mode === "all") && context.nonMainSearchSeq !== state.nonMainSearchSeq) return false;
    return true;
  }

  function captureBgmApiRetryContext() {
    return {
      pageKey: state.pageKey,
      routeSeq: routeRefreshSeq,
      routeKey: getCurrentRouteSelectionKey(),
      subjectId: Number(state.subjectId || 0),
      token: String(state.token || ""),
      accountVersion: state.accountVersion,
      searchSeq: subjectSearchSeq,
      nonMainSearchSeq: state.nonMainSearchSeq,
    };
  }

  // @extension update-notice.js

  function renderSearchOrSubject() {
    if (!state.subjectId || !state.subject || state.subjectSearchOpen) {
      if (state.subjectId && !state.subjectSearchOpen && !state.error && !state.longVideoBindingPrompt) {
        return `${renderPanelNoticeSlot()}${renderSubjectLoadingSkeleton()}`;
      }
      return `
        <div class="biligumi-search-pane">
          ${renderPanelNoticeSlot()}
          <div class="biligumi-row">
            ${renderSearchForm({
              label: "绑定 Bangumi 条目",
              value: state.aiTitles?.inputKeyword(),
              help: "也可以直接粘贴 Bangumi 链接，例如 bgm.tv/subject/576351。",
              showWebButton: true,
            })}
          </div>
          ${renderInlineAutoPreview()}
          ${renderLongVideoBindingPrompt()}
          ${renderInlineConfirm()}
          ${renderSearchResults()}
          ${state.subjectId ? `<div class="biligumi-row"><button class="biligumi-button" data-action="unbind">解绑当前页面</button></div>` : ""}
        </div>
      `;
    }

    const scoreMode = normalizeScoreDetailMode(state.scoreDetailMode);
    return `
      <div class="biligumi-card-body ${scoreMode === "simple" ? "biligumi-score-simple" : ""}">
        ${renderPanelNoticeSlot()}
        ${renderLongVideoBindingPrompt()}
        ${renderInlineConfirm()}
        ${renderCollectionSection()}
        <div class="biligumi-row biligumi-score-row ${scoreMode}">
          ${renderScoreBox()}
        </div>
      </div>
    `;
  }

  function renderCollectionMappingHint() {
    const context = getCurrentCollectionPartContext();
    if (context) {
      const rule = getCollectionMappingRule(context);
      if (rule) {
        if (rule.seasonKey === "playlist" && state.subject?.id === rule.subjectId && state.episodes.length
          && !isPlaylistTargetCurrent(rule, getNormalEpisodes())) {
          return `<div class="biligumi-notice">Bangumi 章节与绑定时不一致，已暂停 ${escapeHtml(formatCollectionSourceRange(rule))} 的自动标记。请刷新核对，必要时解绑这段后重新绑定。</div>`;
        }
        const targetNo = getCollectionMappedEpisodeNo(context, rule);
        const targetLabel = Number.isFinite(targetNo) && targetNo > 0
          ? formatCollectionTargetEpisodeLabel(targetNo, rule)
          : "特殊分P（不自动标记）";
        const numbered = rule.seasonKey === "default" && rule.sourceEnd <= context.partCount
          && context.sourceEpisodes?.length === context.partCount
          && context.sourceEpisodes.every((row, i) => row.episodeNo === i + 1 && row.partNo === i + 1);
        const sourceRange = numbered ? `P${rule.sourceStart}–P${rule.sourceEnd}` : formatCollectionSourceRange(rule);
        return `<div class="biligumi-notice biligumi-collection-mapping-hint">
          <div class="biligumi-collection-mapping-heading"><span>合集映射</span>
            ${rule.partTitles ? "" : `<button type="button" class="biligumi-button biligumi-collection-mapping-edit" data-action="edit-collection-mapping"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m10.5 2.5 3 3M3 10l8-8a1.4 1.4 0 0 1 3 3l-8 8-4 1 1-4Z"/></svg><span>调整映射</span></button>`}
          </div>
          <div class="biligumi-collection-mapping-detail">${escapeHtml(sourceRange)} → ${escapeHtml(formatCollectionTargetRange(rule))}</div>
          <div class="biligumi-collection-mapping-detail">当前：${rule.partTitles ? "P" + escapeHtml(context.partNo) : "来源第" + escapeHtml(context.episodeNo) + "集"} → ${escapeHtml(targetLabel)}</div>
          <div class="biligumi-collection-mapping-help">解绑仅移除这段映射</div>
        </div>`;
      }
      if (getCollectionMappingRules(context.bvid).length) {
        return `<div class="biligumi-notice">检测到合集；当前分P「${escapeHtml(context.title)}」尚未映射。请为这一段绑定正确的 Bangumi 条目。</div>`;
      }
      const directSubjectId = state.subjectId || getCurrentDirectBindingSubjectId();
      const declaredTotalEpisodes = getStoredSubjectDeclaredTotalEpisodeCount(directSubjectId);
      if (
        !directSubjectId
        || declaredTotalEpisodes == null
        || !isCollectionRangeMappingEligible(context, declaredTotalEpisodes)
      ) return "";
      return `<div class="biligumi-notice">检测到多条目合集（${context.parsedPartCount} 个可识别分P）。当前未建立范围映射，已停止继承整 BV 绑定；请选择正确的 Bangumi 条目。</div>`;
    }
    const layout = getCurrentCollectionLayoutContext();
    if (!layout) {
      const inferred = state.standaloneEpisodeInference?.result && getStandaloneEpisodeInferenceResult();
      return inferred ? `<div class="biligumi-notice biligumi-collection-mapping-hint">
        <div class="biligumi-collection-mapping-heading">集数换算</div>
        <div class="biligumi-collection-mapping-detail">本季第${escapeHtml(inferred.sourceEpisodeNo)}集 → Bangumi 第${escapeHtml(formatEpisodeSort(inferred.episodeNo))}集</div>
        <div class="biligumi-collection-mapping-help">已核对同季前篇共${escapeHtml(inferred.previousCount)}集</div>
      </div>` : "";
    }
    if (layout.currentKind !== "episode" && state.collectionMappings?.[layout.part.bvid]?.some(row => row.partTitles)) {
      const outdated = getPlaylistRangeAt(state.collectionMappings[layout.part.bvid], layout.part.partNo);
      if (outdated) {
        const label = formatCollectionSourceRange(outdated);
        return `<div class="biligumi-notice">${escapeHtml(label)} 的标题已变更或尚未加载，暂停使用这段映射。
          <button class="biligumi-lite-bind" data-action="remove-playlist-range">移除这段映射</button></div>`;
      }
    }
    if (layout.currentKind === "long-range") {
      const range = layout.currentLongVideo && layout.currentLongVideo.rangeLabel || layout.part.title;
      const bindingSource = state.subjectId ? getCurrentLongVideoBindingSource(state.subjectId) : null;
      if (bindingSource && bindingSource.type === "group") {
        return `<div class="biligumi-notice">当前分P已继承第${bindingSource.group.seasonNo}季 ${bindingSource.group.groupStart}-${bindingSource.group.groupEnd}集连续范围组的 Bangumi 绑定；长视频起点和自动识别决定仍按本分P单独保存。</div>`;
      }
      if (bindingSource && bindingSource.type === "part") {
        return `<div class="biligumi-notice">当前长视频分P「${escapeHtml(layout.part.title)}」使用独立 Bangumi 绑定，不会继承整 BV；分集范围为 ${escapeHtml(range)}。</div>`;
      }
      return `<div class="biligumi-notice">检测到混合合集；当前分P「${escapeHtml(layout.part.title)}」表示 ${escapeHtml(range)} 的长视频段。已停止继承整 BV 绑定，请为这一段绑定正确条目后再进行分集推测。</div>`;
    }
    // A live playlist preview can identify an unnumbered part before a
    // confirmed mapping makes it eligible for automatic progress.
    const { bvid, partNo, title } = layout.part;
    const preview = !state.subjectId && state.aiTitles?.preview?.();
    const row = preview?.ranges && aiPlaylistRangeAt(preview.ranges, partNo);
    if (row && !preview.pending && preview.source.bvid === bvid && preview.source.partNo === partNo
      && preview.preferred && preview.results[row.choice - 1] === preview.preferred) {
      return `<div class="biligumi-notice biligumi-collection-mapping-hint">AI 已匹配 P${escapeHtml(partNo)}「${escapeHtml(title)}」，映射待确认。确认前不会继承整 BV 绑定或自动记录进度。</div>`;
    }
    return `<div class="biligumi-notice">检测到混合合集，当前分P「${escapeHtml(title)}」尚未映射，不会继承整 BV 绑定或自动记录进度。</div>`;
  }

  // @userscript update-notice.js

  function renderStandaloneSearchPanel(nonMainKeyword = "") {
    const title = nonMainKeyword || "Bangumi";
    const searchForm = state.standaloneSearchExpanded
      ? `
        <div class="biligumi-row">
          ${renderSearchForm({
            label: "Bangumi 搜索",
            help: "点击搜索会直接打开 Bangumi 站内搜索。",
            placeholder: "请输入想在 Bangumi 搜索的内容",
            value: "",
            searchAction: "open-bangumi-search",
          })}
        </div>
      `
      : "";
    const body = state.standaloneSearchExpanded || nonMainKeyword || state.longVideoBindingPrompt || (state.inlineConfirm && state.inlineConfirm.context === "panel")
      ? `
        <div class="biligumi-search-pane">
          ${renderPanelNoticeSlot()}
          ${searchForm}
          ${nonMainKeyword ? renderInlineAutoPreview(nonMainKeyword) : ""}
          ${renderLongVideoBindingPrompt()}
          ${renderInlineConfirm()}
        </div>
        <div class="biligumi-foot">
          <span>${state.busy ? "处理中..." : "可直接搜索 Bangumi"} · v${SCRIPT_VERSION}</span>
          ${renderFooterLinks(`${BGM_WEB_BASE}/`, "Bangumi")}
        </div>
      `
      : "";
    return `
      <div class="biligumi-head" data-action="toggle-standalone-search" title="${state.standaloneSearchExpanded ? "折叠 Bangumi 搜索" : "展开 Bangumi 搜索"}">
        <div class="biligumi-title" title="${escapeHtml(title)}">${escapeHtml(title)}</div>
        <div class="biligumi-actions" data-action="noop">
          <button class="biligumi-icon-btn" data-action="add-whitelist" title="加入白名单">＋</button>
          <button class="biligumi-icon-btn" data-action="settings" title="设置 Access Token / 白名单">⚙</button>
        </div>
      </div>
      ${renderPanelProgressSlot()}
      <div class="biligumi-collapsed-note">${escapeHtml(getWhitelistHint())}</div>
      ${body}
    `;
  }

  function renderSearchForm(options = {}) {
    const label = options.label || "绑定 Bangumi 条目";
    const value = options.value != null ? options.value : suggestSearchKeyword();
    const help = options.help || "也可以直接粘贴 Bangumi 链接，例如 bgm.tv/subject/576351。";
    const placeholder = options.placeholder || "输入番名或 Bangumi subject ID";
    const searchAction = options.searchAction || "search";
    const webButton = options.showWebButton
      ? '<button class="biligumi-search-button biligumi-search-web-button" data-action="open-bangumi-search">Bangumi</button>'
      : "";
    return `
      <div class="biligumi-label">${escapeHtml(label)}</div>
      <div class="biligumi-search-field">
        <input data-role="search-keyword" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}">
        <div class="biligumi-search-help">${escapeHtml(help)}</div>
        <div class="biligumi-search-actions">
          ${webButton}
          <button class="biligumi-search-button" data-action="${escapeHtml(searchAction)}">搜索</button>
        </div>
      </div>
    `;
  }

  function renderCollectionSection() {
    if (!state.token) {
      return `
        <div class="biligumi-row">
          <div class="biligumi-current">未设置 Access Token，无法读取收藏盒。</div>
          <div class="biligumi-current-meta">设置 token 后可查看和同步收藏、评分、章节进度。</div>
        </div>
      `;
    }
    const deleting = Boolean(state.collectionEditContext?.deleting);
    const disabled = deleting ? " disabled" : "";
    if (!hasCollection()) {
      if (!state.collectionStatusKnown) {
        const notice = state.busy ? "正在读取收藏状态..." : "尚未确认收藏状态，请刷新后重试。";
        return `<div class="biligumi-row"><div class="biligumi-current">${notice}</div></div>`;
      }
      const creating = state.ratingWrite && !state.ratingWrite.exists;
      return `
        <div class="biligumi-row">
          <div class="biligumi-label">收藏盒</div>
          <div class="biligumi-collection-box">
            ${Object.entries(SUBJECT_TYPES).map(([value, label]) => `
              <button data-action="set-collection-type" data-type="${value}" title="收藏为${escapeHtml(label)}" ${creating || deleting ? "disabled" : ""}>${escapeHtml(label)}</button>
            `).join("")}
          </div>
        </div>
      `;
    }
    const isDeleteConfirming = state.collectionDeleteConfirmContext && isCollectionOperationContextCurrent(state.collectionDeleteConfirmContext);
    return `
      <div class="biligumi-row">
        <div class="biligumi-current">
          ${escapeHtml(getCollectionSentence())}
          ${isDeleteConfirming ? "" : `
            <button data-action="edit-collection" title="修改 Bangumi 记录"${disabled}>修改</button>
            <button data-action="delete-collection" title="删除 Bangumi 收藏记录"${disabled}>删除</button>
          `}
        </div>
        <div class="biligumi-current-meta">${escapeHtml(getCollectionUpdatedText())}</div>
        ${isDeleteConfirming ? `
          <div class="biligumi-collection-delete-confirm" role="group" aria-label="确认删除收藏记录">
            <div class="biligumi-collection-delete-copy">
              <div class="biligumi-collection-delete-title">确认删除这条 Bangumi 收藏记录？</div>
              <div class="biligumi-collection-delete-detail">评分、标签、吐槽和章节进度会一起移除。</div>
            </div>
            <div class="biligumi-collection-delete-actions">
              <button class="biligumi-button" data-action="cancel-delete-collection">取消</button>
              <button class="biligumi-button danger" data-action="confirm-delete-collection" ${state.busy ? "disabled" : ""}>确认删除</button>
            </div>
          </div>
        ` : ""}
      </div>
      <div class="biligumi-row">
        <div class="biligumi-label">我的评价 <span class="biligumi-rate-text" data-role="rate-preview">${escapeHtml(formatRatePreview(getRate()))}</span></div>
        <div class="biligumi-rate-line">
          <div class="biligumi-stars" data-role="rate-stars">
            <button class="biligumi-rate-clear" data-action="rate-clear" title="清除评分"${disabled}>−</button>
            ${Array.from({ length: 10 }, (_, i) => {
              const value = i + 1;
              return `<button class="biligumi-star ${value <= getRate() ? "active" : ""}" data-action="rate-star" data-rate="${value}" title="${value} 分"${disabled}>★</button>`;
            }).join("")}
          </div>
        </div>
      </div>
      ${renderEpisodeGrid(deleting)}
    `;
  }

  function renderInlineAutoPreview(keywordOverride = "") {
    const aiKeyword = state.aiTitles?.keyword();
    if (aiKeyword === "") return "";
    if (aiKeyword) {
      if (state.subjectId || state.subject || state.nonMainKeyword !== aiKeyword) return "";
      const preview = state.aiTitles.preview?.();
      const preferred = preview?.preferred;
      const related = preview?.correctedTitle && preview.ranges ? preview.ranges.map(row => preview.results[row.choice - 1]) : [];
      const ordered = preferred ? [...new Set([preferred, ...related, ...state.nonMainResults])] : state.nonMainResults;
      const rows = ordered.slice(0, 2).map(subject => {
        const ranges = preview?.ranges?.filter(row => preview.results[row.choice - 1] === subject);
        const current = ranges?.length && aiPlaylistRangeAt(ranges, preview.source.partNo);
        const range = current ? "当前 · " + aiPlaylistPartLabel(current)
          : ranges?.length === 1 ? aiPlaylistPartLabel(ranges[0]) : "";
        return renderNonMainCandidate(subject, { canBind: true, canOpen: true, range, bindingPending: preview?.pending });
      }).join("");
      return `<div class="biligumi-row">
        <div class="biligumi-lite-note">下面是按「${escapeHtml(preview?.correctedTitle || aiKeyword)}」自动匹配的候选。</div>
        ${renderNonMainPreviewStatus(rows, aiKeyword)}
      </div>`;
    }
    const keyword = String(keywordOverride || "").trim() || getInlineAutoPreviewKeyword();
    if (!keyword) {
      return `
        <div class="biligumi-row">
          <div class="biligumi-lite-note">未能从视频标题或合集标题识别作品名，因此没有执行自动推荐；请手动输入番名搜索。</div>
        </div>
      `;
    }
    const isNonMain = Boolean(keywordOverride) || isNonMainPreviewPage();
    const pageKeyword = cleanTitle(getOfficialBangumiContextTitle() || getSeriesTitle() || state.rawTitle || getPageTitle());
    const collectionKeyword = keywordOverride ? "" : cleanTitle(getBilibiliCollectionTitle());
    const isCollectionFallback = collectionKeyword
      && normalizeBindingToken(collectionKeyword) === normalizeBindingToken(keyword)
      && normalizeBindingToken(collectionKeyword) !== normalizeBindingToken(pageKeyword);
    const rows = state.nonMainResults
      .slice(0, 2)
      .map((subject) => renderNonMainCandidate(subject, { canBind: true, canOpen: isNonMain }))
      .join("");
    const note = isNonMain
      ? `检测到 PV / 预告，下面是按「${escapeHtml(keyword)}」匹配的跳转候选。`
      : isCollectionFallback
        ? `当前视频标题未包含作品名，已改用合集标题「${escapeHtml(collectionKeyword)}」自动匹配。`
        : `下面是按「${escapeHtml(keyword)}」自动匹配的候选。`;
    return `
      <div class="biligumi-row">
        <div class="biligumi-lite-note">${note}</div>
        ${renderNonMainPreviewStatus(rows, keyword)}
      </div>
    `;
  }

  function renderNonMainPreviewStatus(rows, keyword = state.nonMainKeyword || "") {
    return state.nonMainBusy
      ? '<div class="biligumi-lite-note">正在轻量匹配 Bangumi...</div>'
      : state.nonMainError
        ? `<div class="biligumi-lite-note">${escapeHtml(state.nonMainError)} <button class="biligumi-lite-bind" data-action="refresh-non-main">重试</button></div>`
        : rows
          ? `<div class="biligumi-lite-results">${rows}</div>`
          : `<div class="biligumi-lite-note">按「${escapeHtml(keyword)}」没有找到自动候选，请修改上方搜索词后手动搜索。</div>`;
  }

  function renderNonMainCandidate(subject, options = {}) {
    const canBind = typeof options === "boolean" ? options : Boolean(options.canBind);
    const canOpen = typeof options === "boolean" ? true : options.canOpen !== false;
    const subjectId = Number(subject && subject.id) || 0;
    if (!subjectId) return "";
    const name = displaySubjectName(subject);
    const date = subject.date || "未知日期";
    const count = subject.eps || subject.total_episodes;
    const eps = count ? `${count} 话` : "话数未知";
    const image = getBestSubjectCover(subject);
    const cover = image
      ? `<img class="biligumi-lite-cover" src="${escapeHtml(image)}" alt="${escapeHtml(name)}" loading="lazy">`
      : '<div class="biligumi-lite-cover biligumi-lite-cover-placeholder">?</div>';
    const waiting = options.bindingPending ? ' disabled title="AI 正在识别，完成后可绑定"' : "";
    const bindButton = canBind ? `<button class="biligumi-lite-bind" data-action="bind" data-subject-id="${subjectId}"${waiting}>绑定</button>` : "";
    const openLink = canOpen ? `<a class="biligumi-lite-open" href="${BGM_WEB_BASE}/subject/${subjectId}" target="_blank" rel="noreferrer">打开</a>` : "";
    return `
      <div class="biligumi-lite-result">
        ${cover}
        <div>
          <div class="biligumi-lite-name" title="${escapeHtml(name)}">${escapeHtml(name)}</div>
          <div class="biligumi-lite-sub" title="${escapeHtml(date)}">${escapeHtml(options.range || date)} · ${escapeHtml(eps)}</div>
        </div>
        <div class="biligumi-lite-actions">
          ${openLink}
          ${bindButton}
        </div>
      </div>
    `;
  }
