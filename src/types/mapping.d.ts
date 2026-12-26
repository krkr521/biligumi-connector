import type { VideoPart, VideoPartRange } from "./episodes";

export interface PartLabel {
  seasonKey: string;
  seasonNo: number | null;
  episodeNo: number;
  fragmentIndex: number;
  fragmentCount: number;
  hierarchical?: boolean;
  explicitFragment?: boolean;
  spacedLetter?: boolean;
  label?: string;
}

export interface PartRow {
  partNo: number;
  title: string;
  parsed: PartLabel | null;
  bareNumeric: boolean;
  longVideo: VideoPartRange | null;
  active: boolean;
}

export type ParsedRow = PartRow & { parsed: PartLabel };

export interface CollectionPart extends VideoPart, PartLabel {
  groupStart: number;
  groupEnd: number;
  groupLogicalEpisodeCount: number;
  collectionTitle: string;
  sourceEpisodes: Array<Pick<PartLabel, "episodeNo" | "fragmentIndex" | "fragmentCount"> & Pick<PartRow, "partNo" | "title">>;
  parsedPartCount: number;
  hasSplitEpisodes: boolean;
  fragmentSequenceValid: boolean;
  pendingSplit: boolean;
  segmentCount: number;
}

export interface SegmentProgress {
  completed: number[];
  updatedAt: number;
  /** The successful creation that owned these parts, when known. */
  collectionCreatedAt?: number;
}

export interface MappingRule {
  id: string;
  seasonKey: string;
  // A confirmed playlist range starts at a physical P. sourceEnd counts
  // logical episodes, while partTitles contains every consecutive P.
  partTitles?: string[];
  // One verified Bangumi ID per logical episode, also for split uploads.
  // Older playlist records predate this snapshot.
  targetEpisodeIds?: number[];
  sourceStart: number;
  sourceEnd: number;
  targetStart: number | null;
  subjectId: number;
  targetEpisodeZero: boolean;
  segmentCount: number;
  autoProgress: boolean;
  createdAt: number;
}

export type MappingTable = Record<string, MappingRule[]>;
export type VideoMapping = MappingRule & { bvid: string };

// createdAt is recorded when the selected mapping is normalized for storage.
export type MappingDraft = Omit<VideoMapping, "createdAt">;

export interface MappingProposal {
  context: Pick<CollectionPart, "bvid" | "sourceEpisodes">;
  rule: MappingDraft;
  replacesRule?: MappingRule | null;
}
