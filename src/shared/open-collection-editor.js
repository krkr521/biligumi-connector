  function openCollectionEditor() {
    if (state.collectionEditContext?.deleting) return;
    if (!state.subjectId) {
      showError(new Error("请先绑定 Bangumi 条目"));
      return;
    }
    state.collectionDeleteConfirmContext = null;
    state.collectionEditorOpen = true;
    state.collectionEditorContext = {
      ...captureRouteContext(),
      subjectId: Number(state.subjectId),
      initialCollection: state.collection,
    };
    state.settingsOpen = false;
    state.error = "";
    mountModal("collection-cancel", renderCollectionEditorDialog());
    if (state.apiRelayPrompt) render();
  }
