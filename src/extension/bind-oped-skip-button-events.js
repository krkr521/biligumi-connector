  function canUsePlaybackSettings() {
    // DOM handlers can survive a reload after storage notifications have stopped.
    if (isExtensionRuntimeAvailable()) return true;
    showExtensionReloadRequired();
    return false;
  }

  function bindOpedSkipButtonEvents() {
    if (window.__biligumiOpedSkipEventsBound) return;
    window.__biligumiOpedSkipEventsBound = true;
    let refreshTimer = 0;
    const scheduleRefresh = () => {
      if (refreshTimer) return;
      refreshTimer = window.setTimeout(() => {
        refreshTimer = 0;
        refreshOpedSkipButton();
      }, 250);
    };
    const observer = new MutationObserver(scheduleRefresh);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    ["loadedmetadata", "durationchange", "playing"].forEach((eventName) => {
      document.addEventListener(eventName, scheduleRefresh, true);
    });
    window.setInterval(refreshOpedSkipButton, 2000);
    refreshOpedSkipButton();
  }
