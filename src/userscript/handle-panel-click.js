  function handlePlatformAction(action) {
    if (action === "check-script-update") checkScriptUpdate({ force: true }).catch(() => {});
    if (action === "open-script-update") openLatestUserscript().catch(showError);
    if (action === "open-script-update-gitcode") openLatestUserscript("gitcode").catch(showError);
    if (action === "dismiss-script-update") dismissScriptUpdateNotice();
    if (action === "reset-oped-skip-hotkey") resetOpedSkipHotkeyInput();
    if (action === "clear-oped-skip-hotkey") clearOpedSkipHotkeyInput();
  }
