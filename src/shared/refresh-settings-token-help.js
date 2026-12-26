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
    const snapshot = getSettingsDialogSnapshot(settings);
    const input = settings.querySelector("[data-role='settings-token']");
    const draft = normalizeAccessTokenInput(input?.value);
    const intent = { token: state.token, accountVersion: state.accountVersion, draft, revision: snapshot.tokenDraftRevision };
    const isCurrent = () => settings === document.getElementById(SETTINGS_ID)
      && snapshot.tokenDraftRevision === intent.revision && normalizeAccessTokenInput(input?.value) === draft
      && state.token === intent.token && state.accountVersion === intent.accountVersion;
    settingsPersistQueue = settingsPersistQueue
      .then(async () => {
        if (!isCurrent() || isValidAccessToken(draft)) return;
        const confirmed = await requestInlineConfirm({
          context: "settings", danger: true, isCurrent,
          message: "确定清除已保存的 Access Token 吗？\n清除后需要重新填写 Token 才能访问需要登录的 Bangumi 功能。",
        });
        if (!confirmed || !isCurrent()) return;
        // A partial replacement that was present at confirmation is unsaved.
        // Only a subsequent edit supersedes this dialog's confirmed clear.
        snapshot.pendingTokenClear = intent;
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
    const sameDraft = () => snapshot.tokenDraftRevision === intent.revision
      && normalizeAccessTokenInput(tokenInput?.value) === intent.draft;
    const isCurrent = () => snapshot.pendingTokenClear === intent
      && settings === document.getElementById(SETTINGS_ID)
      && state.token === intent.token && state.accountVersion === intent.accountVersion
      && sameDraft();
    let cleared = false;
    try {
      cleared = await withBindingsLock(async () => {
        if (!isCurrent()) return false;
        // Share the replacement writer's lock. Remote storage notifications can
        // arrive after this retry, so the in-memory account check alone is stale.
        const stored = await readValueFresh(STORAGE.token, "");
        if (!isCurrent()) return false;
        if (stored !== intent.token) {
          syncAccessTokenFromStorage(stored);
          return false;
        }
        await cancelDeleteLoginForTokenChange(isCurrent);
        if (!isCurrent()) return false;
        // A new paste can arrive after the clear was sent. Our own storage
        // notification must not invalidate that pending replacement.
        snapshot.savingToken = "";
        await writeValueAsync(STORAGE.token, "");
        return true;
      });
    } finally {
      delete snapshot.savingToken;
    }
    if (snapshot.pendingTokenClear === intent) delete snapshot.pendingTokenClear;
    // The extension's storage change event can arrive before the write callback.
    if (!cleared) return;
    const alreadySynced = !state.token && state.accountVersion === intent.accountVersion + 1;
    if (!alreadySynced && (state.token !== intent.token || state.accountVersion !== intent.accountVersion)) return;
    if (tokenInput && sameDraft()) tokenInput.value = "";
    if (!alreadySynced) setAccessTokenState("");
    if (snapshot.tokenDraftRevision !== intent.revision) snapshot.tokenDraftAccountVersion = state.accountVersion;
    if (settings === document.getElementById(SETTINGS_ID)) {
      refreshSettingsTokenHelp(settings, { draftToken: tokenInput?.value });
      const notice = settings.querySelector("[data-role='settings-save-error']");
      if (notice && !state.apiRelayRevocationPending && !snapshot.pendingTokenClear
        && !snapshot.pendingReset && !snapshot.whitelistLabelsPending) notice.hidden = true;
    }
    if (alreadySynced) return;
    state.message = "已清除 Access Token。";
    state.error = "";
    render();
    if (shouldRenderFullPanel() && state.subjectId) {
      loadSubjectBundle().catch(showError);
    }
  }
