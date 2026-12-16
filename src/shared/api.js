  function buildBgmApiUrl(path, baseUrl = API_BASE) {
    const normalizedPath = String(path || "");
    const allowedBases = new Set([API_BASE, ...Object.values(BGM_API_RELAYS)]);
    if (!normalizedPath.startsWith("/v0/") || !allowedBases.has(baseUrl)) {
      throw new Error("Blocked Bangumi API target");
    }
    return `${baseUrl}${normalizedPath}`;
  }

  function trackCollectionWrite(promise) {
    state.collectionWriteCount = (state.collectionWriteCount || 0) + 1;
    state.collectionWriteVersion = (state.collectionWriteVersion || 0) + 1;
    state.subjectBundleContext = null;
    return Promise.resolve(promise).finally(() => {
      state.collectionWriteCount -= 1;
      state.collectionWriteVersion += 1;
      // A read that raced this write cannot become a reusable snapshot.
      state.subjectBundleContext = null;
    });
  }

  async function bgmRequestPagedData(path, options = {}) {
    const { pageSize = 100, ...requestOptions } = options;
    const limit = Math.max(1, Math.min(1000, Number(pageSize) || 100));
    let offset = 0;
    let total = null;
    const data = [];

    for (;;) {
      const response = await bgmRequest(appendQuery(path, { limit, offset }), requestOptions);
      if (!response) break;
      const pageData = Array.isArray(response.data) ? response.data : [];
      data.push(...pageData);

      const responseTotal = Number(response.total);
      if (Number.isFinite(responseTotal)) total = responseTotal;
      const responseLimit = Math.max(1, Number(response.limit) || limit);
      const responseOffset = Math.max(0, Number(response.offset) || offset);

      if (!pageData.length) break;
      if (total != null && data.length >= total) break;
      if (pageData.length < responseLimit && total == null) break;
      offset = responseOffset + responseLimit;
      if (offset <= responseOffset) break;
    }

    return {
      data,
      total: total == null ? data.length : total,
      limit,
      offset: 0,
    };
  }

  function appendQuery(path, params) {
    const query = Object.entries(params)
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
      .join("&");
    return `${path}${path.includes("?") ? "&" : "?"}${query}`;
  }

  async function assertBgmReplayAllowed(options) {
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

  async function verifyTimedOutCollectionWrite(url, data, options) {
    // A timeout may mean a lost response. Read from the approved origin without
    // using the GET cache or recursively prompting for another fallback.
    const { origin, pathname } = new URL(url);
    const body = JSON.parse(data);
    const read = async (path) => {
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
        const entries = page?.data;
        if (!Array.isArray(entries) || (!entries.length && offset < page.total)) {
          throw new Error("写入超时，未能完整读取章节进度。请刷新后核对。");
        }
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
    const username = state.username || (await read("/v0/me"))?.username;
    if (!username) throw new Error("写入超时，无法确认当前账号。请刷新后检查收藏。");
    const collection = await read(pathname.replace("/users/-/", "/users/" + encodeURIComponent(username) + "/"));
    if (collection && !Number(collection.type)) throw new Error("写入超时，未能读取收藏状态。请刷新后核对。");
    return collectionMatchesPatch(collection, body);
  }

  async function bgmRequestWithRetry(method, url, data, options) {
    const maxRetries = Number.isInteger(options.maxRetries) ? Math.max(0, options.maxRetries) : REQUEST_MAX_RETRIES;
    const retryId = {};
    const context = options.retryContext || captureBgmApiRetryContext();
    const canRetry = () => !options.relayConsumers || options.relayConsumers.some((item) => isBgmApiRelayScopeActive(item.relayScope));
    const write = options.writeScope;
    const waiting = !options.replay && write?.transport;
    try {
      if (waiting) await waiting;
      for (let attempt = 0; ; attempt += 1) {
        if (write?.uncertain) {
          if (await verifyTimedOutCollectionWrite(url, data, options)) return null;
          write.uncertain = false;
        }
        if (waiting || attempt || options.replay) await assertBgmReplayAllowed(options);
        try {
          const transport = bgmRequestOnce(method, url, data, options);
          if (write) write.transport = transport;
          return await transport;
        } catch (error) {
          if (write && error.transportKind === "timeout") write.uncertain = true;
          if (!isRetryableApiError(error) || attempt >= maxRetries || !canRetry()) throw error;
          const message = error.transportKind === "timeout"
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

  // @platform bgm-request-once.js

  function bgmWebRequest(path) {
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
        ontimeout: () => reject(makeNetworkError("Bangumi 网页请求超时")),
      });
    });
  }

  function makeApiError(response) {
    const error = new Error(extractApiError(response));
    error.status = Number(response.status) || 0;
    const retryAfterSeconds = parseRetryAfterSeconds(response);
    if (retryAfterSeconds != null) error.retryAfterSeconds = retryAfterSeconds;
    return error;
  }

  function parseRetryAfterSeconds(response) {
    const headers = String(response && response.responseHeaders || "");
    const match = headers.match(/^\s*retry-after\s*:\s*(.+?)\s*$/im);
    if (!match) return null;
    const value = match[1];
    if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value);
    const date = Date.parse(value);
    if (Number.isFinite(date)) return Math.max(0, (date - Date.now()) / 1000);
    return null;
  }

  function isExpectedBgmApiFinalUrl(finalUrl, requestedUrl) {
    try {
      const requested = new URL(String(requestedUrl || ""));
      if (!finalUrl) return requested.origin === API_BASE;
      const actual = new URL(String(finalUrl || ""));
      return requested.origin === actual.origin && requested.pathname === actual.pathname;
    } catch (_error) {
      return false;
    }
  }

  function makeNetworkError(message, transportKind = "connection") {
    const error = new Error(message);
    error.status = 0;
    error.transportKind = transportKind;
    error.isTransportFailure = true;
    return error;
  }

  function isRelayEligibleTransportError(error) {
    return Boolean(
      error
      && error.isTransportFailure === true
      && (error.transportKind === "connection" || error.transportKind === "timeout")
    );
  }

  function parseBangumiWebUsername(html) {
    const match = String(html || "").match(/\bCHOBITS_USERNAME\s*=\s*'((?:\\'|[^'])*)'/);
    return match ? decodeJsString(match[1]).trim() : "";
  }

  function parseSubjectRemoveHash(html, subjectId) {
    const id = String(Number(subjectId));
    const text = String(html || "");
    const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const callPattern = new RegExp(`eraseSubjectCollect\\(\\s*${escapedId}\\s*,\\s*'((?:\\\\'|[^'])+)'\\s*\\)`);
    const callMatch = text.match(callPattern);
    if (callMatch) return decodeJsString(callMatch[1]);
    const hrefPattern = new RegExp(`/subject/${escapedId}/remove\\?gh=([^"'&\\s<>]+)`);
    const hrefMatch = text.match(hrefPattern);
    return hrefMatch ? decodeURIComponent(hrefMatch[1]) : "";
  }

  function decodeJsString(value) {
    return String(value || "")
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\'/g, "'")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }

  function isRetryableApiError(error) {
    const status = Number(error && error.status);
    return status === 0 || status >= 500;
  }

  function extractApiError(response) {
    const data = response.response || tryParseJson(response.responseText) || {};
    return data.description || data.title || data.message || `Bangumi API 返回 ${response.status}`;
  }

  function getPageKey() {
    return getOfficialBangumiSectionBindingKey() || getStableBiliSubjectKey() || getCurrentRouteKey();
  }

  function getCurrentRouteSelectionKey() {
    const routeKey = getCurrentRouteKey();
    return /\/video\/BV[\w]+/i.test(routeKey)
      ? `${routeKey.toUpperCase()}:p${getCurrentPartNoFromUrl() || 1}`
      : routeKey;
  }

  function getCurrentRouteKey() {
    const url = new URL(location.href);
    const match = url.pathname.match(/\/bangumi\/play\/(ss\d+|ep\d+|md\d+)|\/video\/(BV[\w]+)/i);
    return match ? match[0] : url.pathname;
  }

  function isSupportedWatchPage() {
    return /\/video\//i.test(location.pathname) || isOfficialBangumiPage();
  }
