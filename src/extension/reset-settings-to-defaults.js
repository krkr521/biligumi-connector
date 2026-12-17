  function remountSettingsDialog() {
    if (!state.settingsOpen) return;
    removeModal();
    mountModal("settings-cancel", renderSettingsDialog());
    syncSettingsExtensionUpdateUi();
  }
