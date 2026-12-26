  // Remove already bound episodes without splitting an episode into pieces.
  // A tail added to an existing playlist gets a new independent range.
  function getUnboundPlaylistRanges(source, ranges, rules, bindings) {
    const available = [];
    for (const range of ranges) {
      const { first, last, segments } = range;
      let run = null;
      for (let p = first; p <= last; p += segments) {
        const end = p + segments - 1;
        if (rules.some(rule => p < rule.sourceStart + rule.partTitles.length && end >= rule.sourceStart)
          || source.parts.slice(p - 1, end).some((_, i) => bindings["bili:" + source.bvid + ":p" + (p + i)])) {
          run = null;
        } else if (run) {
          run.last = end;
        } else {
          run = { ...range, first: p, last: end, episode: range.episode + (p - first) / segments };
          available.push(run);
        }
      }
    }
    return available;
  }

  // Playlist order need not follow the story. Connect selected entries
  // through reciprocal anime links, including omitted seasons if needed.
  async function verifyAiPlaylistRelations(relations, isCurrent, options, standalone = new Map()) {
    const selected = [...relations.keys()];
    if (selected.length < 2) return selected.length === 1;
    const connected = new Set([selected.find(id => !standalone.has(id)) ?? selected[0]]);
    // An explicitly labeled movie or OVA may be a recap or side story
    // instead of a sequel. Require the inverse link on a selected parent.
    // These links can only attach that entry, never bridge two TV series.
    const parents = new Map();
    for (const [id, media] of standalone) {
      const [toParent, fromParent] = media === "movie" ? ["全集", "总集篇"] : ["主线故事", "番外篇"];
      const ids = relations.get(id).filter(edge => edge?.type === 2 && edge.relation === toParent
        && relations.get(edge.id)?.some(back => back?.type === 2 && back.id === id && back.relation === fromParent))
        .map(edge => edge.id);
      if (ids.length) parents.set(id, ids);
    }
    const animeLinks = rows => rows.filter(row => row?.type === 2 && Number.isSafeInteger(row.id) && row.id > 0
      && (row.relation === "前传" || row.relation === "续集"));
    for (const [id, rows] of relations) relations.set(id, animeLinks(rows));
    // First exhaust the known graph. Only fetch a missing neighbor when
    // the selected entries alone are insufficient, at most eight times.
    for (let remaining = 8; ; remaining--) {
      const pending = new Set();
      for (const id of connected) {
        for (const edge of relations.get(id)) {
          if (connected.has(edge.id)) continue;
          const links = relations.get(edge.id);
          if (!links) {
            pending.add(edge.id);
            continue;
          }
          const reverse = edge.relation === "前传" ? "续集" : "前传";
          if (links.some(link => link.id === id && link.relation === reverse)) connected.add(edge.id);
        }
      }
      if (selected.every(id => connected.has(id) || parents.get(id)?.some(parent => connected.has(parent)))) return true;
      if (!remaining || !pending.size || !isCurrent()) return false;
      // Prefer a neighbor already mentioned by another selected entry.
      const next = [...pending].find(id => selected.some(other => !connected.has(other)
        && relations.get(other).some(link => link.id === id))) ?? pending.values().next().value;
      const links = await bgmRequest("/v0/subjects/" + next + "/subjects", options);
      if (!isCurrent() || !Array.isArray(links)) return false;
      relations.set(next, animeLinks(links));
    }
  }

  async function verifyPlaylistBinding(parts, results, ranges, isCurrent, ordinary = false) {
    if (!validateAiPlaylistLabels(parts, ranges, results)) return false;
    const choices = [...new Set(ranges.map(range => range.choice))];
    // Check actual type-0 chapters for every selected entry, in sequence.
    const relations = new Map();
    const standalone = new Map();
    // Some complete chapter lists take longer than the normal 4 s probe.
    // Allow a slower public read and retry only once, without changing writes.
    const options = { requestTimeoutMs: 15000, maxRetries: 1 };
    const pageOptions = { ...options, pageSize: 200 };
    let numbersAgree = true;
    let completeZeroRun = choices.length === ranges.length && ranges.at(-1)?.last === parts.length
      && ranges.every((row, i) => row.episode === 1 && row.segments === 1 && row.first === (i ? ranges[i - 1].last + 1 : 1));
    for (const choice of choices) {
      if (!isCurrent()) return false;
      const expected = results[choice - 1];
      const path = "/v0/subjects/" + expected.id;
      const [subject, page, links] = await Promise.all([
        bgmRequest(path, options),
        bgmRequestPagedData("/v0/episodes?subject_id=" + expected.id + "&type=0", pageOptions),
        choices.length > 1 ? bgmRequest(path + "/subjects", options) : [],
      ]);
      const spans = ranges.filter(row => row.choice === choice);
      if (!isCurrent()) return false;
      // A full 1–N menu can still be an upload of EP0–EP(N-1). Only the
      // chapter list can resolve that offset. Other ordinary uploads keep
      // their direct binding and share these public GETs with the panel.
      if (ordinary && subject?.id === expected.id && page?.total >= parts.length && page.data?.length === page.total
        && (page.total > parts.length || !page.data.some(ep => getEpisodeSortValue(ep) === 0))) return null;
      const media = aiPlaylistMedia(expected.platform);
      if (media && spans.every(row => aiPlaylistMedia(parts[row.first - 1]) === media)) {
        if (aiPlaylistMedia(subject?.platform) !== media) return false;
        standalone.set(expected.id, media);
      }
      const all = [subject?.total_episodes, expected.total_episodes].some(count => count > page?.total)
        ? await bgmRequestPagedData("/v0/episodes?subject_id=" + expected.id, pageOptions) : null;
      if (!isCurrent() || (all && all.total !== all.data?.length)
        || !verifyAiPlaylistChapters(expected, subject, page?.data, page?.total, all?.data)
        || spans.some(row => row.episode + (row.last - row.first + 1) / row.segments - 1 > page.total)
        || !Array.isArray(links)) return false;
      const chapters = [...page.data].sort((a, b) => a.sort - b.sort);
      const zero = getEpisodeSortValue(chapters[0]) === 0;
      for (const span of spans) {
        span.targetEpisodeZero = zero;
        const start = span.episode - 1;
        const count = (span.last - span.first + 1) / span.segments;
        span.targetEpisodeIds = chapters.slice(start, start + count).map(chapter => chapter.id);
      }
      // A complete EP0–EP24 season may be uploaded as 1–25. Require every
      // source label, chapter and boundary to agree before accepting +1.
      const start = spans[0].first;
      completeZeroRun = completeZeroRun && page.total === spans[0].last - start + 1
        && chapters.every((ep, i) => getEpisodeSortValue(ep) === start + i - 1
          && aiPlaylistNumber(parts[start + i - 1]) === start + i);
      numbersAgree = numbersAgree && aiPlaylistNumbersAgree(parts, spans, chapters, zero);
      relations.set(expected.id, links);
    }
    return (numbersAgree || completeZeroRun) && verifyAiPlaylistRelations(relations, isCurrent, options, standalone);
  }

  function formatPlaylistBindingPrompt(source, results, ranges) {
    const rows = [];
    let count = 0;
    for (const range of ranges) {
      const { first, last, choice, episode, segments } = range;
      const display = episode - (range.targetEpisodeZero ? 1 : 0);
      const end = display + (last - first + 1) / segments - 1;
      const span = display === end ? display : display + "–" + end;
      const split = segments > 1 ? " · 每集 " + segments + " 段" : "";
      const name = displaySubjectName(results[choice - 1]);
      const current = first <= source.partNo && source.partNo <= last
        ? "（当前第 " + (display + Math.floor((source.partNo - first) / segments)) + " 集）" : "";
      rows.push(aiPlaylistPartLabel(range) + "　" + name + " · 第 " + span + " 集" + split + current);
      count += last - first + 1;
    }
    const skipped = source.parts.length - count;
    if (skipped) rows.push("其余 " + skipped + " 个分 P 保持原状。");
    return rows.join("\n");
  }

  // true commits the explicitly approved playlist, false cancels, and
  // undefined keeps the existing manual/season binding workflow.
  async function confirmAiPlaylistBinding(item, subjectId, isCurrent) {
    const { source, results, ranges } = item;
    const current = aiPlaylistRangeAt(ranges, source.partNo);
    if (!current || results[current.choice - 1].id !== subjectId || item.preferred?.id !== subjectId) return;
    const archiveBindings = bindings => Object.keys(bindings).filter(key => {
      const name = key.replace(/^unbound:/, "").toUpperCase();
      return name === source.bvid || name.replace(/\/$/, "") === "/VIDEO/" + source.bvid
        || name.startsWith("BILI:" + source.bvid + ":");
    }).sort().map(key => [key, bindings[key]]);
    const originals = JSON.stringify(archiveBindings(state.bindings));
    const rules = getCollectionMappingRules(source.bvid);
    if (rules.some(rule => !rule.partTitles)) return;
    const context = getCurrentCollectionPartContext();
    // Existing complete-season verification also checks the source title,
    // continuity and air dates. Keep its manually adjustable single-part path.
    if (context && getCompleteSeasonSource(context, state.aiTitles.keyword())
      && new Set(ranges.map(range => range.choice)).size > 1) return;
    const ordinary = ranges.length === 1 && current.first === 1 && current.last === source.parts.length
      && current.episode === 1 && current.segments === 1 && !rules.length
      && (!context || context.seasonKey === "default")
      && source.parts.every((title, i) => detectEpisodeNo(title, { allowBare: true }) === i + 1);
    const count = results[current.choice - 1].eps;
    if (ordinary && count && count !== source.parts.length) return;
    const available = getUnboundPlaylistRanges(source, ranges, rules, state.bindings);
    if (!aiPlaylistRangeAt(available, source.partNo)) return;
    const live = () => isCurrent() && state.aiTitles?.preview() === item;
    const ensureLive = () => {
      if (!live()) throw new Error("播放列表或候选已变化，请重新确认绑定。");
    };
    let verified;
    try {
      verified = await verifyPlaylistBinding(source.parts, results, available, live, ordinary);
    } catch (error) {
      if (!live()) return false;
      if (error?.transportKind === "timeout") throw new Error("Bangumi 章节或关联条目请求超时，未保存映射。可重新点击绑定。");
      if (error?.transportKind) throw new Error("无法连接 Bangumi 核对播放列表，未保存映射。请稍后重试。");
      verified = false;
    }
    if (!isCurrent()) return false;
    ensureLive();
    if (verified === null) return;
    if (!verified) {
      // Never save an unchecked playlist, or silently turn a failed plan
      // into a binding for the entire archive.
      const manual = await requestInlineConfirm({
        message: "无法核对所有条目的正片章节或前后篇关系，未保存播放列表映射。继续按常规方式绑定所选条目吗？",
        confirmLabel: "常规绑定", isCurrent: live,
      });
      if (!manual || !isCurrent()) return false;
      ensureLive();
      return;
    }
    const offsetHint = ordinary
      ? "\n分 P 从第 1 集开始，Bangumi 从第 0 集开始。绑定播放列表按上面的顺序对应，常规绑定沿用标题集号。" : "";
    const confirmed = await requestInlineConfirm({
      message: formatPlaylistBindingPrompt(source, results, available) + offsetHint, isCurrent: live, confirmLabel: "绑定播放列表",
      secondaryLabel: "常规绑定",
    });
    if (confirmed === null || !isCurrent()) return false;
    ensureLive();
    if (!confirmed) return;
    let saved = false;
    await updateStoredCollectionMappings((mappings, bindings) => {
      if (!isCurrent()) return false;
      ensureLive();
      const latest = getCollectionMappingRules(source.bvid, mappings);
      if (JSON.stringify(latest) !== JSON.stringify(rules) || JSON.stringify(archiveBindings(bindings)) !== originals) {
        throw new Error("播放列表的绑定已变化，请重新确认。");
      }
      const savedAt = Date.now();
      for (const row of available) {
        const { first, last, choice, episode, segments } = row;
        const rule = {
          bvid: source.bvid, id: "playlist:" + first + "-" + last + ":" + savedAt, seasonKey: "playlist",
          sourceStart: first, sourceEnd: first + (last - first + 1) / segments - 1,
          targetStart: episode, subjectId: results[choice - 1].id, targetEpisodeZero: row.targetEpisodeZero === true,
          partTitles: source.parts.slice(first - 1, last), targetEpisodeIds: row.targetEpisodeIds,
          segmentCount: segments, autoProgress: true,
        };
        validateCollectionRangeBindingWrite(mappings, { rule }, bindings);
        putCollectionMappingRule(mappings, rule);
      }
      saved = true;
      return true;
    }, undefined, state.confirmCurrentSession);
    return saved;
  }

  async function removeStalePlaylistRange() {
    const layout = getCurrentCollectionLayoutContext();
    if (!layout || layout.currentKind === "episode") return;
    const { bvid, partNo } = layout.part;
    const rule = getPlaylistRangeAt(getCollectionMappingRules(bvid), partNo);
    if (!rule) return;
    const route = captureRouteContext();
    const account = state.accountVersion;
    const current = () => {
      if (!isRouteContextCurrent(route) || account !== state.accountVersion || state.routeRefreshPending) return false;
      const live = getCurrentCollectionLayoutContext();
      return live?.part.bvid === bvid && live.part.partNo === partNo && live.currentKind !== "episode";
    };
    const message = "移除 " + formatCollectionSourceRange(rule) + " 的本地映射和分段记录？其他范围和 Bangumi 记录会保留。";
    if (!await requestInlineConfirm({ danger: true, message, isCurrent: current, confirmLabel: "移除映射" }) || !current()) return;
    let removed = false;
    await updateStoredCollectionMappings(mappings => {
      if (!current()) return false;
      removed = removeCollectionMappingRule(mappings, bvid, rule);
      return removed;
    }, undefined, state.confirmCurrentSession);
    if (!removed) return;
    try {
      await clearCollectionSegmentProgressForRule(bvid, rule.id, rule.subjectId);
    } finally {
      if (isRouteContextCurrent(route) && account === state.accountVersion) {
        refreshCurrentBindingIfChanged();
        render();
      }
    }
  }
