  function bindDanmakuEnhancementEvents() {
    if (window.__biligumiDanmakuEnhancementEventsBound) return;
    window.__biligumiDanmakuEnhancementEventsBound = true;
    let refreshTimer = 0;
    const scheduleRefresh = () => {
      if (refreshTimer) return;
      refreshTimer = window.setTimeout(() => {
        refreshTimer = 0;
        refreshDanmakuFavoriteButtons();
        refreshOfficialDanmakuActionButtons();
      }, 250);
    };
    const observer = new MutationObserver(scheduleRefresh);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener("pointerover", handleDanmakuPointerOver, true);
    document.addEventListener("pointermove", handleDanmakuPointerMove, true);
    document.addEventListener("pointerout", handleDanmakuPointerOut, true);
    // A panel refresh can focus a control behind the favorites dialog.
    // Handle the dialog before document-level panel and relay shortcuts.
    window.addEventListener("keydown", handleDanmakuEnhancementKeydown, true);
    document.addEventListener("pointerdown", handleDanmakuEnhancementPointerDown, true);
    document.addEventListener("click", handleDanmakuEnhancementClick, true);
    window.addEventListener("scroll", () => hideDanmakuHoverBarSoon(), true);
    window.addEventListener("resize", () => hideDanmakuHoverBar(), true);
    window.setInterval(refreshDanmakuFavoriteButtons, 2000);
    refreshDanmakuFavoriteButtons();
  }

  function refreshDanmakuFavoriteButtons() {
    const roots = Array.from(document.querySelectorAll(".bpx-player-dm-root"));
    const activeRoots = new Set();
    roots.forEach((root) => {
      const hint = root.querySelector(".bpx-player-dm-hint");
      if (!hint || !isVisible(root) || !isVisible(hint)) return;
      activeRoots.add(root);
      let button = root.querySelector(`.${DANMAKU_FAVORITE_BUTTON_CLASS}`);
      if (!button) {
        button = document.createElement("button");
        button.type = "button";
        button.className = DANMAKU_FAVORITE_BUTTON_CLASS;
        button.dataset.action = "open-danmaku-favorites";
        button.textContent = "收藏";
      }
      button.title = `打开弹幕收藏（${state.danmakuFavorites.length}）`;
      if (button.nextElementSibling !== hint) {
        hint.insertAdjacentElement("beforebegin", button);
      }
    });

    Array.from(document.querySelectorAll(`.${DANMAKU_FAVORITE_BUTTON_CLASS}`)).forEach((button) => {
      const root = button.closest(".bpx-player-dm-root");
      if (!root || !activeRoots.has(root)) button.remove();
    });
  }

  function handleDanmakuPointerOver(event) {
    const node = getDanmakuCommentNode(event.target);
    if (!node) return;
    const text = normalizeDanmakuText(node.textContent);
    if (!text) return;
    showDanmakuHoverBar(node, text);
  }

  function handleDanmakuPointerMove(event) {
    if (isDanmakuActionSurface(event.target)) return;
    const directNode = getDanmakuCommentNode(event.target);
    if (directNode) {
      const text = normalizeDanmakuText(directNode.textContent);
      if (text) showDanmakuHoverBar(directNode, text);
      return;
    }
    if (currentDanmakuHoverText && findOfficialDanmakuActionBar()) return;
    const node = findDanmakuCommentNodeAtPoint(event.clientX, event.clientY);
    if (node) {
      const text = normalizeDanmakuText(node.textContent);
      if (text) showDanmakuHoverBar(node, text);
      return;
    }
    if (!isPointInsideDanmakuArea(event.clientX, event.clientY)) hideDanmakuHoverBarSoon();
  }

  function handleDanmakuPointerOut(event) {
    const node = getDanmakuCommentNode(event.target);
    if (!node) return;
    const related = event.relatedTarget;
    const hoverBar = getDanmakuHoverBar(false);
    if (node.contains(related) || (hoverBar && hoverBar.contains(related))) return;
    hideDanmakuHoverBarSoon();
  }

  function handleDanmakuEnhancementKeydown(event) {
    if (!event.isTrusted || event.isComposing || event.keyCode === 229) return;
    if (!["Escape", "Tab", "Enter", " "].includes(event.key)) return;
    const overlay = document.getElementById(DANMAKU_FAVORITES_OVERLAY_ID);
    if (!overlay) {
      if (event.key === "Escape") hideDanmakuHoverBar();
      return;
    }
    if (document.getElementById(SETTINGS_ID)) return;
    let next;
    if (event.key === "Tab") {
      const controls = overlay.querySelectorAll("button:enabled, input:enabled");
      const first = controls[0], last = controls[controls.length - 1];
      if (overlay.contains(event.target) && event.target !== (event.shiftKey ? first : last)) return;
      next = event.shiftKey ? last : first;
    } else if (event.key !== "Escape") {
      if (overlay.contains(event.target)) return;
      next = overlay.querySelector("[data-role='danmaku-favorites-search']");
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") closeDanmakuFavoritesDialog();
    else next?.focus();
  }

  function handleDanmakuEnhancementPointerDown(event) {
    if (!event.isTrusted || event.button !== 0 || event.isPrimary === false) return;
    const target = event.target && event.target.closest ? event.target.closest(`.${DANMAKU_OFFICIAL_ACTION_CLASS}[data-action]`) : null;
    if (!target) return;
    // Keep the player from taking focus or dismissing its tip. A press alone
    // (including a cancelled drag) must never send or favorite anything.
    event.preventDefault();
    event.stopPropagation();
  }

  function handleDanmakuEnhancementClick(event) {
    if (!event.isTrusted || event.button !== 0) return;
    const target = event.target && event.target.closest ? event.target.closest("[data-action]") : null;
    if (target) void runDanmakuEnhancementAction(event, target);
  }

  async function runDanmakuEnhancementAction(event, target) {
    const action = target.dataset.action;
    if (!action || (!action.startsWith("danmaku-") && action !== "open-danmaku-favorites")) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();

    try {
      if (action === "open-danmaku-favorites") {
        openDanmakuFavoritesDialog();
      } else if (action === "danmaku-repeat" || action === "danmaku-send-favorite") {
        // Both actions temporarily replace the same player draft. Never
        // overlap sends or carry one into a newly selected video.
        if (state.routeRefreshPending) throw new Error("正在切换视频，请稍后再试。");
        if (!beginDanmakuRepeatAction()) return;
        let shouldKeepCooldown = false;
        try {
          const route = routeRefreshSeq;
          const text = await getDanmakuActionText(target, action);
          if (state.routeRefreshPending || route !== routeRefreshSeq) return;
          shouldKeepCooldown = true;
          await sendBilibiliDanmaku(text, { restoreOnBlocked: true });
        } finally {
          finishDanmakuRepeatAction(shouldKeepCooldown);
        }
      } else if (action === "danmaku-favorite") {
        const route = routeRefreshSeq;
        const text = await getDanmakuActionText(target, action);
        if (route !== routeRefreshSeq) return;
        await addDanmakuFavorite(text);
      } else if (action === "danmaku-fill-favorite") {
        const route = routeRefreshSeq;
        const text = await getDanmakuActionText(target, action);
        if (state.routeRefreshPending || route !== routeRefreshSeq) return;
        const input = setBilibiliDanmakuInputText(text, { focus: false });
        closeDanmakuFavoritesDialog();
        input.focus();
        showDanmakuToast("已填入弹幕输入框。");
      } else if (action === "danmaku-delete-favorite") {
        await deleteDanmakuFavorite(target.dataset.favoriteId);
      } else if (action === "danmaku-add-current") {
        await addCurrentDanmakuInputToFavorites();
      } else if (action === "danmaku-close-favorites") {
        closeDanmakuFavoritesDialog();
      }
    } catch (error) {
      showDanmakuToast(error && error.message ? error.message : String(error));
    }
  }

  function getDanmakuCommentNode(target) {
    const node = target && target.closest ? target.closest(".bili-danmaku-x-dm[role='comment'], .bili-danmaku-x-dm") : null;
    if (!node || !isVisible(node) || node.closest(`.${DANMAKU_HOVER_BAR_CLASS}, .${DANMAKU_OFFICIAL_ACTION_CLASS}`)) return null;
    return node;
  }

  function findDanmakuCommentNodeAtPoint(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const nodes = Array.from(document.querySelectorAll(".bili-danmaku-x-dm[role='comment'], .bili-danmaku-x-dm"))
      .filter((node) => {
        if (!isVisible(node) || !normalizeDanmakuText(node.textContent)) return false;
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0
          && x >= rect.left && x <= rect.right
          && y >= rect.top && y <= rect.bottom;
      });
    return nodes.sort((a, b) => {
      const aRect = a.getBoundingClientRect();
      const bRect = b.getBoundingClientRect();
      return (aRect.width * aRect.height) - (bRect.width * bRect.height);
    })[0] || null;
  }

  function isPointInsideDanmakuArea(x, y) {
    return Array.from(document.querySelectorAll(".bpx-player-video-area, .bpx-player-row-dm-wrap, .bpx-player-dm-mask-wrap"))
      .filter(isVisible)
      .some((node) => {
        const rect = node.getBoundingClientRect();
        return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
      });
  }

  function showDanmakuHoverBar(anchor, text) {
    currentDanmakuHoverAnchor = anchor || null;
    currentDanmakuHoverText = normalizeDanmakuText(text);
    window.clearTimeout(danmakuHoverHideTimer);
    removeLegacyDanmakuHoverBar();
    [0, 80, 180, 360].forEach((delay) => {
      window.setTimeout(() => refreshOfficialDanmakuActionButtons(), delay);
    });
  }

  function refreshOfficialDanmakuActionButtons() {
    const text = normalizeDanmakuText(currentDanmakuHoverText);
    if (!text) {
      removeOfficialDanmakuActionButtons();
      return false;
    }
    const bar = findOfficialDanmakuActionBar();
    if (!bar) {
      removeOfficialDanmakuActionButtons();
      return false;
    }
    const host = getOfficialDanmakuActionHost(bar);
    if (!host) return false;
    if (!isOfficialDanmakuActionBarNearAnchor(bar, currentDanmakuHoverAnchor)) {
      return Boolean(host.querySelector(`.${DANMAKU_OFFICIAL_ACTION_CLASS}`));
    }
    removeLegacyDanmakuHoverBar();
    removeOfficialDanmakuActionButtons(host);
    host.dataset.biligumiDanmakuText = text;
    upsertOfficialDanmakuActionButton(host, "danmaku-repeat", "+1", "用当前弹幕设置发送同样内容", text);
    upsertOfficialDanmakuActionButton(host, "danmaku-favorite", "★", "收藏这条弹幕", text);
    return true;
  }

  function upsertOfficialDanmakuActionButton(host, action, label, title, text) {
    let button = host.querySelector(`.${DANMAKU_OFFICIAL_ACTION_CLASS}[data-action="${action}"]`);
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = DANMAKU_OFFICIAL_ACTION_CLASS;
      button.dataset.action = action;
      host.appendChild(button);
    }
    button.type = "button";
    button.className = DANMAKU_OFFICIAL_ACTION_CLASS;
    button.dataset.action = action;
    button.dataset.danmakuText = text;
    button.textContent = label;
    button.title = title;
    button.setAttribute("aria-label", title);
  }

  function findOfficialDanmakuActionBar() {
    const officialTip = Array.from(document.querySelectorAll(".bpx-player-dm-tip.bpx-player-showB, .bpx-player-dm-tip"))
      .find((node) => isDanmakuControlVisible(node) && node.querySelector(".bpx-player-dm-tip-copy, .bpx-player-dm-tip-back"));
    if (officialTip) return officialTip;
    const selectors = [
      ".bpx-player-dm-tip.bpx-player-showB",
      ".bpx-player-dm-tip",
      "[class*='danmaku'][class*='menu']",
      "[class*='danmaku'][class*='bar']",
      "[class*='danmaku'][class*='tip']",
      "[class*='danmaku'][class*='panel']",
      "[class*='dm'][class*='menu']",
      "[class*='dm'][class*='bar']",
      "[class*='dm'][class*='tip']",
      "[class*='bpx'][class*='menu']",
      "[class*='bpx'][class*='tip']",
      "[class*='bpx'][class*='popup']",
      "[class*='tooltip']",
      "[class*='popover']",
      "[class*='contextmenu']",
      "[role='tooltip']",
    ];
    const nodes = new Set();
    selectors.forEach((selector) => {
      document.querySelectorAll(selector).forEach((node) => nodes.add(node));
    });
    const actionPattern = /复制|举报|copy|report/i;
    return Array.from(nodes)
      .filter((node) => {
        if (!isDanmakuControlVisible(node) || node.closest(`#${DANMAKU_FAVORITES_OVERLAY_ID}, .${DANMAKU_HOVER_BAR_CLASS}`)) return false;
        const rect = node.getBoundingClientRect();
        if (rect.width < 24 || rect.height < 12 || rect.width > 720 || rect.height > 160) return false;
        if (!isNodeNearPlayerArea(node)) return false;
        return actionPattern.test(getOfficialDanmakuActionSearchText(node));
      })
      .sort((a, b) => {
        const aRect = a.getBoundingClientRect();
        const bRect = b.getBoundingClientRect();
        return (aRect.width * aRect.height) - (bRect.width * bRect.height);
      })[0] || null;
  }

  function getOfficialDanmakuActionHost(bar) {
    const host = bar && bar.closest ? bar.closest(".bpx-player-dm-tip") || bar : bar;
    if (!host || !host.appendChild) return null;
    return host;
  }

  function isDanmakuActionSurface(target) {
    if (!target || !target.closest) return false;
    return Boolean(target.closest(`.${DANMAKU_OFFICIAL_ACTION_CLASS}, .bpx-player-dm-tip`));
  }

  function isOfficialDanmakuActionBarNearAnchor(bar, anchor) {
    if (!bar || !anchor || !anchor.isConnected || !isVisible(anchor)) return true;
    const barRect = bar.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();
    if (!barRect.width || !barRect.height || !anchorRect.width || !anchorRect.height) return true;
    const horizontalOverlap = barRect.right >= anchorRect.left - 16 && barRect.left <= anchorRect.right + 16;
    const verticalGap = Math.min(
      Math.abs(barRect.top - anchorRect.bottom),
      Math.abs(anchorRect.top - barRect.bottom),
      Math.abs((barRect.top + barRect.height / 2) - (anchorRect.top + anchorRect.height / 2))
    );
    return horizontalOverlap && verticalGap <= 56;
  }

  function getOfficialDanmakuActionSearchText(node) {
    const parts = [
      node.innerText || node.textContent || "",
      String(node.className || ""),
      node.getAttribute && node.getAttribute("title") || "",
      node.getAttribute && node.getAttribute("aria-label") || "",
    ];
    if (node.querySelectorAll) {
      node.querySelectorAll("[title], [aria-label]").forEach((item) => {
        parts.push(item.getAttribute("title") || "", item.getAttribute("aria-label") || "");
      });
      node.querySelectorAll("[class]").forEach((item) => {
        parts.push(String(item.className || ""));
      });
    }
    return parts.join(" ").slice(0, 1200);
  }

  function isNodeNearPlayerArea(node) {
    const player = Array.from(document.querySelectorAll(".bpx-player-video-area, .bpx-player-container, .bpx-player-primary-area"))
      .filter(isVisible)
      .sort((a, b) => {
        const aRect = a.getBoundingClientRect();
        const bRect = b.getBoundingClientRect();
        return (bRect.width * bRect.height) - (aRect.width * aRect.height);
      })[0];
    if (!player) return true;
    const rect = node.getBoundingClientRect();
    const playerRect = player.getBoundingClientRect();
    const expand = 56;
    return rect.right >= playerRect.left - expand
      && rect.left <= playerRect.right + expand
      && rect.bottom >= playerRect.top - expand
      && rect.top <= playerRect.bottom + expand;
  }

  function removeOfficialDanmakuActionButtons(exceptHost) {
    document.querySelectorAll(`.${DANMAKU_OFFICIAL_ACTION_CLASS}`).forEach((button) => {
      if (exceptHost && exceptHost.contains(button)) return;
      button.remove();
    });
    document.querySelectorAll(".bpx-player-dm-tip[data-biligumi-danmaku-text]").forEach((host) => {
      if (exceptHost && host === exceptHost) return;
      delete host.dataset.biligumiDanmakuText;
    });
  }

  function removeLegacyDanmakuHoverBar() {
    const hoverBar = getDanmakuHoverBar(false);
    if (hoverBar) hoverBar.remove();
  }

  function getDanmakuHoverBar(create) {
    let hoverBar = document.querySelector(`.${DANMAKU_HOVER_BAR_CLASS}`);
    const host = getDanmakuOverlayHost();
    if (hoverBar && create && hoverBar.parentElement !== host) host.appendChild(hoverBar);
    if (!hoverBar && create) {
      hoverBar = document.createElement("div");
      hoverBar.className = DANMAKU_HOVER_BAR_CLASS;
      hoverBar.hidden = true;
      hoverBar.addEventListener("pointerenter", () => {
        window.clearTimeout(Number(hoverBar.dataset.hideTimer) || 0);
      });
      hoverBar.addEventListener("pointerleave", () => hideDanmakuHoverBarSoon());
      host.appendChild(hoverBar);
    }
    return hoverBar;
  }

  function positionDanmakuHoverBar(hoverBar, anchor) {
    const rect = anchor.getBoundingClientRect();
    const width = Math.max(88, hoverBar.offsetWidth || 88);
    const height = Math.max(34, hoverBar.offsetHeight || 34);
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left + rect.width / 2 - width / 2));
    const topCandidate = rect.bottom + 6;
    const top = topCandidate + height + 8 <= window.innerHeight ? topCandidate : Math.max(8, rect.top - height - 6);
    hoverBar.style.left = `${Math.round(left)}px`;
    hoverBar.style.top = `${Math.round(top)}px`;
  }

  function hideDanmakuHoverBarSoon() {
    window.clearTimeout(danmakuHoverHideTimer);
    danmakuHoverHideTimer = window.setTimeout(hideDanmakuHoverBar, 160);
    const hoverBar = getDanmakuHoverBar(false);
    if (!hoverBar) return;
    window.clearTimeout(Number(hoverBar.dataset.hideTimer) || 0);
    hoverBar.dataset.hideTimer = String(window.setTimeout(hideDanmakuHoverBar, 160));
  }

  function hideDanmakuHoverBar() {
    window.clearTimeout(danmakuHoverHideTimer);
    danmakuHoverHideTimer = 0;
    currentDanmakuHoverText = "";
    currentDanmakuHoverAnchor = null;
    removeOfficialDanmakuActionButtons();
    const hoverBar = getDanmakuHoverBar(false);
    if (!hoverBar) return;
    window.clearTimeout(Number(hoverBar.dataset.hideTimer) || 0);
    hoverBar.remove();
  }

  function beginDanmakuRepeatAction() {
    const now = Date.now();
    if (danmakuRepeatBusy || now - lastDanmakuRepeatActionAt < DANMAKU_REPEAT_COOLDOWN_MS) {
      showDanmakuToast("操作太快，等一下再试。");
      return false;
    }
    window.clearTimeout(danmakuRepeatUnlockTimer);
    danmakuRepeatBusy = true;
    return true;
  }

  function finishDanmakuRepeatAction(keepCooldown) {
    window.clearTimeout(danmakuRepeatUnlockTimer);
    if (!keepCooldown) {
      danmakuRepeatBusy = false;
      return;
    }
    lastDanmakuRepeatActionAt = Date.now();
    danmakuRepeatUnlockTimer = window.setTimeout(() => {
      danmakuRepeatBusy = false;
      danmakuRepeatUnlockTimer = 0;
    }, DANMAKU_REPEAT_COOLDOWN_MS);
  }

  async function sendBilibiliDanmaku(text, options = {}) {
    const value = normalizeDanmakuText(text);
    if (!value) throw new Error("弹幕内容为空。");
    const input = findBilibiliDanmakuInput();
    if (!input) throw new Error("没有找到 B 站弹幕输入框。");
    const previousValue = getBilibiliDanmakuInputText(input);
    const selectors = [
      ".bpx-player-dm-btn-send",
      ".bpx-player-dm-root [class*='btn-send']",
      ".bpx-player-sending-area [class*='send']",
    ];
    // A stale editor can coexist with the new player during navigation.
    // A button in another editor would send that editor's private draft.
    const findButton = () => {
      const root = input.closest?.(".bpx-player-dm-root, .bpx-player-sending-area");
      const button = (root && findVisibleElement(selectors, root)) || findVisibleElement(selectors);
      const owner = button?.closest?.(".bpx-player-dm-root, .bpx-player-sending-area");
      return owner && !owner.contains(input) ? null : button;
    };
    const sendButton = findButton();
    if (!sendButton) throw new Error("没有找到 B 站弹幕发送按钮。");
    if (isBilibiliDanmakuSendDisabled(sendButton)) throw new Error("B 站弹幕发送冷却中，等一下再试。");
    const route = routeRefreshSeq;
    let edited = false;
    const onEdit = (event) => { if (event.isTrusted) edited = true; };
    input.addEventListener("input", onEdit);
    state.danmakuDraftRoute = route;
    try {
      setBilibiliDanmakuInputText(value, { focus: false, input });
      // Controlled inputs may reject or truncate the value, or replace
      // either control while processing the synchronous input/change events.
      if (edited || state.danmakuDraftRoute !== routeRefreshSeq || findBilibiliDanmakuInput() !== input) return;
      const filled = getBilibiliDanmakuInputText(input);
      if (route !== routeRefreshSeq || state.routeRefreshPending || filled !== value
        || findButton() !== sendButton || isBilibiliDanmakuSendDisabled(sendButton)) {
        if (filled !== previousValue) {
          setBilibiliDanmakuInputText(previousValue, { allowEmpty: true, preserveDraft: true, focus: false, input });
        }
        throw new Error("弹幕输入框或发送状态已变化，已取消发送。");
      }
      sendButton.click();
      if (!options.restoreOnBlocked) return;
      await wait(320);
      if (edited || state.danmakuDraftRoute !== routeRefreshSeq || findBilibiliDanmakuInput() !== input) return;
      const current = getBilibiliDanmakuInputText(input);
      if (current !== "" && current !== value) return;
      if (current !== previousValue) {
        setBilibiliDanmakuInputText(previousValue, { allowEmpty: true, preserveDraft: true, focus: false, input });
      }
      if (current === value) throw new Error("B 站弹幕发送冷却中，等一下再试。");
    } finally {
      state.danmakuDraftRoute = null;
      input.removeEventListener("input", onEdit);
    }
  }

  function setBilibiliDanmakuInputText(text, options = {}) {
    const value = options.preserveDraft ? String(text ?? "") : normalizeDanmakuText(text);
    if (!value && !options.allowEmpty) throw new Error("弹幕内容为空。");
    const input = options.input || findBilibiliDanmakuInput();
    if (!input) throw new Error("没有找到 B 站弹幕输入框。");
    setNativeInputValue(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    if (options.focus !== false && typeof input.focus === "function") input.focus();
    return input;
  }

  function findBilibiliDanmakuInput() {
    return findVisibleElement([
      ".bpx-player-dm-input",
      ".bpx-player-dm-root input",
      ".bpx-player-sending-area input",
      ".bpx-player-sending-area textarea",
    ]);
  }

  function getBilibiliDanmakuInputText(input) {
    if (!input) return "";
    if ("value" in input) return String(input.value || "");
    return String(input.textContent || "");
  }

  function isBilibiliDanmakuSendDisabled(button) {
    if (!button) return true;
    const className = String(button.className || "");
    return Boolean(button.disabled || button.getAttribute("aria-disabled") === "true" || /\bdisabled\b/.test(className));
  }

  function setNativeInputValue(input, value) {
    const proto = input.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
    if (descriptor && descriptor.set) {
      descriptor.set.call(input, value);
    } else {
      input.value = value;
    }
  }

  function isDanmakuControlVisible(node) {
    if (!isVisible(node)) return false;
    if (typeof node.checkVisibility === "function") {
      return node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    }
    for (let current = node; current; current = current.parentElement) {
      const style = window.getComputedStyle(current);
      if (style.visibility === "hidden" || style.visibility === "collapse" || style.opacity === "0") return false;
    }
    return true;
  }

  function findVisibleElement(selectors, root = document) {
    for (const selector of selectors) {
      const matches = Array.from(root.querySelectorAll(selector)).filter(isDanmakuControlVisible);
      if (matches.length) return matches.length === 1 ? matches[0] : null;
    }
    return null;
  }

  function openDanmakuFavoritesDialog() {
    state.danmakuFavorites = normalizeDanmakuFavorites(readJsonValue(STORAGE.danmakuFavorites, []));
    closeDanmakuFavoritesDialog();
    const overlay = document.createElement("div");
    overlay.id = DANMAKU_FAVORITES_OVERLAY_ID;
    overlay.innerHTML = `
      <div class="biligumi-danmaku-favorites-dialog" role="dialog" aria-modal="true" aria-label="弹幕收藏">
        <div class="biligumi-danmaku-favorites-head">
          <div class="biligumi-danmaku-favorites-title">弹幕收藏</div>
          <button type="button" data-action="danmaku-add-current">收藏当前输入</button>
          <button type="button" data-action="danmaku-close-favorites" title="关闭">关闭</button>
        </div>
        <div class="biligumi-danmaku-favorites-tools">
          <input type="search" data-role="danmaku-favorites-search" placeholder="搜索收藏弹幕" autocomplete="off">
        </div>
        <div class="biligumi-danmaku-favorites-list" data-role="danmaku-favorites-list"></div>
      </div>
    `;
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) closeDanmakuFavoritesDialog();
    });
    const search = overlay.querySelector("[data-role='danmaku-favorites-search']");
    if (search) search.addEventListener("input", () => renderDanmakuFavoritesList());
    getDanmakuOverlayHost().appendChild(overlay);
    renderDanmakuFavoritesList();
    if (search) search.focus();
  }

  function closeDanmakuFavoritesDialog() {
    const overlay = document.getElementById(DANMAKU_FAVORITES_OVERLAY_ID);
    if (overlay) overlay.remove();
  }

  function renderDanmakuFavoritesList() {
    const overlay = document.getElementById(DANMAKU_FAVORITES_OVERLAY_ID);
    if (!overlay) return;
    const list = overlay.querySelector("[data-role='danmaku-favorites-list']");
    if (!list) return;
    const searchInput = overlay.querySelector("[data-role='danmaku-favorites-search']");
    const search = normalizeDanmakuText(searchInput && searchInput.value);
    const items = state.danmakuFavorites.filter((item) => !search || item.text.includes(search));
    if (!items.length) {
      list.innerHTML = `<div class="biligumi-danmaku-favorites-empty">${state.danmakuFavorites.length ? "没有匹配的收藏弹幕。" : "还没有收藏弹幕。"}</div>`;
      refreshDanmakuFavoriteButtons();
      return;
    }
    list.innerHTML = items.map((item) => `
      <div class="biligumi-danmaku-favorite-row" data-favorite-id="${escapeHtml(item.id)}">
        <div class="biligumi-danmaku-favorite-text" title="${escapeHtml(item.text)}">${escapeHtml(item.text)}</div>
        <div class="biligumi-danmaku-favorite-actions">
          <button type="button" data-action="danmaku-send-favorite" data-favorite-id="${escapeHtml(item.id)}">发送</button>
          <button type="button" data-action="danmaku-fill-favorite" data-favorite-id="${escapeHtml(item.id)}">填入</button>
          <button type="button" data-action="danmaku-delete-favorite" data-favorite-id="${escapeHtml(item.id)}">删除</button>
        </div>
      </div>
    `).join("");
    refreshDanmakuFavoriteButtons();
  }

  function addCurrentDanmakuInputToFavorites() {
    const input = findVisibleElement([".bpx-player-dm-input", ".bpx-player-dm-root input", ".bpx-player-sending-area input", ".bpx-player-sending-area textarea"]);
    const text = normalizeDanmakuText(input && (input.value || input.textContent));
    if (!text) throw new Error("当前弹幕输入框为空。");
    return addDanmakuFavorite(text);
  }

  async function updateStoredDanmakuFavorites(update) {
    return withBindingsLock(async () => {
      const items = normalizeDanmakuFavorites(await readJsonValueFresh(STORAGE.danmakuFavorites, []));
      const next = update(items);
      if (next) await writeJsonValueAsync(STORAGE.danmakuFavorites, next);
      state.danmakuFavorites = next || items;
      renderDanmakuFavoritesList();
      return Boolean(next);
    });
  }

  async function addDanmakuFavorite(text) {
    const value = normalizeDanmakuText(text);
    if (!value) throw new Error("弹幕内容为空。");
    const title = state.rawTitle || document.title || "";
    const url = location.href;
    const createdAt = Date.now();
    // A stale delete must not match a newer item, even within one clock tick.
    const id = `${createdAt}-${crypto.getRandomValues(new Uint32Array(2)).join("-")}`;
    const entry = { id, text: value, title, url, createdAt };
    await updateStoredDanmakuFavorites((items) =>
      [entry, ...items.filter((item) => item.text !== value)].slice(0, 300));
    showDanmakuToast("已收藏弹幕。");
  }

  async function deleteDanmakuFavorite(id) {
    const deleted = await updateStoredDanmakuFavorites((items) => {
      const next = items.filter((item) => item.id !== String(id || ""));
      return next.length === items.length ? null : next;
    });
    if (deleted) showDanmakuToast("已删除收藏。");
  }

  function getDanmakuActionRowText(target) {
    const id = target && target.dataset ? target.dataset.favoriteId : "";
    const item = state.danmakuFavorites.find((entry) => entry.id === id);
    return item ? item.text : "";
  }

  async function getDanmakuActionText(target, action) {
    if (target && target.classList && target.classList.contains(DANMAKU_OFFICIAL_ACTION_CLASS)) {
      const text = await getOfficialCopiedDanmakuText(target);
      if (!text) throw new Error("无法确认当前弹幕，请重新悬停后再试。");
      return text;
    }
    if (action === "danmaku-repeat" || action === "danmaku-favorite") {
      return normalizeDanmakuText(target && target.dataset ? target.dataset.danmakuText : "");
    }
    return normalizeDanmakuText(target && target.dataset && target.dataset.danmakuText || getDanmakuActionRowText(target));
  }

  async function getOfficialCopiedDanmakuText(target) {
    const host = target && target.closest ? target.closest(".bpx-player-dm-tip") : null;
    const copyButton = host && host.querySelector ? host.querySelector(".bpx-player-dm-tip-copy") : null;
    const expected = normalizeDanmakuText(target?.dataset?.danmakuText);
    if (!expected || !copyButton || typeof copyButton.click !== "function") return "";
    let copiedByEvent = "";
    const captureCopy = (event) => {
      // Copy events are document-wide. Only consume the first one matching
      // the clicked button, even if the hover tip moves during the wait.
      if (copiedByEvent) return;
      const clipboardText = event && event.clipboardData && event.clipboardData.getData
        ? event.clipboardData.getData("text/plain")
        : "";
      const candidate = clipboardText || String(document.getSelection && document.getSelection() || "");
      copiedByEvent = cleanOfficialDanmakuActionText(candidate, expected);
      if (!copiedByEvent) return;
      if (event && event.preventDefault) event.preventDefault();
      if (event && event.stopPropagation) event.stopPropagation();
      if (event && event.stopImmediatePropagation) event.stopImmediatePropagation();
    };
    document.addEventListener("copy", captureCopy, true);
    try {
      suppressOfficialDanmakuCopyTooltip(host);
      copyButton.click();
      hideOfficialDanmakuCopyTooltip(host);
      await wait(60);
      hideOfficialDanmakuCopyTooltip(host);
    } finally {
      document.removeEventListener("copy", captureCopy, true);
    }
    if (copiedByEvent) return copiedByEvent;
    return "";
  }

  function suppressOfficialDanmakuCopyTooltip(host) {
    hideOfficialDanmakuCopyTooltip(host);
    const root = document.body || document.documentElement;
    if (!root || typeof MutationObserver !== "function") return;
    const observer = new MutationObserver(() => hideOfficialDanmakuCopyTooltip(host));
    observer.observe(root, { childList: true, subtree: true });
    window.setTimeout(() => {
      observer.disconnect();
      hideOfficialDanmakuCopyTooltip(host);
    }, 500);
  }

  function hideOfficialDanmakuCopyTooltip(host) {
    const roots = [];
    const playerRoot = host && host.closest
      ? host.closest(".bpx-player-container, .bpx-player-primary-area, #bilibili-player")
      : null;
    if (playerRoot) roots.push(playerRoot);
    if (document.body) roots.push(document.body);
    const seen = new Set();
    roots.forEach((root) => {
      if (!root || !root.querySelectorAll) return;
      root.querySelectorAll("[class*='tooltip'], [class*='toast'], [class*='tip'], [class*='pop'], [class*='notice']").forEach((node) => {
        if (!node || seen.has(node)) return;
        seen.add(node);
        if (node.closest(`.${DANMAKU_TOAST_CLASS}, #${DANMAKU_FAVORITES_OVERLAY_ID}`)) return;
        const text = normalizeDanmakuText(node.textContent || "");
        if (text === "已复制" || text === "复制成功" || text === "复制失败") node.remove();
      });
    });
  }

  function wait(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  function cleanOfficialDanmakuActionText(value, expected) {
    const text = normalizeDanmakuText(value);
    if (text === expected) return expected;
    if (!text.endsWith(expected)) return "";
    const prefix = text.slice(0, -expected.length);
    return /^(?:(?:\+1|★|收藏)\s+)+$/.test(prefix) ? expected : "";
  }

  function normalizeDanmakuFavorites(value) {
    const list = Array.isArray(value) ? value : [];
    const seen = new Set();
    return list
      .map((item) => {
        // Only legacy strings contain text copied with player controls.
        // In a saved object, “收藏” or “+1” can be part of the comment.
        const text = typeof item === "string" ? normalizeStoredDanmakuFavoriteText(item) : normalizeDanmakuText(item && item.text);
        if (!text || seen.has(text)) return null;
        seen.add(text);
        const createdAt = Number(item && item.createdAt) || 0;
        return {
          // A later locked read must reproduce the ID shown in the dialog.
          id: String(item && item.id || `legacy:${text}`),
          text,
          title: String(item && item.title || ""),
          url: String(item && item.url || ""),
          createdAt,
        };
      })
      .filter(Boolean)
      .slice(0, 300);
  }

  function normalizeDanmakuText(value) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  }

  function normalizeStoredDanmakuFavoriteText(value) {
    return normalizeDanmakuText(value).replace(/^(?:(?:\+1|★|收藏)\s+)+/, "").trim();
  }

  function getDanmakuOverlayHost() {
    return document.fullscreenElement || document.body || document.documentElement;
  }

  function showDanmakuToast(message) {
    const host = getDanmakuOverlayHost();
    let toast = host.querySelector(`.${DANMAKU_TOAST_CLASS}`);
    if (!toast) {
      toast = document.createElement("div");
      toast.className = DANMAKU_TOAST_CLASS;
      host.appendChild(toast);
    }
    toast.textContent = String(message || "");
    window.clearTimeout(Number(toast.dataset.hideTimer) || 0);
    toast.dataset.hideTimer = String(window.setTimeout(() => toast.remove(), 1800));
  }

  function handleOpedSkipButtonClick(event) {
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    if (event.currentTarget && event.currentTarget.getAttribute("aria-disabled") === "true") return;
    if (canUsePlaybackSettings()) skipOpedForActiveVideo();
    releaseOpedSkipButtonFocus(event.currentTarget);
  }
