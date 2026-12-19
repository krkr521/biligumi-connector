  function isValidUserscriptVersion(value) {
    return typeof value === "string" && /^\d+(?:\.\d+){2,3}$/.test(value)
      && value.split(".").every(part => Number.isSafeInteger(Number(part)));
  }

  function parseUserscriptVersion(source) {
    const metadata = String(source || "").match(/^\/\/ ==UserScript==[ \t]*$([\s\S]*?)^\/\/ ==\/UserScript==[ \t]*$/m);
    const lines = metadata?.[1].match(/^\/\/[ \t]*@version\b.*$/gm);
    if (lines?.length !== 1) return "";
    const version = lines[0].match(/^\/\/[ \t]*@version[ \t]+(\S+)[ \t]*$/)?.[1];
    return isValidUserscriptVersion(version) ? version : "";
  }

  function compareScriptVersions(left, right) {
    const parse = (value) => {
      const normalized = String(value || "").trim().replace(/^v/i, "");
      const [core, ...suffixParts] = normalized.split("-");
      return {
        core: core.split(".").map((part) => /^\d+$/.test(part) ? Number(part) : Number.NaN),
        suffix: suffixParts.join("-").split(/[.-]/).filter(Boolean),
      };
    };
    const a = parse(left);
    const b = parse(right);
    const length = Math.max(a.core.length, b.core.length);
    for (let index = 0; index < length; index += 1) {
      const aPart = a.core[index] === undefined ? 0 : a.core[index];
      const bPart = b.core[index] === undefined ? 0 : b.core[index];
      if (Number.isNaN(aPart) || Number.isNaN(bPart)) {
        if (Number.isNaN(aPart) === Number.isNaN(bPart)) continue;
        return Number.isNaN(aPart) ? -1 : 1;
      }
      const difference = aPart - bPart;
      if (difference) return difference > 0 ? 1 : -1;
    }
    if (!a.suffix.length || !b.suffix.length) {
      if (a.suffix.length === b.suffix.length) return 0;
      return a.suffix.length ? -1 : 1;
    }
    const suffixLength = Math.max(a.suffix.length, b.suffix.length);
    for (let index = 0; index < suffixLength; index += 1) {
      const aPart = a.suffix[index];
      const bPart = b.suffix[index];
      if (aPart === undefined || bPart === undefined) return aPart === undefined ? -1 : 1;
      if (aPart === bPart) continue;
      const aNumber = /^\d+$/.test(aPart) ? Number(aPart) : null;
      const bNumber = /^\d+$/.test(bPart) ? Number(bPart) : null;
      if (aNumber !== null && bNumber !== null) return aNumber > bNumber ? 1 : -1;
      if (aNumber !== null || bNumber !== null) return aNumber !== null ? -1 : 1;
      return aPart > bPart ? 1 : -1;
    }
    return 0;
  }

  function normalizeScriptUpdateSource(source) {
    if (!source || !source.url) return null;
    const sourceId = String(source.id || source.sourceId || "");
    const url = String(source.url || "");
    const github = SCRIPT_UPDATE_SOURCES.find((item) => item.id === "github");
    if (sourceId === "github" && github && url === github.url) return { ...github };

    const gitcode = SCRIPT_UPDATE_SOURCES.find((item) => item.id === "gitcode");
    if (sourceId !== "gitcode" || !gitcode || !url.startsWith(gitcode.rawUrlPrefix) || !url.endsWith(gitcode.rawUrlSuffix)) return null;
    const commit = url.slice(gitcode.rawUrlPrefix.length, url.length - gitcode.rawUrlSuffix.length);
    if (!/^[a-f0-9]{40}$/i.test(commit) || String(source.checkUrl || url) !== url) return null;
    return { ...gitcode, url, checkUrl: url, commit };
  }

  function getScriptUpdateStatus(version) {
    const order = compareScriptVersions(version, SCRIPT_VERSION);
    return order > 0 ? "available" : order < 0 ? "older" : "current";
  }

  function readCachedScriptUpdateState() {
    const cached = readJsonValue(STORAGE.scriptUpdateCache, null);
    if (!cached || !isValidUserscriptVersion(cached.remoteVersion) || !cached.url) return { status: "idle", remoteVersion: "", source: null };
    const checkedAt = Number(cached.checkedAt) || 0;
    const cacheAge = Date.now() - checkedAt;
    const source = normalizeScriptUpdateSource({
      id: cached.sourceId,
      url: cached.url,
      checkUrl: cached.checkUrl || cached.url,
    });
    if (!source || checkedAt <= 0 || cacheAge < 0 || cacheAge > SCRIPT_UPDATE_CACHE_TTL_MS) {
      return { status: "idle", remoteVersion: "", source: null };
    }
    return {
      status: getScriptUpdateStatus(cached.remoteVersion),
      remoteVersion: String(cached.remoteVersion),
      source,
      checkedAt,
    };
  }

  function cacheScriptUpdateState(updateState) {
    if (!updateState || !updateState.source || !updateState.remoteVersion) return;
    writeJsonValue(STORAGE.scriptUpdateCache, {
      remoteVersion: updateState.remoteVersion,
      sourceId: updateState.source.id,
      sourceLabel: updateState.source.label,
      url: updateState.source.url,
      checkUrl: updateState.source.checkUrl || updateState.source.url,
      checkedAt: Date.now(),
    });
  }

  function buildScriptUpdateCheckUrl(source) {
    const checkUrl = source.checkUrl || source.url;
    const separator = checkUrl.includes("?") ? "&" : "?";
    return `${checkUrl}${separator}_biligumi_update=${Date.now()}`;
  }

  function requestScriptUpdateText(url, options = {}) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "GET",
        url,
        timeout: SCRIPT_UPDATE_TIMEOUT_MS,
        responseType: "text",
        headers: options.headers || { Accept: "text/plain,*/*" },
        onload(response) {
          const status = Number(response && response.status);
          const text = String(response && response.responseText || "");
          if (status >= 200 && status < 300 && text) {
            resolve(text);
            return;
          }
          reject(new Error(`更新源响应异常（${status || "无状态码"}）`));
        },
        onerror() {
          reject(new Error("更新源连接失败"));
        },
        ontimeout() {
          reject(new Error("更新源连接超时"));
        },
      });
    });
  }

  async function resolveScriptUpdateSource(source) {
    if (source.id !== "gitcode") return source;
    const branchText = await requestScriptUpdateText(`${source.branchUrl}?_biligumi_update=${Date.now()}`, { headers: { Accept: "application/json" } });
    const branch = JSON.parse(branchText);
    const commit = String(branch && branch.commit && (branch.commit.id || branch.commit.sha) || "").trim();
    if (!/^[a-f0-9]{40}$/i.test(commit)) throw new Error("GitCode 未返回有效提交版本");
    const url = `${source.rawUrlPrefix}${commit}${source.rawUrlSuffix}`;
    return { ...source, url, checkUrl: url, commit };
  }

  function fetchScriptSource(source) {
    return requestScriptUpdateText(buildScriptUpdateCheckUrl(source));
  }

  async function checkScriptUpdate(options = {}) {
    if (!isScriptUpdateCheckActive()) return scriptUpdateState;
    if (scriptUpdateCheckPromise && !options.force) return scriptUpdateCheckPromise;
    if (!options.force && scriptUpdateState.source && scriptUpdateState.checkedAt && Date.now() - scriptUpdateState.checkedAt < SCRIPT_UPDATE_CACHE_TTL_MS) {
      syncSettingsUpdateUi();
      return scriptUpdateState;
    }
    const checkSeq = ++scriptUpdateCheckSeq;
    // A second forced check can supersede a running one. Retain the last
    // settled result, never another check's transient "checking" state.
    const previousState = scriptUpdateState.previous || scriptUpdateState;
    scriptUpdateState = { status: "checking", remoteVersion: "", source: null, previous: previousState };
    syncSettingsUpdateUi();

    const task = (async () => {
      for (const configuredSource of SCRIPT_UPDATE_SOURCES) {
        if (checkSeq !== scriptUpdateCheckSeq) return scriptUpdateState;
        if (!isScriptUpdateCheckActive()) {
          if (checkSeq === scriptUpdateCheckSeq) {
            scriptUpdateState = previousState;
            syncSettingsUpdateUi();
            render();
          }
          return scriptUpdateState;
        }
        try {
          const source = await resolveScriptUpdateSource(configuredSource);
          if (checkSeq !== scriptUpdateCheckSeq) return scriptUpdateState;
          const scriptSource = await fetchScriptSource(source);
          const remoteVersion = parseUserscriptVersion(scriptSource);
          if (!remoteVersion) throw new Error("更新源未返回有效用户脚本");
          if (checkSeq !== scriptUpdateCheckSeq) return scriptUpdateState;
          if (!isScriptUpdateCheckActive()) {
            scriptUpdateState = previousState;
            syncSettingsUpdateUi();
            render();
            return scriptUpdateState;
          }
          scriptUpdateCheckFailed = false;
          scriptUpdateState = {
            status: getScriptUpdateStatus(remoteVersion),
            remoteVersion,
            source,
            checkedAt: Date.now(),
          };
          try {
            cacheScriptUpdateState(scriptUpdateState);
          } catch (_error) {
            // Storage failure does not invalidate an already checked source.
          }
          syncSettingsUpdateUi();
          render();
          return scriptUpdateState;
        } catch (_) {
          // Try the next source. GitHub is preferred; GitCode is the fallback.
        }
      }
      if (checkSeq === scriptUpdateCheckSeq) {
        // Keep the verified installation target separate from the latest check outcome.
        scriptUpdateCheckFailed = true;
        scriptUpdateState = previousState && previousState.source
          ? previousState
          : { status: "error", remoteVersion: "", source: null };
        syncSettingsUpdateUi();
        render();
      }
      return scriptUpdateState;
    })();

    scriptUpdateCheckPromise = task;
    try {
      return await task;
    } finally {
      if (scriptUpdateCheckPromise === task) scriptUpdateCheckPromise = null;
    }
  }

  function syncSettingsUpdateUi(root = document.getElementById(SETTINGS_ID)) {
    if (!isSettingsDialogOpen(root)) return;
    const status = root.querySelector("[data-role='settings-update-status']");
    const updateButton = root.querySelector("[data-role='settings-update-now']");
    const gitcodeButton = root.querySelector("[data-role='settings-update-gitcode']");
    if (!status || !updateButton || !gitcodeButton) return;

    status.classList.remove("available", "warning");
    status.replaceChildren();
    status.setAttribute("aria-busy", scriptUpdateState.status === "checking" ? "true" : "false");
    const sourceSuffix = scriptUpdateState.source && scriptUpdateState.source.id === "gitcode" ? "（来自 GitCode）" : "";
    const older = scriptUpdateState.status === "older";
    const hasUpdate = scriptUpdateState.status === "available";
    const failed = scriptUpdateCheckFailed && scriptUpdateState.status !== "checking";
    let message = "打开设置后自动检查更新。";
    if (scriptUpdateState.status === "checking") message = "正在检查更新…";
    if (scriptUpdateState.status === "current") message = `已是最新版本${sourceSuffix}`;
    if (older) message = `更新源版本 v${scriptUpdateState.remoteVersion}${sourceSuffix} 低于当前版本 v${SCRIPT_VERSION}。`;
    if (hasUpdate) {
      message = `发现新版本 v${scriptUpdateState.remoteVersion}${sourceSuffix}`;
      if (!failed) status.classList.add("available");
    }
    if (failed) {
      message = hasUpdate || older ? "本次检查失败。上次" + message : "暂时无法检查更新。";
      status.classList.add("warning");
    }
    status.append(document.createTextNode(message));
    if (failed || older) {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.dataset.action = "check-script-update";
      retry.textContent = "重试";
      retry.setAttribute("aria-label", "重新检查插件更新");
      status.appendChild(retry);
    }

    updateButton.classList.toggle("primary", hasUpdate);
    updateButton.disabled = scriptUpdateOpening || older || scriptUpdateState.status === "checking" || scriptUpdateState.status === "error";
    gitcodeButton.disabled = scriptUpdateOpening;
    gitcodeButton.hidden = Boolean(scriptUpdateState.source && scriptUpdateState.source.id === "gitcode");
    updateButton.textContent = older ? "暂不可重装" : hasUpdate ? "立即更新" : "重新安装";
    updateButton.setAttribute("aria-label", older ? message : hasUpdate
      ? `打开 v${scriptUpdateState.remoteVersion} 用户脚本，由 Tampermonkey 确认更新`
      : "打开当前版本用户脚本，由 Tampermonkey 确认重新安装");
  }

  async function resolvePreferredScriptUpdateSource(preferredSourceId = "") {
    if (preferredSourceId === "gitcode") {
      const configuredSource = SCRIPT_UPDATE_SOURCES.find((item) => item.id === "gitcode");
      if (!configuredSource) throw new Error("未配置 GitCode 备用更新源。");
      const source = await resolveScriptUpdateSource(configuredSource);
      const scriptSource = await fetchScriptSource(source);
      const remoteVersion = parseUserscriptVersion(scriptSource);
      if (!remoteVersion) throw new Error("GitCode 未返回有效用户脚本。");
      if (getScriptUpdateStatus(remoteVersion) === "older") {
        throw new Error(`GitCode 版本 v${remoteVersion} 低于当前版本 v${SCRIPT_VERSION}。`);
      }
      if (scriptUpdateState.remoteVersion && compareScriptVersions(remoteVersion, scriptUpdateState.remoteVersion) < 0) {
        throw new Error(`GitCode 尚未同步 v${scriptUpdateState.remoteVersion}，当前备用源为 v${remoteVersion}。`);
      }
      return source;
    }

    let result = scriptUpdateState;
    if (!result.source) result = await checkScriptUpdate();
    const source = normalizeScriptUpdateSource(result && result.source);
    if (!source) throw new Error("更新地址未通过安全校验，请重新检查更新后再试。");
    if (getScriptUpdateStatus(result.remoteVersion) === "older") {
      throw new Error(`更新源版本 v${result.remoteVersion} 低于当前版本 v${SCRIPT_VERSION}。`);
    }
    return source;
  }

  async function openLatestUserscript(preferredSourceId = "") {
    if (scriptUpdateOpening) return;
    scriptUpdateOpening = true;
    scriptUpdateReturn = null;
    syncSettingsUpdateUi();
    try {
      const source = await resolvePreferredScriptUpdateSource(preferredSourceId);
      const updateTab = GM_openInTab(source.url, { active: true, insert: true, setParent: true });
      if (!updateTab || typeof updateTab !== "object" || updateTab.closed === true) {
        throw new Error("未能打开用户脚本安装页，请重试。");
      }
      // Tampermonkey does not expose installation confirmation to this page.
      scriptUpdateReturn = {
        openedAt: Date.now(),
        leftForUpdate: document.visibilityState === "hidden",
      };
    } finally {
      window.setTimeout(() => {
        scriptUpdateOpening = false;
        syncSettingsUpdateUi();
      }, 1200);
    }
  }

  function bindScriptUpdateReturnReload() {
    document.addEventListener("visibilitychange", handleScriptUpdateReturnVisibility);
    window.addEventListener("focus", reloadAfterScriptUpdateReturn);
  }

  function handleScriptUpdateReturnVisibility() {
    const pending = scriptUpdateReturn;
    if (!pending) return;
    const elapsed = Date.now() - pending.openedAt;
    if (elapsed < 0 || elapsed > SCRIPT_UPDATE_RETURN_TTL_MS) {
      scriptUpdateReturn = null;
      return;
    }
    if (document.visibilityState === "hidden") {
      if (elapsed <= SCRIPT_UPDATE_TAB_ACTIVATION_MS) pending.leftForUpdate = true;
      else if (!pending.leftForUpdate) scriptUpdateReturn = null;
      return;
    }
    reloadAfterScriptUpdateReturn();
  }

  function reloadAfterScriptUpdateReturn() {
    const pending = scriptUpdateReturn;
    if (!pending) return;
    const elapsed = Date.now() - pending.openedAt;
    if (elapsed < 0 || elapsed > SCRIPT_UPDATE_RETURN_TTL_MS) {
      scriptUpdateReturn = null;
      return;
    }
    if (!pending.leftForUpdate || document.visibilityState !== "visible" || !document.hasFocus()) return;
    scriptUpdateReturn = null;
    location.reload();
  }

  function openSettings() {
    state.settingsOpen = true;
    state.collectionEditorOpen = false;
    state.error = "";
    mountModal("settings-cancel", renderSettingsDialog());
    syncSettingsUpdateUi();
    checkScriptUpdate().catch(() => {});
    render();
  }
