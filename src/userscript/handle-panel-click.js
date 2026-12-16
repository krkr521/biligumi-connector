  function handlePanelClick(event) {
    const panel = document.getElementById(PANEL_ID);
    const settings = document.getElementById(SETTINGS_ID);
    const apiRelay = document.getElementById(API_RELAY_ID);
    const inPanel = Boolean(panel && panel.contains(event.target));
    const inSettings = Boolean(settings && settings.contains(event.target));
    const inApiRelay = Boolean(apiRelay && apiRelay.contains(event.target));
    if (!inPanel && !inSettings && !inApiRelay) return;
    if (state.routeRefreshPending) {
      blockPanelEvent(event);
      return;
    }
    if (!event.isTrusted) {
      blockPanelEvent(event);
      return;
    }

    const target = event.target.closest("[data-action]");
    const actionRoot = inPanel ? panel : (inSettings ? settings : apiRelay);
    if (!target || !actionRoot || !actionRoot.contains(target)) return;

    const action = target.dataset.action;
    if (action === "noop") return;
    if (!shouldHandleModalAction(event, actionRoot, target, action)) {
      blockPanelEvent(event);
      return;
    }

    blockPanelEvent(event);

    if (state.collectionDeleteConfirmContext !== null && action !== "confirm-delete-collection" && action !== "cancel-delete-collection") {
      state.collectionDeleteConfirmContext = null;
    }

    if (action === "toggle-panel") togglePanelCollapsed();
    if (action === "toggle-standalone-search") toggleStandaloneSearchExpanded();
    if (action === "set-score-mode") setScoreDetailMode(target.dataset.mode);
    if (action === "set-auto-progress-mode") {
      setCurrentVideoAutoProgressDisabled(target.dataset.mode === "paused").catch(showError);
    }
    if (action === "capture-long-video-video-offset") {
      captureLongVideoVideoOffsetFromPlayer().catch(showError);
    }
    if (action === "clear-long-video-video-offset") {
      clearLongVideoVideoOffset()
        .then((cleared) => {
          if (cleared) {
            state.error = "";
            state.message = "已清除本视频专属首集开始时间。";
            if (!isCurrentVideoAutoProgressDisabled()) {
              const video = getActiveVideoElement();
              if (video) refreshLongVideoEpisodeGuess(video);
            }
            remountSettingsDialog();
            render();
          }
        })
        .catch(showError);
    }
    if (action === "settings") openSettings();
    if (action === "settings-cancel") closeSettings();
    if (action === "check-script-update") checkScriptUpdate({ force: true }).catch(() => {});
    if (action === "open-script-update") openLatestUserscript().catch(showError);
    if (action === "open-script-update-gitcode") openLatestUserscript("gitcode").catch(showError);
    if (action === "dismiss-script-update") dismissScriptUpdateNotice();
    if (action === "settings-reset") resetSettingsToDefaults().catch(showError);
    if (action === "clear-settings-token") clearSavedAccessToken().catch(showError);
    if (action === "open-whitelist-space") openWhitelistSpace(target);
    if (action === "delete-whitelist-item") deleteWhitelistSettingItem(target).catch(showError);
    if (action === "reset-oped-skip-hotkey") resetOpedSkipHotkeyInput();
    if (action === "clear-oped-skip-hotkey") clearOpedSkipHotkeyInput();
    if (action === "edit-rate") setEditorRate(Number(target.dataset.rate));
    if (action === "add-edit-tag") addEditorTag(target.dataset.tag || "");
    if (action === "add-whitelist") addCurrentPageToWhitelist();
    if (action === "refresh") {
      refreshBangumiStatus();
      const pending = pruneBgmApiRelayPrompt();
      if (pending) settleBgmApiRelayPrompt("official", { readsOnly: true });
      if (getCurrentBgmApiRelayRetryNotice()) retryBgmApiRelayNotice().catch(showError);
      else if (!pending || state.subjectId) loadSubjectBundle().catch(showError);
    }
    if (action === "refresh-non-main") retryNonMainPreviewSearch();
    if (action === "search") searchSubjects().catch(showError);
    if (action === "open-bangumi-search") openBangumiSearchFromInput();
    if (action === "clear-search") clearSearchResults();
    if (action === "bind") requestBindSubject(Number(target.dataset.subjectId)).catch(showError);
    if (action === "inline-confirm-accept") settleInlineConfirm(true);
    if (action === "inline-confirm-cancel") settleInlineConfirm(false);
    if (action === "dismiss-api-relay") settleBgmApiRelayPrompt("cancel");
    if (action === "retry-official-api") settleBgmApiRelayPrompt("official");
    if (action === "use-api-relay") settleBgmApiRelayPrompt(target.dataset.relay || "cancel");
    if (action === "dismiss-api-relay-retry") dismissBgmApiRelayRetryNotice();
    if (action === "retry-official-api-notice") retryBgmApiRelayNotice("official").catch(showError);
    if (action === "use-api-relay-notice") retryBgmApiRelayNotice(target.dataset.relay || "cancel").catch(showError);
    if (action === "confirm-long-video-bind") resolveLongVideoBindingPrompt(true).catch(showError);
    if (action === "decline-long-video-bind") resolveLongVideoBindingPrompt(false).catch(showError);
    if (action === "retry-long-video-bind-wait") retryLongVideoBindingWait();
    if (action === "cancel-long-video-bind") cancelLongVideoBindingPrompt();
    if (action === "edit-collection-mapping" && state.subjectId) requestBindSubject(Number(state.subjectId)).catch(showError);
    if (action === "unbind") unbindSubject().catch(showError);
    if (action === "edit-collection") openCollectionEditor();
    if (action === "collection-cancel") closeCollectionEditor();
    if (action === "collection-save") saveCollectionEditor().catch(showError);
    if (action === "set-collection-type") updateCollection({ type: Number(target.dataset.type) }).catch(showError);
    if (action === "delete-collection") showCollectionDeleteConfirmation();
    if (action === "cancel-delete-collection") cancelCollectionDeleteConfirmation();
    if (action === "confirm-delete-collection") confirmDeleteCollection().catch(showError);
    if (action === "cycle-type") cycleCollectionType().catch(showError);
    if (action === "rate-star") rateSubject(Number(target.dataset.rate)).catch(showError);
    if (action === "rate-clear") rateSubject(0).catch(showError);
    if (action === "save-progress") saveProgressFromInput().catch(showError);
    if (action === "toggle-episode") toggleEpisode(Number(target.dataset.episodeId), target.dataset.done === "1").catch(showError);
  }

  function blockPanelEvent(event) {
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
  }
