  function toggleStandaloneSearchExpanded() {
    state.standaloneSearchExpanded = !state.standaloneSearchExpanded;
    render();
    if (isExtensionUpdateCheckActive()) checkExtensionUpdate().catch(() => {});
  }
