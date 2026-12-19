declare const deleteBridgeNonce: unique symbol;
export type DeleteBridgeNonce = string & { readonly [deleteBridgeNonce]: true };

export interface DeleteBridgeTab {
  closed?: boolean;
  ready?: Promise<void>;
  focus?(): void;
  close?(): void;
  onclose?: () => void;
}

type DeleteBridgeFailure = "account-change" | "task-invalid" | "task-expired" | "remove-token-missing"
  | "remove-request-failed" | "bridge-failed";

export type DeleteBridgeError =
  | { status: "error"; errorCode: "account-mismatch"; actualUsername: string; completedAt: number }
  | { status: "error"; errorCode: DeleteBridgeFailure; actualUsername?: string; completedAt: number };

export type DeleteBridgePatch =
  | { status: "awaiting-login"; loginRequestedAt: number }
  | { status: "processing"; processingAt: number }
  | { status: "success"; completedAt: number }
  | DeleteBridgeError;

// The bridge shares only the account name with bgm.tv. The credential and
// page context belong to the opener and must never be serialized in a task.
export type DeleteBridgeTask = {
  readonly version: 1;
  readonly nonce: DeleteBridgeNonce;
  readonly subjectId: number;
  readonly expectedUsername: string;
  readonly createdAt: number;
  token?: never;
  authToken?: never;
  pageContext?: never;
} & ({ status: "pending" } | DeleteBridgePatch);

export type ClaimableDeleteTask = Extract<DeleteBridgeTask, { status: "pending" | "awaiting-login" }>;
export type ActiveDeleteTask = ClaimableDeleteTask | Extract<DeleteBridgeTask, { status: "processing" }>;
