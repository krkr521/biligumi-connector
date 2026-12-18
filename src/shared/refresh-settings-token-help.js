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
    if (!state.token) return settingsPersistQueue;
    const tokenSnapshot = state.token;
    const settings = document.getElementById(SETTINGS_ID);
    settingsPersistQueue = settingsPersistQueue
      .then(() => (state.token === tokenSnapshot && settings === document.getElementById(SETTINGS_ID)
        ? requestInlineConfirm({ context: "settings", danger: true, message: "确定清除已保存的 Access Token 吗？\n清除后需要重新填写 Token 才能访问需要登录的 Bangumi 功能。" }) : false))
      .then((confirmed) => (confirmed && state.token === tokenSnapshot && settings === document.getElementById(SETTINGS_ID) ? clearSavedAccessToken() : undefined))
      .catch((error) => showSettingsSaveError(error, settings));
    return settingsPersistQueue;
  }

  async function clearSavedAccessToken() {
    if (!state.token) return;
    const tokenSnapshot = state.token;
    await writeValueAsync(STORAGE.token, "");
    if (state.token && state.token !== tokenSnapshot) return;
    setAccessTokenState("");

    const settings = document.getElementById(SETTINGS_ID);
    const tokenInput = settings && settings.querySelector("[data-role='settings-token']");
    if (tokenInput) tokenInput.value = "";
    refreshSettingsTokenHelp(settings);
    state.message = "已清除 Access Token。";
    state.error = "";
    render();
    if (shouldRenderFullPanel() && state.subjectId) {
      loadSubjectBundle().catch(showError);
    }
  }
