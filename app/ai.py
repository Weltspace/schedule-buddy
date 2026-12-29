"""AI 功能模块：对话式日程助手 + 统计分析（智谱 GLM）。

设计要点：
- API Key 只存在 data/settings.json（用户在设置里填写），绝不写进代码、日志或报错信息；
- 只用标准库 urllib 调用开放平台 chat/completions，不新增依赖；
- 助手通过 function calling 直接操作本地数据，最多循环 6 轮工具调用；
- 统计分析的数据聚合在本地完成（不花钱），只在用户点「开始分析」时调一次大模型；
  之后的聊天追问复用缓存的聚合数据（10 分钟内有效），省 token。
"""
import json
import logging
import re
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta

import storage

log = logging.getLogger("schedule-buddy")

# 模型声称"已完成操作"的话术，配合 actions 为空时触发重试
_SUCCESS_CLAIM_RE = re.compile(
    r"(已经?|帮你)(添加|新增|创建|删除|修改|更新|标记|设置|记下|记录)"
    r"|(记录好|添加好|安排好|设置好|记好)")

# ---------- API 格式 / 服务商预设 ----------
# 服务商配置：Base URL + API 格式 + API Key + 模型候选。
# 目前支持 3 种 API 格式（全部带 function calling 支持）：
#   chat      = OpenAI 兼容 Chat Completions（/chat/completions）
#   anthropic = Anthropic Messages（/v1/messages）
#   google    = Google Gemini generateContent（/models/{model}:generateContent）
AI_FORMATS = [
    {"id": "chat", "name": "Chat Completions (/chat/completions)"},
    {"id": "anthropic", "name": "Anthropic Messages (/v1/messages)"},
    {"id": "google", "name": "Google Gemini (generateContent)"},
]
AI_FORMAT_IDS = tuple(f["id"] for f in AI_FORMATS)

# 新增服务商只需在这里加一条；每个服务商的 Key/模型/Base URL/格式/模型列表在
# settings.json 的 ai_profiles 里单独保存（见 storage.get_ai_profiles），切换互不覆盖。
PROVIDERS = [
    {
        "id": "zhipu", "name": "智谱 GLM", "needs_key": True, "format": "chat",
        "base_url": "https://open.bigmodel.cn/api/paas/v4",
        "key_url": "https://open.bigmodel.cn/usercenter/apikeys",
        # glm-4.7-flash 免费（高峰常 429）；glm-4.5-flash 备用免费（日期推算偶尔不准）；
        # glm-5.3-flash 最强但计费。glm-4-flash 及更早工具调用不可靠，已移除。
        "models": ["glm-5.3-flash", "glm-4.7-flash", "glm-4.5-flash"],
        "default_model": "glm-5.3-flash",
    },
    {
        "id": "anthropic", "name": "Anthropic Claude", "needs_key": True, "format": "anthropic",
        "base_url": "https://api.anthropic.com",
        "key_url": "https://console.anthropic.com/settings/keys",
        "models": ["claude-sonnet-4-5", "claude-opus-4-1", "claude-haiku-4-5"],
        "default_model": "claude-sonnet-4-5",
    },
    {
        "id": "gemini", "name": "Google Gemini", "needs_key": True, "format": "google",
        "base_url": "https://generativelanguage.googleapis.com/v1beta",
        "key_url": "https://aistudio.google.com/apikey",
        "models": ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
        "default_model": "gemini-2.5-flash",
    },
    {
        "id": "deepseek", "name": "DeepSeek", "needs_key": True, "format": "chat",
        "base_url": "https://api.deepseek.com",
        "key_url": "https://platform.deepseek.com/api_keys",
        "models": ["deepseek-chat", "deepseek-reasoner"],
        "default_model": "deepseek-chat",
    },
    {
        "id": "openai", "name": "OpenAI", "needs_key": True, "format": "chat",
        "base_url": "https://api.openai.com/v1",
        "key_url": "https://platform.openai.com/api-keys",
        "models": ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1"],
        "default_model": "gpt-4o-mini",
    },
    {
        "id": "moonshot", "name": "月之暗面 Kimi", "needs_key": True, "format": "chat",
        "base_url": "https://api.moonshot.cn/v1",
        "key_url": "https://platform.moonshot.cn/console/api-keys",
        "models": ["kimi-latest", "moonshot-v1-8k", "moonshot-v1-32k"],
        "default_model": "kimi-latest",
    },
    {
        "id": "dashscope", "name": "阿里云百炼（通义千问）", "needs_key": True, "format": "chat",
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "key_url": "https://bailian.console.aliyun.com/",
        "models": ["qwen-plus", "qwen-turbo", "qwen-max"],
        "default_model": "qwen-plus",
    },
    {
        "id": "siliconflow", "name": "硅基流动 SiliconFlow", "needs_key": True, "format": "chat",
        "base_url": "https://api.siliconflow.cn/v1",
        "key_url": "https://cloud.siliconflow.cn/account/ak",
        "models": ["deepseek-ai/DeepSeek-V3", "Qwen/Qwen2.5-72B-Instruct"],
        "default_model": "deepseek-ai/DeepSeek-V3",
    },
    {
        "id": "openrouter", "name": "OpenRouter", "needs_key": True, "format": "chat",
        "base_url": "https://openrouter.ai/api/v1",
        "key_url": "https://openrouter.ai/keys",
        "models": ["openai/gpt-4o-mini", "deepseek/deepseek-chat", "google/gemini-2.0-flash-001"],
        "default_model": "openai/gpt-4o-mini",
    },
    {
        "id": "ollama", "name": "本地 Ollama", "needs_key": False, "format": "chat",
        "base_url": "http://127.0.0.1:11434/v1",
        "key_url": "",
        "models": ["qwen2.5:7b", "llama3.1:8b", "deepseek-r1:8b"],
        "default_model": "qwen2.5:7b",
    },
    {
        "id": "custom", "name": "自定义（OpenAI 兼容）", "needs_key": False, "format": "chat",
        "base_url": "", "key_url": "", "models": [], "default_model": "",
    },
]
DEFAULT_PROVIDER = "zhipu"
MAX_TOOL_ROUNDS = 16  # 弱模型一次只发一个工具调用，多任务需求需要足够多轮
_HISTORY_LIMIT = 20  # 只带最近 20 条对话，控制 token
QUERY_TOOLS = ("list_events", "list_memos")

# 分析聚合缓存：点「开始分析」后 10 分钟内的追问复用同一份数据
_ANALYSIS_CACHE = {"data": None, "ts": 0.0, "scope": None, "include_memos": None}
_CACHE_TTL = 600


class AIError(RuntimeError):
    """AI 调用失败。code 供前端区分处理（key_invalid 时引导去设置页）。

    取值：no_key / key_invalid / rate_limited / balance / network / api_error /
    config_error / bad_response
    """

    def __init__(self, message, code="error"):
        super().__init__(message)
        self.code = code


def _preset(pid):
    return next((p for p in PROVIDERS if p["id"] == pid), PROVIDERS[0])


def get_active_config():
    """当前服务商的生效配置（Base URL 留空用预设默认值；旧版存完整 URL 的也能兼容）。"""
    s = storage.load_settings()
    pid = str(s.get("ai_provider") or DEFAULT_PROVIDER).strip() or DEFAULT_PROVIDER
    preset = _preset(pid)
    pid = preset["id"]
    profiles = storage.get_ai_profiles(s)
    prof = profiles.get(pid) or {}
    override_base = str(prof.get("base_url") or "").strip()
    fmt = str(prof.get("format") or preset.get("format") or "chat").strip().lower()
    if fmt not in AI_FORMAT_IDS:
        fmt = "chat"
    return {
        "id": pid,
        "name": preset["name"],
        "needs_key": bool(preset.get("needs_key", True)),
        "key": storage.normalize_api_key(prof.get("api_key", "")),
        "model": str(prof.get("model") or "").strip() or preset.get("default_model", ""),
        "format": fmt,
        "base_url": override_base or preset.get("base_url", ""),
        "base_url_override": override_base,
        "default_base_url": preset.get("base_url", ""),
        "preset": preset,
    }


def _resolve_endpoint(cfg):
    """按 API 格式把 Base URL 拼成完整请求地址（兼容直接填完整 endpoint 的旧配置）。"""
    base = str(cfg.get("base_url") or "").strip().rstrip("/")
    if not base:
        raise AIError("请先在 ⚙ 设置里填写 Base URL", "config_error")
    if not base.startswith(("http://", "https://")):
        raise AIError("Base URL 需以 http:// 或 https:// 开头", "config_error")
    fmt = cfg.get("format") or "chat"
    if fmt == "anthropic":
        if base.endswith("/v1/messages"):
            return base
        if base.endswith("/v1"):
            return base + "/messages"
        return base + "/v1/messages"
    if fmt == "google":
        model = str(cfg.get("model") or "").strip()
        if model.startswith("models/"):
            model = model[len("models/"):]
        if base.endswith(":generateContent"):
            return base
        return f"{base}/models/{model}:generateContent"
    if base.endswith("/chat/completions"):
        return base
    return base + "/chat/completions"


def key_ready():
    cfg = get_active_config()
    if cfg["needs_key"] and not cfg["key"]:
        return False
    return bool(cfg["base_url"] and cfg["model"])


def key_info():
    """给状态接口用的 AI 配置概况（只有掩码和验证状态，绝不含完整 Key）。"""
    s = storage.load_settings()
    cfg = get_active_config()
    brief = storage.profiles_brief(storage.get_ai_profiles(s))
    try:
        endpoint = _resolve_endpoint(cfg)
    except AIError:
        endpoint = ""
    ready = key_ready()
    return {
        "ready": ready,
        "has_key": bool(cfg["key"]),
        "needs_key": cfg["needs_key"],
        "key_hint": storage.mask_api_key(cfg["key"]),
        "key_format_ok": storage.api_key_format_ok(cfg["key"])
        if (cfg["key"] and cfg["id"] == "zhipu" and cfg["format"] == "chat") else True,
        "key_status": s.get("ai_key_status", ""),
        "key_checked_at": s.get("ai_key_checked_at", ""),
        "provider": cfg["id"],
        "provider_name": cfg["name"],
        "api_format": cfg["format"],
        "api_formats": AI_FORMATS,
        "base_url": cfg["base_url_override"],
        "default_base_url": cfg["default_base_url"],
        "effective_base_url": cfg["base_url"],
        "api_url": endpoint,
        "model": cfg["model"],
        "models": list(cfg["preset"].get("models") or []),
        "providers": [
            {"id": p["id"], "name": p["name"], "base_url": p.get("base_url", ""),
             "format": p.get("format", "chat"), "key_url": p.get("key_url", ""),
             "models": list(p.get("models") or []),
             "default_model": p.get("default_model", ""),
             "needs_key": bool(p.get("needs_key", True))}
            for p in PROVIDERS
        ],
        "profiles_brief": brief,
    }


# ---------- API 格式适配器 ----------
def _anthropic_messages(messages):
    """OpenAI 风格 messages → Anthropic (system_parts, messages)。"""
    system_parts, out = [], []
    for m in messages:
        role = m.get("role")
        if role == "system":
            if m.get("content"):
                system_parts.append(str(m["content"]))
        elif role == "user":
            out.append({"role": "user", "content": str(m.get("content") or "")})
        elif role == "assistant":
            blocks = []
            if m.get("content"):
                blocks.append({"type": "text", "text": str(m["content"])})
            for tc in (m.get("tool_calls") or []):
                fn = tc.get("function", {})
                try:
                    args = json.loads(fn.get("arguments") or "{}")
                except json.JSONDecodeError:
                    args = {}
                if not isinstance(args, dict):
                    args = {}
                blocks.append({"type": "tool_use", "id": tc.get("id") or f"toolu_{len(blocks)}",
                               "name": fn.get("name", ""), "input": args})
            if not blocks:
                blocks.append({"type": "text", "text": " "})
            out.append({"role": "assistant", "content": blocks})
        elif role == "tool":
            block = {"type": "tool_result", "tool_use_id": m.get("tool_call_id", ""),
                     "content": str(m.get("content") or "")}
            # 连续的 tool 结果合并到同一个 user 消息
            if out and out[-1]["role"] == "user" and isinstance(out[-1]["content"], list):
                out[-1]["content"].append(block)
            else:
                out.append({"role": "user", "content": [block]})
    return system_parts, out


def _anthropic_tools(tools):
    out = []
    for t in tools or []:
        fn = t.get("function", t)
        out.append({
            "name": fn.get("name", ""),
            "description": fn.get("description", ""),
            "input_schema": fn.get("parameters") or {"type": "object", "properties": {}},
        })
    return out


def _anthropic_body(messages, tools, model, max_tokens):
    system_parts, msgs = _anthropic_messages(messages)
    body = {"model": model, "max_tokens": max_tokens or 4096, "messages": msgs, "temperature": 0.4}
    if system_parts:
        body["system"] = "\n\n".join(system_parts)
    if tools:
        body["tools"] = _anthropic_tools(tools)
    return body


def _anthropic_parse(data):
    content = data.get("content") if isinstance(data, dict) else None
    if not isinstance(content, list):
        raise AIError("AI 返回格式异常，请稍后再试", "bad_response")
    texts, tool_calls = [], []
    for i, block in enumerate(content):
        if not isinstance(block, dict):
            continue
        if block.get("type") == "text":
            texts.append(str(block.get("text") or ""))
        elif block.get("type") == "tool_use":
            tool_calls.append({
                "id": block.get("id") or f"toolu_{i}",
                "type": "function",
                "function": {
                    "name": block.get("name", ""),
                    "arguments": json.dumps(block.get("input") or {}, ensure_ascii=False),
                },
            })
    msg = {"role": "assistant", "content": "".join(texts)}
    if tool_calls:
        msg["tool_calls"] = tool_calls
    if not texts and not tool_calls:
        raise AIError("AI 返回格式异常，请稍后再试", "bad_response")
    return msg


def _google_body(messages, tools, max_tokens):
    """OpenAI 风格 messages → Gemini generateContent 请求体。"""
    system_parts, contents, id_to_name = [], [], {}

    def push(role, parts):
        if not parts:
            return
        if contents and contents[-1]["role"] == role:
            contents[-1]["parts"].extend(parts)
        else:
            contents.append({"role": role, "parts": parts})

    for m in messages:
        role = m.get("role")
        if role == "system":
            if m.get("content"):
                system_parts.append(str(m["content"]))
        elif role == "user":
            push("user", [{"text": str(m.get("content") or "")}])
        elif role == "assistant":
            parts = []
            if m.get("content"):
                parts.append({"text": str(m["content"])})
            for tc in (m.get("tool_calls") or []):
                fn = tc.get("function", {})
                try:
                    args = json.loads(fn.get("arguments") or "{}")
                except json.JSONDecodeError:
                    args = {}
                if not isinstance(args, dict):
                    args = {}
                if tc.get("id"):
                    id_to_name[tc["id"]] = fn.get("name", "")
                parts.append({"functionCall": {"name": fn.get("name", ""), "args": args}})
            push("model", parts)
        elif role == "tool":
            name = id_to_name.get(m.get("tool_call_id", ""), "")
            raw = str(m.get("content") or "")
            try:
                parsed = json.loads(raw)
                resp = parsed if isinstance(parsed, dict) else {"result": parsed}
            except json.JSONDecodeError:
                resp = {"result": raw}
            push("user", [{"functionResponse": {"name": name, "response": resp}}])

    body = {"contents": contents or [{"role": "user", "parts": [{"text": ""}]}]}
    if system_parts:
        body["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_parts)}]}
    if tools:
        decls = []
        for t in tools:
            fn = t.get("function", t)
            decls.append({
                "name": fn.get("name", ""),
                "description": fn.get("description", ""),
                "parameters": fn.get("parameters") or {"type": "object", "properties": {}},
            })
        body["tools"] = [{"functionDeclarations": decls}]
    gen = {"temperature": 0.4}
    if max_tokens:
        gen["maxOutputTokens"] = max_tokens
    body["generationConfig"] = gen
    return body


def _google_parse(data):
    parts = []
    try:
        cands = data.get("candidates") or []
        if cands:
            parts = cands[0].get("content", {}).get("parts", []) or []
    except (AttributeError, TypeError, IndexError):
        parts = []
    texts, tool_calls = [], []
    for i, part in enumerate(parts):
        if not isinstance(part, dict):
            continue
        if part.get("text"):
            texts.append(str(part["text"]))
        fc = part.get("functionCall")
        if isinstance(fc, dict):
            tool_calls.append({
                "id": f"call_{i}_{int(time.time() * 1000) % 100000}",
                "type": "function",
                "function": {
                    "name": fc.get("name", ""),
                    "arguments": json.dumps(fc.get("args") or {}, ensure_ascii=False),
                },
            })
    msg = {"role": "assistant", "content": "".join(texts)}
    if tool_calls:
        msg["tool_calls"] = tool_calls
    if not texts and not tool_calls:
        reason = ""
        try:
            reason = str((data.get("promptFeedback") or {}).get("blockReason") or "")
        except AttributeError:
            pass
        raise AIError("AI 返回格式异常，请稍后再试" + (f"（{reason}）" if reason else ""),
                      "bad_response")
    return msg


def _call(messages, tools=None, retries=True, max_tokens=None):
    """按当前 API 格式调用模型，统一返回 OpenAI 风格的 assistant message。失败抛 AIError（不含 key）。

    - 429 限流：免费模型高峰期常见，等 5 秒重试最多 2 次；
    - 5xx / 网络抖动：等 2 秒重试（仅在 retries=True 时）；
    - 401/403 或服务商鉴权错误码：Key 被拒绝，立即失败并给出明确指引。
    """
    cfg = get_active_config()
    key = cfg["key"]
    name = cfg["name"]
    fmt = cfg["format"]
    if cfg["needs_key"] and not key:
        raise AIError(f"未设置 API Key，请在 ⚙ 设置里填写（{name}）", "no_key")
    if not cfg["model"]:
        raise AIError("请先在 ⚙ 设置里填写模型名称", "config_error")
    url = _resolve_endpoint(cfg)
    headers = {"Content-Type": "application/json"}
    if fmt == "anthropic":
        body = _anthropic_body(messages, tools, cfg["model"], max_tokens)
        headers["anthropic-version"] = "2023-06-01"
        if key:
            headers["x-api-key"] = key
    elif fmt == "google":
        body = _google_body(messages, tools, max_tokens)
        if key:
            headers["x-goog-api-key"] = key
    else:
        body = {"model": cfg["model"], "messages": messages, "temperature": 0.4}
        if tools:
            body["tools"] = tools
        if max_tokens:
            body["max_tokens"] = max_tokens
        if key:
            headers["Authorization"] = f"Bearer {key}"
    payload = json.dumps(body, ensure_ascii=False).encode("utf-8")
    attempts = 3 if retries else 1
    data = None
    for attempt in range(attempts):
        req = urllib.request.Request(url, data=payload, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            break
        except urllib.error.HTTPError as e:
            err_code, detail = "", ""
            try:
                err = json.loads(e.read().decode("utf-8", "replace"))
                err_obj = err.get("error") if isinstance(err, dict) else None
                if isinstance(err_obj, dict):
                    err_code = str(err_obj.get("code") or err_obj.get("type") or err_obj.get("status") or "")
                    detail = str(err_obj.get("message") or "")
                elif err_obj:
                    detail = str(err_obj)
                elif isinstance(err, dict):
                    err_code = str(err.get("code") or "")
                    detail = str(err.get("message") or "")
            except Exception:
                pass
            if key:
                detail = detail.replace(key, "***")
            detail = detail[:150]
            low = detail.lower()
            # 只记状态码与错误信息，绝不记 key
            log.warning("AI 接口(%s/%s)返回 HTTP %s code=%s message=%s",
                        name, fmt, e.code, err_code, detail)
            auth_fail = (
                e.code in (401, 403)
                or err_code in ("1000", "1003", "1005", "invalid_api_key", "authentication_error")
                or "api key not valid" in low or "api_key_invalid" in low
                or "incorrect api key" in low
            )
            if auth_fail:
                extra = f"：{detail}" if detail and "身份验证失败" not in detail else ""
                raise AIError(
                    f"API Key 被 {name} 拒绝（身份验证失败{extra}）。这个 Key 可能已失效、"
                    "被重置或没有权限；请到服务商控制台重新复制 Key，在 ⚙ 设置里重新保存",
                    "key_invalid")
            if e.code == 429 and attempt < attempts - 1:
                time.sleep(5)
                continue
            if e.code == 429:
                raise AIError(
                    f"AI 接口限流（429）：{detail or '请稍后再试'}。可稍后再试，或在设置里换一个模型",
                    "rate_limited")
            if (e.code == 402 or err_code in ("1113", "insufficient_quota")) \
                    and e.code != 429:
                raise AIError(f"{name} 账户余额不足或额度用尽：{detail or '请到服务商控制台充值'}",
                              "balance")
            if e.code >= 500 and attempt < attempts - 1:
                time.sleep(2)
                continue
            raise AIError(f"AI 接口返回 {e.code}：{detail or '请稍后再试'}", "api_error")
        except (urllib.error.URLError, TimeoutError, OSError):
            if attempt < attempts - 1:
                time.sleep(2)
                continue
            raise AIError("连不上 AI 服务，请检查网络后重试", "network")
    try:
        if fmt == "anthropic":
            return _anthropic_parse(data)
        if fmt == "google":
            return _google_parse(data)
        return data["choices"][0]["message"]
    except AIError:
        raise
    except (KeyError, IndexError, TypeError):
        raise AIError("AI 返回格式异常，请稍后再试", "bad_response")


def test_key():
    """用当前保存的配置发一次最小请求（1 token）验证是否真的可用。

    返回 {ok, code, message/error}；验证结论写入 settings 供设置页展示。
    限流（429）说明身份验证已经通过，算 Key 有效但给一句提示。
    """
    cfg = get_active_config()
    model, name = cfg["model"], cfg["name"]
    try:
        _call([{"role": "user", "content": "ping"}], retries=False, max_tokens=1)
        storage.record_key_check("ok")
        return {"ok": True, "code": "ok", "message": f"Key 有效，模型 {model} 可用（{name}）"}
    except AIError as e:
        if e.code == "rate_limited":
            storage.record_key_check("ok")
            return {
                "ok": True, "code": "rate_limited",
                "message": f"Key 有效（已通过身份验证），但模型 {model} 当前正被限流，稍后再用即可",
            }
        if e.code in ("key_invalid", "no_key"):
            storage.record_key_check("invalid")
        return {"ok": False, "code": e.code, "error": str(e)}


def _assistant_overview(include_memos=False):
    """给助手注入的精简日程概况（本地聚合，几乎不花额外 token），让它能回答
    「我有什么安排/哪个最急」这类问题，而不只是盲改数据。
    只有用户打开「读取备忘录」开关时才注入 memos 内容。"""
    data = _aggregate("month")
    overview = {
        "streak": data["streak"],
        "last_30_days": {"total": data["cards"]["total"], "done": data["cards"]["done"]},
        "upcoming_7_days": data["upcoming_7_days"][:8],
    }
    if include_memos:
        overview["memos"] = [
            {"id": m["id"], "title": m["title"], "text": m.get("text", ""),
             "updated_at": m.get("updated_at", "")}
            for m in storage.get_memos()
        ]
    return overview


def _system_prompt():
    now = datetime.now()
    wd = "一二三四五六日"[now.weekday()]
    return (
        "你是 Windows 桌面应用「日程助手」内置的 AI 助手，帮用户管理日程和备忘录。\n"
        f"当前时间：{now.strftime('%Y-%m-%d %H:%M')}（星期{wd}）。\n"
        "规则：\n"
        "- 解析「明天、下周三、月底」等相对时间时按当前日期计算，date 一律输出 YYYY-MM-DD。\n"
        "- 用户没说时间默认 09:00；提醒默认提前 15 分钟，明确说不用提醒就传 0。\n"
        "- 尽量在一条回复里发出多个工具调用（一次创建多个任务不要拆成多轮），未完成前不要下结论。\n"
        "- 修改或删除前，先用查询工具找到确切 id 或标题，不要凭空猜。\n"
        "- 删除备忘录这类破坏性操作，先向用户确认再执行。\n"
        "- 当用户没有开启「读取备忘录」且没有明确提到备忘录时，不要主动查询或提及备忘录内容；"
        "用户明确要求管理备忘录时仍可使用备忘录工具。\n"
        "- 信息不足以确定日期或内容时，用一句话向用户提问，不要瞎猜。\n"
        "- 在真正调用工具成功之前，绝不要告诉用户操作已完成；没有调用工具就如实说没有。\n"
        "- 全程用简短中文；完成后用几句话确认你做了什么；工具报错就如实转告。"
    )


TOOLS = [
    {"type": "function", "function": {
        "name": "list_events", "description": "查询日程列表，可按日期范围和关键词过滤",
        "parameters": {"type": "object", "properties": {
            "date_from": {"type": "string", "description": "起始日期 YYYY-MM-DD"},
            "date_to": {"type": "string", "description": "结束日期 YYYY-MM-DD"},
            "keyword": {"type": "string", "description": "标题关键词"}}}}},
    {"type": "function", "function": {
        "name": "add_event", "description": "添加一条日程",
        "parameters": {"type": "object", "properties": {
            "title": {"type": "string"}, "date": {"type": "string"}, "time": {"type": "string"},
            "remind_minutes": {"type": "number"}, "notes": {"type": "string"}},
            "required": ["title", "date", "time"]}}},
    {"type": "function", "function": {
        "name": "update_event", "description": "修改一条日程的内容（不改 id）",
        "parameters": {"type": "object", "properties": {
            "event_id": {"type": "string"}, "title": {"type": "string"}, "date": {"type": "string"},
            "time": {"type": "string"},
            "remind_minutes": {"type": "number"}, "notes": {"type": "string"}},
            "required": ["event_id"]}}},
    {"type": "function", "function": {
        "name": "mark_event_done", "description": "把日程标记为已完成/未完成",
        "parameters": {"type": "object", "properties": {
            "event_id": {"type": "string"}, "done": {"type": "boolean"}},
            "required": ["event_id", "done"]}}},
    {"type": "function", "function": {
        "name": "delete_event", "description": "删除一条日程",
        "parameters": {"type": "object", "properties": {"event_id": {"type": "string"}},
            "required": ["event_id"]}}},
    {"type": "function", "function": {
        "name": "list_memos", "description": "查询所有备忘录（标题、主文本、日期）",
        "parameters": {"type": "object", "properties": {}}}},
    {"type": "function", "function": {
        "name": "add_memo", "description": "新建一条备忘录（标题 + 一段主文本）",
        "parameters": {"type": "object", "properties": {
            "title": {"type": "string", "description": "备忘录标题"},
            "text": {"type": "string", "description": "备忘录主文本（可多行）"}},
            "required": ["title"]}}},
    {"type": "function", "function": {
        "name": "update_memo", "description": "修改一条备忘录的标题或主文本",
        "parameters": {"type": "object", "properties": {
            "memo_title": {"type": "string", "description": "备忘录原标题（和 id 二选一，推荐用标题）"},
            "memo_id": {"type": "string"},
            "title": {"type": "string", "description": "新的标题"},
            "text": {"type": "string", "description": "新的主文本（可多行）"}}}}},
    {"type": "function", "function": {
        "name": "delete_memo", "description": "删除一条备忘录（删除前先和用户确认，或用户已明确要求删除）",
        "parameters": {"type": "object", "properties": {
            "memo_title": {"type": "string", "description": "备忘录标题（和 id 二选一，推荐用标题）"},
            "memo_id": {"type": "string"}}}}},
]


def _exec_tool(name, args, actions):
    """执行一次工具调用，返回给模型的结果 dict；人类可读的改动记入 actions。"""
    try:
        if name == "list_events":
            evs = storage.get_events()
            dfrom, dto, kw = args.get("date_from"), args.get("date_to"), args.get("keyword")
            out = [
                {"id": e["id"], "title": e["title"], "date": e["date"], "time": e["time"],
                 "done": e.get("done", False)}
                for e in evs
                if (not dfrom or e["date"] >= dfrom)
                and (not dto or e["date"] <= dto)
                and (not kw or kw in e["title"])
            ]
            return {"count": len(out), "events": out[:50]}
        if name == "add_event":
            cleaned, errors = storage.validate_event({
                "title": args.get("title"), "date": args.get("date"), "time": args.get("time"),
                "remind_minutes": args.get("remind_minutes", 15),
                "notes": args.get("notes", ""),
            })
            if errors:
                return {"ok": False, "errors": errors}
            ev = storage.add_event(cleaned)
            actions.append(f"新增日程「{ev['title']}」{ev['date']} {ev['time']}")
            return {"ok": True, "event": {"id": ev["id"], "title": ev["title"],
                                          "date": ev["date"], "time": ev["time"]}}
        if name == "update_event":
            fields = ("title", "date", "time", "remind_minutes", "notes")
            cleaned, errors = storage.validate_event(
                {k: args[k] for k in fields if k in args}, partial=True)
            if errors:
                return {"ok": False, "errors": errors}
            ev = storage.update_event(args.get("event_id"), cleaned)
            if ev is None:
                return {"ok": False, "errors": ["日程不存在"]}
            actions.append(f"修改日程「{ev['title']}」")
            return {"ok": True, "event": {"id": ev["id"], "title": ev["title"],
                                          "date": ev["date"], "time": ev["time"]}}
        if name == "mark_event_done":
            ev = storage.update_event(args.get("event_id"), {"done": bool(args.get("done"))})
            if ev is None:
                return {"ok": False, "errors": ["日程不存在"]}
            actions.append(f"日程「{ev['title']}」标记为{'已完成' if args.get('done') else '未完成'}")
            return {"ok": True}
        if name == "delete_event":
            ev = next((x for x in storage.get_events() if x["id"] == args.get("event_id")), None)
            if ev is None or not storage.delete_event(args.get("event_id")):
                return {"ok": False, "errors": ["日程不存在"]}
            actions.append(f"删除日程「{ev['title']}」")
            return {"ok": True}
        if name == "list_memos":
            out = [{"id": m["id"], "title": m["title"], "text": m.get("text", ""),
                    "updated_at": m.get("updated_at", "")}
                   for m in storage.get_memos()]
            return {"count": len(out), "memos": out}
        if name == "add_memo":
            cleaned, errors = storage.validate_memo({
                "title": args.get("title"), "text": args.get("text", "")})
            if errors:
                return {"ok": False, "errors": errors}
            memo = storage.add_memo(cleaned)
            actions.append(f"新建备忘录「{memo['title']}」")
            return {"ok": True, "memo": {"id": memo["id"], "title": memo["title"],
                                         "text": memo["text"], "updated_at": memo["updated_at"]}}
        if name in ("update_memo", "delete_memo"):
            return _exec_memo_tool(name, args, actions)
        return {"ok": False, "errors": [f"未知工具 {name}"]}
    except Exception as e:  # 工具异常不能炸掉整个对话
        log.exception("AI 工具执行失败: %s", name)
        return {"ok": False, "errors": [f"执行失败：{e}"]}


def _find_memo(memos, args):
    """按 id 或标题（完全匹配优先，其次包含）查找备忘录，找不到返回 None。"""
    mid, title = args.get("memo_id"), (args.get("memo_title") or "").strip()
    if mid:
        exact = next((x for x in memos if x["id"] == mid), None)
        if exact:
            return exact
    if title:
        exact = next((x for x in memos if x["title"] == title), None)
        if exact:
            return exact
        contains = [x for x in memos if title in x["title"]]
        if len(contains) == 1:
            return contains[0]
    return None


def _exec_memo_tool(name, args, actions):
    """备忘录的修改/删除工具；按标题或 id 匹配，对弱模型更可靠。"""
    memos = storage.get_memos()
    if name == "update_memo":
        memo = _find_memo(memos, args)
        if memo is None:
            return {"ok": False, "errors": ["备忘记录不存在"]}
        payload = {k: args[k] for k in ("title", "text") if k in args}
        updated = storage.update_memo(memo["id"], payload)
        if updated is None:
            return {"ok": False, "errors": ["备忘记录不存在"]}
        actions.append(f"修改备忘录「{updated['title']}」")
        return {"ok": True, "memo": {"id": updated["id"], "title": updated["title"],
                                     "text": updated["text"], "updated_at": updated["updated_at"]}}
    if name == "delete_memo":
        memo = _find_memo(memos, args)
        if memo is None:
            return {"ok": False, "errors": ["备忘记录不存在"]}
        storage.delete_memo(memo["id"])
        actions.append(f"删除备忘录「{memo['title']}」")
        return {"ok": True}
    return {"ok": False, "errors": [f"未知工具 {name}"]}


def chat(history, include_memos=False):
    """对话式助手。history 为前端传来的 [{role, content}]，返回 {ok, reply, actions}。
    include_memos=True 时才把备忘录内容注入上下文（前端开关，默认关闭）。"""
    include_memos = bool(include_memos)
    system = _system_prompt() + (
        "\n用户当前的日程概况（回答「我有什么安排/哪个最急」等问题时以此为准）：\n"
        + json.dumps(_assistant_overview(include_memos), ensure_ascii=False))
    messages = [{"role": "system", "content": system}]
    for m in history[-_HISTORY_LIMIT:]:
        if m.get("role") in ("user", "assistant") and m.get("content"):
            messages.append({"role": m["role"], "content": str(m["content"])[:4000]})
    actions = []
    nudge_used = 0
    stale_reads = 0
    for _ in range(MAX_TOOL_ROUNDS):
        msg = _call(messages, tools=TOOLS)
        tool_calls = msg.get("tool_calls")
        if not tool_calls:
            reply = msg.get("content") or "（无回复）"
            # 防幻觉：模型声称完成了操作却没调用任何工具时，把它打回去重做一次
            if not actions and nudge_used < 1 and _SUCCESS_CLAIM_RE.search(reply):
                nudge_used += 1
                log.info("AI 声称完成但无工具调用，已要求重做")
                messages.append({"role": "assistant", "content": reply})
                messages.append({"role": "user", "content":
                    "（系统提醒：你刚才声称已完成操作，但实际上没有调用任何工具，"
                    "用户的数据并没有变化。请现在真正调用工具完成；"
                    "如果确实不需要任何操作，请如实重新回复。）"})
                continue
            return {"ok": True, "reply": reply, "actions": actions}
        # glm-4.7-flash 对 content 为空字符串的 tool_calls 消息报 400，content 为空时省略字段
        assistant_msg = {"role": "assistant", "tool_calls": tool_calls}
        if msg.get("content"):
            assistant_msg["content"] = msg["content"]
        messages.append(assistant_msg)
        for tc in tool_calls:
            fn = tc.get("function", {})
            try:
                args = json.loads(fn.get("arguments") or "{}")
            except json.JSONDecodeError:
                args = {}
            result = _exec_tool(fn.get("name", ""), args, actions)
            log.info("AI tool %s(%s) -> %s", fn.get("name", ""),
                     json.dumps(args, ensure_ascii=False)[:200],
                     json.dumps(result, ensure_ascii=False)[:150])
            content = json.dumps(result, ensure_ascii=False)
            # 弱模型容易陷入"反复查询、从不动手"的循环：连续查询无动作时在结果里催它执行
            if fn.get("name") in QUERY_TOOLS and not actions:
                stale_reads += 1
            else:
                stale_reads = 0
            if stale_reads >= 2 and fn.get("name") in QUERY_TOOLS:
                content = ("（系统提醒：你已经连续多次查询，数据不会因查询而改变。"
                           "请现在直接调用删除/修改/添加类工具执行操作，不要再查询。）" + content)
            messages.append({"role": "tool", "tool_call_id": tc.get("id", ""),
                             "content": content[:1500]})
    return {"ok": True, "reply": f"这次的改动比较多（已完成 {len(actions)} 项），先到这里，你可以继续吩咐。",
            "actions": actions}


# ---------- 统计分析 ----------

SCOPES = ("week", "month")


def _parse_date(value):
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date()
    except (TypeError, ValueError):
        return None


def _aggregate(scope="month", include_heatmap=False, include_memos=False):
    """本地聚合数据（不调接口、不花钱），按 scope 出不同侧重，字段尽量紧凑。

    scope: week=本周执行 / month=近 30 天趋势。
    include_heatmap=True 时额外返回近 91 天稀疏热力图（只给前端画图，
    不进大模型提示词，避免白白多花 token）。
    include_memos=True 时才附带备忘录内容（前端开关决定，默认不带）。
    """
    today = datetime.now().date()
    today_s = today.isoformat()
    events = storage.get_events()
    done_days = {e["date"] for e in events if e.get("done")}

    # 连续完成天数：从今天（今天没完成就从昨天）往前数连续有完成的日子
    streak = 0
    d = today
    if d.isoformat() not in done_days:
        d -= timedelta(days=1)
    while d.isoformat() in done_days:
        streak += 1
        d -= timedelta(days=1)

    # 积压：过去的日程没完成（按计划日期算）
    overdue_events = []
    for e in events:
        if e.get("done"):
            continue
        ed = _parse_date(e.get("date"))
        if ed and ed < today:
            overdue_events.append({
                "id": e.get("id", ""), "title": e.get("title", ""),
                "date": e.get("date", ""), "time": e.get("time", ""),
                "days_overdue": (today - ed).days,
            })
    overdue_events.sort(key=lambda x: (-x["days_overdue"], x["date"]))
    overdue_events_total = len(overdue_events)

    backlog = {
        "overdue_events": overdue_events_total,
        "total": overdue_events_total,
    }

    def day_stat(day):
        evs = [e for e in events if e.get("date") == day.isoformat()]
        return {"d": day.strftime("%m-%d"), "dow": "一二三四五六日"[day.weekday()],
                "total": len(evs), "done": sum(1 for e in evs if e.get("done"))}

    def upcoming(days=7):
        end = today + timedelta(days=days)
        out = [{"title": e["title"], "date": e["date"], "time": e["time"]}
               for e in events if not e.get("done")
               and (ed := _parse_date(e.get("date"))) and today <= ed <= end]
        out.sort(key=lambda x: (x["date"], x["time"]))
        return out[:20]

    def rate_fields(total, done, prev_total, prev_done):
        rate = round(done / total * 100) if total else 0
        prev_rate = round(prev_done / prev_total * 100) if prev_total else None
        return {
            "cards": {"total": total, "done": done, "pending": total - done,
                      "overdue": backlog["total"]},
            "rate": rate,
            "prev_rate": prev_rate,
            "delta_pts": (rate - prev_rate) if prev_rate is not None else None,
        }

    out = {
        "scope": scope,
        "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "today": today_s,
        "streak": streak,
        "backlog": backlog,
        "overdue_events": overdue_events[:12],
        "upcoming_7_days": upcoming(7),
    }

    if scope == "week":
        mon = today - timedelta(days=today.weekday())
        days = [day_stat(mon + timedelta(days=i)) for i in range(7)]
        total = sum(x["total"] for x in days)
        done = sum(x["done"] for x in days)
        prev_start, prev_end = mon - timedelta(days=7), mon - timedelta(days=1)
        prev_evs = [e for e in events
                    if prev_start.isoformat() <= str(e.get("date", "")) <= prev_end.isoformat()]
        prev_total = len(prev_evs)
        prev_done = sum(1 for e in prev_evs if e.get("done"))
        out.update({
            **rate_fields(total, done, prev_total, prev_done),
            "days": days,
            "prev_week_total": prev_total,
            "prev_week_done": prev_done,
        })
    else:  # month
        start30 = today - timedelta(days=29)
        start30_s = start30.isoformat()
        in_range = [e for e in events if start30_s <= str(e.get("date", "")) <= today_s]
        total = len(in_range)
        done = sum(1 for e in in_range if e.get("done"))
        # 前一个 30 天窗口作对比
        p_start = (start30 - timedelta(days=30)).isoformat()
        p_end = (start30 - timedelta(days=1)).isoformat()
        prev_evs = [e for e in events if p_start <= str(e.get("date", "")) <= p_end]
        prev_total = len(prev_evs)
        prev_done = sum(1 for e in prev_evs if e.get("done"))
        active_days = len({e["date"] for e in in_range if e.get("done")})
        mon = today - timedelta(days=today.weekday())
        weeks = []
        for i in (3, 2, 1, 0):
            ws = mon - timedelta(days=7 * i)
            we = ws + timedelta(days=6)
            evs = [e for e in events if ws.isoformat() <= str(e.get("date", "")) <= we.isoformat()]
            weeks.append({"label": f"{ws.month}/{ws.day}~{we.month}/{we.day}",
                          "total": len(evs),
                          "done": sum(1 for e in evs if e.get("done"))})
        out.update({
            **rate_fields(total, done, prev_total, prev_done),
            "active_days": active_days,
            "weeks": weeks,
        })

    if include_memos:
        out["memos"] = [
            {"title": m["title"], "text": m.get("text", ""),
             "updated_at": m.get("updated_at", "")}
            for m in storage.get_memos()
        ]

    if include_heatmap:
        heat_start = today - timedelta(days=90)
        heat = {}
        for e in events:
            if e["date"] < heat_start.isoformat():
                continue
            t, dn = heat.get(e["date"], (0, 0))
            heat[e["date"]] = (t + 1, dn + (1 if e.get("done") else 0))
        out["heatmap"] = {"start": heat_start.isoformat(),
                          "days": [[k, v[0], v[1]] for k, v in sorted(heat.items())]}
    return out


ANALYZE_SYSTEM = (
    "你是「日程助手」应用的复盘分析引擎（类似个人每周/每月复盘）。"
    "用户数据会以 JSON 给出，已由本地程序精确计算。只输出一个 JSON 对象（不要 markdown 代码块），格式："
    '{"summary": "一句话总体结论（40 字内）", '
    '"findings": ["关键发现1", "关键发现2", "关键发现3"], '
    '"suggestions": [{"title": "行动短标题", "detail": "具体怎么做"}]}\n'
    "硬性要求：\n"
    "1) findings 恰好 3 条。每条必须引用数据里的具体任务/备忘标题、日期或数字（数量、比例、天数），"
    "禁止空泛套话（如“保持节奏”“继续努力”“合理规划时间”“注意劳逸结合”）。\n"
    "2) suggestions 2-3 条。每条 title 不超过 12 字，detail 要具体可执行："
    "落到某个任务或某一天该做什么（例如把哪个逾期项改到哪天）。"
    "如果数据里有 memos（用户选择读取了备忘录），可以结合其中的备忘录内容给建议；没有 memos 时不要编造备忘录内容。"
    "优先处理积压（overdue_events）。\n"
    "3) 所有判断必须基于给定数据；没有数据的方面直说数据不足，不要编造。\n"
    "4) 语气客观、简短中文；不要用 emoji。"
)

_SCOPE_FOCUS = {
    "week": "本次分析对象是本周（周一至周日）：重点点评本周完成情况、与上周完成率对比（prev_rate/rate）、"
            "当前积压（backlog 及具体逾期条目）对本周收尾的影响，给出本周内还能执行的具体调整。",
    "month": "本次分析对象是最近 30 天：重点点评完成率较前 30 天的变化、活跃天数（active_days）、"
             "近 4 周节奏（weeks）和积压情况，给出接下来一到两周可执行的调整。",
}


def _normalize_analysis(out, fallback_text):
    """把模型返回整理成固定结构；兼容旧字段 insights / 字符串建议。"""
    if not isinstance(out, dict):
        return {"summary": fallback_text, "findings": [], "suggestions": []}
    summary = str(out.get("summary") or "").strip() or fallback_text
    raw_findings = out.get("findings")
    if raw_findings is None:
        raw_findings = out.get("insights") or []
    if isinstance(raw_findings, str):
        raw_findings = [raw_findings]
    findings = []
    if isinstance(raw_findings, list):
        findings = [str(x).strip() for x in raw_findings if str(x or "").strip()][:4]
    raw_suggestions = out.get("suggestions") or []
    if isinstance(raw_suggestions, str):
        raw_suggestions = [raw_suggestions]
    suggestions = []
    if isinstance(raw_suggestions, list):
        for item in raw_suggestions:
            if isinstance(item, dict):
                title = str(item.get("title") or "").strip()
                detail = str(item.get("detail") or item.get("how") or item.get("why") or "").strip()
            else:
                title = str(item or "").strip()
                detail = ""
            if title or detail:
                suggestions.append({"title": title or "建议", "detail": detail})
    return {"summary": summary, "findings": findings, "suggestions": suggestions[:4]}


def analyze(scope="month", include_memos=False):
    """点按钮才触发：聚合本地数据 + 调一次大模型。

    发给模型的剔除 heatmap（纯画图数据），响应里再带回去给前端画图。
    include_memos=True 时才把备忘录内容发给模型。
    """
    if scope not in SCOPES:
        scope = "month"
    data = _aggregate(scope, include_heatmap=True, include_memos=bool(include_memos))
    model_input = {k: v for k, v in data.items() if k != "heatmap"}
    # 控制 token：列表类只给模型看最关键的 10 条
    for k in ("overdue_events", "upcoming_7_days"):
        if isinstance(model_input.get(k), list):
            model_input[k] = model_input[k][:10]
    messages = [
        {"role": "system", "content": ANALYZE_SYSTEM + _SCOPE_FOCUS[scope]},
        {"role": "user", "content": "我的日程数据（JSON）：\n" + json.dumps(model_input, ensure_ascii=False)},
    ]
    msg = _call(messages)
    text = (msg.get("content") or "").strip()
    out = _parse_json_block(text)
    norm = _normalize_analysis(out, text)
    norm["data"] = data
    norm["scope"] = scope
    return {"ok": True, **norm}


def analyze_chat(question, history, scope="month", include_memos=False):
    """分析页的追问：按 scope + include_memos 复用缓存的聚合数据，不重新分析。"""
    if scope not in SCOPES:
        scope = "month"
    include_memos = bool(include_memos)
    now = time.time()
    if _ANALYSIS_CACHE["data"] is None or _ANALYSIS_CACHE.get("scope") != scope \
            or _ANALYSIS_CACHE.get("include_memos") != include_memos \
            or now - _ANALYSIS_CACHE["ts"] > _CACHE_TTL:
        _ANALYSIS_CACHE["data"] = _aggregate(scope, include_memos=include_memos)
        _ANALYSIS_CACHE["ts"] = now
        _ANALYSIS_CACHE["scope"] = scope
        _ANALYSIS_CACHE["include_memos"] = include_memos
    data = _ANALYSIS_CACHE["data"]
    messages = [
        {"role": "system",
         "content": "你是「日程助手」的 AI 分析师。" + _SCOPE_FOCUS.get(scope, "")
                    + "下面是用户的日程数据 JSON，基于它用简短中文回答用户问题；"
                      "数据里没有的就直说没有，不要编造备忘录内容。"
                    + json.dumps(data, ensure_ascii=False)},
    ]
    for m in (history or [])[-6:]:
        if m.get("role") in ("user", "assistant") and m.get("content"):
            messages.append({"role": m["role"], "content": str(m["content"])[:2000]})
    messages.append({"role": "user", "content": str(question)[:2000]})
    msg = _call(messages)
    return {"ok": True, "reply": msg.get("content") or "（无回复）"}


def _parse_json_block(text):
    """模型偶尔会包 ```json 代码块，剥掉再解析。"""
    if text.startswith("```"):
        text = text.strip("`").lstrip("json").strip()
    try:
        obj = json.loads(text)
        return obj if isinstance(obj, dict) else None
    except json.JSONDecodeError:
        return None
