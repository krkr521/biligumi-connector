export interface BilibiliPageState {
  season_id?: string | number;
  media_id?: string | number;
  mediaInfo?: BilibiliMediaInfo;
  media_info?: BilibiliMediaInfo;
  videoData?: { bvid?: string; videos?: number; pages?: unknown[] };
}

interface BilibiliMediaInfo {
  season_id?: string | number;
  seasonId?: string | number;
  season_id_str?: string;
  media_id?: string | number;
  mediaId?: string | number;
  media_id_str?: string;
}

interface InfoboxEntry {
  v?: InfoboxValue;
  value?: InfoboxValue;
  name?: InfoboxValue;
  title?: InfoboxValue;
}

export type InfoboxValue = string | number | null | undefined | InfoboxEntry | InfoboxEntry[];

export interface InferenceSubject {
  id: number;
  type?: number;
  name?: string;
  name_cn?: string;
  infobox?: { key: string; value: InfoboxValue }[];
  total_episodes?: number;
  eps?: number;
}
