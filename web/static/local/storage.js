/* 本地数据层：storage.py 的浏览器移植版（安卓 APK 离线模式用）。
 *
 * 数据存 IndexedDB（store "kv" 下三个 key：schedule / settings / background），
 * 每次修改整份写回（IndexedDB put 是事务性原子操作，等价于电脑版的 tmp+os.replace）。
 * 所有校验、排序、聚合、提醒到期判断的语义与 storage.py 逐条对应，
 * 改动这里之前先对照 storage.py，两边必须保持一致（同步包互换依赖这一点）。
 */
const LocalStore = (() => {
  "use strict";

  const DB_NAME = "schedule-buddy";
  const STORE = "kv";
  const SYNC_KIND = "schedule-buddy-sync";
  const REMINDER_GRACE_SECONDS = 10 * 60;
  const DEFAULT_DATA = { events: [], reminded: [], memos: [] };
  const DEFAULT_SETTINGS = {
    language: "zh", background: "", icon: "", card_alpha: "0.9",
    sync_version: 0, sync_dirty: false, ai_provider: "zhipu",
    ai_key_status: "", ai_key_checked_at: "",
  };

  let dbPromise = null;
  let data = null;       // {events, reminded, memos}，init 后常驻内存
  let settings = null;

  /* ---------- IndexedDB 底层 ---------- */
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }
  function done(req) {
    return new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
  }
  async function kvGet(key) {
    const db = await openDB();
    return done(db.transaction(STORE, "readonly").objectStore(STORE).get(key));
  }
  async function kvSet(key, val) {
    const db = await openDB();
    return done(db.transaction(STORE, "readwrite").objectStore(STORE).put(val, key));
  }

  /* ---------- 时间 / 格式工具 ---------- */
  const pad2 = (n) => String(n).padStart(2, "0");
  const fmtDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const todayStr = () => fmtDate(new Date());
  const nowStamp = () => {
    const n = new Date();
    return `${fmtDate(n)} ${pad2(n.getHours())}:${pad2(n.getMinutes())}:${pad2(n.getSeconds())}`;
  };
  const genId = () => {
    const a = new Uint8Array(6);
    crypto.getRandomValues(a);
    return [...a].map((b) => b.toString(16).padStart(2, "0")).join("");
  };
  // 对应 Python bool()：JSON 值里 0/""/false/null/空容器 都算假
  const pbool = (v) => !(v === false || v === 0 || v === "" || v == null ||
    (Array.isArray(v) && v.length === 0) ||
    (typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length === 0));

  function validDateStr(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }
  function validTimeStr(s) {  // Python %H:%M 接受 "9:00"，保持同样的宽松度
    if (!/^\d{1,2}:\d{2}$/.test(s)) return false;
    const [h, mi] = s.split(":").map(Number);
    return h <= 23 && mi <= 59;
  }
  // 由 "YYYY-MM-DD" + "H:MM" 构造本地时间（不用 Date 构造器直接解析，Safari 兼容）
  function buildDateTime(date, time) {
    const [y, m, d] = date.split("-").map(Number);
    const [h, mi] = time.split(":").map(Number);
    return new Date(y, m - 1, d, h, mi);
  }

  /* ---------- 持久化 ---------- */
  // 数据变了就标记"有未同步的修改"（同步包防呆依据）。
  // 内存标记必须在首个 await 之前同步生效，否则紧跟着的设置读取会读到旧状态。
  async function persist() {
    const wasClean = !settings.sync_dirty;
    if (wasClean) settings.sync_dirty = true;
    await kvSet("schedule", data);
    if (wasClean) await kvSet("settings", settings);
  }
  async function persistSettings() { await kvSet("settings", settings); }

  /* ---------- 旧版数据迁移 / 规范化（与 storage.py 对齐） ---------- */
  const MEMO_TEXT_MAX = 5000;

  function legacyLongtermsToMemos(longterms) {
    const out = [];
    for (const lt of Array.isArray(longterms) ? longterms : []) {
      if (!lt || typeof lt !== "object") continue;
      const title = String(lt.title ?? "").trim().slice(0, 100);
      if (!title) continue;
      const created = String(lt.created_at ?? "");
      const updated = /^\d{4}-\d{2}-\d{2}/.test(created) ? created.slice(0, 10) : todayStr();
      const lines = [];
      for (const m of Array.isArray(lt.milestones) ? lt.milestones : []) {
        if (!m || typeof m !== "object") continue;
        const text = String(m.text ?? "").trim();
        if (text) lines.push(text);
      }
      out.push({ id: String(lt.id || genId()), title, text: lines.join("\n").slice(0, MEMO_TEXT_MAX), updated_at: updated });
    }
    return out;
  }

  function memosToLegacyLongterms(memos) {
    return (Array.isArray(memos) ? memos : []).filter((m) => m && typeof m === "object").map((m) => {
      const mid = m.id || "";
      const lines = String(m.text || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      return {
        id: mid,
        created_at: `${m.updated_at || ""} 00:00:00`,
        title: m.title || "",
        deadline: "",
        milestones: lines.map((ln, i) => ({ id: `${mid}m${i}`, text: ln, done: false, deadline: "" })),
      };
    });
  }

  function cleanMemo(memo) {
    if (!memo || typeof memo !== "object") return null;
    const title = String(memo.title ?? "").trim().slice(0, 100);
    if (!title) return null;
    let text;
    if ("text" in memo) {
      text = String(memo.text ?? "").trim();
    } else {
      // 兼容过渡版本 items 子条目与旧版 longterms
      text = (Array.isArray(memo.items) ? memo.items : [])
        .filter((it) => it && typeof it === "object")
        .map((it) => String(it.text ?? "").trim())
        .filter(Boolean)
        .join("\n");
    }
    text = text.slice(0, MEMO_TEXT_MAX);
    const upd = String(memo.updated_at ?? "").trim().slice(0, 10);
    return {
      id: String(memo.id || genId()),
      title,
      text,
      updated_at: validDateStr(upd) ? upd : todayStr(),
    };
  }

  async function init() {
    if (data) return;
    const storedData = await kvGet("schedule");
    data = (storedData && typeof storedData === "object") ? storedData : { ...DEFAULT_DATA };
    data.events = Array.isArray(data.events) ? data.events : [];
    data.reminded = Array.isArray(data.reminded) ? data.reminded : [];
    let migrated = false;
    if (!Array.isArray(data.memos) && Array.isArray(data.longterms)) {
      data.memos = legacyLongtermsToMemos(data.longterms);
      migrated = true;
    }
    if ("longterms" in data) { delete data.longterms; migrated = true; }
    const cleanedMemos = [];
    for (const m of Array.isArray(data.memos) ? data.memos : []) {
      const c = cleanMemo(m);
      if (c) cleanedMemos.push(c);
    }
    if (JSON.stringify(cleanedMemos) !== JSON.stringify(data.memos || [])) migrated = true;
    data.memos = cleanedMemos;
    if (migrated) await kvSet("schedule", data);
    const storedSettings = await kvGet("settings");
    settings = (storedSettings && typeof storedSettings === "object") ? storedSettings : {};
    settings = Object.assign({}, DEFAULT_SETTINGS, settings);
    if (!settings.sync_dirty) await persistSettings();  // 首次写入默认值
  }

  /* ---------- 设置（白名单与 storage.py 一致） ---------- */
  function getSettings() { return settings; }

  // 对应 storage.normalize_api_key：全角→半角、去空白/零宽字符/引号/Bearer 前缀
  function normalizeApiKey(raw) {
    let s = String(raw ?? "").normalize("NFKC").trim();
    s = s.replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, "");
    if (/^bearer /i.test(s)) s = s.slice(7);
    s = s.replace(/[\s\u200b-\u200f\u202a-\u202e\u2060\ufeff]+/g, "");
    return s.replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, "").slice(0, 200);
  }

  function recordKeyCheck(status) {
    settings.ai_key_status = (status === "ok" || status === "invalid") ? status : "";
    const n = new Date();
    settings.ai_key_checked_at =
      `${fmtDate(n)} ${pad2(n.getHours())}:${pad2(n.getMinutes())}`;
    return persistSettings();
  }

  // 对应 storage._clean_profile / get_ai_profiles
  const AI_FORMATS = ["chat", "anthropic", "google"];
  function cleanProfile(prof) {
    prof = (prof && typeof prof === "object") ? prof : {};
    let fmt = String(prof.format ?? "chat").trim().toLowerCase();
    if (!AI_FORMATS.includes(fmt)) fmt = "chat";
    return {
      api_key: normalizeApiKey(prof.api_key ?? ""),
      model: String(prof.model ?? "").trim().slice(0, 60),
      base_url: String(prof.base_url ?? "").trim().slice(0, 300),
      format: fmt,
    };
  }

  function getAiProfiles(src) {
    const s = src || settings;
    let raw = s.ai_profiles;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      raw = {};
      const legacyKey = normalizeApiKey(s.ai_api_key ?? "");
      const legacyModel = String(s.ai_model ?? "").trim().slice(0, 60);
      if (legacyKey || legacyModel) {
        raw.zhipu = { api_key: legacyKey, model: legacyModel, base_url: "" };
      }
    }
    const out = {};
    for (const pid of Object.keys(raw)) {
      if (raw[pid] && typeof raw[pid] === "object") out[String(pid).slice(0, 30)] = cleanProfile(raw[pid]);
    }
    return out;
  }

  function updateSettings(payload) {
    if ("language" in payload) settings.language = payload.language === "en" ? "en" : "zh";
    if ("background" in payload) settings.background = String(payload.background ?? "").slice(0, 100);
    if ("icon" in payload) settings.icon = (payload.icon === "1" || payload.icon === 1 || payload.icon === true) ? "1" : "";
    if ("card_alpha" in payload) {
      const alpha = Number(payload.card_alpha);
      if (Number.isFinite(alpha)) settings.card_alpha = String(Math.round(Math.max(0.3, Math.min(1.0, alpha)) * 100) / 100);
    }
    if (["ai_provider", "ai_base_url", "ai_api_key", "ai_model", "ai_format"].some((k) => k in payload)) {
      const prevProvider = String(settings.ai_provider || "zhipu").trim() || "zhipu";
      const profiles = getAiProfiles(settings);
      const pid = String(payload.ai_provider ?? prevProvider).trim().slice(0, 30) || "zhipu";
      const prof = Object.assign({}, profiles[pid] || {});
      if ("ai_api_key" in payload) {
        prof.api_key = normalizeApiKey(payload.ai_api_key);
        settings.ai_key_status = "";
        settings.ai_key_checked_at = "";
      }
      if ("ai_base_url" in payload) prof.base_url = String(payload.ai_base_url ?? "").trim().slice(0, 300);
      if ("ai_format" in payload) {
        const fmt = String(payload.ai_format ?? "").trim().toLowerCase();
        if (AI_FORMATS.includes(fmt)) prof.format = fmt;
      }
      if ("ai_model" in payload) {
        const model = String(payload.ai_model ?? "").trim().slice(0, 60);
        if (model) prof.model = model;
      }
      profiles[pid] = cleanProfile(prof);
      settings.ai_profiles = profiles;
      if (pid !== prevProvider && !("ai_api_key" in payload)) {
        settings.ai_key_status = "";
        settings.ai_key_checked_at = "";
      }
      settings.ai_provider = pid;
      settings.ai_api_key = profiles[pid].api_key;  // 兼容旧版本镜像字段
      settings.ai_model = profiles[pid].model;
    }
    if ("sync_version" in payload) {
      const v = Number(payload.sync_version);
      if (Number.isFinite(v)) settings.sync_version = Math.max(0, Math.floor(v));
    }
    if ("sync_dirty" in payload) settings.sync_dirty = pbool(payload.sync_dirty);
    return persistSettings().then(() => settings);
  }

  /* ---------- 日程校验（对应 storage.validate_event，partial 语义一致） ---------- */
  function validateEvent(payload, partial = false) {
    const errors = [];
    const cleaned = {};
    payload = payload || {};

    if (!partial || "title" in payload) {
      const title = String(payload.title ?? "").trim();
      if (!title) errors.push("标题不能为空");
      else if (title.length > 100) errors.push("标题太长（最多100字）");
      else cleaned.title = title;
    }
    if (!partial || "date" in payload) {
      const date = String(payload.date ?? "").trim();
      if (validDateStr(date)) cleaned.date = date;
      else errors.push("日期格式应为 YYYY-MM-DD");
    }
    if (!partial || "time" in payload) {
      const time = String(payload.time ?? "").trim();
      if (validTimeStr(time)) cleaned.time = time;
      else errors.push("时间格式应为 HH:MM");
    }
    if ("notes" in payload) cleaned.notes = String(payload.notes ?? "").trim().slice(0, 500);
    // 优先级已废弃：老数据/老同步包里的 priority 字段在这里被静默丢弃（与 storage.py 对齐）
    if ("category" in payload) {
      const category = String(payload.category ?? "其他").trim().slice(0, 20);
      cleaned.category = category || "其他";
    }
    if (!partial || "category" in payload) {
      if (!("category" in cleaned)) cleaned.category = "其他";
    }
    if ("remind_minutes" in payload) {
      const minutes = Number(payload.remind_minutes);
      if (Number.isInteger(minutes)) cleaned.remind_minutes = Math.max(0, Math.min(minutes, 7 * 24 * 60));
      else errors.push("提前提醒分钟数必须是整数");
    }
    if ("done" in payload) cleaned.done = pbool(payload.done);

    return { cleaned, errors };
  }

  /* ---------- 日程 CRUD ---------- */
  function addEvent(cleaned) {
    const event = { id: genId(), created_at: nowStamp(), done: false, ...cleaned };
    data.events.push(event);
    persist();
    return event;
  }
  function updateEvent(eventId, cleaned) {
    const ev = data.events.find((e) => e.id === eventId);
    if (!ev) return null;
    // 与 storage.update_event 对齐：记录完成时刻，供以后做趋势分析
    if ("done" in cleaned) {
      if (cleaned.done && !ev.done) ev.done_at = nowStamp();
      else if (!cleaned.done) delete ev.done_at;
    }
    Object.assign(ev, cleaned);
    persist();
    return ev;
  }
  function deleteEvent(eventId) {
    const before = data.events.length;
    data.events = data.events.filter((e) => e.id !== eventId);
    data.reminded = data.reminded.filter((r) => r !== eventId);
    if (data.events.length < before) { persist(); return true; }
    return false;
  }
  function getEvents() {
    // 按 (date, time) 字符串排序，与 storage.get_events 一致
    return [...data.events].sort((a, b) =>
      String(a.date ?? "").localeCompare(String(b.date ?? "")) ||
      String(a.time ?? "").localeCompare(String(b.time ?? "")));
  }

  /* ---------- 提醒到期判断（对应 storage.pop_due_reminders） ---------- */
  function popDueReminders(now = new Date()) {
    const due = [];
    let changed = false;
    for (const ev of data.events) {
      if (data.reminded.includes(ev.id) || ev.done) continue;
      if (!ev.date || !ev.time || !validDateStr(ev.date) || !validTimeStr(ev.time)) continue;
      const remindAt = new Date(buildDateTime(ev.date, ev.time).getTime() - (ev.remind_minutes || 0) * 60000);
      if (remindAt.getTime() <= now.getTime()) {
        data.reminded.push(ev.id);
        changed = true;
        // 过期超过宽限期的静默跳过（防开机补弹陈年旧通知）
        if ((now.getTime() - remindAt.getTime()) / 1000 <= REMINDER_GRACE_SECONDS) {
          due.push({ ev, remindAt: `${pad2(remindAt.getHours())}:${pad2(remindAt.getMinutes())}` });
        }
      }
    }
    if (changed) persist();
    return due;
  }

  /* ---------- 备忘录（标题 + 一段主文本 + 自动日期） ---------- */
  function validateMemo(payload, partial = false) {
    const errors = [];
    const cleaned = {};
    payload = payload || {};
    if (!partial || "title" in payload) {
      const title = String(payload.title ?? "").trim();
      if (!title) errors.push("标题不能为空");
      else if (title.length > 100) errors.push("标题太长（最多100字）");
      else cleaned.title = title;
    }
    if (!partial || "text" in payload) {
      const text = String(payload.text ?? "").trim();
      if (text.length > MEMO_TEXT_MAX) errors.push(`正文太长（最多${MEMO_TEXT_MAX}字）`);
      else cleaned.text = text;
    }
    return { cleaned, errors };
  }

  function getMemos() { return data.memos; }

  function addMemo(cleaned) {
    const memo = { id: genId(), title: cleaned.title, text: cleaned.text || "", updated_at: todayStr() };
    data.memos.push(memo);
    persist();
    return memo;
  }
  function updateMemo(memoId, cleaned) {
    const memo = data.memos.find((x) => x.id === memoId);
    if (!memo) return null;
    if ("title" in cleaned) memo.title = cleaned.title;
    if ("text" in cleaned) memo.text = cleaned.text;
    memo.updated_at = todayStr();
    persist();
    return memo;
  }
  function deleteMemo(memoId) {
    const before = data.memos.length;
    data.memos = data.memos.filter((x) => x.id !== memoId);
    if (data.memos.length < before) { persist(); return true; }
    return false;
  }

  // 按传入 id 顺序重排；缺失的 id 保持在末尾原相对顺序；仅排序不刷新日期
  function reorderMemos(orderIds) {
    const items = Object.fromEntries(data.memos.map((m) => [m.id, m]));
    const seen = new Set();
    const ordered = [];
    for (const id of orderIds) {
      if (id in items && !seen.has(id)) { seen.add(id); ordered.push(items[id]); }
    }
    ordered.push(...data.memos.filter((m) => !seen.has(m.id)));
    const before = data.memos.map((m) => m.id).join(",");
    if (ordered.map((m) => m.id).join(",") !== before) {
      data.memos = ordered;
      persist();
      return true;
    }
    return false;
  }

  /* ---------- 背景图（本地模式存 IndexedDB blob） ---------- */
  async function setBackground(blob) { await kvSet("background", blob); }
  async function getBackground() { return kvGet("background"); }
  async function deleteBackground() {
    const db = await openDB();
    await done(db.transaction(STORE, "readwrite").objectStore(STORE).delete("background"));
  }

  /* ---------- 同步包 ---------- */
  // 生成同步包但不改动本地版本/脏标记（扫码上传用：等电脑确认收到再 commitExport）
  function buildPackage() {
    return {
      kind: SYNC_KIND,
      version: Math.max(0, Number(settings.sync_version) || 0) + 1,
      exported_at: nowStamp().slice(0, 16),
      device: "phone",
      data: {
        events: data.events,
        reminded: data.reminded,
        memos: data.memos,
        // 旧版手机 APK 过渡兼容字段
        longterms: memosToLegacyLongterms(data.memos),
      },
    };
  }

  async function commitExport(version) {
    settings.sync_version = Math.max(0, Math.floor(Number(version) || 0));
    settings.sync_dirty = false;
    await persistSettings();
  }

  async function exportPackage() {
    const pkg = buildPackage();
    await commitExport(pkg.version);
    return pkg;
  }

  async function importPackage(pkg) {
    if (!pkg || typeof pkg !== "object" || pkg.kind !== SYNC_KIND) {
      return { result: null, errors: ["不是有效的日程助手同步包"] };
    }
    const d = pkg.data;
    if (!d || typeof d !== "object" || !Array.isArray(d.events) || !Array.isArray(d.reminded)) {
      return { result: null, errors: ["同步包数据不完整"] };
    }
    let rawMemos;
    if (Array.isArray(d.memos)) rawMemos = d.memos;
    else if (Array.isArray(d.longterms)) rawMemos = legacyLongtermsToMemos(d.longterms);
    else return { result: null, errors: ["同步包数据不完整"] };
    const memos = [];
    for (const m of rawMemos) {
      const c = cleanMemo(m);
      if (c) memos.push(c);
    }
    data = { events: d.events, reminded: d.reminded, memos };
    await kvSet("schedule", data);  // 直接写，不走 persist()（导入不算本地新修改）
    settings.sync_version = Math.max(0, Number(pkg.version) || 0);
    settings.sync_dirty = false;
    await persistSettings();
    return { result: { events: data.events.length, memos: memos.length, longterms: memos.length }, errors: [] };
  }

  return {
    init, getSettings, updateSettings, normalizeApiKey, recordKeyCheck, getAiProfiles,
    validateEvent, addEvent, updateEvent, deleteEvent, getEvents, popDueReminders,
    validateMemo, getMemos, addMemo, updateMemo, deleteMemo, reorderMemos,
    setBackground, getBackground, deleteBackground,
    buildPackage, commitExport, exportPackage, importPackage,
  };
})();
