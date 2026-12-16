import type {
  BgmRequestOptions, CollectionOperationContext, CollectionPatch, CollectionState,
} from "../types/collection";
import type {
  ActiveDeleteTask, ClaimableDeleteTask, DeleteBridgeError, DeleteBridgeNonce,
  DeleteBridgePatch, DeleteBridgeTab, DeleteBridgeTask,
} from "../types/deletion";
import type { Episode } from "../types/episodes";

type SubjectName = { id: number; name?: string; name_cn?: string };
type SyncHistory = Record<string, {
  subjectId: number | null;
  episodeId: number;
  episodeSort: number | null;
  subjectName: string;
  syncedAt: number;
}>;
type DeleteBridgeKey = "biligumi.deleteBridge";
type WatchedStatus = 0 | 2;

declare const DELETE_VERIFY_ATTEMPTS: number;
declare const DELETE_VERIFY_POLL_MS: number;
declare const DELETE_BRIDGE_PARAM: string;
declare const DELETE_BRIDGE_TTL_MS: number;
declare const PANEL_ID: string;
declare const STORAGE: { deleteBridge: DeleteBridgeKey; syncHistory: "biligumi.syncHistory" };
declare const state: Pick<CollectionState,
  "token" | "subjectId" | "busy" | "message" | "error" | "episodeCollections" | "collectionRefreshContext"
> & { subject: SubjectName | null; syncHistory: SyncHistory };
declare const GM_closeTab: (() => void) | undefined;
declare function GM_openInTab(
  url: string, options: { active: boolean; insert: boolean; setParent: boolean },
): DeleteBridgeTab | undefined;
declare function readJsonValue(key: DeleteBridgeKey, fallback: null): DeleteBridgeTask | null;
declare function readJsonValueFresh(
  key: DeleteBridgeKey, fallback: null,
): DeleteBridgeTask | null | Promise<DeleteBridgeTask | null>;
declare function writeJsonValueAsync(key: DeleteBridgeKey, task: DeleteBridgeTask): Promise<void>;
declare function writeJsonValue(key: "biligumi.syncHistory", history: SyncHistory): void;
declare function withBindingsLock<T>(work: () => Promise<T>): Promise<T>;
declare function getCollectionReadPath(subjectId: number, token: string): Promise<string>;
declare function bgmRequest(path: string, options: BgmRequestOptions & {
  auth: true; authToken: string; allow404: true;
}): Promise<CollectionPatch | null>;
declare function bgmRequest(path: `/v0/users/-/collections/${number}/episodes`, options: BgmRequestOptions & {
  auth: true; authToken: string; method: "PATCH"; expectNoContent: true;
  body: { episode_id: number[]; type: WatchedStatus };
}): Promise<unknown>;
declare function sleep(ms: number): Promise<void>;
declare function parseBangumiWebUsername(html: string): string;
declare function parseSubjectRemoveHash(html: string, subjectId: number): string;
declare function ensureToken(): void;
declare function ensureCollectionForEpisodeSync(): void;
declare function captureCollectionOperationContext(): CollectionOperationContext;
declare function isCollectionOperationContextCurrent(context: CollectionOperationContext): boolean;
declare function getNormalEpisodes(): Episode[];
declare function getEpisodeCollectionType(episodeId: number): number;
declare function render(): void;
declare function setBusy(message: string): void;
declare function loadSubjectBundle(): Promise<void>;
declare function showError(error: unknown): void;
declare function displaySubjectName(subject: SubjectName): string;

  // @platform request-bangumi-first-party-delete.js

  async function confirmCollectionDeletedViaApi(subjectId: number, tokenSnapshot = state.token || "", expectedUsername = ""): Promise<void> {
    if (!(await tryConfirmCollectionDeletedViaApi(subjectId, tokenSnapshot, expectedUsername))) {
      throw new Error("Bangumi 收藏删除未确认成功（接口仍可查询到收藏），请稍后刷新后重试。");
    }
  }

  async function tryConfirmCollectionDeletedViaApi(subjectId: number, tokenSnapshot = state.token || "", expectedUsername = ""): Promise<boolean> {
    const path = expectedUsername
      ? `/v0/users/${encodeURIComponent(expectedUsername)}/collections/${subjectId}`
      : await getCollectionReadPath(subjectId, tokenSnapshot);
    if (!path) return false;
    for (let attempt = 0; attempt < DELETE_VERIFY_ATTEMPTS; attempt += 1) {
      try {
        const collection = await bgmRequest(path, { auth: true, authToken: tokenSnapshot, allow404: true });
        if (collection == null) return true;
      } catch (_error) {
        // Transient API/network errors: keep polling; do not treat as deleted.
      }
      if (attempt + 1 < DELETE_VERIFY_ATTEMPTS) await sleep(DELETE_VERIFY_POLL_MS);
    }
    return false;
  }

  function bringDeleteBridgeToForeground(bridgeTab: DeleteBridgeTab | undefined, bridgeUrl: string): DeleteBridgeTab | undefined {
    if (bridgeTab && typeof bridgeTab.focus === "function") {
      bridgeTab.focus();
      return bridgeTab;
    }
    if (bridgeTab && typeof bridgeTab.closed === "boolean" && !bridgeTab.closed) {
      // Tab is still open (likely mid-login) but we cannot focus it programmatically.
      // Do NOT close it — that would discard an in-progress login form. Let the
      // user switch to it manually; the parent panel message directs them there.
      return bridgeTab;
    }
    return GM_openInTab(bridgeUrl, { active: true, insert: true, setParent: true });
  }

  function isActiveDeleteBridgeTask(task: DeleteBridgeTask | null): task is ActiveDeleteTask {
    if (!task || typeof task !== "object") return false;
    if (!Number.isFinite(Number(task.createdAt))) return false;
    if (Date.now() - Number(task.createdAt) > DELETE_BRIDGE_TTL_MS) return false;
    return ["pending", "awaiting-login", "processing"].includes(String(task.status || ""));
  }

  function createDeleteBridgeNonce(): DeleteBridgeNonce {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("") as DeleteBridgeNonce;
  }

  // @platform clear-delete-bridge-task.js

  function getDeleteBridgeErrorMessage(task: DeleteBridgeError, expectedUsername: string): string {
    switch (String(task && task.errorCode || "")) {
      case "account-mismatch":
        return `Bangumi 网页登录账号（${String(task.actualUsername || "未知")}）和 Access Token 账号（${String(expectedUsername || "未知")}）不一致，已停止删除。`;
      case "remove-token-missing":
        return "无法从 Bangumi 页面读取删除令牌，请确认这个条目仍在网页端收藏中。";
      case "task-expired":
        return "Bangumi 登录或删除任务已经过期，请重新点击删除。";
      case "task-invalid":
        return "Bangumi 删除任务无效或已被其他页面处理，请重试。";
      case "remove-request-failed":
        return "Bangumi 网页端删除请求失败，请稍后重试。";
      default:
        return "Bangumi 第一方页面未能完成删除，请在打开的页面中确认登录状态后重试。";
    }
  }

  async function runBangumiDeleteBridgePage(): Promise<void> {
    const match = location.pathname.match(/^\/subject\/(\d+)\/?$/);
    const nonce = new URLSearchParams(location.search).get(DELETE_BRIDGE_PARAM) || "";
    if (!match || !/^[a-f0-9]{32}$/.test(nonce)) return;

    const subjectId = Number(match[1]);
    const task = readJsonValue(STORAGE.deleteBridge, null);
    if (!isValidDeleteBridgeTask(task, nonce, subjectId)) {
      if (task && task.nonce === nonce && task.status === "success") {
        closeBangumiDeleteBridgeTab();
        return;
      }
      // If the nonce matches but the task is invalid (wrong subject, unexpected
      // status, etc.), signal an error so the parent fails fast instead of
      // waiting until the TTL. Leave "processing"/"success" tasks untouched —
      // another bridge tab is handling or has already completed them.
      if (task && task.nonce === nonce && !["processing", "success"].includes(String(task.status))) {
        await updateDeleteBridgeTask(task, { status: "error", errorCode: "task-invalid", completedAt: Date.now() });
      }
      return;
    }
    if (Date.now() - Number(task.createdAt) > DELETE_BRIDGE_TTL_MS) {
      await updateDeleteBridgeTask(task, { status: "error", errorCode: "task-expired", completedAt: Date.now() });
      return;
    }

    const pageHtml = document.documentElement.outerHTML;
    const webUsername = parseBangumiWebUsername(pageHtml);
    if (!webUsername) {
      if (!await updateDeleteBridgeTask(task, { status: "awaiting-login", loginRequestedAt: Date.now() })) return;
      // Pass the full subject URL (with the bridge nonce) as the return target so
      // Bangumi redirects back here after login even if the Referer header is stripped.
      const returnUrl = `${location.pathname}${location.search}`;
      location.assign(`/login?referer=${encodeURIComponent(returnUrl)}`);
      return;
    }
    if (webUsername !== String(task.expectedUsername || "")) {
      await updateDeleteBridgeTask(task, {
        status: "error",
        errorCode: "account-mismatch",
        actualUsername: webUsername,
        completedAt: Date.now(),
      });
      return;
    }

    const gh = parseSubjectRemoveHash(pageHtml, subjectId);
    if (!gh) {
      await updateDeleteBridgeTask(task, { status: "error", errorCode: "remove-token-missing", completedAt: Date.now() });
      return;
    }

    if (!await updateDeleteBridgeTask(task, { status: "processing", processingAt: Date.now() })) return;
    let response: Response;
    try {
      response = await fetch(`/subject/${subjectId}/remove?gh=${encodeURIComponent(gh)}`, {
        method: "GET",
        credentials: "same-origin",
        redirect: "follow",
        cache: "no-store",
      });
    } catch (_) {
      await updateDeleteBridgeTask(task, { status: "error", errorCode: "remove-request-failed", completedAt: Date.now() });
      return;
    }
    if (!response.ok) {
      await updateDeleteBridgeTask(task, { status: "error", errorCode: "remove-request-failed", completedAt: Date.now() });
      return;
    }
    const responseHtml = await response.text();
    // Bridge-side HTML checks are fail-fast only (still-present remove token /
    // lost session). They are NOT positive proof of deletion — soft-fail pages
    // can also lack the remove link. The parent confirms via Token API 404.
    if (
      parseBangumiWebUsername(responseHtml) !== webUsername
      || parseSubjectRemoveHash(responseHtml, subjectId)
    ) {
      await updateDeleteBridgeTask(task, { status: "error", errorCode: "remove-request-failed", completedAt: Date.now() });
      return;
    }

    await updateDeleteBridgeTask(task, { status: "success", completedAt: Date.now() });
    window.setTimeout(closeBangumiDeleteBridgeTab, 250);
  }

  function isValidDeleteBridgeTask(task: DeleteBridgeTask | null, nonce: string, subjectId: number): task is ClaimableDeleteTask {
    return Boolean(
      task
      && task.version === 1
      && task.nonce === nonce
      && Number(task.subjectId) === Number(subjectId)
      && typeof task.expectedUsername === "string"
      && task.expectedUsername
      && ["pending", "awaiting-login"].includes(String(task.status || ""))
    );
  }

  async function updateDeleteBridgeTask(task: DeleteBridgeTask, patch: DeleteBridgePatch): Promise<boolean> {
    // Serialize claims from multiple bgm.tv pages. The opener runs on a
    // different origin, so also verify the saved nonce before each transition.
    return withBindingsLock(async () => {
      const current = await readJsonValueFresh(STORAGE.deleteBridge, null);
      if (!current || current.nonce !== task.nonce) return false;
      if (["processing", "awaiting-login"].includes(patch.status)
        && !isValidDeleteBridgeTask(current, task.nonce, task.subjectId)) return false;
      // Flush before navigation or close so the opener sees the result.
      await writeJsonValueAsync(STORAGE.deleteBridge, { ...current, ...patch });
      return true;
    });
  }

  async function failBangumiDeleteBridgeFromPage(errorCode: "bridge-failed"): Promise<void> {
    const nonce = new URLSearchParams(location.search).get(DELETE_BRIDGE_PARAM) || "";
    const task = readJsonValue(STORAGE.deleteBridge, null);
    if (!task || task.nonce !== nonce || !isActiveDeleteBridgeTask(task)) return;
    await updateDeleteBridgeTask(task, { status: "error", errorCode, completedAt: Date.now() });
  }

  function closeBangumiDeleteBridgeTab(): void {
    try {
      if (typeof GM_closeTab === "function") {
        GM_closeTab();
        return;
      }
    } catch (_) {
      // Fall through to the standard window API.
    }
    window.close();
  }

  async function saveProgressFromInput(): Promise<void> {
    ensureToken();
    ensureCollectionForEpisodeSync();
    const context = captureCollectionOperationContext();
    const input = document.querySelector<HTMLInputElement>(`#${PANEL_ID} [data-role='progress']`);
    const episodes = getNormalEpisodes();
    const value = String(input?.value ?? "").trim();
    const count = Number(value);
    if (!value || input?.validity?.valid === false || !Number.isInteger(count) || count < 0 || count > episodes.length) {
      state.error = "请输入 0 到 " + episodes.length + " 之间的整数。输入 0 会重置观看进度。";
      render();
      return;
    }
    const wantedDone = new Set(episodes.slice(0, count).map((ep) => Number(ep.id)));
    const toDone: number[] = [];
    const toUndone: number[] = [];

    for (const ep of episodes) {
      const episodeId = Number(ep.id);
      const isDone = getEpisodeCollectionType(episodeId) === 2;
      if (wantedDone.has(episodeId) && !isDone) toDone.push(episodeId);
      if (!wantedDone.has(episodeId) && isDone) toUndone.push(episodeId);
    }

    if (!toDone.length && !toUndone.length) {
      state.message = `章节进度已经是 ${count}/${episodes.length}。`;
      state.error = "";
      render();
      return;
    }

    setBusy("正在同步章节进度...");
    if (toDone.length && !(await patchEpisodes(toDone, 2, "正在标记已看章节...", false, context))) return;
    if (toUndone.length && !(await patchEpisodes(toUndone, 0, "正在取消多余章节...", false, context))) return;
    if (!isCollectionOperationContextCurrent(context)) return;
    applyLocalEpisodeProgress(wantedDone);
    state.busy = false;
    state.message = `章节进度已提交为 ${count}/${episodes.length}。`;
    state.error = "";
    render();
    window.setTimeout(() => {
      if (isCollectionOperationContextCurrent(context)) loadSubjectBundle().catch(showError);
    }, 900);
  }

  async function toggleEpisode(episodeId: number, isDone: boolean): Promise<void> {
    ensureToken();
    ensureCollectionForEpisodeSync();
    await patchEpisodes([episodeId], isDone ? 0 : 2, isDone ? "正在取消章节标记..." : "正在标记章节看过...");
  }

  async function patchEpisodes(episodeIds: number[], type: WatchedStatus, message: string, reload = true, context = captureCollectionOperationContext()): Promise<boolean> {
    if (!isCollectionOperationContextCurrent(context)) return false;
    if (!state.subjectId) throw new Error("请先绑定 Bangumi 条目");
    ensureCollectionForEpisodeSync();
    if (!episodeIds.length) {
      if (reload) await loadSubjectBundle();
      return isCollectionOperationContextCurrent(context);
    }
    state.collectionRefreshContext = context;
    if (message) setBusy(message);
    try {
      await bgmRequest(`/v0/users/-/collections/${context.subjectId}/episodes`, {
        method: "PATCH",
        auth: true,
        authToken: context.token,
        body: { episode_id: episodeIds, type },
        expectNoContent: true,
      });
    } catch (error) {
      if (!isCollectionOperationContextCurrent(context)) return false;
      throw error;
    }
    if (!isCollectionOperationContextCurrent(context)) return false;
    if (type === 2) recordEpisodeSync(episodeIds);
    if (reload) await loadSubjectBundle();
    return isCollectionOperationContextCurrent(context);
  }

  function recordEpisodeSync(episodeIds: number[]): void {
    const byId = new Map(getNormalEpisodes().map((ep) => [Number(ep.id), ep]));
    const now = Date.now();
    let changed = false;
    for (const episodeId of episodeIds) {
      const ep = byId.get(Number(episodeId));
      if (!ep) continue;
      const sort = Number(ep.sort);
      const key = `${state.subjectId}_${Number.isFinite(sort) ? sort : episodeId}`;
      state.syncHistory[key] = {
        subjectId: state.subjectId,
        episodeId: Number(episodeId),
        episodeSort: Number.isFinite(sort) ? sort : null,
        subjectName: state.subject ? displaySubjectName(state.subject) : "",
        syncedAt: now,
      };
      changed = true;
    }
    if (changed) {
      pruneSyncHistory();
      writeJsonValue(STORAGE.syncHistory, state.syncHistory);
    }
  }

  function pruneSyncHistory(): void {
    const entries = Object.entries(state.syncHistory || {})
      .sort((a, b) => Number(b[1] && b[1].syncedAt || 0) - Number(a[1] && a[1].syncedAt || 0));
    state.syncHistory = Object.fromEntries(entries.slice(0, 300));
  }

  function applyLocalEpisodeProgress(wantedDone: ReadonlySet<number>): void {
    const byId = new Map(state.episodeCollections.map((entry) => [Number(entry.episode && entry.episode.id), entry]));
    for (const ep of getNormalEpisodes()) {
      const episodeId = Number(ep.id);
      const nextType = wantedDone.has(episodeId) ? 2 : 0;
      const existing = byId.get(episodeId);
      if (existing) {
        existing.type = nextType;
      } else {
        state.episodeCollections.push({ episode: ep, type: nextType, updated_at: 0 });
      }
    }
    render();
  }
