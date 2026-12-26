  function bindPlatformHotkeyInput(wrapper) {
    const opedSkipHotkeyInput = wrapper.querySelector("[data-role='settings-oped-skip-hotkey']");
    if (opedSkipHotkeyInput) {
      opedSkipHotkeyInput.dataset.hotkey = state.opedSkipHotkey;
      opedSkipHotkeyInput.addEventListener("focus", () => {
        opedSkipHotkeyInput.placeholder = "请按下快捷键";
      });
      opedSkipHotkeyInput.addEventListener("blur", () => {
        opedSkipHotkeyInput.placeholder = "点击后按下快捷键";
      });
      opedSkipHotkeyInput.addEventListener("keydown", captureOpedSkipHotkeyInput, true);
    }
  }

  function readSettingsHotkey(settings) {
    const input = settings.querySelector("[data-role='settings-oped-skip-hotkey']");
    return input ? normalizeHotkey(input.dataset.hotkey ?? input.value) : state.opedSkipHotkey;
  }

  function syncOpedSkipHotkeyFromStorage() {
    const hotkey = normalizeHotkey(readValue(STORAGE.opedSkipHotkey, DEFAULT_OPED_SKIP_HOTKEY, state.opedSkipHotkey));
    if (hotkey === state.opedSkipHotkey) return;
    state.opedSkipHotkey = hotkey;
    const settings = document.getElementById(SETTINGS_ID);
    const snapshot = settings && settingsDialogSnapshots.get(settings);
    if (!snapshot || snapshot.pendingReset || snapshot.queuedReset || snapshot.deferSettingUpdate?.("opedSkipHotkey", hotkey)
      || readSettingsHotkey(settings) !== snapshot.opedSkipHotkey) return;
    const input = settings.querySelector("[data-role='settings-oped-skip-hotkey']");
    if (!input) return;
    snapshot.opedSkipHotkey = hotkey;
    input.dataset.hotkey = hotkey;
    input.value = formatHotkey(hotkey);
  }

  function stageDefaultSettingsHotkey(settings) {
    const input = settings.querySelector("[data-role='settings-oped-skip-hotkey']");
    if (input) {
      input.dataset.hotkey = DEFAULT_OPED_SKIP_HOTKEY;
      input.value = formatHotkey(DEFAULT_OPED_SKIP_HOTKEY);
    }
    return DEFAULT_OPED_SKIP_HOTKEY;
  }

  function captureOpedSkipHotkeyInput(event) {
    if (event.isComposing || event.keyCode === 229 || event.key === "Tab") return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    const input = event.currentTarget;
    if (event.key === "Backspace" || event.key === "Delete" || event.key === "Escape") {
      setOpedSkipHotkeyInputValue(input, "");
      return;
    }
    const hotkey = getKeyboardEventHotkey(event);
    if (!hotkey || isModifierOnlyKey(event.key)) return;
    setOpedSkipHotkeyInputValue(input, hotkey);
  }

  function clearOpedSkipHotkeyInput() {
    const input = document.querySelector(`#${SETTINGS_ID} [data-role='settings-oped-skip-hotkey']`);
    if (input) setOpedSkipHotkeyInputValue(input, "");
  }

  function resetOpedSkipHotkeyInput() {
    const input = document.querySelector(`#${SETTINGS_ID} [data-role='settings-oped-skip-hotkey']`);
    if (input) setOpedSkipHotkeyInputValue(input, DEFAULT_OPED_SKIP_HOTKEY);
  }

  function setOpedSkipHotkeyInputValue(input, hotkey) {
    const normalized = normalizeHotkey(hotkey);
    input.dataset.hotkey = normalized;
    input.value = formatHotkey(normalized);
    queueApplySettingsFromDialog();
  }

  function getKeyboardEventHotkey(event) {
    if (!event || isModifierOnlyKey(event.key)) return "";
    const key = normalizeHotkeyKey(event.key);
    if (!key) return "";
    const parts = [];
    if (event.ctrlKey) parts.push("Ctrl");
    if (event.altKey) parts.push("Alt");
    if (event.shiftKey) parts.push("Shift");
    if (event.metaKey) parts.push("Meta");
    parts.push(key);
    return normalizeHotkey(parts.join("+"));
  }

  function normalizeHotkey(value) {
    const text = String(value || "").trim();
    if (!text) return "";
    const parts = text.split("+").map((part) => part.trim()).filter(Boolean);
    const modifiers = [];
    let key = "";
    for (const part of parts) {
      const normalizedPart = normalizeHotkeyKey(part);
      if (!normalizedPart) continue;
      if (["Ctrl", "Alt", "Shift", "Meta"].includes(normalizedPart)) {
        if (!modifiers.includes(normalizedPart)) modifiers.push(normalizedPart);
      } else {
        key = normalizedPart;
      }
    }
    if (!key) return "";
    const orderedModifiers = ["Ctrl", "Alt", "Shift", "Meta"].filter((modifier) => modifiers.includes(modifier));
    return [...orderedModifiers, key].join("+");
  }

  function normalizeHotkeyKey(value) {
    if (value === " ") return "Space";
    const key = String(value || "").trim();
    if (!key) return "";
    const lower = key.toLowerCase();
    const aliases = {
      control: "Ctrl",
      ctrl: "Ctrl",
      alt: "Alt",
      option: "Alt",
      shift: "Shift",
      meta: "Meta",
      cmd: "Meta",
      command: "Meta",
      win: "Meta",
      arrowright: "ArrowRight",
      right: "ArrowRight",
      "→": "ArrowRight",
      arrowleft: "ArrowLeft",
      left: "ArrowLeft",
      "←": "ArrowLeft",
      arrowup: "ArrowUp",
      up: "ArrowUp",
      "↑": "ArrowUp",
      arrowdown: "ArrowDown",
      down: "ArrowDown",
      "↓": "ArrowDown",
      spacebar: "Space",
      esc: "Escape",
    };
    if (Object.prototype.hasOwnProperty.call(aliases, lower)) return aliases[lower];
    if (/^f(?:[1-9]|1\d|2[0-4])$/i.test(key)) return key.toUpperCase();
    if (key.length === 1) return key.toUpperCase();
    return key;
  }

  function formatHotkey(value) {
    return normalizeHotkey(value).replace("ArrowRight", "→").replace("ArrowLeft", "←").replace("ArrowUp", "↑").replace("ArrowDown", "↓");
  }

  function isModifierOnlyKey(key) {
    return ["Control", "Ctrl", "Alt", "Shift", "Meta"].includes(String(key || ""));
  }

  function isCapturingOpedSkipHotkey(target) {
    return Boolean(target && target.closest && target.closest(`#${SETTINGS_ID} [data-role='settings-oped-skip-hotkey']`));
  }

  function isEditableTarget(target) {
    const node = target && target.closest && target.closest("input, textarea, select, [contenteditable]");
    return Boolean(node);
  }
