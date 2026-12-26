  async function resetSettingsToDefaults() {
    const settings = document.getElementById(SETTINGS_ID);
    const ownerPending = Boolean(state.waitingForOwnerCard);
    if (!(await requestInlineConfirm({ context: "settings", danger: true, confirmLabel: "恢复默认", message: "将界面与自动回退设置恢复为默认值？\n自动回退会关闭；Access Token 与白名单不会被清除。" }))) return;
    if (!settings || settings !== document.getElementById(SETTINGS_ID)) return;
    const snapshot = getSettingsDialogSnapshot(settings);
    const defaults = {
      characterStripEnabled: DEFAULT_CHARACTER_STRIP_ENABLED,
      subjectInfoPanelEnabled: DEFAULT_SUBJECT_INFO_PANEL_ENABLED,
      longVideoEpisodeGuessEnabled: false,
      opedSkipSeconds: DEFAULT_OPED_SKIP_SECONDS,
      ...(!ownerPending && !snapshot.ownerPending ? { autoWatchThresholds: DEFAULT_AUTO_WATCH_THRESHOLD } : {}),
      opedSkips: true,
    };
    // Display the confirmed reset immediately, keeping unrelated drafts and
    // pending retries attached to this dialog. Later edits override defaults.
    for (const [role, value] of Object.entries({
      "character-strip": defaults.characterStripEnabled,
      "subject-info-panel": defaults.subjectInfoPanelEnabled,
      "long-video-episode-guess": defaults.longVideoEpisodeGuessEnabled,
      "oped-skip-enabled": defaults.opedSkips,
      "oped-skip-seconds": defaults.opedSkipSeconds,
      "auto-watch-threshold": defaults.autoWatchThresholds,
    })) {
      const input = settings.querySelector(`[data-role='settings-${role}']`);
      if (!input || value === undefined) continue;
      if (typeof value === "boolean") input.checked = value;
      else input.value = String(value);
    }
    updateAutoWatchThresholdPreview(settings);
    const hotkey = stageDefaultSettingsHotkey(settings);
    if (hotkey !== null) defaults.opedSkipHotkey = hotkey;
    Object.assign(snapshot, defaults);
    // A delayed playlist or owner lookup may change the page's binding
    // without replacing this dialog. Reset only the entries it displayed.
    const intent = { defaults, scopeKey: snapshot.scopeKey, subjectId: snapshot.subjectId, checkRelay: true };
    if (state.apiRelayAutoFallbackEnabled || state.apiRelayRevocationPending
      || state.apiRelayAutoFallbackConfirmationPending || state.apiRelayEnablePending) {
      beginApiRelayRevocation();
    }
    // Protect the displayed defaults immediately. An older queued save
    // must not treat the new reset as one of its partial-write retries.
    snapshot.queuedReset = defaults;
    const reset = settingsPersistQueue.then(async () => {
      if (snapshot.queuedReset === defaults) delete snapshot.queuedReset;
      // An older queued save may have advanced the baseline in the meantime.
      Object.assign(snapshot, defaults, { pendingReset: intent });
      await persistSettingsReset(settings, snapshot);
    });
    settingsPersistQueue = reset.catch(() => {});
    await reset;
  }

  function applyOpedSkipDefaults(changes, subjectId) {
    clearOpedSkipSecondsOverride(subjectId, changes);
    setOpedSkipEnabled(true, 0, changes);
    if (subjectId) setOpedSkipEnabled(true, subjectId, changes);
  }

  async function persistSettingsReset(settings, snapshot) {
    const intent = snapshot.pendingReset;
    const { defaults, scopeKey, subjectId } = intent;
    await withBindingsLock(async () => {
      // A different tab may have enabled fallback before its notification arrived.
      if (intent.checkRelay) {
        if (state.apiRelayRevocationPending || state.apiRelayAutoFallbackEnabled
          || await readValueFresh(STORAGE.apiRelayAutoFallback, "0") === "1") {
          beginApiRelayRevocation();
          await persistDialogSettings({ apiRelayAutoFallbackEnabled: false });
        }
        intent.checkRelay = false;
      }
      if (settings !== document.getElementById(SETTINGS_ID)) return;
      const changes = { ...defaults };
      if ("autoWatchThresholds" in defaults) {
        changes.autoWatchThresholds = await readJsonValueFresh(STORAGE.autoWatchThresholds, {});
        setAutoWatchThreshold(defaults.autoWatchThresholds, changes, scopeKey);
      }
      if ("opedSkips" in defaults) {
        changes.opedSkips = await readJsonValueFresh(STORAGE.opedSkips, {});
        applyOpedSkipDefaults(changes, subjectId);
      }
      if (settings !== document.getElementById(SETTINGS_ID)) return;
      // GM can fail after committing some fields. A retry must not rewrite
      // those fields, or any later edits that were saved in this dialog.
      await persistDialogSettings(changes, field => { delete defaults[field]; });
    });
    if (settings !== document.getElementById(SETTINGS_ID)) return;
    finishSettingsReset(settings, snapshot);
  }

  function finishSettingsReset(settings, snapshot, edited = false) {
    const { subjectId } = snapshot.pendingReset;
    delete snapshot.pendingReset;
    const skipMode = settings.querySelector("[data-role='settings-oped-skip-mode']");
    if (skipMode && subjectId === snapshot.subjectId) skipMode.textContent = "跟随全局默认时长";
    const notice = settings.querySelector("[data-role='settings-save-error']");
    if (notice && !state.apiRelayRevocationPending && !snapshot.pendingTokenClear && !snapshot.whitelistLabelsPending) {
      notice.hidden = true;
    }
    state.longVideoDetectionCache = null;
    state.longVideoDetectionKeyMemo = null;
    resetAutoWatchObservationState();

    state.message = edited ? "已保存设置。" : "已恢复默认设置。";
    state.error = "";
    syncSubjectInfoPanel();
    syncCharacterStrip();
    layoutPanelWithoutOwningBiliDom();
    refreshOpedSkipButton();
    render();
  }
