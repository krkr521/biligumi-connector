import type { CollectionOperationContext, CollectionState, ExtensionRouteContext } from "../types/collection";

export type { captureCollectionOperationContext, isCollectionOperationContextCurrent };

declare const state: Pick<CollectionState, "subjectId" | "token"> & { accountVersion: number };
declare const captureRouteContext: typeof import("./binding-store").captureRouteContext;
declare const isRouteContextCurrent: typeof import("./binding-store").isRouteContextCurrent;

  function captureCollectionOperationContext(): CollectionOperationContext<ExtensionRouteContext> {
    return { subjectId: Number(state.subjectId), token: String(state.token || ""), accountVersion: state.accountVersion, pageContext: captureRouteContext() };
  }

  function isCollectionOperationContextCurrent(context: CollectionOperationContext | null): context is CollectionOperationContext<ExtensionRouteContext> {
    return Boolean(context
      && Number(state.subjectId) === context.subjectId
      && state.accountVersion === context.accountVersion
      && String(state.token || "") === context.token
      && context.pageContext && "href" in context.pageContext
      && isRouteContextCurrent(context.pageContext));
  }
