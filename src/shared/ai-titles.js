  // @platform ai.js

  function collectAiTitleFields() {
    const official = isOfficialBangumiPage();
    const part = official ? null : getCurrentVideoPartContext() || getCurrentAvEpisodePart();
    const initial = getPageInitialState();
    const video = initial.videoData || initial.videoInfo || {};
    const current = part?.bvid && String(video.bvid || initial.bvid || "").toUpperCase() === part.bvid;
    const videoTitle = getPageTitle();
    if (official) {
      const collectionTitle = getOfficialBangumiPlayingSectionTitle();
      const playing = state.officialBangumiPlayingSection;
      return {
        pageTitle: document.title, videoTitle, seriesTitle: getSeriesTitle(), collectionTitle,
        selectedVideo: playing?.episodeText || "", partTitle: "", partNumber: null,
        episodeLabel: getActiveEpisodeText(),
      };
    }
    const header = document.querySelector(".video-pod__header a[href*='/channel/collectiondetail'], #multi_page a[href*='/channel/collectiondetail']");
    const text = value => typeof value === "string" ? value.trim() : "";
    const partTitle = part?.title || (current && text(video.pages?.[part.partNo - 1]?.part || video.selectedPartTitle))
      || (part?.partCount === 1 ? videoTitle : "");
    return {
      pageTitle: document.title, videoTitle, seriesTitle: getSeriesTitle(),
      collectionTitle: (header && getElementTitleText(header)) || (current && text(video.ugc_season?.title)) || getBilibiliCollectionTitle(),
      selectedVideo: getAiSelectedVideo(part?.bvid), partTitle, partNumber: part?.partNo || null, episodeLabel: "",
    };
  }

  function getAiSelectedVideo(bvid) {
    const selectors = [
      ".video-pod__item .simple-base-item.active:is(.head,.normal)",
      ".video-pod__item:is(.active,.on), .video-pod__item [class*='base-item']:is(.active,.on)",
      ".video-episode-card__info-playing, .video-episode-card__info-title--active",
    ];
    for (const selector of selectors) {
      for (const node of document.querySelectorAll(selector)) {
        const owner = getVideoPartNodeBvid(node.closest(".video-pod__item, [data-bvid]") || node);
        if (owner === null || (owner && owner !== bvid)) continue;
        const title = getVideoPartNodeTitle(node.querySelector(".title") || node);
        if (title) return title;
      }
    }
    return "";
  }

  function aiSearchTerms(result) {
    const short = result.kind === "short" && /[「『]([^」』]+)[」』]/.exec(result.title)?.[1]?.trim();
    return [...new Set([short, result.title, result.seriesTitle].filter(Boolean))];
  }

  function createAiTitles() {
    let active = null;
    const kinds = { main: "正片", short: "短篇", special: "特别篇", preview: "预告", clip: "片段",
      compilation: "多集合集", other: "其他", unknown: "类型未知" };

    function reset() {
      if (!active) return;
      active = null;
      render(true);
    }
    watchAiSettings(reset);

    function settled() {
      if (state.routeRefreshPending || state.unconfirmedVideoTitle || state.routeSelectionKey !== getCurrentRouteSelectionKey()) return false;
      if (!isOfficialBangumiPage()) return !isVideoCollectionSelectionAheadOfRoute();
      getOfficialBangumiPlayingSectionTitle();
      return !state.officialBangumiPlayingSection?.episodeConflict;
    }

    function current() {
      return active && active.seq === routeRefreshSeq && active.page === state.pageKey
        && active.account === state.accountVersion && active.route === getCurrentRouteSelectionKey()
        && (!active.fields || (settled() && active.episodeKey === state.officialBangumiPlayingSection?.episodeId
          && JSON.stringify(active.fields) === JSON.stringify(collectAiTitleFields())));
    }

    async function recognize() {
      if (active?.pending && current()) return;
      const request = { page: state.pageKey, seq: routeRefreshSeq, route: getCurrentRouteSelectionKey(),
        account: state.accountVersion, pending: true };
      active = request;
      try {
        if (!settled()) throw new Error("正在切换视频，请等标题和选集更新后再试。");
        request.fields = collectAiTitleFields();
        request.episodeKey = state.officialBangumiPlayingSection?.episodeId;
        render(true);
        if (active !== request) return;
        request.result = await requestAiTitle(request.fields);
      } catch (error) {
        request.error = error.message || "AI 识别失败，请重试。";
      }
      if (active !== request) return;
      request.pending = false;
      if (!current()) active = null;
      render(true);
    }

    // Locate a single matching button without changing the current episode,
    // any binding, the auto-watch target or the user's collection.
    function matchingEpisode(result) {
      if (!state.subjectId || !state.token || !hasCollection() || state.subjectSearchOpen || result.episode == null
        || !["main", "short", "special"].includes(result.kind)) return null;
      const episodes = getNormalEpisodes();
      const matches = episodes.filter((ep, i) => getEpisodeDisplayNo(ep, i + 1, episodes) === result.episode);
      return matches.length === 1 ? Number(matches[0].id) : null;
    }

    function markup() {
      if (active && !current()) active = null;
      const result = active?.result;
      const label = active?.pending ? "识别中…" : active ? "重新识别" : "AI 识别";
      const button = `<button class="biligumi-button" data-action="ai-recognize" title="将当前标题和选集发送到配置的 AI 服务，可能产生费用"${active?.pending ? " disabled" : ""}>${label}</button>`;
      if (!active) return `<div class="biligumi-ai">${button}</div>`;
      const meta = result && [kinds[result.kind], result.season && `第 ${result.season} 季`,
        result.episode == null ? "集数未知" : `第 ${result.episode} 集`, result.episodeTitle].filter(Boolean).join(" · ");
      return `<div class="biligumi-ai expanded" role="status">
        <div class="biligumi-ai-row">
          ${button}
          ${active.error ? '<button class="biligumi-button" data-action="settings">设置</button>' : ""}
          <button class="biligumi-button" data-action="ai-dismiss">收起</button>
        </div>
        ${active.error ? `<span class="biligumi-ai-error">${escapeHtml(active.error)}</span>` : ""}
        ${result ? `<strong>${escapeHtml(result.title)}</strong>
          <div class="biligumi-ai-row">${escapeHtml(meta)}
            ${matchingEpisode(result) ? '<button class="biligumi-button" data-action="ai-locate" title="只定位集数，不标记已看">定位集数</button>' : ""}
          </div>
          <div class="biligumi-ai-row">搜索
            ${aiSearchTerms(result).map((term, i) => `<button class="biligumi-button" data-action="ai-search" data-index="${i}">${escapeHtml(term)}</button>`).join("")}
          </div>` : ""}
      </div>`;
    }

    function handle(action, target) {
      if (action === "ai-recognize") return void recognize();
      if (action === "ai-dismiss" || !current()) return reset();
      const result = active.result;
      if (!result) return;
      const panel = document.getElementById(PANEL_ID);
      if (action === "ai-locate") {
        const id = matchingEpisode(result);
        const button = id && panel.querySelector(`[data-action="toggle-episode"][data-episode-id="${id}"]`);
        if (button) {
          button.focus({ preventScroll: true });
          button.scrollIntoView({ block: "nearest" });
        }
      }
      if (action !== "ai-search") return;
      const keyword = aiSearchTerms(result)[Number(target.dataset.index)];
      if (!keyword) return;
      if (shouldRenderFullPanel() && (!state.subjectId || state.subjectSearchOpen)) {
        const input = panel.querySelector("[data-role='search-keyword']");
        if (input && !parseBangumiSubjectId(keyword)) input.value = keyword;
        searchSubjects({ keyword, literal: true }).catch(showError);
      } else {
        window.open(`${BGM_WEB_BASE}/subject_search/${encodeURIComponent(keyword)}?cat=all`, "_blank", "noopener,noreferrer");
      }
    }
    function view() {
      const html = markup();
      if (!active?.result) return { html };
      const keyword = aiSearchTerms(active.result)[0];
      // A numeric title works via its query button. Never put a binding
      // command into an untouched input, where Enter would execute it.
      return { html, keyword: parseBangumiSubjectId(keyword) ? "" : keyword, title: active.result.title };
    }
    return { view, handle, reset };
  }
