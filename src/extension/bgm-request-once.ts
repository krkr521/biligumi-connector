import type { BgmMethod, BgmTransportOptions, CollectionState } from "../types/collection";
import type { ApiErrorResponse, TransportRequest } from "../types/transport";

export type { bgmRequestOnce };

declare const state: Pick<CollectionState, "token">;
declare const SCRIPT_VERSION: string;
declare const BGM_API_REQUEST_TIMEOUT_MS: number;
declare const tryParseJson: typeof import("../shared/episodes").tryParseJson;
declare function GM_xmlhttpRequest(details: TransportRequest): void;
declare const isExpectedBgmApiFinalUrl: typeof import("../shared/api").isExpectedBgmApiFinalUrl;
declare const makeApiError: typeof import("../shared/api").makeApiError;
declare const makeNetworkError: typeof import("../shared/api").makeNetworkError;

  function bgmRequestOnce(method: BgmMethod, url: string, data: string | undefined, options: BgmTransportOptions): Promise<unknown> {
    const headers: Record<string, string> = {
      "Accept": "application/json",
      "Content-Type": "application/json",
      "User-Agent": `biligumi-connector/${SCRIPT_VERSION} (https://github.com/krkr521/biligumi-connector)`,
    };
    if (options.auth) headers.Authorization = `Bearer ${options.authToken != null ? options.authToken : state.token}`;

    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method,
        url,
        headers,
        data,
        responseType: "json",
        timeout: Number(options.requestTimeoutMs) > 0 ? Number(options.requestTimeoutMs) : BGM_API_REQUEST_TIMEOUT_MS,
        onload: (response) => {
          if (!isExpectedBgmApiFinalUrl(response.finalUrl, url)) {
            reject(new Error("Bangumi API 请求发生了跨站重定向，已拒绝响应；Token 可能已被第三方转发，请立即吊销并重新生成。"));
            return;
          }
          if (options.allow404 && response.status === 404) {
            resolve(null);
            return;
          }
          if (options.expectNoContent && response.status === 204) {
            resolve(null);
            return;
          }
          if (response.status < 200 || response.status >= 300) {
            reject(makeApiError(response as ApiErrorResponse));
            return;
          }
          resolve(response.response || tryParseJson(response.responseText) || {});
        },
        onerror: (response) => {
          const errorKind = String(response && response.errorKind || "network");
          if (errorKind === "validation") {
            reject(new Error(response && response.error || "扩展已拒绝不安全的 Bangumi API 请求"));
            return;
          }
          reject(makeNetworkError("Bangumi API 请求失败，可能是网络或扩展跨域权限问题", "connection"));
        },
        ontimeout: () => reject(makeNetworkError("Bangumi API 请求超时", "timeout")),
      });
    });
  }
