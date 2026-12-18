  function handlePlatformAction(action) {
    if (action === "check-extension-update") checkExtensionUpdate({ force: true }).catch(() => {});
    if (action === "open-extension-update") openExtensionUpdatePage().catch(showError);
    if (action === "dismiss-extension-update") dismissExtensionUpdateNotice().catch(showError);
  }
