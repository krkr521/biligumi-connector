  // Reuse the ordinary local query. A corrected title comes from a public
  // candidate and is never automatically submitted as a second search.
  function getAiTitleRecovery() {
    const keyword = getInlineAutoPreviewKeyword().trim();
    if (!keyword || parseBangumiSubjectId(keyword) || !/[\p{L}\p{N}]/u.test(keyword)) return null;
    return { keyword, season: getTitleSeasonNumber(keyword) || null };
  }

  function aiRecoveryStem(value) {
    return String(value || "").normalize("NFKC").toLowerCase()
      .split(/第\s*[\d一二两兩三四五六七八九十]+\s*[季期]|(?:season|s)\s*\d+/i)[0].replace(/[^\p{L}\p{N}]/gu, "");
  }

  // A title reply can be well-formed but contain only the same masked
  // abbreviation or an uploader's generic label for the episodes.
  function getAiEchoRecovery(result) {
    const stem = aiRecoveryStem(result.title);
    const placeholder = /^(?:学习资料|學習資料|学习材料|學習材料)$/.test(stem);
    if (!placeholder && !/^\p{Script=Han}{2,3}$/u.test(stem)) return null;
    const recovery = getAiTitleRecovery();
    if (!recovery) return null;
    if (placeholder && aiRecoveryStem(recovery.keyword) !== stem) return recovery;
    const season = getTitleSeasonNumber(result.title) || result.season;
    return recovery.season > 1 && (!season || season === recovery.season)
      && aiRecoveryStem(recovery.keyword) === stem ? recovery : null;
  }

  function aiRecoveryChoiceAllowed(subject, recovery) {
    if (!subject || subject.type !== 2) return false;
    if (!recovery.season) return true;
    const seasons = [subject.name_cn, subject.name].map(value => getTitleSeasonEvidence(value || "")).filter(n => n !== 0);
    return seasons.length ? seasons.every(season => season === recovery.season) : recovery.season === 1;
  }

  // A popular series can fill the first page with earlier seasons and
  // specials. Supplement a full page only when the menu shows an actual
  // gap. Send one season number with the existing keyword, never a P title.
  async function supplementAiPlaylistSeasons(results, keyword, source, live) {
    const stem = aiRecoveryStem(keyword);
    if (stem.length < 2 || getTitleSeasonNumber(keyword)) return results;
    const seasons = new Set([source.parts[source.partNo - 1], ...source.parts].map(getTitleSeasonNumber).filter(Boolean));
    if (seasons.size < 2) return results;
    const seasonOf = subject => {
      if (subject.type !== 2) return 0;
      const names = [subject.name_cn, subject.name].filter(Boolean);
      if (!names.some(name => aiRecoveryStem(name).includes(stem))) return 0;
      return names.map(getTitleSeasonNumber).find(Boolean) || 1;
    };
    const known = results.map(seasonOf);
    // A franchise indexed by arc names only needs the model's judgment.
    if (!known.some(n => n > 1)) return results;
    const missing = [...seasons].find(n => n > 1 && !known.includes(n));
    if (!missing || !live()) return results;
    try {
      const suffix = "〇一二三四五六七八九十"[missing] || missing;
      const response = await bgmRequest("/v0/search/subjects?limit=8", {
        relayMode: "preview", relayKeyword: keyword, method: "POST", dedup: true, maxRetries: 0,
        body: { keyword: keyword + " 第" + suffix + "季", sort: "match", filter: { type: [2] } },
      });
      if (!live()) return results;
      const seen = new Set(results.map(row => row.id));
      const extra = [];
      for (const row of parseSubjectSearchResults(response)) {
        if (seen.has(row.id) || seasonOf(row) !== missing) continue;
        seen.add(row.id);
        extra.push(row);
      }
      if (!extra.length) return results;
      // Retain the original order, protecting entries for all labeled
      // seasons before using any remaining slots for other candidates.
      const keep = new Set(results.filter((_, i) => seasons.has(known[i])));
      const added = extra.slice(0, 8 - keep.size);
      for (const row of results) if (keep.size + added.length < 8) keep.add(row);
      return added.length ? [...results.filter(row => keep.has(row)), ...added] : results;
    } catch {
      return results;
    }
  }

  // A short title can retrieve an earlier cour but miss the correct season
  // entirely. Follow at most two unambiguous anime sequel links. The model
  // never supplies the ID, URL, or a new search term.
  async function expandAiTitleCandidates(results, recovery, partCount, live) {
    if (!(recovery.season > 1)) return results;
    const compact = text => String(text || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const stem = aiRecoveryStem(recovery.keyword);
    if (stem.length < 2) return results;
    const matches = subject => subject.type === 2 && [subject.name_cn, subject.name].some(name => {
      const title = compact(name);
      if (title.includes(stem)) return true;
      // A censored title can have omitted characters between those left.
      if (stem.length > 6 || !title.startsWith(stem[0])) return false;
      let i = 0;
      for (const char of title.slice(0, stem.length + 4)) if (char === stem[i]) i++;
      return i === stem.length;
    });
    const same = results.filter(matches);
    const found = same.filter(row => aiRecoveryChoiceAllowed(row, recovery));
    if (found.length > 1 || (found.length && !(partCount > found[0].eps))) return results;
    let anchor = found[0] || same[0];
    if (!anchor) return results;
    const added = [];
    const seen = new Set(results.map(row => row.id));
    const options = { relayMode: "preview", relayKeyword: recovery.keyword, maxRetries: 0 };
    for (let hop = 0; hop < 2 && live(); hop++) {
      try {
        const links = await bgmRequest("/v0/subjects/" + anchor.id + "/subjects", options);
        if (!live() || !Array.isArray(links)) break;
        const edges = links.filter(row => row?.type === 2 && row.relation === "续集");
        const next = edges[0];
        if (edges.length !== 1 || !Number.isSafeInteger(next.id) || next.id <= 0 || seen.has(next.id)
          || !matches(next) || !aiRecoveryChoiceAllowed(next, recovery)) break;
        const subject = await bgmRequest("/v0/subjects/" + next.id, options);
        if (!live() || subject?.id !== next.id || !matches(subject) || !aiRecoveryChoiceAllowed(subject, recovery)) break;
        added.push(subject);
        seen.add(subject.id);
        anchor = subject;
        if (found.length || !(partCount > subject.eps)) break;
      } catch {
        // Supplementary public metadata must not hide the local candidates.
        break;
      }
    }
    return added.length ? [...results.slice(0, 8 - added.length), ...added] : results;
  }
