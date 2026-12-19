  async function bindSubject(subjectId, routeContext = captureRouteContext(), isCurrentRequest = () => true) {
    if (!isCurrentRequest()) return;
    ensureRouteContext(routeContext, "页面已切换，已取消绑定；请在当前页面重新操作。");
    if (typeof subjectId === "string") subjectId = Number(subjectId);
    if (!Number.isSafeInteger(subjectId) || subjectId <= 0) throw new Error("无效的 Bangumi 条目 ID。");
    const isCurrent = () => isRouteContextCurrent(routeContext) && isCurrentRequest();
    const pageBindingKeys = getBindingKeysForCurrentPage();
    const collectionProposal = await buildCollectionRangeBindingProposal(subjectId, { isCurrent });
    if (!isCurrent()) return;
    const getIsolatedPartKey = () => {
      const collectionContext = getCurrentCollectionPartContext();
      const declaredTotalEpisodes = getStoredSubjectDeclaredTotalEpisodeCount(subjectId);
      return collectionContext
        && declaredTotalEpisodes != null
        && !isOrdinaryEpisodeCollectionForTotal(collectionContext, declaredTotalEpisodes)
        ? getCollectionPartBindingKey(collectionContext)
        : "";
    };
    const isolatedCollectionPartKey = getIsolatedPartKey();
    const directBindingKeys = isolatedCollectionPartKey ? [isolatedCollectionPartKey] : pageBindingKeys;
    const longVideoRangeProposal = collectionProposal
      ? null
      : await buildLongVideoRangeGroupBindingProposal(subjectId);
    if (!isCurrent()) return;
    if (collectionProposal) ensureCollectionBindingSourceCurrent(collectionProposal);
    if (collectionProposal && !(await requestInlineConfirm({ message: formatCollectionRangeBindingPrompt(collectionProposal, subjectId), collectionProposal, isCurrent, confirmLabel: "保存绑定" }))) {
      if (!isCurrent()) return;
      state.busy = false;
      state.busyOwner = null;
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
      // A confirmed mapping already takes precedence for its own range.
      // Archive, title and manual part bindings can still serve other pages
      // or be restored when the user later removes just this mapping.
      await updateStoredCollectionMappings((mappings, bindings) => {
        if (!isCurrent()) return false;
        ensureCollectionBindingSourceCurrent(collectionProposal);
        validateCollectionRangeBindingWrite(mappings, collectionProposal, bindings);
        putCollectionMappingRule(mappings, { ...collectionProposal.rule, subjectId: Number(subjectId) });
        applied = true;
        return true;
      });
    } else {
      const checkLongVideoRange = () => {
        if (!longVideoRangeProposal) return;
        const live = getCurrentLongVideoRangeGroupContext();
        if (live?.key !== longVideoRangeProposal.key || live.sourceSignature !== longVideoRangeProposal.sourceSignature) {
          throw new Error("长视频分P或集数范围已变化，请重新确认绑定。");
        }
      };
      checkLongVideoRange();
      const useLongVideoRangeGroup = Boolean(
        longVideoRangeProposal
        && (longVideoRangeProposal.alreadyBound
          || await requestInlineConfirm({ message: formatLongVideoRangeGroupBindingPrompt(longVideoRangeProposal, subjectId) }))
      );
      if (!isCurrent()) return;
      await updateBindings((bindings) => {
        if (!isCurrent()) return false;
        checkLongVideoRange();
        // Section, uploader and part metadata can arrive without a URL
        // change while the proposal or the bindings lock is pending.
        const liveKeys = getBindingKeysForCurrentPage();
        if (getIsolatedPartKey() !== isolatedCollectionPartKey
          || liveKeys.length !== pageBindingKeys.length || pageBindingKeys.some(key => !liveKeys.includes(key))) {
          throw new Error("当前分区、分P或标题已变化，请重新确认绑定。");
        }
        if (useLongVideoRangeGroup) {
          rangeGroupWriteOutcome = applyLongVideoRangeGroupBinding(
            bindings,
            longVideoRangeProposal,
            directBindingKeys,
            subjectId,
          );
        } else {
          for (const key of directBindingKeys) {
            delete bindings["unbound:" + key];
            bindings[key] = subjectId;
          }
        }
        applied = true;
        return true;
      });
    }
    if (!applied || !isCurrent()) return;
    state.bindingGuardMessage = "";
    const subject = resolveLongVideoBindingSubject(subjectId);
    if (Number(state.subjectId) !== subjectId) {
      routeRefreshSeq += 1;
      resetSubjectSessionState(subjectId);
    }
    // A committed rebind invalidates the old route, including the caller's
    // search guard. Report load failures against the newly bound subject.
    const boundRoute = captureRouteContext();
    const searchSeq = subjectSearchSeq;
    const bindSeq = subjectBindRequestSeq;
    const token = state.token;
    const accountVersion = state.accountVersion;
    const stillBound = () => isRouteContextCurrent(boundRoute) && Number(state.subjectId) === subjectId
      && searchSeq === subjectSearchSeq && bindSeq === subjectBindRequestSeq
      && token === state.token && accountVersion === state.accountVersion;
    state.subject = subject;
    state.subjectImageRelayBase = "";
    refreshCurrentEpisodeRecognitionState();
    state.collectionDeleteConfirmContext = null;
    state.searchResults = [];
    try {
      await loadSubjectBundle();
    } catch (error) {
      if (stillBound()) showError(error);
      return;
    }
    if (!stillBound()) return;
    if (rangeGroupWriteOutcome === "part-conflict") {
      state.message = "该连续范围组的绑定已在其他页面修改或解除，本次只绑定了当前分P。";
      state.error = "";
      render();
    }
  }

  async function unbindSubject() {
    if (state.collectionEditContext?.deleting) return;
    if (!state.subjectId) {
      state.message = "当前页面没有绑定 Bangumi 条目。";
      state.error = "";
      render();
      return;
    }
    const collectionContext = getCurrentCollectionPartContext();
    const currentRule = collectionContext && getCollectionMappingRule(collectionContext);
    const collectionRule = currentRule && { ...currentRule };
    const isolatedCollectionPartKey = getCollectionPartBindingKey(collectionContext);
    const hasIsolatedCollectionBinding = Boolean(
      isolatedCollectionPartKey
      && Number(state.bindings && state.bindings[isolatedCollectionPartKey]) === Number(state.subjectId)
    );
    const longVideoBindingSource = collectionRule ? null : getCurrentLongVideoBindingSource(state.subjectId);
    const routeContext = captureRouteContext();
    const subjectId = Number(state.subjectId);
    const isCurrent = () => isRouteContextCurrent(routeContext) && !state.routeRefreshPending
      && Number(state.subjectId) === subjectId && !state.collectionEditContext?.deleting;
    const bindingKeys = collectionRule ? [] : longVideoBindingSource
      ? [longVideoBindingSource.key]
      : hasIsolatedCollectionBinding ? [isolatedCollectionPartKey] : getBindingKeysForCurrentPage();
    const videoKey = bindingKeys.find(key => /^BV\w+$/i.test(key));
    // The same archive can be visited with or without the trailing slash.
    // Older bindings may contain the pathname from either visit.
    const removalKeys = videoKey
      ? [...new Set([...bindingKeys, "/video/" + videoKey, "/video/" + videoKey + "/"])]
      : bindingKeys;
    // The confirmation describes both the key being removed and what will
    // take its place. Check both against the snapshot read under the lock.
    const observedKeys = [...removalKeys];
    if (longVideoBindingSource?.group) {
      observedKeys.push(longVideoBindingSource.group.key, getCurrentLongVideoPartBindingKey());
    }
    const expected = new Map(observedKeys.map(key => [key, state.bindings?.[key]]));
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
    if (!ok || !isCurrent()) return;
    let applied = false;
    let conflict = false;
    const cleanupWarnings = [];
    if (collectionRule) {
      const progressBvid = collectionContext.bvid;
      await updateStoredCollectionMappings((mappings) => {
        if (!isCurrent()) return false;
        applied = removeCollectionMappingRule(mappings, progressBvid, collectionRule);
        return applied;
      });
      if (applied) {
        try {
          await clearCollectionSegmentProgressForRule(progressBvid, collectionRule.id, collectionRule.subjectId);
        } catch (_) {
          // The mapping is already gone. Retire the old subject even if
          // separate storage for fragment history is unavailable.
          cleanupWarnings.push("未能清除本地分段记录。");
        }
      }
    } else {
      await updateBindings((bindings) => {
        if (!isCurrent()) return false;
        const liveSource = getCurrentLongVideoBindingSource(subjectId, bindings);
        const liveKeys = hasIsolatedCollectionBinding
          ? [getCollectionPartBindingKey(getCurrentCollectionPartContext())] : getBindingKeysForCurrentPage();
        conflict = liveSource?.key !== longVideoBindingSource?.key
          || liveSource?.group?.key !== longVideoBindingSource?.group?.key
          || liveSource?.group?.sourceSignature !== longVideoBindingSource?.group?.sourceSignature
          || (!longVideoBindingSource && (liveKeys.length !== bindingKeys.length || bindingKeys.some(key => !liveKeys.includes(key))))
          || observedKeys.some(key => bindings[key] !== expected.get(key)
            && (longVideoBindingSource || expected.get(key) || bindings[key] !== subjectId));
        if (conflict) return false;
        for (const key of removalKeys) {
          if (Number(bindings[key]) !== subjectId) continue;
          delete bindings[key];
          applied = true;
        }
        // A shared title can still resolve from another uploader, even before
        // this video's direct aliases finish migrating. Persist the opt-out
        // alongside the alias removal so a pending migration cannot undo it.
        if (videoKey) {
          bindings["unbound:" + videoKey] = subjectId;
          applied = true;
        }
        return applied;
      });
    }
    if (!isCurrent()) return;
    if (conflict) {
      refreshCurrentBindingIfChanged();
      state.message = "当前绑定已变化，请重新确认解绑。";
      state.error = "";
      render();
      return;
    }
    if (!applied) return;
    // A range can hide either a manual P override or an ordinary whole-BV
    // binding. Resolve the surviving source with the same checks as a reload.
    const retained = !longVideoBindingSource && (collectionRule || hasIsolatedCollectionBinding) && getCurrentBinding();
    if (retained || (longVideoBindingSource?.type === "part" && longVideoBindingSource.fallbackSubjectId)) {
      const changed = refreshCurrentBindingIfChanged();
      if (!changed) {
        resetAutoWatchObservationState();
        refreshCurrentEpisodeRecognitionState();
      }
      state.message = !retained ? "已删除当前分P覆盖，恢复同一连续范围组的继承绑定。"
        : isolatedCollectionPartKey && state.bindings[isolatedCollectionPartKey] === retained
          ? "已删除当前合集范围映射，保留当前分P的独立绑定。"
          : "已解除当前覆盖，恢复整条视频的绑定。";
      state.error = cleanupWarnings.join("");
      render();
      return;
    }
    // Invalidate callbacks even if the next binding has the same URL and subject.
    const unbindSeq = ++routeRefreshSeq;
    resetSubjectSessionState(null);
    if (collectionRule) {
      state.currentEpisodeNo = null;
      state.currentEpisodeNumberSource = "";
    }
    try {
      await clearLongVideoEpisodeModeDecision();
    } catch (_) {
      cleanupWarnings.push("未能清除本地长视频模式设置。");
    }
    if (routeRefreshSeq !== unbindSeq || state.subjectId) return;
    state.message = collectionRule ? "已删除当前合集范围映射。" : "已解除当前 B站页面和 Bangumi 条目的绑定。";
    state.error = cleanupWarnings.join("");
    removeSubjectInfoPanel();
    removeCharacterStrip();
    render();
  }
