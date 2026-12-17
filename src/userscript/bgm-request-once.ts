import type { BgmMethod, BgmTransportOptions } from "../types/collection";
import type { TransportRequest } from "../types/transport";

export type { bgmRequestOnce };

declare const sendBgmApiRequest: typeof import("../shared/api").sendBgmApiRequest;
declare const makeNetworkError: typeof import("../shared/api").makeNetworkError;
declare function GM_xmlhttpRequest(details: TransportRequest): void;

  function bgmRequestOnce(method: BgmMethod, url: string, data: string | undefined, options: BgmTransportOptions): Promise<unknown> {
    return sendBgmApiRequest(method, url, data, options, GM_xmlhttpRequest, () =>
      makeNetworkError("Bangumi API 请求失败，可能是网络或 userscript 跨域权限问题", "connection"));
  }
