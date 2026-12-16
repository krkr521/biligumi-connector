import type { CollectionOperationContext, CollectionState } from "../types/collection";
import type { ExtensionRouteContext, PageContext } from "../types/transport";

export type { captureCollectionOperationContext, isCollectionOperationContextCurrent };

declare const state: Pick<CollectionState, "subjectId" | "token"> & { accountVersion: number };
declare function captureRouteContext(): ExtensionRouteContext;
declare function isRouteContextCurrent(context: PageContext): boolean;

  function captureCollectionOperationContext(): CollectionOperationContext {
    return { subjectId: Number(state.subjectId), token: String(state.token || ""), accountVersion: state.accountVersion, pageContext: captureRouteContext() };
  }

  function isCollectionOperationContextCurrent(context: CollectionOperationContext | null): context is CollectionOperationContext {
    return Boolean(context
      && Number(state.subjectId) === context.subjectId
      && state.accountVersion === context.accountVersion
      && String(state.token || "") === context.token
      && isRouteContextCurrent(context.pageContext));
  }
