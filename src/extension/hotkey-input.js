  function setOpedSkipHotkeyInputValue(input, hotkey) {
    const normalized = normalizeHotkey(hotkey);
    input.dataset.hotkey = normalized;
    input.value = formatHotkey(normalized);
  }
