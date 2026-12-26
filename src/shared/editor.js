  // @shared open-collection-editor.js

  function closeCollectionEditor() {
    if (state.collectionEditorContext?.saving) return;
    state.collectionEditorOpen = false;
    state.collectionEditorContext = null;
    removeModal();
    render();
  }

  function setCollectionEditorSaving(editorContext, saving) {
    editorContext.saving = saving;
    if (state.collectionEditorContext !== editorContext) return;
    const editor = document.querySelector(`#${SETTINGS_ID} .biligumi-collection-dialog`);
    if (!editor) return;
    editor.querySelectorAll("input, textarea, button").forEach((input) => {
      input.disabled = saving;
    });
  }

  // @shared save-collection-editor.ts

  async function refreshCollectionAfterSave(context, searchSeq = subjectSearchSeq) {
    // The confirmed draft can replace its optimistic copy while reading back.
    // The edit and refresh tokens identify the operation throughout both phases.
    const ownsEdit = () => isCollectionOperationContextCurrent(context) && state.collectionEditContext === context;
    const isCurrent = () => ownsEdit() && state.collectionRefreshContext === context;
    const canUpdateStatus = () => ownsEdit() && subjectSearchSeq === searchSeq && (!state.busy || state.busyOwner === context);
    if (!isCurrent()) return;
    const writes = getCollectionWriteState(context.subjectId, context.accountVersion);
    const relayScope = createBgmApiRelayScope();
    const syncing = "记录已保存，正在同步最新数据...";
    if (canUpdateStatus()) {
      state.message = syncing;
      render();
    }
    let lastError = null;
    let synchronized = false;
    let progressUnavailable = false;
    const observed = {};
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        if (attempt) await sleep(800 * Math.pow(2, attempt - 1));
        if (!isCurrent()) return;
        try {
          const collectionPath = await getCollectionReadPath(context.subjectId, context.token, relayScope);
          if (!isCurrent()) return;
          if (!collectionPath) throw new Error("暂时无法确认收藏读取路径");
          while (writes.idle) {
            await writes.idle;
            if (!isCurrent()) return;
          }
          const readVersion = writes.version;
          const scheduled = context.progressRefresh && getPendingEpisodeProgress(writes);
          const staleAtRead = writes.progressStale;
          const readSeq = ++writes.readSeq;
          if (scheduled) context.progressRefresh.readSeq = readSeq;
          // Only mutable user data needs refreshing after an edit. Bypass reads
          // cached before the write; retries here must never repeat the write.
          const options = { auth: true, authToken: context.token, allow404: true, dedup: false, relayScope };
          const alreadyRechecked = context.progressRechecked;
          const [collection, initialProgress] = await Promise.all([
            bgmRequest(collectionPath, options),
            alreadyRechecked ? null : bgmRequestPagedData(`/v0/users/-/collections/${context.subjectId}/episodes?episode_type=0`, { ...options, pageSize: 200 }),
          ]);
          if (!isCurrent()) return;
          if (writes.count || writes.version !== readVersion) continue;
          let episodeCollections = initialProgress;
          const snapshot = context.progressRefresh;
          if (collection && initialProgress && !initialProgress.notFound && snapshot?.verifiedEarlier?.size
            && scheduled === snapshot.confirmed && needsEpisodeProgressRecheck(snapshot, initialProgress.data)) {
            const eligible = () => isCurrent() && !writes.count && writes.version === readVersion && getPendingEpisodeProgress(writes) === scheduled;
            episodeCollections = null;
            if (eligible()) {
              const checked = await readEpisodeWriteResult(context, false, eligible).catch(() => null);
              if (!isCurrent()) return;
              if (writes.count || writes.version !== readVersion) continue;
              if (eligible()) {
                context.progressRechecked = true;
                episodeCollections = checked ? { data: checked } : { notFound: true };
              }
            }
          }
          if (state.confirmCurrentSession && (!await state.confirmCurrentSession() || !isCurrent())) return;
          if (writes.count || writes.version !== readVersion) continue;
          if (readSeq > writes.publishedRead) {
            state.collection = mergePendingCollection(parseCollectionResponse(collection, context.subjectId), undefined, observed);
            const currentProgress = episodeCollections && (!writes.progressReadBarrier || readSeq > writes.progressReadBarrier);
            const pending = context.progressRefresh && getPendingEpisodeProgress(writes);
            if (!alreadyRechecked) progressUnavailable = Boolean(currentProgress && state.collection && episodeCollections?.notFound);
            if (currentProgress && state.collection && initialProgress?.notFound) {
              if (!writes.progressMissing) delete writes.progressUnknown;
              writes.progressMissing = true;
            }
            if (episodeCollections && currentProgress && !progressUnavailable
              && (collection || !state.collection || episodeCollections.data?.length)) {
              state.episodeCollections = episodeCollections.data || [];
              writes.recoveredProgress = collection && (writes.progressMissing || writes.unverifiedEpisodes?.size)
                ? { stale: staleAtRead } : undefined;
              writes.progressMissing = false;
              const queue = state.manualProgressWrites?.get(`${context.accountVersion}:${context.subjectId}`);
              // Confirm lost episode replies from the complete server read
              // before applying any locally acknowledged progress.
              if (collection && writes.unverifiedEpisodes?.size) acknowledgeEpisodeWrites(writes, queue);
              if (state.collection && (pending?.size || queue?.progress?.confirmed.size)) {
                reconcileEpisodeProgress(writes, readSeq, pending, queue, context.progressRechecked);
              }
            } else if ((currentProgress || alreadyRechecked) && pending) {
              context.progressRefresh.publishedRead = readSeq;
            }
            writes.publishedRead = readSeq;
          }
          lastError = null;
          synchronized = !state.pendingCollection;
          if (synchronized) break;
        } catch (error) {
          if (!isCurrent()) return;
          lastError = error;
          if (!isRetryableApiError(error)) break;
        }
      }
    } finally {
      finishBgmApiRelayScope(relayScope);
      if (canUpdateStatus() && state.busyOwner === context && state.collectionRefreshContext !== context) {
        state.busy = false;
        state.busyOwner = null;
        if (state.message === syncing) state.message = "记录已保存。";
        render();
      }
    }
    if (!isCurrent()) return;
    if (canUpdateStatus()) {
      const showNotice = !state.busy || state.message === syncing;
      state.busy = false;
      state.busyOwner = null;
      if (showNotice) {
        state.message = lastError
          ? `记录已保存，暂时无法刷新最新数据：${lastError.message || String(lastError)}`
          : progressUnavailable ? "记录已保存，暂时无法读取观看进度，请稍后刷新。"
          : synchronized ? "记录已保存。" : "记录已保存，Bangumi 数据仍在同步，当前显示本次修改。";
      }
    } else if (lastError && subjectSearchSeq === searchSeq) {
      state.error = `记录已保存，暂时无法刷新最新数据：${lastError.message || String(lastError)}`;
    }
    render();
  }

  function mountModal(cancelAction, html) {
    removeModal();
    const wrapper = document.createElement("div");
    wrapper.id = SETTINGS_ID;
    wrapper.tabIndex = -1;
    wrapper.dataset.action = cancelAction;
    wrapper.innerHTML = html;
    document.body.appendChild(wrapper);
    bindModalEvents(wrapper);
    wrapper.focus({ preventScroll: true });
  }

  // @shared bind-modal-events.js

  function isModalBackdropTarget(wrapper, target) {
    return target === wrapper
      || Boolean(target && target.classList && target.classList.contains("biligumi-settings-confirm-overlay"));
  }

  function handleModalPointerDown(event) {
    const wrapper = event.currentTarget;
    wrapper.dataset.backdropPointerStarted = isModalBackdropTarget(wrapper, event.target) ? "1" : "0";
    wrapper.dataset.backdropPointerEnded = "0";
  }

  function handleModalPointerUp(event) {
    const wrapper = event.currentTarget;
    wrapper.dataset.backdropPointerEnded = isModalBackdropTarget(wrapper, event.target) ? "1" : "0";
  }

  function shouldHandleModalAction(event, settings, target, action) {
    if (action !== "settings-cancel" && action !== "collection-cancel" && action !== "inline-confirm-cancel" && action !== "dismiss-api-relay") return true;
    if (!isModalBackdropTarget(settings, target)) return true;
    const closeFromBackdropClick = isModalBackdropTarget(settings, event.target)
      && settings.dataset.backdropPointerStarted === "1"
      && settings.dataset.backdropPointerEnded === "1";
    settings.dataset.backdropPointerStarted = "0";
    settings.dataset.backdropPointerEnded = "0";
    return closeFromBackdropClick;
  }

  function updateCollectionCommentCounter(wrapper) {
    const commentInput = wrapper.querySelector("[data-role='edit-comment']");
    const count = wrapper.querySelector("[data-role='edit-comment-count']");
    if (!commentInput || !count) return;
    const remaining = COLLECTION_COMMENT_MAX_LENGTH - String(commentInput.value || "").length;
    count.textContent = `剩余 ${remaining}`;
    count.classList.toggle("warning", remaining <= 20);
  }

  function updateAutoWatchThresholdPreview(wrapper) {
    const input = wrapper.querySelector("[data-role='settings-auto-watch-threshold']");
    const value = wrapper.querySelector("[data-role='settings-auto-watch-threshold-value']");
    if (!input || !value) return;
    value.textContent = input.disabled ? "待确认" : `${normalizeAutoWatchThreshold(input.value)}%`;
  }

  function removeModal() {
    const existing = document.getElementById(SETTINGS_ID);
    if (existing) existing.remove();
  }

  function syncSettingsDialog() {
    const existing = document.getElementById(SETTINGS_ID);
    if (state.settingsOpen && !existing) mountModal("settings-cancel", renderSettingsDialog());
    if (state.settingsOpen && existing && !state.waitingForOwnerCard) syncPendingOwnerSettings(existing);
    if (state.collectionEditorOpen) {
      if (!existing) mountModal("collection-cancel", renderCollectionEditorDialog());
      // Keep the form and draft intact. Only the recovery actions change during a retry.
      const slot = document.getElementById(SETTINGS_ID)?.querySelector("[data-role='collection-recovery']");
      if (slot) {
        const editor = state.collectionEditorContext;
        const interrupted = editor?.submission?.tracking && !editor.saving;
        const warning = editor?.removed ? "收藏记录已变化，请刷新后重新编辑。"
          : interrupted ? "页面更新时未能确认保存结果，已保留编辑内容。请核对后再保存。" : "";
        const html = renderBgmApiRelayPrompt(true) || renderBgmApiRetryNotice() || escapeHtml(state.error || warning);
        if (slot.innerHTML !== html) slot.innerHTML = html;
      }
    }
    if (!state.settingsOpen && !state.collectionEditorOpen && existing) removeModal();
  }

  async function addCurrentPageToWhitelist() {
    const candidate = getPreferredWhitelistCandidate();
    if (!candidate) {
      state.error = "没有找到可加入白名单的当前页面标识。";
      render();
      return;
    }
    const context = captureRouteContext();
    const owner = getPageOwnerInfo();
    const label = cleanOwnerName(owner.name || owner.username || getOfficialBangumiWhitelistLabel());
    // An older tab can still display a row another tab just removed.
    await withBindingsLock(async () => {
      const { items, labels } = await prepareWhitelistUpdate("", candidate);
      if (!items.includes(candidate)) throw new Error("当前页面标识无效，未加入白名单。");
      if (label) labels[candidate] = label;
      await persistDialogSettings({ whitelist: items, whitelistLabels: labels });
    });
    if (!isRouteContextCurrent(context)) return;
    state.message = `已加入白名单：${candidate}`;
    state.error = "";
    render();
    if (state.subjectId) loadSubjectBundle().catch(showError);
  }

  function ensureToken() {
    if (!state.token) throw new Error("请先点右上角设置 Bangumi Access Token");
  }

  function beginPanelLoad(total, label) {
    panelLoadProgress.loadId += 1;
    panelLoadProgress.total = total;
    panelLoadProgress.done = 0;
    panelLoadProgress.label = label || "";
    updatePanelProgressBar();
    return panelLoadProgress.loadId;
  }

  function advancePanelLoad(label, loadId) {
    if (loadId !== undefined && loadId !== panelLoadProgress.loadId) return;
    if (panelLoadProgress.total > 0 && panelLoadProgress.done < panelLoadProgress.total) {
      panelLoadProgress.done += 1;
    }
    if (label) panelLoadProgress.label = label;
    updatePanelProgressBar();
  }

  function finishPanelLoad(loadId) {
    if (loadId !== undefined && loadId !== panelLoadProgress.loadId) return;
    panelLoadProgress.total = 0;
    panelLoadProgress.done = 0;
    panelLoadProgress.label = "";
    updatePanelProgressBar();
  }

  function isSubjectDataLoading() {
    return Boolean(state.subjectId && !state.subject && !state.subjectSearchOpen && !state.error);
  }

  function isPanelLoadActive() {
    // A saved binding can exist in search-only mode without loading subject data.
    const fullPanelLoading = shouldRenderFullPanel()
      && (isSubjectDataLoading() || Boolean(state.busy && state.subjectId));
    return fullPanelLoading || Boolean(state.nonMainBusy);
  }

  function getPanelProgressState() {
    const active = isPanelLoadActive();
    const determinate = Boolean(state.subjectId) && panelLoadProgress.total > 0 && !state.nonMainBusy;
    const percent = determinate
      ? Math.max(6, Math.round((panelLoadProgress.done / panelLoadProgress.total) * 100))
      : 0;
    return { active, indeterminate: active && !determinate, percent };
  }

  function renderPanelProgressSlot() {
    const progress = getPanelProgressState();
    return `<div class="biligumi-progress-slot${progress.active ? " active" : ""}${progress.indeterminate ? " indeterminate" : ""}" aria-hidden="true"><div class="biligumi-load-bar" style="width:${progress.percent}%"></div></div>`;
  }

  function updatePanelProgressBar() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const progress = getPanelProgressState();
    const slot = panel.querySelector(".biligumi-progress-slot");
    if (slot) {
      slot.classList.toggle("active", progress.active);
      slot.classList.toggle("indeterminate", progress.indeterminate);
      const bar = slot.querySelector(".biligumi-load-bar");
      if (bar) bar.style.width = `${progress.percent}%`;
    }
    const note = panel.querySelector(".biligumi-skel-note");
    if (note && panelLoadProgress.label) note.textContent = panelLoadProgress.label;
  }

  function renderSubjectLoadingSkeleton() {
    const label = panelLoadProgress.label || state.message || "正在读取 Bangumi 数据...";
    return `
      <div class="biligumi-loading-skeleton${state.token ? " with-token" : ""}">
        <div class="biligumi-skel-block biligumi-skel-line w-60"></div>
        <div class="biligumi-skel-block biligumi-skel-line w-40"></div>
        <div class="biligumi-skel-block biligumi-skel-buttons"></div>
        <div class="biligumi-skel-block biligumi-skel-stars"></div>
        <div class="biligumi-skel-grid">${Array.from({ length: 12 }, () => '<div class="biligumi-skel-block biligumi-skel-ep"></div>').join("")}</div>
        <div class="biligumi-skel-block biligumi-skel-score"></div>
        <div class="biligumi-skel-note">${escapeHtml(label)}</div>
      </div>
    `;
  }

  function stabilizePanelReserve(panel, measured) {
    const loading = panel && panel.classList.contains("biligumi-panel-loading");
    const collapsed = panel && panel.classList.contains("biligumi-panel-collapsed");
    const last = Number(window.__biligumiStableReserve) || 0;
    if (loading && !collapsed) {
      const peak = Math.max(measured, last);
      window.__biligumiStableReserve = peak;
      return peak;
    }
    window.__biligumiStableReserve = measured;
    return measured;
  }

  function setBusy(message, owner = null) {
    state.busy = true;
    state.busyOwner = owner;
    state.message = message;
    state.error = "";
    render();
  }
