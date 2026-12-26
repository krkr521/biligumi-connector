import type { Platform } from "../types/platform";
import type { MappingTable } from "../types/mapping";
import type {
  Bindings, BindingStore, BindingSubjects, RouteContext, SegmentRecords, Update, UpdateMappings,
} from "../types/storage";

export type {
  captureRouteContext, isRouteContextCurrent, ensureRouteContext, mergeBindingKeys, updateBindings,
  updateStoredBindingSubjects, updateStoredCollectionMappings, updateStoredCollectionSegmentProgress, withBindingsLock,
};

declare const state: BindingStore & { routeSelectionKey: string };
declare const readJsonValueFresh: Platform["readJsonValueFresh"];
declare const writeJsonValueAsync: Platform["writeJsonValueAsync"];
declare const normalizeCollectionMappings: typeof import("./episode-recognition").normalizeCollectionMappings;
declare const sameCollectionMappingRule: typeof import("./episode-recognition").sameCollectionMappingRule;
declare const normalizeCollectionSegmentProgress: typeof import("./collection-layout").normalizeCollectionSegmentProgress;
declare const normalizeBindingSubjects: typeof import("./initial-state").normalizeBindingSubjects;
declare const normalizeBindings: typeof import("./initial-state").normalizeBindings;
declare const getCurrentCollectionLayoutContext: typeof import("./collection-layout").getCurrentCollectionLayoutContext;
declare function getBindingKeysForCurrentPage(): string[];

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
    const heading = getPageTitle();
    const series = getSeriesTitle();
    await updateBindings((bindings) => {
      const matches = (value: unknown) => (typeof value === "string" ? Number(value) : value) === subjectId;
      if (!isRouteContextCurrent(context) || !matches(bindings[sourceKey])) return false;
      // Season labels can disappear from the normalized key. A late part
      // list can also rule out title reuse without changing the BV or URL.
      if (heading !== getPageTitle() || series !== getSeriesTitle()) return false;
      if (sourceKey.startsWith("title:") && getCurrentCollectionLayoutContext()) return false;
      const liveKeys = getBindingKeysForCurrentPage();
      if (liveKeys.length !== bindingKeys.length || bindingKeys.some(key => !liveKeys.includes(key))) return false;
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

  async function updateBindings(
    update: (draft: Bindings, mappings?: MappingTable) => boolean | void,
    options: { hasCollectionContext?: boolean; confirmSession?: () => Promise<boolean> } = {},
    run = withBindingsLock,
  ): Promise<Bindings> {
    return run(async () => {
      const stored = await readJsonValueFresh(STORAGE.bindings, {}) as Record<string, unknown>;
      const latest = normalizeBindings(stored);
      const next = { ...latest };
      // A confirmed playlist can turn an ordinary video into a collection
      // in another tab, even if this tab never saw a collection context.
      const directVideo = !options.hasCollectionContext && /^\/video\/BV/i.test(state.routeSelectionKey);
      const mappings = options.hasCollectionContext || directVideo
        ? normalizeCollectionMappings(await readJsonValueFresh(STORAGE.collectionMappings, {}))
        : undefined;
      const changed = (!options.confirmSession || await options.confirmSession()) && update(next, mappings) !== false;
      if (changed) {
        if (directVideo && mappings) {
          const before = getCurrentCollectionLayoutContext();
          const fresh = getCurrentCollectionLayoutContext(mappings);
          // Unassigned parts keep their own keys when a different range
          // changes. Never promote a part binding to the whole BV or vice versa.
          const isolated = (layout: typeof before) => !!layout && (layout.currentKind !== "episode" || layout.singleEpisodeSeason);
          const newClaim = fresh?.playlistRule && (!before?.playlistRule || !sameCollectionMappingRule(before.playlistRule, fresh.playlistRule));
          if (newClaim || fresh?.currentParsed?.seasonKey === "playlist" || isolated(before) !== isolated(fresh)) {
            throw new Error("播放列表映射已变化，请刷新页面后重新确认绑定或解绑。");
          }
        }
        // A model-only exclusion follows its owning direct alias. Removing
        // a whole season must leave independent part overrides intact.
        for (const key of Object.keys(latest)) {
          if (!key.startsWith("ai-extra:") || !key.includes("|")) continue;
          const owner = key.slice(key.indexOf("|") + 1);
          if (latest[owner] === latest[key] && next[owner] !== next[key]) delete next[key];
        }
        // Do not let an unrelated damaged entry block edits or disappear
        // when saving the normalized snapshot. Never replace that key.
        const invalid = Object.entries(stored).filter(([key]) => !Object.hasOwn(latest, key));
        if (invalid.some(([key]) => Object.hasOwn(next, key))) {
          throw new Error("本地绑定编号格式异常，已取消操作以保留原有数据。");
        }
        await writeJsonValueAsync(STORAGE.bindings, { ...Object.fromEntries(invalid), ...next });
      }
      state.bindings = changed ? next : latest;
      if (mappings) state.collectionMappings = mappings;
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

  async function updateStoredCollectionMappings(
    update: UpdateMappings, run = withBindingsLock, confirmSession?: () => Promise<boolean>,
  ): Promise<MappingTable> {
    return run(async () => {
      const stored = await readJsonValueFresh(STORAGE.collectionMappings, {}) as Record<string, unknown>;
      const latest = normalizeCollectionMappings(stored);
      const next = JSON.parse(JSON.stringify(latest)) as MappingTable;
      const bindings = normalizeBindings(await readJsonValueFresh(STORAGE.bindings, {}));
      const changed = (!confirmSession || await confirmSession()) && update(next, bindings) !== false;
      if (changed) {
        // Normalization is a read filter. Keep raw records (including unknown
        // fields and older key casing) for every range that was not edited.
        const saved = { ...stored };
        for (const bvid of new Set([...Object.keys(latest), ...Object.keys(next)])) {
          const before = latest[bvid] || [];
          if (JSON.stringify(before) === JSON.stringify(next[bvid])) continue;
          const aliases = Object.keys(stored).filter(key => key.toUpperCase() === bvid);
          const key = aliases[0] || bvid;
          const raw = aliases.length ? stored[key] : [];
          const indices = new Map(before.map((rule, index) => [rule.id, index]));
          if (aliases.length > 1 || !Array.isArray(raw) || raw.length !== before.length || indices.size !== before.length) {
            throw new Error("本地合集映射格式异常或存在冲突，已取消操作以保留原有数据。");
          }
          if (!next[bvid]) {
            delete saved[key];
            continue;
          }
          saved[key] = next[bvid].map(rule => {
            const index = indices.get(rule.id);
            if (index == null) return rule;
            return JSON.stringify(before[index]) === JSON.stringify(rule) ? raw[index] : { ...raw[index], ...rule };
          });
        }
        await writeJsonValueAsync(STORAGE.collectionMappings, saved);
      }
      state.collectionMappings = changed ? next : latest;
      return state.collectionMappings;
    });
  }

  async function updateStoredCollectionSegmentProgress(
    update: Update<SegmentRecords>,
    isCurrent?: () => Promise<boolean>,
    run = withBindingsLock,
  ): Promise<SegmentRecords> {
    return run(async () => {
      const stored = await readJsonValueFresh(STORAGE.collectionSegmentProgress, {});
      if (isCurrent && !(await isCurrent())) return state.collectionSegmentProgress;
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
