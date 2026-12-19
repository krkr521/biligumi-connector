"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { USERSCRIPT_PATH, EXTENSION_PATH, readSource } = require("./_source");
const { loadParsingFixture } = require("./_parsing-fixture");

const constants = [
  "EPISODE_PATTERNS", "EPISODE_NUMBER_SOURCE", "EPISODE_MARKER_SOURCE",
  "EPISODE_RANGE_MARKER_SOURCE", "LABELED_EPISODE_RANGE_SOURCE", "COMMON_RESOLUTIONS",
  "TITLE_PROPERTY_TAGS", "NON_MAIN_EPISODE_PATTERN", "NON_MAIN_KEYWORD_PATTERN",
  "WHITELIST_NEWS_NON_MAIN_PATTERN",
];
const functions = [
  "normalizeBindings", "isUsableBindingEvidence", "normalizeBindingEpisodeTotal", "getCurrentDirectBindingSubjectId",
  "getCurrentBinding", "getTitleBindingKey", "getTitleBindingTitleToken",
  "getTitleBindingInfo", "getTitleEdition", "canReuseTitleBinding", "canReuseOfficialDirectBinding",
  "doesCurrentTitleMatchSubjectEvidence", "isTitleEvidenceMatch", "hasTitleSeasonConflict",
  "getTitleSubdivisionInfo", "hasTitleSubdivisionConflict",
  "getTitleSeasonNumber", "getTitleSeasonEvidence", "parseChineseTitleNumber", "getTitleBigramDice",
  "normalizeBindingToken", "normalizeTitleMatchToken", "resolveCurrentPageTitle",
  "cleanTitle", "extractAnimeWorkTitle", "extractQuotedWorkTitle", "getNonMainTitleSource",
  "extractTitleBeforeEpisodeMarker", "extractTitleAfterJapaneseQuoteBeforeEpisode",
  "stripNonMainEdgeBracketTags", "stripNonMainMarkerTail", "stripNonMainPromoSuffix",
  "normalizeTitleText", "cleanupAnimeTitle", "stripEpisodeMarkersAtEdges", "isTitleMetaTag",
  "isTitlePropertyTag", "isSeasonMarker", "isEpisodeMarkerToken", "isCommonResolutionNumber",
  "isReleaseInfoTag", "isNonMainEpisodeTitle", "isWhitelistNewsNonMainTitle",
  "detectEpisodeNo", "isTotalEpisodeCountMatch", "isEpisodeRangeMatch", "hasEpisodeRangeMarker", "normalizeEpisodeSeparators", "hasMultipleEpisodeLabels",
  "parseChineseNumber",
];

function setup(source) {
  const sandbox = {
    rawTitle: "【第二季】葬送的芙莉莲 第1集", seriesTitle: "", officialContextTitle: "", official: false,
    state: {
      subjectId: null, message: "", bindingGuardMessage: "", pageTitle: "", bindings: {},
      bindingSubjects: { "111": { names: ["葬送的芙莉莲"], totalEpisodes: 28 } },
    },
    STORAGE: { bindings: "bindings", bindingSubjects: "bindingSubjects", collectionMappings: "collectionMappings" },
    getPageTitle: () => sandbox.rawTitle,
    getSeriesTitle: () => sandbox.seriesTitle,
    getOfficialBangumiContextTitle: () => sandbox.officialContextTitle,
    getOfficialBangumiDistinctSectionTitle: () => "",
    shouldUseRawTitleForPreview: () => false,
    getPageOwnerInfo: () => ({ mid: "42" }),
    readJsonValue: (key, fallback) => sandbox.state[key] || fallback,
    normalizeCollectionMappings: (value) => value,
    normalizeBindingSubjects: (value) => value,
    getCurrentCollectionPartContext: () => null,
    getCurrentCollectionLayoutContext: () => null,
    getDirectBindingKeysForCurrentPage: () => ["/video/BVNEW"],
    getCurrentLongVideoPartBindingKey: () => "",
    getOfficialBangumiBaseBindingKeys: () => [],
    isOfficialBangumiPage: () => sandbox.official,
    getCrossOwnerTitleBinding: () => null,
    getNonMainTitleBinding: () => null,
    getTitleBindingSubjectIdsByToken: () => [],
    migrations: [],
    migrateCurrentBindingKeys: (id) => sandbox.migrations.push(id),
  };
  return loadParsingFixture(source, functions, sandbox, constants);
}

for (const [label, file] of [["userscript", USERSCRIPT_PATH], ["extension", EXTENSION_PATH]]) {
  const source = readSource(file);
  function titleReuseFixture(owner, title = "工作细胞 第2集") {
    const api = setup(source);
    loadParsingFixture(source, [
      "getCrossOwnerTitleBinding", "getUniqueTitleBindingByToken", "getTitleBindingSubjectIdsByToken",
    ], api, []);
    api.isWhitelistedOwner = () => true;
    api.getPageOwnerInfo = () => ({ mid: owner });
    api.rawTitle = title;
    api.state.bindings[api.getTitleBindingKey()] = 111;
    api.getPageOwnerInfo = () => ({ mid: "42" });
    return api;
  }

  test(label + ": a missing multi-P menu cannot authorize an archive or title migration", () => {
    for (const owner of ["42", "84"]) {
      const api = titleReuseFixture(owner);
      const part = { partNo: 1, partCount: 2, title: "" };
      api.state.routeSelectionKey = "/VIDEO/BVNEW:p1";
      api.getCurrentVideoPartContext = () => part;
      assert.equal(api.getCurrentBinding(), null);
      assert.deepEqual(api.migrations, []);

      part.title = "第2集";
      assert.equal(api.getCurrentBinding(), 111, "a confirmed ordinary part can still reuse its title");
      assert.deepEqual(api.migrations, [111]);

      part.title = "";
      api.state.bindings = { "/video/BVNEW": 222 };
      assert.equal(api.getCurrentBinding(), 222, "existing direct bindings remain readable");
      assert.deepEqual(api.migrations, [111], "do not publish an unconfirmed title alias either");
    }
  });

  test(label + ": movie and special labels dropped from search cannot migrate or replace the TV binding", () => {
    for (const owner of ["42", "77"]) {
      const api = titleReuseFixture(owner);
      loadParsingFixture(source, ["getBindingKeysForCurrentPage", "shouldUseRawTitleForPreview"], api, []);
      api.isWhitelistedPage = () => true;
      api.state.nonMainPreviewEnabled = true;
      api.state.bindingSubjects[111] = { names: ["工作细胞"] };
      for (const rawTitle of ["【特别篇】工作细胞 第1集", "[劇場版] 工作细胞 第1集", "TV动画《工作细胞》特别篇 第1集"]) {
        api.rawTitle = rawTitle;
        assert.equal(api.resolveCurrentPageTitle(), "工作细胞", rawTitle);
        assert.equal(api.getCurrentBinding(), null, rawTitle);
        const keys = Array.from(api.getBindingKeysForCurrentPage());
        assert.ok(!keys.includes("title:42|工作细胞"), "a manual edit cannot overwrite the TV title");
      }
      assert.deepEqual(api.migrations, []);
      api.state.bindings["/video/BVNEW"] = 222;
      assert.equal(api.getCurrentBinding(), 222, "manual exact bindings win");
      delete api.state.bindings["/video/BVNEW"];
      for (const title of ["【工作细胞】 第1集", "《工作细胞》 第1集", "工作细胞 第1集《特别篇》", "【剧场版】工作细胞 PV"]) {
        api.rawTitle = title;
        assert.equal(api.getCurrentBinding(), 111, title);
      }
    }
  });

  test(label + ": bracketed OVA, OAD and SP labels keep preview search but cannot replace a TV binding", () => {
    for (const owner of ["42", "77"]) {
      const api = titleReuseFixture(owner);
      loadParsingFixture(source, [
        "getBindingKeysForCurrentPage", "shouldUseRawTitleForPreview", "getNonMainTitleBinding",
        "getNonMainPreviewTitleToken", "getNonMainPreviewKeyword", "isAutoPreviewTitle", "isNonMainPreviewPage",
      ], api, ["AUTO_PREVIEW_TITLE_PATTERN"]);
      api.isWhitelistedPage = () => true;
      api.state.nonMainPreviewEnabled = true;
      api.state.bindingSubjects[111] = { names: ["工作细胞"] };
      for (const [title, edition] of [
        ["【OVA】工作细胞", "ova"], ["【OAD】工作细胞", "oad"], ["【SP】工作细胞", "sp"],
        ["[ova] 工作细胞", "ova"], ["TV动画《工作细胞》（ ＯＡＤ ）", "oad"],
        ["TV动画《工作细胞》（特别篇）", "特别篇"],
      ]) {
        api.rawTitle = api.state.rawTitle = title + " 第1集";
        assert.equal(api.resolveCurrentPageTitle(), "工作细胞", title);
        assert.equal(api.getCurrentBinding(), null, title);
        assert.deepEqual(Array.from(api.getBindingKeysForCurrentPage()), ["/video/BVNEW", "title:42|工作细胞" + edition]);
      }
      assert.deepEqual(api.migrations, []);
      for (const title of ["【OVA】工作细胞 PV", "【OAD】工作细胞 预告", "【Spring】工作细胞 第1集", "工作细胞 第1集《特别篇》"]) {
        api.rawTitle = api.state.rawTitle = title;
        assert.equal(api.getTitleBindingKey(), "title:42|工作细胞", title);
        assert.equal(api.getCurrentBinding(), 111, title);
      }
      api.state.bindings["title:" + owner + "|工作细胞ova"] = 222;
      api.state.bindingSubjects[222] = { names: ["工作细胞 OVA"] };
      api.rawTitle = api.state.rawTitle = "[ova] 工作细胞 第2集";
      assert.equal(api.getCurrentBinding(), 222, "another OVA still resolves its own binding");
    }
  });

  test(label + ": old OVA, OAD and SP title aliases cannot authorize a TV episode migration", () => {
    for (const owner of ["42", "77"]) {
      const api = titleReuseFixture(owner);
      for (const name of ["工作细胞 OVA", "工作细胞 OAD", "工作细胞 SP", "工作细胞（ＯＶＡ）"]) {
        api.state.bindingSubjects[111] = { names: [name] };
        assert.equal(api.getCurrentBinding(), null, name);
      }
      assert.deepEqual(api.migrations, []);
      api.state.bindingSubjects[111] = { names: ["工作细胞", "Spring", "NOVA", "SPY×FAMILY"] };
      assert.equal(api.getCurrentBinding(), 111, "letters inside an English name are not edition labels");
    }
  });

  test(label + ": an extra's cached name rejects an old generic key while identical extra titles still work", () => {
    for (const owner of ["42", "77"]) {
      const api = titleReuseFixture(owner);
      for (const name of ["工作细胞 特别篇", "劇場版 工作細胞", "工作细胞特别篇", "剧场版工作细胞"]) {
        api.state.bindingSubjects[111] = { names: [name] };
        assert.equal(api.getCurrentBinding(), null, name);
      }
      assert.deepEqual(api.migrations, []);
      for (const [title, name] of [["【特别篇】工作细胞", "工作细胞 特別篇"], ["【剧场版】工作细胞", "劇場版 工作細胞"],
        ["工作细胞特别篇", "工作细胞 特别篇"], ["剧场版工作细胞", "剧场版 工作细胞"],
        ["《86》", "86"], ["《22/7》", "22/7"], ["《3月的狮子》", "3月的狮子"],
        ["【Spring】", "Spring"], ["《NOVA》", "NOVA"], ["【SPY×FAMILY】", "SPY×FAMILY"]]) {
        const matching = titleReuseFixture(owner, title + " 第1集");
        matching.rawTitle = title + " 第2集";
        matching.state.bindingSubjects[111] = { names: [name] };
        assert.equal(matching.getCurrentBinding(), 111, title);
      }
    }
  });

  test(label + ": conflicting seasons cannot authorize a same-owner or cross-owner title migration", () => {
    for (const owner of ["42", "77"]) {
      const api = titleReuseFixture(owner);
      for (const [tag, names] of [
        ["【第二季】", ["工作细胞 第一季", "工作细胞 第二季"]],
        ["【第一季】", ["工作细胞 第二季", "工作细胞 First Season"]],
        ["", ["工作细胞 第一季", "工作细胞 Season II"]],
        ["【第二季】", ["工作细胞 S1/S2", "工作细胞 第2季"]],
        ["【S1/S2】", ["工作细胞 第一季"]],
        ["【全两季】", ["工作细胞"]],
      ]) {
        api.rawTitle = tag + "工作细胞 第1集";
        api.state.bindingSubjects[111] = { names };
        assert.equal(api.getCurrentBinding(), null, tag + names.join(", "));
        assert.match(api.state.bindingGuardMessage, /季度/);
      }
      assert.deepEqual(api.migrations, []);
      api.state.bindings["/video/BVNEW"] = 222;
      assert.equal(api.getCurrentBinding(), 222, "an explicit BV binding still wins");
      delete api.state.bindings["/video/BVNEW"];
      api.rawTitle = "【第二季】工作细胞 第1集";
      api.state.bindingSubjects[111] = { names: ["工作细胞", "工作细胞 第二季", "Cells at Work! Season II"] };
      assert.equal(api.getCurrentBinding(), 111, "equivalent and unnumbered aliases do not conflict");
    }
  });

  test(label + ": an official extra cannot read or replace its parent through a cleaned section label", () => {
    const api = setup(source);
    loadParsingFixture(source, [
      "getOfficialBangumiSectionTitle", "getOfficialBangumiContextTitle", "stripOfficialBangumiProgressSuffix",
      "normalizeOfficialBangumiSectionTitle", "getOfficialBangumiDistinctSectionTitle", "isOfficialBangumiSectionContainedInSeries",
      "getOfficialBangumiSectionBindingKeys", "getDirectBindingKeysForCurrentPage", "getBindingKeysForCurrentPage",
    ], api, []);
    const parent = "bili:md123";
    Object.assign(api, {
      official: true, rawTitle: "工作细胞 第1集", seriesTitle: "工作细胞",
      getOfficialBangumiPlayingSectionTitle: () => api.section, getOfficialBangumiBaseBindingKeys: () => [parent],
    });
    api.state.bindingSubjects[111] = { names: ["工作细胞"] };
    api.state.bindings = { [parent]: 111, "title:42|工作细胞": 111 };
    for (const [section, token] of [
      ["OVA (1/2)", "ova"], ["OVA2", "ova2"], ["OAD", "oad"], ["SP", "sp"],
      ["【特别篇】", "特别篇"], ["【剧场版】", "剧场版"], ["剧场版 1", "剧场版1"], ["剧场版 2（1/1）", "剧场版2"],
      ["『86』", "86"], ["22/7", "227"],
    ]) {
      api.section = section;
      assert.equal(api.getCurrentBinding(), null, section);
      const keys = Array.from(api.getBindingKeysForCurrentPage());
      assert.deepEqual(keys, [parent + "|section:" + token, "title:42|工作细胞" + token], section);
      for (const key of keys) api.state.bindings[key] = 222;
      assert.equal(api.getCurrentBinding(), 222, "the explicit section binding remains readable");
    }
    for (const section of ["正片 (1/12)", "【工作细胞】", "第1集"]) {
      api.section = section;
      assert.equal(api.getCurrentBinding(), 111, section);
      assert.equal(api.state.bindings["title:42|工作细胞"], 111);
    }
    loadParsingFixture(source, ["shouldUseRawTitleForPreview"], api, []);
    api.state.nonMainPreviewEnabled = true;
    api.section = "OVA";
    api.rawTitle = "工作细胞 OVA 第1集";
    assert.equal(api.resolveCurrentPageTitle(), "工作细胞", "the preview still searches the base title");
    assert.equal(api.getTitleBindingKey(), "title:42|工作细胞ova", "a preview cannot replace the parent's binding");
  });

  test(label + ": damaged metadata leaves exact bindings readable without authorizing title migration", () => {
    for (const raw of ["{", "[]", "null", "", null, 42, {}, [], '{"111":"bad"}', '{"111":null}',
      '{"111":{"names":"bad"}}', '{"111":{"names":[3]}}', '{"111":{"totalEpisodes":"?"}}', new Error("unavailable")]) {
      const api = setup(source);
      api.rawTitle = "葬送的芙莉莲 第1集";
      const records = { bindingSubjects: raw, bindings: JSON.stringify({ "title:42|葬送的芙莉莲": 111 }) };
      api.GM_getValue = (key, fallback) => {
        if (records[key] instanceof Error) throw records[key];
        return Object.hasOwn(records, key) ? records[key] : fallback;
      };
      loadParsingFixture(source, ["readValue", "readJsonValue", "tryParseJson"], api, []);
      assert.equal(api.getCurrentBinding(), null);
      assert.match(api.state.bindingGuardMessage, /缓存异常/);
      records.bindings = JSON.stringify({ "/video/BVNEW": 111 });
      assert.equal(api.getCurrentBinding(), 111);
      assert.deepEqual(api.migrations, []);
      delete records.bindingSubjects;
      records.bindings = JSON.stringify({ "title:42|葬送的芙莉莲": 111 });
      assert.equal(api.getCurrentBinding(), 111, "an absent cache still permits a confident match");
    }
  });

  test(label + ": a rejected first official key cannot shadow the active direct binding during cache recovery", () => {
    const api = setup(source);
    api.official = true;
    api.state.bindings = { "bili:md100": "111", "bili:ss200": "222" };
    api.state.bindingSubjects[222] = { names: "damaged" };
    api.getDirectBindingKeysForCurrentPage = () => ["bili:md100", "bili:ss200"];
    assert.equal(api.getCurrentBinding(), 222);
    assert.equal(api.getCurrentDirectBindingSubjectId(), 222);
    assert.equal(api.state.bindings["bili:ss200"], 222);
    assert.equal(api.state.bindingGuardMessage, "");
    assert.equal(api.state.message, "");
    assert.deepEqual(api.migrations, []);
  });

  test(label + ": numeric whitelist entries identify the uploader, never a substring of the page or name", () => {
    const api = loadParsingFixture(source, [
      "getCrossOwnerTitleBinding", "getUniqueTitleBindingByToken", "getTitleBindingSubjectIdsByToken",
      "getTitleBindingKey", "normalizeBindingToken", "normalizeWhitelistToken", "getWhitelistCandidates",
      "getBvIdFromUrl", "isWhitelistedOwner", "isWhitelistedPage", "matchesWhitelistEntry",
      "sanitizeWhitelistToken", "isSuspiciousWhitelistToken",
    ], {
      location: new URL("https://www.bilibili.com/video/BV1ABcd12345/?source=88888&ref=BV1AAAA12345"),
      state: { whitelist: [], pageKey: "/video/BV1ABcd12345", bindings: { "title:42|series": 111 } },
      getTitleBindingTitleToken: () => "series",
    }, []);
    for (const [owner, entry, ownerMatch, pageMatch] of [
      [{ mid: "9123456" }, "12345", false, false],
      [{ mid: "9123456", name: "12345" }, "12345", false, false],
      [{ username: "UP12345" }, "12345", false, false],
      [{ mid: "9123456" }, "88888", false, false],
      [{ mid: 12345 }, "12345", true, true],
      [{ uid: "12345" }, "12345", true, true],
      [{ uid: "12345678901234567890" }, "12345678901234567890", true, true],
      [{ name: "Example Studio" }, "Example", true, true],
      [{ name: "Example Studio" }, "BV1AAAA12345", false, false],
      [{ name: "Example Studio" }, "BV1ABcd12345", false, true],
      [{ name: "Example Studio" }, "/video/BV1ABcd12345", false, true],
    ]) {
      api.getPageOwnerInfo = () => owner;
      api.state.whitelist = [entry];
      assert.equal(api.isWhitelistedOwner(), ownerMatch, entry);
      assert.equal(api.isWhitelistedPage(), pageMatch, entry);
      assert.equal(api.getCrossOwnerTitleBinding(), ownerMatch ? 111 : null, entry);
    }
  });

  test(label + ": adding an AV page without a known uploader allows only that archive", () => {
    const api = loadParsingFixture(source, [
      "getPreferredWhitelistCandidate", "getCurrentRouteKey", "normalizeWhitelistToken", "getWhitelistCandidates",
      "getBvIdFromUrl", "isWhitelistedOwner", "isWhitelistedPage", "matchesWhitelistEntry",
      "sanitizeWhitelistToken", "isSuspiciousWhitelistToken",
    ], {
      URL, state: { whitelist: [] }, getPageOwnerInfo: () => ({}), getStableBiliSubjectKey: () => "",
      location: new URL("https://www.bilibili.com/video/av123?p=2"),
    }, []);
    const fallback = api.getPreferredWhitelistCandidate();
    assert.equal(fallback, "/video/av123");
    api.getPageOwnerInfo = () => ({ mid: "999", name: "UP123" });
    for (const entry of [fallback, "/video/av000123/", "https://WWW.BILIBILI.COM/VIDEO/AV123/", "http://bilibili.com/video/av123"]) {
      api.state.whitelist = [entry];
      for (const [path, allowed] of [
        ["/video/av1234", false], ["/video/av12", false], ["/video/av123", true], ["/video/AV000123/?p=3", true],
        ["/video/BV1D4bV6AE8p/?from=/video/av123/", false], ["/bangumi/play/ep123?ref=/video/av123", false],
      ]) {
        api.location = new URL(path, "https://www.bilibili.com");
        api.state.pageKey = api.getCurrentRouteKey();
        assert.equal(api.isWhitelistedOwner(), false, entry);
        assert.equal(api.isWhitelistedPage(), allowed, entry + " on " + path);
      }
    }
  });

  test(label + ": cross-owner and preview title bindings resolve only positive numeric IDs", () => {
    const api = loadParsingFixture(source, [
      "getTitleBindingSubjectIdsByToken", "getUniqueTitleBindingByToken",
      "getCrossOwnerTitleBinding", "getNonMainTitleBinding",
    ], {
      state: { bindings: {} }, isWhitelistedOwner: () => true, isNonMainPreviewPage: () => true,
      getTitleBindingKey: () => "title:42|series", getTitleBindingTitleToken: () => "series",
      getNonMainPreviewTitleToken: () => "series",
    }, []);
    for (const value of ["111", 111, -1, 0, "12.5", true, ["222"], "bad", null]) {
      api.state.bindings = { "title:24|series": value };
      const expected = value === 111 || value === "111" ? 111 : null;
      assert.equal(api.getCrossOwnerTitleBinding(), expected);
      assert.equal(api.getNonMainTitleBinding(), expected);
    }
    api.state.bindings = { "title:24|series": "111", "title:30|series": 111 };
    assert.equal(api.getCrossOwnerTitleBinding(), 111);
    api.state.bindings["title:30|series"] = 222;
    assert.equal(api.getCrossOwnerTitleBinding(), null);
  });

  test(`${label}: bracketed season metadata cannot inherit and migrate an older season`, () => {
    for (const rawTitle of ["【第二季】葬送的芙莉莲 第1集", "[S2] 葬送的芙莉莲 第1集"]) {
      const api = setup(source);
      api.rawTitle = rawTitle;
      api.state.bindings["title:42|葬送的芙莉莲"] = 111;
      assert.equal(api.getTitleBindingInfo().cleanedTitle, "葬送的芙莉莲");
      assert.equal(api.getTitleBindingInfo().seasonNo, 2);
      assert.equal(api.getCurrentBinding(), null);
      assert.deepEqual(api.migrations, []);
      assert.match(api.state.bindingGuardMessage, /季度/);
    }
  });

  test(`${label}: a subdivision-only alias cannot supply season evidence for a different BV or official EP`, () => {
    for (const part of ["Part-2", "Cour 2", "第二部"]) {
      const api = setup(source);
      api.rawTitle = `【第二季】Example Anime ${part} 第1集`;
      api.state.bindingSubjects["111"].names = ["Example Anime Season 1 Part 2", `Example Anime ${part}`];
      api.state.bindings[api.getTitleBindingKey()] = 111;
      assert.equal(api.getTitleBindingInfo().seasonNo, 2);
      assert.equal(api.getCurrentBinding(), null, part);
      assert.match(api.state.bindingGuardMessage, /季度/);
      api.official = true;
      api.state.bindings["/video/BVNEW"] = 111;
      assert.equal(api.getCurrentBinding(), null, "official direct binding also requires season evidence");
      assert.deepEqual(api.migrations, []);
      api.rawTitle = `【第一季】Example Anime ${part} 第1集`;
      assert.equal(api.getCurrentBinding(), 111, "a matching season and subdivision can still be reused");
      api.state.bindingSubjects["111"].names = ["Example Anime Season 2 Part 2", `Example Anime ${part}`];
      assert.equal(api.getCurrentBinding(), null, "an unseasoned alias cannot override explicit season-two evidence either");
      assert.deepEqual(api.migrations, [111]);
    }
  });

  test(`${label}: a trailing episode equal to the season or subdivision number keeps the same title binding`, () => {
    for (const marker of ["Part-2", "Part 2", "Cour 2", "Season 2", "S 2", "シーズン 2"]) {
      const api = setup(source);
      const name = "Example Anime " + marker;
      api.state.bindingSubjects["111"].names = [name];
      api.rawTitle = name;
      const key = api.getTitleBindingKey();
      assert.match(key, /2$/, "the marker itself keeps its number");
      api.state.bindings[key] = 111;
      for (const episode of ["01", "02"]) {
        api.rawTitle = name + " " + episode;
        assert.equal(api.getTitleBindingKey(), key, api.rawTitle);
        assert.equal(api.getCurrentBinding(), 111, api.rawTitle);
      }
      assert.deepEqual(api.migrations, [111, 111]);
    }
  });

  test(`${label}: matching second-season evidence and ordinary first-season reuse still work`, () => {
    const api = setup(source);
    api.state.bindings["title:42|葬送的芙莉莲"] = 111;
    api.state.bindingSubjects["111"].names = ["葬送的芙莉莲", "葬送的芙莉莲 第二季"];
    assert.equal(api.getCurrentBinding(), 111);
    assert.deepEqual(api.migrations, [111]);
    api.rawTitle = "【第一季】葬送的芙莉莲 第2集";
    api.state.bindingSubjects["111"].names = ["葬送的芙莉莲"];
    assert.equal(api.getCurrentBinding(), 111);
    api.rawTitle = "葬送的芙莉莲 第3集";
    assert.equal(api.getCurrentBinding(), 111);
    api.state.bindingSubjects["111"].names = ["葬送的芙莉莲 第二季"];
    assert.equal(api.getCurrentBinding(), null, "an unseasoned title must not silently become season two");
  });

  test(`${label}: title-body priority survives extracting raw season evidence`, () => {
    const api = setup(source);
    api.rawTitle = "【第二季】TV动画《葬送的芙莉莲》 第1话《冒险的终点》";
    const info = api.getTitleBindingInfo();
    assert.equal(info.cleanedTitle, "葬送的芙莉莲");
    assert.equal(info.seasonNo, 2);
    api.officialContextTitle = "BanG Dream! 梦想协奏曲 第三季 元祖迷你";
    api.seriesTitle = "BanG Dream! 梦想协奏曲 第三季";
    api.rawTitle = "BanG Dream! 梦想协奏曲 第三季 第2集";
    assert.equal(api.getTitleBindingInfo().cleanedTitle, "BanG Dream! 梦想协奏曲 第三季 元祖迷你");
    assert.equal(api.getTitleBindingInfo().seasonNo, 3);
  });

  test(`${label}: English season guards run before punctuation and spaces are removed`, () => {
    const api = setup(source);
    api.official = true;
    api.rawTitle = "Example Anime Season 2 Episode 1";
    api.seriesTitle = "Example Anime Season 2";
    api.state.bindingSubjects["111"].names = ["Example Anime"];
    assert.equal(api.canReuseOfficialDirectBinding(111), false);
    api.state.bindingSubjects["111"].names = ["Example Anime Season 2"];
    assert.equal(api.canReuseOfficialDirectBinding(111), true);
    api.officialContextTitle = "Example Anime";
    api.seriesTitle = "[S2] Example Anime";
    api.rawTitle = "[S2] Example Anime Episode 1";
    api.state.bindingSubjects["111"].names = ["Example Anime"];
    assert.equal(api.canReuseOfficialDirectBinding(111), false, "a cleaned official context must retain its raw S2 evidence");
  });

  test(`${label}: same-season title reuse rejects conflicting parts without migrating the binding`, () => {
    for (const [current, stored] of [["Part 2", "Part 1"], ["2nd cour", "1st cour"], ["第2部", "第1部"], ["Ｐａｒｔ ２", "Part One"]]) {
      const api = setup(source);
      api.rawTitle = `[${current}] Example Anime Season 4 第1集`;
      api.state.bindingSubjects["111"].names = [`[${stored}] Example Anime Season 4`];
      const info = api.getTitleBindingInfo();
      assert.equal(info.seasonNo, 4, "the season remains independent from its subdivision");
      api.state.bindings[api.getTitleBindingKey()] = 111;
      assert.equal(api.getCurrentBinding(), null, current);
      assert.deepEqual(api.migrations, [], current);
      assert.match(api.state.bindingGuardMessage, /篇章/);
    }
  });

  test(`${label}: matching part evidence and ordinary full-season reuse continue to resolve`, () => {
    const api = setup(source);
    api.rawTitle = "[Part 2] Example Anime Season 4 第1集";
    api.state.bindings[api.getTitleBindingKey()] = 111;
    api.state.bindingSubjects["111"].names = ["Example Anime Season 4", "Example Anime Season 4 Part Two"];
    assert.equal(api.getCurrentBinding(), 111, "a generic alias does not erase matching subdivision evidence");
    assert.deepEqual(api.migrations, [111]);
    api.state.bindingSubjects["111"].names = ["Example Anime Season 4"];
    assert.equal(api.getCurrentBinding(), null, "a part needs corresponding cached evidence");
    api.rawTitle = "Example Anime Season 4 第2集";
    api.state.bindings[api.getTitleBindingKey()] = 111;
    assert.equal(api.getCurrentBinding(), 111, "ordinary seasons do not require subdivision metadata");
    api.state.bindingSubjects["111"].names = ["Example Anime Season 4 Part 2"];
    assert.equal(api.getCurrentBinding(), null, "a full-season page cannot silently inherit a specific part");
  });

  test(`${label}: official direct reuse retains raw part evidence when the series title is generic`, () => {
    const api = setup(source);
    api.official = true;
    api.rawTitle = "[Part 2] Example Anime Season 4 第1集";
    api.seriesTitle = "Example Anime Season 4";
    api.officialContextTitle = "Example Anime Season 4";
    api.state.bindings["/video/BVNEW"] = 111;
    api.state.bindingSubjects["111"].names = ["Example Anime Season 4 Part 1"];
    assert.equal(api.getCurrentBinding(), null);
    assert.deepEqual(api.migrations, []);
    api.state.bindingSubjects["111"].names = ["Example Anime Season 4", "Example Anime Season 4 Part 2"];
    assert.equal(api.getCurrentBinding(), 111);
    api.state.bindingSubjects["111"].names.push("Example Anime Season 4 Part 1");
    assert.equal(api.getCurrentBinding(), null, "conflicting cached aliases cannot establish a unique part");
  });
}
