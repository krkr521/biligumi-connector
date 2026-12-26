import type {
  CollectionPart, MappingRule, MappingTable, ParsedRow, PartLabel, PartRow, SegmentProgress, MappingDraft,
} from "../types/mapping";
import type { BindingSubjects } from "../types/storage";
import type { Episode } from "../types/episodes";

type PlaylistRule = MappingRule & { partTitles: string[] };

export type {
  getCollectionInferenceSeasonInfo,
  getCollectionMappedEpisodeNo,
  getCollectionPartDirectBindingSubjectId,
  getCollectionPartRows,
  getQualifiedCollectionPartRows,
  getCollectionMappingResolution,
  getCollectionMappingRule,
  getCollectionMappingRules,
  getCurrentCollectionLayoutContext,
  getCurrentCollectionPartContext,
  getCurrentDirectBindingSubjectId,
  isCollectionRangeMappingEligible,
  isCurrentOrdinaryEpisodeCollection,
  isPlaylistTargetCurrent,
  normalizeCollectionSegmentProgress,
  parseChineseNumber,
  parseCollectionPartTitle,
};

declare namespace getCollectionPartRows {
  let observer: MutationObserver | undefined;
  let cache: {
    bvid: string;
    nodes: Element[];
    rows: PartRow[];
    updatedAt: number;
  } | null | undefined;
}

declare const state: {
  subjectId: number | null;
  subject: { id: number; eps?: number; total_episodes?: number } | null;
  bindingSubjects: BindingSubjects;
  bindings: Record<string, number>;
  collectionMappings: MappingTable;
};
declare const stripTrailingDurationText: typeof import("./episodes").stripTrailingDurationText;
declare const getEpisodeSortValue: typeof import("./episodes").getEpisodeSortValue;
declare const isNonMainEpisodeTitle: typeof import("./titles").isNonMainEpisodeTitle;
declare const detectEpisodeNo: typeof import("./titles").detectEpisodeNo;
declare const isPromotionOrClipTitle: typeof import("./titles").isPromotionOrClipTitle;
declare const hasMultipleEpisodeLabels: typeof import("./titles").hasMultipleEpisodeLabels;
declare const normalizeEpisodeSeparators: typeof import("./titles").normalizeEpisodeSeparators;
declare const getVideoPartNodeTitle: typeof import("./parts").getVideoPartNodeTitle;
declare const isActiveVideoPartNode: typeof import("./parts").isActiveVideoPartNode;
declare const getVideoPartListNodes: typeof import("./parts").getVideoPartListNodes;
declare const parseLongVideoPartTitle: typeof import("./parts").parseLongVideoPartTitle;
declare const getCurrentVideoPartContext: typeof import("./parts").getCurrentVideoPartContext;
declare const getCurrentLongVideoPartBindingKey: typeof import("./parts").getCurrentLongVideoPartBindingKey;
declare const normalizeCollectionMappingRule: typeof import("./episode-recognition").normalizeCollectionMappingRule;
declare const sameCollectionMappingRule: typeof import("./episode-recognition").sameCollectionMappingRule;
declare const normalizeBindingEpisodeTotal: typeof import("./initial-state").normalizeBindingEpisodeTotal;

  function normalizeCollectionSegmentProgress(value: unknown): Record<string, SegmentProgress> {
    const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    const now = Date.now();
    const cutoff = now - COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS;
    const entries: [string, SegmentProgress][] = [];
    const creations: [string, SegmentProgress][] = [];
    for (const [key, rawEntry] of Object.entries(source)) {
      const entry: { completed?: unknown; updatedAt?: unknown; collectionCreatedAt?: unknown } = rawEntry && typeof rawEntry === "object" ? rawEntry : {};
      // A different player can see the replacement before the deleting
      // tab's 404 arrives. Match the lifetime and count of removal receipts
      // without evicting any actual watches from the fragment cache.
      if (key.startsWith("created|")) {
        const ids = /^created\|([1-9]\d{0,15})\|([1-9]\d{0,15})$/.exec(key);
        const created = entry.updatedAt;
        if (ids && Number.isSafeInteger(Number(ids[1])) && Number.isSafeInteger(Number(ids[2]))
          && Array.isArray(entry.completed) && entry.completed.length === 0
          && typeof created === "number" && Number.isSafeInteger(created) && created > 0
          && created <= now && created > now - 24 * 60 * 60 * 1000) {
          creations.push([key, { completed: [], updatedAt: created }]);
        }
        continue;
      }
      const completed = Array.from(new Set((Array.isArray(entry.completed) ? entry.completed : [])
        .map(Number)
        .filter((part) => Number.isInteger(part) && part > 0 && part <= MAX_COLLECTION_SEGMENTS)))
        .sort((left, right) => left - right);
      if (!completed.length) continue;
      const updatedAt = Number(entry.updatedAt) || now;
      if (updatedAt < cutoff) continue;
      const record: SegmentProgress = { completed, updatedAt };
      const created = entry.collectionCreatedAt;
      if (typeof created === "number" && Number.isSafeInteger(created) && created > 0
        && created <= updatedAt && created <= now) record.collectionCreatedAt = created;
      entries.push([key, record]);
    }
    const newest = (left: [string, SegmentProgress], right: [string, SegmentProgress]) => right[1].updatedAt - left[1].updatedAt;
    return Object.fromEntries([
      ...entries.sort(newest).slice(0, COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES),
      ...creations.sort(newest).slice(0, 32),
    ]);
  }

  function parseCollectionPartTitle(value: unknown, allowEnglishSplit = false, direct = false): PartLabel | null {
    const text = stripTrailingDurationText(normalizeEpisodeSeparators(value).replace(/\s+/g, " ").trim())
      .replace(/[【】\[\]()「」『』《》〈〉]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!text || isNonMainEpisodeTitle(text) || hasMultipleEpisodeLabels(text)) return null;

    let spacedLetter = false;
    let explicitFragment = false;
    const makeResult = (seasonNo: number | null, episodeNo: number, fragmentIndex: number | null = null, hierarchical = false) => {
      if (seasonNo != null && (!Number.isInteger(seasonNo) || seasonNo <= 0 || seasonNo > 99)) return null;
      if (!Number.isInteger(episodeNo) || episodeNo < 0 || episodeNo > 999) return null;
      if (fragmentIndex != null && (!Number.isInteger(fragmentIndex) || fragmentIndex < 1 || fragmentIndex > MAX_COLLECTION_SEGMENTS)) return null;
      const result: PartLabel = {
        seasonKey: seasonNo == null ? "default" : "season:" + seasonNo,
        seasonNo,
        episodeNo,
        fragmentIndex: fragmentIndex == null ? 1 : fragmentIndex,
        fragmentCount: fragmentIndex == null ? 1 : Math.max(2, fragmentIndex),
      };
      if (hierarchical) result.hierarchical = true;
      if (spacedLetter) result.spacedLetter = true;
      if (explicitFragment) result.explicitFragment = true;
      result.label = text;
      return result;
    };
    const hasDescriptionBoundary = (tail: string) => !tail || /^(?:\s+|[:：]\s*)\S/.test(tail);
    const parseEpisodeTail = (tail: string) => {
      const match = String(tail || "").match(/^(?:(?:EPISODE|EP|E)\s*|第\s*)?([\d零〇一二两兩三四五六七八九十百]+)(?:\s*[话話集])?(.*)$/i);
      if (!match) return null;
      const episodeNo = parseChineseNumber(match[1]);
      const rest = match[2];
      if (/^\s*(?:(?:EPISODE|EP|E)\s*[\d零〇一二两兩三四五六七八九十百]|第\s*[\d零〇一二两兩三四五六七八九十百]+\s*[话話集])/i.test(rest)) return null;
      // A numeric hyphen after an episode denotes a range, not its second fragment.
      if (/^\s*[-~～至到/]\s*(?:(?:EPISODE|EP|E|第)\s*)?[\d零〇一二两兩三四五六七八九十百]/i.test(rest)) return null;
      if (/^\s*[-_.]?\s*(?:上\s*中\s*下|(?:上|前)(?:篇|半段|半|部分)?\s*(?:[/、&+和及-]\s*|\s+)(?:中|下|后|後))/.test(rest)) return null;
      if (/^\s*[-_.]?\s*(?:[AB]|(?:PART|PT\.?)\s*\d+)\s*(?:[/、&+和及-]|and)\s*(?:[AB]\b|(?:PART|PT\.?)\s*\d+)/i.test(rest)) return null;
      // "E1 A 相遇" declares a fragment. For "E1 A New World" require
      // matching A/B rows before treating the English article as a marker.
      if (!allowEnglishSplit && /^\s+[AB]\s+\p{Script=Latin}/iu.test(rest)) return { episodeNo, fragmentIndex: null };
      const fragment = rest.match(/^\s*(?:[._]\s*0*([1-8])|[-_.]?\s*((?:上|下|前|后|後)(?:半(?:部分|段|部|集)?|篇|部分|部)?|A|B)|[-_.]?\s*(?:(?:第\s*)?([\d零〇一二两兩三四五六七八九十百]+)\s*(?:段|部分)|(?:PART|PT\.?)\s*0*(\d+)))(.*)$/i);
      if (fragment && hasDescriptionBoundary(fragment[5])) {
        // Test the separator right after the episode token. An article
        // elsewhere in a subtitle ("E1【A】Find a way") is not evidence.
        spacedLetter = /^\s+[AB]\s+\S/iu.test(rest);
        const fragmentIndex = fragment[1] ? Number(fragment[1]) : fragment[4] ? Number(fragment[4])
          : fragment[3] ? parseChineseNumber(fragment[3]) : parseCollectionFragment(fragment[2].charAt(0)).index;
        explicitFragment = !fragment[1];
        return { episodeNo, fragmentIndex };
      }
      // Explicit but invalid/ambiguous fragment labels must not become free-text
      // descriptions, which would incorrectly turn a partial upload into a full episode.
      if (/^\s*(?:[._]\s*\d|[-_.]?\s*(?:(?:PART|PT\.?)(?:\s|[\d.]|$)|(?:第\s*)?[\d零〇一二两兩三四五六七八九十百]+\s*(?:段|部分)|[上中下前后後](?:半|篇|段|部分|部|集|中|下|$|\s)))/i.test(rest)) return null;
      return hasDescriptionBoundary(rest) || (direct && /^\p{Script=Han}/u.test(rest))
        ? { episodeNo, fragmentIndex: null } : null;
    };
    const romanNumber = (value: string) => {
      const token = String(value || "").toUpperCase();
      const digits: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 };
      if (!/^[IVXLC]+$/.test(token)) return NaN;
      let total = 0;
      for (let index = 0; index < token.length; index += 1) {
        const current = digits[token[index]];
        total += current < (digits[token[index + 1]] || 0) ? -current : current;
      }
      let remaining = total;
      let canonical = "";
      for (const [amount, symbol] of [[90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]] as const) {
        while (remaining >= amount) {
          canonical += symbol;
          remaining -= amount;
        }
      }
      return total > 0 && total <= 99 && canonical === token ? total : NaN;
    };

    const seasonWords: Record<string, number> = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9, ten: 10, tenth: 10, eleven: 11, eleventh: 11, twelve: 12, twelfth: 12 };
    const wordPattern = Object.keys(seasonWords).join("|");
    const ordinalWords = "first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth";
    const chineseSeasonNumber = "[\\d零〇一二两兩三四五六七八九十百]+";
    const englishSeasonNumber = "(?:\\d{1,2}(?:st|nd|rd|th)?|" + wordPattern + "|[IVXLCDM]+)";
    const englishSeasonOrdinal = "(?:\\d{1,2}(?:st|nd|rd|th)|" + ordinalWords + "|[IVXLCDM]+)";
    const rangeSeparator = "(?:[-~～/、,+&]|至|到|和|与|及|\\bto\\b|\\band\\b)";
    const multiSeasonPatterns = [
      "(?:全|共)\\s*(?:第\\s*)?" + chineseSeasonNumber + "\\s*(?:季|期|シーズン)",
      "(?:第\\s*)?" + chineseSeasonNumber + "\\s*(?:季|期)?\\s*(?:" + rangeSeparator + "\\s*(?:第\\s*)?" + chineseSeasonNumber + "\\s*(?:季|期)?\\s*)+(?:季|期)",
      "(?<![a-z0-9])seasons?\\s*[:._]?\\s*" + englishSeasonNumber + "\\s*" + rangeSeparator + "\\s*(?:seasons?\\s*)?" + englishSeasonNumber + "(?![a-z0-9])",
      "(?<![a-z0-9])" + englishSeasonOrdinal + "\\s*" + rangeSeparator + "\\s*" + englishSeasonOrdinal + "\\s+seasons?\\b",
      "\\b(?:all|complete)\\s+" + englishSeasonNumber + "\\s+seasons?\\b",
    ];
    if (multiSeasonPatterns.some((pattern) => new RegExp(pattern, "i").test(text))) return null;

    // Explicit season markers must end before the episode token: S412 is never
    // split into season 41 / episode 2. Part/cour and 上下篇 are not season markers.
    const seasonMatches: { seasonNo: number; start: number; end: number }[] = [];
    const wordNumber = (token: string) => seasonWords[String(token || "").toLowerCase()];
    const markerPatterns = [
      { pattern: /(?:第\s*)?([\d零〇一二两兩三四五六七八九十百]+)\s*(?:季|期|シーズン)/g, parse: parseChineseNumber },
      { pattern: /(?<![a-z0-9])(?:SEASON|シーズン|S)\s*[:._-]?\s*0*(\d{1,2})(?!\d)/gi, parse: Number },
      { pattern: /(?<![a-z0-9])(\d{1,2})(?:st|nd|rd|th)\s+(?:SEASON\b|シーズン)/gi, parse: Number, reverse: true },
      { pattern: /(?<![a-z0-9])(?:SEASON|シーズン)\s*[:._-]?\s*([IVXLCDM]+)(?![a-z])/gi, parse: romanNumber },
      { pattern: /(?<![a-z0-9])([IVXLCDM]+)\s+(?:SEASON\b|シーズン)/gi, parse: romanNumber, reverse: true },
      { pattern: /(?:第\s*)?([IVXLCDM]+)\s*[季期]/gi, parse: romanNumber },
      { pattern: new RegExp("(?<![a-z0-9])(" + ordinalWords + ")\\s+(?:SEASON\\b|シーズン)", "gi"), parse: wordNumber, reverse: true },
      { pattern: new RegExp("(?<![a-z0-9])(?:SEASON|シーズン)\\s*[:._-]?\\s*(" + wordPattern + ")(?![a-z])", "gi"), parse: wordNumber },
    ];
    for (const entry of markerPatterns) {
      for (const match of text.matchAll(entry.pattern)) {
        if (entry.reverse && /(?<![a-z0-9])(?:part|cour|season|s|シーズン)\s*[:._-]?\s*$/iu.test(text.slice(0, match.index))) continue;
        seasonMatches.push({ seasonNo: entry.parse(match[1]), start: match.index, end: match.index + match[0].length });
      }
    }
    // Numeric season notation cannot override a contradictory season marker or
    // a second episode label elsewhere in the same title.
    const matchesNumericSeason = (seasonNo: number, prefix: string) => seasonMatches.every((marker) => (
      marker.seasonNo === seasonNo && marker.end <= prefix.length
      && /^[\s:._-]*$/.test(prefix.slice(marker.end))
    ));

    // A numeric season.episode.fragment label still needs list-level validation.
    // A clearly separated work title is allowed; version labels cannot qualify.
    const hierarchicalMatch = text.match(/^(?:(.+?)(?:\s+|[:：]\s*))?0*(\d{1,2})\s*\.\s*0*(\d{1,3})\s*\.\s*0*([1-8])((?:\s+|[:：]\s*).+)?$/);
    if (hierarchicalMatch) {
      const prefix = hierarchicalMatch[1] || "";
      if (/(?:^|\s)(?:v(?:er(?:sion)?)?\.?\s*\d*|version|date)(?:\s|$)|版本|日期|分辨率/i.test(prefix)) return null;
      if (!matchesNumericSeason(Number(hierarchicalMatch[2]), prefix)) return null;
      return makeResult(Number(hierarchicalMatch[2]), Number(hierarchicalMatch[3]), Number(hierarchicalMatch[4]), true);
    }

    // The widely used season x episode notation has an explicit separator,
    // unlike a bare two-number dotted label, whose meaning stays episode.fragment.
    const crossMatch = text.match(/^(?:(.+?)(?:\s+|[:：]\s*))?0*(\d{1,2})\s*[x×]\s*([\d零〇一二两兩三四五六七八九十百]+(?:\s*[话話集])?.*)$/i);
    if (crossMatch) {
      if (/版本|日期|分辨率|(?:^|\s)(?:version|resolution|date|v\d*)(?:\s|$)/i.test(crossMatch[1] || "")) return null;
      if (!matchesNumericSeason(Number(crossMatch[2]), crossMatch[1] || "")) return null;
      const episode = parseEpisodeTail(crossMatch[3]);
      return episode ? makeResult(Number(crossMatch[2]), episode.episodeNo, episode.fragmentIndex) : null;
    }

    if (seasonMatches.length) {
      seasonMatches.sort((left, right) => left.start - right.start);
      const marker = seasonMatches[seasonMatches.length - 1];
      if (seasonMatches.some((item) => item.seasonNo !== marker.seasonNo)) return null;
      let tail = text.slice(marker.end).replace(/^[\s:._-]+/, "");
      if (direct) {
        // A directly bound P can put the episode before its season or
        // join a subtitle to it. Still check the original tail for splits.
        const [label, extra] = text.matchAll(/(?<![a-z])(?:episode|ep?\.?)\s*\d+|第\s*[\d零〇一二两兩三四五六七八九十百]+\s*[话話集]/gi);
        if (!label || extra || detectEpisodeNo(text, { allowZero: true }) == null) return null;
        tail = text.slice(label.index).replace(/^ep\./i, "EP");
      }
      const episode = parseEpisodeTail(tail);
      return episode ? makeResult(marker.seasonNo, episode.episodeNo, episode.fragmentIndex) : null;
    }

    const episode = parseEpisodeTail(text);
    if (!episode || episode.fragmentIndex == null) return null;
    return makeResult(null, episode.episodeNo, episode.fragmentIndex);
  }

  function parseBareCollectionEpisodeTitle(value: unknown, nextFromZero = 0): PartLabel | null {
    const text = stripTrailingDurationText(String(value || "").normalize("NFKC").replace(/\s+/g, " ").trim());
    const match = text.match(/^(?:0*(\d{1,3})|\(\s*0*(\d{1,3})\s*\)|(?:episode|ep?\.?|#)\s*([\d零〇一二两兩三四五六七八九十百]+)|(?:第\s*)?([\d零〇一二两兩三四五六七八九十百]+)\s*[话話集])$/i);
    if (!match) return null;
    const bare = match[1] || match[2];
    const episodeNo = bare ? Number(bare) : parseChineseNumber(match[3] || match[4]);
    if (!Number.isInteger(episodeNo) || episodeNo < 0 || episodeNo > 999) return null;
    // Keep ordinary labeled 1…N uploads on the regular title path. A run
    // starting at EP0 needs the same explicit alignment as bare 0, 1, 2.
    if (!bare && episodeNo !== 0 && episodeNo !== nextFromZero) return null;
    return {
      seasonKey: "default",
      seasonNo: null,
      episodeNo,
      fragmentIndex: 1,
      fragmentCount: 1,
      label: text,
    };
  }

  function parseChineseNumber(value: string): number {
    const text = String(value || "").trim();
    if (/^\d+$/.test(text)) return Number(text);
    const digits: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    if (!text || !/^[零〇一二两兩三四五六七八九十百]+$/.test(text)) return NaN;
    const token = Array.from(text, (char) => digits[char] ?? char).join("");
    // 〇一三 and 一〇二 use positional digits. Without a zero, adjacent
    // digits can instead be a list ("第一二季"), so don't guess a season.
    if (/^\d{1,4}$/.test(token)) return token.length === 1 || token.includes("0") ? Number(token) : NaN;
    const hundreds = token.match(/^([1-9]?)百(.*)$/);
    const base = hundreds ? Number(hundreds[1] || 1) * 100 : 0;
    const tail = hundreds ? hundreds[2] : token;
    if (hundreds && (!tail || /^0?[1-9]$/.test(tail))) return base + Number(tail);
    const tens = tail.match(/^([1-9]?)十([1-9]?)$/);
    return tens ? base + Number(tens[1] || 1) * 10 + Number(tens[2]) : NaN;
  }

  function parseCollectionFragment(value: string) {
    const token = String(value || "").trim().toUpperCase();
    if (!token) return { index: 1, count: 1 };
    if (["上", "前", "A", "1"].includes(token)) return { index: 1, count: 2 };
    if (["下", "后", "後", "B", "2"].includes(token)) return { index: 2, count: 2 };
    return { index: 1, count: 1 };
  }

  function getCollectionPartRows(nodes = getVideoPartListNodes()): PartRow[] {
    const now = Date.now();
    const bvid = String(getBvIdFromUrl() || "").toUpperCase();
    const cache = getCollectionPartRows.cache;
    // Virtualized lists can reuse the same nodes. takeRecords also catches
    // mutations in this task, before the observer callback has run.
    const observer = getCollectionPartRows.observer;
    if (cache && observer
      && cache.bvid === bvid
      && cache.nodes.length === nodes.length
      && now - cache.updatedAt < COLLECTION_PART_ROWS_CACHE_MS
      && nodes.every((node, index) => node === cache.nodes[index])
      && !observer.takeRecords().length) {
      return cache.rows;
    }
    observer?.disconnect();
    const spacedCandidates = new Map<number, PartLabel>();
    const pairedSeasons = new Set<string>();
    const lastEpisodeBySeason = new Map<string, number>();
    let nextFromZero = 0;
    const rows = nodes.map((node, index) => {
      const title = getVideoPartNodeTitle(node);
      const candidate = parseCollectionPartTitle(title, true);
      const structuredParsed = candidate?.spacedLetter ? parseCollectionPartTitle(title) : candidate;
      const bareNumericParsed = structuredParsed ? null : parseBareCollectionEpisodeTitle(title, nextFromZero);
      nextFromZero = bareNumericParsed && (bareNumericParsed.episodeNo === 0 || bareNumericParsed.episodeNo === nextFromZero)
        ? bareNumericParsed.episodeNo + 1 : 0;
      if (candidate?.spacedLetter) spacedCandidates.set(index, candidate);
      const episode = candidate || bareNumericParsed;
      if (episode) lastEpisodeBySeason.set(episode.seasonKey, Math.max(lastEpisodeBySeason.get(episode.seasonKey) ?? 0, episode.episodeNo));
      return {
        partNo: index + 1,
        title,
        parsed: structuredParsed || bareNumericParsed,
        bareNumeric: Boolean(bareNumericParsed),
        longVideo: parseLongVideoPartTitle(title),
        active: isActiveVideoPartNode(node),
      };
    });
    spacedCandidates.forEach((candidate, index) => {
      const previous = spacedCandidates.get(index - 1);
      if (candidate.fragmentIndex === 2 && previous?.fragmentIndex === 1
        && previous.seasonKey === candidate.seasonKey && previous.episodeNo === candidate.episodeNo) {
        rows[index - 1].parsed = previous;
        rows[index].parsed = candidate;
        pairedSeasons.add(candidate.seasonKey);
      }
    });
    // Apply the same notation to an unfinished A at the end of this season.
    // Bracketed markers and other seasons do not disambiguate English titles.
    spacedCandidates.forEach((candidate, index) => {
      if (candidate.fragmentIndex === 1 && pairedSeasons.has(candidate.seasonKey)
        && candidate.episodeNo === lastEpisodeBySeason.get(candidate.seasonKey)) rows[index].parsed = candidate;
    });
    if (nodes.length && typeof MutationObserver === "function" && COLLECTION_PART_ROWS_CACHE_MS > 0) {
      const watcher = getCollectionPartRows.observer ||= new MutationObserver((_, instance) => {
        instance.disconnect();
        getCollectionPartRows.cache = null;
      });
      nodes.forEach(node => watcher.observe(node, {
        subtree: true, childList: true, characterData: true, attributeFilter: ["class", "title", "aria-label"],
      }));
      getCollectionPartRows.cache = { bvid, nodes: nodes.slice(), rows, updatedAt: now };
    } else {
      getCollectionPartRows.cache = null;
    }
    return rows;
  }

  function getQualifiedCollectionPartRows(rows: PartRow[]): ParsedRow[] {
    const qualifiedBarePartNos = new Set<number>();
    const qualifiedHierarchicalPartNos = new Set<number>();
    const decimalPartNos = new Set<number>();
    const qualifiedDecimalPartNos = new Set<number>();
    let run: PartRow[] = [];
    const finishRun = () => {
      if (run.length >= MIN_COLLECTION_PARSED_PARTS) {
        run.forEach((row) => qualifiedBarePartNos.add(row.partNo));
      }
      run = [];
    };
    rows.forEach((row) => {
      if (!row.parsed || !row.bareNumeric) {
        finishRun();
        return;
      }
      const previous = run[run.length - 1] || null;
      if (previous
        && row.partNo === previous.partNo + 1
        && row.parsed.episodeNo === previous.parsed!.episodeNo + 1) {
        run.push(row);
        return;
      }
      finishRun();
      run.push(row);
    });
    finishRun();
    const hierarchicalGroups = new Map<string, ParsedRow[]>();
    const hierarchicalSeasons = new Set(rows.filter((row) => row.parsed && row.parsed.hierarchical)
      .map((row) => row.parsed!.seasonKey));
    rows.forEach((row) => {
      // Explicit S4E12-style rows can establish continuity for 4.12.1 rows
      // in the same season when an uploader mixes equivalent notations.
      if (!row.parsed || !hierarchicalSeasons.has(row.parsed.seasonKey)) return;
      const key = row.parsed.seasonKey;
      if (!hierarchicalGroups.has(key)) hierarchicalGroups.set(key, []);
      hierarchicalGroups.get(key)!.push(row as ParsedRow);
    });
    hierarchicalGroups.forEach((group) => {
      const ordered = group.slice().sort((left, right) => left.partNo - right.partNo);
      const fragmentsByEpisode = new Map<number, Set<number>>();
      ordered.forEach((row) => {
        const episodeNo = row.parsed.episodeNo;
        if (!fragmentsByEpisode.has(episodeNo)) fragmentsByEpisode.set(episodeNo, new Set());
        fragmentsByEpisode.get(episodeNo)!.add(row.parsed.fragmentIndex);
      });
      const episodes = Array.from(fragmentsByEpisode.keys()).sort((left, right) => left - right);
      const consecutiveEpisodes = episodes.every((episodeNo, index) => index === 0 || episodeNo === episodes[index - 1] + 1);
      // Per-episode completeness: each episode may have its own segment count (e.g. ep1
      // has three parts, ep2 has two), but gaps such as .1+.3 without .2 fail closed.
      const completeFragments = episodes.every((episodeNo) => {
        const fragments = fragmentsByEpisode.get(episodeNo);
        if (!fragments || !fragments.size) return false;
        const maxFragment = Math.max(...fragments);
        if (maxFragment < 1 || fragments.size !== maxFragment) return false;
        for (let fragment = 1; fragment <= maxFragment; fragment += 1) {
          if (!fragments.has(fragment)) return false;
        }
        return true;
      });
      const hasSplitEpisode = episodes.some((episodeNo) => (fragmentsByEpisode.get(episodeNo) || new Set()).size >= 2);
      const orderedSequence = ordered.every((row, index) => {
        if (index === 0) return row.parsed.fragmentIndex === 1;
        const previous = ordered[index - 1];
        return row.parsed.episodeNo === previous.parsed.episodeNo
          ? row.parsed.fragmentIndex === previous.parsed.fragmentIndex + 1
          : row.parsed.episodeNo === previous.parsed!.episodeNo + 1 && row.parsed.fragmentIndex === 1;
      });
      if (
        episodes.length < MIN_COLLECTION_PARSED_PARTS
        || !consecutiveEpisodes
        || !completeFragments
        || !hasSplitEpisode
        || !orderedSequence
      ) return;
      ordered.forEach((row) => qualifiedHierarchicalPartNos.add(row.partNo));
    });
    const decimalRows = rows.filter((row): row is ParsedRow => (
      !!row.parsed
      && !row.bareNumeric
      && !row.parsed.hierarchical
      && /^(?:(?:EPISODE|EP|E)\s*|第\s*)?[\d零〇一二两兩三四五六七八九十百]+\s*[.．]\s*0*[1-8](?:\s|[:：]|$)/i.test(String(row.parsed.label || row.title || ""))
    ));
    const decimalFragmentsByEpisode = new Map<number, Set<number>>();
    decimalRows.forEach((row) => {
      decimalPartNos.add(row.partNo);
      const episodeNo = Number(row.parsed.episodeNo);
      if (!decimalFragmentsByEpisode.has(episodeNo)) decimalFragmentsByEpisode.set(episodeNo, new Set());
      decimalFragmentsByEpisode.get(episodeNo)!.add(Number(row.parsed.fragmentIndex));
    });
    const hasDecimalSplitEvidence = Array.from(decimalFragmentsByEpisode.values())
      .some((fragments) => fragments.size >= 2 && fragments.has(1));
    if (hasDecimalSplitEvidence) {
      decimalRows.forEach((row) => {
        const fragments = decimalFragmentsByEpisode.get(Number(row.parsed.episodeNo)) || new Set<number>();
        // A lone ".1" can be an unsplit episode inside an otherwise split collection.
        // Higher fragments need evidence from their own episode; this keeps an isolated
        // Bangumi-style 2.5 special episode from becoming "episode 2, fragment 5".
        if (Number(row.parsed.fragmentIndex) === 1 || (fragments.has(1) && fragments.size >= 2)) {
          qualifiedDecimalPartNos.add(row.partNo);
        }
      });
    }
    return rows.filter((row): row is ParsedRow => !!row.parsed && (
      row.bareNumeric
        ? qualifiedBarePartNos.has(row.partNo)
        : row.parsed.hierarchical
          ? qualifiedHierarchicalPartNos.has(row.partNo)
          : !decimalPartNos.has(row.partNo) || qualifiedDecimalPartNos.has(row.partNo)
    ));
  }

  // The displayed start and end are in P units. A two-part episode occupies
  // two positions even though the mapped Bangumi ordinal advances only once.
  function getPlaylistRangeAt(rules: MappingRule[], partNo: number): PlaylistRule | null {
    if (!rules.every((rule): rule is PlaylistRule => rule.seasonKey === "playlist" && !!rule.partTitles?.length)) return null;
    const selected = rules.find(rule => partNo >= rule.sourceStart && partNo < rule.sourceStart + rule.partTitles.length);
    if (!selected) return null;
    if (rules.some(rule => rule !== selected && (rule.id === selected.id
      || (rule.sourceStart < selected.sourceStart + selected.partTitles.length
        && selected.sourceStart < rule.sourceStart + rule.partTitles.length)))) return null;
    return selected;
  }

  function getPlaylistRangeRows(rules: MappingRule[], rows: PartRow[], partNo: number): ParsedRow[] {
    const rule = getPlaylistRangeAt(rules, partNo);
    if (!rule) return [];
    // Compare the entire confirmed range, including the other fragments.
    // A changed or still-loading row disables this range without affecting
    // separately confirmed seasons or later uploads elsewhere in the list.
    const start = rule.sourceStart - 1;
    if (!rule.partTitles.every((title, index) => rows[start + index]?.title === title)) return [];
    return rule.partTitles.map((title, index) => {
      const row = rows[start + index];
      return {
        ...row,
        parsed: {
          label: title, seasonKey: rule.seasonKey, seasonNo: row.parsed?.seasonNo ?? null,
          episodeNo: rule.sourceStart + Math.floor(index / rule.segmentCount),
          fragmentIndex: index % rule.segmentCount + 1, fragmentCount: rule.segmentCount,
        },
      };
    });
  }

  function getCurrentCollectionLayoutContext(mappings?: MappingTable) {
    const nodes = getVideoPartListNodes();
    const part = getCurrentVideoPartContext(nodes);
    if (!part) return null;
    const rules = (mappings ?? (typeof state !== "undefined" ? state.collectionMappings : undefined))?.[part.bvid];
    const playlist = rules && rules.some(rule => rule.seasonKey === "playlist");
    if (!playlist && part.partCount <= 1) return null;
    // Physical ownership survives a partial menu or changed title. Keep
    // the range paused instead of reviving a previous long-video timeline.
    const playlistRule = playlist ? getPlaylistRangeAt(rules, part.partNo) : null;
    const rows = getCollectionPartRows(nodes);
    const currentRow = rows.find((row) => row.partNo === part.partNo) || null;
    const parsedRows = playlist
      ? part.title && currentRow?.title === part.title ? getPlaylistRangeRows(rules, rows, part.partNo) : []
      : getQualifiedCollectionPartRows(rows);
    // Four recognizable parts is conservative enough to avoid treating an ordinary 2–3P upload as a collection.
    // A structured collection rejected for missing fragments must remain unmapped,
    // rather than falling through to the ordinary-video progress path.
    const rejectedStructuredList = currentRow && currentRow.parsed && !currentRow.bareNumeric
      && rows.filter((row) => row.parsed && !row.bareNumeric).length >= MIN_COLLECTION_PARSED_PARTS;
    // A playlist can skip an explicitly bound P in a short season. Preserve
    // its original direct route only if no saved range owns the physical P,
    // even when a stale title or overlapping ranges hide that ownership.
    const directKey = playlist && !playlistRule && currentRow?.title && currentRow.title === part.title
      && (part.episodeStart == null || part.episodeStart === part.episodeEnd)
      && !nodes.pendingCount && nodes.length === part.partCount ? getCurrentLongVideoPartBindingKey(part) : "";
    const directPart = directKey && state.bindings?.[directKey] && !state.bindings["unbound:" + directKey]
      && !isPromotionOrClipTitle(part.title)
      && rules?.every(rule => rule.seasonKey === "playlist" && rule.partTitles
        && (part.partNo < rule.sourceStart || part.partNo >= rule.sourceStart + rule.partTitles.length));
    const currentLabel = currentRow?.parsed || (directPart ? parseCollectionPartTitle(part.title, false, true) : null);
    const shortList = !rejectedStructuredList && (playlist
      ? directPart && currentLabel && getQualifiedCollectionPartRows(rows).length < MIN_COLLECTION_PARSED_PARTS
      : parsedRows.length < MIN_COLLECTION_PARSED_PARTS);
    if (shortList) {
      // An explicit half or Part label rules out a whole-episode mark
      // immediately. Decimal suffixes need a matching pair of fragments.
      const firstFragment = new Map<string, number>();
      const split = currentLabel?.explicitFragment || rows.some(({ parsed }) => {
        if (!parsed || parsed.fragmentCount <= 1) return false;
        const key = parsed.seasonKey + ":" + parsed.episodeNo;
        if (firstFragment.has(key)) return firstFragment.get(key) !== parsed.fragmentIndex;
        firstFragment.set(key, parsed.fragmentIndex);
        return false;
      });
      const seasonNo = currentLabel?.seasonNo;
      const multiSeason = seasonNo && rows.some(row => row.parsed?.seasonNo && row.parsed.seasonNo !== seasonNo);
      const startsAtZero = rows.some(({ parsed }, index) => parsed?.episodeNo === 0
        && rows[index + 1]?.parsed?.episodeNo === 1 && rows[index + 1].parsed?.seasonKey === parsed.seasonKey);
      if (!split && !multiSeason && !startsAtZero && !hasMultipleEpisodeLabels(currentRow?.title || part.title)) return null;
    }
    const qualifiedCurrentRow = shortList ? null : parsedRows.find((row) => row.partNo === part.partNo) || null;
    // A new season may contain only its first episode, possibly split into
    // fragments. Until it can form a mapping, its binding belongs to this P.
    const singleEpisodeSeason = !!qualifiedCurrentRow
      && !parsedRows.some(row => row.parsed.seasonKey === qualifiedCurrentRow.parsed.seasonKey
        && row.parsed.episodeNo !== qualifiedCurrentRow.parsed.episodeNo);
    const currentLongVideo = currentRow && currentRow.longVideo || parseLongVideoPartTitle(part.title);
    const isLongRange = !playlistRule && currentLongVideo
      && currentLongVideo.episodeStart != null
      && currentLongVideo.episodeEnd != null
      && Number.isInteger(Number(currentLongVideo.episodeStart))
      && Number.isInteger(Number(currentLongVideo.episodeEnd))
      && Number(currentLongVideo.episodeEnd) > Number(currentLongVideo.episodeStart);
    return {
      part,
      rows,
      parsedRows,
      currentRow,
      singleEpisodeSeason,
      playlistRule,
      currentParsed: qualifiedCurrentRow && qualifiedCurrentRow.parsed || null,
      currentLongVideo: isLongRange ? currentLongVideo : null,
      currentKind: qualifiedCurrentRow ? "episode" : (isLongRange ? "long-range" : "unmapped"),
    };
  }

  function getCurrentCollectionPartContext(): CollectionPart | null {
    const layout = getCurrentCollectionLayoutContext();
    if (!layout || layout.currentKind !== "episode" || !layout.currentParsed) return null;
    const { part, parsedRows } = layout;
    const parsed = layout.currentParsed;
    const groupRows = parsedRows.filter((row) => row.parsed.seasonKey === parsed.seasonKey);
    const logicalEpisodes = Array.from(new Set(groupRows.map((row) => row.parsed.episodeNo))).sort((a, b) => a - b);
    if (logicalEpisodes.length < 2 && parsed.seasonKey !== "playlist") return null;
    // A lone "2.1" may be a whole episode. Explicit labels such as "第 2 集上"
    // always declare a split, even without a season number.
    const fragmentsByEpisode = new Map<number, Set<number>>();
    groupRows.forEach((row) => {
      const key = row.parsed.episodeNo;
      if (!fragmentsByEpisode.has(key)) fragmentsByEpisode.set(key, new Set());
      fragmentsByEpisode.get(key)!.add(Math.max(1, Number(row.parsed.fragmentIndex) || 1));
    });
    const actualFragments = fragmentsByEpisode.get(parsed.episodeNo);
    const currentEpisodeRows = groupRows.filter((row) => row.parsed.episodeNo === parsed.episodeNo);
    const fragmentSequenceValid = currentEpisodeRows.every((row, index) => (
      Number(row.parsed.fragmentIndex || 1) === index + 1
      && (!index || row.partNo === currentEpisodeRows[index - 1].partNo + 1)
    ));
    const groupEnd = logicalEpisodes[logicalEpisodes.length - 1];
    const knownFragmentCount = groupRows.reduce((count, row) => Math.max(count, Number(row.parsed.fragmentCount) || 1), 1);
    // A lone ".1" can stand for a whole episode only after the next P
    // is known or the menu really ends here. Preserve its fragment credit.
    const lastPartNo = currentEpisodeRows.at(-1)!.partNo;
    const pendingSplit = parsed.seasonKey !== "playlist" && parsed.fragmentCount > 1
      && lastPartNo < part.partCount && !layout.rows[lastPartNo]?.title;
    // A tail episode is still being uploaded. Do not lower an established split
    // count until a following episode establishes its end; explicit whole episodes
    // (without a fragment suffix) are unaffected.
    const fragmentMinimum = ({ parsed }: ParsedRow) => parsed.episodeNo === groupEnd && parsed.fragmentCount > 1
      && (parsed.seasonKey !== "default" || parsed.explicitFragment || (fragmentsByEpisode.get(parsed.episodeNo)?.size ?? 0) > 1)
      ? knownFragmentCount : parsed.fragmentCount;
    const confirmedSplit = fragmentSequenceValid && (actualFragments?.size ?? 0) > 1;
    const declaredFragments = currentEpisodeRows.reduce((count, row) => (
      row.parsed.seasonKey === "default" && !row.parsed.explicitFragment && !confirmedSplit
        ? count : Math.max(count, fragmentMinimum(row))
    ), 1);
    const hasSplitEpisodes = Array.from(fragmentsByEpisode.values()).some((fragments) => fragments.size > 1);
    return {
      ...part,
      ...parsed,
      title: layout.currentRow && layout.currentRow.title || part.title,
      groupStart: logicalEpisodes[0],
      groupEnd,
      groupLogicalEpisodeCount: logicalEpisodes.length,
      collectionTitle: getPageTitle(),
      sourceEpisodes: groupRows.map((row) => ({
        episodeNo: row.parsed.episodeNo,
        fragmentIndex: row.parsed.fragmentIndex || 1,
        fragmentCount: fragmentMinimum(row),
        partNo: row.partNo,
        title: row.title,
      })),
      parsedPartCount: parsedRows.length,
      hasSplitEpisodes,
      fragmentSequenceValid,
      pendingSplit,
      segmentCount: Math.max(declaredFragments, actualFragments?.size || 1, pendingSplit ? knownFragmentCount : 1),
    };
  }

  function getCollectionLogicalEpisodeCount(context: CollectionPart | null): number {
    const explicitCount = Number(context && context.groupLogicalEpisodeCount);
    if (Number.isInteger(explicitCount) && explicitCount > 0) return explicitCount;
    const start = Number(context && context.groupStart);
    const end = Number(context && context.groupEnd);
    return Number.isInteger(start) && Number.isInteger(end) && end >= start ? end - start + 1 : 0;
  }

  function isCollectionRangeMappingEligible(context: CollectionPart | null, declaredTotalEpisodes: number | null): boolean {
    const total = Number(declaredTotalEpisodes);
    if (!context || !Number.isInteger(total) || total <= 0) return false;
    const logicalCount = getCollectionLogicalEpisodeCount(context);
    if (!logicalCount || logicalCount < total) return false;
    return Boolean(
      context.hasSplitEpisodes
      || Number(context.segmentCount) > 1
      || context.seasonKey !== "default"
      || Number(context.groupStart) === 0
      || logicalCount > total
    );
  }

  function isOrdinaryEpisodeCollectionForTotal(context: CollectionPart | null, declaredTotalEpisodes: number | null): boolean {
    if (declaredTotalEpisodes == null) return false;
    if (!context || context.seasonKey !== "default" || Number(context.groupStart) !== 1) return false;
    if (context.hasSplitEpisodes || Number(context.segmentCount) > 1) return false;
    const logicalCount = getCollectionLogicalEpisodeCount(context);
    if (!logicalCount) return false;
    return Number.isSafeInteger(declaredTotalEpisodes)
      && (declaredTotalEpisodes === 0 || logicalCount <= declaredTotalEpisodes);
  }

  function getStoredSubjectDeclaredTotalEpisodeCount(subjectId: number | null): number | null {
    const safeSubjectId = Number(subjectId);
    if (!safeSubjectId) return null;
    if (state.subject && Number(state.subject.id) === safeSubjectId) {
      const loadedTotal = getDeclaredTotalEpisodeCount(state.subject);
      if (loadedTotal != null) return loadedTotal;
    }
    const evidence = state.bindingSubjects && state.bindingSubjects[String(safeSubjectId)];
    if (!evidence || !Object.prototype.hasOwnProperty.call(evidence, "totalEpisodes")) return null;
    return normalizeBindingEpisodeTotal(evidence.totalEpisodes);
  }

  function getCollectionPartBindingKey(context = getCurrentCollectionPartContext()) {
    const bvid = String(context && context.bvid || "").toUpperCase();
    const partNo = Number(context && context.partNo);
    return bvid && Number.isInteger(partNo) && partNo > 0 ? `bili:${bvid}:p${partNo}` : "";
  }

  function getCollectionPartDirectBindingSubjectId(context = getCurrentCollectionPartContext(), bindings = state.bindings) {
    const key = getCollectionPartBindingKey(context);
    const raw = key && bindings && bindings[key];
    const subjectId = typeof raw === "string" ? Number(raw) : raw;
    return Number.isSafeInteger(subjectId) && subjectId > 0 ? subjectId : null;
  }

  function getCurrentDirectBindingSubjectId(bindings = state.bindings) {
    if (!bindings || typeof bindings !== "object") return null;
    const directKeys = getDirectBindingKeysForCurrentPage();
    if (directKeys.some(key => bindings["unbound:" + key])) return null;
    for (const key of directKeys) {
      const raw = bindings[key];
      const subjectId = typeof raw === "string" ? Number(raw) : raw;
      if (Number.isSafeInteger(subjectId) && subjectId > 0 && canReuseOfficialDirectBinding(subjectId, key, false)) return subjectId;
    }
    return null;
  }

  function isCurrentOrdinaryEpisodeCollection(context = getCurrentCollectionPartContext()) {
    // A saved range still wins over the archive binding if parts disappear
    // or the subject's declared total grows. Match getCurrentBinding.
    if (!context || getCollectionMappingRule(context)) return false;
    const subjectId = Number(state.subjectId) || getCurrentDirectBindingSubjectId();
    const declaredTotalEpisodes = getStoredSubjectDeclaredTotalEpisodeCount(subjectId);
    return declaredTotalEpisodes != null
      && isOrdinaryEpisodeCollectionForTotal(context, declaredTotalEpisodes);
  }

  function getCollectionMappingRules(bvid: string, mappings = state.collectionMappings): MappingRule[] {
    const key = String(bvid || "").toUpperCase();
    return Array.isArray(mappings?.[key]) ? mappings[key] : [];
  }

  function getCollectionMappingResolution(context = getCurrentCollectionPartContext(), mappings?: MappingTable) {
    if (!context) return { rule: null, ambiguous: false };
    const rules = getCollectionMappingRules(context.bvid, mappings);
    if (context.seasonKey === "playlist" || rules.some(rule => rule.seasonKey === "playlist")) {
      // A delayed tab can still be looking at the old titles or numbering.
      // Match the physical rows again against the snapshot read under lock.
      const rule = getPlaylistRangeAt(rules, context.partNo);
      if (context.seasonKey !== "playlist" || !rule
        || rule.partTitles.length !== context.sourceEpisodes.length
        || rule.partTitles.some((title, index) => title !== context.sourceEpisodes[index].title
          || rule.sourceStart + index !== context.sourceEpisodes[index].partNo)
        || rule.segmentCount !== context.segmentCount) return { rule: null, ambiguous: true };
      return { rule, ambiguous: false };
    }
    const matches = rules.filter((rule) => (
      rule.seasonKey === context.seasonKey
      && context.episodeNo >= rule.sourceStart
      && context.episodeNo <= rule.sourceEnd
    ));
    return { rule: matches.length === 1 ? matches[0] : null, ambiguous: matches.length > 1 };
  }

  function getCollectionMappingRule(context = getCurrentCollectionPartContext()) {
    return getCollectionMappingResolution(context).rule;
  }

  function getCollectionMappedEpisodeNo(context: CollectionPart | null, rule = getCollectionMappingRule(context)): number | null {
    if (!context || !rule || rule.targetStart == null) return null;
    const target = Number(rule.targetStart) + Number(context.episodeNo) - Number(rule.sourceStart);
    return Number.isFinite(target) && target > 0 ? target : null;
  }

  // A later edit on Bangumi can insert EP0, split chapters or replace an ID
  // without changing any Bilibili row. Keep the binding available for manual
  // use, but only credit the range verified at confirmation. Older records
  // still carry their numbering base and required a contiguous chapter list.
  function isPlaylistTargetCurrent(rule: MappingRule, episodes: Episode[]): boolean {
    if (!rule.targetStart) return false;
    const start = rule.targetStart - 1;
    const end = start + rule.sourceEnd - rule.sourceStart;
    const first = getEpisodeSortValue(episodes[0]);
    if (end >= episodes.length || (Number.isFinite(first) && (first === 0) !== rule.targetEpisodeZero)) return false;
    const ids = rule.targetEpisodeIds;
    // Exact IDs still identify this range if unrelated chapters or their
    // metadata change. Legacy ranges only have the verified positions.
    if (ids ? ids.length !== end - start + 1 : !Number.isSafeInteger(first)) return false;
    for (let i = ids ? start : 0; i <= end; i++) {
      const ep = episodes[i];
      if (!ep || !Number.isSafeInteger(ep.id) || ep.id <= 0 || (ep.subject_id != null && ep.subject_id !== rule.subjectId)) return false;
      if (ids ? ep.id !== ids[i - start] : getEpisodeSortValue(ep) !== first + i) return false;
    }
    return true;
  }

  function putCollectionMappingRule(mappings: MappingTable, rule: MappingDraft): MappingRule {
    const normalized = normalizeCollectionMappingRule(rule);
    if (!normalized) throw new Error("合集映射范围无效");
    const bvid = String(rule.bvid || getBvIdFromUrl() || "").toUpperCase();
    if (!bvid) throw new Error("无法读取当前 BV 号");
    const existing = Array.isArray(mappings[bvid]) ? mappings[bvid] : [];
    mappings[bvid] = existing
      .filter((item) => item.id !== normalized.id && !(
        item.seasonKey === normalized.seasonKey
        && item.sourceStart <= normalized.sourceEnd
        && item.sourceEnd >= normalized.sourceStart
      ))
      .concat(normalized)
      .sort((left, right) => left.seasonKey.localeCompare(right.seasonKey) || left.sourceStart - right.sourceStart);
    return normalized;
  }

  function removeCollectionMappingRule(mappings: MappingTable, bvid: string, expected: MappingRule): boolean {
    const key = String(bvid || "").toUpperCase();
    const rules = Array.isArray(mappings[key]) ? mappings[key] : [];
    const matches = rules.filter((rule) => rule.id === expected.id);
    if (matches.length !== 1 || !sameCollectionMappingRule(matches[0], expected)) {
      throw new Error("该合集映射已被修改或删除，请刷新页面后重新确认解绑。");
    }
    const next = rules.filter((rule) => rule !== matches[0]);
    if (next.length) mappings[key] = next;
    else delete mappings[key];
    return true;
  }

  function getCollectionInferenceSeasonInfo(value: string): { seasonNo: number; base: string } | null {
    const text = String(value || "").normalize("NFKC").toLowerCase();
    const words: Record<string, number> = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9, ten: 10, tenth: 10, eleven: 11, eleventh: 11, twelve: 12, twelfth: 12 };
    const cn = "(?:\\d{1,2}|[零〇一二两兩三四五六七八九十]{1,3})";
    const en = "(?:\\d{1,2}(?:st|nd|rd|th)?|" + Object.keys(words).join("|") + "|[ivxlcdm]+)";
    const ordinal = "(?:\\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|[ivxlcdm]+)";
    const number = (token: string) => {
      const raw = String(token || "").replace(/^(\d+)(?:st|nd|rd|th)$/, "$1");
      if (/^\d+$/.test(raw)) return Number(raw);
      if (words[raw]) return words[raw];
      if (/^(?=.+)(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/.test(raw)) {
        const values: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 };
        return [...raw].reduce((total, char, index) => total + (values[char] < (values[raw[index + 1]] || 0) ? -values[char] : values[char]), 0);
      }
      return parseChineseNumber(raw) || 0;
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
    const matches = patterns.flatMap((pattern, index) => Array.from(text.matchAll(pattern))
      .filter((match) => index !== 3 || !/(?<![a-z0-9])(?:part|cour|season|s|シーズン)\s*[:._-]?\s*$/iu.test(text.slice(0, match.index)))
      .map((match) => ({ seasonNo: number(match[1]), index: match.index, length: match[0].length }))).filter((match) => match.seasonNo > 0 && match.seasonNo < 100);
    const seasons = [...new Set(matches.map((match) => match.seasonNo))];
    if (seasons.length !== 1) return null;
    const first = matches.reduce((earliest, match) => match.index < earliest.index ? match : earliest);
    const before = text.slice(0, first.index).replace(/[^\p{L}\p{N}]+/gu, "");
    // A leading "[Season IV]" is metadata too, but a short work prefix must
    // not be replaced by an episode label or another subdivision after it.
    const after = text.slice(first.index + first.length).replace(/[^\p{L}\p{N}]+/gu, "");
    const metadataOnly = /^(?:(?:ep(?:isode)?|e|part|cour|pt)\d+|(?:第)?[\d零〇一二两兩三四五六七八九十百]+(?:集|话|話|章|回|篇|段|部分|部)?|[上中下前后後](?:半)?(?:部分|篇|部|段|集)?)+$/.test(after)
      || new RegExp("^(?:(?:episode|ep|part|cour)" + en + ")+$", "u").test(after);
    const base = before.length >= 3 ? before : !before && !metadataOnly ? after : "";
    return base.length >= 3 ? { seasonNo: seasons[0], base } : null;
  }
