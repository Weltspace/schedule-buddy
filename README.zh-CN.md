# 📅 日程助手 Schedule Buddy

[English](README.md) | **简体中文**

一个单机、零配置、不上传任何数据的本地日程与备忘工具。两种形态、同一套前端：**Windows 桌面软件**（双击打开独立窗口）和 **安卓 APP**（安装包直接装）。数据只存在你自己的设备上。

> 2026-12-29 重构版：目录整理为 `app/ + web/ + tools/`，原「长期任务」替换为 **备忘录（标题 + 一段主文本）**，并移除不用的 PWA/网页版、统计/报表接口与长期分析。

## ✨ 功能

- **今天**：按天查看和管理日程，支持新建 / 编辑 / 删除 / 标记完成、提前提醒。
- **备忘录**：每条备忘录 = **标题 + 一段主文本 + 自动日期** `YYYY-MM-DD`，没有子条目、勾选或截止日期。创建/修改时日期自动更新为当天；支持卡片拖拽排序；不用就删除。
- **AI 助手**：用一句话安排日程或管理备忘录（标题/主文本），支持工具调用直接增删改数据；助手默认不主动读取备忘内容，需要它看备忘时在对话里直接说（如「读一下备忘录」）。
- **AI 分析**：周分析 / 月分析两种视角，点「开始分析」才调用 AI（平时零消耗）；顶部同样有「📝 读取备忘录」开关（默认关）。复盘结果包含结论、数字卡、关键发现/下一步建议（可一键交给 AI 助手）、逾期日程与未来 7 天、精简图表和追问。
- **手机扫码同步**：同一 Wi-Fi 下，电脑显示二维码，安卓 APP 扫码即可双向同步，整体覆盖前二次确认。
- **外观**：设置里可切换中/英文、换背景图、调界面透明度；桌面端可换软件图标（托盘/快捷方式同步）。左侧导航栏可收起。
- **本地数据**：`data/schedule.json` + `data/settings.json`，复制 `data/` 即备份；AI Key 只保存在本机设置文件，不回传给前端或写入日志。

## 🚀 运行（Windows）

文件夹已自带便携 Python 运行环境 `runtime/`（约 54MB），无需安装 Python：

1. 双击根目录的 **`start_schedule_buddy.vbs`**（无控制台窗口）。
2. 排错时双击 **`start_schedule_buddy_console.bat`** 查看报错。
3. 关闭窗口只是隐藏到托盘；彻底退出请右键托盘图标 → 退出。

没有 `runtime/` 时（例如只拿源码）：双击 `install_requirements.bat` 安装依赖，然后运行 `python app\app.py`。

服务地址固定为 `http://127.0.0.1:5217`（可用环境变量 `SCHEDULE_BUDDY_PORT` 覆盖）。

## 📁 目录结构

```text
2026-12-29/
├─ app/                 # Python 后端：app.py（Flask+窗口+托盘）、ai.py、storage.py、media.py、notifier.py
├─ web/                 # 前端：index.html + static/（main.js、style.css、api.js、local/、vendor/jsQR.js、icons/）
├─ tools/               # 构建脚本：web_assets.py、make_apk.py、make_zip.py
├─ android/             # 安卓 WebView 壳工程（build.gradle / MainActivity 等）
├─ runtime/             # 便携 Python 3.12 + 依赖（已改 python312._pth 加入 ../app）
├─ data/                # 用户数据（schedule.json / settings.json / 背景 / 图标；logs 可删）
├─ start_schedule_buddy.vbs / start_schedule_buddy_console.bat
├─ install_requirements.bat / requirements.txt
├─ icon_default.ico / LICENSE / .gitignore
└─ README.md / README.zh-CN.md / AGENTS.md
```

`data/`、`runtime/`、`dist/`、`android/signing.properties` 已被 `.gitignore` 忽略。

## 🤖 AI 配置

设置 → AI 功能：
- 选择**服务商**（智谱 GLM、Anthropic Claude、Google Gemini、DeepSeek、OpenAI、Kimi、阿里云百炼、硅基流动、OpenRouter、本地 Ollama、自定义）。
- 选择 **API 格式**（Chat Completions `/chat/completions`、Anthropic Messages `/v1/messages`、Google Gemini `generateContent`）。
- 填 **Base URL**（留空用服务商默认，placeholder 显示默认地址）、**API Key**、**模型**（可填任意模型名）。
- 点 **「保存并验证」**（唯一主按钮，保存后自动测试连通性）。

默认服务商为智谱 GLM，默认模型 `glm-5.3-flash`；Ollama/自定义服务商允许空 Key。

## 📱 安卓 APK 与同步

- 构建（需要本机 `E:\android-build` 下的 JDK17 / Android SDK / Gradle，可用环境变量 `SB_ANDROID_HOME` 覆盖）：
  ```bash
  ./runtime/python.exe tools/make_apk.py
  ```
  产物：`dist/ScheduleBuddy-v3.2.apk`。
- 本次 APK 版本为 **3.2**（versionCode 17），请覆盖安装旧版以使用新数据结构（旧版数据会自动迁移）。
- 同一 Wi-Fi 下：电脑设置 → 数据同步 →「📱 手机扫码同步」，手机 APP 设置 →「📷 扫码同步」拍照，选择电脑→手机或手机→电脑。
- 数据同步包使用新字段 `memos`（`title/text/updated_at`）；同时附带旧 `longterms` 镜像，旧版 v2.1 APK 在重新安装新版前仍可过渡同步。

## 📦 打 Windows 便携包

```bash
./runtime/python.exe tools/make_zip.py
```

产物：`dist/ScheduleBuddy-v3.2-windows-portable.zip`（含 `runtime/`，排除 `tools/`、`android/`、`data/`、`dist/` 等）。解压后双击 `start_schedule_buddy.vbs` 即用。

## 🗂 数据格式（data/schedule.json）

```jsonc
{
  "events": [ /* 日程：id/title/date/time/remind_minutes/notes/done/category */ ],
  "reminded": [],
  "memos": [
    {
      "id": "2f9dcc87a1f9",
      "title": "读书",
      "text": "《马斯克传》\n《未来简史》",   // 唯一的主文本（可多行）
      "updated_at": "2026-09-01"           // 仅日期；创建/修改时刷新为当天
    }
  ]
}
```

旧版 `longterms` / `milestones` 以及 2026-12-29 过渡版的 `memos[].items` 会在首次加载时自动合并为单条 `memos`（保留标题、主文本、原 id 和创建日期），之后不再写回旧字段。

## 🛠 开发

```bash
# 语法检查
./runtime/python.exe -m py_compile app/app.py app/storage.py app/ai.py app/media.py app/notifier.py tools/web_assets.py tools/make_apk.py tools/make_zip.py

# 启动（带控制台）
./runtime/python.exe app/app.py

# 仅启动 Flask API 调试（无窗口/托盘）
SCHEDULE_BUDDY_PORT=5299 ./runtime/python.exe -c "import sys; sys.path.insert(0, 'app'); import app; app.app.run(host='127.0.0.1', port=5299, debug=False, use_reloader=False)"
```

详细架构、约定、AI 工具/分析说明、历史坑与检查清单见 [`AGENTS.md`](AGENTS.md)。
