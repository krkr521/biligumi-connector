  async function loadSubjectBundle(relayScope = null) {
    state.subjectSearchOpen = false;
    if (!state.subjectId) {
      state.message = "还没有绑定 Bangumi 条目。";
      state.error = "";
      render();
      return;
    }
    const subjectId = Number(state.subjectId);
    const pageContext = { pageKey: state.pageKey, routeSeq: routeRefreshSeq };
    const requestKey = `${subjectId}|${state.token || ""}|${pageContext.pageKey}|${pageContext.routeSeq}`;
    const existing = subjectBundleRequests.get(requestKey);
    if (existing && existing.collectionRefreshContext === state.collectionRefreshContext
      && isBgmApiRelayScopeActive(existing.relayScope)
      && (!relayScope || existing.relayScope.choice === relayScope.choice)) {
      existing.uiContext.searchSeq = subjectSearchSeq;
      return existing.promise;
    }
    const uiContext = { searchSeq: subjectSearchSeq };
    const scope = relayScope || createBgmApiRelayScope();
    if (existing) replaceBgmApiRelayScope(existing.relayScope, scope);
    const promise = loadSubjectBundleFresh(subjectId, state.token || "", pageContext, uiContext, scope)
      .finally(() => {
        if (subjectBundleRequests.get(requestKey)?.promise === promise) subjectBundleRequests.delete(requestKey);
      });
    subjectBundleRequests.set(requestKey, { promise, uiContext, relayScope: scope, collectionRefreshContext: state.collectionRefreshContext });
    return promise;
  }

  async function loadSubjectBundleFresh(subjectId, tokenSnapshot, pageContext = { pageKey: state.pageKey, routeSeq: routeRefreshSeq }, uiContext = { searchSeq: subjectSearchSeq }, relayScope = createBgmApiRelayScope()) {
    const reusableWriteVersion = state.collectionWriteCount ? null : (state.collectionWriteVersion || 0);
    if (state.apiRelayRetryNotice?.mode === "subject") state.apiRelayRetryNotice = null;
    setBusy("正在读取 Bangumi 数据...");
    let loadId = 0;
    const collectionRefreshContext = state.collectionRefreshContext;
    const isCurrent = () => !relayScope.closed && state.collectionRefreshContext === collectionRefreshContext
      && isCurrentPageContext(pageContext) && Number(state.subjectId) === Number(subjectId) && String(state.token || "") === String(tokenSnapshot || "");
    try {
      const collectionPath = tokenSnapshot ? await getCollectionReadPath(subjectId, tokenSnapshot, relayScope) : "";
      if (!isCurrent()) return;
      const total = tokenSnapshot ? (5 + (collectionPath ? 1 : 0)) : 3;
      loadId = beginPanelLoad(total, "正在读取 Bangumi 数据...");
      if (tokenSnapshot) advancePanelLoad("已确认账号与收藏路径", loadId);
      const trackProgress = (promise, label) => Promise.resolve(promise).then((value) => {
        advancePanelLoad(label, loadId);
        return value;
      });
      const [subject, episodes, charactersResult, collection, episodeCollections] = await Promise.all([
        trackProgress(bgmRequest(`/v0/subjects/${subjectId}`, { relayScope }), "已读取条目信息"),
        trackProgress(bgmRequestPagedData(`/v0/episodes?subject_id=${subjectId}&type=0`, { pageSize: 200, relayScope }), "已读取章节列表"),
        trackProgress(loadSubjectCharacters(subjectId, relayScope), "已读取角色信息"),
        collectionPath ? trackProgress(bgmRequest(collectionPath, { auth: true, authToken: tokenSnapshot, allow404: true, dedup: false, relayScope }), "已读取收藏状态") : Promise.resolve(null),
        tokenSnapshot ? trackProgress(bgmRequestPagedData(`/v0/users/-/collections/${subjectId}/episodes?episode_type=0`, { auth: true, authToken: tokenSnapshot, allow404: true, dedup: false, pageSize: 200, relayScope }), "已读取观看进度") : Promise.resolve(null),
      ]);
      if (!isCurrent()) return;
      await rememberBindingSubject(subject);
      if (!isCurrent()) return;
      state.subject = subject;
      state.subjectImageRelayBase = relayScope.imageRelayBase || "";
      state.subjectInfoLinks = {};
      state.subjectInfoWebRows = [];
      state.episodes = episodes.data || [];
      state.longVideoDetectionCache = null;
      state.characters = charactersResult.characters;
      state.characterError = charactersResult.error;
      state.collection = mergePendingCollection(collection);
      state.episodeCollections = episodeCollections && episodeCollections.data ? episodeCollections.data : [];
      state.subjectBundleContext = reusableWriteVersion !== null && reusableWriteVersion === (state.collectionWriteVersion || 0)
        ? { subjectId, token: String(tokenSnapshot || ""), collectionRefreshContext } : null;
      // A newer search owns the panel status, even while this subject's shared
      // data request is still valid and should finish populating its details.
      if (uiContext.searchSeq === subjectSearchSeq) {
        state.message = state.token ? "已同步 Bangumi 数据。" : "未设置 Access Token，只能查看公开条目信息。";
        state.error = "";
        state.busy = false;
      }
      render();
      refreshSubjectInfoLinksInBackground(subjectId);
      refreshStandaloneEpisodeInference().catch(() => {});
    } catch (error) {
      if (isCurrent() && uiContext.searchSeq === subjectSearchSeq) throw error;
    } finally {
      finishBgmApiRelayScope(relayScope);
      finishPanelLoad(loadId);
    }
  }

  async function loadSubjectBundlePreservingLocal(localCollection) {
    if (!state.subjectId) return;
    const reusableWriteVersion = state.collectionWriteCount ? null : (state.collectionWriteVersion || 0);
    const subjectId = Number(state.subjectId);
    const tokenSnapshot = state.token || "";
    const pageContext = { pageKey: state.pageKey, routeSeq: routeRefreshSeq };
    let loadId = 0;
    const collectionRefreshContext = state.collectionRefreshContext;
    const relayScope = createBgmApiRelayScope();
    try {
      const collectionPath = tokenSnapshot ? await getCollectionReadPath(subjectId, tokenSnapshot, relayScope) : "";
      const total = tokenSnapshot ? (5 + (collectionPath ? 1 : 0)) : 3;
      loadId = beginPanelLoad(total, "正在读取 Bangumi 数据...");
      if (tokenSnapshot) advancePanelLoad("已确认账号与收藏路径", loadId);
      if (state.collectionRefreshContext !== collectionRefreshContext || !isCurrentPageContext(pageContext) || Number(state.subjectId) !== Number(subjectId) || String(state.token || "") !== String(tokenSnapshot || "")) return;
      const trackProgress = (promise, label) => Promise.resolve(promise).then((value) => {
        advancePanelLoad(label, loadId);
        return value;
      });
      const [subject, episodes, charactersResult, collection, episodeCollections] = await Promise.all([
        trackProgress(bgmRequest(`/v0/subjects/${subjectId}`, { relayScope }), "已读取条目信息"),
        trackProgress(bgmRequestPagedData(`/v0/episodes?subject_id=${subjectId}&type=0`, { pageSize: 200, relayScope }), "已读取章节列表"),
        trackProgress(loadSubjectCharacters(subjectId, relayScope), "已读取角色信息"),
        collectionPath ? trackProgress(bgmRequest(collectionPath, { auth: true, authToken: tokenSnapshot, allow404: true, dedup: false, relayScope }), "已读取收藏状态") : Promise.resolve(null),
        tokenSnapshot ? trackProgress(bgmRequestPagedData(`/v0/users/-/collections/${subjectId}/episodes?episode_type=0`, { auth: true, authToken: tokenSnapshot, allow404: true, dedup: false, pageSize: 200, relayScope }), "已读取观看进度") : Promise.resolve(null),
      ]);
      if (state.collectionRefreshContext !== collectionRefreshContext || !isCurrentPageContext(pageContext) || Number(state.subjectId) !== Number(subjectId) || String(state.token || "") !== String(tokenSnapshot || "")) return;
      await rememberBindingSubject(subject);
      if (state.collectionRefreshContext !== collectionRefreshContext || !isCurrentPageContext(pageContext) || Number(state.subjectId) !== Number(subjectId) || String(state.token || "") !== String(tokenSnapshot || "")) return;
      state.subject = subject;
      state.subjectImageRelayBase = relayScope.imageRelayBase || "";
      state.subjectInfoLinks = {};
      state.subjectInfoWebRows = [];
      state.episodes = episodes.data || [];
      state.longVideoDetectionCache = null;
      state.characters = charactersResult.characters;
      state.characterError = charactersResult.error;
      state.collection = mergePendingCollection(collection);
      state.episodeCollections = episodeCollections && episodeCollections.data ? episodeCollections.data : [];
      state.subjectBundleContext = reusableWriteVersion !== null && reusableWriteVersion === (state.collectionWriteVersion || 0)
        ? { subjectId: Number(subjectId), token: String(tokenSnapshot || ""), collectionRefreshContext } : null;
      state.busy = false;
      state.error = "";
      render();
      refreshSubjectInfoLinksInBackground(subjectId);
      refreshStandaloneEpisodeInference().catch(() => {});
      checkAutoWatchProgress().catch(showError);
    } catch (error) {
      if (state.collectionRefreshContext === collectionRefreshContext && isCurrentPageContext(pageContext) && Number(state.subjectId) === Number(subjectId) && String(state.token || "") === String(tokenSnapshot || "")) throw error;
    } finally {
      finishBgmApiRelayScope(relayScope);
      finishPanelLoad(loadId);
    }
  }
