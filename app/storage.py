"""JSON 存储层：负责日程、备忘录、设置的读写与增删改查。"""
import json
import os
import re
import threading
import unicodedata
import uuid
from datetime import datetime

APP_DIR = os.path.dirname(os.path.abspath(__file__))
BASE_DIR = os.path.dirname(APP_DIR)
DATA_DIR = os.path.join(BASE_DIR, "data")
DATA_FILE = os.path.join(DATA_DIR, "schedule.json")
SETTINGS_FILE = os.path.join(DATA_DIR, "settings.json")
# 上一次成功写入的设置备份：主文件意外损坏/丢失时回退读取（尤其保住 API Key）
SETTINGS_BACKUP_FILE = SETTINGS_FILE + ".bak"

_lock = threading.Lock()

DEFAULT_DATA = {"events": [], "reminded": [], "memos": []}
DEFAULT_SETTINGS = {
    "language": "zh", "background": "", "icon": "", "card_alpha": "0.9",
    "sync_version": 0,     # 每导出一次同步包 +1（手机导入后记下这个版本）
    "sync_dirty": False,   # 上次同步之后本地数据有没有改过（导入覆盖前的防呆依据）
    "ai_provider": "zhipu",     # 当前 AI 服务商 id（ai.PROVIDERS 里的 id）
    "ai_key_status": "",        # 最近一次密钥验证结果："ok" / "invalid" / ""（未验证）
    "ai_key_checked_at": "",    # 最近一次验证时间 "YYYY-MM-DD HH:MM"
}

# 同步包标识（手机版 storage.js 保持一致）
SYNC_KIND = "schedule-buddy-sync"

# 提醒时间已过期超过这个秒数就静默跳过（开机后不再补弹陈年旧通知）
REMINDER_GRACE_SECONDS = 10 * 60


# ---------- API Key 清洗 / 掩码 ----------
# 智谱 Key 标准形态：32 位十六进制 + "." + 16 位字母数字（共 49 字符）。
# 只做提示/告警用途，不强制拦截——智谱以后换格式时仍能保存使用。
_API_KEY_FORMAT_RE = re.compile(r"^[0-9A-Fa-f]{32}\.[0-9A-Za-z]{16}$")
# 所有空白 + 零宽字符（从网页复制常带 BOM/零宽空格/换行）
_KEY_JUNK_RE = re.compile(r"[\s\u200b-\u200f\u202a-\u202e\u2060\ufeff]+")


def normalize_api_key(raw):
    """清洗用户粘贴的 API Key：全角转半角、去掉空白/零宽字符/引号/Bearer 前缀。

    复制 Key 时夹带换行、引号、零宽空格是"明明粘贴了却验证失败"的常见原因，
    统一在这里容错，避免把脏字符原样存进 settings.json。
    """
    s = unicodedata.normalize("NFKC", str(raw or ""))
    s = s.strip().strip("\"'`“”‘’")
    if s.lower().startswith("bearer "):
        s = s[7:]
    s = _KEY_JUNK_RE.sub("", s)
    s = s.strip("\"'`“”‘’")
    return s[:200]


def api_key_format_ok(key):
    return bool(_API_KEY_FORMAT_RE.match(str(key or "")))


def mask_api_key(key):
    """只露出头尾各 4 位，供设置页确认存的是哪一把 Key（永不回传完整 Key）。"""
    k = str(key or "")
    if not k:
        return ""
    if len(k) <= 8:
        return "•" * len(k)
    return f"{k[:4]}…{k[-4:]}"


def profiles_brief(profiles):
    """各服务商档案的脱敏概况（不含 Key 原文），设置页/状态接口共用。"""
    return {
        pid: {
            "has_key": bool(p.get("api_key")),
            "key_hint": mask_api_key(p.get("api_key", "")),
            "model": p.get("model", ""),
            "base_url": p.get("base_url", ""),
            "format": p.get("format", "chat"),
        }
        for pid, p in profiles.items()
    }


# ---------- AI 服务商档案 ----------
# 每个服务商各存一份 {api_key, model, base_url, format}，切换服务商时不会把别家的
# Key 弄丢或错发给另一家。老版本只有顶层 ai_api_key/ai_model（那时只有智谱），自动迁移为
# zhipu 档案。
# format: chat = OpenAI 兼容 Chat Completions；anthropic = Anthropic Messages；
#         google = Google Gemini generateContent（与 ai.PROVIDERS 的 format 对应）
VALID_AI_FORMATS = ("chat", "anthropic", "google")


def _clean_profile(prof):
    prof = prof if isinstance(prof, dict) else {}
    fmt = str(prof.get("format") or "chat").strip().lower()
    if fmt not in VALID_AI_FORMATS:
        fmt = "chat"
    return {
        "api_key": normalize_api_key(prof.get("api_key", "")),
        "model": str(prof.get("model") or "").strip()[:60],
        "base_url": str(prof.get("base_url") or "").strip()[:300],
        "format": fmt,
    }


def get_ai_profiles(s=None):
    """返回 {provider_id: {api_key, model, base_url, format}} 的副本（含老数据迁移）。"""
    s = s if isinstance(s, dict) else load_settings()
    raw = s.get("ai_profiles")
    if not isinstance(raw, dict):
        raw = {}
        legacy_key = normalize_api_key(s.get("ai_api_key", ""))
        legacy_model = str(s.get("ai_model") or "").strip()[:60]
        if legacy_key or legacy_model:
            raw["zhipu"] = {"api_key": legacy_key, "model": legacy_model, "base_url": ""}
    return {str(pid)[:30]: _clean_profile(prof) for pid, prof in raw.items()
            if isinstance(prof, dict)}


# ---------- 设置 ----------
def _read_settings_file(path):
    try:
        with open(path, "r", encoding="utf-8") as f:
            s = json.load(f)
        return s if isinstance(s, dict) else None
    except (json.JSONDecodeError, ValueError, OSError):
        return None


def load_settings():
    s = _read_settings_file(SETTINGS_FILE)
    if s is None:
        # 主文件损坏/被清空时回退到上次成功写入的备份，避免"设置全丢、Key 失效"
        s = _read_settings_file(SETTINGS_BACKUP_FILE)
    if s is None:
        s = {}
    out = dict(DEFAULT_SETTINGS)
    out.update(s)
    return out


def _write_settings(s):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = SETTINGS_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(s, f, ensure_ascii=False, indent=2)
    os.replace(tmp, SETTINGS_FILE)
    # 主文件落盘后同步一份最新备份（原子写本身已防写一半，这里防文件被意外清空/改坏）
    try:
        bak_tmp = SETTINGS_BACKUP_FILE + ".tmp"
        with open(bak_tmp, "w", encoding="utf-8") as f:
            json.dump(s, f, ensure_ascii=False, indent=2)
        os.replace(bak_tmp, SETTINGS_BACKUP_FILE)
    except OSError:
        pass


def record_key_check(status):
    """记录最近一次 Key 验证结果（ok / invalid），不碰 key 本身。"""
    with _lock:
        s = load_settings()
        s["ai_key_status"] = status if status in ("ok", "invalid") else ""
        s["ai_key_checked_at"] = datetime.now().strftime("%Y-%m-%d %H:%M")
        try:
            _write_settings(s)
        except OSError:
            pass


def public_settings():
    """给前端/接口看的设置：去掉所有 Key 原文，只留掩码与各服务商档案概况。"""
    s = load_settings()
    profiles = get_ai_profiles(s)
    active = str(s.get("ai_provider") or "zhipu").strip() or "zhipu"
    key = (profiles.get(active) or {}).get("api_key", "")
    s.pop("ai_api_key", None)
    s.pop("ai_profiles", None)
    s["ai_provider"] = active
    s["ai_key_set"] = bool(key)
    s["ai_key_hint"] = mask_api_key(key)
    s["ai_key_format_ok"] = api_key_format_ok(key) if (key and active == "zhipu") else True
    s["ai_profiles_brief"] = profiles_brief(profiles)
    return s


def update_settings(payload):
    with _lock:
        s = load_settings()
        prev_provider = str(s.get("ai_provider") or "zhipu").strip() or "zhipu"
        if "language" in payload:
            s["language"] = "en" if payload["language"] == "en" else "zh"
        if "background" in payload:
            s["background"] = str(payload["background"])[:100]
        if "icon" in payload:
            s["icon"] = "1" if payload["icon"] in ("1", 1, True) else ""
        if "card_alpha" in payload:
            try:
                alpha = float(payload["card_alpha"])
                s["card_alpha"] = str(round(max(0.3, min(1.0, alpha)), 2))
            except (TypeError, ValueError):
                pass
        if any(k in payload for k in ("ai_provider", "ai_base_url", "ai_api_key", "ai_model",
                                      "ai_format")):
            profiles = get_ai_profiles(s)
            pid = str(payload.get("ai_provider", prev_provider)).strip()[:30] or "zhipu"
            prof = dict(profiles.get(pid) or {})
            if "ai_api_key" in payload:
                prof["api_key"] = normalize_api_key(payload["ai_api_key"])
                # 换 Key 后旧的验证结论作废，等重新验证
                s["ai_key_status"] = ""
                s["ai_key_checked_at"] = ""
            if "ai_base_url" in payload:
                prof["base_url"] = str(payload.get("ai_base_url") or "").strip()[:300]
            if "ai_format" in payload:
                fmt = str(payload.get("ai_format") or "").strip().lower()
                if fmt in VALID_AI_FORMATS:
                    prof["format"] = fmt
            if "ai_model" in payload:
                model = str(payload.get("ai_model") or "").strip()[:60]
                if model:
                    prof["model"] = model
            profiles[pid] = _clean_profile(prof)
            s["ai_profiles"] = profiles
            if pid != prev_provider and "ai_api_key" not in payload:
                s["ai_key_status"] = ""
                s["ai_key_checked_at"] = ""
            s["ai_provider"] = pid
            active = profiles[pid]
            # 兼容旧版本与旧文档：顶层字段镜像当前服务商的配置
            s["ai_api_key"] = active["api_key"]
            s["ai_model"] = active["model"]
        if "sync_version" in payload:
            try:
                s["sync_version"] = max(0, int(payload["sync_version"]))
            except (TypeError, ValueError):
                pass
        if "sync_dirty" in payload:
            s["sync_dirty"] = bool(payload["sync_dirty"])
        _write_settings(s)
    return s


def _ensure_file():
    os.makedirs(DATA_DIR, exist_ok=True)
    if not os.path.exists(DATA_FILE):
        with open(DATA_FILE, "w", encoding="utf-8") as f:
            json.dump(DEFAULT_DATA, f, ensure_ascii=False, indent=2)


def _today_date():
    return datetime.now().strftime("%Y-%m-%d")


MEMO_TEXT_MAX = 5000


def _legacy_longterms_to_memos(longterms):
    """把旧版 longterms（目标 + 子任务）合并成一条只含主文本的备忘录。"""
    memos = []
    for lt in longterms if isinstance(longterms, list) else []:
        if not isinstance(lt, dict):
            continue
        created = str(lt.get("created_at") or "")
        updated = created[:10] if re.match(r"^\d{4}-\d{2}-\d{2}", created) else _today_date()
        lines = []
        for m in lt.get("milestones") or []:
            if not isinstance(m, dict):
                continue
            text = str(m.get("text") or "").strip()
            if text:
                lines.append(text)
        title = str(lt.get("title") or "").strip()[:100]
        if title:
            memos.append({
                "id": str(lt.get("id") or uuid.uuid4().hex[:12]),
                "title": title,
                "text": "\n".join(lines)[:MEMO_TEXT_MAX],
                "updated_at": updated,
            })
    return memos


def _memos_to_legacy_longterms(memos):
    """旧版手机 APK 过渡兼容：把每条备忘录的主文本按行镜像成旧 longterms 结构。"""
    out = []
    for memo in memos or []:
        if not isinstance(memo, dict):
            continue
        lines = [ln.strip() for ln in str(memo.get("text") or "").splitlines() if ln.strip()]
        mid = str(memo.get("id") or "")
        out.append({
            "id": mid,
            "created_at": str(memo.get("updated_at") or "") + " 00:00:00",
            "title": memo.get("title", ""),
            "deadline": "",
            "milestones": [
                {"id": f"{mid}m{i}", "text": ln, "done": False, "deadline": ""}
                for i, ln in enumerate(lines)
            ],
        })
    return out


def _clean_memo(memo):
    """规范化单条备忘录（title + 一段主文本 + updated_at）；兼容旧 items 结构。"""
    if not isinstance(memo, dict):
        return None
    title = str(memo.get("title") or "").strip()[:100]
    if not title:
        return None
    if "text" in memo:
        text = str(memo.get("text") or "").strip()
    else:
        # 兼容 2026-12-29 过渡版本（items 子条目）与旧版 longterms
        parts = [str(it.get("text") or "").strip() for it in (memo.get("items") or [])
                 if isinstance(it, dict)]
        text = "\n".join(p for p in parts if p)
    text = text[:MEMO_TEXT_MAX]
    updated = str(memo.get("updated_at") or "").strip()[:10]
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", updated):
        updated = _today_date()
    return {
        "id": str(memo.get("id") or uuid.uuid4().hex[:12]),
        "title": title,
        "text": text,
        "updated_at": updated,
    }


def migrate_data(data):
    """确保数据使用新结构 memos（title/text/updated_at），兼容旧数据。返回是否有改动。"""
    changed = False
    if "memos" not in data and isinstance(data.get("longterms"), list):
        data["memos"] = _legacy_longterms_to_memos(data["longterms"])
        changed = True
    if "longterms" in data:
        data.pop("longterms", None)
        changed = True
    raw = data.get("memos")
    normalized = []
    for m in raw if isinstance(raw, list) else []:
        c = _clean_memo(m)
        if c:
            normalized.append(c)
    if normalized != raw:
        data["memos"] = normalized
        changed = True
    return changed


def load():
    _ensure_file()
    try:
        with open(DATA_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict):
            raise ValueError("数据文件结构不对")
    except (json.JSONDecodeError, ValueError, OSError):
        # 手滑改坏/磁盘出错不让程序挂掉：把坏文件改名备份，从空白重新开始
        try:
            os.replace(DATA_FILE, DATA_FILE + ".corrupt")
        except OSError:
            pass
        data = {"events": [], "reminded": [], "memos": []}
        save(data)
    data.setdefault("events", [])
    data.setdefault("reminded", [])
    if migrate_data(data):
        save(data)
    return data


def _mark_sync_dirty():
    """数据变了就标记"有未同步的修改"。只在 save() 内部调用（此时已持有 _lock），
    直接写 settings 文件，不能再走 update_settings（会重入 _lock 死锁）。"""
    try:
        s = load_settings()
        if not s.get("sync_dirty"):
            s["sync_dirty"] = True
            _write_settings(s)
    except OSError:
        pass


def _write_data(data):
    """原子写 schedule.json（不碰 dirty 标记）。"""
    _ensure_file()
    tmp = DATA_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, DATA_FILE)  # 原子写，避免写一半崩溃丢数据


def save(data):
    _write_data(data)
    _mark_sync_dirty()


def export_sync_package(device="pc"):
    """导出同步包：版本 +1、清除本地 dirty 标记。手机/电脑互导，单向覆盖。"""
    s = update_settings({
        "sync_version": int(load_settings().get("sync_version", 0)) + 1,
        "sync_dirty": False,
    })
    data = load()
    return {
        "kind": SYNC_KIND,
        "version": s["sync_version"],
        "exported_at": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "device": device,
        "data": {
            "events": data["events"],
            "reminded": data["reminded"],
            "memos": data["memos"],
            # 过渡兼容：旧版手机 APK（v2.1 及以前）只认 longterms / milestones
            "longterms": _memos_to_legacy_longterms(data["memos"]),
        },
    }


def import_sync_package(pkg):
    """导入同步包：整体覆盖本地数据。返回 (统计 dict 或 None, 错误列表)。"""
    if not isinstance(pkg, dict) or pkg.get("kind") != SYNC_KIND:
        return None, ["不是有效的日程助手同步包"]
    d = pkg.get("data")
    if not isinstance(d, dict) or not isinstance(d.get("events"), list) \
            or not isinstance(d.get("reminded"), list):
        return None, ["同步包数据不完整"]
    if isinstance(d.get("memos"), list):
        raw_memos = d["memos"]
    elif isinstance(d.get("longterms"), list):
        raw_memos = _legacy_longterms_to_memos(d["longterms"])
    else:
        return None, ["同步包数据不完整"]
    memos = []
    for m in raw_memos:
        c = _clean_memo(m)
        if c:
            memos.append(c)
    cleaned = {"events": d["events"], "reminded": d["reminded"], "memos": memos}
    try:
        version = max(0, int(pkg.get("version") or 0))
    except (TypeError, ValueError):
        version = 0
    with _lock:
        _write_data(cleaned)
        s = load_settings()
        s["sync_version"] = version
        s["sync_dirty"] = False
        _write_settings(s)
    return {"events": len(cleaned["events"]), "memos": len(cleaned["memos"]),
            "longterms": len(cleaned["memos"])}, []


def validate_event(payload, partial=False):
    """校验前端提交的字段，返回 (清理后的字段列表, 错误信息)。"""
    errors = []
    cleaned = {}

    if not partial or "title" in payload:
        title = str(payload.get("title", "")).strip()
        if not title:
            errors.append("标题不能为空")
        elif len(title) > 100:
            errors.append("标题太长（最多100字）")
        else:
            cleaned["title"] = title

    if not partial or "date" in payload:
        date = str(payload.get("date", "")).strip()
        try:
            datetime.strptime(date, "%Y-%m-%d")
            cleaned["date"] = date
        except ValueError:
            errors.append("日期格式应为 YYYY-MM-DD")

    if not partial or "time" in payload:
        time = str(payload.get("time", "")).strip()
        try:
            datetime.strptime(time, "%H:%M")
            cleaned["time"] = time
        except ValueError:
            errors.append("时间格式应为 HH:MM")

    if "notes" in payload:
        cleaned["notes"] = str(payload.get("notes", "")).strip()[:500]

    # 优先级已废弃：老数据/老同步包里的 priority 字段在这里被静默丢弃
    if "category" in payload:
        category = str(payload.get("category", "其他")).strip()[:20]
        cleaned["category"] = category or "其他"
    if not partial or "category" in payload:
        cleaned.setdefault("category", "其他")

    if "remind_minutes" in payload:
        try:
            minutes = int(payload.get("remind_minutes", 0))
            cleaned["remind_minutes"] = max(0, min(minutes, 7 * 24 * 60))
        except (TypeError, ValueError):
            errors.append("提前提醒分钟数必须是整数")

    if "done" in payload:
        cleaned["done"] = bool(payload.get("done"))

    return cleaned, errors


def add_event(cleaned):
    data = load()
    event = {
        "id": uuid.uuid4().hex[:12],
        "created_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "done": False,
        **cleaned,
    }
    with _lock:
        data["events"].append(event)
        save(data)
    return event


def update_event(event_id, cleaned):
    data = load()
    with _lock:
        for ev in data["events"]:
            if ev["id"] == event_id:
                if "done" in cleaned:
                    if cleaned["done"] and not ev.get("done"):
                        ev["done_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                    elif not cleaned["done"]:
                        ev.pop("done_at", None)
                ev.update(cleaned)
                save(data)
                return ev
    return None


def delete_event(event_id):
    data = load()
    with _lock:
        before = len(data["events"])
        data["events"] = [ev for ev in data["events"] if ev["id"] != event_id]
        data["reminded"] = [rid for rid in data["reminded"] if rid != event_id]
        if len(data["events"]) < before:
            save(data)
            return True
    return False


def get_events():
    """返回按日期+时间排序的所有日程。"""
    data = load()
    return sorted(data["events"], key=lambda e: (e.get("date", ""), e.get("time", "")))


def pop_due_reminders(now=None):
    """找出已到提醒时间且还没提醒过的日程，标记后返回。

    返回 [(event, remind_at_str), ...]，remind_at 用于页面内提示文案。
    """
    now = now or datetime.now()
    data = load()
    due = []
    changed = False
    with _lock:
        for ev in data["events"]:
            if ev["id"] in data["reminded"] or ev.get("done"):
                continue
            try:
                start = datetime.strptime(
                    f"{ev['date']} {ev['time']}", "%Y-%m-%d %H:%M"
                )
            except (KeyError, ValueError):
                continue
            remind_at = datetime.fromtimestamp(
                start.timestamp() - ev.get("remind_minutes", 0) * 60
            )
            if remind_at <= now:
                data["reminded"].append(ev["id"])
                changed = True
                # 刚过期不久（宽限期内）才补弹，过期太久的静默跳过
                if (now - remind_at).total_seconds() <= REMINDER_GRACE_SECONDS:
                    due.append((ev, remind_at.strftime("%H:%M")))
        if changed:
            save(data)
    return due


# ---------- 备忘录（标题 + 一段主文本 + 自动日期） ----------
def validate_memo(payload, partial=False):
    """校验备忘字段，返回 (清理后的字段, 错误信息)。"""
    errors = []
    cleaned = {}
    if not partial or "title" in payload:
        title = str(payload.get("title", "")).strip()
        if not title:
            errors.append("标题不能为空")
        elif len(title) > 100:
            errors.append("标题太长（最多100字）")
        else:
            cleaned["title"] = title
    if not partial or "text" in payload:
        text = str(payload.get("text", "") or "").strip()
        if len(text) > MEMO_TEXT_MAX:
            errors.append(f"正文太长（最多{MEMO_TEXT_MAX}字）")
        else:
            cleaned["text"] = text
    return cleaned, errors


def get_memos():
    data = load()
    return data.get("memos", [])


def add_memo(cleaned):
    data = load()
    memo = {
        "id": uuid.uuid4().hex[:12],
        "title": cleaned["title"],
        "text": cleaned.get("text", ""),
        "updated_at": _today_date(),
    }
    with _lock:
        data["memos"].append(memo)
        save(data)
    return memo


def update_memo(memo_id, cleaned):
    data = load()
    with _lock:
        for memo in data["memos"]:
            if memo["id"] == memo_id:
                if "title" in cleaned:
                    memo["title"] = cleaned["title"]
                if "text" in cleaned:
                    memo["text"] = cleaned["text"]
                memo["updated_at"] = _today_date()
                save(data)
                return memo
    return None


def delete_memo(memo_id):
    data = load()
    with _lock:
        before = len(data["memos"])
        data["memos"] = [m for m in data["memos"] if m["id"] != memo_id]
        if len(data["memos"]) < before:
            save(data)
            return True
    return False


def reorder_memos(order_ids):
    """按给定 id 顺序重排备忘录；缺失的 id 保持在末尾原相对顺序。仅排序不刷新日期。"""
    data = load()
    with _lock:
        items = {m["id"]: m for m in data["memos"]}
        order_ids = list(dict.fromkeys(order_ids))
        order_set = set(order_ids)
        ordered = [items[i] for i in order_ids if i in items]
        ordered += [m for m in data["memos"] if m["id"] not in order_set]
        if [m["id"] for m in ordered] != [m["id"] for m in data["memos"]]:
            data["memos"] = ordered
            save(data)
            return True
    return False
