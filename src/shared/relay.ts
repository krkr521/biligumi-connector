import type { Platform } from "../types/platform";
import type { BgmRequestBody, BgmRequestOptions, BgmTransportOptions, CollectionState, CollectionWriteScope, RelayConsumer, RelayDecision, RelayHost, RelayMode, RelayScope, RetryContext } from "../types/collection";

export type {
  RelayPrompt, RelayRetryNotice,
  bgmRequest,
  createBgmApiRelayScope,
  finishBgmApiRelayScope,
  hasAutomaticRelayConsent,
  isBgmApiRelayScopeActive,
  removeBgmApiRelayPrompt,
  replaceBgmApiRelayScope,
  showError,
};

interface PendingRequest {
  promise: Promise<unknown> | null;
  imageRelayBase: string;
  initialChoice: RelayDecision | "";
  consumers: RelayConsumer[];
  authenticated: boolean;
  readOnly: boolean;
  cancelled?: boolean;
  stopSharing?: () => void;
}

interface RelayPrompt {
  authenticated: boolean;
  returnFocus: (Element & { focus?: () => void }) | null;
  waiters: Map<PendingRequest, (choice: RelayDecision) => void>;
}

interface RelayRetryNotice {
  authenticated: boolean;
  mode: RelayMode;
  keyword?: string;
  literal?: boolean;
  context: RetryContext;
  next?: RelayRetryNotice | null;
}

type RelayPromptOptions = { preserveNotice?: boolean; readsOnly?: boolean };
type ActiveRelayScope = RelayScope & { choice?: "" | "official" | RelayHost };

declare const state: Pick<CollectionState, "subjectId" | "token" | "collectionWriteScopes" | "error" | "busy" | "busyOwner" | "message"> & {
  apiRelayPrompt: RelayPrompt | null;
  apiRelayRetryNotice: RelayRetryNotice | null;
  apiRelayAutoFallbackEnabled: boolean;
  collectionEditorOpen: boolean;
  panelCollapsed: boolean;
  subjectSearchOpen: boolean;
};
declare const pendingRequests: Map<string, PendingRequest>;
declare const readValueFresh: Platform["readValueFresh"];
declare const escapeHtml: typeof import("./episodes").escapeHtml;
declare const loadSubjectBundle: Platform["loadSubjectBundle"];
declare const buildBgmApiUrl: typeof import("./api").buildBgmApiUrl;
declare const isRelayEligibleTransportError: typeof import("./api").isRelayEligibleTransportError;
declare const bgmRequestWithRetry: typeof import("./api").bgmRequestWithRetry;
declare const trackCollectionWrite: typeof import("./api").trackCollectionWrite;

  function showError(error: unknown): void {
    if (state.busy) state.message = "";
    state.busy = false;
    state.busyOwner = null;
    state.error = error && (error as Error).message ? (error as Error).message : String(error);
    render();
  }

  function createBgmApiRelayScope(choice: RelayDecision | "" = ""): RelayScope {
    return { choice, closed: false };
  }

  function finishBgmApiRelayScope(scope: RelayScope): void {
    scope.closed = true;
    // Promise.all can finish before its other reads exhaust their retries.
    if (state.apiRelayPrompt || bgmApiRetryRequests.size) {
      pruneBgmApiRelayPrompt();
      render();
    }
  }

  function isBgmApiRelayScopeActive(scope: RelayScope | null): scope is ActiveRelayScope | null {
    return !scope?.closed && scope?.choice !== "cancel"
      && (!scope?.canContinue || scope.canContinue())
      && (!scope?.origin || isBgmApiRetryContextCurrent(scope.origin, "subject"));
  }

  function replaceBgmApiRelayScope(previous: RelayScope, next: RelayScope): void {
    previous.closed = true;
    // The replacement bundle reads the same subject, but may await /v0/me
    // before rejoining its public GETs. Keep those choices available meanwhile.
    for (const request of pendingRequests.values()) {
      if (!request.readOnly || request.cancelled || request.initialChoice !== next.choice) continue;
      const consumer = request.consumers.find((item) => item.relayScope === previous);
      if (consumer) {
        consumer.relayScope = next;
        consumer.reserved = true;
      }
    }
  }

  function isBgmApiRelayConsumerCurrent(consumer: RelayConsumer): boolean {
    return isBgmApiRelayScopeActive(consumer.relayScope)
      && isBgmApiRetryContextCurrent(consumer.context, consumer.mode || "subject");
  }

  function pruneBgmApiRelayPrompt(): RelayPrompt | null {
    const pending = state.apiRelayPrompt;
    if (!pending) return null;
    for (const [request, resolve] of pending.waiters) {
      if (request.consumers.some(isBgmApiRelayConsumerCurrent)) continue;
      pending.waiters.delete(request);
      request.cancelled = true;
      resolve("cancel");
    }
    if (!pending.waiters.size) {
      removeBgmApiRelayPrompt();
      return null;
    }
    pending.authenticated = Array.from(pending.waiters.keys()).some((request) => request.authenticated);
    return pending;
  }

  function requestBgmApiFallbackChoice(request: PendingRequest): Promise<RelayDecision> {
    const consumers = request.consumers.filter(isBgmApiRelayConsumerCurrent);
    if (!consumers.length) {
      request.cancelled = true;
      return Promise.resolve("cancel");
    }
    const chosen = consumers.find((consumer) => !consumer.reserved && consumer.relayScope?.choice);
    if (chosen) return Promise.resolve(chosen.relayScope!.choice as RelayDecision);

    const previous = pruneBgmApiRelayPrompt();
    const pending: RelayPrompt = previous || { authenticated: false, returnFocus: document.activeElement, waiters: new Map<PendingRequest, (choice: RelayDecision) => void>() };
    const needsRender = !previous || (request.authenticated && !pending.authenticated);
    const result = new Promise<RelayDecision>((resolve) => pending.waiters.set(request, resolve));
    if (!previous) {
      if (!state.panelCollapsed) state.apiRelayRetryNotice = null;
      state.apiRelayPrompt = pending;
      document.addEventListener("keydown", handleBgmApiRelayKeydown, true);
    }
    if (request.authenticated) pending.authenticated = true;
    if (state.panelCollapsed && shouldRenderFullPanel()) {
      settleBgmApiRelayPrompt("cancel", { preserveNotice: true });
    } else if (needsRender) {
      mountBgmApiRelayPrompt();
    }
    return result;
  }

  function renderBgmApiRelayPrompt(inEditor = false): string {
    if (Boolean(state.collectionEditorOpen) !== inEditor) return "";
    const pending = pruneBgmApiRelayPrompt();
    if (!pending) return "";
    const authDetail = pending.authenticated
      ? "本次失败的请求需要认证，切换后会立即把 Authorization 请求头中的 Bangumi Access Token 发往所选第三方。"
      : "本次请求可能不需要认证，但后续带 Token 的请求仍会有相同风险。";
    return [
      '<div id="' + API_RELAY_ID + '" class="biligumi-api-relay-inline"><div class="biligumi-api-relay-card" data-action="noop" role="alert" aria-labelledby="biligumi-api-relay-title" aria-describedby="biligumi-api-relay-warning">',
      '<div id="biligumi-api-relay-title" class="biligumi-api-relay-title">无法连接官方 Bangumi API</div>',
      '<div class="biligumi-api-relay-text">已多次尝试 api.bgm.tv，请求超时或无法到达。你可以重试官方接口，或手动选择一个第三方中继，仅重试当前这批失败的请求。</div>',
      '<div id="biligumi-api-relay-warning" class="biligumi-api-relay-warning">危险：切换中继后，Bangumi Access Token、Authorization 请求头、收藏和进度等 API 请求内容会经过第三方服务器。对方可能读取或记录这些信息；这不是 Bangumi 官方服务。' + escapeHtml(authDetail) + ' 请只在你信任该站点时继续。</div>',
      '<div class="biligumi-api-relay-help">未启用设置中的自动回退时，不会自动选择或记住中继。点击红色按钮即代表你明确同意仅为当前这批失败请求使用对应第三方地址。</div>',
      '<div class="biligumi-api-relay-actions">',
      '<button type="button" class="biligumi-button" data-action="dismiss-api-relay">稍后再说</button>',
      '<button type="button" class="biligumi-button primary" data-action="retry-official-api">重试官方 API</button>',
      '<button type="button" class="biligumi-button danger" data-action="use-api-relay" data-relay="api.bgmapi.com" aria-describedby="biligumi-api-relay-warning">使用 api.bgmapi.com</button>',
      '</div>',
      '</div>',
      '</div>',
    ].join("");
  }

  function getCurrentBgmApiRelayRetryNotice(): RelayRetryNotice | null {
    let notice = state.apiRelayRetryNotice;
    while (notice && (!isBgmApiRetryContextCurrent(notice.context, notice.mode)
      || notice.mode === "subject" && (!state.subjectId || state.subjectSearchOpen))) {
      notice = notice.next || null;
    }
    state.apiRelayRetryNotice = notice;
    return notice;
  }

  function renderBgmApiRelayRetryNotice(): string {
    const notice = getCurrentBgmApiRelayRetryNotice();
    if (!notice || state.apiRelayPrompt) return "";
    const authDetail = notice.authenticated
      ? "中继请求会把 Authorization 请求头中的 Bangumi Access Token 发往第三方。"
      : "本次请求可能不需要认证，但后续带 Token 的请求仍有相同风险。";
    return [
      '<div id="' + API_RELAY_ID + '" class="biligumi-api-relay-inline"><div class="biligumi-api-relay-card" data-action="noop" role="alert" aria-labelledby="biligumi-api-relay-title" aria-describedby="biligumi-api-relay-warning">',
      '<div id="biligumi-api-relay-title" class="biligumi-api-relay-title">官方 Bangumi API 连接失败</div>',
      '<div class="biligumi-api-relay-text">面板折叠时已取消请求。可用官方接口或选定的第三方中继重新加载'
        + ({ search: "搜索结果", preview: "轻量候选", subject: "当前条目" })[notice.mode] + '。</div>',
      '<div id="biligumi-api-relay-warning" class="biligumi-api-relay-warning">危险：第三方服务器可能读取或记录 Token、Authorization 请求头、收藏、评分和进度等请求内容。' + escapeHtml(authDetail) + ' 请只在你信任该站点时继续。</div>',
      '<div class="biligumi-api-relay-actions">',
      '<button type="button" class="biligumi-button" data-action="dismiss-api-relay-retry">不再提示</button>',
      '<button type="button" class="biligumi-button primary" data-action="retry-official-api-notice">重试官方 API</button>',
      '<button type="button" class="biligumi-button danger" data-action="use-api-relay-notice" data-relay="api.bgmapi.com" aria-describedby="biligumi-api-relay-warning">使用 api.bgmapi.com</button>',
      '</div>',
      '</div>',
      '</div>',
    ].join("");
  }

  function dismissBgmApiRelayRetryNotice(): void {
    state.apiRelayRetryNotice = null;
    render();
  }

  async function retryBgmApiRelayNotice(choice: RelayDecision | "" = ""): Promise<void> {
    const notice = getCurrentBgmApiRelayRetryNotice();
    if (!notice || (choice && choice !== "official" && !Object.prototype.hasOwnProperty.call(BGM_API_RELAYS, choice))) return;
    state.apiRelayRetryNotice = notice.next || null;
    render();
    const relayScope = createBgmApiRelayScope(choice);
    if (notice.mode === "preview") {
      retryNonMainPreviewSearch(relayScope, notice.keyword);
    } else if (notice.mode === "search") {
      await searchSubjects({ relayScope, keyword: notice.keyword, literal: notice.literal });
    } else {
      await loadSubjectBundle(relayScope, undefined, "", true);
    }
  }

  function isBehindDialog(element: Element): boolean {
    const dialog = document.getElementById(SETTINGS_ID) || document.getElementById(DANMAKU_FAVORITES_OVERLAY_ID);
    return Boolean(dialog && !dialog.contains(element));
  }

  function mountBgmApiRelayPrompt(): void {
    if (!state.apiRelayPrompt) return;
    render();
    const wrapper = document.getElementById(API_RELAY_ID);
    const retry = wrapper && wrapper.querySelector<HTMLButtonElement>('[data-action="retry-official-api"]');
    if (retry && !isBehindDialog(retry)) retry.focus();
  }

  function handleBgmApiRelayKeydown(event: KeyboardEvent): void {
    if (!event.isTrusted || event.isComposing || event.keyCode === 229) return;
    const wrapper = document.getElementById(API_RELAY_ID);
    if (!wrapper || event.key !== "Escape" || event.defaultPrevented || isBehindDialog(wrapper)) return;
    event.preventDefault();
    event.stopPropagation();
    settleBgmApiRelayPrompt("cancel");
  }

  function settleBgmApiRelayPrompt(choice: RelayDecision, options: RelayPromptOptions = {}): void {
    const pending = pruneBgmApiRelayPrompt();
    if (!pending) return;
    const allowed = choice === "official" || Object.prototype.hasOwnProperty.call(BGM_API_RELAYS, choice);
    const previous = state.apiRelayRetryNotice;
    state.apiRelayRetryNotice = null;
    if (options.preserveNotice) {
      // Keep one retry per visible operation. An unscoped background request
      // must never turn into a search, or resurrect a subject behind a search.
      const notices = new Map<RelayMode, RelayRetryNotice>();
      for (let old = previous; old; old = old.next || null) notices.set(old.mode, old);
      for (const request of pending.waiters.keys()) {
        if (!request.readOnly) continue;
        for (const consumer of request.consumers) {
          if (consumer.reserved || !isBgmApiRelayConsumerCurrent(consumer)) continue;
          const mode = consumer.mode || "subject";
          if (mode === "subject" && (!state.subjectId || state.subjectSearchOpen)) continue;
          notices.set(mode, { mode, authenticated: pending.authenticated, keyword: consumer.keyword,
            literal: consumer.literal, context: consumer.context });
        }
      }
      for (const mode of ["subject", "preview", "search"] as const) {
        const notice = notices.get(mode);
        if (notice) state.apiRelayRetryNotice = { ...notice, next: state.apiRelayRetryNotice };
      }
    }
    for (const [request, resolve] of pending.waiters) {
      // A header refresh must not replay a pending collection write.
      const decision = allowed && (!options.readsOnly || request.readOnly) ? choice : "cancel";
      request.cancelled = decision === "cancel";
      if (decision !== "official") request.stopSharing?.();
      for (const consumer of request.consumers) {
        // Only a load that has actually requested these data inherits consent.
        if (!consumer.reserved && consumer.relayScope && isBgmApiRelayConsumerCurrent(consumer)) consumer.relayScope.choice = decision;
      }
      resolve(decision);
    }
    pending.waiters.clear();
    removeBgmApiRelayPrompt();
    render();
    if (pending.returnFocus?.isConnected && !isBehindDialog(pending.returnFocus)) pending.returnFocus.focus?.();
  }

  function removeBgmApiRelayPrompt(): void {
    const pending = state.apiRelayPrompt;
    if (pending) {
      state.apiRelayPrompt = null;
      document.removeEventListener("keydown", handleBgmApiRelayKeydown, true);
      for (const [request, resolve] of pending.waiters) {
        request.cancelled = true;
        resolve("cancel");
      }
    }
    const existing = document.getElementById(API_RELAY_ID);
    if (existing) existing.remove();
  }

  function beginCollectionWrite(path: string, body: BgmRequestBody | undefined, origin: RetryContext): CollectionWriteScope {
    // Only overlapping edits must wait. An older retry never owns a newer field.
    const fields = Array.isArray(body?.episode_id) ? body.episode_id : Object.keys(body || {});
    const keys = (fields.length ? fields : ["*"]).map((field) => path + ":" + field);
    const active = state.collectionWriteScopes;
    const predecessors = new Set<Promise<unknown>>();
    const scope: CollectionWriteScope = {
      origin, closed: false, transport: null, uncertain: false,
      release() {
        for (const key of keys) if (active.get(key) === scope) active.delete(key);
      },
    };
    for (const key of keys) {
      const previous = active.get(key);
      if (previous && previous !== scope) {
        // An edit already checking its credentials owns its first attempt.
        // Keep its other fields, then retire its retries before we proceed.
        if (previous.authorizing) {
          // Deletion and account changes must still be able to cancel it
          // after the newer edit takes over the field's ordinary key.
          const pending = Symbol();
          active.set(pending, previous);
          const retire = () => {
            active.delete(pending);
            previous.closed = true;
          };
          previous.authorizing.then(retire, retire);
        } else previous.closed = true;
        if (previous.transport) predecessors.add(previous.transport);
      }
      active.set(key, scope);
    }
    if (predecessors.size) scope.transport = Promise.allSettled(predecessors);
    if (state.apiRelayPrompt) pruneBgmApiRelayPrompt();
    return scope;
  }

  async function hasAutomaticRelayConsent(): Promise<boolean> {
    if (!state.apiRelayAutoFallbackEnabled) return false;
    try {
      const enabled = await readValueFresh(STORAGE.apiRelayAutoFallback, "0");
      return enabled === "1" && state.apiRelayAutoFallbackEnabled;
    } catch (_error) {
      return false;
    }
  }

  function bgmRequest(path: string, options: BgmRequestOptions = {}): Promise<unknown> {
    const method = options.method || "GET";
    const url = buildBgmApiUrl(path, API_BASE);
    const data = options.body ? JSON.stringify(options.body) : undefined;
    const shouldDedup = options.dedup === true || (options.dedup !== false && method === "GET");
    const authToken = options.authToken != null ? String(options.authToken || "") : String(state.token || "");
    const authKey = options.auth ? `auth:${authToken}` : "public";
    const retryContext = captureBgmApiRetryContext();
    const writeSubjectId = options.auth && /^(POST|PATCH|DELETE)$/i.test(method)
      ? Number(/^\/v0\/users\/-\/collections\/(\d+)(?:[/?]|$)/.exec(path)?.[1]) : 0;
    const isWrite = Boolean(writeSubjectId);
    if (isWrite && authToken !== retryContext.token) return Promise.reject(new Error("账号已切换，写入已取消。"));
    if (isWrite && options.canContinue && !options.canContinue()) return Promise.reject(new Error("自动进度追踪已停止。"));
    const writeScope = isWrite ? beginCollectionWrite(path, options.body, retryContext) : null;
    if (writeScope) writeScope.canContinue = options.canContinue;
    const retryScope = writeScope || (options.relayScope && typeof options.relayScope === "object" ? options.relayScope : null);
    // Later pages of the same load must keep its original route, subject and account.
    if (retryScope && !retryScope.origin) retryScope.origin = retryContext;
    if (!isBgmApiRelayScopeActive(retryScope)) {
      writeScope?.release();
      return Promise.reject(new Error("这批 Bangumi API 请求已结束。"));
    }
    const forcedRetryChoice = retryScope?.choice || "";
    const automatic = state.apiRelayAutoFallbackEnabled;
    const dedupKey = JSON.stringify([method, url, authKey, forcedRetryChoice, automatic, Boolean(options.allow404), Boolean(options.expectNoContent), data]);
    const consumer: RelayConsumer = {
      context: retryContext, relayScope: retryScope,
      mode: options.relayMode, keyword: options.relayKeyword,
      // Retrying a title query must not turn numeric titles into direct IDs.
      literal: options.relayMode === "search" && path.startsWith("/v0/search/"),
    };
    const shared = !isWrite && shouldDedup && pendingRequests.get(dedupKey);
    if (shared && !shared.cancelled) {
      // One transport can still serve a new panel after its original load ends.
      const reservation = retryScope && shared.consumers.find((item) => item.reserved && item.relayScope === retryScope);
      if (reservation) Object.assign(reservation, consumer, { reserved: false });
      else shared.consumers.push(consumer);
      return applyBgmApiRequestScope(shared, retryScope);
    }

    const request: PendingRequest = {
      promise: null, imageRelayBase: "", initialChoice: forcedRetryChoice,
      consumers: [consumer], authenticated: Boolean(options.auth),
      readOnly: method === "GET" || (method === "POST" && path.startsWith("/v0/search/")),
    };
    const requestOptions: BgmTransportOptions = { ...options, authToken, writeScope, retryContext: consumer.context, relayConsumers: request.consumers };
    let requestBase = forcedRetryChoice && forcedRetryChoice !== "official" ? BGM_API_RELAYS[forcedRetryChoice] : API_BASE;
    const officialRequestOptions = !forcedRetryChoice && automatic
      ? { ...requestOptions, maxRetries: 0, ...(request.readOnly ? { requestTimeoutMs: BGM_API_AUTO_FALLBACK_PROBE_TIMEOUT_MS } : {}) }
      : requestOptions;
    // Later pages inherit the batch's manual relay choice. Recheck the stored
    // credential just as we do when replaying a failed official request.
    const promise = (forcedRetryChoice && forcedRetryChoice !== "official"
      ? bgmRequestWithRetry(method, buildBgmApiUrl(path, BGM_API_RELAYS[forcedRetryChoice]), data, { ...requestOptions, replay: true })
      : bgmRequestWithRetry(method, url, data, officialRequestOptions)).catch(async (error: unknown) => {
      if (!isRelayEligibleTransportError(error) || forcedRetryChoice || writeScope?.closed) throw error;
      const automaticRelay = state.apiRelayAutoFallbackEnabled && await hasAutomaticRelayConsent();
      const ask = () => requestBgmApiFallbackChoice(request);
      const choice = automaticRelay ? "api.bgmapi.com"
        : options.withoutProgressLock ? await options.withoutProgressLock(ask) : await ask();
      if (choice === "cancel" || !request.consumers.some((item) => isBgmApiRelayScopeActive(item.relayScope))) throw error;
      const retryBase = choice === "official" ? API_BASE : BGM_API_RELAYS[choice];
      if (!retryBase) throw error;
      // Consent to this batch cannot be inherited by later independent loads,
      // either in flight or during the short GET cache window.
      if (retryBase !== API_BASE && !(automatic && automaticRelay)) request.stopSharing?.();
      requestBase = retryBase;
      return bgmRequestWithRetry(method, buildBgmApiUrl(path, retryBase), data, { ...requestOptions, replay: true, automaticRelay });
    }).then((response) => {
      request.imageRelayBase = requestBase === API_BASE ? "" : requestBase;
      return response;
    });
    request.promise = promise;
    if (!isWrite && shouldDedup) {
      pendingRequests.set(dedupKey, request);
      const forget = () => {
        if (pendingRequests.get(dedupKey) === request) pendingRequests.delete(dedupKey);
      };
      request.stopSharing = forget;
      promise.then(() => window.setTimeout(forget, REQUEST_DEDUP_TTL), forget);
    }
    const result = applyBgmApiRequestScope(request, retryScope);
    return writeScope ? trackCollectionWrite(result.finally(writeScope.release), writeSubjectId, retryContext.accountVersion) : result;
  }

  function applyBgmApiRequestScope(request: PendingRequest, relayScope: RelayScope | null): Promise<unknown> {
    if (!relayScope) return request.promise!;
    return request.promise!.then((response) => {
      // Every consumer of a shared request must inherit its successful source.
      if (request.imageRelayBase) relayScope.imageRelayBase = request.imageRelayBase;
      return response;
    });
  }
