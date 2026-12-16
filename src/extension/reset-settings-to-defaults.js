  async function resetSettingsToDefaults() {
    if (!(await requestInlineConfirm({ context: "settings", danger: true, confirmLabel: "恢复默认", message: "将界面与自动回退设置恢复为默认值？\n自动回退会关闭；Access Token 与白名单不会被清除。\n浏览器级 OP/ED 快捷键请到扩展快捷键页修改。" }))) return;

    state.apiRelayAutoFallbackEnabled = false;
    state.characterStripEnabled = DEFAULT_CHARACTER_STRIP_ENABLED;
    state.subjectInfoPanelEnabled = DEFAULT_SUBJECT_INFO_PANEL_ENABLED;
    state.longVideoEpisodeGuessEnabled = false;
    state.longVideoDetectionCache = null;
    resetAutoWatchObservationState();
    setAutoWatchThreshold(DEFAULT_AUTO_WATCH_THRESHOLD);
    state.opedSkipSeconds = DEFAULT_OPED_SKIP_SECONDS;
    clearOpedSkipSecondsOverride();
    setOpedSkipEnabled(true, 0);
    if (state.subjectId) setOpedSkipEnabled(true);

    await Promise.all([
      writeValueAsync(STORAGE.apiRelayAutoFallback, "0"),
      writeValueAsync(STORAGE.characterStrip, state.characterStripEnabled ? "1" : "0"),
      writeValueAsync(STORAGE.subjectInfoPanel, state.subjectInfoPanelEnabled ? "1" : "0"),
      writeValueAsync(STORAGE.longVideoEpisodeGuess, "0"),
      writeJsonValueAsync(STORAGE.autoWatchThresholds, state.autoWatchThresholds),
      writeJsonValueAsync(STORAGE.opedSkips, state.opedSkips),
      writeValueAsync(STORAGE.opedSkipSeconds, String(state.opedSkipSeconds)),
    ]);

    state.message = "已恢复默认设置。";
    state.error = "";
    remountSettingsDialog();
    syncSubjectInfoPanel();
    syncCharacterStrip();
    layoutPanelWithoutOwningBiliDom();
    refreshOpedSkipButton();
    render();
  }

  function remountSettingsDialog() {
    if (!state.settingsOpen) return;
    removeModal();
    mountModal("settings-cancel", renderSettingsDialog());
    syncSettingsExtensionUpdateUi();
  }
