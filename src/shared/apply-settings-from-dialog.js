  async function applySettingsFromDialog({ saveRelay = false, closing = false } = {}) {
    const settings = document.getElementById(SETTINGS_ID);
    if (!isSettingsDialogOpen(settings)) return false;

    const tokenInput = settings.querySelector("[data-role='settings-token']");
    const whitelistInput = settings.querySelector("[data-role='settings-whitelist']");
    const apiRelayAutoFallbackInput = settings.querySelector("[data-role='settings-api-relay-auto-fallback']");
    const characterStripInput = settings.querySelector("[data-role='settings-character-strip']");
    const subjectInfoPanelInput = settings.querySelector("[data-role='settings-subject-info-panel']");
    const longVideoEpisodeGuessInput = settings.querySelector("[data-role='settings-long-video-episode-guess']");
    const longVideoOffsetInput = settings.querySelector("[data-role='settings-long-video-offset']");
    const autoWatchThresholdInput = settings.querySelector("[data-role='settings-auto-watch-threshold']");
    const opedSkipEnabledInput = settings.querySelector("[data-role='settings-oped-skip-enabled']");
    const opedSkipSecondsInput = settings.querySelector("[data-role='settings-oped-skip-seconds']");
    const replacementToken = normalizeAccessTokenInput(tokenInput && tokenInput.value);
    const hasValidReplacementToken = isValidAccessToken(replacementToken);
    const hasInvalidReplacementToken = Boolean(replacementToken) && !hasValidReplacementToken;
    const nextToken = hasValidReplacementToken ? replacementToken : state.token;
    const nextApiRelayAutoFallbackEnabled = getApiRelayAutoFallbackSetting(apiRelayAutoFallbackInput);
    const nextCharacterStripEnabled = Boolean(characterStripInput && characterStripInput.checked);
    const nextSubjectInfoPanelEnabled = Boolean(subjectInfoPanelInput && subjectInfoPanelInput.checked);
    const nextLongVideoEpisodeGuessEnabled = Boolean(longVideoEpisodeGuessInput && longVideoEpisodeGuessInput.checked);
    const longVideoContext = getLongVideoSettingsContext();
    const parsedOffsetSeconds = parseTimecode(longVideoOffsetInput && longVideoOffsetInput.value);
    const offsetIsInvalid = Boolean(longVideoContext.ownerKey) && parsedOffsetSeconds === null;
    // Keep custom validity in sync with parse result — do not clear it first.
    // The offset blur handler reports validity; clearing here would flash/wipe
    // the message immediately after reportValidity().
    if (longVideoOffsetInput) {
      longVideoOffsetInput.setCustomValidity(
        offsetIsInvalid ? "首集开始时间格式无效，请填写 02:00:00、120:00 或 120 分钟。" : "",
      );
    }
    // An invalid/mid-edit offset must not abort the rest of the dialog save.
    // Fall back to the previously stored offset so we neither clobber it with the
    // default nor drop unrelated settings (checkboxes, token, threshold, ...).
    const nextLongVideoOffsetSeconds = offsetIsInvalid
      ? normalizeLongVideoOffsetSeconds(state.longVideoEpisodeOffsets[longVideoContext.ownerKey])
      : normalizeLongVideoOffsetSeconds(parsedOffsetSeconds);
    const nextAutoWatchThreshold = normalizeAutoWatchThreshold(autoWatchThresholdInput && autoWatchThresholdInput.value);
    const nextOpedSkipEnabled = Boolean(opedSkipEnabledInput && opedSkipEnabledInput.checked);
    const nextOpedSkipSeconds = normalizeOpedSkipSeconds(opedSkipSecondsInput && opedSkipSecondsInput.value);
    const hotkey = readSettingsHotkey(settings);
    const tokenChanged = nextToken !== state.token;
    const secondsDraft = opedSkipSecondsInput?.value;
    const thresholdDraft = autoWatchThresholdInput?.value;
    const characterStripChanged = nextCharacterStripEnabled !== state.characterStripEnabled;
    const subjectInfoPanelChanged = nextSubjectInfoPanelEnabled !== state.subjectInfoPanelEnabled;
    const offsetChanged = longVideoContext.ownerKey && !offsetIsInvalid
      && nextLongVideoOffsetSeconds !== normalizeLongVideoOffsetSeconds(state.longVideoEpisodeOffsets[longVideoContext.ownerKey]);
    const longVideoSettingsChanged = nextLongVideoEpisodeGuessEnabled !== state.longVideoEpisodeGuessEnabled || offsetChanged;
    // Closing an unchanged dialog must work even when storage cannot be read.
    // Relay consent is handled separately by its explicit change event.
    if (closing && !tokenChanged && !characterStripChanged && !subjectInfoPanelChanged && !longVideoSettingsChanged
      && (hotkey === null || hotkey === state.opedSkipHotkey) && nextOpedSkipSeconds === state.opedSkipSeconds
      && nextOpedSkipEnabled === getOpedSkipConfig().enabled && nextAutoWatchThreshold === getAutoWatchThreshold()
      && whitelistInput?.value === formatWhitelistForSettings()) return true;
    const parsedWhitelist = parseWhitelistInput(String(whitelistInput && whitelistInput.value || ""));
    const changes = {
      whitelist: parsedWhitelist.items,
      whitelistLabels: pruneWhitelistLabels({ ...state.whitelistLabels, ...parsedWhitelist.labels }, parsedWhitelist.items),
      characterStripEnabled: nextCharacterStripEnabled,
      subjectInfoPanelEnabled: nextSubjectInfoPanelEnabled,
      longVideoEpisodeGuessEnabled: nextLongVideoEpisodeGuessEnabled,
      opedSkipSeconds: nextOpedSkipSeconds,
    };
    if (hotkey !== null) changes.opedSkipHotkey = hotkey;
    if (hasValidReplacementToken) changes.token = nextToken;
    if (saveRelay) changes.apiRelayAutoFallbackEnabled = nextApiRelayAutoFallbackEnabled;

    const subjectId = state.subjectId;
    const scopeKey = getAutoWatchScopeKey();
    const saved = await withBindingsLock(async () => {
      changes.autoWatchThresholds = await readJsonValueFresh(STORAGE.autoWatchThresholds, {});
      changes.opedSkips = await readJsonValueFresh(STORAGE.opedSkips, {});
      if (offsetChanged) {
        changes.longVideoEpisodeOffsets = await readJsonValueFresh(STORAGE.longVideoEpisodeOffsets, {});
        changes.longVideoEpisodeOffsets[longVideoContext.ownerKey] = nextLongVideoOffsetSeconds;
      }
      if (settings !== document.getElementById(SETTINGS_ID)) return false;
      setAutoWatchThreshold(nextAutoWatchThreshold, changes, scopeKey);
      setOpedSkipEnabled(nextOpedSkipEnabled, subjectId, changes);
      await persistDialogSettings(changes);
      return true;
    });
    if (!saved) return false;

    if (longVideoSettingsChanged) {
      state.longVideoDetectionCache = null;
      state.longVideoDetectionKeyMemo = null;
      resetAutoWatchObservationState();
      if (state.longVideoEpisodeGuessEnabled) {
        state.longVideoIdentifyDismissedKey = "";
        clearLongVideoBindingPrompt();
        maybeOfferLongVideoAutoIdentify();
      }
    }

    if (tokenInput && hasValidReplacementToken && normalizeAccessTokenInput(tokenInput.value) === replacementToken) tokenInput.value = "";
    refreshSettingsTokenHelp(settings, {
      invalidToken: hasInvalidReplacementToken,
      draftToken: hasInvalidReplacementToken ? replacementToken : "",
    });
    if (autoWatchThresholdInput && autoWatchThresholdInput.value === thresholdDraft) {
      autoWatchThresholdInput.value = String(nextAutoWatchThreshold);
      updateAutoWatchThresholdPreview(settings);
    }
    if (opedSkipSecondsInput && opedSkipSecondsInput.value === secondsDraft) opedSkipSecondsInput.value = String(nextOpedSkipSeconds);

    if (characterStripChanged || subjectInfoPanelChanged) {
      syncSubjectInfoPanel();
      syncCharacterStrip();
      layoutPanelWithoutOwningBiliDom();
    }
    refreshOpedSkipButton();
    state.error = "";
    if (tokenChanged && shouldRenderFullPanel() && state.subjectId) {
      loadSubjectBundle().catch(showError);
    }
    return true;
  }
