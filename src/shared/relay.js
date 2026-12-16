  function showError(error) {
    state.busy = false;
    state.error = error && error.message ? error.message : String(error);
    render();
  }

  function createBgmApiRelayScope(choice = "") {
    return { choice, closed: false };
  }

  function finishBgmApiRelayScope(scope) {
    scope.closed = true;
    // Promise.all can finish before its other reads exhaust their retries.
    if (state.apiRelayPrompt || bgmApiRetryRequests.size) {
      pruneBgmApiRelayPrompt();
      render();
    }
  }

  function isBgmApiRelayScopeActive(scope) {
    return !scope?.closed && scope?.choice !== "cancel"
      && (!scope?.origin || isBgmApiRetryContextCurrent(scope.origin, "subject"));
  }

  function replaceBgmApiRelayScope(previous, next) {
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

  function isBgmApiRelayConsumerCurrent(consumer) {
    return isBgmApiRelayScopeActive(consumer.relayScope)
      && isBgmApiRetryContextCurrent(consumer.context, consumer.mode || "subject");
  }

  function pruneBgmApiRelayPrompt() {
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

  function requestBgmApiFallbackChoice(request) {
    const consumers = request.consumers.filter(isBgmApiRelayConsumerCurrent);
    if (!consumers.length) {
      request.cancelled = true;
      return Promise.resolve("cancel");
    }
    const chosen = consumers.find((consumer) => !consumer.reserved && consumer.relayScope?.choice);
    if (chosen) return Promise.resolve(chosen.relayScope.choice);

    const previous = pruneBgmApiRelayPrompt();
    const pending = previous || { authenticated: false, returnFocus: document.activeElement, waiters: new Map() };
    const needsRender = !previous || (request.authenticated && !pending.authenticated);
    const result = new Promise((resolve) => pending.waiters.set(request, resolve));
    if (!previous) {
      state.apiRelayRetryNotice = null;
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

  function renderBgmApiRelayPrompt(inEditor = false) {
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

  function getCurrentBgmApiRelayRetryNotice() {
    const notice = state.apiRelayRetryNotice;
    if (notice && !isBgmApiRetryContextCurrent(notice.context, notice.mode)) {
      state.apiRelayRetryNotice = null;
      return null;
    }
    return notice;
  }

  function renderBgmApiRelayRetryNotice() {
    const notice = getCurrentBgmApiRelayRetryNotice();
    if (!notice || state.apiRelayPrompt) return "";
    const authDetail = notice.authenticated
      ? "中继请求会把 Authorization 请求头中的 Bangumi Access Token 发往第三方。"
      : "本次请求可能不需要认证，但后续带 Token 的请求仍有相同风险。";
    return [
      '<div id="' + API_RELAY_ID + '" class="biligumi-api-relay-inline"><div class="biligumi-api-relay-card" data-action="noop" role="alert" aria-labelledby="biligumi-api-relay-title" aria-describedby="biligumi-api-relay-warning">',
      '<div id="biligumi-api-relay-title" class="biligumi-api-relay-title">官方 Bangumi API 连接失败</div>',
      '<div class="biligumi-api-relay-text">面板折叠时已取消上一批等待中的请求。你可以重新尝试官方接口，或明确选择第三方中继重新加载当前面板数据。</div>',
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

  function dismissBgmApiRelayRetryNotice() {
    state.apiRelayRetryNotice = null;
    render();
  }

  async function retryBgmApiRelayNotice(choice = "") {
    const notice = getCurrentBgmApiRelayRetryNotice();
    if (!notice || (choice && choice !== "official" && !Object.prototype.hasOwnProperty.call(BGM_API_RELAYS, choice))) return;
    state.apiRelayRetryNotice = null;
    render();
    const relayScope = createBgmApiRelayScope(choice);
    if (notice.mode === "preview") {
      retryNonMainPreviewSearch(relayScope, notice.keyword);
    } else if (notice.mode === "search") {
      await searchSubjects({ relayScope, keyword: notice.keyword });
    } else {
      await loadSubjectBundle(relayScope);
    }
  }

  function mountBgmApiRelayPrompt() {
    if (!state.apiRelayPrompt) return;
    render();
    const wrapper = document.getElementById(API_RELAY_ID);
    const retry = wrapper && wrapper.querySelector('[data-action="retry-official-api"]');
    if (retry && retry.focus) retry.focus();
  }

  function handleBgmApiRelayKeydown(event) {
    const wrapper = document.getElementById(API_RELAY_ID);
    if (!wrapper || !event || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    settleBgmApiRelayPrompt("cancel");
  }

  function settleBgmApiRelayPrompt(choice, options = {}) {
    const pending = pruneBgmApiRelayPrompt();
    if (!pending) return;
    const allowed = choice === "official" || Object.prototype.hasOwnProperty.call(BGM_API_RELAYS, choice);
    state.apiRelayRetryNotice = null;
    if (options.preserveNotice) {
      const consumers = Array.from(pending.waiters.keys()).flatMap((request) => request.consumers.filter(isBgmApiRelayConsumerCurrent));
      const failed = consumers.find((consumer) => consumer.mode === "search")
        || consumers.find((consumer) => consumer.mode === "preview") || consumers[0];
      state.apiRelayRetryNotice = {
        authenticated: pending.authenticated,
        mode: failed.mode || (state.subjectId ? "subject" : (state.nonMainBusy || state.nonMainKeyword ? "preview" : "search")),
        keyword: failed.keyword,
        context: failed.context,
      };
    }
    for (const [request, resolve] of pending.waiters) {
      // A header refresh must not replay a pending collection write.
      const decision = allowed && (!options.readsOnly || request.readOnly) ? choice : "cancel";
      request.cancelled = decision === "cancel";
      for (const consumer of request.consumers) {
        // Only a load that has actually requested these data inherits consent.
        if (!consumer.reserved && consumer.relayScope && isBgmApiRelayConsumerCurrent(consumer)) consumer.relayScope.choice = decision;
      }
      resolve(decision);
    }
    pending.waiters.clear();
    removeBgmApiRelayPrompt();
    render();
    if (pending.returnFocus && pending.returnFocus.isConnected && pending.returnFocus.focus) pending.returnFocus.focus();
  }

  function removeBgmApiRelayPrompt() {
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

  function beginCollectionWrite(path, body, origin) {
    // Only overlapping edits must wait. An older retry never owns a newer field.
    const fields = Array.isArray(body?.episode_id) ? body.episode_id : Object.keys(body || {});
    const keys = (fields.length ? fields : ["*"]).map((field) => path + ":" + field);
    const active = state.collectionWriteScopes;
    const predecessors = new Set();
    const scope = {
      origin, closed: false, transport: null, uncertain: false,
      release() {
        for (const key of keys) if (active.get(key) === scope) active.delete(key);
      },
    };
    for (const key of keys) {
      const previous = active.get(key);
      if (previous && previous !== scope) {
        previous.closed = true;
        if (previous.transport) predecessors.add(previous.transport);
      }
      active.set(key, scope);
    }
    if (predecessors.size) scope.transport = Promise.allSettled(predecessors);
    if (state.apiRelayPrompt) pruneBgmApiRelayPrompt();
    return scope;
  }

  async function hasAutomaticRelayConsent() {
    if (!state.apiRelayAutoFallbackEnabled) return false;
    try {
      const enabled = await readValueFresh(STORAGE.apiRelayAutoFallback, "0");
      return enabled === "1" && state.apiRelayAutoFallbackEnabled;
    } catch (_error) {
      return false;
    }
  }

  function bgmRequest(path, options = {}) {
    const method = options.method || "GET";
    const url = buildBgmApiUrl(path, API_BASE);
    const data = options.body ? JSON.stringify(options.body) : undefined;
    const shouldDedup = options.dedup === true || (options.dedup !== false && method === "GET");
    const authToken = options.authToken != null ? String(options.authToken || "") : String(state.token || "");
    const authKey = options.auth ? `auth:${authToken}` : "public";
    const retryContext = captureBgmApiRetryContext();
    const isWrite = options.auth && /^(POST|PATCH|DELETE)$/i.test(method) && path.startsWith("/v0/users/-/collections/");
    if (isWrite && authToken !== retryContext.token) return Promise.reject(new Error("账号已切换，写入已取消。"));
    const writeScope = isWrite ? beginCollectionWrite(path, options.body, retryContext) : null;
    const retryScope = writeScope || (options.relayScope && typeof options.relayScope === "object" ? options.relayScope : null);
    // Later pages of the same load must keep its original route, subject and account.
    if (retryScope && !retryScope.origin) retryScope.origin = retryContext;
    if (!isBgmApiRelayScopeActive(retryScope)) return Promise.reject(new Error("这批 Bangumi API 请求已结束。"));
    const forcedRetryChoice = retryScope?.choice || "";
    const dedupKey = `${method} ${url} ${authKey} ${forcedRetryChoice || "default"} ${data || ""}`;
    const consumer = {
      context: retryContext, relayScope: retryScope,
      mode: options.relayMode, keyword: options.relayKeyword,
    };
    const shared = !isWrite && shouldDedup && pendingRequests.get(dedupKey);
    if (shared && !shared.cancelled) {
      // One transport can still serve a new panel after its original load ends.
      const reservation = retryScope && shared.consumers.find((item) => item.reserved && item.relayScope === retryScope);
      if (reservation) Object.assign(reservation, consumer, { reserved: false });
      else shared.consumers.push(consumer);
      return applyBgmApiRequestScope(shared, retryScope);
    }

    const request = {
      promise: null, imageRelayBase: "", initialChoice: forcedRetryChoice,
      consumers: [consumer], authenticated: Boolean(options.auth),
      readOnly: method === "GET" || (method === "POST" && path.startsWith("/v0/search/")),
    };
    const requestOptions = { ...options, authToken, writeScope, retryContext: consumer.context, relayConsumers: request.consumers };
    let requestBase = forcedRetryChoice && forcedRetryChoice !== "official" ? BGM_API_RELAYS[forcedRetryChoice] : API_BASE;
    const officialRequestOptions = state.apiRelayAutoFallbackEnabled
      ? { ...requestOptions, maxRetries: 0, requestTimeoutMs: BGM_API_AUTO_FALLBACK_PROBE_TIMEOUT_MS }
      : requestOptions;
    const promise = (forcedRetryChoice && forcedRetryChoice !== "official"
      ? bgmRequestWithRetry(method, buildBgmApiUrl(path, BGM_API_RELAYS[forcedRetryChoice]), data, requestOptions)
      : bgmRequestWithRetry(method, url, data, officialRequestOptions)).catch(async (error) => {
      if (!isRelayEligibleTransportError(error) || forcedRetryChoice || writeScope?.closed) throw error;
      const automaticRelay = state.apiRelayAutoFallbackEnabled && await hasAutomaticRelayConsent();
      const choice = automaticRelay ? "api.bgmapi.com" : await requestBgmApiFallbackChoice(request);
      if (choice === "cancel" || !request.consumers.some((item) => isBgmApiRelayScopeActive(item.relayScope))) throw error;
      const retryBase = choice === "official" ? API_BASE : BGM_API_RELAYS[choice];
      if (!retryBase) throw error;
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
      promise.then(() => window.setTimeout(forget, REQUEST_DEDUP_TTL), forget);
    }
    const result = applyBgmApiRequestScope(request, retryScope);
    return writeScope ? trackCollectionWrite(result.finally(writeScope.release)) : result;
  }

  function applyBgmApiRequestScope(request, relayScope) {
    if (!relayScope) return request.promise;
    return request.promise.then((response) => {
      // Every consumer of a shared request must inherit its successful source.
      if (request.imageRelayBase) relayScope.imageRelayBase = request.imageRelayBase;
      return response;
    });
  }
