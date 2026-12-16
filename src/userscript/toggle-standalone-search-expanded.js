  function toggleStandaloneSearchExpanded() {
    state.standaloneSearchExpanded = !state.standaloneSearchExpanded;
    render();
    if (isScriptUpdateCheckActive()) checkScriptUpdate().catch(() => {});
  }
