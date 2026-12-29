"""Windows 系统通知封装。winotify 不可用时静默降级（页面内提醒仍然有效）。"""
try:
    from winotify import Notification, audio
    _HAS_WINOTIFY = True
except ImportError:
    _HAS_WINOTIFY = False


def send_toast(event):
    when = f"{event['date']} {event['time']}"
    if not _HAS_WINOTIFY:
        print(f"[提醒] {event['title']} ({when})")
        return
    msg = when
    if event.get("notes"):
        msg += f"\n{event['notes'][:120]}"
    try:
        toast = Notification(
            app_id="日程助手",
            title=f"⏰ {event['title']}",
            msg=msg,
            duration="short",
        )
        toast.set_audio(audio.Default, loop=False)
        toast.show()
    except Exception as exc:
        # 通知失败不影响主流程（比如 Windows 通知权限被关）
        print(f"[通知] 弹出失败: {exc}")
