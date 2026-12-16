  function isWhitelistedOwner() {
    if (!state.whitelist.length) return false;
    const owner = getPageOwnerInfo();
    const candidates = [owner.mid, owner.uid, owner.name, owner.username]
      .map(normalizeWhitelistToken)
      .filter(Boolean);
    if (!candidates.length) return false;
    return state.whitelist.some((entry) => {
      const normalized = normalizeWhitelistToken(entry);
      return normalized && candidates.some((candidate) => candidate === normalized || candidate.includes(normalized));
    });
  }

  function getWhitelistCandidates() {
    const owner = getPageOwnerInfo();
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
    return String(
      owner.mid
      || owner.uid
      || sanitizeWhitelistToken(owner.name)
      || getStableBiliSubjectKey()
      || getCurrentRouteKey()
      || ""
    ).trim();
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

  function setAutoWatchThreshold(value) {
    state.autoWatchThresholds = {
      ...(state.autoWatchThresholds || {}),
      [getAutoWatchScopeKey()]: normalizeAutoWatchThreshold(value),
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

  function setOpedSkipEnabled(enabled, subjectId = state.subjectId) {
    const key = String(Number(subjectId) || "default");
    const existing = state.opedSkips && typeof state.opedSkips === "object" ? state.opedSkips[key] : null;
    state.opedSkips = {
      ...(state.opedSkips && typeof state.opedSkips === "object" ? state.opedSkips : {}),
      [key]: {
        ...(existing && typeof existing === "object" ? existing : {}),
        enabled: Boolean(enabled),
      },
    };
  }

  function clearOpedSkipSecondsOverride(subjectId = state.subjectId) {
    const key = String(Number(subjectId) || "");
    if (!key) return;
    const existing = state.opedSkips && typeof state.opedSkips === "object" ? state.opedSkips[key] : null;
    if (!existing || typeof existing !== "object" || !Object.prototype.hasOwnProperty.call(existing, "seconds")) return;
    const next = { ...existing };
    delete next.seconds;
    state.opedSkips = {
      ...(state.opedSkips && typeof state.opedSkips === "object" ? state.opedSkips : {}),
      [key]: next,
    };
  }

  function normalizeOpedSkipSeconds(value) {
    const raw = Number(value);
    if (!Number.isFinite(raw)) return DEFAULT_OPED_SKIP_SECONDS;
    return Math.max(1, Math.min(600, Math.round(raw)));
  }

  function captureOpedSkipHotkeyInput(event) {
    if (event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    const input = event.currentTarget;
    if (event.key === "Backspace" || event.key === "Delete" || event.key === "Escape") {
      setOpedSkipHotkeyInputValue(input, "");
      return;
    }
    const hotkey = getKeyboardEventHotkey(event);
    if (!hotkey || isModifierOnlyKey(event.key)) return;
    setOpedSkipHotkeyInputValue(input, hotkey);
  }

  function clearOpedSkipHotkeyInput() {
    const input = document.querySelector(`#${SETTINGS_ID} [data-role='settings-oped-skip-hotkey']`);
    if (input) setOpedSkipHotkeyInputValue(input, "");
  }

  // @platform hotkey-input.js

  function getKeyboardEventHotkey(event) {
    if (!event || isModifierOnlyKey(event.key)) return "";
    const key = normalizeHotkeyKey(event.key);
    if (!key) return "";
    const parts = [];
    if (event.ctrlKey) parts.push("Ctrl");
    if (event.altKey) parts.push("Alt");
    if (event.shiftKey) parts.push("Shift");
    if (event.metaKey) parts.push("Meta");
    parts.push(key);
    return normalizeHotkey(parts.join("+"));
  }

  function normalizeHotkey(value) {
    const text = String(value || "").trim();
    if (!text) return "";
    const parts = text.split("+").map((part) => part.trim()).filter(Boolean);
    const modifiers = [];
    let key = "";
    for (const part of parts) {
      const normalizedPart = normalizeHotkeyKey(part);
      if (!normalizedPart) continue;
      if (["Ctrl", "Alt", "Shift", "Meta"].includes(normalizedPart)) {
        if (!modifiers.includes(normalizedPart)) modifiers.push(normalizedPart);
      } else {
        key = normalizedPart;
      }
    }
    if (!key) return "";
    const orderedModifiers = ["Ctrl", "Alt", "Shift", "Meta"].filter((modifier) => modifiers.includes(modifier));
    return [...orderedModifiers, key].join("+");
  }

  function normalizeHotkeyKey(value) {
    const key = String(value || "").trim();
    if (!key) return "";
    const lower = key.toLowerCase();
    const aliases = {
      control: "Ctrl",
      ctrl: "Ctrl",
      alt: "Alt",
      option: "Alt",
      shift: "Shift",
      meta: "Meta",
      cmd: "Meta",
      command: "Meta",
      win: "Meta",
      arrowright: "ArrowRight",
      right: "ArrowRight",
      "→": "ArrowRight",
      arrowleft: "ArrowLeft",
      left: "ArrowLeft",
      "←": "ArrowLeft",
      arrowup: "ArrowUp",
      up: "ArrowUp",
      "↑": "ArrowUp",
      arrowdown: "ArrowDown",
      down: "ArrowDown",
      "↓": "ArrowDown",
      spacebar: "Space",
      " ": "Space",
      esc: "Escape",
    };
    if (aliases[lower]) return aliases[lower];
    if (/^f(?:[1-9]|1\d|2[0-4])$/i.test(key)) return key.toUpperCase();
    if (key.length === 1) return key.toUpperCase();
    return key;
  }

  function formatHotkey(value) {
    return normalizeHotkey(value).replace("ArrowRight", "→").replace("ArrowLeft", "←").replace("ArrowUp", "↑").replace("ArrowDown", "↓");
  }

  function isModifierOnlyKey(key) {
    return ["Control", "Ctrl", "Alt", "Shift", "Meta"].includes(String(key || ""));
  }

  function isCapturingOpedSkipHotkey(target) {
    return Boolean(target && target.closest && target.closest(`#${SETTINGS_ID} [data-role='settings-oped-skip-hotkey']`));
  }

  function isEditableTarget(target) {
    const node = target && target.closest && target.closest("input, textarea, select, [contenteditable]");
    return Boolean(node);
  }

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
    const owner = getPageOwnerInfo();
    const label = cleanOwnerName(owner.name || owner.username || getOfficialBangumiWhitelistLabel());
    if (!label) return;
    const ownerTokens = [owner.mid, owner.uid, preferredToken, getStableBiliSubjectKey(), getCurrentRouteKey()]
      .map((value) => String(value || "").trim())
      .filter(Boolean);
    if (!ownerTokens.length) return;
    let changed = false;
    const nextLabels = { ...state.whitelistLabels };
    for (const entry of state.whitelist) {
      const entryToken = normalizeWhitelistToken(stripWhitelistComment(entry));
      if (!entryToken) continue;
      const matched = ownerTokens.some((token) => normalizeWhitelistToken(token) === entryToken);
      if (matched && nextLabels[entry] !== label) {
        nextLabels[entry] = label;
        changed = true;
      }
    }
    if (changed) {
      state.whitelistLabels = pruneWhitelistLabels(nextLabels, state.whitelist);
      writeJsonValue(STORAGE.whitelistLabels, state.whitelistLabels);
    }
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

  function getPageOwnerInfo() {
    const initial = getPageInitialState();
    const videoData = initial.videoData || {};
    const domOwner = getPrimaryDomOwnerInfo();
    const domMid = String(domOwner.mid || domOwner.uid || "").trim();
    if (domMid) {
      return {
        mid: domMid,
        uid: String(domOwner.uid || domMid),
        name: cleanOwnerName(domOwner.name),
        username: String(domOwner.username || ""),
      };
    }
    const currentBvidMatch = location.pathname.match(/\/video\/(BV[\w]+)/i);
    const currentBvid = currentBvidMatch ? currentBvidMatch[1].toUpperCase() : "";
    const initialBvid = String(videoData.bvid || initial.bvid || "").toUpperCase();
    const initialMatchesPage = !currentBvid || (initialBvid && initialBvid === currentBvid);
    const owner = initialMatchesPage ? getInitialOwnerInfo(initial, videoData) : {};
    const mid = String(owner.mid || owner.uid || (initialMatchesPage ? videoData.mid : "") || "").trim();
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
    const domName = document.querySelector(".up-name, .upname, .up-detail-top a, .up-detail a")?.textContent;
    return { mid: "", uid: "", name: cleanOwnerName(domName), username: "" };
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
    return { mid, uid: mid, name, username: "" };
  }

  function findDomOwnerNameByMid(mid) {
    const ownerMid = String(mid || "").trim();
    if (!ownerMid) return "";
    const anchors = Array.from(document.querySelectorAll(`a[href*='space.bilibili.com/${ownerMid}']`));
    for (const anchor of anchors) {
      if (isNonOwnerSpaceAnchor(anchor)) continue;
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

  function getPageTitle() {
    const titleSelectors = [
      "h1.video-title",
      ".video-title",
      ".media-title",
      ".tit",
      "h1",
    ];
    for (const selector of titleSelectors) {
      const el = document.querySelector(selector);
      const text = el && getElementTitleText(el);
      if (text) return text;
    }
    return document.title;
  }

  function getBilibiliCollectionTitle() {
    if (isOfficialBangumiPage()) return "";
    const selectors = [
      ".video-pod__header a[href*='/channel/collectiondetail'][title]",
      ".video-pod__header a[href*='/channel/collectiondetail']",
      "#multi_page a[href*='/channel/collectiondetail'][title]",
      ".video-pod__item.simple .simple-base-item.active.head .title[title]",
      ".bpx-player-ctrl-eplist-episodes-title.bpx-state-multi-active-item .bpx-player-ctrl-eplist-episodes-title-text",
    ];
    for (const selector of selectors) {
      const element = document.querySelector(selector);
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

  function getElementTitleText(element) {
    const attrTitleRaw = String(element && element.getAttribute("title") || "").replace(/\s+/g, " ").trim();
    const visibleTitleRaw = String(element && element.textContent || "").replace(/\s+/g, " ").trim();
    const attrTitle = normalizeTitleText(attrTitleRaw);
    const visibleTitle = normalizeTitleText(visibleTitleRaw);
    if (!visibleTitle) return attrTitle;
    if (!attrTitle) return visibleTitle;
    if (isTitleMetaTag(attrTitle) && !isTitleMetaTag(visibleTitle)) return visibleTitleRaw;
    return visibleTitle.length > attrTitle.length + 4 ? visibleTitleRaw : attrTitleRaw;
  }

  function getSeriesTitle() {
    const liveOfficialTitle = getOfficialBangumiMediaTitleFromDom();
    if (liveOfficialTitle) return liveOfficialTitle;
    const initial = getPageInitialState();
    const mediaInfo = initial.mediaInfo || initial.media_info || {};
    const epInfo = initial.epInfo || initial.ep_info || {};
    const candidates = [
      mediaInfo.title,
      mediaInfo.name,
      mediaInfo.season_title,
      mediaInfo.seasonTitle,
      initial.season_title,
      initial.seasonTitle,
      epInfo.season_title,
      epInfo.seasonTitle,
      document.querySelector(".media-title, .media-info-title, .media-name")?.textContent,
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
      .replace(/[（(]\s*0*[0-9]{1,3}(?:\.[0-9]+)?\s*\/\s*0*[0-9]{1,3}(?:\.[0-9]+)?\s*[）)]/g, "")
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
    const mediaIdentity = `${getOfficialBangumiMediaIdFromDom()}|${getSeriesTitle()}`;
    const cached = state.officialBangumiPlayingSection;
    if (cached && (cached.href !== href || cached.mediaIdentity !== mediaIdentity)) state.officialBangumiPlayingSection = null;
    const routeEpisodeId = location.pathname.match(/\/bangumi\/play\/ep(\d+)/i)?.[1] || "";
    const nodes = Array.from(document.querySelectorAll("[class*='SectionPanel_panel'] a[href*='/bangumi/play/ep']"));
    const sectionTitles = new Set();
    for (const node of nodes) {
      if (!isVisible(node)) continue;
      const episodeId = String(node.getAttribute("href") || "").match(/\/bangumi\/play\/ep(\d+)(?:[/?#]|$)/i)?.[1] || "";
      // A selected tab only says which list is being browsed. On ss routes,
      // the playing item is the only DOM evidence of the history-resumed EP.
      if (routeEpisodeId ? episodeId !== routeEpisodeId : !node.matches("[class*='EpisodeVirtualList_activeItem'], [class*='EpisodeVirtualList_activeNumber']")) continue;
      const panel = node.closest("[class*='SectionPanel_panel']");
      const title = stripOfficialBangumiProgressSuffix(panel?.querySelector("h3")?.textContent);
      if (title) sectionTitles.add(title);
    }
    if (sectionTitles.size === 1) state.officialBangumiPlayingSection = { href, mediaIdentity, title: [...sectionTitles][0] };
    // Virtual lists unmount the playing item when scrolled or while another tab
    // is browsed. Keep its confirmed section until playback or route changes.
    return state.officialBangumiPlayingSection?.title || "";
  }

  function extractOfficialBangumiSectionTitleFromPageTitle(rawTitle = getPageTitle(), seriesTitle = getSeriesTitle()) {
    const raw = normalizeTitleText(rawTitle);
    const series = normalizeTitleText(seriesTitle);
    if (!raw || !series || !raw.toLowerCase().startsWith(series.toLowerCase())) return "";
    let remainder = raw.slice(series.length)
      .replace(/^[\s\-~～〜－–—―|｜·・•、，,;；:：／/]+/, "")
      .replace(/^[#＃]\s*0*\d{1,3}(?:\.\d+)?\s*/i, "")
      .trim();
    // Always strip explicit episode markers (第N话 / N集).
    remainder = remainder.replace(/(?:第\s*)?0*\d{1,3}(?:\.\d+)?\s*(?:话|話|集)\s*$/i, "").trim();
    // Strip bare trailing episode numbers only after CJK so OVA2 / 电影1-style
    // ASCII+digit labels are preserved, while "元祖迷你42" still cleans to 元祖迷你.
    remainder = remainder.replace(/(.*[\u3400-\u9fff\u3040-\u30ff\u31f0-\u31ff])(?:第\s*)?0*\d{1,3}(?:\.\d+)?\s*$/u, "$1").trim();
    return remainder;
  }
