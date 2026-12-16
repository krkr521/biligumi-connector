import type { CollectionOperationContext, CollectionState } from "../types/collection";
import type { PageContext } from "../types/transport";

export type { captureCollectionOperationContext, isCollectionOperationContextCurrent };

declare const state: Pick<CollectionState, "subjectId" | "token"> & { accountVersion: number };
declare function capturePageContext(): PageContext;
declare function isCurrentPageContext(context: PageContext): boolean;

  function captureCollectionOperationContext(): CollectionOperationContext {
    return { subjectId: Number(state.subjectId), token: String(state.token || ""), accountVersion: state.accountVersion, pageContext: capturePageContext() };
  }

  function isCollectionOperationContextCurrent(context: CollectionOperationContext | null): context is CollectionOperationContext {
    return Boolean(context
      && Number(state.subjectId) === context.subjectId
      && state.accountVersion === context.accountVersion
      && String(state.token || "") === context.token
      && isCurrentPageContext(context.pageContext));
  }
