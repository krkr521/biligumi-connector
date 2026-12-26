import type { Platform } from "../types/platform";
import type { BgmApiError, BgmRequestOptions, CollectionOperationContext, CollectionState, CollectionWriteState, EpisodeAcknowledgements, ManualProgressQueue } from "../types/collection";
import type {
  ClaimableDeleteTask, DeleteBridgeError, DeleteBridgeNonce,
  DeleteBridgePatch, DeleteBridgeTab, DeleteBridgeTask,
} from "../types/deletion";

export type {
  SyncHistory,
  acknowledgeEpisodeWrites,
  confirmEpisodeProgress,
  applyLocalEpisodeProgress,
  readEpisodeWriteResult,
  needsEpisodeProgressRecheck,
  reconcileEpisodeProgress,
  getPendingEpisodeProgress,
  patchEpisodes,
};

type SubjectName = { id: number; name?: string; name_cn?: string };
type SyncHistory = Record<string, {
  accountId?: number;
  subjectId: number | null;
  episodeId: number;
  episodeSort: number | null;
  subjectName: string;
  syncedAt: number;
}>;
type WatchedStatus = 0 | 2;
type EpisodeRetryReceipt = [key: string, account: number, subject: number, episode: number | null, created: number];
type CollectionRemoval = [key: string, account: number, subject: number, created: number];
type EpisodeChange = [key: string, account: number, subject: number, created: number, type: WatchedStatus | "maybe-watched" | "maybe-reset", episodes: number[]];

declare const state: Pick<CollectionState,
  "token" | "subjectId" | "accountId" | "accountVersion" | "busy" | "busyOwner" | "message" | "error" | "episodeCollections" | "collectionEditContext" | "collectionRefreshContext" | "manualProgressWrites" | "captureEpisodeWriter" | "notifyEpisodeChange" | "checkProgressBinding" | "catchUpEpisodeChange" | "checkRecentProgress" | "confirmCurrentSession" | "resumeEpisodeCheck" | "resumeRouteEpisodeCheck"
  | "collection" | "pendingCollection" | "collectionStatusKnown" | "ratingWrite" | "subjectBundleContext" | "collectionDeleteConfirmContext" | "collectionWriteScopes" | "collectionWrites"
> & Pick<import("../types/transport").EditorState, "collectionEditorContext">
  & Pick<import("./auto-watch").AutoWatchSync, "autoEpisodeSyncing"> & { subject: SubjectName | null; syncHistory: SyncHistory };
declare const GM_closeTab: (() => void) | undefined;
declare const DELETE_BRIDGE_GRACE_MS: number;
declare function GM_openInTab(
  url: string, options: { active: boolean; insert: boolean; setParent: boolean },
): DeleteBridgeTab | undefined;
declare const readJsonValue: typeof import("./episodes").readJsonValue;
declare const readJsonValueFresh: Platform["readJsonValueFresh"];
declare const readValueFresh: Platform["readValueFresh"];
declare const writeValueAsync: Platform["writeValueAsync"];
declare const writeJsonValueAsync: Platform["writeJsonValueAsync"];
declare const deleteValueAsync: Platform["deleteValueAsync"];
declare const getEpisodeSortValue: typeof import("./episodes").getEpisodeSortValue;
declare const normalizeStoredMap: typeof import("./initial-state").normalizeStoredMap;
declare const initialSyncEntry: typeof import("./initial-state").initialSyncEntry;
declare const withBindingsLock: Platform["withBindingsLock"];
declare const getCollectionReadPath: typeof import("./collection").getCollectionReadPath;
declare const createBgmApiRelayScope: typeof import("./relay").createBgmApiRelayScope;
declare const isBgmApiRelayScopeActive: typeof import("./relay").isBgmApiRelayScopeActive;
declare const finishBgmApiRelayScope: typeof import("./relay").finishBgmApiRelayScope;
declare const bgmRequest: typeof import("./relay").bgmRequest;
declare const bgmRequestPagedData: typeof import("./api").bgmRequestPagedData;
declare const getCollectionWriteState: typeof import("./api").getCollectionWriteState;
declare const retireCollectionProgress: typeof import("./api").retireCollectionProgress;

declare const sleep: typeof import("./episodes").sleep;
declare const parseBangumiWebUsername: typeof import("./api").parseBangumiWebUsername;
declare const parseSubjectRemoveHash: typeof import("./api").parseSubjectRemoveHash;
declare const ensureCollectionForEpisodeSync: typeof import("./episodes").ensureCollectionForEpisodeSync;
declare const hasCollection: typeof import("./episodes").hasCollection;
declare const captureCollectionOperationContext: Platform["captureCollectionOperationContext"];
declare const isCollectionOperationContextCurrent: Platform["isCollectionOperationContextCurrent"];
declare const handleCollectionOperationFailure: typeof import("./collection").handleCollectionOperationFailure;
declare const getNormalEpisodes: typeof import("./episodes").getNormalEpisodes;
declare const getEpisodeCollectionType: typeof import("./episodes").getEpisodeCollectionType;
declare const cancelPendingAutoWatch: typeof import("./auto-watch").cancelPendingAutoWatch;
declare const resetAutoWatchObservationState: typeof import("./skip-controls").resetAutoWatchObservationState;
declare const clearCollectionSegmentProgressForSubject: typeof import("./mapping").clearCollectionSegmentProgressForSubject;
declare const applySingleEpisodeProgress: typeof import("./skip-controls").applySingleEpisodeProgress;
declare const loadSubjectBundle: Platform["loadSubjectBundle"];
declare const showError: typeof import("./relay").showError;
declare const displaySubjectName: typeof import("./episodes").displaySubjectName;

  // @shared request-bangumi-first-party-delete.js

  async function confirmCollectionDeletedViaApi(subjectId: number, tokenSnapshot = state.token || "", expectedUsername = "",
    context?: CollectionOperationContext): Promise<void> {
    if (!(await tryConfirmCollectionDeletedViaApi(subjectId, tokenSnapshot, expectedUsername, context))) {
      throw new Error("无法确认 Bangumi 收藏是否已删除，请稍后刷新并核对收藏状态。");
    }
  }

  async function tryConfirmCollectionDeletedViaApi(subjectId: number, tokenSnapshot = state.token || "", expectedUsername = "",
    context?: CollectionOperationContext): Promise<boolean> {
    // A committed removal still needs an official read for its original
    // account. A different page cannot authorize fallback or own its retries.
    const background = context && !isCollectionOperationContextCurrent(context);
    const relayScope = createBgmApiRelayScope(background ? "official" : "");
    try {
      const path = expectedUsername
        ? `/v0/users/${encodeURIComponent(expectedUsername)}/collections/${subjectId}`
        : await getCollectionReadPath(subjectId, tokenSnapshot, relayScope);
      if (!path) return false;
      for (let attempt = 0; attempt < DELETE_VERIFY_ATTEMPTS; attempt += 1) {
        try {
          const collection = await bgmRequest(path, {
            auth: true, authToken: tokenSnapshot, allow404: true, dedup: false, relayScope, maxRetries: background ? 0 : undefined,
          });
          // Only the adapter's explicit 404 sentinel confirms deletion.
          if (collection === null) {
            if (context?.subjectId === subjectId && context.token === tokenSnapshot) await context.onVerifiedDeletion?.();
            return true;
          }
        } catch (_error) {
          if (background || !isBgmApiRelayScopeActive(relayScope)) return false;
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

  // Web Locks serialize tabs within each origin. Before either origin changes
  // a task, publish its intent and check the other origin's slot.
  // If they overlap, cancellation retries on the next poll. The task itself
  // is always read again after acquiring the slot, before mutating storage.
  async function withDeleteBridgeIntent(
    nonce: DeleteBridgeNonce, intent: "claim" | "finish" | "cancel" | "replace",
    change: (valid: () => boolean) => Promise<boolean>,
  ): Promise<boolean> {
    const bridge = intent === "claim" || intent === "finish";
    const key = STORAGE.deleteBridge + (bridge ? ".claim" : ".cancel");
    const other = STORAGE.deleteBridge + (bridge ? ".cancel" : ".claim");
    const createdAt = Date.now();
    const valid = () => Math.abs(Date.now() - createdAt) <= DELETE_BRIDGE_GRACE_MS;
    await writeJsonValueAsync(key, { nonce, intent, createdAt });
    try {
      const peer = await readJsonValueFresh(other, null) as { nonce: string; intent: string; createdAt: number } | null;
      // A tab may close between publishing its intent and releasing the slot.
      // Bound the lifetime of this short storage operation, not of the fetch.
      // A stale login cancellation cannot clear processing, so it must not
      // suppress the final result of a deletion that has already been sent.
      if (peer?.nonce === nonce && Number.isSafeInteger(peer.createdAt)
        && !(intent === "finish" && peer.intent === "cancel")
        && Math.abs(Date.now() - peer.createdAt) <= DELETE_BRIDGE_GRACE_MS) return false;
      return valid() && await change(valid) && valid();
    } finally {
      try {
        await deleteValueAsync(key);
      } catch (_) {
        await writeJsonValueAsync(key, null);
      }
    }
  }

  // @shared clear-delete-bridge-task.js

  function getDeleteBridgeErrorMessage(task: DeleteBridgeError, expectedUsername: string): string {
    switch (String(task && task.errorCode || "")) {
      case "account-change":
        return "更改 Access Token 时已取消尚未提交的删除。请核对账号后重试。";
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
    // Storage may have completed after the authorization window closed.
    if (!isActiveDeleteBridgeTask(claimed)) {
      await updateDeleteBridgeTask(claimed, { status: "error", errorCode: "task-expired", completedAt: Date.now() });
      return;
    }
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
    let actionPending = false;
    const transition = async (valid: () => boolean) => {
      // Restoring a closed tab can reopen its original URL before the next
      // deletion has had a chance to replace the cancelled login.
      if ((patch.status === "processing" || patch.status === "awaiting-login")
        && await readValueFresh(STORAGE.deleteBridge + ".closed", "") === task.nonce) return false;
      const current = await readJsonValueFresh(STORAGE.deleteBridge, null) as DeleteBridgeTask | null;
      if (!valid() || !current || current.nonce !== task.nonce || current.subjectId !== task.subjectId
        || current.expectedUsername !== task.expectedUsername || current.createdAt !== task.createdAt
        || current.version !== task.version || current.status !== task.status) return false;
      if (current.status === "success" || current.status === "error") return false;
      if (current.status === "awaiting-login" && task.status === "awaiting-login"
        && current.loginRequestedAt !== task.loginRequestedAt) return false;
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
      actionPending = patch.status === "processing" || patch.status === "awaiting-login";
      return true;
    };
    // Even a terminal result can race with replacement after the task TTL.
    const intent = task.status === "processing" ? "finish" : "claim";
    const accepted = await withBindingsLock(() => withDeleteBridgeIntent(task.nonce, intent, transition)).catch(error => {
      if (!actionPending) throw error;
      return false;
    });
    // An expired intent or failed release after the write prevents the
    // login redirect or fetch. Reacquire the lock and verify this exact
    // transition. The page-level error handler might see a newer login.
    if (actionPending && !accepted) {
      await updateDeleteBridgeTask({ ...task, ...patch }, { status: "error", errorCode: "bridge-failed", completedAt: Date.now() });
    }
    return accepted;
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

  // The first seven fields remain readable by earlier tabs. Field 8 tracks
  // outstanding relay decisions. Field 9 retains recent manual cancellations
  // for queued automatic marks. Episode 0 covers a batch, null retires a retry.
  function readEpisodeRetryReceipts(value: string, cancellations = false): EpisodeRetryReceipt[] {
    const tail = value.split("|", 9)[cancellations ? 8 : 7];
    if (!tail || tail.length > 4096) return [];
    let records: unknown;
    try { records = JSON.parse(tail); } catch (_) { return []; }
    if (!Array.isArray(records)) return [];
    const now = Date.now();
    return records.slice(-32).filter(row => Array.isArray(row) && row.length === 5
      && typeof row[0] === "string" && /^[a-z0-9]{1,16}:\d{1,12}$/.test(row[0])
      && Number.isSafeInteger(row[1]) && row[1] > 0 && Number.isSafeInteger(row[2]) && row[2] > 0
      && ((!cancellations && row[3] === null) || (Number.isSafeInteger(row[3]) && row[3] >= 0))
      && Number.isSafeInteger(row[4]) && (cancellations ? row[4] > now - 5 * 60 * 1000
        : row[4] <= now && row[4] > now - 24 * 60 * 60 * 1000));
  }

  function isEpisodeRetrySuperseded(signal: string, latest: string, subjectId?: number): boolean {
    const [subject, sender, sequence, account, , , , registered] = signal.split("|", 8);
    if (!registered || !account) return false;
    // Once registered, only a live receipt can authorize the replay. A
    // superseding reset can outlive its receipt after eviction or expiry.
    return !readEpisodeRetryReceipts(latest).some(([key, owner, target, episode]) =>
      key === sender + ":" + sequence && owner === Number(account) && target === (subjectId ?? Number(subject)) && episode !== null);
  }

  // The tenth field records only explicit, verified collection removals.
  // Preserve them over the retry window even if another subject changes.
  function readCollectionRemovals(signal: string): CollectionRemoval[] {
    const tail = signal.split("|", 10)[9];
    if (!tail || tail.length > 4096) return [];
    let entries: unknown;
    try { entries = JSON.parse(tail); } catch (_) { return []; }
    if (!Array.isArray(entries)) return [];
    const now = Date.now();
    return entries.slice(-32).filter(row => Array.isArray(row) && row.length === 4
      && typeof row[0] === "string" && /^[a-z0-9]{1,16}:\d{1,12}$/.test(row[0])
      && Number.isSafeInteger(row[1]) && row[1] > 0 && Number.isSafeInteger(row[2]) && row[2] > 0
      && Number.isSafeInteger(row[3]) && row[3] > now - 24 * 60 * 60 * 1000);
  }

  // Acknowledgements are scoped by public account and episode IDs, never by
  // credentials. Only a read with this page's account can update its display.
  function bindEpisodeProgressChanges(latest?: () => unknown): (value: unknown, missed?: boolean, previous?: string, late?: boolean) => void {
    const source = Math.random().toString(36).slice(2);
    let sequence = 0;
    const waiting = new Set<string>();
    let handledCancellations: Set<string> | undefined;
    let handledRemovals: Set<string> | undefined;
    // Never evict a receipt still present in each successive snapshot.
    const remember = (seen: Set<string>, id: string) => {
      const known = seen.delete(id);
      seen.add(id);
      return known;
    };
    // A mixed target sends two PATCHes. A sleeping tab may miss the first
    // header or both. Keep ambiguous replies distinct from successful
    // changes. Only an explicit count can act on a missed, uncertain write.
    let handledChanges: Set<string> | undefined;
    const changes = (signal: string): EpisodeChange[] => {
      const tail = signal.split("|", 11)[10];
      if (!tail || tail.length > 65536) return [];
      let rows: unknown;
      try { rows = JSON.parse(tail); } catch (_) { return []; }
      if (!Array.isArray(rows)) return [];
      const now = Date.now();
      return rows.slice(-32).filter(row => Array.isArray(row) && row.length === 6
        && typeof row[0] === "string" && /^[a-z0-9]{1,16}:\d{1,12}$/.test(row[0])
        && Number.isSafeInteger(row[1]) && row[1] > 0 && Number.isSafeInteger(row[2]) && row[2] > 0
        && Number.isSafeInteger(row[3]) && row[3] <= now && row[3] > now - 5 * 60 * 1000
        && (row[4] === 0 || row[4] === 2 || row[4] === "maybe-watched" || row[4] === "maybe-reset") && Array.isArray(row[5]) && row[5].length > 0
        && row[5].every((id: unknown) => typeof id === "number" && Number.isSafeInteger(id) && id > 0));
    };
    const invalidate = (ids?: number[], type?: WatchedStatus, missed = false, fromReceipt = false, retained?: EpisodeChange[]) => {
      delete state.resumeEpisodeCheck;
      if (!state.subjectId || !state.token) return;
      const writes = getCollectionWriteState(state.subjectId);
      const affected = writes.progressStale?.affected ?? new Set<number>();
      // Only the latest notice survives in storage. Older edits can concern
      // another episode, or the last notice can belong to another series.
      // Read the current account's own rows and retain local acknowledgements.
      if (missed) for (const episode of getNormalEpisodes()) affected.add(episode.id);
      let carried = writes.progressStale?.carried;
      ids?.forEach(id => {
        affected.add(id);
        if (fromReceipt) (carried ??= new Set()).add(id);
        else carried?.delete(id);
      });
      const acknowledged = writes.progressStale?.acknowledged ?? { confirmed: new Map(), createdAt: Date.now() };
      if (type != null && ids?.length) confirmEpisodeProgress(acknowledged, ids, type);
      else if (ids?.length && acknowledged.confirmed.size) {
        // Repeating the same target cancels old retries without undoing
        // the preceding change. Keep only matching, still-live receipts.
        const clear = new Set(ids);
        for (const [, owner, subject, , status, changed] of retained ?? []) {
          if (owner !== state.accountId || subject !== state.subjectId) continue;
          for (const id of changed) if (acknowledged.confirmed.get(id) === status) clear.delete(id);
        }
        for (const id of clear) acknowledged.confirmed.delete(id);
      }
      const stale: NonNullable<CollectionWriteState["progressStale"]> = { affected, acknowledged, carried };
      writes.progressStale = stale;
      if (!affected.size || !document.hasFocus?.()) return;
      stale.checking = true;
      const context = captureCollectionOperationContext();
      const accountId = state.accountId;
      const relevant = () => writes.progressStale === stale && document.hasFocus() && isCollectionOperationContextCurrent(context)
        && state.accountId === accountId && !state.collectionEditContext?.deleting && affected.size > 0;
      const idle = () => !writes.activeProgressReads && !writes.count && !state.busy && !state.autoEpisodeSyncing
        && !state.manualProgressWrites.has(`${context.accountVersion}:${context.subjectId}`);
      // Coalesce a burst of notifications. A passive check is official-only,
      // never prompts or consumes the next manual save's verification.
      const check = async (first?: ReadonlyMap<number, number>, waits = 0): Promise<void> => {
        if (!relevant()) return;
        const defer = () => {
          if (!relevant()) return;
          // A normal or background GET may still publish its older snapshot.
          // Resume after the final request settles, including on failures.
          if (writes.activeProgressReads) stale.onReadIdle = () => window.setTimeout(() => check(), 0);
          else if (waits < 4) window.setTimeout(() => check(first, waits + 1), 250 * 2 ** waits);
          // Saving a comment or rating can outlive the short backoff even
          // on failure. Resume once the panel settles, without polling it.
          else state.resumeEpisodeCheck = () => {
            const live = relevant();
            if (live && state.busy) return;
            delete state.resumeEpisodeCheck;
            if (live) window.setTimeout(() => check(first, waits), 0);
          };
        };
        if (!idle()) return defer();
        if (!hasCollection()) return;
        const { version, readSeq, publishedRead } = writes;
        const current = () => relevant() && idle() && hasCollection() && writes.version === version
          && writes.readSeq === readSeq && writes.publishedRead === publishedRead;
        // While hidden, this page may itself have committed a newer mark.
        const changed = state.collectionRefreshContext?.progressRefresh?.changedElsewhere;
        const pending = getPendingEpisodeProgress(writes);
        pending?.forEach((_type, id) => {
          if (!changed?.has(id) && !carried?.has(id)) affected.delete(id);
        });
        if (!affected.size) return;
        const rows = await readEpisodeWriteResult(context, false, current).catch(() => null);
        if (!current()) return defer();
        // A failed check or two agreeing replicas can leave affected rows
        // for manual verification. Do not poll on unrelated URL rewrites.
        stale.checking = false;
        if (!rows) return;
        // The first GET can be behind a PATCH, and a delayed signal can
        // itself be stale. Retry a disagreement once. Two agreeing reads may
        // update the display, never waive verification of a manual save.
        expireEpisodeAcknowledgements(acknowledged);
        const seen = new Map(rows.map(row => [row.episode.id, row.type]));
        const display = new Set<number>();
        for (const id of affected) {
          const expected = acknowledged.confirmed.get(id);
          const actual = seen.get(id) ?? 0;
          // A carried receipt may describe a batch or an undo followed by
          // a rewatch. Only agreeing reads can displace our displayed mark.
          if (carried?.has(id) && pending?.has(id) && !changed?.has(id)) {
            if (!first) continue;
            if (actual !== pending.get(id)) {
              if ((first.get(id) ?? 0) !== actual) continue;
              const snapshot = state.collectionRefreshContext?.progressRefresh;
              if (snapshot?.confirmed === pending) (snapshot.changedElsewhere ??= new Set()).add(id);
            }
          }
          if (expected == null || actual === expected) {
            display.add(id);
            affected.delete(id);
            carried?.delete(id);
          } else if (first && (first.get(id) ?? 0) === actual && !pending?.has(id)) {
            display.add(id);
          }
        }
        if (!first && affected.size) {
          stale.checking = true;
          window.setTimeout(() => check(seen), 600);
        }
        if (!display.size) return;
        // A lagging replica for a different episode must not replace this
        // tab's own acknowledgement or overwrite an unrelated draft.
        state.episodeCollections = state.episodeCollections.filter(row => !display.has(row.episode.id))
          .concat(rows.filter(row => display.has(row.episode.id)));
        render();
      };
      window.setTimeout(() => check(), 250);
    };
    // A newly opened page already knows the last signal, but its initial
    // GET may still predate it. Check only this account and the selected
    // chapters before calculating a count. No notice can set progress.
    if (latest) state.checkRecentProgress = episodeIds => {
      const signal = latest();
      if (typeof signal !== "string" || !signal || !state.accountId || !state.subjectId) return;
      const rows = changes(signal).filter(row => row[1] === state.accountId && row[2] === state.subjectId);
      if (!rows.length) return;
      const included = new Set(episodeIds);
      const current = new Map(state.episodeCollections.map(row => [row.episode.id, row.type]));
      const writes = getCollectionWriteState(state.subjectId);
      const recent = new Map<number, WatchedStatus>();
      const attempts = new Map<number, WatchedStatus>();
      let verify = !!(writes.progressStale || writes.progressMissing || writes.unverifiedEpisodes?.size);
      for (const [, , , , type, ids] of rows) {
        for (const id of ids) if (included.has(id)) {
          if (type === "maybe-watched" || type === "maybe-reset") {
            attempts.set(id, type === "maybe-watched" ? 2 : 0);
            continue;
          }
          recent.set(id, type);
          if ((current.get(id) ?? 0) !== type) verify = true;
        }
      }
      if (!attempts.size && (!verify || !recent.size)) return;
      // A second replica can be older than the first. Even the IDs which
      // currently agree with the panel need checking against that read.
      // Keep this manual check separate from passive display refreshes.
      const stale = writes.progressStale ??= {};
      const previous = stale.acknowledged;
      if (previous && !expireEpisodeAcknowledgements(previous)) {
        for (const [id, type] of previous.confirmed) if (!recent.has(id) && !attempts.has(id)) recent.set(id, type);
      }
      stale.acknowledged = { confirmed: recent, createdAt: Date.now() };
      return attempts.size ? attempts : undefined;
    };
    // Covers a suspended tab or an adapter without change listeners.
    window.addEventListener("focus", () => invalidate());
    // A new route retires the previous 250 ms check even when it keeps
    // the same subject. Restart only if there are still rows to verify.
    state.resumeRouteEpisodeCheck = () => {
      if (!state.token || !state.subjectId) return;
      const stale = getCollectionWriteState(state.subjectId).progressStale;
      if (stale?.checking && stale.affected?.size) invalidate();
    };
    // A PATCH can settle after logout and re-entry. Keep its public owner
    // and the last observed removal, never a replacement session’s identity.
    const writers = new WeakMap<CollectionOperationContext, { accountId: number; removal?: string; collectionCreatedAt?: number }>();
    state.captureEpisodeWriter = context => {
      const accountId = state.accountId;
      if (!accountId || !isCollectionOperationContextCurrent(context)) return;
      const signal = latest?.();
      const removal = typeof signal === "string" ? readCollectionRemovals(signal)
        .find(([, owner, subject]) => owner === accountId && subject === context.subjectId)?.[0] : undefined;
      // Date the operation before dispatch. A delayed reply cannot take
      // ownership of a replacement created while the PATCH was in flight.
      const { collectionCreatedAt } = getCollectionWriteState(context.subjectId, context.accountVersion);
      writers.set(context, { accountId, removal, collectionCreatedAt });
    };
    state.notifyEpisodeChange = (context, ids, type, batchIds, waitingForRelay, run = withBindingsLock) => {
      // A preflight GET has not changed any episode. Subject 0 is ignored
      // by older tabs and cannot invalidate another pending save.
      const preflight = waitingForRelay && !ids?.length;
      const removed = type === "deleted";
      const uncertain = type === "maybe-watched" || type === "maybe-reset";
      const signal = [preflight ? 0 : context.subjectId, source, ++sequence];
      const key = source + ":" + sequence;
      context.finishEpisodeReceipt?.();
      if (waitingForRelay) {
        waiting.add(key);
        context.finishEpisodeReceipt = () => waiting.delete(key);
      }
      const sameSession = () => context.accountVersion === state.accountVersion && context.token === state.token;
      const writer = ids?.length && (type === 0 || type === 2 || uncertain) ? writers.get(context) : undefined;
      const owner = writer?.accountId ?? (sameSession() ? state.accountId : null);
      if (owner) {
        // A pending relay keeps its target for retry arbitration. Its
        // missing action is never an acknowledgement of a PATCH.
        signal.push(owner, uncertain && !waitingForRelay ? "" : ids?.join(",") || "");
        if (removed) signal.push(type);
        else if (ids?.length && type != null && !uncertain) {
          const previous = sameSession() && getCollectionWriteState(context.subjectId).progressStale;
          if (previous) for (const id of ids) {
            previous.acknowledged?.confirmed.delete(id);
            previous.affected?.delete(id);
            previous.carried?.delete(id);
          }
          signal.push(type);
          if (batchIds?.length) {
            const changed = new Set(ids);
            const extra = batchIds.filter(id => !changed.has(id));
            if (extra.length) signal.push(extra.join(","));
          }
        }
      }
      if (removed && !signal[3]) return Promise.resolve(undefined);
      const writes = !removed && signal[3] && sameSession() && state.catchUpEpisodeChange ? getCollectionWriteState(context.subjectId, context.accountVersion) : undefined;
      const deletion = writes?.deletionVersion;
      // Preflight relay decisions precede the first PATCH. Once a writer
      // exists, use only the collection it actually started on.
      const creation = writer ? writer.collectionCreatedAt : waitingForRelay ? writes?.collectionCreatedAt : undefined;
      // A storage failure cannot turn a successful PATCH into a retry.
      // Different episodes can finish in parallel. Merge their receipts under
      // a short storage lock, never across a network request or a prompt.
      return run(async () => {
        const previous = await readValueFresh(STORAGE.episodeChange, "").catch(() => "");
        let deleted = readCollectionRemovals(previous);
        const completedAt = context.deletionCompletedAt;
        // Two verification GETs can finish in reverse order. Keep the
        // latest receipt and any playback recorded since that removal.
        if (removed && completedAt && deleted.some(([, owner, target, time]) => owner === signal[3]
          && target === context.subjectId && time > completedAt && time <= Date.now())) return previous;
        // A different route may have seen this removal while showing
        // another subject. Do not cancel a new watch on the replacement.
        if (writer && deleted.some(([receipt, account, subject, time]) => account === writer.accountId
          && subject === context.subjectId && receipt !== writer.removal && !(creation && creation > time && creation <= Date.now()))
          && !isCollectionOperationContextCurrent(context)) {
          // Also retire an ambiguous result kept in this tab. A later
          // GET of a replacement cannot confirm a pre-deletion PATCH.
          if (writes && sameSession()) await state.catchUpEpisodeChange?.(previous);
          return;
        }
        // A successful reply can be older than a deletion already in storage.
        // Reuse this locked read before publishing it or continuing a batch.
        if (writes && deleted.some(([, account, subject]) => account === state.accountId && subject === context.subjectId)
          && isCollectionOperationContextCurrent(context)) {
          await state.catchUpEpisodeChange?.(previous);
          if (deletion !== writes.deletionVersion) return;
        }
        // A no-op target can retire another tab's retry without an authorized
        // PATCH. A token replacement may have won while we waited for storage.
        const unchanged = !waitingForRelay && ids?.length && type == null && context.progressRetry;
        if (unchanged && state.confirmCurrentSession) {
          const confirmed = await state.confirmCurrentSession().catch(() => {
            unchanged.stopped = new Error("无法确认当前账号，请刷新后重试。");
            return false;
          });
          if (!confirmed || (!isCollectionOperationContextCurrent(context) && !unchanged.canPublishCleanup?.())) return;
        }
        // Retire this tab's finished waits with its next real notification.
        // Cancelling a prompt must not itself broadcast a new watch action.
        const receipts = readEpisodeRetryReceipts(previous)
          .filter(([id]) => !id.startsWith(source + ":") || waiting.has(id));
        const accountId = Number(signal[3]);
        // A verified deletion may arrive after a new watch or a new retry
        // prompt. The publication time alone cannot distinguish old replies.
        // Keep the original row lengths: an older tab rewriting a notice
        // for another subject drops any unfamiliar receipt or change row.
        // The optional last field dates only those rows that survive.
        type Origin = [key: string, account: number, subject: number, creation: number];
        const origins = new Map<string, Origin>();
        const tail = previous.split("|", 13)[12];
        if (tail && tail.length <= 8192) {
          let entries: unknown;
          try { entries = JSON.parse(tail); } catch (_) { /* Optional provenance only. */ }
          if (Array.isArray(entries)) for (const item of entries.slice(-64)) {
            if (Array.isArray(item) && item.length === 4 && typeof item[0] === "string"
              && Number.isSafeInteger(item[3]) && item[3] > 0) origins.set(item[0], [item[0], item[1], item[2], item[3]]);
          }
        }
        const originOf = (row: EpisodeRetryReceipt | EpisodeChange) => {
          const origin = origins.get(row[0]);
          const published = row.length === 5 ? row[4] : row[3];
          return origin && origin[1] === row[1] && origin[2] === row[2] && origin[3] <= published ? origin : undefined;
        };
        const newerCollection = (row: EpisodeRetryReceipt | EpisodeChange) => removed && completedAt
          && (originOf(row)?.[3] ?? 0) > completedAt;
        if (accountId && (removed || ids?.length)) {
          for (const receipt of receipts) {
            const [, account, subject, id] = receipt;
            if (id !== null && account === accountId && subject === context.subjectId
              && !newerCollection(receipt) && (removed || !id || ids?.includes(id) || batchIds?.includes(id))) receipt[3] = null;
          }
        }
        const target = context.progressRetry ? 0 : ids?.[0];
        if (accountId && waitingForRelay && target != null) {
          receipts.push([key, accountId, context.subjectId, target, Date.now()]);
        }
        if (receipts.length) {
          while (signal.length < 7) signal.push("");
          signal.push(JSON.stringify(receipts.slice(-32)));
        }
        // A later notification can replace an explicit undo before a waiting
        // player gets the lock. Keep only the latest cancellation per target.
        let cancelled = readEpisodeRetryReceipts(previous, true);
        const now = Date.now();
        for (const row of cancelled) if (row[4] > now) row[4] = now;
        const targets = batchIds?.length || unchanged ? [0] : type === 0 ? ids?.slice(-32) : undefined;
        if (accountId && !waitingForRelay && targets?.length) {
          cancelled = cancelled.filter(([, owner, subject, id]) => owner !== accountId || subject !== context.subjectId
            || (targets[0] !== 0 && id !== null && !targets.includes(id)));
          for (const id of targets) cancelled.push([key, accountId, context.subjectId, id, now]);
        }
        if (cancelled.length) {
          while (signal.length < 8) signal.push("");
          signal.push(JSON.stringify(cancelled.slice(-32)));
        }
        for (const row of deleted) if (row[3] > now) row[3] = now;
        if (accountId && removed) {
          deleted = deleted.filter(([, owner, target]) => owner !== accountId || target !== context.subjectId);
          // Waiting for fragment storage cannot make a verified removal
          // newer than a collection created while the lock was busy.
          deleted.push([key, accountId, context.subjectId, Math.min(completedAt ?? now, now)]);
        }
        if (deleted.length) {
          while (signal.length < 9) signal.push("");
          signal.push(JSON.stringify(deleted.slice(-32)));
        }
        // Keep the latest write to each chapter in the surviving collection.
        const history = changes(previous);
        if (accountId && (removed || (ids?.length && (type === 0 || type === 2 || uncertain)))) {
          const changed = new Set(ids);
          for (const row of history) {
            if (row[1] === accountId && row[2] === context.subjectId && !newerCollection(row)) {
              row[5] = removed ? [] : row[5].filter(id => !changed.has(id));
            }
          }
          if (ids?.length && (type === 0 || type === 2 || uncertain)) history.push([key, accountId, context.subjectId, now, type, [...ids]]);
        }
        const recent = history.filter(row => row[5].length).slice(-32);
        // Even the longest safe numeric IDs fit the 64 KiB parser limit.
        let remaining = 3072;
        for (let i = recent.length - 1; i >= 0; i--) {
          recent[i][5] = recent[i][5].slice(0, remaining);
          remaining -= recent[i][5].length;
          if (!remaining) { recent.splice(0, i); break; }
        }
        if (recent.length) {
          while (signal.length < 10) signal.push("");
          signal.push(JSON.stringify(recent));
        }
        // The same short lock serializes this sequence and the write.
        // A missing or legacy predecessor starts an independent chain.
        if (accountId) {
          const epoch = /^([a-z0-9]{1,16}:\d{1,12}):(\d{1,12})$/.exec(previous.split("|", 12)[11] || "");
          while (signal.length < 11) signal.push("");
          signal.push(epoch ? epoch[1] + ":" + (Number(epoch[2]) + 1) : key + ":1");
        }
        if (accountId && creation && creation <= now) origins.set(key, [key, accountId, context.subjectId, creation]);
        if (origins.size) {
          const kept: Origin[] = [];
          for (const row of [...receipts.slice(-32), ...recent]) {
            if (row[3] === null) continue;
            const origin = originOf(row);
            if (origin) kept.push(origin);
          }
          if (kept.length) {
            while (signal.length < 12) signal.push("");
            signal.push(JSON.stringify(kept));
          }
        }
        const value = signal.join("|");
        try {
          await writeValueAsync(STORAGE.episodeChange, value);
        } finally {
          // This tab ignores its own events. A reconnected account must
          // re-read the affected rows rather than adopt the old response.
          if (writer && !sameSession() && !waitingForRelay && ids?.length && writer.accountId === state.accountId
            && context.subjectId === state.subjectId) invalidate([...ids], type === 0 || type === 2 ? type : undefined);
        }
        return value;
      }).catch(() => undefined);
    };
    const retireCollection = (removedAt: number) => {
      const subject = state.subjectId;
      if (!subject) return;
      // A former POST may have succeeded before its response went missing.
      // Only a newer, intentional creation survives this removal.
      const creation = state.ratingWrite?.exists === false ? state.ratingWrite.createdAt : undefined;
      if (creation && creation > removedAt && creation <= Date.now()) {
        // Keep the newer POST alive. Until it succeeds there is no new
        // playback, and a rejected POST must not leave the old mark active.
        if (!state.collection) {
          retireCollectionProgress(getCollectionWriteState(subject), subject);
          resetAutoWatchObservationState({ collectionChanged: true });
        }
        return;
      }
      const pending = state.pendingCollection;
      const writes = getCollectionWriteState(subject);
      retireCollectionProgress(writes, subject);
      // A private read can already have seen the 404. Even an empty panel
      // may still hold a threshold sample from the previous collection.
      resetAutoWatchObservationState({ collectionChanged: true });
      const editor = state.collectionEditorContext?.subjectId === subject ? state.collectionEditorContext : null;
      if (!state.collection && !pending && !state.ratingWrite && !writes.activeProgressReads
        && !editor?.initialCollection?.type && !state.collectionRefreshContext?.progressRefresh) return;
      for (const scope of state.collectionWriteScopes.values()) {
        if (scope.origin.subjectId === subject && scope.origin.accountVersion === state.accountVersion) scope.closed = true;
      }
      state.pendingCollection = null;
      state.ratingWrite = null;
      state.collectionEditContext = null;
      state.collectionDeleteConfirmContext = null;
      // The draft can survive a tracking-only URL change and a fresh GET
      // that already sees a replacement. Leave its text available for copying.
      if (editor) editor.removed = true;
      state.collectionRefreshContext = captureCollectionOperationContext();
      state.subjectBundleContext = null;
      state.episodeCollections = [];
      state.collection = null;
      // Another page may already have created a replacement. Only this
      // page's fresh private read may re-enable editing or creation.
      state.collectionStatusKnown = false;
      const owner = state.busyOwner as Partial<CollectionOperationContext> | null;
      if (owner?.subjectId === subject && owner.accountVersion === state.accountVersion && owner.token === state.token) {
        state.busy = false;
        state.busyOwner = null;
      }
      if (!state.busy) {
        state.error = "";
        state.message = "其他标签页已删除收藏，请刷新后核对当前记录。";
      }
      render();
    };
    return (value, missed = false, previous = "", late = false) => {
      if (typeof value !== "string") return;
      const [subject, sender, sequence, account, affected, action, unchanged, , cancelled, deleted] = value.split("|");
      if (!sender || !state.token) return;
      // A later snapshot supersedes only targets covered by its receipts.
      // Older events for other accounts or chapters can still be useful.
      const parseIds = (list = "") => list.split(",").map(Number).filter(id => Number.isSafeInteger(id) && id > 0);
      const current = (owner: number, target: number) => owner === state.accountId && target === state.subjectId;
      const covered = new Set<number>();
      const removed = late ? readCollectionRemovals(previous) : [];
      if (late) {
        const [target, , , owner, affected, , unchanged] = previous.split("|", 7);
        if (owner === String(state.accountId) && target === String(state.subjectId)) {
          for (const id of [...parseIds(affected), ...parseIds(unchanged)]) covered.add(id);
        }
        for (const [, owner, target, id] of readEpisodeRetryReceipts(previous, true)) {
          if (id !== null && current(owner, target)) covered.add(id);
        }
        for (const [, owner, target, , type, ids] of changes(previous)) {
          if (typeof type === "number" && current(owner, target)) for (const id of ids) covered.add(id);
        }
      }
      const relevant = (ids: number[]) => !late ? ids : covered.has(0) ? [] : ids.filter(id => !covered.has(id));
      handledRemovals ??= new Set(readCollectionRemovals(previous).map(([seen]) => seen));
      if (deleted) {
        for (const [receipt, owner, target, created] of readCollectionRemovals(value)) {
          if (remember(handledRemovals, receipt)) continue;
          if (owner !== state.accountId || receipt.startsWith(source + ":")
            || removed.some(([, account, subjectId]) => account === owner && subjectId === target)) continue;
          // Once a read confirms the POST, pendingCollection is gone.
          // A delayed receipt must still leave the new record intact.
          const writes = state.collectionWrites.get(state.accountVersion + ":" + target);
          const creation = writes?.collectionCreatedAt;
          if (creation && creation > created && creation <= Date.now()) continue;
          if (target === state.subjectId) retireCollection(created);
          // Pending writes survive navigation. Leave the current player alone.
          else if (writes) retireCollectionProgress(writes, target);
        }
        if (handledRemovals.size > 32) handledRemovals = new Set([...handledRemovals].slice(-32));
      }
      if (!state.subjectId) return;
      // Catch-up can overtake several delayed storage events. Remember the
      // handled IDs so they cannot cancel a later rewatch of the same episode.
      handledCancellations ??= new Set(readEpisodeRetryReceipts(previous, true).map(([seen]) => seen));
      // The header can belong to this page or another account. A carried
      // cancellation still applies to its original account and series.
      const key = sender + ":" + sequence;
      const updates = changes(value);
      let alreadyCancelled = false, unchangedTarget = false;
      if (cancelled && state.accountId) {
        alreadyCancelled = handledCancellations.has(key);
        const receipts = readEpisodeRetryReceipts(value, true);
        const ids: number[] = [];
        for (const [receipt, owner, target, id] of receipts) {
          if (receipt === key && !action && current(owner, target) && id === 0) unchangedTarget = true;
          if (handledCancellations.has(receipt) || receipt === key || receipt.startsWith(source + ":")
            || !current(owner, target) || id === null) continue;
          if (id === 0) {
            ids.push(...getNormalEpisodes().map(ep => ep.id));
            break;
          }
          ids.push(id);
        }
        for (const [receipt] of receipts) remember(handledCancellations, receipt);
        if (handledCancellations.size > 32) handledCancellations = new Set([...handledCancellations].slice(-32));
        const affected = relevant(ids);
        if (affected.length) {
          cancelPendingAutoWatch(affected);
          // The last header can belong to another series. Recheck the
          // affected rows even when that header does not update this panel.
          invalidate(affected, undefined, false, true, updates);
        }
      }
      handledChanges ??= new Set(changes(previous).map(row => row[0]));
      const known = handledChanges.has(key);
      const noteChanges = (progress: EpisodeAcknowledgements | undefined, ids: number[]) => {
        if (!progress?.confirmed.size) return;
        for (const id of ids) {
          if (progress.confirmed.has(id)) (progress.changedElsewhere ??= new Set()).add(id);
        }
      };
      const watched: number[] = [], undone: number[] = [];
      for (const [receipt, owner, target, , type, ids] of updates) {
        if (remember(handledChanges, receipt)) continue;
        if (receipt === key || receipt.startsWith(source + ":")
          || !current(owner, target)) continue;
        if (typeof type === "number") (type === 2 ? watched : undone).push(...relevant(ids));
      }
      if (handledChanges.size > 32) handledChanges = new Set([...handledChanges].slice(-32));
      if (watched.length || undone.length) {
        const writes = getCollectionWriteState(state.subjectId);
        writes.remoteProgressVersion = (writes.remoteProgressVersion || 0) + 1;
        if (watched.length) invalidate(watched, 2, false, true);
        if (undone.length) invalidate(undone, 0, false, true);
      }
      if (sender === source || action === "deleted" || known) return;
      if (account && state.accountId && account !== String(state.accountId)) return;
      if (subject !== String(state.subjectId)) {
        if (missed && account && account === String(state.accountId) && /^[1-9]\d*$/.test(subject)) invalidate(undefined, undefined, true);
        return;
      }
      const ids = relevant(parseIds(affected));
      const targets = unchanged ? ids.concat(relevant(parseIds(unchanged))) : ids;
      if (late && affected && !targets.length) return;
      const writes = getCollectionWriteState(state.subjectId);
      writes.remoteProgressVersion = (writes.remoteProgressVersion || 0) + 1;
      if (!affected || !state.accountId || account !== String(state.accountId)) return invalidate();
      invalidate(ids, action === "2" ? 2 : action === "0" ? 0 : undefined, missed, false, unchangedTarget ? updates : undefined);
      if (!alreadyCancelled) cancelPendingAutoWatch(targets);
      // A retry awaiting a decision released its locks. A newer action can
      // now commit, including an explicit reset that needed no PATCH.
      getCollectionWriteState(state.subjectId).pendingEpisodeReplies?.forEach(reply => {
        if (reply.waitingForRelay && targets.includes(reply.id)) reply.superseded = true;
      });
      const owner = state.collectionRefreshContext;
      noteChanges(owner?.progressRefresh, ids);
      // A click and a playback mark can still share live acknowledgements
      // before the last reply snapshots them for the follow-up GET.
      const manual = state.manualProgressWrites?.get(state.accountVersion + ":" + state.subjectId);
      if (manual && manual.refreshOwner === owner) noteChanges(manual.progress, ids);
      const automatic = state.autoEpisodeSyncing;
      if (automatic && automatic === owner) noteChanges(automatic.progress, ids);
    };
  }

  function isManualProgressBindingCurrent(context: CollectionOperationContext,
    validate?: (bound: boolean) => boolean, authorize?: () => Promise<void>, run = withBindingsLock): Promise<boolean> {
    // A click may queue behind another tab. A batch may need two
    // independent PATCHes. Check the binding for every dispatch, never
    // migrating aliases or retaining the storage lock during a request.
    return run(async () => {
      await Promise.all([
        readJsonValueFresh(STORAGE.bindings, {}),
        readJsonValueFresh(STORAGE.collectionMappings, {}),
        // The name cache is optional for a direct key. Refresh the mirror,
        // then let getCurrentBinding handle invalid evidence for title aliases.
        readValueFresh(STORAGE.bindingSubjects, "{}"),
      ]);
      const bound = isCollectionOperationContextCurrent(context) && state.checkProgressBinding?.(context.subjectId) === true;
      if (!(validate ? validate(bound) : bound)) return false;
      if (authorize) await authorize();
      return true;
    });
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
    context.progressInput = value;
    const key = `${context.accountVersion}:${context.subjectId}`;
    const queues = state.manualProgressWrites;
    const queue: ManualProgressQueue = queues.get(key) ?? { latest: context, tail: null };
    queue.latest = context;
    queues.set(key, queue);
    // The target also clears watched episodes after the cutoff. Snapshot
    // both sides so a pending refresh cannot silently retarget the write.
    const episodeIds = episodes.map(ep => ep.id);
    const currentTarget = () => queues.get(key) === queue && queue.latest === context
      && isCollectionOperationContextCurrent(context) && !state.collectionEditContext?.deleting;
    let pendingMark: Promise<void> | undefined;
    const run = async (locked: boolean) => {
      if (!currentTarget()) return;
      // An automatic mark can finish checking its binding and send a PATCH
      // while we wait for an earlier click. Include it before taking the diff.
      const automatic = state.autoEpisodeSyncing;
      if (automatic && automatic.writing && automatic.applied && isCollectionOperationContextCurrent(automatic)) {
        // A relay decision can require the automatic write to reacquire
        // a shared lock. Never wait for it inside our exclusive callback.
        if (locked) {
          pendingMark = automatic.applied;
          return;
        }
        await automatic.applied;
      }
      if (queues.get(key) === queue) return applyProgressTarget(count, context, queue, episodeIds);
    };
    // Two tabs can otherwise compute disjoint PATCHes from the same stale
    // count, leaving a result neither asked for. Keep this lock independent
    // of the short storage lock needed for settings and fragment cleanup.
    const serialize = async (): Promise<void> => {
      const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
      if (!currentTarget()) return;
      const name = "biligumi-connector-progress-v1:" + context.subjectId;
      const acquire = !locks?.request ? null : (probe: boolean) => new Promise<(() => void) | undefined>((resolve, reject) => {
        const hold = () => new Promise<void>(unlock => resolve(unlock));
        const request = probe ? locks.request(name, { ifAvailable: true }, lock => lock ? hold() : resolve(undefined))
          : locks.request(name, hold);
        request.catch(reject);
      });
      const writes = getCollectionWriteState(context.subjectId, context.accountVersion);
      const waiting = "正在等待其他标签页保存章节进度...";
      let release = acquire ? await acquire(true) : undefined;
      const waited = acquire && !release;
      if (waited) {
        // A queued target must recheck even if the storage event is late.
        writes.progressStale = { ...writes.progressStale };
        if (!currentTarget()) return;
        setBusy(waiting, context);
      }
      try {
        if (waited) release = await acquire(false);
        if (!currentTarget()) return;
        // If the local notice is unreadable, a complete server read still
        // lets the user explicitly submit a count and replace the bad notice.
        const checked = !state.catchUpEpisodeChange || await state.catchUpEpisodeChange();
        if (!currentTarget()) return;
        const retry: NonNullable<CollectionOperationContext["progressRetry"]> = {};
        if (!checked) writes.progressStale = { ...writes.progressStale };
        else retry.attempts = state.checkRecentProgress?.(episodeIds);
        const deletion = writes.deletionVersion;
        const conflict = () => {
          writes.progressStale = { ...writes.progressStale };
          retry.stopped = new Error("等待重试期间账号、绑定或章节进度已变化，请刷新后重新确认。");
          throw retry.stopped;
        };
        const revalidateBinding = async (authorize?: () => Promise<void>) => {
          if (!currentTarget()) return false;
          return isManualProgressBindingCurrent(context, bound => {
            if (!currentTarget()) return false;
            const live = getNormalEpisodes();
            if (!bound || !hasCollection() || deletion !== writes.deletionVersion || live.length !== episodeIds.length
              || live.some((ep, i) => ep.id !== episodeIds[i])) conflict();
            return true;
          }, authorize);
        };
        retry.revalidateBinding = revalidateBinding;
        retry.withoutProgressLock = async ask => {
          const remote = writes.remoteProgressVersion;
          if (queue.verifying && state.accountId) {
            retry.signal = await state.notifyEpisodeChange?.(context, [], undefined, undefined, true);
          }
          const signal = retry.signal ?? await readValueFresh(STORAGE.episodeChange, "");
          const previous = new Map(state.episodeCollections.map(row => [row.episode.id, row.type]));
          release?.();
          release = undefined;
          retry.released = true;
          if (!currentTarget()) return "cancel";
          const choice = await ask();
          // An explicit cancellation never waits for a second lock. Keep
          // the failed PATCH uncertain for the next manual verification.
          if (choice === "cancel") {
            retry.stopped = new Error("已取消重试。此前的提交可能已生效，请刷新或重新保存以核对进度。");
            return choice;
          }
          if (!currentTarget()) return "cancel";
          if (acquire) release = await acquire(false);
          if (!currentTarget()) return "cancel";
          const [latest, token] = await Promise.all([readValueFresh(STORAGE.episodeChange, ""), readValueFresh(STORAGE.token, "")]);
          const [subject, sender, sequence, account, , action] = latest.split("|");
          const creation = writes.collectionCreatedAt;
          // Only the matching, older removal can be ignored. A missing or
          // superseded retry receipt still stops this batch below.
          const earlierRemoval = action === "deleted" && retry.signal && creation && creation <= Date.now()
            && account === String(state.accountId)
            && readCollectionRemovals(latest).some(([key, owner, target, time]) => key === sender + ":" + sequence
              && owner === state.accountId && target === context.subjectId && time < creation);
          const changed = (latest !== signal && !earlierRemoval && subject === String(context.subjectId)
            && (!account || !state.accountId || account === String(state.accountId)))
            || (retry.signal && isEpisodeRetrySuperseded(retry.signal, latest, context.subjectId));
          if (!currentTarget()) return "cancel";
          if (token !== context.token || changed || remote !== writes.remoteProgressVersion) conflict();
          // For a failed PATCH the transport checks the binding before
          // reading and replaying it. A pending GET has no write scope.
          if (queue.verifying && !await revalidateBinding()) return "cancel";
          retry.released = false;
          retry.resumed = true;
          if (queue.verifying) return choice;
          // A timeout may already have committed the PATCH. Reuse its full
          // verification GET to detect a newer edit outside the old diff.
          retry.validateEpisodeProgress = rows => {
            const seen = new Map(rows.map(row => [row.episode.id, row.type]));
            if (remote !== writes.remoteProgressVersion || episodeIds.some((id, i) => {
              const status = seen.get(id) ?? 0;
              return status !== (previous.get(id) ?? 0) && status !== (i < count ? 2 : 0);
            })) conflict();
          };
          return choice;
        };
        context.progressRetry = retry;
        await run(!!release);
      } finally {
        context.finishEpisodeReceipt?.();
        delete context.progressRetry;
        release?.();
        if (waited && state.busyOwner === context) {
          state.busy = false;
          state.busyOwner = null;
          if (state.message === waiting) state.message = "";
          render();
        }
      }
      if (pendingMark) {
        await pendingMark;
        pendingMark = undefined;
        return serialize();
      }
    };
    // A batch depends on every earlier toggle. Snapshot the set now so later
    // clicks can wait for this batch without creating a circular dependency.
    const earlier: Promise<unknown>[] = [...(queue.singles || [])];
    if (queue.tail) earlier.push(queue.tail);
    const current = earlier.length ? Promise.allSettled(earlier).then(serialize) : serialize();
    queue.tail = current;
    try {
      await current;
    } finally {
      if (queue.tail === current) queue.tail = null;
      finishManualProgressQueue(key, queue);
    }
  }

  function finishManualProgressQueue(key: string, queue: ManualProgressQueue): void {
    const queues = state.manualProgressWrites;
    if (queue.tail || queue.singles?.size || queues.get(key) !== queue) return;
    queues.delete(key);
    state.resumeEpisodeCheck?.();
    // The last target can be a no-op or a failed write. Both paths skip
    // scheduling a GET but must retain earlier, still unreflected changes.
    const owner = queue.refreshOwner;
    const progress = queue.progress;
    if (!owner || owner !== state.collectionRefreshContext || !progress?.confirmed.size
      || !isCollectionOperationContextCurrent(owner) || !hasCollection()) return;
    const { count, version, readSeq, publishedRead } = getCollectionWriteState(owner.subjectId, owner.accountVersion);
    const snapshot = owner.progressRefresh;
    // A pending rating can settle after this queue drains. Its completion
    // increments version and decrements count without changing their sum.
    if (snapshot && (snapshot.confirmed !== progress.confirmed || snapshot.readSeq !== readSeq
      || snapshot.publishedRead !== publishedRead || snapshot.version === version + count)) return;
    owner.progressRefresh = { ...progress, version: version + count, readSeq, publishedRead };
  }

  function isEpisodeWriteUncertain(error: unknown): boolean {
    const failure = error as BgmApiError | null;
    return Boolean(failure?.writeUncertain || failure?.transportKind || Number(failure?.status) >= 500);
  }

  function expireEpisodeAcknowledgements(progress: EpisodeAcknowledgements, now = Date.now()): boolean {
    if (now - progress.createdAt <= 5 * 60 * 1000) return false;
    progress.confirmed.clear();
    progress.verifiedEarlier = undefined;
    progress.changedElsewhere = undefined;
    return true;
  }

  // Only a successful change renews the shared clock. A slow PATCH
  // must not bring back older IDs that expired while it was in flight.
  function confirmEpisodeProgress(progress: EpisodeAcknowledgements, ids: readonly number[], type: WatchedStatus): void {
    const now = Date.now();
    expireEpisodeAcknowledgements(progress, now);
    for (const id of ids) {
      progress.changedElsewhere?.delete(id);
      progress.confirmed.set(id, type);
    }
    progress.createdAt = now;
  }

  // A confirmed watch that conflicts with a later read still needs a
  // decision, but seeing it again cannot create a second history entry.
  function markEpisodeProgressConflict(writes: CollectionWriteState, id: number, type: WatchedStatus,
    newer?: EpisodeAcknowledgements): void {
    // A later change in another tab can supersede our acknowledgement.
    // Retire it only when the complete GET agrees with that newer change.
    if (newer && !expireEpisodeAcknowledgements(newer)
      && newer.confirmed.get(id) === getEpisodeCollectionType(id)) return;
    const unresolved = writes.unverifiedEpisodes ??= new Map();
    if (unresolved.has(id)) return;
    unresolved.set(id, type);
    if (type === 2) (writes.acknowledgedConflicts ??= new Set()).add(id);
  }

  // A stable full read can confirm a lost PATCH just as a direct reply can.
  // Never infer a sync from another episode that happened to be watched.
  function acknowledgeEpisodeWrites(writes: CollectionWriteState, queue?: ManualProgressQueue): void {
    const confirmed: number[] = [];
    writes.unverifiedEpisodes?.forEach((type, id, pending) => {
      if (getEpisodeCollectionType(id) !== type) return;
      pending.delete(id);
      if (queue) {
        const progress = queue.progress ??= { confirmed: new Map(), createdAt: Date.now() };
        confirmEpisodeProgress(progress, [id], type);
      }
      if (type === 2 && !writes.acknowledgedConflicts?.delete(id)) confirmed.push(id);
    });
    if (confirmed.length) recordEpisodeSync(confirmed);
  }

  async function readEpisodeWriteResult(context: CollectionOperationContext, allowFallback: boolean, canContinue?: () => boolean) {
    const scope = createBgmApiRelayScope(allowFallback ? "" : "official");
    if (canContinue) scope.canContinue = canContinue;
    // A suspended tab can miss the token notification both during a lock
    // wait and while the server is answering. Never publish the old account.
    const checkSession = async () => {
      const same = state.confirmCurrentSession ? await state.confirmCurrentSession()
        : await readValueFresh(STORAGE.token, "") === context.token;
      if (!same || !isCollectionOperationContextCurrent(context)) throw new Error("账号或页面已变化，已停止核对章节进度。");
    };
    try {
      await checkSession();
      const page = await bgmRequestPagedData(`/v0/users/-/collections/${context.subjectId}/episodes?episode_type=0`, {
        auth: true, authToken: context.token, dedup: false, pageSize: 200, relayScope: scope, maxRetries: 0,
        beforeNextPage: checkSession,
        withoutProgressLock: context.progressRetry?.withoutProgressLock,
      });
      await checkSession();
      if (page.notFound) throw new Error("无法确认当前的观看进度。");
      return page.data;
    } finally {
      finishBgmApiRelayScope(scope);
    }
  }

  // A second operation may start after the previous queue drained but
  // before its scheduled read. Only inherit uninterrupted acknowledgements
  // for the same page, subject and account, never a superseded snapshot.
  function getPendingEpisodeProgress(writes: CollectionWriteState, owner = state.collectionRefreshContext): Map<number, WatchedStatus> | undefined {
    const snapshot = owner?.progressRefresh;
    // A collection edit advances the write version without altering the
    // episodes. A different episode operation always takes over the owner.
    const editing = owner === state.collectionEditContext && !owner?.deleting;
    if (!snapshot || (!editing && writes.version + writes.count !== snapshot.version)
      || writes.readSeq !== snapshot.readSeq || writes.publishedRead !== snapshot.publishedRead
      || !isCollectionOperationContextCurrent(owner)) return;
    if (expireEpisodeAcknowledgements(snapshot)) {
      // Keep the live map for a pending reply, without overriding a
      // newer remote edit with the expired IDs.
      const automatic = state.autoEpisodeSyncing;
      const manual = state.manualProgressWrites?.get(`${owner.accountVersion}:${owner.subjectId}`);
      if (!editing || (manual?.progress !== snapshot && (!automatic || automatic.progress !== snapshot))) return;
    }
    return snapshot.confirmed;
  }

  function inheritPendingEpisodeProgress(queue: ManualProgressQueue, writes: CollectionWriteState): EpisodeAcknowledgements {
    if (queue.progress) return queue.progress;
    const pending = getPendingEpisodeProgress(writes);
    // An intervening collection edit can own the refresh while still sharing
    // the automatic mark's live map. Don't copy it before the PATCH settles.
    const automatic = state.autoEpisodeSyncing;
    if (automatic && automatic.writing && automatic.applied && automatic.progress && isCollectionOperationContextCurrent(automatic)
      && (automatic === state.collectionRefreshContext || (pending && pending === automatic.progress.confirmed))) {
      queue.progress = automatic.progress;
    } else {
      const snapshot = pending && state.collectionRefreshContext?.progressRefresh;
      queue.progress = {
        confirmed: new Map(pending), createdAt: snapshot?.createdAt ?? Date.now(),
        verifiedEarlier: snapshot?.verifiedEarlier, changedElsewhere: snapshot?.changedElsewhere,
      };
    }
    return queue.progress;
  }

  // Only a read contradicting both sets of changes may predate the
  // verification. A later edit to an older episode alone must stay visible.
  function needsEpisodeProgressRecheck(snapshot: NonNullable<CollectionOperationContext["progressRefresh"]>,
    rows: CollectionState["episodeCollections"]): boolean {
    if (!snapshot.verifiedEarlier?.size || !snapshot.confirmed.size) return false;
    const remote = new Map(rows.map(row => [row.episode.id, row.type]));
    const differs = ([id, type]: [number, WatchedStatus]) => (remote.get(id) ?? 0) !== type;
    return [...snapshot.confirmed].some(differs)
      && [...snapshot.verifiedEarlier].some(entry => !snapshot.confirmed.has(entry[0]) && differs(entry));
  }

  // Overlay only changes not yet reflected by this GET. A matching row
  // retires the acknowledgement so another tab's later edits can appear.
  function reconcileEpisodeProgress(writes: CollectionWriteState, readSeq: number | null,
    scheduled?: ReadonlyMap<number, WatchedStatus>, queue?: ManualProgressQueue, rechecked = false): void {
    const owner = state.collectionRefreshContext;
    // A read started just before expiry can publish after it.
    const snapshot = owner?.progressRefresh;
    const now = Date.now();
    if (snapshot && scheduled === snapshot.confirmed) expireEpisodeAcknowledgements(snapshot, now);
    if (queue?.progress) expireEpisodeAcknowledgements(queue.progress, now);
    const pending = new Map(scheduled);
    queue?.progress?.confirmed.forEach((type, id) => pending.set(id, type));
    const remote = new Map(state.episodeCollections.map(row => [row.episode.id, row.type]));
    // A replica that lagged this read can lag the next mark too. Keep
    // matching IDs as evidence for a fresh check, never as local overrides.
    const verifiedEarlier = rechecked ? new Map<number, WatchedStatus>() : undefined;
    if (verifiedEarlier) {
      owner?.progressRefresh?.verifiedEarlier?.forEach((type, id) => {
        if ((remote.get(id) ?? 0) === type) verifiedEarlier.set(id, type);
      });
    }
    for (const [id, type] of pending) {
      if ((remote.get(id) ?? 0) !== type) {
        // A later action in another tab can supersede our acknowledgement.
        // Follow the complete read for that episode only. A lagging replica
        // still needs an explicit target before we can forget the conflict.
        if (!snapshot?.changedElsewhere?.has(id) || scheduled !== snapshot.confirmed) continue;
        markEpisodeProgressConflict(writes, id, type, writes.progressStale?.acknowledged);
      } else verifiedEarlier?.set(id, type);
      pending.delete(id);
      queue?.progress?.confirmed.delete(id);
    }
    // Only a published read supersedes a previous acknowledgement. A
    // newer request sharing this snapshot may yet fail or return a 404.
    if (owner && readSeq !== null && (writes.readSeq === readSeq || scheduled)) {
      owner.progressRefresh = pending.size || verifiedEarlier?.size ? {
        version: writes.version, readSeq: writes.readSeq, publishedRead: readSeq, confirmed: pending, verifiedEarlier,
        createdAt: scheduled && owner.progressRefresh ? owner.progressRefresh.createdAt : queue?.progress?.createdAt ?? Date.now(),
      } : undefined;
    }
    if (pending.size) applyLocalEpisodeProgress(pending);
  }

  async function applyProgressTarget(count: number, context: CollectionOperationContext, queue: ManualProgressQueue,
    episodeIds: readonly number[]): Promise<void> {
    if (queue.latest !== context || !isCollectionOperationContextCurrent(context) || state.collectionEditContext?.deleting) return;
    ensureCollectionForEpisodeSync();
    const writes = getCollectionWriteState(context.subjectId, context.accountVersion);
    const progress = inheritPendingEpisodeProgress(queue, writes);
    const wantedDone = new Set(episodeIds.slice(0, count));
    const uncertainAttempts = new Set<number>();
    const deletionVersion = writes.deletionVersion;
    const active = () => isCollectionOperationContextCurrent(context) && hasCollection()
      && deletionVersion === writes.deletionVersion && !state.collectionEditContext?.deleting;
    // A lost reply can leave either batch committed. Never use the old snapshot
    // for a queued target, even if the previous queue has already drained.
    const readBack = async (manual = false) => {
      const version = writes.version;
      const publishedRead = writes.publishedRead;
      const stale = writes.progressStale;
      const remote = writes.remoteProgressVersion;
      // An immediate check after a failed write never prompts again. A new
      // manual save may use the normal, explicitly authorized fallback.
      queue.verifying = true;
      try {
        const rows = await readEpisodeWriteResult(context, manual);
        if (manual && active() && state.catchUpEpisodeChange) {
          // A full GET covers missing local storage but cannot settle a
          // competing event that overtook the verification itself.
          if (await state.catchUpEpisodeChange() === false) return false;
        }
        if (!active() || queue.latest !== context) return false;
        if (writes.count || version !== writes.version || publishedRead !== writes.publishedRead
          || (stale !== writes.progressStale && (!context.progressRetry?.resumed || remote !== writes.remoteProgressVersion))
          || state.collectionRefreshContext !== context) return false;
        const recovery = writes.recoveredProgress;
        const previous = manual && (writes.progressMissing || writes.unverifiedEpisodes?.size || recovery)
          ? state.episodeCollections : null;
        state.episodeCollections = rows;
        delete writes.recoveredProgress;
        writes.progressMissing = false;
        delete writes.progressStale;
        writes.progressReadBarrier = writes.readSeq;
        expireEpisodeAcknowledgements(progress);
        const verifiedEarlier = new Map<number, WatchedStatus>();
        progress.verifiedEarlier = verifiedEarlier;
        // Retire reflected older writes before adding newly verified ones.
        // A later GET can then show another tab's edits to those episodes.
        progress.confirmed.forEach((type, id, confirmed) => {
          if (getEpisodeCollectionType(id) !== type) {
            // Another page may have undone our mark, or the replica may be
            // behind. Keep this uncertainty across rejected or partial saves
            // until a read confirms the old write or a new one supersedes it.
            if (manual && stale) {
              const changed = progress.changedElsewhere?.has(id) || stale.carried?.has(id);
              markEpisodeProgressConflict(writes, id, type, changed ? stale.acknowledged : undefined);
              confirmed.delete(id);
            }
            return;
          }
          if (!manual) verifiedEarlier.set(id, type);
          confirmed.delete(id);
        });
        // Keep an unacknowledged batch if the read could still predate it.
        // Only a new, explicit target may supersede those outstanding IDs.
        acknowledgeEpisodeWrites(writes, queue);
        // A lock orders PATCHes but cannot make a replica catch up. An
        // explicit target must cover a conflicting ID even if the old GET
        // looks like a no-op. Never use the notification as a server read.
        const external = stale?.acknowledged;
        if (manual && external?.confirmed.size && !expireEpisodeAcknowledgements(external)) {
          const reported = new Map(rows.map(row => [row.episode.id, row.type]));
          for (const [id, type] of external.confirmed) {
            const seen = reported.get(id) ?? 0;
            if ((seen === 0 || seen === 2) && seen !== type) markEpisodeProgressConflict(writes, id, type);
          }
        }
        // A lost response has no authority over the display or history.
        // If the server could still reflect the pre-write state, include
        // this ID only in the user's explicit target, never a passive retry.
        if (manual && context.progressRetry?.attempts) {
          for (const [id, type] of context.progressRetry.attempts) {
            const seen = getEpisodeCollectionType(id);
            if ((seen === 0 || seen === 2) && seen !== type) uncertainAttempts.add(id);
          }
        }
        // A full refresh may already have recovered one watch while another
        // reply is still missing. An older empty replica cannot undo it or
        // justify repeating it. Keep explicit remote statuses and lost undos.
        if (previous) {
          const reported = new Set(rows.filter(row => row.type !== 0).map(row => row.episode.id));
          for (const { episode, type } of previous) {
            const id = episode.id;
            if (type !== 2 || reported.has(id) || progress.confirmed.has(id) || writes.unverifiedEpisodes?.has(id)) continue;
            // A change since recovery may really have undone this watch.
            // Let an explicit mark restore it, or include it in the reset.
            if (!stale || stale === recovery?.stale || !wantedDone.has(id)) progress.confirmed.set(id, 2);
          }
        }
        // A lagging read for one lost reply must not undo acknowledged
        // changes to other episodes in the same manual queue.
        applyLocalEpisodeProgress(progress.confirmed);
        return true;
      } catch (_) {
        return false;
      } finally {
        queue.verifying = false;
      }
    };
    if (writes.unverifiedEpisodes?.size || writes.progressMissing || writes.progressStale) {
      state.collectionRefreshContext = context;
      queue.refreshOwner = context;
      const checking = "正在核对章节进度...";
      setBusy(checking, context);
      const verified = await readBack(true);
      if (state.busyOwner === context) {
        state.busy = false;
        state.busyOwner = null;
        if (state.message === checking) state.message = "";
      }
      if (!verified || state.collectionRefreshContext !== context || queue.latest !== context || !active()) {
        if (queue.latest === context && active()) {
          handleCollectionOperationFailure(context, checking, new Error("当前章节进度无法确认，请刷新后重试。"));
        }
        return;
      }
      // A direct or automatic-relay preflight can span a binding change
      // just like a manual relay decision. Check before the next mutation.
      if (context.progressRetry) context.progressRetry.resumed = true;
    }
    const episodes = getNormalEpisodes();
    if (episodes.length !== episodeIds.length || episodes.some((ep, index) => ep.id !== episodeIds[index])) {
      throw new Error("章节列表已变化，请重新输入观看进度。");
    }
    cancelPendingAutoWatch(episodeIds.slice(count));
    const toDone: number[] = [];
    const toUndone: number[] = [];

    for (const ep of episodes) {
      const episodeId = Number(ep.id);
      const isDone = getEpisodeCollectionType(episodeId) === 2;
      const uncertain = writes.unverifiedEpisodes?.has(episodeId) || uncertainAttempts.has(episodeId);
      if (wantedDone.has(episodeId) && (!isDone || uncertain)) toDone.push(episodeId);
      if (!wantedDone.has(episodeId) && (isDone || uncertain)) toUndone.push(episodeId);
    }

    // Even a no-op reset clears local fragments and retires older retries.
    if (!toDone.length && !toUndone.length && (count === 0 || state.notifyEpisodeChange)
      && context.progressRetry?.revalidateBinding && !await context.progressRetry.revalidateBinding()) return;

    // Never expose cleared fragments before cancelling older samples,
    // or erase a new watch queued after the cancellation. The same short
    // lock covers both local writes, never the PATCH or a recovery GET.
    const cleanupFailure = "未能清除本地分段记录，请重新输入 0 重试。";
    let cleanupError = "", switched = false;
    const accountId = state.accountId;
    const commitReset = (changed?: readonly number[], snapshot?: unknown, bridge?: Promise<void>) => withBindingsLock(async () => {
      // The URL may change after the 204 while we wait for this lock.
      // Release it before waiting for the bridge and announce only once.
      let cleanupStarted = false;
      const interrupted = () => !cleanupStarted && bridge !== context.progressRetry?.tracking?.ready;
      if (interrupted()) return true;
      const held: Platform["withBindingsLock"] = task => task();
      const next = context.progressRetry?.tracking?.successor;
      const current = () => state.accountId === accountId && queue.latest === context && (active()
        || Boolean(next && state.collectionRefreshContext === next && isCollectionOperationContextCurrent(next)
          && !state.collectionEditContext?.deleting && deletionVersion === writes.deletionVersion
          && (!state.collectionStatusKnown || hasCollection())));
      if (accountId && accountId > 0 && current()) {
        try {
          if (snapshot === null) throw new Error(cleanupFailure);
          // Once the mutation starts, keep the lock until the matching
          // cancellation has been published, even if the URL changes now.
          const beginCleanup = () => {
            if (!current()) return false;
            cleanupStarted = true;
            return true;
          };
          const cleared = await clearCollectionSegmentProgressForSubject(context.subjectId, accountId, beginCleanup, async () => {
            if (!current()) return false;
            if (next && !await isManualProgressBindingCurrent(next, undefined, undefined, held)) return false;
            if (state.catchUpEpisodeChange && !await state.catchUpEpisodeChange()) {
              throw new Error("无法核对最新收藏状态。");
            }
            if (!current()) return false;
            switched = await readValueFresh(STORAGE.token, "") !== context.token;
            return !switched && current();
          }, held, snapshot);
          // Even an already-zero count may have removed split records.
          // A URL change during that write must not let a queued crossing
          // recreate them. Only the local notice may outlive this route.
          if (cleared && !changed && context.progressRetry) {
            context.progressRetry.canPublishCleanup = () => state.accountId === accountId && state.token === context.token
              && state.accountVersion === context.accountVersion && deletionVersion === writes.deletionVersion;
          }
        } catch (_) {
          cleanupError = cleanupFailure;
        }
      }
      if (interrupted()) return true;
      if (changed) await state.notifyEpisodeChange?.(context, changed, 0, episodeIds, false, held);
      else if (!switched && episodeIds.length && (current() || context.progressRetry?.canPublishCleanup?.())) {
        await state.notifyEpisodeChange?.(context, episodeIds, undefined, undefined, false, held);
      }
      return false;
    }).catch(() => { cleanupError = cleanupFailure; return false; });
    const publishReset = async (changed?: readonly number[]) => {
      const snapshot = await context.progressRetry?.segmentSnapshot;
      // Each metadata refresh can finish while we wait for storage. Release
      // the lock before waiting for the latest bridge, never replay a mutation.
      let tracking = context.progressRetry?.tracking;
      for (;;) {
        if (tracking) await tracking.ready.catch(() => {});
        if (!await commitReset(changed, tracking ? snapshot ?? null : snapshot, tracking?.ready)) break;
        tracking = context.progressRetry?.tracking;
      }
      // The old operation can no longer render its warning after a
      // tracking rewrite. The replacement still owns this same reset.
      const next = tracking?.successor;
      if (cleanupError && !state.error && next && state.collectionRefreshContext === next
        && isCollectionOperationContextCurrent(next) && deletionVersion === writes.deletionVersion
        && !state.collectionEditContext?.deleting && (!state.collectionStatusKnown || hasCollection())) {
        state.error = cleanupError;
        render();
      }
    };
    if (count === 0 && context.progressRetry) context.progressRetry.publishReset = publishReset;

    // Each PATCH commits independently. Keep the first batch even if the
    // second fails, and leave unrelated automatic marks intact.
    const commit = (ids: number[], type: WatchedStatus) => {
      confirmEpisodeProgress(progress, ids, type);
      applyLocalEpisodeProgress(progress.confirmed);
    };
    let message = "正在标记已看章节...";
    let batchType: WatchedStatus = 2;
    // Own the foreground operation here. A superseded rejection must never
    // reach the click handler's showError after the next queued save starts.
    try {
      if (toDone.length) {
        setBusy(message, context);
        if (!await patchEpisodes(toDone, 2, "", false, context, undefined, toUndone.length ? undefined : episodeIds) || !active()) return;
        commit(toDone, 2);
      }
      if (toUndone.length && queue.latest === context) {
        batchType = 0;
        message = "正在取消多余章节...";
        setBusy(message, context);
        if (!await patchEpisodes(toUndone, 0, "", false, context, undefined, episodeIds) || !active()) return;
        commit(toUndone, 0);
      }
    } catch (error) {
      // A final lost response is also recoverable if a complete read confirms
      // the requested target. Never replay an ambiguous PATCH on its own.
      if (context.progressRetry?.stopped) {
        if (queue.latest === context && active()) handleCollectionOperationFailure(context, message, context.progressRetry.stopped);
        return;
      }
      const uncertain = isEpisodeWriteUncertain(error);
      const verified = uncertain && queue.latest === context && await readBack();
      // A newer count can take over during the GET. Keep the uncertain
      // batch visible to that count even if this page goes away.
      // A relay wait already published the attempt before releasing
      // its lock. Never overwrite a newer decision from another page.
      if (uncertain && !verified && !context.progressRetry?.released) {
        const ids = batchType === 2 ? toDone : toUndone;
        await state.notifyEpisodeChange?.(context, ids, batchType === 2 ? "maybe-watched" : "maybe-reset");
      }
      if (!active()) return;
      // Other unwatched statuses also count as unfinished, but only type 0
      // (or an absent row) acknowledges an explicit reset.
      const complete = verified && !episodes.some(ep =>
        writes.unverifiedEpisodes?.has(ep.id) || wantedDone.has(ep.id) !== (getEpisodeCollectionType(ep.id) === 2));
      // The read can confirm a lost response before the next tab gets
      // the progress lock. Publish only the IDs verified for this PATCH,
      // replacing any older, opposite receipts just as a normal reply does.
      if (verified && queue.latest === context) {
        const changed = (batchType === 2 ? toDone : toUndone).filter(id =>
          !writes.unverifiedEpisodes?.has(id) && getEpisodeCollectionType(id) === batchType);
        if (complete && count === 0) await publishReset(changed);
        else if (changed.length) await state.notifyEpisodeChange?.(context, changed, batchType, complete ? episodeIds : undefined);
        else await state.notifyEpisodeChange?.(context);
        if (!active()) return;
      }
      if (queue.latest === context && !complete) {
        handleCollectionOperationFailure(context, message, error);
        return;
      }
    }
    const unchanged = !toDone.length && !toUndone.length;
    // An explicit target also cancels older retries when the count was already correct.
    if (unchanged && queue.latest === context) {
      if (count === 0) await publishReset();
      else if (episodeIds.length) await state.notifyEpisodeChange?.(context, episodeIds);
      if (queue.latest !== context || !active()) return;
      if (context.progressRetry?.stopped) throw context.progressRetry.stopped;
    }
    if (!active()) return;
    if (switched && queue.latest === context) {
      handleCollectionOperationFailure(context, message, new Error("账号已切换，已保留原账号的本地分段记录。请刷新后核对进度。"));
      return;
    }
    if (unchanged) {
      if (queue.latest !== context) return;
      state.message = `章节进度已经是 ${count}/${episodes.length}。`;
      state.error = cleanupError;
      render();
      return;
    }
    if (state.busyOwner === context) {
      state.busy = false;
      state.busyOwner = null;
      if (queue.latest === context) state.error = cleanupError;
      if (state.message === message) {
        state.message = queue.latest !== context ? "" : state.collectionRefreshContext === context
          ? `章节进度已提交为 ${count}/${episodes.length}。` : "章节进度已提交。";
      }
    }
    if (queue.latest !== context) return;
    render();
    if (state.collectionRefreshContext !== context) return;
    // This one follow-up GET may lag the acknowledged PATCH. Keep only
    // confirmed changes and yield to any intervening read or write.
    const confirmed = new Map(progress.confirmed);
    const { version, readSeq, publishedRead } = writes;
    context.progressRefresh = { ...progress, version: version + writes.count, readSeq, publishedRead, confirmed };
    window.setTimeout(async () => {
      // An earlier rating can outlive the delay. Start the GET with a
      // stable write version, then only if this batch still owns the read.
      if (writes.idle) await writes.idle;
      if (!active() || state.collectionRefreshContext !== context || getPendingEpisodeProgress(writes) !== confirmed) return;
      loadSubjectBundle(null, confirmed, cleanupError).catch(showError);
    }, 900);
  }

  async function toggleEpisode(episodeId: number, isDone: boolean): Promise<void> {
    ensureToken();
    ensureCollectionForEpisodeSync();
    const context = captureCollectionOperationContext();
    const key = `${context.accountVersion}:${context.subjectId}`;
    const queues = state.manualProgressWrites;
    const queue: ManualProgressQueue = queues.get(key) ?? { latest: context, tail: null };
    queues.set(key, queue);
    const singles = queue.singles ??= new Set();
    const run = async () => {
      if (queues.get(key) !== queue || !isCollectionOperationContextCurrent(context) || state.collectionEditContext?.deleting) return false;
      // A refresh ahead of the batch can remove a queued toggle's target.
      // Reordering alone is safe because the click specified an episode ID.
      if (!getNormalEpisodes().some(ep => ep.id === episodeId)) throw new Error("章节列表已变化，请重新选择章节。");
      if (isDone) cancelPendingAutoWatch([episodeId]);
      return patchEpisodes([episodeId], isDone ? 0 : 2, isDone ? "正在取消章节标记..." : "正在标记章节看过...", true, context);
    };
    const current = queue.tail ? queue.tail.then(run, run) : run();
    singles.add(current);
    try {
      await current;
    } finally {
      singles.delete(current);
      finishManualProgressQueue(key, queue);
    }
  }

  async function patchEpisodes(episodeIds: number[], type: WatchedStatus, message: string, reload = true,
    context = captureCollectionOperationContext(), canContinue?: () => boolean, batchIds?: readonly number[]): Promise<boolean> {
    if (!isCollectionOperationContextCurrent(context) || state.collectionEditContext?.deleting) return false;
    if (!state.subjectId) throw new Error("请先绑定 Bangumi 条目");
    ensureCollectionForEpisodeSync();
    if (!episodeIds.length) {
      if (reload) await loadSubjectBundle();
      return isCollectionOperationContextCurrent(context);
    }
    const writes = getCollectionWriteState(context.subjectId, context.accountVersion);
    const deletionVersion = writes.deletionVersion;
    const manual = state.manualProgressWrites?.get(`${context.accountVersion}:${context.subjectId}`);
    // Automatic retries run in a new request after the cooldown. A lost
    // previous reply still needs verification, without blocking a manual save.
    const id = episodeIds[0];
    if (state.autoEpisodeSyncing === context && episodeIds.length === 1 && writes.unverifiedEpisodes?.get(id) === type) {
      const owner = state.collectionRefreshContext;
      const version = writes.version;
      const published = writes.publishedRead;
      const current = () => state.autoEpisodeSyncing === context && (!canContinue || canContinue()) && isCollectionOperationContextCurrent(context)
        && !state.collectionEditContext?.deleting && hasCollection() && state.collectionRefreshContext === owner
        && !state.manualProgressWrites?.has(`${context.accountVersion}:${context.subjectId}`)
        && !writes.count && writes.version === version && writes.publishedRead === published && writes.deletionVersion === deletionVersion;
      if (!current()) return false;
      try {
        const progress = await readEpisodeWriteResult(context, true, canContinue);
        if (!current()) return false;
        if (progress.some(row => row.episode.id === id && row.type === type)) {
          writes.unverifiedEpisodes.delete(id);
          writes.progressReadBarrier = writes.readSeq;
          state.collectionRefreshContext = context;
          if (type === 2 && !writes.acknowledgedConflicts?.delete(id)) recordEpisodeSync(episodeIds);
          return true;
        }
      } catch (error) {
        if (!current()) return false;
        throw error;
      }
    }
    const automatic = state.autoEpisodeSyncing === context ? state.autoEpisodeSyncing : null;
    const manualMark = type === 2 && state.autoEpisodeSyncing !== context ? manual : undefined;
    // A click can also be queued behind another tab's batch. Retain its
    // priority over a threshold crossing for the same episode in either order.
    if (manualMark) (manualMark.marking ??= new Map()).set(context, episodeIds);
    let release: (() => void) | undefined;
    const attempt = type === 2 ? "maybe-watched" : "maybe-reset";
    const wait = context.progressRetry?.withoutProgressLock;
    let withoutProgressLock: BgmRequestOptions["withoutProgressLock"] = wait && (async ask => {
      // A missing PATCH reply can already be committed. Tell the next
      // lock holder to read the server before diffing its own target.
      const signal = await state.notifyEpisodeChange?.(context, episodeIds, attempt, undefined, true);
      if (context.progressRetry) context.progressRetry.signal = signal;
      try {
        return await wait(ask);
      } catch (error) {
        // A failed lock request or storage read cannot prove the result.
        writes.progressStale = { ...writes.progressStale };
        throw error;
      }
    });
    // The transport orders overlapping PATCHes, but an earlier single can
    // still be verifying its reply or waiting to retry. A newer accepted
    // or uncertain write retires that reply. A definite rejection does not.
    const replies = writes.pendingEpisodeReplies ??= new Set();
    const earlier = [...replies].filter(reply => episodeIds.includes(reply.id));
    const reply = { id, superseded: false, waitingForRelay: false };
    if (episodeIds.length === 1) replies.add(reply);
    const retireEarlier = () => {
      for (const previous of earlier) previous.superseded = true;
    };
    let submitted: Promise<unknown> | undefined;
    try {
      // Batches already hold the exclusive lock. Take a shared lock for a
      // click or playback mark before reserving the transport or announcing
      // an automatic write. The batch ahead of us may be on this very page.
      const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
      if (reload || automatic) {
        const name = "biligumi-connector-progress-v1:" + context.subjectId;
        // Tabs may show opposite controls for the same episode. Acquire in
        // subject-then-episode order so a late mark cannot undo a newer
        // click, while different episodes can still proceed in parallel.
        const acquire = !locks?.request ? null : () => new Promise<() => void>((resolve, reject) => {
          locks.request(name, { mode: "shared" }, () =>
            locks.request(name + ":" + id, { mode: "exclusive" }, () => new Promise<void>(unlock => resolve(unlock)))
          ).catch(reject);
        });
        const current = () => !reply.superseded && deletionVersion === writes.deletionVersion
          && isCollectionOperationContextCurrent(context) && !state.collectionEditContext?.deleting && hasCollection()
          && (!automatic || (state.autoEpisodeSyncing === context && !automatic.failureCancelled && (!canContinue || canContinue())
            && getEpisodeCollectionType(id) !== 2));
        if (acquire) release = await acquire();
        if (state.catchUpEpisodeChange) {
          // A later sample can try again after a transient local read error.
          if (!current()) return false;
          const checked = await state.catchUpEpisodeChange();
          if (!current() || (automatic && !checked)) return false;
          if (checked === false) throw new Error("其他标签页的收藏或进度已变化，请核对后重试。");
        }
        if (acquire) {
          if (!current()) return false;
          if (automatic) {
            const marking = state.manualProgressWrites?.get(`${context.accountVersion}:${context.subjectId}`)?.marking;
            if (marking) for (const ids of marking.values()) if (ids.includes(id)) return false;
          }
          if (!getNormalEpisodes().some(ep => ep.id === id)) {
            if (automatic) return false;
            throw new Error("章节列表已变化，请重新选择章节。");
          }
        }
        // The user can leave the relay prompt open indefinitely. Rejoin
        // the queue and validate the operation again before any replay.
        withoutProgressLock = async ask => {
          reply.waitingForRelay = true;
          // Just like a batch, a lost single-episode reply may already
          // have changed the server. Announce uncertainty before unlocking.
          const accountId = state.accountId;
          const sent = await state.notifyEpisodeChange?.(context, episodeIds, attempt, undefined, true);
          // A failed notification may leave an older reset in storage.
          // Snapshot it before unlocking so it cannot retire a newer click.
          const before = sent ?? (accountId && state.notifyEpisodeChange
            ? await readValueFresh(STORAGE.episodeChange, "").catch(() => undefined) : undefined);
          release?.();
          release = undefined;
          const choice = await ask();
          if (choice === "cancel" || !current()) return "cancel";
          // If the lock is unavailable the original PATCH is still uncertain.
          if (acquire) {
            release = await acquire().catch(() => undefined);
            if (!release || !current()) return "cancel";
          }
          if (accountId && state.accountId === accountId && before !== undefined) {
            // Storage can already contain a later reset while the tab's
            // change listener is still suspended. A batch covers the IDs
            // it left unchanged as well as the episodes in its PATCH.
            const latest = await readValueFresh(STORAGE.episodeChange, "").catch(() => null);
            if (latest == null || !current()) return "cancel";
            const [subject, sender, , account, affected, , unchanged] = latest.split("|");
            if ((sent && isEpisodeRetrySuperseded(sent, latest)) || (latest !== before && sender && subject === String(context.subjectId)
              && account === String(accountId) && [affected, unchanged].some(list => list?.split(",").includes(String(id))))) {
              writes.progressStale = { ...writes.progressStale };
              reply.superseded = true;
              cancelPendingAutoWatch(episodeIds);
              return "cancel";
            }
          }
          if (!getNormalEpisodes().some(ep => ep.id === id)) return "cancel";
          reply.waitingForRelay = false;
          return choice;
        };
      }
      if (manual && !automatic) {
        manual.refreshOwner = context;
        inheritPendingEpisodeProgress(manual, writes);
      }
      if (manual && automatic && manual.progress === automatic.progress) manual.refreshOwner = context;
      state.collectionRefreshContext = context;
      if (message) setBusy(message, context);
      if (automatic) automatic.writing = true;
      state.captureEpisodeWriter?.(context);
      const request = bgmRequest(`/v0/users/-/collections/${context.subjectId}/episodes`, {
        method: "PATCH",
        auth: true,
        authToken: context.token,
        body: { episode_id: episodeIds, type },
        canContinue,
        withoutProgressLock,
        validateEpisodeProgress: rows => context.progressRetry?.validateEpisodeProgress?.(rows),
        revalidateBinding: automatic ? automatic.revalidateBinding : context.progressRetry?.revalidateBinding
          ?? (async authorize => !reply.superseded && isManualProgressBindingCurrent(context, bound => bound && !reply.superseded
            && deletionVersion === writes.deletionVersion && !state.collectionEditContext?.deleting
            && hasCollection() && getNormalEpisodes().some(ep => ep.id === id), authorize)),
        expectNoContent: true,
      });
      // A click and a playback mark on different episodes may both be
      // in flight. Keep both replies available to a tracking-only refresh.
      const pending = automatic || manual;
      if (pending) {
        // Only remove fragments present when this reset started. A
        // different player can earn a new fragment before the reply.
        if (type === 0 && context.progressRetry?.publishReset && state.accountId) {
          context.progressRetry.segmentSnapshot = readJsonValueFresh(STORAGE.collectionSegmentProgress, {}).catch(() => null);
        }
        submitted = request;
        (pending.submitted ??= new Map()).set(submitted, {
          ids: episodeIds, type, current: () => !reply.superseded && deletionVersion === writes.deletionVersion,
          finalTarget: !!batchIds,
        });
      }
      if (automatic) await Promise.resolve(request).finally(() => automatic.trackingReady);
      else await request;
      if (reply.superseded || deletionVersion !== writes.deletionVersion) return false;
      retireEarlier();
      // A waiting retry can acquire our lock before an asynchronous
      // notification reaches storage. Publish the newer target first.
      if (type === 0 && context.progressRetry?.publishReset) await context.progressRetry.publishReset(episodeIds);
      else if (state.notifyEpisodeChange) await state.notifyEpisodeChange(context, episodeIds, type, batchIds);
      if (reply.superseded || deletionVersion !== writes.deletionVersion) return false;
    } catch (error) {
      if (reply.superseded || deletionVersion !== writes.deletionVersion) return false;
      // An interrupted first check did not send a request. Let the next
      // sample retry without opening the automatic progress circuit.
      if (automatic && error instanceof Error && "progressCheckInterrupted" in error && error.progressCheckInterrupted) return false;
      if (isEpisodeWriteUncertain(error)) {
        retireEarlier();
        const pending = writes.unverifiedEpisodes ??= new Map();
        const queue = state.manualProgressWrites?.get(`${context.accountVersion}:${context.subjectId}`);
        for (const id of episodeIds) {
          pending.set(id, type);
          writes.acknowledgedConflicts?.delete(id);
          // Only a real read can resolve a newer ambiguous change to this ID.
          queue?.progress?.confirmed.delete(id);
        }
        // A batch verifies under its own lock. A single click or automatic
        // mark has no immediate read, so publish uncertainty before unlock.
        if (!reply.waitingForRelay && !context.progressRetry?.released
          && (!context.progressRetry || !isCollectionOperationContextCurrent(context))) {
          await state.notifyEpisodeChange?.(context, episodeIds, attempt);
        }
      }
      if (!isCollectionOperationContextCurrent(context)) return false;
      if (message) return handleCollectionOperationFailure(context, message, error);
      throw error;
    } finally {
      if (submitted) (automatic || manual)?.submitted?.delete(submitted);
      release?.();
      context.finishEpisodeReceipt?.();
      replies.delete(reply);
      manualMark?.marking?.delete(context);
      if (reply.superseded && state.busyOwner === context) {
        state.busy = false;
        state.busyOwner = null;
        if (state.message === message) state.message = "";
        render();
      }
    }
    if (!isCollectionOperationContextCurrent(context) || !hasCollection() || deletionVersion !== writes.deletionVersion) return false;
    const pending = writes.unverifiedEpisodes;
    if (pending) for (const id of episodeIds) {
      pending.delete(id);
      writes.acknowledgedConflicts?.delete(id);
    }
    if (manualMark) cancelPendingAutoWatch(episodeIds);
    if (type === 2) recordEpisodeSync(episodeIds);
    if (reload) {
      const queue = state.manualProgressWrites?.get(`${context.accountVersion}:${context.subjectId}`);
      if (queue?.progress) confirmEpisodeProgress(queue.progress, episodeIds, type);
      for (const id of episodeIds) applySingleEpisodeProgress(id, type);
      // When another mark shares these acknowledgements, its transport must
      // settle before we can snapshot the write version for a conflict check.
      if (queue?.progress?.verifiedEarlier?.size && !queue.tail && state.collectionRefreshContext === context && writes.idle) {
        await writes.idle;
        if (!isCollectionOperationContextCurrent(context) || deletionVersion !== writes.deletionVersion) return false;
      }
      // A waiting batch needs the acknowledged change, not an immediate GET
      // that can still reflect the pre-toggle progress.
      if (state.collectionRefreshContext === context && !queue?.tail) {
        // A tracking rewrite can supersede this GET after the PATCH has
        // succeeded. Publish the acknowledged IDs before the read begins.
        const progress = queue?.progress;
        if (!writes.count && progress?.confirmed.size) {
          const { version, readSeq, publishedRead } = writes;
          context.progressRefresh = Object.assign(progress, { version, readSeq, publishedRead });
        }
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

  // Callers deliberately do not await local history. A PATCH is already
  // confirmed and its progress must not wait for another storage operation.
  async function recordEpisodeSync(episodeIds: number[]): Promise<void> {
    try {
      // Capture the confirmed writer before the storage lock can suspend us.
      // Never assign a signed-in watch to an unowned legacy record.
      const accountId = state.accountId;
      if (state.token && !accountId) return;
      const byId = new Map(getNormalEpisodes().map((ep) => [Number(ep.id), ep]));
      const syncedAt = Date.now();
      const subjectId = state.subjectId;
      const subjectName = state.subject ? displaySubjectName(state.subject) : "";
      const additions: SyncHistory[string][] = [];
      for (const id of episodeIds) {
        const episodeId = Number(id);
        const ep = byId.get(episodeId);
        if (!ep) continue;
        const sort = getEpisodeSortValue(ep);
        additions.push({ ...(accountId ? { accountId } : {}), subjectId, episodeId,
          episodeSort: Number.isFinite(sort) ? sort : null, subjectName, syncedAt });
      }
      if (!additions.length) return;

      const local = pruneSyncHistory({ ...state.syncHistory }, additions);
      state.syncHistory = local;
      await withBindingsLock(async () => {
        // A stale tab must never reinsert pruned history or overwrite a
        // different tab's confirmations with its own startup snapshot.
        const stored = await readJsonValueFresh(STORAGE.syncHistory, {}) as Record<string, unknown>;
        const merged = pruneSyncHistory(stored, additions);
        await writeJsonValueAsync(STORAGE.syncHistory, stored);
        if (state.syncHistory === local && state.accountId === accountId) state.syncHistory = merged;
      });
    } catch (_) {
      // Never replay a successful progress update because local history failed.
    }
  }

  function pruneSyncHistory(stored: Record<string, unknown>, additions: SyncHistory[string][]): SyncHistory {
    // Keep unrecognized records and untouched legacy fields on disk. Only
    // validated entries participate in the in-memory view and the size cap.
    const history = normalizeStoredMap(stored, initialSyncEntry);
    const prefix = (entry: SyncHistory[string]) => entry.accountId ? `account:${entry.accountId}:` : "";
    const identity = (entry: SyncHistory[string]) => `${prefix(entry)}${entry.subjectId}_id:${entry.episodeId}`;
    const existing = new Map(Object.entries(history).map(([key, entry]) => [identity(entry), key]));
    for (const entry of additions) {
      const id = identity(entry);
      let key = existing.get(id);
      if (key === undefined) {
        // Ordinary numbered episodes retain their original keys. An unknown
        // or reused number cannot displace another episode, including EP0.
        key = `${entry.subjectId}_${entry.episodeSort}`;
        if (entry.episodeSort === null || Object.hasOwn(stored, key)) key = id;
        // A damaged record can occupy even the ID-based fallback.
        for (let n = 1; Object.hasOwn(stored, key); n++) key = `${id}:${n}`;
        existing.set(id, key);
      } else if (history[key].syncedAt > entry.syncedAt) continue;
      history[key] = entry;
      stored[key] = { ...(stored[key] as object), ...entry };
    }
    const newest = Object.keys(history).reverse().sort((a, b) => history[b].syncedAt - history[a].syncedAt);
    for (const key of newest.slice(300)) {
      delete history[key];
      delete stored[key];
    }
    // The size limit covers the whole local store. Only publish this
    // account's entries to the active panel, including after a tab switch.
    for (const key of Object.keys(history)) {
      if (history[key].accountId !== additions[0]?.accountId) delete history[key];
    }
    return history;
  }

  function applyLocalEpisodeProgress(changes: ReadonlyMap<number, WatchedStatus>): void {
    const byId = new Map(state.episodeCollections.map((entry) => [Number(entry.episode && entry.episode.id), entry]));
    for (const ep of getNormalEpisodes()) {
      const episodeId = Number(ep.id);
      const type = changes.get(episodeId);
      if (type === undefined) continue;
      const existing = byId.get(episodeId);
      if (existing) {
        existing.type = type;
      } else {
        state.episodeCollections.push({ episode: ep, type, updated_at: 0 });
      }
    }
  }
