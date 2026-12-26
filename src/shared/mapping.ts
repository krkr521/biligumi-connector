import type { Platform } from "../types/platform";
import type { BgmPage, BgmRequestOptions, CollectionState } from "../types/collection";
import type { AutoWatchObservation, Episode, EpisodeListState, LongVideoGuess } from "../types/episodes";
import type { InferenceSubject } from "../types/inference";
import type { BindingStart } from "./inference";
import type { CollectionPart, MappingDraft, MappingProposal, MappingRule } from "../types/mapping";

export type {
  RangeProposal,
  clearCurrentCollectionSegmentProgress,
  clearCollectionSegmentProgressForSubject,
  isAutoWatchDirectBindingCurrent,
  isCurrentCollectionPartAutoMarkEligible,
  recordCurrentCollectionSegmentProgressIfNeeded,
};

export type AutoWatchMapping = {
  segmentProgressKey?: string;
  segmentProgressSnapshot?: string;
  isSegmentCurrent?: (live: CollectionPart | null) => boolean;
  revalidateBinding?: BgmRequestOptions["revalidateBinding"];
};
type EpisodeInfo = { episodeCount: number; hasEpisodeZero: boolean };
type RangeProposal = MappingProposal & EpisodeInfo & {
  context: CollectionPart;
  siblingRules: MappingRule[];
  initialSourceStart: number;
  initialTargetStart: number;
  extendToExpectedEnd: boolean;
  startConfirmed: boolean;
  reason: string;
  seasonRanges?: BindingStart["seasonRanges"];
};
type RangeGroup = NonNullable<ReturnType<typeof getCurrentLongVideoRangeGroupContext>>;
type GroupProposal = RangeGroup & {
  subjectId: number;
  episodeCount: number;
  declaredTotalEpisodes: number;
  alreadyBound: boolean;
};

declare const state: Pick<CollectionState, "accountId" | "accountVersion" | "token" | "subjectId" | "catchUpEpisodeChange" | "collectionWrites"> & Pick<EpisodeListState, "currentEpisodeNo" | "currentEpisodeNumberSource"> & Pick<AutoWatchObservation, "autoWatchRecordedFragment"> & {
  subject: InferenceSubject | null;
  aiTitles?: { keyword(): string | undefined; isNonMain?(bindings?: Record<string, number>): boolean };
  bindings: Record<string, number>;
  longVideoEpisodeGuess: LongVideoGuess | null;
};
declare const getCurrentCollectionPartContext: typeof import("./collection-layout").getCurrentCollectionPartContext;
declare const getCollectionPartDirectBindingSubjectId: typeof import("./collection-layout").getCollectionPartDirectBindingSubjectId;
declare const getCurrentDirectBindingSubjectId: typeof import("./collection-layout").getCurrentDirectBindingSubjectId;
declare const normalizeBindings: typeof import("./initial-state").normalizeBindings;
declare const getCurrentCollectionLayoutContext: typeof import("./collection-layout").getCurrentCollectionLayoutContext;
declare const isNonMainEpisodeTitle: typeof import("./titles").isNonMainEpisodeTitle;
declare const getCollectionMappingResolution: typeof import("./collection-layout").getCollectionMappingResolution;
declare const normalizeCollectionMappings: typeof import("./episode-recognition").normalizeCollectionMappings;
declare const normalizeCollectionSegmentProgress: typeof import("./collection-layout").normalizeCollectionSegmentProgress;
declare const sameCollectionMappingRule: typeof import("./episode-recognition").sameCollectionMappingRule;
declare const getCollectionMappingRule: typeof import("./collection-layout").getCollectionMappingRule;
declare const getCollectionMappingRules: typeof import("./collection-layout").getCollectionMappingRules;
declare const getCollectionMappedEpisodeNo: typeof import("./collection-layout").getCollectionMappedEpisodeNo;
declare const isCollectionRangeMappingEligible: typeof import("./collection-layout").isCollectionRangeMappingEligible;
declare const isCurrentOrdinaryEpisodeCollection: typeof import("./collection-layout").isCurrentOrdinaryEpisodeCollection;
declare const isPlaylistTargetCurrent: typeof import("./collection-layout").isPlaylistTargetCurrent;
declare const inferCollectionRangeBindingStart: typeof import("./inference").inferCollectionRangeBindingStart;
declare const getCurrentLongVideoRangeGroupContext: typeof import("./parts").getCurrentLongVideoRangeGroupContext;
declare const getLongVideoEpisodeModeDecision: typeof import("./long-video").getLongVideoEpisodeModeDecision;
declare const isAutoWatchLongVideoContextCurrent: typeof import("./long-video").isAutoWatchLongVideoContextCurrent;
declare const getNormalEpisodes: typeof import("./episodes").getNormalEpisodes;
declare const rememberBindingSubject: typeof import("./video-page").rememberBindingSubject;
declare const displaySubjectName: typeof import("./episodes").displaySubjectName;
declare const formatEpisodeSort: typeof import("./episodes").formatEpisodeSort;
declare const readJsonValue: typeof import("./episodes").readJsonValue;
declare const bgmRequest: typeof import("./relay").bgmRequest;
declare const isEpisodePage: typeof import("./api").isEpisodePage;

declare const bgmRequestPagedData: typeof import("./api").bgmRequestPagedData;
declare const updateStoredCollectionSegmentProgress: Platform["updateStoredCollectionSegmentProgress"];
declare const readValueFresh: Platform["readValueFresh"];
declare const readJsonValueFresh: Platform["readJsonValueFresh"];
declare const withBindingsLock: Platform["withBindingsLock"];

  async function buildCollectionRangeBindingProposal(subjectId: number, options: { isCurrent?: () => boolean } = {}): Promise<RangeProposal | null> {
    const isCurrent = typeof options.isCurrent === 'function' ? options.isCurrent : () => true;
    const context = getCurrentCollectionPartContext();
    if (!context || !isCurrent()) return null;
    if (context.seasonKey === "playlist") throw new Error("请先解除当前播放列表映射，再重新绑定。");
    const existingResolution = getCollectionMappingResolution(context);
    const declaredTotalEpisodes = await getSubjectDeclaredTotalEpisodeCountForMapping(subjectId);
    if (!isCurrent()) return null;
    const coveringRule = existingResolution.rule || null;
    const editingExisting = coveringRule && Number(coveringRule.subjectId) === Number(subjectId);
    // Keep a confirmed range editable even if a new binding would now
    // apply to the entire archive. Direct bindings recheck under the lock.
    if (!isCollectionRangeMappingEligible(context, declaredTotalEpisodes)
      && !(declaredTotalEpisodes > 0 && (context.seasonKey !== 'default' || editingExisting))) return null;
    if (existingResolution.ambiguous) throw new Error("当前分P命中多条合集规则，请先删除冲突规则");
    const inspectEpisodeZero = context.groupStart === 0 || existingResolution.rule?.sourceStart === 0;
    const episodeInfo = await getSubjectMainEpisodeInfoForMapping(subjectId, inspectEpisodeZero);
    if (!isCurrent()) return null;
    const availableEpisodeCount = Number(episodeInfo && episodeInfo.episodeCount);
    const episodeCount = Number(declaredTotalEpisodes);
    if (!Number.isFinite(availableEpisodeCount) || availableEpisodeCount < episodeCount) {
      throw new Error("无法读取该 Bangumi 条目的正片话数，未创建合集映射");
    }
    const siblingRules = getCollectionMappingRules(context.bvid)
      .filter((rule) => rule.seasonKey === context.seasonKey)
      .filter((rule) => !coveringRule || rule.id !== coveringRule.id)
      .sort((left, right) => left.sourceStart - right.sourceStart);
    const priorForStart = siblingRules.filter((rule) => rule.sourceEnd < context.episodeNo).at(-1) || null;
    const adjacentPrior = priorForStart && context.episodeNo <= priorForStart.sourceEnd + 1;
    let suggestion: BindingStart | null = null;
    let seasonRanges: BindingStart["seasonRanges"];
    if (!coveringRule) {
      const recognizedTitle = context.seasonKey === "default" ? state.aiTitles?.keyword() : undefined;
      const allowWholeSeason = context.seasonKey === "default" && !siblingRules.length
        && !context.sourceEpisodes?.some(row => state.bindings?.[`bili:${context.bvid}:p${row.partNo}`]);
      suggestion = await inferCollectionRangeBindingStart(context, subjectId, { isCurrent, recognizedTitle, allowWholeSeason });
      if (!isCurrent()) return null;
      if (suggestion?.seasonRanges) {
        const selected = suggestion.seasonRanges.find(row => row.subjectId === subjectId);
        // A refreshed subject or episode count can invalidate the first read.
        if (!selected || selected.sourceEnd - selected.sourceStart + 1 !== episodeCount
          || availableEpisodeCount !== episodeCount) suggestion = null;
        else {
          if (allowWholeSeason) seasonRanges = suggestion.seasonRanges;
          if (selected.sourceStart !== suggestion.sourceStart) suggestion = null;
        }
      }
    }
    const sourceStart = coveringRule ? coveringRule.sourceStart
      : suggestion ? suggestion.sourceStart
        : adjacentPrior ? priorForStart.sourceEnd + 1 : context.episodeNo;
    const priorRule = siblingRules.filter((rule) => rule.sourceEnd < sourceStart).at(-1) || null;
    const continuesPriorSubject = priorRule && priorRule.sourceEnd + 1 === sourceStart
      && Number(priorRule.subjectId) === Number(subjectId) && priorRule.targetStart != null;
    const targetStart = editingExisting && coveringRule.targetStart != null ? Number(coveringRule.targetStart)
      : continuesPriorSubject ? Number(priorRule.targetStart) + sourceStart - Number(priorRule.sourceStart) : 1;
    const targetEpisodeZero = editingExisting ? coveringRule.targetEpisodeZero === true
      : continuesPriorSubject ? priorRule.targetEpisodeZero === true : episodeInfo.hasEpisodeZero === true;
    const startConfirmed = Boolean(coveringRule || suggestion || adjacentPrior);
    const proposal: RangeProposal = {
      context,
      episodeCount,
      hasEpisodeZero: targetEpisodeZero,
      replacesRule: coveringRule,
      siblingRules,
      initialSourceStart: sourceStart,
      initialTargetStart: targetStart,
      extendToExpectedEnd: context.seasonKey !== 'default',
      startConfirmed,
      seasonRanges,
      reason: coveringRule ? '沿用已保存的起点；可在下方修改。'
        : suggestion ? suggestion.reason
          : adjacentPrior ? '已按相邻的已保存范围预填起点。'
            : '当前信息不足以确定起点，请选择本条目第一集对应的分P。',
      rule: {
        bvid: context.bvid,
        id: context.seasonKey + ':' + sourceStart,
        seasonKey: context.seasonKey,
        sourceStart,
        sourceEnd: sourceStart,
        targetStart,
        subjectId: Number(subjectId),
        targetEpisodeZero,
        segmentCount: context.segmentCount,
        autoProgress: !editingExisting || coveringRule.targetStart == null || coveringRule.autoProgress !== false,
      },
    };
    // Missing/deleted first fragments must not prevent opening the manual editor.
    // No range can be saved until the user selects a currently available first P.
    if (!getCollectionBindingStartOptions(context).some((option) => option.sourceStart === sourceStart)) {
      return { ...proposal, startConfirmed: false, reason: '建议起点的首个分P不在当前列表中，请重新选择本条目第一集对应的分P。' };
    }
    try {
      const revised = reviseCollectionRangeBindingProposal(proposal, sourceStart);
      revised.startConfirmed = startConfirmed;
      return revised;
    } catch (error) {
      // A saved start can exclude the playing P when rebinding to a shorter
      // subject. Keep the replacement target but require a new valid start.
      if (!(error instanceof Error) || error.name !== "Error") throw error;
      return { ...proposal, startConfirmed: false, reason: error.message };
    }
  }

  async function buildLongVideoRangeGroupBindingProposal(subjectId: number): Promise<GroupProposal | null> {
    const context = getCurrentLongVideoRangeGroupContext();
    const safeSubjectId = Number(subjectId);
    if (!context || !Number.isFinite(safeSubjectId) || safeSubjectId <= 0) return null;
    const bindings = readJsonValue(STORAGE.bindings, {}) as Record<string, number>;
    const existingSubjectId = Number(bindings && bindings[context.key]) || null;
    if (existingSubjectId && existingSubjectId !== safeSubjectId) return null;
    let declaredTotalEpisodes = 0;
    try {
      declaredTotalEpisodes = await getSubjectDeclaredTotalEpisodeCountForMapping(safeSubjectId);
    } catch (_) {
      return null;
    }
    const coveredEpisodeCount = Number(context.groupEnd) - Number(context.groupStart) + 1;
    if (
      !Number.isInteger(declaredTotalEpisodes)
      || declaredTotalEpisodes <= 0
      || !Number.isInteger(coveredEpisodeCount)
      || coveredEpisodeCount < declaredTotalEpisodes
    ) return null;
    let episodeCount = 0;
    try {
      episodeCount = await getSubjectMainEpisodeCountForMapping(safeSubjectId);
    } catch (_) {
      return null;
    }
    if (!Number.isFinite(episodeCount) || episodeCount < Math.max(context.groupEnd, declaredTotalEpisodes)) return null;
    return {
      ...context,
      subjectId: safeSubjectId,
      episodeCount,
      declaredTotalEpisodes,
      alreadyBound: existingSubjectId === safeSubjectId,
    };
  }

  async function getSubjectMainEpisodeCountForMapping(subjectId: number): Promise<number> {
    const safeSubjectId = Number(subjectId);
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0) {
      throw new Error("无法读取该 Bangumi 条目的正片话数");
    }
    // Prefer already-loaded type=0 main episodes for the current subject.
    if (Number(state.subjectId) === safeSubjectId) {
      const localCount = getNormalEpisodes().length;
      if (localCount > 0) return localCount;
    }
    // Never trust search-result eps/total_episodes; they are often stale or include specials.
    const response = await bgmRequest(`/v0/episodes?subject_id=${safeSubjectId}&type=0&limit=1&offset=0`) as Partial<BgmPage<Episode>> | null;
    if (Array.isArray(response?.data) && response.data.some(row => row?.subject_id !== undefined && row.subject_id !== safeSubjectId)) {
      throw new Error("Bangumi 正片话数对应的条目 ID 异常，请稍后重新绑定。");
    }
    if (isEpisodePage(response, false, safeSubjectId, true) && response.data.length === 1
      && (response.offset == null || response.offset === 0) && response.total != null && response.total > 0) {
      return response.total;
    }
    // This request intentionally uses limit=1, so data.length is not a total.
    throw new Error("无法读取该 Bangumi 条目的正片话数");
  }

  async function getSubjectDeclaredTotalEpisodeCountForMapping(subjectId: number): Promise<number> {
    const safeSubjectId = Number(subjectId);
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0) return 0;
    let subject = state.subject && Number(state.subject.id) === safeSubjectId ? state.subject : null;
    if (!subject || getDeclaredTotalEpisodeCount(subject) == null) {
      subject = await bgmRequest(`/v0/subjects/${safeSubjectId}`) as InferenceSubject;
      if (subject?.id !== safeSubjectId) throw new Error("Bangumi 条目 ID 异常，已取消绑定。");
    }
    const total = getDeclaredTotalEpisodeCount(subject);
    if (total == null && Object.prototype.hasOwnProperty.call(subject, "total_episodes")) {
      throw new Error("Bangumi 条目总集数格式异常，请稍后重新绑定。");
    }
    // A full subject response without this field is authoritative unfinished
    // evidence. Persist zero so an ordinary ongoing collection can reload its
    // normal whole-BV binding without ever becoming range-eligible.
    await rememberBindingSubject(total == null ? { ...subject, total_episodes: 0 } : subject);
    return total == null ? 0 : total;
  }

  async function getSubjectMainEpisodeInfoForMapping(subjectId: number, inspectEpisodeZero = false): Promise<EpisodeInfo> {
    const safeSubjectId = Number(subjectId);
    const isZero = (episode: Episode) => episode?.sort === 0
      || (typeof episode?.sort === "string" && episode.sort.trim() !== "" && Number(episode.sort) === 0);
    const localEpisodes = Number(state.subjectId) === safeSubjectId ? getNormalEpisodes() : [];
    if (localEpisodes.length) {
      return {
        episodeCount: localEpisodes.length,
        hasEpisodeZero: localEpisodes.some(isZero),
      };
    }
    if (!inspectEpisodeZero) {
      return {
        episodeCount: await getSubjectMainEpisodeCountForMapping(safeSubjectId),
        hasEpisodeZero: false,
      };
    }
    const response = await bgmRequestPagedData(`/v0/episodes?subject_id=${safeSubjectId}&type=0`, { pageSize: 200 });
    const episodes = Array.isArray(response && response.data) ? response.data : [];
    const total = Number(response && response.total);
    const episodeCount = Number.isFinite(total) && total > 0 ? Math.round(total) : episodes.length;
    if (!Number.isFinite(episodeCount) || episodeCount <= 0) {
      throw new Error("无法读取该 Bangumi 条目的正片话数");
    }
    return {
      episodeCount,
      hasEpisodeZero: episodes.some(isZero),
    };
  }

  function formatCompleteSeasonPrompt(ranges: NonNullable<BindingStart["seasonRanges"]>, context: CollectionPart): string {
    const first = ranges[0].name;
    const prefix = first.slice(0, first.lastIndexOf(" ") + 1);
    const shared = prefix && ranges.every(row => row.name.startsWith(prefix) && row.name.length > prefix.length)
      ? prefix : "";
    const rows = ranges.map(row => {
      const name = row.name.slice(shared.length);
      const count = row.sourceEnd - row.sourceStart + 1;
      const current = context.partNo >= row.sourceStart && context.partNo <= row.sourceEnd
        ? ` · 当前第 ${context.partNo - row.sourceStart + 1} 话` : "";
      return `P${row.sourceStart}–P${row.sourceEnd}　${name}（${count} 话）${current}`;
    });
    return [`${shared ? shared.trim() + " · " : ""}全 ${context.partCount} 话`, ...rows].join("\n");
  }

  function formatCollectionRangeBindingPrompt(proposal: RangeProposal, subjectId: number): string {
    const subject = resolveLongVideoBindingSubject(subjectId);
    const subjectName = subject ? displaySubjectName(subject) : 'Bangumi subject ' + subjectId;
    const replaceNote = proposal.replacesRule
      ? '\n保存将替换已有映射「' + formatCollectionSourceRange(proposal.replacesRule) + '」。' : '';
    const splitNote = proposal.rule.segmentCount > 1
      ? '\n当前集按 ' + proposal.rule.segmentCount + ' 段核对，全部分段看完后才自动标记。' : '';
    return '绑定到“' + subjectName + '”\n\n' + (proposal.reason || '请核对首集与当前播放集的对应关系。') + splitNote + replaceNote;
  }

  function formatLongVideoRangeGroupBindingPrompt(proposal: GroupProposal, subjectId: number): string {
    const subject = resolveLongVideoBindingSubject(subjectId);
    const subjectName = subject ? displaySubjectName(subject) : `Bangumi subject ${subjectId}`;
    return `第${proposal.seasonNo}季第 ${proposal.groupStart}–${proposal.groupEnd} 集分布在连续 ${proposal.partCount} 个长视频分 P 中。\n\n“${subjectName}”有 ${proposal.episodeCount} 集正片。绑定整组后，各分 P 仍单独保存首集起点和自动识别设置。`;
  }

  function formatCollectionSourceRange(rule: Pick<MappingRule, "seasonKey" | "sourceStart" | "sourceEnd" | "partTitles">): string {
    if (rule.seasonKey === "playlist" && rule.partTitles) {
      const last = rule.sourceStart + rule.partTitles.length - 1;
      return last === rule.sourceStart ? `P${last}` : `P${rule.sourceStart}–P${last}`;
    }
    const season = rule.seasonKey === "default" ? "未标季" : `第${String(rule.seasonKey).replace(/^season:/, "")}季`;
    return `${season} 第${rule.sourceStart}-${rule.sourceEnd}集`;
  }

  function formatCollectionTargetEpisodeLabel(targetNo: number | null, rule: MappingRule | MappingDraft): string {
    const ordinal = Number(targetNo);
    if (!Number.isFinite(ordinal) || ordinal <= 0) return "Bangumi 未知集数";
    return rule && rule.targetEpisodeZero
      ? `Bangumi EP${formatEpisodeSort(ordinal - 1)}`
      : `Bangumi 第 ${formatEpisodeSort(ordinal)} 集`;
  }

  function formatCollectionTargetRange(rule: MappingRule | MappingDraft): string {
    const targetStart = Number(rule && rule.targetStart);
    const targetEnd = targetStart + Number(rule && rule.sourceEnd) - Number(rule && rule.sourceStart);
    if (rule && rule.targetEpisodeZero) {
      return `Bangumi EP${formatEpisodeSort(targetStart - 1)}-EP${formatEpisodeSort(targetEnd - 1)}`;
    }
    return `Bangumi 第${formatEpisodeSort(targetStart)}-${formatEpisodeSort(targetEnd)}集`;
  }

  function isCurrentCollectionPartAutoMarkEligible(longVideoGuess?: LongVideoGuess | null, isSegmentCurrent?: AutoWatchMapping["isSegmentCurrent"]): boolean {
    const collectionContext = getCurrentCollectionPartContext();
    if (isSegmentCurrent && !isSegmentCurrent(collectionContext)) return false;
    if (collectionContext && isCurrentOrdinaryEpisodeCollection(collectionContext)) return true;
    const layout = getCurrentCollectionLayoutContext();
    if (layout && layout.currentKind === "unmapped") return false;
    if (layout && layout.currentKind === "long-range") {
      // Hybrid long-range parts must not auto-mark as a single episode unless
      // long-video mode is on and the current guess is safe.
      if (getLongVideoEpisodeModeDecision() !== true) return false;
      const guess = longVideoGuess === undefined ? state.longVideoEpisodeGuess : longVideoGuess;
      if (!guess || !guess.active || !guess.episode || !guess.autoMarkSafe) return false;
      return true;
    }
    const context = collectionContext;
    if (!context) return !layout;
    const resolution = getCollectionMappingResolution(context);
    if (resolution.ambiguous) return false;
    const rule = resolution.rule;
    if (!rule?.autoProgress || (state.subjectId && state.subjectId !== rule.subjectId)) return false;
    const target = getCollectionMappedEpisodeNo(context, rule);
    // The live rows can change before the panel has recognized their new
    // ordinal. Never pair the updated mapping with a stale episode label.
    if (rule.seasonKey === "playlist") {
      if (target == null || state.currentEpisodeNumberSource !== "ordinal" || state.currentEpisodeNo !== target) return false;
      const episodes = getNormalEpisodes();
      if (!isPlaylistTargetCurrent(rule, episodes)) return false;
      // A saved long-video preference can outlive a previous binding.
      const guess = longVideoGuess === undefined ? state.longVideoEpisodeGuess : longVideoGuess;
      return !guess?.active || (!!guess.episode && guess.episode.id === episodes[target - 1].id);
    }
    return target != null && (state.currentEpisodeNo == null
      || (state.currentEpisodeNumberSource === "ordinal" && state.currentEpisodeNo === target));
  }

  async function clearCollectionSegmentProgressForRule(bvid: string, ruleId: string, subjectId: number, run?: Platform["withBindingsLock"]): Promise<void> {
    const safeBvid = String(bvid || "").toUpperCase();
    const safeRuleId = String(ruleId || "");
    if (!safeBvid || !safeRuleId || !Number.isSafeInteger(subjectId) || subjectId <= 0) return;
    await updateStoredCollectionSegmentProgress((progress) => {
      let changed = false;
      for (const key of Object.keys(progress)) {
        const parts = String(key).split("|");
        if (parts[0] === safeBvid && parts[1] === safeRuleId && parts[2] === String(subjectId)) {
          delete progress[key];
          changed = true;
        }
      }
      return changed;
    }, undefined, run);
  }

  async function clearCollectionSegmentProgressForSubject(
    subjectId: number, accountId: number, isCurrent: () => boolean, canCommit?: () => Promise<boolean>,
    run?: Platform["withBindingsLock"], snapshot?: unknown,
    options?: { removedAt?: number; createdAt?: number },
  ): Promise<boolean> {
    if (!Number.isSafeInteger(subjectId) || subjectId <= 0 || !Number.isSafeInteger(accountId) || accountId <= 0) return false;
    const { removedAt, createdAt } = options ?? {};
    const time = createdAt ?? removedAt;
    if (time !== undefined && (!Number.isSafeInteger(time) || time <= 0 || time > Date.now())) return false;
    const marker = `created|${subjectId}|${accountId}`;
    const prior = snapshot === undefined ? null : normalizeCollectionSegmentProgress(snapshot);
    let changed = false;
    await updateStoredCollectionSegmentProgress((progress) => {
      if (!isCurrent()) return false;
      // Creation and retirement share the same storage lock as fragment
      // appends. A late cleanup must never erase the replacement's parts.
      const existing = progress[marker]?.updatedAt;
      if (time !== undefined && existing > time) return false;
      if (createdAt !== undefined && existing !== createdAt) {
        progress[marker] = { completed: [], updatedAt: createdAt };
        const markers = Object.keys(progress).filter(key => key.startsWith("created|"));
        if (markers.length > 32) {
          const oldest = markers.reduce((a, b) => progress[a].updatedAt <= progress[b].updatedAt ? a : b);
          delete progress[oldest];
        }
        changed = true;
      } else if (removedAt !== undefined && existing) {
        delete progress[marker];
        changed = true;
      }
      for (const key of Object.keys(progress)) {
        const parts = key.split("|");
        if (parts.length !== 5 || parts[2] !== String(subjectId) || parts[4] !== String(accountId)) continue;
        const live = progress[key];
        if (live.collectionCreatedAt && time !== undefined && (live.collectionCreatedAt > time || live.collectionCreatedAt === createdAt)) continue;
        if (prior) {
          const old = prior[key];
          if (!old || old.collectionCreatedAt !== live.collectionCreatedAt) continue;
          // A split player appends fragments to the existing set. Keep
          // only the additions, otherwise an old P1 can still finish a
          // cleared episode when the next player samples P2 again.
          if (!old.completed.every(part => live.completed.includes(part))) continue;
          if (live.completed.length > old.completed.length) {
            live.completed = live.completed.filter(part => !old.completed.includes(part));
            changed = true;
            continue;
          }
          // A replacement set with the same contents is a newer watch.
          if (old.updatedAt !== live.updatedAt) continue;
        }
        delete progress[key];
        changed = true;
      }
      return changed;
    }, canCommit, run);
    return changed;
  }

  function getCollectionSegmentProgressKey(context: CollectionPart | null, rule: MappingRule | null): string {
    // Legacy records have no owner. Only combine fragments for a verified account.
    if (!context || !rule || state.accountId == null || !Number.isSafeInteger(state.accountId) || state.accountId <= 0) return "";
    const targetEpisodeNo = getCollectionMappedEpisodeNo(context, rule);
    if (targetEpisodeNo == null) return "";
    return [
      String(context.bvid || "").toUpperCase(),
      String(rule.id || ""),
      Number(rule.subjectId),
      Number(targetEpisodeNo),
      state.accountId,
    ].join("|");
  }

  function getCollectionSegmentCount(context: CollectionPart, rule: MappingRule): number {
    // Until the following P loads, the visible fragments cannot disprove
    // a higher count saved with this range.
    if (context.pendingSplit) return Math.max(context.segmentCount, Number(rule.segmentCount) || 1);
    // Live lists may contain shorter episodes than the one used for binding.
    // A plain episode or an isolated seasonless ".1" can genuinely be whole.
    if (context.segmentCount > 1) return context.segmentCount;
    if (context.segmentCount === 1 && (context.fragmentCount === 1
      || (context.seasonKey === "default" && !context.explicitFragment))) return 1;
    return Math.max(1, Number(context.fragmentCount) || 1, Number(rule.segmentCount) || 1);
  }

  function isAutoWatchDirectBindingCurrent(
    bindings: Record<string, number>,
    context = getCurrentCollectionPartContext(),
    subjectId = state.subjectId,
  ): boolean {
    if (state.aiTitles?.isNonMain?.(bindings)) return false;
    const part = context && getCollectionPartDirectBindingSubjectId(context, bindings);
    return subjectId != null && (part ?? getCurrentDirectBindingSubjectId(bindings)) === subjectId;
  }

  async function recordCurrentCollectionSegmentProgressIfNeeded(
    canRecord?: () => boolean,
    operation?: AutoWatchMapping,
    options: { fragmentsOnly?: boolean; onBindingChange?: () => void } = {},
  ): Promise<boolean> {
    const context = getCurrentCollectionPartContext();
    // Incomplete fragments can become ready when another tab records a
    // different part. A changed binding or a cleared completion is final.
    const recheck = (check: () => Promise<boolean>) => (authorize?: () => Promise<void>) =>
      withBindingsLock(async () => {
        if (!await check()) return false;
        if (authorize) await authorize();
        return true;
      });
    const guard = (read: () => Promise<boolean>) => {
      const check = async () => {
        if (await read() && await isAutoWatchPageAllowed()) return true;
        options.onBindingChange?.();
        return false;
      };
      // Retries must never recreate a fragment that has already been cleared.
      if (operation) operation.revalidateBinding = recheck(check);
      return check;
    };
    // Wait behind any initial title migration. Only read the current direct
    // binding here so a watch cannot recreate an alias removed by another tab.
    const stillBound = async () => {
      const bindings = normalizeBindings(await readJsonValueFresh(STORAGE.bindings, {}));
      return isAutoWatchDirectBindingCurrent(bindings, context) && isAutoWatchLongVideoContextCurrent();
    };
    if (!context) {
      if (options.fragmentsOnly) return false;
      const layout = getCurrentCollectionLayoutContext();
      if (layout && layout.currentKind !== "long-range") return false;
      return withBindingsLock(guard(async () => {
        // A playlist confirmed elsewhere can replace a direct BV binding
        // without changing its stored subject ID. Recheck on retries too.
        if (getBvIdFromUrl()) {
          const latest = normalizeCollectionMappings(await readJsonValueFresh(STORAGE.collectionMappings, {}));
          if (getCurrentCollectionLayoutContext(latest)?.currentKind !== layout?.currentKind) return false;
        }
        return stillBound();
      }));
    }
    // Invalid numbering cannot contribute watched fragments: after an uploader
    // repairs the labels, old indexes could otherwise stand for different parts.
    const initialSequenceValid = context.fragmentSequenceValid;
    if (initialSequenceValid === false) return false;
    const rule = getCollectionMappingRule(context);
    if (!rule && !isCurrentOrdinaryEpisodeCollection(context)) return false;
    if (rule && !rule.autoProgress) return false;
    // A different tab can change the mapping without navigating this player.
    // Check it under the binding lock before using either a whole or split P.
    const stillMapped = guard(async () => {
      const latest = normalizeCollectionMappings(await readJsonValueFresh(STORAGE.collectionMappings, {}));
      const { rule: stored, ambiguous } = getCollectionMappingResolution(context, latest);
      // A whole-archive binding loses precedence when a new range covers this P.
      if (!rule) return !stored && !ambiguous && stillBound();
      // A pure extension preserves the identity of every earlier episode.
      return !!stored && stored.sourceEnd >= rule.sourceEnd
        && sameCollectionMappingRule({ ...rule, sourceEnd: stored.sourceEnd }, stored);
    });
    const segmentCount = rule ? getCollectionSegmentCount(context, rule) : 1;
    if (!rule || (segmentCount <= 1 && context.fragmentCount <= 1)) return !options.fragmentsOnly && withBindingsLock(stillMapped);
    const fragmentIndex = Math.max(1, Number(context.fragmentIndex) || 1);
    const key = getCollectionSegmentProgressKey(context, rule);
    // A partial watch never reaches the authenticated PATCH guard. Confirm
    // its session under the binding lock, even before a token event arrives.
    // Persist only the account ID so a renewed token can resume prior parts.
    const { token, accountVersion, accountId } = state;
    const sameSession = () => state.token === token && state.accountVersion === accountVersion && state.accountId === accountId;
    const stillOwned = async () => {
      if (!await stillMapped()) return false;
      if (token && await readValueFresh(STORAGE.token, "") === token && sameSession()) return true;
      options.onBindingChange?.();
      return false;
    };
    const observedAt = Date.now();
    const fragment = key + "|" + fragmentIndex;
    const alreadyRecorded = () => state.autoWatchRecordedFragment === fragment;
    const matchingSegmentCount = (live: CollectionPart | null) => {
      if (!live || live.fragmentSequenceValid === false || live.bvid !== context.bvid || live.seasonKey !== context.seasonKey
        || live.episodeNo !== context.episodeNo || live.partNo !== context.partNo || live.fragmentIndex !== context.fragmentIndex) return 0;
      const currentRule = getCollectionMappingRule(live);
      if (!currentRule?.autoProgress || getCollectionSegmentProgressKey(live, currentRule) !== key) return 0;
      const count = getCollectionSegmentCount(live, currentRule);
      // A provisional minimum can fall when the next episode loads.
      // Never shrink it just because an existing fragment disappeared.
      if (count < segmentCount) {
        const next = live.partNo - fragmentIndex + count + 1;
        const following = live.sourceEpisodes.find(row => row.partNo >= next);
        if (!context.pendingSplit || live.pendingSplit || count < fragmentIndex
          || context.sourceEpisodes.some(row => row.episodeNo === context.episodeNo && row.partNo >= next)
          || !following || following.episodeNo <= live.episodeNo || following.fragmentIndex !== 1) return 0;
        // The same-season list omits extras. Only cross a gap when every
        // intervening title identifies an extra, never a loading placeholder.
        if (following.partNo > next) {
          const rows = getCurrentCollectionLayoutContext()?.rows;
          if (!rows || rows.length < following.partNo) return 0;
          for (let index = next - 1; index < following.partNo - 1; index++) {
            const title = rows[index].title;
            if (!isNonMainEpisodeTitle(title) && !/^番外(?:篇)?$/.test(title)) return 0;
          }
        }
      }
      return count;
    };
    const currentSegment = () => {
      if (!sameSession() || (canRecord && !canRecord())) return null;
      const live = getCurrentCollectionPartContext();
      const count = matchingSegmentCount(live);
      // More rows can arrive while waiting for storage without changing
      // which fragment the player just finished.
      return live && count ? { live, count } : null;
    };
    // A saved count is a minimum while the next row is missing. Keep the
    // watched fragments, but require a confirmed end up to dispatch and retry.
    const confirmEnd = ({ live, count }: NonNullable<ReturnType<typeof currentSegment>>, snapshot?: string) => {
      if (live.pendingSplit) return false;
      if (operation) {
        if (snapshot) {
          operation.segmentProgressKey = key;
          operation.segmentProgressSnapshot = snapshot;
        }
        const confirmed = (part: CollectionPart | null) => sameSession() && !part?.pendingSplit && matchingSegmentCount(part) === count;
        operation.isSegmentCurrent = confirmed;
        // Another tab can reset progress or consume this split during
        // backoff without changing the mapping. Never replay the old mark
        // from the in-memory copy or recreate a fragment during verification.
        const stillComplete = async () => {
          if (!await stillOwned()) return false;
          const stored = await readJsonValueFresh(STORAGE.collectionSegmentProgress, {});
          if (JSON.stringify(normalizeCollectionSegmentProgress(stored)[key]) === snapshot) return true;
          options.onBindingChange?.();
          return false;
        };
        operation.revalidateBinding = recheck(async () => await (snapshot ? stillComplete : stillMapped)()
          && confirmed(getCurrentCollectionPartContext()));
      }
      return true;
    };
    // A lone ".1" may acquire a sibling while waiting for the binding lock.
    // If this crossing already earned a fragment, it still needs that record
    // even after a later row establishes that the episode ends here.
    if (segmentCount <= 1 && options.fragmentsOnly) return false;
    if (segmentCount <= 1 && !alreadyRecorded()) {
      if (!await withBindingsLock(stillMapped)) return false;
      const current = currentSegment();
      if (!current) return false;
      if (current.count === 1 && !alreadyRecorded()) return confirmEnd(current);
    }
    if (!key) return false;
    let completedPrefix: number | "whole" | undefined;
    let snapshot: string | undefined;
    await updateStoredCollectionSegmentProgress((progress) => {
      const current = currentSegment();
      if (!current) return false;
      const stored = progress[key];
      const local = state.collectionWrites?.get(`${accountVersion}:${rule.subjectId}`)?.collectionCreatedAt;
      const shared = progress[`created|${rule.subjectId}|${accountId}`]?.updatedAt;
      const created = Math.max(local || 0, shared || 0, stored?.collectionCreatedAt || 0);
      // Never let an older player add a queued crossing to a new record.
      // A fresh tab with no local POST learns the owner from storage.
      if (created > observedAt || (local && local < created)) {
        options.onBindingChange?.();
        return false;
      }
      // After the shared marker expires or is evicted, a fresh tab may
      // have started a new untagged set since this page's successful POST.
      const later = !shared && local && !stored?.collectionCreatedAt && stored?.updatedAt > local && stored.updatedAt <= Date.now();
      const previous = stored && (!created || stored.collectionCreatedAt === created || later) ? stored.completed : [];
      // An ended player is sampled every five seconds. If another tab
      // cleared this crossing, only fresh playback may contribute it again.
      if (alreadyRecorded() && !previous.includes(fragmentIndex)) return false;
      if (current.count === 1) {
        completedPrefix = alreadyRecorded() ? 1 : "whole";
        if (completedPrefix === 1) snapshot = JSON.stringify(progress[key]);
        return false;
      }
      const completed = Array.from(new Set(previous.concat(fragmentIndex))).sort((left, right) => left - right);
      const changed = completed.length !== previous.length;
      // Repeated samples reuse the original timestamp. The normalized
      // record identifies the exact set of fragments used by this watch.
      if (changed) progress[key] = { completed, updatedAt: Date.now(), ...(created ? { collectionCreatedAt: created } : {}) };
      snapshot = JSON.stringify(progress[key]);
      // The next row can also arrive during the asynchronous save.
      completedPrefix = 0;
      while (completedPrefix < current.count && completed.includes(completedPrefix + 1)) completedPrefix++;
      return changed;
    }, async () => {
      if (!await stillOwned()) return false;
      // A partial watch may never reach the PATCH guard. Under the same
      // lock as the append, consume a missed reset or verified deletion
      // before currentSegment checks the live observation again.
      return alreadyRecorded() || !state.catchUpEpisodeChange || await state.catchUpEpisodeChange() === true;
    });
    if (completedPrefix === undefined) return false;
    const current = currentSegment();
    if (!current) return false;
    // No fragment was persisted while the lone .1 looked complete.
    if (completedPrefix === "whole") return !options.fragmentsOnly && current.count === 1 && confirmEnd(current);
    state.autoWatchRecordedFragment = fragment;
    return completedPrefix >= current.count && confirmEnd(current, snapshot);
  }

  async function clearCurrentCollectionSegmentProgress(key: string | undefined, snapshot?: string): Promise<void> {
    // The player may have moved on by the time the PATCH is acknowledged.
    // Only a watch that used stored progress owns a fragment record.
    if (!key) return;
    await updateStoredCollectionSegmentProgress((progress) => {
      if (!Object.prototype.hasOwnProperty.call(progress, key)) return false;
      // A reset and a new watch can reuse this key while the PATCH is in flight.
      if (snapshot && JSON.stringify(progress[key]) !== snapshot) return false;
      delete progress[key];
      return true;
    });
  }
