  function isWhitelistedOwner() {
    if (!state.whitelist.length) return false;
    const owner = getPageOwnerInfo();
    const candidates = [owner.mid, owner.uid, owner.name, owner.username]
      .map(normalizeWhitelistToken)
      .filter(Boolean);
    return state.whitelist.some((entry) => matchesWhitelistEntry(entry, owner, candidates));
  }

  function getWhitelistCandidates(owner = getPageOwnerInfo()) {
    return [
      state.pageKey,
      location.pathname,
      location.href,
      owner.mid,
      sanitizeWhitelistToken(owner.name),
      sanitizeWhitelistToken(owner.username),
      owner.uid,
      getBvIdFromUrl(),
    ]
      .map((value) => String(value || "").trim())
      .filter(Boolean)
      .filter((value, index, list) => list.indexOf(value) === index);
  }

  function getPreferredWhitelistCandidate() {
    const owner = getPageOwnerInfo();
    const name = sanitizeWhitelistToken(owner.name);
    return sanitizeWhitelistToken(owner.mid || owner.uid)
      || (!/^\d+$/.test(normalizeWhitelistToken(name)) && name)
      || sanitizeWhitelistToken(getStableBiliSubjectKey())
      || sanitizeWhitelistToken(getCurrentRouteKey());
  }

  function getAutoWatchScopeKey() {
    return normalizeWhitelistToken(getPreferredWhitelistCandidate())
      || normalizeWhitelistToken(getStableBiliSubjectKey())
      || normalizeWhitelistToken(getCurrentRouteKey())
      || "default";
  }

  function getAutoWatchScopeLabel() {
    const preferred = getPreferredWhitelistCandidate();
    if (preferred) return getDisplayNameForWhitelistCandidate(preferred);
    return getStableBiliSubjectKey() || getCurrentRouteKey() || "默认";
  }

  function getAutoWatchThreshold() {
    return normalizeAutoWatchThreshold(state.autoWatchThresholds[getAutoWatchScopeKey()]);
  }

  function setAutoWatchThreshold(value, target = state, scopeKey = getAutoWatchScopeKey()) {
    target.autoWatchThresholds = {
      ...(target.autoWatchThresholds || {}),
      [scopeKey]: normalizeAutoWatchThreshold(value),
    };
  }

  function normalizeAutoWatchThreshold(value) {
    const raw = Number(value);
    if (!Number.isFinite(raw)) return DEFAULT_AUTO_WATCH_THRESHOLD;
    return Math.max(10, Math.min(100, Math.round(raw / 10) * 10));
  }

  function getOpedSkipConfig(subjectId = state.subjectId) {
    const key = String(Number(subjectId) || "");
    const raw = key && state.opedSkips && typeof state.opedSkips === "object" ? state.opedSkips[key] : null;
    const defaults = state.opedSkips && typeof state.opedSkips === "object" ? state.opedSkips.default : null;
    return {
      enabled: raw && Object.prototype.hasOwnProperty.call(raw, "enabled")
        ? Boolean(raw.enabled)
        : (defaults && Object.prototype.hasOwnProperty.call(defaults, "enabled") ? Boolean(defaults.enabled) : true),
      seconds: raw && Object.prototype.hasOwnProperty.call(raw, "seconds")
        ? normalizeOpedSkipSeconds(raw.seconds)
        : getGlobalOpedSkipSeconds(),
    };
  }

  function getGlobalOpedSkipSeconds() {
    return normalizeOpedSkipSeconds(state.opedSkipSeconds);
  }

  function hasOpedSkipSecondsOverride(subjectId = state.subjectId) {
    const key = String(Number(subjectId) || "");
    const raw = key && state.opedSkips && typeof state.opedSkips === "object" ? state.opedSkips[key] : null;
    return Boolean(raw && Object.prototype.hasOwnProperty.call(raw, "seconds"));
  }

  function setOpedSkipEnabled(enabled, subjectId = state.subjectId, target = state) {
    const key = String(Number(subjectId) || "default");
    const existing = target.opedSkips && typeof target.opedSkips === "object" ? target.opedSkips[key] : null;
    target.opedSkips = {
      ...(target.opedSkips && typeof target.opedSkips === "object" ? target.opedSkips : {}),
      [key]: {
        ...(existing && typeof existing === "object" ? existing : {}),
        enabled: Boolean(enabled),
      },
    };
  }

  function clearOpedSkipSecondsOverride(subjectId = state.subjectId, target = state) {
    const key = String(Number(subjectId) || "");
    if (!key) return;
    const existing = target.opedSkips && typeof target.opedSkips === "object" ? target.opedSkips[key] : null;
    if (!existing || typeof existing !== "object" || !Object.prototype.hasOwnProperty.call(existing, "seconds")) return;
    const next = { ...existing };
    delete next.seconds;
    target.opedSkips = {
      ...(target.opedSkips && typeof target.opedSkips === "object" ? target.opedSkips : {}),
      [key]: next,
    };
  }

  function normalizeOpedSkipSeconds(value) {
    const raw = Number(value);
    if (!Number.isFinite(raw)) return DEFAULT_OPED_SKIP_SECONDS;
    return Math.max(1, Math.min(600, Math.round(raw)));
  }

  // @platform hotkey-input.js

  function getWhitelistHint() {
    const preferred = getPreferredWhitelistCandidate();
    const label = getDisplayNameForWhitelistCandidate(preferred);
    return preferred
      ? `当前页面标识：${label}。可直接搜索；点 + 仍可加入白名单显示完整面板。`
      : "可直接搜索；点齿轮仍可管理白名单。";
  }

  function getDisplayNameForWhitelistCandidate(candidate) {
    const token = String(candidate || "").trim();
    if (!token) return "";
    const owner = getPageOwnerInfo();
    const name = cleanOwnerName(owner.name || owner.username || getOfficialBangumiWhitelistLabel() || getWhitelistLabel(token));
    return name && name !== token ? `${name}（${token}）` : token;
  }

  function updateCurrentWhitelistLabel(preferredToken = "") {
    if (!state.whitelist.length) return;
    const owner = getPageOwnerInfo();
    const label = cleanOwnerName(owner.name || owner.username || getOfficialBangumiWhitelistLabel());
    if (!label) return;
    const ownerTokens = [owner.mid, owner.uid, preferredToken, getStableBiliSubjectKey(), getCurrentRouteKey()]
      .map((value) => String(value || "").trim())
      .filter(Boolean);
    if (!ownerTokens.length) return;
    const tokens = new Set(ownerTokens.map(normalizeWhitelistToken));
    const updates = state.whitelist.filter(entry => tokens.has(normalizeWhitelistToken(entry))
      && state.whitelistLabels[entry] !== label);
    if (!updates.length) return;
    const context = captureRouteContext();
    const key = JSON.stringify([context.href, context.routeSeq, updates, label]);
    if (updateCurrentWhitelistLabel.pending === key) return;
    updateCurrentWhitelistLabel.pending = key;
    return withBindingsLock(async () => {
      const { text, labels } = await readWhitelistForUpdate();
      if (!isRouteContextCurrent(context) || updateCurrentWhitelistLabel.pending !== key) return;
      const items = parseList(text);
      const changed = updates.filter(entry => items.includes(entry) && labels[entry] !== label);
      for (const entry of changed) labels[entry] = label;
      if (changed.length) await writeJsonValueAsync(STORAGE.whitelistLabels, labels);
      state.whitelist = items;
      state.whitelistLabels = labels;
    }).catch(() => {
      // Rendering must still work when optional labels cannot be refreshed.
    }).finally(() => {
      if (updateCurrentWhitelistLabel.pending === key) updateCurrentWhitelistLabel.pending = "";
    });
  }

  function getOfficialBangumiWhitelistLabel() {
    if (!isOfficialBangumiPage()) return "";
    return cleanTitle(getSeriesTitle() || getPageTitle() || document.title);
  }

  function getWhitelistLabel(item) {
    const direct = state.whitelistLabels[item];
    if (direct) return direct;
    const normalized = normalizeWhitelistToken(item);
    const matchedKey = Object.keys(state.whitelistLabels || {}).find((key) => normalizeWhitelistToken(key) === normalized);
    return matchedKey ? state.whitelistLabels[matchedKey] : "";
  }

  function getBilibiliSpaceUrlForWhitelistItem(item) {
    const token = stripWhitelistComment(item);
    const directMatch = token.match(/(?:space\.bilibili\.com\/|\/space\/)(\d+)/i);
    const mid = directMatch ? directMatch[1] : (/^\d{2,20}$/.test(token) ? token : "");
    return mid ? `https://space.bilibili.com/${mid}` : "";
  }

  function pruneWhitelistLabels(labels, whitelist) {
    const valid = new Set(whitelist.map((item) => normalizeWhitelistToken(item)).filter(Boolean));
    return Object.fromEntries(Object.entries(labels || {})
      .filter(([key, value]) => valid.has(normalizeWhitelistToken(key)) && String(value || "").trim())
      .map(([key, value]) => [stripWhitelistComment(key), cleanOwnerName(value)]));
  }

  function matchesVideoAid(aid, initial, video) {
    return (video.aid != null || initial.aid != null)
      && [video.aid, initial.aid].every(id => id == null || ((typeof id === "string" || Number.isSafeInteger(id))
        && /^(?:av)?0*([1-9]\d*)$/i.exec(String(id))?.[1] === aid))
      && (!video.bvid || !initial.bvid || String(initial.bvid).toUpperCase() === String(video.bvid).toUpperCase());
  }

  function getPageOwnerInfo() {
    const initial = getPageInitialState();
    const videoData = initial.videoData || initial.videoInfo || {};
    const currentBvidMatch = location.pathname.match(/\/video\/(BV[\w]+)/i);
    const currentBvid = currentBvidMatch ? currentBvidMatch[1].toUpperCase() : "";
    const currentAid = /^\/video\/av0*([1-9]\d*)(?:\/|$)/i.exec(location.pathname)?.[1];
    const initialBvid = String(videoData.bvid || initial.bvid || "").toUpperCase();
    // An AV route can still expose the previous BV and uploader without
    // any aid. Only a verified snapshot may supply that archive's owner.
    const aidMatches = currentAid && matchesVideoAid(currentAid, initial, videoData);
    const initialMatchesPage = currentAid ? aidMatches : !currentBvid || initialBvid === currentBvid;
    const owner = initialMatchesPage ? getInitialOwnerInfo(initial, videoData) : {};
    const mid = String(owner.mid || owner.uid || (initialMatchesPage ? videoData.mid : "") || "").trim();
    // A new video and its title can arrive before the previous uploader card
    // disappears. Keep live names when the card belongs to the same UID.
    const hasCurrentVideoOwner = (currentBvid || aidMatches) && /^\d{1,20}$/.test(mid);
    const domOwner = getPrimaryDomOwnerInfo();
    const domMid = String(domOwner.mid || domOwner.uid || "").trim();
    const archive = currentBvid || (currentAid && "av" + currentAid);
    if (archive && domOwner.node && state.routeSelectionKey === getCurrentRouteSelectionKey()) {
      // During SPA navigation the new H1 can precede both the new snapshot
      // and uploader card. A card still mounted from another archive cannot
      // establish this uploader's whitelist, aliases or watch threshold.
      const cards = state.ownerCards ||= new WeakMap();
      // A SPA can replace just the link inside the previous BV's card.
      // Trust a new link normally unless its container and the lingering
      // page snapshot both still identify the previous archive.
      const slot = domOwner.node.closest?.(".up-info-container, .up-panel-container");
      const priorSlot = slot && cards.get(slot);
      const previous = cards.get(domOwner.node) || (initial.archiveConflict
        || (currentAid && !aidMatches && initialBvid && priorSlot?.archive === initialBvid) ? priorSlot : null);
      const identity = domMid || domOwner.name;
      // A real uploader slot may still be empty on first paint. Pages with
      // no slot at all retain their ordinary per-archive fallback.
      if ((!mid && !identity && !cleanOwnerName(owner.name))
        || (!hasCurrentVideoOwner && previous && previous.archive !== archive && previous.identity === identity)) {
        // The link and its wrapper can be removed in separate DOM updates.
        if (previous) state.replacingOwnerCard = true;
        state.waitingForOwnerCard = domOwner.node;
        return { mid: "", uid: "", name: "", username: "" };
      }
      if ((!hasCurrentVideoOwner || domMid === mid) && (previous?.archive !== archive || previous.identity !== identity)) {
        const record = { archive, identity };
        cards.set(domOwner.node, record);
        if (slot && slot !== domOwner.node) cards.set(slot, record);
      }
    }
    if (domMid && (!hasCurrentVideoOwner || domMid === mid)) {
      return {
        mid: domMid,
        uid: String(domOwner.uid || domMid),
        name: cleanOwnerName(domOwner.name),
        username: String(domOwner.username || ""),
      };
    }
    if (mid) {
      return {
        mid,
        uid: String(owner.uid || mid),
        name: cleanOwnerName(owner.name || findDomOwnerNameByMid(mid)),
        username: String(owner.username || ""),
      };
    }
    return {
      mid: "",
      uid: "",
      name: cleanOwnerName(owner.name || domOwner.name),
      username: String(owner.username || ""),
    };
  }

  function getInitialOwnerInfo(initial, videoData) {
    const candidates = [
      videoData.owner,
      initial.owner,
      initial.aidData && initial.aidData.owner,
      initial.videoInfo && initial.videoInfo.owner,
      initial.arc && initial.arc.owner,
      initial.view && initial.view.owner,
    ];
    return candidates.find((owner) => owner && (owner.mid || owner.uid || owner.name || owner.username)) || {};
  }

  function getPrimaryDomOwnerInfo() {
    const teamOwner = findDomOwnerByRole();
    if (teamOwner.mid || teamOwner.name) return teamOwner;
    const directAnchor = document.querySelector(
      ".up-name[href*='space.bilibili.com'], .upname[href*='space.bilibili.com'], .up-detail-top a[href*='space.bilibili.com'], .up-detail a[href*='space.bilibili.com'], .up-info-container a[href*='space.bilibili.com'], .up-panel-container a[href*='space.bilibili.com']"
    );
    if (directAnchor && !isNonOwnerSpaceAnchor(directAnchor)) return ownerInfoFromAnchor(directAnchor);
    const node = document.querySelector(".up-name, .upname, .up-detail-top a, .up-detail a");
    return { mid: "", uid: "", name: cleanOwnerName(node?.textContent), username: "",
      node: node || document.querySelector(".up-info-container, .up-panel-container") };
  }

  function findDomOwnerByRole() {
    const roots = Array.from(document.querySelectorAll(
      ".membersinfo-container, .membersinfo-upcard-wrap, .membersinfo-upcard, .membersinfo-normalcard, .membersinfo-card, .up-card, .up-panel-container, .up-info-container, .up-info--left, .up-detail, .up-detail-top"
    ));
    const anchors = uniqueElements(roots.flatMap((root) => Array.from(root.querySelectorAll("a[href*='space.bilibili.com']"))));
    for (const anchor of anchors) {
      if (isNonOwnerSpaceAnchor(anchor)) continue;
      const card = anchor.closest(".membersinfo-upcard-wrap, .membersinfo-upcard, .membersinfo-normalcard, .membersinfo-card, .up-card")
        || findOwnerRoleContainer(anchor);
      const text = String(card && card.textContent || anchor.textContent || "");
      if (/UP主/i.test(text)) return ownerInfoFromAnchor(anchor, card);
    }
    return { mid: "", uid: "", name: "", username: "" };
  }

  function uniqueElements(elements) {
    return elements.filter((element, index, list) => element && list.indexOf(element) === index);
  }

  function isNonOwnerSpaceAnchor(anchor) {
    return Boolean(anchor && anchor.closest(
      ".video-desc-container, .desc-info, .basic-desc-info, .video-desc, .reply, .comment, .bili-comment, .activity-m-v1, .tag-panel, .video-tag-container"
    ));
  }

  function findOwnerRoleContainer(anchor) {
    let node = anchor;
    for (let depth = 0; node && depth < 6; depth += 1) {
      const text = String(node.textContent || "");
      if (/UP主/i.test(text)) return node;
      node = node.parentElement;
    }
    return null;
  }

  function ownerInfoFromAnchor(anchor, card) {
    const href = anchor && anchor.getAttribute("href") || "";
    const mid = getSpaceMidFromHref(href);
    const name = getOwnerNameNearAnchor(anchor, card);
    return { mid, uid: mid, name, username: "", node: anchor };
  }

  function findDomOwnerNameByMid(mid) {
    const ownerMid = String(mid || "").trim();
    if (!ownerMid) return "";
    const anchors = Array.from(document.querySelectorAll(`a[href*='space.bilibili.com/${ownerMid}']`));
    for (const anchor of anchors) {
      if (getSpaceMidFromHref(anchor.getAttribute("href")) !== ownerMid || isNonOwnerSpaceAnchor(anchor)) continue;
      const name = getOwnerNameNearAnchor(anchor, anchor.closest(".membersinfo-upcard-wrap, .membersinfo-upcard, .membersinfo-normalcard, .membersinfo-card, .up-card, .up-panel-container, .up-info-container, .up-info--left, .up-detail, .up-detail-top"));
      if (name) return name;
    }
    return "";
  }

  function getOwnerNameNearAnchor(anchor, card) {
    const direct = cleanOwnerName(anchor && (anchor.getAttribute("title") || anchor.getAttribute("aria-label") || anchor.textContent) || "");
    if (direct) return direct;
    const imageName = cleanOwnerName(anchor && anchor.querySelector("img") && (anchor.querySelector("img").getAttribute("alt") || anchor.querySelector("img").getAttribute("title")) || "");
    if (imageName) return imageName;
    return extractOwnerNameFromText(card && card.textContent || "");
  }

  function extractOwnerNameFromText(value) {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    if (!text) return "";
    const beforeRole = text.split(/UP主|发消息|已关注|关注|充电|谢谢大家|个人认证|bilibili个人认证|bilibili机构认证|参演|策划/)[0];
    return cleanOwnerName(beforeRole);
  }

  function getSpaceMidFromHref(href) {
    const match = String(href || "").match(/space\.bilibili\.com\/(\d+)/i) || String(href || "").match(/\/space\/(\d+)/i);
    return match ? match[1] : "";
  }

  function cleanOwnerName(value) {
    const text = String(value || "")
      .replace(/UP主/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    return isSuspiciousOwnerName(text) ? "" : text;
  }

  function isSuspiciousOwnerName(value) {
    const text = String(value || "").trim();
    return !text
      || text.length > 40
      || /[{};]/.test(text)
      || /\b(?:window|document|function|var|let|const|performance|playerInfo|embedPlayer)\b/i.test(text);
  }

  function getBvIdFromUrl() {
    const match = location.pathname.match(/\/video\/(BV[\w]+)/i);
    return match ? match[1] : "";
  }

  function normalizeWhitelistToken(value) {
    return String(value || "")
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\/(www\.)?bilibili\.com/i, "")
      .replace(/\s+/g, "");
  }

  function getStaleVideoCaption(previous) {
    if (!previous && !state.previousVideoHeadings?.length) return "";
    const tab = normalizeBindingToken(normalizeTitleText(document.title));
    const withoutCount = tab.replace(/^[（(]\d+\+?[)）]/, "").trim();
    if (previous && (previous === tab || previous === withoutCount)) return previous;
    return state.previousVideoHeadings?.find(title => title === tab || title === withoutCount) || "";
  }

  function getConfirmedArchiveTitle(selection) {
    const archive = selection.replace(/:p\d+$/, "");
    const initial = getPageInitialState();
    const video = initial.videoData || initial.videoInfo || {};
    if (typeof video.title !== "string") return "";
    const bvid = String(video.bvid || initial.bvid || "").toUpperCase();
    const aid = /^\/VIDEO\/AV([1-9]\d*)$/.exec(archive)?.[1];
    const matches = aid ? matchesVideoAid(aid, initial, video) : /^BV\w+$/.test(bvid) && archive === "/VIDEO/" + bvid;
    return matches ? video.title.trim() : "";
  }

  function getPageTitle(preservePunctuation = false) {
    const titleSelectors = [
      "h1.video-title",
      ".video-title",
      ".media-title",
      ".tit",
      "h1",
    ];
    for (const selector of titleSelectors) {
      const el = document.querySelector(selector);
      // A leftover sidebar can outlive the H1 it used to accompany.
      if (el && (selector === ".media-title" || selector === ".tit") && !isCurrentVideoLabel(el)) continue;
      const text = el && getElementTitleText(el, preservePunctuation);
      if (text) return text;
    }
    // During a BV/AV change the tab can still name the previous video,
    // even with a newly updated unread count. The new archive metadata can
    // also arrive before the old player stops. Use it only to corroborate
    // the caption, keeping real leading numbers in the title.
    if (/^\/video\//i.test(location.pathname)) {
      const selection = getCurrentRouteSelectionKey();
      const title = getConfirmedArchiveTitle(selection);
      if (title) {
        const caption = String(document.title || "").replace(/_哔哩哔哩_bilibili$/i, "");
        if (caption === title || caption.replace(/^[（(]\d+\+?[)）]\s*/, "") === title) {
          return preservePunctuation ? title : normalizeTitleText(title);
        }
      }
      const switching = state.routeSelectionKey && state.routeSelectionKey.replace(/:p\d+$/, "")
        !== selection.replace(/:p\d+$/, "");
      if (getStaleVideoCaption(state.unconfirmedVideoTitle
        || (switching && normalizeBindingToken(normalizeTitleText(state.rawTitle))))) return "";
    }
    return document.title;
  }

  function getBilibiliCollectionTitle(forAi = false) {
    if (isOfficialBangumiPage()) return "";
    const header = document.querySelector(".video-pod__header a[href*='/channel/collectiondetail'][title]")
      || document.querySelector(".video-pod__header a[href*='/channel/collectiondetail'], #multi_page a[href*='/channel/collectiondetail']");
    let title = header && getElementTitleText(header);
    if ((forAi && !title) || (header && state.previousVideoHeadings?.length)) {
      const initial = getPageInitialState();
      const video = initial.videoData || initial.videoInfo || {};
      const id = String(video.bvid || initial.bvid || "").toUpperCase();
      const aid = /^\/video\/av0*([1-9]\d*)\/?$/i.exec(location.pathname)?.[1];
      const archive = aid ? (matchesVideoAid(aid, initial, video) ? id : "") : getBvIdFromUrl().toUpperCase();
      const known = id && archive === id && (!initial.bvid || String(initial.bvid).toUpperCase() === id)
        && typeof video.ugc_season?.title === "string" ? video.ugc_season.title.trim() : "";
      // During a switch the old collection can lose its active row before
      // the sidebar is replaced. Don't send or search for that work.
      const menu = header?.closest(".video-pod, #multi_page");
      const rows = Array.from(menu?.querySelectorAll(".video-pod__item[data-key]") || [])
        .filter(row => /^BV\w+$/i.test(row.dataset.key));
      const item = rows.find(row => row.dataset.key.toUpperCase() === archive);
      const selected = item && (item.matches(".active, .on") || item.querySelector(".simple-base-item.active"));
      // Keep the rejection across a two-step removal of the rows and
      // their heading. A matching row or a new header resolves it.
      if (item) delete state.staleCollectionHeader;
      else if (archive && rows.length && title) state.staleCollectionHeader = { archive, title };
      const stale = state.staleCollectionHeader;
      if (!known && stale?.archive === archive && stale.title === title) return "";
      if (!selected && known) title = known;
    }
    if (forAi && title) return title;
    const cleaned = title && cleanTitle(title);
    if (cleaned && !isBilibiliCollectionArchiveTitle(cleaned)) return title;
    const selectors = [
      ".video-pod__item.simple .simple-base-item.active.head .title[title]",
      ".bpx-player-ctrl-eplist-episodes-title.bpx-state-multi-active-item .bpx-player-ctrl-eplist-episodes-title-text",
    ];
    for (const selector of selectors) {
      const element = document.querySelector(selector);
      if (element && !isCurrentVideoLabel(element)) continue;
      const title = element && getElementTitleText(element);
      const cleanedTitle = title && cleanTitle(title);
      if (cleanedTitle && !isBilibiliCollectionArchiveTitle(cleanedTitle)) return title;
    }
    return "";
  }

  function isBilibiliCollectionArchiveTitle(value) {
    const raw = String(value || "");
    const normalized = typeof raw.normalize === "function" ? raw.normalize("NFKC") : raw;
    const compact = normalized
      .replace(/^[「『《【\[]+|[」』》】\]]+$/g, "")
      .replace(/[\s\\/／＼.．_-]+/g, "")
      .replace(/新番|番剧|番劇|动画|動畫|动漫|動漫|合集|补档|補檔|补番|補番|补|補/g, "")
      .trim();
    // Only pure calendar metadata is an archive; keep work names such as 7月与安生.
    return /^(?:(?:\d{2}|\d{4})年)?(?:0?[1-9]|1[0-2])月$/.test(compact)
      || /^(?:0?[1-9]|1[0-2])月(?:\d{2}|\d{4})年$/.test(compact);
  }

  function getElementTitleText(element, preservePunctuation = false) {
    const attrTitleRaw = String(element && element.getAttribute("title") || "").replace(/\s+/g, " ").trim();
    const visibleTitleRaw = String(element && element.textContent || "").replace(/\s+/g, " ").trim();
    const attrTitle = normalizeTitleText(attrTitleRaw);
    const visibleTitle = normalizeTitleText(visibleTitleRaw);
    // Range punctuation (01–06, 1～12) is evidence for long-video
    // detection. Keep ordinary search and routing normalization unchanged.
    if (!visibleTitle) return preservePunctuation && attrTitle ? attrTitleRaw : attrTitle;
    if (!attrTitle) return preservePunctuation ? visibleTitleRaw : visibleTitle;
    if (isTitleMetaTag(attrTitle) && !isTitleMetaTag(visibleTitle)) return visibleTitleRaw;
    return visibleTitle.length > attrTitle.length + 4 ? visibleTitleRaw : attrTitleRaw;
  }

  function getSeriesTitle() {
    const liveOfficialTitle = getOfficialBangumiMediaTitleFromDom();
    if (liveOfficialTitle) return liveOfficialTitle;
    const initial = getPageInitialState();
    const mediaInfo = initial.mediaInfo || initial.media_info || {};
    const epInfo = initial.epInfo || initial.ep_info || {};
    const label = document.querySelector(".media-title, .media-info-title, .media-name");
    const candidates = [
      mediaInfo.title,
      mediaInfo.name,
      mediaInfo.season_title,
      mediaInfo.seasonTitle,
      initial.season_title,
      initial.seasonTitle,
      epInfo.season_title,
      epInfo.seasonTitle,
      label && (isOfficialBangumiPage() || isCurrentVideoLabel(label)) ? label.textContent : "",
    ];
    return candidates.map((value) => String(value || "").trim()).find(Boolean) || "";
  }

  function getOfficialBangumiMediaTitleFromDom() {
    if (!isOfficialBangumiPage()) return "";
    const direct = document.querySelector("a[class*='mediainfo_mediaTitle'][href*='/bangumi/media/md']");
    const directText = String(direct && direct.textContent || "").replace(/\s+/g, " ").trim();
    if (directText) return directText;
    const mediaId = getOfficialBangumiMediaIdFromDom();
    const candidates = Array.from(document.querySelectorAll("a[href*='/bangumi/media/md']"))
      .map((node) => ({
        text: String(node.textContent || "").replace(/\s+/g, " ").trim(),
        href: String(node.getAttribute("href") || ""),
      }))
      .filter((item) => item.text);
    if (mediaId) {
      const matched = candidates.find((item) => new RegExp(`/bangumi/media/md${mediaId}(?:\\D|$)`, "i").test(item.href));
      if (matched) return matched.text;
    }
    return candidates.sort((left, right) => right.text.length - left.text.length)[0]?.text || "";
  }

  function stripOfficialBangumiProgressSuffix(value) {
    return String(value || "")
      .replace(/[（(]\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*[）)]\s*$/, (suffix, current, total) => (
        Number.isFinite(Number(total)) && Number(current) > 0 && Number(current) <= Number(total) ? "" : suffix
      ))
      .replace(/\s+/g, " ")
      .trim();
  }

  function getOfficialBangumiSectionTitle() {
    if (!isOfficialBangumiPage()) return "";
    const playingSectionTitle = getOfficialBangumiPlayingSectionTitle();
    if (playingSectionTitle) return playingSectionTitle;
    // Prefer live DOM section UI first. Skipping DOM when the list does not yet
    // contain the current ep was racing section switches against page-title extract.
    const selectors = [
      "[class*='SectionSelector_sectionItem'][class*='SectionSelector_active']",
      "[class*='sectionItem'][class*='active']",
      "[class*='eplist_list_title'] h4",
      "[class*='eplist_list_title']",
    ];
    for (const selector of selectors) {
      const text = stripOfficialBangumiProgressSuffix(
        String(document.querySelector(selector)?.textContent || "").replace(/\s+/g, " ").trim(),
      );
      if (text) return text;
    }
    return extractOfficialBangumiSectionTitleFromPageTitle();
  }

  function getOfficialBangumiPlayingSectionTitle() {
    const href = location.href;
    const liveMedia = getOfficialBangumiMediaIdFromDom();
    const seriesTitle = getSeriesTitle();
    const mediaIdentity = `${liveMedia}|${seriesTitle}`;
    const cached = state.officialBangumiPlayingSection;
    if (cached && cached.mediaIdentity !== mediaIdentity) state.officialBangumiPlayingSection = null;
    else if (cached && cached.href !== href) {
      // A virtualized playing row may be offscreen during a tracking rewrite.
      // Keep its EP and pause key together until the list confirms a change.
      if (getRouteHrefWithoutTracking(cached.href) === getRouteHrefWithoutTracking(href)) cached.href = href;
      else state.officialBangumiPlayingSection = null;
    }
    const routeEpisodeId = location.pathname.match(/\/bangumi\/play\/ep(\d+)/i)?.[1] || "";
    // On a direct EP, leave unrelated links out of the playback checks.
    // The exact ID check below still distinguishes e.g. ep12 from ep123.
    const nodes = document.querySelectorAll("[class*='SectionPanel_panel'] a[href*='/bangumi/play/ep" + routeEpisodeId + "']");
    const sectionTitles = new Set();
    const episodeIds = new Set();
    let episodeText = "";
    let gridNumber = "";
    for (const node of nodes) {
      const episodeId = String(node.getAttribute("href") || "").match(/\/bangumi\/play\/ep(\d+)(?:[/?#]|$)/i)?.[1] || "";
      // A selected tab only says which list is being browsed. On ss routes,
      // the playing item is the only DOM evidence of the history-resumed EP.
      if (routeEpisodeId ? episodeId !== routeEpisodeId : !node.matches("[class*='EpisodeVirtualList_activeItem'], [class*='EpisodeVirtualList_activeNumber']")) continue;
      if (!isVisible(node)) continue;
      if (episodeId) {
        episodeIds.add(episodeId);
        // The grid and list can both be visible during a layout switch.
        if (!episodeText) {
          const text = String(node.textContent || "").trim();
          if (/^[\d０-９]+(?:[.．][\d０-９]+)?$/.test(text)) gridNumber ||= text;
          else episodeText = text;
        }
      }
      const panel = node.closest("[class*='SectionPanel_panel']");
      const title = stripOfficialBangumiProgressSuffix(panel?.querySelector("h3")?.textContent);
      if (title) sectionTitles.add(title);
    }
    const previous = state.officialBangumiPlayingSection;
    const heading = !routeEpisodeId && (episodeIds.size || previous?.episodeId) ? getPageTitle() : "";
    if (sectionTitles.size === 1 || episodeIds.size) {
      const title = sectionTitles.size === 1 ? [...sectionTitles][0] : previous?.title || "";
      const episodeId = episodeIds.size === 1 ? [...episodeIds][0] : "";
      const sameRow = previous?.episodeId === episodeId;
      if (!episodeId) episodeText = "";
      else if (!episodeText) {
        // A number alone cannot turn a confirmed trailer into a main EP.
        const prior = sameRow ? previous.episodeText : "";
        episodeText = gridNumber || prior;
        if (gridNumber && prior && prior !== gridNumber && isOfficialBangumiExtraTitle(prior)) episodeText = prior;
      }
      state.officialBangumiPlayingSection = {
        href, mediaIdentity, title, episodeId, episodeText, episodeConflict: episodeIds.size > 1, offscreen: false,
        initialEpisodeId: sameRow ? previous.initialEpisodeId : "", pageTitle: sameRow ? previous.pageTitle : heading,
        staleHeading: sameRow ? previous.staleHeading : "",
      };
    }
    const playing = state.officialBangumiPlayingSection;
    if (!routeEpisodeId && playing?.episodeId) {
      // The heading and preload can catch up with a resumed row separately.
      // Once each agrees, returning to the original episode is a real switch.
      playing.offscreen = !episodeIds.size;
      const initial = playing.offscreen || playing.initialEpisodeId !== playing.episodeId
        ? getOfficialBangumiInitialEpisode(liveMedia) : null;
      if (initial && (!playing.initialEpisodeId || initial.id === playing.episodeId)) playing.initialEpisodeId = initial.id;
      const nextNo = heading !== playing.pageTitle ? detectEpisodeNo(heading, { allowZero: true, official: true }) : null;
      const options = { allowBare: true, allowZero: true, official: true };
      // On SS/MD the player can resume a different EP while the H1 still
      // names the previous row or the preloaded EP. Keep the live subtitle
      // available even when it does not provide a number of its own.
      const newRow = previous?.episodeId !== playing.episodeId;
      if (heading && heading !== seriesTitle && (newRow || (!previous?.initialEpisodeId && initial))) {
        const previousRow = newRow && previous?.episodeId && previous.pageTitle === heading ? previous.episodeText : "";
        const preload = initial && initial.id !== playing.episodeId ? initial.title : "";
        const oldNo = previousRow || preload ? detectEpisodeNo(heading, { allowZero: true, official: true }) : null;
        const sameNumber = oldNo != null && detectEpisodeNo(playing.episodeText, options) !== oldNo
          && [previousRow, preload].some(text => text && detectEpisodeNo(text, options) === oldNo);
        const oldPreview = previousRow && (heading === previousRow || heading === seriesTitle + " " + previousRow)
          && isOfficialBangumiExtraTitle(previousRow) && isOfficialBangumiExtraTitle(heading)
          && playing.title === "正片" && detectEpisodeNo(playing.episodeText, options) != null;
        if (sameNumber || oldPreview) playing.staleHeading = heading;
      }
      if (playing.staleHeading && heading && heading !== playing.staleHeading) playing.staleHeading = "";
      if (nextNo != null && nextNo === detectEpisodeNo(playing.episodeText, options)) playing.pageTitle = heading;
      if (playing.offscreen) {
        const headingChanged = nextNo != null && nextNo !== detectEpisodeNo(playing.pageTitle, { allowZero: true, official: true });
        const lostLabel = !playing.episodeText && heading !== playing.pageTitle && nextNo == null;
        const snapshotChanged = initial && initial.id !== playing.initialEpisodeId;
        playing.episodeConflict = Boolean(headingChanged || lostLabel || snapshotChanged);
        if (headingChanged && snapshotChanged && detectEpisodeNo(initial.title, options) === nextNo) {
          // Keep checking subsequent switches, without carrying the previous
          // section's binding onto an episode that has no visible row yet.
          state.officialBangumiPlayingSection = {
            href, mediaIdentity, title: "", episodeId: initial.id, episodeText: "",
            initialEpisodeId: initial.id, pageTitle: heading, episodeConflict: false, offscreen: true,
          };
        }
      }
    }
    // Virtual lists unmount the playing item when scrolled or while another tab
    // is browsed. Keep its confirmed section until playback or route changes.
    return state.officialBangumiPlayingSection?.title || "";
  }

  function getOfficialBangumiPlayingEpisodeId() {
    const route = /^\/bangumi\/play\/(ss|md)([1-9]\d*)\/?$/i.exec(location.pathname);
    if (!route) return "";
    // A history-resumed episode may differ from the initial one, even on
    // the same season URL. Ambiguous active items cannot identify an EP.
    getOfficialBangumiPlayingSectionTitle();
    const playing = state.officialBangumiPlayingSection;
    if (playing && (!playing.offscreen || playing.episodeId)) {
      if (!playing.episodeConflict) return playing.episodeId;
      // Only a confirmed trailer that left the virtual list can yield to
      // the single-feature checks below. Keep any resumed main EP intact.
      if (!playing.offscreen || playing.initialEpisodeId !== playing.episodeId || !isAutoPreviewTitle(playing.episodeText)) return "";
    }
    // Some season players never mount a list. Track a verified heading and
    // preload together, without treating a preload as a live episode label.
    const initial = getOfficialBangumiInitialEpisode();
    if (!initial?.title) return playing ? "" : initial?.id || "";
    const heading = getPageTitle();
    const nextNo = detectEpisodeNo(heading, { allowZero: true, official: true });
    const allowBare = /^[\d０-９]+(?:[.．][\d０-９]+)?$/.test(initial.title.trim());
    const initialNo = detectEpisodeNo(initial.title, { allowBare, allowZero: true, official: true });
    if ((nextNo == null || initialNo == null) && !isOfficialBangumiExtraTitle(heading) && !hasEpisodeRangeMarker(heading)
      && !isOfficialBangumiExtraTitle(initial.title) && !hasEpisodeRangeMarker(initial.title)) {
      if (!playing) return initial.id;
      // A film may have no numbered label after its trailer. A bare series
      // title alone cannot clear a conflict on a multi-episode season.
      const series = normalizeTitleText(getSeriesTitle());
      if (nextNo != null || initial.title.trim() !== "正片" || initial.id === playing.episodeId || !series || normalizeTitleText(heading) !== series
        || Number(state.subject?.total_episodes) > 1 || Number(state.subject?.eps) > 1 || getNormalEpisodes().length !== 1) return "";
      const progress = Array.from(document.querySelectorAll("[class*='eplist_ep_list_progress'], [class*='eplist_list_title']"))
        .filter(isVisible).map(node => node.textContent?.trim()).filter(text => text && text !== "正片");
      if (!progress.length || !progress.every(text => /^(?:正片\s*)?[（(]\s*1\s*\/\s*1\s*[）)]$/.test(text))) return "";
      state.officialBangumiPlayingSection = null;
      return initial.id;
    }
    if (playing?.episodeId) return "";
    // An unconfirmed first load has no cached EP. Recheck on the next
    // observation, but never bypass conflicting active rows above.
    const episodeId = nextNo != null && nextNo === initialNo ? initial.id : "";
    state.officialBangumiPlayingSection = {
      href: location.href, mediaIdentity: `${getOfficialBangumiMediaIdFromDom()}|${getSeriesTitle()}`,
      title: "", episodeId, episodeText: "", initialEpisodeId: episodeId,
      pageTitle: episodeId ? heading : "", episodeConflict: !episodeId, offscreen: true,
    };
    return episodeId;
  }

  function getOfficialBangumiInitialEpisode(liveMedia = getOfficialBangumiMediaIdFromDom(), snapshot) {
    const route = /^\/bangumi\/play\/(ss|md|ep)([1-9]\d*)\/?$/i.exec(location.pathname);
    if (!route) return null;
    if (route[1].toLowerCase() !== "ep") {
      const { seasonId, mediaId } = getInitialBangumiIds();
      const media = stripBiliPrefix(mediaId || "", "md");
      const identity = route[1].toLowerCase() === "ss" ? stripBiliPrefix(seasonId || "", "ss") : media;
      if (identity !== route[2] || (liveMedia && media && liveMedia !== media)) return null;
    }
    const initial = snapshot || getPageInitialState();
    const episode = initial.epInfo || initial.ep_info || initial.epInfoV2 || {};
    const rawId = episode.id || episode.ep_id || episode.epId || initial.ep_id || initial.epId;
    const id = /^(?:ep)?([1-9]\d*)$/i.exec(String(rawId || ""))?.[1];
    if (route[1].toLowerCase() === "ep" && id !== route[2]) return null;
    return id ? {
      id, title: String(episode.title || ""),
      longTitle: String(episode.long_title || episode.longTitle || ""),
    } : null;
  }

  function isOfficialBangumiExtraTitle(value) {
    // Episode subtitles can begin with an apparent keyword (情报战, EDEN).
    // Require a label boundary, including for insert songs.
    const title = normalizeTitleText(value).normalize("NFKC");
    return isPromotionOrClipTitle(value, true) || NON_MAIN_EPISODE_PATTERN.test(title)
      || /(?:^|[^A-Za-z])(?:PV|(?:NC\s*[-_ ]?\s*)?(?:OP|ED))(?=[\u3400-\u9FFF/])/i.test(title)
      || /(?:^|[^A-Za-z])插入[曲歌](?:$|[\s\d【】\[\]()「」『』《》._&+-])/.test(title);
  }

  function isOfficialBangumiEpisodeExtra(directId, snapshot) {
    // The preceding pause check already refreshed the playing row on
    // SS/MD. An EP route has its own pause key and needs a fresh lookup.
    if (directId) getOfficialBangumiPlayingSectionTitle();
    const current = state.officialBangumiPlayingSection;
    const playing = current?.href === location.href ? current : null;
    const episodeId = directId || playing?.episodeId;
    if (episodeId && playing?.episodeId === episodeId
      && (isOfficialBangumiExtraTitle(playing.episodeText) || isOfficialBangumiExtraTitle(playing.title))) return true;
    // A resumed season can be showing a different EP from the preload.
    const initial = getOfficialBangumiInitialEpisode(undefined, snapshot);
    if (initial && (!episodeId || initial.id === episodeId)
      && (isOfficialBangumiExtraTitle(initial.title) || isOfficialBangumiExtraTitle(initial.longTitle))) return true;
    const progress = getOfficialBangumiProgress();
    return !!progress && isOfficialBangumiExtraTitle(progress.text);
  }

  function extractOfficialBangumiSectionTitleFromPageTitle(rawTitle = getPageTitle(), seriesTitle = getSeriesTitle()) {
    const raw = normalizeTitleText(rawTitle);
    const series = normalizeTitleText(seriesTitle);
    if (!raw || !series || !raw.toLowerCase().startsWith(series.toLowerCase())) return "";
    let remainder = raw.slice(series.length)
      .replace(/^[\s\-~～〜－–—―|｜·・•、，,;；:：／/]+/, "")
      .replace(/^[#＃]\s*[\d０-９]+(?:[.．][\d０-９]+)?\s*/, "")
      .trim();
    // Always strip explicit episode markers (第N话 / N集).
    remainder = remainder.replace(/(?:第\s*)?[\d０-９]+(?:[.．][\d０-９]+)?\s*(?:话|話|集)\s*$/, "").trim();
    // Strip bare trailing episode numbers only after CJK so OVA2 / 电影1-style
    // ASCII+digit labels are preserved, while "元祖迷你42" still cleans to 元祖迷你.
    remainder = remainder.replace(/([\u3400-\u9fff\u3040-\u30ff\u31f0-\u31ff])(?:第\s*)?[\d０-９]+(?:[.．][\d０-９]+)?\s*$/u, "$1").trim();
    return remainder;
  }
