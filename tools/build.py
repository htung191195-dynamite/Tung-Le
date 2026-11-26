#!/usr/bin/env python3
"""Ghép src/page.html + src/*.js thành app/index.html (một file HTML để đăng làm artifact)."""
import pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
THREE = "0.186.0"

page = (SRC / "page.html").read_text(encoding="utf8")
js = "\n".join((p.read_text(encoding="utf8")) for p in sorted(SRC.glob("[0-9][0-9]-*.js")))
if "</script" in js.lower():
    raise SystemExit("JS chứa '</script' — sẽ làm vỡ thẻ script")
importmap = ('<script type="importmap">{"imports":{'
             f'"three":"https://cdn.jsdelivr.net/npm/three@{THREE}/build/three.module.js",'
             f'"three/addons/":"https://cdn.jsdelivr.net/npm/three@{THREE}/examples/jsm/"'
             '}}</script>')
watchdog = ("<script>setTimeout(function(){var el=document.getElementById('loading');"
            "if(el&&!window.__x3dReady)el.textContent='Chưa tải được thư viện 3D. Kiểm tra mạng rồi tải lại trang.';},20000);</script>")
out = page + "\n" + watchdog + "\n" + importmap + '\n<script type="module">\nwindow.__x3dReady = true;\n' + js + "\n</script>\n"
(ROOT / "app" / "index.html").write_text(out, encoding="utf8")
print(f"app/index.html: {len(out.encode('utf8')):,} byte, {out.count(chr(10)):,} dòng")
