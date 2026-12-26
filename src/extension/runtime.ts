import type { DeleteBridgeTab } from "../types/deletion";
import type { BilibiliPageState } from "../types/inference";
import type { PublicCollectionUploads } from "../shared/collection-uploads";

export type {
  preloadChromeStorage, refreshChromeStorage, bindStorageMirrorUpdates, preloadBridgedInitialState,
  refreshBridgedInitialStateWithRetry, invalidateBridgedInitialState, getBridgedInitialState,
  GM_getValue, GM_getValueFresh, GM_setValue, GM_setValueAsync, GM_setValuesAsync, GM_deleteValue, GM_deleteValueAsync,
  GM_openInTab, GM_closeTab, GM_addStyle, GM_xmlhttpRequest, isExtensionRuntimeAvailable,
};

type PageOwner = { mid: string; uid: string; name: string; username: string };
type PageSnapshot = {
  schemaVersion?: number;
  archiveConflict?: boolean;
  href?: string;
  identity?: { bvid?: string; avMatched?: boolean; episodeId?: string; seasonId?: string; mediaId?: string };
  titles?: { videoTitle?: string; mediaTitle?: string; seasonTitle?: string; episodeTitle?: string; episodeLongTitle?: string; shareCopy?: string; collectionTitle?: string; partTitles?: Record<number, string>; collectionUploads?: PublicCollectionUploads };
  owner?: Partial<PageOwner>;
  durationSeconds?: number;
  partDuration?: { page: number; duration: number };
  pageCount?: number;
  pageCountInferred?: boolean;
};
type BridgedVideo = { partDuration?: PageSnapshot["partDuration"]; bvid: string; aid?: string; title: string; duration: number; videos: number; pageCountInferred?: boolean; owner: PageOwner; partTitles?: Record<number, string>; ugc_season?: { title: string }; collectionUploads?: PublicCollectionUploads };
type BridgedPageState = BilibiliPageState & {
  bvid?: string;
  duration?: number;
  season_title?: string;
  mediaInfo?: { season_id: string; media_id: string; title: string; name: string; season_title: string };
  epInfo?: { id: string; season_title: string; title: string; long_title: string; share_copy: string };
  videoData?: BridgedVideo;
  videoInfo?: BridgedVideo;
  owner?: PageOwner;
};

type BridgeOptions = { active?: boolean; insert?: boolean; setParent?: boolean };
type ExtensionBridgeTab = DeleteBridgeTab & Required<Omit<DeleteBridgeTab, "onclose">>;
type HttpFailure = { error?: string; errorKind?: "network" | "timeout" | "validation" | "unavailable" | "ipc" };
type WorkerReply<Payload = unknown> = ({ ok: true } & Payload) | ({ ok: false } & HttpFailure);
type HttpResponse = {
  status: number;
  statusText: string;
  responseText: string;
  response: unknown;
  responseHeaders: string;
  finalUrl: string;
};
type HttpRequest = {
  url: string;
  method: string;
  headers: Record<string, string>;
  data?: string;
  responseType: string;
  timeout: number;
  withCredentials: boolean;
};
type RequestDetails = Partial<HttpRequest> & {
  url: string;
  anonymous?: boolean;
  onload?(response: HttpResponse): void;
  onerror?(error: HttpFailure): void;
  ontimeout?(error: HttpFailure): void;
  onabort?(error: HttpFailure): void;
};

declare const STORAGE_PREFIX: string;
declare const HTTP_REQUEST_MESSAGE: "biligumi-http-request";
declare const PAGE_STATE_MESSAGE: "biligumi-read-page-state-v1";
declare const storageCache: Record<string, unknown>;
type StorageRevision = {
  issued: number;
  committed: number;
  refresh?: { revision: number; task: Promise<unknown>; failed?: boolean };
  tokenEvent?: { revision: number; departed?: string };
};
declare const storageCacheRevisions: Map<string, StorageRevision>;
declare let episodeStorageChangeHandler: ((value: unknown) => void) | null;
declare let bindingStorageChangeHandler: ((key: string, before: unknown, after: unknown) => void) | null;
declare let tokenStorageChangeHandler: ((value: unknown, interrupted?: boolean) => void) | null;
declare let relayStorageChangeHandler: ((value: unknown) => void) | null;
declare let videoProgressStorageChangeHandler: {
  invalidate(oldValue: unknown, newValue: unknown): void;
  sync(value: unknown): void;
} | null;
declare let thresholdStorageChangeHandler: ((value: unknown) => void) | null;
declare let opedStorageChangeHandler: ((key: string, value: unknown) => void) | null;
declare let bridgedInitialState: BridgedPageState;
declare let bridgedInitialStateHref: string;
declare let bridgedInitialStateRequestSeq: number;
declare let cancelBridgedInitialState: (() => void) | null;

  function preloadChromeStorage(keys: string[] | null, done: (ready: boolean) => void): void {
    if (!isChromeStorageAvailable()) {
      showExtensionReloadRequired();
      done(false);
      return;
    }
    // A notification delivered during get() can be older or newer than its
    // snapshot. Re-read only the affected keys before starting the connector.
    const watched = new Set(keys ?? Object.values(STORAGE));
    const changed = new Set<string>();
    const observe = (changes: Record<string, unknown>, area: string) => {
      if (area !== "local") return;
      for (const key of Object.keys(changes)) if (watched.has(key)) changed.add(key);
    };
    const finish = (ready: boolean) => {
      // Let bootstrap install its live listener before detaching ours.
      try {
        if (!ready) showExtensionReloadRequired();
        done(ready);
      } finally {
        chrome.storage.onChanged?.removeListener(observe);
      }
    };
    const read = (requested: string[]) => {
      try {
        chrome.storage.local.get(requested, (items) => {
          if (chrome.runtime.lastError) {
            console.warn("[Biligumi Connector] Failed to preload chrome.storage.local:", chrome.runtime.lastError.message);
            return finish(false);
          }
          // Removed keys are omitted from the refreshed snapshot.
          for (const key of requested) delete storageCache[key];
          Object.assign(storageCache, items || {});
          if (!changed.size) return finish(true);
          const refresh = [...changed];
          changed.clear();
          read(refresh);
        });
      } catch (_error) {
        finish(false);
      }
    };
    chrome.storage.onChanged?.addListener(observe);
    // Preload only connector settings. AI credentials stay in the worker/options page.
    read([...watched]);
  }

  async function preloadBridgedInitialState(maxWaitMs = 2500): Promise<void> {
    // Route listeners are installed only after bootstrap. An early replaceState
    // must start a fresh read without extending the original startup deadline.
    const deadline = performance.now() + maxWaitMs;
    let remaining = maxWaitMs;
    while (remaining > 0) {
      const href = location.href;
      await refreshBridgedInitialStateWithRetry(undefined, remaining);
      if (href === location.href) return;
      remaining = deadline - performance.now();
    }
  }

  function refreshBridgedInitialStateWithRetry(retryDelays = [0, 350, 900], maxWaitMs = 2500,
    purpose: "load" | "check" = "load", conflictDelay = 3000): Promise<BridgedPageState | null> {
    // A check before an automatic mark must not cancel a navigation or
    // replace its snapshot. A missing reply is distinct from an older page
    // that successfully answered but has no EP metadata.
    const publish = purpose === "load";
    const unavailable = publish ? {} : null;
    if (publish) cancelBridgedInitialState?.();
    if (location.hostname !== "www.bilibili.com" || !isExtensionRuntimeAvailable()) return Promise.resolve(unavailable);
    const requestHref = location.href;
    const requestSeq = publish ? ++bridgedInitialStateRequestSeq : bridgedInitialStateRequestSeq;
    const route = new URL(requestHref);
    const av = /^\/video\/av\d+\/?$/i.test(route.pathname);
    const needsVideoParts = (video: BridgedVideo, inferred: boolean) => {
      if (!av && !/^\/video\/BV\w+\/?$/i.test(route.pathname)) return false;
      // A partial pages array may arrive before the sidebar and videos.
      // Leave the scheduled reads in place, retaining its count as fallback.
      if (inferred) return true;
      const beyondCount = (url: URL) => {
        const part = url.searchParams.get("p") || "";
        return /^\d+$/.test(part) && Number.isSafeInteger(Number(part)) && Number(part) > video.videos;
      };
      if (!video.videos || beyondCount(route)) return true;
      if (av && video.videos > 1 && (!video.aid || !video.bvid)) return true;
      if (!video.bvid) return false;
      // A UGC sidebar can keep other archives' part lists mounted. Trust
      // a relative link or an unlinked row only under this archive's ID.
      const archive = video.bvid.toUpperCase();
      // Siblings can override their parent. Cache inherited matches and
      // misses only for this scan because the player reuses its lists.
      const parentOwners = new Map<Element, boolean>();
      const belongsToArchive = (node: Element) => {
        let matches = false;
        for (let owner: Element | null = node; owner; owner = owner.parentElement) {
          if (owner !== node) {
            const cached = parentOwners.get(owner);
            if (cached !== undefined) return cached;
          }
          const child = owner === node && node.children.length === 1 ? node.children[0] : null;
          const href = owner.getAttribute("href") || (child?.tagName === "A" ? child.getAttribute("href") : "");
          const ids = [owner.getAttribute("data-key"), owner.getAttribute("data-bvid"),
            href?.match(/\/video\/(BV\w+)(?:[/?#]|$)/i)?.[1]].filter(id => id && /^BV\w+$/i.test(id));
          if (!ids.length) continue;
          matches = ids.every(id => id?.toUpperCase() === archive);
          if (owner === node) return matches;
          break;
        }
        if (node.parentElement) parentOwners.set(node.parentElement, matches);
        return matches;
      };
      for (const list of document.querySelectorAll(".multi-p .page-list")) {
        // Follow the same wrapped rows as getVideoPartListNodes in the
        // connector, which is initialized only after this read completes.
        const rows = list.querySelectorAll(".page-item");
        if (rows.length <= video.videos) continue;
        let owned = 0;
        for (const item of rows) {
          if (item.parentElement !== list && item.closest(".page-list") !== list) continue;
          if (belongsToArchive(item) && ++owned > video.videos) return true;
        }
      }
      const row = ":is(.multi-p .page-item, .video-pod__item, .bpx-player-ctrl-eplist-multi-menu-item)";
      const links = document.querySelectorAll(`${row}[href*='p='], ${row} > a:only-child[href*='p=']`);
      for (const link of links) {
        const href = link.getAttribute("href") || "";
        const bv = /^(?:(?:https?:)?\/\/www\.bilibili\.com)?\/video\/(BV\w+)\/?\?/i.exec(href)?.[1];
        if ((bv?.toUpperCase() === archive || (href.startsWith("?") && belongsToArchive(link)))
          && beyondCount(new URL(href, requestHref))) return true;
      }
      return false;
    };
    const delays = retryDelays.map(Number).filter((delay) => Number.isFinite(delay) && delay >= 0);
    if (!delays.length) delays.push(0);
    // Slow replies remain useful until a newer snapshot provides evidence.
    // All attempts share a deadline and are invalidated together on navigation.
    return new Promise((resolve) => {
      let settled = false;
      let remaining = delays.length;
      let partial: BridgedPageState | undefined;
      let attempts = 0, accepted = 0;
      const timerIds: number[] = [];
      const finish = (value: BridgedPageState | null) => {
        if (settled) return;
        settled = true;
        if (publish) cancelBridgedInitialState = null;
        timerIds.forEach((timerId) => window.clearTimeout(timerId));
        if (publish && value?.videoData) {
          bridgedInitialState = value;
          bridgedInitialStateHref = requestHref;
        }
        // The page may finish replacing its archive IDs without another DOM
        // or player event. Recheck only this visible page, backing off if
        // the disagreement persists and resuming on return from a hidden tab.
        if (publish && value?.archiveConflict && isCurrent() && isExtensionRuntimeAvailable()) {
          let timer: number | undefined;
          const cancel = () => {
            window.clearTimeout(timer);
            document.removeEventListener("visibilitychange", retry);
            cancelBridgedInitialState = null;
          };
          const retry = () => {
            if (cancelBridgedInitialState !== cancel) return;
            if (!isCurrent() || !isExtensionRuntimeAvailable()) return cancel();
            if (document.hidden) return window.clearTimeout(timer);
            void refreshBridgedInitialStateWithRetry([0], undefined, "load", Math.min(30000, conflictDelay * 2));
          };
          cancelBridgedInitialState = cancel;
          document.addEventListener("visibilitychange", retry);
          if (!document.hidden) timer = window.setTimeout(retry, conflictDelay);
        }
        resolve(value);
      };
      const isCurrent = () => requestSeq === bridgedInitialStateRequestSeq && location.href === requestHref;
      const finishAvailable = () => finish(publish && isCurrent() ? partial || getBridgedInitialState() : unavailable);
      const receive = (attempt: number, snapshot?: PageSnapshot) => {
        if (settled || !isCurrent()) return finish(unavailable);
        const compatible = toInitialStateCompat(snapshot, requestHref);
        if (!publish) return finish(snapshot?.schemaVersion === 1 && snapshot.href === requestHref ? compatible : null);
        if (compatible.archiveConflict && attempt > accepted) {
          // Discard stale data as soon as the conflict is known. Keep the
          // scheduled reads so a coherent snapshot can still replace it.
          accepted = attempt;
          partial = bridgedInitialState = compatible;
          bridgedInitialStateHref = requestHref;
        } else if (compatible.videoData && attempt > accepted) {
          // An inferred count can already prove the old single-P page wrong.
          // Failed replies never disqualify a slower usable snapshot.
          accepted = attempt;
          if (!needsVideoParts(compatible.videoData, snapshot?.pageCountInferred === true)) return finish(compatible);
          // Keep useful owner or duration data if subsequent reads fail.
          // Do not publish a provisional snapshot across a route change.
          partial = compatible;
        }
        if (--remaining === 0) finishAvailable();
      };
      const attempt = () => {
        if (settled || !isCurrent() || !isExtensionRuntimeAvailable()) return finish(unavailable);
        const id = ++attempts;
        try {
          chrome.runtime.sendMessage({ type: PAGE_STATE_MESSAGE }, (result?: WorkerReply<{ state: PageSnapshot }>) => {
            receive(id, !chrome.runtime.lastError && result?.ok ? result.state : undefined);
          });
        } catch (_error) {
          receive(id);
        }
      };
      if (publish) cancelBridgedInitialState = () => finish({});
      timerIds.push(window.setTimeout(finishAvailable, Math.max(1, Number(maxWaitMs) || 2500)));
      delays.forEach((delay) => {
        if (settled) return;
        if (delay === 0) attempt();
        else timerIds.push(window.setTimeout(attempt, delay));
      });
    });
  }

  function invalidateBridgedInitialState(): void {
    bridgedInitialStateRequestSeq += 1;
    cancelBridgedInitialState?.();
    bridgedInitialState = {};
    bridgedInitialStateHref = "";
  }

  function getBridgedInitialState(): BridgedPageState {
    return bridgedInitialStateHref === location.href ? bridgedInitialState : {};
  }

  function toInitialStateCompat(value: PageSnapshot | undefined, expectedHref = location.href): BridgedPageState {
    const snapshot = value && typeof value === "object" ? value : {};
    if (snapshot.schemaVersion !== 1 || snapshot.href !== expectedHref) return {};
    const identity = snapshot.identity && typeof snapshot.identity === "object" ? snapshot.identity : {};
    let expectedUrl;
    try {
      expectedUrl = new URL(expectedHref);
    } catch (_error) {
      return {};
    }
    if (expectedUrl.protocol !== "https:" || expectedUrl.hostname !== "www.bilibili.com") return {};
    if (snapshot.archiveConflict === true && /^\/video\//i.test(expectedUrl.pathname)) return { archiveConflict: true };
    const videoPath = expectedUrl.pathname.match(/^\/video\/(BV[a-z0-9]+)/i);
    const episodePath = expectedUrl.pathname.match(/^\/bangumi\/play\/ep(\d+)/i);
    const seasonPath = expectedUrl.pathname.match(/^\/bangumi\/play\/ss(\d+)/i);
    const mediaPath = expectedUrl.pathname.match(/^\/bangumi\/play\/md(\d+)/i);
    if (videoPath && String(identity.bvid || "").toUpperCase() !== videoPath[1].toUpperCase()) return {};
    if (episodePath && String(identity.episodeId || "") !== episodePath[1]) return {};
    if (seasonPath && String(identity.seasonId || "") !== seasonPath[1]) return {};
    if (mediaPath && String(identity.mediaId || "") !== mediaPath[1]) return {};
    const titles = snapshot.titles && typeof snapshot.titles === "object" ? snapshot.titles : {};
    const owner = snapshot.owner && typeof snapshot.owner === "object" ? snapshot.owner : {};
    const normalizedOwner = {
      mid: String(owner.mid || ""),
      uid: String(owner.uid || ""),
      name: String(owner.name || ""),
      username: String(owner.username || ""),
    };
    const mediaInfo = {
      season_id: String(identity.seasonId || ""),
      media_id: String(identity.mediaId || ""),
      title: String(titles.mediaTitle || titles.seasonTitle || ""),
      name: String(titles.mediaTitle || ""),
      season_title: String(titles.seasonTitle || ""),
    };
    const epInfo = {
      id: String(identity.episodeId || ""),
      season_title: String(titles.seasonTitle || ""),
      title: String(titles.episodeTitle || ""),
      long_title: String(titles.episodeLongTitle || ""),
      share_copy: String(titles.shareCopy || ""),
    };
    // MAIN confirms the match. Derive the ID only from the checked URL.
    const aid = identity.avMatched === true ? /^\/video\/av0*([1-9]\d*)(?:\/|$)/i.exec(expectedUrl.pathname)?.[1] : undefined;
    const videoData = {
      bvid: String(identity.bvid || ""),
      title: String(titles.videoTitle || ""),
      ...(titles.partTitles ? { partTitles: titles.partTitles } : {}),
      ...(titles.collectionTitle ? { ugc_season: { title: String(titles.collectionTitle) } } : {}),
      ...(titles.collectionUploads && (videoPath || aid) ? { collectionUploads: titles.collectionUploads } : {}),
      ...(aid ? { aid } : {}),
      duration: Number(snapshot.durationSeconds) || 0,
      ...(snapshot.partDuration && (videoPath || aid) ? { partDuration: snapshot.partDuration } : {}),
      videos: Number.isInteger(snapshot.pageCount) && snapshot.pageCount! > 0 && snapshot.pageCount! <= 500 ? snapshot.pageCount! : 0,
      ...(snapshot.pageCountInferred === true ? { pageCountInferred: true } : {}),
      owner: normalizedOwner,
    };
    // Legacy AV paths have no BV or episode identity to check. Do not turn
    // an empty MAIN-world snapshot into a successful preload on those paths.
    if (!videoData.bvid && !videoData.duration && !videoData.videos
      && ![mediaInfo, epInfo, normalizedOwner].some(fields => Object.values(fields).some(Boolean))) return {};
    return {
      season_id: mediaInfo.season_id,
      media_id: mediaInfo.media_id,
      season_title: mediaInfo.season_title,
      bvid: videoData.bvid,
      duration: videoData.duration,
      mediaInfo,
      epInfo,
      videoData,
      videoInfo: videoData,
      owner: normalizedOwner,
    };
  }

  function bindStorageMirrorUpdates(): void {
    if (!isChromeStorageAvailable() || !chrome.storage.onChanged) return;
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local") return;
      Object.entries(changes).forEach(([key, change]) => {
        if (key === "biligumi.ai" || key === STORAGE.tokenRevision) return;
        if (location.hostname === "bgm.tv" && key !== STORAGE.deleteBridge) return;
        // An invalidation does not carry data to mirror. Do not collapse
        // consecutive changes belonging to different subjects.
        if (key === STORAGE.episodeChange) {
          episodeStorageChangeHandler?.(change.newValue);
          return;
        }
        if (key === STORAGE.bindings || key === STORAGE.collectionMappings || key === STORAGE.longVideoEpisodeModes
          || key === STORAGE.longVideoEpisodeVideoOffsets || key === STORAGE.longVideoEpisodeOffsets || key === STORAGE.longVideoEpisodeGuess) {
          bindingStorageChangeHandler?.(key, change.oldValue, change.newValue);
        }
        const notify = (value: unknown) => {
          if (key === STORAGE.apiRelayAutoFallback) relayStorageChangeHandler?.(value);
          if (key === STORAGE.disabledAutoProgressVideos) videoProgressStorageChangeHandler?.sync(value);
          if (key === STORAGE.autoWatchThresholds) thresholdStorageChangeHandler?.(value);
          if (key === STORAGE.opedSkipSeconds || key === STORAGE.opedSkips) opedStorageChangeHandler?.(key, value);
        };
        // Delivery order alone cannot tell whether this event predates an
        // outstanding operation. Resolve disagreements with a new snapshot.
        const current: StorageRevision = storageCacheRevisions.get(key) || { issued: 0, committed: 0 };
        if (key === STORAGE.token) {
          // Several events may collapse into a single storage read. Remember
          // leaving A, even if the next confirmed snapshot is A again. A
          // duplicate notification about the current account is not a switch.
          // A tagged write is already covered by the revision check, even
          // when a fresh read overtook this notification. A legacy writer
          // can still change just the token after the first tagged write.
          const tag = changes[STORAGE.tokenRevision];
          const tagged = typeof tag?.newValue === "string" && tag.newValue && tag.newValue !== tag.oldValue;
          const old = change.oldValue;
          const departed = current.tokenEvent?.departed
            || (!tagged && typeof old === "string" && old === storageCache[key] && old !== change.newValue ? old : undefined);
          current.tokenEvent = { revision: current.issued + 1, departed };
          storageCacheRevisions.set(key, current);
        }
        // A delayed event can look consecutive after a rapid change and
        // reversal. Suspend consent immediately, but only enable it after
        // reading the latest stored value.
        if (key === STORAGE.apiRelayAutoFallback && change.newValue !== "1") notify("0");
        if (key === STORAGE.disabledAutoProgressVideos) videoProgressStorageChangeHandler?.invalidate(change.oldValue, change.newValue);
        if (key === STORAGE.token || key === STORAGE.disabledAutoProgressVideos || key === STORAGE.autoWatchThresholds
          || key === STORAGE.apiRelayAutoFallback || key === STORAGE.opedSkips || key === STORAGE.opedSkipSeconds
          || current.issued !== current.committed
          || (change.oldValue !== storageCache[key] && change.newValue !== storageCache[key])) {
          const task = GM_getValueFresh(key, undefined);
          const revisions = storageCacheRevisions.get(key);
          if (revisions) revisions.refresh = { revision: revisions.issued, task };
          task.then(() => {
            if (revisions?.refresh?.task !== task) return;
            delete revisions.refresh;
            notify(storageCache[key]);
          }).catch(() => {
            // Keep a failed check attached to older in-flight reads, even if
            // their callbacks arrive last. A later successful read replaces it.
            if (revisions?.refresh?.task === task) revisions.refresh.failed = true;
          });
          return;
        }
        beginStorageCacheUpdate(key)(change.newValue);
        notify(change.newValue);
      });
    });
  }

  function GM_getValue(key: string, fallback: unknown): unknown {
    const storageKey = normalizeStorageKey(key);
    if (Object.prototype.hasOwnProperty.call(storageCache, storageKey)) return storageCache[storageKey];
    return fallback;
  }

  // Publish only confirmed operations. An older completion cannot overwrite
  // a later successful write, fresh read, or cross-tab onChanged notification.
  function beginStorageCacheUpdate(key: string): (value: unknown) => Promise<unknown> | undefined {
    const revisions: StorageRevision = storageCacheRevisions.get(key) || { issued: 0, committed: 0 };
    storageCacheRevisions.set(key, revisions);
    const revision = ++revisions.issued;
    return (value) => {
      if (revision > revisions.committed) {
        revisions.committed = revision;
        if (revisions.refresh?.failed && revisions.refresh.revision < revision) delete revisions.refresh;
        if (value === undefined) delete storageCache[key];
        else storageCache[key] = value;
        // A later read may overtake the mirror refresh. Retire the old
        // account before either read can authorize work, and notify only once.
        const event = revisions.tokenEvent;
        if (event && revision >= event.revision) {
          delete revisions.tokenEvent;
          tokenStorageChangeHandler?.(value, Boolean(event.departed && event.departed === value));
        }
      }
      // A conflicting notification started a later read. Join it before
      // exposing this value to a caller holding a read-modify-write lock.
      if (revisions.refresh && revisions.refresh.revision > revision) return revisions.refresh.task;
    };
  }

  function GM_getValueFresh(key: string, fallback: unknown): Promise<unknown> {
    return refreshChromeStorage([key]).then(() => GM_getValue(key, fallback));
  }

  function refreshChromeStorage(keys: readonly string[]): Promise<void> {
    const storageKeys = keys.map(normalizeStorageKey);
    // Publish the tag before the token's listener and share the same read.
    if (storageKeys.includes(STORAGE.token) && !storageKeys.includes(STORAGE.tokenRevision)) storageKeys.unshift(STORAGE.tokenRevision);
    return new Promise((resolve, reject) => {
      if (!isChromeStorageAvailable() || !isExtensionRuntimeAvailable()) {
        showExtensionReloadRequired();
        reject(new Error("扩展上下文已失效，请刷新页面后重试。"));
        return;
      }
      const publishers = storageKeys.map(beginStorageCacheUpdate);
      try {
        chrome.storage.local.get(storageKeys.length === 1 ? storageKeys[0] : storageKeys, (items) => {
          if (chrome.runtime.lastError) {
            showExtensionReloadRequired();
            reject(new Error(chrome.runtime.lastError.message || "读取扩展存储失败"));
            return;
          }
          const settle = () => {
            // A conflict on another key can arrive while we wait. Each
            // publisher commits its snapshot at most once, then only checks
            // for newer mirror reads. Rejoin those before exposing the batch.
            const refreshes = storageKeys.map((key, index) =>
              publishers[index](items && Object.prototype.hasOwnProperty.call(items, key) ? items[key] : undefined)
            ).filter(Boolean);
            if (refreshes.length) Promise.all(refreshes).then(settle, reject);
            else resolve();
          };
          settle();
        });
      } catch (error) {
        showExtensionReloadRequired();
        reject(error);
      }
    });
  }

  function changeChromeStorage(change: { set: Record<string, string> } | { remove: string }, done?: (error?: Error) => void): void {
    if (!isChromeStorageAvailable() || !isExtensionRuntimeAvailable()) {
      showExtensionReloadRequired();
      throw new Error("扩展上下文已失效，请刷新页面后重试。");
    }
    const entries: [string, string | undefined][] = "remove" in change
      ? [[normalizeStorageKey(change.remove), undefined]]
      : Object.entries(change.set).map(([key, value]) => {
        if (typeof value !== "string") throw new Error("扩展存储写入值必须为字符串。");
        return [normalizeStorageKey(key), value];
      });
    if (!entries.length) return done?.();
    const publishers = entries.map(([key]) => beginStorageCacheUpdate(key));
    const complete = () => {
      if (chrome.runtime.lastError) {
        const error = new Error(chrome.runtime.lastError.message || "更新扩展存储失败");
        showExtensionReloadRequired();
        if (done) done(error);
        else console.warn("[Biligumi Connector] Failed to update chrome.storage.local:", error.message);
        return;
      }
      const refreshes = publishers.map((publish, index) => publish(entries[index][1])).filter(Boolean);
      // An optional mirror refresh cannot undo an acknowledged platform write.
      if (refreshes.length) Promise.allSettled(refreshes).then(() => done?.());
      else done?.();
    };
    try {
      if ("remove" in change) chrome.storage.local.remove(entries[0][0], complete);
      else chrome.storage.local.set(Object.fromEntries(entries), complete);
    } catch (error) {
      showExtensionReloadRequired();
      throw error;
    }
  }

  function GM_setValue(key: string, value: string): void {
    changeChromeStorage({ set: { [key]: value } });
  }

  function GM_setValueAsync(key: string, value: string): Promise<void> {
    return GM_setValuesAsync({ [key]: value });
  }

  function GM_setValuesAsync(values: Record<string, string>): Promise<void> {
    if (Object.hasOwn(values, STORAGE.token)) {
      values = { [STORAGE.tokenRevision]: Date.now().toString(36) + "." + Math.random().toString(36).slice(2), ...values };
    }
    return new Promise((resolve, reject) => {
      changeChromeStorage({ set: values }, (error) => error ? reject(error) : resolve());
    });
  }

  function GM_deleteValue(key: string): void {
    changeChromeStorage({ remove: key });
  }

  function GM_deleteValueAsync(key: string): Promise<void> {
    return new Promise((resolve, reject) => {
      changeChromeStorage({ remove: key }, (error) => error ? reject(error) : resolve());
    });
  }

  function GM_openInTab(url: string, options?: BridgeOptions): ExtensionBridgeTab {
    if (!isExtensionRuntimeAvailable()) throw new Error("扩展上下文已失效，请刷新页面后重试。");
    const active = Boolean(options?.active);
    let bridgeTabId: number | null = null;
    let closeRequested = false;
    const earlyClosures = new Set<number>();
    const stopListening = () => {
      try {
        chrome.runtime?.onMessage?.removeListener(onClosed);
      } catch (_error) {
        // The extension context can disappear before the open request settles.
      }
    };
    const markClosed = () => {
      if (handle.closed) return;
      handle.closed = true;
      stopListening();
      handle.onclose?.();
    };
    const onClosed = (message: { type?: string; tabId?: number }) => {
      if (message?.type !== "biligumi-delete-bridge-closed" || !Number.isInteger(message.tabId)) return;
      if (bridgeTabId === null) earlyClosures.add(message.tabId!);
      else if (message.tabId === bridgeTabId) markClosed();
    };
    let resolveReady!: () => void;
    let rejectReady!: (error: Error) => void;
    const ready = new Promise<void>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    const handle: ExtensionBridgeTab = {
      ready,
      closed: false,
      focus() {
        if (handle.closed || closeRequested || bridgeTabId === null || !isExtensionRuntimeAvailable()) return;
        try {
          chrome.runtime.sendMessage({ type: "biligumi-focus-delete-bridge", tabId: bridgeTabId }, (result?: WorkerReply) => {
            if (chrome.runtime?.lastError || !result?.ok) console.warn("[Biligumi Connector] Failed to focus delete bridge tab");
          });
        } catch (_error) {
          // Focusing the tab is best effort during an extension reload.
        }
      },
      close() {
        if (handle.closed || closeRequested) return;
        closeRequested = true;
        if (bridgeTabId === null) return;
        if (!isExtensionRuntimeAvailable()) return stopListening();
        try {
          chrome.runtime.sendMessage({ type: "biligumi-close-delete-bridge", tabId: bridgeTabId }, (result?: WorkerReply) => {
            if (chrome.runtime?.lastError || !result?.ok) {
              stopListening();
              console.warn("[Biligumi Connector] Failed to close delete bridge tab");
              return;
            }
            markClosed();
          });
        } catch (_error) {
          stopListening();
        }
      },
    };
    const failed = () => {
      stopListening();
      rejectReady(new Error("Failed to open delete bridge tab"));
    };
    // A fast close can arrive before the worker's open response identifies
    // the tab. Never apply another opener's or another task's notification.
    chrome.runtime.onMessage.addListener(onClosed);
    try {
      chrome.runtime.sendMessage({ type: "biligumi-open-delete-bridge", url: String(url || ""), active }, (result?: WorkerReply<{ tabId: number | null }>) => {
        if (!isExtensionRuntimeAvailable() || chrome.runtime.lastError || !result?.ok || !Number.isInteger(result.tabId)) return failed();
        bridgeTabId = result.tabId!;
        resolveReady();
        if (earlyClosures.has(bridgeTabId)) markClosed();
        else if (closeRequested) {
          closeRequested = false;
          handle.close();
        }
        earlyClosures.clear();
      });
    } catch (_error) {
      failed();
    }
    return handle;
  }

  function GM_closeTab(): void {
    if (!isExtensionRuntimeAvailable()) {
      window.close();
      return;
    }
    try {
      chrome.runtime.sendMessage({ type: "biligumi-close-delete-bridge" }, (result?: WorkerReply) => {
        void chrome.runtime?.lastError;
        if (result && !result.ok) {
          console.warn("[Biligumi Connector] Failed to close delete bridge tab:", result.error);
        }
      });
    } catch (_error) {
      window.close();
    }
  }

  function showExtensionReloadRequired(): void {
    const bannerId = "biligumi-extension-reload-required";
    if (document.getElementById(bannerId)) return;
    const banner = document.createElement("div");
    banner.id = bannerId;
    banner.textContent = "Biligumi Connector 扩展已更新或失效，请刷新页面后重试。为保护 Token，本次数据不会写入网页存储。";
    Object.assign(banner.style, {
      position: "fixed",
      left: "50%",
      top: "16px",
      zIndex: "2147483647",
      transform: "translateX(-50%)",
      maxWidth: "min(680px, calc(100vw - 32px))",
      padding: "10px 14px",
      borderRadius: "8px",
      background: "#fff4e5",
      color: "#7a3e00",
      border: "1px solid #ffb45b",
      boxShadow: "0 8px 24px rgba(0, 0, 0, .18)",
      fontSize: "14px",
      lineHeight: "1.5",
    });
    (document.body || document.documentElement).appendChild(banner);
  }

  function GM_addStyle(css: string): HTMLStyleElement {
    const style = document.createElement("style");
    style.textContent = String(css || "");
    (document.head || document.documentElement).appendChild(style);
    return style;
  }

  // Worker fetches own their timeout. There is no cancellation protocol on
  // this one-shot message channel, so do not expose a local-only abort handle.
  function GM_xmlhttpRequest(details: RequestDetails): void {
    const request = normalizeHttpRequestDetails(details);
    let settled = false;
    const unavailable = () => {
      if (settled) return;
      settled = true;
      callHandler(details.onerror, { error: "扩展上下文已失效，请刷新页面后重试。", errorKind: "unavailable" });
    };
    if (!isExtensionRuntimeAvailable()) {
      unavailable();
      return;
    }

    // Only the worker may issue HTTP requests. An absent reply is an IPC
    // failure, not evidence that the official API was unreachable.
    try {
      chrome.runtime.sendMessage({ type: HTTP_REQUEST_MESSAGE, request }, (result?: WorkerReply<{ response: HttpResponse }>) => {
        const lastError = chrome.runtime.lastError;
        if (settled) return;
        settled = true;
        if (lastError || !result || (result.ok
          ? !Number.isInteger(result.response?.status) || typeof result.response?.responseText !== "string"
          : !result.errorKind)) {
          callHandler(details.onerror, { error: "扩展通信中断，请刷新页面并核对操作结果。", errorKind: "ipc" });
        } else if (result.ok) {
          callHandler(details.onload, result.response);
        } else if (result.errorKind === "timeout") {
          callHandler(details.ontimeout, result);
        } else {
          callHandler(details.onerror, result);
        }
      });
    } catch (_error) {
      unavailable();
    }
  }

  function normalizeHttpRequestDetails(details: RequestDetails): HttpRequest {
    const headers = { ...(details && details.headers && typeof details.headers === "object" ? details.headers : {}) };
    delete headers["User-Agent"];
    delete headers["user-agent"];
    return {
      method: String(details && details.method || "GET").toUpperCase(),
      url: String(details && details.url || ""),
      headers,
      data: details && details.data != null ? String(details.data) : undefined,
      responseType: String(details && details.responseType || ""),
      timeout: Math.max(1000, Math.min(120000, Number(details && details.timeout) || 30000)),
      withCredentials: Boolean(details && details.withCredentials),
    };
  }

  function callHandler<Payload>(handler: ((payload: Payload) => void) | undefined, payload: Payload): void {
    if (typeof handler !== "function") return;
    try {
      handler(payload);
    } catch (error) {
      window.setTimeout(() => { throw error; }, 0);
    }
  }

  function normalizeStorageKey(key: string): string {
    return STORAGE_PREFIX + String(key || "");
  }

  function isChromeStorageAvailable(): boolean {
    return typeof chrome !== "undefined" && Boolean(chrome.storage?.local);
  }

  function isExtensionRuntimeAvailable(): boolean {
    return typeof chrome !== "undefined" && Boolean(chrome.runtime?.id);
  }
