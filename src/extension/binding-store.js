  function captureRouteContext() {
    return {
      href: location.href,
      pageKey: state.pageKey,
      routeSeq: routeRefreshSeq,
    };
  }

  function isRouteContextCurrent(context) {
    return Boolean(context)
      && context.href === location.href
      && context.pageKey === state.pageKey
      && context.routeSeq === routeRefreshSeq;
  }

  function ensureRouteContext(context, message) {
    if (!isRouteContextCurrent(context)) throw new Error(message || "页面已切换，请重新操作。");
  }

  async function mergeBindingKeys(bindingKeys, subjectId) {
    await updateBindings((bindings) => {
      for (const key of bindingKeys) {
        if (!bindings[key]) bindings[key] = subjectId;
      }
    });
  }

  async function updateBindings(update) {
    return withBindingsLock(async () => {
      const latest = await readJsonValueFresh(STORAGE.bindings, {});
      const next = { ...(latest && typeof latest === "object" && !Array.isArray(latest) ? latest : {}) };
      const changed = update(next) !== false;
      if (changed) await writeJsonValueAsync(STORAGE.bindings, next);
      state.bindings = next;
      return next;
    });
  }

  async function updateStoredBindingSubjects(update) {
    return withBindingsLock(async () => {
      const latest = await readJsonValueFresh(STORAGE.bindingSubjects, {});
      const next = { ...(latest && typeof latest === "object" && !Array.isArray(latest) ? latest : {}) };
      const changed = update(next) !== false;
      if (changed) await writeJsonValueAsync(STORAGE.bindingSubjects, next);
      state.bindingSubjects = next;
      return next;
    });
  }

  async function updateStoredCollectionMappings(update) {
    return withBindingsLock(async () => {
      const next = normalizeCollectionMappings(await readJsonValueFresh(STORAGE.collectionMappings, {}));
      const bindings = await readJsonValueFresh(STORAGE.bindings, {});
      const changed = update(next, bindings) !== false;
      if (changed) await writeJsonValueAsync(STORAGE.collectionMappings, next);
      state.collectionMappings = next;
      return next;
    });
  }

  async function updateStoredCollectionSegmentProgress(update) {
    return withBindingsLock(async () => {
      const stored = await readJsonValueFresh(STORAGE.collectionSegmentProgress, {});
      const next = normalizeCollectionSegmentProgress(stored);
      const normalizedChanged = JSON.stringify(next) !== JSON.stringify(stored);
      const changed = update(next) !== false;
      if (changed || normalizedChanged) await writeJsonValueAsync(STORAGE.collectionSegmentProgress, next);
      state.collectionSegmentProgress = next;
      return next;
    });
  }

  function withBindingsLock(callback) {
    if (navigator.locks && typeof navigator.locks.request === "function") {
      return navigator.locks.request(BINDINGS_LOCK_NAME, { mode: "exclusive" }, callback);
    }
    const run = bindingsUpdateQueue.catch(() => {}).then(callback);
    bindingsUpdateQueue = run.catch(() => {});
    return run;
  }
