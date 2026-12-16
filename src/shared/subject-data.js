  // @platform load-subject-bundle.js

  async function loadSubjectCharacters(subjectId, relayScope = null) {
    try {
      const apiResponse = await bgmRequest(`/v0/subjects/${subjectId}/characters`, { dedup: true, relayScope });
      const characters = Array.isArray(apiResponse) ? apiResponse : [];
      return { characters: sortCharactersLikeBangumi(characters), error: "" };
    } catch (error) {
      return {
        characters: [],
        error: error && error.message ? error.message : "角色信息读取失败",
      };
    }
  }

  function parseCharacterActorRelations(doc) {
    const relationsByCharacter = {};
    doc.querySelectorAll("#browserItemList .item").forEach((item) => {
      const characterAnchor = item.querySelector('h2.subtitle a[href*="/character/"]');
      const characterMatch = String(characterAnchor && characterAnchor.getAttribute("href") || "").match(/\/character\/(\d+)/);
      const characterId = Number(characterMatch && characterMatch[1]) || 0;
      if (!characterId) return;
      const relations = [];
      item.querySelectorAll(".actorBadge.badge_actor").forEach((badge, order) => {
        const actorAnchor = badge.querySelector('a.l[href*="/person/"]') || badge.querySelector('a[href*="/person/"]');
        const actorMatch = String(actorAnchor && actorAnchor.getAttribute("href") || "").match(/\/person\/(\d+)/);
        const actorId = Number(actorMatch && actorMatch[1]) || 0;
        const name = String(actorAnchor && actorAnchor.textContent || "").trim();
        if (!actorId || !name) return;
        const relationNode = badge.querySelector(".tip_j");
        const relation = String(
          badge.getAttribute("att-rlt-type-name")
          || badge.getAttribute("attr-rlt-type-name")
          || relationNode && relationNode.textContent
          || "CV",
        ).trim();
        relations.push({
          actorId,
          name,
          relation,
          primary: badge.getAttribute("attr-rlt-primary") === "1",
          order,
        });
      });
      if (relations.length) relationsByCharacter[characterId] = relations;
    });
    return relationsByCharacter;
  }

  function applyCharacterActorRelations(characters, relationsByCharacter) {
    const source = Array.isArray(characters) ? characters : [];
    const relationSource = relationsByCharacter && typeof relationsByCharacter === "object" ? relationsByCharacter : {};
    return source.map((character) => {
      const relations = relationSource[Number(character && character.id)] || [];
      if (!Array.isArray(relations) || !relations.length) return character;
      const relationByActorId = new Map(relations.map((entry) => [Number(entry.actorId), entry]));
      const seenActorIds = new Set();
      const actors = (Array.isArray(character.actors) ? character.actors : [])
        .filter((actor) => actor && actor.name)
        .map((actor) => {
          const actorId = Number(actor.id) || 0;
          const relation = relationByActorId.get(actorId);
          if (!relation) return { ...actor, _biligumiOrder: Number.MAX_SAFE_INTEGER };
          seenActorIds.add(actorId);
          return {
            ...actor,
            _biligumiRelation: relation.relation,
            _biligumiPrimary: relation.primary === true,
            _biligumiOrder: Number(relation.order) || 0,
          };
        });
      relations.forEach((relation) => {
        const actorId = Number(relation.actorId) || 0;
        if (!actorId || seenActorIds.has(actorId) || !relation.name) return;
        actors.push({
          id: actorId,
          name: relation.name,
          _biligumiRelation: relation.relation,
          _biligumiPrimary: relation.primary === true,
          _biligumiOrder: Number(relation.order) || 0,
        });
      });
      actors.sort((left, right) => left._biligumiOrder - right._biligumiOrder);
      return { ...character, actors };
    });
  }

  async function loadSubjectInfoSupplement(subjectId) {
    if (!state.subjectInfoPanelEnabled || !subjectId) return { links: {}, rows: [], actorRelations: {} };
    const key = String(subjectId);
    if (subjectInfoLinkCache.has(key)) return subjectInfoLinkCache.get(key);
    if (subjectInfoLinkRequests.has(key)) return subjectInfoLinkRequests.get(key);
    const promise = bgmWebRequest(`/subject/${encodeURIComponent(key)}`)
      .then(parseSubjectInfoSupplement)
      .then((supplement) => {
        subjectInfoLinkCache.set(key, supplement);
        return supplement;
      })
      .catch(() => ({ links: {}, rows: [], actorRelations: {} }))
      .finally(() => subjectInfoLinkRequests.delete(key));
    subjectInfoLinkRequests.set(key, promise);
    return promise;
  }

  function refreshSubjectInfoLinksInBackground(subjectId) {
    if (!state.subjectInfoPanelEnabled || !subjectId) return;
    const expectedSubjectId = Number(subjectId);
    loadSubjectInfoSupplement(subjectId)
      .then((supplement) => {
        if (Number(state.subjectId) !== expectedSubjectId) return;
        state.subjectInfoLinks = supplement && supplement.links ? supplement.links : {};
        state.subjectInfoWebRows = supplement && Array.isArray(supplement.rows) ? supplement.rows : [];
        const actorRelations = supplement && supplement.actorRelations ? supplement.actorRelations : {};
        if (Object.keys(actorRelations).length) {
          state.characters = applyCharacterActorRelations(state.characters, actorRelations);
          syncCharacterStrip();
        }
        syncSubjectInfoPanel();
      })
      .catch(() => {});
  }

  function parseSubjectInfoSupplement(html) {
    const links = {};
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    const anchors = doc.querySelectorAll("#infobox a[href], .infobox a[href]");
    anchors.forEach((anchor) => {
      const text = normalizeSubjectInfoLinkText(anchor.textContent || "");
      const href = getSubjectInfoHref(anchor.getAttribute("href") || "");
      if (text && href && !links[text]) links[text] = href;
    });
    return {
      links,
      rows: parseSubjectInfoWebRows(doc),
      actorRelations: parseCharacterActorRelations(doc),
    };
  }

  function parseSubjectInfoWebRows(doc) {
    return Array.from(doc.querySelectorAll("#infobox li, .infobox li"))
      .map(parseSubjectInfoWebRow)
      .filter(Boolean);
  }

  function parseSubjectInfoWebRow(row) {
    const tip = row.querySelector(".tip");
    if (!tip) return null;
    const key = String(tip.textContent || "").replace(/[：:]\s*$/, "").trim();
    if (!key) return null;
    const valueNode = row.cloneNode(true);
    const valueTip = valueNode.querySelector(".tip");
    if (valueTip) valueTip.remove();
    const value = parseSubjectInfoWebValue(valueNode);
    if (value == null || (Array.isArray(value) && !value.length)) return null;
    return { key, value };
  }

  function parseSubjectInfoWebValue(valueNode) {
    const anchors = Array.from(valueNode.querySelectorAll("a[href]"))
      .map((anchor) => {
        const text = normalizeSubjectInfoLinkText(anchor.textContent || "");
        const href = getSubjectInfoHref(anchor.getAttribute("href") || "");
        return text ? { v: text, href } : null;
      })
      .filter(Boolean);
    if (anchors.length) return anchors;
    const text = normalizeSubjectInfoLinkText(valueNode.textContent || "");
    return text || null;
  }

  function sortCharactersLikeBangumi(characters) {
    return [...characters]
      .map((character, index) => {
        return { character, index, rank: getCharacterRelationRank(character && character.relation) };
      })
      .sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        return a.index - b.index;
      })
      .map((entry) => entry.character);
  }

  function getCharacterRelationRank(relation) {
    const text = String(relation || "");
    if (text.includes("主")) return 0;
    if (text.includes("配")) return 1;
    if (text.includes("客串")) return 2;
    if (text.includes("旁白")) return 3;
    if (text.includes("闲") || text.includes("路人")) return 4;
    return 2;
  }

  function collectionMatchesPatch(collection, pending) {
    // A matching score alone does not confirm changes to tags, status or comment.
    return collection && ["type", "rate", "tags", "comment", "private"].every((key) => {
      if (!Object.prototype.hasOwnProperty.call(pending, key)) return true;
      if (key === "tags") {
        const normalize = (tags) => JSON.stringify(Array.from(new Set(Array.isArray(tags) ? tags : [])).sort());
        return normalize(collection.tags) === normalize(pending.tags);
      }
      if (key === "private") return Boolean(collection[key]) === Boolean(pending[key]);
      if (key === "comment") return String(collection[key] || "") === String(pending[key] || "");
      return Number(collection[key] || 0) === Number(pending[key] || 0);
    });
  }

  function mergePendingCollection(collection) {
    const pending = state.pendingCollection;
    if (!pending || Number(pending.subjectId) !== Number(state.subjectId)) return collection;
    if (Date.now() - Number(pending.createdAt || 0) > 5 * 60 * 1000) {
      state.pendingCollection = null;
      return collection;
    }
    const synchronized = collectionMatchesPatch(collection, pending);
    if (synchronized) {
      state.pendingCollection = null;
      return collection;
    }
    return { ...(collection || {}), ...pending };
  }
