  function captureCollectionOperationContext() {
    return { subjectId: Number(state.subjectId), token: String(state.token || ""), accountVersion: state.accountVersion, pageContext: captureRouteContext() };
  }

  function isCollectionOperationContextCurrent(context) {
    return Boolean(context
      && Number(state.subjectId) === context.subjectId
      && state.accountVersion === context.accountVersion
      && String(state.token || "") === context.token
      && isRouteContextCurrent(context.pageContext));
  }
