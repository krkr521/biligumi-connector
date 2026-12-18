import type { ApiErrorResponse, TransportRequest, TransportResponse } from "../types/transport";
import type { Platform } from "../types/platform";
import type { BgmAccount, BgmApiError, BgmMethod, BgmPage, BgmRequestOptions, BgmTransportOptions, CollectionBody, CollectionPatch, CollectionState } from "../types/collection";
import type { Episode, EpisodeCollection } from "../types/episodes";

export type {
  bgmRequestPagedData,
  bgmRequestWithRetry,
  bgmWebRequest,
  buildBgmApiUrl,
  isExpectedBgmApiFinalUrl,
  isRelayEligibleTransportError,
  isRetryableApiError,
  isSupportedWatchPage,
  makeApiError,
  makeNetworkError,
  parseBangumiWebUsername,
  parseSubjectRemoveHash,
  sendBgmApiRequest,
  trackCollectionWrite,
};

type EpisodeItem = EpisodeCollection | Episode;
type EpisodePage<T> = Pick<BgmPage<T>, "data"> & Partial<Pick<BgmPage<T>, "total" | "limit" | "offset">>;
type ApiErrorBody = NonNullable<ApiErrorResponse["response"]>;
type TransportFailure = Parameters<TransportRequest["onerror"]>[0];

interface WebRequest {
  method: "GET";
  url: string;
  headers: Record<string, string>;
  anonymous: boolean;
  withCredentials: boolean;
  timeout: number;
  onload(response: TransportResponse): void;
  onerror(): void;
  ontimeout(): void;
}

declare const state: Pick<CollectionState,
  "token" | "username" | "collectionWriteCount" | "collectionWriteVersion" | "collectionWritesIdle" | "subjectBundleContext"
>;
declare const bgmRequest: typeof import("./relay").bgmRequest;
declare const bgmRequestOnce: Platform["bgmRequestOnce"];
declare function GM_xmlhttpRequest(options: WebRequest): void;
declare const tryParseJson: typeof import("./episodes").tryParseJson;
declare const readValueFresh: Platform["readValueFresh"];
declare const hasAutomaticRelayConsent: typeof import("./relay").hasAutomaticRelayConsent;
declare const isBgmApiRelayScopeActive: typeof import("./relay").isBgmApiRelayScopeActive;
declare const collectionMatchesPatch: typeof import("./subject-data").collectionMatchesPatch;
declare const sleep: typeof import("./episodes").sleep;
declare const getOfficialBangumiSectionBindingKey: typeof import("./video-page").getOfficialBangumiSectionBindingKey;
declare const getStableBiliSubjectKey: typeof import("./video-page").getStableBiliSubjectKey;
declare const getCurrentPartNoFromUrl: typeof import("./episodes").getCurrentPartNoFromUrl;
declare const isOfficialBangumiPage: typeof import("./video-page").isOfficialBangumiPage;

  function buildBgmApiUrl(path: string, baseUrl = API_BASE): string {
    const normalizedPath = String(path || "");
    const allowedBases = new Set([API_BASE, ...Object.values(BGM_API_RELAYS)]);
    if (!normalizedPath.startsWith("/v0/") || !allowedBases.has(baseUrl)) {
      throw new Error("Blocked Bangumi API target");
    }
    return `${baseUrl}${normalizedPath}`;
  }

  function trackCollectionWrite(promise: Promise<unknown>): Promise<unknown> {
    state.collectionWriteCount = (state.collectionWriteCount || 0) + 1;
    state.collectionWriteVersion = (state.collectionWriteVersion || 0) + 1;
    state.subjectBundleContext = null;
    const tracked = Promise.resolve(promise).finally(() => {
      state.collectionWriteCount -= 1;
      state.collectionWriteVersion += 1;
      if (!state.collectionWriteCount) state.collectionWritesIdle = null;
      // A read that raced this write cannot become a reusable snapshot.
      state.subjectBundleContext = null;
    });
    // Readers wait for all overlapping transports, including failed writes.
    state.collectionWritesIdle = Promise.allSettled([state.collectionWritesIdle, tracked]).then(() => {});
    return tracked;
  }

  // Dropping malformed rows can shift episode numbers or silently clear progress.
  // Validate the whole page before publishing any part of a new snapshot.
  function isEpisodePage(value: unknown, progress: true): value is EpisodePage<EpisodeCollection>;
  function isEpisodePage(value: unknown, progress: boolean): value is EpisodePage<EpisodeItem>;
  function isEpisodePage(value: unknown, progress: boolean): value is EpisodePage<EpisodeItem> {
    const isRecord = (row: unknown): row is Record<string, unknown> =>
      row !== null && typeof row === "object" && !Array.isArray(row);
    if (!isRecord(value) || !Array.isArray(value.data)) return false;
    for (const key of ["total", "offset", "limit"]) {
      const count = value[key];
      if (count !== undefined && (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0)) return false;
    }
    return value.data.every((row: unknown) => {
      if (!isRecord(row) || !Number.isSafeInteger(row.type)) return false;
      const episode = progress ? row.episode : row;
      if (!isRecord(episode) || !Number.isSafeInteger(episode.id) || Number(episode.id) <= 0) return false;
      if (progress) return true;
      const sort = episode.sort;
      return sort === null || typeof sort === "string" || Number.isFinite(sort);
    });
  }

  function bgmRequestPagedData(path: `/v0/episodes?${string}`, options?: BgmRequestOptions & { pageSize?: number }): Promise<BgmPage<Episode>>;
  function bgmRequestPagedData(path: `/v0/users/-/collections/${number}/episodes?${string}`, options?: BgmRequestOptions & { pageSize?: number }): Promise<BgmPage<EpisodeCollection>>;
  function bgmRequestPagedData(path: string, options?: BgmRequestOptions & { pageSize?: number }): Promise<BgmPage<EpisodeItem>>;
  async function bgmRequestPagedData(path: string, options: BgmRequestOptions & { pageSize?: number } = {}): Promise<BgmPage<EpisodeItem>> {
    const { pageSize = 100, ...requestOptions } = options;
    const limit = Math.max(1, Math.min(1000, Number(pageSize) || 100));
    const progress = path.startsWith("/v0/users/-/collections/");
    const label = progress ? "观看进度" : "章节列表";
    let offset = 0;
    let total: number | null = null;
    const data: EpisodeItem[] = [];
    const episodeIds = new Set<number>();

    for (;;) {
      const response = await bgmRequest(appendQuery(path, { limit, offset }), requestOptions);
      if (response === null && requestOptions.allow404 && offset === 0) break;
      if (!isEpisodePage(response, progress) || (response.offset != null && response.offset !== offset)) {
        throw new Error(`Bangumi ${label}数据格式异常，请刷新后重试。`);
      }
      const pageData = response.data;
      for (const row of pageData) {
        // Valid offsets alone cannot detect pages that overlap after a list change.
        const id = progress ? (row as EpisodeCollection).episode.id : (row as Episode).id;
        if (episodeIds.has(id)) throw new Error(`Bangumi ${label}数据格式异常（章节 ID 重复），请刷新后重试。`);
        episodeIds.add(id);
        data.push(row);
      }

      if (response.total != null) total = response.total;
      if (!pageData.length) {
        if (total != null && data.length < total) throw new Error(`Bangumi ${label}不完整，请刷新后重试。`);
        break;
      }
      if (total != null && data.length >= total) break;
      if (total == null && pageData.length < (response.limit || limit)) break;
      offset += pageData.length;
    }

    return {
      data,
      total: total == null ? data.length : total,
      limit,
      offset: 0,
    };
  }

  function appendQuery(path: string, params: Record<string, string | number | boolean>): string {
    const query = Object.entries(params)
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
      .join("&");
    return `${path}${path.includes("?") ? "&" : "?"}${query}`;
  }

  async function assertBgmReplayAllowed(options: BgmTransportOptions): Promise<void> {
    const { auth, authToken, automaticRelay, relayConsumers } = options;
    if (auth && authToken && (await readValueFresh(STORAGE.token, "")) !== authToken) {
      throw new Error("Access Token 已更改，重试已取消。");
    }
    if (automaticRelay && !(await hasAutomaticRelayConsent())) {
      throw new Error("自动回退已关闭，重试已取消。");
    }
    if ((auth && authToken !== String(state.token || ""))
      || (relayConsumers && !relayConsumers.some((item) => isBgmApiRelayScopeActive(item.relayScope)))) {
      throw new Error("这批 Bangumi API 请求已结束。");
    }
  }

  async function verifyTimedOutCollectionWrite(url: string, data: string | undefined, options: BgmTransportOptions): Promise<boolean> {
    if (!data) throw new Error("写入超时，缺少请求内容，无法核对写入结果。请刷新后检查收藏。");
    // A timeout may mean a lost response. Read from the approved origin without
    // using the GET cache or recursively prompting for another fallback.
    const { origin, pathname } = new URL(url);
    const body: CollectionBody = JSON.parse(data);
    const read = async (path: string): Promise<unknown> => {
      await assertBgmReplayAllowed(options);
      return bgmRequestOnce("GET", buildBgmApiUrl(path, origin), undefined, {
        auth: true, authToken: options.authToken, allow404: true,
      });
    };
    if (Array.isArray(body.episode_id)) {
      const wanted = new Set(body.episode_id.map(Number));
      let offset = 0;
      while (wanted.size) {
        const page = await read(pathname + "?episode_type=0&limit=200&offset=" + offset);
        if (!isEpisodePage(page, true) || (page.offset != null && page.offset !== offset)
          || (!page.data.length && page.total != null && offset < page.total)) {
          throw new Error("写入超时，未能完整读取章节进度。请刷新后核对。");
        }
        const entries = page.data;
        for (const entry of entries) {
          const id = Number(entry.episode?.id);
          if (wanted.has(id) && Number(entry.type) !== Number(body.type)) return false;
          wanted.delete(id);
        }
        offset += entries.length;
        if (!entries.length || (page.total == null ? entries.length < (page.limit || 200) : offset >= page.total)) break;
      }
      return !wanted.size || Number(body.type) === 0;
    }
    const username = state.username || (await read("/v0/me") as Partial<BgmAccount> | null)?.username;
    if (!username) throw new Error("写入超时，无法确认当前账号。请刷新后检查收藏。");
    const collection = await read(pathname.replace("/users/-/", "/users/" + encodeURIComponent(username) + "/")) as CollectionPatch | null;
    if (collection && !Number(collection.type)) throw new Error("写入超时，未能读取收藏状态。请刷新后核对。");
    return collectionMatchesPatch(collection, body);
  }

  async function bgmRequestWithRetry(method: BgmMethod, url: string, data: string | undefined, options: BgmTransportOptions): Promise<unknown> {
    const maxRetries = Number.isInteger(options.maxRetries) ? Math.max(0, options.maxRetries!) : REQUEST_MAX_RETRIES;
    const retryId = {};
    const context = options.retryContext || captureBgmApiRetryContext();
    const canRetry = () => !options.relayConsumers || options.relayConsumers.some((item) => isBgmApiRelayScopeActive(item.relayScope));
    const write = options.writeScope;
    const waiting = !options.replay && write?.transport;
    try {
      if (waiting) await waiting;
      for (let attempt = 0; ; attempt += 1) {
        try {
          // A transient failure during verification retries the read, never
          // the mutation. Only a confirmed mismatch permits another write.
          if (write?.uncertain) {
            if (await verifyTimedOutCollectionWrite(url, data, options)) return null;
            write.uncertain = false;
          }
          if (waiting || attempt || options.replay) await assertBgmReplayAllowed(options);
          const transport = bgmRequestOnce(method, url, data, options);
          if (write) write.transport = transport;
          return await transport;
        } catch (error) {
          const kind = (error as BgmApiError | null)?.transportKind;
          if (write && (kind === "timeout" || kind === "ipc")) write.uncertain = true;
          if (!isRetryableApiError(error) || attempt >= maxRetries || !canRetry()) throw error;
          const message = kind === "timeout"
            ? "Bangumi API 请求超时，正在自动重试…"
            : "Bangumi API 请求暂时失败，正在自动重试…";
          bgmApiRetryRequests.set(retryId, { context, consumers: options.relayConsumers, message });
          render();
          await sleep(REQUEST_RETRY_BASE_MS * Math.pow(2, attempt));
          if (!canRetry()) throw error;
        }
      }
    } finally {
      if (bgmApiRetryRequests.delete(retryId)) render();
    }
  }

  function sendBgmApiRequest(
    method: BgmMethod, url: string, data: string | undefined, options: BgmTransportOptions,
    send: (details: TransportRequest) => void, transportError: (response: TransportFailure) => Error,
  ): Promise<unknown> {
    const headers: Record<string, string> = {
      "Accept": "application/json",
      "Content-Type": "application/json",
      "User-Agent": `biligumi-connector/${SCRIPT_VERSION} (https://github.com/krkr521/biligumi-connector)`,
    };
    if (options.auth) headers.Authorization = `Bearer ${options.authToken != null ? options.authToken : state.token}`;

    return new Promise((resolve, reject) => {
      send({
        method,
        url,
        headers,
        data,
        responseType: "json",
        timeout: Number(options.requestTimeoutMs) > 0 ? Number(options.requestTimeoutMs) : BGM_API_REQUEST_TIMEOUT_MS,
        onload: (response) => {
          if (!isExpectedBgmApiFinalUrl(response.finalUrl, url)) {
            reject(new Error("Bangumi API 请求发生了跨站重定向，已拒绝响应；Token 可能已被第三方转发，请立即吊销并重新生成。"));
            return;
          }
          if (options.allow404 && response.status === 404) {
            resolve(null);
            return;
          }
          if (options.expectNoContent && response.status === 204) {
            resolve(null);
            return;
          }
          if (response.status < 200 || response.status >= 300) {
            reject(makeApiError(response));
            return;
          }
          resolve(response.response || tryParseJson(response.responseText) || {});
        },
        onerror: (response) => reject(transportError(response)),
        ontimeout: () => reject(makeNetworkError("Bangumi API 请求超时", "timeout")),
      });
    });
  }

  // @platform bgm-request-once.ts

  function bgmWebRequest(path: string): Promise<string> {
    const url = `${BGM_WEB_BASE}${path}`;
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "GET",
        url,
        headers: {
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "User-Agent": `biligumi-connector/${SCRIPT_VERSION} (https://github.com/krkr521/biligumi-connector)`,
        },
        anonymous: false,
        withCredentials: true,
        timeout: 30000,
        onload: (response) => {
          if (response.status < 200 || response.status >= 400) {
            reject(new Error(`Bangumi 网页请求返回 ${response.status}`));
            return;
          }
          resolve(response.responseText || "");
        },
        onerror: () => reject(makeNetworkError("Bangumi 网页请求失败，可能是网络或 userscript 跨域权限问题")),
        ontimeout: () => reject(makeNetworkError("Bangumi 网页请求超时", "timeout")),
      });
    });
  }

  function makeApiError(response: TransportResponse): BgmApiError {
    const error: BgmApiError = new Error(extractApiError(response));
    error.status = Number(response.status) || 0;
    const retryAfterSeconds = parseRetryAfterSeconds(response);
    if (retryAfterSeconds != null) error.retryAfterSeconds = retryAfterSeconds;
    return error;
  }

  function parseRetryAfterSeconds(response: TransportResponse): number | null {
    const headers = String(response && response.responseHeaders || "");
    const match = headers.match(/^\s*retry-after\s*:\s*(.+?)\s*$/im);
    if (!match) return null;
    const value = match[1];
    if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value);
    const date = Date.parse(value);
    if (Number.isFinite(date)) return Math.max(0, (date - Date.now()) / 1000);
    return null;
  }

  function isExpectedBgmApiFinalUrl(finalUrl: string | undefined, requestedUrl: string): boolean {
    try {
      const requested = new URL(String(requestedUrl || ""));
      if (!finalUrl) return requested.origin === API_BASE;
      const actual = new URL(String(finalUrl || ""));
      return requested.origin === actual.origin && requested.pathname === actual.pathname;
    } catch (_error) {
      return false;
    }
  }

  function makeNetworkError(message: string, transportKind: "connection" | "timeout" = "connection"): BgmApiError {
    const error: BgmApiError = new Error(message);
    error.status = 0;
    error.transportKind = transportKind;
    error.isTransportFailure = true;
    return error;
  }

  function isRelayEligibleTransportError(error: unknown): boolean {
    return Boolean(
      error
      && (error as BgmApiError).isTransportFailure === true
      && ((error as BgmApiError).transportKind === "connection" || (error as BgmApiError).transportKind === "timeout")
    );
  }

  function parseBangumiWebUsername(html: string): string {
    const match = String(html || "").match(/\bCHOBITS_USERNAME\s*=\s*'((?:\\'|[^'])*)'/);
    return match ? decodeJsString(match[1]).trim() : "";
  }

  function parseSubjectRemoveHash(html: string, subjectId: number): string {
    const id = String(Number(subjectId));
    const text = String(html || "");
    const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const callPattern = new RegExp(`eraseSubjectCollect\\(\\s*${escapedId}\\s*,\\s*'((?:\\\\'|[^'])+)'\\s*\\)`);
    const callMatch = text.match(callPattern);
    if (callMatch) return decodeJsString(callMatch[1]);
    const hrefPattern = new RegExp(`/subject/${escapedId}/remove\\?gh=([^"'&\\s<>]+)`);
    const hrefMatch = text.match(hrefPattern);
    if (!hrefMatch) return "";
    try {
      return decodeURIComponent(hrefMatch[1]);
    } catch (_) {
      return "";
    }
  }

  function decodeJsString(value: string): string {
    return String(value || "").replace(/\\(?:u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|(['"\\]))/g,
      (_match, unicode, hex, literal) => literal || String.fromCharCode(parseInt(unicode || hex, 16)));
  }

  function isRetryableApiError(error: unknown): boolean {
    const status = (error as BgmApiError | null)?.status;
    return status === 0 || (typeof status === "number" && status >= 500 && status < 600);
  }

  function extractApiError(response: TransportResponse): string {
    const data = (response.response || tryParseJson(response.responseText) || {}) as ApiErrorBody;
    return data.description || data.title || data.message || `Bangumi API 返回 ${response.status}`;
  }

  function getPageKey(): string {
    return getOfficialBangumiSectionBindingKey() || getStableBiliSubjectKey() || getCurrentRouteKey();
  }

  function getCurrentRouteSelectionKey(): string {
    const routeKey = getCurrentRouteKey();
    return /\/video\/BV[\w]+/i.test(routeKey)
      ? `${routeKey.toUpperCase()}:p${getCurrentPartNoFromUrl() || 1}`
      : routeKey;
  }

  function getCurrentRouteKey(): string {
    const url = new URL(location.href);
    const match = url.pathname.match(/\/bangumi\/play\/(ss\d+|ep\d+|md\d+)|\/video\/(BV[\w]+)/i);
    return match ? match[0] : url.pathname;
  }

  function isSupportedWatchPage(): boolean {
    return /\/video\//i.test(location.pathname) || isOfficialBangumiPage();
  }
