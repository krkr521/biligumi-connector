  async function bindSubject(subjectId, context = { pageKey: state.pageKey, routeSeq: routeRefreshSeq }, isCurrentRequest = () => true) {
    if (!isCurrentRequest()) return;
    if (!isCurrentPageContext(context)) return;
    const isCurrent = () => isCurrentPageContext(context) && isCurrentRequest();
    const legacyBindingKeys = getBindingKeysForCurrentPage();
    const collectionProposal = await buildCollectionRangeBindingProposal(subjectId, { isCurrent });
    if (!isCurrent()) return;
    const collectionContext = getCurrentCollectionPartContext();
    const declaredTotalEpisodes = getStoredSubjectDeclaredTotalEpisodeCount(subjectId);
    const isolatedCollectionPartKey = collectionContext
      && declaredTotalEpisodes != null
      && !isOrdinaryEpisodeCollectionForTotal(collectionContext, declaredTotalEpisodes)
      ? getCollectionPartBindingKey(collectionContext)
      : "";
    const directBindingKeys = isolatedCollectionPartKey ? [isolatedCollectionPartKey] : legacyBindingKeys;
    const longVideoRangeProposal = collectionProposal
      ? null
      : await buildLongVideoRangeGroupBindingProposal(subjectId);
    if (!isCurrent()) return;
    if (collectionProposal) ensureCollectionBindingSourceCurrent(collectionProposal);
    if (collectionProposal && !(await requestInlineConfirm({ message: formatCollectionRangeBindingPrompt(collectionProposal, subjectId), collectionProposal, isCurrent, confirmLabel: "保存绑定" }))) {
      if (!isCurrent()) return;
      state.busy = false;
      state.message = "已取消绑定；没有修改合集映射。";
      state.error = "";
      render();
      return;
    }
    if (!isCurrent()) return;
    let applied = false;
    let rangeGroupWriteOutcome = "";
    if (collectionProposal) {
      ensureCollectionBindingSourceCurrent(collectionProposal);
      await updateStoredCollectionMappings((mappings, bindings) => {
        if (!isCurrent()) return false;
        ensureCollectionBindingSourceCurrent(collectionProposal);
        validateCollectionRangeBindingWrite(mappings, collectionProposal, bindings);
        putCollectionMappingRule(mappings, { ...collectionProposal.rule, subjectId: Number(subjectId) });
        applied = true;
        return true;
      });
      if (applied && isCurrent()) {
        await updateStoredBindings((bindings) => {
          if (!isCurrent()) return false;
          let changed = false;
          for (const key of legacyBindingKeys) {
            if (!Object.prototype.hasOwnProperty.call(bindings, key)) continue;
            delete bindings[key];
            changed = true;
          }
          return changed;
        });
      }
    } else {
      const useLongVideoRangeGroup = Boolean(
        longVideoRangeProposal
        && (longVideoRangeProposal.alreadyBound
          || await requestInlineConfirm({ message: formatLongVideoRangeGroupBindingPrompt(longVideoRangeProposal, subjectId) }))
      );
      if (!isCurrent()) return;
      await updateStoredBindings((bindings) => {
        if (!isCurrent()) return false;
        if (useLongVideoRangeGroup) {
          rangeGroupWriteOutcome = applyLongVideoRangeGroupBinding(
            bindings,
            longVideoRangeProposal,
            directBindingKeys,
            subjectId,
          );
        } else {
          for (const key of directBindingKeys) bindings[key] = subjectId;
        }
        applied = true;
        return true;
      });
    }
    if (!applied || !isCurrent()) return;
    state.bindingGuardMessage = "";
    if (Number(state.subjectId) !== Number(subjectId)) {
      // A playback event can arrive before the replacement bundle loads.
      state.autoEpisodeSyncing = false;
      state.collection = null;
      state.episodes = [];
      state.episodeCollections = [];
    }
    state.subject = resolveLongVideoBindingSubject(subjectId);
    state.subjectImageRelayBase = "";
    state.subjectId = subjectId;
    refreshCurrentEpisodeRecognitionState();
    state.collectionDeleteConfirmContext = null;
    state.subjectInfoLinks = {};
    state.subjectInfoWebRows = [];
    state.characters = [];
    state.characterError = "";
    state.previewSubject = null;
    state.previewImageRelayBase = "";
    state.previewCharacters = [];
    state.previewCharacterError = "";
    state.previewCharacterKey = "";
    state.previewCharacterBusy = false;
    state.previewCharacterFailedKey = "";
    state.searchResults = [];
    await loadSubjectBundle();
    if (!isCurrent()) return;
    if (rangeGroupWriteOutcome === "part-conflict") {
      state.message = "该连续范围组刚被其他页面绑定到不同条目；为避免覆盖，本次只绑定了当前分P。";
      state.error = "";
      render();
    }
  }

  async function unbindSubject() {
    if (!state.subjectId) {
      state.message = "当前页面没有绑定 Bangumi 条目。";
      state.error = "";
      render();
      return;
    }
    const collectionContext = getCurrentCollectionPartContext();
    const collectionRule = collectionContext && getCollectionMappingRule(collectionContext);
    const isolatedCollectionPartKey = collectionRule ? "" : getCollectionPartBindingKey(collectionContext);
    const hasIsolatedCollectionBinding = Boolean(
      isolatedCollectionPartKey
      && Number(state.bindings && state.bindings[isolatedCollectionPartKey]) === Number(state.subjectId)
    );
    const longVideoBindingSource = collectionRule ? null : getCurrentLongVideoBindingSource(state.subjectId);
    const context = { pageKey: state.pageKey, routeSeq: routeRefreshSeq };
    const subjectId = Number(state.subjectId);
    const ok = await requestInlineConfirm({
      danger: true,
      message: collectionRule
        ? `只删除合集范围“${formatCollectionSourceRange(collectionRule)}”的绑定，不会影响其他范围或删除 Bangumi 记录。确定解绑吗？`
        : longVideoBindingSource && longVideoBindingSource.type === "group"
        ? `当前条目继承自第${longVideoBindingSource.group.seasonNo}季 ${longVideoBindingSource.group.groupStart}-${longVideoBindingSource.group.groupEnd}集的范围组。解绑会停止该组其他分P继续继承，但不会删除已有的分P覆盖或 Bangumi 记录。确定吗？`
        : longVideoBindingSource && longVideoBindingSource.type === "part" && longVideoBindingSource.fallbackSubjectId
        ? "当前分P存在单独覆盖；删除后会恢复同一范围组的继承绑定。确定吗？"
        : "只解除当前 B站页面和 Bangumi 条目的绑定，不会删除 Bangumi 记录。确定解绑吗？",
    });
    if (!ok || !isCurrentPageContext(context)) return;
    let applied = false;
    if (collectionRule) {
      const progressBvid = collectionContext.bvid;
      const progressRuleId = collectionRule.id;
      await updateStoredCollectionMappings((mappings) => {
        if (!isCurrentPageContext(context)) return false;
        applied = removeCollectionMappingRule(mappings, progressBvid, progressRuleId);
        return applied;
      });
      if (applied) await clearCollectionSegmentProgressForRule(progressBvid, progressRuleId);
    } else {
      const bindingKeys = longVideoBindingSource
        ? [longVideoBindingSource.key]
        : hasIsolatedCollectionBinding
        ? [isolatedCollectionPartKey]
        : getBindingKeysForCurrentPage();
      await updateStoredBindings((bindings) => {
        if (!isCurrentPageContext(context)) return false;
        applied = true;
        let changed = false;
        for (const key of bindingKeys) {
          if (Number(bindings[key]) !== subjectId) continue;
          delete bindings[key];
          changed = true;
        }
        return changed;
      });
    }
    if (!applied || !isCurrentPageContext(context)) return;
    if (state.routeRefreshPending || Number(state.subjectId) !== subjectId) return;
    if (longVideoBindingSource && longVideoBindingSource.type === "part" && longVideoBindingSource.fallbackSubjectId) {
      const changed = refreshCurrentBindingIfChanged();
      state.message = "已删除当前分P覆盖，恢复同一连续范围组的继承绑定。";
      state.error = "";
      if (!changed) render();
      return;
    }
    // Invalidate callbacks even if the next binding has the same URL and subject.
    const unbindSeq = ++routeRefreshSeq;
    state.autoEpisodeSyncing = false;
    state.autoEpisodeSyncLastKey = "";
    state.autoWatchFailures = {};
    state.subjectId = null;
    state.subjectBundleContext = null;
    state.collectionEditContext = null;
    state.collectionRefreshContext = null;
    state.collectionDeleteConfirmContext = null;
    state.pendingCollection = null;
    state.ratingWrite = null;
    state.busy = false;
    if (state.longVideoBindingPrompt) clearLongVideoBindingPrompt();
    state.subject = null;
    state.subjectSearchOpen = false;
    state.subjectImageRelayBase = "";
    state.subjectInfoLinks = {};
    state.subjectInfoWebRows = [];
    state.characters = [];
    state.characterError = "";
    state.previewSubject = null;
    state.previewImageRelayBase = "";
    state.previewCharacters = [];
    state.previewCharacterError = "";
    state.previewCharacterKey = "";
    state.previewCharacterBusy = false;
    state.previewCharacterFailedKey = "";
    state.collection = null;
    state.episodes = [];
    state.episodeCollections = [];
    await clearLongVideoEpisodeModeDecision();
    if (routeRefreshSeq !== unbindSeq || state.subjectId) return;
    state.message = collectionRule ? "已删除当前合集范围映射。" : "已解除当前 B站页面和 Bangumi 条目的绑定。";
    state.error = "";
    removeSubjectInfoPanel();
    removeCharacterStrip();
    render();
  }
