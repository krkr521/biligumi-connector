import type { Platform } from "../types/platform";
import type { BgmAccount, CollectionOperationContext, CollectionPatch, CollectionState, RelayScope } from "../types/collection";

export type {
  getCollectionReadPath, writeCollectionEdit,
};

declare const state: CollectionState;
declare const hasCollection: typeof import("./episodes").hasCollection;
declare const getRateLevel: typeof import("./episodes").getRateLevel;
declare const showError: typeof import("./relay").showError;
declare const captureCollectionOperationContext: Platform["captureCollectionOperationContext"];
declare const isCollectionOperationContextCurrent: Platform["isCollectionOperationContextCurrent"];
declare const loadSubjectBundle: Platform["loadSubjectBundle"];
declare const loadSubjectBundlePreservingLocal: Platform["loadSubjectBundlePreservingLocal"];
declare const trackCollectionWrite: typeof import("./api").trackCollectionWrite;
declare const bgmRequest: typeof import("./relay").bgmRequest;

  async function getCollectionReadPath(subjectId = state.subjectId, tokenSnapshot = state.token || "", relayScope: RelayScope | null = null): Promise<string> {
    if (subjectId == null || !Number.isSafeInteger(subjectId) || subjectId <= 0) return "";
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

  // @shared capture-collection-operation-context.ts

  // The draft is visible immediately, but rollback always follows accepted
  // server writes. Partial edits must never confirm unrelated optimistic fields.
  async function writeCollectionEdit(context: CollectionOperationContext, patch: CollectionPatch, message: string): Promise<boolean> {
    const prior = state.ratingWrite;
    const previous = prior && prior.context === state.collectionEditContext && isCollectionOperationContextCurrent(prior.context) ? prior : null;
    const pending = state.pendingCollection;
    const recent = pending && Number(pending.subjectId) === context.subjectId
      && Date.now() - pending.createdAt <= 5 * 60 * 1000 ? pending : null;
    const rollback = previous?.confirmed ?? Promise.resolve({ collection: state.collection, pendingCollection: recent });
    const exists = previous?.exists ?? hasCollection();
    const payload = { ...patch };
    const createdAt = Date.now();
    const draft = { ...(!exists && { type: 3 }), ...recent, ...payload, subjectId: context.subjectId, createdAt };
    state.collectionEditContext = context;
    state.collectionRefreshContext = context;
    state.collection = { type: 3, ...state.collection, ...payload };
    state.pendingCollection = draft;
    state.busy = true;
    state.message = message;
    state.error = "";
    render();

    const ownsEdit = () => state.collectionEditContext === context && isCollectionOperationContextCurrent(context);
    const send = async () => {
      // Only the first creation depends on the outcome of an earlier POST.
      const saved = !exists && previous ? (await rollback).collection : null;
      if (!isCollectionOperationContextCurrent(context)) throw new Error("当前条目或账号已切换。");
      const method = exists || saved?.type ? "PATCH" : "POST";
      if (method === "POST" && payload.type == null) payload.type = 3;
      await bgmRequest(`/v0/users/-/collections/${context.subjectId}`, {
        method, auth: true, authToken: context.token, body: payload, expectNoContent: true,
      });
    };
    const write = send();
    const confirmed = write.then(async () => {
      const base = await rollback;
      const collection = { ...base.collection, ...payload };
      const pendingCollection = { ...base.pendingCollection, ...payload, subjectId: context.subjectId, createdAt };
      if (ownsEdit() && state.pendingCollection === draft) {
        state.collection = collection;
        state.pendingCollection = pendingCollection;
        // Disjoint fields can finish out of order. Repaint if the earlier
        // optimistic fields were rolled back after this write was displayed.
        if (previous && !state.busy) render();
      }
      return { collection, pendingCollection };
    }, () => rollback);
    state.ratingWrite = { context, exists, confirmed };
    void confirmed.then(() => {
      if (state.ratingWrite?.context === context) state.ratingWrite = null;
    });
    try {
      await write;
    } catch (error) {
      if (!ownsEdit()) return false;
      const saved = await confirmed;
      if (!ownsEdit()) return false;
      state.collection = saved.collection;
      state.pendingCollection = saved.pendingCollection;
      if (state.message === message) {
        state.busy = false;
        state.message = "";
      }
      throw error;
    }
    if (!previous || !exists) await confirmed;
    if (!ownsEdit()) return false;
    // A silent episode write may have taken over the next bundle refresh.
    if (state.collectionRefreshContext !== context && state.message === message) {
      state.busy = false;
      state.message = "记录已保存。";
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
      await loadSubjectBundle();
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
        if (!isCurrent() || state.collectionRefreshContext !== context || state.message !== message) return;
        state.busy = false;
        state.message = "";
        throw error;
      }
    }
    if (!isCurrent() || state.message !== message) return;
    state.busy = false;
    state.message = safeRate ? `评分已更新为 ${safeRate} ${getRateLevel(safeRate)}。` : "评分已清除。";
    state.error = "";
    render();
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
    state.ratingWrite = null;
    state.busy = false;
    state.message = "Bangumi 收藏记录已删除。";
    state.error = "";
    render();
    window.setTimeout(() => {
      if (isCollectionOperationContextCurrent(context) && state.collectionRefreshContext === context) loadSubjectBundle().catch(showError);
    }, 900);
  }
