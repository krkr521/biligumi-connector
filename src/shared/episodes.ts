import type { Platform } from "../types/platform";
import type { CollectionPatch, CollectionState } from "../types/collection";
import type { Episode, EpisodeListState } from "../types/episodes";

export type {
  displaySubjectName,
  ensureCollectionForEpisodeSync,
  escapeHtml,
  formatEpisodeSort,
  getActiveEpisodeNodeText,
  getCollectionType,
  getCurrentPartNoFromUrl,
  getCurrentVideoPartEpisodeNo,
  getEpisodeCollectionType,
  getEpisodeDisplayNo,
  getEpisodeSortValue,
  getNormalEpisodes,
  getOfficialBangumiProgress,
  getOfficialBangumiProgressEpisodeNo,
  hasOfficialOrdinalConflict,
  getRateLevel,
  hasCollection,
  isCurrentEpisodeNumber,
  pad2,
  parseStoredJsonForUpdate,
  readJsonValueFresh,
  writeJsonValueAsync,
  readJsonValue,
  sleep,
  stripTrailingDurationText,
  tryParseJson,
  writeJsonValue,
};

type EpisodeAirState = "aired" | "onair" | "unaired" | "unknown";
type EpisodeButton = Element & { dataset?: DOMStringMap };
type EpisodeProgress = { total: number; watched: number; percent: number; summary: string; incomplete: boolean };
type SubjectName = { id: number; name?: string; name_cn?: string };

declare const state: EpisodeListState & Pick<CollectionState, "subjectId" | "accountVersion" | "collectionWrites"> & {
  officialBangumiPlayingSection: import("../types/initial-state").ConnectorState["officialBangumiPlayingSection"];
  routeSelectionKey: string;
  subject?: Pick<import("../types/inference").InferenceSubject, "total_episodes" | "eps"> | null;
  collection: (CollectionPatch & { updated_at?: string | number }) | null;
};
declare const SUBJECT_TYPES: Readonly<Record<number, string>>;
declare const episodeTooltipPointer: { x: number; y: number; hovering?: boolean };
declare const isOfficialBangumiPage: typeof import("./video-page").isOfficialBangumiPage;
declare function getOfficialBangumiPlayingSectionTitle(): string;
declare const getCurrentCollectionPartContext: typeof import("./collection-layout").getCurrentCollectionPartContext;
declare const isCurrentOrdinaryEpisodeCollection: typeof import("./collection-layout").isCurrentOrdinaryEpisodeCollection;
declare const getCollectionMappingRule: typeof import("./collection-layout").getCollectionMappingRule;
declare const getCollectionMappedEpisodeNo: typeof import("./collection-layout").getCollectionMappedEpisodeNo;
declare const getCurrentVideoPartContext: typeof import("./parts").getCurrentVideoPartContext;
declare const isNonMainEpisodeTitle: typeof import("./titles").isNonMainEpisodeTitle;
declare const detectEpisodeNo: typeof import("./titles").detectEpisodeNo;
declare const getCollectionInferenceAirDay: typeof import("./inference").getCollectionInferenceAirDay;
declare const getEpisodeDisplayDurationSeconds: typeof import("./timeline").getEpisodeDisplayDurationSeconds;
declare const formatTimecode: typeof import("./timeline").formatTimecode;
declare const readValue: Platform["readValue"];
declare const writeValue: Platform["writeValue"];
declare const readValueFresh: Platform["readValueFresh"];
declare const writeValueAsync: Platform["writeValueAsync"];

  function getOfficialBangumiProgressEpisodeNo(): number | null {
    return getOfficialBangumiProgress()?.position ?? null;
  }

  function hasOfficialOrdinalConflict(): boolean {
    const saved = state.officialEpisodeOrdinal;
    const playing = state.officialBangumiPlayingSection;
    return Boolean(saved?.section && saved.routeKey === state.routeSelectionKey && playing?.href === location.href
      && playing.episodeId && playing.title && saved.section !== playing.title);
  }

  function getOfficialBangumiProgress(): { position: number; text: string; section?: string } | null {
    if (!isOfficialBangumiPage()) return null;
    const selectors = [
      "#eplist_module [class*='eplist_ep_list_progress']",
      "[class*='eplist_ep_list_progress']",
      "#eplist_module [class*='eplist_list_title']",
      "[class*='eplist_list_title']",
    ];
    const candidates = new Map<string, { position: number; text: string }>();
    for (const selector of selectors) {
      const nodes = Array.from(document.querySelectorAll(selector)).filter(isVisible).slice(0, 6);
      for (const node of nodes) {
        let text = node.textContent?.trim() || "";
        const position = parseOfficialBangumiProgressEpisodeNo(text);
        if (!position) continue;
        // A bare counter can also be rendered inside its labelled section heading.
        if (/^[（(]\s*\d/.test(text)) {
          const heading = node.closest?.("[class*='eplist_list_title']");
          const label = heading?.textContent?.trim();
          if (heading && label?.endsWith(text) && isVisible(heading)) text = label;
        }
        const key = text.normalize("NFKC").replace(/\s+/g, "");
        if (!candidates.has(key)) candidates.set(key, { position, text });
      }
    }
    const progress = Array.from(candidates.values());
    if (!progress.length) {
      if (state.officialEpisodeOrdinal?.section) getOfficialBangumiPlayingSectionTitle();
      return null;
    }
    // A different section's counter can be the only one still mounted.
    // Preserve unlabeled counters and older players without a playing row.
    const single = progress.length === 1 ? progress[0] : null;
    if (single && /^(?:选集|選集|剧集|劇集|全部|全集)?\s*[（(]\s*\d/.test(single.text)) return single;
    const section = getOfficialBangumiPlayingSectionTitle();
    const playing = state.officialBangumiPlayingSection;
    if (!section || !playing?.episodeId) {
      return single ? { ...single, section: stripOfficialBangumiProgressSuffix(single.text) } : null;
    }
    if (playing.episodeConflict) return null;
    const matches = progress.filter(item => stripOfficialBangumiProgressSuffix(item.text) === section);
    if (matches.length === 1) return { ...matches[0], section };
    // A film panel may use the work name as its heading and 正片 as its
    // single playing row. Its own 1/1 counter still describes that row.
    if (single && playing.episodeText === "正片" && /^正片\s*[（(]\s*1\s*\/\s*1\s*[）)]$/.test(single.text)
      && !(Number(state.subject?.total_episodes) > 1 || Number(state.subject?.eps) > 1)
      && getNormalEpisodes().length === 1) return { ...single, section };
    return null;
  }

  function parseOfficialBangumiProgressEpisodeNo(text: string | null): number | null {
    const match = String(text || "").match(/[（(]\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*[）)]\s*$/);
    if (!match) return null;
    const current = Number(match[1]);
    const total = Number(match[2]);
    if (!Number.isFinite(current) || !Number.isFinite(total)) return null;
    if (current <= 0 || total <= 0 || current > total) return null;
    return current;
  }

  function getCurrentPartNoFromUrl(): number | null {
    try {
      const raw = new URL(location.href).searchParams.get("p");
      if (!raw || !/^\d+$/.test(raw)) return null;
      const value = Number(raw);
      return Number.isSafeInteger(value) && value > 0 ? value : null;
    } catch (_) {
      return null;
    }
  }

  function getCurrentVideoPartEpisodeNo(): number | null {
    const collectionContext = getCurrentCollectionPartContext();
    if (collectionContext && !isCurrentOrdinaryEpisodeCollection(collectionContext)) {
      const collectionRule = getCollectionMappingRule(collectionContext);
      if (collectionRule) return getCollectionMappedEpisodeNo(collectionContext, collectionRule);
      return null;
    }
    const part = getCurrentVideoPartContext();
    if (part && part.seasonNo) return null;
    if (!part || part.partCount <= 1 || isNonMainEpisodeTitle(part.title)) return null;
    return detectEpisodeNo(part.title, { allowZero: true });
  }

  function getActiveEpisodeNodeText(el: Element | null, requireVisible = true): string {
    if (!el || (requireVisible && !isVisible(el))) return "";
    const candidates = [
      el.getAttribute("title"),
      el.getAttribute("aria-label"),
    ];
    const titleSelectors = [
      ".title",
      "[class*='title']",
      "[class*='Title']",
      "[class*='name']",
      "[class*='Name']",
    ];
    for (const selector of titleSelectors) {
      const nodes = Array.from(el.querySelectorAll(selector)).filter((node) => !requireVisible || isVisible(node)).slice(0, 4);
      for (const node of nodes) {
        candidates.push(node.getAttribute("title"), node.getAttribute("aria-label"), node.textContent);
      }
    }
    const rawText = el.textContent || "";
    candidates.push(rawText, stripTrailingDurationText(rawText));
    // Apply the same subtitle rules here as in detectCurrentEpisodeNo.
    // Without a counter this row can be the only numbered label on an EP.
    const official = /^\/bangumi\/play\//i.test(location.pathname);
    if (official) {
      // The same entry can expose a bare number in its title attribute
      // and “预告片” in its subtitle, or the reverse. Do not inspect a
      // surrounding menu, which may include other episodes' trailers.
      const entry = el.closest?.("a[href*='/bangumi/play/ep']");
      const extra = (text?: string | null) => text && isOfficialBangumiExtraTitle(text);
      if (candidates.some(extra) || (entry && entry !== el
        && [entry.getAttribute?.("title"), entry.getAttribute?.("aria-label"), entry.textContent].some(extra))) return "";
    }
    return candidates
      .map((text) => String(text || "").replace(/\s+/g, " ").trim())
      .find((text) => text && detectEpisodeNo(text, { allowBare: true, allowZero: true, official }) != null) || "";
  }

  function stripTrailingDurationText(text: string): string {
    return String(text || "")
      .replace(/\s+\d{1,3}:\d{2}(?::\d{2})?\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function displaySubjectName(subject: SubjectName): string {
    return subject.name_cn || subject.name || `subject ${subject.id}`;
  }

  function getCollectionType(): number {
    return hasCollection() ? Number(state.collection!.type) : 3;
  }

  function hasCollection(): boolean {
    return Boolean(state.collection && Number(state.collection.type));
  }

  function ensureCollectionForEpisodeSync(): void {
    if (!hasCollection()) {
      throw new Error("请先在收藏盒选择想看、看过、在看、搁置或抛弃，再同步章节进度。");
    }
  }

  function getCollectionSentence(): string {
    const label = SUBJECT_TYPES[getCollectionType()] || "在看";
    const verb = label === "看过" ? "看过" : label === "想看" ? "想看" : label === "搁置" ? "搁置" : label === "抛弃" ? "抛弃" : "在看";
    return `我${verb}这部动画`;
  }

  function getRate(): number {
    return state.collection && Number(state.collection.rate) ? Number(state.collection.rate) : 0;
  }

  function getRateLabel(): string {
    return getRateLevel(getRate());
  }

  function formatRatePreview(score: number): string {
    const safeScore = Math.max(0, Math.min(10, Number(score) || 0));
    return safeScore ? `${safeScore} ${getRateLevel(safeScore)}` : "未评价";
  }

  function getRateLevel(score: number, showCaution = true): string {
    if (!Number.isFinite(score) || score <= 0) return "未评价";
    const labels: Record<number, string> = {
      1: "不忍直视",
      2: "很差",
      3: "差",
      4: "较差",
      5: "不过不失",
      6: "还行",
      7: "推荐",
      8: "力荐",
      9: "神作",
      10: "超神作",
    };
    const value = Math.max(1, Math.min(10, Math.round(Number(score) || 0)));
    const suffix = showCaution && (value === 1 || value === 10) ? "（请谨慎评价）" : "";
    return labels[value] ? `${labels[value]}${suffix}` : "未评价";
  }

  function getCollectionUpdatedText(): string {
    const raw = state.collection && state.collection.updated_at;
    if (!raw) return "尚未同步记录时间";
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return String(raw);
    return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }

  function getEpisodeSortValue(episode: Episode | undefined): number {
    const sort = episode?.sort;
    if (sort == null || String(sort).trim() === "") return NaN;
    const value = Number(sort);
    return Number.isFinite(value) && value >= 0 ? value : NaN;
  }

  function getNormalEpisodes(): Episode[] {
    // Number(null) and Number("") tie with zero. Only an explicit EP0
    // can lead that tie. Do not move unknown chapters past numbered ones.
    return state.episodes
      .filter((ep) => Number(ep.type) === 0)
      .sort((a, b) => Number(a.sort) - Number(b.sort) || Number(getEpisodeSortValue(b) === 0) - Number(getEpisodeSortValue(a) === 0));
  }

  function getLocalDateString(offsetDays: number): string {
    // Advance the local calendar date without carrying a wall-clock hour
    // that may be skipped by tomorrow's DST transition.
    const now = new Date();
    const date = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays));
    return date.toISOString().slice(0, 10);
  }

  function getTodayDateString(): string {
    return getLocalDateString(0);
  }

  function getTomorrowDateString(): string {
    return getLocalDateString(1);
  }

  function getEpisodeAirdate(episode: Episode): string {
    const text = typeof episode?.airdate === "string" ? episode.airdate.trim() : "";
    // Use the same calendar check as mapping. At a month boundary even
    // February 30 can sort between today and tomorrow.
    return getCollectionInferenceAirDay(text) == null ? "" : text;
  }

  // Air status from the Bangumi episode airdate ("YYYY-MM-DD"). Japanese
  // late-night anime airs past midnight, so like Bangumi the on-air window
  // covers both today and tomorrow: dates inside the window are "onair",
  // later dates "unaired", earlier dates "aired". Missing or malformed dates
  // stay "unknown" so cells keep the default light blue.

  function getEpisodeAirState(episode: Episode): EpisodeAirState {
    const airdate = getEpisodeAirdate(episode);
    if (!airdate) return "unknown";
    if (airdate < getTodayDateString()) return "aired";
    if (airdate <= getTomorrowDateString()) return "onair";
    return "unaired";
  }

  function getEpisodeLocalNo(episode: Episode, episodes = getNormalEpisodes()): number {
    const index = episodes.findIndex((ep) => Number(ep.id) === Number(episode && episode.id));
    return index >= 0 ? index + 1 : Number(episode && episode.sort) || 0;
  }

  function getEpisodeDisplayNo(episode: Episode, localNo = getEpisodeLocalNo(episode), episodes = getNormalEpisodes()): number {
    const bangumiSort = getEpisodeSortValue(episode);
    const firstSort = getEpisodeSortValue(episodes[0]);
    // A position in a zero-based list is not a replacement episode label.
    if (!Number.isFinite(bangumiSort)) return firstSort === 0 ? NaN : localNo;
    // Invert the season offset used by getEpisodeLabelLocalNo. A fractional
    // chapter changes array positions without changing subsequent labels.
    return firstSort > 1 && bangumiSort >= firstSort ? Number((bangumiSort - firstSort + 1).toFixed(6)) : bangumiSort;
  }

  function isCurrentEpisodeNumber(episode: Episode, localNo: number, total: number): boolean {
    const currentNo = Number(state.currentEpisodeNo);
    if (!Number.isFinite(currentNo) || currentNo <= 0) return false;
    if (!Number.isInteger(currentNo)) return Number(episode && episode.sort) === currentNo;
    if (currentNo <= Number(total || 0)) return Number(localNo) === currentNo;
    return Number(episode && episode.sort) === currentNo;
  }

  function renderEpisodeTooltipContent(episode: Episode, localNo: number, done: boolean): string {
    const name = String(episode && episode.name || "").trim();
    const nameCn = String(episode && episode.name_cn || "").trim();
    const airdate = getEpisodeAirdate(episode);
    const durationSeconds = getEpisodeDisplayDurationSeconds(episode);
    const bangumiSort = episode?.sort == null || String(episode.sort).trim() === "" ? NaN : Number(episode.sort);
    const rows: string[] = [];
    if (nameCn && nameCn !== name) rows.push(`<div class="biligumi-episode-tip-row">中文标题: ${escapeHtml(nameCn)}</div>`);
    if (Number.isFinite(bangumiSort) && bangumiSort !== Number(localNo)) {
      rows.push(`<div class="biligumi-episode-tip-row">Bangumi ep.${escapeHtml(formatEpisodeSort(bangumiSort))}</div>`);
    }
    rows.push(`<div class="biligumi-episode-tip-row">首播: ${escapeHtml(airdate || "未知")}</div>`);
    rows.push(`<div class="biligumi-episode-tip-row">时长: ${durationSeconds ? escapeHtml(formatTimecode(durationSeconds)) : "未知"}</div>`);
    return `
      <div class="biligumi-episode-tip-head">ep.${escapeHtml(formatEpisodeSort(localNo))}${name ? ` ${escapeHtml(name)}` : ""}</div>
      <div class="biligumi-episode-tip-body">${rows.join("")}</div>
      <div class="biligumi-episode-tip-foot">左键${done ? "取消看过" : "标记看过"} · 右键打开本集讨论</div>
    `;
  }

  function ensureEpisodeTooltip(): HTMLElement {
    let tip = document.getElementById(EPISODE_TOOLTIP_ID);
    if (!tip) {
      tip = document.createElement("div");
      tip.id = EPISODE_TOOLTIP_ID;
      tip.className = "biligumi-episode-tip";
      document.body.appendChild(tip);
    }
    if (!episodeTooltipViewportBound) {
      episodeTooltipViewportBound = true;
      window.addEventListener("scroll", hideEpisodeTooltip, true);
      window.addEventListener("resize", hideEpisodeTooltip);
    }
    return tip;
  }

  function hideEpisodeTooltip(): void {
    const tip = document.getElementById(EPISODE_TOOLTIP_ID);
    if (tip) tip.style.display = "none";
  }

  function showEpisodeTooltip(button: EpisodeButton): void {
    const episodeId = Number(button && button.dataset && button.dataset.episodeId) || 0;
    const episode = state.episodes.find((ep) => Number(ep.id) === episodeId);
    if (!episode) return;
    const tip = ensureEpisodeTooltip();
    tip.innerHTML = renderEpisodeTooltipContent(episode, getEpisodeDisplayNo(episode), getEpisodeCollectionType(episode.id) === 2);
    tip.style.display = "block";
    const rect = button.getBoundingClientRect();
    const width = tip.offsetWidth;
    const height = tip.offsetHeight;
    const left = Math.max(4, Math.min(rect.left, window.innerWidth - width - 4));
    const below = rect.bottom + 6;
    const top = below + height <= window.innerHeight - 4 ? below : Math.max(4, rect.top - height - 6);
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  function restoreEpisodeTooltipIfNeeded(episodeGrid: Element | null): void {
    if (!episodeGrid) return;
    const active = document.activeElement;
    if (active && episodeGrid.contains(active) && active.classList.contains("biligumi-episode")) {
      showEpisodeTooltip(active);
      return;
    }
    const under = episodeTooltipPointer.hovering && typeof document.elementFromPoint === "function"
      ? document.elementFromPoint(episodeTooltipPointer.x, episodeTooltipPointer.y)
      : null;
    const fromPoint = under && under.closest ? under.closest(".biligumi-episode") : null;
    if (fromPoint && episodeGrid.contains(fromPoint)) {
      showEpisodeTooltip(fromPoint);
      return;
    }
    const hovered = episodeGrid.querySelector(".biligumi-episode:hover");
    if (hovered) showEpisodeTooltip(hovered);
  }

  function getEpisodeDiscussionUrl(episodeId: number | string): string {
    const id = Number(episodeId);
    return Number.isFinite(id) && id > 0 ? `${BGM_WEB_BASE}/ep/${id}` : "";
  }

  function getEpisodeCollectionType(episodeId: number): number {
    const item = state.episodeCollections.find((entry) => entry.episode && Number(entry.episode.id) === Number(episodeId));
    return item ? Number(item.type) : 0;
  }

  function getEpisodeCollectionTypes(): Map<number, number> {
    // Rebuild per render because local progress changes entries in place. Match
    // getEpisodeCollectionType's first-entry behavior for duplicate IDs.
    const types = new Map<number, number>();
    for (const entry of state.episodeCollections) {
      if (!entry.episode) continue;
      const id = Number(entry.episode.id);
      if (Number.isFinite(id) && !types.has(id)) types.set(id, Number(entry.type));
    }
    return types;
  }

  function getWatchedCount(episodes = getNormalEpisodes(), collectionTypes = getEpisodeCollectionTypes()): number {
    let watched = 0;
    for (const ep of episodes) {
      if (collectionTypes.get(Number(ep.id)) === 2) watched += 1;
    }
    return watched;
  }

  function getProgressInfo(episodes = getNormalEpisodes(), collectionTypes = getEpisodeCollectionTypes()): EpisodeProgress {
    const total = episodes.length;
    const watched = getWatchedCount(episodes, collectionTypes);
    const percent = total ? Math.min(100, Math.round((watched / total) * 100)) : 0;
    const writes = state.collectionWrites?.get(`${state.accountVersion}:${state.subjectId}`);
    const incomplete = !!(state.collection && writes?.progressMissing && writes.progressUnknown);
    return {
      total,
      watched,
      percent,
      incomplete,
      summary: !total ? "未读取章节" : !incomplete ? `${watched}/${total} 已看`
        : watched ? `已确认 ${watched} 集，进度待刷新` : "进度待刷新",
    };
  }

  function formatEpisodeSort(sort: number): string {
    if (!Number.isFinite(sort) || sort < 0) return "?";
    return sort >= 1 && sort < 10 ? `0${sort}` : String(sort);
  }

  function formatScore(score: number): string {
    return Number(score) ? Number(score).toFixed(2) : "暂无";
  }

  function formatRank(rank: number): string {
    return Number(rank) ? `#${rank}` : "暂无";
  }

  function formatNumber(value: number): string {
    return Number(value) ? String(value) : "0";
  }

  function pad2(value: number): string {
    return String(value).padStart(2, "0");
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  function escapeHtml(value: unknown): string {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function tryParseJson(value: string): unknown {
    try {
      return value ? JSON.parse(value) : null;
    } catch (_) {
      return null;
    }
  }

  // @platform storage.ts

  function readJsonValue(key: string, fallback: object | null, invalid = fallback): unknown {
    // Callers that distinguish missing from corrupt must also reject native
    // non-string values and read errors in both storage adapters.
    const value = invalid === fallback ? readValue(key, "") : readValue(key, JSON.stringify(fallback), "");
    if (!value) return invalid;
    if (fallback === null && value.trim() === "null") return null;
    const parsed = tryParseJson(value);
    return parsed && typeof parsed === "object" && Array.isArray(parsed) === Array.isArray(fallback)
      ? parsed : invalid;
  }

  async function readJsonValueFresh(key: string, fallback: object | null): Promise<unknown> {
    const value = await readValueFresh(key, JSON.stringify(fallback));
    return parseStoredJsonForUpdate(value, fallback);
  }

  async function writeJsonValueAsync(key: string, value: unknown): Promise<void> {
    await writeValueAsync(key, JSON.stringify(value));
  }

  // The storage adapter supplies the serialized default only for an absent key.
  // Never turn damaged data into an empty draft that a subsequent write replaces.
  function parseStoredJsonForUpdate(raw: unknown, fallback: object | null): unknown {
    if (typeof raw === "string") {
      if (fallback === null && raw.trim() === "null") return null;
      const value = tryParseJson(raw);
      if (value && typeof value === "object" && Array.isArray(value) === Array.isArray(fallback)) return value;
    }
    throw new Error("本地存储数据格式异常，已取消操作以保留原有数据。");
  }

  function writeJsonValue(key: string, value: unknown): void {
    writeValue(key, JSON.stringify(value));
  }
