import type { Platform } from "../types/platform";
import type { BgmApiError, CollectionOperationContext, CollectionState, ManualProgressQueue } from "../types/collection";
import type {
  ClaimableDeleteTask, DeleteBridgeError, DeleteBridgeNonce,
  DeleteBridgePatch, DeleteBridgeTab, DeleteBridgeTask,
} from "../types/deletion";

export type {
  SyncHistory,
  patchEpisodes,
};

type SubjectName = { id: number; name?: string; name_cn?: string };
type SyncHistory = Record<string, {
  subjectId: number | null;
  episodeId: number;
  episodeSort: number | null;
  subjectName: string;
  syncedAt: number;
}>;
type WatchedStatus = 0 | 2;

declare const state: Pick<CollectionState,
  "token" | "subjectId" | "busy" | "busyOwner" | "message" | "error" | "episodeCollections" | "collectionEditContext" | "collectionRefreshContext" | "manualProgressWrites"
> & { subject: SubjectName | null; syncHistory: SyncHistory };
declare const GM_closeTab: (() => void) | undefined;
declare function GM_openInTab(
  url: string, options: { active: boolean; insert: boolean; setParent: boolean },
): DeleteBridgeTab | undefined;
declare const readJsonValue: typeof import("./episodes").readJsonValue;
declare const readJsonValueFresh: Platform["readJsonValueFresh"];
declare const writeJsonValueAsync: Platform["writeJsonValueAsync"];
declare const writeJsonValue: typeof import("./episodes").writeJsonValue;
declare const withBindingsLock: Platform["withBindingsLock"];
declare const getCollectionReadPath: typeof import("./collection").getCollectionReadPath;
declare const createBgmApiRelayScope: typeof import("./relay").createBgmApiRelayScope;
declare const isBgmApiRelayScopeActive: typeof import("./relay").isBgmApiRelayScopeActive;
declare const finishBgmApiRelayScope: typeof import("./relay").finishBgmApiRelayScope;
declare const bgmRequest: typeof import("./relay").bgmRequest;
declare const bgmRequestPagedData: typeof import("./api").bgmRequestPagedData;
declare const getCollectionWriteState: typeof import("./api").getCollectionWriteState;

declare const sleep: typeof import("./episodes").sleep;
declare const parseBangumiWebUsername: typeof import("./api").parseBangumiWebUsername;
declare const parseSubjectRemoveHash: typeof import("./api").parseSubjectRemoveHash;
declare const ensureCollectionForEpisodeSync: typeof import("./episodes").ensureCollectionForEpisodeSync;
declare const captureCollectionOperationContext: Platform["captureCollectionOperationContext"];
declare const isCollectionOperationContextCurrent: Platform["isCollectionOperationContextCurrent"];
declare const handleCollectionOperationFailure: typeof import("./collection").handleCollectionOperationFailure;
declare const getNormalEpisodes: typeof import("./episodes").getNormalEpisodes;
declare const getEpisodeCollectionType: typeof import("./episodes").getEpisodeCollectionType;
declare const applySingleEpisodeProgress: typeof import("./skip-controls").applySingleEpisodeProgress;
declare const loadSubjectBundle: Platform["loadSubjectBundle"];
declare const showError: typeof import("./relay").showError;
declare const displaySubjectName: typeof import("./episodes").displaySubjectName;

  // @shared request-bangumi-first-party-delete.js

  async function confirmCollectionDeletedViaApi(subjectId: number, tokenSnapshot = state.token || "", expectedUsername = ""): Promise<void> {
    if (!(await tryConfirmCollectionDeletedViaApi(subjectId, tokenSnapshot, expectedUsername))) {
      throw new Error("无法确认 Bangumi 收藏是否已删除，请稍后刷新并核对收藏状态。");
    }
  }

  async function tryConfirmCollectionDeletedViaApi(subjectId: number, tokenSnapshot = state.token || "", expectedUsername = ""): Promise<boolean> {
    const relayScope = createBgmApiRelayScope();
    try {
      const path = expectedUsername
        ? `/v0/users/${encodeURIComponent(expectedUsername)}/collections/${subjectId}`
        : await getCollectionReadPath(subjectId, tokenSnapshot, relayScope);
      if (!path) return false;
      for (let attempt = 0; attempt < DELETE_VERIFY_ATTEMPTS; attempt += 1) {
        try {
          const collection = await bgmRequest(path, { auth: true, authToken: tokenSnapshot, allow404: true, dedup: false, relayScope });
          // Only the adapter's explicit 404 sentinel confirms deletion.
          if (collection === null) return true;
        } catch (_error) {
          if (!isBgmApiRelayScopeActive(relayScope)) return false;
        }
        if (attempt + 1 < DELETE_VERIFY_ATTEMPTS) await sleep(DELETE_VERIFY_POLL_MS);
      }
      return false;
    } finally {
      finishBgmApiRelayScope(relayScope);
    }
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

  function isActiveDeleteBridgeTask(task: DeleteBridgeTask | null): boolean {
    if (!task || typeof task !== "object") return false;
    const age = Date.now() - task.createdAt;
    if (!Number.isSafeInteger(task.createdAt) || age < 0 || age > DELETE_BRIDGE_TTL_MS) return false;
    return task.status === "pending" || task.status === "awaiting-login" || task.status === "processing";
  }

  function createDeleteBridgeNonce(): DeleteBridgeNonce {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("") as DeleteBridgeNonce;
  }

  // @shared clear-delete-bridge-task.js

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
    const task = readJsonValue(STORAGE.deleteBridge, null) as DeleteBridgeTask | null;
    if (!isValidDeleteBridgeTask(task, nonce, subjectId)) {
      if (task && task.nonce === nonce && task.status === "success") {
        closeBangumiDeleteBridgeTab();
        return;
      }
      // A refresh must preserve an existing result, including a specific error.
      // Only an unclaimed invalid task may be marked as invalid.
      if (task && task.nonce === nonce && task.status !== "processing" && task.status !== "error") {
        await updateDeleteBridgeTask(task, { status: "error", errorCode: "task-invalid", completedAt: Date.now() });
      }
      return;
    }
    if (!isActiveDeleteBridgeTask(task)) {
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

    const claim = { status: "processing", processingAt: Date.now() } as const;
    if (!await updateDeleteBridgeTask(task, claim)) return;
    const claimed = { ...task, ...claim };
    let responseHtml: string;
    try {
      const response = await fetch(`/subject/${subjectId}/remove?gh=${encodeURIComponent(gh)}`, {
        method: "GET",
        credentials: "same-origin",
        redirect: "follow",
        cache: "no-store",
      });
      if (!response.ok) throw new Error("remove-request-failed");
      responseHtml = await response.text();
    } catch (_) {
      await updateDeleteBridgeTask(claimed, { status: "error", errorCode: "remove-request-failed", completedAt: Date.now() });
      return;
    }
    // Bridge-side HTML checks are fail-fast only (still-present remove token /
    // lost session). They are NOT positive proof of deletion — soft-fail pages
    // can also lack the remove link. The parent confirms via Token API 404.
    if (
      parseBangumiWebUsername(responseHtml) !== webUsername
      || parseSubjectRemoveHash(responseHtml, subjectId)
    ) {
      await updateDeleteBridgeTask(claimed, { status: "error", errorCode: "remove-request-failed", completedAt: Date.now() });
      return;
    }

    if (!await updateDeleteBridgeTask(claimed, { status: "success", completedAt: Date.now() })) return;
    window.setTimeout(closeBangumiDeleteBridgeTab, 250);
  }

  function isValidDeleteBridgeTask(task: DeleteBridgeTask | null, nonce: string, subjectId: number): task is ClaimableDeleteTask {
    return Boolean(
      task
      && task.version === 1
      && task.nonce === nonce
      && Number.isSafeInteger(subjectId) && subjectId > 0 && task.subjectId === subjectId
      && Number.isSafeInteger(task.createdAt)
      && typeof task.expectedUsername === "string"
      && task.expectedUsername.trim()
      && (task.status === "pending" || task.status === "awaiting-login")
    );
  }

  async function updateDeleteBridgeTask(task: DeleteBridgeTask, patch: DeleteBridgePatch): Promise<boolean> {
    // Serialize claims from multiple bgm.tv pages. The opener runs on a
    // different origin, so also verify the saved nonce before each transition.
    return withBindingsLock(async () => {
      const current = await readJsonValueFresh(STORAGE.deleteBridge, null) as DeleteBridgeTask | null;
      if (!current || current.nonce !== task.nonce || current.subjectId !== task.subjectId
        || current.expectedUsername !== task.expectedUsername || current.createdAt !== task.createdAt
        || current.version !== task.version || current.status !== task.status) return false;
      if (current.status === "success" || current.status === "error") return false;
      if (current.status === "processing") {
        if (task.status !== "processing" || !Number.isSafeInteger(task.processingAt) || current.processingAt !== task.processingAt) return false;
        if (patch.status !== "success" && patch.status !== "error") return false;
      } else if (patch.status === "success") return false;
      if (patch.status === "processing" || patch.status === "awaiting-login") {
        if (!isValidDeleteBridgeTask(current, task.nonce, task.subjectId)) return false;
        if (!isActiveDeleteBridgeTask(current)) {
          await writeJsonValueAsync(STORAGE.deleteBridge, { ...current, status: "error", errorCode: "task-expired", completedAt: Date.now() });
          return false;
        }
      }
      // Flush before navigation or close so the opener sees the result.
      await writeJsonValueAsync(STORAGE.deleteBridge, { ...current, ...patch });
      return true;
    });
  }

  async function failBangumiDeleteBridgeFromPage(errorCode: "bridge-failed"): Promise<void> {
    const nonce = new URLSearchParams(location.search).get(DELETE_BRIDGE_PARAM) || "";
    const task = readJsonValue(STORAGE.deleteBridge, null) as DeleteBridgeTask | null;
    if (!task || task.nonce !== nonce || task.status === "processing" || !isActiveDeleteBridgeTask(task)) return;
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
    // Capture the input now. Only the latest target needs a diff once the
    // previous PATCH has settled and its result is reflected locally.
    const key = `${context.accountVersion}:${context.subjectId}`;
    const queues = state.manualProgressWrites;
    const queue = queues.get(key) ?? { latest: context, tail: null };
    queue.latest = context;
    queues.set(key, queue);
    const run = () => applyProgressTarget(count, context, queue);
    const current = queue.tail ? queue.tail.then(run, run) : run();
    queue.tail = current;
    try {
      await current;
    } finally {
      if (queue.tail === current) queues.delete(key);
    }
  }

  function isEpisodeWriteUncertain(error: unknown): boolean {
    const failure = error as BgmApiError | null;
    return Boolean(failure?.writeUncertain || failure?.transportKind || Number(failure?.status) >= 500);
  }

  async function applyProgressTarget(count: number, context: CollectionOperationContext, queue: ManualProgressQueue): Promise<void> {
    if (queue.latest !== context || !isCollectionOperationContextCurrent(context) || state.collectionEditContext?.deleting) return;
    ensureCollectionForEpisodeSync();
    const writes = getCollectionWriteState(context.subjectId, context.accountVersion);
    // A lost reply can leave either batch committed. Never use the old snapshot
    // for a queued target, even if the previous queue has already drained.
    const readBack = async () => {
      const version = writes.version;
      const publishedRead = writes.publishedRead;
      const scope = createBgmApiRelayScope("official");
      try {
        const page = await bgmRequestPagedData(`/v0/users/-/collections/${context.subjectId}/episodes?episode_type=0`, {
          auth: true, authToken: context.token, dedup: false, pageSize: 200, relayScope: scope, maxRetries: 0,
        });
        if (!isCollectionOperationContextCurrent(context) || queue.latest !== context) return false;
        if (writes.count || version !== writes.version || publishedRead !== writes.publishedRead
          || state.collectionRefreshContext !== context || state.collectionEditContext?.deleting) return false;
        state.episodeCollections = page.data;
        writes.progressReadBarrier = writes.readSeq;
        // Keep an unacknowledged batch if the read could still predate it.
        // Only a new, explicit target may supersede those outstanding IDs.
        writes.unverifiedEpisodes?.forEach((type, id, pending) => {
          if (getEpisodeCollectionType(id) === type) pending.delete(id);
        });
        return true;
      } catch (_) {
        return false;
      } finally {
        finishBgmApiRelayScope(scope);
      }
    };
    if (writes.unverifiedEpisodes?.size) {
      state.collectionRefreshContext = context;
      if (!await readBack()) {
        if (queue.latest === context && isCollectionOperationContextCurrent(context) && state.collectionRefreshContext === context) {
          handleCollectionOperationFailure(context, "", new Error("上次章节进度提交结果无法确认，请刷新后重试。"));
        }
        return;
      }
      ensureCollectionForEpisodeSync();
    }
    const episodes = getNormalEpisodes();
    if (count > episodes.length) throw new Error("章节列表已变化，请重新输入观看进度。");
    const wantedDone = new Set(episodes.slice(0, count).map((ep) => Number(ep.id)));
    const toDone: number[] = [];
    const toUndone: number[] = [];

    for (const ep of episodes) {
      const episodeId = Number(ep.id);
      const isDone = getEpisodeCollectionType(episodeId) === 2;
      const uncertain = writes.unverifiedEpisodes?.has(episodeId);
      if (wantedDone.has(episodeId) && (!isDone || uncertain)) toDone.push(episodeId);
      if (!wantedDone.has(episodeId) && (isDone || uncertain)) toUndone.push(episodeId);
    }

    if (!toDone.length && !toUndone.length) {
      state.message = `章节进度已经是 ${count}/${episodes.length}。`;
      state.error = "";
      render();
      return;
    }

    // Each PATCH commits independently. Keep the first batch even if the
    // second fails, and leave unrelated automatic marks intact.
    let message = "正在标记已看章节...";
    // Own the foreground operation here. A superseded rejection must never
    // reach the click handler's showError after the next queued save starts.
    try {
      if (toDone.length) {
        setBusy(message, context);
        if (!await patchEpisodes(toDone, 2, "", false, context) || !isCollectionOperationContextCurrent(context)) return;
        applyLocalEpisodeProgress(toDone, 2);
      }
      if (toUndone.length && queue.latest === context) {
        message = "正在取消多余章节...";
        setBusy(message, context);
        if (!await patchEpisodes(toUndone, 0, "", false, context) || !isCollectionOperationContextCurrent(context)) return;
        applyLocalEpisodeProgress(toUndone, 0);
      }
    } catch (error) {
      // A final lost response is also recoverable if a complete read confirms
      // the requested target. Never replay an ambiguous PATCH on its own.
      const verified = isEpisodeWriteUncertain(error) && queue.latest === context && await readBack();
      if (!isCollectionOperationContextCurrent(context)) return;
      if (queue.latest === context && (!verified || episodes.some(ep =>
        wantedDone.has(ep.id) !== (getEpisodeCollectionType(ep.id) === 2)))) {
        handleCollectionOperationFailure(context, message, error);
        return;
      }
    }
    if (state.busyOwner === context) {
      state.busy = false;
      state.busyOwner = null;
      if (queue.latest === context) state.error = "";
      if (state.message === message) {
        state.message = queue.latest !== context ? "" : state.collectionRefreshContext === context
          ? `章节进度已提交为 ${count}/${episodes.length}。` : "章节进度已提交。";
      }
    }
    if (queue.latest !== context) return;
    render();
    if (state.collectionRefreshContext !== context) return;
    window.setTimeout(() => {
      if (isCollectionOperationContextCurrent(context) && state.collectionRefreshContext === context) loadSubjectBundle().catch(showError);
    }, 900);
  }

  async function toggleEpisode(episodeId: number, isDone: boolean): Promise<void> {
    ensureToken();
    ensureCollectionForEpisodeSync();
    await patchEpisodes([episodeId], isDone ? 0 : 2, isDone ? "正在取消章节标记..." : "正在标记章节看过...");
  }

  async function patchEpisodes(episodeIds: number[], type: WatchedStatus, message: string, reload = true, context = captureCollectionOperationContext()): Promise<boolean> {
    if (!isCollectionOperationContextCurrent(context) || state.collectionEditContext?.deleting) return false;
    if (!state.subjectId) throw new Error("请先绑定 Bangumi 条目");
    ensureCollectionForEpisodeSync();
    if (!episodeIds.length) {
      if (reload) await loadSubjectBundle();
      return isCollectionOperationContextCurrent(context);
    }
    state.collectionRefreshContext = context;
    if (message) setBusy(message, context);
    try {
      await bgmRequest(`/v0/users/-/collections/${context.subjectId}/episodes`, {
        method: "PATCH",
        auth: true,
        authToken: context.token,
        body: { episode_id: episodeIds, type },
        expectNoContent: true,
      });
    } catch (error) {
      if (isEpisodeWriteUncertain(error)) {
        const writes = getCollectionWriteState(context.subjectId, context.accountVersion);
        const pending = writes.unverifiedEpisodes ??= new Map();
        for (const id of episodeIds) pending.set(id, type);
      }
      if (!isCollectionOperationContextCurrent(context)) return false;
      if (message) return handleCollectionOperationFailure(context, message, error);
      throw error;
    }
    if (!isCollectionOperationContextCurrent(context)) return false;
    const pending = getCollectionWriteState(context.subjectId, context.accountVersion).unverifiedEpisodes;
    if (pending) for (const id of episodeIds) pending.delete(id);
    if (type === 2) recordEpisodeSync(episodeIds);
    if (reload) {
      for (const id of episodeIds) applySingleEpisodeProgress(id, type);
      if (state.collectionRefreshContext === context) {
        await loadSubjectBundle();
      } else {
        if (message && state.busyOwner === context) {
          state.busy = false;
          state.busyOwner = null;
          if (state.message === message) state.message = type === 2 ? "章节已标记为看过。" : "已取消章节标记。";
        }
        render();
      }
    }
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
      try {
        writeJsonValue(STORAGE.syncHistory, state.syncHistory);
      } catch (_) {
        // History is local bookkeeping. The successful PATCH still owns the
        // progress update and must not be retried or lost from the next diff.
      }
    }
  }

  function pruneSyncHistory(): void {
    const entries = Object.entries(state.syncHistory || {})
      .sort((a, b) => Number(b[1] && b[1].syncedAt || 0) - Number(a[1] && a[1].syncedAt || 0));
    state.syncHistory = Object.fromEntries(entries.slice(0, 300));
  }

  function applyLocalEpisodeProgress(episodeIds: readonly number[], type: WatchedStatus): void {
    const changed = new Set(episodeIds);
    const byId = new Map(state.episodeCollections.map((entry) => [Number(entry.episode && entry.episode.id), entry]));
    for (const ep of getNormalEpisodes()) {
      const episodeId = Number(ep.id);
      if (!changed.has(episodeId)) continue;
      const existing = byId.get(episodeId);
      if (existing) {
        existing.type = type;
      } else {
        state.episodeCollections.push({ episode: ep, type, updated_at: 0 });
      }
    }
  }
