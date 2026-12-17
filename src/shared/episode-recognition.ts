import type { Platform } from "../types/platform";
import type { CollectionState } from "../types/collection";
import type { EpisodeListState, LongVideoGuess } from "../types/episodes";
import type { MappingProposal, MappingRule, MappingTable } from "../types/mapping";
import type { AutoWatchSync } from "./auto-watch";

export type {
  isVideoCollectionSelectionAheadOfRoute,
  normalizeCollectionMappingRule,
  normalizeCollectionMappings,
  refreshEpisodeContextIfChanged,
};

declare const state: CollectionState & EpisodeListState & AutoWatchSync & {
  routeRefreshPending: boolean;
  rawTitle: string;
  subject: object | null;
  subjectSearchOpen: boolean;
  subjectImageRelayBase: string;
  subjectInfoLinks: Record<string, string>;
  subjectInfoWebRows: unknown[];
  characters: unknown[];
  characterError: string;
  previewSubject: object | null;
  previewImageRelayBase: string;
  previewCharacters: unknown[];
  previewCharacterError: string;
  previewCharacterKey: string;
  previewCharacterBusy: boolean;
  searchResults: unknown[];
  bindingGuardMessage: string;
  autoWatchFailures: Record<string, unknown>;
  longVideoEpisodeGuess: LongVideoGuess | null;
  longVideoEpisodeRenderKey: string;
  longVideoDetectionCache: object | null;
  longVideoDetectionKeyMemo: object | null;
  longVideoIdentifyDismissedKey: string;
};
declare const MAX_COLLECTION_SEGMENTS: number;
declare const episodeContextRefreshSeq: number;
declare let routeRefreshSeq: number;
declare function getPageTitle(): string;
declare const refreshStandaloneEpisodeInference: typeof import("./inference").refreshStandaloneEpisodeInference;
declare const isCurrentVideoAutoProgressDisabled: typeof import("./long-video").isCurrentVideoAutoProgressDisabled;
declare function render(preserveFocus?: boolean): void;
declare const getLongVideoEpisodeModeDecision: typeof import("./long-video").getLongVideoEpisodeModeDecision;
declare const detectCurrentEpisodeNo: typeof import("./titles").detectCurrentEpisodeNo;
declare const getCurrentCollectionLayoutContext: typeof import("./collection-layout").getCurrentCollectionLayoutContext;
declare function getBvIdFromUrl(): string;
declare const isActiveVideoPartNode: typeof import("./parts").isActiveVideoPartNode;
declare const getCurrentPartNoFromUrl: typeof import("./episodes").getCurrentPartNoFromUrl;
declare function getCurrentBinding(): number | null;
declare function clearLongVideoBindingPrompt(): void;
declare function finishPanelLoad(): void;
declare function removeSubjectInfoPanel(): void;
declare function removeCharacterStrip(): void;
declare const refreshCurrentEpisodeRecognitionState: typeof import("./long-video").refreshCurrentEpisodeRecognitionState;
declare function shouldRenderFullPanel(): boolean;
declare const loadSubjectBundle: Platform["loadSubjectBundle"];
declare const showError: typeof import("./relay").showError;

  function refreshEpisodeContextIfChanged(seq: number) {
    if (state.routeRefreshPending || seq !== episodeContextRefreshSeq) return;
    // A collection click can select the next BV or P in the sidebar more than a
    // second before Bilibili changes the URL. The old page must not adopt that
    // half-updated selection and invalidate its loaded subject bundle.
    if (isVideoCollectionSelectionAheadOfRoute()) return;
    const rawTitle = getPageTitle();
    refreshCurrentBindingIfChanged();
    refreshStandaloneEpisodeInference().catch(() => {});
    if (isCurrentVideoAutoProgressDisabled()) {
      if (state.currentEpisodeNo !== null) {
        state.rawTitle = rawTitle;
        state.currentEpisodeNo = null;
        render(true);
      }
      return;
    }
    if (getLongVideoEpisodeModeDecision() === true || (state.longVideoEpisodeGuess && state.longVideoEpisodeGuess.active)) return;
    const previousNumberSource = state.currentEpisodeNumberSource;
    const nextEpisodeNo = detectCurrentEpisodeNo(rawTitle);
    const safeNextEpisodeNo = Number(nextEpisodeNo);
    if (nextEpisodeNo == null || !Number.isFinite(safeNextEpisodeNo) || safeNextEpisodeNo < 0) {
      const layout = getCurrentCollectionLayoutContext();
      if (
        state.currentEpisodeNo != null
        && layout
        && (layout.currentKind === "unmapped" || layout.currentKind === "long-range")
      ) {
        state.rawTitle = rawTitle;
        state.currentEpisodeNo = null;
        render(true);
      }
      return;
    }
    if (state.currentEpisodeNo != null && Number(state.currentEpisodeNo) === safeNextEpisodeNo
      && previousNumberSource === state.currentEpisodeNumberSource) return;
    state.rawTitle = rawTitle;
    state.currentEpisodeNo = safeNextEpisodeNo;
    render(true);
  }

  function isVideoCollectionSelectionAheadOfRoute() {
    const routeBvid = String(getBvIdFromUrl() || "").toUpperCase();
    if (!routeBvid || !document || typeof document.querySelectorAll !== "function") return false;
    const selectedItems = Array.from(document.querySelectorAll(
      ".video-pod__list .video-pod__item[data-key] .simple-base-item.active:is(.head, .normal)"
    )).map((node) => node.closest(".video-pod__item[data-key]")).filter((item): item is Element => Boolean(item));
    const selectedBvids = new Set(selectedItems.map((item) => String(item.getAttribute("data-key") || "").toUpperCase())
      .filter((value) => /^BV[\w]+$/i.test(value)));
    if (selectedBvids.size !== 1) return false;
    if (!selectedBvids.has(routeBvid)) return true;
    const selectedItem = selectedItems.find((item) => String(item.getAttribute("data-key") || "").toUpperCase() === routeBvid);
    const parts = selectedItem && Array.from(selectedItem.querySelectorAll(".page-list .page-item")) || [];
    const activeParts = parts.map((node, index) => isActiveVideoPartNode(node) ? index + 1 : 0).filter(Boolean);
    return activeParts.length === 1 && activeParts[0] !== (getCurrentPartNoFromUrl() || 1);
  }

  function refreshCurrentBindingIfChanged() {
    const nextSubjectId = Number(getCurrentBinding()) || null;
    const currentSubjectId = Number(state.subjectId) || null;
    if (nextSubjectId === currentSubjectId) return false;
    // The multi-P list can appear after the panel has already read a legacy
    // whole-BV binding. Invalidate that early load once the real layout settles.
    routeRefreshSeq += 1;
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
    state.collection = null;
    state.episodes = [];
    state.episodeCollections = [];
    state.searchResults = [];
    state.busy = false;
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
    removeSubjectInfoPanel();
    removeCharacterStrip();
    refreshCurrentEpisodeRecognitionState();
    render();
    if (nextSubjectId && shouldRenderFullPanel()) loadSubjectBundle().catch(showError);
    return true;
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
    const replacementFields: (keyof MappingRule)[] = ["id", "seasonKey", "sourceStart", "sourceEnd", "targetStart", "subjectId", "targetEpisodeZero", "segmentCount", "autoProgress"];
    const sameRule = (left: MappingRule, right: MappingRule) => replacementFields.every((key) => {
      if (key === "id" || key === "seasonKey") return String(left[key] || "") === String(right[key] || "");
      if (key === "targetEpisodeZero") return (left[key] === true) === (right[key] === true);
      if (key === "autoProgress") return (left[key] !== false) === (right[key] !== false);
      return left[key] == null || right[key] == null ? left[key] == null && right[key] == null : Number(left[key]) === Number(right[key]);
    });
    if (replaced && !existing.some((item) => sameRule(item, replaced))) {
      throw new Error("已有合集映射已被修改或删除，请重新确认范围");
    }
    for (const item of existing) {
      const overlaps = item.seasonKey === rule.seasonKey
        && Number(item.sourceStart) <= Number(rule.sourceEnd)
        && Number(item.sourceEnd) >= Number(rule.sourceStart);
      if (!overlaps && String(item.id || "") !== String(rule.id || "")) continue;
      if (replaced && sameRule(item, replaced)) continue;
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
    for (const [rawBvid, rawRules] of Object.entries(source)) {
      const bvid = String(rawBvid || "").toUpperCase();
      if (!/^BV[\w]+$/i.test(bvid) || !Array.isArray(rawRules)) continue;
      const rules = rawRules.map(normalizeCollectionMappingRule).filter((item) => item !== null);
      if (rules.length) result[bvid] = rules;
    }
    return result;
  }

  function normalizeCollectionMappingRule(value: unknown): MappingRule | null {
    const rule = value && typeof value === "object" ? value as Record<string, unknown> : {};
    const seasonKey = String(rule.seasonKey || "").trim();
    const sourceStart = Number(rule.sourceStart);
    const sourceEnd = Number(rule.sourceEnd);
    const targetStart = rule.targetStart == null ? null : Number(rule.targetStart);
    const subjectId = Number(rule.subjectId);
    if (!seasonKey || !Number.isFinite(sourceStart) || !Number.isFinite(sourceEnd) || sourceEnd < sourceStart) return null;
    if (!Number.isFinite(subjectId) || subjectId <= 0) return null;
    if (targetStart != null && (!Number.isFinite(targetStart) || targetStart <= 0)) return null;
    return {
      id: String(rule.id || `${seasonKey}:${sourceStart}-${sourceEnd}`),
      seasonKey,
      sourceStart,
      sourceEnd,
      targetStart,
      subjectId,
      targetEpisodeZero: rule.targetEpisodeZero === true,
      segmentCount: Math.max(1, Math.min(MAX_COLLECTION_SEGMENTS, Math.round(Number(rule.segmentCount) || 1))),
      autoProgress: rule.autoProgress !== false && targetStart != null,
      createdAt: Number(rule.createdAt) || Date.now(),
    };
  }
