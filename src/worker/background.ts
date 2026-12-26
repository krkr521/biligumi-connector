import type { AiFields, AiResult } from "../shared/ai-client";
import type { PublicCollectionSeason, PublicCollectionUploads } from "../shared/collection-uploads";
declare const collectPublicCollectionUploads: typeof import("../shared/collection-uploads").collectPublicCollectionUploads;
declare const aiSettings: typeof import("../shared/ai-client").aiSettings;
declare const runAiRecognition: typeof import("../shared/ai-client").runAiRecognition;
declare const aiHostPermission: typeof import("./ai-fetch").aiHostPermission;
declare const fetchAiRequest: typeof import("./ai-fetch").fetchAiRequest;

(() => {
  "use strict";

  // @shared ai-client.ts

  // @worker ai-fetch.ts

  const COMMAND_SKIP_OPED = "skip-oped";
  const MSG_PAGE_STATE = "biligumi-oped-page-state";
  const MSG_EXECUTE_SKIP = "biligumi-oped-execute-skip";
  const MSG_HTTP_REQUEST = "biligumi-http-request";
  const MSG_OPEN_DELETE_BRIDGE = "biligumi-open-delete-bridge";
  const MSG_FOCUS_DELETE_BRIDGE = "biligumi-focus-delete-bridge";
  const MSG_CLOSE_DELETE_BRIDGE = "biligumi-close-delete-bridge";
  const DELETE_BRIDGE_OPENER_PREFIX = "__biligumiDeleteBridgeOpener.";
  const DELETE_BRIDGE_TASK_KEY = "biligumi.deleteBridge";
  const MSG_READ_PAGE_STATE = "biligumi-read-page-state-v1";
  const MSG_CHECK_EXTENSION_UPDATE = "biligumi-check-extension-update";
  const MSG_OPEN_EXTENSION_UPDATE = "biligumi-open-extension-update";
  const RUNTIME_STATE_KEY = "__biligumiOpedRuntimeState";
  const EXTENSION_UPDATE_CACHE_KEY = "biligumi.extensionUpdateCache";
  const EXTENSION_UPDATE_PENDING_TABS_KEY = "biligumi.extensionUpdatePendingTabs";
  const EXTENSION_UPDATE_PENDING_TTL_MS = 24 * 60 * 60 * 1000;
  const EXTENSION_UPDATE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
  const EXTENSION_UPDATE_TIMEOUT_MS = 4000;
  const EXTENSION_UPDATE_MAX_RESPONSE_BYTES = 64 * 1024;
  const EXTENSION_UPDATE_SOURCES = Object.freeze([
    Object.freeze({
      id: "github",
      label: "GitHub",
      manifestUrl: "https://raw.githubusercontent.com/krkr521/biligumi-connector/master/extension/manifest.json",
      pageUrl: "https://github.com/krkr521/biligumi-connector",
    }),
    Object.freeze({
      id: "gitcode",
      label: "GitCode",
      branchUrl: "https://api.gitcode.com/api/v5/repos/krkr521/biligumi-connector/branches/master",
      rawUrl: "https://api.gitcode.com/api/v5/repos/krkr521/biligumi-connector/raw/extension/manifest.json",
      pageUrl: "https://gitcode.com/krkr521/biligumi-connector",
    }),
  ]);
  const BILIBILI_URL_PATTERNS = [
    "https://www.bilibili.com/video/*",
    "https://www.bilibili.com/bangumi/play/*",
  ];
  let runtimeStateUpdateQueue = Promise.resolve();
  let pendingUpdateQueue = Promise.resolve();
  let extensionUpdateCheckSeq = 0;
  let latestExtensionUpdate: { seq: number; result: UpdateResult; saved: Promise<void> } | undefined;
  const openingDeleteBridges = new Map<number, Promise<void>>();

  type Sender = chrome.runtime.MessageSender;
  type Tab = chrome.tabs.Tab;
  type PageState = { url?: string; reason?: string; pip?: boolean };
  type RuntimeState = {
    lastBilibiliTabId?: number;
    lastBilibiliUrl?: string;
    lastUpdatedAt?: number;
    lastActiveBilibiliTabId?: number;
    lastPiPTabId?: number | null;
    lastPiPUrl?: string;
    lastPiPAt?: number;
  };
  type SkipReply = { ok: boolean; handled?: boolean; reason?: string };
  type SkipSelection = { path: string; part?: number; pipOnly?: boolean };
  type TabMessage =
    | { type: typeof MSG_EXECUTE_SKIP; source: "command"; selection: SkipSelection }
    | { type: "biligumi-delete-bridge-closed"; tabId: number };

  type PageOwner = Partial<Record<"mid" | "uid" | "name" | "username", unknown>>;
  type PageVideo = { owner?: PageOwner; bvid?: unknown; aid?: unknown; title?: unknown; duration?: unknown; videos?: unknown; pages?: unknown; ugc_season?: PublicCollectionSeason };
  type MediaInfo = Partial<Record<
    "season_id" | "seasonId" | "season_id_str" | "media_id" | "mediaId" | "media_id_str"
    | "title" | "name" | "season_title" | "seasonTitle", unknown
  >>;
  type EpisodeInfo = Partial<Record<
    "id" | "ep_id" | "epId" | "season_title" | "seasonTitle" | "title" | "long_title"
    | "longTitle" | "share_copy" | "shareCopy", unknown
  >>;
  type PageInitialState = PageVideo & MediaInfo & {
    mediaInfo?: MediaInfo;
    media_info?: MediaInfo;
    epInfo?: EpisodeInfo;
    ep_info?: EpisodeInfo;
    epInfoV2?: EpisodeInfo;
    ep_id?: unknown;
    epId?: unknown;
    videoData?: PageVideo;
    videoInfo?: PageVideo;
    aidData?: PageVideo;
    arc?: PageVideo;
    view?: PageVideo;
  };
  type RawPageState = {
    schemaVersion: 1;
    href: string;
    archiveConflict?: boolean;
    identity?: Partial<Record<"bvid" | "seasonId" | "mediaId" | "episodeId", unknown>> & { avMatched?: boolean };
    titles?: Partial<Record<"videoTitle" | "mediaTitle" | "seasonTitle" | "episodeTitle" | "episodeLongTitle" | "shareCopy" | "collectionTitle", unknown>>
      & { partTitles?: Record<number, string>; collectionUploads?: PublicCollectionUploads };
    owner?: PageOwner;
    durationSeconds?: unknown;
    partDuration?: { page: number; duration: number };
    pageCount?: number;
    pageCountInferred?: boolean;
  };

  type UpdateSource = typeof EXTENSION_UPDATE_SOURCES[number];
  type UpdateCache = { remoteVersion: string; sourceId: UpdateSource["id"]; checkedAt: number };
  type UpdateResult = { currentVersion: string; remoteVersion: string; checkedAt: number } & (
    | { status: "available" | "current"; source: Pick<UpdateSource, "id" | "label"> }
    | { status: "error"; source: null }
  );
  type PendingUpdate = {
    oldVersion: string;
    newVersion: string;
    createdAt: number;
    tabs: { id: number; url: string }[];
  };

  type HttpTarget = "api" | "web" | "status";
  type RequestHeaders = Record<string, unknown>;
  type HttpRequest = {
    url: string;
    method?: string;
    data?: unknown;
    headers?: RequestHeaders;
    responseType?: string;
    withCredentials?: boolean;
    timeout?: number;
  };
  type NormalizedRequest = {
    url: string;
    method: string;
    headers: Record<string, string>;
    body?: string;
    responseType: string;
    credentials: RequestCredentials;
    redirect: RequestRedirect;
    timeout: number;
  };
  type HttpErrorKind = "validation" | "timeout" | "network";
  type HttpError = Error & { errorKind?: HttpErrorKind };

  type WorkerMessage =
    | { type: "biligumi-ai-status" }
    | { type: "biligumi-ai-settings" }
    | { type: "biligumi-ai-title"; fields: AiFields; whitelist: string }
    | { type: typeof MSG_OPEN_DELETE_BRIDGE; url: string; active?: boolean }
    | { type: typeof MSG_FOCUS_DELETE_BRIDGE; tabId: number }
    | { type: typeof MSG_CLOSE_DELETE_BRIDGE; tabId?: number }
    | { type: typeof MSG_READ_PAGE_STATE }
    | { type: typeof MSG_CHECK_EXTENSION_UPDATE; force?: boolean }
    | { type: typeof MSG_OPEN_EXTENSION_UPDATE; sourceId?: string }
    | { type: typeof MSG_HTTP_REQUEST; request: HttpRequest }
    | ({ type: typeof MSG_PAGE_STATE } & PageState);
  type WorkerReply =
    | { ok: false; error: string; errorKind?: string }
    | {
      ok: true;
      tabId?: number | null;
      state?: ReturnType<typeof normalizeBilibiliPublicPageState>;
      recognition?: AiResult;
      enabled?: boolean;
      update?: UpdateResult;
      response?: Awaited<ReturnType<typeof handleHttpRequest>>;
    };

  chrome.runtime.onMessage.addListener((message: WorkerMessage, sender, sendResponse: (reply: WorkerReply) => void) => {
    if (message?.type === "biligumi-ai-settings" || message?.type === "biligumi-ai-title" || message?.type === "biligumi-ai-status") {
      if (sender.id !== chrome.runtime.id || sender.frameId !== 0 || !sender.tab?.id
        || !isBilibiliVideoUrl(sender.url) || (sender.tab.url && !isBilibiliVideoUrl(sender.tab.url))) {
        sendResponse({ ok: false, error: "不支持此页面。" });
        return false;
      }
      if (message.type === "biligumi-ai-status") {
        chrome.storage.local.get("biligumi.ai").then(data => {
          const saved = data["biligumi.ai"] as { enabled?: unknown } | undefined;
          sendResponse({ ok: true, enabled: saved?.enabled === true });
        }, () => sendResponse({ ok: false, error: "暂时无法读取 AI 设置。" }));
        return true;
      }
      // The whitelist snapshot stays inside the extension. Only title fields
      // may reach the configured service, never tab-supplied URLs or headers.
      const task = message.type === "biligumi-ai-settings"
        ? chrome.runtime.openOptionsPage() : recognizeAiTitle(message.fields, message.whitelist);
      task.then(recognition => sendResponse({ ok: true, recognition: recognition || undefined }),
        (error: Error & { errorKind?: string }) => sendResponse({ ok: false, error: error.message,
          ...(error.errorKind === "unrecognized-title" || error.errorKind === "invalid-video" ? { errorKind: error.errorKind } : {}) }));
      return true;
    }
    if (message && message.type === MSG_OPEN_DELETE_BRIDGE) {
      openDeleteBridgeTab(message.url, message.active, sender).then(
        (tab) => sendResponse({ ok: true, tabId: tab && tab.id }),
        (error: Error) => sendResponse({ ok: false, error: String(error && error.message || error) }),
      );
      return true;
    }

    if (message && message.type === MSG_FOCUS_DELETE_BRIDGE) {
      focusDeleteBridgeTab(sender, message.tabId).then(
        () => sendResponse({ ok: true }),
        (error: Error) => sendResponse({ ok: false, error: String(error && error.message || error) }),
      );
      return true;
    }

    if (message && message.type === MSG_CLOSE_DELETE_BRIDGE) {
      closeDeleteBridgeTab(sender, message.tabId).then(
        () => sendResponse({ ok: true }),
        (error: Error) => sendResponse({ ok: false, error: String(error && error.message || error) }),
      );
      return true;
    }

    if (message && message.type === MSG_READ_PAGE_STATE) {
      readBilibiliPublicPageState(sender).then(
        (state) => sendResponse({ ok: true, state }),
        (error: Error) => sendResponse({ ok: false, error: String(error && error.message || error) }),
      );
      return true;
    }

    if (message && message.type === MSG_CHECK_EXTENSION_UPDATE) {
      if (!isAllowedExtensionUpdateSender(sender)) {
        sendResponse({ ok: false, error: "Blocked extension update sender" });
        return false;
      }
      checkExtensionUpdate(Boolean(message.force)).then(
        (update) => sendResponse({ ok: true, update }),
        (error: Error) => sendResponse({ ok: false, error: String(error && error.message || error) }),
      );
      return true;
    }

    if (message && message.type === MSG_OPEN_EXTENSION_UPDATE) {
      if (!isAllowedExtensionUpdateSender(sender)) {
        sendResponse({ ok: false, error: "Blocked extension update sender" });
        return false;
      }
      openExtensionUpdatePage(message.sourceId).then(
        () => sendResponse({ ok: true }),
        (error: Error) => sendResponse({ ok: false, error: String(error && error.message || error) }),
      );
      return true;
    }

    if (message && message.type === MSG_HTTP_REQUEST) {
      handleHttpRequest(message.request, sender).then(
        (response) => sendResponse({ ok: true, response }),
        (error: HttpError) => sendResponse({
          ok: false,
          error: String(error && error.message || error),
          errorKind: String(error && error.errorKind || "ipc"),
        }),
      );
      return true;
    }

    if (!message || message.type !== MSG_PAGE_STATE) return false;
    const senderUrl = sender.url || sender.tab?.url;
    if (sender.frameId !== 0 || !sender.tab?.id || !isBilibiliVideoUrl(senderUrl)
      || (sender.tab.url && !isBilibiliVideoUrl(sender.tab.url))) {
      sendResponse({ ok: false, error: "Blocked page-state sender" });
      return false;
    }
    recordBilibiliTab({ ...sender.tab, url: senderUrl }, message).then(
      () => sendResponse({ ok: true }),
      (error: Error) => sendResponse({ ok: false, error: String(error && error.message || error) }),
    );
    return true;
  });

  async function openDeleteBridgeTab(url: string, active: boolean | undefined, sender: Sender) {
    if (!isDeleteBridgeUrl(url)) throw new Error("Blocked delete bridge URL");
    if (sender?.frameId !== 0 || !sender.tab || !Number.isInteger(sender.tab.id)
      || !isBilibiliVideoUrl(sender.url || sender.tab.url)) {
      throw new Error("Blocked delete bridge sender");
    }
    const createProperties: chrome.tabs.CreateProperties = { url, active: Boolean(active) };
    createProperties.openerTabId = sender.tab.id;
    if (!chrome.storage.session) await runtimeStateUpdateQueue;
    const tab = await tabsCreate(createProperties);
    if (!tab || !Number.isInteger(tab.id)) throw new Error("Failed to open delete bridge tab");
    // Wait for persistence on an immediate close, then use the same stored
    // association across future MV3 service-worker suspensions.
    const tabId = tab.id!;
    const saved = setRuntimeValue(DELETE_BRIDGE_OPENER_PREFIX + tabId, {
      opener: sender.tab.id, nonce: new URL(url).searchParams.get("biligumi_delete_bridge"),
    });
    openingDeleteBridges.set(tabId, saved);
    try {
      await saved;
    } catch (error) {
      await closeDeleteBridgeTab(sender, tabId).catch(() => {});
      throw error;
    } finally {
      openingDeleteBridges.delete(tabId);
    }
    return tab;
  }

  async function focusDeleteBridgeTab(sender: Sender, requestedTabId: number) {
    const senderTab = sender && sender.tab;
    const tab = Number.isInteger(requestedTabId) ? await tabsGet(requestedTabId) : null;
    if (
      sender?.frameId !== 0
      || !senderTab
      || !Number.isInteger(senderTab.id)
      || !tab
      || tab.id !== requestedTabId
      || tab.openerTabId !== senderTab.id
      || !isDeleteBridgeTabUrl(tab.pendingUrl || tab.url)
    ) {
      throw new Error("Blocked delete bridge tab focus");
    }
    await tabsUpdate(tab.id, { active: true });
  }

  async function closeDeleteBridgeTab(sender: Sender, requestedTabId?: number) {
    if (sender?.frameId !== 0 || (requestedTabId !== undefined && !Number.isInteger(requestedTabId))) {
      throw new Error("Blocked delete bridge tab close");
    }
    const senderTab = sender && sender.tab;
    let tab: Tab | null | undefined = senderTab;
    if (Number.isInteger(requestedTabId)) {
      tab = await tabsGet(requestedTabId!);
      if (!senderTab || !Number.isInteger(senderTab.id) || !tab || tab.id !== requestedTabId || tab.openerTabId !== senderTab.id) {
        throw new Error("Blocked delete bridge tab close");
      }
    }
    if (!tab || !Number.isInteger(tab.id) || !isDeleteBridgeTabUrl(tab.pendingUrl || tab.url)) {
      throw new Error("Blocked delete bridge tab close");
    }
    await tabsRemove(tab.id!);
  }

  async function readBilibiliPublicPageState(sender: Sender) {
    if (
      !sender
      || sender.frameId !== 0
      || !sender.tab
      || !Number.isInteger(sender.tab.id)
      || !isBilibiliVideoUrl(sender.url || sender.tab.url)
    ) {
      throw new Error("Blocked page-state sender");
    }
    const results = await chrome.scripting.executeScript({
      target: { tabId: sender.tab.id!, frameIds: [0] },
      world: "MAIN",
      func: collectBilibiliPublicPageState,
    });
    const result = Array.isArray(results) && results[0] ? results[0].result : null;
    return normalizeBilibiliPublicPageState(result);
  }

  function collectBilibiliPublicPageState(): RawPageState {
    // This function runs in MAIN via scripting.executeScript, not in the worker.
  // @shared collection-uploads.ts

    const initial = (globalThis as typeof globalThis & { __INITIAL_STATE__?: PageInitialState }).__INITIAL_STATE__;
    if (!initial || typeof initial !== "object") {
      return { schemaVersion: 1, href: location.href };
    }
    const mediaInfo = initial.mediaInfo || initial.media_info || {};
    const epInfo = initial.epInfo || initial.ep_info || initial.epInfoV2 || {};
    const videoData = initial.videoData || initial.videoInfo || {};
    // Validate legacy AV links here so aid never needs to cross the page-state bridge.
    const pathAid = /^\/video\/av0*([1-9]\d*)(?:\/|$)/i.exec(location.pathname)?.[1];
    const rawAid = videoData.aid || initial.aid;
    const aid = /^(?:av)?0*([1-9]\d*)$/i.exec(String(rawAid || ""))?.[1];
    if (pathAid && aid && pathAid !== aid) return { schemaVersion: 1, href: location.href };
    const declared = Number(videoData.videos);
    const pages = Array.isArray(videoData.pages) ? videoData.pages.length : 0;
    const declaredCount = Number.isInteger(declared) && declared > 0 && declared <= 500 ? declared : 0;
    const pageCount = Math.max(pages <= 500 ? pages : 0, declaredCount);
    // Only send titles for the current P and its two closest rows on
    // either side. Keep absolute indices so missing rows never shift labels.
    const url = new URL(location.href);
    // A conflict must survive the bridge. Missing data alone would allow
    // the content script to keep a cached snapshot for the same URL.
    if (/^\/video\//i.test(url.pathname) && initial.bvid && videoData.bvid
      && String(initial.bvid).toUpperCase() !== String(videoData.bvid).toUpperCase()) {
      return { schemaVersion: 1, href: location.href, archiveConflict: true };
    }
    const rawPart = url.searchParams.get("p") || "1";
    const partNo = /^\d+$/.test(rawPart) ? Number(rawPart) : 0;
    const partTitles: Record<number, string> = {};
    if (url.pathname.startsWith("/video/")
      && Array.isArray(videoData.pages) && partNo >= 1 && partNo <= pageCount) {
      for (let n = Math.max(1, partNo - 2); n <= Math.min(partNo + 2, pageCount); n++) {
        const row = videoData.pages[n - 1];
        if (typeof row?.part !== "string" || (row.page != null && Number(row.page) !== n)) continue;
        partTitles[n] = row.part.slice(0, 500);
      }
    }
    const collectionTitle = videoData.ugc_season?.title;
    // Merging IDs and counts below would hide conflicting AV part metadata.
    // A partial pages array is fine when the declared total is larger.
    const avMatched = pathAid && pathAid === aid
      && [videoData.aid, initial.aid].every((id) => id == null || ((typeof id === "string" || Number.isSafeInteger(id))
        && /^(?:av)?0*([1-9]\d*)$/i.exec(String(id))?.[1] === pathAid))
      && (!videoData.bvid || !initial.bvid || String(videoData.bvid).toUpperCase() === String(initial.bvid).toUpperCase())
      && (!declared || pages <= declared);
    // During SPA navigation the URL and the two public video IDs can disagree.
    // In that case the collection may still belong to the previous upload.
    const pathBvid = /^\/video\/(BV[a-z0-9]{10})(?:\/|$)/i.exec(url.pathname)?.[1];
    const bvid = typeof videoData.bvid === "string" ? videoData.bvid.toUpperCase() : "";
    const current = bvid && (pathBvid?.toUpperCase() === bvid || avMatched)
      && (!initial.bvid || String(initial.bvid).toUpperCase() === bvid);
    const collectionUploads = current ? collectPublicCollectionUploads(videoData.ugc_season, bvid) : undefined;
    // The previous player can still be visible. Send only the selected
    // part's duration, without sharing the pages array or its identifiers.
    const row = current && pageCount > 1 && partNo >= 1 && partNo <= pageCount && Array.isArray(videoData.pages)
      ? videoData.pages[partNo - 1] : null;
    const seconds = row && (row.page == null || row.page === partNo || row.page === String(partNo))
      && (typeof row.duration === "number" || typeof row.duration === "string") ? Number(row.duration) : 0;
    const ownerCandidates = [
      videoData.owner,
      initial.owner,
      initial.aidData && initial.aidData.owner,
      initial.videoInfo && initial.videoInfo.owner,
      initial.arc && initial.arc.owner,
      initial.view && initial.view.owner,
    ];
    const owner = ownerCandidates.find((candidate) => (
      candidate && typeof candidate === "object"
      && (candidate.mid || candidate.uid || candidate.name || candidate.username)
    )) || {};
    return {
      schemaVersion: 1,
      href: location.href,
      identity: {
        bvid: videoData.bvid || initial.bvid || "",
        ...(avMatched ? { avMatched: true } : {}),
        seasonId: initial.season_id || mediaInfo.season_id || mediaInfo.seasonId || mediaInfo.season_id_str || "",
        mediaId: initial.media_id || mediaInfo.media_id || mediaInfo.mediaId || mediaInfo.media_id_str || "",
        episodeId: epInfo.id || epInfo.ep_id || epInfo.epId || initial.ep_id || initial.epId || "",
      },
      titles: {
        videoTitle: videoData.title || "",
        ...(Object.keys(partTitles).length ? { partTitles } : {}),
        ...(typeof collectionTitle === "string" ? { collectionTitle: collectionTitle.slice(0, 500) } : {}),
        ...(collectionUploads ? { collectionUploads } : {}),
        mediaTitle: mediaInfo.title || mediaInfo.name || "",
        seasonTitle: mediaInfo.season_title || mediaInfo.seasonTitle || initial.season_title || initial.seasonTitle || epInfo.season_title || epInfo.seasonTitle || "",
        episodeTitle: epInfo.title || "",
        episodeLongTitle: epInfo.long_title || epInfo.longTitle || "",
        shareCopy: epInfo.share_copy || epInfo.shareCopy || "",
      },
      owner: {
        mid: owner.mid || "",
        uid: owner.uid || "",
        name: owner.name || "",
        username: owner.username || "",
      },
      durationSeconds: videoData.duration || initial.duration || 0,
      ...(seconds > 0 && seconds <= 7 * 24 * 60 * 60 ? { partDuration: { page: partNo, duration: seconds } } : {}),
      pageCount,
      ...(pageCount > declaredCount ? { pageCountInferred: true } : {}),
    };
  }

  function normalizeBilibiliPublicPageState(value: Partial<RawPageState> | null | undefined) {
    const input = value && typeof value === "object" ? value : {};
    const href = normalizeBilibiliStateHref(input.href);
    if (!href) throw new Error("Invalid page-state URL");
    const identity = input.identity && typeof input.identity === "object" ? input.identity : {};
    const titles = input.titles && typeof input.titles === "object" ? input.titles : {};
    const owner = input.owner && typeof input.owner === "object" ? input.owner : {};
    const duration = Number(input.durationSeconds);
    const pageCount = Number(input.pageCount);
    const url = new URL(href);
    const rawPart = url.searchParams.get("p") || "1";
    const partNo = /^\d+$/.test(rawPart) ? Number(rawPart) : 0;
    const partTitles: Record<number, string> = {};
    if (titles.partTitles && typeof titles.partTitles === "object" && !Array.isArray(titles.partTitles)
      && url.pathname.startsWith("/video/") && Number.isInteger(pageCount) && pageCount <= 500
      && partNo >= 1 && partNo <= pageCount) {
      for (let n = Math.max(1, partNo - 2); n <= Math.min(partNo + 2, pageCount); n++) {
        const title = titles.partTitles[n];
        if (typeof title === "string" && title.trim()) partTitles[n] = normalizePublicText(title, 500);
      }
    }
    const uploads = titles.collectionUploads;
    const pathBvid = /^\/video\/(BV[a-z0-9]{10})(?:\/|$)/i.exec(url.pathname)?.[1];
    const avMatched = identity.avMatched === true && /^\/video\/av0*[1-9]\d*(?:\/|$)/i.test(url.pathname);
    const selected = input.partDuration;
    const partDuration = selected && Number.isInteger(pageCount) && pageCount > 1 && pageCount <= 500
      && partNo >= 1 && partNo <= pageCount && selected.page === partNo
      && (avMatched || (pathBvid && pathBvid.toUpperCase() === String(identity.bvid).toUpperCase()))
      && Number.isFinite(selected.duration) && selected.duration > 0 && selected.duration <= 7 * 24 * 60 * 60
      ? { page: partNo, duration: selected.duration } : undefined;
    let collectionUploads: PublicCollectionUploads | undefined;
    if (uploads && typeof identity.bvid === "string" && /^BV[a-z0-9]{10}$/i.test(identity.bvid)
      && (pathBvid?.toUpperCase() === identity.bvid.toUpperCase() || avMatched)
      && Array.isArray(uploads.otherTitles)) {
      const clean = (value: unknown) => typeof value === "string"
        ? normalizePublicText(value.slice(0, 500).replace(/(?:https?:)?\/\/\S+|BV[a-z0-9]{10}/gi, "").replace(/[\u0000-\u001f]/g, " "), 240) : "";
      const currentTitle = clean(uploads.currentTitle);
      const otherTitles = new Set(uploads.otherTitles.slice(0, 12).map(clean));
      otherTitles.delete("");
      otherTitles.delete(currentTitle);
      if (currentTitle) collectionUploads = { currentTitle, otherTitles: [...otherTitles] };
    }
    return {
      schemaVersion: 1,
      href,
      ...(input.archiveConflict === true && /^\/video\//i.test(url.pathname) ? { archiveConflict: true } : {}),
      identity: {
        bvid: /^BV[a-z0-9]{5,20}$/i.test(String(identity.bvid || "")) ? String(identity.bvid) : "",
        ...(identity.avMatched === true ? { avMatched: true } : {}),
        seasonId: normalizeNumericId(identity.seasonId),
        mediaId: normalizeNumericId(identity.mediaId),
        episodeId: normalizeNumericId(typeof identity.episodeId === "string"
          ? identity.episodeId.replace(/^ep([1-9]\d{0,19})$/i, "$1") : identity.episodeId),
      },
      titles: {
        videoTitle: normalizePublicText(titles.videoTitle, 500),
        ...(Object.keys(partTitles).length ? { partTitles } : {}),
        ...(typeof titles.collectionTitle === "string" ? { collectionTitle: normalizePublicText(titles.collectionTitle, 500) } : {}),
        ...(collectionUploads ? { collectionUploads } : {}),
        mediaTitle: normalizePublicText(titles.mediaTitle, 500),
        seasonTitle: normalizePublicText(titles.seasonTitle, 500),
        episodeTitle: normalizePublicText(titles.episodeTitle, 500),
        episodeLongTitle: normalizePublicText(titles.episodeLongTitle, 500),
        shareCopy: normalizePublicText(titles.shareCopy, 500),
      },
      owner: {
        mid: normalizeNumericId(owner.mid),
        uid: normalizeNumericId(owner.uid),
        name: normalizePublicText(owner.name, 100),
        username: normalizePublicText(owner.username, 100),
      },
      durationSeconds: Number.isFinite(duration) && duration > 0 && duration <= 7 * 24 * 60 * 60 ? duration : 0,
      pageCount: Number.isInteger(pageCount) && pageCount > 0 && pageCount <= 500 ? pageCount : 0,
      ...(partDuration ? { partDuration } : {}),
      ...(input.pageCountInferred === true ? { pageCountInferred: true } : {}),
    };
  }

  function normalizeBilibiliStateHref(value: unknown) {
    try {
      const parsed = new URL(String(value || ""));
      return parsed.protocol === "https:"
        && parsed.hostname === "www.bilibili.com"
        && (parsed.pathname.startsWith("/video/") || parsed.pathname.startsWith("/bangumi/play/"))
        ? parsed.href
        : "";
    } catch (_error) {
      return "";
    }
  }

  function normalizeNumericId(value: unknown) {
    const text = String(value == null ? "" : value).trim();
    return /^\d{1,20}$/.test(text) ? text : "";
  }

  function normalizePublicText(value: unknown, maxLength: number) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim().slice(0, maxLength);
  }

  function isDeleteBridgeUrl(url: unknown) {
    try {
      const parsed = new URL(String(url || ""));
      return parsed.origin === "https://bgm.tv" && !parsed.username && !parsed.password
        && /^\/subject\/\d+\/?$/.test(parsed.pathname)
        && /^[a-f0-9]{32}$/.test(parsed.searchParams.get("biligumi_delete_bridge") || "");
    } catch (_error) {
      return false;
    }
  }

  async function recognizeAiTitle(fields: AiFields, whitelist: string): Promise<AiResult> {
    const saved = await chrome.storage.local.get("biligumi.ai");
    const config = aiSettings(saved["biligumi.ai"]);
    if (!config.enabled) throw new Error("AI 识别已关闭。");
    const origins = [aiHostPermission(config.endpoint)];
    if (!await chrome.permissions.contains({ origins })) throw new Error("请在扩展选项中重新授权 AI 接口站点。");
    const current = await chrome.storage.local.get(["biligumi.ai", "biligumi.whitelist"]);
    if (!whitelist || current["biligumi.whitelist"] !== whitelist) throw new Error("白名单已更改。");
    if (JSON.stringify(current["biligumi.ai"]) !== JSON.stringify(saved["biligumi.ai"])) throw new Error("AI 配置已改变，请重新识别。");
    const result = await runAiRecognition(config, fields, fetchAiRequest);
    // As in the userscript, keep a late answer tied to the chosen model.
    // Compare only inside the worker. No configuration enters the tab.
    const latest = await chrome.storage.local.get("biligumi.ai");
    if (JSON.stringify(latest["biligumi.ai"]) !== JSON.stringify(saved["biligumi.ai"])) throw new Error("AI 配置已改变，请重新识别。");
    return result;
  }

  function isAllowedExtensionUpdateSender(sender: Sender) {
    if (!sender || sender.id !== chrome.runtime.id) return false;
    const senderUrl = String(sender.url || "");
    if (senderUrl === chrome.runtime.getURL("options.html")) {
      return sender.frameId === undefined || sender.frameId === 0;
    }
    return Boolean(sender.frameId === 0
      && sender.tab
      && Number.isInteger(sender.tab.id)
      && isBilibiliVideoUrl(senderUrl || sender.tab.url));
  }

  function isValidExtensionVersion(value: unknown) {
    const parts = String(value || "").split(".");
    return parts.length >= 1
      && parts.length <= 4
      && parts.every((part) => /^(?:0|[1-9]\d*)$/.test(part) && Number(part) <= 65535);
  }

  function compareExtensionVersions(left: string, right: string) {
    const a = String(left || "").split(".").map(Number);
    const b = String(right || "").split(".").map(Number);
    const length = Math.max(a.length, b.length);
    for (let index = 0; index < length; index += 1) {
      const difference = (a[index] || 0) - (b[index] || 0);
      if (difference) return difference > 0 ? 1 : -1;
    }
    return 0;
  }

  function parseExtensionUpdateManifest(source: string) {
    const manifest: { manifest_version?: unknown; name?: unknown; version?: unknown } | null = JSON.parse(String(source || ""));
    const version = String(manifest && manifest.version || "").trim();
    if (
      !manifest
      || manifest.manifest_version !== 3
      || manifest.name !== "Biligumi Connector"
      || !isValidExtensionVersion(version)
    ) {
      throw new Error("Update source returned an invalid extension manifest");
    }
    return { version };
  }

  function normalizeExtensionUpdateCache(value: UpdateCache | null, currentVersion: string): UpdateResult | null {
    if (!value || typeof value !== "object") return null;
    const checkedAt = Number(value.checkedAt) || 0;
    const age = Date.now() - checkedAt;
    const remoteVersion = String(value.remoteVersion || "");
    const source = EXTENSION_UPDATE_SOURCES.find((item) => item.id === value.sourceId);
    if (
      !source
      || !isValidExtensionVersion(remoteVersion)
      || checkedAt <= 0
      || age < 0
      || age > EXTENSION_UPDATE_CACHE_TTL_MS
    ) return null;
    return {
      status: compareExtensionVersions(remoteVersion, currentVersion) > 0 ? "available" : "current",
      currentVersion,
      remoteVersion,
      source: { id: source.id, label: source.label },
      checkedAt,
    };
  }

  async function checkExtensionUpdate(force = false): Promise<UpdateResult> {
    const seq = ++extensionUpdateCheckSeq;
    const supersedingResult = () => latestExtensionUpdate && latestExtensionUpdate.seq > seq ? latestExtensionUpdate.result : null;
    const currentVersion = String(chrome.runtime.getManifest().version || "");
    if (!force) {
      await latestExtensionUpdate?.saved;
      const cached = normalizeExtensionUpdateCache(await getExtensionUpdateCache(), currentVersion);
      const newer = supersedingResult();
      if (newer) return newer;
      if (cached) return cached;
    }

    for (const configuredSource of EXTENSION_UPDATE_SOURCES) {
      try {
        const source = await resolveExtensionUpdateSource(configuredSource);
        const manifestText = await fetchExtensionUpdateText(source.manifestUrl);
        const remote = parseExtensionUpdateManifest(manifestText);
        const newer = supersedingResult();
        if (newer) return newer;
        const result: UpdateResult = {
          status: compareExtensionVersions(remote.version, currentVersion) > 0 ? "available" : "current",
          currentVersion,
          remoteVersion: remote.version,
          source: { id: source.id, label: source.label },
          checkedAt: Date.now(),
        };
        // Pages and the options UI can start overlapping checks. Only a
        // successful later check supersedes this one. Serialize storage too,
        // since an earlier write may already be waiting for its callback.
        const cache = {
          remoteVersion: result.remoteVersion,
          sourceId: result.source.id,
          checkedAt: result.checkedAt,
        };
        const saved = (latestExtensionUpdate?.saved ?? Promise.resolve())
          .then(() => setExtensionUpdateCache(cache)).catch(() => {});
        latestExtensionUpdate = { seq, result, saved };
        await saved;
        return supersedingResult() || result;
      } catch (_error) {
        const newer = supersedingResult();
        if (newer) return newer;
        // GitHub is preferred; resolve and check the GitCode commit-specific fallback next.
      }
    }

    return {
      status: "error",
      currentVersion,
      remoteVersion: "",
      source: null,
      checkedAt: Date.now(),
    };
  }

  async function resolveExtensionUpdateSource(source: UpdateSource) {
    if (source.id !== "gitcode") return source;
    const branchText = await fetchExtensionUpdateText(source.branchUrl, "application/json");
    const branch: { commit?: { id?: unknown; sha?: unknown } } | null = JSON.parse(branchText);
    const commit = String(branch && branch.commit && (branch.commit.id || branch.commit.sha) || "").trim();
    if (!/^[a-f0-9]{40}$/i.test(commit)) throw new Error("GitCode returned an invalid commit");
    return {
      ...source,
      manifestUrl: `${source.rawUrl}?ref=${commit}`,
    };
  }

  async function fetchExtensionUpdateText(url: string, accept = "application/json,text/plain,*/*") {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), EXTENSION_UPDATE_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        method: "GET",
        headers: { Accept: accept },
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Update source response failed (${response.status})`);
      const text = await readBoundedExtensionUpdateText(response);
      if (!text) throw new Error(`Update source response failed (${response.status})`);
      return text;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async function readBoundedExtensionUpdateText(response: Response) {
    const declaredLength = Number(response.headers && response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > EXTENSION_UPDATE_MAX_RESPONSE_BYTES) {
      await response.body?.cancel().catch(() => {});
      throw new Error("Update source response is too large");
    }

    if (!response.body || typeof response.body.getReader !== "function") {
      const text = await response.text();
      if (new TextEncoder().encode(text).byteLength > EXTENSION_UPDATE_MAX_RESPONSE_BYTES) {
        throw new Error("Update source response is too large");
      }
      return text;
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > EXTENSION_UPDATE_MAX_RESPONSE_BYTES) {
        await reader.cancel().catch(() => {});
        throw new Error("Update source response is too large");
      }
      chunks.push(value);
    }

    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder().decode(bytes);
  }

  async function openExtensionUpdatePage(sourceId?: string) {
    const source = EXTENSION_UPDATE_SOURCES.find((item) => item.id === String(sourceId || ""))
      || EXTENSION_UPDATE_SOURCES[0];
    await tabsCreate({ url: source.pageUrl, active: true });
  }

  function getExtensionUpdateCache(): Promise<UpdateCache | null> {
    return new Promise((resolve) => {
      chrome.storage.local.get(EXTENSION_UPDATE_CACHE_KEY, (items: Record<string, UpdateCache>) => {
        if (chrome.runtime.lastError) return resolve(null);
        resolve(items && items[EXTENSION_UPDATE_CACHE_KEY] && typeof items[EXTENSION_UPDATE_CACHE_KEY] === "object"
          ? items[EXTENSION_UPDATE_CACHE_KEY]
          : null);
      });
    });
  }

  function setExtensionUpdateCache(value: UpdateCache): Promise<void> {
    return new Promise((resolve) => {
      chrome.storage.local.set({ [EXTENSION_UPDATE_CACHE_KEY]: value }, () => {
        // A cache failure must not discard an already validated update.
        if (chrome.runtime.lastError) console.warn("[Biligumi Connector] Failed to cache update:", chrome.runtime.lastError.message);
        resolve();
      });
    });
  }

  function isDeleteBridgeTabUrl(url: unknown) {
    if (isDeleteBridgeUrl(url)) return true;
    try {
      const parsed = new URL(String(url || ""));
      return parsed.origin === "https://bgm.tv" && !parsed.username && !parsed.password && parsed.pathname === "/login";
    } catch (_error) {
      return false;
    }
  }

  async function handleHttpRequest(request: HttpRequest, sender: Sender) {
    if (!isAllowedHttpSender(sender)) throw makeHttpProxyError("Blocked extension request sender", "validation");
    const normalized = normalizeHttpRequest(request);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), normalized.timeout);
    try {
      const response = await fetch(normalized.url, {
        method: normalized.method,
        headers: normalized.headers,
        ...(normalized.body === undefined ? {} : { body: normalized.body }),
        credentials: normalized.credentials,
        redirect: normalized.redirect,
        signal: controller.signal,
      });
      // redirect: "error" produces the same TypeError as a connection failure.
      // A blocked redirect must never qualify for a retry or relay fallback.
      const web = normalized.redirect === "follow";
      if (response.type === "opaqueredirect" || [301, 302, 303, 307, 308].includes(response.status)
        || (web ? classifyHttpTarget(response.url) !== "web"
          : response.redirected || (response.url && response.url !== normalized.url))) {
        await response.body?.cancel().catch(() => {});
        throw makeHttpProxyError(web ? "Blocked webpage redirect" : "Blocked API redirect", "validation");
      }
      const responseText = await response.text();
      const responseHeaders: string[] = [];
      response.headers.forEach((value, key) => {
        responseHeaders.push(`${key}: ${value}`);
      });
      return {
        status: response.status,
        statusText: response.statusText,
        responseText,
        response: normalized.responseType === "json" ? tryParseJson(responseText) : responseText,
        responseHeaders: responseHeaders.join("\r\n"),
        finalUrl: response.url,
      };
    } catch (error) {
      if (error && typeof error === "object" && "name" in error && error.name === "AbortError") throw makeHttpProxyError("Extension HTTP request timed out", "timeout");
      if (error && typeof error === "object" && "errorKind" in error && error.errorKind) throw error;
      throw makeHttpProxyError(String(error && typeof error === "object" && "message" in error && error.message || error), "network");
    } finally {
      clearTimeout(timeoutId);
    }
  }

  function normalizeHttpRequest(request: HttpRequest): NormalizedRequest {
    const url = String(request && request.url || "");
    const target = classifyHttpTarget(url);
    if (!target) throw makeHttpProxyError("Blocked extension request URL", "validation");
    const method = String(request && request.method || "GET").toUpperCase();
    const allowedMethods = target === "api" ? new Set(["GET", "POST", "PATCH"]) : new Set(["GET"]);
    if (!allowedMethods.has(method)) throw makeHttpProxyError("Blocked extension request method", "validation");
    const body = request && request.data != null ? String(request.data) : undefined;
    if (method === "GET" && body) throw makeHttpProxyError("Blocked GET request body", "validation");
    if (body && new TextEncoder().encode(body).byteLength > 64 * 1024) throw makeHttpProxyError("Blocked oversized request body", "validation");
    const headers = filterRequestHeaders(request && request.headers, target);
    return {
      url,
      method,
      headers,
      body: method === "GET" ? undefined : body,
      responseType: String(request && request.responseType || ""),
      credentials: target === "web" && request && request.withCredentials ? "include" : "omit",
      redirect: target === "web" ? "follow" : "manual",
      timeout: Math.max(1000, Math.min(120000, Number(request && request.timeout) || 30000)),
    };
  }

  function isAllowedHttpSender(sender: Sender) {
    if (!sender || sender.frameId !== 0 || !sender.tab || !Number.isInteger(sender.tab.id)) return false;
    const url = sender.url || sender.tab.url || "";
    return isBilibiliVideoUrl(url) || isDeleteBridgeTabUrl(url);
  }

  function classifyHttpTarget(url: string): HttpTarget | "" {
    try {
      const parsed = new URL(String(url || ""));
      if (parsed.protocol !== "https:" || parsed.port || parsed.username || parsed.password || parsed.hash) return "";
      const apiHosts = new Set(["api.bgm.tv", "api.bgmapi.com"]);
      if (apiHosts.has(parsed.hostname) && parsed.pathname.startsWith("/v0/")) return "api";
      if (parsed.hostname === "bgmstat.us" && !parsed.search && ["/api/status", "/api/feed.atom"].includes(parsed.pathname)) return "status";
      if (parsed.hostname === "bgm.tv" && /^\/(?:subject\/\d+|login)(?:\/)?$/.test(parsed.pathname)) return "web";
      return "";
    } catch (_error) {
      return "";
    }
  }

  function filterRequestHeaders(headers: RequestHeaders | undefined, target: HttpTarget = "api") {
    const allowed = target === "api"
      ? new Set(["accept", "content-type", "authorization"])
      : new Set(["accept"]);
    const result: Record<string, string> = {};
    Object.entries(headers && typeof headers === "object" ? headers : {}).forEach(([key, value]) => {
      const normalizedKey = String(key || "").toLowerCase();
      if (!allowed.has(normalizedKey)) return;
      result[key] = String(value);
    });
    return result;
  }

  function makeHttpProxyError(message: string, errorKind: HttpErrorKind) {
    const error: HttpError = new Error(message);
    error.errorKind = errorKind;
    return error;
  }


  function tryParseJson(value: string): unknown {
    try {
      return value ? JSON.parse(value) : null;
    } catch (_error) {
      return null;
    }
  }

  function queuePendingUpdateTask(task: () => Promise<void>) {
    const update = pendingUpdateQueue.catch(() => {}).then(task);
    pendingUpdateQueue = update.catch(() => {});
    return update;
  }

  function getPendingUpdateTabs(): Promise<PendingUpdate | null> {
    return new Promise((resolve, reject) => {
      chrome.storage.local.get(EXTENSION_UPDATE_PENDING_TABS_KEY, (items: Record<string, PendingUpdate>) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(items && items[EXTENSION_UPDATE_PENDING_TABS_KEY] || null);
      });
    });
  }

  function setPendingUpdateTabs(state: PendingUpdate): Promise<void> {
    return new Promise((resolve, reject) => {
      chrome.storage.local.set({ [EXTENSION_UPDATE_PENDING_TABS_KEY]: state }, () => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve();
      });
    });
  }

  function clearPendingUpdateTabs(): Promise<void> {
    return new Promise((resolve, reject) => {
      chrome.storage.local.remove(EXTENSION_UPDATE_PENDING_TABS_KEY, () => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve();
      });
    });
  }

  function normalizePendingUpdateTabs(value: PendingUpdate | null): PendingUpdate | null {
    if (!value || typeof value !== "object") return null;
    const oldVersion = String(value.oldVersion || "");
    const newVersion = String(value.newVersion || "");
    const createdAt = Number(value.createdAt);
    const age = Date.now() - createdAt;
    if (
      !isValidExtensionVersion(oldVersion)
      || !isValidExtensionVersion(newVersion)
      || compareExtensionVersions(newVersion, oldVersion) <= 0
      || newVersion !== String(chrome.runtime.getManifest().version || "")
      || !Number.isFinite(createdAt)
      || createdAt <= 0
      || age < 0
      || age > EXTENSION_UPDATE_PENDING_TTL_MS
      || !Array.isArray(value.tabs)
      || value.tabs.length > 1000
    ) return null;
    const tabs = value.tabs.filter((tab) => (
      tab && Number.isInteger(tab.id) && tab.id > 0 && isBilibiliVideoUrl(tab.url)
    ));
    return { oldVersion, newVersion, createdAt, tabs };
  }

  async function markTabsForUpdatedExtension(details: chrome.runtime.InstalledDetails) {
    const oldVersion = String(details && details.previousVersion || "");
    const newVersion = String(chrome.runtime.getManifest().version || "");
    if (
      !details || details.reason !== "update"
      || !isValidExtensionVersion(oldVersion)
      || !isValidExtensionVersion(newVersion)
      || compareExtensionVersions(newVersion, oldVersion) <= 0
    ) return;
    const createdAt = Date.now();
    const tabs = (await tabsQuery({ url: BILIBILI_URL_PATTERNS }))
      .filter((tab): tab is Tab & { id: number; url: string } => Number.isInteger(tab.id)
        && tab.id! > 0
        && tab.status === "complete"
        && !tab.pendingUrl
        && !tab.discarded
        && isBilibiliVideoUrl(tab.url))
      .map((tab) => ({ id: tab.id, url: tab.url }));
    if (tabs.length) {
      await setPendingUpdateTabs({ oldVersion, newVersion, createdAt, tabs });
    } else {
      await clearPendingUpdateTabs();
    }
  }

  async function removePendingUpdateTab(tabId: number) {
    const raw = await getPendingUpdateTabs();
    if (!raw) return;
    const state = normalizePendingUpdateTabs(raw);
    if (!state) {
      await clearPendingUpdateTabs();
      return;
    }
    const tabs = state.tabs.filter((tab) => tab.id !== tabId);
    if (tabs.length === state.tabs.length) return;
    if (tabs.length) await setPendingUpdateTabs({ ...state, tabs });
    else await clearPendingUpdateTabs();
  }

  async function reloadUpdatedTabOnReturn(tabId: number) {
    const raw = await getPendingUpdateTabs();
    if (!raw) return;
    const state = normalizePendingUpdateTabs(raw);
    if (!state) {
      await clearPendingUpdateTabs();
      return;
    }
    if (!state.tabs.some((entry) => entry.id === tabId)) return;
    const tab = await tabsGet(tabId);
    if (!tab || !isBilibiliVideoUrl(tab.url) || tab.pendingUrl || tab.discarded) {
      await removePendingUpdateTab(tabId);
      return;
    }
    // A dynamically inserted iframe can keep tabs.get() at "loading"
    // even though the video document is already complete.
    const loadingAtReturn = tab.status === "loading";
    if (!tab.active || (!loadingAtReturn && tab.status !== "complete")) return;
    // Consume before reload so overlapping activation and focus events cannot reload twice.
    const expectedUrl = tab.url;
    await removePendingUpdateTab(tabId);
    // A history change and a full navigation can produce the same tab events.
    // Only reload a completed main frame that predates the upgrade.
    try {
      const [frame] = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        // A new document may still be waiting for a script. Don't hold
        // other tabs until document_idle. Chrome before 102 rejects this
        // option, so keep the original call for completed tabs.
        ...(loadingAtReturn ? { injectImmediately: true } : {}),
        func: () => {
          const page = globalThis as typeof globalThis & { document: { readyState: string } };
          return page.document.readyState === "complete" ? performance.timeOrigin : 0;
        },
      });
      const start = frame?.result;
      if (typeof start !== "number" || !(start > 0 && start < state.createdAt)) return;
    } catch (_) {
      return;
    }
    // The tab can navigate or lose focus during the asynchronous checks.
    const current = await tabsGet(tabId);
    if (!current || current.url !== expectedUrl || current.pendingUrl || current.discarded) return;
    if (current.status !== "complete" && !(loadingAtReturn && current.status === "loading")) return;
    if (!current.active) {
      // The same document is still present. Wait for its next activation.
      await setPendingUpdateTabs(state);
      return;
    }
    await tabsReload(tabId);
  }

  chrome.runtime.onInstalled.addListener((details) => {
    queuePendingUpdateTask(() => markTabsForUpdatedExtension(details)).catch(() => {});
  });

  chrome.runtime.onStartup.addListener(() => {
    queuePendingUpdateTask(clearPendingUpdateTabs).catch(() => {});
    // Older Chrome versions fall back to local storage for session-only tab
    // IDs. Clear them on browser startup, not on MV3 worker reactivation.
    if (!chrome.storage.session) {
      runtimeStateUpdateQueue = runtimeStateUpdateQueue.then(() => new Promise<void>((resolve) => {
        chrome.storage.local.get(null, (items) => {
          if (chrome.runtime.lastError) return resolve();
          const keys = Object.keys(items).filter(key => key === RUNTIME_STATE_KEY || key.startsWith(DELETE_BRIDGE_OPENER_PREFIX));
          if (!keys.length) return resolve();
          chrome.storage.local.remove(keys, () => { void chrome.runtime.lastError; resolve(); });
        });
      })).catch(() => {});
    }
  });

  chrome.commands.onCommand.addListener((command, tab) => {
    if (command === COMMAND_SKIP_OPED) {
      executeSkipCommand(tab).catch((error) => {
        console.warn("[Biligumi OP/ED] command failed:", error);
      });
    }
  });

  chrome.tabs.onActivated.addListener((activeInfo) => {
    queuePendingUpdateTask(() => reloadUpdatedTabOnReturn(activeInfo.tabId)).catch(() => {});
    chrome.tabs.get(activeInfo.tabId, (tab) => {
      if (chrome.runtime.lastError || !isBilibiliVideoUrl(tab && tab.url)) return;
      recordBilibiliTab(tab, { reason: "tab-activated" }).catch(() => {});
    });
  });

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    // State-only pushState/replaceState and same-URL reloads both report
    // loading without a URL. Check the document's time origin on return.
    const nextUrl = changeInfo.url || tab.url;
    const reload = changeInfo.status === "loading" && (!isBilibiliVideoUrl(nextUrl) || tab.pendingUrl);
    if (reload || changeInfo.discarded || tab.discarded) {
      queuePendingUpdateTask(() => removePendingUpdateTab(tabId)).catch(() => {});
    }
    if (changeInfo.discarded || tab.discarded) return;
    if (!isBilibiliVideoUrl(nextUrl)) return;
    recordBilibiliTab({ ...tab, id: tabId, url: nextUrl }, { reason: "tab-updated" }).catch(() => {});
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    const storage = getStorageArea();
    const key = DELETE_BRIDGE_OPENER_PREFIX + tabId;
    const notifyOpener = () => storage.get(key, (items: Record<string, number | { opener: number; nonce: string }>) => {
      const record = items?.[key];
      if (chrome.runtime.lastError || !record) return;
      const opener = typeof record === "number" ? record : record.opener;
      if (!Number.isInteger(opener)) return;
      storage.remove(key, () => { void chrome.runtime.lastError; });
      tabsSendMessage(opener, { type: "biligumi-delete-bridge-closed", tabId }).catch(() => {});
      // A reloaded opener has lost its tab handle. Record only the exact
      // closure, never rewrite a task the first-party page may be claiming.
      if (typeof record === "number" || !/^[a-f0-9]{32}$/.test(record.nonce)) return;
      chrome.storage.local.get(DELETE_BRIDGE_TASK_KEY, items => {
        const raw = items?.[DELETE_BRIDGE_TASK_KEY];
        if (chrome.runtime.lastError || typeof raw !== "string") return;
        try {
          const task = JSON.parse(raw);
          if (task?.nonce === record.nonce && (task.status === "pending" || task.status === "awaiting-login")) {
            chrome.storage.local.set({ [DELETE_BRIDGE_TASK_KEY + ".closed"]: record.nonce }, () => { void chrome.runtime.lastError; });
          }
        } catch (_) {
          // Missing or unreadable tasks cannot establish which login closed.
        }
      });
    });
    const pending = openingDeleteBridges.get(tabId) || (!chrome.storage.session && runtimeStateUpdateQueue);
    if (pending) pending.then(notifyOpener).catch(() => {});
    else notifyOpener();
    queuePendingUpdateTask(() => removePendingUpdateTab(tabId)).catch(() => {});
  });

  chrome.windows.onFocusChanged.addListener((windowId) => {
    if (windowId === chrome.windows.WINDOW_ID_NONE) return;
    queuePendingUpdateTask(async () => {
      const tabs = await tabsQuery({ active: true, windowId });
      if (tabs[0]) await reloadUpdatedTabOnReturn(tabs[0].id!);
    }).catch(() => {});
  });

  function getSkipSelection(url: string): SkipSelection {
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace(/\/+$/, "");
    if (!pathname.startsWith("/video/")) return { path };
    const raw = searchParams.get("p") || "";
    const part = /^\d+$/.test(raw) ? Number(raw) : 0;
    return { path, part: Number.isSafeInteger(part) && part > 0 ? part : 1 };
  }

  async function executeSkipCommand(origin?: Tab) {
    // Chrome supplies the tab at keydown. A later focus change or navigation
    // must not redirect that command to another player.
    if (origin && isBilibiliVideoUrl(origin.url)) {
      const switching = { ok: false, handled: true, reason: "switching" };
      if (origin.id == null || origin.discarded || origin.pendingUrl) return switching;
      const selection = getSkipSelection(origin.url);
      const tab = await tabsGet(origin.id);
      if (!tab || tab.discarded || tab.pendingUrl || !isBilibiliVideoUrl(tab.url)) return switching;
      const current = getSkipSelection(tab.url);
      if (current.path !== selection.path || current.part !== selection.part) return switching;
      return sendSkipMessage(origin.id, selection);
    }
    const candidates = await getCandidateTabs(Boolean(origin?.url));
    for (const { id, selection } of candidates) {
      const response = await sendSkipMessage(id, selection);
      // Older open tabs can identify a player without setting handled.
      // A rejected seek must not advance an unrelated video in another tab.
      if (response.ok || response.handled || response.reason === "unchanged"
        || response.reason === "disabled" || response.reason === "error") return response;
    }
    return { ok: false, reason: "no-bilibili-tab" };
  }

  async function getCandidateTabs(fromNonVideoTab: boolean) {
    await runtimeStateUpdateQueue.catch(() => {});
    const state = await getRuntimeState().catch(() => ({} as RuntimeState));
    const candidateIds: (number | undefined | null)[] = [];

    const activeTabs = await tabsQuery({ active: true, lastFocusedWindow: true });
    for (const tab of activeTabs) {
      if (isBilibiliVideoUrl(tab.url)) candidateIds.push(tab.id);
    }

    // A video focused after keydown must not displace the PiP window.
    // A persisted tab ID alone cannot confirm that PiP is still open.
    const preferPiP = fromNonVideoTab && candidateIds.length > 0
      && state.lastPiPTabId != null && !candidateIds.includes(state.lastPiPTabId);
    if (preferPiP) candidateIds.unshift(state.lastPiPTabId);
    else candidateIds.push(state.lastPiPTabId);
    candidateIds.push(state.lastActiveBilibiliTabId, state.lastBilibiliTabId);

    const queriedTabs = await tabsQuery({ url: BILIBILI_URL_PATTERNS });
    queriedTabs
      .sort((a, b) => {
        if (a.active !== b.active) return a.active ? -1 : 1;
        return Number(b.lastAccessed || 0) - Number(a.lastAccessed || 0);
      })
      .forEach((tab) => candidateIds.push(tab.id));

    const uniqueIds = Array.from(new Set(candidateIds.filter((id): id is number => Number.isInteger(id))));
    const tabs = [];
    for (const id of uniqueIds) {
      const tab = await tabsGet(id);
      if (!tab || !isBilibiliVideoUrl(tab.url)) continue;
      const selection = getSkipSelection(tab.url);
      if (preferPiP && id === state.lastPiPTabId) {
        if (tab.discarded || tab.pendingUrl) continue;
        selection.pipOnly = true;
      }
      tabs.push({ id, selection });
    }
    return tabs;
  }

  async function sendSkipMessage(tabId: number, selection: SkipSelection): Promise<SkipReply & { delivered: boolean; error?: string }> {
    try {
      const response = await tabsSendMessage(tabId, { type: MSG_EXECUTE_SKIP, source: "command", selection });
      return response && typeof response === "object" ? { delivered: true, ...response } : { delivered: true, ok: false, reason: "empty-response" };
    } catch (error) {
      return { delivered: false, ok: false, reason: "message-failed", error: String(error && typeof error === "object" && "message" in error && error.message || error) };
    }
  }

  async function recordBilibiliTab(tab: Tab, pageState: PageState) {
    const tabUrl = (tab && tab.url) || (pageState && pageState.url) || "";
    if (!tab || !tab.id || !isBilibiliVideoUrl(tabUrl)) return;
    const now = Date.now();
    // Each event must read the preceding event's committed state before merging.
    const update = runtimeStateUpdateQueue.catch(() => {}).then(async () => {
      const state = await getRuntimeState();
      const nextState: RuntimeState = {
        ...state,
        lastBilibiliTabId: tab.id,
        lastBilibiliUrl: tabUrl,
        lastUpdatedAt: now,
      };

      if (tab.active || pageState.reason === "focus" || pageState.reason === "visibility-visible") {
        nextState.lastActiveBilibiliTabId = tab.id;
      }

      if (pageState.pip === true) {
        nextState.lastPiPTabId = tab.id;
        nextState.lastPiPUrl = tabUrl;
        nextState.lastPiPAt = now;
      } else if (pageState.pip === false && state.lastPiPTabId === tab.id) {
        nextState.lastPiPTabId = null;
        nextState.lastPiPUrl = "";
        delete nextState.lastPiPAt;
      }

      await setRuntimeValue(RUNTIME_STATE_KEY, nextState);
    });
    runtimeStateUpdateQueue = update.catch(() => {});
    await update;
  }

  function isBilibiliVideoUrl(url: string | undefined): url is string {
    try {
      const parsed = new URL(url || "");
      return parsed.protocol === "https:"
        && parsed.hostname === "www.bilibili.com"
        && (parsed.pathname.startsWith("/video/") || parsed.pathname.startsWith("/bangumi/play/"));
    } catch (_error) {
      return false;
    }
  }

  function getStorageArea() {
    return chrome.storage.session || chrome.storage.local;
  }

  function getRuntimeState(): Promise<RuntimeState> {
    return new Promise((resolve, reject) => {
      getStorageArea().get(RUNTIME_STATE_KEY, (items: Record<string, RuntimeState>) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        resolve(items && items[RUNTIME_STATE_KEY] && typeof items[RUNTIME_STATE_KEY] === "object"
          ? items[RUNTIME_STATE_KEY]
          : {});
      });
    });
  }

  function setRuntimeValue(key: string, value: unknown): Promise<void> {
    return new Promise((resolve, reject) => {
      getStorageArea().set({ [key]: value }, () => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve();
      });
    });
  }

  function tabsQuery(queryInfo: chrome.tabs.QueryInfo): Promise<Tab[]> {
    return new Promise((resolve) => {
      chrome.tabs.query(queryInfo, (tabs) => {
        if (chrome.runtime.lastError) {
          resolve([]);
          return;
        }
        resolve(Array.isArray(tabs) ? tabs : []);
      });
    });
  }

  function tabsCreate(createProperties: chrome.tabs.CreateProperties): Promise<Tab | null> {
    return new Promise((resolve, reject) => {
      chrome.tabs.create(createProperties, (tab) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(tab || null);
      });
    });
  }

  function tabsRemove(tabId: number): Promise<void> {
    return new Promise((resolve, reject) => {
      chrome.tabs.remove(tabId, () => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve();
      });
    });
  }

  function tabsGet(tabId: number): Promise<Tab | null> {
    return new Promise((resolve) => {
      chrome.tabs.get(tabId, (tab) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(tab || null);
      });
    });
  }

  function tabsUpdate(tabId: number | undefined, updateProperties: chrome.tabs.UpdateProperties): Promise<Tab | null> {
    return new Promise((resolve, reject) => {
      if (!Number.isInteger(tabId)) return reject(new Error("Invalid tab ID"));
      chrome.tabs.update(tabId, updateProperties, (tab) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(tab || null);
      });
    });
  }

  function tabsReload(tabId: number): Promise<void> {
    return new Promise((resolve, reject) => {
      chrome.tabs.reload(tabId, () => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve();
      });
    });
  }

  function tabsSendMessage(tabId: number, message: TabMessage): Promise<SkipReply | undefined> {
    return new Promise((resolve, reject) => {
      chrome.tabs.sendMessage(tabId, message, (response?: SkipReply) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        resolve(response);
      });
    });
  }
})();
