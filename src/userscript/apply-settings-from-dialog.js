  function applySettingsFromDialog({ saveRelay = false } = {}) {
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
    const opedSkipHotkeyInput = settings.querySelector("[data-role='settings-oped-skip-hotkey']");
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
    const nextOpedSkipHotkey = normalizeHotkey(opedSkipHotkeyInput && opedSkipHotkeyInput.dataset.hotkey || opedSkipHotkeyInput && opedSkipHotkeyInput.value);
    const tokenChanged = nextToken !== state.token;
    const characterStripChanged = nextCharacterStripEnabled !== state.characterStripEnabled;
    const subjectInfoPanelChanged = nextSubjectInfoPanelEnabled !== state.subjectInfoPanelEnabled;
    const normalizedLongVideoOffsetSeconds = normalizeLongVideoOffsetSeconds(nextLongVideoOffsetSeconds);
    const longVideoSettingsChanged = nextLongVideoEpisodeGuessEnabled !== state.longVideoEpisodeGuessEnabled
      || Boolean(longVideoContext.ownerKey
        && normalizedLongVideoOffsetSeconds !== normalizeLongVideoOffsetSeconds(state.longVideoEpisodeOffsets[longVideoContext.ownerKey]));

    setAccessTokenState(nextToken);
    if (saveRelay) state.apiRelayAutoFallbackEnabled = nextApiRelayAutoFallbackEnabled;
    state.characterStripEnabled = nextCharacterStripEnabled;
    state.subjectInfoPanelEnabled = nextSubjectInfoPanelEnabled;
    state.longVideoEpisodeGuessEnabled = nextLongVideoEpisodeGuessEnabled;
    if (longVideoContext.ownerKey) {
      state.longVideoEpisodeOffsets = {
        ...state.longVideoEpisodeOffsets,
        [longVideoContext.ownerKey]: normalizedLongVideoOffsetSeconds,
      };
    }
    const parsedWhitelist = parseWhitelistInput(String(whitelistInput && whitelistInput.value || ""));
    state.whitelist = parsedWhitelist.items;
    state.whitelistLabels = pruneWhitelistLabels({ ...state.whitelistLabels, ...parsedWhitelist.labels }, state.whitelist);
    setAutoWatchThreshold(nextAutoWatchThreshold);
    state.opedSkipSeconds = nextOpedSkipSeconds;
    setOpedSkipEnabled(nextOpedSkipEnabled);
    state.opedSkipHotkey = nextOpedSkipHotkey;

    if (hasValidReplacementToken) writeValue(STORAGE.token, nextToken);
    if (saveRelay) writeValue(STORAGE.apiRelayAutoFallback, state.apiRelayAutoFallbackEnabled ? "1" : "0");
    writeListValue(STORAGE.whitelist, state.whitelist);
    writeJsonValue(STORAGE.whitelistLabels, state.whitelistLabels);
    writeValue(STORAGE.characterStrip, state.characterStripEnabled ? "1" : "0");
    writeValue(STORAGE.subjectInfoPanel, state.subjectInfoPanelEnabled ? "1" : "0");
    writeValue(STORAGE.longVideoEpisodeGuess, state.longVideoEpisodeGuessEnabled ? "1" : "0");
    writeJsonValue(STORAGE.longVideoEpisodeOffsets, state.longVideoEpisodeOffsets);
    writeJsonValue(STORAGE.autoWatchThresholds, state.autoWatchThresholds);
    writeJsonValue(STORAGE.opedSkips, state.opedSkips);
    writeValue(STORAGE.opedSkipSeconds, String(state.opedSkipSeconds));
    writeValue(STORAGE.opedSkipHotkey, state.opedSkipHotkey);

    if (longVideoSettingsChanged) {
      state.longVideoDetectionCache = null;
      resetAutoWatchObservationState();
      if (state.longVideoEpisodeGuessEnabled) {
        state.longVideoIdentifyDismissedKey = "";
        clearLongVideoBindingPrompt();
        maybeOfferLongVideoAutoIdentify();
      }
    }

    if (tokenInput && hasValidReplacementToken) tokenInput.value = "";
    refreshSettingsTokenHelp(settings, {
      invalidToken: hasInvalidReplacementToken,
      draftToken: hasInvalidReplacementToken ? replacementToken : "",
    });
    if (autoWatchThresholdInput) {
      autoWatchThresholdInput.value = String(nextAutoWatchThreshold);
      updateAutoWatchThresholdPreview(settings);
    }
    if (opedSkipSecondsInput) opedSkipSecondsInput.value = String(nextOpedSkipSeconds);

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
