import type { Platform } from "../types/platform";
import type { BindingEvidence, BindingSubjects } from "../types/storage";
import type { InfoboxValue, InferenceSubject, VideoOwner } from "../types/inference";

export type {
  getOfficialBangumiSectionBindingKey,
  getStableBiliSubjectKey,
  getTitleSeasonNumber,
  isOfficialBangumiPage,
  isWhitelistedPage,
  normalizeBindingToken,
  rememberBindingSubject,
};

type BiliPrefix = "ss" | "md";
type SubjectId = string | number;
type TitleBindingInfo = {
  sourceTitle: string;
  cleanedTitle: string;
  token: string;
  matchToken: string;
  edition: string | null;
  seasonNo: number;
  ambiguousSeason: boolean;
  confidence: number;
  lowConfidence: boolean;
  subdivisionTitles: string[];
};
type SubdivisionInfo = { explicit: boolean; number: number; ambiguous: boolean };

declare const state: Pick<import("../types/initial-state").ConnectorState, "routeSelectionKey" | "officialBangumiSeasonMedia"> & {
  pageKey: string;
  pageTitle: string;
  bindings: Record<string, SubjectId>;
  bindingSubjects: BindingSubjects;
  bindingGuardMessage: string;
  message: string;
  whitelist: string[];
};
declare const getOfficialBangumiDistinctSectionTitle: typeof import("./titles").getOfficialBangumiDistinctSectionTitle;
declare const getOfficialBangumiContextTitle: typeof import("./titles").getOfficialBangumiContextTitle;
declare const shouldUseRawTitleForPreview: typeof import("./titles").shouldUseRawTitleForPreview;
declare const resolveCurrentPageTitle: typeof import("./titles").resolveCurrentPageTitle;
declare const normalizeTitleText: typeof import("./titles").normalizeTitleText;
declare const parseChineseNumber: typeof import("./collection-layout").parseChineseNumber;
declare const extractAnimeWorkTitle: typeof import("./titles").extractAnimeWorkTitle;
declare const extractQuotedWorkTitle: typeof import("./titles").extractQuotedWorkTitle;
declare const updateStoredBindingSubjects: Platform["updateStoredBindingSubjects"];
declare const normalizeBindingEpisodeTotal: typeof import("./initial-state").normalizeBindingEpisodeTotal;
declare const isUsableBindingEvidence: typeof import("./initial-state").isUsableBindingEvidence;
declare const isNonMainPreviewPage: typeof import("./titles").isNonMainPreviewPage;
declare const getNonMainPreviewTitleToken: typeof import("./titles").getNonMainPreviewTitleToken;

  function isOfficialBangumiPage(): boolean {
    return /\/bangumi\/play\//i.test(location.pathname);
  }

  function getInitialBangumiIds() {
    const initial = getPageInitialState();
    const mediaInfo = initial.mediaInfo || initial.media_info || {};
    const seasonId = initial.season_id || mediaInfo.season_id || mediaInfo.seasonId || mediaInfo.season_id_str;
    const mediaId = initial.media_id || mediaInfo.media_id || mediaInfo.mediaId || mediaInfo.media_id_str;
    return { seasonId, mediaId };
  }

  function getStableBiliSubjectKey(): string {
    const { seasonId, mediaId } = getInitialBangumiIds();
    const pathSeason = getPathToken("ss");
    const pathMedia = getPathToken("md");
    if (pathSeason) return `bili:ss${stripBiliPrefix(pathSeason, "ss")}`;
    if (pathMedia) return `bili:md${stripBiliPrefix(pathMedia, "md")}`;
    const liveMediaId = getOfficialBangumiMediaIdFromDom();
    if (liveMediaId) return `bili:md${liveMediaId}`;
    if (isOfficialBangumiPage()) {
      const domMediaIds = Array.from(document.querySelectorAll("a[href*='/bangumi/media/md']"))
        .map((node) => String(node.getAttribute("href") || "").match(/\/bangumi\/media\/md(\d+)/i)?.[1] || "")
        .filter(Boolean)
        .filter((value, index, list) => list.indexOf(value) === index);
      // On EP routes __INITIAL_STATE__ can belong to the previously selected
      // season. Multiple live media identities without a canonical title link
      // are ambiguous, so do not fall back to that potentially stale state.
      if (domMediaIds.length > 1) return "";
    }
    const season = seasonId;
    const media = mediaId;
    if (season) return `bili:ss${stripBiliPrefix(season, "ss")}`;
    if (media) return `bili:md${stripBiliPrefix(media, "md")}`;
    return "";
  }

  function getOfficialBangumiMediaIdFromDom(): string {
    if (!isOfficialBangumiPage()) return "";
    const titleLink = document.querySelector("a[class*='mediainfo_mediaTitle'][href*='/bangumi/media/md']");
    const titleHref = String(titleLink && titleLink.getAttribute("href") || "");
    const titleMatch = titleHref.match(/\/bangumi\/media\/md(\d+)/i);
    if (titleMatch) return titleMatch[1];
    const ids = [];
    for (const node of Array.from(document.querySelectorAll("a[href*='/bangumi/media/md']"))) {
      const match = String(node.getAttribute("href") || "").match(/\/bangumi\/media\/md(\d+)/i);
      if (match) ids.push(match[1]);
    }
    const unique = ids.filter((value, index, list) => list.indexOf(value) === index);
    // Multiple different media links: do not guess from document order.
    return unique.length === 1 ? unique[0] : "";
  }

  function getOfficialBangumiSectionBindingKey(): string {
    return getOfficialBangumiSectionBindingKeys()[0] || "";
  }

  function getOfficialBangumiBaseBindingKeys(): string[] {
    if (!isOfficialBangumiPage()) return [];
    const liveKeys = [];
    const pathSeason = getPathToken("ss");
    const pathMedia = getPathToken("md");
    if (pathMedia) liveKeys.push(`bili:md${stripBiliPrefix(pathMedia, "md")}`);
    const mediaId = getOfficialBangumiMediaIdFromDom();
    // An SS navigation can leave the previous season's media link visible
    // even after the final route timer. Never migrate it onto the new SS.
    const previous = state.officialBangumiSeasonMedia;
    const media = `md${mediaId}`;
    const knownSeason = previous?.aliases.get(media);
    const knownMedia = previous?.aliases.get(pathSeason);
    const staleMedia = pathSeason && ((knownSeason && knownSeason !== pathSeason)
      || (knownMedia && knownMedia !== media)
      || (previous?.mediaId === mediaId && previous.season !== pathSeason));
    if (mediaId && !staleMedia) {
      liveKeys.push(`bili:${media}`);
      // getPageKey also probes aliases before refreshPageContext selects
      // the route. Only remember links from an already selected route.
      let selectedSeason: string | undefined;
      if (pathSeason && previous?.season !== pathSeason
        && state.routeSelectionKey?.toLowerCase() === `/bangumi/play/${pathSeason}`) {
        selectedSeason = pathSeason;
      } else if (!pathSeason && (previous?.mediaId !== mediaId || !previous?.season)
        && /^\/bangumi\/play\/ep\d+$/i.test(state.routeSelectionKey)
        && state.routeSelectionKey === location.pathname.replace(/\/+$/, "")) {
        // The initial snapshot can still describe another season. Remember
        // the new EP's link even if it has no confirmed SS yet.
        const initial = getInitialBangumiIds();
        const season = "ss" + stripBiliPrefix(initial.seasonId || "", "ss");
        const confirmed = /^ss[1-9]\d*$/.test(season) && stripBiliPrefix(initial.mediaId || "", "md") === mediaId;
        selectedSeason = knownSeason || (confirmed && !previous?.aliases.has(season) ? season : "");
      }
      if (selectedSeason !== undefined) {
        // Remember only confirmed pairs for the lifetime of this SPA. A
        // return to an earlier EP can then recognize its own season again.
        const aliases = previous?.aliases || new Map<string, string>();
        if (selectedSeason) {
          aliases.set(media, selectedSeason);
          aliases.set(selectedSeason, media);
        }
        state.officialBangumiSeasonMedia = { season: selectedSeason, mediaId, aliases };
      }
    }
    if (pathSeason) liveKeys.push(`bili:ss${stripBiliPrefix(pathSeason, "ss")}`);
    if (liveKeys.length) return liveKeys.filter((value, index, list) => list.indexOf(value) === index);
    const fallbackKey = getStableBiliSubjectKey();
    return fallbackKey ? [fallbackKey] : [];
  }

  function getOfficialBangumiSectionBindingKeys(): string[] {
    const sectionTitle = getOfficialBangumiDistinctSectionTitle();
    if (!sectionTitle) return [];
    const sectionToken = normalizeBindingToken(sectionTitle);
    if (!sectionToken) return [];
    // Only live URL/DOM bases participate when available. This prevents stale
    // __INITIAL_STATE__ from carrying a previous season into a SPA switch.
    return getOfficialBangumiBaseBindingKeys()
      .map((baseKey) => `${baseKey}|section:${sectionToken}`);
  }

  function getTitleBindingKey(): string {
    const titleToken = getTitleBindingTitleToken();
    if (!titleToken) return "";
    const owner = getPageOwnerInfo();
    const ownerKey = owner.mid || owner.uid || owner.name || "";
    return `title:${normalizeBindingToken(ownerKey)}|${titleToken}`;
  }

  function getTitleBindingTitleToken(): string {
    // The section and series are already cleaned separately. A search preview
    // or a second cleaning pass can drop the section (e.g. OVA or 86).
    if (isOfficialBangumiPage() && getOfficialBangumiDistinctSectionTitle()) {
      return normalizeBindingToken(getOfficialBangumiContextTitle());
    }
    return getTitleBindingInfo().token;
  }

  function getTitleEdition(value: string): string {
    // Chinese prefixes and suffixes may touch the name. Inside a title
    // require a separate label, so 第1集《特别篇》 remains a subtitle.
    const text = String(value || "").normalize("NFKC").trim().replace(/劇場版/g, "剧场版").replace(/特別篇/g, "特别篇");
    // Uploader tags use brackets. Cached subject names can instead have
    // a separate suffix. Never split a work name like Spring or NOVA.
    const extra = /[【\[(]\s*(OVA|OAD|SP)\s*[】\])]|(?:^|\s)(OVA|OAD|SP)$/i.exec(text);
    if (extra) return (extra[1] || extra[2]).toLowerCase();
    return /^(?:剧场版|特别篇)|(?:剧场版|特别篇)$/.exec(text)?.[0]
      || /[\s【\[(》」』】\]](剧场版|特别篇)[\s】\])《「『【\[]/u.exec(text)?.[1] || "";
  }

  function getTitleBindingInfo(): TitleBindingInfo {
    const rawTitle = getPageTitle();
    const preview = shouldUseRawTitleForPreview(rawTitle);
    const sourceTitle = preview
      ? rawTitle
      : getOfficialBangumiContextTitle() || getSeriesTitle() || rawTitle;
    const cleanedTitle = resolveCurrentPageTitle(rawTitle);
    const subdivisionTitles = [...new Set([sourceTitle, getSeriesTitle(), rawTitle].filter(Boolean))];
    const seasons = subdivisionTitles.map(getTitleSeasonEvidence);
    const seasonNo = seasons.find(Boolean) || 0;
    const ambiguousSeason = seasons.some((season) => season !== 0 && season !== seasonNo);
    const sourceToken = normalizeTitleMatchToken(sourceTitle);
    // Keep preview searches generic, but never let binding an explicitly
    // labelled extra overwrite the TV title key stripped by cleanTitle.
    const cleanedEdition = getTitleEdition(cleanedTitle);
    // OVA/OAD/SP alone also enable preview mode. Keep a generic key for
    // trailers and other promotional material even if they carry these tags.
    const previewOnly = preview && shouldUseRawTitleForPreview(rawTitle.normalize("NFKC").replace(/\b(?:OVA|OAD|SP)\b/gi, " "));
    const edition = previewOnly ? null : cleanedEdition || getTitleEdition(rawTitle) || getTitleEdition(sourceTitle);
    const token = normalizeBindingToken(cleanedTitle && edition && !cleanedEdition ? cleanedTitle + edition : cleanedTitle);
    const matchToken = normalizeTitleMatchToken(cleanedTitle);
    const suspiciousToken = /^(?:(?:第)?\d+(?:话|話|集)?|第|话|話|集|pv\d*|op\d*|ed\d*|预告|預告|番宣|动画|動畫|动漫|動漫|新番)$/i.test(matchToken);
    const sourceLength = Array.from(sourceToken).length;
    const cleanedLength = Array.from(matchToken).length;
    const retainedRatio = sourceLength ? cleanedLength / sourceLength : 0;
    let confidence = 1;
    if (!matchToken) confidence = 0;
    else if (suspiciousToken) confidence = 0.1;
    else if (cleanedLength <= 2) confidence = 0.35;
    else if (sourceLength >= 8 && cleanedLength <= 3) confidence = 0.4;
    else if (sourceLength >= 12 && cleanedLength <= 6 && retainedRatio < 0.28) confidence = 0.5;
    return { sourceTitle, cleanedTitle, token, matchToken, edition, seasonNo, ambiguousSeason, confidence,
      lowConfidence: confidence < 0.6, subdivisionTitles };
  }

  function canReuseTitleBinding(subjectId: SubjectId): boolean {
    const titleInfo = getTitleBindingInfo();
    const evidence = state.bindingSubjects && state.bindingSubjects[String(subjectId)];
    const names = evidence && Array.isArray(evidence.names) ? evidence.names : [];
    const currentSeason = titleInfo.seasonNo || 1;
    const evidenceSeasons = names.map(getTitleSeasonEvidence);
    const seasonConflict = titleInfo.ambiguousSeason
      || evidenceSeasons.some((season) => season !== 0 && season !== currentSeason)
      || (currentSeason > 1 && !evidenceSeasons.includes(currentSeason));
    // Legacy title keys may already point at a movie or a special.
    const editionConflict = titleInfo.edition !== null && names.some((name) => {
      const edition = getTitleEdition(name);
      return edition && edition !== titleInfo.edition;
    });
    if (seasonConflict || editionConflict || hasTitleSubdivisionConflict(titleInfo.subdivisionTitles || titleInfo.sourceTitle, names)) {
      state.bindingGuardMessage = "当前视频的季度、篇章或版本与已有标题绑定不一致或缺少对应证据，已暂停自动绑定；请确认正确的 Bangumi 条目。";
      state.message = state.bindingGuardMessage;
      return false;
    }
    if (!titleInfo.lowConfidence) {
      if (state.message === state.bindingGuardMessage) state.message = "";
      state.bindingGuardMessage = "";
      return true;
    }
    if (doesCurrentTitleMatchSubjectEvidence(evidence, titleInfo)) {
      if (state.message === state.bindingGuardMessage) state.message = "";
      state.bindingGuardMessage = "";
      return true;
    }
    const hasEvidence = evidence && Array.isArray(evidence.names) && evidence.names.length;
    state.bindingGuardMessage = hasEvidence
      ? "检测到低置信度标题，且完整标题与已记录的 Bangumi 名称/别名不一致，已暂停自动绑定；请搜索并确认正确条目。"
      : "检测到低置信度标题，但旧绑定缺少 Bangumi 名称/别名资料，已暂停自动绑定；请搜索并确认正确条目。";
    state.message = state.bindingGuardMessage;
    return false;
  }

  function doesCurrentTitleMatchSubjectEvidence(evidence: BindingEvidence | undefined, titleInfo = getTitleBindingInfo()): boolean {
    const names = evidence && Array.isArray(evidence.names) ? evidence.names : [];
    if (!names.length) return false;
    const rawTitle = getPageTitle();
    const normalizedRawTitle = normalizeTitleText(rawTitle);
    const fullTitles = [getOfficialBangumiContextTitle(), getSeriesTitle(), rawTitle].filter(Boolean);
    const candidates = [
      getOfficialBangumiContextTitle(),
      getSeriesTitle(),
      rawTitle,
      titleInfo.cleanedTitle,
      state.pageTitle,
      extractAnimeWorkTitle(normalizedRawTitle),
      extractQuotedWorkTitle(normalizedRawTitle),
    ].map(normalizeTitleMatchToken).filter(Boolean);
    return names.some((name) => {
      const subjectName = normalizeTitleMatchToken(name);
      if (fullTitles.some((fullTitle) => hasTitleSeasonConflict(fullTitle, name))) return false;
      return candidates.some((candidate) => isTitleEvidenceMatch(candidate, subjectName));
    });
  }

  function isTitleEvidenceMatch(candidate: string, subjectName: string): boolean {
    if (!candidate || !subjectName) return false;
    if (hasTitleSeasonConflict(candidate, subjectName)) return false;
    if (candidate === subjectName) return true;
    const candidateLength = Array.from(candidate).length;
    const nameLength = Array.from(subjectName).length;
    if (nameLength >= 3 && candidate.includes(subjectName)) return true;
    if (candidateLength >= 4 && subjectName.includes(candidate) && candidateLength / nameLength >= 0.65) return true;
    const lengthRatio = Math.min(candidateLength, nameLength) / Math.max(candidateLength, nameLength);
    return candidateLength >= 4 && nameLength >= 4 && lengthRatio >= 0.6 && getTitleBigramDice(candidate, subjectName) >= 0.78;
  }

  function getTitleSubdivisionInfo(value: string | string[]): SubdivisionInfo {
    const titles = Array.isArray(value) ? value : [value];
    const words: Record<string, number> = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9, ten: 10, tenth: 10, eleven: 11, eleventh: 11, twelve: 12, twelfth: 12 };
    const cn = "(?:\\d{1,2}|[零〇一二两兩三四五六七八九十]{1,3})";
    const en = "(?:\\d{1,2}(?:st|nd|rd|th)?|" + Object.keys(words).join("|") + "|[ivxlcdm]+)";
    const ordinal = "(?:\\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|[ivxlcdm]+)";
    const patterns = [
      new RegExp("(?<![a-z0-9])(?:part|cour)\\s*[:._-]?\\s*(" + en + ")(?=$|[^a-z0-9])", "gu"),
      new RegExp("(?<![a-z0-9])(" + ordinal + ")\\s*(?:part|cour)\\b", "gu"),
      new RegExp("第\\s*(" + cn + ")\\s*部(?:分)?", "gu"),
    ];
    const number = (token: string): number => {
      const raw = String(token || "").replace(/^(\d+)(?:st|nd|rd|th)$/, "$1");
      if (/^\d+$/.test(raw)) return Number(raw);
      if (words[raw]) return words[raw];
      if (/^(?=.+)(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/.test(raw)) {
        const roman: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 };
        return [...raw].reduce((total, char, index) => total + (roman[char] < (roman[raw[index + 1]] || 0) ? -roman[char] : roman[char]), 0);
      }
      return parseChineseTitleNumber(raw);
    };
    const parsed = titles.flatMap((title) => {
      const text = String(title || "").normalize("NFKC").toLowerCase();
      return patterns.flatMap((pattern, index) => Array.from(text.matchAll(pattern))
        .filter((match) => index !== 1 || !/(?<![a-z0-9])(?:season|s|シーズン)\s*[:._-]?\s*$/u.test(text.slice(0, match.index)))
        .map((match) => number(match[1])));
    });
    const numbers = [...new Set(parsed.filter((item) => Number.isInteger(item) && item > 0 && item < 100))];
    return { explicit: parsed.length > 0, number: numbers.length === 1 ? numbers[0] : 0,
      ambiguous: numbers.length > 1 || parsed.some((item) => !Number.isInteger(item) || item <= 0 || item >= 100) };
  }

  function hasTitleSubdivisionConflict(candidate: string | string[], subjectName: string | string[]): boolean {
    const current = getTitleSubdivisionInfo(candidate);
    const stored = getTitleSubdivisionInfo(subjectName);
    if (current.ambiguous || stored.ambiguous) return true;
    if (!current.explicit && !stored.explicit) return false;
    return !current.explicit || !stored.explicit || current.number !== stored.number;
  }

  function hasTitleSeasonConflict(candidate: string, subjectName: string): boolean {
    if (hasTitleSubdivisionConflict(candidate, subjectName)) return true;
    const candidateSeason = getTitleSeasonNumber(candidate);
    const subjectSeason = getTitleSeasonNumber(subjectName);
    if (candidateSeason && subjectSeason) return candidateSeason !== subjectSeason;
    return candidateSeason > 1 && !subjectSeason;
  }

  function getTitleSeasonNumber(value: string): number {
    return getTitleSeasonEvidence(value) ?? 0;
  }

  // No season marker (0) is compatible with a generic alias. Multiple
  // seasons (null) cannot identify a single subject for title migration.
  function getTitleSeasonEvidence(value: string): number | null {
    const text = String(value || "").normalize("NFKC").toLowerCase();
    const words: Record<string, number> = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9, ten: 10, tenth: 10, eleven: 11, eleventh: 11, twelve: 12, twelfth: 12 };
    const cn = "(?:\\d{1,2}|[零〇一二两兩三四五六七八九十]{1,3})";
    const en = "(?:\\d{1,2}(?:st|nd|rd|th)?|" + Object.keys(words).join("|") + "|[ivxlcdm]+)";
    const ordinal = "(?:\\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|[ivxlcdm]+)";
    const number = (token: string): number => {
      const raw = String(token || "").replace(/^(\d+)(?:st|nd|rd|th)$/, "$1");
      if (/^\d+$/.test(raw)) return Number(raw);
      if (words[raw]) return words[raw];
      if (/^(?=.+)(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/.test(raw)) {
        const values: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 };
        return [...raw].reduce((total, char, index) => total + (values[char] < (values[raw[index + 1]] || 0) ? -values[char] : values[char]), 0);
      }
      return parseChineseTitleNumber(raw);
    };
    const separator = "(?:[-~～–—/、,+&]|至|到|和|与|及|\\bto\\b|\\band\\b)";
    const rangePatterns = [
      "(?:全|共)\\s*(?:第\\s*)?" + cn + "\\s*(?:季|期)",
      "(?:第\\s*)?" + cn + "\\s*(?:季|期)?\\s*(?:" + separator + "\\s*(?:第\\s*)?" + cn + "\\s*(?:季|期)?\\s*)+(?:季|期)",
      "\\b(?:seasons?|s)\\s*" + en + "\\s*(?:" + separator + "\\s*(?:(?:seasons?|s)\\s*)?" + en + "\\b)",
      "\\b" + ordinal + "\\s*(?:" + separator + "\\s*" + ordinal + "\\s*)+seasons?\\b",
      "\\b(?:all|complete)\\s+" + en + "\\s+seasons?\\b",
    ];
    if (rangePatterns.some((pattern) => new RegExp(pattern, "iu").test(text))) return null;
    const patterns = [
      new RegExp("第\\s*(" + cn + ")\\s*(?:季|期|シーズン)", "gu"),
      new RegExp("(?:^|[^\\p{L}\\p{N}])(" + cn + ")\\s*(?:季|期)(?=$|[\\s\\p{P}\\p{S}])", "gu"),
      /(?<!\d)(\d{1,2})\s*(?:季|期)(?=$|[\s\p{P}\p{S}])/gu,
      new RegExp("(?<![a-z0-9])(" + ordinal + ")\\s*(?:season\\b|シーズン)", "gu"),
      new RegExp("(?<![a-z0-9])(?:season|シーズン)\\s*[:._-]?\\s*(" + en + ")(?=$|[^a-z0-9])", "gu"),
      /(?<![a-z0-9])s\s*[:._-]?\s*(\d{1,2})(?=$|[^a-z0-9]|e(?:p(?:isode)?)?\.?\s*\d)/gu,
    ];
    const seasons = [...new Set(patterns.flatMap((pattern, index) => Array.from(text.matchAll(pattern))
      .filter((match) => index !== 3 || !/(?<![a-z0-9])(?:part|cour|season|s|シーズン)\s*[:._-]?\s*$/iu.test(text.slice(0, match.index)))
      .map((match) => number(match[1]))).filter((season) => season > 0 && season < 100))];
    // An alias may include only the subdivision. It must not add a season
    // to the evidence gathered from all aliases for the same subject.
    return seasons.length > 1 ? null : seasons[0] || 0;
  }

  function parseChineseTitleNumber(value: string): number {
    return parseChineseNumber(value) || 0;
  }

  function getTitleBigramDice(left: string, right: string): number {
    const leftChars = Array.from(left);
    const rightChars = Array.from(right);
    if (leftChars.length < 2 || rightChars.length < 2) return 0;
    const rightPairs = new Map<string, number>();
    for (let index = 0; index < rightChars.length - 1; index += 1) {
      const pair = `${rightChars[index]}${rightChars[index + 1]}`;
      rightPairs.set(pair, (rightPairs.get(pair) || 0) + 1);
    }
    let matches = 0;
    for (let index = 0; index < leftChars.length - 1; index += 1) {
      const pair = `${leftChars[index]}${leftChars[index + 1]}`;
      const count = rightPairs.get(pair) || 0;
      if (!count) continue;
      matches += 1;
      rightPairs.set(pair, count - 1);
    }
    return (2 * matches) / (leftChars.length + rightChars.length - 2);
  }

  function normalizeTitleMatchToken(value: string): string {
    const text = String(value || "");
    const normalized = typeof text.normalize === "function" ? text.normalize("NFKC") : text;
    return normalized
      .toLowerCase()
      .replace(/_哔哩哔哩_bilibili.*$/i, "")
      .replace(/[\s\p{P}\p{S}]+/gu, "")
      .trim();
  }

  async function rememberBindingSubject(subject: InferenceSubject, canRemember?: () => boolean): Promise<void> {
    const subjectId = Number(subject && subject.id);
    const extractedNames = extractSubjectBindingNames(subject);
    const declaredTotalEpisodes = getDeclaredTotalEpisodeCount(subject);
    if (!subjectId || (!extractedNames.length && declaredTotalEpisodes == null)) return;
    await updateStoredBindingSubjects((subjects) => {
      if (canRemember && !canRemember()) return false;
      const key = String(subjectId);
      const stored = subjects[key];
      if (Object.hasOwn(subjects, key) && !isUsableBindingEvidence(stored)) {
        throw new Error("本地条目缓存记录格式异常，已保留原有数据。");
      }
      const previous = stored ?? {};
      const previousNames = Array.isArray(previous.names) ? previous.names : [];
      const names = uniqueSubjectBindingNames([...extractedNames, ...previousNames]).slice(0, 40);
      const previousTotalEpisodes = normalizeBindingEpisodeTotal(previous.totalEpisodes);
      const nextTotalEpisodes = declaredTotalEpisodes == null ? previousTotalEpisodes : declaredTotalEpisodes;
      if (
        JSON.stringify(names) === JSON.stringify(previousNames)
        && nextTotalEpisodes === previousTotalEpisodes
      ) return false;
      subjects[key] = {
        ...previous,
        names,
        ...(nextTotalEpisodes == null ? {} : { totalEpisodes: nextTotalEpisodes }),
        updatedAt: Date.now(),
      };
      return true;
    });
  }

  function extractSubjectBindingNames(subject: InferenceSubject): string[] {
    const values = [subject && subject.name_cn, subject && subject.name];
    const infobox = subject && Array.isArray(subject.infobox) ? subject.infobox : [];
    infobox.forEach((item) => {
      const key = normalizeSubjectInfoKey(item && item.key).toLowerCase();
      if (["别名", "別名", "alias", "aliases"].includes(key)) collectSubjectBindingNameValues(item.value, values);
    });
    return uniqueSubjectBindingNames(values);
  }

  function collectSubjectBindingNameValues(value: InfoboxValue, target: (string | undefined)[]): void {
    if (Array.isArray(value)) {
      value.forEach((item) => collectSubjectBindingNameValues(item, target));
      return;
    }
    if (value && typeof value === "object") {
      collectSubjectBindingNameValues(value.v || value.value || value.name || value.title, target);
      return;
    }
    if (typeof value === "string") {
      value.split(/[\r\n]+/).map((item) => item.trim()).filter(Boolean).forEach((item) => target.push(item));
    }
  }

  function uniqueSubjectBindingNames(values: (string | undefined)[]): string[] {
    const seen = new Set<string>();
    return values.map((value) => String(value || "").trim()).filter((value) => {
      const token = normalizeTitleMatchToken(value);
      if (!token || seen.has(token)) return false;
      seen.add(token);
      return true;
    });
  }

  function getCrossOwnerTitleBinding(): number | null {
    if (!isWhitelistedOwner()) return null;
    const titleToken = getTitleBindingTitleToken();
    return getUniqueTitleBindingByToken(titleToken, getTitleBindingKey());
  }

  function getNonMainTitleBinding(): number | null {
    if (!isNonMainPreviewPage()) return null;
    const titleToken = getNonMainPreviewTitleToken();
    return getUniqueTitleBindingByToken(titleToken, getTitleBindingKey());
  }

  function getUniqueTitleBindingByToken(titleToken: string, excludeKey: string): number | null {
    const uniqueSubjectIds = getTitleBindingSubjectIdsByToken(titleToken, excludeKey);
    return uniqueSubjectIds.length === 1 ? uniqueSubjectIds[0] : null;
  }

  function getTitleBindingSubjectIdsByToken(titleToken: string, excludeKey = ""): number[] {
    if (!titleToken) return [];
    const titleSuffix = `|${titleToken}`;
    const subjectIds = Object.entries(state.bindings || {})
      .filter(([key, subjectId]) => key.startsWith("title:") && key.endsWith(titleSuffix) && key !== excludeKey && subjectId)
      .map(([, subjectId]) => typeof subjectId === "string" ? Number(subjectId) : subjectId)
      .filter(subjectId => Number.isSafeInteger(subjectId) && subjectId > 0);
    return subjectIds.filter((subjectId, index, list) => list.indexOf(subjectId) === index);
  }

  function getPathToken(prefix: BiliPrefix): string {
    const match = location.pathname.match(new RegExp(`\\/${prefix}(\\d+)`, "i"));
    return match ? `${prefix}${match[1]}` : "";
  }

  function stripBiliPrefix(value: string | number, prefix: BiliPrefix): string {
    return String(value || "").replace(new RegExp(`^${prefix}`, "i"), "");
  }

  function normalizeBindingToken(value: string | number): string {
    return String(value || "").trim().toLowerCase().replace(/\s+/g, "");
  }

  function parseBangumiSubjectId(value: string): number | null {
    const text = String(value || "").trim();
    if (/^\d{1,9}$/.test(text)) return Number(text) || null;
    // Direct input binds immediately. Never use a truncated ID or a
    // /subject/ path embedded in another site's URL or query string.
    const match = text.match(/^(?:(?:(?:https?:)?\/\/)?(?:www\.)?(?:bgm\.tv|bangumi\.tv|chii\.in))?\/subject\/(\d{1,9})(?:[/?#]\S*)?$/i);
    return Number(match?.[1]) || null;
  }

  function matchesWhitelistEntry(entry: string, owner: VideoOwner, candidates: string[], matchPage: boolean | "explicit" = false): boolean {
    const normalized = normalizeWhitelistToken(entry);
    if (!normalized) return false;
    // A numeric UID must be the current uploader's ID. Names, query strings
    // and other uploaders' IDs may all contain the same digits.
    if (/^\d+$/.test(normalized)) {
      return [owner.mid, owner.uid].some(id => String(id ?? "").trim() === normalized);
    }
    const video = normalized.match(/^(?:bili:|\/video\/)?(bv[a-z0-9]{10})\/?$/);
    if (video) return matchPage && video[1] === normalizeWhitelistToken(getBvIdFromUrl());
    // An AV path saved before the uploader loads identifies one archive.
    // Compare IDs as strings, ignoring leading zeros and the trailing slash.
    const av = /^\/video\/av(\d+)\/?$/.exec(normalized);
    if (av) return matchPage && av[1].replace(/^0+/, "") === /^\/video\/av0*([1-9]\d*)\/?$/i.exec(location.pathname)?.[1];
    if (matchPage === "explicit") {
      // A legacy substring in a tracking query or in a longer season ID
      // may open the panel, but must never authorize sending page titles.
      if ([owner.name, owner.username].some(name => name && normalizeWhitelistToken(name).includes(normalized))) return true;
      const token = normalized.replace(/\/$/, "");
      return Boolean(token) && [state.pageKey, state.pageKey.split("|section:")[0], location.pathname, location.href]
        .some(value => normalizeWhitelistToken(value).replace(/\/$/, "") === token);
    }
    return candidates.some(candidate => candidate.includes(normalized));
  }

  function isWhitelistedPage(whitelist = state.whitelist, explicit = false): boolean {
    if (!whitelist.length) return false;
    const owner = getPageOwnerInfo();
    const candidates = getWhitelistCandidates(owner).map(normalizeWhitelistToken).filter(Boolean);
    return whitelist.some(entry => matchesWhitelistEntry(entry, owner, candidates, explicit ? "explicit" : true));
  }
