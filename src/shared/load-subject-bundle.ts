import type { CollectionPatch, RelayScope } from "../types/collection";
import type { InferenceSubject } from "../types/inference";
import type { SubjectBundleRequest, SubjectBundleState } from "../types/transport";

export type { loadSubjectBundle, loadSubjectBundleFresh, loadSubjectBundlePreservingLocal };

declare const state: SubjectBundleState;
declare const subjectBundleRequests: Map<string, SubjectBundleRequest>;
declare const captureRouteContext: typeof import("./binding-store").captureRouteContext;
declare const isRouteContextCurrent: typeof import("./binding-store").isRouteContextCurrent;
declare const bgmRequest: typeof import("./relay").bgmRequest;
declare const bgmRequestPagedData: typeof import("./api").bgmRequestPagedData;
declare const isBgmApiRelayScopeActive: typeof import("./relay").isBgmApiRelayScopeActive;
declare const getCollectionReadPath: typeof import("./collection").getCollectionReadPath;
declare const rememberBindingSubject: typeof import("./video-page").rememberBindingSubject;
declare const refreshStandaloneEpisodeInference: typeof import("./inference").refreshStandaloneEpisodeInference;
declare const showError: typeof import("./relay").showError;
declare const createBgmApiRelayScope: typeof import("./relay").createBgmApiRelayScope;
declare const replaceBgmApiRelayScope: typeof import("./relay").replaceBgmApiRelayScope;
declare const finishBgmApiRelayScope: typeof import("./relay").finishBgmApiRelayScope;
declare const loadSubjectCharacters: typeof import("./subject-data").loadSubjectCharacters;
declare const mergePendingCollection: typeof import("./subject-data").mergePendingCollection;
declare const refreshSubjectInfoLinksInBackground: typeof import("./subject-data").refreshSubjectInfoLinksInBackground;
declare const checkAutoWatchProgress: typeof import("./auto-watch").checkAutoWatchProgress;

  async function loadSubjectBundle(relayScope: RelayScope | null = null): Promise<void> {
    state.subjectSearchOpen = false;
    if (!state.subjectId) {
      state.message = "还没有绑定 Bangumi 条目。";
      state.error = "";
      render();
      return;
    }
    const subjectId = Number(state.subjectId);
    const routeContext = captureRouteContext();
    const requestKey = `${subjectId}|${state.token || ""}|${routeContext.pageKey}|${routeContext.routeSeq}|${routeContext.href}`;
    const existing = subjectBundleRequests.get(requestKey);
    const collectionWriteCount = state.collectionWriteCount || 0;
    const collectionWriteVersion = state.collectionWriteVersion || 0;
    if (existing && existing.collectionRefreshContext === state.collectionRefreshContext
      && existing.collectionWriteCount === 0 && existing.collectionWriteVersion === collectionWriteVersion
      && isBgmApiRelayScopeActive(existing.relayScope)
      && (!relayScope || existing.relayScope.choice === relayScope.choice)) {
      existing.uiContext.searchSeq = subjectSearchSeq;
      return existing.promise;
    }
    const uiContext = { searchSeq: subjectSearchSeq };
    const scope = relayScope || createBgmApiRelayScope();
    if (existing) replaceBgmApiRelayScope(existing.relayScope, scope);
    const promise = loadSubjectBundleFresh(subjectId, state.token || "", routeContext, uiContext, scope)
      .finally(() => {
        if (subjectBundleRequests.get(requestKey)?.promise === promise) subjectBundleRequests.delete(requestKey);
      });
    subjectBundleRequests.set(requestKey, {
      promise, uiContext, relayScope: scope, collectionRefreshContext: state.collectionRefreshContext,
      collectionWriteCount, collectionWriteVersion,
    });
    return promise;
  }

  async function loadSubjectBundleFresh(subjectId: number, tokenSnapshot: string, routeContext = captureRouteContext(), uiContext = { searchSeq: subjectSearchSeq }, relayScope = createBgmApiRelayScope(), preserveLocal = false): Promise<void> {
    const reusableWriteVersion = state.collectionWriteCount ? null : (state.collectionWriteVersion || 0);
    const loading = "正在读取 Bangumi 数据...";
    if (!preserveLocal) {
      if (state.apiRelayRetryNotice?.mode === "subject") state.apiRelayRetryNotice = null;
      setBusy(loading);
    }
    let loadId = 0;
    const collectionRefreshContext = state.collectionRefreshContext;
    const isCurrentTarget = () => state.collectionRefreshContext === collectionRefreshContext
      && isRouteContextCurrent(routeContext) && Number(state.subjectId) === Number(subjectId) && String(state.token || "") === String(tokenSnapshot || "");
    const isCurrent = () => !relayScope.closed && isCurrentTarget();
    try {
      const collectionPath = tokenSnapshot ? await getCollectionReadPath(subjectId, tokenSnapshot, relayScope) : "";
      if (!isCurrent()) return;
      const total = tokenSnapshot ? (5 + (collectionPath ? 1 : 0)) : 3;
      if (!preserveLocal && uiContext.searchSeq === subjectSearchSeq) loadId = beginPanelLoad(total, loading);
      if (tokenSnapshot && loadId) advancePanelLoad("已确认账号与收藏路径", loadId);
      const trackProgress = <T> (promise: Promise<T>, label: string) => Promise.resolve(promise).then((value) => {
        if (loadId && isCurrent() && uiContext.searchSeq === subjectSearchSeq) advancePanelLoad(label, loadId);
        return value;
      });
      const [subject, episodes, charactersResult, collection, episodeCollections] = await Promise.all([
        trackProgress(bgmRequest(`/v0/subjects/${subjectId}`, { relayScope }) as Promise<InferenceSubject>, "已读取条目信息"),
        trackProgress(bgmRequestPagedData(`/v0/episodes?subject_id=${subjectId}&type=0`, { pageSize: 200, relayScope }), "已读取章节列表"),
        trackProgress(loadSubjectCharacters(subjectId, relayScope), "已读取角色信息"),
        collectionPath ? trackProgress(bgmRequest(collectionPath, { auth: true, authToken: tokenSnapshot, allow404: true, dedup: false, relayScope }) as Promise<CollectionPatch | null>, "已读取收藏状态") : Promise.resolve(null),
        tokenSnapshot ? trackProgress(bgmRequestPagedData(`/v0/users/-/collections/${subjectId}/episodes?episode_type=0`, { auth: true, authToken: tokenSnapshot, allow404: true, dedup: false, pageSize: 200, relayScope }), "已读取观看进度") : Promise.resolve(null),
      ]);
      if (!isCurrent()) return;
      await rememberBindingSubject(subject);
      if (!isCurrent()) return;
      state.subject = subject;
      state.subjectImageRelayBase = relayScope.imageRelayBase || "";
      state.subjectInfoLinks = {};
      state.subjectInfoWebRows = [];
      state.episodes = episodes.data || [];
      state.longVideoDetectionCache = null;
      state.longVideoDetectionKeyMemo = null;
      state.characters = charactersResult.characters;
      state.characterError = charactersResult.error;
      state.collection = mergePendingCollection(collection);
      state.episodeCollections = episodeCollections && episodeCollections.data ? episodeCollections.data : [];
      state.subjectBundleContext = reusableWriteVersion !== null && reusableWriteVersion === (state.collectionWriteVersion || 0)
        ? { subjectId, token: String(tokenSnapshot || ""), collectionRefreshContext } : null;
      // A newer search owns the panel status, even while this subject's shared
      // data request is still valid and should finish populating its details.
      if (!preserveLocal && uiContext.searchSeq === subjectSearchSeq) {
        state.message = state.token ? "已同步 Bangumi 数据。" : "未设置 Access Token，只能查看公开条目信息。";
        state.error = "";
        state.busy = false;
      }
      render();
      refreshSubjectInfoLinksInBackground(subjectId);
      refreshStandaloneEpisodeInference().catch(() => {});
      if (preserveLocal) checkAutoWatchProgress().catch((error) => {
        if (!state.busy && isCurrentTarget() && uiContext.searchSeq === subjectSearchSeq) showError(error);
      });
    } catch (error) {
      if (isCurrent() && uiContext.searchSeq === subjectSearchSeq) throw error;
    } finally {
      const interrupted = !preserveLocal && !relayScope.closed && state.collectionRefreshContext !== collectionRefreshContext
        && uiContext.searchSeq === subjectSearchSeq && state.message === loading && isRouteContextCurrent(routeContext)
        && Number(state.subjectId) === subjectId && String(state.token || "") === tokenSnapshot;
      finishBgmApiRelayScope(relayScope);
      if (loadId) finishPanelLoad(loadId);
      if (interrupted) {
        state.busy = false;
        state.message = "";
        render();
      }
    }
  }

  async function loadSubjectBundlePreservingLocal(_localCollection: CollectionPatch | null): Promise<void> {
    if (!state.subjectId) return;
    await loadSubjectBundleFresh(Number(state.subjectId), state.token || "", captureRouteContext(), { searchSeq: subjectSearchSeq }, createBgmApiRelayScope(), true);
  }
