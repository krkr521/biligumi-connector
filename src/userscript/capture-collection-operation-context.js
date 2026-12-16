  function captureCollectionOperationContext() {
    return { subjectId: Number(state.subjectId), token: String(state.token || ""), accountVersion: state.accountVersion, pageContext: capturePageContext() };
  }

  function isCollectionOperationContextCurrent(context) {
    return Boolean(context
      && Number(state.subjectId) === context.subjectId
      && state.accountVersion === context.accountVersion
      && String(state.token || "") === context.token
      && isCurrentPageContext(context.pageContext));
  }
