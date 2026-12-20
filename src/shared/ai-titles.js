  // @platform ai.js

  function collectAiTitleFields() {
    const videoTitle = getPageTitle();
    if (isOfficialBangumiPage()) {
      const collectionTitle = getOfficialBangumiPlayingSectionTitle();
      const playing = state.officialBangumiPlayingSection;
      return {
        pageTitle: document.title, videoTitle, seriesTitle: getSeriesTitle(), collectionTitle,
        selectedVideo: playing?.episodeText || "", partTitle: "", partNumber: null,
        episodeLabel: getActiveEpisodeText(),
      };
    }
    // Use the same archive-scoped, P-ordered menu as episode detection.
    // Neighboring BV entries in a collection are separate uploads.
    const bvid = getBvIdFromUrl();
    const av = bvid ? null : getCurrentAvEpisodePart();
    const archive = bvid || av?.bvid;
    const nodes = archive ? getVideoPartListNodes(archive) : [];
    const part = bvid ? getCurrentVideoPartContext(nodes) : av;
    const initial = getPageInitialState();
    const video = initial.videoData || initial.videoInfo || {};
    const current = part?.bvid && String(video.bvid || initial.bvid || "").toUpperCase() === part.bvid;
    const header = document.querySelector(".video-pod__header a[href*='/channel/collectiondetail'], #multi_page a[href*='/channel/collectiondetail']");
    const text = value => typeof value === "string" ? value.trim() : "";
    const pageTitleAt = n => {
      if (!current) return "";
      const page = Array.isArray(video.pages) && video.pages[n - 1];
      if (page?.page != null && Number(page.page) !== n) return "";
      return text(page?.part) || text(video.partTitles?.[n]);
    };
    const partTitle = part?.title || (part && pageTitleAt(part.partNo))
      || (part?.partCount === 1 ? videoTitle : "");
    const nearbyParts = [];
    if (part?.bvid) {
      for (const offset of [-2, -1, 1, 2]) {
        const n = part.partNo + offset;
        if (n < 1 || n > 10000) continue;
        const title = getVideoPartNodeTitle(nodes[n - 1]) || pageTitleAt(n);
        if (title) nearbyParts.push({ partNumber: n, partTitle: title });
      }
    }
    return {
      pageTitle: document.title, videoTitle, seriesTitle: getSeriesTitle(),
      collectionTitle: (header && getElementTitleText(header)) || (current && text(video.ugc_season?.title)) || getBilibiliCollectionTitle(),
      selectedVideo: getAiSelectedVideo(part?.bvid), partTitle, partNumber: part?.partNo || null, episodeLabel: "",
      ...(nearbyParts.length ? { nearbyParts } : {}),
    };
  }

  // A missing model field must not turn P3 into episode 3 by itself.
  // Reuse the regular consecutive-label check for a display-only hint.
  function getAiPartEpisodeHint(fields) {
    if (!fields.nearbyParts?.length || !fields.partTitle) return null;
    const rows = [...fields.nearbyParts, fields].map(({ partNumber, partTitle }) => ({
      partNo: partNumber, title: partTitle, bareNumeric: true, parsed: parseBareCollectionEpisodeTitle(partTitle),
    })).sort((a, b) => a.partNo - b.partNo);
    const current = getQualifiedCollectionPartRows(rows).find(row => row.partNo === fields.partNumber);
    return current?.parsed.episodeNo ?? null;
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

  function preserveAiTitleLanguage(result, fields) {
    // Only correct an unambiguous change of script. Leave Japanese and
    // bilingual sources alone, including Japanese episode subtitles.
    const hasKana = value => /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(value);
    if (![result.title, result.seriesTitle, result.episodeTitle].some(hasKana)) return result;
    const sources = [fields.seriesTitle, fields.videoTitle, fields.selectedVideo, fields.pageTitle,
      fields.collectionTitle, fields.partTitle].filter(Boolean);
    if (sources.some(hasKana) || hasKana(fields.episodeLabel)) return result;
    for (const raw of sources) {
      if (raw.length > 240 || /https?:\/\/|BV[a-z0-9]{10}/i.test(raw) || isStandaloneBilibiliPartTitle(raw)) continue;
      const name = cleanTitle(raw);
      if (!/\p{Script=Han}.*\p{Script=Han}/u.test(name) || name.length > 180 || isTitleMetaTag(name)
        || isBilibiliCollectionArchiveTitle(name) || /^(?:合集|选集|選集|正片|全集)$/.test(name)) continue;
      const title = hasKana(result.title) ? name : result.title;
      return {
        ...result,
        title,
        seriesTitle: hasKana(result.seriesTitle) || result.seriesTitle === title ? null : result.seriesTitle,
        episodeTitle: hasKana(result.episodeTitle) ? null : result.episodeTitle,
      };
    }
    return result;
  }

  function aiSearchTerms(result) {
    const short = result.kind === "short" && /[「『]([^」』]+)[」』]/.exec(result.title)?.[1]?.trim();
    return [...new Set([short, result.title, result.seriesTitle].filter(Boolean))];
  }

  function createAiTitles() {
    let active = null;
    let enabled = null;
    let revision = 0;
    let whitelistRevision = 0;
    let whitelistReadable = true;
    let timer = 0;
    let lastAttempt = "";
    const kinds = { main: "正片", short: "短篇", special: "特别篇", preview: "预告", clip: "片段",
      compilation: "多集合集", other: "其他", unknown: "类型未知" };

    function reset() {
      window.clearTimeout(timer);
      timer = 0;
      active = null;
      lastAttempt = "";
    }
    async function refreshSettings() {
      const seq = ++revision;
      reset();
      enabled = null;
      let next = false;
      try {
        next = await readAiEnabled();
      } catch {
        // A failed settings read cannot grant permission to send titles.
      }
      if (seq !== revision) return;
      enabled = next === true;
      render(true);
      sync();
    }
    async function refreshWhitelist() {
      const seq = ++whitelistRevision;
      let loadBoundSubject = false;
      // Read the latest value even when a delayed storage event arrives out of order.
      try {
        const raw = await readValueFresh(STORAGE.whitelist, "[]");
        if (seq !== whitelistRevision) return;
        const whitelist = parseList(storedWhitelistText(raw));
        if (whitelistReadable && JSON.stringify(state.whitelist) === JSON.stringify(whitelist)) return;
        // An existing binding on a previously collapsed page has no bundle.
        loadBoundSubject = state.subjectId && !state.subject && !state.routeRefreshPending
          && !shouldRenderFullPanel() && shouldRenderFullPanel(whitelist);
        state.whitelist = whitelist;
        whitelistReadable = true;
      } catch {
        if (seq !== whitelistRevision) return;
        whitelistReadable = false;
      }
      if (!allowed()) reset();
      render(true);
      if (loadBoundSubject) loadSubjectBundle().catch(showError);
    }
    watchAiSettings(refreshSettings, refreshWhitelist);
    document.addEventListener("visibilitychange", () => sync());
    refreshSettings();

    // Official shows and some bound previews also have full panels. Only an
    // explicit whitelist match permits sharing the current video's titles.
    function allowed(whitelist = state.whitelist) {
      return whitelistReadable && isSupportedWatchPage() && isWhitelistedPage(whitelist, true);
    }

    function settled() {
      if (state.routeRefreshPending || state.unconfirmedVideoTitle || state.routeSelectionKey !== getCurrentRouteSelectionKey()) return false;
      if (!isOfficialBangumiPage()) return !isVideoCollectionSelectionAheadOfRoute();
      getOfficialBangumiPlayingSectionTitle();
      return !state.officialBangumiPlayingSection?.episodeConflict;
    }

    // Use playback identity, never the full URL or a render counter. A
    // tracking rewrite or a delayed list redraw must not incur a second fee.
    function selection() {
      if (enabled === false || !allowed()) return null;
      if (!enabled || !settled()) return "";
      const route = state.routeSelectionKey;
      if (/^\/bangumi\/play\/(?:ss|md)/i.test(route)) {
        const episode = getCurrentVideoProgressKey();
        return episode ? route + ":" + episode : null;
      }
      if (/^\/video\/BV/i.test(route)) return route + ":" + (getCurrentVideoPartContext()?.partNo || 1);
      return route;
    }

    function current(key = selection()) {
      return active && active.account === state.accountVersion && active.key === key;
    }

    function sync() {
      if (!enabled || state.routeRefreshPending) return;
      if (!allowed()) return reset();
      if (timer || document.hidden) return;
      timer = window.setTimeout(() => {
        timer = 0;
        if (document.hidden) return;
        const key = selection();
        if (!key || key === lastAttempt) return;
        const fields = collectAiTitleFields();
        // Let the sidebar and P title settle before sending a single request.
        timer = window.setTimeout(() => {
          timer = 0;
          if (!enabled || document.hidden || state.routeRefreshPending || lastAttempt === key) return;
          if (key !== selection() || JSON.stringify(fields) !== JSON.stringify(collectAiTitleFields())) {
            sync();
            return;
          }
          recognize();
        }, 350);
      }, 450);
    }

    function observe(mutations) {
      if (!enabled || timer || state.routeRefreshPending) return;
      if (mutations.some(change => {
        const el = change.target.nodeType === 1 ? change.target : change.target.parentElement;
        return el?.closest?.("h1, title, .video-pod, .multi-p, #multi_page, .bpx-player-ctrl-eplist-episodes-content, .up-name, .up-info-container, .up-panel-container, .membersinfo-container");
      })) sync();
    }

    async function recognize() {
      const key = selection();
      if (!key || document.hidden || (active?.pending && current(key))) return;
      lastAttempt = key;
      const request = { key, account: state.accountVersion, pending: true };
      active = request;
      try {
        render(true);
        // A different tab may have removed this entry before its notification
        // reached us. Recheck both the persisted list and the live selection.
        const raw = await readValueFresh(STORAGE.whitelist, "[]");
        if (active !== request) return;
        const whitelist = parseList(storedWhitelistText(raw));
        const permitted = allowed(whitelist);
        if (!permitted || document.hidden || !current()) {
          if (!permitted) state.whitelist = whitelist;
          reset();
          render(true);
          return;
        }
        const fields = collectAiTitleFields();
        const result = await requestAiTitle(fields, raw);
        request.result = preserveAiTitleLanguage(result, fields);
        if (result.episode == null && (result.kind === "main" || result.kind === "unknown")) {
          request.partEpisodeHint = getAiPartEpisodeHint(fields);
        }
      } catch (error) {
        request.error = error?.message || "AI 识别失败，请重试。";
      }
      if (active !== request) return;
      request.pending = false;
      if (!state.routeRefreshPending && !current()) active = null;
      render(true);
    }

    // undefined selects the legacy rules. An empty string deliberately holds
    // the local search until AI settles, including while reading the switch.
    function keyword(key = selection()) {
      if (key === null) return undefined;
      if (!key) return "";
      if (!current(key)) return lastAttempt === key ? undefined : "";
      if (active.error) return undefined;
      return active.result ? aiSearchTerms(active.result)[0] : "";
    }

    function episode() {
      const term = keyword();
      if (term === undefined) return undefined;
      if (!term || active.result.kind !== "main") return null;
      return active.result.episode ?? undefined;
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
      const result = active?.result;
      const label = active?.pending ? "识别中…" : active ? "重新识别" : "AI 识别";
      const button = `<button class="biligumi-button" data-action="ai-recognize" title="将当前标题和选集发送到配置的 AI 服务，可能产生费用"${active?.pending ? " disabled" : ""}>${label}</button>`;
      if (!active || active.collapsed) return `<div class="biligumi-ai">${button}
        ${active ? '<button class="biligumi-button" data-action="ai-expand">展开结果</button>' : ""}</div>`;
      const episodeLabel = result?.episode != null ? `第 ${result.episode} 集`
        : active.partEpisodeHint != null ? `第 ${active.partEpisodeHint} 集（根据分 P 标题）` : "集数未知";
      const meta = result && [kinds[result.kind], result.season && `第 ${result.season} 季`,
        episodeLabel, result.episodeTitle].filter(Boolean).join(" · ");
      return `<div class="biligumi-ai expanded" role="status">
        <div class="biligumi-ai-row">
          ${button}
          ${active.error ? '<button class="biligumi-button" data-action="settings">设置</button>' : ""}
          <button class="biligumi-button" data-action="ai-dismiss">收起</button>
        </div>
        ${active.error ? `<span class="biligumi-ai-error">${escapeHtml(active.error)} 已使用本地识别规则。</span>` : ""}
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
      if (!enabled || !allowed()) return;
      if (action === "ai-recognize") return void recognize();
      if (!current()) return;
      if (action === "ai-dismiss" || action === "ai-expand") {
        active.collapsed = action === "ai-dismiss";
        render(true);
        return;
      }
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
      const key = selection();
      if (key === null) return null;
      if (!key) return { html: "", keyword: "" };
      if (active && !current(key)) active = null;
      const html = markup();
      const term = keyword(key);
      if (!active?.result) return { html, keyword: term };
      // A numeric title works via its query button. Never put a binding
      // command into an untouched input, where Enter would execute it.
      return { html, keyword: parseBangumiSubjectId(term) ? "" : term };
    }
    return { view, handle, sync, observe, keyword, episode, refreshSettings };
  }
