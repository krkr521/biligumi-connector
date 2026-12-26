import type { EpisodeListState, VideoPart } from "../types/episodes";

export type {
  detectCurrentEpisodeNo,
  detectEpisodeNo,
  extractAnimeWorkTitle,
  extractQuotedWorkTitle,
  getNonMainPreviewTitleToken,
  getOfficialBangumiContextTitle,
  getOfficialBangumiDistinctSectionTitle,
  hasEpisodeRangeMarker,
  hasMultipleEpisodeLabels,
  isNonMainEpisodeTitle,
  isPromotionOrClipTitle,
  isNonMainPreviewPage,
  normalizeEpisodeSeparators,
  normalizeTitleText,
  resolveCurrentPageTitle,
  shouldUseRawTitleForPreview,
};

type SubjectName = { id: number; name?: string; name_cn?: string };
type EpisodeDetectionOptions = { allowBare?: boolean; allowZero?: boolean; official?: boolean };
type EpisodeNumberSource = Exclude<EpisodeListState["currentEpisodeNumberSource"], "">;

declare const state: Pick<EpisodeListState, "currentEpisodeNumberSource" | "currentEpisodePartKey" | "officialEpisodeOrdinal"> & {
  officialBangumiPlayingSection: import("../types/initial-state").ConnectorState["officialBangumiPlayingSection"];
  routeSelectionKey: string;
  unconfirmedVideoTitle: string;
  rawTitle: string;
  pageTitle: string;
  subjectId: number | null;
  subject: SubjectName | null;
  nonMainPreviewEnabled: boolean;
  aiTitles?: { canUsePartTitle?(heading: string): boolean };
};
declare const EPISODE_PATTERNS: readonly RegExp[];
declare const TITLE_PROPERTY_TAGS: readonly string[];
declare const COMMON_RESOLUTIONS: ReadonlySet<number>;

declare const getTitleSeasonNumber: typeof import("./video-page").getTitleSeasonNumber;
declare const normalizeBindingToken: typeof import("./video-page").normalizeBindingToken;
declare const isOfficialBangumiPage: typeof import("./video-page").isOfficialBangumiPage;
declare const isWhitelistedPage: typeof import("./video-page").isWhitelistedPage;
declare const displaySubjectName: typeof import("./episodes").displaySubjectName;
declare const getCurrentVideoPartContext: typeof import("./parts").getCurrentVideoPartContext;
declare const getCurrentAvEpisodePart: typeof import("./parts").getCurrentAvEpisodePart;
declare const getLongVideoPartCacheKey: typeof import("./parts").getLongVideoPartCacheKey;
declare const getCurrentCollectionPartContext: typeof import("./collection-layout").getCurrentCollectionPartContext;
declare const getCurrentCollectionLayoutContext: typeof import("./collection-layout").getCurrentCollectionLayoutContext;
declare const isCurrentOrdinaryEpisodeCollection: typeof import("./collection-layout").isCurrentOrdinaryEpisodeCollection;
declare const getCollectionMappingRule: typeof import("./collection-layout").getCollectionMappingRule;
declare const getCollectionMappedEpisodeNo: typeof import("./collection-layout").getCollectionMappedEpisodeNo;
declare const getOfficialBangumiProgress: typeof import("./episodes").getOfficialBangumiProgress;
declare const hasOfficialOrdinalConflict: typeof import("./episodes").hasOfficialOrdinalConflict;
declare const getCurrentRouteSelectionKey: typeof import("./api").getCurrentRouteSelectionKey;
declare const getCurrentVideoPartEpisodeNo: typeof import("./episodes").getCurrentVideoPartEpisodeNo;
declare const parseChineseNumber: typeof import("./collection-layout").parseChineseNumber;
declare const getActiveEpisodeText: typeof import("./timeline").getActiveEpisodeText;
declare const refreshEpisodeContextIfChanged: typeof import("./episode-recognition").refreshEpisodeContextIfChanged;

  function normalizeOfficialBangumiSectionTitle(value: string): string {
    const label = stripOfficialBangumiProgressSuffix(value);
    // A standalone section label names the attached work. The ordinary title
    // cleaner drops OVA/SP tags and treats a trailing movie number as an episode.
    const wrapper = label.match(/^【([^】]+)】$|^\[([^\]]+)\]$/);
    const marker = (wrapper?.[1] || wrapper?.[2] || label).trim();
    if (/^(?:OVA|OAD|SP|剧场版|劇場版|特别篇|特別篇)(?:\s*\d+)?$/i.test(marker)) return marker;
    return cleanTitle(label).replace(/\s*(?:动画|動畫)\s*$/i, "").trim();
  }

  function isOfficialBangumiSectionContainedInSeries(sectionTitle: string, seriesTitle: string = getSeriesTitle()): boolean {
    const seriesToken = normalizeBindingToken(cleanTitle(seriesTitle));
    const sectionToken = normalizeBindingToken(sectionTitle);
    if (!sectionToken || !seriesToken) return false;
    if (seriesToken === sectionToken) return true;
    // Season/part tags are usually a trailing fragment of the series title
    // (e.g. series "...第三季", section "第三季"). Avoid broad includes() that
    // drops short legitimate section labels merely appearing mid-series.
    if (seriesToken.endsWith(sectionToken)) return true;
    if (/^(?:第?[0-9一二三四五六七八九十百千两兩]+(?:季|期|部|部分|章|篇)|season\s*\d+|s\d+)$/i.test(sectionTitle)
      && seriesToken.includes(sectionToken)) {
      return true;
    }
    return false;
  }

  function getOfficialBangumiDistinctSectionTitle(): string {
    const sectionTitle = normalizeOfficialBangumiSectionTitle(getOfficialBangumiSectionTitle());
    if (!sectionTitle || /^(?:正片|本篇|选集|選集|剧集|劇集|全部|全集)$/i.test(sectionTitle)) return "";
    const sectionToken = normalizeBindingToken(sectionTitle);
    if (!sectionToken || isOfficialBangumiSectionContainedInSeries(sectionTitle)) return "";
    return sectionTitle;
  }

  function getOfficialBangumiContextTitle(): string {
    const seriesTitle = cleanTitle(getSeriesTitle());
    const sectionTitle = getOfficialBangumiDistinctSectionTitle();
    if (!sectionTitle) return seriesTitle;
    if (!seriesTitle) return sectionTitle;
    return `${seriesTitle} ${sectionTitle}`;
  }

  function resolveCurrentPageTitle(rawTitle: string = getPageTitle()): string {
    if (shouldUseRawTitleForPreview(rawTitle)) return cleanTitle(rawTitle);
    return cleanTitle(getOfficialBangumiContextTitle() || getSeriesTitle() || rawTitle);
  }

  function cleanTitle(title: string): string {
    const normalized = normalizeTitleText(title);
    const normalizedAnimeWorkTitle = extractAnimeWorkTitle(normalized);
    if (normalizedAnimeWorkTitle) return cleanupAnimeTitle(normalizedAnimeWorkTitle);
    const titleBeforeQuotedEpisode = extractTitleBeforeEpisodeMarker(normalized);
    if (titleBeforeQuotedEpisode) return cleanupAnimeTitle(titleBeforeQuotedEpisode);
    const raw = stripEpisodeMarkersAtEdges(normalized);
    if (!raw) return "";

    const animeWorkTitle = extractAnimeWorkTitle(raw);
    if (animeWorkTitle) return cleanupAnimeTitle(animeWorkTitle);

    if (isNonMainEpisodeTitle(raw) || isWhitelistNewsNonMainTitle(raw)) {
      const edgeStrippedTitle = stripNonMainEdgeBracketTags(raw);
      const markerStrippedTitle = stripNonMainMarkerTail(edgeStrippedTitle);
      const promoStrippedTitle = stripNonMainPromoSuffix(markerStrippedTitle);
      const strippedTitle = cleanupAnimeTitle(extractQuotedWorkTitle(promoStrippedTitle) || getNonMainTitleSource(promoStrippedTitle));
      return strippedTitle;
    }

    const titleBeforeEpisode = extractTitleBeforeEpisodeMarker(raw);
    if (titleBeforeEpisode) return cleanupAnimeTitle(titleBeforeEpisode);

    const titleAfterJapaneseQuote = extractTitleAfterJapaneseQuoteBeforeEpisode(raw);
    if (titleAfterJapaneseQuote) return cleanupAnimeTitle(titleAfterJapaneseQuote);

    const bookTitle = raw.match(/《([^》]+)》/);
    if (bookTitle && !isTitlePropertyTag(bookTitle[1])) return cleanupAnimeTitle(bookTitle[1]);

    const cornerTitle = raw.match(/『([^』]+)』/);
    if (cornerTitle && !isTitlePropertyTag(cornerTitle[1])) return cleanupAnimeTitle(cornerTitle[1]);

    const fullBracket = raw.match(/【([^】]+)】/);
    if (fullBracket) {
      const content = fullBracket[1].trim();
      const afterBracket = raw.replace(/【[^】]+】/, " ").trim();
      const afterTitle = cleanupAnimeTitle(afterBracket);
      if (isNonMainEpisodeTitle(afterBracket) && !isTitleMetaTag(content)) return cleanupAnimeTitle(content);
      if (afterTitle && (isTitleMetaTag(content) || detectEpisodeNo(afterBracket))) return afterTitle;
      if (!isTitleMetaTag(content)) return cleanupAnimeTitle(content);
      if (afterTitle) return afterTitle;
    }

    const squareBracket = raw.match(/\[([^\]]+)\]/);
    if (squareBracket) {
      const content = squareBracket[1].trim();
      const afterBracket = raw.replace(/\[[^\]]+\]/, " ").trim();
      const afterTitle = cleanupAnimeTitle(afterBracket);
      if (isNonMainEpisodeTitle(afterBracket) && !isTitleMetaTag(content) && !/^[0-9]+(?:\.[0-9]+)?$/.test(content)) return cleanupAnimeTitle(content);
      if (afterTitle && (isTitleMetaTag(content) || detectEpisodeNo(afterBracket))) return afterTitle;
      if (!isTitleMetaTag(content) && !/^[0-9]+(?:\.[0-9]+)?$/.test(content)) return cleanupAnimeTitle(content);
      if (afterTitle) return afterTitle;
    }

    return cleanupAnimeTitle(raw);
  }

  function extractAnimeWorkTitle(title: string): string {
    const text = String(title || "");
    const patterns = [
      /(?:TV\s*)?(?:动画|動畫|アニメ|anime|ANIME|电视动画|電視動畫)[^「」『』《》【】"'“”]{0,18}[「『《【"'“]([^」』》】"'”]+)[」』》】"'”]/i,
      /[「『《【"'“]([^」』》】"'”]+)[」』》】"'”]\s*(?:TV\s*)?(?:动画|動畫|アニメ|anime|ANIME|电视动画|電視動畫)/i,
    ];
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match && match[1] && !isTitleMetaTag(match[1])) return match[1].trim();
    }
    return "";
  }

  function extractQuotedWorkTitle(title: string): string {
    const text = String(title || "");
    const patterns = [
      /《([^》]+)》/,
      /『([^』]+)』/,
      /「([^」]+)」/,
      /“([^”]+)”/,
      /"([^"]+)"/,
    ];
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match && match[1] && !isTitleMetaTag(match[1])) return match[1].trim();
    }
    return "";
  }

  function getNonMainTitleSource(title: string): string {
    const withoutLeadingMeta = String(title || "").replace(/^[【\[]([^】\]]+)[】\]]\s*/i, (match, content: string) => (isTitleMetaTag(content) ? " " : match)).trim();
    const parts = withoutLeadingMeta.split(/\s*[\/／]\s*/).map((part) => part.trim()).filter(Boolean);
    return parts.length > 1 ? parts[parts.length - 1] : withoutLeadingMeta;
  }

  function extractTitleBeforeEpisodeMarker(title: string): string {
    const text = String(title || "");
    const quotedSubtitle = "(?:《[^》]+》|「[^」]+」|『[^』]+』|“[^”]+”|\"[^\"]+\")";
    const leadingMeta = "(?:\\s*[【\\[][^\\]】]+[\\]】])?\\s*";
    const trailingMeta = "(?:\\s*[【\\[][^\\]】]+[\\]】])*\\s*";
    const patterns = [
      new RegExp(`^${leadingMeta}(.+?)\\s+${EPISODE_MARKER_SOURCE}\\s*${quotedSubtitle}${trailingMeta}$`, "i"),
      new RegExp(`^${leadingMeta}(.+?)${quotedSubtitle}\\s*${EPISODE_MARKER_SOURCE}${trailingMeta}$`, "i"),
      new RegExp(`^${leadingMeta}(.+?)\\s+${EPISODE_MARKER_SOURCE}\\s*$`, "i"),
    ];
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match && match[1]) return match[1].trim();
    }
    return "";
  }

  function extractTitleAfterJapaneseQuoteBeforeEpisode(title: string): string {
    const text = String(title || "");
    const match = text.match(/^[\s【\[][^\]】]+[\]】]\s*[「『][^」』]+[」』]\s*(.+?)\s+(?:S\d+\s*)?0*\d{1,3}(?:\s*[\[【]|$)/i)
      || text.match(/^[「『][^」』]+[」』]\s*(.+?)\s+(?:S\d+\s*)?0*\d{1,3}(?:\s*[\[【]|$)/i);
    return match && match[1] ? match[1].trim() : "";
  }

  function stripNonMainEdgeBracketTags(title: string): string {
    return String(title || "")
      .replace(/^(?:\s*[【\[][^\]】]+[\]】])+\s*/i, " ")
      .replace(/\s*(?:[【\[][^\]】]+[\]】]\s*)+$/i, " ")
      .trim();
  }

  function stripNonMainMarkerTail(title: string): string {
    return String(title || "")
      .replace(/\s*(?:(?:TV\s*)?(?:动画化|動畫化|アニメ化|anime化)\s*(?:决定|決定|确定|確定|企划|企劃|制作决定|制作決定|发表|發表|公布)|(?:剧场|劇場)?上映\s*(?:决定|決定|确定|確定)).*$/i, "")
      .replace(/(^|[^A-Za-z])(?:(?:正式|主|第\s*\d+\s*(?:[弹彈]|话|話|集)|先导|先導|定档|定檔|超|特报|特報|预告|預告)\s*)?(?:PV|CM|Blu\s*-?\s*ray\s*(?:[&＆/+]\s*DVD)?|DVD|(?:NC\s*[-_ ]?\s*)?OP|(?:NC\s*[-_ ]?\s*)?ED|番宣|预告|預告|预告片|預告片|正式预告|正式預告|主预告|主預告|先导预告|先導預告|先导|先導|特报|特報|告知|情报|情報|回顾|回顧|映像|插入曲|插入歌|主题曲|主題曲|片头曲|片頭曲|片尾曲|片头|片尾|无字幕OP|无字幕ED)\s*\d*(?:\.\d+)?.*$/, "$1")
      .trim();
  }

  function stripNonMainPromoSuffix(title: string): string {
    return String(title || "")
      .replace(/\s*(?:新|主|先导|先導)?\s*(?:视觉图|視覺圖|主视觉图|主視覺圖|视觉海报|視覺海報|海报|海報)\s*(?:公开|公開|解禁|释出|釋出)?\s*(?:[&＆+＋]\s*)?$/i, "")
      .replace(/\s*(?:公开|公開|解禁|释出|釋出)\s*(?:[&＆+＋]\s*)?$/i, "")
      .trim();
  }

  function normalizeTitleText(title: string): string {
    return String(title || "")
      .replace(/_哔哩哔哩_bilibili.*$/i, "")
      .replace(/\s*-\s*(?:番剧|番劇|国创|國創|动漫|動畫|动画|全集|高清|独家|獨家|在线观看|線上觀看)(?:\s*-\s*[^-]+)*\s*-\s*(?:bilibili|哔哩哔哩|嗶哩嗶哩).*$/i, "")
      .replace(/\s*-\s*哔哩哔哩.*$/i, "")
      .replace(/[~～〜－–—―|｜·・•、，,;；:：]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function cleanupAnimeTitle(title: string): string {
    return stripEpisodeMarkersAtEdges(title)
      .replace(new RegExp(`\\s*${EPISODE_MARKER_SOURCE}\\s*`, "gi"), " ")
      // A leading total count is metadata, but the text after it is the work title.
      .replace(/^\s*全\s*\d+(?:\.\d+)?\s*[话話集]\s*/i, "")
      .replace(/\s*全\s*\d+(?:\.\d+)?\s*[话話集].*$/i, "")
      .replace(/\s*\d+(?:\.\d+)?(?:\s*[-~]\s*\d+(?:\.\d+)?)?\s*[话話集]\s*$/i, "")
      .replace(new RegExp(`\\s*S(?:EASON)?\\s*0*(\\d+)\\s*(?:EPISODE|E(?:P)?\\.?)\\s*${EPISODE_NUMBER_SOURCE}\\s*[-~～〜－–—―至到]\\s*(?:(?:EPISODE|E(?:P)?\\.?)\\s*)?${EPISODE_NUMBER_SOURCE}\\s*$`, "i"), (_, season: string) => ` S${Number(season)}`)
      .replace(new RegExp(`\\s*(?:EPISODE|EP\\.?|#)\\s*${EPISODE_NUMBER_SOURCE}\\s*[-~～〜－–—―至到]\\s*(?:EPISODE|EP\\.?|#)?\\s*${EPISODE_NUMBER_SOURCE}\\s*$`, "i"), "")
      .replace(/\s*S(?:EASON)?\s*0*(\d+)\s*(?:EPISODE|E(?:P)?\.?)\s*\d+(?:\.\d+)?\s*$/i, (_, season: string) => ` S${Number(season)}`)
      .replace(/\s*(?:EPISODE|EP\.?|#)\s*\d+(?:\.\d+)?\s*$/i, "")
      .replace(/\s*[\[【]\s*\d+(?:\.\d+)?\s*[\]】]\s*$/i, "")
      .replace(/^[【\[]([^】\]]+)[】\]]\s*/i, (match, content: string) => (isTitleMetaTag(content) ? " " : match))
      .replace(/【[^】]*(?:4K|1080P|720P|480P|HDR|SDR|BDRIP|WEBRIP|BD|WEB|简中|繁中|简体|繁体|中字|中日|中文字幕|中文|字幕组?|汉化组|漢化組|压制|超清|高清|标清|新番|完结|全集)[^】]*】/gi, " ")
      .replace(/\[[^\]]*(?:4K|1080P|720P|480P|HDR|SDR|BDRIP|WEBRIP|BD|WEB|简中|繁中|简体|繁体|中字|中日|中文字幕|中文|字幕组?|汉化组|漢化組|压制|超清|高清|标清|新番|完结|全集)[^\]]*\]/gi, " ")
      .replace(/\s+0*([0-9]{1,3})\s*$/i, (match, value: string, offset: number, whole: string) => (
        isCommonResolutionNumber(value)
          || /(?<![a-z0-9])(?:season|s|シーズン|part|cour)\s*[:._-]?$/iu.test(whole.slice(0, offset).normalize("NFKC"))
          ? match : " "
      ))
      .replace(/\s+(?:NC\s*[-_ ]?\s*)?(?:OP|ED)\s*\d*(?:\s*[&＆/+]\s*(?:NC\s*[-_ ]?\s*)?(?:OP|ED)\s*\d*)+(?:\s*[【\[].*?[】\]])?\s*$/, "")
      .replace(/[《》『』【】\[\]]/g, " ")
      .replace(/\s*(?:NC\s*[-_ ]?\s*)?(?:OP|ED)\s*\d*(?:\s*[&＆/+]\s*(?:NC\s*[-_ ]?\s*)?(?:OP|ED)\s*\d*)+\s*$/, "")
      .replace(/\s*(?:(?:定档|定檔|放送|播出|开播|開播)\s*)?(?:告知|情报|情報)(?:\s*[+＋&＆/]\s*(?:(?:第\s*)?[一二三四五六七八九十\d]+\s*季\s*)?(?:回顾|回顧|回顾映像|回顧映像|映像|总集篇|總集篇))*\s*$/i, "")
      .replace(/\s*(?:(?:第\s*)?[一二三四五六七八九十\d]+\s*季\s*)?(?:回顾|回顧|回顾映像|回顧映像|映像|总集篇|總集篇)\s*$/i, "")
      .replace(/\s*(?:(?:正式|主|第\s*\d+\s*[弹彈]|先导|先導)\s*)?(?:PV|CM|(?:NC\s*[-_ ]?\s*)?OP|(?:NC\s*[-_ ]?\s*)?ED|OVA|OAD|SP|MAD|MMD|LIVE|MV|PV\d+|OP\d+|ED\d+|番宣|预告|預告|先导|先導|特报|特報|特典|片头|片尾|无字幕OP|无字幕ED)(?:\s*\d+(?:\.\d+)?)?\s*$/, "")
      .replace(/[\s\-~～〜－–—―|｜·・•、，,;；:：／/]+/g, " ")
      .trim();
  }

  function stripEpisodeMarkersAtEdges(title: string): string {
    return String(title || "")
      .replace(new RegExp(`^(?:\\s*[【\\[]\\s*)?${EPISODE_MARKER_SOURCE}(?:\\s*[】\\]])?[：:\\s]*`, "i"), " ")
      .replace(new RegExp(`\\s*(?:[【\\[]\\s*)?${EPISODE_MARKER_SOURCE}(?:\\s*[】\\]])?\\s*$`, "i"), " ")
      .trim();
  }

  function isTitleMetaTag(value: string): boolean {
    const text = String(value || "").trim();
    if (!text) return false;
    return isTitlePropertyTag(text) || isSeasonMarker(text) || isEpisodeMarkerToken(text) || isReleaseInfoTag(text);
  }

  function isTitlePropertyTag(value: string): boolean {
    const raw = String(value || "").trim();
    const normalized = typeof raw.normalize === "function" ? raw.normalize("NFKC") : raw;
    const upper = normalized.toUpperCase();
    if (!upper) return false;
    let remainder = upper.replace(/[\s/&＆+＋|｜,，;；:_-]+/g, "");
    TITLE_PROPERTY_TAGS
      .map((tag) => tag.toUpperCase())
      .sort((left, right) => right.length - left.length)
      .forEach((tag) => {
        remainder = remainder.split(tag).join("");
      });
    return remainder.length === 0;
  }

  function isSeasonMarker(value: string): boolean {
    const text = String(value || "").normalize("NFKC").trim().toLowerCase();
    const word = "(?:one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh|eight|eighth|nine|ninth|ten|tenth|eleven|eleventh|twelve|twelfth)";
    const roman = "(?=[ivxlc])(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})";
    const englishNumber = "(?:\\d{1,3}(?:st|nd|rd|th)?|" + word + "|" + roman + ")";
    return /^(\d{1,2})\s*月\s*(?:新番)?$/i.test(text)
      || /^第\s*[一二两兩三四五六七八九十\d]{1,3}\s*(?:季|期|部|シーズン)$/i.test(text)
      || /^\d{1,3}(?:st|nd|rd|th)\s*(?:season|part|cour)$/i.test(text)
      || /^(?:season|s|part|cour)\s*0*\d{1,3}$/i.test(text)
      || new RegExp("^(?:season|シーズン|part|cour)\\s*[:._-]?\\s*" + englishNumber + "$", "u").test(text)
      || new RegExp("^" + englishNumber + "\\s*(?:season|シーズン|part|cour)$", "u").test(text);
  }

  function isEpisodeMarkerToken(value: string): boolean {
    const text = String(value || "").trim();
    return new RegExp(`^${EPISODE_MARKER_SOURCE}$`, "i").test(text);
  }

  function isCommonResolutionNumber(value: number | string): boolean {
    const number = Number(String(value || "").trim());
    return Number.isInteger(number) && COMMON_RESOLUTIONS.has(number);
  }

  function isReleaseInfoTag(value: string): boolean {
    const dateTag = /(?:\d{4}\s*年\s*)?\d{1,2}\s*(?:月|[/.])\s*\d{0,2}\s*(?:日|号|號)?/.source;
    const releaseTag = /(?:定档|定檔|放送|播出|开播|開播)\s*(?:\d{1,2}\s*月|\d{1,2}\s*(?:月|[/.])\s*\d{0,2}\s*(?:日|号|號)?)/.source;
    const broadcastTag = /(?:首日|初回|首播)?\s*(?:[一二两兩三四五六七八九十\d]+\s*)?(?:集|话|話)?\s*(?:连播|連播|连续放送|連續放送|连续播出|連續播出)/.source;
    const infoTag = `(?:${releaseTag}|${dateTag}|${broadcastTag}|插入曲|插入歌|主题曲|主題曲|片头曲|片頭曲|片尾曲|附歌词|附歌詞|歌词|歌詞|最终章|最終章|完结篇|完結篇|剧场版|劇場版|特别篇|特別篇)`;
    return new RegExp(`^${infoTag}(?:\\s*[/／|｜-]\\s*${infoTag})*$`, "i").test(String(value || "").trim());
  }

  function isNonMainEpisodeTitle(value: string): boolean {
    const title = normalizeTitleText(value).normalize("NFKC");
    return NON_MAIN_KEYWORD_PATTERN.test(title) || NON_MAIN_EPISODE_PATTERN.test(title);
  }

  // Only unmistakable non-episodes may suppress progress. OVA, OAD, SP
  // and movies can have their own Bangumi chapters.
  function isPromotionOrClipTitle(value: string, official = false): boolean {
    const title = String(value || "").normalize("NFKC");
    if (/(?:^|[^a-z])(?:pv|(?:tv\s*)?cm|(?:nc\s*[-_]?\s*)?(?:op|ed)|mv|trailer|teaser|clips?)(?![a-z])/i.test(title)) return true;
    // Official episode subtitles such as 幕后的黑手 are not extra labels.
    // Keep labels with punctuation, e.g. 预告：下一集 and 幕后花絮！.
    const labels = /番宣|[预預予]告(?:片)?|宣[传傳]片|先[导導]片|特[报報]|花絮|幕[后後]|片段|片[头頭尾]曲|主[题題]曲|访谈|訪談|采访|採訪/g;
    for (const label of title.matchAll(labels)) {
      if (official !== true || /^(?:$|[\s\d\p{P}\p{S}]|完整版|合集|集锦|集錦)/u.test(title.slice(label.index + label[0].length))) return true;
    }
    return false;
  }

  function isAutoPreviewTitle(value: string): boolean {
    return AUTO_PREVIEW_TITLE_PATTERN.test(normalizeTitleText(value));
  }

  function isWhitelistNewsNonMainTitle(value: string): boolean {
    return WHITELIST_NEWS_NON_MAIN_PATTERN.test(normalizeTitleText(value));
  }

  function shouldUseRawTitleForPreview(rawTitle: string = state.rawTitle || getPageTitle(), whitelist?: string[]): boolean {
    return state.nonMainPreviewEnabled
      && (isNonMainEpisodeTitle(rawTitle) || (isWhitelistedPage(whitelist) && isWhitelistNewsNonMainTitle(rawTitle)));
  }

  function isNonMainPreviewPage(whitelist?: string[]): boolean {
    return shouldUseRawTitleForPreview(undefined, whitelist);
  }

  function getNonMainPreviewKeyword(): string {
    const rawTitle = state.rawTitle || getPageTitle();
    if (!isNonMainPreviewPage() || !isAutoPreviewTitle(rawTitle)) return "";
    return cleanTitle(rawTitle);
  }

  function getInlineAutoPreviewKeyword(): string {
    if (!(isWhitelistedPage() || shouldAutoShowOfficialBangumiPanel()) || state.subjectId || state.subject) return "";
    return suggestSearchKeyword();
  }

  function getNonMainPreviewTitleToken(): string {
    const keyword = getNonMainPreviewKeyword();
    return keyword ? normalizeBindingToken(keyword) : "";
  }

  function suggestSearchKeyword(): string {
    return state.subject
      ? displaySubjectName(state.subject)
      : getCurrentSeasonSearchKeyword() || getCurrentPageSearchKeyword() || cleanTitle(getBilibiliCollectionTitle());
  }

  function getCurrentPageSearchKeyword(): string {
    const keyword = String(state.pageTitle || "").trim();
    if (!keyword) return "";
    const rawTitle = String(state.rawTitle || getPageTitle() || "").trim();
    return isStandaloneBilibiliPartTitle(rawTitle) ? "" : keyword;
  }

  function isStandaloneBilibiliPartTitle(value: string): boolean {
    const raw = String(value || "");
    const normalized = typeof raw.normalize === "function" ? raw.normalize("NFKC").trim() : raw.trim();
    if (!normalized) return false;
    // Only part-style wrappers make a bare number metadata. Quoted numbers may be real titles such as 『86』.
    if (/^[（(【\[]\s*\d+(?:\.\d+)?\s*[）)】\]]$/.test(normalized)) return true;
    const unwrapped = normalized
      .replace(/^[「『《【\[]\s*/, "")
      .replace(/\s*[」』》】\]]$/, "")
      .trim();
    return new RegExp(`^${EPISODE_MARKER_SOURCE}$`, "i").test(unwrapped);
  }

  function getCurrentSeasonSearchKeyword(): string {
    const words = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9, ten: 10, tenth: 10, eleven: 11, eleventh: 11, twelve: 12, twelfth: 12 };
    const cn = "(?:\\d{1,2}|[零〇一二两兩三四五六七八九十]{1,3})";
    const en = "(?:\\d{1,2}(?:st|nd|rd|th)?|" + Object.keys(words).join("|") + "|[ivxlcdm]+)";
    const ordinal = "(?:\\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|[ivxlcdm]+)";
    const separator = "(?:[-~～–—/、,+&]|至|到|和|与|及|\\bto\\b|\\band\\b)";
    const rangePatterns = [
      "(?:全|共)\\s*(?:第\\s*)?" + cn + "\\s*(?:季|期)",
      "(?:第\\s*)?" + cn + "\\s*(?:季|期)?\\s*(?:" + separator + "\\s*(?:第\\s*)?" + cn + "\\s*(?:季|期)?\\s*)+(?:季|期)",
      "\\b(?:seasons?|s)\\s*" + en + "\\s*(?:" + separator + "\\s*(?:(?:seasons?|s)\\s*)?" + en + "\\b)",
      "\\b" + ordinal + "\\s*(?:" + separator + "\\s*" + ordinal + "\\s*)+seasons?\\b",
      "\\b(?:all|complete)\\s+" + en + "\\s+seasons?\\b",
    ];
    const patterns = [
      new RegExp("第\\s*(" + cn + ")\\s*(?:季|期|シーズン)", "gu"),
      new RegExp("(?:^|[^\\p{L}\\p{N}])(" + cn + ")\\s*(?:季|期)(?=$|[\\s\\p{P}\\p{S}])", "gu"),
      /(?<!\d)(\d{1,2})\s*(?:季|期)(?=$|[\s\p{P}\p{S}])/gu,
      new RegExp("(?<![a-z0-9])(" + ordinal + ")\\s*(?:season\\b|シーズン)", "gu"),
      new RegExp("(?<![a-z0-9])(?:season|シーズン)\\s*[:._-]?\\s*(" + en + ")(?=$|[^a-z0-9])", "gu"),
      /(?<![a-z0-9])s\s*[:._-]?\s*(\d{1,2})(?=$|[^a-z0-9]|e(?:p(?:isode)?)?\.?\s*\d)/gu,
    ];
    const collectionContext = getCurrentCollectionPartContext();
    const partContext = collectionContext || getCurrentVideoPartContext();
    const seasonNo = Number(partContext?.seasonNo) || getTitleSeasonNumber(partContext?.title || "");
    if (!Number.isInteger(seasonNo) || seasonNo <= 0) return "";
    let sourceTitle = String(state.rawTitle || getPageTitle() || "").normalize("NFKC");
    for (const pattern of rangePatterns) sourceTitle = sourceTitle.replace(new RegExp(pattern, "giu"), " ");
    for (const [index, pattern] of patterns.entries()) {
      sourceTitle = sourceTitle.replace(new RegExp(pattern.source, "giu"), (match, token: string, offset: number, title: string) =>
        index === 3 && /(?<![a-z0-9])(?:part|cour|season|s|シーズン)\s*[:._-]?\s*$/iu.test(title.slice(0, offset)) ? match : " ");
    }
    let baseTitle = cleanTitle(sourceTitle.replace(/\s+/g, " ").trim());
    const numericWorkTitle = sourceTitle.match(/^\s*[【\[「『《]?\s*(\d+\s*\/\s*\d+)\s*[】\]」』》]?\s*$/);
    if (numericWorkTitle) baseTitle = numericWorkTitle[1].replace(/\s+/g, "");
    if (!baseTitle) return "";
    // Use the active, qualified part's season after removing collection-wide
    // season ranges/counts and stale individual season labels from its title.
    return seasonNo === 1 ? baseTitle : baseTitle + " 第" + seasonNo + "季";
  }

  function detectEpisodeNo(text: string, options: EpisodeDetectionOptions = {}): number | null {
    // Fold full-width ASCII without turning a decorative ① or a superscript
    // into an episode number. Run every exclusion against the same label.
    const title = String(text || "").replace(/[！-～]+/g, token => token.normalize("NFKC"));
    if (options?.official ? isOfficialBangumiExtraTitle(title) : isNonMainEpisodeTitle(title)) return null;
    if (hasEpisodeRangeMarker(title)) return null;
    const allowBare = options && options.allowBare === true;
    const seasonOnlyContext = /(?:^|[^a-z0-9])(?:season|s|part|cour)\s*0*\d{1,3}\s*$/i.test(title)
      || /\d{1,3}(?:st|nd|rd|th)\s*(?:season|part|cour)\s*$/i.test(title)
      || /第\s*[一二两兩三四五六七八九十\d]{1,3}\s*(?:季|期|部)\s*$/i.test(title);
    for (const [index, pattern] of EPISODE_PATTERNS.entries()) {
      const match = title.match(pattern);
      if (!match) continue;
      const hasExplicitEpisodeUnit = /[话話集]\s*$/i.test(String(match[0] || ""));
      if (index >= 5 && (!allowBare || seasonOnlyContext) && !hasExplicitEpisodeUnit) continue;
      if (isEpisodeRangeMatch(match)) continue;
      if (isTotalEpisodeCountMatch(title, match)) continue;
      const token = String(match[1] || "");
      const value = /^\d/.test(token) ? Number(token) : parseChineseNumber(token);
      if (!Number.isFinite(value) || value < 0 || (value === 0 && !(options && options.allowZero)) || value > 9999) continue;
      if (index >= 3 && value >= 1900 && value <= 2099) continue;
      if (index >= 5 && !hasExplicitEpisodeUnit && isCommonResolutionNumber(value)) continue;
      return value;
    }
    return null;
  }

  function isTotalEpisodeCountMatch(title: string, match: RegExpMatchArray): boolean {
    const index = typeof match.index === "number" ? match.index : -1;
    if (index < 0) return false;
    const source = String(title || "");
    const before = source.slice(0, index);
    const after = source.slice(index + String(match[0] || "").length);
    return /(?:全|共|总共|總共|一共|更新至|更新到|已更新至|已更新到|連載至|连载至|連載到|连载到)\s*$/.test(before)
      || /^\s*(?:[【\[(（]\s*)?(?:全|完|完结|完結|全集|已完结|已完結)(?:\s*[】\])）])?(?:\s|$|[【\[(（])/i.test(after);
  }

  function isEpisodeRangeMatch(match: RegExpMatchArray): boolean {
    return /[0-9]+(?:\.[0-9]+)?\s*[-~～至到]\s*[0-9]+(?:\.[0-9]+)?/.test(String(match && match[0] || ""));
  }

  function normalizeEpisodeSeparators(value: unknown): string {
    // Punctuation before a resolution separates metadata, including after
    // a decimal or a fragment. Bare numbers ("E1-4", "E1-1080") still count.
    return String(value || "").normalize("NFKC").replace(/[‐‑‒–—−]/g, "-")
      .replace(/[-/、,+&]\s*(?=(?:[248]k|(?:144|240|360|480|540|720|1080|1440|2160|4320)[pi])(?:\d{2,3}(?:fps)?)?(?![a-z0-9]))/gi, " ")
      // Preserve explicit "【A】" before removing brackets. A plain
      // "E1 A New World" still starts an English subtitle.
      .replace(/[-_.]?\s*[【\[(「『《〈]\s*([AB])\s*[】\])」』》〉]/gi, "-$1 ");
  }

  function hasMultipleEpisodeLabels(text: string, afterEpisode = false): boolean {
    // Only join adjacent episode labels. A season translation, an English
    // subtitle or a quality tag such as "S1E1 / 1080P" is not a second label.
    const title = normalizeEpisodeSeparators(text).replace(/[【】\[\]()「」『』《》〈〉]/g, " ")
      // In "中/日双语" the 中 names a language. Ignore the tag so a
      // following fragment or extra episode still touches the range.
      .replace(/中\s*[/、,+&]\s*[日英韩韓](?:[文语語]|[双雙][语語])?(?:字幕)?(?=$|[\s/、,+&-])/g, " ");
    // A partial endpoint ("E1下-E3", "1-3集上") cannot be mapped as
    // either one episode or a run of complete episodes. A fragment on its
    // own still belongs to the ordinary collection split parser.
    const fragments = /(?:^|(?<=[\d零〇一二两兩三四五六七八九十百话話集]))(?!\s+[AB]\s+\p{Script=Latin})\s*(?:[._]\s*\d+|(?:[-_.]\s*)?(?:[上中下前后後](?:半(?:部分|段|部|集)?|篇|部分|部|段|集)?|[AB]|(?:part|pt\.?)\s*\d+|(?:第\s*)?[\d零〇一二两兩三四五六七八九十百]+\s*(?:段|部分)))(?=$|[\s:~〜/、,+&至到和与及-])/giu;
    for (const fragment of title.matchAll(fragments)) {
      if (fragment.index === 0) {
        if (afterEpisode) return true;
        continue;
      }
      const rest = title.slice(fragment.index + fragment[0].length);
      if (/^\s*(?:[-~〜/、,+&至到和与及]|to|and)\s*(?:(?:s(?:eason)?\s*\d+\s*)?(?:episode|ep?\.?)|第|#)?\s*[\d零〇一二两兩三四五六七八九十百]/i.test(rest)) return true;
      // A bare numeric range after a season ("S4 1-3上") needs a distinct
      // first episode. The 4 in "S4-14.2" only names the season.
      if (/(?:^|季|第|episode|ep?\.?|#|s(?:eason)?\s*\d+\s+)\s*[\d零〇一二两兩三四五六七八九十百]+\s*(?:[话話集]\s*)?(?:[-~〜至到]|to)\s*(?:第\s*)?[\d零〇一二两兩三四五六七八九十百]+(?:\s*[话話集])?$/i.test(title.slice(0, fragment.index))) return true;
    }
    // Treat "S4-12" and "Season IV 12" as labels while checking for
    // adjacent episodes. A simple "S4 1-12" range is handled separately
    // by the long-video parser, including its bracket and alias checks.
    const seasonMarker = (name: string) => /^s\s*[:._-]?\s*\d{1,2}$/i.test(name)
      || /^(?:第\s*)?[\d零〇一二两兩三四五六七八九十百IVXLC]+\s*(?:季|期|シーズン)$/i.test(name)
      || isSeasonMarker(name);
    const bare = /((?<![a-z0-9])(?:(?:season|s|シーズン)\s*[:._-]?\s*(?:0*\d{1,2}(?!\d)|[a-z]+)|(?:\d{1,2}(?:st|nd|rd|th)|[a-z]+)\s+(?:season|シーズン))|(?:第\s*)?[\d零〇一二两兩三四五六七八九十百IVXLC]+\s*(?:季|期|シーズン))[\s:._-]*([\d零〇一二两兩三四五六七八九十百]+)(?![a-z\d×零〇一二两兩三四五六七八九十百])/gi;
    const scan = title.replace(bare, (label, season: string, number: string, index: number) => {
      if (!seasonMarker(season) || /^\s*[-~〜至到]\s*\d+(?![a-z\d×]|\.\d)/i.test(title.slice(index + label.length))) return label;
      return " #" + number;
    });
    const labels = /(?<![a-z])(?:(?:s(?:eason)?\s*\d+\s*)?(?:episode|ep?\.?)|#|\d{1,2}[x×])\s*[\d零〇一二两兩三四五六七八九十百]+(?:\.\d+)?[话話集]?|(?:第\s*)?[\d零〇一二两兩三四五六七八九十百]{1,6}\s*[话話集]|(?<![a-z\d.])\d{1,2}\.\d{1,3}\.[1-8](?![\d.])/gi;
    // A second number can itself be followed by more numbers or by a
    // compilation suffix, including after a complete range ("E1-E3+4+5").
    const joinedNumber = /^\s*(?:[-~〜/、,+&至到和与及]|to|and)\s*[\d零〇一二两兩三四五六七八九十百]+(?:\.\d+)?(?=$|\s|[-~〜/、,+&至到和与及话話集]|合[集辑輯并併]|[连連]播)/i;
    if (afterEpisode && joinedNumber.test(title)) return true;
    let previousEnd = afterEpisode ? 0 : -1;
    for (const label of scan.matchAll(labels)) {
      if (previousEnd >= 0) {
        // The second label can repeat the season in a different notation,
        // as in "S4E12 - Season IV EP13". An intervening subtitle still breaks the pair.
        const gap = scan.slice(previousEnd, label.index).replace(/^\s*(?:[-~〜/、,+&至到和与及]|to|and)?\s*/i, "");
        if (!gap || seasonMarker(gap.replace(/[\s:._-]+$/, ""))) return true;
      }
      previousEnd = label.index + label[0].length;
      if (joinedNumber.test(scan.slice(previousEnd))) return true;
    }
    return false;
  }

  function hasEpisodeRangeMarker(text: string): boolean {
    const title = normalizeEpisodeSeparators(text);
    return hasMultipleEpisodeLabels(title)
      || new RegExp(EPISODE_RANGE_MARKER_SOURCE, "i").test(title)
      || new RegExp(LABELED_EPISODE_RANGE_SOURCE, "i").test(title)
      || new RegExp(`第\\s*${EPISODE_NUMBER_SOURCE}\\s+(?:第\\s*)?${EPISODE_NUMBER_SOURCE}\\s*[话話集]`, "i").test(title)
      || /(?:^|[\s#\[])[0-9]+(?:\.[0-9]+)?\s*[-~～至到]\s*[0-9]+(?:\.[0-9]+)?\s*(?:话|話|集|]|$)/i.test(title);
  }

  function detectCurrentEpisodeNo(rawTitle: string): number | null {
    if (typeof state !== "undefined" && state.unconfirmedVideoTitle) return null;
    const routeKey = typeof state !== "undefined" ? state.routeSelectionKey : "";
    const official = /^\/bangumi\/play\/(?:ep|ss|md)\d+$/i.test(routeKey);
    if (typeof state !== "undefined" && state.officialEpisodeOrdinal && state.officialEpisodeOrdinal.routeKey !== routeKey) {
      delete state.officialEpisodeOrdinal;
    }
    const recognized = (value: number | null, source: EpisodeNumberSource = "label", part: VideoPart | null = null) => {
      if (value == null || typeof state === "undefined") return value;
      // The virtual list can unmount while playing or while marking is
      // paused. A title label cannot replace a confirmed position on this EP.
      const confirmed = state.officialEpisodeOrdinal;
      if (source === "label" && confirmed) {
        if (confirmed.routeKey !== getCurrentRouteSelectionKey() || isOfficialBangumiExtraTitle(rawTitle)) return null;
        value = confirmed.position;
        source = "ordinal";
      }
      state.currentEpisodeNumberSource = source;
      state.currentEpisodePartKey = part ? getLongVideoPartCacheKey(part) : "";
      return value;
    };
    const collectionContext = getCurrentCollectionPartContext();
    if (collectionContext && !isCurrentOrdinaryEpisodeCollection(collectionContext)) {
      const collectionRule = getCollectionMappingRule(collectionContext);
      if (collectionRule) return recognized(getCollectionMappedEpisodeNo(collectionContext, collectionRule), "ordinal", collectionContext);
      return null;
    }
    const layout = getCurrentCollectionLayoutContext();
    if (layout && (layout.currentKind === "unmapped" || layout.currentKind === "long-range")) {
      // Mixed collections: long-range episodes come only from long-video inference.
      // Never leave a stale single-episode number from a previous mapped part.
      return null;
    }
    // Official Bangumi pages expose the current item as a 1-based position
    // such as "(2/13)". Prefer that ordinal over a visible label such as
    // "第1集": a season with a real episode 0 uses label 1 for item 2.
    const progress = getOfficialBangumiProgress();
    if (progress?.position) {
      // The counter can mount before the playing row. Remember its section
      // so a later row can disprove it, including during an automatic write.
      if (official && routeKey === getCurrentRouteSelectionKey()) {
        state.officialEpisodeOrdinal = { routeKey, position: progress.position, section: progress.section };
      }
      return recognized(progress.position, "ordinal");
    }
    // A season URL can advance to another EP. Only the same direct EP
    // may retain its confirmed ordinal while its list is unmounted.
    if (official && state.officialEpisodeOrdinal && (!/^\/bangumi\/play\/ep/i.test(routeKey)
      || (state.officialEpisodeOrdinal.section && hasOfficialOrdinalConflict()))) {
      delete state.officialEpisodeOrdinal;
    }
    const playing = official ? state.officialBangumiPlayingSection : null;
    if (playing?.staleHeading && playing.href === location.href && playing.staleHeading === rawTitle) rawTitle = "";
    if (official && isOfficialBangumiExtraTitle(rawTitle)) return null;
    const excludedHeading = !official && isNonMainEpisodeTitle(rawTitle);
    if (excludedHeading && !(typeof state !== "undefined" && state.aiTitles?.canUsePartTitle?.(rawTitle))) return null;
    // The playing row identifies the selected EP even if a different
    // section owns the only visible counter or the heading is still stale.
    if (playing?.episodeId && playing.href === location.href && playing.episodeText) {
      if (isOfficialBangumiExtraTitle(playing.episodeText) || hasEpisodeRangeMarker(playing.episodeText)) return null;
      const allowBare = /^[\d０-９]+(?:[.．][\d０-９]+)?$/.test(playing.episodeText);
      const activeNo = detectEpisodeNo(playing.episodeText, { allowBare, allowZero: true, official });
      if (activeNo != null) return recognized(activeNo);
    }
    // The archive title can keep naming episode 1 while the selected P
    // advances. A part's own marker or explicit exclusion is more specific.
    const avPage = /^\/video\/av\d+:p\d+$/i.test(routeKey);
    const part = avPage ? getCurrentAvEpisodePart() : getCurrentVideoPartContext();
    // Track corrections even when a missing or newly excluded P no longer
    // identifies an episode. Playback can see menus after the final refresh.
    if (typeof state !== "undefined" && (avPage || part)) state.currentEpisodePartKey = getLongVideoPartCacheKey(part);
    if (part && part.partCount > 1) {
      if (!part.title) return null;
      if (isNonMainEpisodeTitle(part.title) || hasEpisodeRangeMarker(part.title)
        || (part.episodeStart != null && part.episodeEnd !== part.episodeStart)) return null;
      const partEpisodeNo = detectEpisodeNo(part.title, { allowBare: true, allowZero: true });
      if (partEpisodeNo != null) return recognized(partEpisodeNo, "label", part);
    }
    // A mixed upload must supply its own episode label on this P. An
    // ambiguous AV part likewise cannot borrow the archive's number.
    if (excludedHeading || (avPage && part?.partCount !== 1)) return null;
    const titleEpisodeNo = detectEpisodeNo(rawTitle, { allowZero: true, official });
    if (titleEpisodeNo != null) return recognized(titleEpisodeNo, "label", part);
    const activeText = getActiveEpisodeText(avPage ? part?.bvid : undefined);
    return recognized(detectEpisodeNo(activeText, { allowBare: true, allowZero: true, official }) ?? getCurrentVideoPartEpisodeNo(), "label", part);
  }

  function scheduleEpisodeContextRefresh(): void {
    const seq = ++episodeContextRefreshSeq;
    [250, 800, 1600, 3000, 5000].forEach((delay) => {
      window.setTimeout(() => refreshEpisodeContextIfChanged(seq), delay);
    });
    observeEpisodeContextUntilSettled(seq);
  }

  function observeEpisodeContextUntilSettled(seq: number): void {
    if (!isOfficialBangumiPage()) return;
    if (episodeContextObserver) episodeContextObserver.disconnect();
    if (episodeContextObserverStopTimer) window.clearTimeout(episodeContextObserverStopTimer);
    episodeContextObserver = new MutationObserver(() => {
      if (seq !== episodeContextRefreshSeq || episodeContextRefreshTimer) return;
      episodeContextRefreshTimer = window.setTimeout(() => {
        episodeContextRefreshTimer = 0;
        refreshEpisodeContextIfChanged(seq);
      }, 160);
    });
    episodeContextObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    episodeContextObserverStopTimer = window.setTimeout(() => {
      if (seq === episodeContextRefreshSeq && episodeContextObserver) {
        episodeContextObserver.disconnect();
        episodeContextObserver = null;
      }
    }, 8000);
  }
