// Bangumi's chapter list and per-account progress arrive separately.
export interface Episode {
  id: number;
  subject_id?: number;
  type: number;
  sort: number | string | null;
  ep?: number | string | null;
  name?: string;
  name_cn?: string;
  airdate?: string;
  duration?: string;
  duration_seconds?: number | string | null;
}

export interface EpisodeCollection {
  episode: Pick<Episode, "id">;
  type: number;
  updated_at?: number | string;
}

export interface EpisodeListState {
  episodes: Episode[];
  episodeCollections: EpisodeCollection[];
  currentEpisodeNo: number | null;
  currentEpisodeNumberSource: "" | "label" | "ordinal";
  currentEpisodePartKey?: string;
  officialEpisodeOrdinal?: { routeKey: string; position: number; section?: string };
}

export interface VideoPartRange {
  seasonNo: number | null;
  episodeStart: number | null;
  episodeEnd: number | null;
}

export interface VideoPart extends VideoPartRange {
  bvid: string;
  partNo: number;
  partCount: number;
  title: string;
  rangeLabel: string;
}

export interface EpisodeSegment {
  episodes: Episode[];
  firstEpisodeNo: number;
  part: VideoPart | null;
  rangeApplied: boolean;
  rangeFallback: boolean;
  rangeLabel: string;
}

export interface EpisodeTimeline {
  items: {
    episode: Episode;
    localNo: number;
    startTime: number;
    endTime: number;
    duration: number;
    durationEstimated: boolean;
  }[];
  startTime: number;
  endTime: number;
  knownDurationCount: number;
  safeForAutoMark: boolean;
}

export interface ActiveDetection {
  active: true;
  reason: string;
  duration: number;
  timeline: EpisodeTimeline;
  autoMarkSafe: boolean;
  segment: EpisodeSegment;
  rangeTimingMismatch: boolean;
  timelineCoverageMismatch: boolean;
  suppressHint?: false;
}

export type LongVideoDetection = ActiveDetection | {
  active: false;
  reason: string;
  suppressHint?: boolean;
  canCalibrateOffset?: boolean;
};

export interface PlayingEpisode extends ActiveDetection {
  stage: "episode";
  currentTime: number;
  episode: Episode;
  episodeNo: number;
  episodeElapsed: number;
  episodeDuration: number;
  episodePercent: number;
}

// The prelude and outro have a timeline but no episode to mark.
interface OutsideEpisode extends ActiveDetection {
  currentTime: number;
  episode: null;
  episodeDuration?: never;
  episodeElapsed?: never;
}

export type LongVideoGuess = PlayingEpisode
  | (OutsideEpisode & { stage: "prelude" })
  | (OutsideEpisode & { stage: "outro" });

export interface AutoWatchSample {
  duration: number;
  elapsed: number;
  watchedPercent: number;
  usesInferredEpisode: boolean;
}

export interface AutoWatchObservation {
  autoWatchGeneration: number;
  subjectId: number | null;
  routeRefreshPending: boolean;
  waitingForProgressKey?: boolean;
  message: string;
  error: string;
  autoWatchBoundary: {
    video: HTMLVideoElement;
    guess: LongVideoGuess;
    syncKey: string;
    scopeKey: string;
    threshold: number;
    observedAt: number;
    context: import("./collection").CollectionOperationContext;
    pending: Map<string, PlayingEpisode>;
  } | null;
  autoWatchPendingSection?: {
    key: string;
    episode: string;
    section: string;
    src: string;
    subjectId: number;
    accountVersion: number;
    scopeKey: string;
    threshold: number;
    generation: number;
    cancelled?: Set<number>;
  };
  autoWatchLastVideo: HTMLVideoElement | null;
  autoWatchLastPlaybackTime: number;
  autoWatchLastVideoKey: string;
  autoWatchLastVideoTime: number;
  autoWatchLastVideoPercent: number;
  autoWatchLastObservedAt: number;
  autoWatchSawHiddenSinceLastObservation: boolean;
  autoWatchSeekVideo: HTMLVideoElement | null;
  autoWatchSeekStartTime: number | null;
  autoWatchBlockedKey: string;
  autoWatchBelowThresholdPercent?: number;
  autoWatchInitialBlockThreshold: number;
  autoWatchRecordedFragment: string;
}
