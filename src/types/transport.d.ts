import type {
  BgmMethod, CollectionOperationContext, CollectionState, PageContext, RelayMode, RelayScope,
} from "./collection";
import type { EpisodeListState } from "./episodes";
import type { InferenceSubject } from "./inference";

export interface TransportResponse<Payload = unknown> {
  status: number;
  finalUrl?: string;
  responseText: string;
  responseHeaders?: string;
  response?: Payload;
}

export type ApiErrorResponse = TransportResponse<{
  description?: string;
  title?: string;
  message?: string;
}>;

export interface TransportRequest {
  method: BgmMethod;
  url: string;
  headers: Record<string, string>;
  data?: string;
  responseType: "json";
  timeout: number;
  onload(response: TransportResponse): void;
  onerror(response?: { error?: string; errorKind?: string }): void;
  ontimeout(): void;
}

export type CollectionEditorContext = PageContext & {
  subjectId: number | null;
  initialCollection: CollectionState["collection"];
  removed?: boolean;
  selectedTags?: string[];
  saving?: boolean;
  submission?: { tracking: boolean };
};
export type EditorState = Pick<CollectionState,
  "subjectId" | "token" | "accountVersion" | "collection" | "pendingCollection" | "ratingWrite" | "collectionEditContext" | "collectionRefreshContext" | "busy" | "confirmCurrentSession"
> & { collectionEditorOpen: boolean; collectionEditorContext: CollectionEditorContext | null; routeRefreshPending?: boolean };

export interface SubjectBundleRequest {
  promise: Promise<void>;
  automatic: boolean;
  uiContext: { searchSeq: number; confirmedEpisodes?: ReadonlyMap<number, 0 | 2>; cleanupError?: string; refreshing?: CollectionState["pendingCollection"]; catchUpAfterIdentity?: boolean };
  relayScope: RelayScope;
  collectionRefreshContext: CollectionOperationContext | null;
  collectionWriteVersion: number | null;
}

export interface SubjectCharacters {
  characters: { id: number; relation?: string }[];
  error: string;
}

export type SubjectBundleState = Pick<CollectionState,
  | "catchUpEpisodeChange"
  | "subjectId" | "token" | "collection" | "collectionStatusKnown" | "episodeCollections" | "message" | "error" | "busy" | "confirmCurrentSession"
  | "collectionRefreshContext" | "collectionEditContext" | "accountVersion" | "subjectBundleContext" | "busyOwner" | "ratingWrite" | "pendingCollection" | "manualProgressWrites"
> & Pick<EpisodeListState, "episodes"> & {
  pageKey: string;
  subjectSearchOpen: boolean;
  apiRelayAutoFallbackEnabled: boolean;
  subject: InferenceSubject | null;
  subjectImageRelayBase: string;
  subjectInfoLinks: Record<string, string>;
  subjectInfoWebRows: { key: string; value: string | { v: string; href: string }[] }[];
  characters: SubjectCharacters["characters"];
  characterError: string;
  longVideoDetectionCache: object | null;
  longVideoDetectionKeyMemo: object | null;
  apiRelayRetryNotice: { mode: RelayMode } | null;
};
