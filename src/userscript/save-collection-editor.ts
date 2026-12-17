import type { CollectionOperationContext, CollectionPatch, PendingCollection } from "../types/collection";
import type { CollectionEditorContext, EditorState } from "../types/transport";

export type { saveCollectionEditor };

declare const state: EditorState;
declare const SETTINGS_ID: string;
declare const COLLECTION_COMMENT_MAX_LENGTH: number;
declare let subjectSearchSeq: number;
declare const captureCollectionOperationContext: typeof import("./capture-collection-operation-context").captureCollectionOperationContext;
declare const isCollectionOperationContextCurrent: typeof import("./capture-collection-operation-context").isCollectionOperationContextCurrent;
declare const getCollectionType: typeof import("../shared/episodes").getCollectionType;
declare const hasCollection: typeof import("../shared/episodes").hasCollection;
declare const bgmRequest: typeof import("../shared/relay").bgmRequest;
declare const isCurrentPageContext: typeof import("./binding-writes").isCurrentPageContext;
declare function ensureToken(): void;
declare function removeModal(): void;
declare const parseTags: typeof import("../shared/input").parseTags;
declare function setCollectionEditorSaving(context: CollectionEditorContext, saving: boolean): void;
declare function setBusy(message: string): void;
declare function refreshCollectionAfterSave(
  context: CollectionOperationContext, pending: PendingCollection, searchSeq?: number,
): Promise<void>;

  async function saveCollectionEditor(): Promise<void> {
    ensureToken();
    const editorContext = state.collectionEditorContext;
    if (editorContext && editorContext.saving) return;
    if (!editorContext || !editorContext.subjectId) throw new Error("请先绑定 Bangumi 条目");
    if (!isCurrentPageContext(editorContext) || Number(editorContext.subjectId) !== Number(state.subjectId)) {
      state.collectionEditorOpen = false;
      state.collectionEditorContext = null;
      removeModal();
      throw new Error("页面已经切换，本次保存已取消。请在当前页面重新打开编辑器。");
    }
    const context = captureCollectionOperationContext();
    state.collectionEditContext = context;
    state.collectionRefreshContext = context;
    const searchSeq = subjectSearchSeq;
    const subjectId = Number(editorContext.subjectId);
    const typeInput = document.querySelector<HTMLInputElement>(`#${SETTINGS_ID} [data-role='edit-type']:checked`);
    const rateInput = document.querySelector<HTMLInputElement>(`#${SETTINGS_ID} [data-role='edit-rate']`);
    const tagsInput = document.querySelector<HTMLInputElement>(`#${SETTINGS_ID} [data-role='edit-tags']`);
    const commentInput = document.querySelector<HTMLTextAreaElement>(`#${SETTINGS_ID} [data-role='edit-comment']`);
    const privateInput = document.querySelector<HTMLInputElement>(`#${SETTINGS_ID} [data-role='edit-private']`);
    const comment = String(commentInput && commentInput.value || "");
    if (comment.length > COLLECTION_COMMENT_MAX_LENGTH) {
      throw new Error(`吐槽最多 ${COLLECTION_COMMENT_MAX_LENGTH} 字，当前 ${comment.length} 字。`);
    }
    const payload: Required<CollectionPatch> = {
      type: Number(typeInput && typeInput.value) || getCollectionType(),
      rate: Math.max(0, Math.min(10, Math.round(Number(rateInput && rateInput.value) || 0))),
      tags: parseTags(tagsInput && tagsInput.value),
      comment,
      private: Boolean(privateInput && privateInput.checked),
    };
    const hadCollection = hasCollection();
    const previousCollection = state.collection;
    const previousPendingCollection = state.pendingCollection;
    setCollectionEditorSaving(editorContext, true);
    state.collection = { ...(state.collection || {}), ...payload };
    const pendingCollection: PendingCollection = { subjectId, ...payload, createdAt: Date.now() };
    state.pendingCollection = pendingCollection;
    setBusy("正在保存记录...");
    try {
      await bgmRequest(`/v0/users/-/collections/${subjectId}`, {
        method: hadCollection ? "PATCH" : "POST",
        auth: true,
        authToken: context.token,
        body: payload,
        expectNoContent: true,
      });
    } catch (error) {
      if (!isCollectionOperationContextCurrent(context) || state.collectionEditContext !== context) return;
      if (state.pendingCollection === pendingCollection) {
        state.collection = previousCollection;
        state.pendingCollection = previousPendingCollection;
      }
      state.busy = false;
      throw error;
    } finally {
      setCollectionEditorSaving(editorContext, false);
    }
    if (!isCollectionOperationContextCurrent(context) || state.collectionEditContext !== context) return;
    if (state.collectionEditorContext === editorContext) {
      state.collectionEditorOpen = false;
      state.collectionEditorContext = null;
      removeModal();
    }
    await refreshCollectionAfterSave(context, pendingCollection, searchSeq);
  }
