import type { DeleteBridgeTab } from "../types/deletion";
import type { BilibiliPageState } from "../types/inference";

export type {
  preloadChromeStorage, bindStorageMirrorUpdates,
  refreshBridgedInitialState, refreshBridgedInitialStateWithRetry, invalidateBridgedInitialState, getBridgedInitialState,
  GM_getValue, GM_getValueFresh, GM_setValue, GM_setValueAsync, GM_deleteValue, GM_deleteValueAsync,
  GM_openInTab, GM_closeTab, GM_addStyle, GM_xmlhttpRequest, isExtensionRuntimeAvailable,
};

type PageOwner = { mid: string; uid: string; name: string; username: string };
type PageSnapshot = {
  schemaVersion?: number;
  href?: string;
  identity?: { bvid?: string; episodeId?: string; seasonId?: string; mediaId?: string };
  titles?: { mediaTitle?: string; seasonTitle?: string; episodeTitle?: string; episodeLongTitle?: string; shareCopy?: string };
  owner?: Partial<PageOwner>;
  durationSeconds?: number;
  pageCount?: number;
};
type BridgedVideo = { bvid: string; duration: number; videos: number; owner: PageOwner };
type BridgedPageState = BilibiliPageState & {
  bvid?: string;
  duration?: number;
  season_title?: string;
  mediaInfo?: { season_id: string; media_id: string; title: string; name: string; season_title: string };
  epInfo?: { id: string; season_title: string; title: string; long_title: string; share_copy: string };
  videoData?: BridgedVideo;
  videoInfo?: BridgedVideo;
  owner?: PageOwner;
};

type BridgeOptions = { active?: boolean; insert?: boolean; setParent?: boolean };
type ExtensionBridgeTab = DeleteBridgeTab & Required<Omit<DeleteBridgeTab, "onclose">>;
type HttpFailure = { error?: string; errorKind?: "network" | "timeout" | "validation" };
type WorkerReply<Payload = unknown> = ({ ok: true } & Payload) | ({ ok: false } & HttpFailure);
type HttpResponse = {
  status: number;
  statusText: string;
  responseText: string;
  response: unknown;
  responseHeaders: string;
  finalUrl: string;
};
type HttpRequest = {
  url: string;
  method: string;
  headers: Record<string, string>;
  data?: string;
  responseType: string;
  timeout: number;
  withCredentials: boolean;
};
type RequestDetails = Partial<HttpRequest> & {
  url: string;
  anonymous?: boolean;
  onload?(response: HttpResponse): void;
  onerror?(error: HttpFailure): void;
  ontimeout?(error: HttpFailure): void;
  onabort?(error: HttpFailure): void;
};

declare const STORAGE_PREFIX: string;
declare const HTTP_REQUEST_MESSAGE: "biligumi-http-request";
declare const PAGE_STATE_MESSAGE: "biligumi-read-page-state-v1";
declare const DELETE_BRIDGE_STORAGE_KEY: "biligumi.deleteBridge";
declare const storageCache: Record<string, unknown>;
declare let tokenStorageChangeHandler: ((value: unknown) => void) | null;
declare let relayStorageChangeHandler: ((value: unknown) => void) | null;
declare let bridgedInitialState: BridgedPageState;
declare let bridgedInitialStateHref: string;
declare let bridgedInitialStateRequestSeq: number;

  function preloadChromeStorage(keys: string[] | null, done: (ready: boolean) => void): void {
    if (!isChromeStorageAvailable()) {
      showExtensionReloadRequired();
      done(false);
      return;
    }
    chrome.storage.local.get(keys, (items) => {
      if (chrome.runtime.lastError) {
        console.warn("[Biligumi Connector] Failed to preload chrome.storage.local:", chrome.runtime.lastError.message);
        showExtensionReloadRequired();
        done(false);
        return;
      } else {
        Object.assign(storageCache, items || {});
      }
      done(true);
    });
  }

  function refreshBridgedInitialState(): Promise<BridgedPageState> {
    if (location.hostname !== "www.bilibili.com" || !isExtensionRuntimeAvailable()) return Promise.resolve({});
    const requestHref = location.href;
    const requestSeq = ++bridgedInitialStateRequestSeq;
    return new Promise((resolve) => {
      let settled = false;
      let timeoutId = 0;
      const finish = (value: BridgedPageState) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        resolve(value);
      };
      timeoutId = window.setTimeout(() => finish({}), 1500);
      try {
        chrome.runtime.sendMessage({ type: PAGE_STATE_MESSAGE }, (result?: WorkerReply<{ state: PageSnapshot }>) => {
          if (chrome.runtime.lastError || !result || !result.ok) {
            finish({});
            return;
          }
          const compatible = toInitialStateCompat(result.state, requestHref);
          if (
            requestSeq !== bridgedInitialStateRequestSeq
            || location.href !== requestHref
            || !Object.keys(compatible).length
          ) {
            finish({});
            return;
          }
          bridgedInitialState = compatible;
          bridgedInitialStateHref = requestHref;
          finish(compatible);
        });
      } catch (_error) {
        finish({});
      }
    });
  }

  function refreshBridgedInitialStateWithRetry(retryDelays = [0, 350, 900], maxWaitMs = 2500): Promise<BridgedPageState> {
    if (location.hostname !== "www.bilibili.com" || !isExtensionRuntimeAvailable()) return Promise.resolve({});
    const delays = Array.isArray(retryDelays)
      ? retryDelays.map(Number).filter((delay) => Number.isFinite(delay) && delay >= 0)
      : [0];
    return new Promise((resolve) => {
      let settled = false;
      const timerIds: number[] = [];
      const finish = (value: BridgedPageState) => {
        if (settled) return;
        settled = true;
        timerIds.forEach((timerId) => window.clearTimeout(timerId));
        resolve(value);
      };
      const attempt = () => {
        refreshBridgedInitialState().then((value) => {
          if (value && Object.keys(value).length) finish(value);
        }, () => {});
      };
      delays.forEach((delay) => {
        if (delay === 0) {
          attempt();
        } else {
          timerIds.push(window.setTimeout(attempt, delay));
        }
      });
      timerIds.push(window.setTimeout(
        () => finish(getBridgedInitialState()),
        Math.max(1, Number(maxWaitMs) || 2500),
      ));
    });
  }

  function invalidateBridgedInitialState(): void {
    bridgedInitialStateRequestSeq += 1;
    bridgedInitialState = {};
    bridgedInitialStateHref = "";
  }

  function getBridgedInitialState(): BridgedPageState {
    return bridgedInitialStateHref === location.href ? bridgedInitialState : {};
  }

  function toInitialStateCompat(value: PageSnapshot | undefined, expectedHref = location.href): BridgedPageState {
    const snapshot = value && typeof value === "object" ? value : {};
    if (snapshot.schemaVersion !== 1 || snapshot.href !== expectedHref) return {};
    const identity = snapshot.identity && typeof snapshot.identity === "object" ? snapshot.identity : {};
    let expectedUrl;
    try {
      expectedUrl = new URL(expectedHref);
    } catch (_error) {
      return {};
    }
    if (expectedUrl.protocol !== "https:" || expectedUrl.hostname !== "www.bilibili.com") return {};
    const videoPath = expectedUrl.pathname.match(/^\/video\/(BV[a-z0-9]+)/i);
    const episodePath = expectedUrl.pathname.match(/^\/bangumi\/play\/ep(\d+)/i);
    const seasonPath = expectedUrl.pathname.match(/^\/bangumi\/play\/ss(\d+)/i);
    const mediaPath = expectedUrl.pathname.match(/^\/bangumi\/play\/md(\d+)/i);
    if (videoPath && String(identity.bvid || "").toUpperCase() !== videoPath[1].toUpperCase()) return {};
    if (episodePath && String(identity.episodeId || "") !== episodePath[1]) return {};
    if (seasonPath && String(identity.seasonId || "") !== seasonPath[1]) return {};
    if (mediaPath && String(identity.mediaId || "") !== mediaPath[1]) return {};
    const titles = snapshot.titles && typeof snapshot.titles === "object" ? snapshot.titles : {};
    const owner = snapshot.owner && typeof snapshot.owner === "object" ? snapshot.owner : {};
    const normalizedOwner = {
      mid: String(owner.mid || ""),
      uid: String(owner.uid || ""),
      name: String(owner.name || ""),
      username: String(owner.username || ""),
    };
    const mediaInfo = {
      season_id: String(identity.seasonId || ""),
      media_id: String(identity.mediaId || ""),
      title: String(titles.mediaTitle || titles.seasonTitle || ""),
      name: String(titles.mediaTitle || ""),
      season_title: String(titles.seasonTitle || ""),
    };
    const epInfo = {
      id: String(identity.episodeId || ""),
      season_title: String(titles.seasonTitle || ""),
      title: String(titles.episodeTitle || ""),
      long_title: String(titles.episodeLongTitle || ""),
      share_copy: String(titles.shareCopy || ""),
    };
    const videoData = {
      bvid: String(identity.bvid || ""),
      duration: Number(snapshot.durationSeconds) || 0,
      videos: Number.isInteger(snapshot.pageCount) && snapshot.pageCount! > 0 && snapshot.pageCount! <= 500 ? snapshot.pageCount! : 0,
      owner: normalizedOwner,
    };
    return {
      season_id: mediaInfo.season_id,
      media_id: mediaInfo.media_id,
      season_title: mediaInfo.season_title,
      bvid: videoData.bvid,
      duration: videoData.duration,
      mediaInfo,
      epInfo,
      videoData,
      videoInfo: videoData,
      owner: normalizedOwner,
    };
  }

  function bindStorageMirrorUpdates(): void {
    if (!isChromeStorageAvailable() || !chrome.storage.onChanged) return;
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") return;
      Object.entries(changes).forEach(([key, change]) => {
        if (location.hostname === "bgm.tv" && key !== DELETE_BRIDGE_STORAGE_KEY) return;
        if (Object.prototype.hasOwnProperty.call(change, "newValue")) {
          storageCache[key] = change.newValue;
        } else {
          delete storageCache[key];
        }
        if (key === "biligumi.token" && tokenStorageChangeHandler) {
          tokenStorageChangeHandler(change.newValue);
        }
        if (key === "biligumi.apiRelayAutoFallback" && relayStorageChangeHandler) {
          relayStorageChangeHandler(change.newValue);
        }
      });
    });
  }

  function GM_getValue(key: string, fallback: unknown): unknown {
    const storageKey = normalizeStorageKey(key);
    if (Object.prototype.hasOwnProperty.call(storageCache, storageKey)) return storageCache[storageKey];
    return fallback;
  }

  function GM_getValueFresh(key: string, fallback: unknown): Promise<unknown> {
    const storageKey = normalizeStorageKey(key);
    return new Promise((resolve, reject) => {
      if (!isChromeStorageAvailable() || !isExtensionRuntimeAvailable()) {
        showExtensionReloadRequired();
        reject(new Error("扩展上下文已失效，请刷新页面后重试。"));
        return;
      }
      try {
        chrome.storage.local.get(storageKey, (items) => {
          if (chrome.runtime.lastError) {
            showExtensionReloadRequired();
            reject(new Error(chrome.runtime.lastError.message || "读取扩展存储失败"));
            return;
          }
          if (items && Object.prototype.hasOwnProperty.call(items, storageKey)) {
            storageCache[storageKey] = items[storageKey];
            resolve(items[storageKey]);
            return;
          }
          delete storageCache[storageKey];
          resolve(fallback);
        });
      } catch (error) {
        showExtensionReloadRequired();
        reject(error);
      }
    });
  }

  function GM_setValue(key: string, value: string): void {
    const storageKey = normalizeStorageKey(key);
    if (!isChromeStorageAvailable() || !isExtensionRuntimeAvailable()) {
      showExtensionReloadRequired();
      throw new Error("扩展上下文已失效，请刷新页面后重试。");
    }
    const hadPrevious = Object.prototype.hasOwnProperty.call(storageCache, storageKey);
    const previousValue = storageCache[storageKey];
    storageCache[storageKey] = value;
    try {
      chrome.storage.local.set({ [storageKey]: value }, () => {
        if (chrome.runtime.lastError) {
          console.warn("[Biligumi Connector] Failed to write chrome.storage.local:", chrome.runtime.lastError.message);
          if (hadPrevious) storageCache[storageKey] = previousValue;
          else delete storageCache[storageKey];
          showExtensionReloadRequired();
        }
      });
    } catch (error) {
      if (hadPrevious) storageCache[storageKey] = previousValue;
      else delete storageCache[storageKey];
      showExtensionReloadRequired();
      throw error;
    }
  }

  function GM_setValueAsync(key: string, value: string): Promise<void> {
    const storageKey = normalizeStorageKey(key);
    return new Promise((resolve, reject) => {
      if (!isChromeStorageAvailable() || !isExtensionRuntimeAvailable()) {
        showExtensionReloadRequired();
        reject(new Error("扩展上下文已失效，请刷新页面后重试。"));
        return;
      }
      const hadPrevious = Object.prototype.hasOwnProperty.call(storageCache, storageKey);
      const previousValue = storageCache[storageKey];
      storageCache[storageKey] = value;
      try {
        chrome.storage.local.set({ [storageKey]: value }, () => {
          if (chrome.runtime.lastError) {
            if (hadPrevious) storageCache[storageKey] = previousValue;
            else delete storageCache[storageKey];
            showExtensionReloadRequired();
            reject(new Error(chrome.runtime.lastError.message || "写入扩展存储失败"));
            return;
          }
          resolve();
        });
      } catch (error) {
        if (hadPrevious) storageCache[storageKey] = previousValue;
        else delete storageCache[storageKey];
        showExtensionReloadRequired();
        reject(error);
      }
    });
  }

  function GM_deleteValue(key: string): void {
    const storageKey = normalizeStorageKey(key);
    delete storageCache[storageKey];
    if (!isChromeStorageAvailable() || !isExtensionRuntimeAvailable()) {
      showExtensionReloadRequired();
      throw new Error("扩展上下文已失效，请刷新页面后重试。");
    }
    chrome.storage.local.remove(storageKey, () => {
      if (chrome.runtime.lastError) {
        console.warn("[Biligumi Connector] Failed to remove chrome.storage.local value:", chrome.runtime.lastError.message);
        showExtensionReloadRequired();
      }
    });
  }

  function GM_deleteValueAsync(key: string): Promise<void> {
    const storageKey = normalizeStorageKey(key);
    return new Promise((resolve, reject) => {
      if (!isChromeStorageAvailable() || !isExtensionRuntimeAvailable()) {
        showExtensionReloadRequired();
        reject(new Error("扩展上下文已失效，请刷新页面后重试。"));
        return;
      }
      delete storageCache[storageKey];
      chrome.storage.local.remove(storageKey, () => {
        if (chrome.runtime.lastError) {
          showExtensionReloadRequired();
          reject(new Error(chrome.runtime.lastError.message || "移除扩展存储失败"));
          return;
        }
        resolve();
      });
    });
  }

  function GM_openInTab(url: string, options?: BridgeOptions): ExtensionBridgeTab {
    if (!isExtensionRuntimeAvailable()) throw new Error("扩展上下文已失效，请刷新页面后重试。");
    const active = Boolean(options && options.active);
    let bridgeTabId: number | null = null;
    const onClosed = (message: { type?: string; tabId?: number }) => {
      if (!message || message.type !== "biligumi-delete-bridge-closed" || message.tabId !== bridgeTabId) return;
      chrome.runtime.onMessage.removeListener(onClosed);
      handle.closed = true;
      if (typeof handle.onclose === "function") handle.onclose();
    };
    let resolveReady: () => void;
    let rejectReady: (error: Error) => void;
    const ready = new Promise<void>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    chrome.runtime.sendMessage({ type: "biligumi-open-delete-bridge", url: String(url || ""), active }, (result?: WorkerReply<{ tabId: number | null }>) => {
      if (chrome.runtime.lastError || !result || !result.ok) {
        rejectReady(new Error("Failed to open delete bridge tab"));
        return;
      }
      bridgeTabId = Number.isInteger(result.tabId) ? result.tabId : null;
      chrome.runtime.onMessage.addListener(onClosed);
      resolveReady();
    });
    const handle: ExtensionBridgeTab = {
      ready,
      closed: false,
      focus() {
        if (!bridgeTabId || !isExtensionRuntimeAvailable()) return;
        chrome.runtime.sendMessage({ type: "biligumi-focus-delete-bridge", tabId: bridgeTabId }, (result?: WorkerReply) => {
          void chrome.runtime.lastError;
          if (result && !result.ok) {
            console.warn("[Biligumi Connector] Failed to focus delete bridge tab:", result.error);
          }
        });
      },
      close() {
        chrome.runtime.onMessage.removeListener(onClosed);
        if (handle.closed || !bridgeTabId || !isExtensionRuntimeAvailable()) return;
        chrome.runtime.sendMessage({ type: "biligumi-close-delete-bridge", tabId: bridgeTabId }, (result?: WorkerReply) => {
          void chrome.runtime.lastError;
          if (result && !result.ok) {
            console.warn("[Biligumi Connector] Failed to close delete bridge tab:", result.error);
          }
        });
      },
    };
    return handle;
  }

  function GM_closeTab(): void {
    if (!isExtensionRuntimeAvailable()) {
      window.close();
      return;
    }
    chrome.runtime.sendMessage({ type: "biligumi-close-delete-bridge" }, (result?: WorkerReply) => {
      void chrome.runtime.lastError;
      if (result && !result.ok) {
        console.warn("[Biligumi Connector] Failed to close delete bridge tab:", result.error);
      }
    });
  }

  function showExtensionReloadRequired(): void {
    const bannerId = "biligumi-extension-reload-required";
    if (document.getElementById(bannerId)) return;
    const banner = document.createElement("div");
    banner.id = bannerId;
    banner.textContent = "Biligumi Connector 扩展已更新或失效，请刷新页面后重试。为保护 Token，本次数据不会写入网页存储。";
    Object.assign(banner.style, {
      position: "fixed",
      left: "50%",
      top: "16px",
      zIndex: "2147483647",
      transform: "translateX(-50%)",
      maxWidth: "min(680px, calc(100vw - 32px))",
      padding: "10px 14px",
      borderRadius: "8px",
      background: "#fff4e5",
      color: "#7a3e00",
      border: "1px solid #ffb45b",
      boxShadow: "0 8px 24px rgba(0, 0, 0, .18)",
      fontSize: "14px",
      lineHeight: "1.5",
    });
    (document.body || document.documentElement).appendChild(banner);
  }

  function GM_addStyle(css: string): HTMLStyleElement {
    const style = document.createElement("style");
    style.textContent = String(css || "");
    (document.head || document.documentElement).appendChild(style);
    return style;
  }

  function GM_xmlhttpRequest(details: RequestDetails): { abort(): void } {
    const request = normalizeHttpRequestDetails(details);
    if (!isExtensionRuntimeAvailable()) {
      fetchHttpRequest(request, details);
      return { abort() {} };
    }

    let aborted = false;
    chrome.runtime.sendMessage({ type: HTTP_REQUEST_MESSAGE, request }, (result?: WorkerReply<{ response: HttpResponse }>) => {
      if (aborted) return;
      if (chrome.runtime.lastError) {
        callHandler(details.onerror, { error: chrome.runtime.lastError.message });
        return;
      }
      if (!result || !result.ok) {
        const payload: HttpFailure = {
          error: result && result.error || "Extension HTTP request failed",
          errorKind: result && result.errorKind || "network",
        };
        if (payload.errorKind === "timeout") callHandler(details.ontimeout, payload);
        else callHandler(details.onerror, payload);
        return;
      }
      callHandler(details.onload, result.response);
    });

    return {
      abort() {
        aborted = true;
      },
    };
  }

  function fetchHttpRequest(request: HttpRequest, details: RequestDetails): void {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort();
      callHandler(details.ontimeout, { error: "timeout" });
    }, request.timeout || 30000);

    fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.data,
      credentials: request.withCredentials ? "include" : "omit",
      redirect: request.url.startsWith("https://bgm.tv/") ? "follow" : "error",
      signal: controller.signal,
    }).then(async (response) => {
      window.clearTimeout(timeout);
      const responseText = await response.text();
      const responseHeaders: string[] = [];
      response.headers.forEach((value, key) => {
        responseHeaders.push(`${key}: ${value}`);
      });
      callHandler(details.onload, {
        status: response.status,
        statusText: response.statusText,
        responseText,
        response: request.responseType === "json" ? tryParseExtensionJson(responseText) : responseText,
        responseHeaders: responseHeaders.join("\r\n"),
        finalUrl: response.url,
      });
    }).catch((error: Error) => {
      window.clearTimeout(timeout);
      if (error && error.name === "AbortError") return;
      callHandler(details.onerror, { error: String(error && error.message || error) });
    });
  }

  function normalizeHttpRequestDetails(details: RequestDetails): HttpRequest {
    const headers = { ...(details && details.headers && typeof details.headers === "object" ? details.headers : {}) };
    delete headers["User-Agent"];
    delete headers["user-agent"];
    return {
      method: String(details && details.method || "GET").toUpperCase(),
      url: String(details && details.url || ""),
      headers,
      data: details && details.data != null ? String(details.data) : undefined,
      responseType: String(details && details.responseType || ""),
      timeout: Math.max(1000, Math.min(120000, Number(details && details.timeout) || 30000)),
      withCredentials: Boolean(details && details.withCredentials),
    };
  }

  function callHandler<Payload>(handler: ((payload: Payload) => void) | undefined, payload: Payload): void {
    if (typeof handler !== "function") return;
    try {
      handler(payload);
    } catch (error) {
      window.setTimeout(() => { throw error; }, 0);
    }
  }

  function normalizeStorageKey(key: string): string {
    return STORAGE_PREFIX + String(key || "");
  }

  function isChromeStorageAvailable(): chrome.storage.StorageArea | false {
    return typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;
  }

  function isExtensionRuntimeAvailable(): string | false {
    return typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id;
  }

  function tryParseExtensionJson(value: string): unknown {
    try {
      return value ? JSON.parse(value) : null;
    } catch (_error) {
      return null;
    }
  }
