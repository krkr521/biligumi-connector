import type { AiFields, AiResult } from "./ai-client";
import type { InferenceSubject } from "../types/inference";
import type { Episode } from "../types/episodes";

type PlaylistSubject = InferenceSubject & { date?: string };
type PlaylistRange = Extract<AiResult, { ranges: unknown }>["ranges"][number];
type PlaylistMatch = NonNullable<AiFields["playlistMatch"]>;

declare const isNonMainEpisodeTitle: typeof import("./titles").isNonMainEpisodeTitle;
declare const isPromotionOrClipTitle: typeof import("./titles").isPromotionOrClipTitle;
declare const hasEpisodeRangeMarker: typeof import("./titles").hasEpisodeRangeMarker;
declare const detectEpisodeNo: typeof import("./titles").detectEpisodeNo;
declare const parseLongVideoPartTitle: typeof import("./parts").parseLongVideoPartTitle;
declare const isExplicitLongVideoPartRange: typeof import("./parts").isExplicitLongVideoPartRange;
declare const getCollectionInferenceSeasonInfo: typeof import("./collection-layout").getCollectionInferenceSeasonInfo;
declare const getCollectionInferenceAirDay: typeof import("./inference").getCollectionInferenceAirDay;
declare const parseCollectionPartTitle: typeof import("./collection-layout").parseCollectionPartTitle;
declare const getEpisodeSortValue: typeof import("./episodes").getEpisodeSortValue;

  function aiPlaylistCandidates(subjects: PlaylistSubject[]): PlaylistMatch["candidates"] {
    return subjects.map(subject => {
      const count = subject.eps || subject.total_episodes || 0;
      return {
        title: subject.name || "", titleCn: subject.name_cn || "",
        episodes: Number.isSafeInteger(count) && count > 0 && count <= 9999 ? count : null,
        date: subject.date || "", platform: subject.platform || "",
      };
    });
  }

  function aiPlaylistMedia(value = ""): "ova" | "movie" | null {
    const text = String(value || "").normalize("NFKC");
    if (/(?<![a-z])(?:ova|oad)(?![a-z])/i.test(text)) return "ova";
    if (/[剧劇][场場]版|[电電]影|(?<![a-z])movie(?![a-z])/i.test(text)) return "movie";
    return null;
  }

  // A separate OVA can have its own main chapters. Keep its marker for
  // matching, but still exclude trailers, clips and compilations of it.
  function aiPlaylistExtra(value: string): boolean {
    const title = value.normalize("NFKC").replace(/(?<![a-z])(?:ova|oad)(?![a-z])/gi, " ");
    return isPromotionOrClipTitle(title) || isNonMainEpisodeTitle(title) || hasEpisodeRangeMarker(title)
      || isExplicitLongVideoPartRange(parseLongVideoPartTitle(title))
      || (/全集|整季|[全共]\s*[\d零〇一二两兩三四五六七八九十百]+\s*[集话話]/.test(title) && aiPlaylistNumber(title) == null)
      || /特别篇|特別篇|番外|总集篇|總集篇|片段|剪辑|解说|解說|速看|周更|週更|待更新|占位|预留|預留|敬请期待|(?:^|[^a-z])(?:sp|pv)(?![a-z])/i.test(title);
  }

  function aiPlaylistNumber(title: string, parsed = parseCollectionPartTitle(title)): number | null {
    if (aiPlaylistMedia(title) === "ova") {
      const suffix = /(?:ova|oad|[\]】」』])\s*[-.:]?\s*(?:第|ep)?\s*(\d{1,4})\s*[集话話]?$/i.exec(title.normalize("NFKC"));
      if (suffix) return Number(suffix[1]);
    }
    const bare = /^\(?(\d{1,4})\)?(?:\s*[（(【\[]?(?:补档|補檔)[）)】\]]?)?$/.exec(title.normalize("NFKC").trim());
    return parsed?.episodeNo ?? (bare ? Number(bare[1]) : detectEpisodeNo(title, { allowZero: true }));
  }

  // Older ranges remain immutable when a tail is appended. Context rows
  // help the model recognize continuations but may never renumber a saved P.
  function mergeAiPlaylistTail(previous: PlaylistRange[], next: PlaylistRange[], oldLength: number): PlaylistRange[] | null {
    const merged = [...previous];
    for (const range of next) {
      const skip = Math.max(0, oldLength - range.first + 1);
      if (range.last <= oldLength) continue;
      if (skip % range.segments) return null;
      for (let i = 0; i < skip; i++) {
        const p = range.first + i;
        const before = previous.find(row => row.first <= p && p <= row.last);
        if (!before || before.choice !== range.choice || before.segments !== range.segments
          || (p - before.first) % before.segments !== i % range.segments
          || before.episode + Math.floor((p - before.first) / before.segments) !== range.episode + Math.floor(i / range.segments)) return null;
      }
      const row = { ...range, first: range.first + skip, episode: range.episode + skip / range.segments };
      const tail = merged.at(-1);
      if (tail && tail.last + 1 === row.first && tail.choice === row.choice && tail.segments === row.segments
        && row.episode === tail.episode + (tail.last - tail.first + 1) / tail.segments) {
        merged[merged.length - 1] = { ...tail, last: row.last };
      } else merged.push(row);
    }
    return merged;
  }

  // The transport checks shape, bounds and divisibility. Check the actual
  // source labels separately, including split markers and numbering offsets.
  function validateAiPlaylistLabels(parts: string[], ranges: PlaylistRange[], subjects: PlaylistSubject[]): boolean {
    if (ranges.length && parts.length < 2) return false;
    // An uploader can skip a season or append an earlier one later. Check
    // numbering within each entry independently of the release dates.
    const progress = new Map<number, { episode: number; offset?: number; season?: number }>();
    let previous: { subject: PlaylistSubject; season?: number; last: number } | undefined;
    for (const { first, last, choice, episode, segments } of ranges) {
      const subject = subjects[choice - 1];
      if (!subject || subject.type !== 2 || !parts[first - 1] || !parts[last - 1]) return false;
      const current = progress.get(choice);
      if (current && current.episode >= episode) return false;
      let season = current?.season ?? [subject.name_cn, subject.name].map(name => getCollectionInferenceSeasonInfo(name || "")?.seasonNo).find(Boolean);
      let offset = current?.offset;
      for (let p = first; p <= last; p++) {
        const title = parts[p - 1];
        if (aiPlaylistExtra(title)) return false;
        const media = aiPlaylistMedia(title);
        if (media) {
          if (aiPlaylistMedia(subject.platform) !== media) return false;
          if (media === "movie" && (first !== last || episode !== 1 || segments !== 1
            || (subject.eps || subject.total_episodes) !== 1)) return false;
          // A generic "OVA" cannot distinguish multiple releases. Match
          // against the supplied titles, without any franchise dictionary.
          const alternatives = subjects.filter(row => aiPlaylistMedia(row.platform) === media);
          if (alternatives.length > 1) {
            const compact = (value = "") => String(value || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
            const label = compact(title);
            const matches = alternatives.filter(row => [row.name_cn, row.name].map(compact)
              .some(name => name.length >= 2 && label.includes(name)));
            if (matches.length !== 1 || matches[0].id !== subject.id) return false;
          }
        }
        const parsed = parseCollectionPartTitle(title);
        if (season && parsed?.seasonNo && parsed.seasonNo !== season) return false;
        if (parsed?.seasonNo) season = parsed.seasonNo;
        if (parsed?.explicitFragment && (segments < 2 || parsed.fragmentIndex !== (p - first) % segments + 1)) return false;
        // A list can use cumulative numbers (38,39...) or local numbers
        // (1,2...). A missing P must not silently shift the remaining rows.
        const number = aiPlaylistNumber(title, parsed);
        if (number == null) continue;
        if (!Number.isSafeInteger(number)) return false;
        const difference = number - episode - Math.floor((p - first) / segments);
        if (offset != null && difference !== offset) return false;
        offset = difference;
      }
      // A continuous run of identical labels within one season gives no
      // evidence for reversing two arcs. A title change or reset can.
      if (season && previous?.season === season && previous.subject !== subject && previous.last + 1 === first) {
        const before = getCollectionInferenceAirDay(previous.subject.date);
        const after = getCollectionInferenceAirDay(subject.date);
        if (before != null && after != null && after < before) {
          const left = parts[first - 2], right = parts[first - 1];
          const number = aiPlaylistNumber(left);
          const label = (title: string) => title.normalize("NFKC").toLowerCase().replace(/\s+/g, "")
            .replace(/[\d零〇一二两兩三四五六七八九十百]+(?=[^\d零〇一二两兩三四五六七八九十百]*$)/, "#");
          if (number != null && aiPlaylistNumber(right) === number + 1 && label(left) === label(right)) return false;
        }
      }
      progress.set(choice, { episode: episode + (last - first + 1) / segments - 1, offset, season });
      previous = { subject, season, last };
    }
    return true;
  }

  // Reject a suggested shift that contradicts an explicit local or
  // cumulative chapter number. Unknown cumulative offsets still require
  // review of the displayed ranges before the playlist can be saved.
  function aiPlaylistNumbersAgree(parts: string[], ranges: PlaylistRange[], chapters: Pick<Episode, "ep" | "sort">[],
    requireZeroBasedLabels = false): boolean {
    const ordinals = new Map<number, Set<number>>();
    chapters.forEach((chapter, i) => {
      for (const label of [i + 1, Number(chapter.sort), Number(chapter.ep)]) {
        if (!Number.isInteger(label) || label < 1) continue;
        if (!ordinals.has(label)) ordinals.set(label, new Set());
        ordinals.get(label)!.add(i + 1);
      }
    });
    for (const range of ranges) {
      for (let p = range.first; p <= range.last; p++) {
        const number = aiPlaylistNumber(parts[p - 1]);
        const position = range.episode + Math.floor((p - range.first) / range.segments);
        // In a zero-based entry, label 1 can be the second chapter. A
        // one-based upload must pass the whole-list check before saving.
        if (requireZeroBasedLabels) {
          if (number !== Number(chapters[position - 1]?.sort)) return false;
          continue;
        }
        if (number == null) continue;
        const options = ordinals.get(number);
        if (options && !options.has(position)) return false;
      }
    }
    return true;
  }

  // Require a real, complete, ordinally unambiguous chapter list before
  // converting an AI suggestion into a confirmed local mapping.
  function verifyAiPlaylistChapters(expected: PlaylistSubject, subject: PlaylistSubject, chapters: Episode[], total: number,
    all?: Episode[]): boolean {
    if (!subject || subject.id !== expected.id || subject.type !== 2 || !Array.isArray(chapters)
      || !total || chapters.length !== total || (expected.eps && expected.eps !== total)
      || (subject.eps && subject.eps !== total)
      || ![expected.name_cn, expected.name].some(name => name && (name === subject.name_cn || name === subject.name))) return false;
    // Search and detail may count specials differently. Both totals must
    // match either the main chapters or the verified complete listing.
    const counts = [subject.total_episodes, expected.total_episodes];
    if (counts.some(count => count && count !== total)) {
      if (!Array.isArray(all) || all.length <= total
        || counts.some(count => count && count !== total && count !== all.length)
        || all.some(row => !row || !Number.isSafeInteger(row.id) || row.id <= 0
          || !Number.isSafeInteger(row.type) || row.type < 0 || row.type > 6 || row.subject_id !== subject.id)
        || new Set(all.map(row => row.id)).size !== all.length) return false;
      const main = all.filter(row => row.type === 0);
      if (main.length !== total || !main.every(row => chapters.some(ep => ep?.id === row.id && ep.sort === row.sort && ep.ep === row.ep))) return false;
    }
    const ids = new Set<number>();
    const numbers: number[] = [];
    for (const episode of chapters) {
      if (!episode || episode.type !== 0 || (episode.subject_id != null && episode.subject_id !== subject.id)
        || !Number.isSafeInteger(episode.id) || episode.id <= 0 || ids.has(episode.id)) return false;
      ids.add(episode.id);
      numbers.push(getEpisodeSortValue(episode));
    }
    numbers.sort((a, b) => a - b);
    return numbers.every((n, i) => Number.isSafeInteger(n) && n >= 0 && n === numbers[0] + i);
  }
