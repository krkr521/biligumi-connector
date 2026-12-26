import type { Platform } from "../types/platform";
import type { ConnectorState } from "../types/initial-state";
import type { MappingProposal, MappingRule, MappingTable } from "../types/mapping";

export type {
  isVideoCollectionSelectionAheadOfRoute,
  normalizeCollectionMappingRule,
  normalizeCollectionMappings,
  sameCollectionMappingRule,
  refreshEpisodeContextIfChanged,
};

declare const state: ConnectorState;
declare const resetAutoWatchObservationState: typeof import("./skip-controls").resetAutoWatchObservationState;
declare const removeBgmApiRelayPrompt: typeof import("./relay").removeBgmApiRelayPrompt;
declare const refreshStandaloneEpisodeInference: typeof import("./inference").refreshStandaloneEpisodeInference;
declare const isCurrentVideoAutoProgressDisabled: typeof import("./long-video").isCurrentVideoAutoProgressDisabled;
declare const getCurrentVideoProgressKey: typeof import("./long-video").getCurrentVideoProgressKey;
declare const getLongVideoEpisodeModeDecision: typeof import("./long-video").getLongVideoEpisodeModeDecision;
declare const detectCurrentEpisodeNo: typeof import("./titles").detectCurrentEpisodeNo;
declare const resolveCurrentPageTitle: typeof import("./titles").resolveCurrentPageTitle;
declare const normalizeTitleText: typeof import("./titles").normalizeTitleText;
declare const getCurrentRouteSelectionKey: typeof import("./api").getCurrentRouteSelectionKey;
declare const getCurrentCollectionLayoutContext: typeof import("./collection-layout").getCurrentCollectionLayoutContext;
declare const getCurrentCollectionPartContext: typeof import("./collection-layout").getCurrentCollectionPartContext;
declare const isCurrentOrdinaryEpisodeCollection: typeof import("./collection-layout").isCurrentOrdinaryEpisodeCollection;
declare const getCollectionMappingRule: typeof import("./collection-layout").getCollectionMappingRule;
declare const isActiveVideoPartNode: typeof import("./parts").isActiveVideoPartNode;
declare const getVideoPartListNodes: typeof import("./parts").getVideoPartListNodes;
declare const getCurrentVideoPartContext: typeof import("./parts").getCurrentVideoPartContext;
declare const getCurrentPartNoFromUrl: typeof import("./episodes").getCurrentPartNoFromUrl;
declare const refreshCurrentEpisodeRecognitionState: typeof import("./long-video").refreshCurrentEpisodeRecognitionState;
declare const loadSubjectBundle: Platform["loadSubjectBundle"];
declare const showError: typeof import("./relay").showError;

  function refreshEpisodeContextIfChanged(seq: number, previousPartKey = state.currentEpisodePartKey) {
    if (state.routeRefreshPending || seq !== episodeContextRefreshSeq) return;
    // A collection click can select the next BV or P in the sidebar more than a
    // second before Bilibili changes the URL. The old page must not adopt that
    // half-updated selection and invalidate its loaded subject bundle.
    if (isVideoCollectionSelectionAheadOfRoute()) return;
    if (state.waitingForOwnerCard) {
      state.resumeOwnerCard?.();
      if (!state.waitingForOwnerCard) return;
    }
    if (state.deferBindingRefresh?.(() => refreshEpisodeContextIfChanged(seq, previousPartKey))) return;
    const rawTitle = getPageTitle();
    refreshCurrentBindingIfChanged();
    // The official series title can settle without a new episode or binding.
    if (!state.subjectId && state.characterStripEnabled) ensureOfficialCharacterStripPreview();
    refreshStandaloneEpisodeInference().catch(() => {});
    const previousEpisode = state.observedSeasonEpisodeKey;
    const disabled = isCurrentVideoAutoProgressDisabled({ observeSeasonEpisode: true });
    if (previousEpisode !== state.observedSeasonEpisodeKey) resetAutoWatchObservationState();
    if (disabled) {
      // A conflicting item and a confirmed paused EP both have no highlight,
      // but only the latter can enable the resume button.
      if (state.currentEpisodeNo !== null || (state.waitingForProgressKey && getCurrentVideoProgressKey())) {
        state.rawTitle = rawTitle;
        state.currentEpisodeNo = null;
        render(true);
      }
      return;
    }
    if (getLongVideoEpisodeModeDecision() === true || (state.longVideoEpisodeGuess && state.longVideoEpisodeGuess.active)) return;
    const previousNumberSource = state.currentEpisodeNumberSource;
    const previousOrdinal = state.officialEpisodeOrdinal;
    const officialOrdinal = previousNumberSource === "ordinal" && /^\/bangumi\/play\/ep\d+$/i.test(state.routeSelectionKey);
    const nextEpisodeNo = detectCurrentEpisodeNo(rawTitle);
    const safeNextEpisodeNo = Number(nextEpisodeNo);
    if (nextEpisodeNo == null || !Number.isFinite(safeNextEpisodeNo) || safeNextEpisodeNo < 0) {
      if (state.currentEpisodeNo == null) return;
      const layout = getCurrentCollectionLayoutContext();
      const part = layout?.currentKind === "episode" ? getCurrentCollectionPartContext() : null;
      // The official episode list can briefly disappear while the subtitle
      // stays visible. A season's page key is shared by many different EPs.
      const invalidated = officialOrdinal && previousOrdinal?.section && !state.officialEpisodeOrdinal;
      const keepEpisode = officialOrdinal
        ? state.routeSelectionKey === getCurrentRouteSelectionKey()
          && (!rawTitle.trim() || (normalizeTitleText(rawTitle) === normalizeTitleText(state.rawTitle) && !isOfficialBangumiExtraTitle(rawTitle)))
        // A blank heading alone is transient. A menu that now names an
        // extra or loses the selected P also invalidates the old episode.
        : !rawTitle.trim() && previousEpisode === state.observedSeasonEpisodeKey
          && (!previousPartKey || previousPartKey === state.currentEpisodePartKey);
      if (invalidated || !keepEpisode || layout?.currentKind === "unmapped" || layout?.currentKind === "long-range"
        || (part && !isCurrentOrdinaryEpisodeCollection(part) && !getCollectionMappingRule(part))) {
        state.rawTitle = rawTitle;
        state.currentEpisodeNo = null;
        render(true);
      }
      return;
    }
    if (state.currentEpisodeNo != null && Number(state.currentEpisodeNo) === safeNextEpisodeNo
      && previousNumberSource === state.currentEpisodeNumberSource) {
      // The subtitle may arrive after the ordinal. Remember it while both
      // pieces of evidence still refer to the same official EP.
      if (officialOrdinal && state.routeSelectionKey === getCurrentRouteSelectionKey()
        && rawTitle !== state.rawTitle && rawTitle.trim() && !isOfficialBangumiExtraTitle(rawTitle)) {
        state.rawTitle = rawTitle;
        state.pageTitle = resolveCurrentPageTitle(rawTitle);
      }
      return;
    }
    state.rawTitle = rawTitle;
    if (state.currentEpisodeNumberSource === "ordinal" && /^\/bangumi\/play\/ep\d+$/i.test(state.routeSelectionKey)) {
      state.pageTitle = resolveCurrentPageTitle(rawTitle);
    }
    state.currentEpisodeNo = safeNextEpisodeNo;
    render(true);
  }

  function isVideoCollectionSelectionAheadOfRoute({ requireArchive = false } = {}) {
    const routeBvid = String(getBvIdFromUrl() || "").toUpperCase();
    // A mixed page snapshot can settle after the player starts. Defer
    // automatic recognition and progress, without blocking manual controls.
    if (requireArchive && getPageInitialState().archiveConflict && (!routeBvid || !getCurrentVideoPartContext()?.title)) return true;
    if (!routeBvid || !document || typeof document.querySelectorAll !== "function") return false;
    const selectedItems = Array.from(document.querySelectorAll(
      ".video-pod__list .video-pod__item[data-key] .simple-base-item.active:is(.head, .normal)"
    )).map((node) => node.closest(".video-pod__item[data-key]")).filter((item): item is Element => Boolean(item));
    const selectedBvids = new Set(selectedItems.map((item) => String(item.getAttribute("data-key") || "").toUpperCase())
      .filter((value) => /^BV[\w]+$/i.test(value)));
    if (selectedBvids.size > 1) return false;
    if (selectedBvids.size && !selectedBvids.has(routeBvid)) return true;
    const urlPart = getCurrentPartNoFromUrl();
    if (!selectedBvids.size && !urlPart) return false;
    // A collection can reverse the linked rows inside its active archive.
    // Compare the URL to the same BV-scoped P order used for recognition.
    const parts = getVideoPartListNodes();
    if (urlPart && parts.length && urlPart > parts.length) return true;
    const activeParts = parts.map((node, index) => isActiveVideoPartNode(node) ? index + 1 : 0).filter(Boolean);
    return activeParts.length > 0 && !activeParts.includes(urlPart || 1);
  }

  function resetSubjectSessionState(nextSubjectId: number | null): void {
    state.subjectId = nextSubjectId;
    state.subject = null;
    state.subjectSearchOpen = false;
    state.subjectImageRelayBase = "";
    state.subjectInfoLinks = {};
    state.subjectInfoWebRows = [];
    state.characters = [];
    state.characterError = "";
    state.previewSubject = null;
    state.previewImageRelayBase = "";
    state.previewCharacters = [];
    state.previewCharacterError = "";
    state.previewCharacterKey = "";
    state.previewCharacterBusy = false;
    state.previewCharacterFailedKey = "";
    state.subjectBundleContext = null;
    state.routeSubjectReuse = null;
    state.pendingCollection = null;
    state.ratingWrite = null;
    state.collectionEditContext = null;
    state.collectionRefreshContext = null;
    state.collectionDeleteConfirmContext = null;
    state.standaloneEpisodeInference = null;
    state.apiRelayRetryNotice = null;
    if (state.collectionEditorOpen) removeModal();
    state.collectionEditorOpen = false;
    state.collectionEditorContext = null;
    // A same-page binding can finish while settings still owns its confirmation.
    if (state.inlineConfirm && (!state.settingsOpen || state.inlineConfirm.context !== "settings")) settleInlineConfirm(false);
    if (state.apiRelayPrompt) removeBgmApiRelayPrompt();
    resetAutoWatchObservationState();
    state.collection = null;
    state.collectionStatusKnown = false;
    state.episodes = [];
    state.episodeCollections = [];
    state.searchResults = [];
    state.busy = false;
    state.busyOwner = null;
    state.error = "";
    state.message = state.bindingGuardMessage || "";
    state.autoEpisodeSyncing = false;
    state.autoEpisodeSyncLastKey = "";
    state.autoWatchFailures = {};
    state.longVideoEpisodeGuess = null;
    state.longVideoEpisodeRenderKey = "";
    state.longVideoDetectionCache = null;
    state.longVideoDetectionKeyMemo = null;
    clearLongVideoBindingPrompt();
    state.longVideoIdentifyDismissedKey = "";
    finishPanelLoad();
  }

  function refreshCurrentBindingIfChanged() {
    let migrate: (() => void) | undefined;
    const nextSubjectId = Number(getCurrentBinding(run => { migrate = run; })) || null;
    const currentSubjectId = Number(state.subjectId) || null;
    // The multi-P list can appear after the panel has already read a legacy
    // whole-BV binding. Invalidate that early load once the real layout settles.
    const changed = nextSubjectId !== currentSubjectId;
    if (changed) routeRefreshSeq += 1;
    // A late title may first resolve on the last refresh. Its migration
    // must capture this session before it waits for the binding lock.
    migrate?.();
    if (!changed) return false;
    resetSubjectSessionState(nextSubjectId);
    removeSubjectInfoPanel();
    removeCharacterStrip();
    refreshCurrentEpisodeRecognitionState();
    render();
    if (nextSubjectId && shouldRenderFullPanel()) loadSubjectBundle().catch(showError);
    return true;
  }

  function sameCollectionMappingRule(left: MappingRule, right: MappingRule): boolean {
    if (left.seasonKey === "playlist" && (JSON.stringify(left.partTitles) !== JSON.stringify(right.partTitles)
      || JSON.stringify(left.targetEpisodeIds) !== JSON.stringify(right.targetEpisodeIds))) return false;
    const fields: (keyof MappingRule)[] = ["id", "seasonKey", "sourceStart", "sourceEnd", "targetStart", "subjectId", "targetEpisodeZero", "segmentCount", "autoProgress"];
    return fields.every((key) => {
      if (key === "id" || key === "seasonKey") return String(left[key] || "") === String(right[key] || "");
      if (key === "targetEpisodeZero") return (left[key] === true) === (right[key] === true);
      if (key === "autoProgress") return (left[key] !== false) === (right[key] !== false);
      return left[key] == null || right[key] == null ? left[key] == null && right[key] == null : Number(left[key]) === Number(right[key]);
    });
  }

  function validateCollectionRangeBindingWrite(mappings: MappingTable, proposal: MappingProposal, bindings: Record<string, number> = {}) {
    const rule = proposal && proposal.rule;
    const context: Partial<MappingProposal["context"]> = proposal && proposal.context || {};
    const bvid = String(rule && rule.bvid || context.bvid || "").toUpperCase();
    if (!rule || !/^BV[\w]+$/i.test(bvid)
      || !Number.isInteger(Number(rule.sourceStart)) || Number(rule.sourceStart) < 0
      || !Number.isInteger(Number(rule.sourceEnd)) || Number(rule.sourceEnd) < Number(rule.sourceStart)
      || !Number.isInteger(Number(rule.subjectId)) || Number(rule.subjectId) <= 0) {
      throw new Error("合集映射范围无效，请重新选择首集");
    }
    const existing = mappings && Array.isArray(mappings[bvid]) ? mappings[bvid] : [];
    const replaced = proposal.replacesRule || null;
    const playlist = rule.seasonKey === "playlist";
    // An ordinary season mapping can reserve future episodes. Its interval
    // cannot be compared with physical P positions, even if it fits today.
    if (existing.some(item => (item.seasonKey === "playlist") !== playlist)) {
      throw new Error("该视频已有其他类型的合集映射，请先解除冲突绑定。");
    }
    if (playlist) {
      const normalized = normalizeCollectionMappingRule(rule);
      if (!normalized?.partTitles || replaced) throw new Error("播放列表映射无效或已变化，请重新确认。");
      const first = normalized.sourceStart;
      const after = first + normalized.partTitles.length;
      for (const item of existing) {
        if (!item.partTitles || item.id === normalized.id
          || (item.sourceStart < after && first < item.sourceStart + item.partTitles.length)) {
          throw new Error("该播放列表范围已有其他映射，请先解除冲突绑定。");
        }
      }
      for (let p = first; p < after; p++) {
        if (bindings[`bili:${bvid}:p${p}`]) throw new Error(`P${p} 已单独绑定，请先解除该分P绑定。`);
      }
      return true;
    }
    if (replaced && !existing.some((item) => sameCollectionMappingRule(item, replaced))) {
      throw new Error("已有合集映射已被修改或删除，请重新确认范围");
    }
    for (const item of existing) {
      const overlaps = item.seasonKey === rule.seasonKey
        && Number(item.sourceStart) <= Number(rule.sourceEnd)
        && Number(item.sourceEnd) >= Number(rule.sourceStart);
      if (!overlaps && String(item.id || "") !== String(rule.id || "")) continue;
      if (replaced && sameCollectionMappingRule(item, replaced)) continue;
      throw new Error("该范围已有其他合集映射，请重新选择首集或先解除冲突绑定");
    }
    const rows = Array.isArray(context.sourceEpisodes) ? context.sourceEpisodes : [];
    for (const row of rows) {
      const episodeNo = Number(row && row.episodeNo);
      const partNo = Number(row && row.partNo);
      if (!Number.isInteger(episodeNo) || episodeNo < Number(rule.sourceStart) || episodeNo > Number(rule.sourceEnd)
        || !Number.isInteger(partNo) || partNo <= 0) continue;
      const isolatedSubjectId = Number(bindings && bindings[`bili:${bvid}:p${partNo}`]);
      if (isolatedSubjectId && isolatedSubjectId !== Number(rule.subjectId)) {
        throw new Error(`P${partNo} 已单独绑定其他 Bangumi 条目，请先解除该分P绑定`);
      }
    }
    return true;
  }

  function normalizeCollectionMappings(value: unknown): MappingTable {
    const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    const result: MappingTable = {};
    const seen = new Set<string>();
    for (const [rawBvid, rawRules] of Object.entries(source)) {
      const bvid = String(rawBvid || "").toUpperCase();
      if (!/^BV[\w]+$/i.test(bvid)) continue;
      if (seen.has(bvid)) {
        delete result[bvid];
        continue;
      }
      seen.add(bvid);
      if (!Array.isArray(rawRules)) continue;
      const rules = rawRules.map(normalizeCollectionMappingRule).filter((item) => item !== null);
      if (rules.length) result[bvid] = rules;
    }
    return result;
  }

  function normalizeCollectionMappingRule(value: unknown): MappingRule | null {
    const rule = value && typeof value === "object" ? value as Record<string, unknown> : {};
    const seasonKey = typeof rule.seasonKey === "string" ? rule.seasonKey.trim() : "";
    // A malformed flag (for example the string "false") must not opt a
    // mapping into automatic progress. Older records can omit the flags.
    if ((rule.id !== undefined && typeof rule.id !== "string")
      || (rule.autoProgress !== undefined && typeof rule.autoProgress !== "boolean")
      || (rule.targetEpisodeZero !== undefined && typeof rule.targetEpisodeZero !== "boolean")) return null;
    // Old records may contain decimal digit strings. Blank fields must never
    // become an explicit episode zero via Number(null) or Number("").
    const integer = (field: unknown) => {
      const numeric = typeof field === "string" && /^\d+$/.test(field.trim()) ? Number(field) : field;
      return typeof numeric === "number" && Number.isSafeInteger(numeric) ? numeric : NaN;
    };
    const sourceStart = integer(rule.sourceStart);
    const sourceEnd = integer(rule.sourceEnd);
    const targetStart = rule.targetStart == null ? null : integer(rule.targetStart);
    const subjectId = integer(rule.subjectId);
    const segmentCount = rule.segmentCount === undefined ? 1 : integer(rule.segmentCount);
    if (!seasonKey || !(sourceStart >= 0 && sourceEnd >= sourceStart && subjectId > 0)) return null;
    if (targetStart != null && !(targetStart > 0)) return null;
    if (!(segmentCount > 0 && segmentCount <= MAX_COLLECTION_SEGMENTS)) return null;
    let partTitles: string[] | undefined;
    let targetEpisodeIds: number[] | undefined;
    if (seasonKey === "playlist") {
      const titles = rule.partTitles;
      if (!Array.isArray(titles) || !titles.length || titles.length > 200 || sourceStart < 1
        || sourceStart + titles.length - 1 > 10000 || titles.length !== (sourceEnd - sourceStart + 1) * segmentCount
        || targetStart == null || targetStart + sourceEnd - sourceStart > 10000) return null;
      partTitles = [...titles];
      if (partTitles.some(title => typeof title !== "string" || !title.trim() || title.length > 512)) return null;
      if (rule.targetEpisodeIds !== undefined) {
        const ids = rule.targetEpisodeIds;
        if (!Array.isArray(ids) || ids.length !== sourceEnd - sourceStart + 1) return null;
        targetEpisodeIds = [...ids];
        if (targetEpisodeIds.some(id => !Number.isSafeInteger(id) || id <= 0)
          || new Set(targetEpisodeIds).size !== targetEpisodeIds.length) return null;
      }
    }
    return {
      id: String(rule.id || `${seasonKey}:${sourceStart}-${sourceEnd}`),
      seasonKey,
      ...(partTitles ? { partTitles } : {}),
      ...(targetEpisodeIds ? { targetEpisodeIds } : {}),
      sourceStart,
      sourceEnd,
      targetStart,
      subjectId,
      targetEpisodeZero: rule.targetEpisodeZero === true,
      segmentCount,
      autoProgress: partTitles ? rule.autoProgress === true : rule.autoProgress !== false && targetStart != null,
      createdAt: Number(rule.createdAt) || Date.now(),
    };
  }
