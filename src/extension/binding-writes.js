  async function bindSubjectFromDirectInput(subjectId, isCurrentRequest = () => true, relayScope = null) {
    const routeContext = captureRouteContext();
    setBusy(`正在读取 Bangumi 条目 ${subjectId}...`);
    let subject;
    try {
      subject = await bgmRequest(`/v0/subjects/${subjectId}`, { relayMode: "search", relayKeyword: String(subjectId), relayScope });
    } catch (error) {
      if (!isRouteContextCurrent(routeContext) || !isCurrentRequest()) return;
      throw error;
    }
    if (!isCurrentRequest()) return;
    ensureRouteContext(routeContext, "页面已切换，已取消绑定；请在当前页面重新操作。");
    await rememberBindingSubject(subject);
    if (!isRouteContextCurrent(routeContext) || !isCurrentRequest()) return;
    state.searchResults = [subject];
    state.message = `已读取 Bangumi 条目，正在准备绑定：${displaySubjectName(subject)}`;
    state.error = "";
    await requestBindSubject(subjectId, routeContext, isCurrentRequest);
  }

  async function requestBindSubject(subjectId, routeContext = captureRouteContext(), isCurrentRequest = () => true) {
    const callerIsCurrent = isCurrentRequest;
    const bindRequestSeq = ++subjectBindRequestSeq;
    const searchSeq = subjectSearchSeq;
    const tokenSnapshot = state.token;
    isCurrentRequest = () => callerIsCurrent() && bindRequestSeq === subjectBindRequestSeq
      && searchSeq === subjectSearchSeq && tokenSnapshot === state.token;
    const reportError = (error) => {
      if (isRouteContextCurrent(routeContext) && isCurrentRequest()) throw error;
    };
    const safeSubjectId = Number(subjectId);
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0 || !isRouteContextCurrent(routeContext) || !isCurrentRequest()) return;
    const readiness = await getLongVideoBindReadinessForSubject(safeSubjectId, getActiveVideoElement(), {
      classificationTimeoutMs: LONG_VIDEO_BIND_WAIT_TIMEOUT_MS,
    }).catch(reportError);
    if (!isRouteContextCurrent(routeContext) || !isCurrentRequest()) return;
    if (readiness.action === "prompt") {
      showLongVideoBindingPrompt(safeSubjectId, routeContext, {
        phase: "prompt",
        durationSeconds: readiness.durationSeconds,
        isCurrentRequest,
      });
      return;
    }
    if (readiness.action === "wait") {
      beginLongVideoBindingWait(safeSubjectId, routeContext, { isCurrentRequest });
      return;
    }
    if (readiness.action === "auto") {
      await setLongVideoEpisodeModeDecision(true).catch(reportError);
      if (!isRouteContextCurrent(routeContext) || !isCurrentRequest()) return;
      await bindSubject(safeSubjectId, routeContext, isCurrentRequest).catch(reportError);
      return;
    }
    await bindSubject(safeSubjectId, routeContext, isCurrentRequest).catch(reportError);
  }

  async function applyLongVideoAutoAccept(subjectId, routeContext, mode = "bind", isCurrentRequest = () => true) {
    const isCurrent = () => isRouteContextCurrent(routeContext) && isCurrentRequest()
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
    if (!isRouteContextCurrent(routeContext)) return;
    await bindSubject(Number(subjectId), routeContext, isCurrentRequest).catch(reportError);
  }
