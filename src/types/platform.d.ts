// Each adapter is checked against the same signature without exposing chrome
// globals to the userscript or shared projects.
export interface Adapter {
  readValue: typeof import("../userscript/storage").readValue;
  writeValue: typeof import("../userscript/storage").writeValue;
  readValueFresh: typeof import("../userscript/storage").readValueFresh;
  readAutomaticRelayAccess: typeof import("../userscript/storage").readAutomaticRelayAccess;
  writeValueAsync: typeof import("../userscript/storage").writeValueAsync;
  writeSettingsValues: typeof import("../userscript/storage").writeSettingsValues;
  deleteValueAsync: typeof import("../userscript/storage").deleteValueAsync;
  bgmRequestOnce: typeof import("../userscript/bgm-request-once").bgmRequestOnce;
}

export interface Platform extends Adapter {
  readJsonValueFresh: typeof import("../shared/episodes").readJsonValueFresh;
  writeJsonValueAsync: typeof import("../shared/episodes").writeJsonValueAsync;
  captureCollectionOperationContext: typeof import("../shared/capture-collection-operation-context").captureCollectionOperationContext;
  isCollectionOperationContextCurrent: typeof import("../shared/capture-collection-operation-context").isCollectionOperationContextCurrent;
  loadSubjectBundle: typeof import("../shared/load-subject-bundle").loadSubjectBundle;
  loadSubjectBundleFresh: typeof import("../shared/load-subject-bundle").loadSubjectBundleFresh;
  loadSubjectBundlePreservingLocal: typeof import("../shared/load-subject-bundle").loadSubjectBundlePreservingLocal;
  captureRouteContext: typeof import("../shared/binding-store").captureRouteContext;
  isRouteContextCurrent: typeof import("../shared/binding-store").isRouteContextCurrent;
  ensureRouteContext: typeof import("../shared/binding-store").ensureRouteContext;
  mergeBindingKeys: typeof import("../shared/binding-store").mergeBindingKeys;
  updateBindings: typeof import("../shared/binding-store").updateBindings;
  updateStoredBindingSubjects: typeof import("../shared/binding-store").updateStoredBindingSubjects;
  updateStoredCollectionMappings: typeof import("../shared/binding-store").updateStoredCollectionMappings;
  updateStoredCollectionSegmentProgress: typeof import("../shared/binding-store").updateStoredCollectionSegmentProgress;
  withBindingsLock: typeof import("../shared/binding-store").withBindingsLock;
}
