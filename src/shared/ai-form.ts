import type { AiConfig, AiTransport } from "./ai-client";
import type { AiModels } from "./ai-models";
export type { mountAiForm };

declare const aiConnection: typeof import("./ai-client").aiConnection;
declare const aiEndpoint: typeof import("./ai-client").aiEndpoint;
declare const readAiModels: typeof import("./ai-models").readAiModels;

declare const aiSettings: typeof import("./ai-client").aiSettings;
declare const runAiRecognition: typeof import("./ai-client").runAiRecognition;

type AiFormAdapter = {
  load(): Promise<AiConfig | null>;
  save(config: AiConfig | null, previous: AiConfig | null): Promise<void>;
  allow(endpoint: string): Promise<boolean>;
  hasPermission?(endpoint: string): Promise<boolean>;
  transport: AiTransport;
};

  // In the userscript, keep the whole form (especially credentials and endpoint)
  // outside the host page's query selectors. Never hydrate the password field.
  async function mountAiForm(host: HTMLElement, adapter: AiFormAdapter): Promise<void> {
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `
      <style>
        :host {display:block; color-scheme:light; font:13px/1.55 system-ui,sans-serif; color:#273244}
        * {box-sizing:border-box}
        fieldset {display:grid; gap:10px; border:1px solid #e1e5ed; background:#f8f9fc; padding:14px; margin:8px 0; border-radius:10px; min-width:0}
        label {display:grid; min-width:0; gap:4px; font-weight:600}
        input,select,button {font:inherit; font-weight:400; color:inherit; background:white; border:1px solid #ccd4df; border-radius:7px; min-width:0; min-height:34px; padding:5px 9px}
        input,select {width:100%}
        .enable {display:flex; align-items:center; gap:8px; font-size:14px}
        #enabled {width:16px; height:16px; min-height:0; margin:0; accent-color:#b4385b}
        button {cursor:pointer; font-weight:550}
        button:hover {border-color:#bd4568}
        button:disabled,select:disabled {opacity:.6; cursor:default}
        .model-row {display:grid; grid-template-columns:minmax(0,1fr) auto; gap:8px; align-items:end}
        #refresh {white-space:nowrap}
        #save {color:white; background:#b4385b; border-color:#b4385b}
        #clear {margin-left:auto}
        .pair {display:grid; grid-template-columns:repeat(auto-fit,minmax(min(160px,100%),1fr)); gap:10px}
        .actions {display:flex; flex-wrap:wrap; gap:8px}
        [hidden] {display:none}
        #confirm-clear {color:#a62e50}
        p {margin:0; color:#596980; font-size:12px; overflow-wrap:anywhere}
        #status {color:#176447}
        .bad, #status.bad {color:#aa2645}
      </style>
      <fieldset disabled>
        <label class="enable"><input id="enabled" type="checkbox">启用 AI 识别</label>
        <p>默认关闭。开启并保存后，仅对白名单内的播放页生效。未绑定时可推荐候选和分 P 范围，由你确认后绑定。番名不明时，可将本地清洗词、季号和搜索候选交给模型再核对一次。已绑定时跳过番名识别。长视频会结合标题与章节判断，识别失败时会请你选择处理方式。</p>
        <p>请求包含公开标题、合集名、当前投稿在合集中的标题、同合集最多 12 个其他投稿标题，以及当前和相邻分 P 的标题与序号。分析列表或长视频时可能额外发送同一视频最多 200 个分 P 标题、视频时长，以及最多 8 个候选的名称、话数、首播日期和平台。章节匹配最多发送 24 条正片的编号、标题与时长。测试只发送内置示例。模型调用可能计费。</p>
        <label>API 地址<input id="endpoint" type="url" maxlength="1024" spellcheck="false" autocomplete="off" placeholder="填写 API 基址或完整的对话接口地址"></label>
        <p>支持兼容 Chat Completions 的服务。地址须以 HTTPS 开头，本机可用 HTTP。</p>
        <label>API Key<input id="key" type="password" maxlength="2048" autocomplete="new-password" spellcheck="false"></label>
        <p>填写地址和密钥后会自动从该服务读取模型，免密服务可点「获取模型」。密钥仅保存在本机，更换接口需重新输入。</p>
        <div class="model-row">
          <label>模型<select id="model"></select></label>
          <button type="button" id="refresh">获取模型</button>
        </div>
        <p id="models-status" role="status" hidden></p>
        <label id="custom" hidden>模型 ID<input id="model-id" maxlength="160" autocomplete="off" spellcheck="false" placeholder="填写服务提供的模型 ID"></label>
        <div class="pair">
          <label>推理强度<select id="effort"></select></label>
          <label>输出格式<select id="format">
            <option value="json_schema">严格 · JSON Schema</option>
            <option value="json_object">JSON 对象</option>
            <option value="prompt">兼容模式 · 仅提示词</option>
          </select></label>
        </div>
        <label id="custom-effort" hidden>自定义推理强度<input id="effort-id" maxlength="32" autocomplete="off" spellcheck="false" placeholder="填写接口支持的 reasoning_effort 值"></label>
        <p id="effort-note" hidden></p>
        <div class="actions">
          <button type="button" id="save">保存 AI 设置</button>
          <button type="button" id="test">测试识别</button>
          <button type="button" id="clear">清除配置</button>
        </div>
        <div class="actions" id="confirm" hidden>
          <p>清除 AI 地址、模型和本地密钥？</p>
          <button type="button" id="cancel">取消</button>
          <button type="button" id="confirm-clear">确认清除</button>
        </div>
        <p role="status" id="status">读取配置中…</p>
      </fieldset>`;
    const fieldset = root.querySelector("fieldset")!;
    const enabled = root.querySelector<HTMLInputElement>("#enabled")!;
    const field = (name: string) => root.querySelector<HTMLInputElement | HTMLSelectElement>("#" + name)!;
    const status = (message: string, bad = false) => {
      const label = root.querySelector("#status")!;
      label.textContent = message;
      label.classList.toggle("bad", bad);
    };
    let saved: AiConfig | null;
    const endpoint = field("endpoint");
    const key = field("key");
    const model = root.querySelector<HTMLSelectElement>("#model")!;
    const effort = root.querySelector<HTMLSelectElement>("#effort")!;
    const refresh = root.querySelector<HTMLButtonElement>("#refresh")!;
    const note = (name: string, text = "", bad = false) => {
      const element = root.querySelector<HTMLElement>("#" + name)!;
      element.textContent = text;
      element.hidden = !text;
      element.classList.toggle("bad", bad);
    };
    // Whitespace is not a valid model ID or effort value.
    const manual = " ";
    const selectedModel = () => model.value === manual ? field("model-id").value.trim() : model.value;
    const selectedEffort = () => effort.value === manual ? field("effort-id").value.trim() : effort.value;
    const connection = () => aiConnection({ endpoint: endpoint.value, key: key.value }, saved ?? undefined);
    let models: AiModels = new Map();
    const checked = new Set<string>();
    let revision = 0;
    let timer = 0;
    let previousEndpoint = "";
    let draftKeyEndpoint = "";
    let readingDetails = false;

    function invalidate(resetLabel = true) {
      window.clearTimeout(timer);
      if (readingDetails) showEfforts(selectedEffort());
      else if (refresh.disabled) note("models-status");
      readingDetails = false;
      refresh.disabled = false;
      if (resetLabel) refresh.textContent = models.size ? "刷新模型" : "获取模型";
      return ++revision;
    }

    function showEfforts(current = "") {
      const id = selectedModel();
      const levels = models.get(id);
      effort.replaceChildren(new Option("模型默认", ""));
      effort.disabled = !id || levels?.length === 0;
      for (const level of levels ?? []) effort.add(new Option(level, level));
      if (id && levels == null) {
        if (current) effort.add(new Option(current, current));
        effort.add(new Option("手动填写…", manual));
      }
      if (current && (levels == null || levels.includes(current))) effort.value = current;
      field("effort-id").value = "";
      root.querySelector<HTMLElement>("#custom-effort")!.hidden = true;
      note("effort-note", !id || levels?.length ? "" : levels == null
        ? "未获取到可选强度。默认不发送 reasoning_effort，也可按服务文档手动填写。"
        : "该模型没有可选的推理强度。");
    }

    function showModels(id = "", current = "") {
      const empty = new Option(models.size ? "请选择模型" : "等待获取模型", "");
      empty.disabled = true;
      model.replaceChildren(empty);
      for (const name of models.keys()) model.add(new Option(name, name));
      model.add(new Option("手动填写模型 ID…", manual));
      model.value = id && !models.has(id) ? manual : id;
      field("model-id").value = model.value === manual ? id : "";
      root.querySelector<HTMLElement>("#custom")!.hidden = model.value !== manual;
      showEfforts(current);
    }

    function restore() {
      invalidate();
      enabled.checked = saved?.enabled === true;
      previousEndpoint = endpoint.value = saved?.endpoint ?? "";
      draftKeyEndpoint = "";
      key.value = "";
      key.setAttribute("placeholder", saved?.key ? "已保存，留空保留原密钥" : "免密服务可留空");
      if (!saved) {
        models.clear();
        checked.clear();
      }
      if (saved && !models.has(saved.model)) models.set(saved.model, null);
      showModels(saved?.model, saved?.effort);
      refresh.textContent = models.size ? "刷新模型" : "获取模型";
      note("models-status");
      field("format").value = saved?.format ?? "json_schema";
      root.querySelector<HTMLButtonElement>("#clear")!.disabled = !saved;
    }

    // A permission prompt must originate in a user gesture. Automatic reads
    // only use an existing grant. Check storage again before using a saved key.
    async function getModels(seq: number, explicit: boolean, id?: string) {
      const live = () => seq === revision && host.isConnected && !fieldset.disabled;
      if (!live()) return;
      try {
        const config = connection();
        const allowed = explicit ? await adapter.allow(config.endpoint)
          : !adapter.hasPermission || await adapter.hasPermission(config.endpoint);
        if (!live()) return;
        if (!allowed) {
          refresh.textContent = "授权并获取";
          note("models-status", "需要访问该接口的权限，请点击「授权并获取」。");
          return;
        }
        refresh.disabled = true;
        if (id) {
          // Keep the selected value intact if the user saves during this read.
          readingDetails = true;
          effort.disabled = true;
          note("effort-note", "正在读取推理强度…");
        } else note("models-status", "正在获取模型…");
        if (JSON.stringify(await adapter.load()) !== JSON.stringify(saved)) {
          throw new Error("另一页已修改 AI 配置，请重新打开设置。");
        }
        if (!live()) return;
        const result = await readAiModels(config, adapter.transport, id);
        if (!live()) return;
        if (id) {
          checked.add(id);
          models.set(id, result.get(id) ?? null);
          showEfforts(selectedEffort());
          return;
        }
        models = result;
        checked.clear();
        refresh.textContent = "刷新模型";
        const selected = selectedModel();
        showModels(selected, selectedEffort());
        note("models-status", "已获取 " + models.size + " 个模型。" +
          (selected && !models.has(selected) ? "原模型不在列表中，已保留为手动输入。" : ""));
        if (selected && models.get(selected) === null) await getModels(seq, false, selected);
      } catch (error) {
        if (!live()) return;
        if (id) {
          // Model details are optional on compatible services.
          showEfforts(selectedEffort());
        } else {
          const reason = error instanceof Error ? error.message : "无法读取模型列表。";
          note("models-status", reason + " 可手动填写模型 ID。", true);
        }
      } finally {
        if (live()) {
          readingDetails = false;
          refresh.disabled = false;
        }
      }
    }

    try {
      saved = await adapter.load();
      restore();
      fieldset.disabled = false;
      status(saved?.enabled ? "已开启，仅自动识别白名单内的视频。" : "已关闭。勾选启用并保存后生效。");
    } catch {
      status("无法读取 AI 设置，请刷新重试。", true);
      return;
    }

    const confirm = root.querySelector<HTMLElement>("#confirm")!;
    root.addEventListener("input", event => {
      if (!event.isTrusted || fieldset.disabled) return;
      confirm.hidden = true;
      status("尚未保存，关闭前请点击「保存 AI 设置」。");
      if (event.target === field("model-id") || event.target === effort || event.target === field("effort-id")) {
        // A late catalog can match a partially typed model ID or clear the
        // custom effort input. Editing does not change site permissions.
        invalidate(false);
        if (event.target === field("model-id")) showEfforts();
        return;
      }
      if (event.target !== endpoint && event.target !== key) return;
      let nextEndpoint = "";
      try { nextEndpoint = aiEndpoint(endpoint.value); } catch { /* still typing */ }
      if (event.target === endpoint && nextEndpoint && nextEndpoint === previousEndpoint) return;
      // Never reuse a draft key at a different host or gateway prefix.
      if (event.target === endpoint && draftKeyEndpoint && draftKeyEndpoint !== nextEndpoint) key.value = "";
      if (event.target === key || !key.value) draftKeyEndpoint = key.value ? nextEndpoint : "";
      previousEndpoint = nextEndpoint;
      const same = saved && nextEndpoint === saved.endpoint;
      key.setAttribute("placeholder", saved?.key ? same ? "已保存，留空保留原密钥" : "请重新输入对应的 API Key" : "免密服务可留空");
      models.clear();
      checked.clear();
      const seq = invalidate();
      note("models-status");
      if (same && saved && !key.value) {
        models.set(saved.model, null);
        showModels(saved.model, saved.effort);
      } else showModels();
      // When the key was entered first, don't send it to a partial hostname
      // if the user pauses while typing the URL. Wait for the URL to be committed.
      if (nextEndpoint && key.value.trim() && (event.target === key || (event as InputEvent).inputType === "insertFromPaste")) {
        draftKeyEndpoint = nextEndpoint;
        timer = window.setTimeout(() => void getModels(seq, false), 650);
      }
    });
    endpoint.addEventListener("change", event => {
      if (!event.isTrusted || fieldset.disabled || !previousEndpoint || !key.value.trim() || draftKeyEndpoint) return;
      draftKeyEndpoint = previousEndpoint;
      const seq = invalidate();
      timer = window.setTimeout(() => void getModels(seq, false), 650);
    });
    model.addEventListener("change", event => {
      if (fieldset.disabled) return;
      const seq = invalidate(false);
      root.querySelector<HTMLElement>("#custom")!.hidden = model.value !== manual;
      showEfforts();
      if (event.isTrusted && models.get(model.value) === null && !checked.has(model.value)) void getModels(seq, false, model.value);
    });
    effort.addEventListener("change", () => {
      root.querySelector<HTMLElement>("#custom-effort")!.hidden = effort.value !== manual;
    });
    fieldset.addEventListener("click", async event => {
      if (!event.isTrusted || !(event.target instanceof HTMLButtonElement) || fieldset.disabled) return;
      const action = event.target.id;
      if (action === "refresh") {
        confirm.hidden = true;
        await getModels(invalidate(), true);
        return;
      }
      if (action === "clear") {
        confirm.hidden = false;
        root.querySelector<HTMLButtonElement>("#cancel")!.focus();
        return;
      }
      confirm.hidden = true;
      if (action === "cancel") {
        root.querySelector<HTMLButtonElement>("#clear")!.focus();
        return;
      }
      invalidate();
      fieldset.disabled = true;
      try {
        let next = null;
        if (action !== "confirm-clear") {
          next = aiSettings({
            enabled: enabled.checked,
            endpoint: field("endpoint").value, key: field("key").value,
            model: selectedModel(), effort: selectedEffort(), format: field("format").value,
          }, saved ?? undefined);
          if ((action === "test" || next.enabled) && !await adapter.allow(next.endpoint)) {
            throw new Error("未获得接口的站点访问权限，未保存或发送。");
          }
        }
        if (!host.isConnected) return;
        if (action === "test" && next) {
          if (JSON.stringify(await adapter.load()) !== JSON.stringify(saved)) {
            throw new Error("另一页已修改 AI 配置，请重新打开设置。");
          }
          if (!host.isConnected) return;
          status("正在用示例标题测试…");
          // The title prompt explicitly rejects generic placeholders. Use a
          // fixed public work, never the user's current video or account.
          const result = await runAiRecognition(next, { videoTitle: "【新番】葬送的芙莉莲 第03话" }, adapter.transport);
          if (!("title" in result)) throw new Error("测试未返回番名。");
          status(`已连通 · ${result.title}${result.episode == null ? "" : " · 第 " + result.episode + " 集"}。测试不会保存配置。`);
          return;
        }
        await adapter.save(next, saved);
        saved = next;
        restore();
        status(!next ? "已清除 AI 配置和密钥。" : next.enabled ? "已保存并开启，仅自动识别白名单内的视频。" : "设置已保存，AI 识别已关闭。");
      } catch (error) {
        if (action === "test" && error instanceof Error && "errorKind" in error && error.errorKind === "unrecognized-title") {
          status("接口已响应，但未能识别内置示例。请检查模型和输出格式。", true);
        } else status(error instanceof Error ? error.message : "操作失败，请重试。", true);
      } finally {
        fieldset.disabled = false;
        if (host.isConnected && document.activeElement === document.body) {
          const control = action === "confirm-clear" ? field("endpoint") : event.target;
          control.focus({ preventScroll: true });
        }
      }
    });
  }
