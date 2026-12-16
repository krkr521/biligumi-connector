  function openCollectionEditor() {
    if (!state.subjectId) {
      showError(new Error("请先绑定 Bangumi 条目"));
      return;
    }
    state.collectionDeleteConfirmContext = null;
    state.collectionEditorOpen = true;
    state.collectionEditorContext = {
      ...captureRouteContext(),
      subjectId: Number(state.subjectId),
    };
    state.settingsOpen = false;
    state.error = "";
    mountModal("collection-cancel", renderCollectionEditorDialog());
    if (state.apiRelayPrompt) render();
  }
