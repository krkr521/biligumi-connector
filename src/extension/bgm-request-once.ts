import type { BgmApiError, BgmMethod, BgmTransportOptions } from "../types/collection";

export type { bgmRequestOnce };

declare const sendBgmApiRequest: typeof import("../shared/api").sendBgmApiRequest;
declare const makeNetworkError: typeof import("../shared/api").makeNetworkError;
declare const GM_xmlhttpRequest: typeof import("./runtime").GM_xmlhttpRequest;

  function bgmRequestOnce(method: BgmMethod, url: string, data: string | undefined, options: BgmTransportOptions): Promise<unknown> {
    return sendBgmApiRequest(method, url, data, options, GM_xmlhttpRequest, (response) => {
      if (response?.errorKind === "network") {
        return makeNetworkError("Bangumi API 请求失败，可能是网络或扩展跨域权限问题", "connection");
      }
      // Losing the worker reply says nothing about the network or whether
      // a write reached Bangumi. Never offer a relay for it.
      const error: BgmApiError = new Error(response?.error || "扩展已拒绝 Bangumi API 请求");
      if (response?.errorKind === "ipc") error.transportKind = "ipc";
      return error;
    });
  }
