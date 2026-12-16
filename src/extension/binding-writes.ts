import type { RelayScope } from "../types/collection";
import type { InferenceSubject } from "../types/inference";
import type {
  BindingMode, BindingPrompt, BindingRequestState, IsCurrentRequest, RouteContext,
} from "../types/storage";

export type {
  bindSubjectFromDirectInput, requestBindSubject, applyLongVideoAutoAccept,
};

declare const state: BindingRequestState;
declare const captureRouteContext: typeof import("./binding-store").captureRouteContext;
declare const isRouteContextCurrent: typeof import("./binding-store").isRouteContextCurrent;
declare const ensureRouteContext: typeof import("./binding-store").ensureRouteContext;
declare let subjectBindRequestSeq: number;
declare let subjectSearchSeq: number;
declare const LONG_VIDEO_BIND_WAIT_TIMEOUT_MS: number;
declare function setBusy(message: string): void;
declare function render(): void;
declare const bgmRequest: typeof import("../shared/relay").bgmRequest;
declare const rememberBindingSubject: typeof import("../shared/video-page").rememberBindingSubject;
declare const displaySubjectName: typeof import("../shared/episodes").displaySubjectName;
declare const getLongVideoBindReadinessForSubject: typeof import("../shared/long-video").getLongVideoBindReadinessForSubject;
declare const setLongVideoEpisodeModeDecision: typeof import("../shared/long-video").setLongVideoEpisodeModeDecision;
declare const getActiveVideoElement: typeof import("../shared/auto-watch").getActiveVideoElement;
declare const refreshLongVideoEpisodeGuess: typeof import("../shared/timeline").refreshLongVideoEpisodeGuess;
declare const checkAutoWatchProgress: typeof import("../shared/auto-watch").checkAutoWatchProgress;
declare const showError: typeof import("../shared/relay").showError;
declare function showLongVideoBindingPrompt(subjectId: number, context: RouteContext, options: BindingPrompt): void;
declare function beginLongVideoBindingWait(subjectId: number, context: RouteContext, options: { isCurrentRequest: IsCurrentRequest }): void;
declare function bindSubject(subjectId: number, context: RouteContext, isCurrentRequest: IsCurrentRequest): Promise<void>;

  async function bindSubjectFromDirectInput(subjectId: number, isCurrentRequest: IsCurrentRequest = () => true, relayScope: RelayScope | null = null): Promise<void> {
    const routeContext = captureRouteContext();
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
    await rememberBindingSubject(subject);
    if (!isRouteContextCurrent(routeContext) || !isCurrentRequest()) return;
    state.searchResults = [subject];
    state.message = `已读取 Bangumi 条目，正在准备绑定：${displaySubjectName(subject)}`;
    state.error = "";
    await requestBindSubject(subjectId, routeContext, isCurrentRequest);
  }

  async function requestBindSubject(subjectId: number, routeContext = captureRouteContext(), isCurrentRequest: IsCurrentRequest = () => true): Promise<void> {
    const callerIsCurrent = isCurrentRequest;
    const bindRequestSeq = ++subjectBindRequestSeq;
    const searchSeq = subjectSearchSeq;
    const tokenSnapshot = state.token;
    isCurrentRequest = () => callerIsCurrent() && bindRequestSeq === subjectBindRequestSeq
      && searchSeq === subjectSearchSeq && tokenSnapshot === state.token;
    const reportError = (error: unknown): void => {
      if (isRouteContextCurrent(routeContext) && isCurrentRequest()) throw error;
    };
    const safeSubjectId = Number(subjectId);
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0 || !isRouteContextCurrent(routeContext) || !isCurrentRequest()) return;
    const readiness = await getLongVideoBindReadinessForSubject(safeSubjectId, getActiveVideoElement(), {
      classificationTimeoutMs: LONG_VIDEO_BIND_WAIT_TIMEOUT_MS,
    }).catch(reportError);
    if (!isRouteContextCurrent(routeContext) || !isCurrentRequest()) return;
    if (!readiness) return;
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

  async function applyLongVideoAutoAccept(subjectId: number, routeContext: RouteContext, mode: BindingMode = "bind", isCurrentRequest: IsCurrentRequest = () => true): Promise<void> {
    const isCurrent = () => isRouteContextCurrent(routeContext) && isCurrentRequest()
      && (mode !== "identify" || Number(state.subjectId) === Number(subjectId));
    const reportError = (error: unknown): void => {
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
