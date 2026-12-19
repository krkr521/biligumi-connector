import type { CollectionPatch } from "../types/collection";
import type { EditorState } from "../types/transport";

export type { saveCollectionEditor };

declare const state: EditorState;
declare const captureCollectionOperationContext: typeof import("./capture-collection-operation-context").captureCollectionOperationContext;
declare const isCollectionOperationContextCurrent: typeof import("./capture-collection-operation-context").isCollectionOperationContextCurrent;
declare const getCollectionType: typeof import("./episodes").getCollectionType;
declare const writeCollectionEdit: typeof import("./collection").writeCollectionEdit;
declare const collectionMatchesPatch: typeof import("./subject-data").collectionMatchesPatch;
declare function closeCollectionEditor(): void;
declare const isRouteContextCurrent: typeof import("./binding-store").isRouteContextCurrent;
declare const parseTags: typeof import("./input").parseTags;

  async function saveCollectionEditor(): Promise<void> {
    const editorContext = state.collectionEditorContext;
    if (editorContext?.saving) return;
    if (!editorContext?.subjectId || !isRouteContextCurrent(editorContext) || Number(state.subjectId) !== Number(editorContext.subjectId)) {
      if (state.collectionEditorOpen) {
        state.collectionEditorOpen = false;
        state.collectionEditorContext = null;
        removeModal();
      }
      throw new Error("页面或条目已切换，已取消保存。请重新打开收藏编辑窗口。");
    }
    ensureToken();
    const typeInput = document.querySelector<HTMLInputElement>(`#${SETTINGS_ID} [data-role='edit-type']:checked`);
    const rateInput = document.querySelector<HTMLInputElement>(`#${SETTINGS_ID} [data-role='edit-rate']`);
    const tagsInput = document.querySelector<HTMLInputElement>(`#${SETTINGS_ID} [data-role='edit-tags']`);
    const commentInput = document.querySelector<HTMLTextAreaElement>(`#${SETTINGS_ID} [data-role='edit-comment']`);
    const privateInput = document.querySelector<HTMLInputElement>(`#${SETTINGS_ID} [data-role='edit-private']`);
    const comment = String(commentInput && commentInput.value || "");
    if (comment.length > COLLECTION_COMMENT_MAX_LENGTH) {
      throw new Error(`吐槽最多 ${COLLECTION_COMMENT_MAX_LENGTH} 字，当前 ${comment.length} 字。`);
    }
    const payload: CollectionPatch = {
      type: Number(typeInput && typeInput.value) || getCollectionType(),
      rate: Math.max(0, Math.min(10, Math.round(Number(rateInput && rateInput.value) || 0))),
      tags: parseTags(tagsInput && tagsInput.value),
      comment,
      private: Boolean(privateInput && privateInput.checked),
    };
    // Background reads can complete while a user is editing the comment.
    // Do not resend an untouched value that has since changed on the panel.
    const initial = editorContext.initialCollection;
    if (initial && initial !== state.collection) {
      if (!state.collection?.type) throw new Error("收藏记录已变化，请刷新后重新编辑。");
      for (const key of Object.keys(payload) as (keyof CollectionPatch)[]) {
        const field = { [key]: payload[key] };
        if (collectionMatchesPatch(initial, field, "editor") && !collectionMatchesPatch(state.collection, field, "editor")) delete payload[key];
      }
      if (!Object.keys(payload).length) return closeCollectionEditor();
    }
    const context = captureCollectionOperationContext();
    const searchSeq = subjectSearchSeq;
    setCollectionEditorSaving(editorContext, true);
    let saved: boolean;
    try {
      saved = await writeCollectionEdit(context, payload, "正在保存记录...");
    } finally {
      setCollectionEditorSaving(editorContext, false);
    }
    if (!saved || !isCollectionOperationContextCurrent(context) || state.collectionEditContext !== context) return;
    if (state.collectionEditorContext === editorContext) {
      state.collectionEditorOpen = false;
      state.collectionEditorContext = null;
      removeModal();
    }
    await refreshCollectionAfterSave(context, searchSeq);
  }
