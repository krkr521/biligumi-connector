  // @platform ai.js

  // @shared collection-uploads.ts

  // @shared ai-chapters.ts

  // @shared ai-playlist.ts

  // @shared ai-title-recovery.js

  // @shared playlist-binding.js

  // Only the ordered sidebar used by playback can establish a complete
  // mapping. Never concatenate adjacent uploads in an uploader's collection.
  function getAiPlaylistSource() {
    if (!/^\/video\/BV/i.test(state.routeSelectionKey)) return null;
    const nodes = getVideoPartListNodes();
    const part = getCurrentVideoPartContext(nodes);
    if (!part || part.partCount < 2 || part.partCount > 200 || nodes.pendingCount
      || nodes.length !== part.partCount || !part.title) return null;
    const parts = nodes.map(getVideoPartNodeTitle);
    if (parts.some(title => !title || title.length > 512) || parts[part.partNo - 1] !== part.title) return null;
    const scope = JSON.stringify([state.accountVersion, part.bvid, getPageTitle(true)]);
    return { scope, bvid: part.bvid, partNo: part.partNo, parts };
  }

  function aiPlaylistRangeAt(ranges, p) {
    return ranges.find(row => row.first <= p && p <= row.last);
  }

  function aiPlaylistPartLabel(row) {
    return row.first === row.last ? "P" + row.first : "P" + row.first + "–P" + row.last;
  }

  function collectAiTitleFields({ forStamp = false } = {}) {
    const videoTitle = getPageTitle(true);
    let pageTitle = document.title;
    // An unread badge can change while visiting another P. Strip it only
    // if the rest repeats the heading, keeping numbered works and aliases.
    const repeatsHeading = text => videoTitle && (text === videoTitle || text === videoTitle + "_哔哩哔哩_bilibili");
    const caption = String(pageTitle || "").replace(/^[（(]\d+\+?[)）]\s*/, "");
    if (repeatsHeading(caption)) pageTitle = caption;
    if (isOfficialBangumiPage()) {
      const collectionTitle = getOfficialBangumiPlayingSectionTitle();
      const playing = state.officialBangumiPlayingSection;
      const selectedVideo = playing?.episodeText || "";
      const stale = playing?.staleHeading && playing.staleHeading === getPageTitle();
      // A resumed season may still preload another EP. Keep the current
      // label separate from both the page heading and the list position.
      const initial = getOfficialBangumiInitialEpisode();
      const label = initial && (!playing?.episodeId || initial.id === playing.episodeId)
        ? [initial.title, initial.longTitle].filter(Boolean).join(" ") : "";
      // Neither the ordinal nor a generic numbered fallback can establish
      // a preview. Skip those menu scans while checking an existing result.
      const position = !forStamp && getOfficialBangumiProgressEpisodeNo();
      return {
        pageTitle: stale && repeatsHeading(pageTitle) ? "" : pageTitle, videoTitle: stale ? "" : videoTitle,
        seriesTitle: getSeriesTitle(), collectionTitle,
        selectedVideo, partTitle: "", partNumber: null,
        episodeLabel: label || (forStamp || selectedVideo ? "" : getActiveEpisodeText(undefined, true)),
        ...(position ? { officialEpisodePosition: position } : {}),
      };
    }
    // Use the same archive-scoped, P-ordered menu as episode detection.
    // Neighboring BV entries in a collection are separate uploads.
    // Suppress only a caption that still names the preceding archive.
    // Distinct subtitles and alternate names remain useful to the model.
    const previous = !repeatsHeading(pageTitle) && getStaleVideoCaption();
    if (previous && normalizeBindingToken(normalizeTitleText(videoTitle)) !== previous) pageTitle = "";
    const bvid = getBvIdFromUrl();
    const av = bvid ? null : getCurrentAvEpisodePart(true);
    const archive = bvid || av?.bvid;
    const nodes = archive ? getVideoPartListNodes(archive) : [];
    const part = bvid ? getCurrentVideoPartContext(nodes) : av;
    const partNumber = part?.partNo || (bvid ? null : getCurrentPartNoFromUrl());
    const initial = getPageInitialState();
    const video = initial.videoData || initial.videoInfo || {};
    const current = part?.bvid && String(video.bvid || initial.bvid || "").toUpperCase() === part.bvid;
    const pageTitleAt = n => getAiPagePartTitle(part?.bvid, n, initial, n === part?.partNo && part.partCount > 1);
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
    const sameArchive = current && (!initial.bvid || String(initial.bvid).toUpperCase() === part.bvid);
    // A pod can itself be the P menu. Treating it as a directory would
    // make its first P the title of every row that shares this BV.
    const partLink = row => {
      if (row.matches?.(".single-p, .multi-p") || row.querySelector(".single-p, .multi-p, .simple-base-item.head")) return;
      const href = getVideoPartNodeHref(row) || "";
      const p = /^[^#]*?[?&]p=(\d+)(?:[&#]|$)/.exec(href);
      if (p) return { position: Number(p[1]), explicit: true };
      if (/\/video\/BV\w+\/?(?:[?#]|$)/i.test(href)) return { position: 1, explicit: false };
    };
    const partLabel = node => {
      if (node.closest?.(".multi-p .page-item, .simple-base-item.sub")) return "part";
      const row = node.closest?.(".video-pod__item");
      if (!row) return "";
      if (nodes.includes(row)) return "part";
      // While the sidebar is changing, linked Ps can coexist with a
      // different upload. A lone BV link is still a directory heading.
      const link = part?.partCount > 1 && partLink(row);
      if (!link?.position) return "";
      const list = row.closest(".video-pod__list");
      let directory = false, sibling = false;
      for (const peer of list?.querySelectorAll(".video-pod__item") || []) {
        if (peer === row || peer.closest(".video-pod__list") !== list) continue;
        const owner = getVideoPartNodeBvid(peer);
        if (owner === part.bvid) {
          const other = partLink(peer);
          if (other?.position && other.position !== link.position) sibling = true;
        }
        if (owner && (owner !== part.bvid || peer.querySelector(".simple-base-item.head"))) directory = true;
      }
      if (directory) return sibling ? "mixed" : "";
      return sibling || link.explicit ? "part" : "";
    };
    const uploads = part && getAiCollectionUploads(part.bvid, sameArchive ? video : null, partLabel, videoTitle);
    // On AV links an anonymous card can still belong to the old video.
    // Keep the URL position even before the new archive is identifiable.
    const selectedVideo = uploads?.currentTitle || (part?.bvid ? getAiSelectedVideo(part.bvid, !bvid, partLabel) : "");
    // If a menu only exposes its active heading, don't pass a multi-P
    // archive label to the model as though it were the playing episode.
    // Before the menu loads, the P in the URL is only a lower bound.
    const currentPartCount = Math.max(part?.partCount || partNumber || 0, sameArchive ? getArchivePartCount(part.bvid, initial) : 0,
      ...nearbyParts.map(row => row.partNumber));
    const countKnown = (sameArchive && !video.pageCountInferred && Number(video.videos) === currentPartCount)
      || (nodes.length === currentPartCount && !nodes.pendingCount);
    const outer = uploads || (currentPartCount > 1 && selectedVideo && selectedVideo !== partTitle
      ? { currentTitle: selectedVideo, otherTitles: [] } : null);
    return {
      pageTitle, videoTitle, seriesTitle: getSeriesTitle(),
      collectionTitle: getBilibiliCollectionTitle(true),
      selectedVideo, partTitle, partNumber, episodeLabel: "",
      // Retain the same count for playlistMatch before the sidebar loads,
      // even on a standalone upload with no collection heading.
      ...(Number.isSafeInteger(currentPartCount) && currentPartCount > 1 && currentPartCount <= 10000 ? { currentPartCount } : {}),
      ...(partNumber && !countKnown ? { currentPartCountInferred: true } : {}),
      ...(outer ? { collectionUploads: { currentTitle: outer.currentTitle, otherTitles: outer.otherTitles,
        ...(countKnown ? { currentPartCount } : {}) } } : {}),
      ...(nearbyParts.length ? { nearbyParts } : {}),
    };
  }

  function getAiPagePartTitle(bvid, n, initial = getPageInitialState(), current = false) {
    const video = initial.videoData || initial.videoInfo || {};
    if (!bvid || String(video.bvid || initial.bvid || "").toUpperCase() !== bvid) return "";
    const page = Array.isArray(video.pages) && video.pages[n - 1];
    if (page?.page != null && Number(page.page) !== n) return "";
    const text = value => typeof value === "string" ? value.trim() : "";
    const title = text(page?.part) || text(video.partTitles?.[n]);
    if (title || !current || initial.archiveConflict || video.ugc_season || video.collectionUploads) return title;
    // An active P can mount before the rest of the menu. Keep its title
    // as siblings arrive, without using a partial list for progress.
    const rows = document.querySelectorAll?.(".video-pod__list .video-pod__item");
    if (!rows?.length || rows.length > 500) return "";
    try {
      const url = new URL(location.href);
      const position = value => value.searchParams.getAll("p").length === 1 && /^0*[1-9]\d*$/.test(value.searchParams.get("p"))
        ? Number(value.searchParams.get("p")) : 0;
      if (position(url) !== n) return "";
      const seen = new Set();
      let currentRow;
      for (const row of rows) {
        const href = getVideoPartNodeHref(row);
        if (!href || getVideoPartNodeBvid(row, href) !== bvid || row.matches(".single-p, .multi-p, [data-key]")
          || row.querySelector(".single-p, .multi-p, .simple-base-item.head")) return "";
        const link = new URL(href, url);
        if (link.origin !== url.origin || /^\/video\/(BV\w+)\/?$/i.exec(link.pathname)?.[1].toUpperCase() !== bvid) return "";
        const active = isActiveVideoPartNode(row);
        const p = !active && !link.searchParams.has("p") ? 1 : position(link);
        if (!p || seen.has(p) || (active && p !== n)) return "";
        seen.add(p);
        if (active) currentRow = row;
      }
      return getVideoPartNodeTitle(currentRow);
    } catch { return ""; }
  }

  function getAiCollectionUploads(bvid, video, partLabel, videoTitle) {
    if (!bvid) return;
    // The worker already extracted the public titles. The userscript can
    // run the same filter directly on this archive's page data.
    if (typeof video?.collectionUploads?.currentTitle === "string" && Array.isArray(video.collectionUploads.otherTitles)) {
      return video.collectionUploads;
    }
    const uploads = collectPublicCollectionUploads(video?.ugc_season, bvid);
    if (uploads) return uploads;
    // A SPA switch may leave only the live sidebar. Require a selected
    // upload with a matching owner, and never read a nested .sub as a BV.
    for (const active of document.querySelectorAll(".video-pod__item .simple-base-item.active:is(.head,.normal), .video-pod__item:is(.active,.on)")) {
      const selected = active.closest(".video-pod__item");
      const list = selected?.closest(".video-pod__list");
      if (!list || getVideoPartNodeBvid(selected) !== bvid) continue;
      const label = partLabel(selected);
      if (label === "part") continue;
      const episodes = [];
      for (const row of list.querySelectorAll(".video-pod__item")) {
        if (row.closest(".video-pod__list") !== list) continue;
        const id = getVideoPartNodeBvid(row);
        const heading = row.querySelector(".simple-base-item:is(.head,.normal) .title");
        if (!id || !heading || heading.closest(".video-pod__item") !== row) continue;
        const entry = { bvid: id, title: getVideoPartNodeTitle(heading) };
        // An upload heading can be on either side of the active P.
        if (id === bvid && heading.closest(".simple-base-item.head")) episodes.unshift(entry);
        else if (id !== bvid || (label !== "mixed" && row === selected)) episodes.push(entry);
        if (episodes.length >= 500) break;
      }
      // Keep the other uploads and prefer a real heading over the page title.
      if (label === "mixed" && episodes.length) episodes.push({ bvid, title: videoTitle });
      return collectPublicCollectionUploads({ sections: [{ episodes }] }, bvid);
    }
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

  function getAiSelectedVideo(bvid, requireOwner, partLabel) {
    const selectors = [
      ".video-pod__item .simple-base-item.active:is(.head,.normal)",
      ".video-pod__item:is(.active,.on), .video-pod__item [class*='base-item']:is(.active,.on)",
      ".video-episode-card__info-playing, .video-episode-card__info-title--active",
    ];
    for (const selector of selectors) {
      for (const node of document.querySelectorAll(selector)) {
        const owner = getVideoPartNodeBvid(node.closest(".video-pod__item, [data-bvid]") || node);
        if (owner === null || (requireOwner && !owner) || (owner && owner !== bvid) || !isCurrentVideoLabel(node, bvid)) continue;
        const heading = node.querySelector(".title") || node;
        if (partLabel(heading)) continue;
        const title = getVideoPartNodeTitle(heading);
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
    return [short || result.title];
  }

  function createAiTitles() {
    let active = null;
    let enabled = null;
    let revision = 0;
    let whitelistRevision = 0;
    let settingsReadable = true;
    let whitelistReadable = true;
    let rechecking = false;
    let timer = 0;
    let cached = null;
    let lastSubject = null;
    let playlist = null;
    let boundList = null;
    let videoDecision = null;
    let nonMainStamp = null;
    const recent = new Map();
    const routeWaiters = new Set();

    // A short visit to another P can retire the panel before the next
    // recognition starts. Reattach only the identical public request, never
    // an old candidate object, selection, or write. Keep one entry per step.
    function askUnbound(key, fields, raw, manual, identity = "") {
      const step = fields.playlistMatch ? "preview" : "title";
      const signature = JSON.stringify([key, fields, identity]);
      const previous = recent.get(step);
      if (!manual && previous?.signature === signature) return previous.reply;
      const reply = requestCurrentTitle(fields, raw);
      recent.set(step, { signature, reply });
      return reply;
    }

    function forgetAnalysis() {
      recent.clear();
      playlist = null;
      boundList = null;
      videoDecision = null;
      nonMainStamp = null;
    }

    function reset() {
      window.clearTimeout(timer);
      timer = 0;
      active = null;
    }
    // A whitelist failure can precede both the signature and video metadata.
    // An existing manual mode still leaves chapter matches eligible for retry.
    function awaitingVideoDecision(request) {
      return request.checkingVideo || (request.index && !request.signature && getLongVideoEpisodeModeDecision() == null);
    }
    // Do not accept a pending answer without access checks, or automatically
    // pay again when storage recovers. Keep completed exclusions and leave a
    // retry on the same selection. The old request must lose its identity.
    function suspend() {
      if (active?.pending || active?.preview?.pending) {
        const request = active;
        recent.clear();
        reset();
        const failed = { pending: false, error: "未能核对 AI 设置或白名单，请重试。" };
        if (request.pending) {
          const { key, index, titleStamp } = request;
          active = { key, index, titleStamp, videoError: awaitingVideoDecision(request), ...failed };
        } else {
          active = { ...request, preview: { ...request.preview, ...failed, unchecked: true } };
        }
      }
      render(true);
    }
    // A late focus or storage event can supersede a check while the model's
    // answer is waiting. Wake the previous waiters even if its read hangs.
    // The revisions below still prevent stale reads from publishing state.
    const accessReads = {};
    function trackAccess(kind, task) {
      const entry = {};
      entry.done = new Promise((resolve, reject) => {
        entry.release = resolve;
        task.then(resolve, reject);
      });
      accessReads[kind]?.release();
      accessReads[kind] = entry;
      return entry.done;
    }
    function refreshSettings(checkOnly = false) {
      return trackAccess("settings", readSettings(checkOnly));
    }
    function refreshWhitelist() {
      return trackAccess("list", readWhitelist());
    }
    async function readSettings(checkOnly) {
      const seq = ++revision;
      if (!checkOnly) {
        reset();
        forgetAnalysis();
        enabled = null;
      }
      let next = false;
      try {
        next = await readAiEnabled();
      } catch {
        if (seq !== revision) return;
        settingsReadable = false;
        return suspend();
      }
      if (seq !== revision) return;
      const recovered = !settingsReadable;
      settingsReadable = true;
      if (enabled === (next === true)) {
        if (recovered) {
          render(true);
          sync();
        }
        return;
      }
      if (checkOnly) {
        reset();
        forgetAnalysis();
      }
      enabled = next === true;
      render(true);
      sync();
    }
    async function readWhitelist() {
      const seq = ++whitelistRevision;
      let loadBoundSubject = false;
      let stillAllowed = false;
      // Read the latest value even when a delayed storage event arrives out of order.
      try {
        const raw = await readValueFresh(STORAGE.whitelist, "[]");
        if (seq !== whitelistRevision) return;
        const whitelist = parseList(storedWhitelistText(raw));
        if (whitelistReadable && JSON.stringify(state.whitelist) === JSON.stringify(whitelist)) return;
        // Updating another uploader does not invalidate a decision for this
        // video or justify a second model call. Revocations still retire it.
        stillAllowed = listed() && listed(whitelist);
        // An existing binding on a previously collapsed page has no bundle.
        loadBoundSubject = state.subjectId && !state.subject && !state.routeRefreshPending
          && !shouldRenderFullPanel() && shouldRenderFullPanel(whitelist);
        state.whitelist = whitelist;
        whitelistReadable = true;
      } catch {
        if (seq !== whitelistRevision) return;
        whitelistReadable = false;
        return suspend();
      }
      if (!stillAllowed) {
        forgetAnalysis();
        reset();
      }
      render(true);
      if (loadBoundSubject) loadSubjectBundle().catch(showError);
    }
    // A suspended tab may miss changes. Recheck access without retiring
    // an identical result or issuing a model request on every focus.
    async function reconcileAccess() {
      refreshSettings(true);
      refreshWhitelist();
      let settings, list;
      do {
        ({ settings, list } = accessReads);
        await Promise.all([settings.done, list.done]);
      } while (settings !== accessReads.settings || list !== accessReads.list);
    }
    async function requestCurrentTitle(fields, whitelist) {
      try {
        return await requestAiTitle(fields, whitelist);
      } finally {
        // A tracking rewrite can briefly hide the same selection. Let the
        // page settle before checking access and the caller's live identity.
        // Otherwise a discarded reply can look like a completed decision.
        do {
          if (state.routeRefreshPending) await new Promise(resolve => routeWaiters.add(resolve));
          await reconcileAccess();
        } while (state.routeRefreshPending);
      }
    }
    watchAiSettings(refreshSettings, refreshWhitelist);
    document.addEventListener("visibilitychange", () => sync());
    document.addEventListener("loadedmetadata", () => sync(), true);
    refreshSettings();

    // Official shows and some bound previews also have full panels. Only an
    // explicit whitelist match permits sharing the current video's titles.
    function listed(whitelist = state.whitelist) {
      return isSupportedWatchPage() && isWhitelistedPage(whitelist, true);
    }
    function accessUnavailable() {
      return !settingsReadable || !whitelistReadable;
    }
    function allowed(whitelist) {
      return !accessUnavailable() && listed(whitelist);
    }

    function settled() {
      if (state.routeRefreshPending || state.unconfirmedVideoTitle || state.routeSelectionKey !== getCurrentRouteSelectionKey()) return false;
      if (!isOfficialBangumiPage()) return !isVideoCollectionSelectionAheadOfRoute({ requireArchive: true });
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
      // A late H1 or selected P can replace the initial metadata without
      // changing the URL. Never rank the new rows using the old title.
      return active && active.key === key && active.index === chapterIndex()
        && (!active.titleStamp || active.titleStamp === videoStamp());
    }

    // The browser tab can show a changing unread count. When there is no
    // heading, getPageTitle already supplies document.title as videoTitle.
    function matchSignature({ fields, ...context } = matchInput()) {
      return JSON.stringify([context, { ...fields, pageTitle: undefined }]);
    }

    function matchInput() {
      const fields = collectAiTitleFields();
      if (!state.subjectId) return { fields };
      const timeline = state.longVideoEpisodeGuess?.active || getLongVideoEpisodeModeDecision() === true;
      const ordinal = state.currentEpisodeNumberSource === "ordinal" ? state.currentEpisodeNo : null;
      const inferred = state.standaloneEpisodeInference?.result && getStandaloneEpisodeInferenceResult()?.episodeId;
      const long = /^\/video\/BV/i.test(state.routeSelectionKey)
        && getLongVideoDurationSeconds(getActiveVideoElement()) > LONG_VIDEO_MIN_DURATION_SECONDS;
      return { fields, timeline, ordinal, inferred, long };
    }

    // Keep a model-only exclusion in the same atomic write as the binding.
    // A whole-BV or season alias must never mark its other parts as extras.
    // Use only the public playback identity, never a title or account token.
    function nonMainBindingKey() {
      if (/^\/video\/(?:BV|av)/i.test(state.routeSelectionKey)) {
        const av = /^\/video\/av/i.test(state.routeSelectionKey);
        const part = av ? getCurrentAvEpisodePart(true) : getCurrentVideoPartContext();
        if (!part || (part.partCount > 1 && !part.title)) return "";
        if (!av) return "ai-extra:" + part.bvid + ":p" + part.partNo;
      }
      const key = getCurrentVideoProgressKey();
      return key ? "ai-extra:" + key : "";
    }

    function modelNonMainKey() {
      return nonMainStamp && nonMainStamp === videoStamp() ? nonMainBindingKey() : "";
    }

    // Binding snapshots are replaced on read/write. Index just the saved
    // exclusions once per snapshot, not the entire library on every tick.
    let indexedBindings;
    const savedExtras = new Map();
    function savedNonMain(bindings) {
      if (!state.subjectId || !bindings) return false;
      if (bindings !== indexedBindings) {
        indexedBindings = bindings;
        savedExtras.clear();
        for (const key of Object.keys(bindings)) {
          if (!key.startsWith("ai-extra:")) continue;
          const split = key.indexOf("|");
          if (split < 0 || bindings[key.slice(split + 1)] !== bindings[key]) continue;
          const playback = key.slice(0, split);
          if (!savedExtras.has(playback)) savedExtras.set(playback, new Set());
          savedExtras.get(playback).add(bindings[key]);
        }
      }
      return savedExtras.size > 0 && savedExtras.get(nonMainBindingKey())?.has(state.subjectId);
    }

    // The upload heading may describe the whole season plus its trailers.
    // A confirmed P has its own title. Never classify it from its neighbors.
    function currentPartIsExtra(fields, bindings = state.bindings) {
      if (nonMainStamp && nonMainStamp === videoStamp()) return true;
      if (savedNonMain(bindings)) return true;
      // Playback checks run repeatedly. A live menu row avoids collecting
      // neighboring labels, uploader metadata and series titles on each tick.
      if (!fields && /^\/video\/BV/i.test(state.routeSelectionKey)) {
        const part = getCurrentVideoPartContext();
        if (part?.partCount > 1 && part.title) return isPromotionOrClipTitle(part.title);
      }
      const row = fields || collectAiTitleFields();
      if (row.partNumber > 1 || row.currentPartCount > 1
        || row.collectionUploads?.currentPartCount > 1 || row.nearbyParts?.length) {
        // A missing P label gives no evidence that this is the trailer
        // mentioned in the archive heading or the outer directory.
        return Boolean(row.partTitle && isPromotionOrClipTitle(row.partTitle));
      }
      const official = isOfficialBangumiPage();
      return [row.partTitle, row.selectedVideo, row.episodeLabel, row.videoTitle].some(text => isPromotionOrClipTitle(text, official));
    }

    function isNonMain(bindings) {
      return Boolean((enabled || !settingsReadable) && listed() && settled() && currentPartIsExtra(undefined, bindings));
    }

    function canUsePartTitle(heading) {
      return Boolean(enabled && isPromotionOrClipTitle(heading) && allowed() && settled() && !currentPartIsExtra());
    }

    function sync() {
      if (state.routeRefreshPending) return;
      for (const resume of routeWaiters) resume();
      routeWaiters.clear();
      if (!enabled || rechecking || accessUnavailable()) return;
      const subject = state.subjectId || null;
      if (lastSubject !== subject) {
        lastSubject = subject;
        recent.clear();
        reset();
        cached = null;
      }
      if (!allowed()) {
        forgetAnalysis();
        return reset();
      }
      if (timer || document.hidden) return;
      timer = window.setTimeout(() => {
        timer = 0;
        if (document.hidden) return;
        const key = selection();
        if (key && !state.subjectId && current(key) && active.result && state.nonMainResults?.length) preparePreview();
        if (!key || (current(key) && (!state.subjectId || active.pending || (active.error && !active.signature)))) return;
        const signature = matchSignature();
        if (current(key) && active.signature === signature) return;
        // Let the sidebar and P title settle before sending a single request.
        timer = window.setTimeout(() => {
          timer = 0;
          if (!enabled || document.hidden || state.routeRefreshPending
            || (current(key) && (active.pending || active.signature === signature))) return;
          if (key !== selection() || signature !== matchSignature()) {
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
        const menus = ".video-pod, .multi-p, #multi_page, .bpx-player-ctrl-eplist-episodes-content";
        if (el?.closest?.(menus + ", h1, title, .up-name, .up-info-container, .up-panel-container, .membersinfo-container")) return true;
        // Mounting a prebuilt menu changes its parent, not a descendant.
        // Let sync compare the current row before scheduling another call.
        for (const node of change.addedNodes || []) {
          if (node.nodeType === 1 && (node.matches?.(menus) || (node.firstElementChild && node.querySelector?.(menus)))) return true;
        }
        return false;
      })) sync();
    }

    async function recognize(manual = false) {
      const key = selection();
      const binding = !state.subjectId && state.longVideoBindingPrompt;
      if (!key || document.hidden || binding?.saving || (active?.pending && current(key))) return;
      const request = { key, index: chapterIndex(), pending: true };
      const previous = active;
      active = request;
      try {
        render(true);
        // A different tab may have removed this entry before its notification
        // reached us. Recheck both the persisted list and the live selection.
        const raw = await readValueFresh(STORAGE.whitelist, "[]");
        if (active !== request || binding?.saving) return;
        const whitelist = parseList(storedWhitelistText(raw));
        const permitted = allowed(whitelist);
        if (!permitted || document.hidden || !current()) {
          if (!permitted) {
            state.whitelist = whitelist;
            forgetAnalysis();
          }
          reset();
          render(true);
          return;
        }
        const input = matchInput();
        request.signature = matchSignature(input);
        const { fields } = input;
        if (request.index) {
          await recognizeChapter(request, input, raw, manual);
        } else {
          request.titleStamp = videoStamp(fields);
          const source = playlist && !manual && getAiPlaylistSource();
          const reusable = source && playlist.scope === source.scope && playlist.parts.length <= source.parts.length
            && playlist.parts.every((title, i) => source.parts[i] === title)
            && (aiPlaylistRangeAt(playlist.ranges, source.partNo) || source.partNo > playlist.parts.length
              || (aiPlaylistExtra(source.parts[source.partNo - 1])
                && getLongVideoDurationSeconds(getActiveVideoElement()) <= LONG_VIDEO_MIN_DURATION_SECONDS
                && !getTitleSeasonNumber(fields.partTitle)));
          if (reusable) {
            // Do not carry an episode number or video kind from the last P.
            request.result = { ...playlist.result, episode: null, episodeTitle: null };
            request.reused = true;
            if (!state.nonMainBusy && !state.nonMainKeyword) {
              state.nonMainResults = playlist.results;
              state.nonMainKeyword = keyword();
              state.nonMainSearched = true;
              state.nonMainError = "";
            }
          } else {
            if (manual) forgetAnalysis();
            const result = await askUnbound(key, fields, raw, manual);
            if (binding?.saving) return;
            if (active === request && current()) {
              nonMainStamp = result.kind === "preview" || result.kind === "clip" ? request.titleStamp : null;
            }
            request.result = preserveAiTitleLanguage(result, fields);
            const recovery = getAiEchoRecovery(request.result);
            if (recovery) request.result = { ...request.result, title: recovery.keyword, recovery };
          }
          const result = request.result;
          if (currentPartIsExtra(fields)) {
            request.result = { ...result, episode: null, episodeTitle: null };
          } else if (!reusable && result.episode == null && (result.kind === "main" || result.kind === "unknown")
            && getAiPartEpisodeHint(fields) == null) {
            request.issue = "未识别集数";
          }
        }
      } catch (error) {
        request.error = error?.message || "AI 识别失败，请重试。";
        request.videoError = awaitingVideoDecision(request);
        if (error?.errorKind === "unrecognized-title" && active === request && !request.index && current()) {
          const recovery = getAiTitleRecovery();
          if (recovery) request.result = { title: recovery.keyword, kind: "unknown", recovery };
        }
      } finally {
        // A manual choice can enter the write queue during a title retry.
        // Discard its reply and keep the old error if the save later fails.
        if (binding?.saving && active === request) active = previous;
      }
      if (active !== request) return;
      request.pending = false;
      if (!state.routeRefreshPending && (!current()
        || (request.index && request.signature && request.signature !== matchSignature()))) active = null;
      if (active?.result) preparePreview();
      render(true);
    }

    async function recognizeChapter(request, input, raw, manual) {
      const { fields, timeline, ordinal, inferred, long } = input;
      const index = request.index;
      if (currentPartIsExtra(fields)) return;
      if (longVideoKind(state.subjectId) === "commentary") {
        request.fixed = true;
        return;
      }
      // A temporary AI timeline can still be on screen after an account
      // switch. Its ordinal is no longer independent evidence for this user.
      const needsDecision = long && getLongVideoEpisodeModeDecision() == null;
      const expiredTimeline = needsDecision && state.longVideoEpisodeGuess?.active;
      if (inferred || (!expiredTimeline && (timeline || ordinal != null))) {
        request.fixed = true;
        return;
      }
      if (needsDecision) {
        const id = state.subjectId;
        if (!hasVideoDecision(id) || manual) {
          const stamp = videoStamp();
          // A manual choice made while the model was answering wins.
          const acceptDecision = () => {
            if (active !== request || !current() || stamp !== videoStamp()) return false;
            if (getLongVideoEpisodeModeDecision() == null) return true;
            // The user chose a mode while we waited. Keep local episode
            // matching available even if this reply failed or arrived late.
            request.fixed = true;
            return false;
          };
          const duration = getLongVideoDurationSeconds(getActiveVideoElement());
          const playlistMatch = {
            candidates: aiPlaylistCandidates([state.subject]), parts: [], firstPart: 1, includeEpisodeSpan: true,
            partCount: fields.currentPartCount || getCurrentVideoPartContext()?.partCount || fields.partNumber || 1,
            videoDurationSeconds: duration,
          };
          request.checkingVideo = true;
          try {
            const reply = await requestCurrentTitle({ ...fields, playlistMatch }, raw);
            if (!acceptDecision()) return;
            const prompt = state.longVideoBindingPrompt;
            if (prompt?.saving && prompt.mode === "identify" && prompt.subjectId === id) {
              // Keep the previous retry available if the queued save fails.
              if (!videoDecision?.error) return;
            } else rememberVideoDecision(stamp, id, reply);
          } catch (error) {
            if (!acceptDecision()) return;
            rememberVideoFailure(stamp, id, error);
          } finally {
            request.checkingVideo = false;
          }
        }
        // Late sidebar metadata may change the request signature. Keep
        // the retry button without resubmitting a paid classification.
        if (videoDecision.error) {
          request.videoError = true;
          request.error = videoDecision.error;
          return;
        }
        if (["multi", "commentary", "movie", "unverified"].includes(longVideoKind(id))) {
          request.fixed = true;
          return;
        }
      }
      // Late player metadata must not invalidate an in-flight or completed match.
      const duration = Math.round(getLongVideoDurationSeconds(getActiveVideoElement())) || null;
      const decision = matchAiChapter(index, fields, getAiPartEpisodeHint(fields, true), duration, isOfficialBangumiPage());
      request.chapter = decision.chapter;
      const candidates = decision.candidates;
      request.issue = candidates ? "未识别集数" : decision.issue;
      // Late subtitles can improve the local answer without another paid request.
      if (!candidates) return;
      const source = !long && fields.nearbyParts?.length && index.rows.length <= 24 && getAiPlaylistSource();
      if (source) return matchBoundList(request, fields, raw, source, duration, manual);
      // A late sidebar can change local matching without changing the
      // episode. Reuse only the same choice on the exact same chapter rows.
      const signature = JSON.stringify([request.key, fields.videoTitle, fields.partTitle,
        fields.episodeLabel, fields.selectedVideo]);
      const previous = recent.get("chapter");
      if (!manual && previous?.signature === signature) {
        if (previous.index !== index || previous.rows.length !== candidates.length
          || previous.rows.some((row, i) => row !== candidates[i])) return;
        const { choice } = await previous.reply;
        if (choice != null) request.chapter = candidates[choice - 1];
        return;
      }
      const chapterMatch = {
        subjectTitle: index.title, chapterCount: index.rows.length, videoDurationSeconds: duration,
        candidates: candidates.map(({ id, ...row }) => row),
      };
      const reply = requestCurrentTitle({ ...fields, chapterMatch }, raw);
      recent.set("chapter", { signature, index, rows: candidates, reply });
      const { choice } = await reply;
      if (choice != null) request.chapter = candidates[choice - 1];
    }

    // When a bound series fits in the existing chapter budget, send its
    // ambiguous menu only once. These hints can highlight but never bind.
    async function matchBoundList(request, fields, raw, source, duration, manual) {
      const index = request.index;
      const subject = state.subject;
      const signature = JSON.stringify([source.scope, subject.id, index.rows]);
      const previous = !manual && boundList?.signature === signature && boundList.parts.length <= source.parts.length
        && boundList.parts.every((title, i) => title === source.parts[i]) ? boundList : null;
      const oldLength = previous?.parts.length || 0;
      let ranges = previous?.ranges || [];
      if (source.parts.length !== oldLength) {
        const firstPart = Math.max(1, oldLength - 1);
        const playlistMatch = {
          candidates: aiPlaylistCandidates([{ ...subject, eps: index.rows.length }]),
          chapters: index.rows.map(({ id, ...chapter }) => chapter),
          parts: source.parts.slice(firstPart - 1), firstPart, partCount: source.parts.length, videoDurationSeconds: duration,
        };
        const reply = await requestCurrentTitle({ ...fields, playlistMatch }, raw);
        if (active !== request || !current() || JSON.stringify(getAiPlaylistSource()) !== JSON.stringify(source)) return;
        const merged = mergeAiPlaylistTail(ranges, reply.ranges, oldLength);
        if (!merged || !validateAiPlaylistLabels(source.parts, merged, [subject])
          || !aiPlaylistNumbersAgree(source.parts, merged, index.rows)) return;
        ranges = merged;
        boundList = { signature, parts: source.parts, ranges };
      }
      const row = aiPlaylistRangeAt(ranges, source.partNo);
      if (row) request.chapter = index.rows[row.episode - 1 + Math.floor((source.partNo - row.first) / row.segments)];
    }

    // Keep decisions local to the active account, route, title and choice.
    // This stamp deliberately excludes the binding itself, which changes
    // between clicking a candidate and loading its chapter list.
    function videoStamp(fields) {
      if (isOfficialBangumiPage()) {
        const episode = getCurrentVideoProgressKey();
        // The EP link can settle before its real title and playing row.
        // A trailer verdict must not outlive a corrected main-episode label.
        const row = fields || collectAiTitleFields({ forStamp: true });
        const extra = [row.videoTitle, row.selectedVideo, row.episodeLabel].some(text => isPromotionOrClipTitle(text, true));
        // Grid/list switches and a repeated episode number are not new
        // titles. Bound chapter matching still sees the full labels.
        const compact = text => String(text || "").normalize("NFKC").replace(/\s+/g, "");
        const series = compact(row.seriesTitle);
        const heading = compact(row.videoTitle || row.seriesTitle).replace(/_哔哩哔哩_bilibili$/i, "");
        const caption = heading.replace(/^\(\d+\+?\)/, "");
        const stem = series && caption.startsWith(series) ? caption : heading;
        const name = stem.replace(/^(.+)第\d+(?:\.\d+)?[话話集]$/, "$1");
        // The H1 can be just a subtitle. A corrected series then identifies
        // a new work, while a duplicate of the heading adds no information.
        const repeated = name === series || (name.startsWith(series) && /^第\d+(?:\.\d+)?[话話集]/.test(name.slice(series.length)));
        return JSON.stringify([state.accountVersion, state.routeSelectionKey, episode, name, repeated ? "" : series, extra]);
      }
      const av = /^\/video\/av/i.test(state.routeSelectionKey);
      const part = av ? getCurrentAvEpisodePart(true) : getCurrentVideoPartContext();
      const partNo = part?.partNo || (av ? getCurrentPartNoFromUrl() : null);
      // Mounting a sidebar that repeats the preloaded title must not
      // discard the existing verdict or release the automatic default.
      const title = part?.title || (part?.partCount > 1 ? getAiPagePartTitle(part.bvid, part.partNo, undefined, true) : "");
      return JSON.stringify([state.accountVersion, state.routeSelectionKey, getPageTitle(true), partNo, title]);
    }

    function rememberVideoDecision(stamp, id, reply, position = null) {
      // A rejected or inconclusive answer must not count as "AI off" and
      // silently save the automatic multi-episode default.
      const kind = reply.choice != null || reply.videoKind === "commentary" ? reply.videoKind : null;
      videoDecision = { stamp, id, kind: kind ?? "unverified", span: kind === "multi" ? reply.episodeSpan ?? null : null,
        position: kind === "single" ? position : null };
    }

    function rememberVideoFailure(stamp, id, error) {
      videoDecision = { stamp, id, kind: error?.errorKind === "invalid-video" ? "unverified" : "unavailable",
        error: error?.message || "AI 识别失败，请重试。" };
    }

    function hasVideoDecision(id) {
      return videoDecision != null && (videoDecision.id === id || videoDecision.kind === "commentary")
        && videoDecision.stamp === videoStamp();
    }

    // A user-confirmed playlist already identifies one chapter per row.
    // Validate the live P labels and saved binding again after a reload.
    function confirmedSingle(id) {
      if (!id || id !== state.subjectId || !state.collectionMappings || state.currentEpisodeNumberSource !== "ordinal"
        || !Number.isSafeInteger(state.currentEpisodeNo) || state.currentEpisodeNo < 1) return null;
      const context = getCurrentCollectionPartContext();
      if (context?.seasonKey !== "playlist" || context.segmentCount !== 1) return null;
      const rule = getCollectionMappingRule(context);
      return rule?.subjectId === id && getCollectionMappedEpisodeNo(context, rule) === state.currentEpisodeNo
        ? state.currentEpisodeNo : null;
    }

    function longVideoKind(id) {
      if ((settingsReadable && enabled === false) || !listed() || !settled()) return null;
      if (accessUnavailable()) {
        return videoDecision?.kind === "commentary" && hasVideoDecision(id) ? "commentary" : "unavailable";
      }
      if (!enabled) return null;
      // Even if the first pass failed, the user can still bind a local
      // search result. Do not silently make that a compilation decision.
      if (!state.subjectId && current() && ((active.error && !active.result) || active.preview?.unchecked)) return "unavailable";
      // A failed preview has no selected candidate. Require confirmation
      // for this part, but allow a new match once the subject is bound.
      if (videoDecision?.kind && videoDecision.stamp === videoStamp()) {
        if (videoDecision.kind === "commentary" || videoDecision.id === id
          || (videoDecision.kind === "unavailable" && videoDecision.id == null)) return videoDecision.kind;
        return "unverified";
      }
      // A single result can enter binding before the player duration is
      // known. Its first ranking may be due or pending when the wait ends.
      if (!state.subjectId && active?.result && current()) {
        const item = active.preview;
        if (item?.error) return "unavailable";
        if (item?.stale || item?.pending || (!item && previewInput()?.long)) return "unverified";
      }
      if (confirmedSingle(id) != null) return "single";
      // A failed whitelist read can precede the request signature and
      // even the duration. Leave the mode up to the user in that case.
      return active?.error && !active.signature && current() ? "unavailable" : null;
    }

    function longVideoSingle(id) {
      if (longVideoKind(id) !== "single") return null;
      return (hasVideoDecision(id) ? videoDecision.position : null) ?? confirmedSingle(id);
    }

    function longVideoSpan(id) {
      return videoDecision?.span && longVideoKind(id) === "multi" ? videoDecision.span : null;
    }

    function longVideoPending(id) {
      // Visibility defers paid recognition, never authorizes saving the
      // automatic multi-episode default. Wait for the settings read too.
      if (enabled === false || !id || state.subjectId !== id || !/^\/video\/BV/i.test(state.routeSelectionKey)
        || !allowed() || !settled()) return false;
      if (enabled === null) return true;
      if (currentPartIsExtra() || hasVideoDecision(id)
        || (state.standaloneEpisodeInference?.result && getStandaloneEpisodeInferenceResult()?.episodeId)
        || (state.currentEpisodeNumberSource === "ordinal" && state.currentEpisodeNo != null
          && !state.longVideoEpisodeGuess?.active)) return false;
      // A short-video match may have finished before metadata revealed the
      // duration. Give the new selection its own long-video decision.
      return !current() || active.pending || Boolean(active.signature && active.signature !== matchSignature());
    }

    function previewIdentity(results, candidates = aiPlaylistCandidates(results)) {
      return JSON.stringify([results.map(row => row.id), candidates]);
    }

    function preview() {
      const item = active?.preview;
      if (!item || item.stale || !current() || state.nonMainResults !== item.results || state.nonMainKeyword !== keyword()) return null;
      if (item.source && JSON.stringify(getAiPlaylistSource()) !== item.snapshot) return null;
      if (item.identity !== previewIdentity(item.results)) return null;
      return item;
    }

    // A repeated search can leave just one candidate. Offer a retry only
    // when the current selection still needs a ranking or a video decision.
    function previewInput() {
      const results = state.nonMainResults;
      if (!active?.result || !current() || state.subjectId || state.nonMainKeyword !== keyword()
        || !results?.length || results.length > 8 || new Set(results.map(row => row.id)).size !== results.length) return null;
      const subjectOnly = currentPartIsExtra();
      const source = subjectOnly ? null : getAiPlaylistSource();
      const video = /^\/video\/BV/i.test(state.routeSelectionKey);
      // Use the same duration as binding. Rounding a 7200.25-second
      // player here would omit the span while binding treats it as long.
      const duration = video ? getLongVideoDurationSeconds(getActiveVideoElement()) || null : null;
      const long = duration > LONG_VIDEO_MIN_DURATION_SECONDS;
      const recovery = active.result.recovery;
      if (!source && results.length === 1 && (subjectOnly || !long) && !recovery) return null;
      return { results, subjectOnly, source, video, duration, long, recovery };
    }

    // Never reuse an obsolete recommendation or mapping in the retry.
    function previewStatus() {
      const item = active?.preview;
      if (!item || item.pending || (!item.stale && !item.error && !item.issue)) return preview();
      if (item.keyword !== state.nonMainKeyword || !previewInput()) return null;
      return preview() || { error: item.error || "将按当前分 P 标题和候选重新核对。", changed: !item.error };
    }

    // A chapter match for a bound subject only affects the highlight.
    // A stale request must never block the next selection's controls.
    function bindingPending() {
      if (state.subjectId) return false;
      return active?.pending ? Boolean(current()) : Boolean(active?.preview?.pending && preview());
    }

    // Use the same search response for ranking and mapping. The model sees
    // only public labels; candidate positions resolve against this snapshot.
    async function preparePreview(manual = false) {
      const request = active;
      const binding = state.longVideoBindingPrompt;
      if (document.hidden || binding?.saving) return;
      const input = previewInput();
      if (!input) return;
      const { subjectOnly, source, video, duration, long, recovery } = input;
      let results = input.results;
      const snapshot = JSON.stringify(source);
      const before = request.preview;
      // A failed call stays manual even if the complete sidebar appears.
      // Keep a retry across reorders, but let new rows improve an otherwise
      // valid, incomplete answer.
      if (!manual && before && before.keyword === state.nonMainKeyword
        && (before.error || ((before.stale || before.issue) && before.snapshot === snapshot))) return;
      if (recovery && before && !manual && !before.ranges) return;
      if (before?.results === results && (before.pending || (!manual && before.snapshot === snapshot))) return;
      // Sidebar edits can fire repeatedly without a selection change.
      // Only a completed menu or an appended tail warrants another call.
      if (!manual && (state.searchResults?.length || (before?.source && (!source
        || before.source.scope !== source.scope || before.source.parts.length >= source.parts.length
        || !before.source.parts.every((title, i) => title === source.parts[i]))))) return;
      let candidates = aiPlaylistCandidates(results);
      let identity = previewIdentity(results, candidates);
      const item = { results, source, snapshot, identity, keyword: state.nonMainKeyword, pending: true };
      request.preview = item;
      // The duration wait can open a new prompt during the request.
      const saving = () => binding?.saving || state.longVideoBindingPrompt?.saving;
      const live = () => !saving() && active === request && preview() === item;
      const stamp = video && videoStamp();
      // Commit expanded candidates only after the recommendation passed its
      // checks. A subject-only response has no episode data to validate.
      const recommend = choice => {
        if (results !== item.results) {
          state.nonMainResults = item.results = results;
          item.identity = identity;
        }
        if (choice) item.preferred = results[choice - 1];
        if (recovery && item.preferred) {
          item.correctedTitle = item.preferred.name_cn || (/\p{Script=Han}/u.test(recovery.keyword) ? recovery.keyword : item.preferred.name);
        }
      };
      try {
        const fields = collectAiTitleFields();
        const parts = source?.parts || [];
        const previous = !manual && source && (request.reused || before?.ranges) && playlist?.scope === source.scope && playlist.identity === identity
          && playlist.parts.length <= parts.length && playlist.parts.every((title, i) => title === parts[i]) ? playlist : null;
        const oldLength = previous?.parts.length || 0;
        const playing = source?.partNo || fields.partNumber || 1;
        const matched = previous && aiPlaylistRangeAt(previous.ranges, playing);
        let ranges = previous?.ranges || [];
        let choice = matched?.choice || null;
        let videoKind = null;
        if (!previous || parts.length !== oldLength || long || (!matched && !aiPlaylistExtra(parts[playing - 1]))) {
          // A late sidebar update can start a second pass without a panel render.
          render(true);
          const raw = await readValueFresh(STORAGE.whitelist, "[]");
          if (!live()) {
            item.stale = true;
            return;
          }
          const list = parseList(storedWhitelistText(raw));
          if (!allowed(list)) {
            state.whitelist = list;
            forgetAnalysis();
            reset();
            render(true);
            return;
          }
          if (document.hidden) {
            request.preview = null;
            return;
          }
          const partCount = parts.length || fields.currentPartCount || (video && getCurrentVideoPartContext()?.partCount) || playing;
          if (!previous && (recovery || (source && results.length === 8))) {
            const canExpand = () => !document.hidden && live() && (!video || stamp === videoStamp());
            const pool = recovery ? await expandAiTitleCandidates(results, recovery, partCount, canExpand)
              : await supplementAiPlaylistSeasons(results, keyword(), source, canExpand);
            if (!live() || (video && stamp !== videoStamp())) {
              item.stale = true;
              return;
            }
            if (document.hidden) {
              request.preview = null;
              return;
            }
            if (pool !== results) {
              results = pool;
              candidates = aiPlaylistCandidates(results);
              identity = previewIdentity(results, candidates);
            }
          }
          const mapParts = parts.length !== oldLength && !parts.every(aiPlaylistExtra);
          const firstPart = mapParts && oldLength ? Math.max(1, oldLength - 1) : 1;
          const playlistMatch = {
            ...(recovery ? { recovery } : {}),
            ...(subjectOnly ? { subjectOnly: true } : long || (video && !duration) ? { includeEpisodeSpan: true } : {}),
            candidates, parts: mapParts ? parts.slice(firstPart - 1) : [],
            firstPart, partCount, videoDurationSeconds: duration,
          };
          const reply = await askUnbound(request.key, { ...fields, playlistMatch }, raw, manual, identity);
          if (!live() || (video && stamp !== videoStamp())) {
            item.stale = true;
            return;
          }
          choice = reply.choice;
          if (subjectOnly) {
            if (recovery && !aiRecoveryChoiceAllowed(results[choice - 1], recovery)) {
              item.error = "未识别番名，候选与当前季号不符或证据不足。";
              return;
            }
            return recommend(choice);
          }
          videoKind = reply.videoKind;
          // Every ranking includes videoKind. The player can later correct
          // a short preloaded duration without changing this selection.
          if (stamp) rememberVideoDecision(stamp, null, { choice: null, videoKind });
          // Drop an ambiguous standalone entry as a whole, preserving
          // absolute P positions. Never compact or renumber a mixed row.
          const proposed = reply.ranges.filter(row => {
            if (!aiPlaylistMedia(parts[row.first - 1])) return true;
            if (!parts.slice(row.first - 1, row.last).every(title => aiPlaylistMedia(title))) return true;
            return validateAiPlaylistLabels(parts, [row], results);
          });
          if (aiPlaylistRangeAt(reply.ranges, playing) && !aiPlaylistRangeAt(proposed, playing)) choice = null;
          if (recovery && (!aiRecoveryChoiceAllowed(results[choice - 1], recovery)
            || proposed.some(row => !aiRecoveryChoiceAllowed(results[row.choice - 1],
              { season: getTitleSeasonNumber(parts[row.first - 1]) || recovery.season })))) {
            item.error = "未识别番名，候选与当前季号不符或证据不足。";
            return;
          }
          ranges = mergeAiPlaylistTail(ranges, proposed, oldLength);
          if (!ranges || !validateAiPlaylistLabels(parts, ranges, results)) {
            item.issue = "未识别分篇";
            return;
          }
          const currentRow = aiPlaylistRangeAt(ranges, playing);
          if (currentRow && (["multi", "commentary"].includes(videoKind)
            || (videoKind === "movie" && (aiPlaylistMedia(parts[playing - 1]) !== "movie" || currentRow.first !== currentRow.last))
            || (choice && currentRow.choice !== choice))) {
            item.issue = "未识别分篇";
            return;
          }
          if (stamp) {
            const position = currentRow?.segments === 1 && currentRow.choice === choice
              ? currentRow.episode + playing - currentRow.first : null;
            rememberVideoDecision(stamp, choice ? results[choice - 1].id : null, { ...reply, choice }, position);
          }
        }
        const row = aiPlaylistRangeAt(ranges, playing);
        recommend(choice);
        if (ranges.length) {
          item.ranges = ranges;
          if (live()) playlist = { ...source, result: request.result, results, identity, ranges };
        }
        if (!row && source && !aiPlaylistExtra(parts[playing - 1]) && !["multi", "commentary", "movie"].includes(videoKind)) {
          item.issue = "未识别集数";
        } else if (!source && !["multi", "commentary", "movie"].includes(videoKind)) item.issue = request.issue;
      } catch (error) {
        if (stamp && !subjectOnly && (long || !duration) && live() && stamp === videoStamp()) {
          rememberVideoFailure(stamp, null, error);
        }
        item.error = error?.message || "AI 识别失败，请重试。";
      } finally {
        item.pending = false;
        if (active === request && request.preview === item) {
          if (saving()) request.preview = before;
          render(true);
        }
      }
    }

    // undefined selects the legacy rules. An empty string deliberately holds
    // the local search until AI settles, including while reading the switch.
    function keyword(key = selection()) {
      if (state.subjectId) return undefined;
      if (key === null) return undefined;
      if (!key) return "";
      if (!current(key)) return "";
      if (active.result) return aiSearchTerms(active.result)[0];
      return active.error ? undefined : "";
    }

    function episodeId() {
      if (!state.subjectId) return undefined;
      const key = selection();
      if (key === null) return undefined;
      if (!current(key) || currentPartIsExtra()) return null;
      if (active.pending) return active.checkingVideo && getLongVideoEpisodeModeDecision() === false ? undefined : null;
      if (active.error || active.fixed) return undefined;
      return active.chapter?.id ?? null;
    }

    function inputKeyword() {
      // Numeric titles still get literal preview searches. Never prefill a
      // binding command that Enter would execute without a user edit.
      const term = preview()?.correctedTitle || keyword();
      return term && parseBangumiSubjectId(term) ? "" : term;
    }

    function issueMarkup(label, detail, retryable = true) {
      const text = retryable
        ? `<button type="button" data-action="ai-recognize" title="${escapeHtml(detail)}点击重试，可能产生费用。" aria-label="${escapeHtml(label)}，点击重试">${escapeHtml(label)} <span aria-hidden="true">↻</span></button>`
        : escapeHtml(label);
      return `<span class="biligumi-foot-issue" role="status">${text}</span>`;
    }

    function footer() {
      const prompt = state.longVideoBindingPrompt;
      if (prompt?.phase === "prompt" && !prompt.saving && accessUnavailable() && longVideoKind(prompt.subjectId) === "unavailable") {
        return issueMarkup("AI 状态未确认", "将先核对 AI 设置和白名单。");
      }
      const key = selection();
      if (!key || !active) return "";
      if (!current(key)) {
        active = null;
        return "";
      }
      if (active.pending || active.chapter || active.fixed || state.longVideoBindingPrompt?.saving
        || (active.videoError && getLongVideoEpisodeModeDecision() != null)) return "";
      const analysis = previewStatus();
      const { error, issue } = analysis || active;
      if (!error && !issue) return "";
      const label = analysis?.changed ? "候选或分 P 已更新" : !error ? issue : error.includes("超时") ? "AI 超时"
        : error.includes("未识别番名") ? "未识别番名"
        : error.includes("授权") ? "AI 未授权" : "AI 识别失败";
      const retryable = error || issue === "未识别集数" || issue === "未识别分篇";
      const detail = analysis ? `${error || "无法确定分 P 和章节的对应关系。"}可自行选择候选并核对绑定。`
        : active.videoError || !active.signature ? error : error ? `${error} 已使用本地识别规则。`
        : state.subjectId ? "未能确定对应的 Bangumi 章节。" : "已识别番名，未能确定当前集数。";
      return issueMarkup(label, detail, retryable);
    }

    async function retry() {
      const prompt = state.longVideoBindingPrompt;
      if (prompt?.saving || rechecking) return;
      if (accessUnavailable() || (active?.error && !active.signature && current())) {
        const stamp = videoStamp();
        const subject = state.subjectId;
        rechecking = true;
        try {
          await reconcileAccess();
        } finally {
          rechecking = false;
        }
        // A manual choice may have finished during the two storage reads.
        if (!enabled || !allowed() || stamp !== videoStamp() || subject !== state.subjectId
          || prompt !== state.longVideoBindingPrompt || prompt?.saving) return sync();
        if (current() && !active.error && !previewStatus()?.error) return sync();
      }
      const item = previewStatus();
      if (!item && active?.error && !state.subjectId && current() && state.nonMainResults?.length) {
        const recovery = getAiTitleRecovery();
        if (recovery?.season && recovery.keyword === state.nonMainKeyword) {
          active.result = { title: recovery.keyword, kind: "unknown", recovery };
          return preparePreview(true);
        }
      }
      if (!item) return recognize(true);
      if (item.error || item.issue) {
        preparePreview(true);
      }
    }
    return { footer, inputKeyword, retry, sync, observe, keyword, episodeId, refreshSettings, reconcileAccess, accessUnavailable,
      preparePreview, preview, bindingPending, isNonMain, modelNonMainKey,
      canUsePartTitle, longVideoKind, longVideoSpan, longVideoSingle, longVideoPending };
  }
