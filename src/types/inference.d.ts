export interface VideoOwner {
  mid?: number | string;
  uid?: number | string;
  name?: string;
  username?: string;
}

export interface BilibiliVideo {
  aid?: string | number;
  bvid?: string;
  videos?: number;
  duration?: number;
  owner?: VideoOwner;
  pages?: { page?: number; duration?: number }[];
  partDuration?: { page: number; duration: number };
}

interface InitialEpisodeReference {
  ep_id?: string | number;
  epId?: string | number;
}

interface InitialEpisode extends InitialEpisodeReference {
  id?: string | number;
  long_title?: string;
  title?: string;
  share_copy?: string;
}

export interface BilibiliPageState extends BilibiliVideo, InitialEpisodeReference {
  archiveConflict?: boolean;
  season_id?: string | number;
  media_id?: string | number;
  mediaInfo?: BilibiliMediaInfo;
  media_info?: BilibiliMediaInfo;
  videoData?: BilibiliVideo;
  videoInfo?: BilibiliVideo;
  epInfo?: InitialEpisode;
  ep_info?: InitialEpisode;
  epInfoV2?: InitialEpisode;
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
  platform?: string;
  name?: string;
  name_cn?: string;
  infobox?: { key: string; value: InfoboxValue }[];
  total_episodes?: number;
  eps?: number;
}
