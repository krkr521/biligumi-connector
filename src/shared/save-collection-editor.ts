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
    if (editorContext?.saving || (editorContext?.submission?.tracking && state.routeRefreshPending)) return;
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
    const payload: CollectionPatch = {
      type: Number(typeInput && typeInput.value) || getCollectionType(),
      rate: Math.max(0, Math.min(10, Math.round(Number(rateInput && rateInput.value) || 0))),
      tags: parseTags(tagsInput && tagsInput.value, editorContext.initialCollection?.tags, editorContext.selectedTags),
      comment,
      private: Boolean(privateInput && privateInput.checked),
    };
    // An existing collection may be only partially visible. Never turn the
    // form's defaults into edits to fields such as privacy, tags or comment.
    const initial = editorContext.initialCollection;
    const ensureCollection = () => {
      if (editorContext.removed || (initial !== undefined && Boolean(initial?.type) !== Boolean(state.collection?.type))) {
        throw new Error("收藏记录已变化，请刷新后重新编辑。");
      }
    };
    ensureCollection();
    if (initial?.type) {
      // Compare the actual form defaults before interpreting shortcut labels.
      // Single-line inputs strip line breaks that remain in the HTML attribute.
      if (tagsInput && tagsInput.value === tagsInput.defaultValue?.replace(/[\r\n]/g, "")) delete payload.tags;
      const displayed = {
        ...initial,
        tags: parseTags(Array.isArray(initial.tags) ? initial.tags.join(" ") : "", initial.tags),
        comment: commentInput?.defaultValue ?? String(initial.comment || "").replace(/\r\n?/g, "\n"),
      };
      for (const key of Object.keys(payload) as (keyof CollectionPatch)[]) {
        if (collectionMatchesPatch(displayed, { [key]: payload[key] }, "editor")) delete payload[key];
      }
      if (!Object.keys(payload).length) return closeCollectionEditor();
    }
    // Existing tags can be outside today's API constraints. An unrelated
    // edit leaves them untouched. A tag edit must be valid as a whole.
    if (payload.tags && payload.tags.length > 10) {
      throw new Error(`标签至多 10 个，当前 ${payload.tags.length} 个。请减少后再保存。`);
    }
    if (payload.tags?.some(tag => tag.includes(" "))) {
      throw new Error("Bangumi 单个标签不能包含空格。请修改该标签，或用逗号将它拆成多个标签。");
    }
    if (payload.comment !== undefined && comment.length > COLLECTION_COMMENT_MAX_LENGTH) {
      throw new Error(`吐槽最多 ${COLLECTION_COMMENT_MAX_LENGTH} 字，当前 ${comment.length} 字。`);
    }
    const context = captureCollectionOperationContext();
    const searchSeq = subjectSearchSeq;
    const submission = { tracking: false };
    editorContext.submission = submission;
    let accepted = false;
    setCollectionEditorSaving(editorContext, true);
    let saved: boolean;
    try {
      if (state.confirmCurrentSession) {
        const current = () => state.collectionEditorContext === editorContext && isCollectionOperationContextCurrent(context);
        const confirmed = await state.confirmCurrentSession().catch(error => {
          if (current()) throw error;
          return false;
        });
        if (!confirmed || !current()) return;
        ensureCollection();
      }
      saved = await writeCollectionEdit(context, payload, "正在保存记录...", () => { accepted = true; });
    } finally {
      // A renewed route owns a copy of the context for this same form.
      // Never unlock another editor, even for the same subject and token.
      const live = state.collectionEditorContext;
      const current = live?.submission === submission ? live : null;
      setCollectionEditorSaving(current || editorContext, false);
      if (submission.tracking && current && context.subjectId === state.subjectId
        && context.accountVersion === state.accountVersion && context.token === state.token) {
        if (accepted && !current.removed) closeCollectionEditor();
        else render();
      }
    }
    if (submission.tracking) return;
    if (!saved && state.collectionEditorContext === editorContext) ensureCollection();
    if (!saved || !isCollectionOperationContextCurrent(context) || state.collectionEditContext !== context) return;
    if (state.collectionEditorContext === editorContext) {
      state.collectionEditorOpen = false;
      state.collectionEditorContext = null;
      removeModal();
    }
    await refreshCollectionAfterSave(context, searchSeq);
  }
