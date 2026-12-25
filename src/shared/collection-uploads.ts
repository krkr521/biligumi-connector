export type { collectPublicCollectionUploads, PublicCollectionUploads, PublicCollectionSeason };

type PublicCollectionUploads = { currentTitle: string; otherTitles: string[] };
type PublicCollectionSeason = {
  title?: unknown;
  sections?: { episodes?: { bvid?: unknown; title?: unknown; arc?: { title?: unknown } }[] }[];
};

  // Also embedded in the MAIN-world page reader. Keep this function self-contained
  // and never take titles from the individual P rows nested under each upload.
  function collectPublicCollectionUploads(season: PublicCollectionSeason | undefined, bvid: unknown): PublicCollectionUploads | undefined {
    const id = (value: unknown) => typeof value === "string" && /^BV[a-z0-9]{10}$/i.test(value) ? value.toUpperCase() : "";
    const current = id(bvid);
    if (!current || !Array.isArray(season?.sections)) return;
    const clean = (value: unknown) => typeof value === "string"
      ? value.slice(0, 500).replace(/(?:https?:)?\/\/\S+|BV[a-z0-9]{10}/gi, "").replace(/[\s\u0000-\u001f]+/g, " ").trim().slice(0, 240) : "";
    const uploads = new Map<string, string>();
    let remaining = 500;
    for (const section of season.sections.slice(0, 50)) {
      if (!remaining) break;
      if (!Array.isArray(section?.episodes)) continue;
      const entries = section.episodes.slice(0, remaining);
      remaining -= entries.length;
      for (const entry of entries) {
        const key = id(entry?.bvid);
        if (!key || uploads.has(key)) continue;
        const title = clean(entry.title) || clean(entry.arc?.title);
        if (title) uploads.set(key, title);
      }
    }
    const currentTitle = uploads.get(current);
    if (!currentTitle) return;
    const otherTitles = [...new Set(uploads.values())].filter(title => title !== currentTitle).slice(0, 12);
    return { currentTitle, otherTitles };
  }
