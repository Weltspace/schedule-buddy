/* 日程助手前端逻辑：视图渲染、中英切换、备忘录、背景图片、AI 助手/分析 */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

/* 线性小图标（feather 风格，描边继承 currentColor） */
const ICONS = {
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
  undo: '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  x: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  grip: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="5.5" r="1.7"/><circle cx="15.5" cy="5.5" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15.5" cy="12" r="1.7"/><circle cx="9" cy="18.5" r="1.7"/><circle cx="15.5" cy="18.5" r="1.7"/></svg>',
};

/* ---------- i18n（只翻译界面文字；日程与备忘内容保持用户原文） ---------- */
const I18N = {
  zh: {
    app_title: "日程助手",
    tab_day: "日程表", tab_memo: "备忘录", tab_ai: "AI 助手", tab_air: "AI 分析",
    btn_new: "＋ 新建日程", btn_new_memo: "＋ 新建备忘",
    day_prev: "‹ 前一天", day_next: "后一天 ›", today: "今天", empty_day: "这一天还没有安排",
    modal_new: "新建日程", modal_edit: "编辑日程",
    f_title: "标题", ph_title: "要做什么？", f_date: "日期", f_time: "时间",
    f_remind: "提前提醒", f_notes: "备注", ph_notes: "补充说明（可选）",
    btn_cancel: "取消", btn_save: "保存",
    r_none: "不提醒", r_5: "提前 5 分钟", r_15: "提前 15 分钟", r_30: "提前 30 分钟",
    r_60: "提前 1 小时", r_1440: "提前 1 天",
    act_done: "✓ 完成", act_undo: "取消完成", act_edit: "编辑", act_del: "删除",
    dlg_del_title: "确认删除", dlg_ok: "确定",
    confirm_del: "删除日程「{t}」？", toast_starts: "{d} {t} 开始",
    u_min: "分钟", u_hour: "小时", u_day: "天", remind_fmt: "提前{t}",
    memo_empty: "还没有备忘录，点这里新建一条", memo_modal_new: "新建备忘录",
    ph_memo_title: "给备忘起个标题，如：读书、点子…", memo_text_label: "正文",
    ph_memo_text: "写点什么…", memo_confirm_del: "删除备忘录「{t}」？",
    memo_toggle: "📝 读取备忘录",
    settings_title: "设置", set_appearance: "语言与外观",
    set_lang: "语言", set_bg: "背景图片", set_icon: "软件图标",
    bg_drop: "把图片拖到这里，或点击选择", bg_drop_sub: "只更换界面背景",
    bg_reset: "恢复默认背景", bg_hint: "✓ 背景已更新", bg_bad_type: "请选择图片文件",
    icon_drop: "把图片拖到这里，或点击选择",
    icon_drop_sub: "自动裁成方形，同步更换托盘和桌面快捷方式图标",
    icon_reset: "恢复默认图标", icon_hint: "✓ 图标已更新（托盘 + 桌面快捷方式）",
    icon_hint_reset: "✓ 已恢复默认图标", settings_close: "关闭",
    set_alpha: "界面透明度（使用背景图时）",
    set_ai: "AI 功能", set_ai_provider: "服务商", set_ai_format: "API 格式",
    set_ai_base: "Base URL",
    ph_ai_base: "留空使用所选服务商的默认 Base URL", ph_ai_model: "输入模型名（可自定义）",
    set_ai_key: "API Key", set_ai_model: "模型",
    set_ai_save: "保存并验证",
    ph_ai_key: "粘贴所选服务商的 API Key（Ollama/本地服务可留空）",
    ai_key_none: "未设置",
    ai_key_optional_state: "无需 Key",
    ai_key_set_fmt: "已设置 {h}", ai_key_verified: "已验证 ✓", ai_key_invalid: "验证失败，请重新填写",
    ai_key_testing: "验证中…", ai_key_ok_msg: "连接成功，{m} 可用",
    ai_key_check_fail_net: "已保存，但暂时无法验证（{e}）",
    ai_cfg_need_url: "请填写 Base URL（自定义服务商必填）", ai_cfg_need_model: "请填写模型名称",
    set_sync: "数据同步", sync_export: "导出同步包", sync_import: "导入同步包",
    sync_qr_pc_btn: "📱 手机扫码同步", sync_qr_scan_btn: "📷 扫码同步",
    qr_pc_hint: "同一 Wi-Fi 下：电脑显示二维码，用日程助手安卓 App 扫码即可互传（电脑↔手机双向）。",
    qr_scan_hint: "同一 Wi-Fi 下：扫电脑上的二维码，可把电脑数据拉到手机，或把手机数据传给电脑。",
    qr_title: "手机扫码同步",
    qr_desc: "手机和电脑连接同一个 Wi-Fi，用日程助手安卓 App 里的「扫码同步」扫描下面的二维码。扫码后可以选择：电脑 → 手机，或 手机 → 电脑。",
    qr_ip_label: "手机连不上？换一个本机地址：",
    qr_starting: "正在准备二维码…",
    qr_wait: "等待手机扫码…（二维码 10 分钟内有效）",
    qr_phone_found: "手机已扫码连接到电脑…",
    qr_done_export: "✓ 手机已取走电脑数据，请在手机上确认完成",
    qr_done_import: "✓ 手机数据已同步到电脑",
    qr_expired: "二维码已过期，请关闭后重新打开",
    qr_fail: "生成二维码失败",
    qr_firewall_tip: "首次使用如手机连不上：请确认手机和电脑在同一个 Wi-Fi，并在 Windows 防火墙弹窗中点「允许访问」（专用网络）。",
    qr_phone_title: "扫码同步", qr_pc_side: "电脑端", qr_phone_side: "手机端",
    qr_ver_fmt: "同步版本 {v}", qr_dirty: "有未同步修改",
    qr_count_fmt: "{e} 条日程 · {l} 条备忘录",
    qr_phone_warn: "同步会整体覆盖目标设备的数据，请确认后再点。",
    qr_pull_btn: "电脑 → 手机", qr_push_btn: "手机 → 电脑",
    qr_syncing: "同步中…",
    qr_pull_done: "✓ 已从电脑同步：{e} 条日程、{l} 条备忘录",
    qr_push_done: "✓ 已把手机数据同步到电脑：{e} 条日程、{l} 条备忘录",
    qr_sync_fail: "同步失败，请重试",
    qr_scan_fail: "没有识别到二维码，请对准二维码拍清楚一点再试",
    qr_scan_bad: "这不是日程助手的同步二维码",
    qr_conn_fail: "连不上电脑：请确认手机和电脑在同一个 Wi-Fi、电脑上的二维码弹窗还开着，然后重试",
    qr_confirm_pull_dirty: "手机上还有未同步的修改，从电脑同步会整体覆盖它们。继续吗？",
    qr_confirm_push_dirty: "电脑上还有未同步的修改，用手机数据覆盖电脑会丢失这些修改。继续吗？",
    sync_state: "同步版本 {v} · {d}",
    sync_dirty_yes: "有未同步的修改", sync_dirty_no: "与上次同步一致",
    sync_bad_file: "不是有效的日程助手同步包",
    sync_confirm: "导入该同步包将覆盖本地数据。\n\n导出于 {time} · 版本 {v}\n含 {n} 条日程、{m} 条备忘录",
    sync_confirm_dirty: "注意：本地有未同步的修改，导入会覆盖它们！\n\n导出于 {time} · 版本 {v}\n含 {n} 条日程、{m} 条备忘录",
    sync_done: "✓ 导入成功（{n} 条日程、{m} 条备忘录）",
    sync_exported: "✓ 已导出，把文件发到另一台设备导入即可同步",
    sync_saved: "✓ 已保存到下载文件夹：{p}",
    sync_exported_toast: "✓ 同步包已导出（下载文件夹）",
    sync_shared_toast: "✓ 已弹出分享面板", sync_shared_sub: "选微信发送即可，建议发到「文件传输助手」",
    sync_wechat_hint: "微信收到的同步包：在微信里点开文件 → 右上角「···」→ 用其他应用打开 → 日程助手",
    sync_fail: "同步操作失败",
    tray_event: "＋ 日程", tray_memo: "＋ 备忘",
    ai_welcome: "你好！直接告诉我要安排什么，我来帮你记日程和备忘。",
    ai_thinking: "思考中…",
    ai_send: "发送",
    air_start: "开始分析",
    air_timeout: "分析超时或中断了，请重试",
    ai_net_err: "网络错误，请稍后再试",
    air_summary: "复盘结论",
    air_findings: "关键发现", air_suggestions: "建议下一步", air_todo: "需要处理",
    air_followup: "有疑问？继续追问",
    air_heatmap: "近 90 天完成热力图",
    hm_less: "少", hm_more: "多",
    cap_done: "已完成", cap_pending: "待办中", cap_backlog: "积压事项", air_cap_rate: "完成率",
    air_sc_w: "周分析", air_sc_m: "月分析",
    air_up_w: "未来 7 天",
    air_chart_w: "本周每日完成", air_chart_m: "近 4 周完成",
    air_streak: "🔥 连续 {n} 天有完成", air_streak_zero: "最近还没有完成记录",
    air_up_empty: "未来 7 天没有安排，享受空闲吧 🌿",
    air_analyzing: "分析中…", air_need_first: "先点上面的「开始分析」", ph_air: "分析完成后可以针对结果继续追问",
    air_no_findings: "这次没有生成具体发现，可以先看看上方的数据。",
    air_no_suggestions: "这次没有生成具体建议。",
    air_none_overdue: "没有逾期事项，保持得很好 🎉",
    air_overdue_events: "逾期日程（{n}）",
    air_days_overdue: "逾期 {n} 天",
    air_overdue_more: "共 {total} 条，这里显示逾期最久的 {shown} 条",
    air_sug_to_ai: "交给 AI 助手",
    air_sug_to_ai_prompt: "请帮我落实这条建议：「{t}」{d}。先告诉我你打算怎么改，等我确认后再动手。",
    air_sug_sent_hint: "已填入 AI 助手输入框，可修改后发送",
  },
  en: {
    app_title: "Schedule Buddy",
    tab_day: "Schedule", tab_memo: "Memos", tab_ai: "AI Chat", tab_air: "Insights",
    btn_new: "＋ New", btn_new_memo: "＋ New Memo",
    day_prev: "‹ Prev Day", day_next: "Next Day ›", today: "Today", empty_day: "Nothing scheduled this day",
    modal_new: "New Event", modal_edit: "Edit Event",
    f_title: "Title", ph_title: "What needs doing?", f_date: "Date", f_time: "Time",
    f_remind: "Reminder", f_notes: "Notes", ph_notes: "Details (optional)",
    btn_cancel: "Cancel", btn_save: "Save",
    r_none: "None", r_5: "5 min before", r_15: "15 min before", r_30: "30 min before",
    r_60: "1 hour before", r_1440: "1 day before",
    act_done: "✓ Done", act_undo: "Unmark", act_edit: "Edit", act_del: "Delete",
    dlg_del_title: "Confirm Delete", dlg_ok: "OK",
    confirm_del: "Delete event \"{t}\"?", toast_starts: "Starts {d} {t}",
    u_min: "min", u_hour: "h", u_day: "d", remind_fmt: "{t} before",
    memo_empty: "No memos yet — tap to add one", memo_modal_new: "New Memo",
    ph_memo_title: "Memo title, e.g. Reading, Ideas…", memo_text_label: "Text",
    ph_memo_text: "Write something…", memo_confirm_del: "Delete memo \"{t}\"?",
    memo_toggle: "📝 Read memos",
    settings_title: "Settings", set_appearance: "Language & Appearance",
    set_lang: "Language", set_bg: "Background Image", set_icon: "App Icon",
    bg_drop: "Drag an image here, or click to pick", bg_drop_sub: "Changes the app background only",
    bg_reset: "Reset background", bg_hint: "✓ Background updated", bg_bad_type: "Please choose an image file",
    icon_drop: "Drag an image here, or click to pick",
    icon_drop_sub: "Auto-cropped to square; updates tray & desktop shortcut icon",
    icon_reset: "Reset icon", icon_hint: "✓ Icon updated (tray & desktop shortcut)",
    icon_hint_reset: "✓ Default icon restored", settings_close: "Close",
    set_alpha: "UI opacity (with background image)",
    set_ai: "AI", set_ai_provider: "Provider", set_ai_format: "API format",
    set_ai_base: "Base URL",
    ph_ai_base: "Leave empty to use the provider's default base URL", ph_ai_model: "Type a model name (custom allowed)",
    set_ai_key: "API Key", set_ai_model: "Model",
    set_ai_save: "Save & verify",
    ph_ai_key: "Paste the API key for this provider (optional for Ollama/local)",
    ai_key_none: "Not set",
    ai_key_optional_state: "No key needed",
    ai_key_set_fmt: "Set {h}", ai_key_verified: "verified ✓", ai_key_invalid: "check failed — re-enter key",
    ai_key_testing: "Testing…", ai_key_ok_msg: "Connected, {m} is ready",
    ai_key_check_fail_net: "Saved, but could not verify right now ({e})",
    ai_cfg_need_url: "Please enter a Base URL (required for a custom provider)",
    ai_cfg_need_model: "Please enter a model name",
    set_sync: "Data Sync", sync_export: "Export sync file", sync_import: "Import sync file",
    sync_qr_pc_btn: "📱 Phone QR sync", sync_qr_scan_btn: "📷 Scan QR to sync",
    qr_pc_hint: "Same Wi-Fi: show a QR on the PC, then scan it with the Android app to sync either way (PC ↔ phone).",
    qr_scan_hint: "Same Wi-Fi: scan the QR shown on the PC to pull PC data to the phone, or push phone data to the PC.",
    qr_title: "Phone QR sync",
    qr_desc: "Connect the phone and PC to the same Wi-Fi, then scan this QR with \"Scan QR to sync\" in the Schedule Buddy Android app. After scanning you can choose PC → phone or phone → PC.",
    qr_ip_label: "Phone can't connect? Try another local address:",
    qr_starting: "Preparing QR code…",
    qr_wait: "Waiting for the phone to scan… (QR valid for 10 minutes)",
    qr_phone_found: "Phone connected by scanning…",
    qr_done_export: "✓ Phone fetched the PC data — confirm on the phone",
    qr_done_import: "✓ Phone data synced to the PC",
    qr_expired: "QR expired — close and reopen to get a new one",
    qr_fail: "Failed to generate QR code",
    qr_firewall_tip: "If the phone can't connect the first time: make sure both devices are on the same Wi-Fi, and click \"Allow access\" (Private networks) in the Windows Firewall prompt.",
    qr_phone_title: "QR sync", qr_pc_side: "PC", qr_phone_side: "Phone",
    qr_ver_fmt: "Sync version {v}", qr_dirty: "unsynced changes",
    qr_count_fmt: "{e} events · {l} memos",
    qr_phone_warn: "Syncing replaces all data on the target device — double-check before tapping.",
    qr_pull_btn: "PC → Phone", qr_push_btn: "Phone → PC",
    qr_syncing: "Syncing…",
    qr_pull_done: "✓ Synced from PC: {e} events, {l} memos",
    qr_push_done: "✓ Synced phone data to PC: {e} events, {l} memos",
    qr_sync_fail: "Sync failed, please retry",
    qr_scan_fail: "No QR code detected — aim at the QR code and take a clearer photo",
    qr_scan_bad: "This is not a Schedule Buddy sync QR code",
    qr_conn_fail: "Can't reach the PC: make sure both devices are on the same Wi-Fi and the QR dialog is still open on the PC, then retry",
    qr_confirm_pull_dirty: "The phone has unsynced changes; syncing from the PC will overwrite them. Continue?",
    qr_confirm_push_dirty: "The PC has unsynced changes; overwriting it with phone data will lose them. Continue?",
    sync_state: "Sync version {v} · {d}",
    sync_dirty_yes: "unsynced changes", sync_dirty_no: "up to date",
    sync_bad_file: "Not a valid Schedule Buddy sync file",
    sync_confirm: "Importing this sync file will overwrite local data.\n\nExported {time} · version {v}\n{n} events, {m} memos",
    sync_confirm_dirty: "Warning: this device has unsynced changes that will be overwritten!\n\nExported {time} · version {v}\n{n} events, {m} memos",
    sync_done: "✓ Imported ({n} events, {m} memos)",
    sync_exported: "✓ Exported — send this file to your other device to sync",
    sync_saved: "✓ Saved to your Downloads folder: {p}",
    sync_exported_toast: "✓ Sync file exported (Downloads folder)",
    sync_shared_toast: "✓ Share sheet opened", sync_shared_sub: "Pick WeChat to send it — tip: send to \"File Transfer\"",
    sync_wechat_hint: "Received a sync file in WeChat? Tap it → \"…\" → Open with → Schedule Buddy",
    sync_fail: "Sync failed",
    tray_event: "＋ Event", tray_memo: "＋ Memo",
    ai_welcome: "Hi! Tell me what to schedule or note and I'll add or edit events and memos for you.",
    ai_thinking: "Thinking…",
    ai_send: "Send",
    air_start: "Analyze",
    air_timeout: "Analysis timed out or was interrupted — please retry",
    ai_net_err: "Network error, please try again later",
    air_summary: "Review summary",
    air_findings: "Key findings", air_suggestions: "Suggested next steps", air_todo: "Needs attention",
    air_followup: "Questions? Ask a follow-up",
    air_heatmap: "Last 90 days",
    hm_less: "Less", hm_more: "More",
    cap_done: "Completed", cap_pending: "Pending", cap_backlog: "Backlog", air_cap_rate: "Completion rate",
    air_sc_w: "Weekly", air_sc_m: "Monthly",
    air_up_w: "Next 7 days",
    air_chart_w: "This week by day", air_chart_m: "Last 4 weeks",
    air_streak: "🔥 {n}-day streak", air_streak_zero: "No completions recently",
    air_up_empty: "Nothing scheduled — enjoy the break 🌿",
    air_analyzing: "Analyzing…", air_need_first: "Click \"Analyze\" above first", ph_air: "Ask follow-up questions about the result",
    air_no_findings: "No specific findings this time — check the numbers above.",
    air_no_suggestions: "No suggestions this time.",
    air_none_overdue: "Nothing overdue — nice work 🎉",
    air_overdue_events: "Overdue events ({n})",
    air_days_overdue: "{n}d overdue",
    air_overdue_more: "{total} in total — showing the {shown} most overdue",
    air_sug_to_ai: "Send to AI assistant",
    air_sug_to_ai_prompt: "Help me act on this suggestion: \"{t}\" {d}. First tell me what you plan to change; wait for my confirmation before making changes.",
    air_sug_sent_hint: "Filled into the AI assistant input — edit and send",
  },
};
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOWS = { zh: ["一", "二", "三", "四", "五", "六", "日"], en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] };
let lang = "zh";
const t = (k) => (I18N[lang] && I18N[lang][k]) || I18N.zh[k] || k;
function tf(key, map) {
  let s = t(key);
  for (const [k, v] of Object.entries(map || {})) s = s.split(`{${k}}`).join(String(v));
  return s;
}
/* ---------- 工具 ---------- */
const fmtDate = (d) => {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, "0"),
        day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};
const todayStr = () => fmtDate(new Date());
const parseDate = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
function fmtShort(d) {
  return lang === "zh"
    ? `${d.getMonth() + 1}月${d.getDate()}日`
    : `${MONTHS_EN[d.getMonth()]} ${d.getDate()}`;
}
function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g,
    c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function remindLabel(min) {
  if (min >= 1440) return tf("remind_fmt", { t: `${min / 1440} ${t("u_day")}` });
  if (min >= 60) return tf("remind_fmt", { t: `${min / 60} ${t("u_hour")}` });
  return tf("remind_fmt", { t: `${min} ${t("u_min")}` });
}

/* ---------- 状态 ---------- */
let events = [];
let view = "day";
let editingId = null;   // null = 新建，否则为编辑
let memos = [];         // 备忘录
let bgVersion = "";     // 背景图缓存戳，"" 表示默认背景

/* 触屏形态（安卓 APK / 手机浏览器）：CSS 走 body.touch-mode，
 * 顶栏隐藏、操作按钮改左滑浮现、页面右滑呼出快捷条。
 * 激活策略（三重保险，因为部分安卓 WebView 的 hover/pointer 媒体查询不可靠）：
 * ① matchMedia hover:none 或 pointer:coarse；② ?touch=1 强制（调试用）；
 * ③ 任何真实触控（pointerType != mouse）发生时立即激活；
 * ④ APK 里原生 onPageFinished 给 body 加 apk-mode 时激活。
 * 手势处理器无条件注册（鼠标事件在入口处被过滤），因此①失败也不影响。 */
function touchModeOn() {
  if (!document.body.classList.contains("touch-mode")) {
    document.body.classList.add("touch-mode");
    // 关掉浏览器原生下拉刷新/回弹，把顶部下拉手势让给快捷条
    document.documentElement.style.overscrollBehaviorY = "contain";
  }
}
const TOUCH = (typeof matchMedia === "function"
  && (matchMedia("(hover: none)").matches || matchMedia("(pointer: coarse)").matches))
  || new URLSearchParams(location.search).has("touch");
if (TOUCH) touchModeOn();
new MutationObserver(() => {
  if (document.body.classList.contains("apk-mode")) touchModeOn();
}).observe(document.body, { attributes: true, attributeFilter: ["class"] });

/* ---------- 数据（全部走 API 门面：电脑版走 Flask，手机/离线版走本地实现） ---------- */
async function loadEvents() {
  const data = await API.loadEvents();
  events = data.events;
  render();
}

function saveEvent(payload) {
  return editingId ? API.updateEvent(editingId, payload) : API.addEvent(payload);
}

async function toggleDone(ev) {
  // 完成动效：先给卡片加动画类（划线 + 绿点闪 + 微弹），动画走完再落盘刷新
  const card = document.querySelector(`.event-card[data-id="${ev.id}"]`);
  if (card && !ev.done) card.classList.add("just-done");
  await Promise.all([
    API.updateEvent(ev.id, { done: !ev.done }),
    new Promise(r => setTimeout(r, 380)),
  ]);
  await loadEvents();
}

async function deleteEvent(ev) {
  const ok = await uiConfirm({
    title: t("dlg_del_title"),
    msg: tf("confirm_del", { t: ev.title }),
    okText: t("act_del"),
    danger: true,
  });
  if (!ok) return;
  await API.deleteEvent(ev.id);
  await loadEvents();
}

/* ---------- 渲染 ---------- */
function render() {
  $("#view-day").classList.toggle("hidden", view !== "day");
  $("#view-memo").classList.toggle("hidden", view !== "memo");
  $("#view-ai").classList.toggle("hidden", view !== "ai");
  $("#view-air").classList.toggle("hidden", view !== "air");
  // AI 两个视图不需要"新建"入口（手机端顶栏整个隐藏，桌面上隐藏按钮）
  document.body.classList.toggle("no-new", view === "ai" || view === "air");
  const btnNew = $("#btn-new");
  const newKey = view === "memo" ? "btn_new_memo" : "btn_new";
  if (btnNew.dataset.i18n !== newKey) {
    btnNew.dataset.i18n = newKey;
    btnNew.textContent = t(newKey);
  }
  if (view === "day") renderDay();
  if (view === "memo") renderMemos();
  if (view === "ai") scrollChat($("#ai-chat"));
  if (view === "air") scrollChat($("#air-chat"));
}

function eventCardHTML(ev) {
  return `
  <div class="event-card ${ev.done ? "done" : ""}" data-id="${ev.id}">
    <div class="ev-time">${escapeHtml(ev.time)}</div>
    <div class="ev-main">
      <div class="ev-title"><span class="ev-dot"></span>${escapeHtml(ev.title)}</div>
      <div class="ev-meta">
        ${ev.remind_minutes > 0 ? `<span class="ev-remind">🔔 ${escapeHtml(remindLabel(ev.remind_minutes))}</span>` : ""}${ev.notes ? `<span class="ev-notes" title="${escapeHtml(ev.notes)}">${escapeHtml(ev.notes)}</span>` : ""}
      </div>
    </div>
    <div class="ev-actions">
      <button class="ev-act act-done" title="${ev.done ? t("act_undo") : t("act_done")}">${ev.done ? ICONS.undo : ICONS.check}</button>
      <button class="ev-act act-edit" title="${t("act_edit")}">${ICONS.pencil}</button>
      <button class="ev-act act-del" title="${t("act_del")}">${ICONS.trash}</button>
    </div>
  </div>`;
}

function renderDay() {
  const d = $("#day-picker").value || todayStr();
  $("#day-picker").value = d;
  const dt = parseDate(d);
  const dow = DOWS[lang][(dt.getDay() + 6) % 7];
  $("#day-label").textContent = (lang === "zh" ? `${fmtShort(dt)} 星期${dow}` : `${dow}, ${fmtShort(dt)}`)
    + (d === todayStr() ? ` · ${t("today")}` : "");
  const list = events.filter(e => e.date === d);
  $("#day-list").innerHTML = list.length
    ? list.map(eventCardHTML).join("")
    : `<div class="empty"><span class="big">🌤️</span>${t("empty_day")}</div>`;
}

/* ---------- 弹窗 ---------- */
function openModal(ev = null, presetDate = null) {
  editingId = ev ? ev.id : null;
  $("#modal-title").textContent = ev ? t("modal_edit") : t("modal_new");
  $("#f-title").value = ev?.title || "";
  $("#f-date").value = ev?.date || presetDate || $("#day-picker").value || todayStr();
  $("#f-time").value = ev?.time || "09:00";
  $("#f-remind").value = String(ev?.remind_minutes ?? 15);
  $("#f-notes").value = ev?.notes || "";
  $("#form-error").classList.add("hidden");
  $("#modal-mask").classList.remove("hidden");
  $("#f-title").focus();
}
function closeModal() { $("#modal-mask").classList.add("hidden"); }

/* ---------- 自定义确认/提示弹窗（替代原生 confirm/alert） ----------
 * 原生弹窗在手机浏览器里会先显示网址（如 weltspace.github.io）且样式不可控；
 * 这里用统一的小弹窗：彩点标语义（蓝=确认、红=危险、黄=提醒），Promise 返回结果。 */
let dlgResolve = null;
let dlgQueue = Promise.resolve();

function showDlg({ title = "", msg = "", okText, danger = false, dot, hideCancel = false } = {}) {
  const run = () => new Promise((resolve) => {
    dlgResolve = resolve;
    const titleEl = $("#dlg-title");
    titleEl.textContent = title;
    titleEl.classList.toggle("hidden", !title);
    $("#dlg-msg").innerHTML = fmtAiText(msg);  // 转义并保留 \n 换行
    const ok = $("#dlg-ok");
    ok.textContent = okText || t("dlg_ok");
    ok.classList.toggle("danger", danger);
    $("#dlg-cancel").classList.toggle("hidden", hideCancel);
    $("#dlg-cancel").textContent = t("btn_cancel");
    $("#dlg-dot").className = `dlg-dot d-${dot || (danger ? "red" : "blue")}`;
    $("#dlg-mask").classList.remove("hidden");
    (hideCancel ? ok : $("#dlg-cancel")).focus();
  });
  // 若已有弹窗开着，排队等它结束（同步导入确认可能叠在设置弹窗上）
  const p = dlgQueue.then(run);
  dlgQueue = p.catch(() => {});
  return p;
}
function dlgClose(result) {
  if (!dlgResolve) return;
  const done = dlgResolve;
  dlgResolve = null;
  $("#dlg-mask").classList.add("hidden");
  done(result);
}
function uiConfirm(opts) { return showDlg(opts).then(r => r === true); }
function uiAlert(msg, opts = {}) { return showDlg({ msg, dot: "amber", hideCancel: true, ...opts }).then(() => {}); }
$("#dlg-ok").onclick = () => dlgClose(true);
$("#dlg-cancel").onclick = () => dlgClose(false);
$("#dlg-mask").onclick = (e) => { if (e.target === e.currentTarget) dlgClose(false); };
document.addEventListener("keydown", (e) => {
  if (dlgResolve == null) return;
  if (e.key === "Escape") { e.preventDefault(); dlgClose(false); }
});

/* ---------- Toast ---------- */
function showToast(title, sub) {
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `<div class="t-title">${escapeHtml(title)}</div><div class="t-sub">${escapeHtml(sub)}</div>`;
  el.onclick = () => el.remove();
  $("#toast-box").appendChild(el);
  setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 350); }, 8000);
}

async function pollReminders() {
  try {
    const data = await API.pollReminders();
    for (const r of data.reminders) {
      showToast(`⏰ ${r.title}`, tf("toast_starts", { d: r.date, t: r.time }));
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification(`⏰ ${r.title}`, { body: tf("toast_starts", { d: r.date, t: r.time }) });
      }
    }
  } catch (_) { /* 服务未启动时静默 */ }
}

/* ---------- 中英切换 ---------- */
function applyLang() {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.title = t("app_title");
  $$("[data-i18n]").forEach(el => { el.textContent = t(el.dataset.i18n); });
  $$("[data-i18n-ph]").forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
  $$(".lang-btn").forEach(b => b.classList.toggle("active", b.dataset.lang === lang));
  // 欢迎语跟随语言：还没开始聊天（只有欢迎气泡）时直接换语言重写；聊过就不动历史
  const chat = $("#ai-chat");
  if (chat && chat.querySelectorAll(".ai-msg").length === 1) {
    const welcome = chat.querySelector(".ai-bubble");
    if (welcome) welcome.textContent = t("ai_welcome");
  }
  render();
  renderMemos();
}

/* ---------- 备忘录（标题 + 一段主文本 + 自动日期，保留卡片拖拽） ---------- */
async function loadMemos() {
  try {
    memos = (await API.getMemos()).memos;
  } catch (_) {
    memos = [];
  }
  renderMemos();
}

function renderMemos() {
  const box = $("#memo-list");
  if (!box) return;
  if (!memos.length) {
    box.innerHTML = `<button type="button" class="memo-empty"><span class="memo-empty-plus">＋</span>${escapeHtml(t("memo_empty"))}</button>`;
    return;
  }
  box.innerHTML = memos.map(memo => `
    <div class="memo-card" draggable="true" data-memo="${memo.id}">
      <div class="memo-head">
        <span class="drag-grip">${ICONS.grip}</span>
        <div class="memo-title">${escapeHtml(memo.title)}</div>
        <div class="memo-actions">
          <button class="memo-btn memo-edit-btn" title="${escapeHtml(t("act_edit"))}">${ICONS.pencil}</button>
          <button class="memo-btn memo-del-btn" title="${escapeHtml(t("act_del"))}">${ICONS.trash}</button>
        </div>
      </div>
      <div class="memo-meta"><span class="memo-date">${escapeHtml(memo.updated_at || "")}</span></div>
      ${memo.text ? `<div class="memo-text">${escapeHtml(memo.text)}</div>` : ""}
    </div>`).join("");
}

// 就地编辑：标题/正文在原位变成输入框，日期和卡片位置不动
function autoSizeMemoText(el) {
  el.style.height = "auto";
  const cs = getComputedStyle(el);
  const max = parseFloat(cs.maxHeight) || 600;
  el.style.height = Math.min(el.scrollHeight, max) + "px";
  el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
}

function openMemoEdit(card, memo) {
  // 同一时间只编辑一张卡片：先还原其他卡片的编辑状态
  if ($("#memo-list .memo-card.editing")) renderMemos();
  const fresh = $("#memo-list").querySelector(`.memo-card[data-memo="${memo.id}"]`);
  if (!fresh) return;
  card = fresh;
  card.classList.add("editing");
  card.classList.remove("swiped");
  card.draggable = false;

  const head = card.querySelector(".memo-head");
  const titleInput = document.createElement("input");
  titleInput.type = "text";
  titleInput.className = "memo-edit-title";
  titleInput.maxLength = 100;
  titleInput.value = memo.title;
  titleInput.setAttribute("aria-label", t("f_title"));
  head.insertBefore(titleInput, head.querySelector(".memo-actions"));

  const textArea = document.createElement("textarea");
  textArea.className = "memo-edit-text";
  textArea.maxLength = 5000;
  textArea.rows = 1;
  textArea.placeholder = t("ph_memo_text");
  textArea.value = memo.text || "";
  textArea.setAttribute("aria-label", t("memo_text_label"));
  card.querySelector(".memo-meta").insertAdjacentElement("afterend", textArea);

  const actions = document.createElement("div");
  actions.className = "memo-edit-actions";
  actions.innerHTML = `
    <button type="button" class="btn small ghost memo-edit-cancel">${escapeHtml(t("btn_cancel"))}</button>
    <button type="button" class="btn small primary memo-edit-save">${escapeHtml(t("btn_save"))}</button>`;
  card.appendChild(actions);

  textArea.addEventListener("input", () => autoSizeMemoText(textArea));
  autoSizeMemoText(textArea);
  titleInput.addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter") { e.preventDefault(); saveMemoEdit(card, memo); }
    else if (e.key === "Escape") { e.preventDefault(); renderMemos(); }
  });
  textArea.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); renderMemos(); }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      saveMemoEdit(card, memo);
    }
  });
  titleInput.focus();
  titleInput.select();
}

async function saveMemoEdit(card, memo) {
  const titleEl = card.querySelector(".memo-edit-title");
  const textEl = card.querySelector(".memo-edit-text");
  if (!titleEl || !textEl) return;
  const saveBtn = card.querySelector(".memo-edit-save");
  if (saveBtn && saveBtn.disabled) return;
  if (saveBtn) saveBtn.disabled = true;
  const d = await API.updateMemo(memo.id, { title: titleEl.value, text: textEl.value });
  if (d.ok) return loadMemos();
  if (saveBtn) saveBtn.disabled = false;
  return uiAlert((d.errors || []).join("\n"));
}

$("#memo-list").addEventListener("click", async (e) => {
  if (justDragged) return;  // 触屏拖拽刚结束，忽略这次点击
  if (e.target.closest(".memo-empty")) return openMemoModal();  // 空状态点击 = 新建备忘
  const card = e.target.closest(".memo-card");
  if (!card) return;
  const memo = memos.find(x => x.id === card.dataset.memo);
  if (!memo) return;
  if (e.target.closest(".memo-del-btn")) {
    const ok = await uiConfirm({
      title: t("dlg_del_title"),
      msg: tf("memo_confirm_del", { t: memo.title }),
      okText: t("act_del"),
      danger: true,
    });
    if (!ok) return;
    await API.deleteMemo(memo.id);
    return loadMemos();
  }
  if (e.target.closest(".memo-edit-btn")) return openMemoEdit(card, memo);
  if (e.target.closest(".memo-edit-cancel")) return renderMemos();
  if (e.target.closest(".memo-edit-save")) return saveMemoEdit(card, memo);
});

// 双击标题也可以就地编辑
$("#memo-list").addEventListener("dblclick", (e) => {
  const titleEl = e.target.closest(".memo-title");
  if (!titleEl) return;
  const card = titleEl.closest(".memo-card");
  const memo = card ? memos.find(x => x.id === card.dataset.memo) : null;
  if (memo) openMemoEdit(card, memo);
});

/* ---------- 新建备忘弹窗（入口：顶栏按钮 / 备忘录空状态） ---------- */
function openMemoModal() {
  $("#memo-m-title").value = "";
  $("#memo-m-text").value = "";
  $("#memo-m-error").classList.add("hidden");
  $("#memo-modal-mask").classList.remove("hidden");
  $("#memo-m-title").focus();
}
function closeMemoModal() { $("#memo-modal-mask").classList.add("hidden"); }
$("#memo-m-cancel").onclick = closeMemoModal;
$("#memo-modal-mask").onclick = (e) => { if (e.target === e.currentTarget) closeMemoModal(); };
$("#memo-modal-form").onsubmit = async (e) => {
  e.preventDefault();
  const title = $("#memo-m-title").value.trim();
  if (!title) return;
  const d = await API.addMemo({ title, text: $("#memo-m-text").value });
  if (!d.ok) {
    const box = $("#memo-m-error");
    box.textContent = d.errors.join("；");
    box.classList.remove("hidden");
    return;
  }
  closeMemoModal();
  loadMemos();
};

/* ---------- 设置弹窗（语言 / 背景图片 / 软件图标） ---------- */
function openSettings() {
  $("#settings-mask").classList.remove("hidden");
  refreshAiSettings();
  refreshSyncState();
}
function closeSettings() { $("#settings-mask").classList.add("hidden"); }
$("#btn-settings").onclick = openSettings;
$("#btn-settings-close").onclick = closeSettings;
$("#btn-settings-x").onclick = closeSettings;
$("#settings-mask").onclick = (e) => { if (e.target === e.currentTarget) closeSettings(); };

/* ---------- 背景图片（只换界面背景） ---------- */
async function applyBackground() {
  const url = bgVersion ? await API.getBackgroundURL() : "";
  if (url) {
    document.body.style.backgroundImage = `url(${url})`;
    document.body.classList.add("has-bg");
  } else {
    document.body.style.backgroundImage = "";
    document.body.classList.remove("has-bg");
  }
  $("#bg-preview").classList.toggle("hidden", !bgVersion);
  if (bgVersion) $("#bg-preview-img").src = url;
}

function flashMsg(el) {
  el.classList.remove("hidden");
  setTimeout(() => el.classList.add("hidden"), 4000);
}

async function uploadBackground(file) {
  if (!file.type.startsWith("image/")) {
    await uiAlert(t("bg_bad_type"));
    return;
  }
  try {
    const d = await API.uploadBackground(file);
    if (d.ok) {
      bgVersion = String(Date.now());
      applyBackground();
      flashMsg($("#bg-msg"));
    }
  } catch (_) { /* 静默 */ }
}

const bgDrop = $("#bg-drop");
bgDrop.addEventListener("click", () => $("#bg-file").click());
bgDrop.addEventListener("dragover", (e) => { e.preventDefault(); bgDrop.classList.add("over"); });
bgDrop.addEventListener("dragleave", () => bgDrop.classList.remove("over"));
bgDrop.addEventListener("drop", (e) => {
  e.preventDefault();
  bgDrop.classList.remove("over");
  const f = e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) uploadBackground(f);
});
$("#bg-file").onchange = (e) => {
  const f = e.target.files[0];
  if (f) uploadBackground(f);
  e.target.value = "";
};
$("#btn-reset-bg").onclick = async () => {
  await API.deleteBackground();
  bgVersion = "";
  applyBackground();
};

/* ---------- 软件图标（独立换图，自动裁方生成 ico；手机版隐藏此功能） ---------- */
let iconVersion = "";   // 自定义图标缓存戳，"" 表示默认图标

async function applyIconPreview() {
  const url = iconVersion ? await API.getIconPreviewURL() : "";
  $("#icon-preview").classList.toggle("hidden", !iconVersion || !url);
  if (iconVersion && url) $("#icon-preview-img").src = url;
}

async function uploadIcon(file) {
  if (!file.type.startsWith("image/")) {
    await uiAlert(t("bg_bad_type"));
    return;
  }
  try {
    const d = await API.uploadIcon(file);
    if (d.ok) {
      iconVersion = String(Date.now());
      applyIconPreview();
      flashMsg($("#icon-msg"));
    }
  } catch (_) { /* 静默 */ }
}

const iconDrop = $("#icon-drop");
iconDrop.addEventListener("click", () => $("#icon-file").click());
iconDrop.addEventListener("dragover", (e) => { e.preventDefault(); iconDrop.classList.add("over"); });
iconDrop.addEventListener("dragleave", () => iconDrop.classList.remove("over"));
iconDrop.addEventListener("drop", (e) => {
  e.preventDefault();
  iconDrop.classList.remove("over");
  const f = e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) uploadIcon(f);
});
$("#icon-file").onchange = (e) => {
  const f = e.target.files[0];
  if (f) uploadIcon(f);
  e.target.value = "";
};
$("#btn-reset-icon").onclick = async () => {
  const d = await API.deleteIcon();
  if (d.restored) iconVersion = "";
  applyIconPreview();
  flashMsg($("#icon-msg"));
  if (!d.restored) $("#icon-msg").textContent = t("icon_hint_reset");
  else $("#icon-msg").textContent = t("icon_hint");
};

/* ---------- 语言按钮 ---------- */
$$(".lang-btn").forEach(b => b.onclick = async () => {
  const l = b.dataset.lang;
  if (l === lang) return;
  lang = l;
  try {
    await API.updateSettings({ language: l });
  } catch (_) { /* 保存失败也不影响本次切换 */ }
  applyLang();
});

/* ---------- 界面透明度（背景图模式下所有表面共用） ---------- */
function applyCardAlpha(v) {
  v = Math.max(0.3, Math.min(1, Number(v) || 0.9));
  document.documentElement.style.setProperty("--card-alpha", String(v));
  $("#alpha-val").textContent = Math.round(v * 100) + "%";
  $("#alpha-slider").value = Math.round(v * 100);
  return v;
}
$("#alpha-slider").addEventListener("input", (e) => applyCardAlpha(e.target.value / 100));
$("#alpha-slider").addEventListener("change", (e) => {
  API.updateSettings({ card_alpha: String(e.target.value / 100) }).catch(() => {});
});

/* ---------- 拖拽排序（备忘录卡片） ---------- */
let dragMemoId = null;   // 正在拖拽的备忘录 id
let justDragged = false;  // 触屏拖拽刚结束时抑制误触 click

$("#memo-list").addEventListener("dragstart", (e) => {
  const item = e.target.closest(".memo-card");
  if (!item) return;
  if (item.classList.contains("editing") || e.target.closest("input, textarea")) {
    e.preventDefault();
    return;
  }
  dragMemoId = item.dataset.memo;
  item.classList.add("dragging");
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", "");
});

/* 按指针坐标移动被拖元素到插入点（HTML5 DnD 与触屏长按拖拽共用）：
 * 网格布局同一行看指针在目标左/右半边，行与行之间看上/下；
 * 找不到落点（如最后一行右侧空位）就放到最后，
 * 这样任何卡片都能拖到包括最末尾在内的任意位置 */
function moveDragging(x, y) {
  const list = $("#memo-list");
  if (!dragMemoId) return;
  const dragging = list.querySelector(".memo-card.dragging");
  if (!dragging) return;
  const items = [...list.querySelectorAll(".memo-card")].filter(it => it !== dragging);
  const ref = items.find(it => {
    const r = it.getBoundingClientRect();
    if (y < r.top) return true;
    if (y <= r.bottom) return x < r.left + r.width / 2;
    return false;
  });
  if ((ref && dragging.nextElementSibling === ref) || (!ref && dragging === list.lastElementChild)) return;
  const play = flipCapture(list, dragging);
  if (ref) list.insertBefore(dragging, ref);
  else list.appendChild(dragging);
  play();
}

$("#memo-list").addEventListener("dragover", (e) => {
  if (!dragMemoId) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  moveDragging(e.clientX, e.clientY);
});

async function commitDrag() {
  const wasMemo = dragMemoId;
  dragMemoId = null;
  $$(".dragging").forEach(x => x.classList.remove("dragging"));
  document.body.classList.remove("touch-dragging");
  try {
    if (wasMemo) {
      const order = $$("#memo-list .memo-card").map(x => x.dataset.memo);
      await API.reorderMemos(order);
    }
  } catch (_) { /* 排序失败静默，下次打开按服务端顺序显示 */ }
}

$("#memo-list").addEventListener("dragend", commitDrag);

/* 触屏拖拽：HTML5 DnD 在手机上不可用，改为长按 250ms 启动，
 * 插入位置计算与桌面拖拽共用（moveDragging）。
 * 长按生效前移动超过 10px 视为滚动意图，取消拖拽。
 * 【全部用 Touch 事件而非 Pointer 事件】——部分安卓 WebView 会把滑动
 * 交给原生手势处理后掐断 pointer 事件流（pointercancel），
 * touchstart/touchmove/touchend 是最稳的通道（实测 v2.0 踩坑）。 */
const touchDrag = { timer: null, active: false, x: 0, y: 0, el: null, idx: 0, baseDx: 0, baseDy: 0, px: null, py: null, raf: 0 };

/* 拖拽边缘自动滚动（参考 SortableJS AutoScroll 插件）：手指贴近屏幕上/下
 * 边缘时列表按贴近程度加速滚动，卡片可被拖出单屏；滚动位移实时补偿进
 * 跟随偏移（baseDy），卡片始终钉在手指下，中途的换位照常走 FLIP */
function autoScrollLoop() {
  if (!touchDrag.active) { touchDrag.raf = 0; return; }
  if (touchDrag.py != null) {
    const edge = 80, maxSpeed = 11;
    const vh = innerHeight;
    let v = 0;
    if (touchDrag.py < edge) v = -Math.round((edge - touchDrag.py) / edge * maxSpeed);
    else if (touchDrag.py > vh - edge) v = Math.round((touchDrag.py - (vh - edge)) / edge * maxSpeed);
    if (v) {
      const sc = document.scrollingElement || document.documentElement;
      const before = sc.scrollTop;
      sc.scrollTop = before + v;
      const d = sc.scrollTop - before;
      if (d) {
        touchDrag.baseDy += d;
        dragFollowMove(touchDrag.px, touchDrag.py);
      }
    }
  }
  touchDrag.raf = requestAnimationFrame(autoScrollLoop);
}

/* FLIP"挤走"动效：DOM 挪动前给兄弟元素拍快照，挪完让它们从旧位置滑到新位置 */
function flipCapture(parent, dragged) {
  const sibs = [...parent.children].filter(c => c !== dragged);
  const before = new Map(sibs.map(s => [s, s.getBoundingClientRect()]));
  return () => {
    sibs.forEach(s => {
      const b = before.get(s);
      const a = s.getBoundingClientRect();
      const dx = b.left - a.left, dy = b.top - a.top;
      if (!dx && !dy) return;
      s.style.transition = "none";
      s.style.transform = `translate(${dx}px, ${dy}px)`;
      void s.offsetHeight;  // 强制回流，确保反向位移先生效
      s.style.transition = "transform .2s ease";
      s.style.transform = "";
      s.addEventListener("transitionend", () => { s.style.transition = ""; }, { once: true });
    });
  };
}

function activateDrag(item, el) {
  touchDrag.active = true;
  dragMemoId = item.dataset.memo;
  el.classList.add("dragging");
  touchDrag.el = el;
  touchDrag.idx = [...el.parentElement.children].indexOf(el);
  touchDrag.baseDx = 0;
  touchDrag.baseDy = 0;
  touchDrag.px = touchDrag.x;
  touchDrag.py = touchDrag.y;
  el.style.transition = "none";
  el.style.zIndex = 5;
  el.style.opacity = ".92";
  document.body.classList.add("touch-dragging");
  if (navigator.vibrate) navigator.vibrate(30);
  if (!touchDrag.raf) touchDrag.raf = requestAnimationFrame(autoScrollLoop);
}

$("#memo-list").addEventListener("touchstart", (e) => {
  const t = e.touches[0];
  if (!t) return;
  const item = t.target.closest(".memo-card");
  if (!item || item.classList.contains("editing")) return;
  // 握把起手：立即拖拽（touchstart 阻断默认行为，浏览器无法抢滚动）
  if (t.target.closest(".drag-grip")) {
    touchDrag.x = t.clientX;
    touchDrag.y = t.clientY;
    activateDrag(item, item);
    e.preventDefault();
    return;
  }
  if (t.target.closest("input, textarea, select, button")) return;
  touchDrag.active = false;
  touchDrag.x = t.clientX;
  touchDrag.y = t.clientY;
  touchDrag.timer = setTimeout(() => {
    touchDrag.timer = null;
    activateDrag(item, item);
  }, 250);
}, { passive: false });

/* 触屏拖拽跟随：被拖元素贴着手走，其他元素被 FLIP 挤开 */
function dragFollowMove(x, y) {
  const el = touchDrag.el;
  if (!el) return;
  const dx = x - touchDrag.x, dy = y - touchDrag.y;
  el.style.transform = `translate(${dx + touchDrag.baseDx}px, ${dy + touchDrag.baseDy}px) scale(1.02)`;
  const parent = el.parentElement;
  const sibs = [...parent.children].filter(c => c !== el);
  let idx = sibs.findIndex(s => {
    const r = s.getBoundingClientRect();
    return y < r.top + r.height / 2;
  });
  if (idx === -1) idx = sibs.length;
  if (idx === touchDrag.idx) return;
  const play = flipCapture(parent, el);
  const before = el.getBoundingClientRect();
  if (idx === sibs.length) parent.appendChild(el);
  else parent.insertBefore(el, sibs[idx]);
  touchDrag.idx = idx;
  const after = el.getBoundingClientRect();
  // DOM 位置变了，把布局位移补进跟随偏移，手指始终钉在卡片上
  touchDrag.baseDx += before.left - after.left;
  touchDrag.baseDy += before.top - after.top;
  el.style.transform = `translate(${dx + touchDrag.baseDx}px, ${dy + touchDrag.baseDy}px) scale(1.02)`;
  play();
}

$("#memo-list").addEventListener("touchmove", (e) => {
  const t = e.touches[0];
  if (!t) return;
  if (touchDrag.timer == null && !touchDrag.active) return;
  if (!touchDrag.active) {
    if (Math.hypot(t.clientX - touchDrag.x, t.clientY - touchDrag.y) > 14) {
      clearTimeout(touchDrag.timer);
      touchDrag.timer = null;
    }
    return;
  }
  e.preventDefault();
  touchDrag.px = t.clientX;
  touchDrag.py = t.clientY;
  dragFollowMove(t.clientX, t.clientY);
}, { passive: false });

function endTouchDrag() {
  if (touchDrag.timer != null) { clearTimeout(touchDrag.timer); touchDrag.timer = null; }
  if (touchDrag.raf) { cancelAnimationFrame(touchDrag.raf); touchDrag.raf = 0; }
  if (!touchDrag.active) return;
  touchDrag.active = false;
  if (touchDrag.el) {
    touchDrag.el.style.transform = "";
    touchDrag.el.style.transition = "";
    touchDrag.el.style.zIndex = "";
    touchDrag.el.style.opacity = "";
    touchDrag.el = null;
  }
  justDragged = true;
  setTimeout(() => { justDragged = false; }, 350);
  commitDrag();
}
$("#memo-list").addEventListener("touchend", endTouchDrag);
$("#memo-list").addEventListener("touchcancel", endTouchDrag);
// 长按生效后浏览器会尝试接管滚动，必须阻止，否则拖不动
document.addEventListener("touchmove", (e) => {
  if (touchDrag.active) e.preventDefault();
}, { passive: false });

/* ---------- 触屏交互（body.touch-mode）----------
 * 手机端顶栏隐藏，交互全靠手势：
 * ① 页面右滑 → 顶部滑出快捷条（＋日程/＋备忘/设置），5 秒自动收起
 * ② 备忘卡片左滑 → 操作按钮浮现，右滑或点别处收起
 * ③ 长按 250ms 拖拽排序不变（横滑先到阈值就走①②，互不干扰）
 * 全部走 Touch 事件（理由见上）；首次触控即时激活 touch-mode
 * （APK 里媒体查询不可靠的兜底）。 */
// 长按拖拽失败的头号原因：长按触发了系统文字选择/长按菜单，抢走手势
document.addEventListener("contextmenu", (e) => {
  if (document.body.classList.contains("touch-mode") && e.target.closest(".memo-card")) {
    e.preventDefault();
  }
});

/* 页面右滑呼出快捷条 */
const tray = $("#quick-tray");
let trayTimer = null;
function showTray() {
  tray.classList.add("open");
  trayOpenedAt = Date.now();
  clearTimeout(trayTimer);
  trayTimer = setTimeout(hideTray, 5000);
}
function hideTray() { tray.classList.remove("open"); clearTimeout(trayTimer); }
$("#qt-event").onclick = () => { hideTray(); openModal(); };
$("#qt-memo").onclick = () => { hideTray(); switchView("memo"); openMemoModal(); };
$("#qt-settings").onclick = () => { hideTray(); openSettings(); };

/* 页面顶部下拉呼出快捷条（微信小程序式）：任何位置起手都行（含卡片上）。
 * "到顶"的判定沿触摸点向上找真实滚动容器——AI 助手的聊天记录是视图内
 * 独立滚动区（window.scrollY 恒为 0），只看整页会误判，聊天没到顶也拉出。
 * 页面滚到顶后继续下拉即跟手拉出，松手过阈值吸附展开；
 * 收起方式：轻点任意处 / 上滑 / 点按钮 / 5 秒超时。 */
function atScrollTop(target) {
  let el = target;
  while (el && el !== document.body) {
    if (el.nodeType === 1) {
      const cs = getComputedStyle(el);
      if (/(auto|scroll)/.test(cs.overflowY) && el.scrollTop > 0) return false;
    }
    el = el.parentElement;
  }
  return (window.scrollY || 0) <= 0;
}
let pull = null;
document.addEventListener("touchstart", (e) => {
  touchModeOn();
  const t = e.touches[0];
  if (!t) return;
  if (t.target.closest("input, textarea, select, button, .modal-mask, .dlg, #quick-tray")) {
    pull = null;
    return;
  }
  pull = { x: t.clientX, y: t.clientY, dy: 0, active: false, target: t.target };
}, { passive: true });
document.addEventListener("touchmove", (e) => {
  if (!pull) return;
  if (touchDrag.active) { pull = null; return; }  // 拖拽排序优先
  const t = e.touches[0];
  if (!t) return;
  const dx = t.clientX - pull.x, dy = t.clientY - pull.y;
  if (!pull.active) {
    if (!atScrollTop(pull.target)) { pull = null; return; }    // 还有内容在上方，交给滚动
    if (Math.abs(dx) > Math.abs(dy)) { pull = null; return; }  // 横向是行级手势的地盘
    if (dy > 18) pull.active = true;                           // 顶部明显下拉
    else if (dy < -10) { pull = null; return; }
    else return;
  }
  e.preventDefault();
  pull.dy = Math.max(0, dy);
  tray.style.transition = "none";
  tray.style.transform = `translateY(${Math.min(0, -130 + pull.dy * 1.15)}px)`;
  if (pull.dy >= 100 && !pull.crossed) { pull.crossed = true; if (navigator.vibrate) navigator.vibrate(15); }
  if (pull.dy < 100) pull.crossed = false;
}, { passive: false });
document.addEventListener("touchend", () => {
  if (pull && pull.active) {
    tray.style.transition = "";
    tray.style.transform = "";
    if (pull.dy >= 100) showTray(); else hideTray();
  }
  pull = null;
}, { passive: true });

/* 展开时上滑或轻点外部收起 */
let trayCloseSwipe = null;
document.addEventListener("touchstart", (e) => {
  if (!tray.classList.contains("open")) { trayCloseSwipe = null; return; }
  const t = e.touches[0];
  trayCloseSwipe = (t && !tray.contains(t.target)) ? { y: t.clientY } : null;
}, { passive: true });
document.addEventListener("touchmove", (e) => {
  if (!trayCloseSwipe) return;
  const t = e.touches[0];
  if (t && t.clientY - trayCloseSwipe.y < -30) { hideTray(); trayCloseSwipe = null; }
}, { passive: true });
document.addEventListener("touchend", () => { trayCloseSwipe = null; }, { passive: true });
let trayOpenedAt = 0;
document.addEventListener("click", (e) => {
  if (!tray.classList.contains("open")) return;
  if (Date.now() - trayOpenedAt < 450) return;  // 刚拉开的那一下别误关
  if (!tray.contains(e.target)) hideTray();
});

/* 行级左滑浮现操作按钮 */
const ROW_SEL = ".event-card, .memo-card";
function closeSwiped(except) {
  $$(".swiped").forEach(el => { if (el !== except) el.classList.remove("swiped"); });
}
let rowSwipe = null;
document.addEventListener("touchstart", (e) => {
  const t = e.touches[0];
  if (!t) return;
  const row = t.target.closest(ROW_SEL);
  if (!row) { closeSwiped(null); return; }  // 点空白处收起已展开的行
  if (row.classList.contains("editing")) { rowSwipe = null; return; }  // 编辑中不触发行级左滑
  // 只排除输入类控件；行内按钮（编辑/删除/日期）允许起手左滑——
  // 无位移的轻点仍走 click，带位移的滑动则由下面锁存
  if (t.target.closest("input, textarea, select")) { rowSwipe = null; return; }
  rowSwipe = { el: row, x: t.clientX, y: t.clientY, locked: false };
}, { passive: true });
document.addEventListener("touchmove", (e) => {
  if (!rowSwipe) return;
  const t = e.touches[0];
  if (!t) return;
  if (!rowSwipe.locked) {
    if (touchDrag.active) { rowSwipe = null; return; }  // 长按拖拽已接管
    const dx = t.clientX - rowSwipe.x, dy = t.clientY - rowSwipe.y;
    // 横向意图明确才锁存：竖向留给滚动，长按留给拖拽
    if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      rowSwipe.locked = true;
      if (dx < 0) { closeSwiped(rowSwipe.el); rowSwipe.el.classList.add("swiped"); }
      else rowSwipe.el.classList.remove("swiped");
    }
  }
  if (rowSwipe.locked) e.preventDefault();  // 锁存后阻止页面滚动干扰横滑
}, { passive: false });
document.addEventListener("touchend", () => { rowSwipe = null; }, { passive: true });
document.addEventListener("touchcancel", () => { rowSwipe = null; }, { passive: true });


/* ---------- 事件绑定 ---------- */
function switchView(v) {
  $$(".tab").forEach(x => x.classList.toggle("active", x.dataset.view === v));
  view = v;
  render();
}
$$(".tab").forEach(tabBtn => tabBtn.onclick = () => switchView(tabBtn.dataset.view));
// 顶栏"新建"按钮：备忘录视图下新建备忘，其余视图新建日程（AI 视图按钮整个隐藏）
$("#btn-new").onclick = () => (view === "memo" ? openMemoModal() : openModal());
$("#btn-cancel").onclick = closeModal;
$("#modal-mask").onclick = (e) => { if (e.target === e.currentTarget) closeModal(); };
// Esc 从上往下关弹窗；确认弹窗开着时不越级关闭（它自己处理 Esc）
document.addEventListener("keydown", e => {
  if (e.key !== "Escape" || dlgResolve != null) return;
  if (!$("#qr-phone-mask").classList.contains("hidden")) return closeQrPhone();
  if (!$("#qr-mask").classList.contains("hidden")) return closeQrSync(true);
  if (!$("#memo-modal-mask").classList.contains("hidden")) return closeMemoModal();
  if (!$("#modal-mask").classList.contains("hidden")) return closeModal();
  closeSettings();
});

$("#event-form").onsubmit = async (e) => {
  e.preventDefault();
  const payload = {
    title: $("#f-title").value,
    date: $("#f-date").value,
    time: $("#f-time").value,
    remind_minutes: Number($("#f-remind").value),
    notes: $("#f-notes").value,
  };
  const data = await saveEvent(payload);
  if (!data.ok) {
    const box = $("#form-error");
    box.textContent = data.errors.join("；");
    box.classList.remove("hidden");
    return;
  }
  closeModal();
  await loadEvents();
};

// 日程卡片操作（事件委托）
document.addEventListener("click", async (e) => {
  if (justDragged) return;
  const card = e.target.closest("[data-id]");
  if (!card) return;
  const ev = events.find(x => x.id === card.dataset.id);
  if (!ev) return;
  if (e.target.closest(".act-done")) return toggleDone(ev);
  if (e.target.closest(".act-del")) return deleteEvent(ev);
  if (e.target.closest(".act-edit")) openModal(ev);
});

$("#day-prev").onclick = () => shiftDay(-1);
$("#day-next").onclick = () => shiftDay(1);
function shiftDay(n) {
  const d = parseDate($("#day-picker").value || todayStr());
  d.setDate(d.getDate() + n);
  $("#day-picker").value = fmtDate(d);
  renderDay();
}
$("#day-picker").onchange = renderDay;
// 手机版原生日期输入缩成 1px 透明，点日期文字唤起系统选择器（桌面端点输入框自身也顺带生效）
$(".day-title").addEventListener("click", () => {
  try { $("#day-picker").showPicker(); } catch (_) { /* 老内核无 showPicker，忽略 */ }
});

/* ---------- AI 助手（对话式安排任务） ---------- */
const aiHistory = [];

const AI_TIMEOUT = 240000;  // 服务端最多 3 次调用（429 重试）+ 限流等待，给足余量

function isAbort(e) {
  return e && (e.name === "AbortError" || (e.cause && e.cause.name === "AbortError"));
}

function scrollChat(box) {
  if (box) requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
}

function fmtAiText(s) {
  return escapeHtml(s).replace(/\r?\n/g, "<br>");
}

function addAiMsg(box, role, text) {
  const el = document.createElement("div");
  el.className = `ai-msg ai-${role}`;
  const bubble = document.createElement("div");
  bubble.className = "ai-bubble";
  bubble.innerHTML = fmtAiText(text);
  el.appendChild(bubble);
  box.appendChild(el);
  scrollChat(box);
  return bubble;
}

/* 输入框：自动增高（1→最多约 5 行）；桌面 Enter 发送 / Shift+Enter 换行，
   触屏回车换行（用发送按钮），中文输入法选词中的 Enter 不触发发送 */
function autoGrowComposer(el) {
  if (!el) return;
  el.style.height = "auto";
  const cs = getComputedStyle(el);
  const max = parseFloat(cs.maxHeight) || 132;
  el.style.height = Math.min(el.scrollHeight, max) + "px";
  el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
}

function bindComposer(textarea, form) {
  if (!textarea || !form) return;
  textarea.addEventListener("input", () => autoGrowComposer(textarea));
  textarea.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.isComposing || e.keyCode === 229) return;  // 中文输入法选词中，不要误发送
    if (TOUCH || document.body.classList.contains("touch-mode")) return;  // 触屏：回车换行，点发送
    e.preventDefault();
    if (form.requestSubmit) form.requestSubmit();
    else form.dispatchEvent(new Event("submit", { cancelable: true }));
  });
}
bindComposer($("#ai-input"), $("#ai-form"));
bindComposer($("#air-input"), $("#air-form"));

/* AI 分析是否读取备忘录：默认关闭（AI 助手视图无开关，始终不自动注入，需要时在对话里明确要求即可） */
let airIncludeMemos = false;
function bindMemoToggle(sel, setter) {
  const btn = $(sel);
  if (!btn) return;
  btn.addEventListener("click", () => {
    const on = btn.getAttribute("aria-pressed") !== "true";
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.classList.toggle("active", on);
    setter(on);
  });
}
bindMemoToggle("#air-memo-toggle", (on) => { airIncludeMemos = on; });

async function sendAiChat() {
  const input = $("#ai-input");
  const text = input.value.trim();
  if (!text) return;
  const box = $("#ai-chat");
  input.value = "";
  autoGrowComposer(input);
  addAiMsg(box, "user", text);
  aiHistory.push({ role: "user", content: text });
  const bubble = addAiMsg(box, "assistant", t("ai_thinking"));
  bubble.classList.add("ai-waiting");
  try {
    const d = await API.aiChat(aiHistory, false, AI_TIMEOUT);
    bubble.classList.remove("ai-waiting");
    if (!d.ok) {
      bubble.innerHTML = `⚠️ ${fmtAiText(d.error || "出错")}`;
      maybeKeyError(d);
      return;
    }
    aiHistory.push({ role: "assistant", content: d.reply });
    let html = fmtAiText(d.reply);
    if (d.actions && d.actions.length) {
      html += `<div class="ai-actions">` +
        d.actions.map(a => `<span class="ai-action">✓ ${escapeHtml(a)}</span>`).join("") + `</div>`;
    }
    bubble.innerHTML = html;
    loadEvents();
    loadMemos();
  } catch (e) {
    bubble.classList.remove("ai-waiting");
    bubble.innerHTML = `⚠️ ${fmtAiText(isAbort(e) ? "请求超时了，请重试" : t("ai_net_err"))}`;
  }
}

$("#ai-form").onsubmit = (e) => { e.preventDefault(); sendAiChat(); };

/* ---------- AI 分析（点按钮才调用） ---------- */
let airScope = "month";
let airReady = false;
const airHistory = [];

$$("#air-scopes .air-scope").forEach(b => b.onclick = () => {
  $$("#air-scopes .air-scope").forEach(x => x.classList.remove("active"));
  b.classList.add("active");
  airScope = b.dataset.scope;
});

function barsHTML(entries, labelOf) {
  const max = Math.max(1, ...entries.map(x => x.total));
  return `<div class="rd-cols">` + entries.map(x => `
    <div class="rd-col" title="${escapeHtml(x.label || "")}">
      <div class="rd-num">${x.total || ""}</div>
      <div class="rd-bar"><div class="rd-fill" style="height:${Math.round(x.total / max * 100)}%">
        <div class="rd-done" style="height:${x.total ? Math.round(x.done / x.total * 100) : 0}%"></div>
      </div></div>
      <div class="rd-dow">${escapeHtml(labelOf(x))}</div>
    </div>`).join("") + `</div>`;
}

let airSuggestions = [];

function renderAnalysis(d) {
  const data = d.data || {};
  const backlog = data.backlog || {};
  $("#air-summary").textContent = d.summary || "";

  // 关键数字卡：完成率 / 已完成 / 待办 / 积压
  const cards = [
    [`${data.rate ?? 0}%`, "air_cap_rate"],
    [data.cards?.done ?? 0, "cap_done"],
    [data.cards?.pending ?? 0, "cap_pending"],
    [backlog.total ?? 0, "cap_backlog"],
  ];
  cards.forEach(([val, capKey], i) => {
    $("#air-st-" + (i + 1)).textContent = val;
    const cap = $("#air-cap-" + (i + 1));
    cap.dataset.i18n = capKey;
    cap.textContent = t(capKey);
  });
  const warnCount = backlog.total ?? 0;
  $("#air-st-4").style.color = warnCount > 0 ? "var(--red)" : "var(--green)";
  $("#air-streak").textContent = data.streak > 0
    ? tf("air_streak", { n: data.streak }) : t("air_streak_zero");

  // 关键发现（要求模型引用具体任务名/数字；为空时给友好占位）
  const findings = (d.findings || []).map(x => String(x || "").trim()).filter(Boolean);
  $("#air-findings").innerHTML = findings.length
    ? findings.map(f => `<div class="air-finding">${escapeHtml(f)}</div>`).join("")
    : `<div class="air-empty-note">${escapeHtml(t("air_no_findings"))}</div>`;

  // 建议下一步：每条都能一键填进 AI 助手继续处理
  airSuggestions = (d.suggestions || []).map(s => {
    if (typeof s === "string") return { title: s, detail: "" };
    if (!s || typeof s !== "object") return null;
    return { title: String(s.title || ""), detail: String(s.detail || "") };
  }).filter(s => s && (s.title || s.detail));
  $("#air-suggestions").innerHTML = airSuggestions.length
    ? airSuggestions.map((s, i) => `
      <div class="air-sug">
        <div class="air-sug-head">
          <span class="air-sug-num">${i + 1}</span>
          <span class="air-sug-title">${escapeHtml(s.title)}</span>
          <button type="button" class="btn small ghost air-sug-go" data-idx="${i}">${escapeHtml(t("air_sug_to_ai"))}</button>
        </div>
        ${s.detail ? `<div class="air-sug-detail">${escapeHtml(s.detail)}</div>` : ""}
      </div>`).join("")
    : `<div class="air-empty-note">${escapeHtml(t("air_no_suggestions"))}</div>`;

  // 需要处理：逾期日程
  const oe = data.overdue_events || [];
  const oeN = backlog.overdue_events ?? oe.length;
  let od = "";
  if (!oeN) {
    od = `<div class="air-empty-note">${escapeHtml(t("air_none_overdue"))}</div>`;
  } else {
    od = `<div class="air-od-group"><div class="air-od-title">${escapeHtml(tf("air_overdue_events", { n: oeN }))}</div>` +
      oe.map(e => `<div class="air-od-row">
        <span class="air-od-badge">${escapeHtml(tf("air_days_overdue", { n: e.days_overdue }))}</span>
        <span class="air-od-meta">${escapeHtml(String(e.date || "").slice(5))} ${escapeHtml(e.time || "")}</span>
        <span class="air-od-name">${escapeHtml(e.title || "")}</span>
      </div>`).join("") +
      (oeN > oe.length ? `<div class="air-od-more">${escapeHtml(tf("air_overdue_more", { total: oeN, shown: oe.length }))}</div>` : "") +
      `</div>`;
  }
  $("#air-overdue").innerHTML = od;

  // 未来 7 天
  const upTitle = $("#air-up-title");
  const upBox = $("#air-upcoming");
  upTitle.dataset.i18n = "air_up_w";
  upTitle.textContent = t("air_up_w");
  const up = data.upcoming_7_days || [];
  upBox.innerHTML = up.length
    ? up.map(e => `
      <div class="air-up">
        <span class="air-up-dot" style="background:var(--primary)"></span>
        <span class="air-up-date">${escapeHtml(String(e.date || "").slice(5))} ${escapeHtml(e.time || "")}</span>
        <span class="air-up-title">${escapeHtml(e.title)}</span>
      </div>`).join("")
    : `<div class="air-up-empty">${escapeHtml(t("air_up_empty"))}</div>`;

  // 一张精简图：周=每日柱 / 月=近 4 周柱
  const chartTitle = $("#air-chart-title");
  const chartBox = $("#air-chart");
  if (d.scope === "week") {
    chartTitle.dataset.i18n = "air_chart_w";
    chartTitle.textContent = t("air_chart_w");
    chartBox.innerHTML = barsHTML(data.days || [], x => x.dow);
  } else {
    chartTitle.dataset.i18n = "air_chart_m";
    chartTitle.textContent = t("air_chart_m");
    chartBox.innerHTML = barsHTML(data.weeks || [], x => x.label);
  }

  // 90 天热力图只在月分析展示，周分析收起，避免图表堆砌
  const hmPanel = $("#air-heatmap-panel");
  const showHm = d.scope === "month" && data.heatmap;
  hmPanel.classList.toggle("hidden", !showHm);
  $("#air-charts-row").classList.toggle("air-grid-single", !showHm);
  if (showHm) {
    // GitHub 风格 90 天热力图：91 天正好 13 整列 × 7 行，不做星期补位，
    // 避免首列/末列出现残缺块（图上没有星期标签，无需对齐真实星期）
    const hm = data.heatmap;
    const map = Object.fromEntries(hm.days.map(x => [x[0], x]));
    const maxDone = Math.max(1, ...hm.days.map(x => x[2]));
    const start = parseDate(hm.start);
    let cells = "";
    for (let i = 0; i < 91; i++) {
      const dt = new Date(start);
      dt.setDate(dt.getDate() + i);
      const ds = fmtDate(dt);
      const rec = map[ds];
      const total = rec ? rec[1] : 0, done = rec ? rec[2] : 0;
      const lvl = total === 0 ? 0 : done === 0 ? 1
        : Math.min(3, 1 + Math.ceil(done / maxDone * 2));
      cells += `<span class="hm-cell l${lvl}" title="${fmtShort(dt)} · ${total} 项（完成 ${done}）"></span>`;
    }
    $("#air-heatmap").innerHTML = cells;
  }
  // 进入分析会话时清空上一轮聊天气泡
  $("#air-chat").innerHTML = "";
}

// 触屏没有 hover：点按热力图格子用 toast 显示该日数据
$("#air-heatmap").addEventListener("click", (e) => {
  const cell = e.target.closest(".hm-cell");
  if (cell && cell.title) showToast(cell.title, "");
});

// 建议卡片上的"交给 AI 助手"：切到 AI 助手视图并把建议填进输入框（不自动发送）
$("#air-suggestions").addEventListener("click", (e) => {
  const btn = e.target.closest(".air-sug-go");
  if (!btn) return;
  const s = airSuggestions[Number(btn.dataset.idx)];
  if (!s) return;
  const text = tf("air_sug_to_ai_prompt", { t: s.title || "", d: s.detail || "" }).trim();
  switchView("ai");
  const inp = $("#ai-input");
  inp.value = text;
  autoGrowComposer(inp);
  inp.focus();
  showToast(t("air_sug_sent_hint"), "");
});

$("#btn-analyze").onclick = async () => {
  const btn = $("#btn-analyze");
  const keep = btn.textContent;
  btn.disabled = true;
  btn.textContent = t("air_analyzing");
  $("#air-error").classList.add("hidden");
  try {
    const d = await API.aiAnalyze(airScope, airIncludeMemos, AI_TIMEOUT);
    if (!d.ok) {
      showAirError(d.error || "分析失败");
      maybeKeyError(d);
      return;
    }
    airReady = true;
    airHistory.length = 0;
    $("#air-input").disabled = false;
    $("#air-input").placeholder = t("ph_air");
    $("#air-result").classList.remove("hidden");
    renderAnalysis(d);
  } catch (e) {
    showAirError(isAbort(e) ? t("air_timeout") : t("ai_net_err"));
  } finally {
    btn.disabled = false;
    btn.textContent = keep;
  }
};

$("#air-form").onsubmit = async (e) => {
  e.preventDefault();
  const input = $("#air-input");
  const text = input.value.trim();
  if (!text) return;
  if (!airReady) {
    addAiMsg($("#air-chat"), "assistant", t("air_need_first"));
    return;
  }
  const box = $("#air-chat");
  input.value = "";
  autoGrowComposer(input);
  addAiMsg(box, "user", text);
  airHistory.push({ role: "user", content: text });
  const bubble = addAiMsg(box, "assistant", t("ai_thinking"));
  bubble.classList.add("ai-waiting");
  try {
    const d = await API.aiAnalyzeChat({ question: text, history: airHistory, scope: airScope, include_memos: airIncludeMemos }, AI_TIMEOUT);
    bubble.classList.remove("ai-waiting");
    if (!d.ok) { bubble.innerHTML = `⚠️ ${fmtAiText(d.error || "出错")}`; maybeKeyError(d); return; }
    airHistory.push({ role: "assistant", content: d.reply });
    bubble.innerHTML = fmtAiText(d.reply);
  } catch (e) {
    bubble.classList.remove("ai-waiting");
    bubble.innerHTML = `⚠️ ${fmtAiText(isAbort(e) ? "请求超时了，请重试" : t("ai_net_err"))}`;
  }
};

/* ---------- 设置里的 AI 配置（服务商 / API 格式 / Base URL / Key / 模型） ---------- */
let aiStatusCache = null;

function setAiKeyMsg(text, kind) {
  const el = $("#ai-key-msg");
  if (!el) return;
  el.textContent = text || "";
  el.className = "ai-key-msg" + (kind ? " " + kind : "");
}

function aiProvider(id) {
  const list = (aiStatusCache && aiStatusCache.providers) || [];
  return list.find(p => p.id === id)
    || { id, name: id, needs_key: true, base_url: "", format: "chat", models: [], default_model: "" };
}

function aiFormatList() {
  return (aiStatusCache && aiStatusCache.api_formats) || [
    { id: "chat", name: "Chat Completions (/chat/completions)" },
    { id: "anthropic", name: "Anthropic Messages (/v1/messages)" },
    { id: "google", name: "Google Gemini (generateContent)" },
  ];
}

// 状态文案：已设置时带掩码指纹（头尾各 4 位），并标出上次验证结论
function aiKeyState(d) {
  const needsKey = d.needs_key !== false;
  const hasKey = !!d.has_key;
  if (!needsKey && !hasKey) return { text: t("ai_key_optional_state"), cls: "ok" };
  if (!hasKey) return { text: t("ai_key_none"), cls: "" };
  const text = tf("ai_key_set_fmt", { h: d.key_hint || "••••" });
  if (d.key_status === "ok") return { text: text + " · " + t("ai_key_verified"), cls: "ok" };
  if (d.key_status === "invalid") return { text: text + " · " + t("ai_key_invalid"), cls: "bad" };
  return { text, cls: "ok" };
}

// 切换服务商时填充该服务商的 UI：API 格式、Base URL placeholder、模型候选
function fillAiProviderFields(pid, model, baseUrl, fmt) {
  const p = aiProvider(pid);
  $("#ai-provider").value = pid;
  const formatSel = $("#ai-format");
  const formats = aiFormatList();
  const wantFmt = fmt || p.format || "chat";
  formatSel.innerHTML = formats.map(f =>
    `<option value="${escapeHtml(f.id)}"${f.id === wantFmt ? " selected" : ""}>${escapeHtml(f.name)}</option>`).join("");
  if (!formats.some(f => f.id === wantFmt) && formats.length) formatSel.value = formats[0].id;
  const baseInp = $("#ai-base-url");
  baseInp.value = baseUrl || "";
  baseInp.placeholder = p.base_url || t("ph_ai_base");
  $("#ai-model-list").innerHTML = (p.models || []).map(m =>
    `<option value="${escapeHtml(m)}"></option>`).join("");
  $("#ai-model").value = model || p.default_model || "";
}

async function refreshAiSettings() {
  const sel = $("#ai-provider");
  if (!sel) return;
  try {
    const d = await API.aiStatus();
    aiStatusCache = d;
    sel.innerHTML = (d.providers || []).map(p =>
      `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("");
    // d.base_url 是覆盖值（留空=用预设默认 Base URL，placeholder 里显示）
    fillAiProviderFields(d.provider, d.model, d.base_url || "", d.api_format || "chat");
    const st = aiKeyState(d);
    const stateEl = $("#ai-key-state");
    stateEl.textContent = st.text;
    stateEl.className = "ai-key-state" + (st.cls ? " " + st.cls : "");
  } catch (_) { /* 静默 */ }
}

$("#ai-provider").onchange = () => {
  const pid = $("#ai-provider").value;
  const p = aiProvider(pid);
  const brief = ((aiStatusCache && aiStatusCache.profiles_brief) || {})[pid] || {};
  fillAiProviderFields(pid, brief.model || "", brief.base_url || "",
    brief.format || p.format || "chat");
  const stateEl = $("#ai-key-state");
  if (!p.needs_key && !brief.has_key) {
    stateEl.textContent = t("ai_key_optional_state");
    stateEl.className = "ai-key-state ok";
  } else if (!brief.has_key) {
    stateEl.textContent = t("ai_key_none");
    stateEl.className = "ai-key-state";
  } else {
    stateEl.textContent = tf("ai_key_set_fmt", { h: brief.key_hint || "••••" });
    stateEl.className = "ai-key-state ok";
  }
  setAiKeyMsg("", "");
};

// Key 被服务商拒绝 / 未设置时，直接打开设置并聚焦输入框，不用用户自己找
function openSettingsForKey() {
  openSettings();
  setTimeout(() => { const inp = $("#ai-key"); if (inp) inp.focus(); }, 60);
}

function maybeKeyError(d) {
  if (d && (d.code === "key_invalid" || d.code === "no_key"
      || (d.error || "").includes("API Key"))) {
    openSettingsForKey();
    return true;
  }
  return false;
}

$("#btn-ai-save").onclick = async () => {
  const pid = $("#ai-provider").value;
  const p = aiProvider(pid);
  const model = $("#ai-model").value.trim();
  const payload = {
    ai_provider: pid,
    ai_format: $("#ai-format").value || "chat",
    ai_base_url: $("#ai-base-url").value.trim(),
    ai_model: model,
  };
  if (!model) { setAiKeyMsg(t("ai_cfg_need_model"), "bad"); return; }
  if (!payload.ai_base_url && !p.base_url) { setAiKeyMsg(t("ai_cfg_need_url"), "bad"); return; }
  const key = $("#ai-key").value.trim();
  if (key) payload.ai_api_key = key;  // 留空表示不修改当前服务商已存的 Key
  const btn = $("#btn-ai-save");
  const keep = btn.textContent;
  btn.disabled = true;
  setAiKeyMsg("", "");
  try {
    const r = await API.updateSettings(payload);
    if (!r || r.ok === false) {
      setAiKeyMsg((r && r.errors && r.errors.join("；")) || t("ai_net_err"), "bad");
      return;
    }
    $("#ai-key").value = "";
    // 保存后立刻验证一次：不再让"已保存 ✓"掩盖 Key 实际不可用的事实
    btn.textContent = t("ai_key_testing");
    const t2 = await API.aiTest();
    if (t2.ok) {
      setAiKeyMsg(t2.message || tf("ai_key_ok_msg", { m: model }), "ok");
    } else if (t2.code === "key_invalid" || t2.code === "no_key") {
      setAiKeyMsg(t2.error || t("ai_key_invalid"), "bad");
    } else {
      setAiKeyMsg(tf("ai_key_check_fail_net", { e: t2.error || t2.code || "?" }), "warn");
    }
  } catch (e) {
    setAiKeyMsg(t("ai_net_err"), "bad");
  } finally {
    btn.disabled = false;
    btn.textContent = keep;
    refreshAiSettings();
  }
};

/* ---------- 数据同步（同步包：导出文件 → 微信等传到另一台设备 → 导入覆盖） ---------- */
const SYNC_KIND = "schedule-buddy-sync";

function syncDirty(s) {
  return Boolean(s && (s.sync_dirty === true || s.sync_dirty === "1"));
}

async function refreshSyncState() {
  try {
    const s = await API.getSettings();
    $("#sync-state").textContent = tf("sync_state", {
      v: s.sync_version ?? 0,
      d: syncDirty(s) ? t("sync_dirty_yes") : t("sync_dirty_no"),
    });
  } catch (_) { /* 静默 */ }
}

function syncFileName(pkg) {
  return `schedule-buddy-sync-${pkg.exported_at.replace(/[-: ]/g, "").slice(0, 12)}.json`;
}

// APK 内：调原生分享面板（微信/QQ/保存到文件），不走浏览器下载
function shareSyncPackage(pkg) {
  AndroidBridge.shareSync(syncFileName(pkg), JSON.stringify(pkg, null, 2));
  showToast(t("sync_shared_toast"), t("sync_shared_sub"));
}

function downloadSyncPackage(pkg) {
  const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = syncFileName(pkg);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

$("#btn-sync-export").onclick = async () => {
  try {
    const pkg = await API.syncExport();
    if (pkg.saved_path) {
      // 电脑桌面版：后端已把文件直接写进"下载"文件夹，不再走浏览器下载
      flashMsg($("#sync-msg"));
      $("#sync-msg").textContent = tf("sync_saved", { p: pkg.saved_path });
      showToast(t("sync_exported_toast"), pkg.saved_path);
    } else if (window.AndroidBridge) {
      // APK：直发微信等（系统分享面板）
      shareSyncPackage(pkg);
      flashMsg($("#sync-msg"));
      $("#sync-msg").textContent = t("sync_shared_sub");
    } else {
      downloadSyncPackage(pkg);
      flashMsg($("#sync-msg"));
      $("#sync-msg").textContent = t("sync_exported");
    }
    refreshSyncState();
  } catch (e) {
    await uiAlert(t("sync_fail") + (e && e.message ? `：${e.message}` : ""));
  }
};

$("#btn-sync-import").onclick = () => $("#sync-file").click();
$("#sync-file").onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  let pkg;
  try {
    pkg = JSON.parse(await f.text());
  } catch (_) {
    return uiAlert(t("sync_bad_file"));
  }
  importSyncObject(pkg);
};

// 导入一个校验过的同步包对象（文件选择器和微信"用日程助手打开"共用）
async function importSyncObject(pkg) {
  if (!pkg || pkg.kind !== SYNC_KIND || !pkg.data || !Array.isArray(pkg.data.events)) {
    return uiAlert(t("sync_bad_file"));
  }
  const nEvents = pkg.data.events.length;
  const nLists = Array.isArray(pkg.data.memos) ? pkg.data.memos.length
    : Array.isArray(pkg.data.longterms) ? pkg.data.longterms.length : 0;
  const meta = { time: pkg.exported_at || "?", v: pkg.version ?? 0, n: nEvents, m: nLists };
  const s = await API.getSettings();
  const msg = syncDirty(s) ? tf("sync_confirm_dirty", meta) : tf("sync_confirm", meta);
  const ok = await uiConfirm({ title: t("sync_import"), msg, danger: true });
  if (!ok) return;
  try {
    const r = await API.syncImport(pkg);
    if (!r.ok) return uiAlert(r.errors.join("\n"));
    flashMsg($("#sync-msg"));
    $("#sync-msg").textContent = tf("sync_done", { n: nEvents, m: nLists });
    refreshSyncState();
    await loadEvents();
    loadMemos();
  } catch (err) {
    await uiAlert(t("sync_fail") + (err && err.message ? `：${err.message}` : ""));
  }
}

// APK 内：微信"用其他应用打开→日程助手"把同步包 base64 传进来
window.__sbReceiveSharedFile = (b64) => {
  try {
    const text = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    importSyncObject(JSON.parse(text));
  } catch (_) {
    uiAlert(t("sync_bad_file"));
  }
};

/* ---------- 手机扫码同步（PC 端显示二维码；APK 端扫码后与电脑双向直连） ---------- */
let qrSyncActive = false;
let qrSyncPoll = null;
let qrLastEvent = "";

function qrSetStatus(text, kind) {
  const el = $("#qr-status");
  if (!el) return;
  el.textContent = text || "";
  el.className = "qr-status" + (kind ? " " + kind : "");
}

async function startQrSyncSession(ip) {
  qrSyncActive = false;
  clearInterval(qrSyncPoll);
  qrLastEvent = "";
  qrSetStatus(t("qr_starting"), "");
  try {
    const r = await API.qrSyncStart(ip || "");
    if (!r || !r.ok) {
      qrSetStatus(((r && r.errors) || []).join("；") || t("qr_fail"), "bad");
      return;
    }
    $("#qr-box").innerHTML = r.qr_svg || "";
    $("#qr-url").textContent = r.url || "";
    const ips = r.ips || [];
    $("#qr-ip-row").classList.toggle("hidden", ips.length <= 1);
    $("#qr-ip").innerHTML = ips.map(x =>
      `<option value="${escapeHtml(x)}"${x === r.ip ? " selected" : ""}>${escapeHtml(x)}</option>`).join("");
    qrSetStatus(t("qr_wait"), "");
    qrSyncActive = true;
    qrSyncPoll = setInterval(pollQrSync, 1500);
  } catch (_) {
    qrSetStatus(t("ai_net_err"), "bad");
  }
}

async function pollQrSync() {
  if (!qrSyncActive) return;
  let st;
  try { st = await API.qrSyncStatus(); } catch (_) { return; }
  if (!st || !st.ok) return;
  if (!st.active) {
    qrSetStatus(t("qr_expired"), "warn");
    clearInterval(qrSyncPoll);
    qrSyncActive = false;
    return;
  }
  if (st.last_event && st.last_event !== qrLastEvent) {
    qrLastEvent = st.last_event;
    if (st.last_event === "info") {
      qrSetStatus(t("qr_phone_found"), "");
    } else if (st.last_event === "export") {
      qrSetStatus(t("qr_done_export"), "ok");
      refreshSyncState();
    } else if (st.last_event === "import") {
      qrSetStatus(t("qr_done_import"), "ok");
      refreshSyncState();
      loadEvents();
      loadMemos();
    }
  }
}

function openQrSync() {
  $("#settings-mask").classList.add("hidden");  // 避免两个弹窗叠在一起透出文字
  $("#qr-mask").classList.remove("hidden");
  startQrSyncSession("");
}

function closeQrSync(stopServer) {
  qrSyncActive = false;
  clearInterval(qrSyncPoll);
  $("#qr-mask").classList.add("hidden");
  $("#settings-mask").classList.remove("hidden");  // 关闭二维码后回到设置弹窗
  if (stopServer !== false) {
    try { API.qrSyncStop(); } catch (_) { /* 忽略 */ }
  }
}

$("#btn-qr-sync-pc").onclick = openQrSync;
$("#btn-qr-close").onclick = () => closeQrSync(true);
$("#qr-mask").onclick = (e) => { if (e.target === e.currentTarget) closeQrSync(true); };
$("#qr-ip").onchange = () => startQrSyncSession($("#qr-ip").value);

/* --- APK 端：拍照识别二维码 → 直接连电脑局域网服务，双向同步 --- */
let qrPeer = null;
let jsqrPromise = null;

function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  if (!jsqrPromise) {
    jsqrPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "static/vendor/jsQR.js";
      s.onload = () => (window.jsQR ? resolve(window.jsQR) : reject(new Error("jsQR missing")));
      s.onerror = () => { jsqrPromise = null; reject(new Error("jsQR load failed")); };
      document.head.appendChild(s);
    });
  }
  return jsqrPromise;
}

function imageFromFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad image")); };
    img.src = url;
  });
}

async function decodeQrFromFile(file) {
  const jsQR = await loadJsQR();
  const img = await imageFromFile(file);
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const maxSide = 1000;
  const scale = Math.min(1, maxSide / Math.max(iw, ih));
  const w = Math.max(1, Math.round(iw * scale)), h = Math.max(1, Math.round(ih * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const res = jsQR(imgData.data, w, h);
  return res && res.data ? res.data : "";
}

function parseQrSyncUrl(text) {
  try {
    const u = new URL(text);
    if (u.protocol !== "http:" || u.pathname !== "/sync") return null;
    const token = u.searchParams.get("t");
    if (!token) return null;
    return { base: u.origin, token };
  } catch (_) { return null; }
}

async function qrFetch(url, opts = {}, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try { return await fetch(url, { ...opts, signal: ctrl.signal }); }
  finally { clearTimeout(timer); }
}

function qrPhoneMsg(text, kind) {
  const el = $("#qr-phone-msg");
  if (!el) return;
  el.textContent = text || "";
  el.className = "qr-phone-msg" + (kind ? " " + kind : "");
}

function closeQrPhone() {
  $("#qr-phone-mask").classList.add("hidden");
  qrPeer = null;
}

function setQrPhoneBusy(busy) {
  $("#btn-qr-pull").disabled = busy;
  $("#btn-qr-push").disabled = busy;
}

function showQrPhoneModal() {
  if (!qrPeer) return;
  const s = LocalStore.getSettings();
  const phone = {
    version: Number(s.sync_version) || 0,
    dirty: Boolean(s.sync_dirty),
    events: LocalStore.getEvents().length,
    memos: LocalStore.getMemos().length,
  };
  qrPeer.phone = phone;
  const pc = qrPeer.info || {};
  const side = (title, d) => `<div class="qr-side"><div class="qr-side-h">${escapeHtml(title)}</div>
    <div class="qr-side-meta">${escapeHtml(tf("qr_ver_fmt", { v: d.version || 0 }))}${d.dirty ? " · " + escapeHtml(t("qr_dirty")) : ""}</div>
    <div class="qr-side-meta">${escapeHtml(tf("qr_count_fmt", { e: d.events || 0, l: d.memos ?? d.longterms ?? 0 }))}</div></div>`;
  $("#qr-phone-info").innerHTML = side(t("qr_pc_side"), pc) + side(t("qr_phone_side"), phone);
  qrPhoneMsg("", "");
  setQrPhoneBusy(false);
  $("#qr-phone-mask").classList.remove("hidden");
}

$("#btn-qr-sync").onclick = () => $("#qr-scan-file").click();
$("#qr-scan-file").onchange = async (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = "";
  if (!f) return;
  let text = "";
  try {
    text = await decodeQrFromFile(f);
  } catch (_) {
    await uiAlert(t("qr_scan_fail"));
    return;
  }
  if (!text) { await uiAlert(t("qr_scan_fail")); return; }
  const parsed = parseQrSyncUrl(text);
  if (!parsed) { await uiAlert(t("qr_scan_bad")); return; }
  let info = null;
  try {
    const resp = await qrFetch(`${parsed.base}/info?t=${encodeURIComponent(parsed.token)}`, {}, 8000);
    info = await resp.json();
  } catch (_) { info = null; }
  if (!info || !info.ok) { await uiAlert(t("qr_conn_fail")); return; }
  qrPeer = { base: parsed.base, token: parsed.token, info };
  showQrPhoneModal();
};

$("#btn-qr-phone-cancel").onclick = closeQrPhone;
$("#qr-phone-mask").onclick = (e) => { if (e.target === e.currentTarget) closeQrPhone(); };

// ⬇ 电脑 → 手机：拉取电脑同步包并整体覆盖手机数据
$("#btn-qr-pull").onclick = async () => {
  if (!qrPeer) return;
  if (qrPeer.phone && qrPeer.phone.dirty) {
    const ok = await uiConfirm({ title: t("qr_phone_title"), msg: t("qr_confirm_pull_dirty"), danger: true });
    if (!ok) return;
  }
  setQrPhoneBusy(true);
  qrPhoneMsg(t("qr_syncing"), "");
  try {
    const resp = await qrFetch(`${qrPeer.base}/export?t=${encodeURIComponent(qrPeer.token)}`, {}, 20000);
    const pkg = await resp.json().catch(() => null);
    if (!resp.ok || !pkg || pkg.kind !== SYNC_KIND) {
      qrPhoneMsg((pkg && pkg.errors && pkg.errors.join("；")) || t("qr_sync_fail"), "bad");
      setQrPhoneBusy(false);
      return;
    }
    const r = await API.syncImport(pkg);
    if (!r || !r.ok) {
      qrPhoneMsg(((r && r.errors) || []).join("；") || t("qr_sync_fail"), "bad");
      setQrPhoneBusy(false);
      return;
    }
    await loadEvents();
    loadMemos();
    refreshSyncState();
    const done = tf("qr_pull_done", { e: r.events, l: r.memos ?? r.longterms ?? 0 });
    qrPhoneMsg(done, "ok");
    showToast(done, "");
    setTimeout(closeQrPhone, 1300);
  } catch (err) {
    qrPhoneMsg(t("qr_conn_fail"), "bad");
    setQrPhoneBusy(false);
  }
};

// ⬆ 手机 → 电脑：生成手机同步包上传给电脑（整体覆盖电脑数据）
$("#btn-qr-push").onclick = async () => {
  if (!qrPeer) return;
  if (qrPeer.info && qrPeer.info.dirty) {
    const ok = await uiConfirm({ title: t("qr_phone_title"), msg: t("qr_confirm_push_dirty"), danger: true });
    if (!ok) return;
  }
  setQrPhoneBusy(true);
  qrPhoneMsg(t("qr_syncing"), "");
  try {
    // 先不增加本地版本/清 dirty：等电脑确认收到再提交（网络失败可安全重试）
    const pkg = LocalStore.buildPackage ? LocalStore.buildPackage() : await LocalStore.exportPackage();
    const resp = await qrFetch(`${qrPeer.base}/import?t=${encodeURIComponent(qrPeer.token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(pkg),
    }, 20000);
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data || !data.ok) {
      qrPhoneMsg((data && data.errors && data.errors.join("；")) || t("qr_sync_fail"), "bad");
      setQrPhoneBusy(false);
      return;
    }
    if (LocalStore.commitExport) await LocalStore.commitExport(pkg.version);
    refreshSyncState();
    const done = tf("qr_push_done", { e: data.events, l: data.memos ?? data.longterms ?? 0 });
    qrPhoneMsg(done, "ok");
    showToast(done, "");
    setTimeout(closeQrPhone, 1300);
  } catch (err) {
    qrPhoneMsg(t("qr_conn_fail"), "bad");
    setQrPhoneBusy(false);
  }
};

/* ---------- 电脑端左侧栏折叠（状态记在本地，下次打开保持） ---------- */
const SIDEBAR_KEY = "schedule_buddy_sidebar_collapsed";
function setSidebarCollapsed(collapsed, persist) {
  document.body.classList.toggle("sidebar-collapsed", !!collapsed);
  if (persist) {
    try { localStorage.setItem(SIDEBAR_KEY, collapsed ? "1" : ""); } catch (_) { /* 忽略 */ }
  }
}
$("#btn-sidebar-collapse").onclick = () => setSidebarCollapsed(true, true);
$("#btn-sidebar-open").onclick = () => setSidebarCollapsed(false, true);
try {
  if (localStorage.getItem(SIDEBAR_KEY) === "1") setSidebarCollapsed(true, false);
} catch (_) { /* 忽略 */ }

/* ---------- 启动 ---------- */
$("#day-picker").value = todayStr();
if ("Notification" in window && Notification.permission === "default") {
  Notification.requestPermission();
}
(async () => {
  // 先探测运行形态（电脑版 Flask / 手机版本地），再取设置渲染，避免闪一下默认界面
  await API.init();
  if (API.isLocal() && navigator.storage && navigator.storage.persist) {
    // 申请持久存储：降低手机系统在存储紧张时清掉 IndexedDB 的风险
    navigator.storage.persist().catch(() => {});
  }
  try {
    const s = await API.getSettings();
    lang = s.language === "en" ? "en" : "zh";
    bgVersion = s.background ? "1" : "";
    iconVersion = s.icon ? "1" : "";
    applyCardAlpha(s.card_alpha);
  } catch (_) { /* 用默认值 */ }
  applyLang();
  applyBackground();
  applyIconPreview();
  refreshSyncState();
  await loadEvents();
  loadMemos();
})();
setInterval(pollReminders, 30000);
setTimeout(pollReminders, 1500);
// 心跳：浏览器模式下页面全部关闭后服务端会自动退出；桌面窗口模式和本地模式不依赖它
const beat = () => API.heartbeat();
beat();
setInterval(beat, 5000);

/* ---------- 外部写入自动刷新（其他窗口/设备写入后自动更新列表） ----------
 * 切回窗口 / 窗口重新可见 / 每 15 秒轻量比对一次；只有数据真的变了才重渲染，
 * 且弹窗打开、正在输入、拖拽中时跳过，避免打断正在进行的编辑。 */
async function refreshIfChanged() {
  if (document.visibilityState === "hidden") return;
  if (!$("#modal-mask").classList.contains("hidden")) return;
  if (!$("#memo-modal-mask").classList.contains("hidden")) return;
  const tag = (document.activeElement && document.activeElement.tagName) || "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  if (typeof touchDrag !== "undefined" && touchDrag && touchDrag.active) return;
  try {
    const [ev, mm] = await Promise.all([API.loadEvents(), API.getMemos()]);
    const sig = JSON.stringify([ev.events, mm.memos]);
    if (sig === JSON.stringify([events, memos])) return;
    events = ev.events;
    memos = mm.memos;
    render();
    renderMemos();
  } catch (_) { /* 静默 */ }
}
setInterval(refreshIfChanged, 15000);
window.addEventListener("focus", refreshIfChanged);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") refreshIfChanged();
});
