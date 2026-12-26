import type { AutoWatchFailure, AutoWatchSync } from "../shared/auto-watch";
import type { SyncHistory } from "../shared/deletion";
import type { StandaloneCache } from "../shared/inference";
import type { LongVideoState } from "../shared/long-video";
import type { RangeProposal } from "../shared/mapping";
import type { RelayPrompt, RelayRetryNotice } from "../shared/relay";
import type { CollectionState, RelayScope } from "./collection";
import type { AutoWatchObservation, EpisodeListState } from "./episodes";
import type { InferenceSubject } from "./inference";
import type { BindingMode, BindingRequestState, BindingStore, IsCurrentRequest, RouteContext } from "./storage";
import type { EditorState, SubjectBundleState } from "./transport";

export interface DanmakuFavorite {
  id: string;
  text: string;
  title: string;
  url: string;
  createdAt: number;
}

interface InlineConfirmation {
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  secondaryLabel: string;
  danger: boolean;
  collectionProposal: (RangeProposal & { editError?: string }) | null;
  isCurrent: IsCurrentRequest | null;
  context: "settings" | "panel";
  returnFocus: Element | null;
  resolve(accepted: boolean | null): void;
}

interface LongVideoBindingPrompt {
  saving?: boolean;
  aiUnavailable?: boolean;
  subjectId: number;
  subjectName: string;
  partTitle: string;
  durationSeconds: number;
  bindingContext: RouteContext;
  isCurrentRequest: IsCurrentRequest;
  mode: BindingMode;
  phase: "prompt" | "waiting" | "timeout" | "binding";
  waitingFor: "" | "duration";
  statusText: string;
}

// The installed script has one state object. Reuse the feature contracts here
// so missing initializers, unknown fields and incompatible types fail together.
export type ConnectorState = CollectionState & EpisodeListState & BindingStore & BindingRequestState
  & EditorState & SubjectBundleState & LongVideoState & AutoWatchObservation & AutoWatchSync & {
    routeSelectionKey: string;
    unconfirmedVideoTitle: string;
    previousVideoHeadings?: string[];
    ownerCards?: WeakMap<Element, { archive: string; identity: string }>;
    replacingOwnerCard?: boolean;
    waitingForOwnerCard?: Element | null;
    resumeOwnerCard?: () => void;
    prepareVideoSelection?: (selection: string) => Promise<void>;
    pendingVideoSelection?: { selection: string; ready?: Promise<unknown> };
    resumeBindingRefresh?: () => void;
    deferBindingRefresh?: (retry: () => void) => boolean;
    routeSubjectReuse: CollectionState["subjectBundleContext"];
    routeProgressOwner: CollectionState["collectionRefreshContext"];
    pageTitle: string;
    officialBangumiPlayingSection: {
      href: string;
      mediaIdentity: string;
      title: string;
      episodeId: string;
      episodeText: string;
      episodeConflict: boolean;
      offscreen: boolean;
      initialEpisodeId: string;
      pageTitle: string;
      staleHeading?: string;
    } | null;
    officialBangumiSeasonMedia: { season: string; mediaId: string; aliases: Map<string, string> } | null;
    standaloneEpisodeInference: StandaloneCache | null;
    bindingGuardMessage: string;
    previewSubject: InferenceSubject | null;
    previewCharacters: SubjectBundleState["characters"];
    previewCharacterError: string;
    previewImageRelayBase: string;
    previewCharacterKey: string;
    previewCharacterBusy: false | RelayScope;
    previewCharacterFailedKey: string;
    nonMainPreviewEnabled: boolean;
    nonMainResults: InferenceSubject[];
    nonMainKeyword: string;
    nonMainBusy: boolean;
    nonMainError: string;
    nonMainSearched: boolean;
    nonMainSearchSeq: number;
    standaloneSearchExpanded: boolean;
    whitelist: string[];
    whitelistLabels: Record<string, string>;
    scoreDetailMode: "simple" | "complex";
    panelCollapsed: boolean;
    panelCollapseSave: { failed: boolean } | null;
    routePanelDraft: {
      role: "progress" | "search-keyword";
      value: string;
      edited: true;
      focused: false;
      standalone: boolean;
      expanded: boolean;
      context: RouteContext & Pick<CollectionState, "subjectId" | "token" | "accountVersion">
        & { routeSelectionKey: string; editedDuring: null; deletionVersion?: number };
    } | null;
    settingsOpen: boolean;
    subjectInfoPanelEnabled: boolean;
    characterStripEnabled: boolean;
    inlineConfirm: InlineConfirmation | null;
    apiRelayPrompt: RelayPrompt | null;
    apiRelayRetryNotice: RelayRetryNotice | null;
    apiRelayAutoFallbackEnabled: boolean;
    apiRelayAutoFallbackConfirmationPending: boolean;
    apiRelayEnablePending: boolean;
    apiRelayRevocationPending: boolean;
    danmakuFavorites: DanmakuFavorite[];
    danmakuDraftRoute: number | null;
    opedSkips: Record<string, { enabled?: boolean; seconds?: number }>;
    opedSkipSeconds: number;
    opedSkipHotkey: string;
    longVideoBindingPrompt: LongVideoBindingPrompt | null;
    longVideoEpisodeRenderKey: string;
    longVideoIdentifyDismissedKey: string;
    syncHistory: SyncHistory;
    autoWatchThresholds: Record<string, number>;
    autoWatchAuthBlocked: boolean;
    autoWatchRateLimitRetryAt: number;
    autoWatchFailures: Record<string, AutoWatchFailure>;
  };
