import type { CollectionOperationContext, CollectionState } from "./collection";
import type { InferenceSubject } from "./inference";
import type { MappingTable, SegmentProgress } from "./mapping";

export type PageContext = Omit<CollectionOperationContext["pageContext"], "href">;
export type RouteContext = Required<CollectionOperationContext["pageContext"]>;
export type IsCurrentRequest = () => boolean;
export type BindingMode = "bind" | "identify";
export type BindingPrompt = { phase: "prompt"; durationSeconds: number; isCurrentRequest: IsCurrentRequest };
export type BindingRequestState = Pick<CollectionState, "token" | "subjectId" | "message" | "error"> & {
  searchResults: InferenceSubject[];
};

export type Bindings = Record<string, number>;
export type BindingEvidence = { names?: string[]; totalEpisodes?: number; updatedAt?: number };
export type BindingSubjects = Record<string, BindingEvidence | undefined>;
export type SegmentRecords = Record<string, SegmentProgress>;
export interface BindingStore {
  pageKey: string;
  bindings: Bindings;
  bindingSubjects: BindingSubjects;
  collectionMappings: MappingTable;
  collectionSegmentProgress: SegmentRecords;
}
export type BindingKeys = Readonly<Record<Exclude<keyof BindingStore, "pageKey">, string>>;

// Only an explicit false skips persistence. A callback may mutate in place.
export type Update<T> = (draft: T) => boolean | void;
export type UpdateMappings = (draft: MappingTable, bindings: Bindings) => boolean | void;
