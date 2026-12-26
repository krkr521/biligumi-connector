  // @shared binding-writes.ts

  function resolveLongVideoBindingSubject(subjectId) {
    return state.searchResults.find((item) => Number(item && item.id) === Number(subjectId))
      || state.nonMainResults?.find((item) => item?.id === Number(subjectId))
      || (state.subject && Number(state.subject.id) === Number(subjectId) ? state.subject : null);
  }

  function getDeclaredTotalEpisodeCount(subject) {
    if (!subject || !Object.prototype.hasOwnProperty.call(subject, "total_episodes")) return null;
    return normalizeBindingEpisodeTotal(subject.total_episodes);
  }

  function buildLongVideoBindingPromptState(subjectId, routeContext, extras = {}) {
    const subject = resolveLongVideoBindingSubject(subjectId);
    return {
      subjectId: Number(subjectId),
      subjectName: extras.subjectName || (subject ? displaySubjectName(subject) : ""),
      partTitle: extras.partTitle !== undefined ? String(extras.partTitle || "") : String(getCurrentVideoPartContext()?.title || ""),
      durationSeconds: Number(extras.durationSeconds) || 0,
      bindingContext: routeContext,
      isCurrentRequest: typeof extras.isCurrentRequest === "function" ? extras.isCurrentRequest
        : captureVideoPartBindingGuard(extras.mode === "identify" ? Number(subjectId) : undefined),
      mode: extras.mode === "identify" ? "identify" : "bind",
      aiUnavailable: extras.mode === "identify" && extras.phase === "prompt"
        && state.aiTitles?.longVideoKind?.(Number(subjectId)) === "unavailable",
      phase: extras.phase || "prompt",
      waitingFor: extras.waitingFor || "",
      statusText: extras.statusText || "",
    };
  }

  function getLongVideoIdentifyDismissKey(part) {
    return `${state.pageKey}|${getLongVideoPartCacheKey(part)}|${state.subjectId || 0}`;
  }

  // @shared long-video-prompt.js

  function cancelLongVideoBindingPrompt() {
    const pending = state.longVideoBindingPrompt;
    if (pending?.saving) return;
    if (pending && pending.mode === "identify" && (!pending.isCurrentRequest || pending.isCurrentRequest())) {
      state.longVideoIdentifyDismissedKey = getLongVideoIdentifyDismissKey();
    }
    clearLongVideoBindingPrompt({ render: true });
  }

  function showLongVideoBindingPrompt(subjectId, routeContext, extras = {}) {
    stopLongVideoBindingWaitLoop();
    state.longVideoBindingPrompt = buildLongVideoBindingPromptState(subjectId, routeContext, extras);
    state.message = "";
    state.error = "";
    state.busy = false;
    state.busyOwner = null;
    render();
  }

  function stopLongVideoBindingWaitLoop() {
    longVideoBindWaitSeq += 1;
    if (longVideoBindWaitTimer) {
      window.clearInterval(longVideoBindWaitTimer);
      longVideoBindWaitTimer = 0;
    }
  }

  function clearLongVideoBindingPrompt(options = {}) {
    stopLongVideoBindingWaitLoop();
    const hadPrompt = Boolean(state.longVideoBindingPrompt);
    state.longVideoBindingPrompt = null;
    if (options.render && hadPrompt) render();
  }

  function requestInlineConfirm(options = {}) {
    const context = options.context === "settings" ? "settings" : "panel";
    if (context === "settings" && !document.getElementById(SETTINGS_ID)) {
      return Promise.resolve(false);
    }
    const secondaryLabel = context === "panel" && options.secondaryLabel ? String(options.secondaryLabel) : "";
    // A lookup started before settings opened can finish over a newer
    // confirmation. Dismiss that lookup without selecting the current P.
    if (context === "panel" && state.inlineConfirm?.context === "settings") {
      return Promise.resolve(secondaryLabel ? null : false);
    }
    // Replacing a prompt is not a click on its secondary action. Ordinary
    // yes/no confirmations still treat an interrupted choice as a decline.
    settleInlineConfirm(false);
    return new Promise((resolve) => {
      state.inlineConfirm = {
        message: String(options.message || ""),
        confirmLabel: options.confirmLabel ? String(options.confirmLabel) : "确定",
        cancelLabel: options.cancelLabel ? String(options.cancelLabel) : "取消",
        secondaryLabel,
        danger: Boolean(options.danger),
        collectionProposal: context === "panel" ? options.collectionProposal || null : null,
        isCurrent: typeof options.isCurrent === "function" ? options.isCurrent : null,
        context,
        returnFocus: context === "settings" ? document.activeElement : null,
        resolve,
      };
      if (state.inlineConfirm.context === "settings") {
        mountSettingsInlineConfirm();
      } else {
        render();
        focusInlineConfirmButton();
      }
    });
  }

  function settleInlineConfirm(choice) {
    const pending = state.inlineConfirm;
    if (!pending || (choice === "secondary" && !pending.secondaryLabel)) return;
    if (choice && pending.isCurrent && !pending.isCurrent()) choice = false;
    if (choice === true && pending.collectionProposal) {
      const proposal = pending.collectionProposal;
      if (!proposal.startConfirmed || proposal.editError) return;
      try {
        Object.assign(proposal, reviseCollectionRangeBindingProposal(proposal, proposal.rule.sourceStart));
      } catch (error) {
        proposal.editError = error.message;
        render();
        return;
      }
    }
    state.inlineConfirm = null;
    if (pending.context === "settings") {
      removeSettingsInlineConfirm();
      if (pending.returnFocus && pending.returnFocus.isConnected && pending.returnFocus.focus) {
        pending.returnFocus.focus();
      }
    } else {
      render();
    }
    // A three-way prompt reserves false for the explicit secondary button.
    // Every cancellation path, including navigation, dismisses both choices.
    if (choice === "secondary") pending.resolve(false);
    else if (!choice && pending.secondaryLabel) pending.resolve(null);
    else pending.resolve(choice);
  }

  function focusInlineConfirmButton() {
    const pending = state.inlineConfirm;
    if (!pending) return;
    const root = document.getElementById(pending.context === "settings" ? SETTINGS_ID : PANEL_ID);
    if (root && pending.context === "panel" && isBehindDialog(root)) return;
    const collectionStart = pending.collectionProposal && root
      ? root.querySelector("[data-role='collection-binding-start']") : null;
    if (collectionStart && !pending.collectionProposal.startConfirmed) {
      collectionStart.focus();
      return;
    }
    const buttons = root
      ? root.querySelectorAll(".biligumi-inline-confirm-actions .biligumi-button, .biligumi-settings-confirm-actions .biligumi-button")
      : [];
    if (!buttons || !buttons.length) return;
    const target = buttons[pending.danger ? 0 : buttons.length - 1];
    if (target && target.focus) target.focus();
  }

  // @shared binding-wait.js

  function getCollectionBindingSourceSignature(context) {
    if (!context) return "";
    const text = (value) => String(value || "").normalize("NFKC").replace(/\s+/g, " ").trim();
    const rows = Array.isArray(context.sourceEpisodes) ? context.sourceEpisodes : [];
    return JSON.stringify([
      String(context.bvid || "").toUpperCase(),
      String(context.seasonKey || ""),
      Number(context.partNo),
      Number(context.partCount),
      Number(context.episodeNo),
      Number(context.fragmentIndex || 1),
      Number(context.segmentCount || 1),
      Number(context.groupStart),
      Number(context.groupEnd),
      text(context.collectionTitle || context.videoTitle),
      text(context.title),
      rows.map((row) => [
        Number(row && row.partNo),
        Number(row && row.episodeNo),
        Number(row?.fragmentIndex ?? 1),
        Number(row?.fragmentCount ?? 1),
        text(row && row.title),
      ]),
    ]);
  }

  function ensureCollectionBindingSourceCurrent(proposal) {
    // Re-read semantic rows rather than DOM identities. Recycled nodes can change
    // their titles while the ordinary short-lived part-row cache still matches.
    if (typeof getCollectionPartRows === "function") getCollectionPartRows.cache = null;
    const current = getCurrentCollectionPartContext();
    const expected = getCollectionBindingSourceSignature(proposal && proposal.context);
    if (!expected || expected !== getCollectionBindingSourceSignature(current)) {
      throw new Error("合集分P列表或当前集已变化，请重新搜索并确认绑定");
    }
    return current;
  }

  // @shared bind-subject.js

  function getBindingKeysForCurrentPage(manualBindings = null, { removing = false } = {}) {
    const longVideoPartKey = getCurrentLongVideoPartBindingKey();
    if (longVideoPartKey) return [longVideoPartKey];
    const collectionLayout = getCurrentCollectionLayoutContext();
    // A missing row can hide a season or range override. The provisional
    // binding can be displayed, but cannot establish the scope of a write.
    const part = collectionLayout ? collectionLayout.part
      : /^\/video\/BV/i.test(state.routeSelectionKey) && getCurrentVideoPartContext();
    if (part && part.partCount > 1 && !part.title) {
      if (manualBindings) throw new Error("当前分P标题尚未加载，请等待分P列表显示后重试。");
      return [];
    }
    if (collectionLayout && (collectionLayout.currentKind !== "episode" || collectionLayout.singleEpisodeSeason)) {
      return getDirectBindingKeysForCurrentPage();
    }
    const keys = getDirectBindingKeysForCurrentPage();
    // Manual edits can replace or retire an existing duplicate when only
    // one side of a confirmed SS/MD pair is visible. Keep sections isolated.
    const aliases = state.officialBangumiSeasonMedia?.aliases;
    if (manualBindings && aliases && keys.length === 1 && state.subjectId
      && state.routeSelectionKey === location.pathname.replace(/\/+$/, "")) {
      const [, base, section = ""] = keys[0].match(/^bili:((?:md|ss)\d+)(\|section:.+)?$/) || [];
      const other = aliases.get(base);
      const live = other && (base.startsWith("ss")
        ? state.routeSelectionKey.toLowerCase() === `/bangumi/play/${base}`
        : /^\/bangumi\/play\/ep\d+$/i.test(state.routeSelectionKey) && base === "md" + getOfficialBangumiMediaIdFromDom());
      const alias = `bili:${other}${section}`;
      // Removal compares both aliases under the lock and deletes only the
      // displayed ID. A different SS ID must survive without an MD opt-out.
      if (live && manualBindings[keys[0]] === state.subjectId
        && (removing || manualBindings[alias] === state.subjectId)) keys.push(alias);
    }
    if (!state.unconfirmedVideoTitle) keys.push(getTitleBindingKey());
    return keys.filter(Boolean).filter((value, index, list) => list.indexOf(value) === index);
  }

  function getDirectBindingKeysForCurrentPage() {
    const longVideoPartKey = getCurrentLongVideoPartBindingKey();
    if (longVideoPartKey) {
      return [longVideoPartKey, getCurrentLongVideoRangeGroupKey()].filter(Boolean);
    }
    const collectionLayout = getCurrentCollectionLayoutContext();
    if (collectionLayout && (collectionLayout.currentKind !== "episode" || collectionLayout.singleEpisodeSeason)) {
      return [`bili:${collectionLayout.part.bvid}:p${collectionLayout.part.partNo}`];
    }
    const officialSectionKeys = getOfficialBangumiSectionBindingKeys();
    // Distinct sections stay isolated for write/read once the section key is
    // stable. Plain season/media keys are intentionally omitted here so
    // mini-sections do not inherit or overwrite the main-season binding.
    // Only the current live URL/DOM bases are allowed to avoid stale seasons.
    if (officialSectionKeys.length) return officialSectionKeys;
    const officialBaseKeys = getOfficialBangumiBaseBindingKeys();
    if (officialBaseKeys.length) return officialBaseKeys;
    return [
      state.pageKey,
      getStableBiliSubjectKey(),
      location.pathname,
      getBvIdFromUrl(),
    ].filter(Boolean).filter((value, index, list) => list.indexOf(value) === index);
  }

  function getCurrentLongVideoBindingSource(subjectId, bindings = state.bindings) {
    const safeSubjectId = Number(subjectId);
    const partKey = getCurrentLongVideoPartBindingKey();
    const group = getCurrentLongVideoRangeGroupContext();
    if (!safeSubjectId || !partKey) return null;
    if (Number(bindings && bindings[partKey]) === safeSubjectId) {
      return {
        type: "part",
        key: partKey,
        group,
        fallbackSubjectId: Number(group && bindings && bindings[group.key]) || null,
      };
    }
    if (group && Number(bindings && bindings[group.key]) === safeSubjectId) {
      return { type: "group", key: group.key, group, fallbackSubjectId: null };
    }
    return null;
  }

  function applyLongVideoRangeGroupBinding(bindings, proposal, partKeys, subjectId) {
    const safeSubjectId = Number(subjectId);
    const keys = Array.isArray(partKeys) ? partKeys.filter(Boolean) : [];
    const existingGroupSubjectId = Number(proposal && bindings && bindings[proposal.key]) || null;
    // An existing group skips confirmation. If it disappeared while we
    // waited, the user only authorized the current part's binding.
    if ((existingGroupSubjectId || proposal.alreadyBound) && existingGroupSubjectId !== safeSubjectId) {
      keys.forEach((key) => {
        bindings[key] = safeSubjectId;
      });
      return "part-conflict";
    }
    keys.forEach((key) => {
      delete bindings[key];
    });
    bindings[proposal.key] = safeSubjectId;
    return "group";
  }
