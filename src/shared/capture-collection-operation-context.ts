import type { CollectionOperationContext, CollectionState } from "../types/collection";

export type { captureCollectionOperationContext, isCollectionOperationContextCurrent };

declare const state: Pick<CollectionState, "subjectId" | "token" | "accountVersion">;
declare const captureRouteContext: typeof import("./binding-store").captureRouteContext;
declare const isRouteContextCurrent: typeof import("./binding-store").isRouteContextCurrent;

  function captureCollectionOperationContext(): CollectionOperationContext {
    return { subjectId: Number(state.subjectId), token: String(state.token || ""), accountVersion: state.accountVersion, pageContext: captureRouteContext() };
  }

  function isCollectionOperationContextCurrent(context: CollectionOperationContext | null): context is CollectionOperationContext {
    return Boolean(context
      && Number(state.subjectId) === context.subjectId
      && state.accountVersion === context.accountVersion
      && String(state.token || "") === context.token
      && context.pageContext && "href" in context.pageContext
      && isRouteContextCurrent(context.pageContext));
  }
