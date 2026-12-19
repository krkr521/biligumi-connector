"use strict";

const assert = require("node:assert/strict");

const {
  USERSCRIPT_PATH,
  EXTENSION_PATH,
  readSource,
  extractFunction,
  extractConstants,
  runInSandbox,
} = require("./_source");

function loadAnchorFinder(filePath) {
  const source = readSource(filePath);
  const constants = extractConstants(source, ["OFFICIAL_BANGUMI_EPISODE_LIST_SELECTOR"]);
  const functionSource = extractFunction(source, "findOfficialBangumiLayoutAnchor");
  const sandbox = {
    ...constants,
    isOfficialBangumiPage: () => true,
    isVisible: (node) => Boolean(node && node.visible !== false),
    getDirectChild: (_host, node) => node.directChild || node,
    getVisibleChildren: (host) => host.children.filter((node) => node.visible !== false),
  };
  runInSandbox(`${functionSource}\n;globalThis.findOfficialBangumiLayoutAnchor = findOfficialBangumiLayoutAnchor;`, sandbox);
  return sandbox;
}

function exerciseFallbackLayout(filePath, officialPage, rightColumnAvailable = true) {
  const source = readSource(filePath);
  const functionSource = extractFunction(source, "layoutPanelWithoutOwningBiliDom");
  const panel = {
    classList: { toggle() {} },
    style: {},
    getBoundingClientRect: () => ({ height: 400 }),
  };
  const fallback = {
    getBoundingClientRect: () => ({ bottom: 500 }),
  };
  const rightColumn = {
    querySelector: () => null,
    getBoundingClientRect: () => ({ left: 100, width: 350 }),
  };
  let fallbackCalls = 0;
  let reservedTarget = null;
  let cleared = false;
  const sandbox = {
    PANEL_ID: "biligumi-connector-panel",
    document: { getElementById: () => panel },
    window: { scrollX: 0, scrollY: 0, pageXOffset: 0, pageYOffset: 0 },
    findRightColumn: () => (rightColumnAvailable ? rightColumn : null),
    findOfficialBangumiLayoutAnchor: () => null,
    findPanelInsertReference: () => {
      fallbackCalls += 1;
      return fallback;
    },
    isOfficialBangumiPage: () => officialPage,
    isVisible: (node) => Boolean(node),
    hasOverlappingBiliMusicOverlay: () => false,
    clearReservedLayoutSpace: () => { cleared = true; },
    stabilizePanelReserve: (_panel, reserve) => reserve,
    reserveLayoutSpace: (target) => { reservedTarget = target; },
  };
  runInSandbox(`${functionSource}\n;globalThis.layoutPanelWithoutOwningBiliDom = layoutPanelWithoutOwningBiliDom;`, sandbox);
  sandbox.layoutPanelWithoutOwningBiliDom();
  const attachAnchor = () => {
    sandbox.findOfficialBangumiLayoutAnchor = () => fallback;
    sandbox.layoutPanelWithoutOwningBiliDom();
  };
  return { panel, fallback, fallbackCalls, reservedTarget, cleared, attachAnchor };
}

for (const [label, filePath] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(filePath);
  const narrow = { offsetWidth: 166, offsetHeight: 488, visibility: "visible" };
  let selector = ".right-container";
  const columns = runInSandbox(extractFunction(source, "findRightColumn"), {
    document: { querySelector: query => query === selector ? narrow : null, querySelectorAll: () => [narrow] },
    window: { getComputedStyle: node => node },
  });
  assert.equal(columns.findRightColumn(), null, `${label}: a thin column cannot fit the anchored panel`);
  assert.equal(columns.findRightColumn(true), narrow, `${label}: a visible thin sidebar can start fixed layout`);
  narrow.visibility = "hidden";
  assert.equal(columns.findRightColumn(true), null, `${label}: a hidden sidebar must wait`);
  narrow.visibility = "visible";
  narrow.offsetHeight = 0;
  assert.equal(columns.findRightColumn(true), null, `${label}: an empty placeholder must wait`);
  narrow.offsetHeight = 488;
  selector = ".bpx-player-sending-area + div";
  assert.equal(columns.findRightColumn(true), null, `${label}: a small player sibling is not a sidebar`);
  selector = "";
  assert.equal(columns.findRightColumn(true), null, `${label}: no narrow fallback on unrelated elements`);
  assert.doesNotMatch(source, /officialBangumiLayoutEnabled/, `${label}: official layout must not have a runtime opt-out`);
  assert.doesNotMatch(source, /biligumi\.officialBangumiLayout/, `${label}: obsolete official layout preference must not be read or written`);
  assert.doesNotMatch(source, /settings-official-bangumi-layout/, `${label}: settings must not expose an official layout toggle`);

  const sandbox = loadAnchorFinder(filePath);
  const paginatedRoot = { textContent: "", visible: true };
  const nestedPanel = { textContent: "正片 (2/13)", visible: true, directChild: paginatedRoot };
  let selectorUsed = "";
  const nextRightColumn = {
    children: [paginatedRoot],
    querySelectorAll(selector) {
      selectorUsed = selector;
      return [nestedPanel];
    },
  };

  assert.equal(
    sandbox.findOfficialBangumiLayoutAnchor(nextRightColumn),
    paginatedRoot,
    `${label}: the Next.js episode panel must resolve to its direct right-column module`,
  );
  assert.match(selectorUsed, /PaginatedEpList_root/, `${label}: the current Bilibili episode-list root must be recognized`);
  assert.match(selectorUsed, /SectionPanel_panel/, `${label}: the current nested episode panel must be recognized`);

  const semanticRoot = { textContent: "选集（5/24） 1 2 3", visible: true };
  const unknownRightColumn = {
    children: [{ textContent: "弹幕列表", visible: true }, semanticRoot],
    querySelectorAll() {
      return [];
    },
  };
  assert.equal(
    sandbox.findOfficialBangumiLayoutAnchor(unknownRightColumn),
    semanticRoot,
    `${label}: a renamed episode module must still be found by its leading section label`,
  );

  const officialMissingAnchor = exerciseFallbackLayout(filePath, true);
  assert.equal(officialMissingAnchor.fallbackCalls, 0, `${label}: official pages must not borrow an ordinary-page anchor`);
  assert.equal(officialMissingAnchor.panel.style.position, "fixed", `${label}: an official page without a recognized anchor uses the safe fallback`);
  assert.equal(officialMissingAnchor.panel.style.top, "96px", `${label}: the safe fallback stays visible below the site header`);
  assert.equal(officialMissingAnchor.panel.style.left, "100px", `${label}: the safe fallback aligns to the right column`);
  assert.equal(officialMissingAnchor.panel.style.right, "auto", `${label}: the aligned fallback clears stale right offsets`);
  assert.equal(officialMissingAnchor.panel.style.width, "350px", `${label}: the aligned fallback keeps the right-column width`);
  assert.equal(officialMissingAnchor.reservedTarget, null, `${label}: a missing official anchor cannot reserve layout space`);
  assert.equal(officialMissingAnchor.cleared, true, `${label}: the safe fallback clears any earlier reserved space`);
  assert.equal(officialMissingAnchor.panel.style.maxHeight, "calc(100vh - 112px)", `${label}: fixed panels leave space below the footer`);
  assert.equal(officialMissingAnchor.panel.style.overflowY, "auto", `${label}: a tall fixed panel can scroll to its status link`);
  officialMissingAnchor.attachAnchor();
  assert.equal(officialMissingAnchor.panel.style.position, "absolute");
  assert.equal(officialMissingAnchor.panel.style.maxHeight, "", `${label}: restored anchors reserve the full panel height`);
  assert.equal(officialMissingAnchor.panel.style.overflowY, "", `${label}: anchored panels scroll with the page`);

  const ordinaryFallback = exerciseFallbackLayout(filePath, false);
  assert.equal(ordinaryFallback.fallbackCalls, 1, `${label}: ordinary pages retain the generic fallback`);
  assert.equal(ordinaryFallback.panel.style.position, "absolute", `${label}: ordinary fallback remains positioned`);
  assert.equal(ordinaryFallback.panel.style.top, "512px", `${label}: ordinary fallback is placed below its anchor`);
  assert.equal(ordinaryFallback.reservedTarget, ordinaryFallback.fallback, `${label}: ordinary fallback reserves space`);

  const missingColumnFallback = exerciseFallbackLayout(filePath, false, false);
  assert.equal(missingColumnFallback.panel.style.position, "fixed", `${label}: missing right column uses a fixed fallback`);
  assert.equal(missingColumnFallback.panel.style.top, "96px", `${label}: missing right column fallback stays on-screen`);
  assert.equal(missingColumnFallback.panel.style.left, "auto", `${label}: missing right column fallback clears stale left offsets`);
  assert.equal(missingColumnFallback.panel.style.right, "16px", `${label}: missing right column fallback uses a safe viewport inset`);
  assert.equal(missingColumnFallback.panel.style.width, "min(350px, calc(100vw - 32px))", `${label}: missing right column fallback fits narrow viewports`);
}

assert.equal(
  extractFunction(readSource(EXTENSION_PATH), "findOfficialBangumiLayoutAnchor"),
  extractFunction(readSource(USERSCRIPT_PATH), "findOfficialBangumiLayoutAnchor"),
  "official Bangumi panel anchoring must stay identical between userscript and extension",
);

for (const name of ["mutationTouchesOfficialBangumiEpisodeList", "layoutPanelWithoutOwningBiliDom"]) {
  assert.equal(
    extractFunction(readSource(EXTENSION_PATH), name),
    extractFunction(readSource(USERSCRIPT_PATH), name),
    `${name} must stay identical between userscript and extension`,
  );
}

assert.equal(
  extractConstants(readSource(EXTENSION_PATH), ["OFFICIAL_BANGUMI_EPISODE_LIST_SELECTOR"])
    .OFFICIAL_BANGUMI_EPISODE_LIST_SELECTOR,
  extractConstants(readSource(USERSCRIPT_PATH), ["OFFICIAL_BANGUMI_EPISODE_LIST_SELECTOR"])
    .OFFICIAL_BANGUMI_EPISODE_LIST_SELECTOR,
  "official Bangumi episode-list selectors must stay identical between userscript and extension",
);

console.log("official Bangumi panel layout tests passed");
