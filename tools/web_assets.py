"""需要打进安卓 APK 的前端文件清单（路径相对 web/ 目录）。

make_apk.py 把这里列出的文件拷到 android/app/src/main/assets/www/。
只列出电脑/手机共用前端实际需要的文件（不含 PWA 与设置图标）。
"""

WEB_FILES = [
    "index.html",
    "static/style.css",
    "static/main.js",
    "static/api.js",
    "static/local/storage.js",
    "static/local/ai.js",
    "static/vendor/jsQR.js",
]
