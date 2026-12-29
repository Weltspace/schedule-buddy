/* API 门面：所有前端数据请求的统一入口。
 *
 * 两种运行形态（init() 时自动探测，可用 URL 参数 ?mode=local / ?mode=http 强制）：
 * - http  电脑版：Flask 提供 API（原行为不变）
 * - local 安卓 APK 离线模式：WebView 本地加载前端，没有后端——
 *         数据走 LocalStore（IndexedDB），AI 走 LocalAI（原生桥/浏览器直连）
 *
 * LocalAPI 的返回结构与 Flask 端点逐一对齐，前端不感知差异。
 */
const API = (() => {
  "use strict";

  let mode = "http";
  const impl = () => (mode === "local" ? LocalAPI : HttpAPI);

  /* ---------- 模式探测 ---------- */
  async function init() {
    const forced = new URLSearchParams(location.search).get("mode");
    if (forced === "local" || forced === "http") {
      mode = forced;
    } else {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 2500);
        const r = await fetch("/api/settings", { signal: ctrl.signal });
        clearTimeout(timer);
        mode = r.ok ? "http" : "local";
      } catch (_) {
        mode = "local";
      }
    }
    if (mode === "local") await LocalStore.init();
    document.body.classList.toggle("local-mode", mode === "local");
    return mode;
  }

  /* ---------- 带超时的 JSON 请求 ---------- */
  async function fetchJSON(url, opts = {}, timeoutMs = 30000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...opts, signal: ctrl.signal });
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  /* ---------- HTTP 适配器（Flask 端点） ---------- */
  const H = { "Content-Type": "application/json" };
  const HttpAPI = {
    loadEvents: () => fetchJSON("/api/events"),
    addEvent: (payload) => fetchJSON("/api/events", { method: "POST", headers: H, body: JSON.stringify(payload) }),
    updateEvent: (id, payload) => fetchJSON(`/api/events/${id}`, { method: "PUT", headers: H, body: JSON.stringify(payload) }),
    deleteEvent: (id) => fetchJSON(`/api/events/${id}`, { method: "DELETE" }),

    pollReminders: () => fetchJSON("/api/reminders/poll", { method: "POST" }),

    getSettings: () => fetchJSON("/api/settings"),
    updateSettings: (payload) => fetchJSON("/api/settings", { method: "PUT", headers: H, body: JSON.stringify(payload) }),

    getMemos: () => fetchJSON("/api/memos"),
    addMemo: (payload) => fetchJSON("/api/memos", { method: "POST", headers: H, body: JSON.stringify(payload) }),
    updateMemo: (id, payload) => fetchJSON(`/api/memos/${id}`, { method: "PUT", headers: H, body: JSON.stringify(payload) }),
    deleteMemo: (id) => fetchJSON(`/api/memos/${id}`, { method: "DELETE" }),
    reorderMemos: (order) => fetchJSON("/api/memos/reorder", { method: "PUT", headers: H, body: JSON.stringify({ order }) }),

    // 背景图 / 图标：URL 直接引用（带缓存戳），上传走 FormData
    getBackgroundURL: async () => `/api/background?v=${Date.now()}`,
    uploadBackground: async (file) => {
      const fd = new FormData();
      fd.append("file", file);
      return fetchJSON("/api/background", { method: "POST", body: fd }, 60000);
    },
    deleteBackground: () => fetchJSON("/api/background", { method: "DELETE" }),
    getIconPreviewURL: async () => `/api/icon/preview?v=${Date.now()}`,
    uploadIcon: async (file) => {
      const fd = new FormData();
      fd.append("file", file);
      return fetchJSON("/api/icon", { method: "POST", body: fd }, 60000);
    },
    deleteIcon: () => fetchJSON("/api/icon", { method: "DELETE" }),

    aiStatus: () => fetchJSON("/api/ai/status"),
    aiTest: () => fetchJSON("/api/ai/test", { method: "POST", headers: H }, 45000),
    aiChat: (messages, includeMemos, timeoutMs) => fetchJSON("/api/ai/chat", { method: "POST", headers: H, body: JSON.stringify({ messages, include_memos: !!includeMemos }) }, timeoutMs),
    aiAnalyze: (scope, includeMemos, timeoutMs) => fetchJSON("/api/ai/analyze", { method: "POST", headers: H, body: JSON.stringify({ scope, include_memos: !!includeMemos }) }, timeoutMs),
    aiAnalyzeChat: (payload, timeoutMs) => fetchJSON("/api/ai/analyze/chat", { method: "POST", headers: H, body: JSON.stringify(payload) }, timeoutMs),

    heartbeat: () => { fetch("/api/heartbeat", { method: "POST" }).catch(() => {}); },

    syncExport: () => fetchJSON("/api/sync/export"),
    syncImport: (pkg) => fetchJSON("/api/sync/import", { method: "POST", headers: H, body: JSON.stringify(pkg) }),
    qrSyncStart: (ip) => fetchJSON("/api/sync/qr/start", { method: "POST", headers: H, body: JSON.stringify(ip ? { ip } : {}) }, 15000),
    qrSyncStatus: () => fetchJSON("/api/sync/qr/status"),
    qrSyncStop: () => fetchJSON("/api/sync/qr/stop", { method: "POST", headers: H }),
  };

  /* ---------- 本地模式的脱敏视图（与 storage.public_settings / ai.key_info 对齐） ---------- */
  const maskKey = (k) => !k ? "" : k.length <= 8 ? "•".repeat(k.length) : k.slice(0, 4) + "…" + k.slice(-4);
  const keyFormatOk = (cfg) => !cfg.key || cfg.id !== "zhipu" || cfg.format !== "chat"
    || /^[0-9A-Fa-f]{32}\.[0-9A-Za-z]{16}$/.test(cfg.key);

  function localAiState() {
    const s = LocalStore.getSettings();
    const cfg = LocalAI.getConfig();
    const profiles = LocalStore.getAiProfiles(s);
    const brief = {};
    for (const pid of Object.keys(profiles)) {
      const p = profiles[pid];
      brief[pid] = {
        has_key: !!p.api_key, key_hint: maskKey(p.api_key),
        model: p.model || "", base_url: p.base_url || "",
        format: p.format || "chat",
      };
    }
    return { s, cfg, brief, keyHint: maskKey(cfg.key), formatOk: keyFormatOk(cfg) };
  }

  /* ---------- 本地适配器（IndexedDB + 直连 AI 接口） ---------- */
  const LocalAPI = {
    loadEvents: async () => ({ events: LocalStore.getEvents() }),
    addEvent: async (payload) => {
      const { cleaned, errors } = LocalStore.validateEvent(payload);
      if (errors.length) return { ok: false, errors };
      return { ok: true, event: LocalStore.addEvent(cleaned) };
    },
    updateEvent: async (id, payload) => {
      const { cleaned, errors } = LocalStore.validateEvent(payload, true);
      if (errors.length) return { ok: false, errors };
      const ev = LocalStore.updateEvent(id, cleaned);
      return ev ? { ok: true, event: ev } : { ok: false, errors: ["日程不存在"] };
    },
    deleteEvent: (id) => LocalStore.deleteEvent(id)
      ? Promise.resolve({ ok: true })
      : Promise.resolve({ ok: false, errors: ["日程不存在"] }),

    pollReminders: () => Promise.resolve({
      reminders: LocalStore.popDueReminders().map(({ ev, remindAt }) => ({
        id: ev.id, title: ev.title, time: ev.time, date: ev.date,
        remind_at: remindAt,
      })),
    }),

    getSettings: () => {
      const { s: raw, cfg, brief, keyHint, formatOk } = localAiState();
      const s = { ...raw, ai_profiles_brief: brief, ai_key_set: !!cfg.key,
                  ai_key_hint: keyHint, ai_key_format_ok: formatOk };
      delete s.ai_api_key;  // 与电脑版一致：key 不回传前端
      delete s.ai_profiles;
      return Promise.resolve(s);
    },
    updateSettings: (payload) => LocalStore.updateSettings(payload).then(() => ({ ok: true })),

    getMemos: () => Promise.resolve({ memos: LocalStore.getMemos() }),
    addMemo: async (payload) => {
      const { cleaned, errors } = LocalStore.validateMemo(payload);
      if (errors.length) return { ok: false, errors };
      return { ok: true, memo: LocalStore.addMemo(cleaned) };
    },
    updateMemo: async (id, payload) => {
      const { cleaned, errors } = LocalStore.validateMemo(payload, true);
      if (errors.length) return { ok: false, errors };
      const memo = LocalStore.updateMemo(id, cleaned);
      return memo ? { ok: true, memo } : { ok: false, errors: ["备忘录不存在"] };
    },
    deleteMemo: (id) => LocalStore.deleteMemo(id)
      ? Promise.resolve({ ok: true })
      : Promise.resolve({ ok: false, errors: ["备忘录不存在"] }),
    reorderMemos: (order) => { LocalStore.reorderMemos(order); return Promise.resolve({ ok: true }); },

    // 背景图存 IndexedDB，用 objectURL 引用；图标设置在手机上无意义，返回未支持
    _bgURL: "",
    getBackgroundURL: async function () {
      const blob = await LocalStore.getBackground();
      if (!blob) return "";
      if (this._bgURL) URL.revokeObjectURL(this._bgURL);
      this._bgURL = URL.createObjectURL(blob);
      return this._bgURL;
    },
    uploadBackground: async (file) => {
      if (!file.type.startsWith("image/")) return { ok: false, errors: ["请上传图片文件（png/jpg 等）"] };
      await LocalStore.setBackground(file);
      // 与电脑版对齐：把 settings.background 置位，否则重启后前端以为没有背景图（踩过）
      await LocalStore.updateSettings({ background: "1" });
      return { ok: true };
    },
    deleteBackground: async () => {
      await LocalStore.deleteBackground();
      await LocalStore.updateSettings({ background: "" });
      return { ok: true };
    },
    getIconPreviewURL: () => Promise.resolve(""),
    uploadIcon: () => Promise.resolve({ ok: false, errors: ["手机版不支持更换图标"] }),
    deleteIcon: () => Promise.resolve({ ok: true, restored: false }),

    aiStatus: () => {
      const { s, cfg, brief, keyHint, formatOk } = localAiState();
      return Promise.resolve({
        ok: true, ready: LocalAI.keyReady(), has_key: !!cfg.key, needs_key: cfg.needs_key,
        key_hint: keyHint, key_format_ok: formatOk,
        key_status: s.ai_key_status || "", key_checked_at: s.ai_key_checked_at || "",
        provider: cfg.id, provider_name: cfg.name,
        api_format: cfg.format, api_formats: LocalAI.AI_FORMATS,
        base_url: cfg.base_url_override, default_base_url: cfg.default_base_url,
        effective_base_url: cfg.effective_base_url, api_url: "",
        model: cfg.model, models: cfg.models,
        providers: LocalAI.PROVIDERS.map((p) => ({
          id: p.id, name: p.name, base_url: p.base_url, format: p.format || "chat",
          key_url: p.key_url || "", models: p.models || [],
          default_model: p.default_model || "", needs_key: p.needs_key !== false,
        })),
        profiles_brief: brief,
      });
    },
    // 与 HTTP 版对齐：LocalAI 抛出的异常统一转成 {ok:false,error,code}，前端才分得清 401/网络
    aiTest: async () => {
      const c = LocalAI.getConfig();
      try {
        await LocalAI.ping();
        return { ok: true, code: "ok", message: `Key 有效，模型 ${c.model} 可用（${c.name}）` };
      } catch (e) {
        const code = (e && e.code) || "error";
        if (code === "rate_limited") {
          // 429 说明身份验证已通过（与 ai.test_key 一致）
          await LocalStore.recordKeyCheck("ok");
          return { ok: true, code: "rate_limited",
                   message: `Key 有效（已通过身份验证），但模型 ${c.model} 当前正被限流，稍后再用即可` };
        }
        return { ok: false, code, error: (e && e.message) || String(e) };
      }
    },
    aiChat: async (messages, includeMemos) => {
      try {
        return await LocalAI.chat(messages, !!includeMemos);
      } catch (e) {
        return { ok: false, error: (e && e.message) || String(e), code: (e && e.code) || "error" };
      }
    },
    aiAnalyze: async (scope, includeMemos) => {
      try {
        return await LocalAI.analyze(scope, !!includeMemos);
      } catch (e) {
        return { ok: false, error: (e && e.message) || String(e), code: (e && e.code) || "error" };
      }
    },
    aiAnalyzeChat: async (payload) => {
      try {
        return await LocalAI.analyzeChat(payload.question, payload.history, payload.scope, !!payload.include_memos);
      } catch (e) {
        return { ok: false, error: (e && e.message) || String(e), code: (e && e.code) || "error" };
      }
    },

    heartbeat: () => {},

    syncExport: () => LocalStore.exportPackage(),
    syncImport: async (pkg) => {
      const { result, errors } = await LocalStore.importPackage(pkg);
      return errors.length ? { ok: false, errors } : { ok: true, ...result };
    },
    // 扫码同步的临时局域网服务只在电脑版存在；手机端只用直接 fetch 与电脑通信
    qrSyncStart: () => Promise.resolve({ ok: false, errors: ["仅电脑版支持生成二维码"] }),
    qrSyncStatus: () => Promise.resolve({ ok: false }),
    qrSyncStop: () => Promise.resolve({ ok: true }),
  };

  /* ---------- 对外门面：按当前模式转发 ---------- */
  const METHODS = [
    "loadEvents", "addEvent", "updateEvent", "deleteEvent",
    "pollReminders",
    "getSettings", "updateSettings",
    "getMemos", "addMemo", "updateMemo", "deleteMemo", "reorderMemos",
    "getBackgroundURL", "uploadBackground", "deleteBackground",
    "getIconPreviewURL", "uploadIcon", "deleteIcon",
    "aiStatus", "aiTest", "aiChat", "aiAnalyze", "aiAnalyzeChat",
    "heartbeat", "syncExport", "syncImport",
    "qrSyncStart", "qrSyncStatus", "qrSyncStop",
  ];
  const facade = { init, isLocal: () => mode === "local" };
  for (const m of METHODS) {
    facade[m] = (...args) => impl()[m](...args);
  }
  return facade;
})();
