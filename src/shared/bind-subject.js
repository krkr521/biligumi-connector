  async function bindSubject(subjectId, routeContext = captureRouteContext(), isCurrentRequest = () => true) {
    if (!isCurrentRequest()) return;
    ensureRouteContext(routeContext, "页面已切换，已取消绑定；请在当前页面重新操作。");
    if (typeof subjectId === "string") subjectId = Number(subjectId);
    if (!Number.isSafeInteger(subjectId) || subjectId <= 0) throw new Error("无效的 Bangumi 条目 ID。");
    const isCurrent = () => isRouteContextCurrent(routeContext) && isCurrentRequest();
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
      await updateStoredCollectionMappings((mappings, bindings) => {
        if (!isCurrent()) return false;
        ensureCollectionBindingSourceCurrent(collectionProposal);
        validateCollectionRangeBindingWrite(mappings, collectionProposal, bindings);
        putCollectionMappingRule(mappings, { ...collectionProposal.rule, subjectId: Number(subjectId) });
        applied = true;
        return true;
      });
      if (applied && isCurrent()) {
        await updateBindings((bindings) => {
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
    const stillBound = () => isRouteContextCurrent(boundRoute) && Number(state.subjectId) === subjectId
      && searchSeq === subjectSearchSeq && bindSeq === subjectBindRequestSeq && token === state.token;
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
    const isolatedCollectionPartKey = collectionRule ? "" : getCollectionPartBindingKey(collectionContext);
    const hasIsolatedCollectionBinding = Boolean(
      isolatedCollectionPartKey
      && Number(state.bindings && state.bindings[isolatedCollectionPartKey]) === Number(state.subjectId)
    );
    const longVideoBindingSource = collectionRule ? null : getCurrentLongVideoBindingSource(state.subjectId);
    const routeContext = captureRouteContext();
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
    if (!ok || !isRouteContextCurrent(routeContext)) return;
    if (state.routeRefreshPending || Number(state.subjectId) !== subjectId || state.collectionEditContext?.deleting) return;
    let applied = false;
    if (collectionRule) {
      const progressBvid = collectionContext.bvid;
      await updateStoredCollectionMappings((mappings) => {
        if (!isRouteContextCurrent(routeContext)) return false;
        applied = removeCollectionMappingRule(mappings, progressBvid, collectionRule);
        return applied;
      });
      if (applied) await clearCollectionSegmentProgressForRule(progressBvid, collectionRule.id, collectionRule.subjectId);
    } else {
      const bindingKeys = longVideoBindingSource
        ? [longVideoBindingSource.key]
        : hasIsolatedCollectionBinding
        ? [isolatedCollectionPartKey]
        : getBindingKeysForCurrentPage();
      await updateBindings((bindings) => {
        if (!isRouteContextCurrent(routeContext)) return false;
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
    if (!applied || !isRouteContextCurrent(routeContext)) return;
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
    resetSubjectSessionState(null);
    await clearLongVideoEpisodeModeDecision();
    if (routeRefreshSeq !== unbindSeq || state.subjectId) return;
    state.message = collectionRule ? "已删除当前合集范围映射。" : "已解除当前 B站页面和 Bangumi 条目的绑定。";
    state.error = "";
    removeSubjectInfoPanel();
    removeCharacterStrip();
    render();
  }
