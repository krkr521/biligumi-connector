import type { CollectionOperationContext, CollectionState, PageContext } from "../types/collection";

export type { captureCollectionOperationContext, isCollectionOperationContextCurrent };

declare const state: Pick<CollectionState, "subjectId" | "token"> & { accountVersion: number };
declare function capturePageContext(): PageContext;
declare const isCurrentPageContext: typeof import("./binding-writes").isCurrentPageContext;

  function captureCollectionOperationContext(): CollectionOperationContext<PageContext> {
    return { subjectId: Number(state.subjectId), token: String(state.token || ""), accountVersion: state.accountVersion, pageContext: capturePageContext() };
  }

  function isCollectionOperationContextCurrent(context: CollectionOperationContext | null): context is CollectionOperationContext {
    return Boolean(context
      && Number(state.subjectId) === context.subjectId
      && state.accountVersion === context.accountVersion
      && String(state.token || "") === context.token
      && isCurrentPageContext(context.pageContext));
  }
