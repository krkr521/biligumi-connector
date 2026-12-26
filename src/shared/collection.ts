import type { Platform } from "../types/platform";
import type { BgmAccount, BgmRequestOptions, CollectionOperationContext, CollectionPatch, CollectionState, RelayScope } from "../types/collection";

export type {
  getCollectionReadPath, writeCollectionEdit, handleCollectionOperationFailure,
};

declare const state: CollectionState & Pick<import("./auto-watch").AutoWatchSync, "autoEpisodeSyncing">;
declare const hasCollection: typeof import("./episodes").hasCollection;
declare const resetAutoWatchObservationState: typeof import("./skip-controls").resetAutoWatchObservationState;
declare const getRateLevel: typeof import("./episodes").getRateLevel;
declare const showError: typeof import("./relay").showError;
declare const captureCollectionOperationContext: Platform["captureCollectionOperationContext"];
declare const isCollectionOperationContextCurrent: Platform["isCollectionOperationContextCurrent"];
declare const loadSubjectBundle: Platform["loadSubjectBundle"];
declare const loadSubjectBundlePreservingLocal: Platform["loadSubjectBundlePreservingLocal"];
declare const trackCollectionWrite: typeof import("./api").trackCollectionWrite;
declare const getCollectionWriteState: typeof import("./api").getCollectionWriteState;
declare const retireCollectionProgress: typeof import("./api").retireCollectionProgress;
declare const getPendingEpisodeProgress: typeof import("./deletion").getPendingEpisodeProgress;
declare const clearCollectionSegmentProgressForSubject: typeof import("./mapping").clearCollectionSegmentProgressForSubject;
declare const withBindingsLock: Platform["withBindingsLock"];
declare const readValueFresh: Platform["readValueFresh"];
declare const bgmRequest: typeof import("./relay").bgmRequest;

  async function getCollectionReadPath(subjectId = state.subjectId, tokenSnapshot = state.token || "", relayScope: RelayScope | null = null): Promise<string> {
    if (subjectId == null || !Number.isSafeInteger(subjectId) || subjectId <= 0) return "";
    const username = await getCurrentUsername(tokenSnapshot, relayScope);
    return username ? `/v0/users/${encodeURIComponent(username)}/collections/${subjectId}` : "";
  }

  async function getCurrentUsername(tokenSnapshot = state.token || "", relayScope: RelayScope | null = null): Promise<string> {
    if (!tokenSnapshot) return "";
    const accountVersion = state.accountVersion;
    const current = () => state.accountVersion === accountVersion && tokenSnapshot === (state.token || "");
    if (!current() || (state.confirmCurrentSession && (!await state.confirmCurrentSession() || !current()))) return "";
    if (state.username) return state.username;
    const me = await bgmRequest("/v0/me", { auth: true, authToken: tokenSnapshot, relayScope }) as Partial<BgmAccount> | null;
    if (!current() || (state.confirmCurrentSession && (!await state.confirmCurrentSession() || !current()))) return "";
    if (typeof me?.username !== "string" || !me.username.trim()) {
      throw new Error("Bangumi 账号数据格式异常，请刷新后重试。");
    }
    state.username = me.username;
    const accountId = Number(me?.id);
    state.accountId = Number.isSafeInteger(accountId) && accountId > 0 ? accountId : null;
    return state.username;
  }

  // @shared capture-collection-operation-context.ts

  // The caller's showError ends the foreground operation. Report failures
  // here instead when a different operation is still using the panel.
  function handleCollectionOperationFailure(context: CollectionOperationContext, message: string, error: unknown): false {
    if (state.busy && state.busyOwner !== context) {
      state.error = (error as Error)?.message || String(error);
      render();
      return false;
    }
    if (state.busyOwner === context) {
      state.busy = false;
      state.busyOwner = null;
      if (state.message === message) state.message = "";
    }
    throw error;
  }

  // Existing records can show optimistic fields. A first POST must succeed
  // before dependent controls, episode sync or another edit can use the record.
  async function writeCollectionEdit(context: CollectionOperationContext, patch: CollectionPatch, message: string, accepted?: () => void): Promise<boolean> {
    if (state.collectionEditContext?.deleting) return false;
    const prior = state.ratingWrite;
    const previous = prior && prior.context === state.collectionEditContext && isCollectionOperationContextCurrent(prior.context) ? prior : null;
    if (previous && !previous.exists) {
      const saved = await previous.confirmed;
      if (!saved.collection?.type || state.collectionEditContext !== previous.context || !isCollectionOperationContextCurrent(context)) return false;
    }
    const exists = hasCollection();
    if (!exists && (!state.collectionStatusKnown || patch.type == null)) return false;
    const pending = state.pendingCollection;
    const recent = pending && Number(pending.subjectId) === context.subjectId
      && pending.accountVersion === context.accountVersion
      && Date.now() - pending.createdAt <= 5 * 60 * 1000 ? pending : null;
    const rollback = previous?.confirmed ?? Promise.resolve({ collection: state.collection, pendingCollection: recent });
    const payload = { ...patch };
    const fields = Object.keys(payload) as (keyof CollectionPatch)[];
    // A previous optimistic edit may fail while the newer request waits
    // for its transport. Compare overlapping fields against its settled value.
    const collectionReplay: NonNullable<BgmRequestOptions["collectionReplay"]> = {
      before: exists ? state.collection : null,
      pending: previous && recent && fields.some(key => Object.hasOwn(recent, key)) ? previous.confirmed : undefined,
    };
    const metadata = { subjectId: context.subjectId, accountVersion: context.accountVersion, createdAt: Date.now() };
    const draft = exists ? { ...recent, ...payload, ...metadata, snapshot: recent?.snapshot ?? state.collection } : null;
    // A rating, status or comment PATCH doesn't change any episode. Its
    // follow-up GET can still predate a watch or undo on this same page.
    const owner = state.collectionRefreshContext;
    if (exists && isCollectionOperationContextCurrent(owner)) {
      const writes = getCollectionWriteState(context.subjectId, context.accountVersion);
      const queue = state.manualProgressWrites?.get(`${context.accountVersion}:${context.subjectId}`);
      const automatic = state.autoEpisodeSyncing;
      // The episode PATCH can finish after this edit. Keep its timestamp
      // with the live IDs so only an accepted episode change renews them.
      const active = queue?.refreshOwner === owner && queue.progress ? queue.progress
        : automatic && automatic === owner && automatic.writing ? automatic.progress : undefined;
      const progress = active ?? (getPendingEpisodeProgress(writes) && owner.progressRefresh);
      if (progress) {
        const { version, readSeq, publishedRead } = writes;
        context.progressRefresh = Object.assign(progress, { version, readSeq, publishedRead });
      }
    }
    state.collectionEditContext = context;
    state.collectionRefreshContext = context;
    if (exists) state.collection = { ...state.collection, ...payload };
    state.pendingCollection = draft;
    state.busy = true;
    state.busyOwner = context;
    state.message = message;
    state.error = "";

    const ownsEdit = () => state.collectionEditContext === context && isCollectionOperationContextCurrent(context);
    const send = async () => {
      if (!isCollectionOperationContextCurrent(context)) throw new Error("当前条目或账号已切换。");
      await bgmRequest(`/v0/users/-/collections/${context.subjectId}`, {
        method: exists ? "PATCH" : "POST", auth: true, authToken: context.token, body: payload, expectNoContent: true,
        collectionReplay,
      });
      // A tracking rewrite can retire this edit's UI context while the
      // server is accepting it. Report that result without refreshing it.
      accepted?.();
    };
    const write = send();
    const confirmed = write.then(async () => {
      const base = await rollback;
      const collection = { ...base.collection, ...payload };
      const before = { ...base.pendingCollection?.before };
      for (const key of fields) {
        // Rapid edits can leave several known values on lagging replicas.
        // Keep at most the eleven possible scores per unconfirmed field.
        const value = base.collection?.[key];
        const prior = base.pendingCollection && Object.hasOwn(base.pendingCollection, key) ? before[key] : undefined;
        before[key] = [...(prior || []).filter(row => row[key] !== value).slice(-10), { [key]: value }];
      }
      const pendingCollection = { ...base.pendingCollection, ...payload, ...metadata, snapshot: collection, before };
      // Keep the creation time even when a tracking rewrite carried this
      // confirmed POST to a fresh view of the same account and subject.
      if (!exists && state.ratingWrite?.context === context && (ownsEdit() || state.ratingWrite.carried)) {
        const writes = getCollectionWriteState(context.subjectId, context.accountVersion);
        retireCollectionProgress(writes, context.subjectId, context.accountVersion);
        writes.collectionCreatedAt = metadata.createdAt;
        // Retire the previous fragments before the new record can enable
        // playback. A third tab can begin watching before deletion catches up.
        const accountId = state.accountId;
        if (accountId && Number.isSafeInteger(accountId) && accountId > 0) {
          const current = () => state.accountVersion === context.accountVersion && state.token === context.token
            && state.accountId === accountId && writes.collectionCreatedAt === metadata.createdAt;
          try {
            await clearCollectionSegmentProgressForSubject(context.subjectId, accountId, current,
              async () => await readValueFresh(STORAGE.token, "") === context.token && current(),
              undefined, undefined, { createdAt: metadata.createdAt });
          } catch (_) {
            // The POST has succeeded and must never be retried on storage failure.
            if (current() && ownsEdit()) {
              context.segmentStorageError = "收藏已保存，但本地分段记录更新失败，请核对分段进度。";
              state.error = context.segmentStorageError;
            }
          }
        }
      }
      if (ownsEdit() && state.pendingCollection === draft) {
        if (!exists) resetAutoWatchObservationState({ collectionChanged: true });
        state.collection = collection;
        state.pendingCollection = pendingCollection;
        // Disjoint fields can finish out of order. Repaint if the earlier
        // optimistic fields were rolled back after this write was displayed.
        if (previous && !state.busy) render();
      }
      return { collection, pendingCollection };
    }, async () => {
      const saved = await rollback;
      const { conflict } = collectionReplay;
      if (conflict === undefined || !saved.pendingCollection) return saved;
      // A previous acknowledgement can still be hiding a lagging replica.
      // Do not let it hide a conflicting edit on the requested refresh.
      const pending = { ...saved.pendingCollection };
      for (const key of fields) delete pending[key];
      if (conflict) pending.snapshot = { ...pending.snapshot, ...conflict };
      const remaining = ["type", "rate", "comment", "tags", "private"].some(key => Object.hasOwn(pending, key));
      return { ...saved, pendingCollection: conflict && remaining ? pending : null };
    });
    state.ratingWrite = { context, exists, createdAt: metadata.createdAt, confirmed };
    render();
    void confirmed.then((saved) => {
      if (state.ratingWrite?.context !== context) return;
      // Navigation retires the old UI immediately. Only the accepted result
      // (or the previous accepted edit on failure) can follow the same subject.
      if ((state.ratingWrite.carried || state.pendingCollection === draft)
        && context.subjectId === Number(state.subjectId) && context.accountVersion === state.accountVersion
        && context.token === String(state.token || "")) state.pendingCollection = saved.pendingCollection;
      state.ratingWrite = null;
    });
    try {
      await write;
    } catch (error) {
      if (!ownsEdit()) return false;
      const saved = await confirmed;
      if (!ownsEdit()) return false;
      state.collection = saved.collection;
      state.pendingCollection = saved.pendingCollection;
      return handleCollectionOperationFailure(context, message, error);
    }
    if (!previous || !exists) await confirmed;
    if (!ownsEdit()) return false;
    // A silent episode write may have taken over the next bundle refresh.
    if (state.collectionRefreshContext !== context && state.busyOwner === context) {
      state.busy = false;
      state.busyOwner = null;
      if (state.message === message) state.message = "记录已保存。";
      render();
    }
    return true;
  }

  async function updateCollection(patch: CollectionPatch): Promise<void> {
    ensureToken();
    if (!state.subjectId) throw new Error("请先绑定 Bangumi 条目");
    const context = captureCollectionOperationContext();
    const searchSeq = subjectSearchSeq;
    if (!await writeCollectionEdit(context, patch, "正在更新记录...")) return;
    if (isCollectionOperationContextCurrent(context) && state.collectionRefreshContext === context && searchSeq === subjectSearchSeq) {
      await loadSubjectBundle(null, getPendingEpisodeProgress(getCollectionWriteState(context.subjectId)), context.segmentStorageError);
    }
  }

  async function rateSubject(rate: number): Promise<void> {
    ensureToken();
    if (!state.subjectId) throw new Error("请先绑定 Bangumi 条目");
    const context = captureCollectionOperationContext();
    const searchSeq = subjectSearchSeq;
    const safeRate = Math.max(0, Math.min(10, Math.round(Number(rate) || 0)));
    const message = safeRate ? `正在更新评分为 ${safeRate} ${getRateLevel(safeRate)}...` : "正在清除评分...";
    if (!await writeCollectionEdit(context, { rate: safeRate }, message)) return;
    const isCurrent = () => isCollectionOperationContextCurrent(context)
      && state.collectionEditContext === context && subjectSearchSeq === searchSeq;
    if (!isCurrent()) return;
    if (state.collectionRefreshContext === context) {
      try {
        await loadSubjectBundlePreservingLocal(state.collection);
      } catch (error) {
        if (isCurrent()) handleCollectionOperationFailure(context, message, error);
        return;
      }
    }
    if (!isCurrent()) return;
    if (state.busyOwner === context || !state.busy) {
      const showNotice = state.message === message || (!state.busy && state.collectionRefreshContext === context);
      state.busy = false;
      state.busyOwner = null;
      if (showNotice) state.message = safeRate ? `评分已更新为 ${safeRate} ${getRateLevel(safeRate)}。` : "评分已清除。";
      render();
    }
    if (state.collectionRefreshContext !== context) return;
    window.setTimeout(() => {
      const canRefresh = () => isCurrent() && state.collectionRefreshContext === context && !state.busy;
      if (!canRefresh()) return;
      loadSubjectBundlePreservingLocal(state.collection).catch((error) => {
        if (canRefresh()) showError(error);
      });
    }, 1200);
  }

  function showCollectionDeleteConfirmation(): void {
    if (!state.subjectId || !hasCollection() || state.busy) return;
    state.collectionDeleteConfirmContext = captureCollectionOperationContext();
    state.error = "";
    render();
    const confirmButton = document.querySelector<HTMLButtonElement>(`#${PANEL_ID} [data-action='confirm-delete-collection']`);
    if (confirmButton) confirmButton.focus();
  }

  function cancelCollectionDeleteConfirmation(): void {
    state.collectionDeleteConfirmContext = null;
    render();
    const deleteButton = document.querySelector<HTMLButtonElement>(`#${PANEL_ID} [data-action='delete-collection']`);
    if (deleteButton) deleteButton.focus();
  }

  async function confirmDeleteCollection(): Promise<void> {
    if (state.busy) return;
    const context = state.collectionDeleteConfirmContext;
    state.collectionDeleteConfirmContext = null;
    if (!isCollectionOperationContextCurrent(context)) return;
    try {
      await deleteCollection(context.subjectId);
    } catch (error) {
      if (!isCollectionOperationContextCurrent(context)) return;
      state.collectionDeleteConfirmContext = context;
      throw error;
    }
  }

  async function deleteCollection(expectedSubjectId: number): Promise<void> {
    if (state.collectionEditContext?.deleting) return;
    ensureToken();
    if (!state.subjectId) throw new Error("请先绑定 Bangumi 条目");
    if (Number(state.subjectId) !== Number(expectedSubjectId)) {
      throw new Error("当前番剧已经切换，请重新点击删除。");
    }
    if (!hasCollection()) {
      state.message = "这个条目当前没有 Bangumi 收藏记录。";
      state.error = "";
      render();
      return;
    }
    const context = captureCollectionOperationContext();
    const deleting: CollectionOperationContext = { ...context, deleting: true };
    const subjectId = context.subjectId;
    const writes = getCollectionWriteState(subjectId, context.accountVersion);
    const owner = state.collectionRefreshContext;
    const automatic = state.autoEpisodeSyncing;
    // An automatic PATCH can be in flight without a busy indicator. Its
    // live acknowledgements can settle on either side of a cancelled login.
    const live = automatic && automatic === owner && automatic.writing && automatic.applied
      && isCollectionOperationContextCurrent(automatic) ? automatic.progress : undefined;
    const version = writes.version + writes.count;
    const progress = live ? Object.assign(live, { version, readSeq: writes.readSeq, publishedRead: writes.publishedRead })
      : owner?.progressRefresh && !writes.count && getPendingEpisodeProgress(writes) ? owner.progressRefresh : undefined;
    let bridgeStarted = false;
    let cleanupError = "";
    // A newer watch or undo can arrive during the login wait. Let the
    // cross-tab listener mark those IDs before a cancellation restores them.
    deleting.progressRefresh = progress;
    state.collectionEditContext = deleting;
    state.collectionRefreshContext = deleting;
    setBusy("正在删除 Bangumi 收藏记录...", deleting);
    try {
      // A failed refresh can release the busy indicator while an edit is still
      // optimistic. Let the edit settle before the delete takes effect.
      const edit = state.ratingWrite;
      if (edit?.confirmed && isCollectionOperationContextCurrent(edit.context)) {
        const saved = await edit.confirmed;
        if (!isCollectionOperationContextCurrent(context) || state.collectionEditContext !== deleting) return;
        state.collection = saved.collection;
        state.pendingCollection = saved.pendingCollection;
      }
      const tokenUsername = await getCurrentUsername(context.token);
      if (!isCollectionOperationContextCurrent(context) || state.collectionEditContext !== deleting) return;
      if (!tokenUsername) throw new Error("无法读取 Access Token 对应的 Bangumi 账号，已停止删除。");
      // The authenticated 404 precedes asynchronous bridge cleanup. Clear
      // the old fragments and publish together before a new watch can
      // consume them. Only this verified account and subject are affected.
      const accountId = state.accountId;
      const sameOwner = () => state.accountId === accountId && state.accountVersion === context.accountVersion
        && state.token === context.token;
      const warning = "收藏已删除，但本地分段记录未能清除。重新收藏后请核对进度。";
      const publish = async () => {
        // The verified 404 retires old requests immediately. Waiting for
        // bridge cleanup would let a late PATCH outlive our removal notice.
        context.deletionCompletedAt = deleting.deletionCompletedAt ?? Date.now();
        retireCollectionProgress(writes, subjectId, context.accountVersion);
        // Retire the old crossing and completed mark together. A paused
        // player must not re-mark a replacement, but replaying it can.
        if (state.collectionEditContext === deleting && isCollectionOperationContextCurrent(context)) {
          resetAutoWatchObservationState({ collectionChanged: true });
        }
        if (!accountId || !Number.isSafeInteger(accountId) || accountId < 1 || !sameOwner()) return;
        try {
          await withBindingsLock(async () => {
            if (!sameOwner()) return;
            const held: Platform["withBindingsLock"] = task => task();
            try {
              await clearCollectionSegmentProgressForSubject(subjectId, accountId, sameOwner,
                async () => await readValueFresh(STORAGE.token, "") === context.token && sameOwner(), held, undefined,
                { removedAt: context.deletionCompletedAt });
            } catch (_) {
              cleanupError = warning;
            }
            if (sameOwner()) await state.notifyEpisodeChange?.(context, undefined, "deleted", undefined, false, held);
          });
        } catch (_) {
          cleanupError = warning;
        }
      };
      let published: Promise<void> | undefined;
      deleting.onVerifiedDeletion = () => published ??= publish();
      // A previous save may still be in backoff. Let a sent request settle
      // but do not dispatch any queued retries across the deletion.
      for (const scope of state.collectionWriteScopes.values()) {
        if (scope.origin.subjectId === subjectId && scope.origin.accountVersion === context.accountVersion) scope.closed = true;
      }
      bridgeStarted = true;
      await trackCollectionWrite(requestBangumiFirstPartyDelete(subjectId, tokenUsername, context.token, deleting), subjectId, context.accountVersion);
      // The bridge requires an authenticated 404 after the explicit deletion.
      // A transient 404 during an ordinary collection read never gets here.
      await deleting.onVerifiedDeletion();
    } catch (error) {
      if (!isCollectionOperationContextCurrent(context) || state.collectionEditContext !== deleting) return;
      // Account lookup is read-only. A cancelled bridge advances the
      // version twice, on start and settlement. Recheck reads and expiry
      // under a fresh owner so no old delayed callback can run again.
      const notSent = !bridgeStarted || (error instanceof Error && "deleteNotSent" in error && error.deleteNotSent === true);
      if (progress && notSent && writes.version + writes.count === version + (bridgeStarted ? 2 : 0)
        && state.collectionEditContext === deleting && state.collectionRefreshContext === deleting
        && hasCollection()) {
        const resumed = { ...context, progressRefresh: live ? progress : { ...progress } };
        resumed.progressRefresh.version = writes.version + writes.count;
        if (getPendingEpisodeProgress(writes, resumed)) state.collectionRefreshContext = resumed;
      }
      // Returning from the login tab can trigger a focus check while
      // deletion still blocks reads. Resume only that interrupted check.
      state.resumeRouteEpisodeCheck?.();
      throw error;
    } finally {
      delete deleting.progressRefresh;
      // If navigation has started, its reset must see the deletion marker so
      // a previously saved rating cannot resurrect the collection on a 404.
      if (state.collectionEditContext === deleting && isCollectionOperationContextCurrent(context)) state.collectionEditContext = null;
    }
    if (!isCollectionOperationContextCurrent(context)) return;
    // Invalidate any reads started while the bridge was verifying deletion.
    state.collectionRefreshContext = context;
    state.collection = null;
    state.collectionStatusKnown = true;
    state.episodeCollections = [];
    state.pendingCollection = null;
    state.ratingWrite = null;
    state.busy = false;
    state.busyOwner = null;
    state.message = "Bangumi 收藏记录已删除。";
    state.error = cleanupError;
    render();
    window.setTimeout(() => {
      if (isCollectionOperationContextCurrent(context) && state.collectionRefreshContext === context) {
        loadSubjectBundle(null, undefined, cleanupError).catch(showError);
      }
    }, 900);
  }
