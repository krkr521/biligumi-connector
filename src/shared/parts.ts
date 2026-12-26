import type { Episode, EpisodeSegment, VideoPart, VideoPartRange } from "../types/episodes";

export type {
  getCurrentAvEpisodePart,
  getCurrentLongVideoPartBindingKey,
  getCurrentLongVideoRangeGroupContext,
  getCurrentVideoPartContext,
  getEpisodeLabelLocalNo,
  getLongVideoEpisodeSegment,
  getLongVideoOwnerKey,
  getLongVideoOwnerLabel,
  getLongVideoPartCacheKey,
  getVideoPartListNodes,
  getVideoPartNodeBvid,
  getVideoPartNodeHref,
  getVideoPartNodeTitle,
  isActiveVideoPartNode,
  isCurrentVideoLabel,
  isExplicitLongVideoPartRange,
  parseLongVideoPartTitle,
  selectLongVideoEpisodeSegment,
};

declare namespace getVideoPartListNodes {
  let rowOwners: WeakMap<Element, { bvid: string; identity: string }> | undefined;
}

declare namespace isCurrentVideoLabel {
  let owners: WeakMap<Element, { bvid: string; text: string }> | undefined;
}

type ParsedPart = VideoPartRange & { seasonNo: number; rangeLabel: string };
type RangeGroup = {
  key: string;
  sourceSignature: string;
  bvid: string;
  seasonNo: number;
  groupStart: number;
  groupEnd: number;
  partCount: number;
};

declare const parseChineseNumber: typeof import("./collection-layout").parseChineseNumber;
declare const parseCollectionPartTitle: typeof import("./collection-layout").parseCollectionPartTitle;
declare const getCollectionMappingRules: typeof import("./collection-layout").getCollectionMappingRules;
declare const getCollectionPartRows: typeof import("./collection-layout").getCollectionPartRows;
declare const getQualifiedCollectionPartRows: typeof import("./collection-layout").getQualifiedCollectionPartRows;
declare const hasMultipleEpisodeLabels: typeof import("./titles").hasMultipleEpisodeLabels;
declare const normalizeEpisodeSeparators: typeof import("./titles").normalizeEpisodeSeparators;
declare const stripTrailingDurationText: typeof import("./episodes").stripTrailingDurationText;
declare const getCurrentPartNoFromUrl: typeof import("./episodes").getCurrentPartNoFromUrl;
declare const getNormalEpisodes: typeof import("./episodes").getNormalEpisodes;
declare const getLongVideoOwnerInfo: typeof import("./long-video").getLongVideoOwnerInfo;

  function parseLongVideoPartTitle(value: string): ParsedPart | null {
    const text = normalizeEpisodeSeparators(value).replace(/\s+/g, " ").trim();
    if (!text) return null;
    // Match a compact season range as one token. This rejects "第1-5季"
    // while letting the hyphen in "S1 - 第一季" separate two full markers.
    const markers = text.matchAll(/(?<![A-Z0-9])(?:SEASON|S)\s*0*(\d{1,2})(?!\d)|(?<![零〇一二两兩三四五六七八九十百\d])(?:第\s*)?([零〇一二两兩三四五六七八九十百\d]{1,4})\s*(?:([-~至到])\s*(?:第\s*)?[零〇一二两兩三四五六七八九十百\d]{1,4}\s*)?季/gi);
    const [marker, ...others] = markers;
    if (!marker || marker[3]) return null;
    const seasonNo = parseChineseNumber(marker[1] || marker[2]);
    if (!Number.isInteger(seasonNo) || seasonNo <= 0 || seasonNo > 99) return null;
    if (others.some((next) => next[3] || parseChineseNumber(next[1] || next[2]) !== seasonNo)) return null;

    const chineseStyle = Boolean(marker[2]);
    const rangeLabelPrefix = chineseStyle ? `第${seasonNo}季` : `S${seasonNo}`;
    // Only punctuation and a paired wrapper may separate adjacent translations.
    // Stop at an episode range so a trailing translation cannot consume it.
    const wrappers: Record<string, string> = {
      "(": ")", "[": "]", "{": "}", "【": "】", "「": "」", "『": "』", "《": "》", "〈": "〉",
    };
    let rangeStart = marker.index + marker[0].length;
    // In "【S1】第一季", the first closing bracket belongs to S1. Consume
    // it only when the matching opener immediately precedes that marker.
    const firstOpening = text.slice(0, marker.index).trimEnd().at(-1);
    const firstClosing = text.slice(rangeStart).match(/^\s*(\S)/);
    if (firstOpening && firstClosing && wrappers[firstOpening] === firstClosing[1]) {
      rangeStart += firstClosing[0].length;
    }
    for (const next of others) {
      const opening = text.slice(rangeStart, next.index).replace(/^[\s/|·、,.:_-]+/, "").trimEnd();
      const end = next.index + next[0].length;
      if (!opening) {
        rangeStart = end;
        continue;
      }
      const closing = text.slice(end).match(/^\s*(\S)/);
      if (!closing || wrappers[opening] !== closing[1]) break;
      rangeStart = end + closing[0].length;
    }
    const remainder = text.slice(rangeStart).trim();
    const episodeToken = "([零〇一二两兩三四五六七八九十百\\d]+)";
    const quantifiedRange = remainder.match(new RegExp(
      `^(?:第\\s*)?${episodeToken}\\s*(?:话|話|集)\\s*[-~～–—至到]\\s*(?:第\\s*)?${episodeToken}\\s*(?:话|話|集)`,
      "i",
    ));
    const compactRange = quantifiedRange ? null : remainder.match(new RegExp(
      `^(?:(?:EPISODE|E|EP)\\.?\\s*|第\\s*)?${episodeToken}\\s*(?:[-~～–—至到]|to)\\s*(?:(?:SEASON|S)\\s*\\d+\\s*)?(?:(?:EPISODE|E|EP)\\.?\\s*|第\\s*)?${episodeToken}(?:\\s*(?:话|話|集))?`,
      "i",
    ));
    const rangeMatch = quantifiedRange || compactRange;
    if (rangeMatch) {
      const suffix = remainder.slice(rangeMatch[0].length);
      if (/^(?:[\d零〇一二两兩三四五六七八九十百]|\.\d)/.test(suffix) || hasMultipleEpisodeLabels(suffix, true)) return null;
      const episodeStart = parseChineseNumber(rangeMatch[1]);
      const episodeEnd = parseChineseNumber(rangeMatch[2]);
      if (episodeStart >= 0 && episodeEnd >= episodeStart && episodeEnd <= 9999) {
        return { seasonNo, episodeStart, episodeEnd, rangeLabel: `${rangeLabelPrefix} ${episodeStart}-${episodeEnd}` };
      }
      return null;
    }
    if (hasMultipleEpisodeLabels(text)) return null;

    const explicitSingle = remainder.match(new RegExp(`^(?:第\\s*)?${episodeToken}\\s*(?:话|話|集)`, "i"))
      || remainder.match(new RegExp(`^(?:EPISODE|E|EP)\\.?\\s*${episodeToken}(?!\\d)`, "i"));
    if (explicitSingle) {
      // A decimal episode or fragment cannot be truncated to an integer.
      if (/^\.\d/.test(remainder.slice(explicitSingle[0].length))) return null;
      const episodeNo = parseChineseNumber(explicitSingle[1]);
      if (episodeNo >= 0 && episodeNo <= 9999) {
        return { seasonNo, episodeStart: episodeNo, episodeEnd: episodeNo, rangeLabel: `${rangeLabelPrefix} ${episodeNo}-${episodeNo}` };
      }
      return null;
    }
    return { seasonNo, episodeStart: null, episodeEnd: null, rangeLabel: rangeLabelPrefix };
  }

  function getVideoPartNodeHref(node: Element): string | null {
    const direct = node?.getAttribute?.("href");
    if (direct) return direct;
    // The row and its link can wrap each other. Only use a one-to-one
    // wrapper, never a shared archive link around multiple rows.
    const child = node?.children?.length === 1 ? node.children[0] : null;
    const parent = node?.parentElement;
    const link = child?.tagName === "A" ? child
      : parent?.tagName === "A" && parent.children.length === 1 ? parent : null;
    const href = link?.getAttribute("href");
    // A query-only link supplies the P number. Its row still owns the BV.
    if (href && /^\?(?:[^#]*&)?p=/.test(href)) return href;
    return href && /^(?:(?:https?:)?\/\/[^/?#]+)?\/video\/BV\w+\/?(?:[?#]|$)/i.test(href) ? href : null;
  }

  function getVideoPartNodeBvid(node: Element, href = getVideoPartNodeHref(node), archive = ""): string | null {
    if (!node || typeof node.getAttribute !== "function") return "";
    let owner = "";
    for (const name of ["data-key", "data-bvid", "href"]) {
      const value = String((name === "href" ? href : node.getAttribute(name)) || "");
      const match = value.match(/^BV[\w]+$/i) || value.match(/\/video\/(BV[\w]+)(?:[/?#]|$)/i);
      if (!match) continue;
      const id = String(match[1] || match[0]).toUpperCase();
      // A recycled row can update its link before its data-key. When
      // scanning one BV, a conflict between two other BVs is still foreign.
      if (owner && owner !== id && (!archive || owner === archive || id === archive)) return null;
      owner = id;
    }
    return owner;
  }

  // Older players expose a standalone episode card or heading without a
  // part list. Remember its last observed archive until the site replaces
  // the node, changes its label or explicitly identifies the new upload.
  function isCurrentVideoLabel(node: Element, archive = getBvIdFromUrl()): boolean {
    if (!archive) return true;
    const bvid = archive.toUpperCase();
    let owner: string | null = "";
    for (let row: Element | null = node; row && owner === ""; row = row.parentElement) {
      owner = getVideoPartNodeBvid(row, row.getAttribute("href"), bvid);
    }
    if (owner === null || (owner && owner !== bvid)) return false;
    // Match the title the player exposes, not a sibling clock or badge.
    const text = getVideoPartNodeTitle(node);
    if (!text) return true;
    const labels = isCurrentVideoLabel.owners ||= new WeakMap();
    const prior = labels.get(node);
    if (prior && prior.text === text && prior.bvid !== bvid && !owner) return false;
    if (prior?.text !== text || prior.bvid !== bvid) labels.set(node, { bvid, text });
    return true;
  }

  function getArchivePartCount(bvid: string, initial = getPageInitialState()): number {
    // Mirror the page-state bridge. A UGC collection can leave a previous
    // archive's list mounted, so only use counts for the selected BV.
    const videoData = initial.videoData || initial.videoInfo || {};
    return bvid && String(videoData.bvid || initial.bvid || "").toUpperCase() === bvid
      ? Math.max(Array.isArray(videoData.pages) ? videoData.pages.length : 0, Number(videoData.videos) || 0)
      : 0;
  }

  function getVideoPartListNodes(archiveBvid = getBvIdFromUrl()): Element[] & { pendingCount?: number } {
    if (!document || typeof document.querySelectorAll !== "function") return [];
    const bvid = String(archiveBvid || "").toUpperCase();
    const initial = getPageInitialState();
    const pageCount = getArchivePartCount(bvid, initial);
    // Rows share an ancestor chain, but can carry their own BV. Keep even
    // empty parent results local to this scan as the SPA reuses menus.
    const parentOwners = new Map<Element, string | null>();
    const ownerBvid = (node: Element, href: string | null): string | null => {
      let owner = getVideoPartNodeBvid(node, href, bvid);
      const parent = node.parentElement;
      if (owner !== "" || !parent) return owner;
      const cached = parentOwners.get(parent);
      if (cached !== undefined) return cached;
      for (let current: Element | null = parent; current; current = current.parentElement) {
        owner = getVideoPartNodeBvid(current, current.getAttribute?.("href") || null, bvid);
        if (owner !== "") break;
      }
      parentOwners.set(parent, owner);
      return owner;
    };
    // Count the same rows used for selection, including wrapped rows but
    // excluding loading indicators and any separately nested menu.
    const menuRows = (list: Element, containerSelector = ".page-list") => {
      const rowSelector = containerSelector === ".page-list" ? ".page-item" : ".video-pod__item";
      return Array.from(list.querySelectorAll(rowSelector)).filter(row =>
        row.parentElement === list || row.closest(containerSelector) === list);
    };
    // A partial pages array can agree with a stale player menu. A dedicated
    // sidebar may identify its BV on the parent and have no links at all.
    const hasLaterPart = () => {
      for (const selector of [".multi-p", ".video-pod__list", ".bpx-player-ctrl-eplist-episodes-content"]) {
        for (const menu of document.querySelectorAll(selector)) {
          if (selector === ".multi-p" && bvid) {
            for (const list of menu.querySelectorAll(".page-list")) {
              const rows = menuRows(list);
              if (rows.length <= pageCount) continue;
              let owned = 0;
              for (const row of rows) {
                if (ownerBvid(row, getVideoPartNodeHref(row)) === bvid && ++owned > pageCount) return true;
              }
            }
          }
          for (const link of menu.querySelectorAll("[href*='p=']")) {
            const href = link.getAttribute("href");
            const part = Number(href?.match(/^[^#]*?[?&]p=(\d+)(?:[&#]|$)/)?.[1]);
            if (!Number.isSafeInteger(part) || part <= pageCount) continue;
            const row = link.closest(".page-item, .video-pod__item, .bpx-player-ctrl-eplist-multi-menu-item");
            if (!row || getVideoPartNodeHref(row) !== href) continue;
            const owner = ownerBvid(row, href);
            if (owner === bvid || owner === null) return true;
          }
        }
      }
      return false;
    };
    if (pageCount === 1) return hasLaterPart() ? Object.assign([], { pendingCount: 2 }) : [];
    // SPA navigation can leave the old player's unlabelled menu mounted
    // after the new BV and title arrive. Only remember rows actually used,
    // and allow a recycled node to represent a different CID or title.
    const rowOwners = getVideoPartListNodes.rowOwners ||= new WeakMap();
    const rowIdentity = (node: Element, text = node.textContent?.trim()) => node.getAttribute?.("data-cid") || text || "";
    const rememberList = (nodes: Element[], checkSelection = false) => {
      if (!bvid) return nodes;
      // A P switch can briefly highlight two rows. Without a URL P,
      // taking the first one would redirect playback to a different episode.
      // A row and its own active child still represent a single selection.
      if (checkSelection && nodes.filter(isActiveVideoPartNode).length > 1 && !getCurrentPartNoFromUrl()) {
        return Object.assign([], { pendingCount: Math.max(pageCount, nodes.length) });
      }
      let partial = pageCount > nodes.length;
      for (const node of nodes) {
        const text = node.textContent?.trim();
        const identity = rowIdentity(node, text);
        const previous = rowOwners.get(node);
        if (previous?.bvid !== bvid || previous.identity !== identity) rowOwners.set(node, { bvid, identity });
        if (pageCount && !partial && !text && !getVideoPartNodeTitle(node)) partial = true;
      }
      return partial ? Object.assign(nodes, { pendingCount: pageCount }) : nodes;
    };
    let pendingCount = 0;
    let loneSelectedPart = false;
    const pendingRows = () => Object.assign([], { pendingCount });
    const validList = (nodes: Element[], containerSelector: string): boolean => {
      if (!nodes.length || nodes.length > 500 || (pageCount && nodes.length > pageCount)) return false;
      if (containerSelector === ".video-pod__list" && nodes.some((node) => (
        typeof node.querySelector === "function" && node.querySelector(".single-p, .multi-p")
      ))) return false;
      // The player also keeps hidden menus for other UGC archives. Without an
      // owner, those menus cannot be attributed to the currently playing BV.
      const player = containerSelector === ".bpx-player-ctrl-eplist-episodes-content";
      if (player && pageCount && (nodes.length !== pageCount || hasLaterPart())) return false;
      const playerRequiresOwner = player
        && Array.from(document.querySelectorAll(".video-pod__list .video-pod__item")).some((node) => {
          const owner = getVideoPartNodeBvid(node);
          return (owner !== "" && owner !== bvid)
            || (typeof node.querySelector === "function" && node.querySelector(".single-p, .multi-p"));
        });
      let positions: number[] | undefined;
      let bareLinks = 0, unlinked = 0;
      const valid = nodes.every((node, index) => {
        const href = getVideoPartNodeHref(node);
        const match = href && href.match(/^[^#]*?[?&]p=([^&#]*)/);
        const bare = !match && href && /^(?:(?:https?:)?\/\/[^/?#]+)?\/video\/BV\w+\/?(?:[?#]|$)/i.test(href);
        if (match || bare) {
          const raw = match ? match[1] : "1";
          const part = /^\d+$/.test(raw) ? Number(raw) : 0;
          if (bare) bareLinks++;
          if (part !== index + 1) (positions ??= [])[index] = part;
        } else unlinked++;
        const owner = ownerBvid(node, href);
        if (owner === null) {
          pendingCount = Math.max(2, pendingCount, nodes.length, pageCount);
          return false;
        }
        if (owner) return owner === bvid;
        if (playerRequiresOwner || initial.archiveConflict) return false;
        const previous = rowOwners.get(node);
        return !previous || previous.bvid === bvid || previous.identity !== rowIdentity(node);
      });
      if (!valid) return false;
      // A dedicated part list can show just the selected row, with no
      // href or a bare P1 link. In a mixed pod only an explicit P link
      // distinguishes that row from an ordinary archive heading.
      if (!player && nodes.length === 1 && !positions && isActiveVideoPartNode(nodes[0])) {
        loneSelectedPart ||= containerSelector === ".page-list" || (!bareLinks && !unlinked
          && !nodes[0].querySelector?.(".video-pod__item[data-key] .simple-base-item:is(.head, .normal)"));
      }
      if (player && loneSelectedPart && nodes.length > 1) {
        pendingCount = Math.max(pendingCount, nodes.length);
        return false;
      }
      // Shared archive links carry no ordering information. A lone bare
      // archive link, however, may identify P1 before the other hrefs arrive.
      if (!positions || bareLinks === nodes.length) return nodes.length > 1;
      // An incomplete menu for this BV still rules out a single upload.
      // Even a lone P2 link proves this before page metadata arrives.
      pendingCount = Math.max(2, pendingCount, nodes.length, pageCount);
      // Once the links contradict DOM order, two unknown positions could
      // be swapped. Let a complete alternative menu win until they settle.
      if (unlinked > 1) return false;
      // Linked menus can be reversed or show only a window of the archive.
      // Reorder just this local array. Reject duplicate or missing P numbers.
      const ordered: Element[] = [];
      for (const [index, node] of nodes.entries()) {
        const part = positions[index] ?? index + 1;
        if (part < 1 || part > nodes.length || ordered[part - 1]) return false;
        ordered[part - 1] = node;
      }
      nodes.splice(0, nodes.length, ...ordered);
      return true;
    };
    const activeSelectors = [
      [".multi-p .page-list .page-item.active, .multi-p .page-list .page-item.on, .multi-p .page-list .page-item [class*='base-item']:is(.active, .on)", ".page-list"],
      [".video-pod__list .video-pod__item:is(.active, .on), .video-pod__list [class*='base-item']:is(.active, .on)", ".video-pod__list"],
      [".bpx-player-ctrl-eplist-episodes-content > .bpx-state-multi-active-item", ".bpx-player-ctrl-eplist-episodes-content"],
    ];
    // Other archives in the same collection can keep a hidden active P.
    // Check each distinct sidebar before consulting the player's old menu.
    for (const [selector, containerSelector] of activeSelectors) {
      const checked = new Set<Element>();
      const markers = document.querySelectorAll(selector);
      for (const active of markers) {
        const container = typeof active.closest === "function" ? active.closest(containerSelector) : active.parentElement;
        if (!container?.children) continue;
        if (!checked.has(container)) {
          checked.add(container);
          // A linked pod can also include a loading indicator. Keep every
          // upload row so the BV and P checks still reject a mixed archive.
          const podRow = containerSelector === ".video-pod__list" && active.closest?.(".video-pod__item");
          let nodes = containerSelector === ".page-list" || podRow
            ? menuRows(container, containerSelector) : Array.from(container.children);
          if (containerSelector === ".page-list" && pageCount && nodes.length > pageCount) {
            // A recycled row is safe to discard only if every owner is known
            // and the current BV still has a full list with a selected row.
            let identified = true;
            const own = nodes.filter(node => {
              const owner = ownerBvid(node, getVideoPartNodeHref(node));
              if (!owner) identified = false;
              return owner === bvid;
            });
            if (identified && own.length === pageCount && own.some(isActiveVideoPartNode)) nodes = own;
          }
          if (validList(nodes, containerSelector)) return rememberList(nodes, markers.length > 1);
        }
        // A foreign sibling can reject the entire UGC list before the
        // active row is visited. Its conflicting IDs still rule out fallback.
        const row = active.closest?.(".page-item, .video-pod__item, .bpx-player-ctrl-eplist-multi-menu-item");
        if (row && getVideoPartNodeBvid(row, undefined, bvid) === null) pendingCount = Math.max(2, pendingCount, pageCount);
        // The selected P can arrive before its siblings switch archives.
        if (containerSelector === ".page-list" && pageCount > 1 && row
          && ownerBvid(row, getVideoPartNodeHref(row)) === bvid) pendingCount = Math.max(pendingCount, pageCount);
        // A linked window such as P2-P3 still owns the current selection.
        // Wait for its rows even if another menu appears to be complete.
        if (pendingCount) return pendingRows();
      }
    }
    const fallbackSelectors = [
      [".multi-p .page-list .page-item", ".page-list"],
      [".video-pod__list .video-pod__item", ".video-pod__list"],
      [".bpx-player-ctrl-eplist-episodes-content > .bpx-player-ctrl-eplist-multi-menu-item", ".bpx-player-ctrl-eplist-episodes-content"],
    ];
    for (const [selector, containerSelector] of fallbackSelectors) {
      const groups = new Map<Element | null, Element[]>();
      for (const node of document.querySelectorAll(selector)) {
        const container = typeof node.closest === "function" ? node.closest(containerSelector) : node.parentElement;
        if (!groups.has(container)) groups.set(container, []);
        groups.get(container)!.push(node);
      }
      const lists = Array.from(groups.values()).filter((nodes) => validList(nodes, containerSelector));
      const activeList = lists.find((nodes) => nodes.some(isActiveVideoPartNode));
      if (activeList) return rememberList(activeList, true);
      if (lists.length === 1) return rememberList(lists[0]);
    }
    // Do not infer a one-part archive from a temporary loss of metadata.
    // A verified menu above can still identify the playing P independently.
    if (initial.archiveConflict) pendingCount = Math.max(2, pendingCount);
    return pendingCount ? pendingRows() : [];
  }

  function isActiveVideoPartNode(node: Element): boolean {
    const className = String(node && node.className || "");
    return /(?:^|\s)(?:active|on|bpx-state-multi-active-item)(?:\s|$)/i.test(className)
      || Boolean(node && typeof node.querySelector === "function"
        && node.querySelector("[class*='base-item'].active, [class*='base-item'].on, .page-item.active, .page-item.on"));
  }

  function getVideoPartNodeTitle(node: Element | null): string {
    if (!node) return "";
    const candidates = [node.getAttribute && node.getAttribute("title"), node.getAttribute && node.getAttribute("aria-label")];
    if (typeof node.querySelectorAll === "function") {
      Array.from(node.querySelectorAll("[title], [class*='title'], [class*='Title']")).slice(0, 6).forEach((child) => {
        candidates.push(child.getAttribute("title"), child.getAttribute("aria-label"), child.textContent);
      });
    }
    candidates.push(node.textContent);
    // A virtualized row can expose the duration or a loading label first.
    // Neither confirms the selected episode or the end of the previous one.
    return candidates
      .map((text) => stripTrailingDurationText(String(text || "").replace(/\s+/g, " ").trim()))
      .find(text => {
        // Sibling elements can contribute text without a separating space.
        const label = text.replace(/\d{1,3}:[0-5]\d(?::[0-5]\d)?$/, "").trim();
        return label && !/^(?:(?:正在)?(?:加[载載]|[载載]入)中|loading)?[.。…]*$/i.test(label);
      }) || "";
  }

  function getCurrentVideoPartContext(nodes = getVideoPartListNodes()): VideoPart | null {
    const bvid = String(getBvIdFromUrl() || "").toUpperCase();
    if (!bvid) return null;
    const urlPartNo = getCurrentPartNoFromUrl();
    const partNo = urlPartNo || Math.max(1, nodes.findIndex(isActiveVideoPartNode) + 1);
    let title = getVideoPartNodeTitle(nodes[partNo - 1] || null);
    let partCount = Math.max(nodes.length, nodes.pendingCount || 0, urlPartNo || 1);
    if (!nodes.length && partCount === 1) {
      // Even P1 can have a different episode number from the archive's
      // heading. Only the selected BV can establish that a menu is pending.
      partCount = Math.max(partCount, getArchivePartCount(bvid));
    }
    // A partial menu can expose an episode number before enough rows
    // exist to resolve its saved offset. Wait only for an applicable range.
    if (title && nodes.pendingCount && partCount >= MIN_COLLECTION_PARSED_PARTS) {
      const rules = getCollectionMappingRules(bvid);
      if (rules.length) {
        const rows = getCollectionPartRows(nodes);
        const label = rows[partNo - 1]?.parsed;
        if (label && rules.some(rule => rule.seasonKey === label.seasonKey
          && rule.sourceStart <= label.episodeNo && rule.sourceEnd >= label.episodeNo)
          && getQualifiedCollectionPartRows(rows).length < MIN_COLLECTION_PARSED_PARTS) title = "";
      }
    }
    const parsed: Partial<ParsedPart> = parseLongVideoPartTitle(title) || {};
    return {
      bvid,
      partNo,
      partCount,
      title,
      seasonNo: Number(parsed.seasonNo) || null,
      episodeStart: parsed.episodeStart == null ? null : Number(parsed.episodeStart),
      episodeEnd: parsed.episodeEnd == null ? null : Number(parsed.episodeEnd),
      rangeLabel: parsed.rangeLabel || "",
    };
  }

  // Legacy AV links do not establish a BV binding. Use a verified archive
  // only to read the ordinary episode label and recheck it before marking.
  function getCurrentAvEpisodePart(forAi = false): VideoPart | null {
    const aid = /^\/video\/av0*([1-9]\d*)\/?$/i.exec(location.pathname)?.[1];
    if (!aid) return null;
    const partNo = getCurrentPartNoFromUrl() || 1;
    const initial = getPageInitialState();
    if (initial.archiveConflict) return null;
    const video = initial.videoData || initial.videoInfo || {};
    const aids = [video.aid, initial.aid].filter((id) => id != null);
    if (aids.some((id) => (typeof id !== "string" && !Number.isSafeInteger(id))
      || /^(?:av)?0*([1-9]\d*)$/i.exec(String(id))?.[1] !== aid)) return null;
    const bvid = String(video.bvid || initial.bvid || "").toUpperCase();
    if (initial.bvid && String(initial.bvid).toUpperCase() !== bvid) return null;
    const pageCount = Array.isArray(video.pages) ? video.pages.length : 0;
    const partCount = Number(video.videos) || pageCount || 1;
    if (partNo > partCount || pageCount > partCount) return null;
    const verifiedBvid = aids.length && /^BV\w+$/.test(bvid) ? bvid : "";
    const part = { bvid: verifiedBvid, partNo, partCount, title: "", seasonNo: null, episodeStart: null, episodeEnd: null, rangeLabel: "" };
    if (partCount === 1) {
      // No p and p=1 name the same selection. Older single videos may
      // expose only an H1. Ignore menus known to belong to other UGC videos.
      const rows = document.querySelectorAll(".multi-p .page-item, .video-pod__list .video-pod__item, "
        + ".bpx-player-ctrl-eplist-episodes-content > .bpx-player-ctrl-eplist-multi-menu-item");
      const lists = new Map<Element | null, Set<string>>();
      for (const row of rows) {
        const href = getVideoPartNodeHref(row);
        let key = getVideoPartNodeBvid(row, href, verifiedBvid);
        if (key === "") {
          const owner = row.parentElement?.closest("[data-bvid], [data-key], [href*='/video/BV']");
          if (owner) key = getVideoPartNodeBvid(owner, undefined, verifiedBvid);
        }
        if (key === null) return null;
        if (verifiedBvid && key && key !== verifiedBvid) continue;
        // A single linked P2 is enough evidence while the other rows load.
        if (Number(href?.match(/^[^#]*?[?&]p=(\d+)(?:[&#]|$)/)?.[1]) > 1) return null;
        // Different BV entries in one video pod are separate uploads.
        const group = row.classList.contains("video-pod__item") ? key : "";
        // Group rows by menu even if each P has its own layout wrapper.
        const list = (row.classList.contains("page-item") && row.closest(".page-list")) || row.parentElement;
        const seen = lists.get(list) || new Set<string>();
        if (seen.has(group)) return null;
        seen.add(group);
        lists.set(list, seen);
      }
      return part;
    }
    if (!verifiedBvid) return null;
    const nodes = getVideoPartListNodes(verifiedBvid);
    const active = nodes.filter(isActiveVideoPartNode);
    // A verified archive can supply its preloaded P title to AI before
    // the menu catches up. Progress still needs the actual playing row.
    if (nodes.length !== partCount || active.length !== 1 || active[0] !== nodes[partNo - 1]) return forAi ? part : null;
    const title = getVideoPartNodeTitle(active[0]);
    if (forAi) return { ...part, title };
    const parsed = parseCollectionPartTitle(title);
    if (!title || parsed?.seasonNo || parsed?.explicitFragment || parseLongVideoPartTitle(title)) return null;
    return { ...part, title };
  }

  function getCurrentLongVideoPartBindingKey(part = getCurrentVideoPartContext()): string {
    if (!part || part.partCount <= 1) return "";
    // Short lists can already identify the season (e.g. "Season IV EP2")
    // before they qualify for a range mapping or a long-video timeline.
    if (!part.seasonNo && (!part.title || !parseCollectionPartTitle(part.title)?.seasonNo)) return "";
    return `bili:${part.bvid}:p${part.partNo}`;
  }

  function getCurrentLongVideoRangeGroupContext(part = getCurrentVideoPartContext(), nodes = getVideoPartListNodes()): RangeGroup | null {
    if (!part || !isExplicitLongVideoPartRange(part) || !Array.isArray(nodes) || nodes.length < 2) return null;
    const ranges = nodes
      .map((node, index) => {
        const parsed = parseLongVideoPartTitle(getVideoPartNodeTitle(node));
        return {
          partNo: index + 1,
          seasonNo: Number(parsed && parsed.seasonNo),
          episodeStart: Number(parsed && parsed.episodeStart),
          episodeEnd: Number(parsed && parsed.episodeEnd),
        };
      })
      .filter((range) => range.seasonNo === Number(part.seasonNo) && isExplicitLongVideoPartRange(range))
      .sort((left, right) => left.partNo - right.partNo);
    const runs: (typeof ranges)[] = [];
    ranges.forEach((range) => {
      const run = runs[runs.length - 1];
      const previous = run && run[run.length - 1];
      if (
        previous
        && range.partNo === previous.partNo + 1
        && range.episodeStart === previous.episodeEnd + 1
      ) {
        run.push(range);
      } else {
        runs.push([range]);
      }
    });
    const currentRun = runs.find((run) => run.some((range) => range.partNo === Number(part.partNo))) || null;
    if (!currentRun || currentRun.length < 2) return null;
    const groupStart = currentRun[0].episodeStart;
    const groupEnd = currentRun[currentRun.length - 1].episodeEnd;
    return {
      key: `bili:${part.bvid}:range:s${part.seasonNo}:${groupStart}-${groupEnd}`,
      sourceSignature: JSON.stringify([part.partNo, currentRun.map(row => [row.partNo, row.episodeStart, row.episodeEnd])]),
      bvid: part.bvid,
      seasonNo: Number(part.seasonNo),
      groupStart,
      groupEnd,
      partCount: currentRun.length,
    };
  }

  function getCurrentLongVideoRangeGroupKey(): string {
    return getCurrentLongVideoRangeGroupContext()?.key || "";
  }

  function isExplicitLongVideoPartRange(part: VideoPartRange | null = getCurrentVideoPartContext()): boolean {
    const start = Number(part && part.episodeStart);
    const end = Number(part && part.episodeEnd);
    return Boolean(part && part.seasonNo && part.episodeStart != null && part.episodeEnd != null
      && Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start);
  }

  function getEpisodeLabelLocalNo(label: number, episodes = getNormalEpisodes(), absoluteSort = false): number | null {
    if (!Number.isFinite(label) || label < 0 || !episodes.length) return null;
    const firstSort = Number(episodes[0].sort);
    // A later season may retain global Bangumi numbering (13..24) while its
    // videos use season-local labels (1..12). EP0 and fractional labels keep
    // their explicit sort instead of shifting following episodes by position.
    const targetSort = !absoluteSort && firstSort > 1 && label > 0 && label <= episodes.length
      ? Number((firstSort + label - 1).toFixed(6))
      : label;
    let localNo: number | null = null;
    for (let index = 0; index < episodes.length; index += 1) {
      const sort = episodes[index].sort;
      if (sort == null || String(sort).trim() === "" || Number(sort) !== targetSort) continue;
      if (localNo != null) return null; // A duplicate label is ambiguous.
      localNo = index + 1;
    }
    return localNo;
  }

  function selectLongVideoEpisodeSegment(episodes: Episode[], part: VideoPart | null): EpisodeSegment {
    const allEpisodes = Array.isArray(episodes) ? episodes : [];
    const start = Number(part && part.episodeStart);
    const end = Number(part && part.episodeEnd);
    const base = {
      episodes: allEpisodes,
      firstEpisodeNo: 1,
      part: part || null,
      rangeApplied: false,
      rangeFallback: false,
      rangeLabel: String(part && part.rangeLabel || ""),
    };
    if (!part || part.episodeStart == null || part.episodeEnd == null
      || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) return base;
    const absoluteSort = allEpisodes.length > 0 && start >= Number(allEpisodes[0].sort) && end > allEpisodes.length;
    const localStart = getEpisodeLabelLocalNo(start, allEpisodes, absoluteSort);
    const localEnd = getEpisodeLabelLocalNo(end, allEpisodes, absoluteSort);
    if (localStart == null || localEnd == null || localEnd < localStart) {
      return { ...base, rangeFallback: true };
    }
    const selected = allEpisodes.slice(localStart - 1, localEnd);
    // Endpoints alone cannot prove that the episodes in between are present.
    // Keep fractional chapters on the timeline, but never count them as a
    // missing integer episode or accept a duplicate with a different ID.
    const firstSort = Number(selected[0].sort);
    let previous = -1;
    let count = 0;
    for (const episode of selected) {
      const sort = Number(episode.sort);
      if (!Number.isFinite(sort) || sort <= previous) return { ...base, rangeFallback: true };
      if (Number.isInteger(sort)) {
        if (sort !== firstSort + count) return { ...base, rangeFallback: true };
        count += 1;
      }
      previous = sort;
    }
    return count === end - start + 1
      ? { ...base, episodes: selected, firstEpisodeNo: localStart, rangeApplied: true }
      : { ...base, rangeFallback: true };
  }

  function getLongVideoEpisodeSegment(episodes = getNormalEpisodes()): EpisodeSegment {
    return selectLongVideoEpisodeSegment(episodes, getCurrentVideoPartContext());
  }

  function getLongVideoPartCacheKey(part = getCurrentVideoPartContext()): string {
    if (!part && /^\/video\/av\d+\/?$/i.test(location.pathname)) part = getCurrentAvEpisodePart();
    if (part?.bvid === "") return "av:single";
    return part ? `${part.bvid}:p${part.partNo}:${part.partCount > 1 ? "multi" : "single"}:${part.title}` : "single";
  }

  function getLongVideoOwnerKey(): string {
    const owner = getLongVideoOwnerInfo();
    const mid = String(owner && (owner.mid || owner.uid) || "").trim();
    return /^\d+$/.test(mid) ? `mid:${mid}` : "";
  }

  function getLongVideoOwnerLabel(): string {
    const owner = getLongVideoOwnerInfo();
    const mid = String(owner && (owner.mid || owner.uid) || "").trim();
    const name = String(owner && owner.name || "").trim();
    return name ? `${name}${mid ? `（UID ${mid}）` : ""}` : (mid ? `UID ${mid}` : "当前 UP");
  }
