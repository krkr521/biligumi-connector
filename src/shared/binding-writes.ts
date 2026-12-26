import type { RelayScope } from "../types/collection";
import type { InferenceSubject } from "../types/inference";
import type { BindingMode, BindingRequestState, IsCurrentRequest, RouteContext } from "../types/storage";

export type {
  bindSubjectFromDirectInput, requestBindSubject, applyLongVideoAutoAccept,
};

declare const state: BindingRequestState & { busy: boolean };
declare const captureRouteContext: typeof import("./binding-store").captureRouteContext;
declare const isRouteContextCurrent: typeof import("./binding-store").isRouteContextCurrent;
declare const ensureRouteContext: typeof import("./binding-store").ensureRouteContext;
declare const bgmRequest: typeof import("./relay").bgmRequest;
declare const rememberBindingSubject: typeof import("./video-page").rememberBindingSubject;
declare const displaySubjectName: typeof import("./episodes").displaySubjectName;
declare const getLongVideoBindReadiness: typeof import("./long-video").getLongVideoBindReadiness;
declare const getLongVideoBindReadinessForSubject: typeof import("./long-video").getLongVideoBindReadinessForSubject;
declare const setLongVideoEpisodeModeDecision: typeof import("./long-video").setLongVideoEpisodeModeDecision;
declare const getActiveVideoElement: typeof import("./auto-watch").getActiveVideoElement;
declare const getCurrentVideoPartContext: typeof import("./parts").getCurrentVideoPartContext;
declare const isVideoCollectionSelectionAheadOfRoute: typeof import("./episode-recognition").isVideoCollectionSelectionAheadOfRoute;
declare const refreshLongVideoEpisodeGuess: typeof import("./timeline").refreshLongVideoEpisodeGuess;
declare const checkAutoWatchProgress: typeof import("./auto-watch").checkAutoWatchProgress;
declare const showError: typeof import("./relay").showError;

  function captureVideoPartBindingGuard(identifySubjectId?: number): IsCurrentRequest {
    const part = getCurrentVideoPartContext();
    const accountVersion = state.accountVersion;
    const bvid = part?.bvid;
    const partNo = part?.partNo;
    let title = part?.title;
    const matches = () => {
      // Keep saved video preferences across accounts, but retire an open
      // identification prompt or queued choice with its original session.
      if (identifySubjectId != null && (state.accountVersion !== accountVersion
        || Number(state.subjectId) !== identifySubjectId)) return false;
      if (!bvid) return true;
      if (isVideoCollectionSelectionAheadOfRoute()) return false;
      const live = getCurrentVideoPartContext();
      if (!live || live.bvid !== bvid || live.partNo !== partNo) return false;
      // An initially blank title may load while we wait for metadata. Once
      // known, do not transfer the choice to a replacement in the same slot.
      title ||= live.title;
      return title === live.title;
    };
    let current = true;
    return () => {
      if (current) current = matches();
      return current;
    };
  }

  async function bindSubjectFromDirectInput(subjectId: number, isCurrentRequest: IsCurrentRequest = () => true, relayScope: RelayScope | null = null): Promise<void> {
    const routeContext = captureRouteContext();
    const samePart = captureVideoPartBindingGuard();
    const ensurePart = () => {
      if (!samePart()) throw new Error("当前分P已变化，请重新确认绑定。");
    };
    setBusy(`正在读取 Bangumi 条目 ${subjectId}...`);
    let subject: InferenceSubject;
    try {
      subject = await bgmRequest(`/v0/subjects/${subjectId}`, { relayMode: "search", relayKeyword: String(subjectId), relayScope }) as InferenceSubject;
    } catch (error) {
      if (!isRouteContextCurrent(routeContext) || !isCurrentRequest()) return;
      throw error;
    }
    if (!isCurrentRequest()) return;
    ensureRouteContext(routeContext, "页面已切换，已取消绑定；请在当前页面重新操作。");
    ensurePart();
    if (subject?.id !== subjectId) throw new Error("Bangumi 条目 ID 异常，已取消绑定。");
    await rememberBindingSubject(subject, () => isRouteContextCurrent(routeContext) && isCurrentRequest() && samePart());
    if (!isRouteContextCurrent(routeContext) || !isCurrentRequest()) return;
    ensurePart();
    state.searchResults = [subject];
    state.message = `已读取 Bangumi 条目，正在准备绑定：${displaySubjectName(subject)}`;
    state.error = "";
    await requestBindSubject(subjectId, routeContext, isCurrentRequest, samePart);
    if (isRouteContextCurrent(routeContext) && isCurrentRequest()) ensurePart();
  }

  async function requestBindSubject(
    subjectId: number, routeContext = captureRouteContext(), isCurrentRequest: IsCurrentRequest = () => true,
    samePart = captureVideoPartBindingGuard(),
  ): Promise<void> {
    const callerIsCurrent = isCurrentRequest;
    const bindRequestSeq = ++subjectBindRequestSeq;
    const searchSeq = subjectSearchSeq;
    const tokenSnapshot = state.token;
    const accountVersion = state.accountVersion;
    isCurrentRequest = () => callerIsCurrent() && bindRequestSeq === subjectBindRequestSeq
      && searchSeq === subjectSearchSeq && tokenSnapshot === state.token
      && accountVersion === state.accountVersion && samePart();
    const reportError = (error: unknown): void => {
      if (isRouteContextCurrent(routeContext) && isCurrentRequest()) throw error;
    };
    const safeSubjectId = Number(subjectId);
    if (!Number.isSafeInteger(safeSubjectId) || safeSubjectId <= 0 || !isRouteContextCurrent(routeContext) || !isCurrentRequest()) return;
    let readiness = await getLongVideoBindReadinessForSubject(safeSubjectId, getActiveVideoElement(), {
      classificationTimeoutMs: LONG_VIDEO_BIND_WAIT_TIMEOUT_MS,
    }).catch(reportError);
    if (!isRouteContextCurrent(routeContext) || !isCurrentRequest()) return;
    if (!readiness) return;
    if (readiness.action === "auto") {
      const saved = await setLongVideoEpisodeModeDecision(true,
        () => isRouteContextCurrent(routeContext) && isCurrentRequest(),
        { subjectId: safeSubjectId, mode: "bind", automatic: true }).catch(reportError);
      if (!isRouteContextCurrent(routeContext) || !isCurrentRequest()) return;
      if (saved === false) readiness = getLongVideoBindReadiness(getActiveVideoElement(), safeSubjectId);
    }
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
    await bindSubject(safeSubjectId, routeContext, isCurrentRequest).catch(reportError);
  }

  async function applyLongVideoAutoAccept(subjectId: number, routeContext: RouteContext, mode: BindingMode = "bind", isCurrentRequest: IsCurrentRequest = captureVideoPartBindingGuard()): Promise<void> {
    const isCurrent = () => isRouteContextCurrent(routeContext) && isCurrentRequest()
      && (mode !== "identify" || Number(state.subjectId) === Number(subjectId));
    const reportError = (error: unknown): void => {
      if (isCurrent()) throw error;
    };
    if (!isCurrent()) return;
    const saved = await setLongVideoEpisodeModeDecision(true, isCurrent, { subjectId, mode, automatic: true }).catch(reportError);
    if (!isCurrent()) return;
    if (saved === false) {
      if (mode === "identify") return;
      const readiness = getLongVideoBindReadiness(getActiveVideoElement(), subjectId);
      if (readiness.action === "prompt" || readiness.action === "wait") {
        beginLongVideoBindingWait(subjectId, routeContext, { isCurrentRequest });
        return;
      }
    }
    if (mode === "identify") {
      if (Number(state.subjectId) !== Number(subjectId)) return;
      if (!state.busy) {
        state.message = "已自动识别为多集长视频。";
        state.error = "";
      }
      render();
      refreshLongVideoEpisodeGuess(getActiveVideoElement());
      checkAutoWatchProgress().catch(showError);
      return;
    }
    if (!isRouteContextCurrent(routeContext)) return;
    await bindSubject(Number(subjectId), routeContext, isCurrentRequest).catch(reportError);
  }
