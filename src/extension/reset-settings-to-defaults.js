  function remountSettingsDialog() {
    if (!state.settingsOpen) return;
    const settings = document.getElementById(SETTINGS_ID);
    if (settings) refreshLongVideoSettingsHelp(settings);
    else mountModal("settings-cancel", renderSettingsDialog());
    syncSettingsExtensionUpdateUi();
  }
