  function handlePlatformAction(action) {
    if (action === "check-script-update") handleUpdateRequest(checkScriptUpdate({ force: true }));
    if (action === "open-script-update" && !scriptUpdateOpening) handleUpdateRequest(openLatestUserscript());
    if (action === "open-script-update-gitcode" && !scriptUpdateOpening) handleUpdateRequest(openLatestUserscript("gitcode"));
    if (action === "dismiss-script-update") dismissScriptUpdateNotice();
    if (action === "reset-oped-skip-hotkey") resetOpedSkipHotkeyInput();
    if (action === "clear-oped-skip-hotkey") clearOpedSkipHotkeyInput();
  }
