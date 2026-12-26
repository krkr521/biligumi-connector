  // @platform updates.js

  async function closeSettings({ discard = false } = {}) {
    const root = document.getElementById(SETTINGS_ID);
    if (!isSettingsDialogOpen(root)) return;
    if (state.inlineConfirm?.context === "settings") settleInlineConfirm(false);
    if (!discard) {
      // Escape may queue behind another save. Capture only the focused
      // duration and leave the dialog open if the user resumes typing.
      const draft = settingsDialogSnapshots.get(root);
      const duration = { revision: draft?.durationRevision };
      const active = document.activeElement;
      const capture = (field, value) => {
        // Unchanged text belongs to the last read, unless this edit
        // deliberately restores the value preceding a queued write.
        if (value != null && (value !== draft?.[field] || draft.queuedEdits.has(field) || draft.savingFields?.has(field))) {
          duration[field] = active.value;
        }
      };
      if (active?.value && active === root.querySelector("[data-role='settings-long-video-offset']")) {
        capture("longVideoEpisodeOffsets", parseTimecode(active.value));
      }
      if (active?.value && active === root.querySelector("[data-role='settings-oped-skip-seconds']")) {
        capture("opedSkipSeconds", normalizeOpedSkipSeconds(active.value));
      }
      const saving = queueApplySettingsFromDialog({ closing: true, duration });
      if (!await saving || saving !== settingsPersistQueue || draft?.tokenComposing || duration.revision !== draft?.durationRevision) return;
    }
    if (state.apiRelayRevocationPending || root !== document.getElementById(SETTINGS_ID)) return;
    state.settingsOpen = false;
    settingsDialogSnapshots.delete(root);
    removeModal();
    render();
  }

  function showSettingsSaveError(error, settings = document.getElementById(SETTINGS_ID)) {
    if (!settings || settings !== document.getElementById(SETTINGS_ID)) return;
    const notice = settings.querySelector("[data-role='settings-save-error']");
    const message = settings.querySelector("[data-role='settings-save-message']");
    if (notice && message) {
      message.textContent = `设置保存失败：${error?.message || String(error)}`;
      if (state.apiRelayRevocationPending) message.textContent += " 本页已暂停自动回退，请重试保存关闭设置。";
      notice.hidden = false;
    }
    showError(error);
  }

  async function persistDialogSettings(changes, onCommitted = null) {
    const storageNames = {
      apiRelayAutoFallbackEnabled: "apiRelayAutoFallback",
      characterStripEnabled: "characterStrip",
      subjectInfoPanelEnabled: "subjectInfoPanel",
      longVideoEpisodeGuessEnabled: "longVideoEpisodeGuess",
    };
    const fields = {};
    const values = {};
    for (const [field, value] of Object.entries(changes)) {
      const key = STORAGE[storageNames[field] || field];
      fields[key] = field;
      values[key] = typeof value === "boolean" ? (value ? "1" : "0")
        : typeof value === "object" ? JSON.stringify(value) : String(value);
    }
    const tokenSnapshot = state.token;
    const accountVersion = state.accountVersion;
    await writeSettingsValues(values, (key, storedValue) => {
      const field = fields[key];
      if (field === "token") {
        if (state.token === tokenSnapshot && state.accountVersion === accountVersion) setAccessTokenState(storedValue);
      } else if (field === "apiRelayAutoFallbackEnabled") {
        if (!changes[field]) state.apiRelayRevocationPending = false;
        syncApiRelayAutoFallbackFromStorage(storedValue);
      } else if (field === "opedSkips") {
        state.opedSkips = normalizeStoredMap(changes[field], initialOpedSkip);
      } else if (field === "autoWatchThresholds" || field === "longVideoEpisodeOffsets") {
        state[field] = normalizeStoredMap(changes[field], initialNumber);
      } else {
        state[field] = changes[field];
      }
      if (onCommitted) onCommitted(field);
    });
  }

  function setAccessTokenState(token, interrupted = false) {
    const nextToken = String(token || "");
    if (state.tokenRevision !== undefined) {
      const revision = readValue(STORAGE.tokenRevision, "", "?");
      // A legacy writer can change the token without touching an existing tag.
      interrupted = interrupted || revision !== state.tokenRevision;
      state.tokenRevision = revision;
    }
    if (!interrupted && nextToken === state.token) return false;
    state.token = nextToken;
    state.subjectBundleContext = null;
    state.username = "";
    state.accountId = null;
    state.syncHistory = {};
    state.accountVersion = (state.accountVersion || 0) + 1;
    for (const scope of state.collectionWriteScopes.values()) scope.closed = true;
    state.collectionWriteScopes.clear();
    state.collectionWrites.clear();
    subjectBundleRequests.clear();
    state.busy = false;
    state.busyOwner = null;
    state.collectionEditContext = null;
    state.collectionRefreshContext = null;
    state.collectionDeleteConfirmContext = null;
    resetAutoWatchObservationState();
    state.autoWatchFailures = {};
    state.collection = null;
    state.collectionStatusKnown = false;
    state.episodeCollections = [];
    state.pendingCollection = null;
    state.ratingWrite = null;
    state.autoEpisodeSyncing = false;
    state.autoEpisodeSyncLastKey = "";
    state.autoWatchAuthBlocked = false;
    state.collectionEditorOpen = false;
    state.collectionEditorContext = null;
    pendingRequests.clear();
    state.apiRelayRetryNotice = null;
    if (state.apiRelayPrompt) removeBgmApiRelayPrompt();
    // Retire choices owned by the previous session without dismissing
    // unrelated settings confirmations or replacing their form.
    if (state.longVideoBindingPrompt?.isCurrentRequest && !state.longVideoBindingPrompt.isCurrentRequest()) clearLongVideoBindingPrompt();
    if (state.inlineConfirm?.isCurrent && !state.inlineConfirm.isCurrent()) settleInlineConfirm(false);
    return true;
  }

  function syncAccessTokenFromStorage(token, interrupted = false) {
    if (!setAccessTokenState(token, interrupted)) return;
    const settings = document.getElementById(SETTINGS_ID);
    const snapshot = settingsDialogSnapshots.get(settings);
    const input = settings?.querySelector("[data-role='settings-token']");
    if (snapshot) {
      delete snapshot.pendingTokenClear;
      // A failed replacement must not be retried by the next unrelated save.
      // The extension can notify us of our own write before its callback.
      if (snapshot.savingToken !== token && !snapshot.tokenComposing) {
        delete snapshot.tokenDraftAccountVersion;
        if (input && isValidAccessToken(input.value)) {
          input.value = "";
          snapshot.tokenDraftRevision = (snapshot.tokenDraftRevision || 0) + 1;
        }
      }
    }
    refreshSettingsTokenHelp(settings, { draftToken: input?.value });
    render();
    if (!state.routeRefreshPending && shouldRenderFullPanel() && state.subjectId) loadSubjectBundle().catch(showError);
  }

  function beginApiRelayRevocation() {
    state.apiRelayRevocationPending = true;
    syncApiRelayAutoFallbackFromStorage("0");
  }

  function syncAutoWatchThresholdsFromStorage(value) {
    const stored = value == null ? {} : typeof value === "string" ? tryParseJson(value) : null;
    if (!isInitialRecord(stored)) return;
    applyStoredAutoWatchThresholds(stored);
  }

  function applyStoredAutoWatchThresholds(stored) {
    state.autoWatchThresholds = normalizeStoredMap(stored, initialNumber);
    if (!state.settingsOpen) return;
    const settings = document.getElementById(SETTINGS_ID);
    const snapshot = settings && settingsDialogSnapshots.get(settings);
    const input = settings?.querySelector("[data-role='settings-auto-watch-threshold']");
    // Update the baseline with the displayed value so closing the dialog
    // cannot write it back over a later change made in a different tab.
    if (!snapshot || snapshot.ownerPending || !input) return;
    const threshold = normalizeAutoWatchThreshold(state.autoWatchThresholds[snapshot.scopeKey]);
    if (snapshot.deferSettingUpdate?.("autoWatchThresholds", threshold) || input.value !== String(snapshot.autoWatchThresholds)) return;
    snapshot.autoWatchThresholds = threshold;
    input.value = String(snapshot.autoWatchThresholds);
    updateAutoWatchThresholdPreview(settings);
  }

  function bindLongVideoChanges() {
    let revision = 0, queued = false;
    const keys = [STORAGE.longVideoEpisodeModes, STORAGE.longVideoEpisodeVideoOffsets,
      STORAGE.longVideoEpisodeOffsets, STORAGE.longVideoEpisodeGuess];
    const parse = (key, value) => {
      if (key === STORAGE.longVideoEpisodeGuess) {
        if (value == null || value === "0" || value === "1") return { longVideoEpisodeGuessEnabled: value === "1" };
        return;
      }
      const stored = value == null ? {} : tryParseJson(value);
      if (!isInitialRecord(stored)) return;
      if (key === STORAGE.longVideoEpisodeModes) return { longVideoEpisodeModes: normalizeStoredMap(stored, initialBoolean) };
      const field = key === STORAGE.longVideoEpisodeVideoOffsets ? "longVideoEpisodeVideoOffsets" : "longVideoEpisodeOffsets";
      return { [field]: normalizeStoredMap(stored, initialNumber) };
    };
    const active = () => !state.routeRefreshPending && !!getLongVideoLegacyDecisionKey()
      && state.routeSelectionKey === getCurrentRouteSelectionKey() && !isVideoCollectionSelectionAheadOfRoute();
    const signature = (values = {}) => {
      const mode = getStoredLongVideoEpisodeModeDecision(values.longVideoEpisodeModes);
      const auto = mode == null && getLongVideoDurationSeconds(getActiveVideoElement()) > LONG_VIDEO_MIN_DURATION_SECONDS
        && (values.longVideoEpisodeGuessEnabled ?? state.longVideoEpisodeGuessEnabled);
      if (!(mode ?? getLongVideoEpisodeModeDecision())) return JSON.stringify([mode, auto]);
      const video = getLongVideoVideoOffsetSeconds(values.longVideoEpisodeVideoOffsets);
      const offset = video?.seconds ?? getLongVideoOffsetSeconds(getLongVideoOwnerKey(), values.longVideoEpisodeOffsets);
      return JSON.stringify([mode, auto, video?.seconds, offset]);
    };
    const schedule = () => {
      if (queued) return;
      queued = true;
      let seen = revision;
      withBindingsLock(async () => {
        seen = revision;
        const values = await Promise.all(keys.map(async key =>
          parse(key, await readValueFresh(key, key === STORAGE.longVideoEpisodeGuess ? "0" : "{}"))));
        if (seen !== revision) return;
        const before = active() && signature();
        Object.assign(state, ...values);
        if (state.settingsOpen) syncLongVideoSettingsDraft();
        if (!before || before === signature()) return;
        state.longVideoDetectionCache = null;
        state.longVideoDetectionKeyMemo = null;
        const prompt = state.longVideoBindingPrompt;
        if (prompt?.mode === "identify" && !prompt.saving && getStoredLongVideoEpisodeModeDecision() != null) {
          clearLongVideoBindingPrompt();
        }
        refreshVideoAutoProgressMode();
      }).catch(() => {}).finally(() => {
        queued = false;
        if (seen !== revision) schedule();
      });
    };
    return (key, before, after) => {
      // Even an intervening switch that is already reversed retires old
      // playback. A per-video start masks changes to the owner's default.
      if (state.subjectId && active()) {
        const previous = parse(key, before), next = parse(key, after);
        const current = signature();
        if (previous && next && signature(previous) === current && signature(next) !== current) resetAutoWatchObservationState();
      }
      revision++;
      schedule();
    };
  }

  function syncLongVideoSettingsDraft() {
    const settings = document.getElementById(SETTINGS_ID);
    const snapshot = settings && settingsDialogSnapshots.get(settings);
    if (!snapshot) return;
    const offset = settings.querySelector("[data-role='settings-long-video-offset']");
    if (offset && snapshot.ownerKey) {
      const seconds = getLongVideoOffsetSeconds(snapshot.ownerKey);
      if (seconds !== snapshot.longVideoEpisodeOffsets && !snapshot.deferSettingUpdate?.("longVideoEpisodeOffsets", seconds)) {
        // A shorthand may still be in progress. Recheck on blur even
        // if undo restores the original text without a change event.
        if (offset === document.activeElement && offset.value !== formatTimecode(snapshot.longVideoEpisodeOffsets)) {
          offset.addEventListener("blur", syncLongVideoSettingsDraft, { once: true });
        } else if (parseTimecode(offset.value) === snapshot.longVideoEpisodeOffsets) {
          snapshot.longVideoEpisodeOffsets = seconds;
          offset.value = formatTimecode(seconds);
        }
      }
    }
    const guess = settings.querySelector("[data-role='settings-long-video-episode-guess']");
    if (guess && !snapshot.deferSettingUpdate?.("longVideoEpisodeGuessEnabled", state.longVideoEpisodeGuessEnabled)
      && guess.checked === snapshot.longVideoEpisodeGuessEnabled) {
      snapshot.longVideoEpisodeGuessEnabled = guess.checked = state.longVideoEpisodeGuessEnabled;
    }
    refreshLongVideoSettingsHelp(settings);
  }

  function syncOpedSkipFromStorage(key, value) {
    const globalSeconds = key === STORAGE.opedSkipSeconds;
    if (globalSeconds) {
      const seconds = value == null ? DEFAULT_OPED_SKIP_SECONDS : initialNumber(value);
      if (seconds === undefined) return;
      state.opedSkipSeconds = normalizeOpedSkipSeconds(seconds);
    } else {
      const stored = value == null ? {} : typeof value === "string" ? tryParseJson(value) : null;
      if (!isInitialRecord(stored)) return;
      state.opedSkips = normalizeStoredMap(stored, initialOpedSkip);
    }
    refreshOpedSkipButton();

    // The open dialog can belong to a different subject from the player.
    const settings = document.getElementById(SETTINGS_ID);
    const snapshot = settings && settingsDialogSnapshots.get(settings);
    if (!snapshot) return;
    if (globalSeconds) {
      if (snapshot.deferSettingUpdate?.("opedSkipSeconds", state.opedSkipSeconds)) return;
      const input = settings.querySelector("[data-role='settings-oped-skip-seconds']");
      if (!input || input.value !== String(snapshot.opedSkipSeconds)) return;
      snapshot.opedSkipSeconds = state.opedSkipSeconds;
      input.value = String(snapshot.opedSkipSeconds);
    } else {
      const enabled = getOpedSkipConfig(snapshot.subjectId).enabled;
      if (snapshot.deferSettingUpdate?.("opedSkips", enabled)) return;
      const mode = settings.querySelector("[data-role='settings-oped-skip-mode']");
      if (mode) mode.textContent = getOpedSkipModeLabel(snapshot.subjectId);
      const input = settings.querySelector("[data-role='settings-oped-skip-enabled']");
      if (!input || input.checked !== snapshot.opedSkips) return;
      snapshot.opedSkips = enabled;
      input.checked = snapshot.opedSkips;
    }
  }

  function syncApiRelayAutoFallbackFromStorage(value) {
    // A delayed enable notification must not undo a failed or in-flight revocation.
    state.apiRelayAutoFallbackEnabled = !state.apiRelayRevocationPending && value === "1";
    const settings = document.getElementById(SETTINGS_ID);
    const input = settings?.querySelector("[data-role='settings-api-relay-auto-fallback']");
    if (input) {
      input.checked = state.apiRelayAutoFallbackEnabled;
      input.disabled = state.apiRelayRevocationPending;
    }
    const discard = settings?.querySelector("[data-action='settings-discard']");
    if (discard) discard.disabled = state.apiRelayRevocationPending;
  }

  // @platform bind-access-token-changes.js

  function getApiRelayAutoFallbackSetting(input) {
    if (state.apiRelayAutoFallbackConfirmationPending) return state.apiRelayAutoFallbackEnabled;
    return Boolean(input && input.checked);
  }

  // @shared apply-settings-from-dialog.js

  function normalizeAccessTokenInput(value) {
    return String(value == null ? "" : value).trim();
  }

  function isValidAccessToken(value) {
    const token = normalizeAccessTokenInput(value);
    // Bangumi stores access tokens as varchar(40); reject short/partial input.
    return token.length === BANGUMI_ACCESS_TOKEN_LENGTH && !/\s/.test(token);
  }

  // @shared reset-settings-to-defaults.js

  // @platform reset-settings-to-defaults.js

  function renderSettingsInlineConfirm() {
    const pending = state.inlineConfirm;
    if (!pending || pending.context !== "settings") return "";
    return `
      <div class="biligumi-settings-confirm-card" data-action="noop" role="alertdialog" aria-modal="true" aria-label="确认操作">
        <div class="biligumi-settings-confirm-text">${escapeHtml(pending.message)}</div>
        <div class="biligumi-settings-confirm-actions">
          <button type="button" class="biligumi-button" data-action="inline-confirm-cancel">${escapeHtml(pending.cancelLabel)}</button>
          <button type="button" class="biligumi-button ${pending.danger ? "danger" : "primary"}" data-action="inline-confirm-accept">${escapeHtml(pending.confirmLabel)}</button>
        </div>
      </div>
    `;
  }

  function mountSettingsInlineConfirm() {
    const settings = document.getElementById(SETTINGS_ID);
    if (!settings) return;
    removeSettingsInlineConfirm();
    const overlay = document.createElement("div");
    overlay.className = "biligumi-settings-confirm-overlay";
    overlay.dataset.action = "inline-confirm-cancel";
    overlay.innerHTML = renderSettingsInlineConfirm();
    settings.appendChild(overlay);
    focusInlineConfirmButton();
  }

  function removeSettingsInlineConfirm() {
    const settings = document.getElementById(SETTINGS_ID);
    const overlay = settings && settings.querySelector(".biligumi-settings-confirm-overlay");
    if (overlay) overlay.remove();
  }

  function trapSettingsInlineConfirmFocus(event, wrapper) {
    if (!event || event.key !== "Tab" || !state.inlineConfirm || state.inlineConfirm.context !== "settings") return false;
    const overlay = wrapper && wrapper.querySelector
      ? wrapper.querySelector(".biligumi-settings-confirm-overlay")
      : null;
    const buttons = overlay && overlay.querySelectorAll
      ? Array.from(overlay.querySelectorAll(".biligumi-settings-confirm-actions .biligumi-button:not([disabled])"))
      : [];
    if (!buttons.length) return false;
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    const active = document.activeElement;
    if (event.shiftKey ? active !== first : active !== last) return false;
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return true;
  }

  // @shared refresh-settings-token-help.js

  function openWhitelistSpace(target) {
    const url = target && target.dataset ? String(target.dataset.url || "") : "";
    if (!url) return;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function deleteWhitelistSettingItem(target) {
    const settings = document.getElementById(SETTINGS_ID);
    let row = target && target.closest ? target.closest("[data-role='settings-whitelist-row']") : null;
    if (!settings || !row) return;
    const value = String(row.dataset.value || "").trim();
    const label = value || "这条白名单";
    if (!(await requestInlineConfirm({ context: "settings", danger: true, message: `确定删除白名单「${label}」吗？` }))) return;
    if (settings !== document.getElementById(SETTINGS_ID)) return;
    const token = stripWhitelistComment(value);
    // An earlier save may have refreshed the list during confirmation.
    if (row.isConnected === false) {
      row = Array.from(settings.querySelectorAll("[data-role='settings-whitelist-row']"))
        .find(candidate => stripWhitelistComment(candidate.dataset.value) === token);
      if (!row) return;
    }
    const sibling = row.nextSibling;
    const parent = row.parentNode;
    row.remove();
    // Confirmation returned focus to the deleted button. Keep Escape and Tab in the dialog.
    if (!settings.contains(document.activeElement)) settings.focus({ preventScroll: true });
    syncSettingsWhitelistInput(settings);
    const saved = await queueApplySettingsFromDialog();
    if (settings !== document.getElementById(SETTINGS_ID)) return;
    // GM may already have committed the removal before a later key failed.
    // Restoring that row would turn a label retry into an unintended addition.
    if (!saved && state.whitelist.includes(token)) {
      if (parent && parent.isConnected) parent.insertBefore(row, sibling && sibling.parentNode === parent ? sibling : null);
      syncSettingsWhitelistInput(settings);
      refreshSavedWhitelist(settings);
      return;
    }
    const list = settings.querySelector("[data-role='settings-whitelist-list']");
    // A later queued deletion may still need this list for rollback.
    if (list && !state.whitelist.length && !list.querySelector("[data-role='settings-whitelist-row']")) {
      list.replaceWith(createWhitelistEmptyNode());
    }
    if (!saved) return;
    state.message = `已删除白名单。当前共 ${state.whitelist.length} 项。`;
    state.error = "";
    render();
  }

  function syncSettingsWhitelistInput(settings) {
    const whitelistInput = settings.querySelector("[data-role='settings-whitelist']");
    if (!whitelistInput) return;
    const rows = Array.from(settings.querySelectorAll("[data-role='settings-whitelist-row']"));
    whitelistInput.value = rows
      .map((row) => String(row.dataset.value || "").trim())
      .filter(Boolean)
      .join("\n");
  }

  function refreshSavedWhitelist(settings) {
    const input = settings.querySelector("[data-role='settings-whitelist']");
    const snapshot = getSettingsDialogSnapshot(settings);
    // Reflect rows merged from other tabs only once the current draft has
    // been saved or rolled back. A later queued edit still needs its baseline.
    if (!input || input.value !== snapshot.whitelist || snapshot.whitelistLabelsPending) return;
    const merged = formatWhitelistForSettings();
    if (merged === input.value) return;
    const list = settings.querySelector("[data-role='settings-whitelist-list']")
      || settings.querySelector("[data-role='settings-whitelist-empty']");
    if (list) list.outerHTML = renderWhitelistSettingsList();
    input.value = merged;
    snapshot.whitelist = merged;
  }

  function createWhitelistEmptyNode() {
    const node = document.createElement("div");
    node.className = "biligumi-whitelist-empty";
    node.dataset.role = "settings-whitelist-empty";
    node.textContent = "白名单为空。";
    return node;
  }
