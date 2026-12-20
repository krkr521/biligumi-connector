import type { AiConfig, AiTransport } from "./ai-client";
export type { AiModels, readAiModels };
declare const isAiEffort: typeof import("./ai-client").isAiEffort;

// null means that no list of levels was advertised. An explicit empty
// array (or a disabled capability) means the model does not offer a choice.
type AiModels = Map<string, string[] | null>;
type AiConnection = Pick<AiConfig, "endpoint" | "key">;

  function aiModelEfforts(row: Record<string, unknown>, key: string): string[] | null {
    const object = (value: unknown): Record<string, unknown> =>
      value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
    const parameters = row.supported_parameters;
    const descriptor = Array.isArray(parameters)
      ? parameters.find(item => object(item).name === "reasoning_effort") : null;
    const capabilities = object(row.capabilities);
    if (capabilities.reasoning === false || row.supports_reasoning === false || row.reasoning_effort === false) return [];
    // A boolean capability or a single default value does not imply any
    // particular set of supported levels. Only use explicit enumerations.
    for (const group of [row, capabilities, object(row.parameters), object(parameters), object(row.metadata)]) {
      const reasoning = object(group.reasoning);
      for (const raw of [group.supported_reasoning_efforts, group.supported_reasoning_levels,
        group.reasoning_efforts, group.reasoning_effort, reasoning.supported_efforts,
        reasoning.efforts, reasoning.effort, reasoning.levels, descriptor]) {
        const option = object(raw);
        const values = Array.isArray(raw) ? raw : option.enum ?? option.values ?? option.supported_values ?? option.options;
        if (!Array.isArray(values)) continue;
        const levels = new Set<string>();
        for (const item of values) {
          const value = typeof item === "string" ? item : object(item).value ?? object(item).effort;
          if (isAiEffort(value) && !(key && (key === value || (key.length >= 8 && value.includes(key))))) levels.add(value);
          if (levels.size >= 32) break;
        }
        if (levels.size || !values.length) return [...levels];
      }
    }
    return null;
  }

  // Use the same API prefix, even for nested gateways. Never follow links
  // or pagination URLs from an untrusted response with the user's key.
  async function readAiModels({ endpoint, key }: AiConnection, transport: AiTransport, id?: string): Promise<AiModels> {
    const invalid = new Error("接口未返回可用的模型信息。");
    if (!endpoint.endsWith("/chat/completions") || (id != null && (!id || id === "." || id === ".."))) throw invalid;
    const url = endpoint.slice(0, -"/chat/completions".length) + "/models" + (id ? "/" + encodeURIComponent(id) : "");
    const { status, text } = await transport({ url, key, method: "GET" });
    if (status === 401 || status === 403) throw new Error("接口拒绝了请求，请检查 API Key 和模型权限。");
    if (status === 404 || status === 405) throw new Error("接口不支持读取模型信息，或 API 地址有误。");
    if (status === 429) throw new Error("服务暂时限流，请稍后刷新。");
    if (status !== 200 || text.length > 4 * 1024 * 1024) throw invalid;
    let result;
    try {
      result = JSON.parse(text);
    } catch {
      throw invalid;
    }
    const rows = id ? [result?.data ?? result] : result?.data ?? result?.models ?? result;
    if (!Array.isArray(rows)) throw invalid;
    const models: AiModels = new Map();
    for (const row of rows) {
      const name = typeof row === "string" ? row : row?.id;
      if (typeof name !== "string" || !name || name.length > 160 || name === "." || name === ".."
        || /[\s\u0000-\u001f\u007f\ud800-\udfff]/u.test(name) || (id && id !== name)
        || (key && (name === key || (key.length >= 8 && name.includes(key))))) continue;
      if (models.get(name) == null) models.set(name, typeof row === "string" ? null : aiModelEfforts(row, key));
      if (models.size >= 2000) break;
    }
    if (!models.size) throw invalid;
    return models;
  }
