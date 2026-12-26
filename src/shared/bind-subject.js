  async function bindSubject(subjectId, routeContext = captureRouteContext(), isCurrentRequest = () => true) {
    if (!isCurrentRequest()) return;
    ensureRouteContext(routeContext, "页面已切换，已取消绑定；请在当前页面重新操作。");
    if (typeof subjectId === "string") subjectId = Number(subjectId);
    if (!Number.isSafeInteger(subjectId) || subjectId <= 0) throw new Error("无效的 Bangumi 条目 ID。");
    const isCurrent = () => isRouteContextCurrent(routeContext) && isCurrentRequest();
    const pageBindingKeys = getBindingKeysForCurrentPage(state.bindings);
    const subjectOnly = state.aiTitles?.isNonMain?.();
    const exclusion = subjectOnly && state.aiTitles?.modelNonMainKey?.();
    const preview = !subjectOnly && state.aiTitles?.preview?.();
    const playlistBound = preview?.ranges?.length ? await confirmAiPlaylistBinding(preview, subjectId, isCurrent) : undefined;
    if (!isCurrent()) return;
    if (playlistBound === false) {
      if (state.busyOwner) return;
      state.busy = false;
      state.busyOwner = null;
      state.message = "已取消绑定，播放列表未修改。";
      state.error = "";
      render();
      return;
    }
    const collectionProposal = playlistBound || subjectOnly ? null : await buildCollectionRangeBindingProposal(subjectId, { isCurrent });
    if (!isCurrent()) return;
    const collectionContext = getCurrentCollectionPartContext();
    const getIsolatedPartKey = (context) => {
      const declaredTotalEpisodes = getStoredSubjectDeclaredTotalEpisodeCount(subjectId);
      return context
        && declaredTotalEpisodes != null
        && !isOrdinaryEpisodeCollectionForTotal(context, declaredTotalEpisodes)
        ? getCollectionPartBindingKey(context)
        : "";
    };
    const isolatedCollectionPartKey = getIsolatedPartKey(collectionContext);
    const directBindingKeys = isolatedCollectionPartKey ? [isolatedCollectionPartKey] : pageBindingKeys;
    const longVideoRangeProposal = playlistBound || collectionProposal || subjectOnly
      ? null
      : await buildLongVideoRangeGroupBindingProposal(subjectId);
    if (!isCurrent()) return;
    const season = collectionProposal?.seasonRanges;
    let bindSeason = false;
    if (collectionProposal) {
      const current = ensureCollectionBindingSourceCurrent(collectionProposal);
      const choice = season ? await requestInlineConfirm({
        message: formatCompleteSeasonPrompt(season, current), isCurrent,
        confirmLabel: "绑定整季", secondaryLabel: "单篇设置",
      }) : false;
      if (!isCurrent()) return;
      if (season && choice !== null) ensureCollectionBindingSourceCurrent(collectionProposal);
      bindSeason = choice === true;
      if (bindSeason) {
        subjectId = season.find(row => row.sourceStart <= current.episodeNo && row.sourceEnd >= current.episodeNo).subjectId;
      } else if (choice === null || !(await requestInlineConfirm({
        message: formatCollectionRangeBindingPrompt(collectionProposal, subjectId), collectionProposal, isCurrent, confirmLabel: "保存绑定",
      }))) {
        if (!isCurrent()) return;
        state.busy = false;
        state.busyOwner = null;
        state.message = "已取消绑定，合集映射未修改。";
        state.error = "";
        render();
        return;
      }
    }
    if (!isCurrent()) return;
    let applied = playlistBound === true;
    let rangeGroupWriteOutcome = "";
    if (collectionProposal) {
      ensureCollectionBindingSourceCurrent(collectionProposal);
      // A confirmed mapping already takes precedence for its own range.
      // Archive, title and manual part bindings can still serve other pages
      // or be restored when the user later removes just this mapping.
      await updateStoredCollectionMappings((mappings, bindings) => {
        if (!isCurrent()) return false;
        ensureCollectionBindingSourceCurrent(collectionProposal);
        // Stage every part in the same locked draft. A conflict anywhere
        // aborts the entire write and leaves the previous mappings intact.
        const rules = bindSeason ? season.map(({ subjectId, sourceStart, sourceEnd }) => ({
          ...collectionProposal.rule, subjectId, sourceStart, sourceEnd,
          id: collectionProposal.rule.seasonKey + ":" + sourceStart + "-" + sourceEnd,
        })) : [{ ...collectionProposal.rule, subjectId }];
        for (const rule of rules) {
          validateCollectionRangeBindingWrite(mappings, { ...collectionProposal, rule }, bindings);
          putCollectionMappingRule(mappings, rule);
        }
        applied = true;
        return true;
      }, undefined, state.confirmCurrentSession);
    } else if (!playlistBound) {
      const checkLongVideoRange = () => {
        if (!longVideoRangeProposal) return;
        const live = getCurrentLongVideoRangeGroupContext();
        if (live?.key !== longVideoRangeProposal.key || live.sourceSignature !== longVideoRangeProposal.sourceSignature) {
          throw new Error("长视频分P或集数范围已变化，请重新确认绑定。");
        }
      };
      checkLongVideoRange();
      const useLongVideoRangeGroup = longVideoRangeProposal
        ? longVideoRangeProposal.alreadyBound || await requestInlineConfirm({
          message: formatLongVideoRangeGroupBindingPrompt(longVideoRangeProposal, subjectId), isCurrent,
          confirmLabel: "绑定整组", secondaryLabel: "只绑当前分 P",
        })
        : false;
      if (!isCurrent()) return;
      // The secondary action binds the current part. Dismissal writes nothing.
      if (useLongVideoRangeGroup === null) {
        if (state.busy && !state.busyOwner) {
          state.busy = false;
          state.busyOwner = null;
          state.message = "已取消绑定。";
          render();
        }
        return;
      }
      await updateBindings((bindings, mappings) => {
        if (!isCurrent()) return false;
        checkLongVideoRange();
        // Section, uploader and part metadata can arrive without a URL
        // change while the proposal or the bindings lock is pending.
        const liveKeys = getBindingKeysForCurrentPage(bindings);
        const liveContext = getCurrentCollectionPartContext();
        if (liveContext?.partNo !== collectionContext?.partNo
          || liveContext?.seasonKey !== collectionContext?.seasonKey
          || liveContext?.episodeNo !== collectionContext?.episodeNo
          || getIsolatedPartKey(liveContext) !== isolatedCollectionPartKey
          || liveKeys.length !== pageBindingKeys.length || pageBindingKeys.some(key => !liveKeys.includes(key))) {
          throw new Error("当前分区、分P或标题已变化，请重新确认绑定。");
        }
        if (exclusion && (state.aiTitles?.modelNonMainKey?.() !== exclusion || !state.aiTitles.isNonMain())) {
          throw new Error("当前非正片识别已变化，请重新确认绑定。");
        }
        if (liveContext) {
          // Follow the same precedence as getCurrentBinding. A hidden write
          // would revert on reload and reappear when the override is removed.
          const { rule, ambiguous } = getCollectionMappingResolution(liveContext, mappings);
          if (ambiguous) throw new Error("当前分P命中多条合集映射，请先解除冲突映射。");
          const partKey = getCollectionPartBindingKey(liveContext);
          const override = rule?.subjectId || (!directBindingKeys.includes(partKey) && bindings[partKey]);
          if (override) {
            if (override !== subjectId) {
              throw new Error(rule
                ? "当前分P已有其他条目的合集映射，请先解除该映射再绑定。"
                : "当前分P已单独绑定其他条目，请先解除该分P绑定。");
            }
            applied = true;
            return false;
          }
        }
        if (!liveContext && !longVideoRangeProposal) state.checkPendingVideoBinding?.(subjectId, bindings, mappings);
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
            // Retire the exclusion with its exact binding, even when the
            // user unbinds this BV or season from a different P or episode.
            if (exclusion && !key.startsWith("title:")) bindings[exclusion + "|" + key] = subjectId;
          }
        }
        applied = true;
        return true;
      }, { hasCollectionContext: Boolean(collectionContext), confirmSession: state.confirmCurrentSession });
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
    const refreshBinding = () => {
      // A replacement mapping can change the episode without changing the subject.
      if (!refreshCurrentBindingIfChanged()) {
        resetAutoWatchObservationState();
        refreshCurrentEpisodeRecognitionState();
      }
    };
    const reportConflict = () => {
      refreshBinding();
      state.message = "当前绑定已变化，请重新确认解绑。";
      state.error = "";
      render();
    };
    if (collectionRule && collectionRule.subjectId !== subjectId) return reportConflict();
    const bindingKeys = collectionRule ? [] : longVideoBindingSource
      ? [longVideoBindingSource.key]
      : hasIsolatedCollectionBinding ? [isolatedCollectionPartKey] : getBindingKeysForCurrentPage(state.bindings, { removing: true });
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
    const collectionSourceChanged = (mappings, bindings) => {
      // The sidebar can move or reuse its rows without changing the URL.
      // Compare the actual selection, allowing equivalent DOM replacements.
      if (typeof getCollectionPartRows === "function") getCollectionPartRows.cache = null;
      const live = getCurrentCollectionPartContext();
      if (live?.bvid !== collectionContext?.bvid || live?.partNo !== collectionContext?.partNo
        || live?.seasonKey !== collectionContext?.seasonKey || live?.episodeNo !== collectionContext?.episodeNo
        || live?.fragmentIndex !== collectionContext?.fragmentIndex) return true;
      if (!live) return false;
      const { rule, ambiguous } = getCollectionMappingResolution(live, mappings);
      // removeCollectionMappingRule also checks the entire confirmed rule.
      if (collectionRule) return ambiguous;
      // As in getCurrentBinding, overlapping ranges have no unique winner.
      // Only the displayed part or eligible archive may then be removed.
      if (rule) return true;
      const partSubject = bindings[isolatedCollectionPartKey];
      if (hasIsolatedCollectionBinding) return partSubject !== subjectId;
      return Boolean(partSubject) || getCurrentDirectBindingSubjectId(bindings) !== subjectId
        || !isOrdinaryEpisodeCollectionForTotal(live, getStoredSubjectDeclaredTotalEpisodeCount(subjectId));
    };
    let retained;
    const inherited = longVideoBindingSource?.type === "part" && longVideoBindingSource.fallbackSubjectId;
    // Keep the removal and its local cleanup in one critical section. An
    // intervening bind could otherwise lose its newly chosen video mode.
    await withBindingsLock(async () => {
      const locked = task => task();
      if (collectionRule) {
        const progressBvid = collectionContext.bvid;
        await updateStoredCollectionMappings((mappings, bindings) => {
          if (!isCurrent()) return false;
          conflict = collectionSourceChanged(mappings, bindings);
          if (conflict) return false;
          applied = removeCollectionMappingRule(mappings, progressBvid, collectionRule);
          return applied;
        }, locked);
        if (applied) {
          try {
            await clearCollectionSegmentProgressForRule(progressBvid, collectionRule.id, collectionRule.subjectId, locked);
          } catch (_) {
            // The mapping is already gone. Retire the old subject even if
            // separate storage for fragment history is unavailable.
            cleanupWarnings.push("未能清除本地分段记录。");
          }
        }
      } else {
        await updateBindings((bindings, mappings) => {
          if (!isCurrent()) return false;
          conflict = collectionSourceChanged(mappings, bindings);
          if (conflict) return false;
          const liveSource = getCurrentLongVideoBindingSource(subjectId, bindings);
          const liveKeys = hasIsolatedCollectionBinding
            ? [getCollectionPartBindingKey(getCurrentCollectionPartContext())] : getBindingKeysForCurrentPage(bindings, { removing: true });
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
            // Without a confirmed duplicate SS alias, block its migration
            // back onto this exact media/section without guessing the season.
            if (key.startsWith("bili:md") && isOfficialBangumiPage()
              && !removalKeys.some(other => other.startsWith("bili:ss"))) {
              bindings["unbound:" + key] = subjectId;
            }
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
        }, { hasCollectionContext: Boolean(collectionContext) }, locked);
      }
      if (!applied || !isCurrent()) return;
      // Resolve a surviving override before clearing any video modes.
      retained = !longVideoBindingSource && (collectionRule || hasIsolatedCollectionBinding) && getCurrentBinding();
      if (retained || inherited) return;
      try {
        await clearLongVideoEpisodeModeDecision(locked);
      } catch (_) {
        cleanupWarnings.push("未能清除本地长视频模式设置。");
      }
    });
    if (!isCurrent()) return;
    if (conflict) return reportConflict();
    if (!applied) return;
    if (retained || inherited) {
      refreshBinding();
      state.message = !retained ? "已删除当前分P覆盖，恢复同一连续范围组的继承绑定。"
        : isolatedCollectionPartKey && state.bindings[isolatedCollectionPartKey] === retained
          ? "已删除当前合集范围映射，保留当前分P的独立绑定。"
          : "已解除当前覆盖，恢复整条视频的绑定。";
      state.error = cleanupWarnings.join("");
      render();
      return;
    }
    // Invalidate callbacks even if the next binding has the same URL and subject.
    ++routeRefreshSeq;
    resetSubjectSessionState(null);
    if (collectionRule) {
      state.currentEpisodeNo = null;
      state.currentEpisodeNumberSource = "";
    }
    state.message = collectionRule ? "已删除当前合集范围映射。" : "已解除当前 B站页面和 Bangumi 条目的绑定。";
    state.error = cleanupWarnings.join("");
    removeSubjectInfoPanel();
    removeCharacterStrip();
    render();
  }
