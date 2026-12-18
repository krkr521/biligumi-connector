  function refreshSettingsTokenHelp(settings, options = {}) {
    const help = settings && settings.querySelector("[data-role='settings-token-help']");
    const tokenInput = settings && settings.querySelector("[data-role='settings-token']");
    const draftToken = normalizeAccessTokenInput(options.draftToken);
    const invalidToken = Boolean(options.invalidToken) || (Boolean(draftToken) && !isValidAccessToken(draftToken));
    if (help) {
      if (invalidToken) {
        const length = draftToken.length;
        help.textContent = `Token 长度应为 ${BANGUMI_ACCESS_TOKEN_LENGTH} 位（当前 ${length} 位），未保存。请粘贴完整 Access Token。`;
        help.classList.add("warning");
      } else {
        help.textContent = state.token
          ? `已保存 Token；出于安全考虑不会回填到网页。粘贴完整 ${BANGUMI_ACCESS_TOKEN_LENGTH} 位新值会自动替换；清除时需要点击按钮并确认。`
          : `尚未保存 Token；粘贴完整 ${BANGUMI_ACCESS_TOKEN_LENGTH} 位后自动保存。可在 next.bgm.tv/demo/access-token 生成。`;
        help.classList.remove("warning");
      }
    }
    if (tokenInput) {
      tokenInput.placeholder = state.token ? "粘贴新 Token 以替换现有 Token" : "粘贴 Bangumi Access Token";
    }
    const clearButton = settings && settings.querySelector("[data-role='settings-token-clear-button']");
    if (clearButton) clearButton.disabled = !state.token;
  }

  function queueClearSavedAccessToken() {
    const settings = document.getElementById(SETTINGS_ID);
    if (!state.token || !isSettingsDialogOpen(settings)) return settingsPersistQueue;
    const intent = { token: state.token, accountVersion: state.accountVersion };
    const isCurrent = () => settings === document.getElementById(SETTINGS_ID)
      && state.token === intent.token && state.accountVersion === intent.accountVersion;
    settingsPersistQueue = settingsPersistQueue
      .then(async () => {
        if (!isCurrent()) return;
        const confirmed = await requestInlineConfirm({
          context: "settings", danger: true,
          message: "确定清除已保存的 Access Token 吗？\n清除后需要重新填写 Token 才能访问需要登录的 Bangumi 功能。",
        });
        if (!confirmed || !isCurrent()) return;
        // The token field is blank even when a credential is saved. Only this
        // confirmed dialog can retry a failed clear on Save and close.
        getSettingsDialogSnapshot(settings).pendingTokenClear = intent;
        await clearSavedAccessToken(settings);
      })
      .catch((error) => showSettingsSaveError(error, settings));
    return settingsPersistQueue;
  }

  async function clearSavedAccessToken(settings) {
    const snapshot = settingsDialogSnapshots.get(settings);
    const intent = snapshot?.pendingTokenClear;
    if (!intent) return;
    const tokenInput = settings.querySelector("[data-role='settings-token']");
    const isCurrent = () => snapshot.pendingTokenClear === intent
      && settings === document.getElementById(SETTINGS_ID)
      && state.token === intent.token && state.accountVersion === intent.accountVersion
      && !normalizeAccessTokenInput(tokenInput?.value);
    const cleared = await withBindingsLock(async () => {
      if (!isCurrent()) return false;
      // Share the replacement writer's lock. Remote storage notifications can
      // arrive after this retry, so the in-memory account check alone is stale.
      const stored = await readValueFresh(STORAGE.token, "");
      if (!isCurrent()) return false;
      if (stored !== intent.token) {
        syncAccessTokenFromStorage(stored);
        return false;
      }
      await writeValueAsync(STORAGE.token, "");
      return true;
    });
    if (snapshot.pendingTokenClear === intent) delete snapshot.pendingTokenClear;
    if (!cleared || state.token !== intent.token || state.accountVersion !== intent.accountVersion) return;
    setAccessTokenState("");
    if (settings === document.getElementById(SETTINGS_ID)) {
      refreshSettingsTokenHelp(settings);
      const notice = settings.querySelector("[data-role='settings-save-error']");
      if (notice && !state.apiRelayRevocationPending && !snapshot.pendingTokenClear) notice.hidden = true;
    }
    state.message = "已清除 Access Token。";
    state.error = "";
    render();
    if (shouldRenderFullPanel() && state.subjectId) {
      loadSubjectBundle().catch(showError);
    }
  }
