import type { Adapter } from "./platform";

type CheckExtension<T extends Adapter> = T;
type ExtensionAdapter = CheckExtension<{
  readValue: typeof import("../extension/storage").readValue;
  writeValue: typeof import("../extension/storage").writeValue;
  readValueFresh: typeof import("../extension/storage").readValueFresh;
  readAutomaticRelayAccess: typeof import("../extension/storage").readAutomaticRelayAccess;
  writeValueAsync: typeof import("../extension/storage").writeValueAsync;
  writeSettingsValues: typeof import("../extension/storage").writeSettingsValues;
  deleteValueAsync: typeof import("../extension/storage").deleteValueAsync;
  bgmRequestOnce: typeof import("../extension/bgm-request-once").bgmRequestOnce;
}>;
