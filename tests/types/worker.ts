void chrome.runtime;
// @ts-expect-error MV3 service workers have no page global.
void window;
// @ts-expect-error DOM access belongs in a content script or the options page.
void document;
