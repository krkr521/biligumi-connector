  function maybeOfferLongVideoAutoIdentify(video = getActiveVideoElement()) {
    const prompt = state.longVideoBindingPrompt;
    if (prompt) {
      if (!isRouteContextCurrent(prompt.bindingContext) || !prompt.isCurrentRequest()) {
        clearLongVideoBindingPrompt({ render: true });
      } else if (prompt.mode === "identify" && !prompt.saving) {
        // A replacement player or newly loaded movie metadata can invalidate
        // the question. Keep pending manual bindings and explicit saves intact.
        const { reason } = getLongVideoBindReadiness(video);
        if (reason === "short_duration" || reason === "anime_movie" || reason === "recognized_video" || reason === "decision_known") {
          clearLongVideoBindingPrompt({ render: true });
          return false;
        }
        // If AI was switched off, restore the normal local default. Do
        // not retry a failed storage write or interrupt a manual binding.
        if (reason === "auto_identify" && prompt.aiUnavailable) {
          clearLongVideoBindingPrompt({ render: true });
        }
      }
      return true;
    }
    if (!state.subjectId || state.unconfirmedVideoTitle) return false;
    if (!state.subject || !getNormalEpisodes().length) return false;
    const part = getCurrentVideoPartContext();
    // A delayed part title may require its own decision instead of the
    // archive-wide one. Keep polling without starting a prompt or a save.
    if (part && part.partCount > 1 && !part.title) return false;
    const key = getLongVideoIdentifyDismissKey(part);
    const pending = longVideoAutoAcceptInFlight;
    if (pending && pending.key === key && pending.account === state.accountVersion && isRouteContextCurrent(pending.route)
      && getLongVideoEpisodeModeDecision() === null) return true;
    classifyAnimeMovieSubject(state.subjectId).catch(() => {});
    if (isOfficialBangumiPage() || !/\/video\//i.test(location.pathname)) return false;
    const readiness = getLongVideoBindReadiness(video);
    // A stored choice wins immediately. A pending recommendation only
    // defers a new automatic decision, never a confirmation the user owns.
    if ((readiness.action === "prompt" || readiness.action === "auto")
      && state.aiTitles?.longVideoPending?.(state.subjectId)) return true;
    if (state.busy && readiness.action !== "bind") return true;
    // Cancelling a wait suppresses repeated spinners while metadata is
    // unavailable. Once it arrives, resume the normal decision for this part.
    if (state.longVideoIdentifyDismissedKey === key) {
      if (readiness.action === "wait") return true;
      state.longVideoIdentifyDismissedKey = "";
      if (readiness.action === "bind") render();
    }
    if (readiness.action === "auto") {
      // The key includes the part and subject. A stale route may finish after
      // the new one starts, but cannot release its guard or refresh its player.
      const request = { key, route: captureRouteContext(), account: state.accountVersion };
      longVideoAutoAcceptInFlight = request;
      const samePart = captureVideoPartBindingGuard(Number(state.subjectId));
      const isCurrent = () => longVideoAutoAcceptInFlight === request && request.account === state.accountVersion
        && getLongVideoIdentifyDismissKey() === key
        && isRouteContextCurrent(request.route) && samePart();
      applyLongVideoAutoAccept(state.subjectId, request.route, "identify", isCurrent)
        .catch((error) => {
          if (!isCurrent() || state.longVideoBindingPrompt) return;
          // A failed automatic decision requires an explicit retry. Do not
          // retry on every timeupdate or clear another operation's busy state.
          state.longVideoBindingPrompt = buildLongVideoBindingPromptState(state.subjectId, request.route, {
            phase: "prompt", mode: "identify", durationSeconds: readiness.durationSeconds,
          });
          if (!state.busy) state.error = error?.message || String(error);
          render();
        })
        .finally(() => {
          if (longVideoAutoAcceptInFlight === request) longVideoAutoAcceptInFlight = false;
        });
      return true;
    }
    if (readiness.action === "prompt") {
      showLongVideoBindingPrompt(state.subjectId, captureRouteContext(), {
        phase: "prompt",
        mode: "identify",
        durationSeconds: readiness.durationSeconds,
        subjectName: state.subject ? displaySubjectName(state.subject) : "",
      });
      return true;
    }
    if (readiness.action === "wait") {
      beginLongVideoBindingWait(state.subjectId, captureRouteContext(), {
        mode: "identify",
        subjectName: state.subject ? displaySubjectName(state.subject) : "",
      });
      return true;
    }
    return false;
  }
