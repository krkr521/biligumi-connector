import type { CollectionPatch, CollectionState, RelayScope } from "../types/collection";

export type {
  collectionMatchesPatch,
  loadSubjectCharacters,
  mergePendingCollection,
  refreshSubjectInfoLinksInBackground,
};

interface CharacterActor {
  id: number;
  name: string;
  _biligumiRelation?: string;
  _biligumiPrimary?: boolean;
  _biligumiOrder?: number;
}

interface SubjectCharacter {
  id: number;
  relation?: string;
  actors?: CharacterActor[];
}

interface ActorRelation {
  actorId: number;
  name: string;
  relation: string;
  primary: boolean;
  order: number;
}

type ActorRelations = Record<number, ActorRelation[]>;
type SubjectLinks = Record<string, string>;
type SubjectAnchor = { v: string; href: string };
type SubjectWebValue = string | SubjectAnchor[];
type SubjectWebRow = { key: string; value: SubjectWebValue };
interface SubjectSupplement {
  links: SubjectLinks;
  rows: SubjectWebRow[];
  actorRelations: ActorRelations;
}

declare const state: Pick<CollectionState, "pendingCollection" | "subjectId" | "accountVersion"> & {
  subjectInfoPanelEnabled: boolean;
  subjectInfoLinks: SubjectLinks;
  subjectInfoWebRows: SubjectWebRow[];
  characters: SubjectCharacter[];
};
declare const subjectInfoLinkCache: Map<string, SubjectSupplement>;
declare const subjectInfoLinkRequests: Map<string, Promise<SubjectSupplement>>;
declare const bgmRequest: typeof import("./relay").bgmRequest;
declare const bgmWebRequest: typeof import("./api").bgmWebRequest;

  // @shared load-subject-bundle.ts

  async function loadSubjectCharacters(subjectId: number, relayScope: RelayScope | null = null): Promise<{ characters: SubjectCharacter[]; error: string }> {
    try {
      const apiResponse = await bgmRequest(`/v0/subjects/${subjectId}/characters`, { dedup: true, relayScope });
      const characters = Array.isArray(apiResponse) ? apiResponse as SubjectCharacter[] : [];
      return { characters: sortCharactersLikeBangumi(characters), error: "" };
    } catch (error) {
      return {
        characters: [],
        error: error && (error as Error).message ? (error as Error).message : "角色信息读取失败",
      };
    }
  }

  function parseCharacterActorRelations(doc: Document): ActorRelations {
    const relationsByCharacter: ActorRelations = {};
    doc.querySelectorAll("#browserItemList .item").forEach((item) => {
      const characterAnchor = item.querySelector('h2.subtitle a[href*="/character/"]');
      const characterMatch = String(characterAnchor && characterAnchor.getAttribute("href") || "").match(/\/character\/(\d+)/);
      const characterId = Number(characterMatch && characterMatch[1]) || 0;
      if (!characterId) return;
      const relations: ActorRelation[] = [];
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

  function applyCharacterActorRelations(characters: SubjectCharacter[], relationsByCharacter: ActorRelations): SubjectCharacter[] {
    const source = Array.isArray(characters) ? characters : [];
    const relationSource: ActorRelations = relationsByCharacter && typeof relationsByCharacter === "object" ? relationsByCharacter : {};
    return source.map((character) => {
      const relations = relationSource[Number(character && character.id)] || [];
      if (!Array.isArray(relations) || !relations.length) return character;
      const relationByActorId = new Map(relations.map((entry) => [Number(entry.actorId), entry]));
      const seenActorIds = new Set<number>();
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

  async function loadSubjectInfoSupplement(subjectId: number): Promise<SubjectSupplement> {
    if (!state.subjectInfoPanelEnabled || !subjectId) return { links: {}, rows: [], actorRelations: {} };
    const key = String(subjectId);
    if (subjectInfoLinkCache.has(key)) return subjectInfoLinkCache.get(key)!;
    if (subjectInfoLinkRequests.has(key)) return subjectInfoLinkRequests.get(key)!;
    const promise = bgmWebRequest(`/subject/${encodeURIComponent(key)}`, { requireSamePath: true })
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

  function refreshSubjectInfoLinksInBackground(subjectId: number): void {
    if (!state.subjectInfoPanelEnabled || !subjectId) return;
    const expectedSubjectId = Number(subjectId);
    loadSubjectInfoSupplement(subjectId)
      .then((supplement) => {
        if (!state.subjectInfoPanelEnabled || Number(state.subjectId) !== expectedSubjectId) return;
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

  function parseSubjectInfoSupplement(html: string): SubjectSupplement {
    const links: SubjectLinks = {};
    if (!html?.trim()) throw new Error("Bangumi 条目页为空。");
    const doc = new DOMParser().parseFromString(html, "text/html");
    // Some GM adapters omit finalUrl. A sign-in form is not evidence that
    // the subject has no links, so let a later refresh retry the request.
    if (doc.querySelectorAll('form#loginForm, form[action="/login"], form[action^="/login?"], form[action^="https://bgm.tv/login"]').length
      && !doc.querySelectorAll("#infobox, .infobox").length) throw new Error("Bangumi 返回了登录页。");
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

  function parseSubjectInfoWebRows(doc: Document): SubjectWebRow[] {
    return Array.from(doc.querySelectorAll("#infobox li, .infobox li"))
      .map(parseSubjectInfoWebRow)
      .filter(Boolean) as SubjectWebRow[];
  }

  function parseSubjectInfoWebRow(row: Element): SubjectWebRow | null {
    const tip = row.querySelector(".tip");
    if (!tip) return null;
    const key = String(tip.textContent || "").replace(/[：:]\s*$/, "").trim();
    if (!key) return null;
    const valueNode = row.cloneNode(true) as Element;
    const valueTip = valueNode.querySelector(".tip");
    if (valueTip) valueTip.remove();
    const value = parseSubjectInfoWebValue(valueNode);
    if (value == null || (Array.isArray(value) && !value.length)) return null;
    return { key, value };
  }

  function parseSubjectInfoWebValue(valueNode: Element): SubjectWebValue | null {
    const anchors = Array.from(valueNode.querySelectorAll("a[href]"))
      .map((anchor) => {
        const text = normalizeSubjectInfoLinkText(anchor.textContent || "");
        const href = getSubjectInfoHref(anchor.getAttribute("href") || "");
        return text ? { v: text, href } : null;
      })
      .filter(Boolean) as SubjectAnchor[];
    if (anchors.length) return anchors;
    const text = normalizeSubjectInfoLinkText(valueNode.textContent || "");
    return text || null;
  }

  function sortCharactersLikeBangumi(characters: SubjectCharacter[]): SubjectCharacter[] {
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

  function getCharacterRelationRank(relation?: string): number {
    const text = String(relation || "");
    if (text.includes("主")) return 0;
    if (text.includes("配")) return 1;
    if (text.includes("客串")) return 2;
    if (text.includes("旁白")) return 3;
    if (text.includes("闲") || text.includes("路人")) return 4;
    return 2;
  }

  function collectionMatchesPatch(collection: CollectionPatch | null, pending: CollectionPatch, mode: "confirm" | "verify" | "editor" = "confirm"): boolean {
    if (!collection) return false;
    const fields = (["type", "rate", "tags", "comment", "private"] as const).filter(key => Object.hasOwn(pending, key));
    // A form displays defaults for absent fields. A readback must instead
    // supply all written fields before it proves success or permits a replay.
    if (mode !== "editor" && !fields.every(key => {
      if (!Object.hasOwn(collection, key)) return false;
      const value: unknown = collection[key];
      if (key === "tags") return Array.isArray(value) && value.every(tag => typeof tag === "string");
      if (key === "comment") return typeof value === "string";
      if (key === "private") return typeof value === "boolean" || value === 0 || value === 1;
      const number = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
      return typeof number === "number" && Number.isInteger(number)
        && (key === "type" ? number >= 1 && number <= 5 : number >= 0 && number <= 10);
    })) {
      if (mode === "verify") throw new Error("收藏返回的字段不完整或格式异常，无法核对写入结果，请刷新后检查收藏。");
      return false;
    }
    return fields.every((key) => {
      if (key === "tags") {
        const normalize = (tags: string[] | undefined) => JSON.stringify(Array.from(new Set(Array.isArray(tags) ? tags : [])).sort());
        return normalize(collection.tags) === normalize(pending.tags);
      }
      if (key === "private") return Boolean(collection[key]) === Boolean(pending[key]);
      if (key === "comment") return String(collection[key] || "") === String(pending[key] || "");
      return Number(collection[key] || 0) === Number(pending[key] || 0);
    });
  }

  function mergePendingCollection(collection: CollectionPatch | null, refreshing?: CollectionState["pendingCollection"], observed?: CollectionPatch): CollectionPatch | null {
    const pending = state.pendingCollection;
    if (!pending || Number(pending.subjectId) !== Number(state.subjectId) || pending.accountVersion !== state.accountVersion) return collection;
    if (Date.now() - Number(pending.createdAt || 0) > 5 * 60 * 1000) {
      state.pendingCollection = null;
      return collection;
    }
    // A user refresh can reveal a later edit from another tab. An unchanged
    // replica or an incomplete field is still not evidence against our save.
    if (collection && refreshing === pending && pending.before) {
      for (const key of Object.keys(pending.before) as (keyof CollectionPatch)[]) {
        if (!Object.hasOwn(pending, key)) continue;
        const prior = pending.before[key];
        const observed = { [key]: collection[key] };
        if (!prior?.length || !collectionMatchesPatch(collection, observed) || collectionMatchesPatch(collection, { [key]: pending[key] })
          || prior.some(row => !collectionMatchesPatch(row, row) || collectionMatchesPatch(collection, row))) continue;
        delete pending[key];
        delete pending.before[key];
      }
    }
    const synchronized = collectionMatchesPatch(collection, pending);
    // A replica can show a different comment or privacy setting before our
    // rating appears. Even the response acknowledging that rating may be
    // partial. At confirmation only fill gaps from actual readbacks in this
    // save, never from the pre-edit cache or a previous save.
    const { subjectId, createdAt, accountVersion, snapshot, before, ...fields } = pending;
    if (!collection) return { ...snapshot, ...fields };
    let displayed = synchronized ? collection : { ...collection, ...fields };
    for (const key of ["type", "rate", "tags", "comment", "private"] as const) {
      if (Object.hasOwn(fields, key)) continue;
      const current = { [key]: collection[key] };
      if (collectionMatchesPatch(collection, current)) {
        if (observed && !synchronized) Object.assign(observed, current);
        continue;
      }
      const prior = synchronized ? observed : snapshot;
      const fallback = prior && collectionMatchesPatch(prior, { [key]: prior[key] });
      if (!fallback && (synchronized || !Object.hasOwn(collection, key))) continue;
      if (displayed === collection) displayed = { ...collection };
      if (fallback) Object.assign(displayed, { [key]: prior[key] });
      else delete displayed[key];
    }
    if (synchronized) state.pendingCollection = null;
    else pending.snapshot = displayed;
    return displayed;
  }
