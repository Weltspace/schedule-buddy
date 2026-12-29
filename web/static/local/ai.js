/* AI 功能：ai.py 的浏览器移植版（安卓 APK 离线模式用）。
 *
 * 与电脑版的唯一区别：服务商 / API Key / 模型设置从本地存储读取，HTTP 用 fetch
 * 直连所选服务商的 OpenAI 兼容接口（智谱官方 CORS 已实测放行；其他服务商若未放开
 * CORS，浏览器会报网络错误——手机端建议用智谱，或改用电脑版后端）。
 * PROVIDERS 列表、工具调用循环、防幻觉护栏、9 个工具语义、聚合分析结构与 ai.py
 * 保持一致——改动这里之前先对照 ai.py。
 */
const LocalAI = (() => {
  "use strict";

  // 与 ai.PROVIDERS 保持一致（id/name/base_url/format/models/default_model/needs_key）
  const PROVIDERS = [
    { id: "zhipu", name: "智谱 GLM", needs_key: true, format: "chat",
      base_url: "https://open.bigmodel.cn/api/paas/v4",
      models: ["glm-5.3-flash", "glm-4.7-flash", "glm-4.5-flash"], default_model: "glm-5.3-flash" },
    { id: "anthropic", name: "Anthropic Claude", needs_key: true, format: "anthropic",
      base_url: "https://api.anthropic.com",
      models: ["claude-sonnet-4-5", "claude-opus-4-1", "claude-haiku-4-5"], default_model: "claude-sonnet-4-5" },
    { id: "gemini", name: "Google Gemini", needs_key: true, format: "google",
      base_url: "https://generativelanguage.googleapis.com/v1beta",
      models: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"], default_model: "gemini-2.5-flash" },
    { id: "deepseek", name: "DeepSeek", needs_key: true, format: "chat",
      base_url: "https://api.deepseek.com",
      models: ["deepseek-chat", "deepseek-reasoner"], default_model: "deepseek-chat" },
    { id: "openai", name: "OpenAI", needs_key: true, format: "chat",
      base_url: "https://api.openai.com/v1",
      models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1"], default_model: "gpt-4o-mini" },
    { id: "moonshot", name: "月之暗面 Kimi", needs_key: true, format: "chat",
      base_url: "https://api.moonshot.cn/v1",
      models: ["kimi-latest", "moonshot-v1-8k", "moonshot-v1-32k"], default_model: "kimi-latest" },
    { id: "dashscope", name: "阿里云百炼（通义千问）", needs_key: true, format: "chat",
      base_url: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      models: ["qwen-plus", "qwen-turbo", "qwen-max"], default_model: "qwen-plus" },
    { id: "siliconflow", name: "硅基流动 SiliconFlow", needs_key: true, format: "chat",
      base_url: "https://api.siliconflow.cn/v1",
      models: ["deepseek-ai/DeepSeek-V3", "Qwen/Qwen2.5-72B-Instruct"],
      default_model: "deepseek-ai/DeepSeek-V3" },
    { id: "openrouter", name: "OpenRouter", needs_key: true, format: "chat",
      base_url: "https://openrouter.ai/api/v1",
      models: ["openai/gpt-4o-mini", "deepseek/deepseek-chat", "google/gemini-2.0-flash-001"],
      default_model: "openai/gpt-4o-mini" },
    { id: "ollama", name: "本地 Ollama", needs_key: false, format: "chat",
      base_url: "http://127.0.0.1:11434/v1",
      models: ["qwen2.5:7b", "llama3.1:8b", "deepseek-r1:8b"], default_model: "qwen2.5:7b" },
    { id: "custom", name: "自定义（OpenAI 兼容）", needs_key: false, format: "chat",
      base_url: "", models: [], default_model: "" },
  ];
  const AI_FORMATS = [
    { id: "chat", name: "Chat Completions (/chat/completions)" },
    { id: "anthropic", name: "Anthropic Messages (/v1/messages)" },
    { id: "google", name: "Google Gemini (generateContent)" },
  ];
  const DEFAULT_PROVIDER = "zhipu";
  const MAX_TOOL_ROUNDS = 16;
  const HISTORY_LIMIT = 20;
  const CACHE_TTL = 600;  // 分析追问缓存 10 分钟

  // 模型声称"已完成操作"的话术，配合 actions 为空时触发重试（同 ai.py）
  const SUCCESS_CLAIM_RE = /(已经?|帮你)(添加|新增|创建|删除|修改|更新|标记|设置|记下|记录)|(记录好|添加好|安排好|设置好|记好)/;
  const QUERY_TOOLS = ["list_events", "list_memos"];

  const pad2 = (n) => String(n).padStart(2, "0");
  const fmtDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // APK 原生异步 HTTP 桥回调表（见 MainActivity.Bridge.httpPostAsync）。
  // 同步 @JavascriptInterface 会阻塞 WebView JS 线程导致界面卡死，所以 AI 请求必须走异步回调。
  const nativeHttpPending = new Map();
  let nativeHttpSeq = 0;
  if (typeof window !== "undefined") {
    window.__sbNativeHttpDone = (reqId, result) => {
      const key = String(reqId);
      const resolve = nativeHttpPending.get(key);
      if (!resolve) return;
      nativeHttpPending.delete(key);
      resolve(result);
    };
  }
  function nativePostAsync(bridge, url, headers, body) {
    return new Promise((resolve) => {
      const reqId = String(++nativeHttpSeq);
      nativeHttpPending.set(reqId, resolve);
      try {
        bridge.httpPostAsync(reqId, url, JSON.stringify(headers), JSON.stringify(body));
      } catch (e) {
        nativeHttpPending.delete(reqId);
        resolve(JSON.stringify({ error: String(e) }));
      }
    });
  }

  const getSettings = () => LocalStore.getSettings();
  const preset = (pid) => PROVIDERS.find((p) => p.id === pid) || PROVIDERS[0];

  // 对应 ai.get_active_config：当前服务商的生效配置
  function getConfig() {
    const s = getSettings();
    const rawPid = String(s.ai_provider || DEFAULT_PROVIDER).trim() || DEFAULT_PROVIDER;
    const p = preset(rawPid);
    const profiles = LocalStore.getAiProfiles ? LocalStore.getAiProfiles(s) : {};
    const prof = profiles[p.id] || {};
    const overrideBase = String(prof.base_url || "").trim();
    let fmt = String(prof.format || p.format || "chat").trim().toLowerCase();
    if (!["chat", "anthropic", "google"].includes(fmt)) fmt = "chat";
    return {
      id: p.id, name: p.name, needs_key: p.needs_key !== false,
      key: LocalStore.normalizeApiKey ? LocalStore.normalizeApiKey(prof.api_key || "") : String(prof.api_key || "").trim(),
      model: String(prof.model || "").trim() || p.default_model || "",
      format: fmt,
      base_url_override: overrideBase,
      default_base_url: p.base_url || "",
      effective_base_url: overrideBase || p.base_url || "",
      models: p.models || [],
    };
  }
  const keyReady = () => {
    const c = getConfig();
    if (c.needs_key && !c.key) return false;
    return Boolean(c.effective_base_url && c.model);
  };
  // 与 ai.AIError 对齐：code 供前端区分 key_invalid / network / rate_limited
  const aiErr = (msg, code) => { const e = new Error(msg); e.code = code; return e; };

  // 对应 ai._resolve_endpoint
  function resolveEndpoint(cfg) {
    const base = String(cfg.effective_base_url || "").trim().replace(/\/+$/, "");
    if (!base) throw aiErr("请先在 ⚙ 设置里填写 Base URL", "config_error");
    if (!/^https?:\/\//.test(base)) throw aiErr("Base URL 需以 http:// 或 https:// 开头", "config_error");
    if (cfg.format === "anthropic") {
      if (base.endsWith("/v1/messages")) return base;
      if (base.endsWith("/v1")) return base + "/messages";
      return base + "/v1/messages";
    }
    if (cfg.format === "google") {
      let m = String(cfg.model || "").trim();
      if (m.startsWith("models/")) m = m.slice(7);
      if (base.endsWith(":generateContent")) return base;
      return `${base}/models/${m}:generateContent`;
    }
    if (base.endsWith("/chat/completions")) return base;
    return base + "/chat/completions";
  }

  /* ---------- API 格式适配（对应 ai._anthropic_* / _google_*） ---------- */
  function buildAnthropicBody(messages, tools, model, maxTokens) {
    const systemParts = [], out = [];
    for (const m of messages) {
      const role = m.role;
      if (role === "system") {
        if (m.content) systemParts.push(String(m.content));
      } else if (role === "user") {
        out.push({ role: "user", content: String(m.content || "") });
      } else if (role === "assistant") {
        const blocks = [];
        if (m.content) blocks.push({ type: "text", text: String(m.content) });
        for (const tc of (m.tool_calls || [])) {
          const fn = tc.function || {};
          let args = {};
          try { args = JSON.parse(fn.arguments || "{}"); } catch (_) { args = {}; }
          if (!args || typeof args !== "object" || Array.isArray(args)) args = {};
          blocks.push({ type: "tool_use", id: tc.id || `toolu_${blocks.length}`,
                        name: fn.name || "", input: args });
        }
        if (!blocks.length) blocks.push({ type: "text", text: " " });
        out.push({ role: "assistant", content: blocks });
      } else if (role === "tool") {
        const block = { type: "tool_result", tool_use_id: m.tool_call_id || "",
                        content: String(m.content || "") };
        const last = out[out.length - 1];
        if (last && last.role === "user" && Array.isArray(last.content)) last.content.push(block);
        else out.push({ role: "user", content: [block] });
      }
    }
    const body = { model, max_tokens: maxTokens || 4096, messages: out, temperature: 0.4 };
    if (systemParts.length) body.system = systemParts.join("\n\n");
    if (tools && tools.length) {
      body.tools = tools.map((t) => {
        const fn = t.function || t;
        return { name: fn.name || "", description: fn.description || "",
                 input_schema: fn.parameters || { type: "object", properties: {} } };
      });
    }
    return body;
  }

  function parseAnthropic(data) {
    const content = data && Array.isArray(data.content) ? data.content : null;
    if (!content) throw aiErr("AI 返回格式异常，请稍后再试", "bad_response");
    const texts = [], toolCalls = [];
    content.forEach((block, i) => {
      if (!block || typeof block !== "object") return;
      if (block.type === "text") texts.push(String(block.text || ""));
      else if (block.type === "tool_use") {
        toolCalls.push({ id: block.id || `toolu_${i}`, type: "function",
          function: { name: block.name || "", arguments: JSON.stringify(block.input || {}) } });
      }
    });
    const msg = { role: "assistant", content: texts.join("") };
    if (toolCalls.length) msg.tool_calls = toolCalls;
    if (!texts.length && !toolCalls.length) throw aiErr("AI 返回格式异常，请稍后再试", "bad_response");
    return msg;
  }

  function buildGoogleBody(messages, tools, maxTokens) {
    const systemParts = [], contents = [], idToName = {};
    const push = (role, parts) => {
      if (!parts.length) return;
      const last = contents[contents.length - 1];
      if (last && last.role === role) last.parts.push(...parts);
      else contents.push({ role, parts: parts.slice() });
    };
    for (const m of messages) {
      const role = m.role;
      if (role === "system") {
        if (m.content) systemParts.push(String(m.content));
      } else if (role === "user") {
        push("user", [{ text: String(m.content || "") }]);
      } else if (role === "assistant") {
        const parts = [];
        if (m.content) parts.push({ text: String(m.content) });
        for (const tc of (m.tool_calls || [])) {
          const fn = tc.function || {};
          let args = {};
          try { args = JSON.parse(fn.arguments || "{}"); } catch (_) { args = {}; }
          if (!args || typeof args !== "object" || Array.isArray(args)) args = {};
          if (tc.id) idToName[tc.id] = fn.name || "";
          parts.push({ functionCall: { name: fn.name || "", args } });
        }
        push("model", parts);
      } else if (role === "tool") {
        const name = idToName[m.tool_call_id || ""] || "";
        const raw = String(m.content || "");
        let resp;
        try {
          const parsed = JSON.parse(raw);
          resp = (parsed && typeof parsed === "object" && !Array.isArray(parsed)) ? parsed : { result: parsed };
        } catch (_) { resp = { result: raw }; }
        push("user", [{ functionResponse: { name, response: resp } }]);
      }
    }
    const body = { contents: contents.length ? contents : [{ role: "user", parts: [{ text: "" }] }] };
    if (systemParts.length) body.systemInstruction = { parts: [{ text: systemParts.join("\n\n") }] };
    if (tools && tools.length) {
      body.tools = [{ functionDeclarations: tools.map((t) => {
        const fn = t.function || t;
        return { name: fn.name || "", description: fn.description || "",
                 parameters: fn.parameters || { type: "object", properties: {} } };
      }) }];
    }
    const gen = { temperature: 0.4 };
    if (maxTokens) gen.maxOutputTokens = maxTokens;
    body.generationConfig = gen;
    return body;
  }

  function parseGoogle(data) {
    const parts = (data && data.candidates && data.candidates[0] &&
      data.candidates[0].content && data.candidates[0].content.parts) || [];
    const texts = [], toolCalls = [];
    parts.forEach((part, i) => {
      if (!part || typeof part !== "object") return;
      if (part.text) texts.push(String(part.text));
      if (part.functionCall && typeof part.functionCall === "object") {
        const fc = part.functionCall;
        toolCalls.push({ id: `call_${i}_${Date.now() % 100000}`, type: "function",
          function: { name: fc.name || "", arguments: JSON.stringify(fc.args || {}) } });
      }
    });
    const msg = { role: "assistant", content: texts.join("") };
    if (toolCalls.length) msg.tool_calls = toolCalls;
    if (!texts.length && !toolCalls.length) throw aiErr("AI 返回格式异常，请稍后再试", "bad_response");
    return msg;
  }

  /* ---------- 模型接口调用（对应 ai._call） ---------- */
  async function callGLM(messages, tools = null, timeoutMs = 60000) {
    const cfg = getConfig();
    const key = cfg.key, name = cfg.name, fmt = cfg.format;
    if (cfg.needs_key && !key) throw aiErr(`未设置 API Key，请在 ⚙ 设置里填写（${name}）`, "no_key");
    if (!cfg.model) throw aiErr("请先在 ⚙ 设置里填写模型名称", "config_error");
    const url = resolveEndpoint(cfg);
    const headers = { "Content-Type": "application/json" };
    let body;
    if (fmt === "anthropic") {
      body = buildAnthropicBody(messages, tools, cfg.model, null);
      headers["anthropic-version"] = "2023-06-01";
      if (key) headers["x-api-key"] = key;
    } else if (fmt === "google") {
      body = buildGoogleBody(messages, tools, null);
      if (key) headers["x-goog-api-key"] = key;
    } else {
      body = { model: cfg.model, messages, temperature: 0.4 };
      if (tools) body.tools = tools;
      if (key) headers.Authorization = `Bearer ${key}`;
    }

    // APK 里走原生 HttpURLConnection（异步桥）：WebView 的 fetch 直连智谱等网关会被 CORS 预检拦截
    // （OPTIONS 响应不带 Access-Control-Allow-*），报"连不上 AI 服务"；原生请求无 CORS 限制。
    const nativeBridge = (typeof AndroidBridge !== "undefined" && AndroidBridge
      && typeof AndroidBridge.httpPostAsync === "function") ? AndroidBridge : null;
    let resp = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (nativeBridge) {
        const raw = await nativePostAsync(nativeBridge, url, headers, body);
        let parsed = null;
        try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
        if (!parsed || parsed.error) {
          throw aiErr("连不上 AI 服务，请检查网络后重试", "network");
        }
        const st = Number(parsed.status) || 0;
        const textBody = String(parsed.body || "");
        resp = {
          ok: st >= 200 && st < 300,
          status: st,
          json: async () => { try { return JSON.parse(textBody); } catch (_) { return null; } },
        };
      } else {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
          resp = await fetch(url, {
            method: "POST", headers, body: JSON.stringify(body), signal: ctrl.signal,
          });
        } catch (e) {
          clearTimeout(timer);
          // 网络层失败（含超时中断/CORS 被拦），与 Python URLError 同文案
          throw aiErr("连不上 AI 服务，请检查网络后重试", "network");
        }
        clearTimeout(timer);
      }
      if (resp.ok) break;
      if (resp.status === 429 && attempt < 2) { await sleep(5000); continue; }
      let detail = "", errCode = "";
      try {
        const err = await resp.json();
        const eo = err && err.error;
        if (eo && typeof eo === "object") {
          errCode = String(eo.code || eo.type || eo.status || "");
          detail = String(eo.message || "");
        } else if (eo) detail = String(eo);
        else if (err && typeof err === "object") {
          errCode = String(err.code || ""); detail = String(err.message || "");
        }
      } catch (_) { /* 保留空 detail */ }
      detail = detail.split(key).join("***").slice(0, 150);
      const low = detail.toLowerCase();
      if (resp.status === 429) {
        throw aiErr(`AI 接口限流（429）：${detail || "请稍后再试"}。可稍后再试，或在设置里换一个模型`, "rate_limited");
      }
      if (resp.status === 401 || resp.status === 403
          || ["1000", "1003", "1005", "invalid_api_key", "authentication_error"].includes(errCode)
          || low.includes("api key not valid") || low.includes("api_key_invalid") || low.includes("incorrect api key")) {
        const extra = detail && !detail.includes("身份验证失败") ? "：" + detail : "";
        throw aiErr(
          `API Key 被 ${name} 拒绝（身份验证失败${extra}）。这个 Key 可能已失效、` +
          "被重置或没有权限；请到服务商控制台重新复制 Key，在 ⚙ 设置里重新保存", "key_invalid");
      }
      if (resp.status === 402 || ["1113", "insufficient_quota"].includes(errCode)) {
        throw aiErr(`${name} 账户余额不足或额度用尽：${detail || "请到服务商控制台充值"}`, "balance");
      }
      throw aiErr(`AI 接口返回 ${resp.status}：${detail || "请稍后再试"}`, "api_error");
    }
    let data = null;
    try { data = await resp.json(); } catch (_) { data = null; }
    if (fmt === "anthropic") return parseAnthropic(data);
    if (fmt === "google") return parseGoogle(data);
    const msg = data && data.choices && data.choices[0] && data.choices[0].message;
    if (!msg) throw aiErr("AI 返回格式异常，请稍后再试", "bad_response");
    return msg;
  }

  // 对应 ai.test_key：最小请求验证 Key，并把结论记进本地设置
  async function ping() {
    try {
      const msg = await callGLM([{ role: "user", content: "ping" }]);
      if (LocalStore.recordKeyCheck) await LocalStore.recordKeyCheck("ok");
      return msg;
    } catch (e) {
      if (e.code === "key_invalid" || e.code === "no_key") {
        if (LocalStore.recordKeyCheck) await LocalStore.recordKeyCheck("invalid");
      }
      throw e;
    }
  }

  /* ---------- 9 个工具定义（同 ai.TOOLS） ---------- */
  const TOOLS = [
    { type: "function", function: {
      name: "list_events", description: "查询日程列表，可按日期范围和关键词过滤",
      parameters: { type: "object", properties: {
        date_from: { type: "string", description: "起始日期 YYYY-MM-DD" },
        date_to: { type: "string", description: "结束日期 YYYY-MM-DD" },
        keyword: { type: "string", description: "标题关键词" } } } } },
    { type: "function", function: {
      name: "add_event", description: "添加一条日程",
      parameters: { type: "object", properties: {
        title: { type: "string" }, date: { type: "string" }, time: { type: "string" },
        remind_minutes: { type: "number" }, notes: { type: "string" } },
        required: ["title", "date", "time"] } } },
    { type: "function", function: {
      name: "update_event", description: "修改一条日程的内容（不改 id）",
      parameters: { type: "object", properties: {
        event_id: { type: "string" }, title: { type: "string" }, date: { type: "string" },
        time: { type: "string" },
        remind_minutes: { type: "number" }, notes: { type: "string" } },
        required: ["event_id"] } } },
    { type: "function", function: {
      name: "mark_event_done", description: "把日程标记为已完成/未完成",
      parameters: { type: "object", properties: {
        event_id: { type: "string" }, done: { type: "boolean" } },
        required: ["event_id", "done"] } } },
    { type: "function", function: {
      name: "delete_event", description: "删除一条日程",
      parameters: { type: "object", properties: { event_id: { type: "string" } },
        required: ["event_id"] } } },
    { type: "function", function: {
      name: "list_memos", description: "查询所有备忘录（标题、主文本、日期）",
      parameters: { type: "object", properties: {} } } },
    { type: "function", function: {
      name: "add_memo", description: "新建一条备忘录（标题 + 一段主文本）",
      parameters: { type: "object", properties: {
        title: { type: "string", description: "备忘录标题" },
        text: { type: "string", description: "备忘录主文本（可多行）" } },
        required: ["title"] } } },
    { type: "function", function: {
      name: "update_memo", description: "修改一条备忘录的标题或主文本",
      parameters: { type: "object", properties: {
        memo_title: { type: "string", description: "备忘录原标题（和 id 二选一，推荐用标题）" },
        memo_id: { type: "string" },
        title: { type: "string", description: "新的标题" },
        text: { type: "string", description: "新的主文本（可多行）" } } } } },
    { type: "function", function: {
      name: "delete_memo", description: "删除一条备忘录（删除前先和用户确认，或用户已明确要求删除）",
      parameters: { type: "object", properties: {
        memo_title: { type: "string", description: "备忘录标题（和 id 二选一，推荐用标题）" },
        memo_id: { type: "string" } } } } },
  ];

  /* ---------- 工具执行器（同 ai._exec_tool / _exec_memo_tool） ---------- */
  function findMemo(memos, args) {
    const mid = args.memo_id, title = (args.memo_title || "").trim();
    if (mid) {
      const exact = memos.find((x) => x.id === mid);
      if (exact) return exact;
    }
    if (title) {
      const exact = memos.find((x) => x.title === title);
      if (exact) return exact;
      const contains = memos.filter((x) => x.title.includes(title));
      if (contains.length === 1) return contains[0];  // 多个/0 个命中都不动，防误删
    }
    return null;
  }

  function execMemoTool(name, args, actions) {
    const memos = LocalStore.getMemos();
    if (name === "update_memo") {
      const memo = findMemo(memos, args);
      if (!memo) return { ok: false, errors: ["备忘记录不存在"] };
      const payload = {};
      if ("title" in args) payload.title = args.title;
      if ("text" in args) payload.text = args.text;
      const updated = LocalStore.updateMemo(memo.id, payload);
      if (!updated) return { ok: false, errors: ["备忘记录不存在"] };
      actions.push(`修改备忘录「${updated.title}」`);
      return { ok: true, memo: { id: updated.id, title: updated.title, text: updated.text, updated_at: updated.updated_at } };
    }
    if (name === "delete_memo") {
      const memo = findMemo(memos, args);
      if (!memo) return { ok: false, errors: ["备忘记录不存在"] };
      LocalStore.deleteMemo(memo.id);
      actions.push(`删除备忘录「${memo.title}」`);
      return { ok: true };
    }
    return { ok: false, errors: [`未知工具 ${name}`] };
  }

  function execTool(name, args, actions) {
    try {
      if (name === "list_events") {
        const dfrom = args.date_from, dto = args.date_to, kw = args.keyword;
        const out = LocalStore.getEvents()
          .filter((e) => (!dfrom || e.date >= dfrom) && (!dto || e.date <= dto) && (!kw || e.title.includes(kw)))
          .map((e) => ({ id: e.id, title: e.title, date: e.date, time: e.time,
                         done: e.done || false }));
        return { count: out.length, events: out.slice(0, 50) };
      }
      if (name === "add_event") {
        const { cleaned, errors } = LocalStore.validateEvent({
          title: args.title, date: args.date, time: args.time,
          remind_minutes: args.remind_minutes === undefined ? 15 : args.remind_minutes,
          notes: args.notes || "",
        });
        if (errors.length) return { ok: false, errors };
        const ev = LocalStore.addEvent(cleaned);
        actions.push(`新增日程「${ev.title}」${ev.date} ${ev.time}`);
        return { ok: true, event: { id: ev.id, title: ev.title, date: ev.date, time: ev.time } };
      }
      if (name === "update_event") {
        const payload = {};
        for (const k of ["title", "date", "time", "remind_minutes", "notes"]) {
          if (k in args) payload[k] = args[k];
        }
        const { cleaned, errors } = LocalStore.validateEvent(payload, true);
        if (errors.length) return { ok: false, errors };
        const ev = LocalStore.updateEvent(args.event_id, cleaned);
        if (!ev) return { ok: false, errors: ["日程不存在"] };
        actions.push(`修改日程「${ev.title}」`);
        return { ok: true, event: { id: ev.id, title: ev.title, date: ev.date, time: ev.time } };
      }
      if (name === "mark_event_done") {
        const ev = LocalStore.updateEvent(args.event_id, { done: Boolean(args.done) });
        if (!ev) return { ok: false, errors: ["日程不存在"] };
        actions.push(`日程「${ev.title}」标记为${args.done ? "已完成" : "未完成"}`);
        return { ok: true };
      }
      if (name === "delete_event") {
        const ev = LocalStore.getEvents().find((x) => x.id === args.event_id);
        if (!ev || !LocalStore.deleteEvent(args.event_id)) return { ok: false, errors: ["日程不存在"] };
        actions.push(`删除日程「${ev.title}」`);
        return { ok: true };
      }
      if (name === "list_memos") {
        const out = LocalStore.getMemos().map((m) => ({
          id: m.id, title: m.title, text: m.text || "", updated_at: m.updated_at || "",
        }));
        return { count: out.length, memos: out };
      }
      if (name === "add_memo") {
        const { cleaned, errors } = LocalStore.validateMemo({ title: args.title, text: args.text || "" });
        if (errors.length) return { ok: false, errors };
        const memo = LocalStore.addMemo(cleaned);
        actions.push(`新建备忘录「${memo.title}」`);
        return { ok: true, memo: { id: memo.id, title: memo.title, text: memo.text, updated_at: memo.updated_at } };
      }
      if (["update_memo", "delete_memo"].includes(name)) {
        return execMemoTool(name, args, actions);
      }
      return { ok: false, errors: [`未知工具 ${name}`] };
    } catch (e) {  // 工具异常不能炸掉整个对话
      return { ok: false, errors: [`执行失败：${e && e.message ? e.message : e}`] };
    }
  }

  /* ---------- 系统提示词与概况注入（同 ai._system_prompt / _assistant_overview） ---------- */
  function systemPrompt() {
    const now = new Date();
    const wd = "一二三四五六日"[(now.getDay() + 6) % 7];
    return (
      "你是「日程助手」内置的 AI 助手，帮用户管理日程和备忘录。\n" +
      `当前时间：${fmtDate(now)} ${pad2(now.getHours())}:${pad2(now.getMinutes())}（星期${wd}）。\n` +
      "规则：\n" +
      "- 解析「明天、下周三、月底」等相对时间时按当前日期计算，date 一律输出 YYYY-MM-DD。\n" +
      "- 用户没说时间默认 09:00；提醒默认提前 15 分钟，明确说不用提醒就传 0。\n" +
      "- 尽量在一条回复里发出多个工具调用（一次创建多个任务不要拆成多轮），未完成前不要下结论。\n" +
      "- 修改或删除前，先用查询工具找到确切 id 或标题，不要凭空猜。\n" +
      "- 删除备忘录这类破坏性操作，先向用户确认再执行。\n" +
      "- 当用户没有开启「读取备忘录」且没有明确提到备忘录时，不要主动查询或提及备忘录内容；" +
      "用户明确要求管理备忘录时仍可使用备忘录工具。\n" +
      "- 信息不足以确定日期或内容时，用一句话向用户提问，不要瞎猜。\n" +
      "- 在真正调用工具成功之前，绝不要告诉用户操作已完成；没有调用工具就如实说没有。\n" +
      "- 全程用简短中文；完成后用几句话确认你做了什么；工具报错就如实转告。"
    );
  }

  function assistantOverview(includeMemos = false) {
    const data = aggregate("month");
    const overview = {
      streak: data.streak,
      last_30_days: { total: data.cards.total, done: data.cards.done },
      upcoming_7_days: data.upcoming_7_days.slice(0, 8),
    };
    if (includeMemos) {
      overview.memos = LocalStore.getMemos().map((m) => ({
        id: m.id, title: m.title, text: m.text || "", updated_at: m.updated_at || "",
      }));
    }
    return overview;
  }

  /* ---------- 对话式助手（对应 ai.chat） ---------- */
  async function chat(history, includeMemos = false) {
    includeMemos = Boolean(includeMemos);
    const system = systemPrompt() +
      "\n用户当前的日程概况（回答「我有什么安排/哪个最急」等问题时以此为准）：\n" +
      JSON.stringify(assistantOverview(includeMemos));
    const messages = [{ role: "system", content: system }];
    for (const m of (history || []).slice(-HISTORY_LIMIT)) {
      if ((m.role === "user" || m.role === "assistant") && m.content) {
        messages.push({ role: m.role, content: String(m.content).slice(0, 4000) });
      }
    }
    const actions = [];
    let nudgeUsed = 0;
    let staleReads = 0;
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const msg = await callGLM(messages, TOOLS);
      const toolCalls = msg.tool_calls;
      if (!toolCalls || !toolCalls.length) {
        const reply = msg.content || "（无回复）";
        // 防幻觉：模型声称完成了操作却没调用任何工具时，打回去重做一次
        if (!actions.length && nudgeUsed < 1 && SUCCESS_CLAIM_RE.test(reply)) {
          nudgeUsed += 1;
          messages.push({ role: "assistant", content: reply });
          messages.push({ role: "user", content:
            "（系统提醒：你刚才声称已完成操作，但实际上没有调用任何工具，" +
            "用户的数据并没有变化。请现在真正调用工具完成；" +
            "如果确实不需要任何操作，请如实重新回复。）" });
          continue;
        }
        return { ok: true, reply, actions };
      }
      // glm-4.7-flash 对 content 为空字符串的 tool_calls 消息报 400，空 content 必须省略字段
      const assistantMsg = { role: "assistant", tool_calls: toolCalls };
      if (msg.content) assistantMsg.content = msg.content;
      messages.push(assistantMsg);
      for (const tc of toolCalls) {
        const fn = tc.function || {};
        let args = {};
        try { args = JSON.parse(fn.arguments || "{}"); } catch (_) { args = {}; }
        const result = execTool(fn.name || "", args, actions);
        let content = JSON.stringify(result);
        // 弱模型容易陷入"反复查询、从不动手"的循环：连续查询无动作时在结果里催它执行
        if (QUERY_TOOLS.includes(fn.name) && !actions.length) staleReads += 1;
        else staleReads = 0;
        if (staleReads >= 2 && QUERY_TOOLS.includes(fn.name)) {
          content = ("（系统提醒：你已经连续多次查询，数据不会因查询而改变。" +
                     "请现在直接调用删除/修改/添加类工具执行操作，不要再查询。）" + content);
        }
        messages.push({ role: "tool", tool_call_id: tc.id || "", content: content.slice(0, 1500) });
      }
    }
    return { ok: true, reply: `这次的改动比较多（已完成 ${actions.length} 项），先到这里，你可以继续吩咐。`, actions };
  }

  /* ---------- 统计分析（对应 ai._aggregate / analyze / analyze_chat） ---------- */
  const SCOPES = ["week", "month"];
  const analysisCache = { data: null, ts: 0, scope: null, includeMemos: null };

  const isoDate = (s) => {
    if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const [y, m, dd] = s.split("-").map(Number);
    const dt = new Date(y, m - 1, dd);
    return isNaN(dt.getTime()) ? null : dt;
  };
  const diffDays = (a, b) => Math.round((a - b) / 86400000);

  function aggregate(scope = "month", includeHeatmap = false, includeMemos = false) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayIso = fmtDate(today);
    const events = LocalStore.getEvents();
    const doneDays = new Set(events.filter((e) => e.done).map((e) => e.date));

    // 连续完成天数：从今天（今天没完成就从昨天）往前数
    let streak = 0;
    const d = new Date(today);
    if (!doneDays.has(fmtDate(d))) d.setDate(d.getDate() - 1);
    while (doneDays.has(fmtDate(d))) { streak += 1; d.setDate(d.getDate() - 1); }

    // 积压：过去的日程没完成（与 ai._aggregate 对齐）
    const overdueEvents = [];
    for (const e of events) {
      if (e.done) continue;
      const ed = isoDate(e.date);
      if (ed && ed < today) {
        overdueEvents.push({ id: e.id || "", title: e.title || "", date: e.date || "",
                             time: e.time || "", days_overdue: diffDays(today, ed) });
      }
    }
    overdueEvents.sort((a, b) => (b.days_overdue - a.days_overdue) || a.date.localeCompare(b.date));
    const overdueEventsTotal = overdueEvents.length;
    const backlog = { overdue_events: overdueEventsTotal, total: overdueEventsTotal };

    const dayStat = (day) => {
      const iso = fmtDate(day);
      const evs = events.filter((e) => e.date === iso);
      return { d: `${pad2(day.getMonth() + 1)}-${pad2(day.getDate())}`,
               dow: "一二三四五六日"[(day.getDay() + 6) % 7],
               total: evs.length, done: evs.filter((e) => e.done).length };
    };

    const upcoming = (days = 7) => {
      const b = new Date(today); b.setDate(b.getDate() + days);
      const bIso = fmtDate(b);
      return events
        .filter((e) => !e.done && todayIso <= e.date && e.date <= bIso)
        .sort((x, y) => x.date.localeCompare(y.date) || String(x.time).localeCompare(String(y.time)))
        .slice(0, 20)
        .map((e) => ({ title: e.title, date: e.date, time: e.time }));
    };

    const rateFields = (total, done, prevTotal, prevDone) => {
      const rate = total ? Math.round(done / total * 100) : 0;
      const prevRate = prevTotal ? Math.round(prevDone / prevTotal * 100) : null;
      return {
        cards: { total, done, pending: total - done, overdue: backlog.total },
        rate, prev_rate: prevRate,
        delta_pts: prevRate === null ? null : rate - prevRate,
      };
    };

    const out = { scope, generated_at: `${todayIso} ${pad2(today.getHours())}:${pad2(today.getMinutes())}`,
                  today: todayIso, streak, backlog,
                  overdue_events: overdueEvents.slice(0, 12),
                  upcoming_7_days: upcoming(7) };

    if (scope === "week") {
      const mon = new Date(today); mon.setDate(mon.getDate() - ((today.getDay() + 6) % 7));
      const days = [...Array(7)].map((_, i) => { const x = new Date(mon); x.setDate(x.getDate() + i); return dayStat(x); });
      const total = days.reduce((s, x) => s + x.total, 0);
      const done = days.reduce((s, x) => s + x.done, 0);
      const prevStart = new Date(mon); prevStart.setDate(prevStart.getDate() - 7);
      const prevEnd = new Date(mon); prevEnd.setDate(prevEnd.getDate() - 1);
      const prevStartIso = fmtDate(prevStart), prevEndIso = fmtDate(prevEnd);
      const prevEvs = events.filter((e) => prevStartIso <= e.date && e.date <= prevEndIso);
      const prevTotal = prevEvs.length;
      const prevDone = prevEvs.filter((e) => e.done).length;
      Object.assign(out, {
        ...rateFields(total, done, prevTotal, prevDone),
        days, prev_week_total: prevTotal, prev_week_done: prevDone,
      });
    } else {  // month
      const start30 = new Date(today); start30.setDate(start30.getDate() - 29);
      const start30Iso = fmtDate(start30);
      const inRange = events.filter((e) => start30Iso <= e.date && e.date <= todayIso);
      const total = inRange.length;
      const done = inRange.filter((e) => e.done).length;
      const pStart = new Date(start30); pStart.setDate(pStart.getDate() - 30);
      const pEnd = new Date(start30); pEnd.setDate(pEnd.getDate() - 1);
      const pStartIso = fmtDate(pStart), pEndIso = fmtDate(pEnd);
      const prevEvs = events.filter((e) => pStartIso <= e.date && e.date <= pEndIso);
      const prevTotal = prevEvs.length;
      const prevDone = prevEvs.filter((e) => e.done).length;
      const activeDays = new Set(inRange.filter((e) => e.done).map((e) => e.date)).size;
      const mon = new Date(today); mon.setDate(mon.getDate() - ((today.getDay() + 6) % 7));
      const weeks = [];
      for (const i of [3, 2, 1, 0]) {
        const ws = new Date(mon); ws.setDate(ws.getDate() - 7 * i);
        const we = new Date(ws); we.setDate(we.getDate() + 6);
        const wsIso = fmtDate(ws), weIso = fmtDate(we);
        const evs = events.filter((e) => wsIso <= e.date && e.date <= weIso);
        weeks.push({ label: `${ws.getMonth() + 1}/${ws.getDate()}~${we.getMonth() + 1}/${we.getDate()}`,
                     total: evs.length, done: evs.filter((e) => e.done).length });
      }
      Object.assign(out, {
        ...rateFields(total, done, prevTotal, prevDone),
        active_days: activeDays,
        weeks,
      });
    }

    if (includeMemos) {
      out.memos = LocalStore.getMemos().map((m) => ({
        title: m.title, text: m.text || "", updated_at: m.updated_at || "",
      }));
    }

    if (includeHeatmap) {
      const heatStart = new Date(today); heatStart.setDate(heatStart.getDate() - 90);
      const heatStartIso = fmtDate(heatStart);
      const heat = {};
      for (const e of events) {
        if (e.date < heatStartIso) continue;
        const cur = heat[e.date] || [0, 0];
        heat[e.date] = [cur[0] + 1, cur[1] + (e.done ? 1 : 0)];
      }
      out.heatmap = { start: heatStartIso,
                      days: Object.keys(heat).sort().map((k) => [k, heat[k][0], heat[k][1]]) };
    }
    return out;
  }

  const ANALYZE_SYSTEM =
    "你是「日程助手」应用的复盘分析引擎（类似个人每周/每月复盘）。" +
    "用户数据会以 JSON 给出，已由本地程序精确计算。只输出一个 JSON 对象（不要 markdown 代码块），格式：" +
    '{"summary": "一句话总体结论（40 字内）", ' +
    '"findings": ["关键发现1", "关键发现2", "关键发现3"], ' +
    '"suggestions": [{"title": "行动短标题", "detail": "具体怎么做"}]}\n' +
    "硬性要求：\n" +
    "1) findings 恰好 3 条。每条必须引用数据里的具体任务/备忘标题、日期或数字（数量、比例、天数），" +
    "禁止空泛套话（如“保持节奏”“继续努力”“合理规划时间”“注意劳逸结合”）。\n" +
    "2) suggestions 2-3 条。每条 title 不超过 12 字，detail 要具体可执行：" +
    "落到某个任务或某一天该做什么（例如把哪个逾期项改到哪天）。" +
    "如果数据里有 memos（用户选择读取了备忘录），可以结合其中的备忘录内容给建议；没有 memos 时不要编造备忘录内容。" +
    "优先处理积压（overdue_events）。\n" +
    "3) 所有判断必须基于给定数据；没有数据的方面直说数据不足，不要编造。\n" +
    "4) 语气客观、简短中文；不要用 emoji。";

  const SCOPE_FOCUS = {
    week: "本次分析对象是本周（周一至周日）：重点点评本周完成情况、与上周完成率对比（prev_rate/rate）、" +
          "当前积压（backlog 及具体逾期条目）对本周收尾的影响，给出本周内还能执行的具体调整。",
    month: "本次分析对象是最近 30 天：重点点评完成率较前 30 天的变化、活跃天数（active_days）、" +
           "近 4 周节奏（weeks）和积压情况，给出接下来一到两周可执行的调整。",
  };

  // 模型偶尔会包 ```json 代码块，剥掉再解析（同 ai._parse_json_block 的怪癖语义）
  function parseJsonBlock(text) {
    if (text.startsWith("```")) {
      text = text.replace(/^`+/, "").replace(/`+$/, "").replace(/^[json]+/, "").trim();
    }
    try {
      const obj = JSON.parse(text);
      return (obj && typeof obj === "object" && !Array.isArray(obj)) ? obj : null;
    } catch (_) { return null; }
  }

  function normalizeAnalysis(out, fallbackText) {
    if (!out || typeof out !== "object") {
      return { summary: fallbackText, findings: [], suggestions: [] };
    }
    const summary = String(out.summary || "").trim() || fallbackText;
    let rawF = out.findings;
    if (rawF === undefined || rawF === null) rawF = out.insights || [];
    if (typeof rawF === "string") rawF = [rawF];
    const findings = Array.isArray(rawF)
      ? rawF.map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, 4) : [];
    let rawS = out.suggestions || [];
    if (typeof rawS === "string") rawS = [rawS];
    const suggestions = [];
    if (Array.isArray(rawS)) {
      for (const item of rawS) {
        let title = "", detail = "";
        if (item && typeof item === "object") {
          title = String(item.title || "").trim();
          detail = String(item.detail || item.how || item.why || "").trim();
        } else {
          title = String(item || "").trim();
        }
        if (title || detail) suggestions.push({ title: title || "建议", detail });
      }
    }
    return { summary, findings, suggestions: suggestions.slice(0, 4) };
  }

  async function analyze(scope = "month", includeMemos = false) {
    if (!SCOPES.includes(scope)) scope = "month";
    const data = aggregate(scope, true, Boolean(includeMemos));
    const modelInput = { ...data };
    delete modelInput.heatmap;  // 纯画图数据不进模型提示词
    for (const k of ["overdue_events", "upcoming_7_days"]) {
      if (Array.isArray(modelInput[k])) modelInput[k] = modelInput[k].slice(0, 10);
    }
    const messages = [
      { role: "system", content: ANALYZE_SYSTEM + SCOPE_FOCUS[scope] },
      { role: "user", content: "我的日程数据（JSON）：\n" + JSON.stringify(modelInput) },
    ];
    const msg = await callGLM(messages);
    const text = (msg.content || "").trim();
    const out = normalizeAnalysis(parseJsonBlock(text), text);
    out.data = data;
    out.scope = scope;
    return { ok: true, ...out };
  }

  async function analyzeChat(question, history, scope = "month", includeMemos = false) {
    if (!SCOPES.includes(scope)) scope = "month";
    includeMemos = Boolean(includeMemos);
    const now = Date.now() / 1000;
    if (!analysisCache.data || analysisCache.scope !== scope ||
        analysisCache.includeMemos !== includeMemos || now - analysisCache.ts > CACHE_TTL) {
      analysisCache.data = aggregate(scope, false, includeMemos);
      analysisCache.ts = now;
      analysisCache.scope = scope;
      analysisCache.includeMemos = includeMemos;
    }
    const data = analysisCache.data;
    const messages = [
      { role: "system",
        content: "你是「日程助手」的 AI 分析师。" + (SCOPE_FOCUS[scope] || "") +
                 "下面是用户的日程数据 JSON，基于它用简短中文回答用户问题；" +
                 "数据里没有的就直说没有，不要编造备忘录内容。" + JSON.stringify(data) },
    ];
    for (const m of (history || []).slice(-6)) {
      if ((m.role === "user" || m.role === "assistant") && m.content) {
        messages.push({ role: m.role, content: String(m.content).slice(0, 2000) });
      }
    }
    messages.push({ role: "user", content: String(question).slice(0, 2000) });
    const msg = await callGLM(messages);
    return { ok: true, reply: msg.content || "（无回复）" };
  }

  return { PROVIDERS, AI_FORMATS, getConfig, keyReady, ping, chat, analyze, analyzeChat };
})();
