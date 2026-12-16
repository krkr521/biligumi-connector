  function openCollectionEditor() {
    state.collectionEditorContext = {
      subjectId: state.subjectId,
      pageKey: state.pageKey,
      routeSeq: routeRefreshSeq,
    };
    state.collectionDeleteConfirmContext = null;
    state.collectionEditorOpen = true;
    state.settingsOpen = false;
    state.error = "";
    mountModal("collection-cancel", renderCollectionEditorDialog());
    if (state.apiRelayPrompt) render();
  }
