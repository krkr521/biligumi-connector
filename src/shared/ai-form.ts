import type { AiConfig, AiTransport } from "./ai-client";
export type { mountAiForm };

declare const aiSettings: typeof import("./ai-client").aiSettings;
declare const runAiRecognition: typeof import("./ai-client").runAiRecognition;

type AiFormAdapter = {
  load(): Promise<AiConfig | null>;
  save(config: AiConfig | null, previous: AiConfig | null): Promise<void>;
  allow(endpoint: string): Promise<boolean>;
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
        button:disabled {opacity:.58; cursor:default}
        #save {color:white; background:#b4385b; border-color:#b4385b}
        #clear {margin-left:auto}
        .pair {display:grid; grid-template-columns:repeat(auto-fit,minmax(min(160px,100%),1fr)); gap:10px}
        .actions {display:flex; flex-wrap:wrap; gap:8px}
        [hidden] {display:none}
        #confirm-clear {color:#a62e50}
        p {margin:0; color:#596980; font-size:12px; overflow-wrap:anywhere}
        #status {color:#176447}
        #status.bad {color:#aa2645}
      </style>
      <fieldset disabled>
        <label class="enable"><input id="enabled" type="checkbox">启用 AI 识别</label>
        <p>默认关闭。勾选并保存后，仅对白名单内的播放页生效。未绑定时用 AI 识别番名。已绑定时先在本地匹配 Bangumi 正片章节，有歧义才请 AI 选择。识别失败时使用本地规则。</p>
        <p>调用时发送标题、合集名、当前选集和前后各最多两个分 P 的标题与序号。整季分成两篇时，可能额外发送季号、分 P 总数、两个候选的中日文名称、话数和首播日期来判断篇序。章节匹配还会发送当前视频时长、绑定番名、章节数和最多 24 条候选的编号、标题与时长。测试只发送内置示例。调用 AI 可能计费。</p>
        <label>API 地址<input id="endpoint" type="url" maxlength="1024" spellcheck="false" autocomplete="off" placeholder="https://api.openai.com/v1"></label>
        <p>支持 API 基址或完整的 /chat/completions 地址，HTTP 仅限本机。</p>
        <label>API Key<input id="key" type="password" maxlength="2048" autocomplete="new-password" spellcheck="false"></label>
        <p>密钥保存在本机浏览器中。更换接口时请重新输入密钥。建议使用限额密钥或自有代理。</p>
        <label>模型<select id="model">
          <option>gpt-6-luna</option><option>gpt-5-mini</option><option>gpt-4.1-mini</option>
          <option value="">自定义模型…</option>
        </select></label>
        <label id="custom" hidden>模型 ID<input id="model-id" maxlength="160" autocomplete="off" spellcheck="false" placeholder="填写服务提供的模型 ID"></label>
        <div class="pair">
          <label>推理强度<select id="effort">
            <option value="">模型默认</option><option value="none">关闭 · none</option>
            <option value="minimal">极低 · minimal</option><option value="low">低 · low</option>
            <option value="medium">中 · medium</option><option value="high">高 · high</option>
            <option value="xhigh">极高 · xhigh</option><option value="max">最高 · max</option>
          </select></label>
          <label>输出格式<select id="format">
            <option value="json_schema">严格 · JSON Schema</option>
            <option value="json_object">JSON 对象</option>
            <option value="prompt">兼容模式 · 仅提示词</option>
          </select></label>
        </div>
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
    const model = root.querySelector<HTMLSelectElement>("#model")!;
    const effort = root.querySelector<HTMLSelectElement>("#effort")!;
    function syncModel() {
      root.querySelector<HTMLElement>("#custom")!.hidden = Boolean(model.value);
      const supported: Record<string, string[]> = {
        "gpt-6-luna": ["none", "low", "medium", "high", "xhigh", "max"],
        "gpt-5-mini": ["minimal", "low", "medium", "high"],
        "gpt-4.1-mini": [],
      };
      for (const option of Array.from(effort.options)) {
        option.disabled = Boolean(model.value && option.value && !supported[model.value].includes(option.value));
      }
      if (effort.selectedOptions[0]?.disabled) effort.value = "";
    }
    model.addEventListener("change", syncModel);
    function restore() {
      enabled.checked = saved?.enabled === true;
      field("endpoint").value = saved?.endpoint ?? "https://api.openai.com/v1";
      const id = saved?.model ?? "gpt-6-luna";
      model.value = Array.from(model.options).some(option => option.value === id) ? id : "";
      field("model-id").value = model.value ? "" : id;
      effort.value = saved?.effort ?? "";
      syncModel();
      field("format").value = saved?.format ?? "json_schema";
      field("key").value = "";
      field("key").setAttribute("placeholder", saved?.key ? "已保存，留空保留原密钥" : "未设置，免密服务可留空");
      root.querySelector<HTMLButtonElement>("#clear")!.disabled = !saved;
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
    root.addEventListener("input", () => {
      confirm.hidden = true;
      status("尚未保存，关闭前请点击「保存 AI 设置」。");
    });
    fieldset.addEventListener("click", async event => {
      if (!event.isTrusted || !(event.target instanceof HTMLButtonElement) || fieldset.disabled) return;
      const action = event.target.id;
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
      fieldset.disabled = true;
      try {
        let next = null;
        if (action !== "confirm-clear") {
          next = aiSettings({
            enabled: enabled.checked,
            endpoint: field("endpoint").value, key: field("key").value,
            model: model.value || field("model-id").value, effort: effort.value, format: field("format").value,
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
          const result = await runAiRecognition(next, { videoTitle: "【新番】示例动画 第二季 第03话「重逢」" }, adapter.transport);
          if (!("title" in result)) throw new Error("测试未返回番名。");
          status(`已连通 · ${result.title}${result.episode == null ? "" : " · 第 " + result.episode + " 集"}。测试不会保存配置。`);
          return;
        }
        await adapter.save(next, saved);
        saved = next;
        restore();
        status(!next ? "已清除 AI 配置和密钥。" : next.enabled ? "已保存并开启，仅自动识别白名单内的视频。" : "设置已保存，AI 识别已关闭。");
      } catch (error) {
        status(error instanceof Error ? error.message : "操作失败，请重试。", true);
      } finally {
        fieldset.disabled = false;
        if (host.isConnected && document.activeElement === document.body) {
          const control = action === "confirm-clear" ? field("endpoint") : event.target;
          control.focus({ preventScroll: true });
        }
      }
    });
  }
