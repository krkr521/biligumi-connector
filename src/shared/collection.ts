import type { Platform } from "../types/platform";
import type { BgmAccount, CollectionOperationContext, CollectionPatch, CollectionState, PendingCollection, RelayScope } from "../types/collection";

export type {
  getCollectionReadPath,
};

declare const state: CollectionState;
declare const PANEL_ID: string;
declare function ensureToken(): void;
declare const hasCollection: typeof import("./episodes").hasCollection;
declare const getCollectionType: typeof import("./episodes").getCollectionType;
declare const getRateLevel: typeof import("./episodes").getRateLevel;
declare function render(): void;
declare const showError: typeof import("./relay").showError;
declare function setBusy(message: string): void;
declare const captureCollectionOperationContext: Platform["captureCollectionOperationContext"];
declare const isCollectionOperationContextCurrent: Platform["isCollectionOperationContextCurrent"];
declare const loadSubjectBundle: Platform["loadSubjectBundle"];
declare const loadSubjectBundlePreservingLocal: Platform["loadSubjectBundlePreservingLocal"];
declare const trackCollectionWrite: typeof import("./api").trackCollectionWrite;
declare function requestBangumiFirstPartyDelete(
  subjectId: number, username: string, token: string, context: CollectionOperationContext,
): Promise<void>;
declare const bgmRequest: typeof import("./relay").bgmRequest;


  async function getCollectionReadPath(subjectId = state.subjectId, tokenSnapshot = state.token || "", relayScope: RelayScope | null = null): Promise<string> {
    const username = await getCurrentUsername(tokenSnapshot, relayScope);
    return username ? `/v0/users/${encodeURIComponent(username)}/collections/${subjectId}` : "";
  }

  async function getCurrentUsername(tokenSnapshot = state.token || "", relayScope: RelayScope | null = null): Promise<string> {
    if (!tokenSnapshot) return "";
    if (state.username && String(tokenSnapshot) === String(state.token || "")) return state.username;
    const me = await bgmRequest("/v0/me", { auth: true, authToken: tokenSnapshot, relayScope }) as Partial<BgmAccount> | null;
    if (String(state.token || "") !== String(tokenSnapshot || "")) return "";
    state.username = me && me.username ? String(me.username) : "";
    const accountId = Number(me?.id);
    state.accountId = Number.isSafeInteger(accountId) && accountId > 0 ? accountId : null;
    return state.username;
  }

  // @platform capture-collection-operation-context.ts

  async function updateCollection(patch: CollectionPatch): Promise<void> {
    ensureToken();
    if (!state.subjectId) throw new Error("请先绑定 Bangumi 条目");
    const context = captureCollectionOperationContext();
    state.collectionEditContext = context;
    state.collectionRefreshContext = context;
    setBusy("正在更新记录...");
    const payload = { ...patch };
    if (!state.collection && payload.type == null) payload.type = 3;
    try {
      await bgmRequest(`/v0/users/-/collections/${context.subjectId}`, {
        method: state.collection ? "PATCH" : "POST",
        auth: true,
        authToken: context.token,
        body: payload,
        expectNoContent: true,
      });
      if (isCollectionOperationContextCurrent(context) && state.collectionEditContext === context) await loadSubjectBundle();
    } catch (error) {
      if (isCollectionOperationContextCurrent(context) && state.collectionEditContext === context) throw error;
    }
  }

  async function rateSubject(rate: number): Promise<void> {
    ensureToken();
    if (!state.subjectId) throw new Error("请先绑定 Bangumi 条目");
    const context = captureCollectionOperationContext();
    const previous = state.ratingWrite;
    const pending = state.pendingCollection;
    const recent = pending && Number(pending.subjectId) === context.subjectId
      && Date.now() - pending.createdAt <= 5 * 60 * 1000 ? pending : null;
    // A second click may see an optimistic score. Only a successful write
    // advances the rollback snapshot, even when its UI has been superseded.
    const rollback = previous && previous.context === state.collectionEditContext
      && isCollectionOperationContextCurrent(previous.context)
      ? previous.confirmed : { collection: state.collection, pendingCollection: recent };
    state.collectionEditContext = context;
    state.collectionRefreshContext = context;
    const safeRate = Math.max(0, Math.min(10, Math.round(Number(rate) || 0)));

    const method = state.collection ? "PATCH" : "POST";
    const type = getCollectionType();
    const collection = { ...state.collection, type, rate: safeRate };
    const pendingCollection: PendingCollection = { ...recent, subjectId: context.subjectId, type, rate: safeRate, createdAt: Date.now() };
    state.collection = collection;
    state.pendingCollection = pendingCollection;
    state.message = safeRate ? `正在更新评分为 ${safeRate} ${getRateLevel(safeRate)}...` : "正在清除评分...";
    state.error = "";
    state.busy = true;
    render();

    try {
      const write = bgmRequest(`/v0/users/-/collections/${context.subjectId}`, {
        method,
        auth: true,
        authToken: context.token,
        body: { type, rate: safeRate },
        expectNoContent: true,
      });
      state.ratingWrite = {
        context,
        confirmed: write.then(() => ({ collection, pendingCollection }), () => rollback),
      };
      await write;
    } catch (error) {
      // An episode update invalidates bundle reads, but cannot supersede a rating.
      if (state.collectionEditContext !== context) return;
      const confirmed = await rollback;
      if (!isCollectionOperationContextCurrent(context) || state.collectionEditContext !== context) return;
      if (state.pendingCollection === pendingCollection) {
        state.collection = confirmed.collection;
        state.pendingCollection = confirmed.pendingCollection;
      }
      throw error;
    } finally {
      if (state.ratingWrite?.context === context) state.ratingWrite = null;
    }

    if (!isCollectionOperationContextCurrent(context) || state.collectionRefreshContext !== context) return;
    try {
      await loadSubjectBundlePreservingLocal(state.collection);
    } catch (error) {
      if (isCollectionOperationContextCurrent(context) && state.collectionEditContext === context) throw error;
      return;
    }
    if (!isCollectionOperationContextCurrent(context) || state.collectionRefreshContext !== context) return;
    state.message = safeRate ? `评分已更新为 ${safeRate} ${getRateLevel(safeRate)}。` : "评分已清除。";
    state.error = "";
    render();
    window.setTimeout(() => {
      if (isCollectionOperationContextCurrent(context) && state.collectionRefreshContext === context) loadSubjectBundlePreservingLocal(state.collection).catch(showError);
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
    setBusy("正在删除 Bangumi 收藏记录...");
    const context = captureCollectionOperationContext();
    state.collectionEditContext = context;
    state.collectionRefreshContext = context;
    const subjectId = context.subjectId;
    const tokenUsername = await getCurrentUsername(context.token).catch((error: unknown) => {
      if (isCollectionOperationContextCurrent(context)) throw error;
      return "";
    });
    if (!isCollectionOperationContextCurrent(context)) return;
    if (!tokenUsername) throw new Error("无法读取 Access Token 对应的 Bangumi 账号，已停止删除。");
    try {
      await trackCollectionWrite(requestBangumiFirstPartyDelete(subjectId, tokenUsername, context.token, context));
    } catch (error) {
      if (isCollectionOperationContextCurrent(context)) throw error;
      return;
    }
    if (!isCollectionOperationContextCurrent(context)) return;
    state.collection = null;
    state.episodeCollections = [];
    state.pendingCollection = null;
    state.busy = false;
    state.message = "Bangumi 收藏记录已删除。";
    state.error = "";
    render();
    window.setTimeout(() => {
      if (isCollectionOperationContextCurrent(context)) loadSubjectBundle().catch(showError);
    }, 900);
  }
