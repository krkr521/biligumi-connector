  function bindModalEvents(wrapper) {
    wrapper.addEventListener("pointerdown", handleModalPointerDown, true);
    wrapper.addEventListener("pointerup", handleModalPointerUp, true);

    // Bubble-phase Escape-to-close (settings/collection). Runs after inner
    // capture-phase handlers (e.g. OP/ED hotkey input clears on Escape and
    // stops propagation), so those keep their behavior.
    wrapper.addEventListener("keydown", (event) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (trapSettingsInlineConfirmFocus(event, wrapper)) {
        event.stopPropagation();
        return;
      }
      if (event.key === "Tab" && state.inlineConfirm?.context !== "settings") {
        // The editor's checked type is the sole tab stop in its radio group.
        // Recovery buttons can appear or disappear while the dialog is open.
        const controls = Array.from(wrapper.querySelectorAll("button:enabled, input:enabled, textarea:enabled, select:enabled, a[href]"))
          .filter(node => node.tabIndex >= 0 && (node.type !== "radio" || node.checked) && node.getClientRects().length);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (!first || document.activeElement === wrapper || document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault();
          event.stopPropagation();
          (event.shiftKey ? last : first)?.focus();
        }
        return;
      }
      if (event.key !== "Escape") return;
      if (state.inlineConfirm && state.inlineConfirm.context === "settings") {
        event.stopPropagation();
        settleInlineConfirm(false);
      } else if (state.collectionEditorOpen) {
        event.stopPropagation();
        closeCollectionEditor();
      } else if (state.settingsOpen) {
        event.stopPropagation();
        closeSettings();
      }
    });

    const editStars = wrapper.querySelector("[data-role='edit-rate-stars']");
    if (editStars) {
      editStars.addEventListener("mouseover", (event) => {
        const star = event.target.closest("[data-action='edit-rate'][data-rate]");
        if (star) previewEditorRate(Number(star.dataset.rate));
      });
      editStars.addEventListener("focusin", (event) => {
        const star = event.target.closest("[data-action='edit-rate'][data-rate]");
        if (star) previewEditorRate(Number(star.dataset.rate));
      });
      editStars.addEventListener("mouseout", (event) => {
        if (event.relatedTarget && editStars.contains(event.relatedTarget)) return;
        restoreEditorRatePreview();
      });
      editStars.addEventListener("focusout", (event) => {
        if (event.relatedTarget && editStars.contains(event.relatedTarget)) return;
        restoreEditorRatePreview();
      });
    }

    const commentInput = wrapper.querySelector("[data-role='edit-comment']");
    if (commentInput) {
      commentInput.addEventListener("input", () => updateCollectionCommentCounter(wrapper));
      updateCollectionCommentCounter(wrapper);
    }

    const autoWatchThresholdInput = wrapper.querySelector("[data-role='settings-auto-watch-threshold']");
    if (autoWatchThresholdInput) {
      autoWatchThresholdInput.addEventListener("input", () => {
        updateAutoWatchThresholdPreview(wrapper);
        queueApplySettingsFromDialog({ edited: "autoWatchThresholds" });
      });
      updateAutoWatchThresholdPreview(wrapper);
    }

    bindPlatformHotkeyInput(wrapper);
    bindSettingsAutoSave(wrapper);
    const aiHost = wrapper.querySelector("[data-role='ai-options']");
    if (aiHost) bindAiOptions(aiHost);
  }

  function isSettingsDialogOpen(root = document.getElementById(SETTINGS_ID)) {
    return Boolean(root && root.querySelector(".biligumi-settings-dialog") && !root.querySelector(".biligumi-collection-dialog"));
  }

  function queueApplySettingsFromDialog(options) {
    const settings = document.getElementById(SETTINGS_ID);
    const field = options?.edited;
    const draft = field && settingsDialogSnapshots.get(settings);
    if (draft) {
      // A peer may have changed the stored value while a failed draft was
      // still visible. Only an explicit edit adopts that newer baseline.
      // Keep the original dialog's scope even if playback has moved on.
      if (!draft.resetting(field)) {
        if (field === "autoWatchThresholds") draft[field] = normalizeAutoWatchThreshold(state.autoWatchThresholds[draft.scopeKey]);
        else if (field === "longVideoEpisodeOffsets") draft[field] = getLongVideoOffsetSeconds(draft.ownerKey);
        else if (field === "opedSkips") draft[field] = getOpedSkipConfig(draft.subjectId).enabled;
        else draft[field] = state[field];
      }
      draft.queuedEdits.set(field, options);
    }
    settingsPersistQueue = settingsPersistQueue
      .then(async () => {
        if (settings !== document.getElementById(SETTINGS_ID)) return false;
        if (draft && draft.queuedEdits.get(field) === options) draft.queuedEdits.delete(field);
        const saved = await applySettingsFromDialog(options);
        const notice = settings?.querySelector("[data-role='settings-save-error']");
        const snapshot = settingsDialogSnapshots.get(settings);
        if (saved && notice && !state.apiRelayRevocationPending && !snapshot?.pendingTokenClear
          && !snapshot?.pendingReset && !snapshot?.whitelistLabelsPending) {
          notice.hidden = true;
        }
        return saved;
      })
      .catch((error) => {
        showSettingsSaveError(error, settings);
        return false;
      });
    return settingsPersistQueue;
  }

  function queueApiRelayRevocation() {
    // Persist an explicit revocation even if navigation removes the dialog.
    // Pause now, then persist after any earlier enable has finished.
    beginApiRelayRevocation();
    settingsPersistQueue = settingsPersistQueue
      .then(() => persistDialogSettings({ apiRelayAutoFallbackEnabled: false }))
      .catch((error) => {
        if (isSettingsDialogOpen()) showSettingsSaveError(error);
        else if (state.apiRelayRevocationPending) {
          state.error = "自动回退关闭失败。本页已暂停自动回退，请打开设置重试保存。";
          render();
        }
      });
    return settingsPersistQueue;
  }

  function bindSettingsAutoSave(wrapper) {
    if (!isSettingsDialogOpen(wrapper)) return;
    const snapshot = getSettingsDialogSnapshot(wrapper);

    const autoSave = () => {
      queueApplySettingsFromDialog();
    };
    const changeRoles = {
      "settings-character-strip": null,
      "settings-subject-info-panel": null,
      "settings-long-video-episode-guess": "longVideoEpisodeGuessEnabled",
      "settings-oped-skip-enabled": "opedSkips",
    };
    for (const [role, edited] of Object.entries(changeRoles)) {
      const input = wrapper.querySelector(`[data-role='${role}']`);
      if (input) input.addEventListener("change", () => queueApplySettingsFromDialog({ edited }));
    }

    const relayAutoFallbackInput = wrapper.querySelector("[data-role='settings-api-relay-auto-fallback']");
    if (relayAutoFallbackInput) {
      relayAutoFallbackInput.addEventListener("change", async () => {
        if (!relayAutoFallbackInput.checked) {
          return queueApiRelayRevocation();
        } else if (!state.apiRelayAutoFallbackEnabled) {
          state.apiRelayAutoFallbackConfirmationPending = true;
          let confirmed = false;
          try {
            confirmed = await requestInlineConfirm({
              context: "settings",
              danger: true,
              confirmLabel: "启用自动回退",
              message: "启用后，官方 API 连接失败或超时时，将自动把包括 Bangumi Access Token、Authorization 请求头、收藏、评分和进度在内的请求内容发送到第三方 api.bgmapi.com。\n该站点不是 Bangumi 官方服务，可能读取或记录这些信息。确定启用吗？",
            });
          } catch (error) {
            relayAutoFallbackInput.checked = state.apiRelayAutoFallbackEnabled;
            showError(error);
            return;
          } finally {
            state.apiRelayAutoFallbackConfirmationPending = false;
          }
          if (!confirmed) {
            // Another tab can change the effective setting during confirmation.
            relayAutoFallbackInput.checked = state.apiRelayAutoFallbackEnabled;
            return;
          }
          if (wrapper !== document.getElementById(SETTINGS_ID) || !relayAutoFallbackInput.checked) return;
        }
        state.apiRelayEnablePending = true;
        try {
          if (!await queueApplySettingsFromDialog({ saveRelay: true }) && !state.apiRelayRevocationPending) {
            relayAutoFallbackInput.checked = state.apiRelayAutoFallbackEnabled;
          }
        } finally {
          state.apiRelayEnablePending = false;
        }
      });
    }

    const tokenInput = wrapper.querySelector("[data-role='settings-token']");
    if (tokenInput) {
      const handleTokenDraft = () => {
        if (snapshot.tokenComposing || wrapper !== document.getElementById(SETTINGS_ID)) return;
        const draft = normalizeAccessTokenInput(tokenInput.value);
        if (!draft) {
          refreshSettingsTokenHelp(wrapper);
          return;
        }
        if (isValidAccessToken(draft)) {
          queueApplySettingsFromDialog();
          return;
        }
        refreshSettingsTokenHelp(wrapper, { invalidToken: true, draftToken: draft });
      };
      tokenInput.addEventListener("input", (event) => {
        snapshot.tokenDraftRevision = (snapshot.tokenDraftRevision || 0) + 1;
        // An IME candidate can temporarily reach 40 characters. It belongs to
        // the account that was active when composition began.
        if (!snapshot.tokenComposing) snapshot.tokenDraftAccountVersion = state.accountVersion;
        snapshot.tokenComposing = Boolean(event?.isComposing);
        delete snapshot.pendingTokenClear;
        handleTokenDraft();
      });
      tokenInput.addEventListener("compositionend", () => {
        snapshot.tokenComposing = false;
        handleTokenDraft();
      });
      tokenInput.addEventListener("change", handleTokenDraft);
      tokenInput.addEventListener("blur", handleTokenDraft);
    }

    const noteDurationInput = () => { snapshot.durationRevision = (snapshot.durationRevision || 0) + 1; };
    const opedSkipSecondsInput = wrapper.querySelector("[data-role='settings-oped-skip-seconds']");
    if (opedSkipSecondsInput) {
      opedSkipSecondsInput.addEventListener("input", noteDurationInput);
      opedSkipSecondsInput.addEventListener("change", () =>
        queueApplySettingsFromDialog(opedSkipSecondsInput.value
          ? { edited: "opedSkipSeconds", editedValue: opedSkipSecondsInput.value } : undefined));
      opedSkipSecondsInput.addEventListener("blur", autoSave);
    }

    const longVideoOffsetInput = wrapper.querySelector("[data-role='settings-long-video-offset']");
    if (longVideoOffsetInput) {
      longVideoOffsetInput.addEventListener("input", noteDurationInput);
      const handleLongVideoOffset = (changed) => {
        const ctx = getLongVideoSettingsContext();
        const parsed = parseTimecode(longVideoOffsetInput.value);
        if (ctx.ownerKey && parsed === null) {
          longVideoOffsetInput.setCustomValidity("首集开始时间格式无效，请填写 02:00:00、120:00 或 120 分钟。");
          longVideoOffsetInput.reportValidity();
        } else {
          longVideoOffsetInput.setCustomValidity("");
        }
        queueApplySettingsFromDialog(changed && snapshot.ownerKey && parsed !== null
          ? { edited: "longVideoEpisodeOffsets", editedValue: longVideoOffsetInput.value } : undefined);
      };
      longVideoOffsetInput.addEventListener("change", () => handleLongVideoOffset(true));
      longVideoOffsetInput.addEventListener("blur", () => handleLongVideoOffset(false));
    }
  }
