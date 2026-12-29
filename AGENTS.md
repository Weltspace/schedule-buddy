# AGENTS.md — 给 AI 协作者的项目说明书

> 本项目 2026-12-29 重构：目录为 `app/ + web/ + tools/`，功能上用「备忘录（标题 + 一段主文本）」替换了原「长期任务」。请先读完本文件再动代码。

## 1. 项目概览

**日程助手 Schedule Buddy**：Windows 桌面单机工具（Python Flask API + pywebview 窗口 + 原生 HTML/CSS/JS，无框架、无构建步骤）。同一份前端也打包成安卓 WebView APK（离线，本地 IndexedDB）。

- 仅 Windows 桌面端（pywebview/winforms、winotify、pystray、vbs 启动链）；手机端只做 APK，**没有 PWA/网页版**（不要恢复）。
- 数据全部存本地 JSON：`data/schedule.json`、`data/settings.json`；AI Key 只保存在设置文件中。
- 目标用户是自己用（中文交流），不是通用商业产品；改动应保持精简、克制。

## 2. 运行 / 构建（在项目根目录执行）

```bash
# 语法检查
./runtime/python.exe -m py_compile app/app.py app/storage.py app/ai.py app/media.py app/notifier.py tools/web_assets.py tools/make_apk.py tools/make_zip.py

# 启动桌面版（带控制台）；日常入口是双击 start_schedule_buddy.vbs
./runtime/python.exe app/app.py

# 仅启动 Flask（测试用，可换端口）
SCHEDULE_BUDDY_PORT=5299 ./runtime/python.exe -c "import sys; sys.path.insert(0, 'app'); import app; app.app.run(host='127.0.0.1', port=5299, debug=False, use_reloader=False)"

# 重新打安卓 APK（前端/Android 壳改动后必须重打；依赖 E:\android-build 或 SB_ANDROID_HOME）
./runtime/python.exe tools/make_apk.py        # 产物 dist/ScheduleBuddy-v3.2.apk

# 打 Windows 便携 zip
./runtime/python.exe tools/make_zip.py        # 产物 dist/ScheduleBuddy-v3.2-windows-portable.zip
```

- `runtime/python312._pth` 已含 `../app`，启动脚本 VBS/BAT 指向 `app\app.py`。系统 Python 运行时需先 `sys.path.insert(0, 'app')` 或设置 PYTHONPATH。
- 重复启动不会报错（5217 端口被占用会尝试拉起已有窗口）。关闭窗口 = 隐藏到托盘，真正退出走托盘菜单。
- 当前 APK：`versionCode 17 / versionName "3.2"`。

## 3. 目录结构与路径耦合

```text
├─ app/
│  ├─ app.py          Flask 路由、桌面窗口、托盘、心跳、提醒、同步二维码服务
│  ├─ ai.py           AI 服务商/格式、助手工具循环、周/月分析聚合
│  ├─ storage.py      JSON 数据层（线程锁、原子写、memos/events/settings、同步包）
│  ├─ media.py        背景图/图标、托盘与快捷方式重建
│  └─ notifier.py     Windows 通知封装（winotify）
├─ web/
│  ├─ index.html      全部 UI 的唯一 HTML（桌面与 APK 共用）
│  └─ static/         style.css / main.js / api.js
│     ├─ local/       storage.js / ai.js（APK 离线模式孪生实现）
│     ├─ vendor/      jsQR.js（扫码同步按需加载）
│     └─ icons/       icon-512.png（APK 默认图标来源）
├─ tools/
│  ├─ web_assets.py   APK 需要打包的 web 文件清单 WEB_FILES
│  ├─ make_apk.py     拷前端→Gradle→zipalign→apksigner
│  └─ make_zip.py     打便携 zip（排除 tools/data/dist/android 等）
├─ android/           WebView 壳工程（signing.properties/local.properties 不入库）
├─ runtime/           便携 Python 3.12 + 依赖（不入库）
├─ data/              用户数据（不入库）
├─ start_schedule_buddy.vbs / start_schedule_buddy_console.bat
├─ install_requirements.bat / requirements.txt / icon_default.ico
└─ README.md / README.zh-CN.md / AGENTS.md / LICENSE / .gitignore
```

**路径约定（移动文件前必读）**：
- `app/app.py`：`BASE_DIR = 项目根`；`WEB_DIR = BASE_DIR/web`；Flask 显式 `static_folder=WEB_DIR/static`，`/` 返回 `WEB_DIR/index.html`。
- `app/storage.py`：`DATA_DIR = 项目根/data`；**`data/` 必须在项目根**（备份 = 复制 data）。
- `app/media.py`：默认 `icon_default.ico`、`start_schedule_buddy.vbs`、快捷方式工作目录都锚定项目根；移动目录后首次启动会自动重建快捷方式。**Windows 按路径缓存图标**：换默认图标时必须换新文件名（不要原地覆盖同名 ico，也不要改回 `icon.ico`），否则快捷方式/任务栏仍显示旧图。
- `tools/*.py`：根目录 = `tools` 的上一级；`make_apk.py` 显式把 `tools/` 与 `app/` 加进 `sys.path`，从 `web/` 拷 `WEB_FILES` 到 `android/app/src/main/assets/www/`；默认图标取 `web/static/icons/icon-512.png`（优先用 `data/icons/` 最新自定义图标）。
- 便携 zip 打包后根目录仍保持 `start_schedule_buddy.vbs` + `runtime/` + `app/app.py` 的相对关系；`tools/` 不打进便携包。
- 改前端文件清单要同步：`tools/web_assets.py`（APK 资产）以及 `web/index.html` 的 script/link 引用。

## 4. 数据格式（storage.py 负责原子写 + `_lock`）

### data/schedule.json

```jsonc
{
  "events": [{
    "id": "d35e...", "title": "团队周会", "date": "2026-09-26", "time": "14:00",
    "remind_minutes": 15, "notes": "", "done": false,
    "category": "其他"            // 遗留字段：UI 无分类体系，新事件固定“其他”
  }],
  "reminded": ["event_id..."],     // 已提醒标记，过期超 10 分钟静默跳过
  "memos": [{
    "id": "2f9dcc87a1f9",
    "title": "读书",
    "text": "《马斯克传》\n《未来简史》",   // 唯一的主文本（可多行）；没有子条目/勾选/截止日期
    "updated_at": "2026-12-29"           // 仅日期 YYYY-MM-DD；创建/修改时刷新为当天
  }]
}
```

- **备忘录语义**：每条备忘录 = 标题（≤100 字）+ 一段主文本（`text`，≤5000 字，可多行）+ 自动日期 `updated_at`；无子条目、无勾选、无截止日期、无进度条；不用就删除；卡片支持拖拽排序（纯排序不刷新日期）。
- **旧数据迁移**：`storage.load()` / 本地 `LocalStore.init()` 自动兼容三种旧格式并转成 `memos`：① 旧 `longterms`（`milestones` 按行合并进 `text`，`created_at` 日期作为 `updated_at`）；② 2026-12-29 过渡版的 `memos[].items`（按行合并进 `text`）；③ 已是 `text` 结构则只规范化。保留 id、标题、文本与日期，真实数据已无损迁移（8 条备忘录）。
- **同步包**：`SYNC_KIND = "schedule-buddy-sync"`。canonical `data.memos`；`import_sync_package` 同时接受新 `memos` 包、过渡版 `memos[].items` 包与旧 `longterms` 包（自动合并成 `text`）。导出时额外附带由 `memos` 主文本按行生成的 `longterms` 镜像，QR `/info`、`/import` 返回同时带 `memos` 与 `longterms` 数量别名——仅用于旧版 v2.1 APK 过渡兼容，重装新版后统一用 `memos`。**不要把这层兼容误当成旧功能还在。**
- `storage._mark_sync_dirty()` 在 `save()` 内调用（已持 `_lock`），只能直接写 settings 文件，**绝不能调 `update_settings`（会重入 `_lock` 死锁）**。

### data/settings.json

关键字段：`language`、`background`、`icon`、`card_alpha`、`sync_version`、`sync_dirty`、`ai_provider`、`ai_profiles`（每个服务商独立 `api_key/model/base_url/format`）、`ai_api_key`/`ai_model`（镜像兼容）、`ai_key_status`/`ai_key_checked_at`。

**Key 保密硬规矩**：
- API Key 原文绝不进代码、日志、API 响应、报错信息。
- `GET /api/settings` 走 `storage.public_settings()`：移除 `ai_api_key` 与 `ai_profiles`，只返回 `ai_key_set`、`ai_key_hint`（头尾各 4 位掩码）、`ai_profiles_brief`；`PUT /api/settings` 响应也不回传 key。
- `_write_settings()` 原子写主文件后同步写 `data/settings.json.bak`；主文件损坏/被清空时回退读备份。粘贴 Key 先过 `normalize_api_key()`。
- 新增设置字段必须同步更新 `storage.update_settings` 白名单，并保持不回传 key。

## 5. 后端 API（app.py）

| 方法/路径 | 作用 |
|---|---|
| GET/POST/PUT/DELETE `/api/events[/<id>]` | 日程 CRUD |
| POST `/api/heartbeat` | 前端 5s 心跳（浏览器回退模式超时退出） |
| POST `/api/reminders/poll` | 前端 30s 轮询到期提醒 |
| GET/PUT `/api/settings` | 设置读写（key 打码见 §4） |
| GET/POST `/api/memos`、PUT/DELETE `/api/memos/<id>` | 备忘录 CRUD（`{title, text}`） |
| PUT `/api/memos/reorder` | 备忘录排序 `{order:[id...]}` |
| GET `/api/sync/export`、POST `/api/sync/import` | 同步包导出/导入（整体覆盖） |
| POST `/api/sync/qr/start`、GET `/api/sync/qr/status`、POST `/api/sync/qr/stop` | 电脑端扫码同步临时局域网服务（随机端口+一次性 token+SVG 二维码，TTL 600s） |
| GET/POST/DELETE `/api/background`、`/api/icon[...]` | 背景图与图标 |
| GET `/api/ai/status`、POST `/api/ai/test` | AI 配置状态（脱敏）与连通性验证 |
| POST `/api/ai/chat` | AI 助手对话；body `{messages, include_memos}`，工具循环直接改数据 |
| POST `/api/ai/analyze` | 周/月分析；body `{scope:"week"|"month", include_memos}`，点按钮才调用 |
| POST `/api/ai/analyze/chat` | 分析追问；body `{question, history, scope, include_memos}`，复用 10 分钟内聚合缓存（缓存键含 scope + include_memos） |

- **已移除**：`/api/stats`、`/api/reports/weekly`、`/api/reports/overall`、`/api/longterms*`、`/manifest.json`、`/sw.js`、所有 PWA 支持；不要恢复。
- 所有写请求过 CSRF Origin 同源检查；默认只监听 `127.0.0.1`（`SCHEDULE_BUDDY_LAN=1` 才开局域网，无鉴权）。
- 临时扫码服务 `_QrSyncHandler` 提供 `/info`、`/export`、`/import`（全部要求 `?t=token`，CORS 放行，请求不刷 app.log）。

## 6. AI 模块（ai.py 与 web/static/local/ai.js 孪生）

### 6.1 多服务商 / 多 API 格式
- `PROVIDERS`：智谱 GLM、Anthropic Claude、Google Gemini、DeepSeek、OpenAI、月之暗面 Kimi、阿里云百炼、硅基流动、OpenRouter、本地 Ollama、自定义。
- `AI_FORMATS`：`chat`（OpenAI 兼容 `/chat/completions`）、`anthropic`（`/v1/messages`）、`google`（`generateContent`）；`_resolve_endpoint` 按格式拼 endpoint，兼容旧完整 URL。
- 设置页字段：服务商下拉 → API 格式 → Base URL（留空用默认，placeholder 显示默认）→ API Key → 模型输入框+datalist（可填任意模型名）。**没有「模型列表 / 添加模型」UI（已按用户要求删除，不要再加）；只有一个主按钮「保存并验证」**。
- 默认智谱模型 `glm-5.3-flash`。错误分类：`no_key/key_invalid/rate_limited/balance/network/config_error/api_error/bad_response`；429 自动等 5s 重试最多 2 次。
- 调用只依赖标准库（Python 用 `urllib`；本地模式用 fetch 或 AndroidBridge 异步原生桥 `httpPostAsync`，避免 WebView CORS/卡死）。

### 6.2 助手工具（9 个 = 5 日程 + 4 备忘录）
工具名：`list_events/add_event/update_event/mark_event_done/delete_event` + `list_memos/add_memo/update_memo/delete_memo`。
- 助手只按标题/id 定位备忘录（精确优先、唯一包含兜底），直接读写整段主文本；**没有条目/子任务工具**。
- 删除备忘前要求助手先向用户确认（用户已明确要求删除时可直接执行）；`QUERY_TOOLS = ["list_events","list_memos"]`，连续 2 轮只查询无改动时在工具结果里催促执行；声称完成但 `actions` 为空时打回重做一次。
- **读取备忘录开关（默认关闭）**：`chat(history, include_memos=False)`；`_assistant_overview(include_memos)` 只在开启时注入 `memos`（`id/title/text/updated_at`），关闭时不注入。系统提示词要求：未开启且用户未明确提到备忘录时，不要主动查询/提及备忘录；用户明确要管理备忘录时工具仍可用。
- **AI 助手视图无读取备忘录开关（2026-12-29 移除）**：AI 助手发送时固定传 `include_memos=false`，不自动注入备忘内容；用户明确说「读一下备忘录」时助手仍可调用 `list_memos` 等工具。AI 分析页保留 `#air-memo-toggle`；`static/api.js` 的 HttpAPI/LocalAPI 仍要透传 `include_memos`。

### 6.3 AI 分析（仅周 / 月）
- `SCOPES = ("week", "month")`；**「长期分析」已删除，不要恢复**。`_aggregate(scope, include_heatmap=False, include_memos=False)`：
  - 公共字段：`scope/generated_at/today/streak/backlog/overdue_events/upcoming_7_days`；`backlog = {overdue_events, total}`（只算逾期日程）。
  - week：`cards/rate/prev_rate/delta_pts/days/prev_week_*`；month：`cards/rate/prev_rate/delta_pts/active_days/weeks`。
  - `include_memos=True` 时才加 `memos: [{title, text, updated_at}]`；`include_heatmap=True` 才加 `heatmap`（只给前端画图，不进模型提示词）。
- 提示词要求严格 JSON：`{summary, findings[3], suggestions[{title, detail}]}`，必须引用真实任务/备忘标题或数字；没有 `memos` 时不得编造备忘录内容。
- 前端 `#air-memo-toggle` 在分析顶部控制栏，默认关；`analyze`、`analyze_chat` 都带 `include_memos`；追问沿用当前开关状态。分析结果渲染只保留：结论 → 4 张数字卡 → 关键发现/建议（可交给 AI 助手）→ 逾期日程 + 未来 7 天 → 周/月图表（热力图仅 month）→ 追问。
- `static/local/ai.js` 是 `ai.py` 的孪生实现，任何工具 schema、提示词、聚合字段、开关参数改动必须两边同步。

## 7. 前端约定与 UI 决策

- **i18n**：所有文本走 `web/static/main.js` 的 `I18N.zh / I18N.en` + HTML 的 `data-i18n` / `data-i18n-ph`。**新增 UI 文案必须两个词典都加**，漏了会显示键名。
- **视图**：日程表（`view-day`，标签 `tab_day` = 日程表 / Schedule）、备忘录（`view-memo`，`#memo-list`）、AI 助手（`view-ai`）、AI 分析（`view-air`）。`render()` 切换；AI 两个视图加 `body.no-new` 隐藏新建按钮；备忘录视图下 `#btn-new` 文案变为「＋ 新建备忘」。
- **备忘录 UI**：卡片 `.memo-card`（`data-memo`）= 标题 + `.memo-date` + `.memo-text`（`white-space: pre-wrap` 保留换行）；无子条目/checkbox/进度条/截止日期。点铅笔或双击标题进入**卡片内就地编辑**：原 `.memo-title`/`.memo-text` 隐藏，原位换成 `.memo-edit-title` input 与 `.memo-edit-text` 自动增高 textarea，底部 取消/保存（不再有 `.memo-edit-box` 附加编辑区）；编辑中卡片加 `.editing`，禁用拖拽与行级左滑。新建弹窗 `#memo-modal-mask` 含标题 + `#memo-m-text` 正文；删除前 `uiConfirm`；空状态整块可点即新建。卡片操作 `.memo-actions` 悬停/聚焦浮现（触屏左滑 `.swiped` 浮现）。
- **拖拽排序**：只拖拽整张备忘卡片，代码在 `main.js`「拖拽排序」段（桌面 HTML5 drag 事件 + 触屏 Touch 事件 + FLIP + 边缘自动滚动）；`commitDrag` 调用 `API.reorderMemos`，**没有条目拖拽**。**不要改成只用 Pointer 事件**（安卓 WebView 会掐断 pointer 流；历史踩坑）。
- **触屏模式**（`body.touch-mode`）：多重激活（媒体查询 / `?touch=1` / 真实触控 / `body.apk-mode` 的 MutationObserver）。窄屏底部标签栏固定；顶部下拉呼出 `#quick-tray`（`#qt-event`、`#qt-memo`、`#qt-settings`）；行级左滑用 `ROW_SEL = ".event-card, .memo-card"`；隐藏操作按钮必须同时 `pointer-events: none`。
- **弹窗**：禁止原生 `confirm()/alert()`，统一 `uiConfirm` / `uiAlert`（彩点：红=危险，蓝=确认，黄=提醒）。设置弹窗（540px，分组卡片 `.set-section`）包含：语言与外观、AI 功能、数据同步；**没有 PWA「安装到桌面」区块**。按钮层级：主操作 `.btn.primary` 实心蓝；次级 `.btn.soft`；取消 `.btn.ghost`。
- **桌面布局**：左侧可收起侧栏（`--sidebar-w:116px`，`C|` / `|D` 贴边把手，状态存 `localStorage["schedule_buddy_sidebar_collapsed"]`）；无顶栏横条、无侧栏品牌行；`#btn-new` 左对齐；`main .view{max-width:1060px}`；`#view-ai{height:calc(100vh - 28px)}`、`#view-air{min-height:calc(100vh - 28px)}`。
- **AI 输入**：`#ai-input`、`#air-input` 为自动增高 textarea（1–5 行）；桌面 Enter 发送 / Shift+Enter 换行，触屏回车换行；IME 选词中（`isComposing || keyCode===229`）不发送；`#ai-input` 无 placeholder；欢迎语简短；**没有提示词胶囊/快捷指令 chips**（已删除，不要再加）。
- **AI 开关样式**：`.memo-toggle` 按钮尺寸/圆角与 `.btn.primary`（开始分析）一致（10px 18px，14px 字号，10px 圆角；手机端同为 8px 12px），默认白底，`aria-pressed="true"` + `.active` 时绿底白字；助手输入区在 `.ai-options` 行，分析顶部在 `.air-top` 行（移动端同一行不换行，已验证 390px 宽度无溢出）。
- **窗口外观**：`webview.create_window(..., text_select=True)`（否则 AI 文本无法选中复制）；DWM 设置 Win11 圆角/浅色标题栏/颜色；全局细圆角半透明滚动条。
- **已移除、不要恢复**：PWA/网页版（manifest/sw/deploy/PWA 安装 UI/`icon-192.png`）、统计/报表 UI 及 API、长期任务与长期分析、优先级、分类标签 UI、隐藏已完成筛选、模型列表胶囊、ZCode/MCP 联动、提示词胶囊。

## 8. 手机端 / APK 约定

- 本地模式（`API.init()` 探测 `/api/settings` 失败或 `?mode=local`）走 `LocalStore`（IndexedDB）+ `LocalAI`；**这是 APK 离线运行所必需的，不是 PWA 遗留**。`web/static/local/storage.js` 与 `ai.js` 是 `storage.py` / `ai.py` 的孪生文件，改任何一边必须同步另一边。
- APK 资产清单在 `tools/web_assets.py`（index.html、style.css、main.js、api.js、local/storage.js、local/ai.js、vendor/jsQR.js）；`make_apk.py` 拷贝到 `android/app/src/main/assets/www/`。`web/static/icons/icon-512.png` 只作为 APK 默认图标来源。
- 壳工程 `android/`：WebViewAssetLoader 加载 `https://appassets.androidplatform.net/assets/www/index.html`；`onShowFileChooser` + `onActivityResult` 支持 `<input type=file>`（换背景/导入同步包/扫码拍照）；原生在 `onPageFinished` 给 `body` 加 `apk-mode`（不要用 `window.AndroidBridge` 判定）；`httpPostAsync` 原生异步桥避免 AI 请求阻塞 JS 线程；`usesCleartextTraffic` + `MIXED_CONTENT_ALWAYS_ALLOW` 用于局域网扫码同步。
- `make_apk.py` 依赖 `SB_ANDROID_HOME`（默认 `E:\android-build`）下的 JDK/SDK/Gradle 与 `android/signing.properties` 指向的签名密钥；构建在 `E:\android-build\build\schedule-buddy`（ASCII 路径，避开 AGP 中文路径限制）；保留相同签名，覆盖安装数据不丢。
- 扫码同步：电脑端 `POST /api/sync/qr/start` 生成随机端口 + 一次性令牌 + segno SVG（**必须 `svg_inline(..., omitsize=True)` 才会带 viewBox 并在 CSS 缩放时居中**）；APK 端用 `jsQR` 解码后 `/info`、`/export`、`/import` 双向传输，覆盖前 `uiConfirm`。

## 9. 已知坑与注意

1. VBS 的 FSO 对中文路径 `FileExists` 返回 False：`start_schedule_buddy.vbs` 禁止用 FSO 判存在，用 `On Error` 试运行回退；相对路径仍用 `GetParentFolderName`（纯字符串安全）。
2. 便携 Python 是 embed 模式：`runtime/python312._pth` 必须包含 `../app`（本项目）及 `../` 兼容条目；改目录结构必须同步它。
3. 依赖若莫名缺失（如 werkzeug），先用 `start_schedule_buddy_console.bat` 看报错；重装用 `runtime/python.exe -m pip install --target runtime/Lib/site-packages -r requirements.txt`。
4. GLM 差异：`glm-5.3-flash` 默认最稳；带 `tool_calls` 的 assistant 消息 `content` 为空串时 glm-4.7-flash 会 400，必须省略 content 字段。
5. Git Bash 里 curl 传中文 JSON 可能编码损坏，测试 API 优先用 Python `test_client()` 或脚本。
6. 改了 `web/index.html` 需重启进程；改 `static/` 强刷即可；改了前端或 Android 壳后重新跑 `tools/make_apk.py`。
7. 数据安全：所有写操作保持原子写（tmp + os.replace）；测试写入优先 monkeypatch `storage.DATA_DIR/DATA_FILE/SETTINGS_FILE/SETTINGS_BACKUP_FILE` 到临时目录，别污染真实 `data/`；测试输出/日志不得出现 Key 原文。
8. `media.py` 有历史注释解释为什么不用 ctypes LoadImageW 改窗口图标（64 位句柄截断会覆盖 .NET 图标）——不要“优化”掉。

## 10. 改完代码怎么验证

1. **语法**：`runtime/python.exe -m py_compile app/*.py tools/*.py`；浏览器加载页面检查无 JS 报错（本机无 Node 时以浏览器为准）。
2. **后端隔离测试**：临时数据目录覆盖迁移（旧 `longterms` → `memos`）、CRUD、日期刷新、排序、删除级联、同步包新旧格式导入导出、QR `/info`/`/export`/`/import`；用桩替换 `ai._call` 验证 `include_memos=False/True` 时上下文里有无 `memos`、工具名不再含 longterm/milestone、`SCOPES == ("week","month")`。
3. **浏览器 UI**：启动 Flask-only，在桌面宽度与 390px 宽度下检查：8 条真实备忘录（标题/日期/多行主文本）正常渲染；新建（标题+主文本）、编辑标题/主文本、删除（含确认框）、日期自动更新、卡片拖拽排序；无子条目/checkbox/进度条/截止日期；AI 助手与 AI 分析「读取备忘录」默认关、切换后请求 payload 的 `include_memos` 正确；分析只显示周/月；设置弹窗无 PWA 区块；`?mode=local` 离线模式可创建/修改备忘；无横向溢出、无 JS 报错。
4. **构建**：`tools/make_zip.py` 后检查 zip 包含 `app/ web/ runtime/`、VBS 指向 `app\app.py`、不含 `tools/data/dist/android`，解压可用 `runtime\python.exe app\app.py` 启动；`tools/make_apk.py` 后检查 `dist/ScheduleBuddy-v3.2.apk` 内含 `assets/www/index.html`、`static/local/*`、`static/vendor/jsQR.js`，不含 manifest/sw。
5. **配置/安全**：`data/`、`runtime/`、`dist/`、`android/signing.properties` 不出现在 `git status`；`GET /api/settings` 与日志不含 Key 原文。
