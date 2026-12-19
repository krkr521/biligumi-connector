declare const state: { opedSkipHotkey: string };
declare const skipOpedForActiveVideo: typeof import("../shared/skip-controls").skipOpedForActiveVideo;
declare function shouldShowOpedSkipButton(): boolean;
declare function isCapturingOpedSkipHotkey(target: EventTarget | null): boolean;
declare function isEditableTarget(target: EventTarget | null): boolean;
declare function getKeyboardEventHotkey(event: KeyboardEvent): string;

  function handleOpedSkipHotkey(event: KeyboardEvent): void {
    if (event.repeat || event.isComposing || event.key === "Tab") return;
    if (isCapturingOpedSkipHotkey(event.target) || isEditableTarget(event.target)) return;
    const hotkey = getKeyboardEventHotkey(event);
    if (!hotkey || hotkey !== state.opedSkipHotkey) return;
    // Events from a shadow editor reach document with the host as their target.
    if (event.composedPath?.().some(isEditableTarget) || !shouldShowOpedSkipButton()) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    skipOpedForActiveVideo();
  }
