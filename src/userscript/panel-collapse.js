  function isScriptUpdateCheckActive() {
    return state.settingsOpen || !isPanelSleeping();
  }

  function togglePanelCollapsed() {
    state.panelCollapsed = !state.panelCollapsed;
    writeValue(STORAGE.panelCollapsed, state.panelCollapsed ? "1" : "0");
    if (state.panelCollapsed && state.apiRelayPrompt) settleBgmApiRelayPrompt("cancel", { preserveNotice: true });
    else render();
    if (isScriptUpdateCheckActive()) checkScriptUpdate().catch(() => {});
  }
