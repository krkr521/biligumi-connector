  // @platform bind-oped-skip-button-events.js

  function refreshOpedSkipButton() {
    const placement = shouldShowOpedSkipButton() ? findOpedSkipButtonPlacement() : null;
    const host = placement && placement.host;
    const existingButtons = Array.from(document.querySelectorAll(`.${OPED_SKIP_BUTTON_CLASS}`));
    if (!host) {
      existingButtons.forEach((button) => button.remove());
      return;
    }

    existingButtons.forEach((button) => {
      if (!host.contains(button)) button.remove();
    });

    let button = host.querySelector(`.${OPED_SKIP_BUTTON_CLASS}`);
    const config = getOpedSkipConfig();
    if (!button) {
      button = document.createElement("span");
      button.className = OPED_SKIP_BUTTON_CLASS;
      const label = document.createElement("span");
      label.className = "biligumi-oped-skip-btn-label";
      label.setAttribute("role", "button");
      label.tabIndex = 0;
      label.textContent = "跳OP/ED";
      button.appendChild(label);
      button.addEventListener("mousedown", handleOpedSkipButtonMouseDown, true);
      button.addEventListener("click", handleOpedSkipButtonClick, true);
      label.addEventListener("keydown", handleOpedSkipButtonKeydown, true);
    }
    if (placement.after && placement.after.parentElement === host && button.previousElementSibling !== placement.after) {
      placement.after.insertAdjacentElement("afterend", button);
    } else if (!button.parentElement) {
      host.appendChild(button);
    }
    button.title = `向后跳过 ${config.seconds} 秒`;
    const disabled = !getActiveVideoElement();
    button.setAttribute("aria-disabled", disabled ? "true" : "false");
    const label = button.querySelector(".biligumi-oped-skip-btn-label");
    if (label) label.setAttribute("aria-disabled", disabled ? "true" : "false");
    alignOpedSkipButtonToTime(button, placement.after);
  }

  function alignOpedSkipButtonToTime(button, timeNode) {
    if (!button || !timeNode) return;
    const timeStyle = window.getComputedStyle(timeNode);
    button.style.fontFamily = timeStyle.fontFamily;
    button.style.fontSize = timeStyle.fontSize;
    button.style.fontWeight = timeStyle.fontWeight;
    button.style.lineHeight = timeStyle.lineHeight;
    button.style.height = `${Math.max(1, timeNode.getBoundingClientRect().height)}px`;
    button.style.transform = "";

    const timeRect = timeNode.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    if (!timeRect.height || !buttonRect.height) return;
    const offset = (timeRect.top + timeRect.height / 2) - (buttonRect.top + buttonRect.height / 2);
    button.style.transform = `translateY(${offset.toFixed(2)}px)`;
  }
