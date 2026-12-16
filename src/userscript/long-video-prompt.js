  function capturePageContext() {
    return { pageKey: state.pageKey, routeSeq: routeRefreshSeq };
  }

  function maybeOfferLongVideoAutoIdentify(video = getActiveVideoElement()) {
    if (!state.subjectId) return false;
    if (!state.subject || !getNormalEpisodes().length) return false;
    classifyAnimeMovieSubject(state.subjectId).catch(() => {});
    if (state.longVideoBindingPrompt) return false;
    if (state.longVideoIdentifyDismissedKey === getLongVideoIdentifyDismissKey()) return false;
    if (isOfficialBangumiPage() || !/\/video\//i.test(location.pathname)) return false;
    const readiness = getLongVideoBindReadiness(video);
    if (readiness.action === "auto") {
      if (longVideoAutoAcceptInFlight) return false;
      longVideoAutoAcceptInFlight = true;
      applyLongVideoAutoAccept(state.subjectId, capturePageContext(), "identify")
        .catch(showError)
        .finally(() => { longVideoAutoAcceptInFlight = false; });
      return true;
    }
    if (readiness.action === "prompt") {
      showLongVideoBindingPrompt(state.subjectId, capturePageContext(), {
        phase: "prompt",
        mode: "identify",
        durationSeconds: readiness.durationSeconds,
        subjectName: state.subject ? displaySubjectName(state.subject) : "",
      });
      return true;
    }
    if (readiness.action === "wait") {
      beginLongVideoBindingWait(state.subjectId, capturePageContext(), {
        mode: "identify",
        subjectName: state.subject ? displaySubjectName(state.subject) : "",
      });
      return true;
    }
    return false;
  }
