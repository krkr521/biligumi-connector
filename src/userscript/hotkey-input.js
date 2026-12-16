  function resetOpedSkipHotkeyInput() {
    const input = document.querySelector(`#${SETTINGS_ID} [data-role='settings-oped-skip-hotkey']`);
    if (input) setOpedSkipHotkeyInputValue(input, DEFAULT_OPED_SKIP_HOTKEY);
  }

  function setOpedSkipHotkeyInputValue(input, hotkey) {
    const normalized = normalizeHotkey(hotkey);
    input.dataset.hotkey = normalized;
    input.value = formatHotkey(normalized);
    applySettingsFromDialog();
  }
