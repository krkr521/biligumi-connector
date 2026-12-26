  function beginLongVideoBindingWait(subjectId, routeContext, seed = {}) {
    const safeSubjectId = Number(subjectId);
    const isCurrentRequest = typeof seed.isCurrentRequest === "function" ? seed.isCurrentRequest
      : captureVideoPartBindingGuard(seed.mode === "identify" ? safeSubjectId : undefined);
    const isCurrent = () => isRouteContextCurrent(routeContext) && isCurrentRequest();
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0 || !isCurrent()) return;
    stopLongVideoBindingWaitLoop();
    const seq = ++longVideoBindWaitSeq;
    const startedAt = Date.now();
    state.longVideoBindingPrompt = buildLongVideoBindingPromptState(safeSubjectId, routeContext, {
      ...seed,
      phase: "waiting",
      waitingFor: "duration",
      statusText: seed.statusText || "正在读取视频时长…",
      durationSeconds: 0,
    });
    state.message = "";
    state.error = "";
    state.busy = false;
    state.busyOwner = null;
    render();

    let pollInFlight = false;
    const poll = async () => {
      if (seq !== longVideoBindWaitSeq) return;
      if (pollInFlight) return;
      pollInFlight = true;
      try {
        if (!isCurrent()) {
          clearLongVideoBindingPrompt({ render: true });
          return;
        }
        const elapsedMs = Date.now() - startedAt;
        if (elapsedMs >= LONG_VIDEO_BIND_WAIT_TIMEOUT_MS) {
          stopLongVideoBindingWaitLoop();
          state.longVideoBindingPrompt = buildLongVideoBindingPromptState(safeSubjectId, routeContext, {
            subjectName: state.longVideoBindingPrompt && state.longVideoBindingPrompt.subjectName,
            mode: (state.longVideoBindingPrompt && state.longVideoBindingPrompt.mode) || seed.mode || "bind",
            isCurrentRequest,
            phase: "timeout",
            waitingFor: "duration",
            statusText: "暂时读取不到视频时长。",
            durationSeconds: 0,
          });
          render();
          return;
        }
        const readiness = await getLongVideoBindReadinessForSubject(safeSubjectId, getActiveVideoElement(), {
          classificationTimeoutMs: LONG_VIDEO_BIND_WAIT_TIMEOUT_MS - elapsedMs,
        });
        if (seq !== longVideoBindWaitSeq) return;
        if (!isCurrent()) {
          clearLongVideoBindingPrompt({ render: true });
          return;
        }
        const promptMode = (state.longVideoBindingPrompt && state.longVideoBindingPrompt.mode) || seed.mode || "bind";
        if (readiness.action === "prompt") {
          showLongVideoBindingPrompt(safeSubjectId, routeContext, {
            phase: "prompt",
            mode: promptMode,
            isCurrentRequest,
            durationSeconds: readiness.durationSeconds,
            subjectName: state.longVideoBindingPrompt && state.longVideoBindingPrompt.subjectName,
          });
          return;
        }
        if (readiness.action === "auto") {
          clearLongVideoBindingPrompt();
          if (promptMode === "identify") {
            if (Number(state.subjectId) === safeSubjectId) maybeOfferLongVideoAutoIdentify();
            return;
          }
          applyLongVideoAutoAccept(safeSubjectId, routeContext, promptMode, isCurrentRequest).catch((error) => {
            if (isCurrent()) showError(error);
          });
          return;
        }
        if (readiness.action === "bind") {
          const wasIdentify = promptMode === "identify";
          clearLongVideoBindingPrompt();
          if (wasIdentify) {
            render();
            refreshLongVideoEpisodeGuess(getActiveVideoElement());
            return;
          }
          bindSubject(safeSubjectId, routeContext, isCurrentRequest).catch((error) => {
            if (isCurrent()) showError(error);
          });
          return;
        }
        if (Date.now() - startedAt >= LONG_VIDEO_BIND_WAIT_TIMEOUT_MS) {
          stopLongVideoBindingWaitLoop();
          state.longVideoBindingPrompt = buildLongVideoBindingPromptState(safeSubjectId, routeContext, {
            subjectName: state.longVideoBindingPrompt && state.longVideoBindingPrompt.subjectName,
            mode: promptMode,
            phase: "timeout",
            isCurrentRequest,
            waitingFor: readiness.waitingFor || "duration",
            statusText: "暂时读取不到视频时长。",
            durationSeconds: 0,
          });
          render();
          return;
        }
        const nextStatus = readiness.statusText || "正在读取视频时长…";
        const nextPartTitle = String(getCurrentVideoPartContext()?.title || "");
        const pending = state.longVideoBindingPrompt;
        if (pending && pending.phase === "waiting"
          && (pending.statusText !== nextStatus || pending.partTitle !== nextPartTitle)) {
          state.longVideoBindingPrompt = {
            ...pending,
            statusText: nextStatus,
            partTitle: nextPartTitle,
            waitingFor: readiness.waitingFor || "duration",
          };
          render();
        }
      } finally {
        pollInFlight = false;
      }
    };

    const reportPollError = (error) => {
      if (seq !== longVideoBindWaitSeq) return;
      if (isCurrent()) showError(error);
      else clearLongVideoBindingPrompt({ render: true });
    };
    longVideoBindWaitTimer = window.setInterval(() => poll().catch(reportPollError), LONG_VIDEO_BIND_WAIT_POLL_MS);
    const video = getActiveVideoElement();
    if (video) {
      const onMeta = () => {
        if (seq === longVideoBindWaitSeq) poll().catch(reportPollError);
      };
      video.addEventListener("loadedmetadata", onMeta, { once: true });
      video.addEventListener("durationchange", onMeta, { once: true });
    }
    poll().catch(reportPollError);
  }

  function retryLongVideoBindingWait() {
    const pending = state.longVideoBindingPrompt;
    if (pending?.saving) return;
    if (!pending && state.longVideoIdentifyDismissedKey && state.longVideoIdentifyDismissedKey === getLongVideoIdentifyDismissKey()) {
      state.longVideoIdentifyDismissedKey = "";
      checkAutoWatchProgress().catch(showError);
      render();
      return;
    }
    if (!pending || !pending.bindingContext) return;
    if (!isRouteContextCurrent(pending.bindingContext) || (pending.isCurrentRequest && !pending.isCurrentRequest())) {
      clearLongVideoBindingPrompt({ render: true });
      return;
    }
    beginLongVideoBindingWait(pending.subjectId, pending.bindingContext, {
      subjectName: pending.subjectName,
      mode: pending.mode,
      isCurrentRequest: pending.isCurrentRequest,
    });
  }

  async function resolveLongVideoBindingPrompt(enabled) {
    const pending = state.longVideoBindingPrompt;
    if (!pending || pending.saving) return;
    const isCurrentRequest = typeof pending.isCurrentRequest === "function" ? pending.isCurrentRequest : () => true;
    const isCurrent = () => isRouteContextCurrent(pending.bindingContext) && isCurrentRequest();
    if (!isCurrent()) {
      clearLongVideoBindingPrompt({ render: true });
      return;
    }
    stopLongVideoBindingWaitLoop();
    pending.saving = true;
    render();
    try {
      const saved = await setLongVideoEpisodeModeDecision(Boolean(enabled), () => state.longVideoBindingPrompt === pending && isCurrent(),
        { subjectId: Number(pending.subjectId), mode: pending.mode || "bind" });
      if (saved === false) {
        if (state.longVideoBindingPrompt === pending) clearLongVideoBindingPrompt({ render: true });
        return;
      }
    } catch (error) {
      if (state.longVideoBindingPrompt !== pending) return;
      if (!isCurrent()) {
        clearLongVideoBindingPrompt({ render: true });
        return;
      }
      pending.saving = false;
      render();
      throw error;
    }
    if (state.longVideoBindingPrompt !== pending) return;
    if (!isCurrent()) {
      clearLongVideoBindingPrompt({ render: true });
      return;
    }
    const subjectId = Number(pending.subjectId);
    const mode = pending.mode || "bind";
    state.longVideoIdentifyDismissedKey = "";
    if (mode === "identify") {
      state.longVideoBindingPrompt = null;
      if (Number(state.subjectId) !== subjectId) return;
      state.message = enabled ? "已启用长视频分集推测。" : "已按普通视频处理。";
      state.error = "";
      render();
      refreshLongVideoEpisodeGuess(getActiveVideoElement());
      checkAutoWatchProgress().catch(showError);
      return;
    }
    // The mode and the binding each acquire the shared lock. Keep the
    // decision current until the binding commits, fails or is cancelled.
    pending.phase = "binding";
    render();
    try {
      await bindSubject(subjectId, pending.bindingContext, isCurrentRequest);
    } catch (error) {
      if (isCurrent()) throw error;
    } finally {
      if (state.longVideoBindingPrompt === pending) clearLongVideoBindingPrompt({ render: true });
    }
  }
