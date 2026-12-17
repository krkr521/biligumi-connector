import type { RelayScope } from "../types/collection";
import type { InferenceSubject } from "../types/inference";
import type { MappingTable } from "../types/mapping";
import type {
  BindingMode, BindingPrompt, BindingRequestState, IsCurrentRequest, PageContext,
  BindingKeys, Bindings, BindingStore, BindingSubjects, SegmentRecords, Update, UpdateMappings,
} from "../types/storage";

export type {
  bindSubjectFromDirectInput, requestBindSubject, applyLongVideoAutoAccept,
  isCurrentPageContext, withBindingsLock, updateStoredBindings, updateStoredBindingSubjects,
  updateStoredCollectionMappings, updateStoredCollectionSegmentProgress,
};

declare const state: BindingRequestState & BindingStore;
declare const STORAGE: BindingKeys;
declare const BINDINGS_LOCK_NAME: string;
declare let bindingsUpdateQueue: Promise<unknown>;
declare let routeRefreshSeq: number;
declare const normalizeCollectionMappings: typeof import("../shared/episode-recognition").normalizeCollectionMappings;
declare const normalizeCollectionSegmentProgress: typeof import("../shared/collection-layout").normalizeCollectionSegmentProgress;
declare const readJsonValueFresh: typeof import("./read-json-value-fresh").readJsonValueFresh;
declare const writeJsonValue: typeof import("../shared/episodes").writeJsonValue;
declare let subjectBindRequestSeq: number;
declare let subjectSearchSeq: number;
declare const LONG_VIDEO_BIND_WAIT_TIMEOUT_MS: number;
declare function setBusy(message: string): void;
declare function render(): void;
declare const bgmRequest: typeof import("../shared/relay").bgmRequest;
declare const rememberBindingSubject: typeof import("../shared/video-page").rememberBindingSubject;
declare const displaySubjectName: typeof import("../shared/episodes").displaySubjectName;
declare const getLongVideoBindReadinessForSubject: typeof import("../shared/long-video").getLongVideoBindReadinessForSubject;
declare const setLongVideoEpisodeModeDecision: typeof import("../shared/long-video").setLongVideoEpisodeModeDecision;
declare const getActiveVideoElement: typeof import("../shared/auto-watch").getActiveVideoElement;
declare const refreshLongVideoEpisodeGuess: typeof import("../shared/timeline").refreshLongVideoEpisodeGuess;
declare const checkAutoWatchProgress: typeof import("../shared/auto-watch").checkAutoWatchProgress;
declare const showError: typeof import("../shared/relay").showError;
declare function showLongVideoBindingPrompt(subjectId: number, context: PageContext, options: BindingPrompt): void;
declare function beginLongVideoBindingWait(subjectId: number, context: PageContext, options: { isCurrentRequest: IsCurrentRequest }): void;
declare function bindSubject(subjectId: number, context: PageContext, isCurrentRequest: IsCurrentRequest): Promise<void>;

  function isCurrentPageContext(context: PageContext | null | undefined): context is PageContext {
    return Boolean(
      context
      && context.pageKey === state.pageKey
      && context.routeSeq === routeRefreshSeq
    );
  }

  function withBindingsLock<T>(callback: () => Promise<T>): Promise<T> {
    if (navigator.locks && typeof navigator.locks.request === "function") {
      return Promise.resolve(navigator.locks.request(BINDINGS_LOCK_NAME, { mode: "exclusive" }, callback));
    }
    const run = bindingsUpdateQueue.catch(() => {}).then(callback);
    bindingsUpdateQueue = run.catch(() => {});
    return run;
  }

  function updateStoredBindings(mutator: Update<Bindings>): Promise<Bindings> {
    return withBindingsLock(async () => {
      const stored = await readJsonValueFresh(STORAGE.bindings, {});
      const bindings: Bindings = stored && typeof stored === "object" && !Array.isArray(stored) ? { ...stored } : {};
      const changed = mutator(bindings) !== false;
      if (changed) writeJsonValue(STORAGE.bindings, bindings);
      state.bindings = bindings;
      return bindings;
    });
  }

  function updateStoredBindingSubjects(mutator: Update<BindingSubjects>): Promise<BindingSubjects> {
    return withBindingsLock(async () => {
      const stored = await readJsonValueFresh(STORAGE.bindingSubjects, {});
      const subjects: BindingSubjects = stored && typeof stored === "object" && !Array.isArray(stored) ? { ...stored } : {};
      const changed = mutator(subjects) !== false;
      if (changed) writeJsonValue(STORAGE.bindingSubjects, subjects);
      state.bindingSubjects = subjects;
      return subjects;
    });
  }

  function updateStoredCollectionMappings(mutator: UpdateMappings): Promise<MappingTable> {
    return withBindingsLock(async () => {
      const mappings = normalizeCollectionMappings(await readJsonValueFresh(STORAGE.collectionMappings, {}));
      const bindings = await readJsonValueFresh(STORAGE.bindings, {}) as Bindings;
      const changed = mutator(mappings, bindings) !== false;
      if (changed) writeJsonValue(STORAGE.collectionMappings, mappings);
      state.collectionMappings = mappings;
      return mappings;
    });
  }

  function updateStoredCollectionSegmentProgress(mutator: Update<SegmentRecords>): Promise<SegmentRecords> {
    return withBindingsLock(async () => {
      const stored = await readJsonValueFresh(STORAGE.collectionSegmentProgress, {});
      const progress = normalizeCollectionSegmentProgress(stored);
      const normalizedChanged = JSON.stringify(progress) !== JSON.stringify(stored);
      const changed = mutator(progress) !== false;
      if (changed || normalizedChanged) writeJsonValue(STORAGE.collectionSegmentProgress, progress);
      state.collectionSegmentProgress = progress;
      return progress;
    });
  }

  async function bindSubjectFromDirectInput(subjectId: number, isCurrentRequest: IsCurrentRequest = () => true, relayScope: RelayScope | null = null): Promise<void> {
    const origin = { pageKey: state.pageKey, routeSeq: routeRefreshSeq };
    setBusy(`正在读取 Bangumi 条目 ${subjectId}...`);
    let subject: InferenceSubject;
    try {
      subject = await bgmRequest(`/v0/subjects/${subjectId}`, { relayMode: "search", relayKeyword: String(subjectId), relayScope }) as InferenceSubject;
    } catch (error) {
      if (!isCurrentPageContext(origin) || !isCurrentRequest()) return;
      throw error;
    }
    if (!isCurrentPageContext(origin) || !isCurrentRequest()) return;
    await rememberBindingSubject(subject);
    if (!isCurrentPageContext(origin) || !isCurrentRequest()) return;
    state.searchResults = [subject];
    state.message = `已读取 Bangumi 条目，正在准备绑定：${displaySubjectName(subject)}`;
    state.error = "";
    await requestBindSubject(subjectId, origin, isCurrentRequest);
  }

  async function requestBindSubject(subjectId: number, context: PageContext = { pageKey: state.pageKey, routeSeq: routeRefreshSeq }, isCurrentRequest: IsCurrentRequest = () => true): Promise<void> {
    const callerIsCurrent = isCurrentRequest;
    const bindRequestSeq = ++subjectBindRequestSeq;
    const searchSeq = subjectSearchSeq;
    const tokenSnapshot = state.token;
    isCurrentRequest = () => callerIsCurrent() && bindRequestSeq === subjectBindRequestSeq
      && searchSeq === subjectSearchSeq && tokenSnapshot === state.token;
    const reportError = (error: unknown): void => {
      if (isCurrentPageContext(context) && isCurrentRequest()) throw error;
    };
    const safeSubjectId = Number(subjectId);
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0 || !isCurrentPageContext(context) || !isCurrentRequest()) return;
    const readiness = await getLongVideoBindReadinessForSubject(safeSubjectId, getActiveVideoElement(), {
      classificationTimeoutMs: LONG_VIDEO_BIND_WAIT_TIMEOUT_MS,
    }).catch(reportError);
    if (!isCurrentPageContext(context) || !isCurrentRequest()) return;
    if (!readiness) return;
    if (readiness.action === "prompt") {
      showLongVideoBindingPrompt(safeSubjectId, context, {
        phase: "prompt",
        durationSeconds: readiness.durationSeconds,
        isCurrentRequest,
      });
      return;
    }
    if (readiness.action === "wait") {
      beginLongVideoBindingWait(safeSubjectId, context, { isCurrentRequest });
      return;
    }
    if (readiness.action === "auto") {
      await setLongVideoEpisodeModeDecision(true).catch(reportError);
      if (!isCurrentPageContext(context) || !isCurrentRequest()) return;
      await bindSubject(safeSubjectId, context, isCurrentRequest).catch(reportError);
      return;
    }
    await bindSubject(safeSubjectId, context, isCurrentRequest).catch(reportError);
  }

  async function applyLongVideoAutoAccept(subjectId: number, routeContext: PageContext, mode: BindingMode = "bind", isCurrentRequest: IsCurrentRequest = () => true): Promise<void> {
    const isCurrent = () => isCurrentPageContext(routeContext) && isCurrentRequest()
      && (mode !== "identify" || Number(state.subjectId) === Number(subjectId));
    const reportError = (error: unknown): void => {
      if (isCurrent()) throw error;
    };
    if (!isCurrent()) return;
    await setLongVideoEpisodeModeDecision(true).catch(reportError);
    if (!isCurrent()) return;
    if (mode === "identify") {
      if (Number(state.subjectId) !== Number(subjectId)) return;
      state.message = "已自动识别为多集长视频。";
      state.error = "";
      render();
      refreshLongVideoEpisodeGuess(getActiveVideoElement());
      checkAutoWatchProgress().catch(showError);
      return;
    }
    if (!isCurrentPageContext(routeContext)) return;
    await bindSubject(Number(subjectId), routeContext, isCurrentRequest).catch(reportError);
  }
