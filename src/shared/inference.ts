import type { BgmPage } from "../types/collection";
import type { Episode, EpisodeListState, LongVideoGuess } from "../types/episodes";
import type { InferenceSubject } from "../types/inference";

export type {
  BindingStart,
  StandaloneCache,
  getCollectionInferenceAirDay,
  getStandaloneEpisodeInferenceResult,
  inferCollectionRangeBindingStart,
  refreshStandaloneEpisodeInference,
};

type SeasonInfo = { seasonNo: number; base: string };
type SubjectIdentity = { seasonNo: number; bases: string[]; sourceBases: string[] };
type SubjectRelation = InferenceSubject & { relation: string };
type InferenceEpisode = Episode & { ep?: string | number | null };
type EpisodePage = Pick<BgmPage<InferenceEpisode>, "data" | "total">;
type VerifiedAirdate = string & { readonly verifiedAirdate: unique symbol };
type VerifiedEpisode = InferenceEpisode & { airdate: VerifiedAirdate };
type EpisodeEvidence<Item extends InferenceEpisode = VerifiedEpisode> = {
  subjectId: number;
  name: string;
  identity: SubjectIdentity;
  count: number;
  episodes: Item[];
  firstSort: number;
  lastSort: number;
  firstEp: number | null;
  lastEp: number | null;
};
type SourceEpisode = {
  partNo: number;
  episodeNo: number;
  fragmentIndex?: number;
  fragmentCount?: number;
};
type InferenceSource = {
  episodeNo: number;
  seasonNo?: number | null;
  seasonKey?: string;
  videoTitle?: string;
  collectionTitle?: string;
};
type CollectionSource = InferenceSource & {
  partCount?: number;
  sourceEpisodes: SourceEpisode[];
  groupStart: number;
  groupEnd: number;
  groupLogicalEpisodeCount?: number;
  hasSplitEpisodes?: boolean;
};
type InferenceOptions = {
  recognizedTitle?: string;
  allowWholeSeason?: boolean;
  now?: string | number | Date;
  targetSubjectId?: number;
  isCurrent?: () => boolean;
  selectedEvidence?: EpisodeEvidence;
  includeSuccessors?: boolean;
};
type SeasonRange = { subjectId: number; name: string; sourceStart: number; sourceEnd: number };
type BindingStart = {
  sourceStart: number;
  expectedEnd: number;
  reason: string;
  seasonRanges?: SeasonRange[];
};
type StandaloneContext = InferenceSource & {
  key: string;
  subjectId: number;
  subject: InferenceSubject;
  episodes: InferenceEpisode[];
  tokenSnapshot: string;
};
type StandaloneResult = { sourceEpisodeNo: number; episodeNo: number; episodeId: number; previousCount: number };
type StandaloneCache = {
  context: StandaloneContext;
  result: StandaloneResult | null;
  promise: Promise<StandaloneResult | null> | null;
};

declare const state: Pick<EpisodeListState, "currentEpisodeNo" | "currentEpisodeNumberSource"> & {
  pageKey: string;
  unconfirmedVideoTitle: string;
  token: string;
  subjectId: number | null;
  subject: InferenceSubject | null;
  episodes: InferenceEpisode[];
  longVideoEpisodeGuess: LongVideoGuess | null;
  standaloneEpisodeInference: StandaloneCache | null;
};
declare const getCollectionInferenceSeasonInfo: typeof import("./collection-layout").getCollectionInferenceSeasonInfo;
declare const parseChineseNumber: typeof import("./collection-layout").parseChineseNumber;
declare const bgmRequest: typeof import("./relay").bgmRequest;
declare const bgmRequestPagedData: typeof import("./api").bgmRequestPagedData;
declare const getEpisodeLabelLocalNo: typeof import("./parts").getEpisodeLabelLocalNo;
declare const isOfficialBangumiPage: typeof import("./video-page").isOfficialBangumiPage;
declare const isCurrentVideoAutoProgressDisabled: typeof import("./long-video").isCurrentVideoAutoProgressDisabled;
declare const getLongVideoEpisodeModeDecision: typeof import("./long-video").getLongVideoEpisodeModeDecision;
declare const hasEpisodeRangeMarker: typeof import("./titles").hasEpisodeRangeMarker;
declare const isNonMainEpisodeTitle: typeof import("./titles").isNonMainEpisodeTitle;
declare const getVideoPartListNodes: typeof import("./parts").getVideoPartListNodes;
declare const getCurrentCollectionLayoutContext: typeof import("./collection-layout").getCurrentCollectionLayoutContext;
declare const getCurrentVideoPartContext: typeof import("./parts").getCurrentVideoPartContext;
declare const detectEpisodeNo: typeof import("./titles").detectEpisodeNo;

  function getCollectionInferenceSubjectTitles(subject: InferenceSubject): string[] {
    const aliases = (Array.isArray(subject && subject.infobox) ? subject.infobox! : [])
      .filter((entry) => entry && entry.key === "别名")
      .flatMap((entry) => Array.isArray(entry.value) ? entry.value.map((item) => item && item.v) : [entry.value]);
    return [subject && subject.name, subject && subject.name_cn, ...aliases].filter((title) => typeof title === "string" && title.trim()) as string[];
  }

  function getCollectionInferenceSubjectIdentity(subject: InferenceSubject | null): SubjectIdentity | null {
    if (!subject || Number(subject.type) !== 2) return null;
    const titles = getCollectionInferenceSubjectTitles(subject);
    if (titles.some((title) => /总集|總集|総集|recap|summary|剧场|劇場|movie|特别篇|特別篇|特別編|番外|スピンオフ|spin[\s-]*off/i.test(title))) return null;
    const identities = titles.map(getCollectionInferenceSeasonInfo).filter(Boolean) as SeasonInfo[];
    const seasons = [...new Set(identities.map((identity) => identity.seasonNo))];
    if (seasons.length !== 1) return null;
    // Upload titles may omit the stylized Re: prefix. These source-only aliases
    // must not relax the identity checks between API prequel/sequel subjects.
    const sourceBases = titles.map((title) => title.normalize("NFKC").trim())
      .filter((title) => /^re\s*:\s*(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])/iu.test(title))
      .map((title) => getCollectionInferenceSeasonInfo(title.replace(/^re\s*:\s*/iu, "")))
      .filter((identity): identity is SeasonInfo => identity?.seasonNo === seasons[0] && Array.from(identity.base).length >= 6)
      .map((identity) => identity.base);
    return {
      seasonNo: seasons[0],
      bases: [...new Set(identities.map((identity) => identity.base))],
      sourceBases: [...new Set(sourceBases)],
    };
  }

  function collectionInferenceTitlesMatch(left: SubjectIdentity, right: SubjectIdentity): boolean {
    return Boolean(left && right && left.seasonNo === right.seasonNo && left.bases.some((base) => right.bases.includes(base)));
  }

  function collectionInferenceSourceMatches(context: InferenceSource, identity: SubjectIdentity | null): boolean {
    if (!context || !identity) return false;
    const seasonNo = Number(context.seasonNo || String(context.seasonKey || "").replace(/^season:/, ""));
    if (seasonNo !== identity.seasonNo) return false;
    const title = String(context.collectionTitle || context.videoTitle || "").normalize("NFKC").toLowerCase();
    if (context.seasonKey === "default") {
      const source = getCollectionInferenceSeasonInfo(title);
      return !!source && source.seasonNo === seasonNo
        && (identity.bases.includes(source.base) || identity.sourceBases.includes(source.base));
    }
    const compact = title.replace(/[^\p{L}\p{N}]+/gu, "");
    if (identity.bases.some((base) => {
      if (base.length >= 5) return compact.includes(base);
      // Short aliases such as "re0" require a whole token, not an arbitrary substring.
      return /^[a-z0-9]+$/.test(base) && title.split(/[^\p{L}\p{N}]+/u).includes(base);
    })) return true;
    if (!identity.sourceBases?.length) return false;
    const source = getCollectionInferenceSeasonInfo(title);
    return Boolean(source && source.seasonNo === seasonNo && identity.sourceBases.includes(source.base));
  }

  function getCollectionInferenceSourceCount(context: CollectionSource): number {
    const rows = context && context.sourceEpisodes;
    if (!Array.isArray(rows) || !rows.length || Number(context.groupStart) !== 1) return 0;
    let lastPart = 0;
    let episodeNo = 0;
    let fragmentIndex = 0;
    let declaredFragments = 1;
    let hasSplitEpisodes = false;
    for (const row of rows) {
      const partNo = Number(row && row.partNo);
      const nextEpisode = Number(row && row.episodeNo);
      const nextFragment = Number(row?.fragmentIndex ?? 1);
      const declared = Number(row?.fragmentCount ?? 1);
      if (!row || !Number.isInteger(partNo) || partNo <= lastPart
        || !Number.isInteger(nextEpisode) || !Number.isInteger(nextFragment)
        || nextFragment < 1 || nextFragment > 8
        || !Number.isInteger(declared) || declared < 1 || declared > 8) return 0;
      if (lastPart && partNo !== lastPart + 1) return 0;
      if (nextEpisode === episodeNo + 1 && nextFragment === 1) {
        if (episodeNo && fragmentIndex < declaredFragments) return 0;
        episodeNo = nextEpisode;
        fragmentIndex = 1;
        declaredFragments = declared;
      } else if (episodeNo > 0 && nextEpisode === episodeNo && nextFragment === fragmentIndex + 1) {
        fragmentIndex = nextFragment;
        declaredFragments = Math.max(declaredFragments, declared);
        hasSplitEpisodes = true;
      } else {
        return 0;
      }
      lastPart = partNo;
    }
    if (fragmentIndex < declaredFragments || (context.hasSplitEpisodes && !hasSplitEpisodes)) return 0;
    if (Number(context.groupLogicalEpisodeCount) > 0 && Number(context.groupLogicalEpisodeCount) !== episodeNo) return 0;
    return Number(context.groupEnd) === episodeNo ? episodeNo : 0;
  }

  // A numeric menu has no season of its own. Borrow it only for matching,
  // keeping the original "default" key for navigation and saved mappings.
  function getCompleteSeasonSource(context: CollectionSource, recognizedTitle = ""): CollectionSource | null {
    const count = getCollectionInferenceSourceCount(context);
    if (!count || context.seasonKey !== "default" || context.seasonNo != null
      || context.partCount !== count || context.sourceEpisodes.length !== count
      || context.sourceEpisodes[0].partNo !== 1 || context.hasSplitEpisodes) return null;
    const heading = String(context.collectionTitle || "").normalize("NFKC");
    const totals = [...heading.matchAll(/(?:全|共)\s*([\d零〇一二两兩三四五六七八九十百]+)\s*[话話集]/gu)];
    if (!totals.length || totals.some(match => parseChineseNumber(match[1]) !== count)
      || /总集篇|總集篇|総集編|特别篇|特別篇|番外|剧场版|劇場版|预告|預告/.test(heading)) return null;
    const season = getCollectionInferenceSeasonInfo(heading);
    if (!season) return null;
    const labels = [...heading.matchAll(/【([^】]+)】|「([^」]+)」|『([^』]+)』|《([^》]+)》|\[([^\]]+)\]/gu)]
      .map(match => match.slice(1).find(Boolean)!)
      .filter(label => getCollectionInferenceSeasonInfo(label)?.seasonNo === season.seasonNo);
    if (labels.length > 1) return null;
    const label = labels[0] || heading;
    const recognized = getCollectionInferenceSeasonInfo(recognizedTitle);
    // The model can remove an uploader/quality prefix. It cannot invent a
    // different season or substitute an unrelated title for the page label.
    const base = labels.length ? getCollectionInferenceSeasonInfo(label)!.base : season.base;
    const quality = /^(?:4k|8k|1080p|2160p|蓝光|藍光|高清|超清|字幕组|中字|双语|簡中|简中|繁中|无删减|未删减|合集)+$/;
    const useRecognized = recognized && recognized.seasonNo === season.seasonNo
      && (recognized.base === base || (!labels.length && base.endsWith(recognized.base) && recognized.base.length >= 6
        && quality.test(base.slice(0, -recognized.base.length))));
    return { ...context, seasonNo: season.seasonNo, collectionTitle: useRecognized ? recognizedTitle : label };
  }

  function getCollectionInferenceAirDay(value: VerifiedAirdate): number;
  function getCollectionInferenceAirDay(value: string | undefined): number | null;
  function getCollectionInferenceAirDay(value: string | undefined): number | null {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const millis = Date.parse(value + "T00:00:00Z");
    return Number.isFinite(millis) && new Date(millis).toISOString().slice(0, 10) === value ? millis : null;
  }

  function getCollectionInferenceEpisodeEvidence(subject: InferenceSubject, response: EpisodePage): EpisodeEvidence | null;
  function getCollectionInferenceEpisodeEvidence(subject: InferenceSubject, response: EpisodePage): EpisodeEvidence<InferenceEpisode> | null {
    const identity = getCollectionInferenceSubjectIdentity(subject);
    const count = Number(subject && subject.total_episodes);
    const listedCount = Number(response && response.total);
    const data = response && response.data;
    if (!identity || !Number.isInteger(count) || count < 1 || listedCount !== count || !Array.isArray(data) || data.length !== count || data.some((episode) => !episode || typeof episode !== "object")) return null;
    const eps = Number(subject.eps);
    if (Number.isFinite(eps) && eps > 0 && eps !== count) return null;
    const infoboxCount = (Array.isArray(subject.infobox) ? subject.infobox : []).find((entry) => entry && entry.key === "话数");
    if (infoboxCount && /^\d+$/.test(String(infoboxCount.value)) && Number(infoboxCount.value) !== count) return null;
    const episodes = [...data].sort((left, right) => Number(left.sort) - Number(right.sort));
    const ids = new Set<number>();
    for (let index = 0; index < episodes.length; index += 1) {
      const episode = episodes[index];
      const sort = Number(episode && episode.sort);
      const id = Number(episode && episode.id);
      const airDay = getCollectionInferenceAirDay(episode && episode.airdate);
      if (!episode || Number(episode.type) !== 0 || !Number.isInteger(sort) || sort < 1 || !Number.isInteger(id) || id <= 0 || ids.has(id) || airDay == null) return null;
      if (index > 0 && (sort !== Number(episodes[index - 1].sort) + 1 || airDay < getCollectionInferenceAirDay(episodes[index - 1].airdate)!)) return null;
      ids.add(id);
    }
    const episodeNumbers = episodes.map((episode) => Number(episode.ep));
    const hasContinuousEp = episodeNumbers.every((number, index) => Number.isInteger(number) && number > 0 && (index === 0 || number === episodeNumbers[index - 1] + 1));
    return {
      subjectId: Number(subject.id),
      name: String(subject.name_cn || subject.name || "").trim(),
      identity,
      count,
      episodes,
      firstSort: Number(episodes[0].sort),
      lastSort: Number(episodes.at(-1)!.sort),
      firstEp: hasContinuousEp ? episodeNumbers[0] : null,
      lastEp: hasContinuousEp ? episodeNumbers.at(-1)! : null,
    };
  }

  function inferCollectionRangeBindingStartFromEvidence(context: CollectionSource, chain: EpisodeEvidence[], options: InferenceOptions = {}): BindingStart | null {
    const sourceCount = getCollectionInferenceSourceCount(context);
    if (!sourceCount || !Array.isArray(chain) || chain.length < 1 || chain.length > 5) return null;
    const selectedIndex = options.targetSubjectId == null
      ? chain.length - 1
      : chain.findIndex((entry) => entry && entry.subjectId === Number(options.targetSubjectId));
    const current = chain[selectedIndex];
    if (!current || !collectionInferenceSourceMatches(context, current.identity)) return null;
    const seen = new Set<number>();
    for (let index = 0; index < chain.length; index += 1) {
      const entry = chain[index];
      if (!entry || !Number.isInteger(entry.subjectId) || entry.subjectId <= 0 || seen.has(entry.subjectId) || !collectionInferenceTitlesMatch(entry.identity, current.identity)) return null;
      seen.add(entry.subjectId);
      if (index > 0) {
        const previous = chain[index - 1];
        const orderedSort = entry.firstSort === previous.lastSort + 1;
        const orderedEp = entry.firstEp != null && previous.lastEp != null && entry.firstEp === previous.lastEp + 1;
        if ((!orderedSort && !orderedEp) || getCollectionInferenceAirDay(entry.episodes[0].airdate) < getCollectionInferenceAirDay(previous.episodes.at(-1)!.airdate)) return null;
      }
    }
    const previousCount = chain.slice(0, selectedIndex).reduce((total, entry) => total + entry.count, 0);
    const sourceStart = previousCount + 1;
    const expectedEnd = previousCount + current.count;
    const seasonTotal = chain.reduce((total, entry) => total + entry.count, 0);
    const currentEpisodeNo = Number(context.episodeNo);
    if (sourceCount < sourceStart || sourceCount > seasonTotal || !Number.isInteger(currentEpisodeNo)
      || currentEpisodeNo < sourceStart || currentEpisodeNo > Math.min(sourceCount, expectedEnd)) return null;
    const now = options.now == null ? new Date() : new Date(options.now);
    if (!Number.isFinite(now.getTime())) return null;
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrow = today + 86400000;
    const days = chain.flatMap((entry) => entry.episodes.map((episode) => getCollectionInferenceAirDay(episode.airdate)));
    if (days.some((day) => day == null)) return null;
    const airedCount = days.filter((day) => day < today).length;
    const onairCount = days.filter((day) => day >= today && day <= tomorrow).length;
    const completed = airedCount === seasonTotal;
    // Today's/tomorrow's green episodes are a release window, not confirmed uploads.
    // Once the season has ended, a missing upload must use the manual start selector.
    if (completed ? sourceCount !== seasonTotal : (sourceCount < Math.max(0, airedCount - 1) || sourceCount > airedCount + onairCount)) return null;
    const broadcastNote = completed
      ? "全季正片数量与合集一致"
      : "合集已上传" + sourceCount + "集，已播" + airedCount + "集、今明两天放送窗口" + onairCount + "集（最多允许落后1集）";
    return {
      sourceStart,
      expectedEnd,
      reason: "已核对同作品第" + current.identity.seasonNo + "季" + (chain.length > 1 ? "前后篇关系" : "正片列表")
        + "：前篇共" + previousCount + "集，本篇" + current.count + "集，全季共" + seasonTotal
        + "集；建议从合集第" + sourceStart + "集对应本篇第1集。" + broadcastNote + "。",
    };
  }

  async function loadCollectionInferenceChain(context: InferenceSource, subjectId: number, options: InferenceOptions = {}): Promise<EpisodeEvidence[] | null> {
    const safeSubjectId = Number(subjectId);
    const isCurrent = typeof options.isCurrent === "function" ? options.isCurrent : () => true;
    if (!Number.isInteger(safeSubjectId) || safeSubjectId <= 0 || !isCurrent()) return null;
    try {
      const readEvidence = async (id: number) => {
        const [subject, episodes] = await Promise.all([
          bgmRequest("/v0/subjects/" + id) as Promise<InferenceSubject>,
          bgmRequestPagedData(`/v0/episodes?subject_id=${id}&type=0`, { pageSize: 200 }),
        ]);
        if (!isCurrent() || Number(subject && subject.id) !== id) return null;
        return getCollectionInferenceEpisodeEvidence(subject, episodes);
      };
      const selected = options.selectedEvidence || await readEvidence(safeSubjectId);
      if (!isCurrent() || !selected || selected.subjectId !== safeSubjectId || !collectionInferenceSourceMatches(context, selected.identity)) return null;
      const chain = [selected];
      const seen = new Set([safeSubjectId]);
      const relationCache = new Map<number, SubjectRelation[]>();
      const readRelations = async (id: number) => {
        if (relationCache.has(id)) return relationCache.get(id);
        const relations = await bgmRequest("/v0/subjects/" + id + "/subjects") as SubjectRelation[];
        if (!isCurrent() || !Array.isArray(relations)) return null;
        // A missing media type cannot establish where the season starts or
        // ends. Dropping that edge would shift every later episode number.
        for (const row of relations) {
          if (!row || typeof row.relation !== "string" || !row.relation.trim()) return null;
          if (row.relation !== "前传" && row.relation !== "续集") continue;
          if ((typeof row.type !== "number" && typeof row.type !== "string") || !/^[12346]$/.test(String(row.type))) return null;
        }
        relationCache.set(id, relations);
        return relations;
      };
      const directRelations = (relations: SubjectRelation[], direction: string) => relations.filter((relation) => (
        relation && relation.relation === direction && Number(relation.type) === 2
      ));
      // Inspect only a single direct path in each direction, with five subjects total.
      // Distinct season numbers mark a boundary; unknown seasons/branches/cycles do not.
      for (const direction of (options.includeSuccessors === false ? ["前传"] : ["前传", "续集"])) {
        for (;;) {
          const edge = direction === "前传" ? chain[0] : chain.at(-1)!;
          const relations = await readRelations(edge.subjectId);
          if (!isCurrent() || !relations) return null;
          const related = directRelations(relations, direction);
          if (!related.length) break;
          if (related.length !== 1) return null;
          const relation = related[0];
          const relationIdentity = getCollectionInferenceSubjectIdentity(relation);
          if (!relationIdentity) return null;
          if (relationIdentity.seasonNo !== selected.identity.seasonNo) break;
          if (!collectionInferenceTitlesMatch(relationIdentity, selected.identity) || chain.length >= 5) return null;
          const relatedId = Number(relation.id);
          if (!Number.isInteger(relatedId) || relatedId <= 0 || seen.has(relatedId)) return null;
          const evidence = await readEvidence(relatedId);
          if (!isCurrent() || !evidence || !collectionInferenceTitlesMatch(evidence.identity, selected.identity)) return null;
          seen.add(relatedId);
          if (direction === "前传") chain.unshift(evidence);
          else chain.push(evidence);
        }
      }
      // Relations are normally reciprocal. Disagreeing or missing links cannot
      // establish a complete season, even if one direction looked plausible.
      for (let index = 1; index < chain.length; index += 1) {
        const previous = chain[index - 1];
        const next = chain[index];
        const forward = directRelations(relationCache.get(previous.subjectId) || [], "续集");
        const backward = directRelations(relationCache.get(next.subjectId) || [], "前传");
        if (forward.length !== 1 || backward.length !== 1
          || Number(forward[0].id) !== next.subjectId || Number(backward[0].id) !== previous.subjectId) return null;
        const orderedSort = next.firstSort === previous.lastSort + 1;
        const orderedEp = next.firstEp != null && previous.lastEp != null && next.firstEp === previous.lastEp + 1;
        if ((!orderedSort && !orderedEp)
          || getCollectionInferenceAirDay(next.episodes[0].airdate) < getCollectionInferenceAirDay(previous.episodes.at(-1)!.airdate)) return null;
      }
      return isCurrent() ? chain : null;
    } catch (_) {
      return null;
    }
  }

  async function inferCollectionRangeBindingStart(context: CollectionSource, subjectId: number, options: InferenceOptions = {}): Promise<BindingStart | null> {
    const source = context.seasonKey === "default" ? getCompleteSeasonSource(context, options.recognizedTitle) : context;
    if (!source || !getCollectionInferenceSourceCount(source)) return null;
    const chain = await loadCollectionInferenceChain(source, subjectId, options);
    if (!chain || (typeof options.isCurrent === "function" && !options.isCurrent())) return null;
    if (source.seasonKey !== "default") {
      return inferCollectionRangeBindingStartFromEvidence(source, chain, { ...options, targetSubjectId: Number(subjectId) });
    }
    if (chain.length < 2) return null;
    let end = 0;
    const seasonRanges = chain.map(({ subjectId, name, count }) => {
      const sourceStart = end + 1;
      end += count;
      return { subjectId, name, sourceStart, sourceEnd: end };
    });
    if (end !== source.partCount) return null;
    // Either search hit may open the full-season preview. A single-subject
    // edit still requires the selected subject to contain the current P.
    const current = seasonRanges.find(row => row.sourceStart <= source.episodeNo && row.sourceEnd >= source.episodeNo);
    if (!current || (!options.allowWholeSeason && current.subjectId !== subjectId)) return null;
    const start = inferCollectionRangeBindingStartFromEvidence(source, chain, { ...options, targetSubjectId: current.subjectId });
    return start && { ...start, seasonRanges };
  }

  async function inferStandaloneEpisodeFromPrequels(context: InferenceSource, subjectId: number, options: InferenceOptions = {}): Promise<StandaloneResult | null> {
    const sourceEpisodeNo = Number(context && context.episodeNo);
    if (!Number.isInteger(sourceEpisodeNo) || sourceEpisodeNo < 1) return null;
    const chain = await loadCollectionInferenceChain(context, subjectId, { ...options, includeSuccessors: false });
    if (!chain || chain.length < 2 || (typeof options.isCurrent === "function" && !options.isCurrent())) return null;
    const selected = chain.at(-1)!;
    // Preserve labels that already identify an episode, including local/global
    // numbering. A standalone upload provides no evidence about missing uploads.
    if (getEpisodeLabelLocalNo(sourceEpisodeNo, selected.episodes) != null) return null;
    const previousCount = chain.slice(0, -1).reduce((total, entry) => total + entry.count, 0);
    const episodeNo = sourceEpisodeNo - previousCount;
    const episode = selected.episodes[episodeNo - 1];
    if (!episode) return null;
    const now = options.now == null ? new Date() : new Date(options.now);
    if (!Number.isFinite(now.getTime())) return null;
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    if (chain.slice(0, -1).some((entry) => getCollectionInferenceAirDay(entry.episodes.at(-1)!.airdate) >= today)
      || getCollectionInferenceAirDay(episode.airdate) > today + 86400000) return null;
    return { sourceEpisodeNo, episodeNo, episodeId: Number(episode.id), previousCount };
  }

  function getStandaloneEpisodeInferenceContext(rawTitle = getPageTitle()): StandaloneContext | null {
    const bvid = getBvIdFromUrl();
    const subjectId = Number(state.subjectId);
    if (state.unconfirmedVideoTitle || !bvid || !subjectId || Number(state.subject?.id) !== subjectId
      || isOfficialBangumiPage() || isCurrentVideoAutoProgressDisabled()
      || getLongVideoEpisodeModeDecision() === true || state.longVideoEpisodeGuess?.active
      || hasEpisodeRangeMarker(rawTitle) || isNonMainEpisodeTitle(rawTitle)
      || getVideoPartListNodes().length > 1 || getCurrentCollectionLayoutContext()) return null;
    const part = getCurrentVideoPartContext();
    const videoData = getPageInitialState().videoData || {};
    if (Number(part?.partNo) > 1 || Number(part?.partCount) > 1
      || (String(videoData.bvid || "").toUpperCase() === String(bvid).toUpperCase()
        && Math.max(Number(videoData.videos) || 0, Array.isArray(videoData.pages) ? videoData.pages.length : 0) > 1)) return null;
    const episodeNo = detectEpisodeNo(rawTitle, { allowZero: true })!;
    if (!Number.isInteger(episodeNo) || episodeNo < 1 || !state.episodes.length
      || getEpisodeLabelLocalNo(episodeNo) != null) return null;
    const season = getCollectionInferenceSeasonInfo(rawTitle);
    const identity = getCollectionInferenceSubjectIdentity(state.subject);
    const context = { episodeNo, seasonNo: season?.seasonNo, videoTitle: rawTitle };
    if (!season || !collectionInferenceSourceMatches(context, identity)) return null;
    return {
      ...context,
      key: JSON.stringify([bvid, state.pageKey, routeRefreshSeq, subjectId, rawTitle]),
      subjectId, subject: state.subject!, episodes: state.episodes,
      tokenSnapshot: state.token || "",
    };
  }

  function isStandaloneEpisodeInferenceContextCurrent(context: StandaloneContext, current = getStandaloneEpisodeInferenceContext()): boolean {
    return Boolean(context && current && context.key === current.key
      && context.subject === current.subject && context.episodes === current.episodes
      && context.tokenSnapshot === current.tokenSnapshot);
  }

  function getStandaloneEpisodeInferenceResult(): StandaloneResult | null {
    const cached = state.standaloneEpisodeInference;
    if (!cached?.result || state.currentEpisodeNumberSource !== "label"
      || Number(state.currentEpisodeNo) !== cached.result.sourceEpisodeNo
      || !isStandaloneEpisodeInferenceContextCurrent(cached.context)) return null;
    return cached.result;
  }

  async function refreshStandaloneEpisodeInference(): Promise<StandaloneResult | null> {
    const context = getStandaloneEpisodeInferenceContext();
    if (!context) {
      state.standaloneEpisodeInference = null;
      return null;
    }
    const cached = state.standaloneEpisodeInference;
    if (cached && isStandaloneEpisodeInferenceContextCurrent(cached.context, context)) return cached.promise || cached.result;
    const record: StandaloneCache = { context, result: null, promise: null };
    state.standaloneEpisodeInference = record;
    const selectedEvidence = getCollectionInferenceEpisodeEvidence(context.subject, { total: context.episodes.length, data: context.episodes });
    if (!selectedEvidence) return null;
    const isCurrent = () => state.standaloneEpisodeInference === record && isStandaloneEpisodeInferenceContextCurrent(context);
    // Cache both success and failure for this loaded subject. Refreshing its
    // data, changing the title, or leaving the route allows a fresh attempt.
    record.promise = inferStandaloneEpisodeFromPrequels(context, context.subjectId, { selectedEvidence, isCurrent })
      .then((result) => {
        if (!isCurrent()) return null;
        record.result = result;
        record.promise = null;
        if (result) render();
        return result;
      }).catch(() => {
        if (isCurrent()) record.promise = null;
        return null;
      });
    return record.promise;
  }
