// Fail if an adapter or a transitive type dependency exposes extension globals.
void document.body;
// @ts-expect-error Neither shared code nor Tampermonkey has the Chrome extension API.
void chrome.runtime;
