  // @platform ai.js

  // @shared ai-chapters.ts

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

  // Use a run of actual labels, never the P index itself.
  function getAiPartEpisodeHint(fields, bound = false) {
    if (!fields.nearbyParts?.length || !fields.partTitle) return null;
    const rows = [...fields.nearbyParts, fields].map(({ partNumber, partTitle }) => ({
      partNo: partNumber, title: partTitle, bareNumeric: true, parsed: parseBareCollectionEpisodeTitle(partTitle),
    })).sort((a, b) => a.partNo - b.partNo);
    const current = getQualifiedCollectionPartRows(rows).find(row => row.partNo === fields.partNumber);
    if (current || !bound) return current?.parsed.episodeNo ?? null;
    // At either end the window may contain only three episodes. In the
    // bound flow this clue must still resolve to one Bangumi chapter.
    const center = rows.find(row => row.partNo === fields.partNumber);
    const number = center?.parsed?.episodeNo;
    if (number == null) return null;
    const offsets = rows.filter(row => row.parsed && row.parsed.episodeNo - number === row.partNo - center.partNo)
      .map(row => row.partNo - center.partNo);
    return [[-2, -1], [-1, 1], [1, 2]].some(pair => pair.every(offset => offsets.includes(offset)))
      ? number : null;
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
    let lastChapterCall = "";
    let cached = null;
    let lastSubject = null;

    function reset() {
      window.clearTimeout(timer);
      timer = 0;
      active = null;
      lastAttempt = "";
      lastChapterCall = "";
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
    document.addEventListener("loadedmetadata", () => { if (state.subjectId) sync(); }, true);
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

    // Public data is loaded with the subject. Keep the same index across
    // progress refreshes, but retire it if chapter metadata actually changes.
    function chapterIndex() {
      const id = Number(state.subjectId);
      if (!id || state.subject?.id !== id || !Array.isArray(state.episodes)) return null;
      if (cached?.episodes !== state.episodes || cached.subject !== state.subject) {
        const next = indexAiChapters(state.subject, getNormalEpisodes());
        const signature = JSON.stringify(next);
        const index = cached?.subject.id === id && cached.signature === signature ? cached.index : next;
        cached = { subject: state.subject, episodes: state.episodes, signature, index };
      }
      return cached.index;
    }

    // A binding can change without navigation. While its bundle loads,
    // never submit the page to the unbound title recognizer.
    function selection() {
      if (enabled === false || !allowed()) return null;
      if (!enabled || !settled()) return "";
      if (state.subjectId && !chapterIndex()) return "";
      const route = state.routeSelectionKey;
      const key = JSON.stringify([state.accountVersion, state.subjectId || 0, route]);
      if (/^\/bangumi\/play\/(?:ss|md)/i.test(route)) {
        const episode = getCurrentVideoProgressKey();
        return episode ? key + ":" + episode : null;
      }
      if (/^\/video\/BV/i.test(route)) return key + ":" + (getCurrentVideoPartContext()?.partNo || 1);
      return key;
    }

    function current(key = selection()) {
      return active && active.key === key && active.index === chapterIndex();
    }

    function matchInput() {
      const fields = collectAiTitleFields();
      if (!state.subjectId) return { fields };
      const timeline = state.longVideoEpisodeGuess?.active || getLongVideoEpisodeModeDecision() === true;
      const ordinal = state.currentEpisodeNumberSource === "ordinal" ? state.currentEpisodeNo : null;
      const inferred = state.standaloneEpisodeInference?.result && getStandaloneEpisodeInferenceResult()?.episodeId;
      return { fields, timeline, ordinal, inferred };
    }

    function sync() {
      if (!enabled || state.routeRefreshPending) return;
      const subject = state.subjectId || null;
      if (lastSubject !== subject) {
        lastSubject = subject;
        reset();
        cached = null;
      }
      if (!allowed()) return reset();
      if (timer || document.hidden) return;
      timer = window.setTimeout(() => {
        timer = 0;
        if (document.hidden) return;
        const key = selection();
        if (!key || (key === lastAttempt && !state.subjectId)
          || (current(key) && (active.pending || (active.error && !active.signature)))) return;
        const signature = JSON.stringify(matchInput());
        if (current(key) && active.signature === signature) return;
        // Let the sidebar and P title settle before sending a single request.
        timer = window.setTimeout(() => {
          timer = 0;
          if (!enabled || document.hidden || state.routeRefreshPending
            || (current(key) && (active.pending || active.signature === signature))) return;
          if (key !== selection() || signature !== JSON.stringify(matchInput())) {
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

    async function recognize(manual = false) {
      const key = selection();
      if (!key || document.hidden || (active?.pending && current(key))) return;
      if (lastAttempt !== key) lastChapterCall = "";
      lastAttempt = key;
      const request = { key, index: chapterIndex(), pending: true };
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
        const input = matchInput();
        request.signature = JSON.stringify(input);
        const { fields } = input;
        if (request.index) {
          await recognizeChapter(request, input, raw, manual);
        } else {
          const result = await requestAiTitle(fields, raw);
          request.result = preserveAiTitleLanguage(result, fields);
          if (result.episode == null && (result.kind === "main" || result.kind === "unknown")
            && getAiPartEpisodeHint(fields) == null) {
            request.issue = "未识别集数";
          }
        }
      } catch (error) {
        request.error = error?.message || "AI 识别失败，请重试。";
      }
      if (active !== request) return;
      request.pending = false;
      if (!state.routeRefreshPending && (!current()
        || (request.index && request.signature && request.signature !== JSON.stringify(matchInput())))) active = null;
      render(true);
    }

    async function recognizeChapter(request, input, raw, manual) {
      const { fields, timeline, ordinal, inferred } = input;
      const index = request.index;
      if (timeline || ordinal != null || inferred) {
        request.fixed = true;
        return;
      }
      // Late player metadata must not invalidate an in-flight or completed match.
      const duration = Math.round(getLongVideoDurationSeconds(getActiveVideoElement())) || null;
      const decision = matchAiChapter(index, fields, getAiPartEpisodeHint(fields, true), duration);
      request.chapter = decision.chapter;
      const candidates = decision.candidates;
      request.issue = candidates ? "未识别集数" : decision.issue;
      // Late subtitles can improve the local answer without another paid request.
      if (!candidates || (!manual && lastChapterCall === request.key)) return;
      lastChapterCall = request.key;
      const chapterMatch = {
        subjectTitle: index.title, chapterCount: index.rows.length, videoDurationSeconds: duration,
        candidates: candidates.map(({ id, ...row }) => row),
      };
      const { choice } = await requestAiTitle({ ...fields, chapterMatch }, raw);
      if (choice != null) request.chapter = candidates[choice - 1];
    }

    // undefined selects the legacy rules. An empty string deliberately holds
    // the local search until AI settles, including while reading the switch.
    function keyword(key = selection()) {
      if (state.subjectId) return undefined;
      if (key === null) return undefined;
      if (!key) return "";
      if (!current(key)) return lastAttempt === key ? undefined : "";
      if (active.error) return undefined;
      return active.result ? aiSearchTerms(active.result)[0] : "";
    }

    function episodeId() {
      if (!state.subjectId) return undefined;
      const key = selection();
      if (key === null) return undefined;
      if (!current(key) || active.pending) return null;
      if (active.error || active.fixed) return undefined;
      return active.chapter?.id ?? null;
    }

    function inputKeyword() {
      // Numeric titles still get literal preview searches. Never prefill a
      // binding command that Enter would execute without a user edit.
      const term = keyword();
      return term && parseBangumiSubjectId(term) ? "" : term;
    }

    function footer() {
      const key = selection();
      if (!key || !active) return "";
      if (!current(key)) {
        active = null;
        return "";
      }
      if (active.pending || active.chapter || active.fixed) return "";
      const { error, issue } = active;
      if (!error && !issue) return "";
      const label = !error ? issue : error.includes("超时") ? "AI 超时"
        : error.includes("未识别番名") ? "未识别番名"
        : error.includes("授权") ? "AI 未授权" : "AI 识别失败";
      const retryable = error || issue === "未识别集数";
      const detail = error ? `${error} 已使用本地识别规则。`
        : state.subjectId ? "未能确定对应的 Bangumi 章节。" : "已识别番名，未能确定当前集数。";
      const text = retryable
        ? `<button type="button" data-action="ai-recognize" title="${escapeHtml(detail)}点击重试，可能产生费用。" aria-label="${escapeHtml(label)}，点击重试">${escapeHtml(label)} <span aria-hidden="true">↻</span></button>`
        : escapeHtml(label);
      return `<span class="biligumi-foot-issue" role="status">${text}</span>`;
    }

    return { footer, inputKeyword, retry: () => recognize(true), sync, observe, keyword, episodeId, refreshSettings };
  }
