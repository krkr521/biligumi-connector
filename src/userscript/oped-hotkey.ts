declare const state: { opedSkipHotkey: string };
declare const skipOpedForActiveVideo: typeof import("../shared/skip-controls").skipOpedForActiveVideo;
declare function shouldShowOpedSkipButton(): boolean;
declare function isCapturingOpedSkipHotkey(target: EventTarget | null): boolean;
declare function isEditableTarget(target: EventTarget | null): boolean;
declare function getKeyboardEventHotkey(event: KeyboardEvent): string;

  function handleOpedSkipHotkey(event: KeyboardEvent): void {
    if (event.repeat) return;
    if (isCapturingOpedSkipHotkey(event.target) || isEditableTarget(event.target)) return;
    const hotkey = getKeyboardEventHotkey(event);
    if (!hotkey || hotkey !== state.opedSkipHotkey || !shouldShowOpedSkipButton()) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    skipOpedForActiveVideo();
  }
