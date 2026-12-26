  function removeSubjectInfoPanel() {
    cancelSubjectInfoSyncRetry();
    const box = document.getElementById(SUBJECT_INFO_ID);
    if (box) box.remove();
    clearSubjectSideLayout();
  }

  function scheduleSubjectInfoSyncRetry() {
    if (subjectInfoSyncTimer || !isSupportedWatchPage()) return;
    subjectInfoSyncTimer = window.setTimeout(() => {
      subjectInfoSyncTimer = 0;
      syncSubjectInfoPanel();
    }, 900);
  }

  function cancelSubjectInfoSyncRetry() {
    if (!subjectInfoSyncTimer) return;
    window.clearTimeout(subjectInfoSyncTimer);
    subjectInfoSyncTimer = 0;
  }

  function syncCharacterStrip() {
    if (!state.characterStripEnabled || !shouldRenderFullPanel()) {
      removeCharacterStrip();
      return;
    }
    if (!state.subjectId) ensureOfficialCharacterStripPreview();
    if (!getCharacterStripSubjectId() || !getCharacterStripSubject()) {
      // The host can survive SPA navigation even when the next preview fails.
      removeCharacterStrip();
      return;
    }

    const host = findCharacterStripInsertHost();
    if (!host) {
      scheduleCharacterStripSyncRetry();
      return;
    }
    cancelCharacterStripSyncRetry();

    let strip = document.getElementById(CHARACTER_STRIP_ID);
    if (!strip) {
      strip = document.createElement("section");
      strip.id = CHARACTER_STRIP_ID;
    }

    const subjectInfo = document.getElementById(SUBJECT_INFO_ID);
    const shouldFollowSubjectInfo = subjectInfo
      && subjectInfo.parentElement
      && !subjectInfo.classList.contains("biligumi-subject-sidebar");
    if (shouldFollowSubjectInfo && strip.previousElementSibling !== subjectInfo) {
      subjectInfo.insertAdjacentElement("afterend", strip);
    } else if (host.mode === "after" && strip.previousElementSibling !== host.node && !shouldFollowSubjectInfo) {
      host.node.insertAdjacentElement("afterend", strip);
    } else if (host.mode === "before" && strip.nextElementSibling !== host.node) {
      host.node.parentElement.insertBefore(strip, host.node);
    }

    updatePanelHtml(strip, renderCharacterStrip(), true);
  }

  function ensureOfficialCharacterStripPreview() {
    if (state.routeRefreshPending || !state.characterStripEnabled || state.subjectId || !isOfficialBangumiPage()) return;
    const keyword = getOfficialBangumiCharacterKeyword();
    if (!keyword) return;
    const key = normalizeBindingToken(keyword);
    if (state.previewCharacterKey === key && state.previewCharacterBusy?.canContinue?.()) return;
    if (state.previewSubject && state.previewCharacterKey === key) return;
    // The media link can change before its text. Retire a completed preview
    // for the previous title even when the replacement search fails.
    if (state.previewSubject) {
      state.previewSubject = null;
      state.previewImageRelayBase = "";
      state.previewCharacters = [];
      state.previewCharacterError = "";
      removeCharacterStrip();
    }
    if (state.previewCharacterFailedKey === key) return;

    // A refresh after an account or relay setting change must not join the
    // old preview, even if the page and normalized title stayed the same.
    const route = routeRefreshSeq;
    const accountVersion = state.accountVersion;
    const automatic = state.apiRelayAutoFallbackEnabled;
    const relayScope = createBgmApiRelayScope();
    state.previewCharacterBusy = relayScope;
    state.previewCharacterKey = key;
    state.previewCharacterFailedKey = "";
    const isCurrent = () => state.previewCharacterBusy === relayScope && state.previewCharacterKey === key
      && state.accountVersion === accountVersion && state.apiRelayAutoFallbackEnabled === automatic
      && route === routeRefreshSeq && !state.subjectId && state.characterStripEnabled && isOfficialBangumiPage()
      && normalizeBindingToken(getOfficialBangumiCharacterKeyword()) === key;
    relayScope.canContinue = isCurrent;
    bgmRequest("/v0/search/subjects?limit=1", {
      method: "POST",
      body: { keyword, sort: "match", filter: { type: [2] } },
      dedup: true,
      relayScope,
    })
      .then(async (response) => {
        if (!isCurrent()) return;
        const subject = response && Array.isArray(response.data) ? response.data[0] : null;
        if (!subject || !Number.isSafeInteger(subject.id) || subject.id <= 0) {
          state.previewCharacterFailedKey = key;
          return;
        }
        const charactersResult = await loadSubjectCharacters(subject.id, relayScope);
        if (!isCurrent()) return;
        state.previewSubject = subject;
        state.previewImageRelayBase = relayScope.imageRelayBase || "";
        state.previewCharacters = charactersResult.characters;
        state.previewCharacterError = charactersResult.error;
        if (!charactersResult.characters.length && charactersResult.error) state.previewCharacterFailedKey = key;
      })
      .catch((error) => {
        if (!isCurrent()) return;
        state.previewSubject = null;
        state.previewImageRelayBase = "";
        state.previewCharacters = [];
        state.previewCharacterError = error && error.message ? error.message : "角色信息读取失败";
        state.previewCharacterFailedKey = key;
      })
      .finally(() => {
        if (state.previewCharacterBusy !== relayScope) return;
        state.previewCharacterBusy = false;
        syncCharacterStrip();
      });
  }

  function getOfficialBangumiCharacterKeyword() {
    const aiKeyword = state.aiTitles?.keyword();
    if (aiKeyword !== undefined) return aiKeyword;
    const mediaInfo = findOfficialBangumiMediaInfoNode();
    const titleEl = mediaInfo && (
      mediaInfo.querySelector("h1, h2, [class*='title'], [class*='Title'], [class*='mediaTitle']")
    );
    const fromNode = titleEl && (titleEl.getAttribute("title") || titleEl.textContent || "").trim();
    return cleanTitle(fromNode || getSeriesTitle() || state.pageTitle || getPageTitle());
  }

  function removeCharacterStrip() {
    cancelCharacterStripSyncRetry();
    const strip = document.getElementById(CHARACTER_STRIP_ID);
    if (strip) strip.remove();
  }

  function scheduleCharacterStripSyncRetry() {
    if (characterStripSyncTimer || !isSupportedWatchPage()) return;
    characterStripSyncTimer = window.setTimeout(() => {
      characterStripSyncTimer = 0;
      syncCharacterStrip();
    }, 900);
  }

  function cancelCharacterStripSyncRetry() {
    if (!characterStripSyncTimer) return;
    window.clearTimeout(characterStripSyncTimer);
    characterStripSyncTimer = 0;
  }

  function captureFailedSubjectImageRetry() {
    if (!state.subjectId || (!state.subjectInfoPanelEnabled && !state.characterStripEnabled)) return;
    // Preserved DOM nodes keep failed requests even when the same URLs are
    // rendered again. Only retry images already broken at the user's click.
    const selector = `#${SUBJECT_INFO_ID} img.biligumi-subject-cover, #${CHARACTER_STRIP_ID} img.biligumi-character-cover`;
    const failed = Array.from(document.querySelectorAll(selector))
      .filter(image => image.complete && !image.naturalWidth && image.src)
      .map(image => ({ image, src: image.src }));
    if (!failed.length) return;
    const subjectId = state.subjectId;
    const route = captureRouteContext();
    return () => {
      if (!isRouteContextCurrent(route) || state.subjectId !== subjectId) return;
      for (const { image, src } of failed) {
        if (image.isConnected && image.complete && !image.naturalWidth && image.src === src) image.src = src;
      }
    };
  }

  function renderSubjectInfoPanel() {
    const rows = getSubjectInfoRows();
    const isOfficialCompact = isOfficialBangumiPage();
    const subjectName = state.subject ? displaySubjectName(state.subject) : "Bangumi";
    const safeSubjectId = Number(state.subjectId) || 0;
    const bangumiUrl = `${BGM_WEB_BASE}/subject/${safeSubjectId}`;
    const image = getBestSubjectCover(state.subject, state.subjectImageRelayBase);
    const body = rows.length
      ? rows.map(renderSubjectInfoRow).join("")
      : `<div class="biligumi-subject-info-row"><div class="biligumi-subject-info-value">暂时没有条目信息。</div></div>`;
    if (isOfficialCompact) {
      return `
        <div class="biligumi-subject-info-main">
          <div class="biligumi-subject-info-head">
            <div class="biligumi-subject-info-title">条目信息</div>
            <a class="biligumi-subject-info-more" href="${bangumiUrl}" target="_blank" rel="noreferrer" title="${escapeHtml(subjectName)}">更多</a>
          </div>
          <div class="biligumi-subject-info-box">
            ${body}
          </div>
        </div>
      `;
    }
    return `
      <div class="biligumi-subject-cover-wrap">
        <a href="${bangumiUrl}" target="_blank" rel="noreferrer" title="${escapeHtml(subjectName)}">
          ${image
            ? `<img class="biligumi-subject-cover" src="${escapeHtml(image)}" alt="${escapeHtml(subjectName)}" loading="lazy">`
            : `<div class="biligumi-subject-cover biligumi-subject-cover-placeholder">?</div>`}
        </a>
        <div class="biligumi-subject-name">${escapeHtml(subjectName)}</div>
      </div>
      <div class="biligumi-subject-info-main">
        <div class="biligumi-subject-info-head">
          <div class="biligumi-subject-info-title">条目信息</div>
          <a class="biligumi-subject-info-more" href="${bangumiUrl}" target="_blank" rel="noreferrer" title="${escapeHtml(subjectName)}">更多</a>
        </div>
        <div class="biligumi-subject-info-box">
          ${body}
        </div>
      </div>
    `;
  }

  function getBestSubjectCover(subject, relayBase = "") {
    const images = subject && subject.images ? subject.images : {};
    const image = images.large || images.common || images.medium || images.grid || images.small || "";
    return getBgmImageUrl(image, relayBase);
  }

  function getSubjectInfoRows() {
    const infobox = state.subject && Array.isArray(state.subject.infobox) ? state.subject.infobox : [];
    const rows = infobox
      .filter((item) => item && item.key && item.value != null)
      .map((item) => ({ key: String(item.key), value: item.value }));
    const mergedRows = mergeSubjectInfoRows(rows, state.subjectInfoWebRows || []);
    if (!isOfficialBangumiPage()) return mergedRows;
    const startIndex = mergedRows.findIndex((item) => isDirectorInfoKey(item.key));
    return startIndex >= 0 ? mergedRows.slice(startIndex) : mergedRows;
  }

  function mergeSubjectInfoRows(apiRows, webRows) {
    const rows = Array.isArray(apiRows) ? [...apiRows] : [];
    const seenKeys = new Set(rows.map((item) => normalizeSubjectInfoKey(item && item.key)));
    (Array.isArray(webRows) ? webRows : []).forEach((item) => {
      const key = normalizeSubjectInfoKey(item && item.key);
      if (!key || seenKeys.has(key) || item.value == null) return;
      rows.push({ key: String(item.key), value: item.value });
      seenKeys.add(key);
    });
    return rows;
  }

  function normalizeSubjectInfoKey(key) {
    return String(key || "")
      .replace(/[：:]\s*$/, "")
      .replace(/\s+/g, "")
      .trim();
  }

  function isDirectorInfoKey(key) {
    return /^(?:导演|導演|監督|总导演|總導演|総監督)$/.test(String(key || "").trim());
  }

  function renderSubjectInfoRow(item) {
    return `
      <div class="biligumi-subject-info-row">
        <div class="biligumi-subject-info-key">${escapeHtml(item.key)}:</div>
        <div class="biligumi-subject-info-value">${renderSubjectInfoValue(item.value)}</div>
      </div>
    `;
  }

  function renderSubjectInfoValue(value) {
    if (Array.isArray(value)) {
      return value.map(renderSubjectInfoAtom).filter(Boolean).join('<span class="biligumi-subject-info-sep">、</span>');
    }
    return renderSubjectInfoAtom(value);
  }

  function renderSubjectInfoAtom(value) {
    if (value == null) return "";
    if (typeof value === "object") {
      const text = String(value.v || value.value || value.name || value.title || value.k || "").trim();
      if (!text) return "";
      const href = getSubjectInfoHref(value.href || value.url || value.k || text);
      return href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noreferrer">${escapeHtml(text)}</a>` : renderLinkedSubjectInfoText(text);
    }
    const text = String(value || "").trim();
    if (!text) return "";
    const href = getSubjectInfoHref(text);
    return href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noreferrer">${escapeHtml(text)}</a>` : renderLinkedSubjectInfoText(text);
  }

  function renderLinkedSubjectInfoText(text) {
    const value = String(text || "");
    const exactHref = getSubjectInfoLinkByText(value);
    if (exactHref) {
      return `<a href="${escapeHtml(exactHref)}" target="_blank" rel="noreferrer">${escapeHtml(value)}</a>`;
    }
    const entries = getSubjectInfoLinkEntries();
    if (!entries.length) return escapeHtml(value);
    const matches = [];
    entries.forEach((entry) => {
      if (entry.text.length < 2) return;
      let start = 0;
      while (start < value.length) {
        const index = value.indexOf(entry.text, start);
        if (index < 0) break;
        matches.push({ index, end: index + entry.text.length, ...entry });
        start = index + entry.text.length;
      }
    });
    matches.sort((a, b) => a.index - b.index || b.text.length - a.text.length);
    const picked = [];
    let cursor = 0;
    matches.forEach((match) => {
      if (match.index < cursor) return;
      picked.push(match);
      cursor = match.end;
    });
    if (!picked.length) return escapeHtml(value);
    let html = "";
    let offset = 0;
    picked.forEach((match) => {
      html += escapeHtml(value.slice(offset, match.index));
      html += `<a href="${escapeHtml(match.href)}" target="_blank" rel="noreferrer">${escapeHtml(value.slice(match.index, match.end))}</a>`;
      offset = match.end;
    });
    html += escapeHtml(value.slice(offset));
    return html;
  }

  function getSubjectInfoLinkByText(text) {
    const links = state.subjectInfoLinks || {};
    return links[normalizeSubjectInfoLinkText(text)] || "";
  }

  function getSubjectInfoLinkEntries() {
    const links = state.subjectInfoLinks || {};
    return Object.entries(links)
      .map(([text, href]) => ({ text, href }))
      .filter((entry) => entry.text && entry.href)
      .sort((a, b) => b.text.length - a.text.length);
  }

  function normalizeSubjectInfoLinkText(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  function getSubjectInfoHref(value) {
    const text = String(value || "").trim();
    if (/^https?:\/\//i.test(text)) return text;
    if (/^\/?(?:subject|person|character|ep|index|wiki)\//i.test(text)) {
      return `${BGM_WEB_BASE}/${text.replace(/^\/+/, "")}`;
    }
    return "";
  }

  function findSubjectInfoInsertHost() {
    const officialHost = findOfficialSubjectInfoInsertHost();
    if (officialHost) return officialHost;
    const sideHost = findPlayerSideSubjectHost();
    if (sideHost) return sideHost;
    clearSubjectSideLayout();
    return findLeftContentInsertHost();
  }

  function findOfficialSubjectInfoInsertHost() {
    if (!isOfficialBangumiPage()) return null;
    clearSubjectSideLayout();
    const mediaInfo = findOfficialBangumiMediaInfoNode();
    if (mediaInfo && mediaInfo.parentElement && isVisible(mediaInfo)) {
      return {
        node: mediaInfo,
        mode: "after",
        officialCompact: true,
      };
    }
    return null;
  }

  function findPlayerSideSubjectHost() {
    if (isOfficialBangumiPage()) return null;
    const player = document.querySelector("#playerWrap");
    const leftContainer = player && player.parentElement && player.parentElement.closest(".left-container");
    if (!isVisible(player) || !isVisible(leftContainer)) return null;
    const rect = leftContainer.getBoundingClientRect();
    if (rect.width < 620) return null;
    return { node: player, mode: "before", sideLayout: true, layoutContainer: leftContainer };
  }

  function syncSubjectSideLayout(host) {
    clearSubjectSideLayout(host && host.layoutContainer);
    if (host && host.sideLayout && host.layoutContainer) {
      host.layoutContainer.classList.add("biligumi-subject-side-layout");
    }
  }

  function clearSubjectSideLayout(except) {
    document.querySelectorAll(".biligumi-subject-side-layout").forEach((node) => {
      if (node !== except) node.classList.remove("biligumi-subject-side-layout");
    });
  }

  function findLeftContentInsertHost() {
    if (isOfficialBangumiPage()) {
      const officialSelectors = [
        ".media-info",
        ".media-info-wrp",
        ".media-info-wrap",
        ".media-info-container",
        ".media-desc",
        ".media-title",
        ".media-name",
        ".left-container-under-player",
        ".video-info-container",
        ".video-info",
        ".player-left-components",
        "[class*='under-player']",
        "[class*='video-info']",
        ".bangumi-info",
        ".bangumi-title",
        "[class*='media-info']",
        "[class*='bangumi-info']",
        "[class*='season-info']",
      ];
      for (const selector of officialSelectors) {
        const node = document.querySelector(selector);
        if (isVisible(node)) return { node, mode: "after" };
      }
    }

    const contentSelectors = [
      ".video-toolbar-container",
      ".left-container-under-player",
      ".video-info-container",
      ".video-info",
      "#viewbox_report",
      "#arc_toolbar_report",
      "[class*='under-player']",
      "[class*='video-info']",
      "[class*='toolbar']",
    ];
    for (const selector of contentSelectors) {
      const node = document.querySelector(selector);
      if (isVisible(node)) return { node, mode: "after" };
    }

    const tagSelectors = [
      ".video-tag-container",
      ".tag-panel",
      "[class*='video-tag']",
      "[class*='VideoTag']",
    ];
    for (const selector of tagSelectors) {
      const node = document.querySelector(selector);
      if (isVisible(node)) return { node, mode: "after" };
    }

    const commentSelectors = [
      "#comment",
      ".reply-warp",
      ".reply-wrap",
      ".comment-container",
      ".bili-comment-container",
      ".bb-comment",
      "[class*='comment']",
      "[class*='Comment']",
    ];
    for (const selector of commentSelectors) {
      const node = document.querySelector(selector);
      if (node && node.parentElement && isVisible(node)) return { node, mode: "before" };
    }

    return null;
  }

  function findCharacterStripInsertHost() {
    if (!isOfficialBangumiPage()) return findLeftContentInsertHost();

    const mediaInfo = findOfficialBangumiMediaInfoNode();
    if (mediaInfo && mediaInfo.parentElement && isVisible(mediaInfo)) {
      return { node: mediaInfo, mode: "after" };
    }

    const commentSelectors = [
      "#comment",
      ".reply-warp",
      ".reply-wrap",
      ".comment-container",
      ".bili-comment-container",
      "[class*='comment']",
      "[class*='Comment']",
    ];
    for (const selector of commentSelectors) {
      const node = document.querySelector(selector);
      if (node && node.parentElement && isVisible(node)) return { node, mode: "before" };
    }

    const player = findOfficialBangumiPlayerNode();
    if (player && player.parentElement && isVisible(player)) {
      return { node: player, mode: "after" };
    }

    return findLeftContentInsertHost();
  }

  function findOfficialBangumiMediaInfoNode() {
    const scopedSelectors = [
      ".player-left-components [class*='mediaInfoWrap']",
      ".player-left-components [class*='mediainfo']",
      ".player-left-components .media-info",
      ".player-left-components .media-info-wrp",
      ".player-left-components .media-info-wrap",
      ".player-left-components .media-info-container",
      ".player-left-components .media-desc",
    ];
    for (const selector of scopedSelectors) {
      const nodes = Array.from(document.querySelectorAll(selector)).filter(isVisible);
      if (nodes.length) return nodes[nodes.length - 1];
    }

    const fallbackSelectors = [
      "[class*='mediaInfoWrap']",
      "[class*='mediainfo']",
      ".media-info",
      ".media-info-wrp",
      ".media-info-wrap",
      ".media-info-container",
    ];
    for (const selector of fallbackSelectors) {
      const nodes = Array.from(document.querySelectorAll(selector)).filter(isVisible);
      if (nodes.length) return nodes[nodes.length - 1];
    }
    return null;
  }

  function findOfficialBangumiPlayerNode() {
    const candidates = [
      "#playerWrap",
      "#bilibili-player",
      ".bpx-player-container",
      "[class*='player-wrap']",
      "[class*='PlayerWrap']",
    ];
    for (const selector of candidates) {
      const node = document.querySelector(selector);
      if (!isVisible(node)) continue;
      const wrapper = node.closest("#playerWrap, [class*='player-wrap'], [class*='PlayerWrap']");
      return wrapper && wrapper.parentElement ? wrapper : node;
    }
    return null;
  }

  function renderCharacterStrip() {
    const subject = getCharacterStripSubject();
    const subjectId = getCharacterStripSubjectId();
    const subjectName = subject ? displaySubjectName(subject) : "Bangumi";
    const safeSubjectId = Number(subjectId) || 0;
    const bangumiCharactersUrl = `${BGM_WEB_BASE}/subject/${safeSubjectId}/characters`;
    const characters = getDisplayCharacters();
    const body = characters.length
      ? `<div class="biligumi-character-list">${characters.map(renderCharacterCard).join("")}</div>`
      : `<div class="biligumi-character-empty">${escapeHtml(getCharacterStripError() || "暂时没有角色/CV 信息。")}</div>`;
    return `
      <div class="biligumi-character-head">
        <div class="biligumi-character-title">角色 / CV</div>
        <a class="biligumi-character-more" href="${bangumiCharactersUrl}" target="_blank" rel="noreferrer" title="${escapeHtml(subjectName)}">更多</a>
      </div>
      ${body}
    `;
  }

  function getDisplayCharacters() {
    const source = state.subjectId ? state.characters : state.previewCharacters;
    const characters = Array.isArray(source) ? source : [];
    return characters
      .filter((character) => character && character.name)
      .slice(0, 12);
  }

  function getCharacterStripSubjectId() {
    return state.subjectId || (state.previewSubject && state.previewSubject.id) || null;
  }

  function getCharacterStripSubject() {
    return state.subject || state.previewSubject || null;
  }

  function getCharacterStripError() {
    return state.subjectId ? state.characterError : state.previewCharacterError;
  }

  function getDisplayCharacterActors(character) {
    const actors = character && Array.isArray(character.actors) ? character.actors : [];
    return actors
      .filter((actor) => actor && actor.name)
      .slice()
      .sort((left, right) => {
        const leftOrder = Number.isFinite(left._biligumiOrder) ? left._biligumiOrder : Number.MAX_SAFE_INTEGER;
        const rightOrder = Number.isFinite(right._biligumiOrder) ? right._biligumiOrder : Number.MAX_SAFE_INTEGER;
        return leftOrder - rightOrder;
      });
  }

  function getDisplayCharacterActorGroups(character) {
    const actors = getDisplayCharacterActors(character);
    const fallbackLabel = "CV";
    const groups = [];
    const groupsByLabel = new Map();
    actors.forEach((actor) => {
      const label = String(actor._biligumiRelation || "").trim() || fallbackLabel;
      let group = groupsByLabel.get(label);
      if (!group) {
        group = { label, actors: [] };
        groupsByLabel.set(label, group);
        groups.push(group);
      }
      group.actors.push(actor);
    });
    return groups;
  }

  function renderCharacterCard(character) {
    const actorGroups = getDisplayCharacterActorGroups(character);
    const image = getBestCharacterImage(character);
    const characterId = Number(character.id) || 0;
    const characterUrl = characterId ? `${BGM_WEB_BASE}/character/${characterId}` : "";
    const actorGroupsHtml = actorGroups.length
      ? actorGroups.map((group) => {
          const actorNames = group.actors.map((actor) => String(actor.name));
          const actorHtml = group.actors
            .map((actor) => {
              const actorName = String(actor.name);
              const actorId = Number(actor.id) || 0;
              const actorUrl = actorId ? `${BGM_WEB_BASE}/person/${actorId}` : "";
              return actorUrl
                ? `<a href="${actorUrl}" target="_blank" rel="noreferrer">${escapeHtml(actorName)}</a>`
                : escapeHtml(actorName);
            })
            .join(" / ");
          return `<div class="biligumi-character-cv" title="${escapeHtml(actorNames.join(" / "))}">${escapeHtml(group.label)} ${actorHtml}</div>`;
        }).join("")
      : `<div class="biligumi-character-cv">CV 未录入</div>`;
    return `
      <div class="biligumi-character-card" title="${escapeHtml(character.name)}">
        ${characterUrl ? `<a href="${characterUrl}" target="_blank" rel="noreferrer">` : "<div>"}
          ${image
            ? `<img class="biligumi-character-cover" src="${escapeHtml(image)}" alt="${escapeHtml(character.name)}" loading="lazy">`
            : `<div class="biligumi-character-cover biligumi-character-placeholder">?</div>`}
        ${characterUrl ? "</a>" : "</div>"}
        ${characterUrl
          ? `<a class="biligumi-character-name" href="${characterUrl}" target="_blank" rel="noreferrer">${escapeHtml(character.name)}</a>`
          : `<div class="biligumi-character-name">${escapeHtml(character.name)}</div>`}
        <div class="biligumi-character-relation">${escapeHtml(character.relation || "角色")}</div>
        ${actorGroupsHtml}
      </div>
    `;
  }

  function getBestCharacterImage(character) {
    const images = character && character.images ? character.images : {};
    const source = images.large || images.medium || images.grid || images.small || "";
    const image = getBgmCharacterCoverUrl(source) || images.large || normalizeBgmImageUrl(images.medium) || images.grid || normalizeBgmImageUrl(images.small) || "";
    return getBgmImageUrl(image, state.subjectId ? state.subjectImageRelayBase : state.previewImageRelayBase);
  }

  function getBgmCharacterCoverUrl(url) {
    const value = normalizeBgmImageUrl(url);
    return value
      .replace(/\/pic\/crt\/[lgs]\//, "/pic/crt/m/")
      .replace(/\/pic\/crt\/m\//, "/pic/crt/m/");
  }

  function getBgmImageUrl(url, relayBase = "") {
    const value = String(url || "");
    if (!value || !Object.values(BGM_API_RELAYS).includes(relayBase)) return value;
    try {
      const image = new URL(value);
      if (!/^https?:$/.test(image.protocol) || image.hostname !== "lain.bgm.tv" || image.port || image.username || image.password) return value;
      const path = image.pathname.replace(/^\/r\/(?:100|200|400)\//, "/");
      if (!/^\/pic\/(?:crt|cover)\//.test(path)) return value;
      // The relay serves /pic/... bytes; its /v0/.../image endpoint redirects.
      return `${relayBase}${path}${image.search}`;
    } catch (_error) {
      return value;
    }
  }

  function normalizeBgmImageUrl(url) {
    return String(url || "").replace(/\/r\/(?:100|200|400)\//, "/");
  }

  function shouldRenderFullPanel(whitelist) {
    return isWhitelistedPage(whitelist) || isOfficialBangumiPage() || (isNonMainPreviewPage(whitelist) && Boolean(state.subjectId));
  }

  async function isAutoWatchPageAllowed() {
    // Storage notifications may lag behind a save in another tab. Recheck
    // under the binding lock before recording a fragment, marking or retrying.
    const [whitelist, paused, thresholds] = await Promise.all([
      isOfficialBangumiPage() ? null : readValueFresh(STORAGE.whitelist, "[]"),
      readJsonValueFresh(STORAGE.disabledAutoProgressVideos, {}),
      readJsonValueFresh(STORAGE.autoWatchThresholds, {}),
    ]);
    if (whitelist !== null && !shouldRenderFullPanel(parseList(storedWhitelistText(whitelist)))) return false;
    if (isCurrentVideoAutoProgressDisabled({ paused: normalizeStoredMap(paused, initialBoolean) })) return false;
    // Invalidate a stale observation without blocking a later crossing of
    // the new threshold or changing a draft in the settings dialog.
    const threshold = getAutoWatchThreshold();
    applyStoredAutoWatchThresholds(thresholds);
    return threshold === getAutoWatchThreshold() && !state.waitingForOwnerCard;
  }

  function shouldAutoShowOfficialBangumiPanel() {
    return isOfficialBangumiPage();
  }
