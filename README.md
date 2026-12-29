# 📅 Schedule Buddy

**English** | [简体中文](README.zh-CN.md)

A local-first, zero-setup schedule and memo tool. One frontend, two forms: a **Windows desktop app** (double-click to open its own window) and an **Android APK**. Your data stays on your own devices.

> 2026-12-29 refactor: the project is now organized as `app/ + web/ + tools/`; the old "long-term tasks" feature was replaced with **Memos (title + one main text)**; the unused PWA/web build, stats/report APIs and long-term analysis were removed.

## ✨ Features

- **Today**: manage events day by day — add / edit / delete / mark done, with advance reminders.
- **Memos**: each memo is just a **title + one main text + an auto date** (`YYYY-MM-DD`) — no sub-items, checkboxes or due dates. The date updates to today whenever it is created or edited. Memo cards support drag-and-drop reordering. Delete what you no longer need.
- **AI Chat**: schedule events or manage memos (title/main text) in one sentence; tool calls modify local data directly. It does not load memo contents by default — just ask in the chat (e.g. "read my memos") when you want it to see them.
- **AI Insights**: Weekly / Monthly reviews, only called when you press **Analyze**. The same **📝 Read memos** toggle (off by default) lets you include memo contents in the review. Results include a summary, metric cards, grounded findings and actionable suggestions (one-click "Send to AI assistant"), overdue events + next 7 days, compact charts and follow-up Q&A.
- **Phone QR sync**: on the same Wi-Fi, show a QR code on the PC and scan it with the Android app for bidirectional sync (with confirmation before overwriting).
- **Appearance**: Chinese/English UI, background image, card opacity, custom desktop app icon (tray + shortcuts); the desktop sidebar can be collapsed.
- **Local data**: `data/schedule.json` + `data/settings.json`; copy `data/` to back up. AI keys stay in the local settings file and are never returned to the frontend or written to logs.

## 🚀 Run on Windows

The folder bundles a portable Python runtime in `runtime/` (~54 MB) — no Python install needed:

1. Double-click **`start_schedule_buddy.vbs`** in the project root.
2. For troubleshooting, double-click **`start_schedule_buddy_console.bat`** to see logs.
3. Closing the window hides it to the tray; exit from the tray icon menu.

Without `runtime/`: double-click `install_requirements.bat`, then run `python app\app.py`.

Server: `http://127.0.0.1:5217` (override with `SCHEDULE_BUDDY_PORT`).

## 📁 Layout

```text
2026-12-29/
├─ app/                 # Python backend: app.py (Flask + window + tray), ai.py, storage.py, media.py, notifier.py
├─ web/                 # Frontend: index.html + static/ (main.js, style.css, api.js, local/, vendor/jsQR.js, icons/)
├─ tools/               # Build tools: web_assets.py, make_apk.py, make_zip.py
├─ android/             # Android WebView shell project
├─ runtime/             # Portable Python 3.12 + dependencies (python312._pth includes ../app)
├─ data/                # User data (schedule.json / settings.json / background / icons)
├─ start_schedule_buddy.vbs / start_schedule_buddy_console.bat
├─ install_requirements.bat / requirements.txt
└─ icon_default.ico / LICENSE / .gitignore / README.md / README.zh-CN.md / AGENTS.md
```

`data/`, `runtime/`, `dist/` and `android/signing.properties` are git-ignored.

## 🤖 AI setup

Settings → AI:
- Choose a **provider** (Zhipu GLM, Anthropic Claude, Google Gemini, DeepSeek, OpenAI, Kimi, DashScope, SiliconFlow, OpenRouter, local Ollama, Custom).
- Choose an **API format** (Chat Completions, Anthropic Messages, Google Gemini).
- Enter **Base URL** (empty = provider default), **API Key**, **Model** (any model name allowed).
- Click **Save & verify** — the only primary button; it saves and runs a minimal connectivity test.

Default provider: Zhipu GLM, default model `glm-5.3-flash`. Ollama/custom providers may leave the key empty.

## 📱 Android APK & sync

Build (requires JDK 17 / Android SDK / Gradle at `E:\android-build`, or set `SB_ANDROID_HOME`):

```bash
./runtime/python.exe tools/make_apk.py
```

Output: `dist/ScheduleBuddy-v3.2.apk` (versionCode 17). Install over older versions to get the new memo data model (legacy data migrates automatically on first load).

QR sync: on the same Wi-Fi, PC Settings → Data Sync → **Phone QR sync**; Android app Settings → **Scan QR to sync**; choose PC → phone or phone → PC.

Sync packages use `memos` (`title/text/updated_at`); a legacy `longterms` mirror is still included so v2.1 APKs can keep syncing until reinstalled.

## 📦 Portable Windows ZIP

```bash
./runtime/python.exe tools/make_zip.py
```

Output: `dist/ScheduleBuddy-v3.2-windows-portable.zip` (includes `runtime/`, excludes `tools/`, `android/`, `data/`, `dist/`). Unzip and double-click `start_schedule_buddy.vbs`.

## 🗂 Data format (`data/schedule.json`)

```jsonc
{
  "events": [ /* id, title, date, time, remind_minutes, notes, done, category */ ],
  "reminded": [],
  "memos": [
    {
      "id": "2f9dcc87a1f9",
      "title": "Reading",
      "text": "Book A\nBook B",   // the one main text (multi-line allowed)
      "updated_at": "2026-09-01"  // date only; refreshes to today on create/edit
    }
  ]
}
```

Legacy `longterms` / `milestones` data and the 2026-12-29 transitional `memos[].items` format auto-merge into single-text `memos` on first load (ids, titles, main text and original dates are preserved); old fields are no longer written back.

## 🛠 Development

```bash
# Syntax check
./runtime/python.exe -m py_compile app/app.py app/storage.py app/ai.py app/media.py app/notifier.py tools/web_assets.py tools/make_apk.py tools/make_zip.py

# Run with console
./runtime/python.exe app/app.py

# Flask API only (for testing)
SCHEDULE_BUDDY_PORT=5299 ./runtime/python.exe -c "import sys; sys.path.insert(0, 'app'); import app; app.app.run(host='127.0.0.1', port=5299, debug=False, use_reloader=False)"
```

See [`AGENTS.md`](AGENTS.md) for architecture, conventions, AI tool/analysis details, known pitfalls and verification checklists.
