  function renderScoreBox() {
    const rating = state.subject && state.subject.rating ? state.subject.rating : {};
    const mode = normalizeScoreDetailMode(state.scoreDetailMode);
    const complex = mode === "complex";
    const score = getPublicScoreValue(rating, mode);
    const total = getRatingTotal() || Number(rating.total) || 0;
    const rank = Number(rating.rank) || 0;
    return `
      <div class="biligumi-score-box">
        <div class="biligumi-score-icon">BGM</div>
        <div class="biligumi-score-content">
          <div class="biligumi-score-head">
            <div class="biligumi-score-summary">
              <div class="biligumi-score-main">
                <span class="biligumi-score-value">${escapeHtml(formatPublicScore(score, mode))}</span>
                ${escapeHtml(getScoreLabel(score))}
              </div>
              <div class="biligumi-score-extra">${rank ? `Bangumi Anime Ranked:#${rank}` : "Bangumi Anime Ranked: 暂无"}</div>
            </div>
            ${renderScoreModeToggle(mode)}
          </div>
          ${complex ? `
            <div class="biligumi-hist-votes">${escapeHtml(formatNumber(total))} votes</div>
            ${renderRatingHistogram()}
            <div class="biligumi-hist-footer">
              <span>标准差： ${escapeHtml(getRatingStdDev())}</span>
              <span>争议度： <span style="color:#159c62">${escapeHtml(getDisputeLabel())}</span></span>
            </div>
          ` : ""}
        </div>
      </div>
    `;
  }

  function renderScoreModeToggle(mode) {
    const normalized = normalizeScoreDetailMode(mode);
    return `
      <div class="biligumi-score-mode ${normalized}" role="group" aria-label="评分显示模式">
        <button type="button" class="biligumi-score-mode-btn ${normalized === "simple" ? "active" : ""}" data-action="set-score-mode" data-mode="simple" title="简易评分">简易</button>
        <button type="button" class="biligumi-score-mode-btn ${normalized === "complex" ? "active" : ""}" data-action="set-score-mode" data-mode="complex" title="复杂评分">复杂</button>
      </div>
    `;
  }

  function renderAutoProgressModeToggle() {
    const key = getCurrentVideoProgressKey();
    const waitingForPart = !key && /^\/video\/BV/i.test(state.routeSelectionKey);
    state.waitingForProgressKey = waitingForPart || (!key && /^\/bangumi\/play\/(?:ss|md)\d+$/i.test(state.routeSelectionKey));
    if (state.aiTitles?.isNonMain?.()) {
      return '<span class="biligumi-lite-note" title="不自动追踪进度，仍可手动标记集数">非正片</span>';
    }
    const paused = isCurrentVideoAutoProgressDisabled();
    const modeClass = paused ? "paused" : "auto";
    const disabledAttr = key ? "" : ' data-disabled="1"';
    return `
      <div class="biligumi-auto-progress-mode ${modeClass}" role="group" aria-label="本视频自动进度追踪"${disabledAttr} title="${key ? "按视频保存：暂停后不自动推测/高亮当前集，也不按进度自动标记看过；手动点集数不受影响" : waitingForPart ? "正在等待当前分 P 标题" : "当前页面无法识别视频键"}">
        <button type="button" class="biligumi-auto-progress-mode-btn ${paused ? "" : "active"}" data-action="set-auto-progress-mode" data-mode="auto" title="开启本视频自动进度追踪" ${key ? "" : "disabled"}>自动</button>
        <button type="button" class="biligumi-auto-progress-mode-btn ${paused ? "active" : ""}" data-action="set-auto-progress-mode" data-mode="paused" title="暂停本视频自动进度追踪" ${key ? "" : "disabled"}>暂停</button>
      </div>
    `;
  }

  function renderRatingHistogram() {
    const counts = getRatingCounts();
    const max = Math.max(1, ...counts.map((item) => item.count));
    return `
      <div class="biligumi-histogram">
        ${counts.map((item) => {
          const height = Math.max(2, Math.round((item.count / max) * 94));
          return `
            <div class="biligumi-hist-col" title="${item.score}: ${item.count}">
              <div class="biligumi-hist-bar" style="height:${height}px"></div>
              <div>${item.score}</div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  function getRatingCounts() {
    const count = state.subject && state.subject.rating && state.subject.rating.count;
    return Array.from({ length: 10 }, (_, i) => {
      const score = 10 - i;
      return { score, count: Number(count && count[score]) || 0 };
    });
  }

  function getRatingTotal() {
    return getRatingCounts().reduce((sum, item) => sum + item.count, 0);
  }

  function getRatingStdDev() {
    const counts = getRatingCounts();
    const total = counts.reduce((sum, item) => sum + item.count, 0);
    if (!total) return "暂无";
    const mean = counts.reduce((sum, item) => sum + item.score * item.count, 0) / total;
    const variance = counts.reduce((sum, item) => sum + Math.pow(item.score - mean, 2) * item.count, 0) / total;
    return Math.sqrt(variance).toFixed(4);
  }

  function getDisputeLabel() {
    const std = Number(getRatingStdDev());
    if (!Number.isFinite(std)) return "暂无";
    if (std < 1) return "异口同声";
    if (std < 1.15) return "基本一致";
    if (std < 1.3) return "略有分歧";
    if (std < 1.45) return "莫衷一是";
    if (std < 1.6) return "各执一词";
    if (std < 1.75) return "你死我活";
    return "厨黑大战";
  }

  function getScoreLabel(score) {
    const value = Number(score) || 0;
    return value ? getRateLevel(Math.round(value), false) : "";
  }

  function formatPublicScore(score, mode = "complex") {
    const value = Number(score) || 0;
    if (!value) return "暂无";
    return value.toFixed(normalizeScoreDetailMode(mode) === "complex" ? 4 : 1);
  }

  function getPublicScoreValue(rating, mode = "complex") {
    const score = Number(rating && rating.score) || 0;
    if (normalizeScoreDetailMode(mode) === "simple") return score;
    const averageScore = calculateRatingAverage(rating && rating.count);
    return averageScore || score;
  }

  function normalizeScoreDetailMode(mode) {
    return mode === "complex" ? "complex" : "simple";
  }

  function calculateRatingAverage(count) {
    if (!count || typeof count !== "object") return 0;
    let total = 0;
    let weighted = 0;
    for (let score = 1; score <= 10; score += 1) {
      const votes = Number(count[score]) || 0;
      if (votes <= 0) continue;
      total += votes;
      weighted += score * votes;
    }
    return total ? weighted / total : 0;
  }

  function getCommonTags() {
    const tags = state.subject && Array.isArray(state.subject.tags) ? state.subject.tags : [];
    return tags
      .map((tag) => ({
        name: String(tag.name || "").trim(),
        count: Number(tag.count) || 0,
      }))
      .filter((tag) => tag.name)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 16)
      .map((tag) => tag.name);
  }

  function renderEpisodeGrid(deleting = false) {
    const disabled = deleting ? " disabled" : "";
    const episodes = getNormalEpisodes();
    const collectionTypes = getEpisodeCollectionTypes();
    const progress = getProgressInfo(episodes, collectionTypes);
    const currentEpisode = getCurrentNormalEpisode(episodes, true);
    const longVideoHint = renderLongVideoEpisodeHint();
    const autoProgressToggle = renderAutoProgressModeToggle();
    if (!episodes.length) {
      return `
        <div class="biligumi-row">
          <div class="biligumi-episode-head">
            <div class="biligumi-label">我的完成度</div>
            ${autoProgressToggle}
          </div>
          <div class="biligumi-progress-summary" style="margin-top:6px;text-align:left">${escapeHtml(progress.summary)}</div>
        </div>
      `;
    }
    return `
      <div class="biligumi-row">
        ${longVideoHint}
        ${state.waitingForOwnerCard && !isCurrentVideoAutoProgressDisabled()
          ? '<div class="biligumi-notice">UP 主信息待确认，暂不自动标记，仍可手动更新进度。</div>' : ""}
        <div class="biligumi-episode-head">
          <div class="biligumi-label">我的完成度</div>
          ${autoProgressToggle}
        </div>
        <div class="biligumi-episode-grid">
          ${episodes.map((ep, index) => {
            const episodeId = Number(ep.id) || 0;
            const done = collectionTypes.get(episodeId) === 2;
            const localNo = index + 1;
            const displayNo = getEpisodeDisplayNo(ep, localNo, episodes);
            const current = ep === currentEpisode;
            const airState = done ? "watched" : getEpisodeAirState(ep);
            const airClass = airState === "unaired" ? "unaired" : airState === "onair" ? "onair" : "";
            return `<button class="biligumi-episode ${done ? "done" : ""} ${airClass} ${current ? "current" : ""}" data-action="toggle-episode" data-episode-id="${episodeId}" data-done="${done ? "1" : "0"}"${disabled}>${escapeHtml(formatEpisodeSort(displayNo))}</button>`;
          }).join("")}
        </div>
        <div class="biligumi-progress-edit">
          <div class="biligumi-progress-value">
            <input class="biligumi-progress-input" data-role="progress" type="number" min="0" max="${progress.total}" value="${progress.incomplete ? "" : progress.watched}"${disabled}>
            <span class="biligumi-progress-slash">/</span>
            <span class="biligumi-progress-total">${escapeHtml(String(progress.total || "??"))}</span>
          </div>
          <button class="biligumi-button primary" data-action="save-progress"${disabled}>更新</button>
          <span class="biligumi-progress-summary">${escapeHtml(progress.summary)}</span>
        </div>
      </div>
    `;
  }

  function bindPanelEvents() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    bindPanelInputDrafts(panel);
    const collectionStart = panel.querySelector("[data-role='collection-binding-start']");
    if (collectionStart && !panelEventNodes.has(collectionStart)) {
      panelEventNodes.add(collectionStart);
      collectionStart.addEventListener("change", handleCollectionBindingStartChange);
    }

    const typeSelect = panel.querySelector("[data-role='subject-type']");
    if (typeSelect && !panelEventNodes.has(typeSelect)) {
      panelEventNodes.add(typeSelect);
      typeSelect.addEventListener("change", (event) => {
        if (!event.isTrusted || state.routeRefreshPending) return;
        updateCollection({ type: Number(typeSelect.value) }).catch(showError);
      });
    }

    const rateSelect = panel.querySelector("[data-role='rate']");
    if (rateSelect && !panelEventNodes.has(rateSelect)) {
      panelEventNodes.add(rateSelect);
      rateSelect.addEventListener("change", (event) => {
        if (!event.isTrusted || state.routeRefreshPending) return;
        updateCollection({ rate: Number(rateSelect.value) }).catch(showError);
      });
    }

    const starBox = panel.querySelector("[data-role='rate-stars']");
    if (starBox && !panelEventNodes.has(starBox)) {
      panelEventNodes.add(starBox);
      starBox.addEventListener("mouseover", handleRatePreviewEvent);
      starBox.addEventListener("focusin", handleRatePreviewEvent);
      starBox.addEventListener("mouseout", handleRatePreviewLeave);
      starBox.addEventListener("focusout", handleRatePreviewLeave);
    }

    const episodeGrid = panel.querySelector(".biligumi-episode-grid");
    if (episodeGrid && !panelEventNodes.has(episodeGrid)) {
      panelEventNodes.add(episodeGrid);
      episodeGrid.addEventListener("mouseover", (event) => {
        const button = event.target.closest(".biligumi-episode");
        if (!button || !episodeGrid.contains(button)) return;
        episodeTooltipPointer.hovering = true;
        episodeTooltipPointer.x = event.clientX;
        episodeTooltipPointer.y = event.clientY;
        showEpisodeTooltip(button);
      });
      episodeGrid.addEventListener("mouseout", (event) => {
        const button = event.target.closest(".biligumi-episode");
        if (!button || !episodeGrid.contains(button)) return;
        if (event.relatedTarget && button.contains(event.relatedTarget)) return;
        episodeTooltipPointer.hovering = false;
        hideEpisodeTooltip();
      });
      episodeGrid.addEventListener("focusin", (event) => {
        const button = event.target.closest(".biligumi-episode");
        if (button && episodeGrid.contains(button)) showEpisodeTooltip(button);
      });
      episodeGrid.addEventListener("focusout", (event) => {
        const button = event.target.closest(".biligumi-episode");
        if (!button || !episodeGrid.contains(button)) return;
        if (event.relatedTarget && button.contains(event.relatedTarget)) return;
        if (event.relatedTarget && episodeGrid.contains(event.relatedTarget) && event.relatedTarget.closest(".biligumi-episode")) return;
        hideEpisodeTooltip();
      });
      episodeGrid.addEventListener("scroll", hideEpisodeTooltip);
    }
    if (episodeGrid) restoreEpisodeTooltipIfNeeded(episodeGrid);
  }

  document.addEventListener("click", handlePanelClick, true);
  document.addEventListener("keydown", handlePanelKeydown, true);
  document.addEventListener("contextmenu", handlePanelContextMenu, true);
