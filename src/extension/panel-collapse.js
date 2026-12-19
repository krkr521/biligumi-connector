  function togglePanelCollapsed() {
    state.panelCollapsed = !state.panelCollapsed;
    state.panelCollapseSave = null;
    if (state.panelCollapsed && state.apiRelayPrompt) settleBgmApiRelayPrompt("cancel", { preserveNotice: true });
    else render();
    savePanelCollapsed();
    if (isExtensionUpdateCheckActive()) checkExtensionUpdate().catch(() => {});
  }
