import type { MappingTable } from "../types/mapping";
import type {
  BindingKeys, Bindings, BindingStore, BindingSubjects, RouteContext, SegmentRecords, Update, UpdateMappings,
} from "../types/storage";

export type {
  captureRouteContext, isRouteContextCurrent, ensureRouteContext, mergeBindingKeys, updateBindings,
  updateStoredBindingSubjects, updateStoredCollectionMappings, updateStoredCollectionSegmentProgress, withBindingsLock,
};

declare const state: BindingStore;
declare const readJsonValueFresh: typeof import("./storage").readJsonValueFresh;
declare const writeJsonValueAsync: typeof import("./storage").writeJsonValueAsync;
declare const STORAGE: BindingKeys;
declare const BINDINGS_LOCK_NAME: string;
declare let bindingsUpdateQueue: Promise<unknown>;
declare let routeRefreshSeq: number;
declare const normalizeCollectionMappings: typeof import("../shared/episode-recognition").normalizeCollectionMappings;
declare const normalizeCollectionSegmentProgress: typeof import("../shared/collection-layout").normalizeCollectionSegmentProgress;

  function captureRouteContext(): RouteContext {
    return {
      href: location.href,
      pageKey: state.pageKey,
      routeSeq: routeRefreshSeq,
    };
  }

  function isRouteContextCurrent(context: RouteContext | null | undefined): context is RouteContext {
    return context != null
      && context.href === location.href
      && context.pageKey === state.pageKey
      && context.routeSeq === routeRefreshSeq;
  }

  function ensureRouteContext(context: RouteContext | null | undefined, message?: string): asserts context is RouteContext {
    if (!isRouteContextCurrent(context)) throw new Error(message || "页面已切换，请重新操作。");
  }

  async function mergeBindingKeys(bindingKeys: readonly string[], subjectId: number): Promise<void> {
    await updateBindings((bindings) => {
      let changed = false;
      for (const key of bindingKeys) {
        if (!bindings[key]) {
          bindings[key] = subjectId;
          changed = true;
        }
      }
      return changed;
    });
  }

  async function updateBindings(update: Update<Bindings>): Promise<Bindings> {
    return withBindingsLock(async () => {
      const latest = await readJsonValueFresh(STORAGE.bindings, {});
      const next: Bindings = { ...(latest && typeof latest === "object" && !Array.isArray(latest) ? latest : {}) };
      const changed = update(next) !== false;
      if (changed) await writeJsonValueAsync(STORAGE.bindings, next);
      state.bindings = next;
      return next;
    });
  }

  async function updateStoredBindingSubjects(update: Update<BindingSubjects>): Promise<BindingSubjects> {
    return withBindingsLock(async () => {
      const latest = await readJsonValueFresh(STORAGE.bindingSubjects, {});
      const next: BindingSubjects = { ...(latest && typeof latest === "object" && !Array.isArray(latest) ? latest : {}) };
      const changed = update(next) !== false;
      if (changed) await writeJsonValueAsync(STORAGE.bindingSubjects, next);
      state.bindingSubjects = next;
      return next;
    });
  }

  async function updateStoredCollectionMappings(update: UpdateMappings): Promise<MappingTable> {
    return withBindingsLock(async () => {
      const next = normalizeCollectionMappings(await readJsonValueFresh(STORAGE.collectionMappings, {}));
      const bindings = await readJsonValueFresh(STORAGE.bindings, {}) as Bindings;
      const changed = update(next, bindings) !== false;
      if (changed) await writeJsonValueAsync(STORAGE.collectionMappings, next);
      state.collectionMappings = next;
      return next;
    });
  }

  async function updateStoredCollectionSegmentProgress(update: Update<SegmentRecords>): Promise<SegmentRecords> {
    return withBindingsLock(async () => {
      const stored = await readJsonValueFresh(STORAGE.collectionSegmentProgress, {});
      const next = normalizeCollectionSegmentProgress(stored);
      const normalizedChanged = JSON.stringify(next) !== JSON.stringify(stored);
      const changed = update(next) !== false;
      if (changed || normalizedChanged) await writeJsonValueAsync(STORAGE.collectionSegmentProgress, next);
      state.collectionSegmentProgress = next;
      return next;
    });
  }

  function withBindingsLock<T>(callback: () => Promise<T>): Promise<T> {
    if (navigator.locks && typeof navigator.locks.request === "function") {
      return Promise.resolve(navigator.locks.request(BINDINGS_LOCK_NAME, { mode: "exclusive" }, callback));
    }
    const run = bindingsUpdateQueue.catch(() => {}).then(callback);
    bindingsUpdateQueue = run.catch(() => {});
    return run;
  }
