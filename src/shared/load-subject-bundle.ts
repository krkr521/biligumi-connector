import type { CollectionPatch, RelayScope } from "../types/collection";
import type { InferenceSubject } from "../types/inference";
import type { SubjectBundleRequest, SubjectBundleState } from "../types/transport";

export type { loadSubjectBundle, loadSubjectBundleFresh, loadSubjectBundlePreservingLocal };

declare const state: SubjectBundleState & Pick<import("../types/collection").CollectionState, "accountId">
  & Pick<import("../types/transport").EditorState, "collectionEditorContext">
  & Pick<import("./auto-watch").AutoWatchSync, "autoEpisodeSyncing">;
declare const resetAutoWatchObservationState: typeof import("./skip-controls").resetAutoWatchObservationState;
declare const readJsonValueFresh: typeof import("./episodes").readJsonValueFresh;
declare const normalizeCollectionSegmentProgress: typeof import("./collection-layout").normalizeCollectionSegmentProgress;
declare const subjectBundleRequests: Map<string, SubjectBundleRequest>;
declare const captureRouteContext: typeof import("./binding-store").captureRouteContext;
declare const isRouteContextCurrent: typeof import("./binding-store").isRouteContextCurrent;
declare const bgmRequest: typeof import("./relay").bgmRequest;
declare const bgmRequestPagedData: typeof import("./api").bgmRequestPagedData;
declare const parseCollectionResponse: typeof import("./api").parseCollectionResponse;
declare const getCollectionWriteState: typeof import("./api").getCollectionWriteState;
declare const acknowledgeEpisodeWrites: typeof import("./deletion").acknowledgeEpisodeWrites;
declare const getPendingEpisodeProgress: typeof import("./deletion").getPendingEpisodeProgress;
declare const needsEpisodeProgressRecheck: typeof import("./deletion").needsEpisodeProgressRecheck;
declare const readEpisodeWriteResult: typeof import("./deletion").readEpisodeWriteResult;
declare const reconcileEpisodeProgress: typeof import("./deletion").reconcileEpisodeProgress;
declare const isBgmApiRelayScopeActive: typeof import("./relay").isBgmApiRelayScopeActive;
declare const getCollectionReadPath: typeof import("./collection").getCollectionReadPath;
declare const rememberBindingSubject: typeof import("./video-page").rememberBindingSubject;
declare const getCurrentDirectBindingSubjectId: typeof import("./collection-layout").getCurrentDirectBindingSubjectId;
declare const getCollectionPartDirectBindingSubjectId: typeof import("./collection-layout").getCollectionPartDirectBindingSubjectId;
declare const getCollectionMappingRule: typeof import("./collection-layout").getCollectionMappingRule;
declare const refreshStandaloneEpisodeInference: typeof import("./inference").refreshStandaloneEpisodeInference;
declare const showError: typeof import("./relay").showError;
declare const createBgmApiRelayScope: typeof import("./relay").createBgmApiRelayScope;
declare const replaceBgmApiRelayScope: typeof import("./relay").replaceBgmApiRelayScope;
declare const finishBgmApiRelayScope: typeof import("./relay").finishBgmApiRelayScope;
declare const loadSubjectCharacters: typeof import("./subject-data").loadSubjectCharacters;
declare const mergePendingCollection: typeof import("./subject-data").mergePendingCollection;
declare const refreshSubjectInfoLinksInBackground: typeof import("./subject-data").refreshSubjectInfoLinksInBackground;
declare const checkAutoWatchProgress: typeof import("./auto-watch").checkAutoWatchProgress;

  async function loadSubjectBundle(relayScope: RelayScope | null = null, confirmedEpisodes?: ReadonlyMap<number, 0 | 2>, cleanupError = "", manual = false): Promise<void> {
    const deleting = state.collectionEditContext;
    if (deleting?.deleting && deleting.subjectId === Number(state.subjectId) && deleting.accountVersion === state.accountVersion) return;
    state.subjectSearchOpen = false;
    if (!state.subjectId) {
      state.message = "还没有绑定 Bangumi 条目。";
      state.error = "";
      render();
      return;
    }
    const subjectId = Number(state.subjectId);
    const routeContext = captureRouteContext();
    const firstRead = !state.collection && !state.collectionStatusKnown;
    // Retire a carried edit before choosing its refresh owner. For an
    // empty panel, consume older removals only once identity is known.
    const catchUpAfterIdentity = (firstRead || (manual && !state.collection))
      && !state.pendingCollection && !state.ratingWrite && !state.collectionRefreshContext?.progressRefresh;
    if (!catchUpAfterIdentity && (manual || firstRead) && state.token && state.catchUpEpisodeChange) {
      const account = state.accountVersion;
      await state.catchUpEpisodeChange();
      if (account !== state.accountVersion || subjectId !== state.subjectId || !isRouteContextCurrent(routeContext)) return;
    }
    const requestKey = `${state.accountVersion}|${subjectId}|${state.token || ""}|${routeContext.pageKey}|${routeContext.routeSeq}|${routeContext.href}`;
    const existing = subjectBundleRequests.get(requestKey);
    const automatic = state.apiRelayAutoFallbackEnabled;
    const writes = getCollectionWriteState(subjectId);
    const collectionWriteVersion = writes.count ? null : writes.version;
    const refreshing = manual && !state.ratingWrite ? state.pendingCollection : null;
    // A delayed progress refresh must neither replace nor serve a manual GET.
    if (existing && confirmedEpisodes && existing.collectionRefreshContext === state.collectionRefreshContext) return;
    if (existing && !existing.uiContext.confirmedEpisodes && existing.automatic === automatic && existing.collectionRefreshContext === state.collectionRefreshContext
      && (!refreshing || existing.uiContext.refreshing === refreshing)
      && collectionWriteVersion !== null && existing.collectionWriteVersion === collectionWriteVersion
      && isBgmApiRelayScopeActive(existing.relayScope)
      && (relayScope ? existing.relayScope.choice === relayScope.choice
        : !existing.relayScope.choice || existing.relayScope.choice === "official")) {
      // A second direct-ID lookup has its own loading status, but subscribes
      // to the same request. Let that request finish the new lookup's status.
      if (existing.uiContext.searchSeq !== subjectSearchSeq && state.busy && !state.busyOwner) {
        setBusy("正在读取 Bangumi 数据...", existing.relayScope);
      }
      existing.uiContext.searchSeq = subjectSearchSeq;
      return existing.promise;
    }
    // The scheduled GET can confirm the PATCH, never a failed local cleanup.
    // A retry before the timer fires may already have cleared the warning.
    const uiContext = { searchSeq: subjectSearchSeq, confirmedEpisodes, refreshing, catchUpAfterIdentity, cleanupError: state.error === cleanupError ? cleanupError : "" };
    const scope = relayScope || createBgmApiRelayScope();
    if (existing) {
      // A change in consent invalidates even the reservations for pending GETs.
      if (existing.automatic !== automatic) finishBgmApiRelayScope(existing.relayScope);
      else replaceBgmApiRelayScope(existing.relayScope, scope);
    }
    const promise = loadSubjectBundleFresh(subjectId, state.token || "", routeContext, uiContext, scope, !!uiContext.cleanupError)
      .finally(() => {
        if (subjectBundleRequests.get(requestKey)?.promise === promise) subjectBundleRequests.delete(requestKey);
      });
    subjectBundleRequests.set(requestKey, {
      promise, uiContext, relayScope: scope, collectionRefreshContext: state.collectionRefreshContext,
      collectionWriteVersion, automatic,
    });
    return promise;
  }

  async function loadSubjectBundleFresh(subjectId: number, tokenSnapshot: string, routeContext = captureRouteContext(),
    uiContext: SubjectBundleRequest["uiContext"] = { searchSeq: subjectSearchSeq }, relayScope = createBgmApiRelayScope(), preserveLocal = false): Promise<void> {
    const accountVersion = state.accountVersion;
    const writes = getCollectionWriteState(subjectId, accountVersion);
    const reusableWriteVersion = writes.count ? null : writes.version;
    let readVersion = reusableWriteVersion;
    const loading = "正在读取 Bangumi 数据...";
    const refreshFailed = "章节进度已提交，暂时无法刷新最新数据，请稍后刷新。";
    const ownsCleanupWarning = () => uiContext.cleanupError && state.error === uiContext.cleanupError
      && uiContext.searchSeq === subjectSearchSeq && !state.busy;
    if (!preserveLocal) {
      if (state.apiRelayRetryNotice?.mode === "subject") state.apiRelayRetryNotice = null;
      setBusy(loading, relayScope);
    }
    let loadId = 0;
    let readSeq = 0;
    let supersededFailure = false;
    const collectionRefreshContext = state.collectionRefreshContext;
    // A rating has a second automatic read. It may still need the rating,
    // but cannot publish the stale progress we just had to recheck.
    const alreadyRechecked = preserveLocal && collectionRefreshContext?.progressRechecked;
    const isCurrentTarget = () => state.accountVersion === accountVersion && state.collectionRefreshContext === collectionRefreshContext
      && isRouteContextCurrent(routeContext) && Number(state.subjectId) === Number(subjectId) && String(state.token || "") === String(tokenSnapshot || "");
    const isCurrent = () => !relayScope.closed && isCurrentTarget();
    try {
      const collectionPath = tokenSnapshot ? await getCollectionReadPath(subjectId, tokenSnapshot, relayScope) : "";
      if (!isCurrent()) return;
      // /me or its token check can outlive a deletion and a replacement.
      // A late listener must not invalidate the private GET starting now.
      if (collectionPath && uiContext.catchUpAfterIdentity && state.catchUpEpisodeChange) {
        // A different tab may have re-created the collection since this
        // player started, or after a private GET returned 404. Only date
        // an empty, idle panel. Old edits must still see the removal.
        const account = state.accountId;
        const { version, readSeq: priorRead, deletionVersion } = writes;
        const idle = () => !state.collection && !state.pendingCollection && !state.ratingWrite
          && !writes.count && writes.version === version && writes.readSeq === priorRead && writes.deletionVersion === deletionVersion
          && !writes.pendingEpisodeReplies?.size && !writes.unverifiedEpisodes?.size
          && state.collectionEditorContext?.subjectId !== subjectId
          && (!state.autoEpisodeSyncing || state.autoEpisodeSyncing.subjectId !== subjectId)
          && !state.manualProgressWrites?.has(`${accountVersion}:${subjectId}`);
        if (account && idle()) {
          const stored = await readJsonValueFresh(STORAGE.collectionSegmentProgress, {}).catch(() => null);
          if (!isCurrent()) return;
          if (stored && account === state.accountId && idle()) {
            const created = normalizeCollectionSegmentProgress(stored)[`created|${subjectId}|${account}`]?.updatedAt;
            if (created && created > (writes.collectionCreatedAt || 0)) {
              if (state.collectionStatusKnown || writes.collectionCreatedAt) resetAutoWatchObservationState({ collectionChanged: true });
              writes.collectionCreatedAt = created;
            }
          }
        }
        await state.catchUpEpisodeChange();
        if (!isCurrent()) return;
      }
      if (state.ratingWrite?.carried) {
        await state.ratingWrite.confirmed;
        if (!isCurrent()) return;
        readVersion = writes.count ? null : writes.version;
      }
      // A rating or status edit can finish before the episode mark whose
      // verification it inherited. Compare the first stable read with both.
      if (collectionRefreshContext?.progressRefresh?.verifiedEarlier?.size && (preserveLocal || uiContext.confirmedEpisodes)
        && collectionRefreshContext === state.collectionEditContext) {
        while (writes.idle) {
          await writes.idle;
          if (!isCurrent()) return;
        }
        readVersion = writes.version;
      }
      const total = tokenSnapshot ? (5 + (collectionPath ? 1 : 0)) : 3;
      if (!preserveLocal && uiContext.searchSeq === subjectSearchSeq) loadId = beginPanelLoad(total, loading);
      if (tokenSnapshot && loadId) advancePanelLoad("已确认账号与收藏路径", loadId);
      const trackProgress = <T> (promise: Promise<T>, label: string) => Promise.resolve(promise).then((value) => {
        if (loadId && isCurrent() && uiContext.searchSeq === subjectSearchSeq) advancePanelLoad(label, loadId);
        return value;
      });
      const readCollection = async () => {
        if (!collectionPath) return null;
        const response = await bgmRequest(collectionPath, {
          auth: true, authToken: tokenSnapshot, allow404: true, dedup: false, relayScope,
        });
        try {
          return parseCollectionResponse(response, subjectId);
        } catch (error) {
          // Reject a bad payload before it can supersede another subject read.
          // The transport already handles failed requests.
          if (isCurrent() && state.confirmCurrentSession) await state.confirmCurrentSession().catch(() => {});
          throw error;
        }
      };
      const readProgress = () => tokenSnapshot && !alreadyRechecked
        ? bgmRequestPagedData(`/v0/users/-/collections/${subjectId}/episodes?episode_type=0`, { auth: true, authToken: tokenSnapshot, allow404: true, dedup: false, pageSize: 200, relayScope })
        : Promise.resolve(null);
      // A private reread after a PATCH cannot make the original public
      // response newer. Keep the initial sequence for the subject and cache.
      const snapshot = collectionRefreshContext?.progressRefresh;
      // A single toggle's immediate GET must still supersede a manual GET
      // started before the PATCH settled. Only inherit its own live queue here,
      // after request selection, so subsequent manual refreshes stay independent.
      const manual = snapshot && state.manualProgressWrites?.get(`${accountVersion}:${subjectId}`);
      const toggleRead = manual && manual.refreshOwner === collectionRefreshContext && manual.progress?.confirmed === snapshot?.confirmed;
      const pending = snapshot && getPendingEpisodeProgress(writes);
      const confirmed = uiContext.confirmedEpisodes ?? (preserveLocal || toggleRead ? pending : undefined);
      const staleAtRead = writes.progressStale;
      writes.activeProgressReads = (writes.activeProgressReads ?? 0) + 1;
      const subjectRead = ++writes.readSeq;
      readSeq = subjectRead;
      // A failed request cannot retire a mark. A successful independent
      // refresh still supersedes it below when publishedRead advances.
      if (snapshot && pending) snapshot.readSeq = subjectRead;
      const [subject, episodes, charactersResult, initialCollection, initialProgress] = await Promise.all([
        trackProgress(bgmRequest(`/v0/subjects/${subjectId}`, { relayScope }) as Promise<InferenceSubject>, "已读取条目信息"),
        trackProgress(bgmRequestPagedData(`/v0/episodes?subject_id=${subjectId}&type=0`, { pageSize: 200, relayScope }), "已读取章节列表"),
        trackProgress(loadSubjectCharacters(subjectId, relayScope), "已读取角色信息"),
        collectionPath ? trackProgress(readCollection(), "已读取收藏状态") : null,
        tokenSnapshot ? trackProgress(readProgress(), "已读取观看进度") : null,
      ]);
      if (!isCurrent()) return;
      if (subject?.id !== subjectId) throw new Error("Bangumi 条目 ID 异常，请刷新后重试。");
      writes.latestSubjectRead = Math.max(writes.latestSubjectRead, subjectRead);
      const currentSubjectRead = () => isCurrent() && writes.latestSubjectRead === subjectRead;
      let cacheUnavailable = false;
      try {
        if (currentSubjectRead()) await rememberBindingSubject(subject, currentSubjectRead);
      } catch (error) {
        if (!isCurrent() || uiContext.searchSeq !== subjectSearchSeq) return;
        if (!currentSubjectRead()) throw error;
        // The cache supplies evidence for inferred bindings, but is optional
        // for an already saved exact binding. Never overwrite damaged data.
        if (getCurrentDirectBindingSubjectId() !== subjectId
          && getCollectionPartDirectBindingSubjectId() !== subjectId
          && getCollectionMappingRule()?.subjectId !== subjectId) throw error;
        cacheUnavailable = true;
      }
      if (!isCurrent()) return;
      // A disjoint episode PATCH can finish without changing the most recent
      // refresh context. Never publish a read that overlapped that write.
      let collection = initialCollection;
      let episodeCollections = initialProgress;
      const stable = () => !writes.count && readVersion === writes.version;
      let conflictingProgress = false;
      let progressRechecked = false;
      // A delayed GET missing both the newly verified batch and an older
      // change seen in the same verification may predate both. Check once
      // before publishing it, without masking a later edit from another tab.
      if (collectionRefreshContext && snapshot?.verifiedEarlier?.size && initialCollection && initialProgress && !initialProgress.notFound
        && confirmed === snapshot.confirmed && snapshot.confirmed.size) {
        const eligible = () => currentSubjectRead() && stable() && getPendingEpisodeProgress(writes) === snapshot.confirmed;
        if (eligible() && needsEpisodeProgressRecheck(snapshot, initialProgress.data)) {
          const checked = await readEpisodeWriteResult(collectionRefreshContext, false, eligible).catch(() => null);
          if (!isCurrent()) return;
          if (eligible()) {
            if (preserveLocal) collectionRefreshContext.progressRechecked = true;
            if (checked) {
              progressRechecked = true;
              episodeCollections = { ...initialProgress, data: checked, total: checked.length };
            } else conflictingProgress = true;
          }
        }
      }
      if (tokenSnapshot && !stable()) {
        while (writes.idle) {
          await writes.idle;
          if (!isCurrent()) return;
        }
        if (state.confirmCurrentSession && (!await state.confirmCurrentSession() || !isCurrent())) return;
        if (!writes.count) {
          readVersion = writes.version;
          // A batch can publish its acknowledgement while we wait. Keep
          // that snapshot eligible even if the private reread fails.
          const settled = collectionRefreshContext?.progressRefresh;
          const carry = settled && getPendingEpisodeProgress(writes);
          readSeq = ++writes.readSeq;
          if (settled && carry) settled.readSeq = readSeq;
          [collection, episodeCollections] = await Promise.all([readCollection(), readProgress()]);
          if (!isCurrent()) return;
        }
      }
      // A tab may miss the account notification while private reads or
      // the local subject cache are in flight. Check immediately before publication.
      if (tokenSnapshot && state.confirmCurrentSession && (!await state.confirmCurrentSession() || !isCurrent())) return;
      const publishSubject = currentSubjectRead();
      if (publishSubject) {
        state.subject = subject;
        state.subjectImageRelayBase = relayScope.imageRelayBase || "";
        state.subjectInfoLinks = {};
        state.subjectInfoWebRows = [];
        state.episodes = episodes.data || [];
        state.longVideoDetectionCache = null;
        state.longVideoDetectionKeyMemo = null;
        state.characters = charactersResult.characters;
        state.characterError = charactersResult.error;
      }
      const stableRead = stable();
      // A foreground refresh can acknowledge a saved edit before an older
      // background read returns. Only a published response supersedes a read.
      const superseded = readSeq < writes.publishedRead;
      let progressUnavailable = false;
      if (!superseded && stableRead) {
        const hadCollection = state.collectionStatusKnown && !!state.collection;
        state.collection = mergePendingCollection(collection, uiContext.refreshing);
        // A null collection permits creation only after a private GET
        // confirmed its absence. Public subject reads also yield null.
        state.collectionStatusKnown = Boolean(collectionPath);
        // A recent edit can preserve the collection through a temporary
        // 404. Its missing progress page still cannot confirm an undo.
        // A dedicated verification can finish while this bundle is still
        // loading. Its progress wins, but the collection read is still useful.
        const currentProgress = !alreadyRechecked && (!writes.progressReadBarrier || readSeq > writes.progressReadBarrier);
        const progressMissing = Boolean(currentProgress && state.collection && episodeCollections?.notFound);
        progressUnavailable = progressMissing || Boolean(currentProgress && collection && conflictingProgress);
        // A refresh begun during a PATCH predates the acknowledgement.
        // An automatic mark may publish it after the private GET starts.
        const currentSnapshot = collectionRefreshContext?.progressRefresh;
        const overlappedWrite = reusableWriteVersion !== readVersion;
        // An independent read normally supersedes earlier marks. A missing
        // page cannot do so: the next batch needs both a complete read and
        // any acknowledged changes that the replica may still lack.
        const scheduled = state.collection && currentSnapshot && (overlappedWrite || progressMissing || confirmed)
          ? getPendingEpisodeProgress(writes) : undefined;
        if (progressMissing) {
          // The first missing page is not evidence of zero watched episodes.
          // A previous complete page, including an empty one, remains usable.
          writes.progressUnknown = !hadCollection || !!(writes.progressMissing && writes.progressUnknown);
          writes.progressMissing = true;
        }
        if (currentProgress && !progressUnavailable && (collection || !state.collection || episodeCollections?.data.length)) {
          state.episodeCollections = episodeCollections?.data ?? [];
          writes.recoveredProgress = collection && (writes.progressMissing || writes.unverifiedEpisodes?.size)
            ? { stale: staleAtRead } : undefined;
          writes.progressMissing = false;
          const queue = collection ? state.manualProgressWrites?.get(`${accountVersion}:${subjectId}`) : undefined;
          if (collection && episodeCollections && writes.unverifiedEpisodes?.size) acknowledgeEpisodeWrites(writes, queue);
          if (scheduled?.size || queue?.progress?.confirmed.size) {
            reconcileEpisodeProgress(writes, !overlappedWrite || scheduled ? readSeq : null, scheduled, queue, progressRechecked);
          }
        } else if ((currentProgress || alreadyRechecked) && currentSnapshot && scheduled) {
          // A newer request can still fail. Record this publication without
          // moving the snapshot back to an earlier request sequence.
          currentSnapshot.publishedRead = readSeq;
        }
        writes.publishedRead = readSeq;
      }
      if (!superseded && publishSubject) {
        state.subjectBundleContext = stableRead && !progressUnavailable && reusableWriteVersion === readVersion
          ? { subjectId, token: String(tokenSnapshot || ""), collectionRefreshContext } : null;
      }
      // A newer search owns the panel status, even while this subject's shared
      // data request is still valid and should finish populating its details.
      if (!preserveLocal && uiContext.searchSeq === subjectSearchSeq && (!state.busy || state.busyOwner === relayScope)) {
        if (state.message === loading) state.message = !state.token ? "未设置 Access Token，只能查看公开条目信息。"
          : progressUnavailable ? "已读取收藏，暂时无法读取观看进度，请稍后刷新。"
          : stableRead ? "已同步 Bangumi 数据。" : "收藏或进度仍在更新，请稍后刷新。";
        if (cacheUnavailable && state.busyOwner === relayScope) state.message += " 本地条目缓存未能更新。";
        state.busy = false;
        state.busyOwner = null;
      }
      if (progressUnavailable && ownsCleanupWarning()) state.message = refreshFailed;
      render();
      if (publishSubject) {
        refreshSubjectInfoLinksInBackground(subjectId);
        refreshStandaloneEpisodeInference().catch(() => {});
      }
      if (preserveLocal && !uiContext.cleanupError && (publishSubject || !superseded)) checkAutoWatchProgress().catch((error) => {
        if (!state.busy && isCurrentTarget() && uiContext.searchSeq === subjectSearchSeq) showError(error);
      });
    } catch (error) {
      if (isCurrent() && uiContext.searchSeq === subjectSearchSeq) {
        // A newer successful bundle has both halves of this response. Retire
        // the old foreground spinner without replacing the new data with an error.
        supersededFailure = readSeq > 0 && readSeq < writes.latestSubjectRead && readSeq < writes.publishedRead;
        if (!supersededFailure) {
          if (!uiContext.cleanupError) throw error;
          if (ownsCleanupWarning()) {
            state.message = refreshFailed;
            render();
          }
        }
      }
    } finally {
      // An overlapping refresh can finish (or fail) after another page's
      // notification. Let the pending passive check observe the final state.
      if (readSeq && writes.activeProgressReads) {
        writes.activeProgressReads--;
        const stale = writes.progressStale;
        if (!writes.activeProgressReads && stale?.onReadIdle) {
          const resume = stale.onReadIdle;
          delete stale.onReadIdle;
          resume();
        }
      }
      const interrupted = !preserveLocal && !relayScope.closed && (supersededFailure || state.collectionRefreshContext !== collectionRefreshContext)
        && uiContext.searchSeq === subjectSearchSeq && state.busyOwner === relayScope && isRouteContextCurrent(routeContext)
        && state.accountVersion === accountVersion && Number(state.subjectId) === subjectId && String(state.token || "") === tokenSnapshot;
      finishBgmApiRelayScope(relayScope);
      if (loadId) finishPanelLoad(loadId);
      if (interrupted) {
        state.busy = false;
        state.busyOwner = null;
        if (state.message === loading) state.message = "";
        render();
      }
    }
  }

  async function loadSubjectBundlePreservingLocal(_localCollection: CollectionPatch | null): Promise<void> {
    if (!state.subjectId) return;
    await loadSubjectBundleFresh(Number(state.subjectId), state.token || "", captureRouteContext(), { searchSeq: subjectSearchSeq }, createBgmApiRelayScope(), true);
  }
