import type { AiRequest } from "../shared/ai-client";
export type { fetchAiCompletion, aiHostPermission };

  function aiHostPermission(endpoint: string): string {
    const url = new URL(endpoint);
    return url.protocol + "//" + url.hostname + "/*";
  }

  async function fetchAiCompletion({ url, key, body }: AiRequest) {
    const controller = new AbortController();
    // MV3 workers may be terminated after 30 s without a fetch response.
    const timer = setTimeout(() => controller.abort(), 28000);
    try {
      const response = await fetch(url, {
        method: "POST", body, credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json", ...(key ? { Authorization: "Bearer " + key } : {}) },
        signal: controller.signal,
      });
      if (response.status !== 200) return { status: response.status, text: "" };
      const reader = response.body?.getReader();
      if (!reader) throw new Error();
      const decoder = new TextDecoder();
      let size = 0;
      let text = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) return { status: response.status, text: text + decoder.decode() };
        size += value.byteLength;
        if (size > 128 * 1024) {
          await reader.cancel();
          return { status: 0, text: "" };
        }
        text += decoder.decode(value, { stream: true });
      }
    } catch {
      throw new Error(controller.signal.aborted ? "AI 请求超时，请尝试较低的推理强度。" : "AI 请求失败，请检查网络、接口和站点权限。");
    } finally {
      clearTimeout(timer);
    }
  }
