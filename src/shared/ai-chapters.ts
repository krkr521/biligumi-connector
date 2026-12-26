import type { AiChapter, AiFields } from "./ai-client";
import type { Episode } from "../types/episodes";
import type { InferenceSubject } from "../types/inference";

declare const getEpisodeDisplayDurationSeconds: typeof import("./timeline").getEpisodeDisplayDurationSeconds;
declare const getEpisodeDisplayNo: typeof import("./episodes").getEpisodeDisplayNo;
declare const getEpisodeSortValue: typeof import("./episodes").getEpisodeSortValue;
declare const getCollectionInferenceSeasonInfo: typeof import("./collection-layout").getCollectionInferenceSeasonInfo;
declare const detectEpisodeNo: typeof import("./titles").detectEpisodeNo;
declare const hasEpisodeRangeMarker: typeof import("./titles").hasEpisodeRangeMarker;
declare const isNonMainEpisodeTitle: typeof import("./titles").isNonMainEpisodeTitle;
declare const isPromotionOrClipTitle: typeof import("./titles").isPromotionOrClipTitle;

type IndexedChapter = AiChapter & { id: number };
type ChapterIndex = { title: string; names: string[]; rows: IndexedChapter[] };
type ChapterDecision = { issue?: string; chapter?: IndexedChapter; candidates?: IndexedChapter[] };

  // Use the already loaded public chapter list. Keep numeric labels separate
  // from row positions: EP0, 1.5 and seasons starting at 13 are all valid.
  function indexAiChapters(subject: InferenceSubject, episodes: Episode[]): ChapterIndex {
    const names = [subject.name_cn, subject.name].map(value => String(value || "").trim()).filter(Boolean);
    const rows = episodes.map((item, i) => {
      const sort = getEpisodeSortValue(item);
      const ep = Number(item.ep);
      // The panel falls back to a list position for an unnumbered row.
      // Sending that as a label can invent a second EP1 next to a real EP1.
      const display = Number.isFinite(sort) ? getEpisodeDisplayNo(item, i + 1, episodes) : NaN;
      return {
        id: Number(item.id), episode: Number.isFinite(display) ? display : null,
        sort: Number.isFinite(sort) ? sort : null, ep: Number.isFinite(ep) && ep > 0 ? ep : null,
        title: String(item.name || "").trim(), titleCn: String(item.name_cn || "").trim(),
        durationSeconds: getEpisodeDisplayDurationSeconds(item) || null,
      };
    });
    return { title: names[0] || "", names, rows };
  }

  function matchAiChapter(index: ChapterIndex, fields: AiFields, partHint: number | null, duration: number | null, official = false): ChapterDecision {
    const { rows, names } = index;
    if (!rows.length) return { issue: "暂无正片章节" };
    // A multi-P upload's heading can be a range or the first episode.
    // Use only the current row for its episode number and subtitle.
    const multi = (fields.partNumber || 0) > 1 || (fields.currentPartCount || 0) > 1
      || (fields.collectionUploads?.currentPartCount || 0) > 1 || !!fields.nearbyParts?.length;
    if (multi && !fields.partTitle) return { issue: "缺少分 P 标题" };
    const texts = [...new Set((multi ? [fields.partTitle]
      : [fields.partTitle, fields.selectedVideo || "", fields.episodeLabel, fields.videoTitle]).filter(Boolean))];
    const extra = (text: string) => isPromotionOrClipTitle(text, official)
      || (official ? isOfficialBangumiExtraTitle(text) : isNonMainEpisodeTitle(text))
      || /特别篇|特別篇|番外|联动|聯動|迷你动画|迷你動畫|(?:^|[^a-z])(?:ova|oad|sp|pv)(?![a-z])/i.test(text);
    if (texts.some(text => extra(text) || hasEpisodeRangeMarker(text)
      || /^[\s(（【\[]*(?:周更|週更|待更新|预留|預留|占位|敬请期待)[\s)）】\]]*$/.test(text))) {
      // Intentionally skipped extras and placeholders are not recognition failures.
      return {};
    }
    const season = names.map(name => getCollectionInferenceSeasonInfo(name)?.seasonNo).find(Boolean);
    if (season && [...texts, fields.videoTitle].some(text => {
      const other = getCollectionInferenceSeasonInfo(text)?.seasonNo;
      return other && other !== season;
    })) return { issue: "季度不符" };

    // A resumed playing row can advance before the page heading. Keep the
    // checks for trailers and seasons above, but use the live label here.
    const selected = official && fields.selectedVideo ? detectEpisodeNo(fields.selectedVideo, {
      official, allowZero: true, allowBare: /^[\d０-９]+(?:[.．][\d０-９]+)?$/.test(fields.selectedVideo),
    }) : null;
    const current = selected == null ? texts : [fields.selectedVideo || "", fields.episodeLabel].filter(Boolean);
    const labels = new Set(current.map(text => detectEpisodeNo(text, { allowZero: true, official })).filter(n => n != null));
    if (selected != null) labels.add(selected);
    if (partHint != null) labels.add(partHint);
    const normalize = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const works = names.map(normalize).filter(Boolean);
    const subtitles = current.map(text => {
      const token = normalize(text.normalize("NFKC").replace(/第\s*[\d.零〇一二两兩三四五六七八九十百]+\s*[话話集]|(?:s\d+\s*)?ep?(?:isode)?\.?\s*[\d.]+|#\s*[\d.]+/gi, ""));
      const work = works.find(name => token.startsWith(name));
      return work ? token.slice(work.length) : token;
    }).filter(Boolean);
    const scored = rows.map((row, i) => {
      const numbers = [row.sort, row.ep, row.sort == null ? null : row.episode].filter(n => n != null);
      const number = numbers.some(n => labels.has(n));
      const titles = [row.titleCn, row.title].map(normalize).filter(name => name.length >= 2
        && !works.includes(name) && !/^(?:(?:第|ep|episode|e)?\d+(?:集|话|話)?|正片|全集|未定|待定|未知)$/.test(name));
      const subtitle = titles.some(name => subtitles.some(text => text === name || (name.length >= 4 && text.endsWith(name))));
      // Uploads can be cut or padded. Runtime may help shortlist candidates
      // but must never veto a label or break a tie between chapters.
      const close = duration && row.durationSeconds
        && Math.abs(duration - row.durationSeconds) <= Math.max(10, row.durationSeconds * 0.03);
      const distance = labels.size && numbers.length
        ? Math.min(...[...labels].flatMap(n => numbers.map(other => Math.abs(n - other))))
        : Math.abs(i + 1 - (fields.partNumber || 1));
      const partial = titles.some(name => subtitles.some(text => text.length >= 3 && (name.includes(text) || text.includes(name))));
      const score = (subtitle ? 100 : 0) + (number ? 60 : 0) + (partial ? 15 : 0)
        + (close ? 0.1 : 0) + 1 / (1 + distance);
      return { row, i, number, subtitle, score };
    });
    const named = scored.some(entry => entry.subtitle);
    const consistent = scored.filter(entry => (!labels.size || entry.number) && (!named || entry.subtitle));
    if (labels.size <= 1 && (labels.size || named) && consistent.length === 1) return { chapter: consistent[0].row };
    // Keep request indices stable in chronological order. IDs stay local.
    const candidates = scored.sort((a, b) => b.score - a.score).slice(0, 24)
      .sort((a, b) => a.i - b.i).map(entry => entry.row);
    return { candidates };
  }
