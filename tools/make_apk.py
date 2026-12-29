"""把手机版前端打成一个真正的安卓 APK（纯离线壳）。

用法（在项目根目录执行）：
    ./runtime/python.exe tools/make_apk.py

前置（一次性）：
    - JDK 17 / Android SDK / Gradle 装在 E:\\android-build（本机约定，
      可用环境变量 SB_ANDROID_HOME 覆盖，下面三个子目录 jdk / sdk / gradle）
    - android/signing.properties 写好签名信息（不入库）

产物：
    dist/ScheduleBuddy-<版本>.apk   签好名的安装包，微信传到手机直接装

原理：把 tools/web_assets.py 的 WEB_FILES 列出的前端文件从 web/ 拷进
android/app/src/main/assets/www/，再用 Gradle 打 release 包，
zipalign 后用 apksigner + 本地密钥签名。数据全存 APP 私有空间。
"""
import os
import re
import shutil
import subprocess
import sys

from PIL import Image

TOOLS_DIR = os.path.dirname(os.path.abspath(__file__))
BASE_DIR = os.path.dirname(TOOLS_DIR)
APP_SRC_DIR = os.path.join(BASE_DIR, "app")
WEB_DIR = os.path.join(BASE_DIR, "web")
for _p in (TOOLS_DIR, APP_SRC_DIR):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from web_assets import WEB_FILES

APP_DIR = os.path.join(BASE_DIR, "android", "app")
ASSETS_WWW = os.path.join(APP_DIR, "src", "main", "assets", "www")
RES_DIR = os.path.join(APP_DIR, "src", "main", "res")

ANDROID_HOME = os.environ.get("SB_ANDROID_HOME", "E:\\android-build")
JAVA_HOME = os.path.join(ANDROID_HOME, "jdk")
SDK_DIR = os.path.join(ANDROID_HOME, "sdk")
GRADLE_BIN = os.path.join(ANDROID_HOME, "gradle", "bin")
# gradle 拉依赖走本机代理（无代理环境删掉这两行即可）
PROXY_PROPS = [
    "-Dhttp.proxyHost=127.0.0.1", "-Dhttp.proxyPort=7892",
    "-Dhttps.proxyHost=127.0.0.1", "-Dhttps.proxyPort=7892",
]

SIGNING_FILE = os.path.join(BASE_DIR, "android", "signing.properties")


def run(cmd, env=None):
    print("+", " ".join(str(c) for c in cmd))
    subprocess.run([str(c) for c in cmd], check=True, env=env or os.environ.copy())


def read_signing():
    if not os.path.exists(SIGNING_FILE):
        sys.exit(f"缺少 {SIGNING_FILE}，内容四行：\n"
                 "store-file=E:\\android-build\\keystore\\schedule-buddy.jks\n"
                 "store-pass=...\nkey-alias=schedulebuddy\nkey-pass=...")
    props = {}
    for line in open(SIGNING_FILE, encoding="utf-8"):
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            props[k.strip()] = v.strip()
    return props


def copy_frontend():
    """网页文件 → assets/www（清单在 tools/web_assets.py，保证两端一致）"""
    if os.path.exists(ASSETS_WWW):
        shutil.rmtree(ASSETS_WWW)
    for f in WEB_FILES:
        src = os.path.join(WEB_DIR, f)
        dst = os.path.join(ASSETS_WWW, f)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(src, dst)
    print(f"已拷贝 {len(WEB_FILES)} 个前端文件 → assets/www")


def make_icons(res_dir=None):
    """生成各密度 mipmap/ic_launcher.png（48–192px）。

    图标来源：优先用桌面上通过「设置 → 软件图标」换的最新自定义图标
    （data/icons/icon_N.ico，由 media.current_icon_path() 取最新），没有自定义图标
    时回退到默认 web/static/icons/icon-512.png。写入构建用的 scratch res 目录，
    不覆盖仓库里跟踪的默认 mipmap 文件。
    """
    res_dir = res_dir or RES_DIR
    src = None
    try:
        import media
        icon_path = media.current_icon_path()
        if icon_path and os.path.isfile(icon_path) and os.path.abspath(icon_path) != os.path.abspath(media.ICON_FILE):
            src = Image.open(icon_path).convert("RGBA")
            print(f"APK 图标来源：自定义图标 {icon_path}")
    except Exception as e:
        print("读取自定义图标失败，回退默认图标：", e)
        src = None
    if src is None:
        src = Image.open(os.path.join(WEB_DIR, "static", "icons", "icon-512.png")).convert("RGBA")
        print("APK 图标来源：默认图标 web/static/icons/icon-512.png")
    # ICO 读进来是 256×256；若来源不是方形则居中裁方
    w, h = src.size
    side = min(w, h)
    if w != h:
        src = src.crop(((w - side) // 2, (h - side) // 2,
                        (w + side) // 2, (h + side) // 2))
    for dpi, size in [("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)]:
        out_dir = os.path.join(res_dir, f"mipmap-{dpi}")
        os.makedirs(out_dir, exist_ok=True)
        src.resize((size, size), Image.LANCZOS).save(os.path.join(out_dir, "ic_launcher.png"))
    print("已生成 mipmap 图标（48–192px）")


def write_local_properties(path=None):
    path = path or os.path.join(BASE_DIR, "android", "local.properties")
    with open(path, "w", encoding="utf-8") as f:
        # Java properties 里反斜杠是转义符，sdk.dir 必须用正斜杠
        f.write(f"sdk.dir={SDK_DIR.replace(chr(92), '/')}\n")


def read_version():
    path = os.path.join(BASE_DIR, "android", "app", "build.gradle")
    text = open(path, encoding="utf-8").read()
    return re.search(r'versionName\s+"([^"]+)"', text).group(1)


def gradle_build():
    """AGP 拒绝含中文的工程路径，把 android/ 拷到 E 盘 ASCII 路径下构建。
    保留 scratch 目录做增量构建，但先停掉 Gradle 守护进程（它锁 build 目录）。"""
    scratch = os.path.join(ANDROID_HOME, "build", "schedule-buddy")
    env = os.environ.copy()
    env["JAVA_HOME"] = JAVA_HOME
    env["PATH"] = os.path.join(JAVA_HOME, "bin") + os.pathsep + env.get("PATH", "")
    # Git Bash 会把 TMP/TEMP 设成 /tmp，JVM 在 Windows 上无法解析
    win_tmp = os.path.join(env.get("USERPROFILE", r"C:\Users\Public"), "AppData", "Local", "Temp")
    os.makedirs(win_tmp, exist_ok=True)
    for k in ("TMP", "TEMP", "TMPDIR"):
        env.pop(k, None)
    env["TMP"] = env["TEMP"] = win_tmp
    env["GRADLE_USER_HOME"] = os.path.join(ANDROID_HOME, "gradle-home")

    run([os.path.join(GRADLE_BIN, "gradle.bat"), "--stop"], env=env)
    os.makedirs(scratch, exist_ok=True)
    shutil.rmtree(os.path.join(scratch, "app", "src", "main", "assets", "www"),
                  ignore_errors=True)
    shutil.copytree(os.path.join(BASE_DIR, "android"), scratch, dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns(".gradle", "build", "signing.properties"))
    # 应用图标在 scratch 里生成（优先用设置里换过的最新自定义图标）
    make_icons(os.path.join(scratch, "app", "src", "main", "res"))
    write_local_properties(os.path.join(scratch, "local.properties"))
    run([os.path.join(GRADLE_BIN, "gradle.bat"), "-p", scratch,
         *PROXY_PROPS, "assembleRelease"], env=env)
    return scratch


def sign(scratch):
    props = read_signing()
    env = os.environ.copy()
    env["JAVA_HOME"] = JAVA_HOME
    env["PATH"] = os.path.join(JAVA_HOME, "bin") + os.pathsep + env.get("PATH", "")
    for k in ("TMPDIR",):
        env.pop(k, None)
    unsigned = os.path.join(scratch, "app", "build", "outputs", "apk", "release",
                            "app-release-unsigned.apk")
    build_tools = os.path.join(SDK_DIR, "build-tools", "34.0.0")
    aligned = unsigned.replace(".apk", "-aligned.apk")
    run([os.path.join(build_tools, "zipalign.exe"), "-f", "4", unsigned, aligned], env=env)
    out_dir = os.path.join(BASE_DIR, "dist")
    os.makedirs(out_dir, exist_ok=True)
    final = os.path.join(out_dir, f"ScheduleBuddy-v{read_version()}.apk")
    run([os.path.join(build_tools, "apksigner.bat"), "sign",
         "--ks", props["store-file"],
         "--ks-key-alias", props["key-alias"],
         "--ks-pass", f"pass:{props['store-pass']}",
         "--key-pass", f"pass:{props['key-pass']}",
         "--out", final, aligned], env=env)
    size_mb = os.path.getsize(final) / 1024 / 1024
    print(f"\n✓ 打包完成：{final}（{size_mb:.1f} MB）")
    print("  微信把 APK 发到手机 → 点开安装（覆盖升级数据不丢）")


def main():
    copy_frontend()
    write_local_properties()
    scratch = gradle_build()
    sign(scratch)


if __name__ == "__main__":
    main()
