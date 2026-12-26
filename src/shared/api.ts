import type { ApiErrorResponse, TransportRequest, TransportResponse } from "../types/transport";
import type { Platform } from "../types/platform";
import type { BgmAccount, BgmApiError, BgmMethod, BgmPage, BgmRequestOptions, BgmTransportOptions, CollectionBody, CollectionPatch, CollectionState, CollectionWriteState } from "../types/collection";
import type { Episode, EpisodeCollection } from "../types/episodes";

export type {
  bgmRequestPagedData,
  bgmRequestWithRetry,
  bgmWebRequest,
  buildBgmApiUrl,
  getCollectionWriteState,
  getCurrentRouteSelectionKey,
  isEpisodePage,
  isExpectedBgmApiFinalUrl,
  isRelayEligibleTransportError,
  isRetryableApiError,
  isSupportedWatchPage,
  makeApiError,
  makeNetworkError,
  parseBangumiWebUsername,
  parseCollectionResponse,
  parseSubjectRemoveHash,
  retireCollectionProgress,
  sendBgmApiRequest,
  trackCollectionWrite,
};

type EpisodeItem = EpisodeCollection | Episode;
type EpisodePage<T> = Pick<BgmPage<T>, "data"> & Partial<Pick<BgmPage<T>, "total" | "limit" | "offset">>;
type ReadEpisodePage = (offset: number) => Promise<unknown>;
type EpisodePageRequest = BgmRequestOptions & { pageSize?: number; beforeNextPage?: () => Promise<void> };
type EpisodePageOptions = { progress: boolean; limit: number; subjectId: number; mainOnly?: boolean; allow404?: boolean; label?: string; accountVersion?: number };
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
  "token" | "username" | "accountVersion" | "collectionWrites" | "manualProgressWrites" | "subjectBundleContext" | "collectionEditContext" | "confirmCurrentSession" | "catchUpEpisodeChange"
> & { apiRelayAutoFallbackEnabled: boolean };
declare const bgmRequest: typeof import("./relay").bgmRequest;
declare const bgmRequestOnce: Platform["bgmRequestOnce"];
declare function GM_xmlhttpRequest(options: WebRequest): void;
declare const tryParseJson: typeof import("./episodes").tryParseJson;
declare const readValueFresh: Platform["readValueFresh"];
declare const withBindingsLock: Platform["withBindingsLock"];
declare const readAutomaticRelayAccess: Platform["readAutomaticRelayAccess"];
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

  function getCollectionWriteState(subjectId: number, accountVersion = state.accountVersion): CollectionWriteState {
    const key = `${accountVersion}:${subjectId}`;
    let writes = state.collectionWrites.get(key);
    if (!writes) {
      writes = { count: 0, version: 0, idle: null, readSeq: 0, latestSubjectRead: 0, publishedRead: 0 };
      state.collectionWrites.set(key, writes);
    }
    return writes;
  }

  // A previous collection's unanswered PATCH cannot confirm a mark
  // or require a compensating undo on a replacement collection.
  function retireCollectionProgress(writes: CollectionWriteState, subjectId: number, accountVersion = state.accountVersion): void {
    // A batch waiting for another page has not sampled deletionVersion yet.
    state.manualProgressWrites?.delete(`${accountVersion}:${subjectId}`);
    writes.deletionVersion = (writes.deletionVersion || 0) + 1;
    delete writes.collectionCreatedAt;
    writes.pendingEpisodeReplies?.forEach(reply => { reply.superseded = true; });
    writes.unverifiedEpisodes?.clear();
    writes.acknowledgedConflicts?.clear();
    delete writes.progressStale;
    delete writes.recoveredProgress;
    writes.progressMissing = false;
  }

  function trackCollectionWrite(promise: Promise<unknown>, subjectId: number, accountVersion: number): Promise<unknown> {
    const writes = getCollectionWriteState(subjectId, accountVersion);
    const invalidate = () => {
      // Keep the version even while idle so reads spanning a completed write
      // cannot publish stale progress. A late write only invalidates its owner.
      writes.version += 1;
      if (state.accountVersion === accountVersion && state.subjectBundleContext?.subjectId === subjectId) {
        state.subjectBundleContext = null;
      }
    };
    writes.count += 1;
    invalidate();
    const tracked = Promise.resolve(promise).finally(() => {
      writes.count -= 1;
      if (!writes.count) writes.idle = null;
      invalidate();
    });
    // Readers wait for all overlapping transports, including failed writes.
    writes.idle = Promise.allSettled([writes.idle, tracked]).then(() => {});
    return tracked;
  }

  // Dropping malformed rows can shift episode numbers or silently clear progress.
  // Validate the whole page before publishing any part of a new snapshot.
  function isEpisodePage(value: unknown, progress: boolean, subjectId: number, mainOnly = false): value is EpisodePage<EpisodeItem> {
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
      // Older responses may omit the subject. Reject any explicit mismatch,
      // including the nested episode on a user's progress row.
      if ((episode.subject_id !== undefined && episode.subject_id !== subjectId)
        || (row.subject_id !== undefined && row.subject_id !== subjectId)) return false;
      // On progress rows the outer type describes watch status. Some API
      // versions return only the nested ID, but an explicit type must match.
      if (mainOnly && episode.type !== undefined && episode.type !== 0) return false;
      // Only the four EpisodeCollectionType values are evidence of watch
      // status. An unknown code cannot establish that a PATCH failed.
      if (progress) return typeof row.type === "number" && row.type >= 0 && row.type <= 3;
      const sort = episode.sort;
      return sort === null || typeof sort === "string" || Number.isFinite(sort);
    });
  }

  function bgmRequestPagedData(path: `/v0/episodes?${string}`, options?: EpisodePageRequest): Promise<BgmPage<Episode>>;
  function bgmRequestPagedData(path: `/v0/users/-/collections/${number}/episodes?${string}`, options?: EpisodePageRequest): Promise<BgmPage<EpisodeCollection>>;
  function bgmRequestPagedData(path: string, options?: EpisodePageRequest): Promise<BgmPage<EpisodeItem>>;
  async function bgmRequestPagedData(path: string, options: EpisodePageRequest = {}): Promise<BgmPage<EpisodeItem>> {
    const { pageSize = 100, beforeNextPage, ...requestOptions } = options;
    const limit = Math.max(1, Math.min(1000, Number(pageSize) || 100));
    const progress = path.startsWith("/v0/users/-/collections/");
    const mainOnly = progress ? /[?&]episode_type=0(?:&|$)/.test(path) : /[?&]type=0(?:&|$)/.test(path);
    const subjectId = Number(progress ? path.match(/\/collections\/(\d+)\/episodes/)?.[1]
      : path.match(/[?&]subject_id=(\d+)(?:&|$)/)?.[1]);
    const token = progress && requestOptions.auth ? requestOptions.authToken ?? state.token : "";
    const accountVersion = token ? state.accountVersion : undefined;
    const current = () => token === state.token && accountVersion === state.accountVersion;
    return readEpisodePages(
      async offset => {
        if (offset && beforeNextPage) await beforeNextPage();
        else if (offset && token) {
          // Write verification owns its page checks. An explicit relay also
          // checks credentials at dispatch. Direct reads need their own guard.
          const choice = requestOptions.relayScope?.choice;
          if (!current() || ((!choice || choice === "official") && state.confirmCurrentSession
            && (!await state.confirmCurrentSession() || !current()))) {
            throw new Error("账号已切换，已停止读取后续进度。");
          }
        }
        return bgmRequest(appendQuery(path, { limit, offset }), requestOptions);
      },
      { progress, limit, subjectId, mainOnly, allow404: requestOptions.allow404, accountVersion },
    );
  }

  // A timed-out write must be checked against a complete, consistent snapshot
  // before absence or a mismatch can authorize success or another mutation.
  function readEpisodePages(read: ReadEpisodePage, options: EpisodePageOptions & { progress: true }): Promise<BgmPage<EpisodeCollection>>;
  function readEpisodePages(read: ReadEpisodePage, options: EpisodePageOptions): Promise<BgmPage<EpisodeItem>>;
  async function readEpisodePages(read: ReadEpisodePage, options: EpisodePageOptions): Promise<BgmPage<EpisodeItem>> {
    const { progress, limit, allow404, label = progress ? "观看进度" : "章节列表" } = options;
    let offset = 0;
    let total: number | null = null;
    const data: EpisodeItem[] = [];
    const episodeIds = new Set<number>();
    // Only validation failures bypass both the transport's failure check
    // and the caller's check before publishing a successful private read.
    const invalid = async (reason = "数据格式异常"): Promise<never> => {
      if (options.accountVersion != null && options.accountVersion === state.accountVersion && state.confirmCurrentSession) {
        await state.confirmCurrentSession().catch(() => {});
      }
      throw new Error(`Bangumi ${label}${reason}，请刷新后重试。`);
    };

    for (;;) {
      const response = await read(offset);
      if (response === null && allow404 && offset === 0) {
        return { data: [], total: 0, limit, offset, notFound: true };
      }
      if (!isEpisodePage(response, progress, options.subjectId, options.mainOnly) || (response.offset != null && response.offset !== offset)
        || (total != null && response.total != null && response.total !== total)) {
        return invalid();
      }
      if (response.total != null) total = response.total;
      const pageData = response.data;
      if (total != null && offset + pageData.length > total) {
        return invalid();
      }
      for (const row of pageData) {
        // Valid offsets alone cannot detect pages that overlap after a list change.
        const id = progress ? (row as EpisodeCollection).episode.id : (row as Episode).id;
        if (episodeIds.has(id)) return invalid("数据格式异常（章节 ID 重复）");
        episodeIds.add(id);
        data.push(row);
      }

      if (!pageData.length) {
        if (total != null && data.length < total) return invalid("不完整");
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

  async function assertBgmReplayAllowed<T = void>(options: BgmTransportOptions, send?: () => Promise<T>): Promise<T | void> {
    const { auth, authToken, automaticRelay, relayConsumers } = options;
    const firstProgress = options.writeScope && !options.collectionReplay && !options.writeScope.transport;
    // A tab can change a binding, pause or threshold while credentials
    // are being read. Start the request before releasing that lock, but
    // never wait for the network, verification or a relay choice under it.
    let transport: Promise<T> | undefined;
    let checked = false;
    const authorize = async () => {
      // A verified removal can be publishing its receipt while an episode
      // already holds the progress lock. Check under the publisher's lock,
      // including the first PATCH and metadata edits that have no binding.
      if (options.writeScope && state.catchUpEpisodeChange) {
        const result = await state.catchUpEpisodeChange();
        // Explicit episode edits can proceed on a local read failure. A
        // conflicting event, automatic sample or replay must wait.
        if (!result && !(result === null && firstProgress && !options.canContinue)) {
          throw Object.assign(new Error("无法核对最新收藏状态，请刷新后重试。"), { progressCheckInterrupted: firstProgress });
        }
      }
      // A separate consent read can outlive the token checked just before it.
      // Check both settings together for authenticated automatic fallbacks.
      const access = automaticRelay && auth && authToken ? await readAutomaticRelayAccess() : null;
      if (auth && authToken) {
        const stored = access ? access.token : await readValueFresh(STORAGE.token, "");
        if (stored !== authToken) throw new Error("Access Token 已更改，请求已取消。");
      }
      if (automaticRelay) {
        const enabled = access ? access.enabled && state.apiRelayAutoFallbackEnabled : await hasAutomaticRelayConsent();
        if (!enabled) throw new Error("自动回退已关闭，重试已取消。");
      }
      // On the first attempt, let notifications queued with the credential
      // read run before the final live checks, still under the binding lock.
      if (options.writeScope?.authorizing) await Promise.resolve();
      if ((options.retryContext && options.retryContext.accountVersion !== state.accountVersion)
        || (auth && authToken !== String(state.token || ""))
        || (relayConsumers && !relayConsumers.some((item) => isBgmApiRelayScopeActive(item.relayScope)))) {
        throw new Error("这批 Bangumi API 请求已结束。");
      }
      checked = true;
      if (send) {
        transport = send();
        // An immediate rejection can precede the lock's release.
        transport.catch(() => {});
      }
    };
    if (options.revalidateBinding && !await options.revalidateBinding(authorize)) {
      throw new Error("当前视频的绑定或合集映射已更改");
    }
    if (!checked) {
      if (options.collectionReplay && state.catchUpEpisodeChange) await withBindingsLock(authorize);
      else await authorize();
    }
    return transport;
  }

  function parseCollectionResponse(value: unknown, subjectId: number): CollectionPatch | null {
    // Only the GET adapter's 404 sentinel means the collection is absent.
    // An empty or unrelated success body must not turn the next PATCH into a POST.
    if (value === null) return null;
    const row = value as CollectionPatch & { subject_id?: number; subject?: { id?: number } };
    if (!row || typeof row !== "object" || Array.isArray(row)
      || typeof row.type !== "number" || !Number.isInteger(row.type) || row.type < 1 || row.type > 5
      || (row.subject_id !== undefined && row.subject_id !== subjectId)
      || (row.subject?.id !== undefined && row.subject.id !== subjectId)) {
      throw new Error("Bangumi 收藏数据格式异常，请刷新后核对。");
    }
    return row;
  }

  async function verifyTimedOutCollectionWrite(url: string, data: string | undefined, options: BgmTransportOptions): Promise<boolean> {
    if (!data) throw new Error("写入超时，缺少请求内容，无法核对写入结果。请刷新后检查收藏。");
    // A timeout may mean a lost response. Read from the approved origin without
    // using the GET cache or recursively prompting for another fallback.
    const { origin, pathname } = new URL(url);
    const subjectId = Number(pathname.match(/\/collections\/(\d+)(?:\/|$)/)?.[1]);
    const body: CollectionBody = JSON.parse(data);
    const read = (path: string) => assertBgmReplayAllowed(options, () =>
      bgmRequestOnce("GET", buildBgmApiUrl(path, origin), undefined, {
        auth: true, authToken: options.authToken, allow404: true,
      })
    );
    if (Array.isArray(body.episode_id)) {
      const wanted = new Set(body.episode_id.map(Number));
      const { data: entries } = await readEpisodePages(
        (offset) => read(pathname + "?episode_type=0&limit=200&offset=" + offset),
        { progress: true, mainOnly: true, limit: 200, subjectId, label: "写入超时，核对时读取的观看进度" },
      );
      options.validateEpisodeProgress?.(entries);
      for (const { episode, type } of entries) {
        if (wanted.has(episode.id) && type !== body.type) return false;
        wanted.delete(episode.id);
      }
      return !wanted.size || Number(body.type) === 0;
    }
    const replay = options.collectionReplay;
    const before = replay?.pending ? (await replay.pending).collection : replay?.before;
    const username = state.username || (await read("/v0/me") as Partial<BgmAccount> | null)?.username;
    if (typeof username !== "string" || !username.trim()) throw new Error("写入超时，无法确认当前账号。请刷新后检查收藏。");
    const path = pathname.replace("/users/-/", "/users/" + encodeURIComponent(username) + "/");
    const collection = parseCollectionResponse(await read(path), subjectId);
    if (collectionMatchesPatch(collection, body, "verify")) return true;
    if (replay) {
      // A lost response can hide a committed edit followed by a newer one
      // in another tab. Only compare the fields this request would replace.
      const patch: CollectionPatch = body;
      const fields = Object.keys(patch) as (keyof CollectionPatch)[];
      const changed = !collection || !before ? collection !== before : fields.some(key => {
        const original = { [key]: before[key] };
        return collectionMatchesPatch(before, original) && !collectionMatchesPatch(collection, original)
          && !collectionMatchesPatch(collection, { [key]: patch[key] });
      });
      if (changed) {
        replay.conflict = collection;
        throw new Error("收藏记录已发生其他变化，已停止重试。请刷新后重新确认。");
      }
    }
    return false;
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
          const send = () => {
            // An account notification, pause or deletion can run between
            // resolving the storage check and dispatching its continuation.
            if (!canRetry() || (write && state.collectionEditContext?.deleting)) {
              throw new Error("这批 Bangumi API 请求已结束。");
            }
            const transport = bgmRequestOnce(method, url, data, options);
            if (write) write.transport = transport;
            return transport;
          };
          if (write && !waiting && !attempt && !options.replay) {
            // Storage change notifications can lag behind a token replacement
            // or clear in another tab. Reserve the transport before yielding
            // so an overlapping edit cannot overtake the account check.
            let started: Promise<unknown>;
            write.authorizing = assertBgmReplayAllowed(options, async () => {
              delete write.authorizing;
              started = send();
              started.catch(() => {});
            });
            write.transport = write.authorizing.then(() => started);
            return await write.transport;
          }
          if (waiting || attempt || options.replay) return await assertBgmReplayAllowed(options, send);
          return await send();
        } catch (error) {
          const failure = error as BgmApiError | null;
          // An unexpected 2xx may be an HTML error page or a write that
          // was only accepted for processing. Confirm once without replay.
          if (write && failure?.writeUncertain && !write.uncertain) {
            write.uncertain = true;
            try {
              if (await verifyTimedOutCollectionWrite(url, data, options)) return null;
            } catch (_) {
              // A failed read is not evidence that a second write is safe.
            }
            throw error;
          }
          const kind = failure?.transportKind;
          const retryable = isRetryableApiError(error);
          // A connection can drop while reading the response, after the server
          // committed the write. Verify before any retry, including a relay replay.
          if (write && (retryable || kind)) write.uncertain = true;
          // An error during verification can mask the original failure.
          if (write?.uncertain && error instanceof Error) (error as BgmApiError).writeUncertain = true;
          if (!retryable || attempt >= maxRetries || !canRetry()) throw error;
          const message = kind === "timeout"
            ? "Bangumi API 请求超时，正在自动重试…"
            : "Bangumi API 请求暂时失败，正在自动重试…";
          bgmApiRetryRequests.set(retryId, { context, consumers: options.relayConsumers, message });
          render();
          await sleep(REQUEST_RETRY_BASE_MS * Math.pow(2, attempt));
          if (!canRetry()) throw error;
        }
      }
    } catch (error) {
      // Failed private requests bypass the normal checks before publishing a
      // response. Retire a stale editor or prompt without masking the API error.
      if (options.auth && options.authToken && options.authToken === state.token
        && context.accountVersion === state.accountVersion && state.confirmCurrentSession) {
        await state.confirmCurrentSession().catch(() => {});
      }
      throw error;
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
          if (options.expectNoContent) {
            const error: BgmApiError = new Error(`Bangumi API 返回了非预期的写入响应（${response.status}），无法确认结果，请刷新后检查。`);
            error.writeUncertain = true;
            reject(error);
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

  function bgmWebRequest(path: string, options: { requireSamePath?: boolean } = {}): Promise<string> {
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
          // The extension validates before reading the body. GM adapters can
          // report the final URL only after following a web redirect.
          if (response.finalUrl) {
            try {
              const target = new URL(response.finalUrl);
              const finalPath = target.pathname.replace(/\/$/, "");
              if (target.origin !== BGM_WEB_BASE || target.username || target.password || target.hash
                || (finalPath !== path && (options.requireSamePath || finalPath !== "/login"))) {
                throw new Error();
              }
            } catch (_) {
              reject(new Error("Bangumi 网页请求返回了意外地址，已停止读取。"));
              return;
            }
          }
          if (response.status < 200 || response.status >= 300) {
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
    const av = /^\/video\/av0*([1-9]\d*)\/?$/i.exec(routeKey);
    if (!av && !/^\/video\/BV[\w]+\/?$/i.test(routeKey)) return routeKey;
    const archive = av ? `/VIDEO/AV${av[1]}` : routeKey.replace(/\/$/, "").toUpperCase();
    return `${archive}:p${getCurrentPartNoFromUrl() || 1}`;
  }

  function getCurrentRouteKey(): string {
    const url = new URL(location.href);
    const match = url.pathname.match(/\/bangumi\/play\/(ss\d+|ep\d+|md\d+)|\/video\/(BV[\w]+)/i);
    return match ? match[0] : url.pathname;
  }

  function isSupportedWatchPage(): boolean {
    return /\/video\//i.test(location.pathname) || isOfficialBangumiPage();
  }
