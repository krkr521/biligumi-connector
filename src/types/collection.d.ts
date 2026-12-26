import type { EpisodeCollection } from "./episodes";

export interface BgmAccount {
  id: number;
  username: string;
}

export interface CollectionPatch {
  type?: number;
  rate?: number;
  comment?: string;
  private?: boolean;
  tags?: string[];
}

export interface PendingCollection extends CollectionPatch {
  subjectId: number;
  accountVersion: number;
  snapshot: CollectionPatch | null;
  before?: Partial<Record<keyof CollectionPatch, CollectionPatch[]>>;
  createdAt: number;
}

export type PageContext = { pageKey: string; routeSeq: number; href: string };

export interface EpisodeAcknowledgements {
  createdAt: number;
  confirmed: Map<number, 0 | 2>;
  verifiedEarlier?: ReadonlyMap<number, 0 | 2>;
  changedElsewhere?: Set<number>;
}

export interface CollectionOperationContext {
  finishEpisodeReceipt?: () => void;
  progressRetry?: Pick<BgmRequestOptions, "withoutProgressLock" | "validateEpisodeProgress" | "revalidateBinding"> & {
    resumed?: boolean;
    released?: boolean;
    stopped?: Error;
    signal?: string;
    attempts?: ReadonlyMap<number, 0 | 2>;
    publishReset?: (changed?: readonly number[]) => Promise<void>;
    segmentSnapshot?: Promise<unknown>;
    canPublishCleanup?: () => boolean;
    tracking?: { ready: Promise<void>; successor?: CollectionOperationContext };
  };
  progressRefresh?: Pick<CollectionWriteState, "version" | "readSeq" | "publishedRead"> & EpisodeAcknowledgements;
  progressRechecked?: boolean;
  progressInput?: string;
  readonly deleting?: boolean;
  onVerifiedDeletion?: () => Promise<void>;
  deletionCompletedAt?: number;
  segmentStorageError?: string;
  readonly subjectId: number;
  readonly token: string;
  readonly accountVersion: number;
  readonly pageContext: PageContext;
}

export interface ManualProgressQueue {
  latest: CollectionOperationContext;
  refreshOwner?: CollectionOperationContext;
  submitted?: Map<Promise<unknown>, { ids: readonly number[]; type: 0 | 2; current: () => boolean; finalTarget: boolean }>;
  tail: Promise<void> | null;
  singles?: Set<Promise<boolean>>;
  marking?: Map<CollectionOperationContext, readonly number[]>;
  progress?: EpisodeAcknowledgements;
  verifying?: boolean;
}

export interface CollectionWriteState {
  readSeq: number;
  latestSubjectRead: number;
  publishedRead: number;
  count: number;
  version: number;
  idle: Promise<void> | null;
  pendingEpisodeReplies?: Set<{ id: number; superseded: boolean; waitingForRelay: boolean }>;
  unverifiedEpisodes?: Map<number, 0 | 2>;
  acknowledgedConflicts?: Set<number>;
  progressMissing?: boolean;
  /** When progressMissing, this panel has no complete count to display. */
  progressUnknown?: boolean;
  remoteProgressVersion?: number;
  progressStale?: {
    affected?: Set<number>;
    carried?: Set<number>;
    acknowledged?: EpisodeAcknowledgements;
    onReadIdle?: () => void;
    checking?: boolean;
  };
  activeProgressReads?: number;
  // Only another complete progress read can supersede a recovery.
  recoveredProgress?: { stale?: CollectionWriteState["progressStale"] };
  progressReadBarrier?: number;
  deletionVersion?: number;
  // Start of the most recent accepted POST for this account and subject.
  collectionCreatedAt?: number;
}

export interface CollectionState {
  confirmCurrentSession?: () => Promise<boolean>;
  checkProgressBinding?: (subjectId: number) => boolean;
  // true = checked, false = overtaken by conflicting events, null = local
  // storage unavailable. Only a manual edit may proceed on a read failure.
  catchUpEpisodeChange?: (stored?: string) => Promise<boolean | null>;
  checkRecentProgress?: (episodeIds: readonly number[]) => ReadonlyMap<number, 0 | 2> | undefined;
  resumeEpisodeCheck?: () => void;
  resumeRouteEpisodeCheck?: () => void;
  captureEpisodeWriter?: (context: CollectionOperationContext) => void;
  notifyEpisodeChange?: (context: CollectionOperationContext, ids?: readonly number[], type?: 0 | 2 | "deleted" | "maybe-watched" | "maybe-reset", batchIds?: readonly number[],
    waitingForRelay?: boolean, run?: typeof import("../shared/binding-store").withBindingsLock) => Promise<string | undefined>;
  subjectId: number | null;
  username: string;
  accountId: number | null;
  accountVersion: number;
  token: string;
  tokenRevision?: string;
  checkTokenRevision?: (token: unknown, revision: unknown) => void;
  collection: CollectionPatch | null;
  collectionStatusKnown: boolean;
  pendingCollection: PendingCollection | null;
  ratingWrite: {
    exists: boolean;
    createdAt: number;
    context: CollectionOperationContext;
    carried?: boolean;
    confirmed: Promise<Pick<CollectionState, "collection" | "pendingCollection">>;
  } | null;
  episodeCollections: EpisodeCollection[];
  collectionRefreshContext: CollectionOperationContext | null;
  collectionEditContext: CollectionOperationContext | null;
  collectionDeleteConfirmContext: CollectionOperationContext | null;
  collectionWrites: Map<string, CollectionWriteState>;
  manualProgressWrites: Map<string, ManualProgressQueue>;
  collectionWriteScopes: Map<string | symbol, CollectionWriteScope>;
  subjectBundleContext: {
    subjectId: number;
    token: string;
    collectionRefreshContext: CollectionOperationContext | null;
  } | null;
  busy: boolean;
  busyOwner: object | null;
  error: string;
  message: string;
}

export interface BgmPage<Item> {
  data: Item[];
  /** A permitted first-page 404 carries no evidence about individual episodes. */
  notFound?: true;
  total: number;
  limit: number;
  offset: number;
}

export type RelayHost = "api.bgmapi.com";
export type RelayDecision = "official" | RelayHost | "cancel";
export type RelayMode = "subject" | "search" | "preview";

export interface RetryContext {
  readonly token: string;
  readonly accountVersion: number;
  readonly pageKey: string;
  readonly routeKey: string;
  readonly subjectId: number;
  readonly searchSeq: number;
  readonly nonMainSearchSeq: number;
  readonly routeSeq: number;
}

export interface RelayScope {
  canContinue?: () => boolean;
  choice?: RelayDecision | "";
  closed: boolean;
  origin?: RetryContext;
  imageRelayBase?: string;
}

export interface CollectionWriteScope extends RelayScope {
  origin: RetryContext;
  authorizing?: Promise<void>;
  transport: Promise<unknown> | null;
  uncertain: boolean;
  release(): void;
}

export interface RelayConsumer {
  context: RetryContext;
  relayScope: RelayScope | null;
  mode?: RelayMode;
  keyword?: string;
  literal?: boolean;
  reserved?: boolean;
}

export interface RetryNotice {
  message: string;
  consumers?: RelayConsumer[];
  context: RetryContext;
}

export type BgmMethod = "GET" | "POST" | "PATCH" | "DELETE";
export type CollectionBody =
  | (CollectionPatch & { episode_id?: never })
  | { type: 0 | 2; episode_id: number[] };

export type BgmRequestBody = CollectionBody | {
  keyword: string;
  sort: "match";
  filter: { type: number[] };
  episode_id?: never;
};

export interface BgmRequestOptions {
  withoutProgressLock?: (ask: () => Promise<RelayDecision>) => Promise<RelayDecision>;
  validateEpisodeProgress?: (rows: EpisodeCollection[]) => void;
  collectionReplay?: {
    before: CollectionPatch | null;
    pending?: Promise<Pick<CollectionState, "collection">>;
    conflict?: CollectionPatch | null;
  };
  canContinue?: () => boolean;
  /** Authorize and start the request under the same lock as the final binding read. */
  revalidateBinding?: (authorize?: () => Promise<void>) => Promise<boolean>;
  method?: BgmMethod;
  body?: BgmRequestBody;
  auth?: boolean;
  authToken?: string;
  dedup?: boolean;
  allow404?: boolean;
  expectNoContent?: boolean;
  maxRetries?: number;
  requestTimeoutMs?: number;
  relayScope?: RelayScope | null;
  relayMode?: RelayMode;
  relayKeyword?: string;
}

export interface BgmTransportOptions extends BgmRequestOptions {
  authToken: string;
  writeScope?: CollectionWriteScope | null;
  retryContext?: RetryContext;
  relayConsumers?: RelayConsumer[];
  replay?: boolean;
  automaticRelay?: boolean;
}

export interface BgmApiError extends Error {
  status?: number;
  writeUncertain?: boolean;
  transportKind?: "connection" | "timeout" | "ipc";
  retryAfterSeconds?: number;
  isTransportFailure?: boolean;
}
