  function handlePlatformAction(action) {
    if (action === "check-extension-update") handleUpdateRequest(checkExtensionUpdate({ force: true }));
    if (action === "open-extension-update" && !extensionUpdateOpening) handleUpdateRequest(openExtensionUpdatePage());
    if (action === "dismiss-extension-update") dismissExtensionUpdateNotice().catch(showError);
  }
