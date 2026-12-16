// Calls from shared code must be valid for either installed platform.
// Only type queries cross the adapter boundary. The build selects one implementation.
export interface Platform {
  bgmRequestOnce:
    | typeof import("../userscript/bgm-request-once").bgmRequestOnce
    | typeof import("../extension/bgm-request-once").bgmRequestOnce;
  captureCollectionOperationContext:
    | typeof import("../userscript/capture-collection-operation-context").captureCollectionOperationContext
    | typeof import("../extension/capture-collection-operation-context").captureCollectionOperationContext;
  isCollectionOperationContextCurrent:
    | typeof import("../userscript/capture-collection-operation-context").isCollectionOperationContextCurrent
    | typeof import("../extension/capture-collection-operation-context").isCollectionOperationContextCurrent;
  loadSubjectBundle:
    | typeof import("../userscript/load-subject-bundle").loadSubjectBundle
    | typeof import("../extension/load-subject-bundle").loadSubjectBundle;
  loadSubjectBundlePreservingLocal:
    | typeof import("../userscript/load-subject-bundle").loadSubjectBundlePreservingLocal
    | typeof import("../extension/load-subject-bundle").loadSubjectBundlePreservingLocal;
  readValue:
    | typeof import("../userscript/storage").readValue
    | typeof import("../extension/storage").readValue;
  writeValue:
    | typeof import("../userscript/storage").writeValue
    | typeof import("../extension/storage").writeValue;
  readValueFresh:
    | typeof import("../userscript/storage").readValueFresh
    | typeof import("../extension/storage").readValueFresh;
  readJsonValueFresh:
    | typeof import("../userscript/read-json-value-fresh").readJsonValueFresh
    | typeof import("../extension/storage").readJsonValueFresh;
  writeJsonValueAsync:
    | typeof import("../userscript/write-json-value-async").writeJsonValueAsync
    | typeof import("../extension/storage").writeJsonValueAsync;
  withBindingsLock:
    | typeof import("../userscript/binding-writes").withBindingsLock
    | typeof import("../extension/binding-store").withBindingsLock;
  updateStoredCollectionSegmentProgress:
    | typeof import("../userscript/binding-writes").updateStoredCollectionSegmentProgress
    | typeof import("../extension/binding-store").updateStoredCollectionSegmentProgress;
}
