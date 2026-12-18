  async function resetSettingsToDefaults() {
    if (!(await requestInlineConfirm({ context: "settings", danger: true, confirmLabel: "恢复默认", message: "将界面与自动回退设置恢复为默认值？\n自动回退会关闭；Access Token 与白名单不会被清除。" }))) return;

    const scopeKey = getAutoWatchScopeKey();
    const subjectId = state.subjectId;
    const settings = document.getElementById(SETTINGS_ID);
    if (state.apiRelayAutoFallbackEnabled || state.apiRelayRevocationPending
      || state.apiRelayAutoFallbackConfirmationPending || state.apiRelayEnablePending) {
      beginApiRelayRevocation();
    }
    const reset = settingsPersistQueue.then(() => withBindingsLock(async () => {
      // A different tab may have enabled fallback before its notification arrived.
      if (state.apiRelayRevocationPending || state.apiRelayAutoFallbackEnabled
        || await readValueFresh(STORAGE.apiRelayAutoFallback, "0") === "1") {
        beginApiRelayRevocation();
        await persistDialogSettings({ apiRelayAutoFallbackEnabled: false });
      }
      const changes = {
        characterStripEnabled: DEFAULT_CHARACTER_STRIP_ENABLED,
        subjectInfoPanelEnabled: DEFAULT_SUBJECT_INFO_PANEL_ENABLED,
        longVideoEpisodeGuessEnabled: false,
        opedSkipSeconds: DEFAULT_OPED_SKIP_SECONDS,
        autoWatchThresholds: await readJsonValueFresh(STORAGE.autoWatchThresholds, {}),
        opedSkips: await readJsonValueFresh(STORAGE.opedSkips, {}),
      };
      if (settings !== document.getElementById(SETTINGS_ID)) return;
      if (readSettingsHotkey(settings) !== null) changes.opedSkipHotkey = DEFAULT_OPED_SKIP_HOTKEY;
      setAutoWatchThreshold(DEFAULT_AUTO_WATCH_THRESHOLD, changes, scopeKey);
      clearOpedSkipSecondsOverride(subjectId, changes);
      setOpedSkipEnabled(true, 0, changes);
      if (subjectId) setOpedSkipEnabled(true, subjectId, changes);
      await persistDialogSettings(changes);
    }));
    settingsPersistQueue = reset.catch(() => {});
    await reset;
    if (settings !== document.getElementById(SETTINGS_ID)) return;
    state.longVideoDetectionCache = null;
    state.longVideoDetectionKeyMemo = null;
    resetAutoWatchObservationState();

    state.message = "已恢复默认设置。";
    state.error = "";
    remountSettingsDialog();
    syncSubjectInfoPanel();
    syncCharacterStrip();
    layoutPanelWithoutOwningBiliDom();
    refreshOpedSkipButton();
    render();
  }
