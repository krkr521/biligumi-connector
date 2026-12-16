  function isCurrentPageContext(context) {
    return Boolean(
      context
      && context.pageKey === state.pageKey
      && context.routeSeq === routeRefreshSeq
    );
  }

  function withBindingsLock(callback) {
    if (navigator.locks && typeof navigator.locks.request === "function") {
      return navigator.locks.request(BINDINGS_LOCK_NAME, { mode: "exclusive" }, callback);
    }
    const run = bindingsUpdateQueue.catch(() => {}).then(callback);
    bindingsUpdateQueue = run.catch(() => {});
    return run;
  }

  function updateStoredBindings(mutator) {
    return withBindingsLock(async () => {
      const stored = readJsonValue(STORAGE.bindings, {});
      const bindings = stored && typeof stored === "object" && !Array.isArray(stored) ? { ...stored } : {};
      const changed = mutator(bindings) !== false;
      state.bindings = bindings;
      if (changed) writeJsonValue(STORAGE.bindings, bindings);
      return bindings;
    });
  }

  function updateStoredBindingSubjects(mutator) {
    return withBindingsLock(async () => {
      const stored = readJsonValue(STORAGE.bindingSubjects, {});
      const subjects = stored && typeof stored === "object" && !Array.isArray(stored) ? { ...stored } : {};
      const changed = mutator(subjects) !== false;
      state.bindingSubjects = subjects;
      if (changed) writeJsonValue(STORAGE.bindingSubjects, subjects);
      return subjects;
    });
  }

  function updateStoredCollectionMappings(mutator) {
    return withBindingsLock(async () => {
      const mappings = normalizeCollectionMappings(readJsonValue(STORAGE.collectionMappings, {}));
      const bindings = readJsonValue(STORAGE.bindings, {});
      const changed = mutator(mappings, bindings) !== false;
      state.collectionMappings = mappings;
      if (changed) writeJsonValue(STORAGE.collectionMappings, mappings);
      return mappings;
    });
  }

  function updateStoredCollectionSegmentProgress(mutator) {
    return withBindingsLock(async () => {
      const stored = readJsonValue(STORAGE.collectionSegmentProgress, {});
      const progress = normalizeCollectionSegmentProgress(stored);
      const normalizedChanged = JSON.stringify(progress) !== JSON.stringify(stored);
      const changed = mutator(progress) !== false;
      state.collectionSegmentProgress = progress;
      if (changed || normalizedChanged) writeJsonValue(STORAGE.collectionSegmentProgress, progress);
      return progress;
    });
  }

  async function bindSubjectFromDirectInput(subjectId, isCurrentRequest = () => true, relayScope = null) {
    const origin = { pageKey: state.pageKey, routeSeq: routeRefreshSeq };
    setBusy(`正在读取 Bangumi 条目 ${subjectId}...`);
    let subject;
    try {
      subject = await bgmRequest(`/v0/subjects/${subjectId}`, { relayMode: "search", relayKeyword: String(subjectId), relayScope });
    } catch (error) {
      if (!isCurrentPageContext(origin) || !isCurrentRequest()) return;
      throw error;
    }
    if (!isCurrentPageContext(origin) || !isCurrentRequest()) return;
    await rememberBindingSubject(subject);
    if (!isCurrentPageContext(origin) || !isCurrentRequest()) return;
    state.searchResults = [subject];
    state.message = `已读取 Bangumi 条目，正在准备绑定：${displaySubjectName(subject)}`;
    state.error = "";
    await requestBindSubject(subjectId, origin, isCurrentRequest);
  }

  async function requestBindSubject(subjectId, context = { pageKey: state.pageKey, routeSeq: routeRefreshSeq }, isCurrentRequest = () => true) {
    const callerIsCurrent = isCurrentRequest;
    const bindRequestSeq = ++subjectBindRequestSeq;
    const searchSeq = subjectSearchSeq;
    const tokenSnapshot = state.token;
    isCurrentRequest = () => callerIsCurrent() && bindRequestSeq === subjectBindRequestSeq
      && searchSeq === subjectSearchSeq && tokenSnapshot === state.token;
    const reportError = (error) => {
      if (isCurrentPageContext(context) && isCurrentRequest()) throw error;
    };
    const safeSubjectId = Number(subjectId);
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0 || !isCurrentPageContext(context) || !isCurrentRequest()) return;
    const readiness = await getLongVideoBindReadinessForSubject(safeSubjectId, getActiveVideoElement(), {
      classificationTimeoutMs: LONG_VIDEO_BIND_WAIT_TIMEOUT_MS,
    }).catch(reportError);
    if (!isCurrentPageContext(context) || !isCurrentRequest()) return;
    if (readiness.action === "prompt") {
      showLongVideoBindingPrompt(safeSubjectId, context, {
        phase: "prompt",
        durationSeconds: readiness.durationSeconds,
        isCurrentRequest,
      });
      return;
    }
    if (readiness.action === "wait") {
      beginLongVideoBindingWait(safeSubjectId, context, { isCurrentRequest });
      return;
    }
    if (readiness.action === "auto") {
      await setLongVideoEpisodeModeDecision(true).catch(reportError);
      if (!isCurrentPageContext(context) || !isCurrentRequest()) return;
      await bindSubject(safeSubjectId, context, isCurrentRequest).catch(reportError);
      return;
    }
    await bindSubject(safeSubjectId, context, isCurrentRequest).catch(reportError);
  }

  async function applyLongVideoAutoAccept(subjectId, routeContext, mode = "bind", isCurrentRequest = () => true) {
    const isCurrent = () => isCurrentPageContext(routeContext) && isCurrentRequest()
      && (mode !== "identify" || Number(state.subjectId) === Number(subjectId));
    const reportError = (error) => {
      if (isCurrent()) throw error;
    };
    if (!isCurrent()) return;
    await setLongVideoEpisodeModeDecision(true).catch(reportError);
    if (!isCurrent()) return;
    if (mode === "identify") {
      if (Number(state.subjectId) !== Number(subjectId)) return;
      state.message = "已自动识别为多集长视频。";
      state.error = "";
      render();
      refreshLongVideoEpisodeGuess(getActiveVideoElement());
      checkAutoWatchProgress().catch(showError);
      return;
    }
    if (!isCurrentPageContext(routeContext)) return;
    await bindSubject(Number(subjectId), routeContext, isCurrentRequest).catch(reportError);
  }
