import type { Platform } from "../types/platform";
import type { MappingTable } from "../types/mapping";
import type {
  Bindings, BindingStore, BindingSubjects, RouteContext, SegmentRecords, Update, UpdateMappings,
} from "../types/storage";

export type {
  captureRouteContext, isRouteContextCurrent, ensureRouteContext, mergeBindingKeys, updateBindings,
  updateStoredBindingSubjects, updateStoredCollectionMappings, updateStoredCollectionSegmentProgress, withBindingsLock,
};

declare const state: BindingStore;
declare const readJsonValueFresh: Platform["readJsonValueFresh"];
declare const writeJsonValueAsync: Platform["writeJsonValueAsync"];
declare const normalizeCollectionMappings: typeof import("./episode-recognition").normalizeCollectionMappings;
declare const normalizeCollectionSegmentProgress: typeof import("./collection-layout").normalizeCollectionSegmentProgress;
declare const normalizeBindingSubjects: typeof import("./initial-state").normalizeBindingSubjects;
declare const normalizeBindings: typeof import("./initial-state").normalizeBindings;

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

  async function mergeBindingKeys(bindingKeys: readonly string[], subjectId: number, sourceKey: string, context: RouteContext, titleToken = ""): Promise<void> {
    await updateBindings((bindings) => {
      const matches = (value: unknown) => (typeof value === "string" ? Number(value) : value) === subjectId;
      if (!isRouteContextCurrent(context) || !matches(bindings[sourceKey])) return false;
      if (bindingKeys.some(key => bindings["unbound:" + key])) return false;
      if (bindingKeys.some(key => bindings[key] != null && !matches(bindings[key]))) return false;
      if (titleToken && Object.keys(bindings).some(key => key.startsWith("title:")
        && key.endsWith("|" + titleToken) && !matches(bindings[key]))) return false;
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
      const stored = await readJsonValueFresh(STORAGE.bindings, {}) as Record<string, unknown>;
      const latest = normalizeBindings(stored);
      const next = { ...latest };
      const changed = update(next) !== false;
      if (changed) {
        // Do not let an unrelated damaged entry block edits or disappear
        // when saving the normalized snapshot. Never replace that key.
        const invalid = Object.entries(stored).filter(([key]) => !Object.hasOwn(latest, key));
        if (invalid.some(([key]) => Object.hasOwn(next, key))) {
          throw new Error("本地绑定编号格式异常，已取消操作以保留原有数据。");
        }
        await writeJsonValueAsync(STORAGE.bindings, { ...Object.fromEntries(invalid), ...next });
      }
      state.bindings = changed ? next : latest;
      return state.bindings;
    });
  }

  async function updateStoredBindingSubjects(update: Update<BindingSubjects>): Promise<BindingSubjects> {
    return withBindingsLock(async () => {
      const latest = await readJsonValueFresh(STORAGE.bindingSubjects, {}) as BindingSubjects;
      const next = JSON.parse(JSON.stringify(latest)) as BindingSubjects;
      const changed = update(next) !== false;
      if (changed) await writeJsonValueAsync(STORAGE.bindingSubjects, next);
      // Keep unrelated raw entries intact on disk, but only expose validated
      // evidence to routing after a write or a cancelled edit.
      state.bindingSubjects = normalizeBindingSubjects(changed ? next : latest);
      return state.bindingSubjects;
    });
  }

  async function updateStoredCollectionMappings(update: UpdateMappings): Promise<MappingTable> {
    return withBindingsLock(async () => {
      const stored = await readJsonValueFresh(STORAGE.collectionMappings, {});
      const next = normalizeCollectionMappings(stored);
      const bindings = normalizeBindings(await readJsonValueFresh(STORAGE.bindings, {}));
      const changed = update(next, bindings) !== false;
      if (changed) await writeJsonValueAsync(STORAGE.collectionMappings, next);
      state.collectionMappings = changed ? next : normalizeCollectionMappings(stored);
      return state.collectionMappings;
    });
  }

  async function updateStoredCollectionSegmentProgress(update: Update<SegmentRecords>): Promise<SegmentRecords> {
    return withBindingsLock(async () => {
      const stored = await readJsonValueFresh(STORAGE.collectionSegmentProgress, {});
      const next = normalizeCollectionSegmentProgress(stored);
      const normalizedChanged = JSON.stringify(next) !== JSON.stringify(stored);
      const changed = update(next) !== false;
      const committed = changed ? next : normalizeCollectionSegmentProgress(stored);
      if (changed || normalizedChanged) await writeJsonValueAsync(STORAGE.collectionSegmentProgress, committed);
      state.collectionSegmentProgress = committed;
      return committed;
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
