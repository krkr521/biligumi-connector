  function getSettingsDialogSnapshot(settings) {
    // Compare against what this dialog displayed, even if another tab changes
    // storage or a listener updates local state while the dialog stays open.
    if (!settingsDialogSnapshots.has(settings)) {
      const { ownerKey, offsetSeconds } = getLongVideoSettingsContext();
      const scopeKey = getAutoWatchScopeKey();
      const ownerPending = Boolean(state.waitingForOwnerCard);
      settingsDialogSnapshots.set(settings, {
        ownerPending, ownerKey: ownerPending ? "" : ownerKey, scopeKey: ownerPending ? "" : scopeKey, subjectId: state.subjectId,
        whitelist: formatWhitelistForSettings(),
        characterStripEnabled: state.characterStripEnabled,
        subjectInfoPanelEnabled: state.subjectInfoPanelEnabled,
        longVideoEpisodeGuessEnabled: state.longVideoEpisodeGuessEnabled,
        opedSkipSeconds: state.opedSkipSeconds,
        opedSkipHotkey: readSettingsHotkey(settings),
        // Only the displayed entry of each scoped map belongs to this draft.
        longVideoEpisodeOffsets: offsetSeconds,
        autoWatchThresholds: getAutoWatchThreshold(),
        opedSkips: getOpedSkipConfig().enabled,
        queuedEdits: new Map(),
        resetting(field) {
          // A failed reset protects only the defaults still awaiting retry.
          return Object.hasOwn(this.queuedReset || {}, field) || Object.hasOwn(this.pendingReset?.defaults || {}, field);
        },
        deferSettingUpdate(field, value) {
          if (this.resetting(field)) return true;
          if (!this.queuedEdits.has(field) && !this.savingFields?.has(field)) return false;
          this[field] = value;
          return true;
        },
      });
    }
    return settingsDialogSnapshots.get(settings);
  }

  async function applySettingsFromDialog({ saveRelay = false, closing = false, duration, edited, editedValue } = {}) {
    const settings = document.getElementById(SETTINGS_ID);
    if (!isSettingsDialogOpen(settings)) return false;

    // Relay consent is a single independent write. A failed revocation stays
    // pending through unrelated saves and must succeed before close can proceed.
    if (saveRelay || (closing && state.apiRelayRevocationPending)) {
      const input = settings.querySelector("[data-role='settings-api-relay-auto-fallback']");
      const enabled = !state.apiRelayRevocationPending && getApiRelayAutoFallbackSetting(input);
      if (saveRelay && !enabled) return false; // superseded by a queued revocation
      await persistDialogSettings({ apiRelayAutoFallbackEnabled: enabled });
      state.error = "";
      if (saveRelay) return true;
      if (settings !== document.getElementById(SETTINGS_ID)) return false;
    }

    const snapshot = getSettingsDialogSnapshot(settings);
    if (closing && snapshot.pendingTokenClear) {
      await clearSavedAccessToken(settings);
      if (settings !== document.getElementById(SETTINGS_ID)) return false;
    }
    const tokenInput = settings.querySelector("[data-role='settings-token']");
    const whitelistInput = settings.querySelector("[data-role='settings-whitelist']");
    const characterStripInput = settings.querySelector("[data-role='settings-character-strip']");
    const subjectInfoPanelInput = settings.querySelector("[data-role='settings-subject-info-panel']");
    const longVideoEpisodeGuessInput = settings.querySelector("[data-role='settings-long-video-episode-guess']");
    const longVideoOffsetInput = settings.querySelector("[data-role='settings-long-video-offset']");
    const autoWatchThresholdInput = settings.querySelector("[data-role='settings-auto-watch-threshold']");
    const opedSkipEnabledInput = settings.querySelector("[data-role='settings-oped-skip-enabled']");
    const opedSkipSecondsInput = settings.querySelector("[data-role='settings-oped-skip-seconds']");
    const replacementToken = normalizeAccessTokenInput(tokenInput && tokenInput.value);
    const hasValidReplacementToken = !snapshot.tokenComposing && isValidAccessToken(replacementToken);
    const tokenRevision = snapshot.tokenDraftRevision;
    const originalToken = state.token;
    const accountVersion = snapshot.tokenDraftAccountVersion ?? state.accountVersion;
    const sameDraft = () => snapshot.tokenDraftRevision === tokenRevision
      && normalizeAccessTokenInput(tokenInput?.value) === replacementToken;
    const sameAccount = () => state.token === originalToken && state.accountVersion === accountVersion;
    // A save queued before typing started must not treat a prefix as a
    // complete duration. A change event owns its committed value, even if
    // the user has already started typing a new one in the same control.
    const durationDraft = (field, input) => {
      if (!input || snapshot.queuedEdits.has(field)) return;
      if (edited === field) return editedValue ?? input.value;
      const resumed = duration && duration.revision !== snapshot.durationRevision;
      if (resumed && Object.hasOwn(duration, field)) return duration[field];
      if (input !== document.activeElement || (closing && !resumed)) return input.value;
    };
    const parsedOffsetSeconds = parseTimecode(durationDraft("longVideoEpisodeOffsets", longVideoOffsetInput));
    // Keep custom validity in sync with parse result — do not clear it first.
    // The offset blur handler reports validity; clearing here would flash/wipe
    // the message immediately after reportValidity().
    if (longVideoOffsetInput) {
      const offsetIsInvalid = Boolean(snapshot.ownerKey) && parseTimecode(longVideoOffsetInput.value) === null;
      longVideoOffsetInput.setCustomValidity(
        offsetIsInvalid ? "首集开始时间格式无效，请填写 02:00:00、120:00 或 120 分钟。" : "",
      );
    }
    const secondsDraft = durationDraft("opedSkipSeconds", opedSkipSecondsInput);
    const thresholdDraft = autoWatchThresholdInput?.value;
    const draft = {
      whitelist: whitelistInput?.value ?? snapshot.whitelist,
      characterStripEnabled: characterStripInput?.checked ?? snapshot.characterStripEnabled,
      subjectInfoPanelEnabled: subjectInfoPanelInput?.checked ?? snapshot.subjectInfoPanelEnabled,
      longVideoEpisodeGuessEnabled: longVideoEpisodeGuessInput?.checked ?? snapshot.longVideoEpisodeGuessEnabled,
      // A cleared or incomplete number is exposed as "". Converting it to
      // zero would overwrite the saved duration with the one-second minimum.
      opedSkipSeconds: secondsDraft ? normalizeOpedSkipSeconds(secondsDraft) : snapshot.opedSkipSeconds,
      opedSkipHotkey: readSettingsHotkey(settings),
      longVideoEpisodeOffsets: snapshot.ownerKey && parsedOffsetSeconds !== null
        ? normalizeLongVideoOffsetSeconds(parsedOffsetSeconds) : snapshot.longVideoEpisodeOffsets,
      autoWatchThresholds: autoWatchThresholdInput && !snapshot.ownerPending ? normalizeAutoWatchThreshold(thresholdDraft) : snapshot.autoWatchThresholds,
      opedSkips: opedSkipEnabledInput?.checked ?? snapshot.opedSkips,
    };
    // This save may be ahead of a confirmed reset in the queue, while
    // the form already contains edits made after that reset. Leave those
    // fields for the reset and the following saves. Other drafts still apply.
    const resetting = snapshot.queuedReset || {};
    const changes = Object.fromEntries(Object.entries(draft).filter(([field, value]) =>
      value !== snapshot[field] && !Object.hasOwn(resetting, field)));
    if (hasValidReplacementToken && replacementToken !== originalToken) changes.token = replacementToken;
    if (Object.keys(changes).length || snapshot.whitelistLabelsPending) {
      const persist = async () => {
        let whitelist;
        if ("whitelist" in changes || snapshot.whitelistLabelsPending) {
          whitelist = await prepareWhitelistUpdate(snapshot.whitelist, draft.whitelist);
          if ("whitelist" in changes) changes.whitelist = whitelist.items;
          changes.whitelistLabels = whitelist.labels;
        }
        if ("autoWatchThresholds" in changes) {
          changes.autoWatchThresholds = await readJsonValueFresh(STORAGE.autoWatchThresholds, {});
          setAutoWatchThreshold(draft.autoWatchThresholds, changes, snapshot.scopeKey);
        }
        if ("opedSkips" in changes) {
          changes.opedSkips = await readJsonValueFresh(STORAGE.opedSkips, {});
          // One map holds the global switch, this subject's switch and its
          // duration override. A later toggle supersedes just one of them.
          if (snapshot.pendingReset?.defaults.opedSkips) applyOpedSkipDefaults(changes, snapshot.pendingReset.subjectId);
          setOpedSkipEnabled(draft.opedSkips, snapshot.subjectId, changes);
        }
        if ("longVideoEpisodeOffsets" in changes) {
          changes.longVideoEpisodeOffsets = await readJsonValueFresh(STORAGE.longVideoEpisodeOffsets, {});
          changes.longVideoEpisodeOffsets[snapshot.ownerKey] = draft.longVideoEpisodeOffsets;
        }
        // A paste can be withdrawn while waiting for the lock. Also check
        // storage here, since another tab's account change may not have
        // reached its listener yet. Keep unrelated settings in this save.
        if ("token" in changes) {
          const canReplace = () => sameDraft() && sameAccount() && settings === document.getElementById(SETTINGS_ID);
          if (canReplace()) {
            const stored = await readValueFresh(STORAGE.token, "");
            if (sameAccount() && stored !== originalToken) syncAccessTokenFromStorage(stored);
            if (canReplace()) await cancelDeleteLoginForTokenChange(canReplace);
          }
          if (!canReplace()) delete changes.token;
        }
        if (settings !== document.getElementById(SETTINGS_ID)) return false;
        if (!Object.keys(changes).length) return true;
        // GM commits one key at a time. Keep failed fields dirty and never
        // treat a newer edit made during the write as already persisted.
        const committed = (field) => {
          if (Object.hasOwn(draft, field)) snapshot[field] = draft[field];
          if (snapshot.pendingReset) delete snapshot.pendingReset.defaults[field];
          // The userscript can commit the list and fail on its labels.
          if (field === "whitelist") snapshot.whitelistLabelsPending = true;
          if (field === "whitelistLabels") {
            state.whitelist = whitelist.items;
            snapshot.whitelistLabelsPending = false;
          }
        };
        if ("token" in changes) snapshot.savingToken = changes.token;
        try {
          await persistDialogSettings(changes, committed);
          // A second paste during our own write belongs to the new account.
          if ("token" in changes && state.token === replacementToken && state.accountVersion === accountVersion + 1) {
            snapshot.tokenDraftAccountVersion = state.accountVersion;
          }
        } finally {
          delete snapshot.savingToken;
        }
        return true;
      };
      // A second edit may return to the displayed baseline while this save
      // waits for the lock. Keep the input but compare it against the peer's
      // value if our write fails. Each successful commit sets its own baseline.
      snapshot.savingFields = new Set(Object.keys(changes));
      let saved;
      try {
        saved = await withBindingsLock(persist);
      } finally {
        delete snapshot.savingFields;
      }
      if (!saved || settings !== document.getElementById(SETTINGS_ID)) return false;
      if ("whitelistLabels" in changes) refreshSavedWhitelist(settings);
      const reset = snapshot.pendingReset;
      if (reset && !reset.checkRelay && !Object.keys(reset.defaults).length) finishSettingsReset(settings, snapshot, true);
    }
    if (closing && snapshot.pendingReset) {
      await persistSettingsReset(settings, snapshot);
      if (settings !== document.getElementById(SETTINGS_ID)) return false;
    }
    if (closing && !Object.keys(changes).length) return true;

    if ("longVideoEpisodeGuessEnabled" in changes || "longVideoEpisodeOffsets" in changes) {
      state.longVideoDetectionCache = null;
      state.longVideoDetectionKeyMemo = null;
      resetAutoWatchObservationState();
      // A manual bind may target a different subject. Keep its prompt and
      // request guard intact when the user changes the automatic default.
      if (state.longVideoEpisodeGuessEnabled && state.longVideoBindingPrompt?.mode !== "bind") {
        state.longVideoIdentifyDismissedKey = "";
        clearLongVideoBindingPrompt();
        maybeOfferLongVideoAutoIdentify();
      }
    }

    if (tokenInput && hasValidReplacementToken && sameDraft()) tokenInput.value = "";
    refreshSettingsTokenHelp(settings, { draftToken: tokenInput?.value });
    if (autoWatchThresholdInput && autoWatchThresholdInput.value === thresholdDraft) {
      autoWatchThresholdInput.value = String(draft.autoWatchThresholds);
      updateAutoWatchThresholdPreview(settings);
    }
    if (opedSkipSecondsInput && !snapshot.queuedReset && opedSkipSecondsInput.value === secondsDraft
      && (secondsDraft || document.activeElement !== opedSkipSecondsInput)) {
      // Clearing or undoing the edit may have left the field unchanged
      // while another tab committed a new value.
      if (!snapshot.resetting("opedSkipSeconds")) snapshot.opedSkipSeconds = state.opedSkipSeconds;
      opedSkipSecondsInput.value = String(snapshot.opedSkipSeconds);
    }

    if ("characterStripEnabled" in changes || "subjectInfoPanelEnabled" in changes) {
      if (changes.subjectInfoPanelEnabled && state.subjectId) {
        refreshSubjectInfoLinksInBackground(state.subjectId);
      }
      syncSubjectInfoPanel();
      syncCharacterStrip();
      layoutPanelWithoutOwningBiliDom();
    }
    refreshOpedSkipButton();
    state.error = "";
    if ("token" in changes && state.token === replacementToken && shouldRenderFullPanel() && state.subjectId) {
      loadSubjectBundle().catch(showError);
    }
    return true;
  }
